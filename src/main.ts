import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/national-park/latin-600.css';
import '@fontsource/national-park/latin-800.css';
import '@fontsource/permanent-marker/latin-400.css';
import './style.css';
import { Desk } from './audio/host.ts';
import { clearRange, NO_MOVES, type Mode, type Moves, type Pass } from './engine/automation.ts';
import { compact, type Stem } from './audio/compact.ts';
import type { Cover } from './export/cover.ts';
import { noTags, stemWav, type Tags } from './export/files.ts';
import { RIDDIMS, riddim, type Riddim } from './audio/riddims.ts';
import { SWEEPS, WAVES } from './engine/siren.ts';
import { CHANNELS, KNOB_STEPS, PARAMS, PARAM_INDEX } from './engine/params.ts';
import { button, el, fader, knob, momentary, toggle, vu } from './ui/controls.ts';
import { ask, exportDialog, keysDialog } from './ui/dialogs.ts';
import { FORMAT, packMoves, parseProject, type Project } from './project/format.ts';
import { forget, recents, remember, reopen, type Recent } from './project/recent.ts';
import { Store } from './project/store.ts';
import { readZip, writeZip } from './project/zip.ts';
import { Heat } from './engine/heat.ts';
import { riddimPicker } from './ui/picker.ts';
import { charm } from './ui/charm.ts';
import { smoke } from './ui/smoke.ts';
import { midiPanel } from './ui/midi.ts';
import { moveName, movesPanel } from './ui/moves.ts';
import { tapeDeck } from './ui/tape.ts';
import { timeline, type Section, type View } from './ui/timeline.ts';

