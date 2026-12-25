import { createMp3Encoder } from 'wasm-media-encoders';
import { id3, pcm24, wavHeader, type Tags } from './files.ts';
import { renderSong, type Job } from './render.ts';

export interface Order { job: Job; format: 'mp3' | 'wav'; bitrate: 192 | 256 | 320; tags: Tags; bpm: number; cover: Blob | null }
export type FromExport = { done: number } | { blob: Blob; seconds: number } | { error: string };
const post = (m: FromExport) => (self as unknown as { postMessage(m: FromExport): void }).postMessage(m);

self.onmessage = async (ev: MessageEvent<Order>) => {
  try {
    const { job, format, bitrate, tags, bpm, cover } = ev.data, parts: BlobPart[] = [];
    let frames = 0, told = 0;
    const mp3 = format === 'mp3' ? await createMp3Encoder() : null;
    mp3?.configure({ sampleRate: job.rate as 48000, channels: 2, bitrate });
    for (const { L, R, done } of renderSong(job)) {
      parts.push(mp3 ? mp3.encode([L, R]).slice() : pcm24(L, R));
      frames += L.length;
      if (done - told > 0.005) { told = done; post({ done }); }
    }
    if (!frames) throw new Error('There are no stems on the desk to export.');
    if (mp3) parts.push(mp3.finalize().slice());
    parts.unshift(mp3 ? id3(tags, bpm, cover ? { type: cover.type, data: new Uint8Array(await cover.arrayBuffer()) } : undefined) : wavHeader(frames, job.rate));
    post({ blob: new Blob(parts, { type: mp3 ? 'audio/mpeg' : 'audio/wav' }), seconds: frames / job.rate });
  } catch (e) { post({ error: e instanceof Error ? e.message : String(e) }); }
};
