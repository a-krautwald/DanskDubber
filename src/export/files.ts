/** 24-bit stereo WAV header for a known number of frames. */
export function wavHeader(frames: number, rate: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(44), v = new DataView(b.buffer), s = (at: number, t: string) => { for (let i = 0; i < 4; i++) b[at + i] = t.charCodeAt(i); };
  const bytes = frames * 6;
  s(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 6, true); v.setUint16(32, 6, true); v.setUint16(34, 24, true); s(36, 'data'); v.setUint32(40, bytes, true);
  return b;
}
export function pcm24(L: Float32Array, R: Float32Array): Uint8Array<ArrayBuffer> {
  const o = new Uint8Array(L.length * 6);
  for (let i = 0, p = 0; i < L.length; i++) for (const x of [L[i], R[i]]) { const v = Math.round(Math.max(-1, Math.min(1, x)) * 8388607); o[p++] = v; o[p++] = v >> 8; o[p++] = v >> 16; }
  return o;
}
/** ID3v2.3 tag with title and artist. */
export function id3(title: string, artist: string): Uint8Array<ArrayBuffer> {
  const frame = (id: string, text: string) => {
    const b = new Uint8Array(10 + 3 + text.length * 2), v = new DataView(b.buffer);
    for (let i = 0; i < 4; i++) b[i] = id.charCodeAt(i);
    v.setUint32(4, b.length - 10); b[10] = 1; b[11] = 0xff; b[12] = 0xfe;
    for (let i = 0; i < text.length; i++) v.setUint16(13 + i * 2, text.charCodeAt(i), true);
    return b;
  };
  const f = [title && frame('TIT2', title), artist && frame('TPE1', artist), frame('TSSE', 'DanskDubber, LAME')].filter((x) => x !== '');
  const size = f.reduce((s, x) => s + x.length, 0), out = new Uint8Array(10 + size);
  out.set([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127]);
  let at = 10; for (const x of f) { out.set(x, at); at += x.length; }
  return out;
}
/** A stem as it sits in memory, written as a 32-bit float WAV. */
export function stemWav(s: { L: Float32Array | Int16Array; R: Float32Array | Int16Array | null; scale: number }, rate: number): Uint8Array<ArrayBuffer> {
  const ch = s.R ? [s.L, s.R] : [s.L], n = s.L.length, bytes = n * ch.length * 4, b = new ArrayBuffer(44 + bytes), v = new DataView(b), t = (at: number, x: string) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, x.charCodeAt(i)); };
  t(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); t(8, 'WAVE'); t(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, ch.length, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * ch.length * 4, true); v.setUint16(32, ch.length * 4, true); v.setUint16(34, 32, true); t(36, 'data'); v.setUint32(40, bytes, true);
  const o = new Float32Array(b, 44); for (let i = 0, p = 0; i < n; i++) for (const c of ch) o[p++] = c[i] * s.scale;
  return new Uint8Array(b);
}
