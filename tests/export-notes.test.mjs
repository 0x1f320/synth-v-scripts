import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { lmdbFile } from "./lmdb-fixture.mjs";

const bundle = await build({
  entryPoints: ["src/note-management.ts"],
  bundle: true,
  format: "iife",
  write: false,
});

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const FOLDER = "/home/Library/Application Support/Dreamtonics/Synthesizer V Studio 2/scripts/";
const INDEX = `${FOLDER}.note-management.index.json`;
const plain = (value) => JSON.parse(JSON.stringify(value));

function property(object, name, initial) {
  let value = initial;
  object[`get${name}`] = () => value;
  object[`set${name}`] = (next) => { value = next; };
}

function createNote(values = {}) {
  const note = {};
  const defaults = {
    Onset: 0, Duration: 0, Pitch: 60, Detune: 0, Lyrics: "", Phonemes: "", LanguageOverride: "", MusicalType: "sing",
  };
  for (const [name, initial] of Object.entries(defaults)) property(note, name, values[name] ?? initial);
  let attributes = { muted: false, ...values.attributes };
  note.getEnd = () => note.getOnset() + note.getDuration();
  note.setTimeRange = (onset, duration) => { note.setOnset(onset); note.setDuration(duration); };
  note.getAttributes = () => ({ ...attributes });
  note.setAttributes = (next) => { attributes = { ...attributes, ...next }; };
  return note;
}

function createPitchControl(isCurve, position = 0, pitch = 0, points = []) {
  const control = {};
  property(control, "Position", position);
  property(control, "Pitch", pitch);
  if (isCurve) property(control, "Points", points);
  return control;
}

/** Linear automation. */
function createAutomation(defaultValue, initial = []) {
  const points = new Map(initial);
  const sorted = () => [...points].sort((a, b) => a[0] - b[0]);
  return {
    points: sorted,
    getInterpolationMethod: () => "Cubic",
    add: (time, value) => points.set(time, value),
    remove: (from, to) => { for (const [time] of sorted()) if (time >= from && time <= to) points.delete(time); },
    getPoints: (from, to) => sorted().filter(([time]) => time >= from && time <= to),
    get: (time) => {
      const before = sorted().filter(([t]) => t <= time).pop();
      const after = sorted().find(([t]) => t >= time);
      if (!before || !after) return (before ?? after)?.[1] ?? defaultValue;
      if (before[0] === after[0]) return before[1];
      return before[1] + ((after[1] - before[1]) * (time - before[0])) / (after[0] - before[0]);
    },
  };
}

/** A host list that counts from 1 and stays sorted, like the Lua host's. */
function createList(key) {
  const items = [];
  return {
    items,
    add(item) {
      item.getIndexInParent = () => items.indexOf(item) + 1;
      items.push(item);
      items.sort((a, b) => a[key]() - b[key]());
    },
    get: (index) => { assert.ok(items[index - 1], `bad index ${index}`); return items[index - 1]; },
    remove: (index) => { items.splice(index - 1, 1); },
  };
}

function createTrack(id, { notes = [], controls = [], pitchDelta = [], offset = 0, pitchOffset = 0, instrumental = false } = {}) {
  const noteList = createList("getOnset");
  const controlList = createList("getPosition");
  notes.forEach((values) => noteList.add(createNote(values)));
  controls.forEach((control) => controlList.add(control));
  const automation = { pitchDelta: createAutomation(0, pitchDelta), vibratoEnv: createAutomation(1) };
  const group = {
    getUUID: () => id,
    getName: () => "main",
    getNumNotes: () => noteList.items.length,
    getNote: noteList.get,
    addNote: noteList.add,
    getNumPitchControls: () => controlList.items.length,
    getPitchControl: controlList.get,
    addPitchControl: controlList.add,
    removePitchControl: controlList.remove,
    getParameter: (type) => {
      // Asking the real host for any other type adds it to the group, which can crash the editor.
      assert.ok(automation[type], `unsafe parameter: ${type}`);
      return automation[type];
    },
  };
  const reference = {
    getTarget: () => group,
    getTimeOffset: () => offset,
    getPitchOffset: () => pitchOffset,
    getOnset: () => offset,
    getEnd: () => offset + 1000,
    isMain: () => offset === 0,
    isInstrumental: () => instrumental,
    getParent: () => track,
  };
  const track = {
    getName: () => `Track ${id}`,
    getGroupReference: (index) => { assert.equal(index, 1); return reference; },
  };
  return {
    reference,
    notes: noteList.items,
    pitchDelta: automation.pitchDelta,
    points: () => controlList.items.filter((c) => !c.getPoints).map((c) => [c.getPosition(), c.getPitch()]),
    curves: () => controlList.items.filter((c) => c.getPoints)
      .map((c) => c.getPoints().map(([t, v]) => [c.getPosition() + t, c.getPitch() + v])),
  };
}

