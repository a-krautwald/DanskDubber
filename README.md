# DanskDubber

A dub mixing desk in the browser. Load stems into channel strips, throw them into tape echo and spring reverb, and sweep the mix with a big stepped high-pass filter.

**Status: 0.3.0, moves can be recorded and overdubbed.** Saving projects and MP3 export come next.

Built for desktop Chrome with mouse and keyboard. Everything runs in the browser: audio files are never uploaded.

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
| , and . | Step the Big Knob down and up |
| Esc | Kill all ringing sound |
| P | Record moves on or off |
| N, M | Section starts, ends at the playhead |
| O | Punch: record only inside the section |
| Ctrl Z, Ctrl Y | Undo, redo a pass |

Knobs and faders: drag up and down, use the wheel, or focus and use the arrow keys. Shift gives fine control and double-click resets.

## Recording moves

Arm the channels to record with the red buttons (Shift-click arms only that one), press P, then play. Unarmed channels replay what they already have.

- **Touch** records while you hold a control, then returns to the earlier moves. Mutes and other switches stay where you put them.
- **Latch** keeps recording a control from the first touch until you stop.
- **Write** replaces everything on the armed channels.

Drag on the timeline to select bars for looping, punching in or clearing. Every run is a pass that can be undone.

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
