import { Biquad, OnePole, Svf } from './dsp.ts';
import { TapeEcho } from './echo.ts';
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

interface Strip {
  L: Float32Array | null; R: Float32Array | null;
  eq: Biquad[][]; // [side][band]
  gain: number; panL: number; panR: number; peak: number;
  low: number; mid: number; high: number; echo: number; spring: number; echoThrow: number; springThrow: number;
  pre: number; pan: number; mute: number; solo: number; fader: number;
  db: [number, number, number];
}

/**
 * The whole desk. Plain code with no browser dependencies: the audio worklet runs it live,
 * the tests run it in Node, and the export will run it faster than real time.
 */
export class Engine {
  readonly fs: number;
  playing = false;
  pos = 0;
  length = 0;
  /** Highest level since last read: channels, echo, spring, master left, master right. */
  meters = new Float32Array(CHANNELS + 4);

  private target = new Float64Array(PARAMS.length);
  private value = new Float64Array(PARAMS.length);
  private coef = new Float64Array(PARAMS.length);
  private strips: Strip[] = [];
  private echo: TapeEcho;
  private spring: SpringReverb;
  private knob = new BigKnob();
  private knobKey = -1;
  private knobAt = CHANNELS;
  private clock = 0;
  private run = 0;
  private runCoef: number;
  private soloGain = new Float64Array(CHANNELS).fill(1);
  private echoGain = 0; private springGain = 0; private masterGain = 0;
  private limiter = 1;
  private limAttack: number; private limRelease: number;
  private ahead = [new Float32Array(64), new Float32Array(64)];
  private ai = 0;
  private I = {
    time: idx('echo.time'), fb: idx('echo.feedback'), push: idx('echo.push'), etone: idx('echo.tone'), wow: idx('echo.wow'),
    elev: idx('echo.level'), emute: idx('echo.mute'), e2s: idx('echo.toSpring'),
    dec: idx('spring.decay'), stone: idx('spring.tone'), slev: idx('spring.level'), smute: idx('spring.mute'), s2e: idx('spring.toEcho'),
    kstep: idx('knob.step'), kres: idx('knob.res'), kass: idx('knob.assign'), drive: idx('master.drive'), mfad: idx('master.fader'),
  };

  constructor(fs: number) {
    this.fs = fs;
    PARAMS.forEach((d, i) => {
      this.target[i] = this.value[i] = d.def;
      this.coef[i] = d.smooth ? 1 - Math.exp(-1 / (d.smooth * 0.001 * fs)) : 1;
    });
    for (let c = 0; c < CHANNELS; c++) {
      const at = (n: string) => idx(`ch${c}.${n}`);
      const band = () => [new Biquad(), new Biquad(), new Biquad()];
      this.strips.push({
        L: null, R: null, eq: [band(), band()], gain: 0, panL: 1, panR: 1, peak: 0,
        low: at('low'), mid: at('mid'), high: at('high'), echo: at('echo'), spring: at('spring'),
        echoThrow: at('echoThrow'), springThrow: at('springThrow'), pre: at('pre'), pan: at('pan'),
        mute: at('mute'), solo: at('solo'), fader: at('fader'), db: [NaN, NaN, NaN],
      });
    }
    this.echo = new TapeEcho(fs);
    this.spring = new SpringReverb(fs);
    this.runCoef = 1 - Math.exp(-1 / (0.003 * fs));
    this.limAttack = 1 - Math.exp(-1 / 14);
    this.limRelease = 1 - Math.exp(-1 / (0.12 * fs));
  }

  set(id: string, v: number) { this.setIndex(idx(id), v); }
  setIndex(i: number, v: number) {
    const d = PARAMS[i];
    if (d && Number.isFinite(v)) this.target[i] = Math.min(d.max, Math.max(d.min, v));
  }
  setStem(ch: number, L: Float32Array | null, R: Float32Array | null = null) {
    const s = this.strips[ch];
    if (!s) return;
    s.L = L; s.R = R;
    this.length = Math.max(0, ...this.strips.map((t) => t.L?.length ?? 0));
    if (this.pos >= this.length) this.pos = 0;
  }
  seek(sample: number) { this.pos = this.length ? Math.max(0, Math.floor(sample)) % this.length : 0; }
  kickSpring() { this.spring.kick(); }
  /** Silence everything still ringing. */
  panic() { this.echo.clear(); this.spring.clear(); this.knob.reset(); for (const a of this.ahead) a.fill(0); }