/** One millisecond is one blick. */
function setup(track, { files = new Map(), random = Math.random, computedPitch = () => 60, computedPhonemes = () => [], computedRap = () => ({}), canRemove = true, readOnly = () => false } = {}) {
  let current = track;
  let selection = [];
  let playhead = 0;
  let dialog;
  let confirmation;
  let undoRecords = 0;
  let shown;
  const messages = [];
  const reads = [];
  const hostMath = Object.create(Math, { random: { value: () => random() } });
  for (const name of ["floor", "round", "max", "min"]) hostMath[name] = Math[name];
  const context = {
    JSON: undefined,
    Math: hostMath,
    os: { getenv: (name) => (name === "HOME" ? "/home" : undefined), date: () => "2026-12-23 22:57:00", remove: (path) => (canRemove && files.delete(path) ? true : undefined) },
    io: {
      open(path, mode) {
        if (mode === "w" && readOnly(path)) return undefined;
        if (mode !== "w") {
          reads.push(path);
          if (!files.has(path)) return undefined;
        }
        let position = 0;
        return {
          seek: (_whence, offset) => { position = offset; },
          read: (length) => (length === "*a" ? files.get(path) : files.get(path).slice(position, position + length) || undefined),
          write: (text) => files.set(path, text),
          close() {},
        };
      },
    },
    SV: {
      QUARTER: 100,
      create: (type) => {
        if (type === "Note") return createNote();
        if (type === "PitchControlPoint") return createPitchControl(false);
        if (type === "PitchControlCurve") return createPitchControl(true);
        let value;
        let enabled = true;
        let callback;
        return {
          getValue: () => value,
          setValue: (next) => { value = next; },
          getEnabled: () => enabled,
          setEnabled: (next) => { enabled = next; },
          setValueChangeCallback: (next) => { callback = next; },
          input: (next) => { value = next; callback?.(next); },
        };
      },
      getMainEditor: () => ({
        getSelection: () => ({
          getSelectedNotes: () => selection,
          hasSelectedNotes: () => selection.length > 0,
          registerSelectionCallback() {},
          registerClearCallback() {},
        }),
        getCurrentGroup: () => current.reference,
      }),
      getProject: () => ({
        getFileName: () => "/song.svp",
        newUndoRecord: () => { undoRecords++; },
        getTimeAxis: () => ({
          // Exporting samples the pitch every 10 ms, which is 10 blicks here.
          getBlickFromSeconds: (seconds) => seconds * 1000,
          getSecondsFromBlick: (blick) => blick / 1000,
        }),
      }),
      getComputedAttributesForGroup: (reference) => {
        assert.equal(reference, current.reference);
        const notes = current.notes.map((note) => ({ phonemes: computedPhonemes(note), ...computedRap(note) }));
        return notes.some((note) => note.phonemes === undefined) ? [] : notes;
      },
      getComputedPitchForGroup: (reference, start, interval, count) => {
        assert.equal(reference, current.reference);
        const frames = Array.from({ length: count }, (_, i) => computedPitch(start + i * interval));
        return frames.includes(undefined) ? [] : frames;
      },
      getPlayback: () => ({ getPlayhead: () => playhead / 1000 }),
      setTimeout: (_delay, callback) => callback(),
      showCustomDialogAsync: (form, callback) => { dialog = { form, callback }; },
      showOkCancelBoxAsync: (_title, message, callback) => { confirmation = { message, callback }; },
      showMessageBoxAsync: (_title, message) => messages.push(message),
      refreshSidePanel: () => { render(); },
    },
  };
  const render = () => { shown = context.getSidePanelSectionState().rows.flatMap((row) => row.columns ?? []); };
  runInNewContext(bundle.outputFiles[0].text, context);
  render();

  const widget = (text) => {
    const found = shown.find((column) => column.text === text);
    assert.ok(found, `Missing widget: ${text}`);
    return found.value;
  };
  const dropdown = () => shown.filter((column) => column.type === "ComboBox")[1];
  const app = {
    files,
    messages,
    reads,
    open: () => shown[0].value.input(2),
    leave: () => shown[0].value.input(0),
    select: (...indexes) => { selection = indexes.map((index) => current.notes[index]); render(); },
    only: (...texts) => shown.filter((c) => c.type === "CheckBox").forEach((c) => c.value.input(texts.includes(c.text))),
    enabled: (text) => widget(text).getEnabled(),
    click: (text) => { assert.ok(widget(text).getEnabled(), `${text} is disabled`); widget(text).input(true); },
    answer: (name, status = "Ok") => dialog.callback({ status, answers: { name } }),
    delete: (ok = true) => { app.click("Delete"); confirmation.callback(ok); return confirmation.message; },
    export: (name) => { app.click("Export"); app.answer(name); },
    choices: () => [...dropdown().choices],
    choose: (index) => dropdown().value.input(index),
    moveTo: (next, position) => { current = next; playhead = position; selection = []; render(); },
    saved: () => [...files].filter(([path]) => path.startsWith(`${FOLDER}.note-management.`) && path !== INDEX)
      .map(([path, text]) => ({ id: path.slice(FOLDER.length + ".note-management.".length, -".json".length), ...JSON.parse(text) })),
    get undoRecords() { return undoRecords; },
  };
  app.open();
  return app;
}

