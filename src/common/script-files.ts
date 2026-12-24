export interface LuaFile {
  read(this: LuaFile, mode: string | number): string | undefined;
  seek(this: LuaFile, whence: "set", offset: number): void;
  write(this: LuaFile, text: string): void;
  close(this: LuaFile): void;
}

declare const io:
  | {
      open: (this: void, path: string, mode: string) => LuaFile | undefined;
    }
  | undefined;
declare const debug:
  | {
      getinfo: (this: void, level: number, what?: string) => { source?: string };
    }
  | undefined;
declare const os:
  | {
      getenv: (this: void, name: string) => string | undefined;
      date: (this: void, format: string) => string;
      remove?: (this: void, path: string) => boolean | undefined;
    }
  | undefined;

/** Only the Lua host exposes file access; its JavaScript engine has none. */
export function hasFileAccess(): boolean {
  return typeof io !== "undefined";
}

/** Path of a file stored next to the running script, in the scripts folder. */
export function scriptSiblingPath(fileName: string): string | undefined {
  const scriptPath = currentScriptPath();
  if (scriptPath) {
    const separatorIndex = lastPathSeparatorIndex(scriptPath);
    if (separatorIndex >= 0) {
      return `${scriptPath.substring(0, separatorIndex + 1)}${fileName}`;
    }
  }
  return defaultScriptSiblingPath(fileName);
}

function lastPathSeparatorIndex(path: string): number {
  for (let index = path.length - 1; index >= 0; index -= 1) {
    const char = path.charAt(index);
    if (char === "/" || char === "\\") {
      return index;
    }
  }
  return -1;
}

function currentScriptPath(): string | undefined {
  if (typeof debug === "undefined") {
    return undefined;
  }

  for (let level = 1; level <= 12; level += 1) {
    try {
      const info = debug.getinfo(level, "S");
      if (info && typeof info.source === "string") {
        const source = info.source.charAt(0) === "@" ? info.source.substring(1) : info.source;
        if (isAbsolutePath(source)) {
          return source;
        }
      }
    } catch (_error) {
      return undefined;
    }
  }
  return undefined;
}

function isAbsolutePath(path: string): boolean {
  if (path.charAt(0) === "/") {
    return true;
  }
  if (path.length >= 3 && path.charAt(1) === ":" && path.charAt(2) === "\\") {
    return true;
  }
  return false;
}

function defaultScriptSiblingPath(fileName: string): string | undefined {
  const home = envValue("HOME");
  if (home) {
    return `${home}/Library/Application Support/Dreamtonics/Synthesizer V Studio 2/scripts/${fileName}`;
  }

  const userProfile = envValue("USERPROFILE");
  if (userProfile) {
    return `${userProfile}\\AppData\\Roaming\\Dreamtonics\\Synthesizer V Studio 2\\scripts\\${fileName}`;
  }
  return undefined;
}

function envValue(name: string): string | undefined {
  try {
    if (typeof os === "undefined") {
      return undefined;
    }
    const value = os.getenv(name);
    return value || undefined;
  } catch (_error) {
    return undefined;
  }
}

export function readTextFile(path: string): string | undefined {
  if (!path || typeof io === "undefined") {
    return undefined;
  }
  const file = io.open(path, "r");
  if (!file) {
    return undefined;
  }
  try {
    return String(file.read("*a") || "");
  } finally {
    file.close();
  }
}

export function fileExists(path: string): boolean {
  if (typeof io === "undefined") {
    return false;
  }
  const file = io.open(path, "r");
  file?.close();
  return file !== undefined;
}

export function openBinaryFile(path: string): LuaFile | undefined {
  return typeof io === "undefined" ? undefined : io.open(path, "rb");
}

export function writeTextFile(path: string, text: string, mode: "w" | "a" = "w"): boolean {
  try {
    if (typeof io === "undefined") {
      return false;
    }
    const file = io.open(path, mode);
    if (!file) {
      return false;
    }
    file.write(text);
    file.close();
    return true;
  } catch (_error) {
    return false;
  }
}

/** Deletes a file, or empties it if it cannot be deleted. Returns false if neither worked. */
export function removeFile(path: string): boolean {
  try {
    if (typeof os !== "undefined" && os.remove?.(path) === true) {
      return true;
    }
  } catch (_error) {
    // Fall through to emptying the file.
  }
  return writeTextFile(path, "");
}

/** Local time as `YYYY-MM-DD HH:mm:ss`. */
export function localTimestamp(): string {
  return typeof os === "undefined" ? "" : os.date("%Y-%m-%d %H:%M:%S");
}
