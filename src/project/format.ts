import type { Cover } from '../export/cover.ts';
import { noTags, TAGS, type Tags } from '../export/files.ts';
import type { Moves } from '../engine/automation.ts';
import { riddim } from '../audio/riddims.ts';
import { CHANNELS, PARAMS, PARAM_INDEX } from '../engine/params.ts';

/** 2: the Big Knob's steps were corrected. 3: ready-made riddims have ids. */
export const FORMAT = 3;
/** Format 1 had twelve positions on the Big Knob. Each goes to the nearest one the real filter has. */
const STEP_1_TO_2 = [0, 1, 2, 3, 4, 5, 6, 7, 7, 8, 9, 10];
export interface StemRef { channel: number; file: string; original: string }
export interface Project {
  app: 'DanskDubber'; format: number; version: string; name: string;
  /** Samples per second that all positions are counted in. */
  rate: number; bpm: number; barOne: number; section: { from: number; to: number } | null; loop: boolean;
  /** Which ready-made riddim is on the desk, or null for the user's own stems. */
  preset: string | null;
  names: string[]; stems: StemRef[];
  /** What goes into an exported MP3. */
  tags: Tags; cover: { file: string; type: Cover['type'] } | null;
  controls: Record<string, number>;
  moves: Record<string, { t: number[]; v: number[] }>;
}

const num = (x: unknown, lo: number, hi: number, or: number) => typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : or;

/** Check a project before anything on the desk is touched. Controls this version does not know are skipped. */
export function parseProject(text: string, rate: number): Project {
  let p: Partial<Project>;
  try { p = JSON.parse(text) as Partial<Project>; } catch { throw new Error('The project file is damaged.'); }
  if (!p || p.app !== 'DanskDubber') throw new Error('This is not a DanskDubber project.');
  if (typeof p.format !== 'number' || p.format > FORMAT) throw new Error('This project was made with a newer DanskDubber. Reload the page to get the latest version.');
  const preset = typeof p.preset === 'string' ? p.preset : (p as { demo?: unknown }).demo === true ? 'one-drop' : null;
  if (preset && !riddim(preset)) throw new Error('This project uses a riddim that this version does not have. Reload the page to get the latest version.');
  const old = p.format < 2, step = (id: string, v: unknown) => old && id === 'knob.step' && typeof v === 'number' ? STEP_1_TO_2[Math.min(11, Math.max(0, Math.round(v)))] ?? 0 : v;
  const k = rate / num(p.rate, 8000, 384000, rate), time = (x: unknown) => Math.round(num(x, 0, 1e12, 0) * k);
  const controls: Project['controls'] = {}, moves: Project['moves'] = {};
  for (const [id, v] of Object.entries(p.controls ?? {})) { const d = PARAMS[PARAM_INDEX.get(id) ?? -1]; if (d) controls[id] = num(step(id, v), d.min, d.max, d.def); }
  for (const [id, m] of Object.entries(p.moves ?? {})) {
    const d = PARAMS[PARAM_INDEX.get(id) ?? -1];
    if (!d || !Array.isArray(m?.t) || !Array.isArray(m?.v) || m.t.length !== m.v.length) continue;
    const pairs = m.t.map((t, i) => [time(t), num(step(id, m.v[i]), d.min, d.max, d.def)] as const).sort((a, b) => a[0] - b[0]);
    moves[id] = { t: pairs.map((x) => x[0]), v: pairs.map((x) => x[1]) };
  }
  const tags = noTags(); for (const k of TAGS) { const x = (p.tags as Partial<Tags> | undefined)?.[k]; if (typeof x === 'string') tags[k] = x.slice(0, 1000); }
  const pic = p.cover, cover = pic && typeof pic.file === 'string' ? { file: pic.file, type: pic.type === 'image/png' ? 'image/png' as const : 'image/jpeg' as const } : null;
  const stems = new Map<number, StemRef>(); // one a channel, whatever the file claims
  for (const x of Array.isArray(p.stems) ? p.stems : []) if (Number.isInteger(x?.channel) && x.channel >= 0 && x.channel < CHANNELS && typeof x.file === 'string' && !stems.has(x.channel)) stems.set(x.channel, { channel: x.channel, file: x.file, original: String(x.original ?? x.file).slice(0, 300) });
  const s = p.section, from = time(s?.from), to = time(s?.to);
  return {
    app: 'DanskDubber', format: FORMAT, version: String(p.version ?? ''), name: String(p.name ?? 'Untitled').slice(0, 200), rate,
    bpm: num(p.bpm, 40, 200, 72), barOne: time(p.barOne), section: s && to > from ? { from, to } : null, loop: p.loop !== false, preset,
    names: Array.from({ length: CHANNELS }, (_, c) => String(p.names?.[c] ?? 'Empty').slice(0, 200)),
    stems: [...stems.values()],
    tags, cover, controls, moves,
  };
}
export function packMoves(lanes: Map<number, Moves>): Project['moves'] {
  return Object.fromEntries([...lanes].filter(([, m]) => m.t.length).map(([i, m]) => [PARAMS[i].id, { t: [...m.t], v: [...m.v] }]));
}
