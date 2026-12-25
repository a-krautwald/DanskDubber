import type { Desk } from '../audio/host.ts';
import { CHANNELS, KNOB_STEPS } from '../engine/params.ts';
import { SWEEPS, WAVES } from '../engine/siren.ts';
import { charm } from './charm.ts';
import { button, el, fader, knob, momentary, toggle, vu } from './controls.ts';

const pct = (v: number) => `${Math.round(v * 100)}`;
const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(0)} dB`;
const RED = '#a3231b', AMBER = '#b8611a', BLUE = '#2c5a80', CREAM = '#6d716f', BLACK = '#17191a';
export const ECHO_KEYS = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I'], SPRING_KEYS = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K'];

function group(title: string, ...kids: HTMLElement[]) {
  const g = el('div', 'group'); if (title) g.append(el('h3', '', title)); g.append(...kids); return g;
}
function row(...kids: HTMLElement[]) { const r = el('div', 'row'); r.append(...kids); return r; }

export interface ConsoleHooks {
  names: string[];
  armButton(group: string, name: string): HTMLButtonElement;
  /** The user wants to choose a file for this channel, or has dropped some on it. */
  pickStem(channel: number): void;
  dropFiles(files: File[], channel: number): void;
  /** Length of a beat at the current tempo. */
  beatMs(): number;
}
/** Builds the desk itself: channel strips, effect returns and the rack beside them. */
export function buildConsole(desk: Desk, { names, armButton, pickStem, dropFiles, beatMs }: ConsoleHooks) {
  /** Channels, echo, spring, master left, master right: the order the engine reports them in. */
  const meters: ReturnType<typeof vu>[] = [];
  const main = el('main', 'desk');
  const strips = el('section', 'strips'); strips.setAttribute('aria-label', 'Channels');
  const tapes: HTMLElement[] = [];

  for (let c = 0; c < CHANNELS; c++) {
    const id = (n: string) => `ch${c}.${n}`, nm = () => `Channel ${c + 1}`;
    const s = el('section', 'strip'); s.setAttribute('aria-label', nm());
    const m = vu(nm()); meters.push(m);
    const tape = el('button', 'tape', names[c]); tape.type = 'button'; tape.title = 'Click to load a stem, or drop a file on the strip';
    tape.addEventListener('click', () => pickStem(c));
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
    s.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); s.classList.remove('drop'); dropFiles([...(e.dataTransfer?.files ?? [])], c); });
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
  const divs = DIV.map(([t, beats]) => { const b = button(t, '', 'small'); b.addEventListener('click', () => desk.tap('echo.time', beatMs() * beats)); sync.append(b); return { b, beats }; });
  const lightDivs = () => divs.forEach(({ b, beats }) => { const on = Math.abs(desk.get('echo.time') - beatMs() * beats) < 1.5; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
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
  return { main, meters, tapes, beads, divs, lightDivs, fillWhere, doKick };
}
