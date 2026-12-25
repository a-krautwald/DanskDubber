import test from 'node:test';
import assert from 'node:assert/strict';
import { compact, outline } from '../src/audio/compact.ts';

test('the outline of a stem shows its peaks where they are, on either side, however quiet it is', () => {
  const L = new Float32Array(1000), R = new Float32Array(1000); L[300] = 0.05; R[700] = -0.05;
  const o = outline(compact(L, R, 48000)); assert.equal(o.data.length, Math.ceil(1000 / 128) * 2);
  o.data.forEach((v, i) => assert.equal(v, i === 5 ? 127 : i === 10 ? -127 : 0, `bin ${i}`));
});
