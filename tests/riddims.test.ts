import test from 'node:test';
import assert from 'node:assert/strict';
import { RETIRED, RIDDIMS } from '../src/audio/riddims.ts';
import { CHANNELS, PARAM_INDEX, PARAMS } from '../src/engine/params.ts';

const FS = 24000; // half rate: quicker, same music
// Saved moves are timed against these lengths. If this fails, restore the riddim and add a new one instead.
const BARS: Record<string, number> = { 'one-drop': 8, 'rockers-76': 16, 'far-east-74': 16, 'digi-86': 16, 'steppers-93': 32, 'shaker-148': 32, 'chamber-142': 32, 'marching-150': 32,
  'shaker-138': 32, 'chamber-132': 32, 'marching-135': 32, 'sierra-130': 32, 'temple-124': 32, 'lantern-128': 32 };

for (const r of [...RIDDIMS, ...RETIRED]) test(`${r.id} has eight sound stems of the promised length`, () => {
  const stems = [...r.render(FS)], want = 240 / r.bpm * BARS[r.id] * FS;
  assert.equal(stems.length, CHANNELS); assert.equal(r.stems.length, CHANNELS);
  for (const [i, s] of stems.entries()) {
    let top = 0, seam = Math.abs(s[0] - s[s.length - 1]); for (const x of s) { assert.ok(Number.isFinite(x)); top = Math.max(top, Math.abs(x)); }
    assert.ok(Math.abs(s.length - want) <= 1, `${r.stems[i]} length`); assert.ok(top > 0.1 && top < 0.8, `${r.stems[i]} peak ${top}`); assert.ok(seam < 0.5, `${r.stems[i]} seam ${seam}`);
  }
  for (const [id, v] of Object.entries(r.mix)) { const d = PARAMS[PARAM_INDEX.get(id) ?? -1]; assert.ok(d && v >= d.min && v <= d.max, `${id} = ${v}`); }
});
