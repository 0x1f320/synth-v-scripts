import { isDigit } from "./text";

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export function isJsonObject(value: JsonValue): value is { [key: string]: JsonValue } {
  return !!(value && typeof value === "object" && !Array.isArray(value));
}

export function jsonStringify(value: JsonValue): string {
  if (value === null) {
    return "null";
  }
  if (typeof value === "string") {
    return jsonString(value);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "null";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      items.push(jsonStringify(value[index]));
    }
    return `[${items.join(",")}]`;
  }

  const fields: string[] = [];
  for (const key in value) {
    const fieldValue = value[key];
    if (fieldValue !== undefined) {
      fields.push(`${jsonString(key)}:${jsonStringify(fieldValue)}`);
    }
  }
  return `{${fields.join(",")}}`;
}

function jsonString(value: string): string {
  let result = '"';
  for (let index = 0; index < value.length; index += 1) {
    const char = value.charAt(index);
    const code = value.charCodeAt(index);
    if (char === '"' || char === "\\") {
      result += `\\${char}`;
    } else if (char === "\b") {
      result += "\\b";
    } else if (char === "\f") {
      result += "\\f";
    } else if (char === "\n") {
      result += "\\n";
    } else if (char === "\r") {
      result += "\\r";
    } else if (char === "\t") {
      result += "\\t";
    } else if (code < 32) {
      result += `\\u${leftPad(code.toString(16), 4)}`;
    } else {
      result += char;
    }
  }
  return `${result}"`;
}

function leftPad(value: string, length: number): string {
  let result = value;
  while (result.length < length) {
    result = `0${result}`;
  }
  return result;
}

export function parseJsonValue(text: string): JsonValue {
  let index = 0;

  function skipWhitespace(): void {
    while (index < text.length && isJsonWhitespace(text.charAt(index))) {
      index += 1;
    }
  }

  function parseValue(): JsonValue {
    skipWhitespace();
    const char = text.charAt(index);
    if (char === "{") {
      return parseObject();
    }
    if (char === "[") {
      return parseArray();
    }
    if (char === '"') {
      return parseString();
    }
    if (text.substring(index, index + 4) === "true") {
      index += 4;
      return true;
    }
    if (text.substring(index, index + 5) === "false") {
      index += 5;
      return false;
    }
    if (text.substring(index, index + 4) === "null") {
      index += 4;
      return null;
    }
    return parseNumber();
  }

  function parseObject(): { [key: string]: JsonValue } {
    const result: { [key: string]: JsonValue } = {};
    index += 1;
    skipWhitespace();
    if (text.charAt(index) === "}") {
      index += 1;
      return result;
    }

    while (index < text.length) {
      skipWhitespace();
      const key = parseString();
      skipWhitespace();
      if (text.charAt(index) !== ":") {
        throw new Error("Expected ':' in JSON object.");
      }
      index += 1;
      result[key] = parseValue();
      skipWhitespace();
      const char = text.charAt(index);
      if (char === "}") {
        index += 1;
        return result;
      }
      if (char !== ",") {
        throw new Error("Expected ',' in JSON object.");
      }
      index += 1;
    }
    throw new Error("Unterminated JSON object.");
  }

  function parseArray(): JsonValue[] {
    const result: JsonValue[] = [];
    index += 1;
    skipWhitespace();
    if (text.charAt(index) === "]") {
      index += 1;
      return result;
    }

    while (index < text.length) {
      result.push(parseValue());
      skipWhitespace();
      const char = text.charAt(index);
      if (char === "]") {
        index += 1;
        return result;
      }
      if (char !== ",") {
        throw new Error("Expected ',' in JSON array.");
      }
      index += 1;
    }
    throw new Error("Unterminated JSON array.");
  }

  function parseString(): string {
    if (text.charAt(index) !== '"') {
      throw new Error("Expected JSON string.");
    }
    index += 1;
    let result = "";
    while (index < text.length) {
      const char = text.charAt(index);
      index += 1;
      if (char === '"') {
        return result;
      }
      if (char !== "\\") {
        result += char;
        continue;
      }

      const escaped = text.charAt(index);
      index += 1;
      if (escaped === '"' || escaped === "\\" || escaped === "/") {
        result += escaped;
      } else if (escaped === "b") {
        result += "\b";
      } else if (escaped === "f") {
        result += "\f";
      } else if (escaped === "n") {
        result += "\n";
      } else if (escaped === "r") {
        result += "\r";
      } else if (escaped === "t") {
        result += "\t";
      } else if (escaped === "u") {
        const hex = text.substring(index, index + 4);
        if (!isHexString(hex)) {
          throw new Error("Invalid unicode escape in JSON string.");
        }
        result += String.fromCharCode(Number.parseInt(hex, 16));
        index += 4;
      } else {
        throw new Error("Invalid escape in JSON string.");
      }
    }
    throw new Error("Unterminated JSON string.");
  }

  function parseNumber(): number {
    const start = index;
    if (text.charAt(index) === "-") {
      index += 1;
    }
    while (isDigit(text.charAt(index))) {
      index += 1;
    }
    if (text.charAt(index) === ".") {
      index += 1;
      while (isDigit(text.charAt(index))) {
        index += 1;
      }
    }
    const exp = text.charAt(index);
    if (exp === "e" || exp === "E") {
      index += 1;
      const sign = text.charAt(index);
      if (sign === "+" || sign === "-") {
        index += 1;
      }
      while (isDigit(text.charAt(index))) {
        index += 1;
      }
    }
    const numberText = text.substring(start, index);
    const value = Number(numberText);
    if (!Number.isFinite(value)) {
      throw new Error("Invalid JSON number.");
    }
    return value;
  }

  try {
    const value = parseValue();
    skipWhitespace();
    if (index !== text.length) {
      return null;
    }
    return value;
  } catch (_error) {
    return null;
  }
}

function isJsonWhitespace(char: string): boolean {
  return char === " " || char === "\n" || char === "\r" || char === "\t";
}

function isHexString(value: string): boolean {
  if (value.length !== 4) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    const char = value.charAt(index);
    if (!isDigit(char) && !(char >= "a" && char <= "f") && !(char >= "A" && char <= "F")) {
      return false;
    }
  }
  return true;
}
