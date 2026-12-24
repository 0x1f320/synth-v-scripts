import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const bundle = await build({
  entryPoints: ["src/note-management.ts"],
  bundle: true,
  format: "iife",
  write: false,
});
const script = bundle.outputFiles[0].text;

/** One note per lyric, each 100 blicks long; 1 second is 1 blick. */
function setup(lyrics, { selected = [], playhead = 0, timeOffset = 0, view = [0, 1e6], pitch = 60, range } = {}) {
  const notes = lyrics.map((lyric, index) => ({
    getLyrics: () => lyric,
    getOnset: () => index * 100,
    getEnd: () => (index + 1) * 100,
    getPitch: () => pitch,
    // The script is built for Lua, where the host counts from 1.
    getIndexInParent: () => index + 1,
  }));
  let selection = selected.map((index) => notes[index]);
  const scrolls = [];
  let refreshes = 0;
  const group = { getNumNotes: () => notes.length, getNote: (index) => notes[index - 1] };

  const context = {
    SV: {
      create: () => {
        let value;
        let enabled = true;
        let callback;
        return {
          getValue: () => value,
          setValue: (next) => { value = next; },
          getEnabled: () => enabled,
          setEnabled: (next) => { enabled = next; },
          setValueChangeCallback: (next) => { callback = next; },
          // The host only calls back for changes made by the user.
          input: (next) => { value = next; callback?.(next); },
        };
      },
      getMainEditor: () => ({
        getSelection: () => ({
          getSelectedNotes: () => selection.slice(),
          hasSelectedNotes: () => selection.length > 0,
          clearAll: () => { selection = []; },
          selectNote: (note) => {
            assert.ok(!selection.includes(note), "note selected twice");
            selection.push(note);
          },
          registerSelectionCallback: () => {},
          registerClearCallback: () => {},
        }),
        getCurrentGroup: () => ({
          getTarget: () => group,
          getTimeOffset: () => timeOffset,
          isMain: () => range === undefined,
          getOnset: () => range[0],
          getEnd: () => range[1],
        }),
        getNavigation: () => ({
          getTimeViewRange: () => view,
          getValueViewRange: () => [48, 72],
          setTimeLeft: (time) => scrolls.push(["time", time]),
          setValueCenter: (value) => scrolls.push(["pitch", value]),
        }),
      }),
      getProject: () => ({ getTimeAxis: () => ({ getBlickFromSeconds: (seconds) => seconds }) }),
      getPlayback: () => ({ getPlayhead: () => playhead }),
      refreshSidePanel: () => { refreshes++; },
    },
  };
  runInNewContext(script, context);

  const columns = () => context.getSidePanelSectionState().rows.flatMap((row) => row.columns ?? []);
  const widget = (text) => columns().find((column) => column.text === text).value;
  columns()[0].value.input(1);
  const query = columns().find((column) => column.type === "TextBox");
  // What the host shows: labels only change when the panel is refreshed.
  let shownStatus;
  const render = () => {
    const last = [...context.getSidePanelSectionState().rows].pop();
    shownStatus = last.type === "Label" ? last.text : undefined;
  };
  render();
  context.SV.refreshSidePanel = () => { refreshes++; render(); };
  refreshes = 0;
  return {
    type: (text) => query.value.input(text),
    wholeNotes: () => widget("Match whole notes only").input(true),
    includeOutside: () => widget("Include notes outside the group range").input(true),
    click: (text) => {
      assert.ok(widget(text).getEnabled(), `${text} is disabled`);
      widget(text).input(true);
    },
    enabled: () => ["Previous", "Next", "Select All", "Find"].filter((text) => widget(text).getEnabled()),
    selected: () => selection.map((note) => note.getIndexInParent() - 1),
    status: () => shownStatus,
    scrolls,
    get refreshes() { return refreshes; },
  };
}

test("text spanning several notes is found, refreshing the panel only when the status changes", () => {
  const app = setup(["나", "사", "랑", "해", "너"]);
  assert.equal(app.status(), undefined);
  app.type("사랑해");
  assert.equal(app.status(), "1 match");
  assert.deepEqual(app.selected(), []);
  assert.equal(app.refreshes, 1);
  app.type("사랑");
  assert.equal(app.refreshes, 1);
  app.type("사랑해");
  app.click("Next");
  assert.deepEqual(app.selected(), [1, 2, 3]);
  assert.equal(app.status(), "1 of 1");
  app.type("");
  assert.equal(app.status(), undefined);
});

test("case and spaces are ignored and part of a lyric matches", () => {
  const app = setup(["Hel", "lo", "World", "other"]);
  app.type("LO wor");
  app.click("Next");
  assert.deepEqual(app.selected(), [1, 2]);
});

test("continuation notes are skipped over and selected with the match", () => {
  const app = setup(["사", "-", "랑", "-", "+", "해"]);
  app.type("사랑");
  app.click("Next");
  assert.deepEqual(app.selected(), [0, 1, 2, 3, 4]);
});

test("a continuation lyric can be searched for itself", () => {
  const app = setup(["a", "-", "b", "+", "-"]);
  app.type("-");
  app.click("Select All");
  assert.deepEqual(app.selected(), [1, 4]);
});

