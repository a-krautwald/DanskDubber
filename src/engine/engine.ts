import { Biquad, Noise, OnePole, Svf } from './dsp.ts';
import { Automation, type Moves } from './automation.ts';
import { TapeEcho } from './echo.ts';
import { Phaser } from './phaser.ts';
import { Siren } from './siren.ts';
import { SpringReverb } from './spring.ts';
import { CHANNELS, KNOB_STEPS, PARAMS, PARAM_INDEX, faderGain } from './params.ts';

const idx = (id: string): number => {
  const i = PARAM_INDEX.get(id);
  if (i === undefined) throw new Error(`Unknown control ${id}`);
  return i;
};

/** Stepped passive high-pass, 18 dB per octave, with resonance at the corner. */
class BigKnob {
  private a = [new Svf(), new Svf()];
  private b = [new OnePole(), new OnePole()];
  private hz = 0;
  set(hz: number, res: number, fs: number) {
    this.hz = hz;
    if (!hz) return;
    const q = 0.8 + res * res * 6;
    for (const f of this.a) f.set(hz, q, fs);
    for (const f of this.b) f.set(hz, fs);
  }
  tick(x: number, side: 0 | 1): number {
    if (!this.hz) return x;
    this.a[side].tick(x);
    return this.b[side].hp(this.a[side].high);
  }
  reset() { for (const f of [...this.a, ...this.b]) f.reset(); }
}

export type Samples = Float32Array | Int16Array;

interface Strip {
  L: Samples | null; R: Samples | null; scale: number;
  sweep: Svf[]; sweepMix: number; sweepHigh: boolean; trim: number; trimNow: number; solo01: number;
  eq: Biquad[][]; // [side][band]
  gain: Ramp; panL: Ramp; panR: Ramp;
  trimAt: number; filterAt: number;
  low: number; mid: number; high: number; echo: number; spring: number; echoThrow: number; springThrow: number;
  pre: number; pan: number; mute: number; solo: number; fader: number;
  db: [number, number, number];
}

/** Glides in a straight line between housekeeping ticks, so moving a fader never steps. */
class Ramp {
  v: number; private d = 0; private to: number;
  constructor(v: number) { this.v = this.to = v; }
  aim(x: number) { this.v = this.to; this.to = x; this.d = (x - this.v) / 32; }
  step() { this.v += this.d; }
}

/**
 * The whole desk. Plain code with no browser dependencies: the audio worklet runs it live,
 * the tests run it in Node, and the export will run it faster than real time.
 */
export class Engine {
  readonly fs: number;
  playing = false;
  /** Go round again at the end; otherwise stop there and let the echoes ring out. */
  loop = true;
  /** Set when playback stopped by itself at the end. */
  ended = false;
  pos = 0;
  length = 0;
  /** Highest level since last read: channels, echo, spring, master left, master right. */
  meters = new Float32Array(CHANNELS + 4);

  readonly auto: Automation;
  /** Section to loop, in samples. No section: the whole song loops. */
  private secFrom = 0; private secTo = 0;
  /** Where a run-up is heading, or -1. */
  private goal = -1;
  private jump = -1;
  private fadeIn = false;
  private scratch = [new Float32Array(128), new Float32Array(128)];

