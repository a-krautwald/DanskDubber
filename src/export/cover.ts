/** A cover picture ready to go into an MP3. */
export interface Cover { blob: Blob; type: 'image/jpeg' | 'image/png'; width: number; height: number }
const BIGGEST = 1400, HEAVIEST = 1.5e6;

/** JPEGs for print hold four inks instead of three colours, and many players show those wrongly or not at all. */
export function inks(b: Uint8Array): number {
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const m = b[i + 1]; if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return b[i + 9];
    i += 2 + (b[i + 2] << 8 | b[i + 3]);
  }
  return 3;
}
/** Used as it is when it can be. Otherwise made smaller, or turned into a JPEG, but never cropped. */
export async function prepareCover(file: Blob): Promise<Cover> {
  let pic: ImageBitmap;
  try { pic = await createImageBitmap(file); } catch { throw new Error('That is not a picture this browser can read. Use a JPEG or PNG.'); }
  const head = new Uint8Array(await file.arrayBuffer()), jpeg = head[0] === 0xff && head[1] === 0xd8, png = head[0] === 0x89 && head[1] === 0x50;
  const { width, height } = pic, k = Math.min(1, BIGGEST / Math.max(width, height));
  if (k === 1 && file.size <= HEAVIEST && (png || jpeg && inks(head) === 3)) { pic.close(); const type = png ? 'image/png' : 'image/jpeg'; return { blob: new Blob([head], { type }), type, width, height }; }
  const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k)), c = new OffscreenCanvas(w, h), g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, w, h); pic.close();
  return { blob: await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 }), type: 'image/jpeg', width: w, height: h };
}
