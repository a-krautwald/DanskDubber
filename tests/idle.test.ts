import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine/engine.ts';
import { CHANNELS } from '../src/engine/params.ts';

/** Numbers this small are up to a hundred times slower to work with, so none may be left behind. */
const denormals = (root: unknown) => {
  const found: string[] = [], seen = new Set<unknown>();
  const walk = (o: unknown, path: string) => {
    if (typeof o === 'number') { if (o !== 0 && Math.abs(o) < 2.3e-308) found.push(path); return; }
    if (!o || typeof o !== 'object' || seen.has(o)) return; seen.add(o);
    if (o instanceof Float32Array) { if (o.some((x) => x !== 0 && Math.abs(x) < 1.2e-38)) found.push(path); return; }
    if (o instanceof Float64Array) { if (o.some((x) => x !== 0 && Math.abs(x) < 2.3e-308)) found.push(path); return; }
    for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
  };
  walk(root, 'engine'); return found;
};

for (const at of [0, CHANNELS, CHANNELS + 1, CHANNELS + 2]) test(`a stopped desk is left with nothing slow to calculate, phaser at ${at}`, () => {
  const fs = 48000, e = new Engine(fs), a = new Float32Array(128), b = new Float32Array(128), run = (s: number) => { for (let i = 0; i < s * 375; i++) e.render(a, b); };
  for (let c = 0; c < CHANNELS; c++) {
    const tone = (k: number) => Float32Array.from({ length: fs * 4 }, (_, i) => 0.3 * Math.sin(i * 0.01 * (c + k)));
    e.setStem(c, tone(1), tone(1.5)); e.set(`ch${c}.low`, 5); e.set(`ch${c}.mid`, -7); e.set(`ch${c}.high`, 3); e.set(`ch${c}.filter`, c % 2 ? 0.4 : -0.4); e.set(`ch${c}.echo`, 0.5); e.set(`ch${c}.spring`, 0.5);
  }
  e.set('phaser.on', 1); e.set('phaser.assign', at); e.set('knob.step', 3); e.set('knob.assign', 1);
  e.play(true); run(2); e.play(false); run(30);
  assert.deepEqual(denormals(e), []); assert.ok([...a, ...b].every((x) => Math.abs(x) < 1e-4));
});