const phonemes = [
  { leftOffset: -0.1, position: 0.4, activity: 0.8, strength: 1.2 },
  { leftOffset: 0.05, position: Number.NaN, activity: Number.NaN, strength: 0.5 },
];
const melody = () => createTrack("track-a", {
  notes: [
    { Onset: 100, Duration: 50, Pitch: 62, Detune: 5, Lyrics: "사", Phonemes: "s a", attributes: { phonemes } },
    { Onset: 160, Duration: 40, Pitch: 64, Lyrics: "랑", LanguageOverride: "korean", attributes: { muted: true } },
    { Onset: 300, Duration: 50, Pitch: 65, Lyrics: "해" },
  ],
});

test("buttons follow the note selection, the checked data, and the chosen file", () => {
  const app = setup(melody());
  assert.deepEqual(app.choices(), ["<Select Note Data>"]);
  assert.equal(app.enabled("Export"), false);
  assert.equal(app.enabled("Import"), false);
  app.select(0);
  assert.equal(app.enabled("Export"), true);
  app.only();
  assert.equal(app.enabled("Export"), false);
  app.only("Lyrics");
  app.export("Verse");
  assert.deepEqual(app.choices(), ["<Select Note Data>", "Verse"]);
  assert.equal(app.enabled("Import"), false);
  assert.equal(app.enabled("Delete"), false);
  app.choose(1);
  assert.equal(app.enabled("Import"), true);
  assert.equal(app.enabled("Delete"), true);
  app.choose(0);
  assert.equal(app.enabled("Import"), false);
  assert.equal(app.enabled("Delete"), false);
});

