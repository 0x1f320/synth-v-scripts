# Synthesizer V2 Userscripts

**English** · [한국어](README.ko.md)

[![CI](https://img.shields.io/github/actions/workflow/status/0x1f320/synth-v-scripts/ci.yml?style=flat&colorA=000000&colorB=000000)](https://github.com/0x1f320/synth-v-scripts/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/0x1f320/synth-v-scripts?include_prereleases&style=flat&colorA=000000&colorB=000000)](https://github.com/0x1f320/synth-v-scripts/releases)
[![license](https://img.shields.io/github/license/0x1f320/synth-v-scripts?style=flat&colorA=000000&colorB=000000)](LICENSE)

A collection of userscripts for [Synthesizer V Studio 2](https://dreamtonics.com/synthesizerv/).

## Features

### Advanced Playback — `playback.js`

A side panel that keeps the editor centered on whatever is currently playing.

- **Follow Playback State** — check this to follow playback started from Synthesizer V's transport or keyboard shortcuts, including loop playback. Following stops when playback pauses or stops and resumes on the next play. Uncheck to return to the panel's Play/Pause controls; changing the checkbox never starts or pauses audio. Off by default.
- **Scroll following** — horizontal (time) and vertical (pitch) auto-scroll. Vertical scroll moves smoothly toward the median pitch of the notes around the playhead (1 before, 5 ahead), and you can adjust how long that movement takes (duration, in ms).
- **Track focusing** — automatically switches the current track/group to whatever plays under the playhead. Choose which tracks to consider, or toggle the whole feature off.
- **Playhead position** — a slider for where the playhead sits in the viewport while playing. Ranges from 0.05 to 0.95, where value × 100% is the horizontal position from the left (e.g. 0.25 → 25%).

### Parameter Control — `parameter-control.lua`

A side panel for applying a delta to parameter curves over the selected notes.

- Choose a base parameter, including Tone Shift, Mouth Opening, and Rap Intonation.
- Choose a base parameter or a specific **Vocal Mode** entry directly from the Target dropdown. Vocal mode entries are read from the selected group's defined vocal modes, falling back to the current group when no group is selected.
- Use **Define Preset...** to create a preset. In the dialog, set a preset name and move the sliders for every target the preset should control; zero-valued sliders are ignored.
- Presets are saved per voicebank (`database.name`) and shared across projects, tracks, and groups using that voicebank. Identification uses the last saved SVP, with group overrides taking precedence over the track's voicebank. Save after changing a voicebank or adding groups. If the voicebank cannot be identified, preset editing is disabled; no group-specific or shared fallback store is used.
- Existing group presets are imported into the matching voicebank store when their saved project is opened. Original files are preserved, and previously imported presets are not imported again after deletion. Legacy presets whose voicebank cannot be identified remain in their original files.
- Use **Extract Preset...** to create a preset from the current selection. The script samples enabled parameter and vocal mode values across the selected notes' quantized range, uses the median value for each detected target, and shows only detected targets in the preset dialog.
- Selecting a saved preset changes the Delta slider to percent mode. Applying a preset uses `entry amount * delta percent`, so a `0.5` Tension entry with Delta `50%` applies `0.25`.
- Adjust the delta with a slider, then apply it to the selected notes' time ranges.
- If no notes are selected, the script shows a warning dialog instead of editing the project.

### Note Management — `note-management.lua`

A side panel that groups note editing tools behind a single **Feature** dropdown. Selecting a feature swaps the controls below the dropdown for that feature's own controls, and each feature keeps its values when you switch away and back.

> This script used to be `note-management.js`. It is now a Lua script because only Lua scripts can read and write files. When upgrading, delete the old `note-management.js` so the panel does not appear twice.

- **Pitch Line to Points** — converts the manual pitch lines (pitch control curves) under the selected notes into pitch points, one every **Interval** ms (10–500 ms, default 50 ms) of real time, so tempo changes are respected. Only the part of a line inside the selected notes' time ranges is converted; the parts outside stay as pitch lines. Existing pitch points are left untouched. Requires Studio 2 Pro 2.1.2 or later.
- **Find Lyrics** — selects notes by their lyrics in the group open in the piano roll. Type the text and press **Find** to go to the first match, use **Previous** / **Next** to step through them (starting from the selection, or the playhead when nothing is selected, and wrapping around), or press **Select All** to select every match at once. **Previous**, **Next**, and **Select All** are enabled only when there are matches. Going to a match that is out of view scrolls the piano roll to it.
  - The text can span several notes: `hello` finds `hel` + `lo`. Case and spaces are ignored, and `-` / `+` continuation notes are skipped over and selected along with the match.
  - **Match whole notes only** — keeps only matches that start and end at note boundaries, so `la` no longer finds `lala`. Off by default.
  - **Include notes outside the group range** — also searches notes hidden because the group was shortened on the track. Off by default; notes crossing the edge of the range are always searched.
- **Export Notes** — saves the selected notes to a file and recreates them in any track, group, or project.
  - Check what to take along: **Note Position / Length** (including pitch), **Lyrics**, **User-Defined Phonemes**, **Phoneme Timing**, **Phoneme Strength**, and **Pitch Graph** (the pitch line shown in the piano roll, whether generated or drawn, sampled every 10 ms). The pitch line has to be computed before exporting, and it is imported as manual pitch lines. The manual pitch points and lines, Pitch Deviation, vibrato, and expression settings behind it are saved in the file too, but not applied on import because the line already contains their effect.
  - Phoneme timing and strength include the values the editor computed for phonemes you have not edited: the position and activity of consonants. Every phoneme boundary keeps its exact position. Scripts cannot ask the editor for automatic boundaries, so they are read from the editor's render cache: the project has to be saved once, rendered, and the cache has to be enabled and in its default location. A message tells you when some could not be found, or have several versions that cannot be told apart, and why; those follow the target voice instead.
  - **Export** asks for a name; leave it empty to use `Notes - YYYY-MM-DD HH:mm:ss`. The export appears in the dropdown right away.
  - To import, open the target track, place the playhead, choose the export in the dropdown, and press **Import**. The first note lands on the playhead. Existing notes stay, and an imported pitch graph replaces the manual pitch under it.
  - **Delete** removes the export chosen in the dropdown, after asking for confirmation. This cannot be undone. Notes already imported stay.
  - Without **Note Position / Length** there are no notes to create, so the data is applied in order to the existing notes from the playhead on.
  - Exports are stored in the scripts folder as `.note-management.<UUID>.json`, listed in `.note-management.index.json`. Each file also records the source track (by the UUID of its main group), group, project, and the voicebank named in the last saved project.

### Hello World — `hello-world.js`

A minimal example script, handy as a template for new scripts.

## Installation

1. On the [Releases page](https://github.com/0x1f320/synth-v-scripts/releases), download the `.js` or `.lua` file(s) you want from the latest release (or any specific version).
2. Drop them into the Synthesizer V Studio 2 scripts folder:

   | OS | Path |
   | --- | --- |
   | macOS | `~/Library/Application Support/Dreamtonics/Synthesizer V Studio 2/scripts` |
   | Windows | `%APPDATA%\Dreamtonics\Synthesizer V Studio 2\scripts` |

3. Restart Studio 2 (or reopen the **Scripts** menu). The script appears under its menu entry.

> Tip: you can also open the scripts folder directly from the editor's **Scripts** menu.

## Development

Stack: **TypeScript** · **esbuild** (JS bundling) + **SWC** (ES5 downleveling) · **typescript-to-lua** (Lua bundling) · **Biome** (lint/format) · **semantic-release** · **pnpm**.

> Studio 2 JavaScript scripts are ES5-only — no arrow function, class, or `let`/`const` syntax. The JS build bundles each JS entry with esbuild and downlevels it with SWC. Note Management and Parameter Control are distributed only as Lua 5.4 bundles through typescript-to-lua.

```sh
pnpm install
pnpm build       # build JS scripts and the Lua-only bundles into dist/
```

| Command | Description |
| --- | --- |
| `pnpm build` | Build JS scripts and the Lua-only `note-management.lua` and `parameter-control.lua` into `dist/`. |
| `pnpm build:js` | Type-check, bundle, and downlevel JavaScript script entries to `dist/*.js`; `src/note-management.ts` and `src/parameter-control.ts` are intentionally excluded because they are distributed only as Lua. |
| `pnpm build:lua` | Compile `src/note-management.ts` and `src/parameter-control.ts` to `dist/*.lua`. |
| `pnpm typecheck` | Type-check only (`tsc --noEmit`). |
| `pnpm test` | Build JavaScript and test every script with a simulated Synthesizer V host. |
| `pnpm test:lua` | Build and test the Lua scripts in Lua 5.4 (requires `lua` on PATH). |
| `pnpm lint` | Lint with Biome. |
| `pnpm check` | Biome lint + format check. |
| `pnpm format` | Format the codebase with Biome. |

Most top-level `src/*.ts` files are JavaScript entry points; `src/note-management.ts` and `src/parameter-control.ts` are Lua-only entries compiled by `build:lua`. Shared code lives under `src/common` and `src/ui` and is imported via the `@/` alias, then inlined into each bundle at build time.

### Workflow

- **Always open a pull request** targeting `dev` — don't push straight to `dev` or `main`.
- **Use [Conventional Commits](https://www.conventionalcommits.org/)** — releases are fully automated with semantic-release:
  - `feat:` bumps the minor version; `fix:`, `perf:`, and `refactor:` bump the patch version.
  - Merging to **`dev`** publishes a prerelease (`x.y.z-dev.N`); merging to **`main`** publishes a stable release.
  - Each release creates or updates `CHANGELOG.md` and commits it together with the package version. Entries start with the first release after changelog support is enabled; earlier releases remain available on GitHub.
  - Each GitHub release attaches the built `dist/*.js` files and Lua bundles such as `dist/parameter-control.lua` as individual downloadable assets.

## License

[MIT](LICENSE)
