import type { LuaFile } from "./script-files";

/*
 * Minimal read-only access to an LMDB file (64-bit, little-endian). Pages are read as binary
 * strings, one character per byte. The file is not locked, so the owner may be writing to it:
 * reading can throw, and callers have to validate the values they get.
 */

const MAGIC = 0xbeefc0de;
const HEADER_SIZE = 16;
const META_SIZE = 152;
const MAX_DEPTH = 16;
const MAX_PAGE = 2 ** 40;

function u16(bytes: string, offset: number): number {
  return bytes.charCodeAt(offset) + bytes.charCodeAt(offset + 1) * 0x100;
}

function u32(bytes: string, offset: number): number {
  return u16(bytes, offset) + u16(bytes, offset + 2) * 0x10000;
}

function u64(bytes: string, offset: number): number {
  return u32(bytes, offset) + u32(bytes, offset + 4) * 0x100000000;
}

function isPageNumber(value: number): boolean {
  return value >= 0 && value <= MAX_PAGE;
}

function readAt(file: LuaFile, offset: number, length: number): string {
  file.seek("set", offset);
  return file.read(length) ?? "";
}

/** Order of a key relative to all keys starting with the prefix: before (-1), one of them (0), after (1). */
function comparePrefix(page: string, start: number, length: number, prefix: string): number {
  for (let i = 0; i < prefix.length; i++) {
    if (i >= length) {
      return -1;
    }
    const difference = page.charCodeAt(start + i) - prefix.charCodeAt(i);
    if (difference !== 0) {
      return difference < 0 ? -1 : 1;
    }
  }
  return 0;
}

/** Values of all keys in the main database that start with the prefix. Throws on a damaged file. */
export function readLmdbValues(file: LuaFile, prefix: string): string[] {
  const values: string[] = [];
  let meta = readAt(file, 0, META_SIZE);
  if (meta.length < META_SIZE || u32(meta, 16) !== MAGIC) {
    throw new Error("Not an LMDB file.");
  }
  const pageSize = u32(meta, 40);
  // Two meta pages take turns; the one with the higher transaction number is current.
  const other = readAt(file, pageSize, META_SIZE);
  if (other.length === META_SIZE && u32(other, 16) === MAGIC && u64(other, 144) > u64(meta, 144)) {
    meta = other;
  }

  const visit = (pageNumber: number, depth: number): void => {
    if (!isPageNumber(pageNumber) || depth > MAX_DEPTH) {
      throw new Error("Invalid LMDB page number.");
    }
    const page = readAt(file, pageNumber * pageSize, pageSize);
    if (page.length < pageSize) {
      throw new Error("Truncated LMDB page.");
    }
    const isBranch = u16(page, 10) % 2 === 1;
    const count = Math.floor((u16(page, 12) - HEADER_SIZE) / 2);
    const nodes: Array<{ offset: number; order: number }> = [];
    for (let i = 0; i < count; i++) {
      const offset = u16(page, HEADER_SIZE + i * 2);
      if (offset + 8 > pageSize) {
        throw new Error("Invalid LMDB node.");
      }
      nodes.push({ offset, order: comparePrefix(page, offset + 8, u16(page, offset + 6), prefix) });
    }

    nodes.forEach(({ offset, order }, i) => {
      if (isBranch) {
        // A child holds the keys from its own key up to the next one; the first has no lower bound.
        const startsInTime = i === 0 || order <= 0;
        const endsInTime = i === nodes.length - 1 || nodes[i + 1].order >= 0;
        if (startsInTime && endsInTime) {
          visit(u32(page, offset) + u16(page, offset + 4) * 0x100000000, depth + 1);
        }
      } else if (order === 0) {
        const size = u32(page, offset);
        const start = offset + 8 + u16(page, offset + 6);
        const isOverflow = u16(page, offset + 4) % 2 === 1;
        values.push(
          isOverflow
            ? readAt(file, u64(page, start) * pageSize + HEADER_SIZE, size)
            : page.substring(start, start + size),
        );
      }
    });
  };
  const root = u64(meta, 128);
  // An empty tree has an all-ones root, which overflows to a negative integer in Lua.
  if (isPageNumber(root)) {
    visit(root, 0);
  }
  return values;
}