test("an export is stored under a UUID with its name, track, and voicebank inside", () => {
  const files = new Map([["/song.svp", JSON.stringify({
    tracks: [{ mainRef: { groupID: "track-a", database: { name: "Kasane Teto AI 2" } }, groups: [] }],
  })]]);
  const app = setup(melody(), { files });
  app.select(0);
  app.export("  Verse ");
  const [saved] = app.saved();
  assert.match(saved.id, UUID_V4);
  assert.equal(saved.name, "Verse");
  assert.deepEqual(saved.source, {
    trackId: "track-a", trackName: "Track track-a", groupId: "track-a", groupName: "main",
    projectFile: "/song.svp", voicebank: "Kasane Teto AI 2",
  });
});

test("an empty name becomes the date and time, and canceling saves nothing", () => {
  const app = setup(melody());
  app.select(0);
  app.click("Export");
  app.answer("Verse", "Cancel");
  assert.deepEqual(app.saved(), []);
  app.export("  ");
  assert.deepEqual(app.choices(), ["<Select Note Data>", "Notes - 2026-12-23 22:57:00"]);
});

test("a UUID that is already taken is generated again", () => {
  // The first two UUIDs are all zeros, the third is not.
  let calls = 0;
  const app = setup(melody(), { random: () => (calls++ < 62 ? 0 : 0.5) });
  app.select(0);
  app.export("One");
  app.export("Two");
  assert.deepEqual(app.saved().map((item) => item.name), ["One", "Two"]);
  assert.notEqual(app.saved()[0].id, app.saved()[1].id);
});

test("saved exports are listed after a restart and read from disk only once", () => {
  const first = setup(melody());
  first.select(0);
  first.export("Verse");
  first.export("Chorus");
  first.files.delete(`${FOLDER}.note-management.${first.saved()[1].id}.json`);

  const app = setup(melody(), { files: first.files });
  assert.deepEqual(app.choices(), ["<Select Note Data>", "Verse"]);
  const reads = app.reads.length;
  app.leave();
  app.open();
  app.select(0);
  assert.equal(app.reads.length, reads);
});

test("exports made by another running instance are kept", () => {
  const files = new Map();
  const one = setup(melody(), { files });
  const two = setup(melody(), { files });
  for (const [app, name] of [[one, "One"], [two, "Two"]]) {
    app.select(0);
    app.export(name);
  }
  assert.deepEqual(setup(melody(), { files }).choices(), ["<Select Note Data>", "One", "Two"]);
});

test("an export is deleted from the disk and the list after confirmation", () => {
  const app = setup(melody());
  app.select(0);
  ["One", "Two", "Three"].forEach(app.export);
  app.choose(2);
  assert.match(app.delete(false), /Delete "Two"\?/);
  assert.equal(app.saved().length, 3);
  assert.equal(app.enabled("Delete"), true);

  app.delete();
  assert.deepEqual(app.saved().map((file) => file.name), ["One", "Three"]);
  assert.deepEqual(app.choices(), ["<Select Note Data>", "One", "Three"]);
  // "Three" moved to the deleted position, but it must not end up selected.
  assert.equal(app.enabled("Import"), false);
  assert.deepEqual(app.messages, []);
  assert.deepEqual(setup(melody(), { files: app.files }).choices(), ["<Select Note Data>", "One", "Three"]);
});

test("deleting keeps exports made by another running instance", () => {
  const files = new Map();
  const one = setup(melody(), { files });
  const two = setup(melody(), { files });
  one.select(0);
  one.export("One");
  two.select(0);
  two.export("Two");
  one.choose(1);
  one.delete();
  assert.deepEqual(setup(melody(), { files }).choices(), ["<Select Note Data>", "Two"]);
});

test("an export that cannot be deleted is emptied, and a failure is reported", () => {
  const emptied = setup(melody(), { canRemove: false });
  emptied.select(0);
  emptied.export("Verse");
  emptied.choose(1);
  emptied.delete();
  assert.deepEqual([...emptied.files].filter(([path]) => path !== INDEX).map(([, text]) => text), [""]);
  assert.deepEqual(emptied.choices(), ["<Select Note Data>"]);
  assert.deepEqual(emptied.messages, []);

  let locked = false;
  const failing = setup(melody(), { readOnly: () => locked });
  failing.select(0);
  failing.export("Verse");
  locked = true;
  failing.choose(1);
  failing.delete();
  assert.equal(failing.saved().length, 1);
  assert.deepEqual(failing.choices(), ["<Select Note Data>", "Verse"]);
  assert.match(failing.messages[0], /Could not delete "Verse"/);
});

