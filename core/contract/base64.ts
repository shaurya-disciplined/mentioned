const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const DECODE = new Int8Array(128);

for (let index = 0; index < DECODE.length; index += 1) DECODE[index] = -1;
for (let index = 0; index < ALPHABET.length; index += 1) {
  DECODE[ALPHABET.charCodeAt(index)] = index;
}

function sextet(code: number): number | null {
  if (code > 127) return null;
  const value = DECODE[code];
  if (value === undefined || value < 0) return null;
  return value;
}

/** Byte length of standard padded base64, or null when the text is not base64. */
export function base64DecodedByteLength(value: string): number | null {
  const length = value.length;
  if (length === 0 || length % 4 !== 0) return null;
  let padding = 0;
  if (value.charCodeAt(length - 1) === 61) {
    padding += 1;
    if (value.charCodeAt(length - 2) === 61) padding += 1;
  }
  const dataLength = length - padding;
  for (let index = 0; index < dataLength; index += 1) {
    if (sextet(value.charCodeAt(index)) === null) return null;
  }
  for (let index = dataLength; index < length; index += 1) {
    if (value.charCodeAt(index) !== 61) return null;
  }
  return (length / 4) * 3 - padding;
}

/** First `byteCount` decoded bytes, or null when the text is not base64. */
export function base64Prefix(value: string, byteCount: number): Uint8Array | null {
  const total = base64DecodedByteLength(value);
  if (total === null || byteCount < 1) return null;
  const need = Math.min(byteCount, total);
  const chars = Math.ceil(need / 3) * 4;
  const slice = value.slice(0, chars);
  const out = new Uint8Array(need);
  let written = 0;
  for (let index = 0; index < slice.length && written < need; index += 4) {
    const c0 = sextet(slice.charCodeAt(index));
    const c1 = sextet(slice.charCodeAt(index + 1));
    const code2 = slice.charCodeAt(index + 2);
    const code3 = slice.charCodeAt(index + 3);
    const c2 = code2 === 61 ? 0 : sextet(code2);
    const c3 = code3 === 61 ? 0 : sextet(code3);
    if (c0 === null || c1 === null || c2 === null || c3 === null) return null;
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[written] = (triple >> 16) & 255;
    written += 1;
    if (written < need && code2 !== 61) {
      out[written] = (triple >> 8) & 255;
      written += 1;
    }
    if (written < need && code3 !== 61) {
      out[written] = triple & 255;
      written += 1;
    }
  }
  return written === need ? out : null;
}

export function encodeBase64(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const b0 = bytes[index] ?? 0;
    const has1 = index + 1 < bytes.length;
    const has2 = index + 2 < bytes.length;
    const b1 = has1 ? (bytes[index + 1] ?? 0) : 0;
    const b2 = has2 ? (bytes[index + 2] ?? 0) : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += ALPHABET[(triple >> 18) & 63];
    out += ALPHABET[(triple >> 12) & 63];
    out += has1 ? ALPHABET[(triple >> 6) & 63] : "=";
    out += has2 ? ALPHABET[triple & 63] : "=";
  }
  return out;
}

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

export function wavMagic(bytes: Uint8Array): boolean {
  return asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WAVE");
}

export function mp3Magic(bytes: Uint8Array): boolean {
  if (asciiAt(bytes, 0, "ID3")) return true;
  const b0 = bytes[0];
  const b1 = bytes[1];
  if (b0 === undefined || b1 === undefined) return false;
  return b0 === 0xff && (b1 & 0xe0) === 0xe0;
}
