/** Minimal zip reading and writing. Entries are stored, not squeezed: audio hardly shrinks, and stored files can be read in place. */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
async function crc32(b: Blob): Promise<number> {
  let c = 0xffffffff;
  for (let at = 0; at < b.size; at += 1 << 23) {
    const d = new Uint8Array(await b.slice(at, at + (1 << 23)).arrayBuffer());
    for (let i = 0; i < d.length; i++) c = TABLE[(c ^ d[i]) & 255] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
const known = new WeakMap<Blob, number>();

export interface Entry { name: string; blob: Blob }

export async function writeZip(entries: Entry[]): Promise<Blob> {
  const parts: BlobPart[] = [], central: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const { name, blob } of entries) {
    const n = new TextEncoder().encode(name);
    let crc = known.get(blob);
    if (crc === undefined) { crc = await crc32(blob); known.set(blob, crc); }
    const head = (sig: number, extra: number) => {
      const b = new Uint8Array(extra + n.length), v = new DataView(b.buffer), o = extra === 46 ? 2 : 0;
      v.setUint32(0, sig, true); if (o) v.setUint16(4, 20, true);
      v.setUint16(4 + o, 20, true); v.setUint16(6 + o, 0x800, true); // names are UTF-8
      v.setUint16(12 + o, 0x21, true); // 1 January 1980: no real date is stored
      v.setUint32(14 + o, crc, true); v.setUint32(18 + o, blob.size, true); v.setUint32(22 + o, blob.size, true); v.setUint16(26 + o, n.length, true);
      if (o) v.setUint32(42, at, true);
      b.set(n, extra); return b;
    };
    const local = head(0x04034b50, 30);
    central.push(head(0x02014b50, 46)); parts.push(local, blob); at += local.length + blob.size;
    if (at > 0xfffffff0) throw new Error('A project can hold up to 4 GB of stems.');
  }
  const size = central.reduce((s, c) => s + c.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

export async function readZip(file: Blob): Promise<Map<string, Blob>> {
  const from = Math.max(0, file.size - 65557), tail = new DataView(await file.slice(from).arrayBuffer());
  let e = tail.byteLength - 22; while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a DanskDubber project.');
  const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
  const dir = new DataView(await file.slice(start, start + size).arrayBuffer()), out = new Map<string, Blob>();
  for (let i = 0, p = 0; i < count; i++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== 0x02014b50) throw new Error('The project file is damaged.');
    const method = dir.getUint16(p + 10, true), packed = dir.getUint32(p + 20, true), nameLen = dir.getUint16(p + 28, true), at = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLen));
    const local = new DataView(await file.slice(at, at + 30).arrayBuffer());
    if (local.byteLength < 30) throw new Error('The project file is damaged.');
    const body = at + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    if (body + packed > file.size) throw new Error('The project file is incomplete.');
    let blob = file.slice(body, body + packed);
    if (method === 8) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob(); // re-zipped by another program
    else if (method !== 0) throw new Error('The project file uses a compression this app cannot read.');
    out.set(name, blob);
    p += 46 + nameLen + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return out;
}