test("notes are recreated at the playhead in another track", () => {
  const source = melody();
  const target = createTrack("track-b", { offset: 1000 });
  const app = setup(source);
  app.select(1, 0);
  app.export("Verse");
  app.moveTo(target, 1500);
  app.choose(1);
  app.click("Import");

  assert.equal(app.undoRecords, 1);
  assert.deepEqual(app.messages, []);
  const [first, second] = target.notes;
  assert.equal(target.notes.length, 2);
  assert.deepEqual([first.getOnset(), first.getDuration(), first.getPitch(), first.getDetune()], [500, 50, 62, 5]);
  assert.deepEqual([first.getLyrics(), first.getPhonemes()], ["사", "s a"]);
  assert.deepEqual(plain(first.getAttributes().phonemes), [
    { leftOffset: -0.1, position: 0.4, activity: 0.8, strength: 1.2 },
    { leftOffset: 0.05, strength: 0.5 },
  ]);
  assert.deepEqual([second.getOnset(), second.getLyrics(), second.getLanguageOverride()], [560, "랑", "korean"]);
  assert.equal(second.getAttributes().muted, true);
});

test("only checked data is exported", () => {
  const app = setup(melody());
  app.select(0);
  app.only("Note Position / Length", "Phoneme Strength");
  app.export("Verse");
  assert.deepEqual(app.saved()[0].fields, ["position", "phonemeStrength"]);
  assert.deepEqual(app.saved()[0].notes, [{
    onset: 0, duration: 50, pitch: 62, detune: 5, musicalType: "sing", muted: false,
    phonemeStrength: [{ activity: 0.8, strength: 1.2 }, { strength: 0.5 }],
  }]);
});

test("unedited phonemes are exported with their computed values", () => {
  const source = createTrack("track-a", {
    notes: [
      { Onset: 0, Duration: 50, Lyrics: "a" },
      { Onset: 50, Duration: 50, Lyrics: "됐", attributes: { phonemes: [{ leftOffset: Number.NaN, position: 0.9, activity: Number.NaN, strength: 0.7 }] } },
    ],
  });
  const target = createTrack("track-b");
  const app = setup(source, {
    computedPhonemes: (note) => (note.getLyrics() === "a"
      ? [{ symbol: "a", activity: null, position: null }]
      : [{ symbol: "dw", activity: 0.8, position: 0.3 }, { symbol: "t", activity: 0.4, position: 0.6 }]),
  });
  app.select(1);
  app.only("Note Position / Length", "Phoneme Timing", "Phoneme Strength");
  app.export("Verse");
  const [note] = app.saved()[0].notes;
  assert.deepEqual(note.phonemeTiming, [{ position: 0.9 }, { position: 0.6 }]);
  assert.deepEqual(note.phonemeStrength, [{ activity: 0.8, strength: 0.7 }, { activity: 0.4 }]);

  app.moveTo(target, 500);
  app.choose(1);
  app.click("Import");
  assert.deepEqual(plain(target.notes[0].getAttributes().phonemes), [
    { position: 0.9, activity: 0.8, strength: 0.7 },
    { position: 0.6, activity: 0.4 },
  ]);
});

// Each take is the start of its first phoneme, then [symbol, duration, activity, position].
// The editor writes a space after every colon.
const record = (onset, end, rapTone, takes) => JSON.stringify({
  7: [onset, end], B: rapTone, C: 0.25,
  5: takes.map(([a, ...phonemes]) => ({ a, 6: phonemes.map(([symbol, c, d, e]) => ({ a: symbol, c, d, e })) })),
}).replaceAll('":', '": ');