declare const __VERSION__: string;
const desk = new Desk();
const app = document.querySelector<HTMLElement>('#app')!;
const pct = (v: number) => `${Math.round(v * 100)}`;
const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(0)} dB`;
const RED = '#a3231b', AMBER = '#b8611a', BLUE = '#2c5a80', CREAM = '#6d716f', BLACK = '#17191a';
const ECHO_KEYS = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I'], SPRING_KEYS = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K'];

let bpm = RIDDIMS[0].bpm, preset: string | null = null;
const names: string[] = new Array(CHANNELS).fill('Empty');
/** Length of the user's own stem on each channel; 0 is empty. */
const seconds: number[] = new Array(CHANNELS).fill(0);

/** "Song_01_Kick.wav", "Song_02_Bass.wav" become "Kick", "Bass". */
function tidyNames(files: string[]): string[] {
  const base = files.map((f) => f.replace(/\.[^.]+$/, ''));
  let cut = 0;
  if (base.length > 1) {
    while (base.every((b) => b[cut] !== undefined && b[cut].toLowerCase() === base[0][cut].toLowerCase())) cut++;
    while (cut > 0 && !/[\s_\-.]/.test(base[0][cut - 1])) cut--;
  }
  return base.map((b) => b.slice(cut).replace(/^[\d\s_\-.]+(?=\D)/, '').replace(/_/g, ' ').trim() || b);
}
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
  const view: View = { length: 0, pos: 0, rate: desk.ctx.sampleRate, bpm, barOne: 0, start: 0, end: 0, section: null, recording: false, playing: false, loop: true, punch: false, marks: [] };
  const line = timeline(view, (s) => desk.seek(s), (s) => setSection(s), () => panel.repaint());
  // Recording
  const armed = new Set(PARAMS.map((p) => p.group)), arms = new Map<string, HTMLButtonElement>();
  let recording = false, mode: Mode = 'touch', punch = false, looping = true;
  const armButton = (group: string, name: string) => {
    const b = el('button', 'arm'); b.type = 'button'; b.setAttribute('aria-label', `Arm ${name} for recording`); b.title = 'Record this one. Shift-click: only this one';
    b.addEventListener('click', (e) => { if (e.shiftKey) { armed.clear(); armed.add(group); } else if (!armed.delete(group)) armed.add(group); sendRec(); });
    arms.set(group, b); return b;
  };
  const tempo = el('input', 'tempo'); tempo.type = 'number'; tempo.min = '40'; tempo.max = '200'; tempo.step = '0.1'; tempo.value = String(bpm); tempo.id = 'bpm';
  const tempoLab = el('label', 'tempoLab', 'BPM'); tempoLab.htmlFor = 'bpm';
  const tap = button('Tap');
  const load = button('Load stems'), newB = button('New'), openB = button('Open'), saveB = button('Save', 'Ctrl S'), expB = button('Export');
  saveB.title = 'Shift-click: save as a new file';
  const picks = riddimPicker(RIDDIMS, (r) => void playRiddim(r), { list: recents, open: (r) => void openRecent(r), forget: (r) => forget(r.id) });
  const picker = el('input'); picker.type = 'file'; picker.accept = 'audio/*'; picker.multiple = true; picker.hidden = true;
  const panic = button('Kill all sound', 'Esc', 'panic');
  const status = el('p', 'status', 'Building the test loop…'); status.setAttribute('role', 'status');
  top.append(h1, play, rewind, panic, tempoLab, tempo, tap, el('span', 'sep'), picks.toggle, load, newB, openB, saveB, expB, picker);

  const bar2 = el('div', 'recbar'); bar2.setAttribute('role', 'group'); bar2.setAttribute('aria-label', 'Recording moves');
  const recB = button('Record moves', 'P', 'rec'), undoB = button('Undo pass', 'Ctrl Z', 'small'), redoB = button('Redo', 'Ctrl Y', 'small');
  const MODES: [Mode, string, string][] = [['touch', 'Touch', 'Records while you hold a control, then returns to the earlier moves'], ['latch', 'Latch', 'Keeps recording a control from first touch until you stop'], ['write', 'Write', 'Replaces everything on the armed channels']];
  const modeBox = el('div', 'modes'); modeBox.setAttribute('role', 'group'); modeBox.setAttribute('aria-label', 'Recording mode');
  const modeB = MODES.map(([m, t, tip]) => { const b = button(t, '', 'small'); b.title = tip; b.addEventListener('click', () => { mode = m; sendRec(); status.textContent = `${t}: ${tip.charAt(0).toLowerCase()}${tip.slice(1)}.`; }); modeBox.append(b); return b; });
  const allB = button('Arm all', '', 'small'), noneB = button('Arm none', '', 'small');
  const loop = button('Loop', 'L', 'small'), fromB = button('Start', 'N', 'small'), toB = button('End', 'M', 'small'), punchB = button('Punch', 'O', 'small'), clearB = button('No section', '', 'small'), oneB = button('Bar 1 is here', '', 'small');
  punchB.title = 'Record only inside the section'; fromB.title = 'Section starts at the playhead'; toB.title = 'Section ends at the playhead'; oneB.title = 'Line the bar numbers up with the music';
  bar2.append(recB, modeBox, allB, noneB, undoB, redoB, el('span', 'sep'), el('span', 'cap2', 'Section'), fromB, toB, loop, punchB, clearB, oneB);
  const main = el('main', 'desk');
  const strips = el('section', 'strips'); strips.setAttribute('aria-label', 'Channels');
  const tapes: HTMLElement[] = [];
  let pickFor = -1;

  for (let c = 0; c < CHANNELS; c++) {
    const id = (n: string) => `ch${c}.${n}`, nm = () => `Channel ${c + 1}`;
    const s = el('section', 'strip'); s.setAttribute('aria-label', nm());
    const m = vu(nm()); meters.push(m);
    const tape = el('button', 'tape', names[c]); tape.type = 'button'; tape.title = 'Click to load a stem, or drop a file on the strip';
    tape.addEventListener('click', () => { pickFor = c; picker.multiple = false; picker.click(); });
    tapes.push(tape);
    s.append(m.node,
      group('', row(
        knob(desk, id('gain'), { label: 'Gain', name: `${nm()} input gain`, colour: RED, format: db }),
        knob(desk, id('filter'), { label: 'Filter', name: `${nm()} filter`, colour: CREAM, format: (v) => Math.abs(v) < 0.02 ? 'Off' : `${v < 0 ? 'Lo pass' : 'Hi pass'} ${Math.round(Math.abs(v) * 100)}` }),
        knob(desk, id('pan'), { label: 'Pan', name: `${nm()} pan`, colour: CREAM, format: (v) => Math.abs(v) < 0.02 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}` }))),
      group('', row(
        knob(desk, id('low'), { label: 'Low', name: `${nm()} low`, colour: BLACK, format: db }),
        knob(desk, id('mid'), { label: 'Mid', name: `${nm()} mid`, colour: BLACK, format: db }),
        knob(desk, id('high'), { label: 'High', name: `${nm()} high`, colour: BLACK, format: db }))),
      group('Echo', row(knob(desk, id('echo'), { label: 'Send', name: `${nm()} echo send`, colour: AMBER, size: 'mid', format: pct }),
        momentary(desk, id('echoThrow'), 'Throw', `${nm()} throw into echo`, ECHO_KEYS[c], 'throw amber'))),
      group('Spring', row(knob(desk, id('spring'), { label: 'Send', name: `${nm()} spring send`, colour: BLUE, size: 'mid', format: pct }),
        momentary(desk, id('springThrow'), 'Throw', `${nm()} throw into spring`, SPRING_KEYS[c], 'throw blue'))),
      row(toggle(desk, id('pre'), 'Pre', `${nm()} sends ignore mute and fader`, '', 'small'),
        toggle(desk, id('solo'), 'Solo', `${nm()} solo`, '', 'small solo'), armButton(`ch${c}`, nm())),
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
    s.append(m.node, group(`Into ${other}`, row(knob(desk, otherId, { label: 'Send', name: `${title} into ${other}`, colour, size: 'mid', format: pct }), armButton(key, title))),
      toggle(desk, `${key}.mute`, 'Mute', `${title} mute`, muteKey, 'mute'), fader(desk, `${key}.level`, `${title} level`), el('div', 'dymo', title));
    return s;
  };
  const returns = el('div', 'returns'), pairs = el('div', 'pairs');
  pairs.append(ret('Echo', 'echo', 'spring', 'echo.toSpring', BLUE, '9'), ret('Spring', 'spring', 'echo', 'spring.toEcho', AMBER, '0'));
  strips.append(returns);

  // Effects rack
  const rack = el('section', 'rack'); rack.setAttribute('aria-label', 'Effects');
  const big = el('section', 'unit big');
  const bigKnob = knob(desk, 'knob.step', { label: '', name: 'Big Knob high-pass filter', colour: RED, size: 'huge', steps: 10, format: (v) => { const f = KNOB_STEPS[Math.round(v)]; return !f ? 'Out' : f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`; } });
  const scale = el('div', 'scale'); scale.setAttribute('aria-hidden', 'true');
  KNOB_STEPS.forEach((f, i) => { const line = el('i'); line.style.rotate = `${-120 + 24 * i}deg`; scale.append(line); const t = el('span', '', !f ? 'out' : f >= 1000 ? `${f / 1000}k` : String(f)), a = (-120 + 24 * i) * Math.PI / 180; t.style.left = `${50 + 50 * Math.sin(a)}%`; t.style.top = `${50 - 50 * Math.cos(a)}%`; scale.append(t); });
  bigKnob.querySelector('.dial')!.append(scale);
  const where = el('select', 'where'); where.id = 'where';
  const whereLab = el('label', 'lab', 'Filter on'); whereLab.htmlFor = 'where';
  const phaseOn = el('select', 'where');
  const fillWhere = () => {
    for (const [box, id, places] of [[where, 'knob.assign', ['Whole mix', 'Echo return']], [phaseOn, 'phaser.assign', ['Whole mix', 'Echo return', 'Spring return']]] as const) {
      box.replaceChildren(...[...names, ...places].map((n, i) => new Option(n === 'Empty' ? `Channel ${i + 1}` : n, String(i)))); box.value = String(desk.get(id));
    }
  };
  /** A drop-down that is also a recordable control. */
  const choice = (box: HTMLSelectElement, id: string, name: string) => {
    box.dataset.id = id; box.setAttribute('aria-label', name); desk.watch(id, (v) => { box.value = String(v); });
    box.addEventListener('change', () => { desk.set(id, Number(box.value)); box.blur(); });
    return box;
  };
  fillWhere();
  choice(where, 'knob.assign', 'Filter on'); choice(phaseOn, 'phaser.assign', 'Phaser on');
  const side = el('div', 'side'); side.append(whereLab, where, knob(desk, 'knob.res', { label: 'Resonance', name: 'Big Knob resonance', colour: BLACK, format: pct }), el('p', 'hint', 'Keys , and . step it'));
  const bigHead = el('div', 'head'); bigHead.append(el('h2', 'dymo', 'Hi pass filter'), armButton('knob', 'the hi pass filter'));
  const beads = charm(); big.append(beads.node);
  big.append(bigHead, row(bigKnob, side));

  const echo = el('section', 'unit');
  const sync = el('div', 'sync'); sync.setAttribute('role', 'group'); sync.setAttribute('aria-label', 'Echo time in step with the tempo');
  const DIV: [string, number][] = [['1/8', 0.5], ['1/8.', 0.75], ['1/4T', 2 / 3], ['1/4', 1], ['1/4.', 1.5]];
  const divs = DIV.map(([t, beats]) => { const b = button(t, '', 'small'); b.addEventListener('click', () => desk.tap('echo.time', 60000 / bpm * beats)); sync.append(b); return { b, beats }; });
  const lightDivs = () => divs.forEach(({ b, beats }) => { const on = Math.abs(desk.get('echo.time') - 60000 / bpm * beats) < 1.5; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  echo.append(el('h2', 'dymo', 'Tape echo'), row(
    knob(desk, 'echo.time', { label: 'Time', name: 'Echo time', colour: AMBER, size: 'large', log: true, format: (v) => `${Math.round(v)} ms` }),
    knob(desk, 'echo.feedback', { label: 'Feedback', name: 'Echo feedback', colour: RED, size: 'large', format: (v) => `${pct(v)}%` }),
    knob(desk, 'echo.tone', { label: 'Tone', name: 'Echo tone', colour: BLACK, size: 'mid', log: true, format: (v) => `${(v / 1000).toFixed(1)}k` }),
    knob(desk, 'echo.wow', { label: 'Wow', name: 'Echo wow and flutter', colour: BLACK, size: 'mid', format: pct })),
  sync, momentary(desk, 'echo.push', 'Hold to run away', 'Hold to push echo feedback into self-oscillation', 'Z', 'wide'));
  echo.classList.add('echo');
  desk.watch('echo.time', lightDivs);

  const spring = el('section', 'unit');
  const kick = button('Kick the tank', 'X', 'wide'); kick.dataset.id = 'spring.kick';
  const doKick = () => { void desk.kick(); kick.classList.add('on'); setTimeout(() => kick.classList.remove('on'), 120); };
  kick.addEventListener('pointerdown', (e) => { if (!e.button) doKick(); });
  kick.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.repeat) doKick(); });
  spring.append(el('h2', 'dymo', 'Spring reverb'), row(
    knob(desk, 'spring.decay', { label: 'Decay', name: 'Spring decay', colour: BLUE, size: 'large', format: pct }),
    knob(desk, 'spring.tone', { label: 'Tone', name: 'Spring tone', colour: BLACK, size: 'mid', format: pct }), kick));

  const phaser = el('section', 'unit phaser'), pHead = el('div', 'head');
  pHead.append(el('h2', 'dymo', 'Phaser'), toggle(desk, 'phaser.on', 'In', 'Phaser in or out', 'V', 'small in'), phaseOn, armButton('phaser', 'the phaser'));
  phaser.append(pHead, row(
    knob(desk, 'phaser.rate', { label: 'Rate', name: 'Phaser rate', colour: BLACK, size: 'mid', log: true, format: (v) => v < 1 ? `${(1 / v).toFixed(1)} s` : `${v.toFixed(1)} Hz` }),
    knob(desk, 'phaser.depth', { label: 'Depth', name: 'Phaser depth', colour: BLACK, size: 'mid', format: pct }),
    knob(desk, 'phaser.feedback', { label: 'Feedback', name: 'Phaser feedback', colour: BLACK, size: 'mid', format: pct })));

  const siren = el('section', 'unit siren'), sHead = el('div', 'head');
  sHead.append(el('h2', 'dymo', 'Siren'), armButton('siren', 'the siren'));
  const pick = (id: string, name: string, items: string[]) => { const b = el('select', 'where'); items.forEach((t, i) => b.add(new Option(t, String(i)))); return choice(b, id, name); };
  siren.append(sHead, row(
    knob(desk, 'siren.pitch', { label: 'Pitch', name: 'Siren pitch', colour: RED, size: 'mid', log: true, format: (v) => `${Math.round(v)} Hz` }),
    knob(desk, 'siren.rate', { label: 'Rate', name: 'Siren rate', colour: BLACK, size: 'mid', log: true, format: (v) => `${v.toFixed(1)} Hz` }),
    knob(desk, 'siren.depth', { label: 'Depth', name: 'Siren depth', colour: BLACK, size: 'mid', format: pct })),
  row(pick('siren.sweep', 'Siren sweep', SWEEPS), pick('siren.wave', 'Siren sound', WAVES)),
  row(knob(desk, 'siren.level', { label: 'Level', name: 'Siren level', colour: CREAM, format: pct }), knob(desk, 'siren.echo', { label: 'Echo', name: 'Siren echo send', colour: AMBER, format: pct }),
    momentary(desk, 'siren.sound', 'Hold', 'Hold to sound the siren', 'C', 'wide')));
  returns.append(pairs, siren);

  const master = el('section', 'unit master');
  const ml = vu('Master left'), mr = vu('Master right'); meters.push(ml, mr);
  const mm = el('div', 'pair'); mm.append(ml.node, mr.node);
  const mHead = el('div', 'head'); mHead.append(el('h2', 'dymo', 'Master'), armButton('master', 'the master'));
  // The meters live in the bridge, above everything else on that side
  const bridge = el('div', 'bridge'); bridge.append(mm, el('div', 'plate', 'DanskDubber'));
  master.append(mHead, row(
    knob(desk, 'master.comp', { label: 'Squeeze', name: 'Master compressor', colour: BLUE, size: 'mid', format: pct }),
    knob(desk, 'master.drive', { label: 'Tape', name: 'Master tape drive', colour: RED, size: 'mid', format: pct }),
    knob(desk, 'master.fader', { label: 'Volume', name: 'Master volume', colour: CREAM, size: 'large', format: pct })));
  rack.append(bridge, big, phaser, echo, spring, master);
  main.append(strips, rack);
  const foot = el('footer', 'foot'); const load01 = el('span', 'load'), ver = el('p', 'ver'); const keysB = button('Keys', '?', 'small'); keysB.addEventListener('click', keysDialog);
  ver.append(load01, `Version ${__VERSION__}`); ver.append(keysB);
  foot.append(status, ver);
  const panel = movesPanel(view, (i) => clearMoves([i]));
  const body = el('div', 'console'); body.append(main, el('div', 'armrest'));
  const deck = tapeDeck(view, line.wire, (c) => ({ outline: desk.outlines[c], name: names[c], heard: desk.get(`ch${c}.mute`) < 0.5 && (desk.get(`ch${c}.solo`) > 0.5 || !Array.from({ length: CHANNELS }, (_, i) => desk.get(`ch${i}.solo`)).some((x) => x > 0.5)) }));
  desk.onOutline = deck.renew;
  // On wide displays the page may scroll, so the desk keeps its full size and the tape is tall. On narrower ones the faders and big knobs give way.
  const roomy = () => innerWidth >= 1500;
  const tapeB = button('Tape', '', 'small'); tapeB.title = 'Show or hide the tape'; line.tools.append(tapeB);
  let reels = roomy() || innerHeight > 1040; try { const x = localStorage.getItem('danskdubber.tape'); if (x) reels = x === '1'; } catch { /* no memory here */ }
  const arrange = () => {
    const h = innerHeight, wide = roomy(), slim = reels && !wide && h < 1050, tall = reels && !wide ? slim ? 74 : 142 : 0, root = document.documentElement;
    deck.node.hidden = !reels; tapeB.classList.toggle('on', reels); tapeB.setAttribute('aria-pressed', String(reels));
    root.classList.toggle('slim', slim); root.classList.toggle('roomy', wide); root.classList.toggle('short', h - tall <= 1110); root.classList.toggle('tiny', h <= 860); root.style.setProperty('--deck', `${tall}px`);
  };
  tapeB.addEventListener('click', () => { reels = !reels; try { localStorage.setItem('danskdubber.tape', reels ? '1' : '0'); } catch { /* fine */ } arrange(); });
  addEventListener('resize', arrange); arrange();
  // The wheel turns whatever it starts on. If it starts on the bare desk it scrolls the page, and a knob that happens to pass under the pointer is left alone.
  let spun = -1e9, scrolling = false;
  addEventListener('wheel', (e) => {
    if (e.timeStamp - spun > 350) scrolling = !(e.target as Element).closest?.('[data-id], .time, .oxide');
    spun = e.timeStamp; if (scrolling) e.stopPropagation();
  }, { capture: true, passive: true });
  app.replaceChildren(top, line.node, deck.node, bar2, body, foot, panel.node);

  // Passes: what each recording changed, for undo and redo
  let done: Pass[] = [], undone: Pass[] = [];
  const lanesChanged = () => {
    view.marks = [...desk.lanes.values()].flatMap((m) => m.t).sort((a, b) => a - b);
    panel.show(desk.lanes, (i) => desk.base[i], names);
    for (const e of app.querySelectorAll<HTMLElement>('[data-id]')) e.classList.toggle('moves-on', !!desk.lanes.get(PARAM_INDEX.get(e.dataset.id!)!)?.t.length);
    undoB.disabled = !done.length; redoB.disabled = !undone.length;
  };
  const addPass = (p: Pass) => { done.push(p); undone = []; touch(); };
  const showNames = () => { names.forEach((n, c) => { tapes[c].textContent = n; tapes[c].title = `${n}. Click to load a stem, or drop a file on the strip`; }); fillWhere(); };
  let busy = false, refit = true;
  const describe = (p: Pass) => { const n = p.after.map(([i]) => moveName(i, names)); return n.length > 3 ? `${n.slice(0, 2).join(', ')} and ${n.length - 2} more` : n.join(', '); };
  const undo = () => {
    if (recording && desk.playing) { status.textContent = 'Stop first, then undo the pass.'; return; }
    const p = done.pop(); if (!p) return;
    undone.push(p); touch(); desk.putLanes(p.before); lanesChanged(); status.textContent = `Undone: ${describe(p)}`;
  };
  const redo = () => {
    if (recording && desk.playing) { status.textContent = 'Stop first, then redo the pass.'; return; }
    const p = undone.pop(); if (!p) return;
    done.push(p); touch(); desk.putLanes(p.after); lanesChanged(); status.textContent = `Redone: ${describe(p)}`;
  };
  undoB.addEventListener('click', undo); redoB.addEventListener('click', redo);
  function clearMoves(which: number[]) {
    if (recording && desk.playing) { status.textContent = 'Stop first, then clear moves.'; return; }
    const p: Pass = { before: [], after: [] };
    for (const i of which) {
      const m = desk.lanes.get(i) ?? NO_MOVES, s = view.section, next: Moves = s ? clearRange(i, m, desk.base[i], s.from, s.to) : NO_MOVES;
      if (next.t.join() === m.t.join() && next.v.join() === m.v.join()) continue;
      p.before.push([i, m]); p.after.push([i, next]);
    }
    if (!p.after.length) { status.textContent = 'There are no moves to clear in this section. Press No section to clear the whole song.'; return; }
    addPass(p); desk.putLanes(p.after); lanesChanged();
    status.textContent = `Cleared ${view.section ? 'in the section' : 'for the whole song'}: ${describe(p)}`;
  }
  const mark = (b: HTMLButtonElement, on: boolean) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };
  function sendRec() {
    desk.record(recording, mode, armed); view.recording = recording;
    mark(recB, recording); modeB.forEach((b, n) => mark(b, MODES[n][0] === mode)); arms.forEach((b, g) => mark(b, armed.has(g)));
    document.body.classList.toggle('recording', recording);
  }
  const setRec = (on: boolean) => {
    recording = on; sendRec();
    if (on) status.textContent = !armed.size ? 'Nothing is armed. Press a red arm button to choose what to record.' : desk.playing ? 'Recording your moves.' : 'Ready. Press Space and your moves are recorded.';
  };
  recB.addEventListener('click', () => setRec(!recording));
  allB.addEventListener('click', () => { arms.forEach((_, g) => armed.add(g)); sendRec(); });
  noneB.addEventListener('click', () => { armed.clear(); sendRec(); });
  const sendSection = () => {
    const s = view.section; view.loop = looping; view.punch = punch && !!s;
    desk.loop(looping); desk.section(s?.from ?? 0, s?.to ?? 0, looping, punch);
    mark(loop, looping); mark(punchB, punch); clearB.disabled = !s; panel.repaint(); touch();
  };
  function setSection(s: Section | null) { view.section = s; if (!s) punch = false; sendSection(); }
  const beatAt = () => { const b = 60 / bpm * view.rate; return Math.min(view.length, Math.max(0, Math.round(view.barOne + Math.round((view.pos - view.barOne) / b) * b))); };
  const setFrom = () => { const a = beatAt(), s = view.section; setSection({ from: a, to: s && s.to > a ? s.to : view.length }); };
  const setTo = () => { const b = beatAt(), s = view.section; if (b > 0) setSection({ from: s && s.from < b ? s.from : 0, to: b }); };
  const setPunch = () => { if (!view.section) { status.textContent = 'Drag on the timeline to choose a section first, then press Punch.'; return; } punch = !punch; sendSection(); };
  fromB.addEventListener('click', setFrom); toB.addEventListener('click', setTo); punchB.addEventListener('click', setPunch);
  clearB.addEventListener('click', () => setSection(null)); oneB.addEventListener('click', () => { view.barOne = Math.round(view.pos); touch(); status.textContent = 'Bar 1 now starts at the playhead.'; });
  // Projects. `dirty` is about the saved file; the autosaved session is separate and always current.
  type Source = { blob: Blob; original: string; key?: string };
  const sources: (Source | null)[] = new Array(CHANNELS).fill(null);
  let title = 'Untitled', handle: FileSystemFileHandle | null = null, dirty = false, quiet = true, timer: ReturnType<typeof setTimeout> | undefined;
  let tags = noTags(), cover: { blob: Blob; type: Cover['type']; key?: string } | null = null; // for the exported MP3
  const store = await Store.open();
  /** Is there anything here the user would miss? Turning knobs on a ready-made riddim does not count. */
  const worth = () => view.marks.length > 0 || sources.some((x) => x !== null);
  const named = (t: string) => { title = t; picks.name(t, dirty && worth()); document.title = `${t} · DanskDubber`; };
  /** Something worth saving has changed. */
  function touch() {
    if (quiet) return;
    dirty = true; named(title);
    if (store) { clearTimeout(timer); timer = setTimeout(() => void autosave(), 1200); }
  }
  desk.onEdit = touch;
  const coverFile = () => cover ? `cover.${cover.type === 'image/png' ? 'png' : 'jpg'}` : '';
  const snapshot = (file: (c: number, s: Source) => string, pic = coverFile()): Project => ({
    app: 'DanskDubber', format: FORMAT, version: __VERSION__, name: title, rate: view.rate, bpm, barOne: view.barOne, section: view.section, loop: looping, preset, names: [...names],
    stems: sources.flatMap((s, c) => s ? [{ channel: c, file: file(c, s), original: s.original }] : []),
    controls: Object.fromEntries(PARAMS.filter((d) => d.kind !== 'trigger' && d.kind !== 'hold').map((d) => [d.id, desk.base[PARAM_INDEX.get(d.id)!]])),
    moves: packMoves(desk.lanes), tags, cover: cover && pic ? { file: pic, type: cover.type } : null,
  });
  async function autosave() {
    if (!store || quiet) return;
    try { await store.save(JSON.stringify({ ...snapshot((_, s) => s.key ?? '', cover?.key), dirty }), new Set([...sources, cover].flatMap((s) => s?.key ?? []))); }
    catch { status.textContent = 'Autosave ran out of space in the browser. Save the project to a file to keep it safe.'; }
  }
  const halt = async () => { if (desk.playing) { await desk.play(false); showPlay(); } if (recording) setRec(false); };
  const readable = async (b: Blob) => { try { await b.slice(0, 1).arrayBuffer(); return true; } catch { return false; } };
  /** A stem whose file has gone is still on the desk, so write it out again from there. */
  async function rescue(): Promise<string[]> {
    const lost: number[] = [];
    for (const [c, s] of sources.entries()) if (s && !await readable(s.blob)) lost.push(c);
    if (!lost.length) return [];
    const audio = await desk.lend(), out: string[] = [];
    for (const c of lost) {
      const a = audio[c], s = sources[c]!; if (!a) throw new Error(`${s.original} can no longer be read. Load it again on its strip, then save.`);
      sources[c] = { original: s.original.replace(/\.[^.]+$/, '') + '.wav', ...await keep(new Blob([stemWav(a, view.rate)])) }; out.push(names[c]);
    }
    return out;
  }
  async function save(as = false): Promise<boolean> {
    if (busy) return false;
    await halt();
    const file = `${title.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Untitled'}.dub`;
    const was = title; let to = as ? null : handle, note = ''; // only kept once something has been written to it
    try {
      if (!to && 'showSaveFilePicker' in window) {
        to = await (window as unknown as { showSaveFilePicker(o: object): Promise<FileSystemFileHandle> }).showSaveFilePicker({ suggestedName: file, types: [{ description: 'DanskDubber project', accept: { 'application/x-danskdubber': ['.dub'] } }] });
      }
      busy = true; status.textContent = 'Saving…';
      const saved = await rescue(); if (saved.length) note = ` The working copy of ${saved.join(' and ')} had gone missing, so it was saved from the desk’s memory instead.`;
      if (to) title = to.name.replace(/\.dub$/i, '');
      const path = (c: number, s: Source) => `stems/${c + 1} ${s.original.replace(/[\\/]/g, '-')}`;
      const zip = await writeZip([{ name: 'project.json', blob: new Blob([JSON.stringify(snapshot(path))]) }, ...sources.flatMap((s, c) => s ? [{ name: path(c, s), blob: s.blob }] : []), ...(cover ? [{ name: coverFile(), blob: cover.blob }] : [])]);
      if (to) try {
        const w = await to.createWritable(); await w.write(zip); await w.close(); handle = to;
        // Without autosave the stems may live inside the file just replaced, so read them from the new one.
        if (!store) { const now = await readZip(await to.getFile()); sources.forEach((s, c) => { const b = s && now.get(path(c, s)); if (s && b) s.blob = b; }); }
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        console.warn(e); handle = null; download(zip, `${title}.dub`); dirty = false; named(title); void autosave();
        status.textContent = `Chrome could not write to the place you chose, so ${title}.dub is in your downloads instead.${note}`; return true;
      } else download(zip, file);
      dirty = false; named(title); void autosave(); if (handle) void remember(handle);
      status.textContent = `Saved ${title}.dub.${note}`;
      return true;
    } catch (e) {
      title = was;
      if ((e as Error).name !== 'AbortError') { status.textContent = `Not saved. ${(e as Error).name === 'NotReadableError' ? 'One of the stem files has been moved or changed since you loaded it. Load it again, then save.' : (e as Error).message}`; }
      return false;
    } finally { busy = false; }
  }
  const download = (b: Blob, name: string) => { const a = el('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
  /** True when it is fine to replace what is on the desk. */
  const mayLeave = async () => {
    if (!dirty || !worth()) return true;
    const a = await ask('Save your changes?', `${title} has changes that are not in a project file.`, 'Cancel', 'Don’t save', 'Save');
    return a === 'Save' ? save() : a === 'Don’t save';
  };
  /** Put a project on the desk. find: where its stems are. */
  /** Synthesise a ready-made riddim a stem at a time, so whatever is playing carries on meanwhile. */
  async function band(id: string): Promise<Stem[]> {
    const r = riddim(id)!, out: Stem[] = [], it = r.render(view.rate);
    for (;;) {
      status.textContent = `${r.name}: ${out.length < CHANNELS ? `bringing in the ${r.stems[out.length].toLowerCase()}` : 'ready'}…`;
      await new Promise((ok) => setTimeout(ok, 20));
      const n = it.next(); if (n.done) return out;
      out.push(compact(n.value, null, view.rate));
    }
  }
  async function apply(p: Project, find: (file: string) => Promise<Blob | null | undefined>, stored: boolean) {
    busy = true;
    const missing: string[] = [];
    try {
      const tune = p.preset ? await band(p.preset) : [];
      await halt(); quiet = true;
      desk.putLanes([...desk.lanes.keys()].map((i) => [i, NO_MOVES])); desk.lanes.clear(); done = []; undone = []; desk.panic(); desk.seek(0);
      for (let c = 0; c < CHANNELS; c++) { desk.stem(c, null); sources[c] = null; seconds[c] = 0; }
      tags = { ...p.tags }; const pic = p.cover ? await find(p.cover.file) : null; cover = pic ? await holdCover(new Blob([await pic.arrayBuffer()], { type: p.cover!.type }), p.cover!.type, stored ? p.cover!.file : undefined) : null;
      preset = p.preset; bpm = view.bpm = p.bpm; tempo.value = String(+bpm.toFixed(1)); view.barOne = p.barOne;
      p.names.forEach((n, c) => { names[c] = n; }); showNames();
      for (const d of PARAMS) if (d.kind !== 'trigger') desk.set(d.id, p.controls[d.id] ?? d.def);
      tune.forEach((s, c) => desk.stem(c, s));
      for (const [n, s] of p.stems.entries()) {
        status.textContent = `Loading ${n + 1} of ${p.stems.length}: ${s.original}`;
        try {
          const b = await find(s.file); if (!b) throw new Error();
          const stem = await desk.decode(b);
          seconds[s.channel] = stem.seconds; desk.stem(s.channel, stem);
          sources[s.channel] = { original: s.original, ...(stored ? { blob: b, key: s.file } : await keep(b)) };
        } catch { missing.push(s.original); }
      }
      desk.putLanes(Object.entries(p.moves).map(([id, m]) => [PARAM_INDEX.get(id)!, m]));
      showNames(); lanesChanged(); lightDivs(); looping = p.loop; setSection(p.section); refit = true;
    } finally { busy = false; quiet = false; }
    return missing.length ? ` Your settings are here, but the audio for ${missing.join(', ')} is missing. Load it again on its own strip.` : '';
  }
  /** The picture itself stays in memory, being small. The stored copy is only for the next visit. */
  async function holdCover(blob: Blob, type: Cover['type'], key?: string) { return { blob, type, key: key ?? (await keep(blob)).key }; }
  async function keep(b: Blob): Promise<{ blob: Blob; key?: string }> { try { if (store) return await store.keep(b); } catch { /* storage full: use the file itself */ } return { blob: b }; }
  async function openProject(f: File, h: FileSystemFileHandle | null) {
    if (busy) return;
    try {
      const files = await readZip(f), json = files.get('project.json');
      if (!json) throw new Error('This is not a DanskDubber project.');
      const p = parseProject(await json.text(), view.rate);
      if (!await mayLeave()) return;
      const note = await apply(p, async (n) => files.get(n), false);
      handle = h; dirty = !!note; named(f.name.replace(/\.dub$/i, '')); void autosave(); if (h) void remember(h);
      status.textContent = `Opened ${title}.${note}`;
    } catch (e) { status.textContent = `Could not open ${f.name}. ${(e as Error).message}`; }
  }
  const projPick = el('input'); projPick.type = 'file'; projPick.accept = '.dub'; projPick.hidden = true; top.append(projPick);
  projPick.addEventListener('change', () => { const f = projPick.files?.[0]; projPick.value = ''; if (f) void openProject(f, null); });
  const open = async () => {
    if (!('showOpenFilePicker' in window)) { projPick.click(); return; }
    try {
      const [h] = await (window as unknown as { showOpenFilePicker(o: object): Promise<FileSystemFileHandle[]> }).showOpenFilePicker({ types: [{ description: 'DanskDubber project', accept: { 'application/x-danskdubber': ['.dub'] } }] });
      await openProject(await h.getFile(), h);
    } catch { /* closed without choosing */ }
  };
  /** A clean desk: a ready-made riddim with its own settings, or nothing at all. */
  const fresh = (r: Riddim | null): Project => ({ app: 'DanskDubber', format: FORMAT, version: __VERSION__, name: r?.name ?? 'Untitled', rate: view.rate, bpm: r?.bpm ?? 72, barOne: 0, section: null, loop: !!r, preset: r?.id ?? null,
    names: r ? [...r.stems] : new Array<string>(CHANNELS).fill('Empty'), stems: [], tags: noTags(), cover: null, controls: r ? { ...r.mix, 'echo.time': 60000 / r.bpm * r.echo } : {}, moves: {} });
  async function playRiddim(r: Riddim) {
    if (busy || !await mayLeave()) return;
    const going = desk.playing;
    await apply(fresh(r), async () => null, false); handle = null; dirty = false; named(r.name); void autosave();
    status.textContent = `${r.name}. ${r.style}, ${r.bpm} BPM. ${going ? 'Dub it!' : 'Press Space to play.'}`;
    if (going) { await desk.play(true); showPlay(); }
  }
  async function openRecent(r: Recent) {
    if (busy) return;
    let f: File;
    try { f = await reopen(r); } catch (e) { status.textContent = (e as Error).name === 'NotFoundError' ? `${r.name} is no longer where it was saved. Use Open to find it, or take it off the list.` : `Could not open ${r.name}. ${(e as Error).message}`; return; }
    await openProject(f, r.handle);
  }
  newB.addEventListener('click', async () => { if (busy || !await mayLeave()) return; await apply(fresh(null), async () => null, false); handle = null; dirty = false; named('Untitled'); void autosave(); status.textContent = 'Empty desk. Load your stems, or choose a riddim from the list at the top.'; });
  openB.addEventListener('click', () => void open());
  saveB.addEventListener('click', (e) => void save(e.shiftKey));
  expB.addEventListener('click', async () => {
    if (busy) return; await halt();
const start = { ...tags, title: tags.title || (preset || title === 'Untitled' ? `${title} Dub` : title) };
    const details = async (t: Tags, c: Pick<Cover, 'blob' | 'type'> | null) => { // saved with the project, so they need typing only once
      const same = c?.blob === cover?.blob; if (same && JSON.stringify(t) === JSON.stringify(tags)) return;
      tags = t; if (!same) cover = c ? await holdCover(c.blob, c.type) : null; touch();
    };
    exportDialog(start, cover, bpm, details, async (o, progress, cancelled) => {
      const { blob, seconds: s } = await desk.export(o, progress, cancelled);
      const name = `${[o.tags.artist, o.tags.title].filter(Boolean).join(' - ').replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Dub'}.${o.format}`;
      download(blob, name);
      return `${name} is ready: ${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}, ${(blob.size / 1e6).toFixed(1)} MB. It is in your downloads.`;
    });
  });
  addEventListener('beforeunload', (e) => { if (busy || (dirty && !store)) e.preventDefault(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) { clearTimeout(timer); void autosave(); } });

  // Transport behaviour
  const showPlay = () => { play.classList.toggle('on', desk.playing); play.firstElementChild!.textContent = desk.playing ? 'Stop' : 'Play'; };
  const playStop = () => { void desk.play(!desk.playing).then(showPlay); };
  play.addEventListener('click', playStop);
  const setLoop = (on: boolean) => { looping = on; sendSection(); };
  loop.addEventListener('click', () => setLoop(!looping));
  setLoop(true); sendRec();
  rewind.addEventListener('click', () => desk.seek(0));
  panic.addEventListener('click', () => desk.panic());
  const setBpm = (v: number) => {
    if (!(v >= 40 && v <= 200)) return;
    const on = divs.find(({ b }) => b.classList.contains('on'));
    bpm = view.bpm = v; touch(); if (on) desk.set('echo.time', 60000 / bpm * on.beats); else lightDivs();
  };
  tempo.addEventListener('change', () => { setBpm(Number(tempo.value)); tempo.value = String(+bpm.toFixed(1)); });
  let taps: number[] = [];
  const doTap = () => {
    const t = performance.now(); if (taps.length && t - taps[taps.length - 1] > 2000) taps = [];
    taps.push(t); taps = taps.slice(-9);
    if (taps.length > 2) { setBpm(60000 * (taps.length - 1) / (t - taps[0])); tempo.value = bpm.toFixed(1); }
  };
  tap.addEventListener('pointerdown', doTap);

  // MIDI
  const midi = midiPanel(app, { get: (id) => desk.get(id), set: (id, v) => { if (id === 'spring.kick') doKick(); else desk.set(id, v); }, brush: (id, v) => desk.brush(id, v), touch: (id, on, sticky) => desk.touch(id, on, sticky),
    act: (n) => { void desk.ctx.resume(); setTimeout(() => { if (desk.ctx.state !== 'running') status.textContent = 'Click anywhere on the page once to wake the sound. Chrome asks for that after each reload.'; }, 200); ({ play: playStop, start: () => desk.seek(0), stop: () => desk.panic(), tap: doTap, rec: () => setRec(!recording), undo, redo, from: setFrom, to: setTo, loop: () => setLoop(!looping), punch: setPunch } as Record<string, () => void>)[n]?.(); },
  }, {
    play: { node: play, name: 'Play or stop' }, start: { node: rewind, name: 'To start' }, stop: { node: panic, name: 'Kill all sound' }, tap: { node: tap, name: 'Tap tempo' }, rec: { node: recB, name: 'Record moves' }, undo: { node: undoB, name: 'Undo pass' }, redo: { node: redoB, name: 'Redo' },
    from: { node: fromB, name: 'Section start' }, to: { node: toB, name: 'Section end' }, loop: { node: loop, name: 'Loop' }, punch: { node: punchB, name: 'Punch' },
  }, (i) => moveName(i, names), (t) => { status.textContent = t; });
  redoB.after(midi.toggle); foot.after(midi.node);

  // Loading stems
  load.addEventListener('click', () => { pickFor = -1; picker.multiple = true; picker.click(); });
  picker.addEventListener('change', () => { const f = [...(picker.files ?? [])]; picker.value = ''; void loadFiles(f, pickFor); });
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); void loadFiles([...(e.dataTransfer?.files ?? [])], -1); });
  /** from: a channel, or -1 for the desk as a whole. Several files onto the desk replace what is there. */
  async function loadFiles(files: File[], from: number) {
    if (!files.length) return;
    if (files.length === 1 && /\.dub$/i.test(files[0].name)) { void openProject(files[0], null); return; }
    if (busy) { status.textContent = 'Still loading the last stems. Try again in a moment.'; return; }
    busy = true;
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const whole = from < 0 && files.length > 1;
    if (dirty && (preset || whole)) { busy = false; if (!await mayLeave()) return; busy = true; }
    if (from < 0) from = whole || preset ? 0 : Math.max(0, seconds.indexOf(0));
    const room = files.slice(0, CHANNELS - from), notes: string[] = [], labels = tidyNames(room.map((f) => f.name));
    let fresh = !!preset || whole, count = 0;
    for (const [i, f] of room.entries()) {
      status.textContent = `Loading ${i + 1} of ${room.length}: ${f.name}`;
      let stem: Stem;
      try { stem = await desk.decode(f); } catch { notes.push(`${f.name} is not an audio file this browser can read.`); continue; }
      if (fresh) { // only clear the desk once something has actually loaded
        if (desk.playing) { await desk.play(false); showPlay(); }
        for (let c = 0; c < CHANNELS; c++) { desk.stem(c, null); names[c] = 'Empty'; seconds[c] = 0; sources[c] = null; }
        handle = null; tags = noTags(); cover = null; const was = preset; preset = null;
        desk.putLanes([...desk.lanes.keys()].map((i) => [i, NO_MOVES])); done = []; undone = []; view.barOne = 0; setSection(null);
        if (was) { // a riddim's own balance would make no sense on other stems
          for (const d of PARAMS) if (d.kind !== 'trigger') desk.set(d.id, d.def);
          setLoop(false);
        }
        fresh = false; desk.seek(0); view.marks = []; named('Untitled');
      }
      seconds[from + i] = stem.seconds; names[from + i] = labels[i]; count++;
      desk.stem(from + i, stem); sources[from + i] = { original: f.name, ...(await keep(f)) };
    }
    showNames(); lanesChanged(); refit = true; if (count) touch();
    const long = seconds.filter((x) => x > 0), spread = Math.max(...long) - Math.min(...long);
    if (count) notes.unshift(`${count} ${count === 1 ? 'stem' : 'stems'} loaded. Set the BPM so the echo times fit.`);
    if (count && spread > 1) notes.push(`The stems differ in length by ${Math.round(spread)} seconds, so check that they all start at the same point.`);
    if (files.length > room.length) notes.push(`There was no channel free for ${files.length - room.length} of the files.`);
    status.textContent = notes.join(' ');
    busy = false;
  }

  // Keyboard: held keys are throws
  const held: Record<string, string> = { KeyZ: 'echo.push', KeyC: 'siren.sound' };
  ECHO_KEYS.forEach((k, c) => { held[`Key${k}`] = `ch${c}.echoThrow`; });
  SPRING_KEYS.forEach((k, c) => { held[`Key${k}`] = `ch${c}.springThrow`; });
  const down = new Set<string>();
  const letGo = (id: string) => { desk.set(id, 0); desk.touch(id, false); };
  const release = () => { for (const k of down) letGo(held[k]); down.clear(); };
  const flip = (id: string) => desk.set(id, desk.get(id) > 0.5 ? 0 : 1);
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !(e.target instanceof HTMLInputElement)) {
      const k = e.key.toLowerCase();
      if (document.querySelector('dialog')) return;
      if (k === 's') { e.preventDefault(); if (!e.repeat) void save(e.shiftKey); return; }
      if (k === 'o') { e.preventDefault(); void open(); return; }
      if (k === 'z' || k === 'y') { e.preventDefault(); if (k === 'y' || e.shiftKey) redo(); else undo(); return; }
    }
    if (document.querySelector('dialog')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLInputElement && e.target.type === 'number') || e.target instanceof HTMLSelectElement) return;
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if (held[e.code]) { if (!e.repeat) { down.add(e.code); desk.touch(held[e.code], true); desk.set(held[e.code], 1); } }
    else if (e.code === 'Comma' || e.code === 'Period') desk.set('knob.step', desk.get('knob.step') + (e.code === 'Period' ? 1 : -1));
    else if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
    else if (digit) { const n = Number(digit[1]); flip(n <= CHANNELS ? `ch${n - 1}.mute` : n === 9 ? 'echo.mute' : 'spring.mute'); }
    else if (e.code === 'Space') playStop();
    else if (e.code === 'KeyL') setLoop(!looping);
    else if (e.code === 'KeyP') setRec(!recording);
    else if (e.key === '?') keysDialog();
    else if (e.code === 'KeyV') flip('phaser.on');
    else if (e.code === 'KeyB') midi.flip();
    else if (e.code === 'KeyO') setPunch();
    else if (e.code === 'KeyN') setFrom();
    else if (e.code === 'KeyM') setTo();
    else if (e.code === 'KeyX') doKick();
    else if (e.code === 'Home') desk.seek(0);
    else if (e.code === 'Escape') desk.panic();
    else return;
    e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) e.preventDefault();
    if (down.delete(e.code)) letGo(held[e.code]);
  });
  addEventListener('blur', release);

  // Smoke: channels when they overload, the echo when it runs away, the spring when it is hammered
  const haze = smoke(), heats = Array.from({ length: CHANNELS + 2 }, (_, i) => new Heat(i < CHANNELS ? 1 : i === CHANNELS ? 0.8 : 0.75));
  let heardAt = performance.now();
  let writing = '';
  desk.onReport = (r) => {
    const since = performance.now(), gap = Math.min(0.2, (since - heardAt) / 1000); heardAt = since;
    beads.feel(Math.max(r.meters[CHANNELS + 2], r.meters[CHANNELS + 3]));
    heats.forEach((h, i) => { const size = h.feed(r.meters[i], gap); if (size) haze.puff(meters[i].node, size); });
    r.meters.forEach((v, i) => meters[i].feed(i > CHANNELS + 1 ? v * 0.5 : v)); view.pos = r.pos; view.playing = desk.playing;

    if (r.ended) { desk.playing = false; showPlay(); }
    if (r.load !== undefined) { load01.textContent = `Audio load ${Math.round(r.load * 100)}% `; load01.classList.toggle('high', r.load > 0.7); }
    if (r.passes.length) {
      for (const p of r.passes) { for (const [i, m] of p.after) desk.lanes.set(i, m); addPass(p); }
      lanesChanged(); status.textContent = `Recorded: ${describe(r.passes[r.passes.length - 1])}`;
    }
    if (recording && !r.recording && mode === 'write' && r.passes.length) { recording = false; sendRec(); }
    const now = r.writing.join(); if (now !== writing) {
      writing = now; const on = new Set(r.writing.map((i) => PARAMS[i].id));
      for (const e of app.querySelectorAll<HTMLElement>('[data-id]')) e.classList.toggle('writing', on.has(e.dataset.id!));
    }
  };
  const measure = () => {
    const n = desk.length;
    if (n !== view.length) { view.length = n; refit = true; if (n && view.section && view.section.to > n) setSection(null); }
    if (refit && n && !busy) { refit = false; line.fit(); }
  };
  const frame = () => { measure(); for (const m of meters) m.tick(); line.draw(); deck.draw(); panel.playhead(); midi.tick(); haze.draw(performance.now()); beads.tick(performance.now()); requestAnimationFrame(frame); };
  frame();

  // Pick up where the last visit left off, or start with the first riddim
  let note = 'Press Space to play. Press P to record your moves.', restored = false;
  const last = await store?.load().catch(() => null);
  if (last) {
    try {
      const p = parseProject(last, view.rate), missing = await apply(p, (key) => store!.get(key), true);
      dirty = (JSON.parse(last) as { dirty?: boolean }).dirty === true || !!missing; named(p.name); restored = true;
      if (!p.preset || Object.keys(p.moves).length) note = `Picked up where you left off.${missing} Press New to start afresh.`;
    } catch (e) { console.warn(e); }
  }
  if (!restored) { await apply(fresh(RIDDIMS[0]), async () => null, false); named(RIDDIMS[0].name); note = 'Press Space to play. For another riddim, open the list at the top right.'; }
  if (!store) note += ' Autosave is off here, so remember to save.';
  status.textContent = note;
  lanesChanged();
  document.body.dataset.ready = '1';
}

desk.start().then(build).catch((e: unknown) => {
  console.error(e);
  app.replaceChildren(el('p', 'fail', 'The desk could not start its audio engine. Open this page in an up-to-date desktop Chrome and reload.'));
});