  private target = new Float64Array(PARAMS.length);
  private value = new Float64Array(PARAMS.length);
  private coef = new Float64Array(PARAMS.length);
  private moving = new Set<number>();
  private strips: Strip[] = [];
  private soloNow = new Float64Array(CHANNELS).fill(1);
  private echo: TapeEcho;
  private spring: SpringReverb;
  private phaser: Phaser; private siren: Siren;
  private phaserAt = 0; private sirenGain = new Ramp(0);
  /** Bus compressor: level follower and the gain it asks for. */
  private follow = 0; private squash = new Ramp(1); private compAttack: number; private compRelease: number;
  private knob = new BigKnob();
  private knobKey = -1;
  private knobAt = CHANNELS;
  private clock = 0;
  private run = 0;
  private runCoef: number;
  private echoGain = new Ramp(0); private springGain = new Ramp(0); private masterGain = new Ramp(0);
  private limiter = 1;
  private limAttack: number; private limRelease: number;
  private ahead = [new Float32Array(64), new Float32Array(64)];
  private ai = 0;
  private I = {
    time: idx('echo.time'), fb: idx('echo.feedback'), push: idx('echo.push'), etone: idx('echo.tone'), wow: idx('echo.wow'),
    elev: idx('echo.level'), emute: idx('echo.mute'), e2s: idx('echo.toSpring'),
    dec: idx('spring.decay'), stone: idx('spring.tone'), slev: idx('spring.level'), smute: idx('spring.mute'), s2e: idx('spring.toEcho'),
    kick: idx('spring.kick'), kstep: idx('knob.step'), kres: idx('knob.res'), kass: idx('knob.assign'), drive: idx('master.drive'), comp: idx('master.comp'),
    pon: idx('phaser.on'), prate: idx('phaser.rate'), pdep: idx('phaser.depth'), pfb: idx('phaser.feedback'), pass: idx('phaser.assign'),
    snd: idx('siren.sound'), spit: idx('siren.pitch'), srate: idx('siren.rate'), sdep: idx('siren.depth'), swp: idx('siren.sweep'), swav: idx('siren.wave'), silev: idx('siren.level'), siecho: idx('siren.echo'), mfad: idx('master.fader'),
  };

  constructor(fs: number) {
    this.fs = fs;
    this.auto = new Automation(fs, (i, v) => this.aim(i, v), (i) => this.target[i]);
    PARAMS.forEach((d, i) => {
      this.target[i] = this.value[i] = d.def;
      this.coef[i] = d.smooth ? 1 - Math.exp(-1 / (d.smooth * 0.001 * fs)) : 1;
    });
    for (let c = 0; c < CHANNELS; c++) {
      const at = (n: string) => idx(`ch${c}.${n}`);
      const band = () => [new Biquad(), new Biquad(), new Biquad()];
      this.strips.push({
        L: null, R: null, eq: [band(), band()], gain: new Ramp(0), panL: new Ramp(1), panR: new Ramp(1),
        scale: 1, sweep: [new Svf(), new Svf()], sweepMix: 0, sweepHigh: false, trim: 1, trimNow: 1, solo01: 1, trimAt: at('gain'), filterAt: at('filter'),
        low: at('low'), mid: at('mid'), high: at('high'), echo: at('echo'), spring: at('spring'),
        echoThrow: at('echoThrow'), springThrow: at('springThrow'), pre: at('pre'), pan: at('pan'),
        mute: at('mute'), solo: at('solo'), fader: at('fader'), db: [NaN, NaN, NaN],
      });
    }
    this.echo = new TapeEcho(fs);
    this.spring = new SpringReverb(fs);
    this.phaser = new Phaser(fs); this.siren = new Siren(fs);
    this.compAttack = 1 - Math.exp(-1 / (0.012 * fs)); this.compRelease = 1 - Math.exp(-1 / (0.18 * fs));
    this.runCoef = 1 - Math.exp(-1 / (0.003 * fs));
    this.limAttack = 1 - Math.exp(-1 / 14);
    this.limRelease = 1 - Math.exp(-1 / (0.12 * fs));
  }

  set(id: string, v: number) { this.setIndex(idx(id), v); }
  /** A move by the user: heard at once, and recorded if this control is armed and recording is on. */
  setIndex(i: number, v: number) {
    const d = PARAMS[i];
    if (d && Number.isFinite(v)) this.auto.set(i, Math.min(d.max, Math.max(d.min, v)), this.pos);
  }
  touch(i: number, on: boolean, sticky = false) { this.auto.touch(i, on, this.pos, sticky); }
  setLane(i: number, m: Moves) { this.auto.setLane(i, m, this.pos); }
  current(i: number): number { return this.target[i]; }
  private aim(i: number, v: number) {
    if (i === this.I.kick) { if (v > 0.5) { this.spring.kick(); this.silent = 0; } return; }
    this.target[i] = v; this.moving.add(i);
  }

