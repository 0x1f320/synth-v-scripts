/** First and last note index (inclusive) covered by a match. */
export interface LyricMatch {
  first: number;
  last: number;
}

/** Lyrics that hold or continue the previous note's word instead of adding text: `-`, `+`, `+2`. */
const CONTINUATION = /^(-|\+\d*)$/;

function normalize(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

/**
 * Finds the query in the notes' lyrics joined together, so a phrase can span several notes.
 *
 * Case and whitespace are ignored. Continuation notes add no text, and those right after a match
 * belong to it. Searching for a continuation lyric itself (e.g. `-`) finds those notes instead.
 * With `wholeNotes`, a match has to start and end at note boundaries.
 */
export function findLyricMatches(
  lyrics: string[],
  query: string,
  wholeNotes: boolean,
): LyricMatch[] {
  const needle = normalize(query);
  const matches: LyricMatch[] = [];
  if (needle === "") {
    return matches;
  }

  const texts = lyrics.map(normalize);
  if (CONTINUATION.test(needle)) {
    texts.forEach((text, index) => {
      if (text === needle) {
        matches.push({ first: index, last: index });
      }
    });
    return matches;
  }

  let joined = "";
  /** Note index of every character in `joined`. */
  const owners: number[] = [];
  texts.forEach((text, index) => {
    if (CONTINUATION.test(text)) {
      return;
    }
    joined += text;
    for (let i = 0; i < text.length; i++) {
      owners.push(index);
    }
  });

  let start = joined.indexOf(needle);
  while (start !== -1) {
    const end = start + needle.length;
    const onBoundaries = owners[start - 1] !== owners[start] && owners[end - 1] !== owners[end];
    if (wholeNotes && !onBoundaries) {
      start = joined.indexOf(needle, start + 1);
      continue;
    }

    const first = owners[start];
    let last = owners[end - 1];
    while (last + 1 < texts.length && CONTINUATION.test(texts[last + 1])) {
      last++;
    }
    const previous = matches[matches.length - 1];
    // A lyric can contain the query more than once; the notes are still one match.
    if (previous === undefined || previous.first !== first || previous.last !== last) {
      matches.push({ first, last });
    }
    start = joined.indexOf(needle, end);
  }
  return matches;
}
