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
export const TAGS = ['title', 'artist', 'album', 'year', 'genre', 'track', 'comment'] as const;
export type Tags = Record<(typeof TAGS)[number], string>;
export const noTags = (): Tags => ({ title: '', artist: '', album: '', year: '', genre: '', track: '', comment: '' });
/** ID3v2.3 tag: the version that every player understands. */
export function id3(tags: Partial<Tags>, bpm = 0, cover?: { type: string; data: Uint8Array }): Uint8Array<ArrayBuffer> {
  const utf16 = (t: string) => { const b = new Uint8Array(2 + t.length * 2), v = new DataView(b.buffer); b[0] = 0xff; b[1] = 0xfe; for (let i = 0; i < t.length; i++) v.setUint16(2 + i * 2, t.charCodeAt(i), true); return b; };
  const ascii = (t: string) => Uint8Array.from(t, (c) => c.charCodeAt(0));
  const frame = (id: string, ...body: Uint8Array[]) => {
    const n = body.reduce((s, x) => s + x.length, 0), b = new Uint8Array(10 + n); b.set(ascii(id)); new DataView(b.buffer).setUint32(4, n);
    let at = 10; for (const x of body) { b.set(x, at); at += x.length; } return b;
  };
  const text = (id: string, t?: string) => t ? [frame(id, Uint8Array.of(1), utf16(t))] : [];
  const f = [
    ...text('TIT2', tags.title), ...text('TPE1', tags.artist), ...text('TALB', tags.album), ...text('TYER', tags.year), ...text('TCON', tags.genre), ...text('TRCK', tags.track),
    ...text('TBPM', bpm ? String(Math.round(bpm)) : ''), ...text('TSSE', 'DanskDubber, LAME'),
    ...(tags.comment ? [frame('COMM', Uint8Array.of(1), ascii('eng'), utf16(''), Uint8Array.of(0, 0), utf16(tags.comment))] : []),
    ...(cover ? [frame('APIC', Uint8Array.of(0), ascii(cover.type), Uint8Array.of(0, 3, 0), cover.data)] : []), // 3: front cover
  ];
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
