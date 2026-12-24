import { isRecord } from "@/common/dialog";
import {
  parseSavedProject,
  projectVoiceReferences,
  savedVoicebankName,
} from "@/common/parameter-control-voicebank";
import { readTextFile } from "@/common/script-files";
import { noteIndex } from "./host";
import type {
  AttributeValues,
  NoteData,
  NoteExport,
  NoteField,
  NoteSource,
  PitchSection,
} from "./note-data";
import { type CacheProblem, cachedPhonemeStarts, readCachedNotes } from "./phoneme-cache";
import { absoluteSamples, isCurve, isInside, pitchControls } from "./pitch-controls";
import { cutSamples, type PitchSample, splitCurve, type TimeRange } from "./pitch-line";

/** Dense enough to follow vibrato: about 16 samples per cycle at 6 Hz. */
const PITCH_INTERVAL_SECONDS = 0.01;

/**
 * Attribute names behind each phoneme field. Despite the manual, `leftOffset` is not relative to
 * the automatic boundary: it is the boundary's time in seconds from the note's onset.
 */
export const PHONEME_TIMING = ["leftOffset", "position"];
export const PHONEME_STRENGTH = ["activity", "strength"];

const PITCH_ATTRIBUTES = ["dF0VbrMod", "expValueX", "expValueY", "rTone", "rIntonation"];
/**
 * Only parameters every group already has. `getParameter` adds a missing one to the group even when
 * it is only read, and Studio 2.3.1 crashes on the next group switch if that is `rapIntonation`.
 */
const PITCH_PARAMETERS = ["pitchDelta", "vibratoEnv"];

