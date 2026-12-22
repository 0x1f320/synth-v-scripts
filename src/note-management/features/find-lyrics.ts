import { button } from "@/ui/button";
import { checkbox } from "@/ui/checkbox";
import { label } from "@/ui/label";
import { row } from "@/ui/row";
import { textBox } from "@/ui/text-box";
import type { NoteFeature } from "../feature";
import { findLyricMatches, type LyricMatch } from "../lyric-search";

/** Selects the notes in the open group whose lyrics contain the typed text. */
export class FindLyrics implements NoteFeature {
  readonly label = "Find Lyrics";
  private readonly query = SV.create("WidgetValue");
  private readonly wholeNotes = SV.create("WidgetValue");
  private readonly includeOutside = SV.create("WidgetValue");
  private readonly previousButton = SV.create("WidgetValue");
  private readonly nextButton = SV.create("WidgetValue");
  private readonly selectAllButton = SV.create("WidgetValue");
  private readonly findButton = SV.create("WidgetValue");
  private status = "";

  constructor() {
    this.query.setValue("");
    this.wholeNotes.setValue(false);
    this.includeOutside.setValue(false);
    this.query.setValueChangeCallback(() => this.refresh());
    this.wholeNotes.setValueChangeCallback(() => this.refresh());
    this.includeOutside.setValueChangeCallback(() => this.refresh());
    this.previousButton.setValueChangeCallback(() => this.step(-1));
    this.nextButton.setValueChangeCallback(() => this.step(1));
    this.selectAllButton.setValueChangeCallback(() => this.selectAll());
    this.findButton.setValueChangeCallback(() => this.find());
  }

  rows(): SVPanelRow[] {
    this.updateStatus();
    return [
      label("Query"),
      row([textBox(this.query)]),
      row([checkbox("Match whole notes only", this.wholeNotes)]),
      row([checkbox("Include notes outside the group range", this.includeOutside)]),
      row([button("Previous", this.previousButton, 0.5), button("Next", this.nextButton, 0.5)]),
      row([button("Select All", this.selectAllButton, 1)]),
      row([button("Find", this.findButton, 1)]),
      ...(this.status === "" ? [] : [label(this.status)]),
    ];
  }

  /** Labels are static, so a new status needs a panel refresh; skip it when nothing changed. */
  private refresh(): void {
    const shown = this.status;
    this.updateStatus();
    if (this.status !== shown) {
      SV.refreshSidePanel();
    }
  }

  private updateStatus(): void {
    const matches = this.findMatches();
    this.status = this.describe(matches);
    // Find stays enabled so it works even if the host reports typed text only on commit.
    this.previousButton.setEnabled(matches.length > 0);
    this.nextButton.setEnabled(matches.length > 0);
    this.selectAllButton.setEnabled(matches.length > 0);
  }

  private describe(matches: LyricMatch[]): string {
    if (this.queryText().trim() === "") {
      return "";
    }
    if (matches.length === 0) {
      return "No matches";
    }
    const current = this.selectedMatch(matches, this.selectedIndexes());
    if (current !== -1) {
      return `${current + 1} of ${matches.length}`;
    }
    return matches.length === 1 ? "1 match" : `${matches.length} matches`;
  }

  /** Selects the match after (1) or before (-1) the selection or playhead, wrapping around. */
  private step(direction: 1 | -1): void {
    const matches = this.findMatches();
    if (matches.length > 0) {
      const target = this.targetIndex(matches, direction);
      this.goTo(matches[(target + matches.length) % matches.length]);
    }
    this.refresh();
  }

  /** Selects the first match. */
  private find(): void {
    const matches = this.findMatches();
    if (matches.length > 0) {
      this.goTo(matches[0]);
    }
    this.refresh();
  }

  private selectAll(): void {
    const matches = this.findMatches();
    if (matches.length > 0) {
      this.select(matches);
    }
    this.refresh();
  }

  /** May be one step out of bounds on either side; the caller wraps it. */
  private targetIndex(matches: LyricMatch[], direction: 1 | -1): number {
    const selected = this.selectedIndexes();
    const current = this.selectedMatch(matches, selected);
    if (current !== -1) {
      return current + direction;
    }
    // After Select All, start from the first (or last) match instead of skipping the one at the start.
    if (this.isEveryMatchSelected(matches, selected)) {
      return direction === 1 ? 0 : -1;
    }

    const group = SV.getMainEditor().getCurrentGroup().getTarget();
    const playhead = this.playhead();
    const isBefore = (match: LyricMatch) =>
      selected.length > 0
        ? match.first < selected[0]
        : group.getNote(match.first).getOnset() < playhead;
    const before = matches.filter(isBefore).length;
    if (direction === -1) {
      return before - 1;
    }
    // A match starting at the first selected note is where the user already is, so move past it.
    const isAtSelection = selected.length > 0 && matches[before]?.first === selected[0];
    return isAtSelection ? before + 1 : before;
  }

