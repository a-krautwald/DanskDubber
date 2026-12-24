import test from 'node:test';
import assert from 'node:assert/strict';
import { stemWav } from '../src/export/files.ts';

test('a stem written out from memory keeps every sample and channel', () => {
  const L = Int16Array.from([0, 100, -32000, 7]), R = Int16Array.from([5, -6, 7, 32000]), scale = 1.5 / 32766;
  for (const r of [null, R]) {
    const b = stemWav({ L, R: r, scale }, 48000), v = new DataView(b.buffer), ch = r ? 2 : 1;
    assert.equal(v.getUint16(20, true), 3); assert.equal(v.getUint16(22, true), ch); assert.equal(v.getUint32(24, true), 48000); assert.equal(v.getUint32(40, true), b.length - 44);
    for (let i = 0; i < 4; i++) { assert.equal(v.getFloat32(44 + i * ch * 4, true), Math.fround(L[i] * scale)); if (r) assert.equal(v.getFloat32(48 + i * 8, true), Math.fround(R[i] * scale)); }
  }
});
