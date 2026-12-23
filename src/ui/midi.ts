import { PARAMS, PARAM_INDEX } from '../engine/params.ts';
import { guessStyle, keyOf, MidiMap, readMessage, sourceName, STYLES, toN, type Source, type Style, type Surface } from '../midi/midi.ts';
import { button, el } from './controls.ts';

export interface Action { node: HTMLElement; name: string }
const STORE = 'dd-midi';

/** Connects controllers, and runs the mapping mode: click a control on the desk, then move something. */
export function midiPanel(app: HTMLElement, desk: Surface, actions: Record<string, Action>, nameOf: (index: number) => string, say: (t: string) => void) {
  const map = new MidiMap(desk), toggle = button('Map MIDI', 'B', 'small midi'), lamp = el('i', 'lamp'), layer = el('div', 'maplayer'), node = el('section', 'moves mapping');
  toggle.prepend(lamp); toggle.setAttribute('aria-pressed', 'false');
  node.hidden = layer.hidden = true; node.setAttribute('aria-label', 'MIDI mapping'); document.body.append(layer);
  const head = el('div', 'maphead'), who = el('p'), rows = el('div', 'rows');
  const check = (text: string, on: boolean, f: (on: boolean) => void) => { const l = el('label', 'tick'), c = el('input'); c.type = 'checkbox'; c.checked = on; c.addEventListener('change', () => { f(c.checked); c.blur(); save(); }); l.append(c, text); return { l, c }; };
  let access: MIDIAccess | null = null, active = false, picked: string | null = null, raws: number[] = [], heard: Source | null = null, heardAt = 0, lights = false;
  const pick = check('Pick up: wait until a knob reaches the control', true, (on) => { map.pickup = on; });
  const light = check('Send lights back to the controller', false, (on) => { lights = on; sent.clear(); });
  const wipe = button('Clear all', '', 'small'), done = button('Done', 'Esc', 'small');
  head.append(el('h2', '', 'MIDI mapping'), pick.l, light.l, wipe, done); node.append(head, who, rows);

  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ enabled: !!access, lights, ...map.toJSON() })); } catch { /* storage unavailable */ } };
  const label = (t: string) => t.startsWith('do:') ? actions[t.slice(3)]?.name ?? t : nameOf(PARAM_INDEX.get(t)!);

  // One transparent button over each control while mapping
  const tiles = new Map<string, HTMLButtonElement>();
  const lay = () => {
    if (!active) return;
    tiles.clear(); layer.replaceChildren();
    const add = (target: string, over: HTMLElement) => {
      const r = over.getBoundingClientRect(); if (!r.width) return;
      const b = el('button', 'maptile'); b.type = 'button';
      Object.assign(b.style, { left: `${r.left + scrollX - 2}px`, top: `${r.top + scrollY - 2}px`, width: `${r.width + 4}px`, height: `${r.height + 4}px`, borderRadius: over.classList.contains('dial') ? '50%' : '4px' });
      b.addEventListener('click', () => choose(target)); tiles.set(target, b); layer.append(b);
    };
    for (const e of app.querySelectorAll<HTMLElement>('[data-id]')) add(e.dataset.id!, e);
    for (const [k, a] of Object.entries(actions)) add(`do:${k}`, a.node);
    paint();
  };
  const paint = () => {
    for (const [t, b] of tiles) {
      const m = map.forTarget(t); b.classList.toggle('has', !!m); b.classList.toggle('sel', t === picked);
      b.textContent = t === picked && !m ? '?' : m ? (m.source.type === 'cc' ? String(m.source.number) : m.source.type === 'note' ? `N${m.source.number}` : 'PB') : '';
      b.setAttribute('aria-label', `${label(t)}${m ? `, mapped to ${sourceName(m.source)}` : ', not mapped'}`); b.title = b.getAttribute('aria-label')!;
    }
    rows.replaceChildren(...[...map.list.values()].map((m) => {
      const r = el('div', 'lane maprow'), x = button('Clear', '', 'small'), style = el('select', 'where');
      for (const [v, t] of STYLES) style.add(new Option(t, v)); style.value = m.style; style.disabled = m.source.type !== 'cc'; style.setAttribute('aria-label', `Type of control for ${label(m.target)}`);
      style.addEventListener('change', () => { m.style = style.value as Style; save(); style.blur(); });
      x.setAttribute('aria-label', `Clear ${label(m.target)}`); x.addEventListener('click', () => { map.remove(m.target); save(); paint(); });
      const n = el('button', 'name'); n.type = 'button'; n.textContent = label(m.target); n.addEventListener('click', () => choose(m.target));
      r.classList.toggle('sel', m.target === picked); r.append(n, el('span', '', sourceName(m.source)), el('span', 'dev', m.source.device), style, x); return r;
    }));
    wipe.disabled = !map.list.size;
  };
  const choose = (t: string) => {
    picked = t; raws = []; heard = null; paint(); (document.activeElement as HTMLElement | null)?.blur?.();
    say(`${label(t)}: now turn a knob, move a fader or press a pad on your controller.`);
  };
  const devices = () => {
    const names = access ? [...access.inputs.values()].filter((i) => i.state === 'connected').map((i) => i.name ?? 'Controller') : [];
    who.textContent = names.length ? `Connected: ${names.join(', ')}` : 'No controller found. Plug one in and it appears here by itself.';
    return names.length;
  };

  let flash = 0;
  const input = (name: string, data: ArrayLike<number>) => {
    const msg = readMessage(name, data); if (!msg) return;
    lamp.classList.add('on'); clearTimeout(flash); flash = window.setTimeout(() => lamp.classList.remove('on'), 90);
    recent.set(keyOf(msg.source), performance.now());
    if (active && picked) {
      const now = performance.now(), mine = heard && keyOf(heard) === keyOf(msg.source);
      if (!mine && (heard && now - heardAt < 700 || msg.source.type === 'note' && !msg.press)) return; // a jittery neighbour, or a pad being let go
      if (!mine) { heard = msg.source; raws = []; }
      heardAt = now; if (raws.length < 24) raws.push(msg.raw);
      const style = msg.source.type === 'cc' ? guessStyle(raws) : 'absolute', old = map.forTarget(picked);
      if (!old || keyOf(old.source) !== keyOf(msg.source) || old.style !== style) {
        const lost = map.list.get(keyOf(msg.source));
        map.assign(msg.source, picked, style); save(); paint();
        say(`${label(picked)} is now on ${sourceName(msg.source)}.${lost && lost.target !== picked ? ` It was on ${label(lost.target)} before.` : ''} Click the next control, or press Esc when done.`);
      }
      return;
    }
    const wait = map.handle(msg);
    if (wait) say(`${label(wait)}: keep turning until the knob reaches the control.`);
    if (active) { const m = map.list.get(keyOf(msg.source)), t = m && tiles.get(m.target); if (t) { t.classList.add('hit'); setTimeout(() => t.classList.remove('hit'), 150); } }
  };

  // Lights and motor faders: tell the controller where things are, except for what is being moved right now
  const sent = new Map<string, number>(), recent = new Map<string, number>();
  const tick = () => {
    if (!lights || !access) return;
    for (const [k, m] of map.list) {
      const d = PARAMS[PARAM_INDEX.get(m.target) ?? -1];
      if (!d || d.kind === 'trigger' || performance.now() - (recent.get(k) ?? 0) < 400 && d.kind === 'dial') continue;
      const v = Math.round(toN(d, desk.get(d.id)) * 127); if (sent.get(k) === v) continue;
      sent.set(k, v);
      const s = m.source, bytes = s.type === 'bend' ? [0xe0 | s.channel, v === 127 ? 127 : 0, v] : [(s.type === 'note' ? 0x90 : 0xb0) | s.channel, s.number, v];
      for (const o of access.outputs.values()) if (o.name === s.device && o.state === 'connected') try { o.send(bytes); } catch { /* unplugged this instant */ }
    }
  };

  const connect = async (): Promise<boolean> => {
    if (access) return true;
    if (!('requestMIDIAccess' in navigator)) { say('This browser has no MIDI support. Use desktop Chrome or Edge.'); return false; }
    try { access = await navigator.requestMIDIAccess({ sysex: false }); } catch { say('Chrome was not allowed to use MIDI. Click the icon to the left of the address, allow MIDI devices, and try again.'); return false; }
    const hook = () => { for (const i of access!.inputs.values()) i.onmidimessage = (e) => { if (e.data) input(i.name ?? 'Controller', e.data); }; sent.clear(); devices(); };
    access.onstatechange = (e) => { hook(); const p = e.port; if (p?.type === 'input') say(`${p.name ?? 'Controller'} ${p.state === 'connected' ? 'connected' : 'unplugged'}.`); };
    hook(); save(); return true;
  };
  const setActive = async (on: boolean) => {
    if (on && !await connect()) return;
    active = on; picked = null; layer.hidden = node.hidden = !on;
    toggle.classList.toggle('on', on); toggle.setAttribute('aria-pressed', String(on)); document.body.classList.toggle('mapping-on', on);
    if (on) { const n = devices(); lay(); say(n ? 'Mapping: click a control on the desk, then move something on your controller.' : 'No controller found yet. Plug one in, then click a control on the desk.'); } else { layer.replaceChildren(); tiles.clear(); say('Mapping finished. Your controller is live.'); }
  };
  toggle.addEventListener('click', () => void setActive(!active)); done.addEventListener('click', () => void setActive(false));
  wipe.addEventListener('click', () => { map.list.clear(); save(); paint(); say('All MIDI mappings cleared.'); });
  addEventListener('resize', lay);
  addEventListener('keydown', (e) => {
    if (!active || document.querySelector('dialog')) return;
    if (e.key === 'Escape') void setActive(false); else if ((e.key === 'Delete' || e.key === 'Backspace') && picked) { map.remove(picked); save(); paint(); say(`${label(picked)} is no longer mapped.`); } else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  // Come back connected if MIDI was in use last time
  void (async () => {
    try {
      const o = JSON.parse(localStorage.getItem(STORE) ?? 'null') as { enabled?: boolean; lights?: boolean } | null; if (!o) return;
      map.load(o); lights = light.c.checked = o.lights === true; pick.c.checked = map.pickup;
      if (o.enabled && (await navigator.permissions.query({ name: 'midi' as PermissionName })).state === 'granted') await connect();
    } catch { /* first visit, or storage unavailable */ }
  })();
  return { toggle, node, tick, flip: () => void setActive(!active), refresh: () => { if (active) lay(); } };
}