test("automatic phoneme boundaries come from the render cache", () => {
  const cache = lmdbFile([
    [["b_1", "x"], ["n_0", record(1.0, 1.1, 0.5, [[-0.5, ["s", 0.5], ["a", 0.1]]])]],
    [
      ["n_1", "not json"],
      // Same time, but another voice's note: its rap tone differs.
      ["n_2", record(1.0, 1.1, 0.7, [[-0.9, ["s", 0.9], ["a", 0.1]]])],
      // Large values are stored on their own pages. The second take has the matching consonant.
      ["n_3", record(1.1, 1.2, 0.5, [
        [-0.2, ["d", 0.2, 0.1, 0.1], ["a", 0.05], ["t", 0.05]],
        [-0.04, ["d", 0.04, 0.3, 0.6], ["a", 0.07], ["t", 0.03]],
      ]) + " ".repeat(1500)],
    ],
    [["o_1", "x"]],
  ]);
  const files = new Map([
    ["/song.svp", JSON.stringify({ uuid: "song-id", tracks: [] })],
    [`${FOLDER}../cache/song-id/song-id.lmdb/data.mdb`, cache],
  ]);
  const source = createTrack("track-a", {
    notes: [
      { Onset: 0, Duration: 100, Lyrics: "사" },
      { Onset: 100, Duration: 100, Lyrics: "닫", attributes: { phonemes: [{ leftOffset: Number.NaN }, { leftOffset: 0.01 }] } },
      { Onset: 200, Duration: 100, Lyrics: "나" },
    ],
    offset: 1000,
  });
  const app = setup(source, {
    files,
    computedRap: () => ({ rapTone: 0.5, rapIntonation: 0.25 }),
    computedPhonemes: (note) => (note.getLyrics() === "닫"
      ? [{ symbol: "d", position: 0.6, activity: 0.3 }, { symbol: "a" }, { symbol: "t" }]
      : [{ symbol: "s" }, { symbol: "a" }]),
  });
  app.select(0, 1, 2);
  app.only("Phoneme Timing");
  app.export("Verse");
  const starts = app.saved()[0].notes.map((note) => note.phonemeTiming.map((phoneme) => phoneme.leftOffset?.toFixed(3)));
  // The edited boundary wins, and the note that is not cached stays automatic.
  assert.deepEqual(plain(starts), [["-0.500", "0.000"], ["-0.040", "0.010", "0.070"], [null, null]]);
  assert.match(app.messages[0], /1 of 3 notes\. They are not in the render cache/);
});

/** Exports one note sung "s a" with the given cache file; returns the starts and the message. */
function exportTiming(cache, { project = { uuid: "song-id", tracks: [] }, phonemes } = {}) {
  const files = new Map([["/song.svp", JSON.stringify(project)]]);
  if (cache !== undefined) files.set(`${FOLDER}../cache/song-id/song-id.lmdb/data.mdb`, cache);
  const source = createTrack("track-a", {
    notes: [{ Onset: 0, Duration: 100, attributes: phonemes && { phonemes } }], offset: 1000,
  });
  const app = setup(source, {
    files,
    computedRap: () => ({ rapTone: 0.5, rapIntonation: 0.25 }),
    computedPhonemes: () => [{ symbol: "s", position: 0.6, activity: 0.3 }, { symbol: "a" }],
  });
  app.select(0);
  app.only("Phoneme Timing");
  app.export("Verse");
  assert.equal(app.saved().length, 1);
  return {
    starts: app.saved()[0].notes[0].phonemeTiming.map((phoneme) => phoneme.leftOffset?.toFixed(3) ?? null),
    message: app.messages[0],
  };
}

test("cache records that may belong to other notes are not used", () => {
  const starts = (...takes) => plain(exportTiming(lmdbFile([[["n_0", record(1, 1.1, 0.5, takes)]]])).starts);
  const take = (start, symbol = "s", activity = 0.3) => [start, [symbol, -start, activity, 0.6], ["a", 0.1]];
  const none = [null, null];
  assert.deepEqual(starts(take(-0.2)), ["-0.200", "0.000"]);
  assert.deepEqual(starts(take(-0.2, "t")), none, "other phonemes");
  assert.deepEqual(starts(take(-0.2, "s", 0.4)), none, "other activity");
  assert.deepEqual(starts(take(-0.2), take(-0.3)), none, "retakes that differ");
  assert.deepEqual(starts(take(-0.2), take(-0.2)), ["-0.200", "0.000"], "retakes that agree");
});