  /** loopIt: go round this section. punch: record only inside it. */
  setSection(from: number, to: number, loopIt: boolean, punch: boolean) {
    this.secFrom = loopIt ? from : 0; this.secTo = loopIt ? to : 0;
    this.auto.setPunch(punch ? from : 0, punch ? to : 0, this.pos);
  }
  play(on: boolean) {
    if (!on) {
      if (this.goal >= 0) { this.pos = this.goal; this.goal = -1; this.fadeIn = true; this.panic(); }
      this.jump = -1;
      this.auto.stop(this.pos);
      this.playing = false;
    } else if (!this.playing) this.go(this.pos);
  }
  private go(pos: number) {
    // Starting mid-song with recorded moves: the echoes thrown just before must already be in the air,
    // so run silently through the last few seconds first.
    if (this.auto.any && pos > 0) { this.jump = pos; return; }
    if (pos === 0) this.phaser.rewind();
    this.pos = pos; this.playing = true; this.auto.start(pos);
  }
  private startRunUp() {
    this.goal = this.jump; this.jump = -1;
    this.panic();
    this.pos = Math.max(0, this.goal - Math.round(3 * this.fs));
    this.playing = true; this.run = 1;
    this.auto.rolling = true; this.auto.start(this.pos);
  }
  /** Position to show: a run-up counts as already being at its destination. */
  get place(): number { return this.goal >= 0 ? this.goal : this.jump >= 0 ? this.jump : this.pos; }

