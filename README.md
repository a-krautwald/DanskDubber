# DanskDubber

A dub mixing desk in the browser. Load stems into channel strips, throw them into tape echo and spring reverb, sweep the mix with a big stepped high-pass filter, and add phaser and siren.

**Version 1.9.1.** Mix live, overdub your moves, save projects and export MP3 or WAV.

Built for desktop Chrome with mouse and keyboard. Everything runs in the browser: audio files are never uploaded.

**[Open DanskDubber](https://a-krautwald.github.io/DanskDubber/)**

![The whole desk playing a riddim: eight channel strips, effect returns, the filter, phaser, echo, spring and master sections, with the tape and timeline above](docs/screenshots/desk.webp)

## A closer look

Every stem on its own track of tape, in line with the timeline. Muted tracks fade back.

![The timeline and an eight-track tape showing the waveform of each stem, with a reel on either side](docs/screenshots/tape.webp)

| Ready-made riddims to play with | MP3 export with details and a cover |
|---|---|
| ![The list of eleven riddims, from roots to steppers, with room for saved projects](docs/screenshots/riddims.webp) | ![The export box with title, artist, album, year, track, genre, format and a cover picture](docs/screenshots/export.webp) |

## Keys

| Key | Does |
|---|---|
| Space / Home | Play or stop / back to the start |
| 1 to 8 | Mute channels |
| 9, 0 | Mute the echo and spring returns |
| Q W E R T Y U I (hold) | Throw channel 1 to 8 into the echo, even when muted |
| L | Loop on or off |
| A S D F G H J K (hold) | Throw channel 1 to 8 into the spring, even when muted |
| Z (hold) | Push the echo into runaway feedback |
| X | Kick the spring tank |
| C (hold) | Siren |
| V | Phaser in or out |
| B | Map a MIDI controller |
| ? | Show all keys |
| , and . | Step the Big Knob down and up |
| Esc | Kill all ringing sound |
| P | Record moves on or off |
| N, M | Section starts, ends at the playhead |
| O | Punch: record only inside the section |
| Ctrl Z, Ctrl Y | Undo, redo a pass |
| Ctrl S, Ctrl O | Save, open a project |

A channel that is running too hot lets out a puff of smoke. Turn down its gain or fader.

Knobs and faders: drag up and down, use the wheel, or focus and use the arrow keys. Shift gives fine control and double-click resets.

## The tape

Under the timeline, each stem's waveform is printed on its own track of an eight-track tape. It follows the timeline: click to jump, drag to select bars, use the wheel to zoom. Muted tracks are dimmed, and the edges of a section show as splices. The Tape button beside the timeline hides it, which leaves less to scroll on wide displays and longer faders on narrower ones. On small screens it starts hidden.

## Recording moves

Arm the channels to record with the red buttons (Shift-click arms only that one), press P, then play. Unarmed channels replay what they already have.

- **Touch** records while you hold a control, then returns to the earlier moves. Mutes and other switches stay where you put them.
- **Latch** keeps recording a control from the first touch until you stop.
- **Write** replaces everything on the armed channels.

Drag on the timeline to select bars for looping, punching in or clearing. Every run is a pass that can be undone.

## MIDI controllers

Press B (or **Map MIDI**), allow MIDI in Chrome, click a control on the desk, then move a knob, fader or pad. Esc finishes. Knobs, faders, buttons, pitch-bend faders and endless knobs are supported, and the transport buttons can be mapped too. Mappings are kept in the browser, not in the project.

## Riddims

The list at the top right holds ready-made riddims to dub, each with its own settings, and the projects you have saved. The riddims are original tunes, synthesised in the browser by `src/audio/riddims.ts`. Saved moves are timed against them, so a published riddim must not be changed: add a new one, and move the old one to `RETIRED` so that dubs made on it still open.

## Projects and export

A `.dub` file is an ordinary zip holding `project.json` and your original stem files, untouched. The current session is also autosaved in the browser and comes back on the next visit.

Export performs the whole song in the background with the same audio engine and gives you an MP3 (up to 320 kbps) or a 24-bit WAV.

An MP3 can carry a title, artist, album, year, track number, genre, comment and cover picture, and the BPM is added by itself. These details are saved with the project. Pictures larger than 1400 pixels are made smaller, and are never cropped.

MP3 encoding uses [LAME](https://lame.sourceforge.io) (LGPL) through [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) (MIT).

## Development

```
npm install
npm run dev      # local server
npm test         # audio engine tests
npm run build    # site in dist/
npm run single   # one self-contained HTML file in release/
```

`src/engine` is the audio engine, with no browser dependencies. `src/engine/params.ts` lists every control once; the interface sets controls only through `Desk.set()` in `src/audio/host.ts`, which is where automation and MIDI will connect.

Pushing to `main` tests, builds and deploys to GitHub Pages. In the repository settings, set Pages > Source to **GitHub Actions** once.
