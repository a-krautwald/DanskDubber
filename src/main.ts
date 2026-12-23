import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/permanent-marker/latin-400.css';
import './style.css';
import { Desk } from './audio/host.ts';
import { LOOP_BPM, LOOP_NAMES, renderTestLoop } from './audio/testloop.ts';
import { CHANNELS, KNOB_STEPS } from './engine/params.ts';
import { button, el, fader, knob, momentary, toggle, vu } from './ui/controls.ts';

declare const __VERSION__: string;
const desk = new Desk();
const app = document.querySelector<HTMLElement>('#app')!;
const pct = (v: number) => `${Math.round(v * 100)}`;
const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(0)} dB`;
const RED = '#b3261e', AMBER = '#d98e1f', BLUE = '#2f6f9f', CREAM = '#e9dfc4', BLACK = '#23282a';
const ECHO_KEYS = ['Q', 'W', 'E', 'R', 'T'], SPRING_KEYS = ['A', 'S', 'D', 'F', 'G'];

let bpm = LOOP_BPM, length = 0, demo = true;
const names = [...LOOP_NAMES];
const meters: ReturnType<typeof vu>[] = [];

function group(title: string, ...kids: HTMLElement[]) {
  const g = el('div', 'group'); if (title) g.append(el('h3', '', title)); g.append(...kids); return g;
}
function row(...kids: HTMLElement[]) { const r = el('div', 'row'); r.append(...kids); return r; }

async function build() {
  // Transport
  const top = el('header', 'top');
  const h1 = el('h1'); h1.append('Dansk', el('b', '', 'Dubber'));
  const play = button('Play', 'Space', 'play');
  const rewind = button('To start', 'Home');
  const clock = el('output', 'clock', '0:00');
  const bar = el('input', 'bar'); bar.type = 'range'; bar.min = '0'; bar.max = '1000'; bar.value = '0'; bar.setAttribute('aria-label', 'Position');
  const tempo = el('input', 'tempo'); tempo.type = 'number'; tempo.min = '40'; tempo.max = '200'; tempo.step = '0.1'; tempo.value = String(bpm); tempo.id = 'bpm';
  const tempoLab = el('label', 'tempoLab', 'BPM'); tempoLab.htmlFor = 'bpm';
  const tap = button('Tap');
  const load = button('Load stems');
  const picker = el('input'); picker.type = 'file'; picker.accept = 'audio/*'; picker.multiple = true; picker.hidden = true;
  const panic = button('Kill all sound', 'Esc', 'panic');
  const status = el('p', 'status', 'Building the test loop…'); status.setAttribute('role', 'status');
  top.append(h1, play, rewind, clock, bar, tempoLab, tempo, tap, load, picker, panic);

  const main = el('main', 'desk');
  const strips = el('section', 'strips'); strips.setAttribute('aria-label', 'Channels');
  const tapes: HTMLElement[] = [];
  let pickFor = 0;

  for (let c = 0; c < CHANNELS; c++) {
    const id = (n: string) => `ch${c}.${n}`, nm = () => `Channel ${c + 1}`;
    const s = el('section', 'strip'); s.setAttribute('aria-label', nm());
    const m = vu(nm()); meters.push(m);
    const tape = el('button', 'tape', names[c]); tape.type = 'button'; tape.title = 'Click to load a stem, or drop a file on the strip';
    tape.addEventListener('click', () => { pickFor = c; picker.multiple = false; picker.click(); });
    tapes.push(tape);
    s.append(m.node,
      group('Tone', row(
        knob(desk, id('low'), { label: 'Low', name: `${nm()} low`, colour: BLACK, format: db }),
        knob(desk, id('mid'), { label: 'Mid', name: `${nm()} mid`, colour: BLACK, format: db }),
        knob(desk, id('high'), { label: 'High', name: `${nm()} high`, colour: BLACK, format: db }))),
      group('Echo', row(knob(desk, id('echo'), { label: 'Send', name: `${nm()} echo send`, colour: AMBER, size: 'mid', format: pct }),
        momentary(desk, id('echoThrow'), 'Throw', `${nm()} throw into echo`, ECHO_KEYS[c], 'throw amber'))),
      group('Spring', row(knob(desk, id('spring'), { label: 'Send', name: `${nm()} spring send`, colour: BLUE, size: 'mid', format: pct }),
        momentary(desk, id('springThrow'), 'Throw', `${nm()} throw into spring`, SPRING_KEYS[c], 'throw blue'))),
      row(knob(desk, id('pan'), { label: 'Pan', name: `${nm()} pan`, colour: CREAM, format: (v) => Math.abs(v) < 0.02 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}` }),
        toggle(desk, id('pre'), 'Pre', `${nm()} sends ignore mute and fader`, '', 'small'),
        toggle(desk, id('solo'), 'Solo', `${nm()} solo`, '', 'small solo')),
      toggle(desk, id('mute'), 'Mute', `${nm()} mute`, String(c + 1), 'mute'),
      fader(desk, id('fader'), `${nm()} fader`), tape);
    s.addEventListener('dragover', (e) => { e.preventDefault(); s.classList.add('drop'); });
    s.addEventListener('dragleave', () => s.classList.remove('drop'));
    s.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); s.classList.remove('drop'); void loadFiles([...(e.dataTransfer?.files ?? [])], c); });
    strips.append(s);
  }

  // Effect returns
  const ret = (title: string, key: string, other: string, otherId: string, colour: string, muteKey: string) => {
    const s = el('section', 'strip return'); s.setAttribute('aria-label', `${title} return`);
    const m = vu(title); meters.push(m);
    s.append(m.node, group(`Into ${other}`, row(knob(desk, otherId, { label: 'Send', name: `${title} into ${other}`, colour, size: 'mid', format: pct }))),
      toggle(desk, `${key}.mute`, 'Mute', `${title} mute`, muteKey, 'mute'), fader(desk, `${key}.level`, `${title} level`), el('div', 'dymo', title));
    return s;
  };
  strips.append(ret('Echo', 'echo', 'spring', 'echo.toSpring', BLUE, '6'), ret('Spring', 'spring', 'echo', 'spring.toEcho', AMBER, '7'));

  // Effects rack
  const rack = el('section', 'rack'); rack.setAttribute('aria-label', 'Effects');
  const big = el('section', 'unit big');
  const bigKnob = knob(desk, 'knob.step', { label: '', name: 'Big Knob high-pass filter', colour: RED, size: 'huge', steps: 11, format: (v) => { const f = KNOB_STEPS[Math.round(v)]; return !f ? 'Out' : f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`; } });
  const scale = el('div', 'scale'); scale.setAttribute('aria-hidden', 'true');
  KNOB_STEPS.forEach((f, i) => { const t = el('span', '', !f ? 'out' : f >= 1000 ? `${f / 1000}k` : String(f)), a = (-140 + 280 * i / 11) * Math.PI / 180; t.style.left = `${50 + 50 * Math.sin(a)}%`; t.style.top = `${50 - 50 * Math.cos(a)}%`; scale.append(t); });
  bigKnob.querySelector('.dial')!.append(scale);
  const where = el('select', 'where'); where.id = 'where';
  const whereLab = el('label', 'lab', 'Filter on'); whereLab.htmlFor = 'where';
  const fillWhere = () => { const v = where.value || String(CHANNELS); where.replaceChildren(); [...names, 'Whole mix', 'Echo return'].forEach((n, i) => where.add(new Option(n, String(i)))); where.value = v; };
  fillWhere();
  where.addEventListener('change', () => { desk.set('knob.assign', Number(where.value)); where.blur(); });
  const side = el('div', 'side'); side.append(whereLab, where, knob(desk, 'knob.res', { label: 'Resonance', name: 'Big Knob resonance', colour: BLACK, format: pct }), el('p', 'hint', 'Keys , and . step it'));
  big.append(el('h2', 'dymo', 'Hi pass filter'), row(bigKnob, side));

  const echo = el('section', 'unit');
  const sync = el('div', 'sync'); sync.setAttribute('role', 'group'); sync.setAttribute('aria-label', 'Echo time in step with the tempo');
  const DIV: [string, number][] = [['1/8', 0.5], ['1/8.', 0.75], ['1/4T', 2 / 3], ['1/4', 1], ['1/4.', 1.5]];
  const divs = DIV.map(([t, beats]) => { const b = button(t, '', 'small'); b.addEventListener('click', () => desk.set('echo.time', 60000 / bpm * beats)); sync.append(b); return { b, beats }; });
  const lightDivs = () => divs.forEach(({ b, beats }) => { const on = Math.abs(desk.get('echo.time') - 60000 / bpm * beats) < 1.5; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  echo.append(el('h2', 'dymo', 'Tape echo'), row(
    knob(desk, 'echo.time', { label: 'Time', name: 'Echo time', colour: AMBER, size: 'large', log: true, format: (v) => `${Math.round(v)} ms` }),
    knob(desk, 'echo.feedback', { label: 'Feedback', name: 'Echo feedback', colour: RED, size: 'large', format: (v) => `${pct(v)}%` }),
    knob(desk, 'echo.tone', { label: 'Tone', name: 'Echo tone', colour: BLACK, size: 'mid', log: true, format: (v) => `${(v / 1000).toFixed(1)}k` }),
    knob(desk, 'echo.wow', { label: 'Wow', name: 'Echo wow and flutter', colour: BLACK, size: 'mid', format: pct })),
  sync, momentary(desk, 'echo.push', 'Hold to run away', 'Hold to push echo feedback into self-oscillation', 'Z', 'wide'));
  desk.watch('echo.time', lightDivs);

  const spring = el('section', 'unit');
  const kick = button('Kick the tank', 'X', 'wide');
  const doKick = () => { void desk.kick(); kick.classList.add('on'); setTimeout(() => kick.classList.remove('on'), 120); };
  kick.addEventListener('pointerdown', (e) => { if (!e.button) doKick(); });
  kick.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.repeat) doKick(); });
  spring.append(el('h2', 'dymo', 'Spring reverb'), row(
    knob(desk, 'spring.decay', { label: 'Decay', name: 'Spring decay', colour: BLUE, size: 'large', format: pct }),
    knob(desk, 'spring.tone', { label: 'Tone', name: 'Spring tone', colour: BLACK, size: 'mid', format: pct }), kick));

  const master = el('section', 'unit master');
  const ml = vu('Master left'), mr = vu('Master right'); meters.push(ml, mr);
  const mm = el('div', 'pair'); mm.append(ml.node, mr.node);
  master.append(el('h2', 'dymo', 'Master'), row(mm,
    knob(desk, 'master.drive', { label: 'Tape drive', name: 'Master tape drive', colour: RED, size: 'mid', format: pct }),
    knob(desk, 'master.fader', { label: 'Volume', name: 'Master volume', colour: CREAM, size: 'large', format: pct })));
  rack.append(big, echo, spring, master);
  main.append(strips, rack);
  const foot = el('footer', 'foot'); foot.append(status, el('p', 'ver', `Sound prototype ${__VERSION__}`));
  app.replaceChildren(top, main, foot);

  // Transport behaviour
  const showPlay = () => { play.classList.toggle('on', desk.playing); play.firstElementChild!.textContent = desk.playing ? 'Stop' : 'Play'; };
  const playStop = () => { void desk.play(!desk.playing).then(showPlay); };
  play.addEventListener('click', playStop);
  rewind.addEventListener('click', () => desk.seek(0));
  panic.addEventListener('click', () => desk.panic());
  let scrubbing = false;
  bar.addEventListener('pointerdown', () => { scrubbing = true; });
  bar.addEventListener('change', () => { scrubbing = false; desk.seek(Number(bar.value) / 1000 * length); bar.blur(); });
  const setBpm = (v: number) => {
    if (!(v >= 40 && v <= 200)) return;
    const on = divs.find(({ b }) => b.classList.contains('on'));
    bpm = v; if (on) desk.set('echo.time', 60000 / bpm * on.beats); else lightDivs();
  };
  tempo.addEventListener('change', () => { setBpm(Number(tempo.value)); tempo.value = String(+bpm.toFixed(1)); });
  let taps: number[] = [];
  tap.addEventListener('pointerdown', () => {
    const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
    taps.push(t); taps = taps.slice(-9);
    if (taps.length > 2) { setBpm(60000 * (taps.length - 1) / (t - taps[0])); tempo.value = bpm.toFixed(1); }
  });

  // Loading stems
  load.addEventListener('click', () => { pickFor = 0; picker.multiple = true; picker.click(); });
  picker.addEventListener('change', () => { const f = [...(picker.files ?? [])]; picker.value = ''; void loadFiles(f, pickFor); });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); void loadFiles([...(e.dataTransfer?.files ?? [])], 0); });
  async function loadFiles(files: File[], from: number) {
    if (!files.length) return;
    const room = files.slice(0, CHANNELS - from), notes: string[] = [];
    status.textContent = `Loading ${room.length === 1 ? room[0].name : `${room.length} stems`}…`;
    const done: { c: number; name: string; L: Float32Array; R: Float32Array | null }[] = [];
    for (const [i, f] of room.entries()) {
      try { done.push({ c: from + i, name: f.name.replace(/\.[^.]+$/, ''), ...(await desk.decode(f)) }); }
      catch { notes.push(`${f.name} is not an audio file this browser can read.`); }
    }
    if (done.length) {
      if (demo) { for (let c = 0; c < CHANNELS; c++) { desk.stem(c, null); names[c] = 'Empty'; } demo = false; desk.seek(0); }
      for (const d of done) { desk.stem(d.c, d.L, d.R); names[d.c] = d.name; }
      names.forEach((n, c) => { tapes[c].textContent = n; tapes[c].title = `${n}. Click to load a stem, or drop a file on the strip`; });
      fillWhere();
      notes.unshift(`${done.length} ${done.length === 1 ? 'stem' : 'stems'} loaded. Set the BPM so the echo times fit.`);
    }
    if (files.length > room.length) notes.push(`This prototype has ${CHANNELS} channels, so ${files.length - room.length} not loaded.`);
    status.textContent = notes.join(' ');
  }

  // Keyboard: held keys are throws
  const held: Record<string, string> = { KeyZ: 'echo.push' };
  ECHO_KEYS.forEach((k, c) => { held[`Key${k}`] = `ch${c}.echoThrow`; });
  SPRING_KEYS.forEach((k, c) => { held[`Key${k}`] = `ch${c}.springThrow`; });
  const down = new Set<string>();
  const release = () => { for (const k of down) desk.set(held[k], 0); down.clear(); };
  const flip = (id: string) => desk.set(id, desk.get(id) > 0.5 ? 0 : 1);
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLInputElement && e.target.type === 'number') || e.target instanceof HTMLSelectElement) return;
    const digit = /^(?:Digit|Numpad)([1-7])$/.exec(e.code);
    if (held[e.code]) { if (!e.repeat) { down.add(e.code); desk.set(held[e.code], 1); } }
    else if (e.code === 'Comma' || e.code === 'Period') desk.set('knob.step', desk.get('knob.step') + (e.code === 'Period' ? 1 : -1));
    else if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
    else if (digit) { const n = Number(digit[1]); flip(n <= CHANNELS ? `ch${n - 1}.mute` : n === 6 ? 'echo.mute' : 'spring.mute'); }
    else if (e.code === 'Space') playStop();
    else if (e.code === 'KeyX') doKick();
    else if (e.code === 'Home') desk.seek(0);
    else if (e.code === 'Escape') desk.panic();
    else return;
    e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) e.preventDefault();
    if (down.delete(e.code)) desk.set(held[e.code], 0);
  });
  addEventListener('blur', release);

  desk.onReport = (r) => {
    r.meters.forEach((v, i) => meters[i].feed(i > CHANNELS + 1 ? v * 0.5 : v)); length = r.length;
    const s = r.pos / desk.ctx.sampleRate;
    clock.textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    if (!scrubbing) bar.value = String(length ? r.pos / length * 1000 : 0);
  };
  const frame = () => { for (const m of meters) m.tick(); requestAnimationFrame(frame); };
  frame();

  // A starting balance that already sounds like something
  for (const [id, v] of [['ch2.echo', 0.18], ['ch2.spring', 0.2], ['ch0.spring', 0.06], ['ch4.echo', 0.35], ['ch4.spring', 0.25], ['ch3.pan', -0.35], ['ch2.pan', 0.3]] as const) desk.set(id, v);
  setBpm(LOOP_BPM); desk.set('echo.time', 60000 / bpm * 0.75);
  await new Promise((r) => setTimeout(r, 30));
  renderTestLoop(desk.ctx.sampleRate).forEach((s, c) => desk.stem(c, s));
  status.textContent = 'Press Space to play. Hold Q to T to throw a channel into the echo, A to G for the spring.';
  document.body.dataset.ready = '1';
}

desk.start().then(build).catch((e: unknown) => {
  console.error(e);
  app.replaceChildren(el('p', 'fail', 'The desk could not start its audio engine. Open this page in an up-to-date desktop Chrome and reload.'));
});