  /** Blocks of silence so far while stopped. After about a second the desk rests, until something is played or moved. */
  private silent = 0;
  /** What the audio device calls: process(), plus the silent run-up and a rest when there is nothing to hear. */
  render(L: Float32Array, R: Float32Array, n = L.length) {
    const still = !this.playing && this.jump < 0 && this.goal < 0 && !this.moving.size && this.value[this.I.fb] <= 1 && this.value[this.I.snd] < 0.5;
    if (!still) this.silent = 0;
    if (this.silent * n > this.fs) { L.fill(0); R.fill(0); return; }
    this.perform(L, R, n);
    if (still) { let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, Math.abs(L[i]), Math.abs(R[i])); this.silent = top < 1e-7 ? this.silent + 1 : 0; }
  }
  private perform(L: Float32Array, R: Float32Array, n: number) {
    if (this.jump >= 0) {
      this.process(L, R, n);
      for (let i = 0; i < n; i++) { const g = 1 - (i + 1) / n; L[i] *= g; R[i] *= g; }
      this.startRunUp();
      return;
    }
    if (this.goal >= 0) {
      L.fill(0); R.fill(0);
      for (let k = 0; k < 6 && this.pos < this.goal; k++) this.process(this.scratch[0], this.scratch[1], Math.min(128, this.goal - this.pos));
      if (this.pos >= this.goal) { this.goal = -1; this.fadeIn = true; this.auto.arrive(this.pos); }
      this.meters.fill(0);
      return;
    }
    this.process(L, R, n);
    if (this.fadeIn) { this.fadeIn = false; for (let i = 0; i < n; i++) { const g = i / n; L[i] *= g; R[i] *= g; } }
  }
  /** scale turns stored samples back into levels, so 16-bit stems use their whole range. */
  setStem(ch: number, L: Samples | null, R: Samples | null = null, scale = 1) {
    const s = this.strips[ch];
    if (!s) return;
    s.L = L; s.R = R; s.scale = scale;
    this.length = Math.max(0, ...this.strips.map((t) => t.L?.length ?? 0));
    if (this.pos >= this.length) this.pos = 0;
  }
  getStem(ch: number) { const { L, R, scale } = this.strips[ch]; return L ? { L, R, scale } : null; }
  seek(sample: number) {
    const to = this.length ? Math.max(0, Math.floor(sample)) % this.length : 0;
    if (!this.playing) { this.pos = to; if (this.jump >= 0) this.jump = to; this.auto.look(to); return; }
    this.auto.stop(this.pos); this.goal = -1;
    this.go(to);
    if (this.jump >= 0) this.auto.playing = false;
  }
  kickSpring() { this.setIndex(this.I.kick, 1); }
  /** Silence everything still ringing. */
  panic() { this.echo.clear(); this.spring.clear(); this.knob.reset(); this.phaser.clear(); for (const a of this.ahead) a.fill(0); }

  /** Slower housekeeping: filter shapes and fader curves, every 32 samples. */
  private control() {
    const v = this.value, fs = this.fs, I = this.I;
    for (const i of this.moving) if (Math.abs(this.target[i] - v[i]) < 1e-7) { v[i] = this.target[i]; this.moving.delete(i); }
    const anySolo = this.strips.some((s) => this.target[s.solo] > 0.5);
    this.strips.forEach((s) => {
      const db: [number, number, number] = [v[s.low], v[s.mid], v[s.high]];
      if (Math.abs(db[0] - s.db[0]) + Math.abs(db[1] - s.db[1]) + Math.abs(db[2] - s.db[2]) > 0.001 || Number.isNaN(s.db[0])) {
        for (const side of s.eq) {
          side[0].shape('low', 110, db[0], fs); side[1].shape('peak', 900, db[1], fs); side[2].shape('high', 4500, db[2], fs);
        }
        s.db = db;
      }
      s.gain.aim(faderGain(v[s.fader]));
      s.trim = Math.pow(10, v[s.trimAt] / 20);
      const f = v[s.filterAt], amt = Math.abs(f);
      s.sweepMix = Math.min(1, Math.max(0, (amt - 0.02) / 0.04));
      if (s.sweepMix > 0) {
        s.sweepHigh = f > 0;
        const hz = f > 0 ? 25 * Math.pow(240, amt) : 18000 * Math.pow(1 / 90, amt);
        for (const x of s.sweep) x.set(hz, 0.9, fs);
      }
      const p = v[s.pan];
      s.panL.aim(p > 0 ? Math.cos(p * Math.PI / 2) : 1);
      s.panR.aim(p < 0 ? Math.cos(p * Math.PI / 2) : 1);
      s.solo01 = !anySolo || this.target[s.solo] > 0.5 ? 1 : 0;
    });
    this.echo.tone(v[I.etone]);
    this.spring.set(v[I.dec], v[I.stone]);
    this.echoGain.aim(faderGain(v[I.elev]));
    this.springGain.aim(faderGain(v[I.slev]));
    this.masterGain.aim(faderGain(v[I.mfad]));
    this.sirenGain.aim(faderGain(v[I.silev]));
    const pa = Math.round(v[I.pass]);
    if (pa !== this.phaserAt) { this.phaserAt = pa; this.phaser.clear(); }
    // Gentle 'glue': the more amount, the lower the threshold and the firmer the ratio.
    const amt = v[I.comp], slope = 0.72 * Math.min(1, amt * 2), over = this.follow / Math.pow(10, -(4 + 16 * amt) / 20);
    this.squash.aim(amt > 0 ? (over > 1 ? Math.pow(over, -slope) : 1) * Math.pow(10, slope * 9 * amt / 20) : 1);
    const step = Math.round(v[I.kstep]), at = Math.round(v[I.kass]);
    if (at !== this.knobAt) { this.knobAt = at; this.knob.reset(); }
    const key = step * 1000 + v[I.kres];
    if (key !== this.knobKey) { this.knobKey = key; this.knob.set(KNOB_STEPS[step], v[I.kres], fs); }
  }

  /** Far below hearing, but it stops the strips' filters from fading into denormal numbers, which made a stopped desk work harder than a playing one. */
  private hush = new Noise(4242);

  process(outL: Float32Array, outR: Float32Array, n = outL.length) {
    const v = this.value, t = this.target, co = this.coef, I = this.I, m = this.meters, moving = this.moving, solo = this.soloNow;
    const secTo = this.loop && this.goal < 0 ? Math.min(this.secTo, this.length) : 0, secFrom = this.secFrom;
    for (let i = 0; i < n; i++) {
      if (this.playing && this.pos >= this.auto.wake) this.auto.tick(this.pos);
      for (const k of moving) v[k] += co[k] * (t[k] - v[k]);
      if ((this.clock++ & 31) === 0) this.control();

      this.echoGain.step(); this.springGain.step(); this.masterGain.step(); this.sirenGain.step(); this.squash.step();
      const phasing = v[I.pon] > 1e-4;
      this.run += this.runCoef * ((this.playing ? 1 : 0) - this.run);
      if (!this.playing && this.run < 1e-9) this.run = 0;
      const hush = 1e-15 * this.hush.next();
      const sounding = this.length > 0 && (this.playing || this.run > 1e-4);
      // Round off both sides of a section loop, so the jump does not click.
      const edge = secTo > 0 && this.pos < secTo ? this.run * Math.min(1, (secTo - this.pos) / 96, this.pos >= secFrom ? (this.pos - secFrom + 1) / 96 : 1) : this.run;
      let mixL = 0, mixR = 0, toEcho = 0, toSpring = 0;

      for (let c = 0; c < CHANNELS; c++) {
        const s = this.strips[c], stereo = s.R !== null;
        s.gain.step(); s.panL.step(); s.panR.step();
        solo[c] += this.runCoef * (s.solo01 - solo[c]);
        if (!s.L) continue;
        let l = 0, r = 0;
        if (sounding && s.L && this.pos < s.L.length) {
          const g0 = edge * s.scale;
          l = s.L[this.pos] * g0;
          r = stereo ? s.R![this.pos] * g0 : l;
        }
        l += hush; r += hush;
        s.trimNow += 0.002 * (s.trim - s.trimNow);
        l *= s.trimNow; r *= s.trimNow;
        const eL = s.eq[0], eR = s.eq[1];
        l = eL[2].tick(eL[1].tick(eL[0].tick(l)));
        r = stereo ? eR[2].tick(eR[1].tick(eR[0].tick(r))) : l;
        if (s.sweepMix > 0) {
          const [a, b] = s.sweep;
          a.tick(l); l += s.sweepMix * ((s.sweepHigh ? a.high : a.low) - l);
          if (stereo) { b.tick(r); r += s.sweepMix * ((s.sweepHigh ? b.high : b.low) - r); } else r = l;
        }
        if (this.knobAt === c) { l = this.knob.tick(l, 0); r = stereo ? this.knob.tick(r, 1) : l; }

        if (phasing && this.phaserAt === c) { this.phaser.tick(l, r, v[I.prate], v[I.pdep], v[I.pfb], v[I.pon]); l = this.phaser.l; r = this.phaser.r; }
        const open = (1 - v[s.mute]) * solo[c], g = s.gain.v * open;
        const pre = (l + r) * 0.5, tap = pre * (v[s.pre] + (1 - v[s.pre]) * g);
        // A throw is taken before the mute and fader, so a silent channel can still be flung into the echo.
        toEcho += tap * v[s.echo] + (pre - tap * v[s.echo]) * v[s.echoThrow];
        toSpring += tap * v[s.spring] + (pre - tap * v[s.spring]) * v[s.springThrow];
        l *= g * s.panL.v; r *= g * s.panR.v;
        mixL += l; mixR += r;
        const a = Math.max(Math.abs(l), Math.abs(r)); if (a > m[c]) m[c] = a;
      }

      const sir = this.siren.tick(v[I.snd], v[I.spit], v[I.srate], v[I.sdep], t[I.swp], t[I.swav]) * this.sirenGain.v;
      if (sir !== 0) { mixL += sir; mixR += sir; toEcho += sir * v[I.siecho]; }

      // Returns can feed each other, as on a real desk.
      const sprMono = (this.spring.outL + this.spring.outR) * 0.5 * (1 - v[I.smute]);
      const fb = v[I.fb] + (1.12 - v[I.fb]) * v[I.push] * (v[I.fb] < 1.12 ? 1 : 0);
      let e = this.echo.tick(toEcho + sprMono * v[I.s2e], t[I.time], fb, v[I.wow]) * (1 - v[I.emute]);
      if (this.knobAt === CHANNELS + 1) e = this.knob.tick(e, 0);
      this.spring.tick(toSpring + e * v[I.e2s]);
      let eL = e, eR = e;
      if (phasing && this.phaserAt === CHANNELS + 1) { this.phaser.tick(e, e, v[I.prate], v[I.pdep], v[I.pfb], v[I.pon]); eL = this.phaser.l; eR = this.phaser.r; }
      eL *= this.echoGain.v; eR *= this.echoGain.v;
      const eg = Math.max(Math.abs(eL), Math.abs(eR)), sg = this.springGain.v * (1 - v[I.smute]);
      let sl = this.spring.outL * sg, sr = this.spring.outR * sg;
      if (phasing && this.phaserAt === CHANNELS + 2) { this.phaser.tick(sl, sr, v[I.prate], v[I.pdep], v[I.pfb], v[I.pon]); sl = this.phaser.l; sr = this.phaser.r; }
      if (eg > m[CHANNELS]) m[CHANNELS] = eg;
      const sa = Math.max(Math.abs(sl), Math.abs(sr)); if (sa > m[CHANNELS + 1]) m[CHANNELS + 1] = sa;
      mixL += eL + sl; mixR += eR + sr;
      if (phasing && this.phaserAt === CHANNELS) { this.phaser.tick(mixL, mixR, v[I.prate], v[I.pdep], v[I.pfb], v[I.pon]); mixL = this.phaser.l; mixR = this.phaser.r; }

      if (this.knobAt === CHANNELS) { mixL = this.knob.tick(mixL, 0); mixR = this.knob.tick(mixR, 1); }
      const lev = Math.max(Math.abs(mixL), Math.abs(mixR));
      this.follow += (lev > this.follow ? this.compAttack : this.compRelease) * (lev - this.follow);
      mixL *= this.squash.v; mixR *= this.squash.v;
      const d = 1 + 3 * v[I.drive], mg = this.masterGain.v * 1.15 / Math.sqrt(d);
      mixL = Math.tanh(mixL * 0.7 * d) * mg;
      mixR = Math.tanh(mixR * 0.7 * d) * mg;

      // Short look-ahead limiter: protects ears and speakers.
      const pk = Math.max(Math.abs(mixL), Math.abs(mixR)), want = pk > 0.89 ? 0.89 / pk : 1;
      this.limiter += (want < this.limiter ? this.limAttack : this.limRelease) * (want - this.limiter);
      const dl = this.ahead[0][this.ai], dr = this.ahead[1][this.ai];
      this.ahead[0][this.ai] = mixL; this.ahead[1][this.ai] = mixR;
      this.ai = (this.ai + 1) & 63;
      const oL = Math.max(-0.98, Math.min(0.98, dl * this.limiter)), oR = Math.max(-0.98, Math.min(0.98, dr * this.limiter));
      outL[i] = oL; outR[i] = oR;
      if (Math.abs(oL) > m[CHANNELS + 2]) m[CHANNELS + 2] = Math.abs(oL);
      if (Math.abs(oR) > m[CHANNELS + 3]) m[CHANNELS + 3] = Math.abs(oR);

      if (sounding) {
        this.pos++;
        const atSection = secTo > 0 && this.pos === secTo;
        if (atSection || this.pos >= this.length) {
          const end = this.pos, again = this.loop && this.playing;
          this.pos = again && secTo > 0 ? secFrom : 0;
          if (again) this.auto.wrap(end, this.pos, atSection);
          else if (this.playing) { this.auto.stop(end); this.playing = false; this.run = 0; this.ended = true; }
        }
      }
    }
  }
}
