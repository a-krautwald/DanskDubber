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

test('a silent desk rests, and wakes for anything that should be heard or shown', () => {
  const fs = 48000, a = new Float32Array(128), b = new Float32Array(128);
  const wakes: [string, (e: Engine) => void][] = [['playing', (e) => e.play(true)], ['the siren', (e) => e.set('siren.sound', 1)], ['the spring tank', (e) => e.set('spring.kick', 1)]];
  for (const [name, wake] of wakes) {
    const e = new Engine(fs), run = (s: number) => { let top = 0; for (let i = 0; i < s * 375; i++) { e.render(a, b); for (const x of a) top = Math.max(top, Math.abs(x)); } return top; };
    e.setStem(0, Float32Array.from({ length: fs * 2 }, (_, i) => 0.4 * Math.sin(i * 0.05))); e.set('ch0.echo', 0.8);
    e.play(true); run(1); e.play(false); assert.ok(run(0.3) > 1e-3, 'the echo rings on after stopping'); run(40);
    let ran = 0; const real = e.process.bind(e); e.process = (...x) => { ran++; real(...x); };
    run(2); assert.equal(ran, 0, 'resting'); e.set('ch0.fader', 0.3); run(0.2); assert.ok(ran > 0, 'a fader wakes it');
    run(5); ran = 0; run(1); assert.equal(ran, 0, 'resting again'); wake(e); assert.ok(run(0.5) > 1e-3, `${name} is heard at once`);
  }
});
