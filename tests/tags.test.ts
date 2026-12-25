import test from 'node:test';
import assert from 'node:assert/strict';
import { inks } from '../src/export/cover.ts';
import { id3 } from '../src/export/files.ts';
import { parseProject } from '../src/project/format.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
test('every frame of the tag adds up, and holds what was typed', () => {
  const b = id3({ title: 'Tårnby Dub', artist: 'Krautwald', album: 'Dansk', year: '2026', genre: 'Dub', track: '3/8', comment: 'Mixed live' }, 71.6, { type: 'image/png', data: png }), v = new DataView(b.buffer), got: Record<string, string> = {};
  assert.equal((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9], b.length - 10);
  for (let at = 10; at < b.length;) { const id = String.fromCharCode(...b.slice(at, at + 4)), n = v.getUint32(at + 4), body = b.slice(at + 10, at + 10 + n); got[id] = id === 'APIC' ? Buffer.from(body.slice(13)).toString('base64') : new TextDecoder('utf-16le').decode(body.slice(id === 'COMM' ? 10 : 3)); at += 10 + n; }
  assert.deepEqual(got, { TIT2: 'Tårnby Dub', TPE1: 'Krautwald', TALB: 'Dansk', TYER: '2026', TCON: 'Dub', TRCK: '3/8', TBPM: '72', TSSE: 'DanskDubber, LAME', COMM: 'Mixed live', APIC: png.toString('base64') });
});
test('projects from before there were details open with none', () => {
  const p = parseProject(JSON.stringify({ app: 'DanskDubber', format: 3, names: [], stems: [], controls: {}, moves: {} }), 48000);
  assert.equal(p.cover, null); assert.ok(Object.values(p.tags).every((x) => x === ''));
});
test('print JPEGs are told apart from screen JPEGs', () => {
  const sof = (n: number) => Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 20, 8, 0, 1, 0, 1, n, 0, 0);
  assert.equal(inks(sof(3)), 3); assert.equal(inks(sof(4)), 4);
});
