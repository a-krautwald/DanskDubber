import type { Desk } from '../audio/host.ts';
import { CHANNELS } from '../engine/params.ts';
import { ECHO_KEYS, SPRING_KEYS } from './console.ts';
import { keysDialog } from './dialogs.ts';

type Act = 'open' | 'undo' | 'redo' | 'play' | 'loop' | 'record' | 'map' | 'punch' | 'from' | 'to' | 'kick';
/** Every shortcut. The list the user sees is in dialogs.ts. */
export function keyboard(desk: Desk, act: Record<Act, () => void> & { save(as: boolean): void }) {
  // Held keys are throws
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
      if (k === 's') { e.preventDefault(); if (!e.repeat) act.save(e.shiftKey); return; }
      if (k === 'o') { e.preventDefault(); act.open(); return; }
      if (k === 'z' || k === 'y') { e.preventDefault(); if (k === 'y' || e.shiftKey) act.redo(); else act.undo(); return; }
    }
    if (document.querySelector('dialog')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLInputElement && e.target.type === 'number') || e.target instanceof HTMLSelectElement) return;
    const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if (held[e.code]) { if (!e.repeat) { down.add(e.code); desk.touch(held[e.code], true); desk.set(held[e.code], 1); } }
    else if (e.code === 'Comma' || e.code === 'Period') desk.set('knob.step', desk.get('knob.step') + (e.code === 'Period' ? 1 : -1));
    else if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
    else if (digit) { const n = Number(digit[1]); flip(n <= CHANNELS ? `ch${n - 1}.mute` : n === 9 ? 'echo.mute' : 'spring.mute'); }
    else if (e.code === 'Space') act.play();
    else if (e.code === 'KeyL') act.loop();
    else if (e.code === 'KeyP') act.record();
    else if (e.key === '?') keysDialog();
    else if (e.code === 'KeyV') flip('phaser.on');
    else if (e.code === 'KeyB') act.map();
    else if (e.code === 'KeyO') act.punch();
    else if (e.code === 'KeyN') act.from();
    else if (e.code === 'KeyM') act.to();
    else if (e.code === 'KeyX') act.kick();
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
}
