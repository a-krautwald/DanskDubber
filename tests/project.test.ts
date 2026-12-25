import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMp3Encoder } from 'wasm-media-encoders';
import { readZip, writeZip } from '../src/project/zip.ts';
import { parseProject } from '../src/project/format.ts';
import { renderSong, type Job } from '../src/export/render.ts';
import { id3, pcm24, wavHeader } from '../src/export/files.ts';
import { PARAMS, PARAM_INDEX } from '../src/engine/params.ts';

const FS = 48000, ix = (id: string) => PARAM_INDEX.get(id)!;
const song = (secs: number) => Float32Array.from({ length: secs * FS }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 440 * i / FS));
const job = (more: Partial<Job> = {}): Job => ({ rate: FS, stems: [{ L: song(2), R: null, scale: 1 }], base: PARAMS.map((p) => p.def), lanes: [], tail: 10, ...more });
const all = (j: Job) => { const p = [...renderSong(j)], n = p.reduce((s, x) => s + x.L.length, 0), L = new Float32Array(n), R = new Float32Array(n); let at = 0; for (const x of p) { L.set(x.L, at); R.set(x.R, at); at += x.L.length; } return { L, R }; };
const rms = (a: Float32Array, f: number, t: number) => { let s = 0; for (let i = Math.round(f * FS); i < Math.round(t * FS); i++) s += a[i] ** 2; return Math.sqrt(s / ((t - f) * FS)); };

test('project files come back byte for byte, and other zip programs can read them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dd-')), bytes = new Uint8Array(300000).map((_, i) => (i * 7919) >> 3), f = join(dir, 'a.dub');
  const z = await writeZip([{ name: 'project.json', blob: new Blob(['{"a":1}']) }, { name: 'stems/1 Trommer æøå.wav', blob: new Blob([bytes]) }]);
  writeFileSync(f, new Uint8Array(await z.arrayBuffer()));
  const back = await readZip(z);
  assert.equal(await (await back.get('project.json'))!.text(), '{"a":1}'); assert.deepEqual(new Uint8Array(await (await back.get('stems/1 Trommer æøå.wav'))!.arrayBuffer()), bytes);
  const py = 'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.namelist()[1])\no=zipfile.ZipFile(sys.argv[1]+".zip","w",zipfile.ZIP_DEFLATED)\n[o.writestr(n,z.read(n)) for n in z.namelist()];o.close()';
  assert.equal(execFileSync('python3', ['-c', py, f], { env: { ...process.env, PYTHONIOENCODING: 'utf8' } }).toString().trim(), 'stems/1 Trommer æøå.wav');
  const again = await readZip(new Blob([readFileSync(`${f}.zip`)])); assert.deepEqual(new Uint8Array(await (await again.get('stems/1 Trommer æøå.wav'))!.arrayBuffer()), bytes);
  await assert.rejects(readZip(new Blob(['not a zip at all'])), /not a DanskDubber/); await assert.rejects(readZip(z.slice(0, z.size - 100)), /not a DanskDubber|damaged|incomplete/);
});

test('projects are checked, and positions follow the sample rate', () => {
  const p = parseProject(JSON.stringify({ app: 'DanskDubber', format: 1, rate: 24000, bpm: 9999, moves: { 'ch0.mute': { t: [200, 100], v: [0, 1] }, nonsense: { t: [1], v: [1] }, 'ch1.fader': { t: [1], v: [] } }, controls: { 'ch0.fader': 7, 'ch0.pan': 'x' }, stems: [{ channel: 99, file: 'a' }] }), FS);
  assert.deepEqual(p.moves, { 'ch0.mute': { t: [200, 400], v: [1, 0] } }); assert.equal(p.bpm, 200); assert.equal(p.controls['ch0.fader'], 1); assert.equal(p.controls['ch0.pan'], 0); assert.equal(p.stems.length, 0);
  assert.throws(() => parseProject('{"app":"DanskDubber","format":99}', FS), /newer/); assert.throws(() => parseProject('{}', FS), /not a DanskDubber/);
});

test('projects from before the Big Knob was corrected keep their sound', () => {
  const make = (format: number) => parseProject(JSON.stringify({ app: 'DanskDubber', format, rate: FS, controls: { 'knob.step': 11 }, moves: { 'knob.step': { t: [1, 2, 3, 4], v: [4, 7, 8, 9] } } }), FS);
  assert.equal(make(1).controls['knob.step'], 10); assert.deepEqual(make(1).moves['knob.step'].v, [4, 7, 7, 8]); assert.deepEqual(make(2).moves['knob.step'].v, [4, 7, 8, 9]);
});

test('older projects made on the test loop open on the same riddim, and unknown riddims are refused', () => {
  const make = (more: object) => parseProject(JSON.stringify({ app: 'DanskDubber', format: 2, rate: FS, ...more }), FS);
  assert.equal(make({ demo: true }).preset, 'one-drop'); assert.equal(make({ demo: false }).preset, null); assert.equal(make({ format: 3, preset: 'steppers-93' }).preset, 'steppers-93');
  assert.throws(() => make({ format: 3, preset: 'nope' }), /riddim/);
});

test('the export plays the moves, lets the echo ring out and then stops', () => {
  const { L } = all(job({ lanes: [[ix('ch0.mute'), { t: [FS], v: [1] }], [ix('ch0.echoThrow'), { t: [1.5 * FS], v: [1] }]] }));
  assert.ok(rms(L, 0.2, 0.9) > 0.1); assert.ok(rms(L, 1.1, 1.4) < 0.01); assert.ok(rms(L, 2.2, 2.6) > 0.02);
  assert.ok(L.length > 3 * FS && L.length < 12 * FS); assert.ok(rms(L, L.length / FS - 0.3, L.length / FS) < 0.001);
});

test('a runaway echo is faded out at the limit', () => {
  const base = PARAMS.map((p) => p.def); base[ix('echo.feedback')] = 1.2; base[ix('ch0.echo')] = 1;
  const { L } = all(job({ base, tail: 6 })); assert.equal(L.length, 8 * FS); assert.ok(rms(L, 5, 6) > 0.02); assert.ok(Math.abs(L[L.length - 1]) < 0.001);
});

test('MP3 and WAV files are valid and the right length', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dd-')), { L, R } = all(job({ tail: 0 })), enc = await createMp3Encoder();
  enc.configure({ sampleRate: 48000, channels: 2, bitrate: 320 }); const a = enc.encode([L, R]).slice(), b = enc.finalize().slice();
  writeFileSync(join(dir, 'a.mp3'), Buffer.concat([id3({ title: 'Tårnby Dub', artist: 'Krautwald' }), a, b])); writeFileSync(join(dir, 'a.wav'), Buffer.concat([wavHeader(L.length, FS), pcm24(L, R)]));
  let has = true; try { execFileSync('ffprobe', ['-version']); } catch { has = false; }
  if (!has) return;
  const probe = (f: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', join(dir, f)]).toString());
  const m = probe('a.mp3'), w = probe('a.wav');
  assert.equal(m.format.tags.title, 'Tårnby Dub'); assert.equal(m.streams[0].bit_rate, '320000'); assert.ok(Math.abs(m.format.duration - 2) < 0.1);
  assert.equal(w.streams[0].codec_name, 'pcm_s24le'); assert.equal(Number(w.format.duration), 2);
});
