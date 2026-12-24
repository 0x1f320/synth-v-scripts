export function trimAsciiWhitespace(value: string): string {
  let start = 0;
  let end = value.length;

  while (start < end && isAsciiWhitespace(value[start])) {
    start += 1;
  }
  while (end > start && isAsciiWhitespace(value[end - 1])) {
    end -= 1;
  }
  return value.slice(start, end);
}

export function isDigit(value: string | undefined): boolean {
  return value !== undefined && value >= "0" && value <= "9";
}

function isAsciiWhitespace(value: string | undefined): boolean {
  return value === " " || value === "\n" || value === "\r" || value === "\t";
}