  /** Slower housekeeping: filter shapes and fader curves, every 32 samples. */
  private control() {
    const v = this.value, fs = this.fs, I = this.I;
    const anySolo = this.strips.some((s) => this.target[s.solo] > 0.5);
    this.strips.forEach((s, c) => {
      const db: [number, number, number] = [v[s.low], v[s.mid], v[s.high]];
      if (Math.abs(db[0] - s.db[0]) + Math.abs(db[1] - s.db[1]) + Math.abs(db[2] - s.db[2]) > 0.001 || Number.isNaN(s.db[0])) {
        for (const side of s.eq) {
          side[0].shape('low', 110, db[0], fs); side[1].shape('peak', 900, db[1], fs); side[2].shape('high', 4500, db[2], fs);
        }
        s.db = db;
      }
      s.gain = faderGain(v[s.fader]);
      const p = v[s.pan];
      s.panL = p > 0 ? Math.cos(p * Math.PI / 2) : 1;
      s.panR = p < 0 ? Math.cos(p * Math.PI / 2) : 1;
      this.soloGain[c] = !anySolo || this.target[s.solo] > 0.5 ? 1 : 0;
    });
    this.echo.tone(v[I.etone]);
    this.spring.set(v[I.dec], v[I.stone]);
    this.echoGain = faderGain(v[I.elev]);
    this.springGain = faderGain(v[I.slev]);
    this.masterGain = faderGain(v[I.mfad]);
    const step = Math.round(v[I.kstep]), at = Math.round(v[I.kass]);
    if (at !== this.knobAt) { this.knobAt = at; this.knob.reset(); }
    const key = step * 1000 + v[I.kres];
    if (key !== this.knobKey) { this.knobKey = key; this.knob.set(KNOB_STEPS[step], v[I.kres], fs); }
  }

  process(outL: Float32Array, outR: Float32Array, n = outL.length) {
    const v = this.value, t = this.target, co = this.coef, I = this.I, m = this.meters, P = v.length;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < P; k++) v[k] += co[k] * (t[k] - v[k]);
      if ((this.clock++ & 31) === 0) this.control();

      this.run += this.runCoef * ((this.playing ? 1 : 0) - this.run);
      const sounding = this.length > 0 && (this.playing || this.run > 1e-4);
      let mixL = 0, mixR = 0, toEcho = 0, toSpring = 0;

      for (let c = 0; c < CHANNELS; c++) {
        const s = this.strips[c], stereo = s.R !== null;
        let l = 0, r = 0;
        if (sounding && s.L && this.pos < s.L.length) {
          l = s.L[this.pos] * this.run;
          r = stereo ? s.R![this.pos] * this.run : l;
        }
        const eL = s.eq[0], eR = s.eq[1];
        l = eL[2].tick(eL[1].tick(eL[0].tick(l)));
        r = stereo ? eR[2].tick(eR[1].tick(eR[0].tick(r))) : l;
        if (this.knobAt === c) { l = this.knob.tick(l, 0); r = stereo ? this.knob.tick(r, 1) : l; }

        const open = (1 - v[s.mute]) * this.soloGain[c], g = s.gain * open;
        const pre = (l + r) * 0.5, tap = pre * (v[s.pre] + (1 - v[s.pre]) * g);
        // A throw is taken before the mute and fader, so a silent channel can still be flung into the echo.
        toEcho += tap * v[s.echo] + (pre - tap * v[s.echo]) * v[s.echoThrow];
        toSpring += tap * v[s.spring] + (pre - tap * v[s.spring]) * v[s.springThrow];
        l *= g * s.panL; r *= g * s.panR;
        mixL += l; mixR += r;
        const a = Math.max(Math.abs(l), Math.abs(r)); if (a > m[c]) m[c] = a;
      }

      // Returns can feed each other, as on a real desk.
      const sprMono = (this.spring.outL + this.spring.outR) * 0.5 * (1 - v[I.smute]);
      const fb = v[I.fb] + (1.12 - v[I.fb]) * v[I.push] * (v[I.fb] < 1.12 ? 1 : 0);
      let e = this.echo.tick(toEcho + sprMono * v[I.s2e], t[I.time], fb, v[I.wow]) * (1 - v[I.emute]);
      if (this.knobAt === CHANNELS + 1) e = this.knob.tick(e, 0);
      this.spring.tick(toSpring + e * v[I.e2s]);
      const eg = e * this.echoGain, sg = this.springGain * (1 - v[I.smute]);
      const sl = this.spring.outL * sg, sr = this.spring.outR * sg;
      if (Math.abs(eg) > m[CHANNELS]) m[CHANNELS] = Math.abs(eg);
      const sa = Math.max(Math.abs(sl), Math.abs(sr)); if (sa > m[CHANNELS + 1]) m[CHANNELS + 1] = sa;
      mixL += eg + sl; mixR += eg + sr;

      if (this.knobAt === CHANNELS) { mixL = this.knob.tick(mixL, 0); mixR = this.knob.tick(mixR, 1); }
      const d = 1 + 3 * v[I.drive], mg = this.masterGain * 1.15 / Math.sqrt(d);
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

      if (sounding && ++this.pos >= this.length) this.pos = 0;
    }
  }
}
