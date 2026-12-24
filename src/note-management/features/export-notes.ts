import { dialogResultAnswers, dialogResultStatus, normalizeDialogStatus } from "@/common/dialog";
import { hasFileAccess } from "@/common/script-files";
import { button } from "@/ui/button";
import { checkbox } from "@/ui/checkbox";
import { comboBox } from "@/ui/combo-box";
import { label } from "@/ui/label";
import { row } from "@/ui/row";
import { type ExportResult, exportNotes, type TimingProblem } from "../export-notes";
import type { NoteFeature } from "../feature";
import { hasSelectedNotes, playheadPosition, showMessage } from "../host";
import { applyToNotes, createNotes, receivingNotes } from "../import-notes";
import type { NoteField } from "../note-data";
import { NoteLibrary, type SavedNotes } from "../note-library";

const NO_SELECTION = "<Select Note Data>";
/** Opening a dialog directly from a button callback is unreliable, so wait a frame. */
const DIALOG_DELAY_MS = 16;

const FIELDS: Array<{ field: NoteField; text: string }> = [
  { field: "position", text: "Note Position / Length" },
  { field: "lyrics", text: "Lyrics" },
  { field: "phonemes", text: "User-Defined Phonemes" },
  { field: "phonemeTiming", text: "Phoneme Timing" },
  { field: "phonemeStrength", text: "Phoneme Strength" },
  { field: "pitch", text: "Pitch Graph" },
];

const TIMING_ADVICE: Record<TimingProblem, string> = {
  unsaved: "Save the project, wait until rendering finishes, then export again.",
  missing:
    "The project has no render cache in the default folder. Wait until rendering finishes, then export again. If that does not help, check that the render cache is enabled and that this script is directly in the scripts folder.",
  unreadable:
    "The render cache could not be read. Wait until rendering finishes, then export again. If that does not help, this version of the editor may store it in another format.",
  notFound:
    "They are not in the render cache, or it has several versions of them. Wait until rendering finishes, then export again.",
};

/** Saves the selected notes to a file and recreates them at the playhead, in any track. */
export class ExportNotes implements NoteFeature {
  readonly label = "Export Notes";
  private readonly library = new NoteLibrary();
  private readonly checks = FIELDS.map(({ field, text }) => {
    const value = SV.create("WidgetValue");
    value.setValue(true);
    return { field, text, value };
  });
  private readonly exportButton = SV.create("WidgetValue");
  /** Index in the dropdown, where 0 is the placeholder. */
  private readonly selected = SV.create("WidgetValue");
  private readonly importButton = SV.create("WidgetValue");
  private readonly deleteButton = SV.create("WidgetValue");

  constructor(private readonly title: string) {
    this.selected.setValue(0);
    this.checks.forEach((check) => {
      check.value.setValueChangeCallback(() => this.updateButtons());
    });
    this.selected.setValueChangeCallback(() => this.updateButtons());
    this.exportButton.setValueChangeCallback(() => this.exportSelection());
    this.importButton.setValueChangeCallback(() => this.importSelected());
    this.deleteButton.setValueChangeCallback(() => this.deleteSelected());
  }

  rows(): SVPanelRow[] {
    this.updateButtons();
    return [
      label("Data to Export"),
      ...this.checks.map((check) => row([checkbox(check.text, check.value)])),
      row([button("Export", this.exportButton, 1)]),
      label("Note Data"),
      row([
        comboBox([NO_SELECTION, ...this.library.list().map((item) => item.name)], this.selected),
      ]),
      row([button("Import", this.importButton, 0.5), button("Delete", this.deleteButton, 0.5)]),
    ];
  }

  private updateButtons(): void {
    this.exportButton.setEnabled(
      hasFileAccess() && hasSelectedNotes() && this.checkedFields().length > 0,
    );
    const hasSelectedItem = this.selectedItem() !== undefined;
    this.importButton.setEnabled(hasSelectedItem);
    this.deleteButton.setEnabled(hasSelectedItem);
  }