test("a cache that cannot be read does not stop the export, and the message says why", () => {
  const good = lmdbFile([[["n_0", record(1, 1.1, 0.5, [[-0.2, ["s", 0.2, 0.3, 0.6], ["a", 0.1]]])]]]);
  const check = (cache, options, message) => {
    const result = exportTiming(cache, options);
    assert.deepEqual(plain(result.starts), [null, null]);
    assert.match(result.message, message);
  };
  check(good, { project: {} }, /1 of 1 notes\. Save the project/);
  check(undefined, {}, /has no render cache/);
  check("not a database", {}, /could not be read/);
  check(good.slice(0, 9000), {}, /could not be read/);
  check(lmdbFile([[["n_0", '{"new":"format"}']]]), {}, /could not be read/);
  check(lmdbFile([[["o_1", "x"]]]), {}, /not in the render cache/);

  // Nothing is missing when every boundary was edited.
  const edited = exportTiming(undefined, { phonemes: [{ leftOffset: -0.1 }, { leftOffset: 0.02 }] });
  assert.deepEqual(plain(edited.starts), ["-0.100", "0.020"]);
  assert.equal(edited.message, undefined);
});

test("importing automatic timing clears the boundaries edited in the receiving note", () => {
  const target = createTrack("track-b", {
    notes: [{ Onset: 0, Duration: 100, attributes: { phonemes: [{ leftOffset: -0.2, position: 0.1, activity: 0.3, strength: 0.4 }] } }],
  });
  const app = setup(createTrack("track-a", { notes: [{ Onset: 0, Duration: 50 }] }), {
    computedPhonemes: () => [{ symbol: "s", activity: 0.8, position: 0.6 }],
  });
  app.select(0);
  app.only("Phoneme Timing");
  app.export("Verse");
  app.moveTo(target, 0);
  app.choose(1);
  app.click("Import");
  assert.deepEqual(plain(target.notes[0].getAttributes().phonemes), [{ position: 0.6, activity: 0.3, strength: 0.4 }]);
});

test("exporting before the phonemes are computed saves nothing", () => {
  const app = setup(melody(), { computedPhonemes: () => undefined });
  app.select(0);
  app.only("Phoneme Timing");
  app.click("Export");
  assert.match(app.messages[0], /not ready yet/);
  assert.deepEqual(app.saved(), []);
});

test("without positions the data goes onto the notes from the playhead on", () => {
  const target = createTrack("track-b", {
    notes: [
      { Onset: 0, Duration: 100, Lyrics: "a" },
      { Onset: 100, Duration: 100, Pitch: 50, Lyrics: "b", attributes: { phonemes: [{ leftOffset: 0.3, strength: 0.1 }] } },
    ],
  });
  const app = setup(melody());
  app.select(0, 1);
  app.only("Lyrics", "Phoneme Timing");
  app.export("Verse");
  app.moveTo(target, 100);
  app.choose(1);
  app.click("Import");

  assert.deepEqual(target.notes.map((note) => note.getLyrics()), ["a", "사"]);
  assert.equal(target.notes[1].getPitch(), 50);
  assert.deepEqual(plain(target.notes[1].getAttributes().phonemes), [
    { leftOffset: -0.1, position: 0.4, strength: 0.1 },
    { leftOffset: 0.05 },
  ]);
  assert.deepEqual(app.messages, ["Only 1 of the 2 exported notes had a note to go onto."]);

  app.moveTo(target, 500);
  app.click("Import");
  assert.equal(app.undoRecords, 1);
  assert.match(app.messages[1], /no notes at or after the playhead/);
});

