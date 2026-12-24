const HEX_DIGITS = "0123456789abcdef";

function randomDigit(digits: string): string {
  return digits.charAt(Math.floor(Math.random() * digits.length));
}

export function uuidV4(): string {
  let result = "";
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      result += "-";
    } else if (i === 14) {
      result += "4";
    } else {
      // The variant digit is limited to 8, 9, a, or b.
      result += randomDigit(i === 19 ? "89ab" : HEX_DIGITS);
    }
  }
  return result;
}
