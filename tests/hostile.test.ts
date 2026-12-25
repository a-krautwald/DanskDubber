import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseProject } from '../src/project/format.ts';
import { readZip, writeZip } from '../src/project/zip.ts';

/** A stored zip whose one entry is relabelled as squeezed, with whatever size it cares to claim. */
async function squeezed(data: Uint8Array, claimed: number) {
  const d = new Uint8Array(deflateRawSync(data)), b = new Uint8Array(await (await writeZip([{ name: 'x', blob: new Blob([d]) }])).arrayBuffer()), v = new DataView(b.buffer);
  let at = b.length - 22; at = v.getUint32(at + 16, true); v.setUint16(at + 10, 8, true); v.setUint32(at + 24, claimed, true);
  return readZip(new Blob([b]));
}
test('a project file cannot unpack into more than it says, or more than makes sense', async () => {
  const data = new Uint8Array(3e6).fill(7);
  assert.deepEqual(new Uint8Array(await (await (await squeezed(data, data.length)).get('x'))!.arrayBuffer()), data);
  await assert.rejects((await squeezed(data, 1000)).get('x'), /damaged/);
  await assert.rejects((await squeezed(data, data.length)).get('x', 1e6), /too large/);
  assert.equal(await (await squeezed(data, 5)).get('missing'), undefined);
});
test('nonsense in a project is dropped, not acted on', () => {
  const p = parseProject(JSON.stringify({ app: 'DanskDubber', format: 3, bpm: 1e9, rate: -5, barOne: 'x', names: { 0: {} }, section: { from: 9, to: 1 },
    stems: [...Array.from({ length: 5000 }, () => ({ channel: 0, file: 'a', original: 'b'.repeat(9999) })), null, { channel: 99, file: 'a' }, { channel: 1, file: 3 }],
    controls: { __proto__: { x: 1 }, 'ch0.fader': 'loud', 'ch1.fader': 50, constructor: 1 }, moves: { 'ch0.mute': { t: [3, 1], v: [1] }, 'ch1.mute': null, 'ch2.mute': { t: ['a', -4], v: [7, {}] }, nope: { t: [1], v: [1] } } }), 48000);
  assert.equal(p.stems.length, 1); assert.equal(p.stems[0].original.length, 300); assert.equal(p.bpm, 200); assert.equal(p.section, null); assert.equal(p.barOne, 0);
  assert.deepEqual(Object.keys(p.controls).sort(), ['ch0.fader', 'ch1.fader']); assert.equal(p.controls['ch1.fader'], 1);
  assert.deepEqual(Object.keys(p.moves), ['ch2.mute']); assert.ok(p.moves['ch2.mute'].t.every((x) => x >= 0) && p.moves['ch2.mute'].v.every((x) => x === 0 || x === 1));
  assert.equal(({} as Record<string, unknown>).x, undefined);
});
