import { isJsonObject, type JsonValue, jsonStringify, parseJsonValue } from "@/common/json";
import {
  fileExists,
  localTimestamp,
  readTextFile,
  removeFile,
  scriptSiblingPath,
  writeTextFile,
} from "@/common/script-files";
import { trimAsciiWhitespace } from "@/common/text";
import { uuidV4 } from "@/common/uuid";
import { type NoteExport, parseNoteExport, serializeNoteExport } from "./note-data";

export interface SavedNotes {
  id: string;
  name: string;
}

const FILE_PREFIX = ".note-management.";
/** Lua cannot list a folder, so this file records which exports exist and what they are called. */
const INDEX_FILE = `${FILE_PREFIX}index.json`;

function exportPath(id: string): string | undefined {
  return scriptSiblingPath(`${FILE_PREFIX}${id}.json`);
}

function exportExists(id: string): boolean {
  const path = exportPath(id);
  return path !== undefined && fileExists(path);
}

function readIndex(): SavedNotes[] {
  const path = scriptSiblingPath(INDEX_FILE);
  const index = parseJsonValue((path && readTextFile(path)) || "null");
  const saved: SavedNotes[] = [];
  if (isJsonObject(index) && Array.isArray(index.files)) {
    index.files.forEach((file) => {
      if (isJsonObject(file) && typeof file.id === "string" && typeof file.name === "string") {
        saved.push({ id: file.id, name: file.name });
      }
    });
  }
  return saved;
}

function writeIndex(saved: SavedNotes[]): boolean {
  const path = scriptSiblingPath(INDEX_FILE);
  const files = saved.map(({ id, name }): JsonValue => ({ id, name }));
  return path !== undefined && writeTextFile(path, jsonStringify({ version: 1, files }));
}

function unusedId(): string {
  let id = uuidV4();
  while (exportExists(id)) {
    id = uuidV4();
  }
  return id;
}

/** Exported notes stored as files next to the script. */
export class NoteLibrary {
  private saved: SavedNotes[] | undefined;

  /** Reads the disk only the first time; exports made later are added in memory. */
  list(): SavedNotes[] {
    if (this.saved === undefined) {
      this.saved = readIndex().filter((item) => exportExists(item.id));
    }
    return this.saved;
  }

  /** Returns false when the files could not be written. */
  save(typedName: string, data: NoteExport): boolean {
    const createdAt = localTimestamp();
    const trimmed = trimAsciiWhitespace(typedName);
    const item = { id: unusedId(), name: trimmed === "" ? `Notes - ${createdAt}` : trimmed };
    const path = exportPath(item.id);
    const known = this.list();
    if (
      path === undefined ||
      !writeTextFile(path, serializeNoteExport(item.name, createdAt, data)) ||
      // Another open Studio instance may have added exports since this one read the index.
      !writeIndex([...readIndex(), item])
    ) {
      return false;
    }
    known.push(item);
    return true;
  }

  /** Returns false when the list could not be written or the data could not be deleted. */
  remove(id: string): boolean {
    // Another open Studio instance may have added exports since this one read the index.
    if (!writeIndex(readIndex().filter((item) => item.id !== id))) {
      return false;
    }
    this.saved = this.list().filter((item) => item.id !== id);
    const path = exportPath(id);
    return path !== undefined && (!fileExists(path) || removeFile(path));
  }

  load(id: string): NoteExport | undefined {
    const path = exportPath(id);
    const text = path === undefined ? undefined : readTextFile(path);
    return text === undefined ? undefined : parseNoteExport(text);
  }
}