  private goTo(match: LyricMatch): void {
    this.select([match]);
    this.reveal(match);
  }

  private select(matches: LyricMatch[]): void {
    const editor = SV.getMainEditor();
    const group = editor.getCurrentGroup().getTarget();
    const selection = editor.getSelection();
    selection.clearAll();
    this.noteIndexes(matches).forEach((index) => {
      selection.selectNote(group.getNote(index));
    });
  }

  /** Scrolls the piano roll to the match unless it is already visible. */
  private reveal(match: LyricMatch): void {
    const editor = SV.getMainEditor();
    const reference = editor.getCurrentGroup();
    const group = reference.getTarget();
    const navigation = editor.getNavigation();
    const first = group.getNote(match.first);
    const start = first.getOnset() + reference.getTimeOffset();
    const end = group.getNote(match.last).getEnd() + reference.getTimeOffset();

    const [left, right] = navigation.getTimeViewRange();
    if (start < left || end > right) {
      const width = right - left;
      // Center the match, but keep its start visible when it is wider than the view.
      navigation.setTimeLeft(Math.max(0, Math.min(start, (start + end - width) / 2)));
    }
    const [low, high] = navigation.getValueViewRange();
    const pitch = first.getPitch();
    if (pitch < low || pitch > high) {
      navigation.setValueCenter(pitch);
    }
  }

  private findMatches(): LyricMatch[] {
    const query = this.queryText();
    if (query.trim() === "") {
      return [];
    }
    const reference = SV.getMainEditor().getCurrentGroup();
    const group = reference.getTarget();
    const { start, end } = this.searchRange(reference);
    const lyrics: string[] = [];
    for (let i = start; i < end; i++) {
      lyrics.push(group.getNote(i).getLyrics());
    }
    return findLyricMatches(lyrics, query, Boolean(this.wholeNotes.getValue())).map((match) => ({
      first: match.first + start,
      last: match.last + start,
    }));
  }

  /**
   * Note indexes to search, `end` exclusive. A group placed on a track can be trimmed, which hides
   * the notes outside its range without removing them; those are left out unless asked for.
   */
  private searchRange(reference: NoteGroupReference): { start: number; end: number } {
    const group = reference.getTarget();
    let start = 0;
    let end = group.getNumNotes();
    // A track's main group cannot be trimmed.
    if (this.includeOutside.getValue() || reference.isMain()) {
      return { start, end };
    }
    const offset = reference.getTimeOffset();
    const rangeStart = reference.getOnset() - offset;
    const rangeEnd = reference.getEnd() - offset;
    // Notes crossing an edge are still partly visible, so they stay in.
    while (start < end && group.getNote(start).getEnd() <= rangeStart) {
      start++;
    }
    while (end > start && group.getNote(end - 1).getOnset() >= rangeEnd) {
      end--;
    }
    return { start, end };
  }

  private queryText(): string {
    return String(this.query.getValue() ?? "");
  }

  private selectedIndexes(): number[] {
    return SV.getMainEditor()
      .getSelection()
      .getSelectedNotes()
      .map((note) => note.getIndexInParent())
      .sort((a, b) => a - b);
  }

  /** Index of the match whose notes are exactly the selected ones, or -1. */
  private selectedMatch(matches: LyricMatch[], selected: number[]): number {
    for (let i = 0; i < matches.length; i++) {
      const { first, last } = matches[i];
      if (
        selected.length === last - first + 1 &&
        selected[0] === first &&
        selected[selected.length - 1] === last
      ) {
        return i;
      }
    }
    return -1;
  }

  private isEveryMatchSelected(matches: LyricMatch[], selected: number[]): boolean {
    const matched = this.noteIndexes(matches);
    return (
      matched.length === selected.length && matched.every((note, index) => note === selected[index])
    );
  }

  /** Note indexes covered by the matches, in order; a note shared by two matches appears once. */
  private noteIndexes(matches: LyricMatch[]): number[] {
    const indexes: number[] = [];
    let next = 0;
    matches.forEach((match) => {
      for (let i = Math.max(match.first, next); i <= match.last; i++) {
        indexes.push(i);
      }
      next = Math.max(next, match.last + 1);
    });
    return indexes;
  }

  /** Playhead position in the open group's time. */
  private playhead(): Blick {
    const seconds = SV.getPlayback().getPlayhead();
    return (
      SV.getProject().getTimeAxis().getBlickFromSeconds(seconds) -
      SV.getMainEditor().getCurrentGroup().getTimeOffset()
    );
  }
}