test("whole notes only drops matches that start or end inside a note", () => {
  const app = setup(["lala", "la", "lab", "la"]);
  app.type("la");
  assert.equal(app.status(), "4 matches");
  app.wholeNotes();
  assert.equal(app.status(), "2 matches");
  app.click("Select All");
  assert.deepEqual(app.selected(), [1, 3]);
});

test("whole notes only still finds a match overlapping a rejected one", () => {
  const app = setup(["xa", "a", "a"]);
  app.type("aa");
  app.wholeNotes();
  app.click("Next");
  assert.deepEqual(app.selected(), [1, 2]);
});

test("select all selects a note shared by two matches once", () => {
  const app = setup(["a", "ba", "b"]);
  app.type("ab");
  app.click("Select All");
  assert.deepEqual(app.selected(), [0, 1, 2]);
});

test("next and previous step from the current match and wrap around", () => {
  const app = setup(["a", "b", "a", "b", "a"]);
  app.type("a");
  const visited = [];
  for (const direction of ["Next", "Next", "Next", "Next", "Previous", "Previous"]) {
    app.click(direction);
    visited.push(app.selected()[0]);
  }
  assert.deepEqual(visited, [0, 2, 4, 0, 4, 2]);
  assert.equal(app.status(), "2 of 3");
});

test("stepping starts from the selected notes when they are not a match", () => {
  const next = setup(["a", "b", "a", "b", "a"], { selected: [3] });
  next.type("a");
  next.click("Next");
  assert.deepEqual(next.selected(), [4]);

  const previous = setup(["a", "b", "a", "b", "a"], { selected: [3] });
  previous.type("a");
  previous.click("Previous");
  assert.deepEqual(previous.selected(), [2]);

  const atStart = setup(["a", "b", "a", "b", "a"], { selected: [0, 1] });
  atStart.type("a");
  atStart.click("Next");
  assert.deepEqual(atStart.selected(), [2]);
});

test("stepping starts from the playhead in group time when nothing is selected", () => {
  const options = { playhead: 1150, timeOffset: 1000 };
  const next = setup(["a", "a", "a"], options);
  next.type("a");
  next.click("Next");
  assert.deepEqual(next.selected(), [2]);

  const previous = setup(["a", "a", "a"], options);
  previous.type("a");
  previous.click("Previous");
  assert.deepEqual(previous.selected(), [1]);
});

test("the piano roll scrolls only to matches out of view", () => {
  const visible = setup(["a", "b"]);
  visible.type("b");
  visible.click("Next");
  assert.deepEqual(visible.scrolls, []);

  const hidden = setup(["a", "b"], { timeOffset: 1000, view: [0, 400], pitch: 80 });
  hidden.type("b");
  hidden.click("Next");
  assert.deepEqual(hidden.scrolls, [["time", 950], ["pitch", 80]]);
});

test("the selection is kept when there is nothing to select", () => {
  const app = setup(["a", "b"], { selected: [1] });
  for (const text of ["", " ", "zzz"]) {
    app.type(text);
    app.click("Find");
  }
  assert.deepEqual(app.selected(), [1]);
  assert.equal(app.status(), "No matches");
});

test("notes outside a trimmed group's range are searched only when asked for", () => {
  // Group time 150-350: note 0 and 4 are hidden, notes 1 and 3 cross the edges.
  const app = setup(["a", "a", "a", "a", "a"], { timeOffset: 1000, range: [1150, 1350] });
  app.type("a");
  assert.equal(app.status(), "3 matches");
  app.click("Select All");
  assert.deepEqual(app.selected(), [1, 2, 3]);

  app.includeOutside();
  assert.equal(app.status(), "5 matches");
  app.click("Select All");
  assert.deepEqual(app.selected(), [0, 1, 2, 3, 4]);
});

test("a phrase does not continue into notes that only touch the range from outside", () => {
  const app = setup(["a", "b", "-", "a", "b"], { range: [100, 200] });
  app.type("ab");
  assert.equal(app.status(), "No matches");
  app.type("b");
  app.click("Select All");
  assert.deepEqual(app.selected(), [1]);
});

test("a range with no notes in it has no matches", () => {
  const app = setup(["a", "a"], { range: [500, 600] });
  app.type("a");
  app.click("Find");
  assert.deepEqual(app.selected(), []);
  assert.equal(app.status(), "No matches");
});

test("previous, next, and select all are enabled only while there are matches", () => {
  const app = setup(["a", "b"]);
  assert.deepEqual(app.enabled(), ["Find"]);
  app.type("a");
  assert.deepEqual(app.enabled(), ["Previous", "Next", "Select All", "Find"]);
  app.type("zzz");
  assert.deepEqual(app.enabled(), ["Find"]);
});

test("stepping after select all starts from the first or last match", () => {
  for (const [direction, expected] of [["Next", 0], ["Previous", 4]]) {
    const app = setup(["a", "b", "a", "b", "a"]);
    app.type("a");
    app.click("Select All");
    app.click(direction);
    assert.deepEqual(app.selected(), [expected]);
  }
});

test("find goes to the first match wherever the selection and playhead are", () => {
  const app = setup(["b", "a", "b", "a"], { selected: [2], playhead: 250, view: [300, 400] });
  app.type("a");
  app.click("Find");
  assert.deepEqual(app.selected(), [1]);
  assert.equal(app.status(), "1 of 2");
  assert.deepEqual(app.scrolls, [["time", 100]]);
  app.click("Next");
  assert.deepEqual(app.selected(), [3]);
});