export function finiteNumber(value: unknown): number | undefined {
  // The host reports attributes left at their default as NaN.
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Why automatic phoneme boundaries are missing; "unsaved" projects have no id to find the cache. */
export type TimingProblem = CacheProblem | "unsaved" | "notFound";

export interface ExportResult {
  data: NoteExport;
  /** Notes with phoneme boundaries that are neither edited nor found, so they are left out. */
  untimedNotes: number;
  timingProblem: TimingProblem;
}

/**
 * Collects the chosen fields of the notes, which must belong to the reference's group. Returns
 * undefined while the editor is still computing the phonemes or the pitch line.
 */
export function exportNotes(
  selected: Note[],
  reference: NoteGroupReference,
  fields: NoteField[],
): ExportResult | undefined {
  const notes = selected.slice().sort((a, b) => noteIndex(a) - noteIndex(b));
  const base = notes[0].getOnset();
  const projectFile = SV.getProject().getFileName();
  const project = parseSavedProject(readTextFile(projectFile) ?? "");
  const data: NoteExport = {
    fields,
    source: noteSource(reference, projectFile, project),
    notes: notes.map((note) => noteData(note, base, fields)),
  };
  let untimedNotes = 0;
  let timingProblem: TimingProblem = "notFound";
  if (fields.includes("phonemeTiming") || fields.includes("phonemeStrength")) {
    const computed = SV.getComputedAttributesForGroup(reference);
    if (notes.some((note) => computed[noteIndex(note)] === undefined)) {
      return undefined;
    }
    let starts: number[][] = [];
    if (fields.includes("phonemeTiming")) {
      const automatic = automaticStarts(notes, reference, computed, project.uuid);
      if (typeof automatic === "string") {
        timingProblem = automatic;
      } else {
        starts = automatic;
      }
    }
    notes.forEach((note, index) => {
      const attributes = computed[noteIndex(note)];
      addPhonemeData(data.notes[index], note, attributes, starts[index] ?? [], fields);
      if (data.notes[index].phonemeTiming?.some((timing) => timing.leftOffset === undefined)) {
        untimedNotes++;
      }
    });
  }
  if (fields.includes("pitch")) {
    data.pitch = noteRuns(notes).map((range) => pitchSection(reference, range, base));
    if (data.pitch.every((section) => section.curves.length === 0)) {
      return undefined;
    }
  }
  return { data, untimedNotes, timingProblem };
}

/** Phoneme starts of each note as computed by the editor; empty for notes that are not found. */
function automaticStarts(
  notes: Note[],
  reference: NoteGroupReference,
  computed: ComputedNoteAttributes[],
  projectId: unknown,
): number[][] | TimingProblem {
  if (typeof projectId !== "string") {
    return "unsaved";
  }
  const offset = reference.getTimeOffset();
  const axis = SV.getProject().getTimeAxis();
  const onsets = notes.map((note) => axis.getSecondsFromBlick(note.getOnset() + offset));
  const cached = readCachedNotes(projectId, onsets[0], onsets[onsets.length - 1]);
  if (typeof cached === "string") {
    return cached;
  }
  return notes.map((note, index) => {
    const end = axis.getSecondsFromBlick(note.getEnd() + offset);
    return cachedPhonemeStarts(cached, onsets[index], end, computed[noteIndex(note)]) ?? [];
  });
}

function noteSource(
  reference: NoteGroupReference,
  projectFile: string,
  project: { [key: string]: unknown },
): NoteSource {
  const track = reference.getParent();
  const group = reference.getTarget();
  // A track's first group reference is always its main group. The Lua host counts from 1.
  const trackId = track.getGroupReference(1).getTarget().getUUID();
  return {
    trackId,
    trackName: track.getName(),
    groupId: group.getUUID(),
    groupName: group.getName(),
    projectFile,
    // The host does not expose the voicebank, but the saved project names it.
    voicebank: savedVoicebankName(
      projectVoiceReferences(project),
      trackId,
      group.getUUID(),
      reference.getTimeOffset(),
    ),
  };
}

function noteData(note: Note, base: Blick, fields: NoteField[]): NoteData {
  const data: NoteData = {};
  const attributes = note.getAttributes();
  if (fields.includes("position")) {
    data.onset = note.getOnset() - base;
    data.duration = note.getDuration();
    data.pitch = note.getPitch();
    data.detune = note.getDetune();
    data.musicalType = note.getMusicalType();
    data.muted = attributes.muted === true;
  }
  if (fields.includes("lyrics")) {
    data.lyrics = note.getLyrics();
    data.language = note.getLanguageOverride();
  }
  if (fields.includes("phonemes")) {
    data.phonemes = note.getPhonemes();
  }
  if (fields.includes("pitch")) {
    data.pitchAttributes = attributeValues(attributes, PITCH_ATTRIBUTES);
  }
  return data;
}

/**
 * Stores the phoneme values in effect. A note only reports the values edited by hand, so the
 * others come from the computed attributes and the cached starts. A boundary with no known start is
 * left out: writing 0 instead would move it to the note's onset.
 */
function addPhonemeData(
  data: NoteData,
  note: Note,
  computed: ComputedNoteAttributes,
  starts: number[],
  fields: NoteField[],
): void {
  const attributes = note.getAttributes();
  const edited: unknown[] = Array.isArray(attributes.phonemes) ? attributes.phonemes : [];
  const timing: AttributeValues[] = [];
  const strength: AttributeValues[] = [];
  const count = Math.max(edited.length, computed.phonemes.length);
  for (let i = 0; i < count; i++) {
    const sources = [edited[i], computed.phonemes[i]];
    timing.push(mergedValues([...sources, { leftOffset: starts[i] }], PHONEME_TIMING));
    strength.push(mergedValues(sources, PHONEME_STRENGTH));
  }
  if (fields.includes("phonemeTiming")) {
    data.phonemeTiming = timing;
    data.evenSyllableDuration = attributes.evenSyllableDuration === true;
  }
  if (fields.includes("phonemeStrength")) {
    data.phonemeStrength = strength;
  }
}

/** Takes each value from the first source that has it. */
export function mergedValues(sources: unknown[], names: string[]): AttributeValues {
  const values: AttributeValues = {};
  for (let i = sources.length - 1; i >= 0; i--) {
    Object.assign(values, attributeValues(sources[i], names));
  }
  return values;
}

function attributeValues(source: unknown, names: string[]): AttributeValues {
  const values: AttributeValues = {};
  if (!isRecord(source)) {
    return values;
  }
  names.forEach((name) => {
    const value = finiteNumber(source[name]);
    if (value !== undefined) {
      values[name] = value;
    }
  });
  return values;
}

/** Time ranges covered by neighboring notes, including the gaps between them. */
function noteRuns(notes: Note[]): TimeRange[] {
  const runs: TimeRange[] = [];
  let previous = -1;
  notes.forEach((note) => {
    const index = noteIndex(note);
    const last = runs[runs.length - 1];
    if (last !== undefined && (index === previous + 1 || note.getOnset() <= last.end)) {
      last.end = Math.max(last.end, note.getEnd());
    } else {
      runs.push({ start: note.getOnset(), end: note.getEnd() });
    }
    previous = index;
  });
  return runs;
}

function pitchSection(reference: NoteGroupReference, range: TimeRange, base: Blick): PitchSection {
  const group = reference.getTarget();
  const relative = ([time, value]: PitchSample): PitchSample => [time - base, value];
  const manualPoints: PitchSample[] = [];
  const manualCurves: PitchSample[][] = [];
  pitchControls(group).forEach((control) => {
    if (isCurve(control)) {
      const samples = absoluteSamples(control);
      splitCurve(samples, [range]).converted.forEach((part) => {
        manualCurves.push(cutSamples(samples, part).map(relative));
      });
    } else if (isInside(control.getPosition(), [range])) {
      manualPoints.push(relative([control.getPosition(), control.getPitch()]));
    }
  });

  const parameters: PitchSection["parameters"] = {};
  PITCH_PARAMETERS.forEach((type) => {
    const automation = group.getParameter(type);
    const inner = automation
      .getPoints(range.start, range.end)
      .filter(([time]) => time > range.start && time < range.end);
    const points: PitchSample[] = [
      [range.start, automation.get(range.start)],
      ...inner,
      [range.end, automation.get(range.end)],
    ];
    parameters[type] = {
      interpolation: automation.getInterpolationMethod(),
      points: points.map(relative),
    };
  });
  return {
    start: range.start - base,
    end: range.end - base,
    curves: computedCurves(reference, range).map((curve) => curve.map(relative)),
    manualPoints,
    manualCurves,
    parameters,
  };
}

/** Samples the pitch line shown in the piano roll, whether it was drawn by hand or generated. */
function computedCurves(reference: NoteGroupReference, range: TimeRange): PitchSample[][] {
  const start = range.start + reference.getTimeOffset();
  const axis = SV.getProject().getTimeAxis();
  const next = axis.getBlickFromSeconds(axis.getSecondsFromBlick(start) + PITCH_INTERVAL_SECONDS);
  const interval = Math.max(1, Math.round(next - start));
  const count = Math.floor((range.end - range.start) / interval) + 1;
  const pitches = SV.getComputedPitchForGroup(reference, start, interval, count);
  // Manual pitch lines are relative to the group's pitch offset; the computed pitch includes it.
  const pitchOffset = reference.getPitchOffset();

  const curves: PitchSample[][] = [];
  let curve: PitchSample[] = [];
  // Go by the requested count: in Lua, the length of an array with gaps is not reliable.
  for (let i = 0; i <= count; i++) {
    const pitch = i < count ? finiteNumber(pitches[i]) : undefined;
    // Despite the manual, the host reports frames without a pitch as 0 rather than null.
    if (pitch !== undefined && pitch > 0) {
      curve.push([range.start + i * interval, pitch - pitchOffset]);
      continue;
    }
    if (curve.length > 1) {
      curves.push(curve);
    }
    curve = [];
  }
  return curves;
}
