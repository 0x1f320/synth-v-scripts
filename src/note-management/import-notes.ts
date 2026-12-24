import { mergedValues, PHONEME_STRENGTH, PHONEME_TIMING } from "./export-notes";
import { noteAt } from "./host";
import type { AttributeValues, NoteData, NoteExport, PitchSection } from "./note-data";
import { addCurve, clearPitchControls } from "./pitch-controls";
import type { PitchSample } from "./pitch-line";

const DEFAULT_LYRICS = "la";

/**
 * Notes that receive the data when the export has no notes of its own (positions left out): the
 * ones in the group from the playhead on, at most as many as were exported.
 */
export function receivingNotes(group: NoteGroup, playhead: Blick, data: NoteExport): Note[] {
  const notes: Note[] = [];
  for (let i = 0; i < group.getNumNotes() && notes.length < data.notes.length; i++) {
    const note = noteAt(group, i);
    if (note.getEnd() > playhead) {
      notes.push(note);
    }
  }
  return notes;
}

/** Writes the data onto existing notes in order; the pitch starts at the first of them. */
export function applyToNotes(group: NoteGroup, notes: Note[], data: NoteExport): void {
  const start = notes[0].getOnset();
  notes.forEach((note, index) => {
    applyNoteData(note, data.notes[index]);
  });
  applyPitch(group, data.pitch, start);
}

/** Creates the exported notes with the first one at `start`. */
export function createNotes(group: NoteGroup, start: Blick, data: NoteExport): void {
  data.notes.forEach((item) => {
    const note = SV.create("Note");
    note.setTimeRange(start + (item.onset ?? 0), item.duration ?? SV.QUARTER);
    note.setPitch(item.pitch ?? 60);
    note.setDetune(item.detune ?? 0);
    if (item.musicalType === "rap") {
      note.setMusicalType("rap");
    }
    if (item.lyrics === undefined) {
      note.setLyrics(DEFAULT_LYRICS);
    }
    applyNoteData(note, item);
    group.addNote(note);
  });
  applyPitch(group, data.pitch, start);
}

function applyNoteData(note: Note, data: NoteData): void {
  if (data.lyrics !== undefined) {
    note.setLyrics(data.lyrics);
  }
  if (data.language !== undefined && data.language !== "") {
    note.setLanguageOverride(data.language);
  }
  if (data.phonemes !== undefined) {
    note.setPhonemes(data.phonemes);
  }

  const attributes: { [name: string]: unknown } = {};
  if (data.muted === true) {
    attributes.muted = true;
  }
  if (data.evenSyllableDuration !== undefined) {
    attributes.evenSyllableDuration = data.evenSyllableDuration;
  }
  const phonemes = mergedPhonemes(note, data);
  if (phonemes.length > 0) {
    attributes.phonemes = phonemes;
  }
  if (Object.keys(attributes).length > 0) {
    note.setAttributes(attributes);
  }
}

/**
 * Phoneme attributes are replaced as a whole, so a field that was not exported keeps the note's own
 * values. In an exported field, a missing value means automatic.
 */
function mergedPhonemes(note: Note, data: NoteData): AttributeValues[] {
  const timing = data.phonemeTiming ?? [];
  const strength = data.phonemeStrength ?? [];
  if (timing.length === 0 && strength.length === 0) {
    return [];
  }
  const current = note.getAttributes().phonemes;
  const existing: AttributeValues[] = Array.isArray(current) ? current : [];
  const merged: AttributeValues[] = [];
  const count = Math.max(existing.length, timing.length, strength.length);
  for (let i = 0; i < count; i++) {
    merged.push({
      ...mergedValues([data.phonemeTiming ? timing[i] : existing[i]], PHONEME_TIMING),
      ...mergedValues([data.phonemeStrength ? strength[i] : existing[i]], PHONEME_STRENGTH),
    });
  }
  return merged;
}

function applyPitch(group: NoteGroup, sections: PitchSection[] | undefined, start: Blick): void {
  if (sections === undefined) {
    return;
  }
  const shift = ([time, value]: PitchSample): PitchSample => [Math.round(time + start), value];
  clearPitchControls(
    group,
    sections.map((section) => ({ start: section.start + start, end: section.end + start })),
  );
  sections.forEach((section) => {
    section.curves.forEach((curve) => {
      addCurve(group, curve.map(shift), curve[0][1]);
    });
    // The line already contains the source's deviation, and any left here would be added on top.
    clearDeviation(group.getParameter("pitchDelta"), section.start + start, section.end + start);
  });
}

/** Sets the pitch deviation to zero in the range, leaving the curve outside as it is. */
function clearDeviation(automation: Automation, start: Blick, end: Blick): void {
  const before = automation.get(start - 1);
  const after = automation.get(end + 1);
  if (
    automation.getPoints(start, end).length === 0 &&
    automation.get(start) === 0 &&
    automation.get(end) === 0
  ) {
    return;
  }
  automation.remove(start, end);
  if (start > 0 && before !== 0) {
    automation.add(start - 1, before);
  }
  if (after !== 0) {
    automation.add(end + 1, after);
  }
  automation.add(start, 0);
  automation.add(end, 0);
}
