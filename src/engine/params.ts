// Every control on the desk, described once. The UI, the engine and (later)
// automation and MIDI all address controls by these ids.
export const CHANNELS = 8;

/** dial: moves freely. switch: stays where it is put. hold: on only while pressed. trigger: a single hit. */
export type Kind = 'dial' | 'switch' | 'hold' | 'trigger';

export interface ParamDef {
  id: string;
  min: number;
  max: number;
  def: number;
  /** smoothing time in ms inside the engine; 0 = jump */
  smooth: number;
  kind: Kind;
  /** What it belongs to, for arming: ch0 to ch7, echo, spring, knob, phaser, siren or master. */
  group: string;
}

const defs: ParamDef[] = [];
const p = (id: string, min: number, max: number, def: number, smooth = 8) => defs.push({
  id, min, max, def, smooth, group: id.split('.')[0],
  kind: /\.(mute|solo|pre|step|assign|on|sweep|wave)$/.test(id) ? 'switch' : /(Throw|\.push|\.sound)$/.test(id) ? 'hold' : /\.kick$/.test(id) ? 'trigger' : 'dial',
});

for (let c = 0; c < CHANNELS; c++) {
  p(`ch${c}.gain`, -18, 18, 0, 15);
  p(`ch${c}.filter`, -1, 1, 0, 25); // left of centre cuts the top, right cuts the bottom
  p(`ch${c}.low`, -15, 15, 0, 15);
  p(`ch${c}.mid`, -15, 15, 0, 15);
  p(`ch${c}.high`, -15, 15, 0, 15);
  p(`ch${c}.echo`, 0, 1, 0);
  p(`ch${c}.spring`, 0, 1, 0);
  p(`ch${c}.echoThrow`, 0, 1, 0, 3);
  p(`ch${c}.springThrow`, 0, 1, 0, 3);
  p(`ch${c}.pre`, 0, 1, 0, 5);
  p(`ch${c}.pan`, -1, 1, 0);
  p(`ch${c}.mute`, 0, 1, 0, 2);
  p(`ch${c}.solo`, 0, 1, 0, 0);
  p(`ch${c}.fader`, 0, 1, 0.75);
}
p('echo.time', 60, 1500, 625, 0); // glides like tape inside the echo itself
p('echo.feedback', 0, 1.2, 0.5);
p('echo.push', 0, 1, 0, 20);
p('echo.tone', 800, 10000, 4500, 20);
p('echo.wow', 0, 1, 0.3, 50);
p('echo.level', 0, 1, 0.75);
p('echo.mute', 0, 1, 0, 2);
p('echo.toSpring', 0, 1, 0.15);
p('spring.decay', 0, 1, 0.55, 20);
p('spring.tone', 0, 1, 0.6, 20);
p('spring.level', 0, 1, 0.75);
p('spring.mute', 0, 1, 0, 2);
p('spring.toEcho', 0, 1, 0);
p('spring.kick', 0, 1, 0, 0);
p('knob.step', 0, 10, 0, 0);
p('knob.res', 0, 1, 0.35, 20);
p('knob.assign', 0, CHANNELS + 1, CHANNELS, 0); // channels, then master, then echo return
p('phaser.on', 0, 1, 0, 12);
p('phaser.rate', 0.03, 6, 0.16, 30);
p('phaser.depth', 0, 1, 0.8, 30);
p('phaser.feedback', 0, 0.92, 0.55, 20);
p('phaser.assign', 0, CHANNELS + 2, 4, 0); // channels, master, echo return, spring return
p('siren.sound', 0, 1, 0, 0);
p('siren.pitch', 80, 2400, 520, 15);
p('siren.rate', 0.2, 24, 3.2, 15);
p('siren.depth', 0, 1, 0.55, 15);
p('siren.sweep', 0, 3, 1, 0);
p('siren.wave', 0, 2, 1, 0);
p('siren.level', 0, 1, 0.5);
p('siren.echo', 0, 1, 0.6);
p('master.comp', 0, 1, 0, 30); // off by default, so projects from before it existed sound the same
p('master.drive', 0, 1, 0.25, 20);
p('master.fader', 0, 1, 0.75);

export const PARAMS: readonly ParamDef[] = defs;
export const PARAM_INDEX: ReadonlyMap<string, number> = new Map(defs.map((d, i) => [d.id, i]));

/** Fader position to gain: 0.75 is unity, the top is +10 dB, the bottom is silence. */
export function faderGain(x: number): number {
  if (x <= 0) return 0;
  const db = x >= 0.75 ? (x - 0.75) * 40 : x >= 0.25 ? (x - 0.75) * 60 : -30 - (0.25 - x) * 160;
  return Math.pow(10, db / 20) * Math.min(1, x * 40);
}

/** Big Knob corner frequencies in Hz, as marked on the filter in King Tubby's desk. Position 0 is "out". */
export const KNOB_STEPS = [0, 70, 100, 150, 200, 500, 1000, 2000, 3000, 5000, 7500];
