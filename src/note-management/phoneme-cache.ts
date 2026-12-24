import { isJsonObject, type JsonValue, parseJsonValue } from "@/common/json";
import { readLmdbValues } from "@/common/lmdb";
import { openBinaryFile, scriptSiblingPath } from "@/common/script-files";

/*
 * Scripts cannot ask the editor when automatic phonemes start, but its render cache on disk stores
 * them. The format is undocumented (seen in Studio 2.3.1), so anything unexpected is skipped.
 * Records are JSON with these fields:
 *   "7": [note onset, note end] in project seconds, rounded to 5 ms
 *   "B", "C": rap tone and intonation, which also identify the note in the computed attributes
 *   "5": takes, each with "a", the start of the first phoneme in seconds from the note's onset, and
 *   "6": its phonemes, each with "a", the symbol, "c", the duration in seconds, "d", activity, and
 *   "e", position
 */

const KEY_PREFIX = "n_";
const TIME_TOLERANCE = 0.006;
const VALUE_TOLERANCE = 1e-6;
/** Largest difference in seconds between boundaries that count as the same. */
const START_TOLERANCE = 0.001;

/** Why nothing could be read: there is no cache file, or it is damaged or in an unknown format. */
export type CacheProblem = "missing" | "unreadable";

interface CachedPhoneme {
  /** Seconds from the note's onset, like the `leftOffset` attribute. */
  start: number;
  symbol: JsonValue | undefined;
  position: JsonValue | undefined;
  activity: JsonValue | undefined;
}

export interface CachedNote {
  onset: number;
  end: number;
  rapTone: JsonValue | undefined;
  rapIntonation: JsonValue | undefined;
  takes: CachedPhoneme[][];
}

/** Reads the cached notes starting between two project times (seconds). */
export function readCachedNotes(
  projectId: string,
  from: number,
  to: number,
): CachedNote[] | CacheProblem {
  const path = scriptSiblingPath(`../cache/${projectId}/${projectId}.lmdb/data.mdb`);
  const file = path === undefined ? undefined : openBinaryFile(path);
  if (file === undefined) {
    return "missing";
  }
  try {
    return parseCachedNotes(readLmdbValues(file, KEY_PREFIX), from, to);
  } catch (_error) {
    return "unreadable";
  } finally {
    file.close();
  }
}

function parseCachedNotes(
  records: string[],
  from: number,
  to: number,
): CachedNote[] | CacheProblem {
  const notes: CachedNote[] = [];
  let recognized = 0;
  records.forEach((text) => {
    // Parsing is slow and the cache holds the whole project, so look at the time first.
    const onset = onsetOf(text);
    if (onset < from - TIME_TOLERANCE || onset > to + TIME_TOLERANCE) {
      recognized++;
    } else if (Number.isFinite(onset)) {
      const note = parseCachedNote(parseJsonValue(text));
      if (note !== undefined) {
        recognized++;
        notes.push(note);
      }
    }
  });
  return records.length > 0 && recognized === 0 ? "unreadable" : notes;
}

function onsetOf(text: string): number {
  const field = text.indexOf('"7":');
  const start = text.indexOf("[", field) + 1;
  return field < 0 ? Number.NaN : Number(text.substring(start, text.indexOf(",", start)));
}

function parseCachedNote(value: JsonValue): CachedNote | undefined {
  if (!isJsonObject(value)) {
    return undefined;
  }
  const times = value["7"];
  const takes = value["5"];
  if (!Array.isArray(times) || !Array.isArray(takes)) {
    return undefined;
  }
  const [onset, end] = times;
  if (typeof onset !== "number" || typeof end !== "number") {
    return undefined;
  }
  const note: CachedNote = {
    onset,
    end,
    rapTone: value.B,
    rapIntonation: value.C,
    takes: [],
  };
  takes.forEach((take) => {
    const phonemes = parseTake(take);
    if (phonemes !== undefined) {
      note.takes.push(phonemes);
    }
  });
  return note;
}

function parseTake(take: JsonValue): CachedPhoneme[] | undefined {
  if (!isJsonObject(take) || typeof take.a !== "number" || !Array.isArray(take["6"])) {
    return undefined;
  }
  let start = take.a;
  const phonemes: CachedPhoneme[] = [];
  for (const phoneme of take["6"]) {
    if (!isJsonObject(phoneme) || typeof phoneme.c !== "number") {
      return undefined;
    }
    phonemes.push({ start, symbol: phoneme.a, position: phoneme.e, activity: phoneme.d });
    start += phoneme.c;
  }
  return phonemes;
}

/**
 * Start of every phoneme of the note between the two project times. Undefined if it is not cached,
 * or if several records fit but disagree: the cache does not say which retake is active.
 */
export function cachedPhonemeStarts(
  notes: CachedNote[],
  onset: number,
  end: number,
  computed: ComputedNoteAttributes,
): number[] | undefined {
  let found: CachedPhoneme[] | undefined;
  for (const note of notes) {
    if (
      Math.abs(note.onset - onset) <= TIME_TOLERANCE &&
      Math.abs(note.end - end) <= TIME_TOLERANCE &&
      agrees(note.rapTone, computed.rapTone) &&
      agrees(note.rapIntonation, computed.rapIntonation)
    ) {
      for (const take of note.takes) {
        if (isTakeOf(take, computed)) {
          if (found !== undefined && !startsAgree(found, take)) {
            return undefined;
          }
          found = take;
        }
      }
    }
  }
  return found?.map((phoneme) => phoneme.start);
}

function isTakeOf(take: CachedPhoneme[], computed: ComputedNoteAttributes): boolean {
  return (
    take.length === computed.phonemes.length &&
    take.every((phoneme, i) => {
      const { symbol, position, activity } = computed.phonemes[i];
      return (
        phoneme.symbol === symbol &&
        agrees(phoneme.position, position) &&
        agrees(phoneme.activity, activity)
      );
    })
  );
}

function startsAgree(a: CachedPhoneme[], b: CachedPhoneme[]): boolean {
  return a.every((phoneme, i) => Math.abs(phoneme.start - b[i].start) <= START_TOLERANCE);
}

/** Whether two values are the same, or cannot be compared because one is missing. */
function agrees(cached: unknown, computed: unknown): boolean {
  return (
    typeof cached !== "number" ||
    typeof computed !== "number" ||
    Math.abs(cached - computed) <= VALUE_TOLERANCE
  );
}