test("the pitch line is exported as sung, even when nothing was drawn", () => {
  const source = createTrack("track-a", {
    notes: [{ Onset: 100, Duration: 40 }, { Onset: 140, Duration: 40 }, { Onset: 180, Duration: 40 }],
    offset: 1000,
    pitchOffset: 12,
  });
  // A rest from 1130 to 1140 splits the line. The host reports it as 0, the manual says null.
  const app = setup(source, {
    computedPitch: (time) => (time === 1130 ? 0 : time === 1140 ? null : 72 + (time - 1100) / 100),
  });
  app.select(0, 1);
  app.only("Pitch Graph");
  app.export("Verse");
  const [{ start, end, curves }] = app.saved()[0].pitch;
  assert.deepEqual([start, end], [0, 80]);
  assert.deepEqual(
    curves.map((curve) => curve.map(([time, pitch]) => [time, Number(pitch.toFixed(6))])),
    [[[0, 60], [10, 60.1], [20, 60.2]], [[50, 60.5], [60, 60.6], [70, 60.7], [80, 60.8]]],
  );
});

test("everything behind the pitch line is stored with it", () => {
  const source = createTrack("track-a", {
    notes: [{ Onset: 100, Duration: 100, attributes: { dF0VbrMod: 0.2, expValueX: -1, expValueY: Number.NaN } }],
    controls: [createPitchControl(false, 150, 61), createPitchControl(false, 250, 63), createPitchControl(true, 50, 60, [[0, 0], [100, 10]])],
    pitchDelta: [[100, 0], [150, 50], [300, 200]],
  });
  const app = setup(source);
  app.select(0);
  app.only("Pitch Graph");
  app.export("Verse");
  const [saved] = app.saved();
  assert.deepEqual(saved.notes, [{ pitchAttributes: { dF0VbrMod: 0.2, expValueX: -1 } }]);
  const [{ manualPoints, manualCurves, parameters }] = saved.pitch;
  assert.deepEqual(manualPoints, [[50, 61]]);
  assert.deepEqual(manualCurves, [[[0, 65], [50, 70]]]);
  assert.deepEqual(parameters, {
    pitchDelta: { interpolation: "Cubic", points: [[0, 0], [50, 50], [100, 100]] },
    vibratoEnv: { interpolation: "Cubic", points: [[0, 1], [100, 1]] },
  });
});

test("exporting before the pitch line is computed saves nothing", () => {
  const app = setup(melody(), { computedPitch: () => undefined });
  app.select(0);
  app.click("Export");
  assert.match(app.messages[0], /not ready yet/);
  app.only("Lyrics");
  app.export("Words");
  assert.deepEqual(app.saved().map((item) => item.name), ["Words"]);
});

test("an imported pitch line replaces only the manual pitch under it", () => {
  const source = createTrack("track-a", { notes: [{ Onset: 100, Duration: 20 }] });
  const target = createTrack("track-b", {
    controls: [createPitchControl(false, 510, 40), createPitchControl(true, 450, 50, [[0, 0], [100, 1]])],
    pitchDelta: [[0, 10], [1000, 10]],
  });
  const app = setup(source, { computedPitch: (time) => (time < 110 ? 65 : 70) });
  app.select(0);
  app.export("Verse");
  app.moveTo(target, 500);
  app.choose(1);
  app.click("Import");

  assert.deepEqual(target.points(), []);
  assert.deepEqual(plain(target.curves()), [
    [[450, 50], [500, 50.5]],
    [[500, 65], [510, 70], [520, 70]],
    [[520, 50.7], [550, 51]],
  ]);
  assert.deepEqual(target.pitchDelta.points(), [
    [0, 10], [499, 10], [500, 0], [520, 0], [521, 10], [1000, 10],
  ]);
});

test("importing is refused where notes would not be usable", () => {
  const app = setup(melody());
  app.select(0);
  app.export("Verse");
  app.choose(1);
  const instrumental = createTrack("track-b", { instrumental: true });
  app.moveTo(instrumental, 0);
  app.click("Import");
  const group = createTrack("track-c", { offset: 1000 });
  app.moveTo(group, 100);
  app.click("Import");
  assert.equal(app.messages.length, 2);
  assert.equal(app.undoRecords, 0);
  assert.equal(instrumental.notes.length + group.notes.length, 0);
});