  private checkedFields(): NoteField[] {
    return this.checks.filter((check) => check.value.getValue() === true).map(({ field }) => field);
  }

  private selectedItem(): SavedNotes | undefined {
    const index = Number(this.selected.getValue());
    return index >= 1 ? this.library.list()[index - 1] : undefined;
  }

  private exportSelection(): void {
    const editor = SV.getMainEditor();
    const notes = editor.getSelection().getSelectedNotes();
    const fields = this.checkedFields();
    if (notes.length === 0 || fields.length === 0) {
      showMessage(this.title, "Select one or more notes and the data to export first.");
      return;
    }
    const result = exportNotes(notes, editor.getCurrentGroup(), fields);
    if (result === undefined) {
      showMessage(
        this.title,
        "The phonemes or the pitch line are not ready yet. Wait until they appear in the piano roll, then export again.",
      );
      return;
    }
    SV.setTimeout(DIALOG_DELAY_MS, () => this.askName(result));
  }

  private askName({ data, untimedNotes, timingProblem }: ExportResult): void {
    SV.showCustomDialogAsync(
      {
        title: "Export Notes",
        message: "Leave the name empty to use the current date and time.",
        buttons: "OkCancel",
        widgets: [{ name: "name", type: "TextBox", label: "Name", default: "" }],
      },
      (result) => {
        if (normalizeDialogStatus(dialogResultStatus(result)) !== "ok") {
          return;
        }
        if (this.library.save(String(dialogResultAnswers(result).name ?? ""), data)) {
          SV.refreshSidePanel();
          if (untimedNotes > 0) {
            showMessage(
              this.title,
              `Saved, but without the automatic phoneme timing of ${untimedNotes} of ${data.notes.length} notes. ${TIMING_ADVICE[timingProblem]}`,
            );
          }
        } else {
          showMessage(this.title, "Could not write the note data to the scripts folder.");
        }
      },
    );
  }

  private deleteSelected(): void {
    const item = this.selectedItem();
    if (item === undefined) {
      return;
    }
    SV.setTimeout(DIALOG_DELAY_MS, () => {
      SV.showOkCancelBoxAsync(
        "Delete Note Data",
        `Delete "${item.name}"? This cannot be undone.`,
        (ok) => {
          if (ok !== true) {
            return;
          }
          const removed = this.library.remove(item.id);
          this.selected.setValue(0);
          SV.refreshSidePanel();
          if (!removed) {
            showMessage(this.title, `Could not delete "${item.name}" from the scripts folder.`);
          }
        },
      );
    });
  }

  private importSelected(): void {
    const item = this.selectedItem();
    if (item === undefined) {
      return;
    }
    const data = this.library.load(item.id);
    if (data === undefined) {
      showMessage(this.title, `Could not read "${item.name}".`);
      return;
    }

    const reference = SV.getMainEditor().getCurrentGroup();
    const position = playheadPosition();
    if (reference.isInstrumental()) {
      showMessage(this.title, "Notes cannot be imported into an instrumental track.");
      return;
    }
    if (
      !reference.isMain() &&
      (position < reference.getOnset() || position >= reference.getEnd())
    ) {
      showMessage(this.title, "Move the playhead inside the group open in the piano roll.");
      return;
    }

    const group = reference.getTarget();
    const start = Math.round(position - reference.getTimeOffset());
    if (data.fields.includes("position")) {
      SV.getProject().newUndoRecord();
      createNotes(group, start, data);
      return;
    }

    const notes = receivingNotes(group, start, data);
    if (notes.length === 0) {
      showMessage(this.title, "There are no notes at or after the playhead to apply the data to.");
      return;
    }
    SV.getProject().newUndoRecord();
    applyToNotes(group, notes, data);
    if (notes.length < data.notes.length) {
      showMessage(
        this.title,
        `Only ${notes.length} of the ${data.notes.length} exported notes had a note to go onto.`,
      );
    }
  }
}
