import { isJsonObject, type JsonValue, jsonStringify, parseJsonValue } from "@/common/json";
import type { PitchSample } from "./pitch-line";

export type NoteField =
  | "position"
  | "lyrics"
  | "phonemes"
  | "phonemeTiming"
  | "phonemeStrength"
  | "pitch";

/** Where the notes were exported from. */
export interface NoteSource {
  /** UUID of the track's main group. Tracks have no ID of their own, and each owns one main group. */
  trackId: string;
  trackName: string;
  groupId: string;
  groupName: string;
  projectFile: string;
  /** Left out when the saved project does not tell which voicebank is used. */
  voicebank?: string;
}

/** Numeric attributes by name; values left at their default are missing. */
export type AttributeValues = { [name: string]: number };

/** Only the exported fields are present. Times are in blicks. */
export interface NoteData {
  /** Relative to the first exported note. */
  onset?: Blick;
  duration?: Blick;
  pitch?: number;
  detune?: number;
  musicalType?: string;
  muted?: boolean;
  lyrics?: string;
  language?: string;
  phonemes?: string;
  phonemeTiming?: AttributeValues[];
  evenSyllableDuration?: boolean;
  phonemeStrength?: AttributeValues[];
  /** Vibrato, expression, and rap settings behind the pitch line. */
  pitchAttributes?: AttributeValues;
}

export interface AutomationData {
  interpolation: string;
  /** Always has a point at the start and the end of the section. */
  points: Array<[Blick, number]>;
}

/**
 * Pitch over one stretch of exported notes; times are relative to the first exported note.
 *
 * Importing draws `curves`, which is the final result. The rest is what that result was made from,
 * kept so the file is complete; applying it as well would count the same edits twice.
 */
export interface PitchSection {
  start: Blick;
  end: Blick;
  /** The line as sung, split where it has gaps. */
  curves: PitchSample[][];
  manualPoints: PitchSample[];
  manualCurves: PitchSample[][];
  parameters: { [type: string]: AutomationData };
}

export interface NoteExport {
  fields: NoteField[];
  source: NoteSource;
  notes: NoteData[];
  pitch?: PitchSection[];
}

const VERSION = 1;

export function serializeNoteExport(name: string, createdAt: string, data: NoteExport): string {
  const content: unknown = { version: VERSION, name, createdAt, ...data };
  return jsonStringify(content as JsonValue);
}

export function parseNoteExport(text: string): NoteExport | undefined {
  const value = parseJsonValue(text);
  if (
    !isJsonObject(value) ||
    value.version !== VERSION ||
    !Array.isArray(value.fields) ||
    !Array.isArray(value.notes) ||
    value.notes.length === 0
  ) {
    return undefined;
  }
  return value as unknown as NoteExport;
}
