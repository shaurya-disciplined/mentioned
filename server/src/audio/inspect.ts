export type AudioVerdict =
  | { ok: true; durationMs: number; silent: boolean }
  | { ok: false; reason: "malformed" | "too_long" };

/** Peak at or below this is digital silence. Quiet speech sits well above it. */
const SILENT_PEAK = 64;

const MPEG1_L1 = [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448];
const MPEG1_L2 = [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384];
const MPEG1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_L1 = [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256];
const MPEG2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

function inspectWav(bytes: Uint8Array, maxSeconds: number, strictSpeech: boolean): AudioVerdict {
  if (bytes.length < 44 || !ascii(bytes, 0, "RIFF") || !ascii(bytes, 8, "WAVE")) {
    return { ok: false, reason: "malformed" };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffSize = view.getUint32(4, true);
  if (riffSize < 4 || bytes.length !== riffSize + 8) return { ok: false, reason: "malformed" };
  let offset = 12;
  const end = riffSize + 8;
  let format: number | undefined;
  let channels: number | undefined;
  let sampleRate: number | undefined;
  let byteRate: number | undefined;
  let blockAlign: number | undefined;
  let bits: number | undefined;
  let dataBytes: number | undefined;
  let pcmStart: number | undefined;
  while (offset + 8 <= end) {
    const size = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const next = dataStart + size + (size % 2);
    if (size < 0 || next > end) return { ok: false, reason: "malformed" };
    const id = String.fromCharCode(bytes[offset] ?? 0, bytes[offset + 1] ?? 0, bytes[offset + 2] ?? 0, bytes[offset + 3] ?? 0);
    if (id === "fmt ") {
      if (size < 16) return { ok: false, reason: "malformed" };
      format = view.getUint16(dataStart, true);
      channels = view.getUint16(dataStart + 2, true);
      sampleRate = view.getUint32(dataStart + 4, true);
      byteRate = view.getUint32(dataStart + 8, true);
      blockAlign = view.getUint16(dataStart + 12, true);
      bits = view.getUint16(dataStart + 14, true);
    } else if (id === "data") {
      if (dataBytes !== undefined) return { ok: false, reason: "malformed" };
      dataBytes = size;
      pcmStart = dataStart;
    }
    offset = next;
  }
  if (offset !== end || format === undefined || dataBytes === undefined) return { ok: false, reason: "malformed" };
  if (
    channels === undefined ||
    sampleRate === undefined ||
    byteRate === undefined ||
    blockAlign === undefined ||
    bits === undefined
  ) {
    return { ok: false, reason: "malformed" };
  }
  if (format !== 1 || bits !== 16 || channels < 1 || channels > 2) return { ok: false, reason: "malformed" };
  if (strictSpeech && (sampleRate !== 16_000 || channels !== 1)) return { ok: false, reason: "malformed" };
  if (!strictSpeech && (sampleRate < 8_000 || sampleRate > 48_000)) return { ok: false, reason: "malformed" };
  const expectedRate = sampleRate * channels * (bits / 8);
  const expectedAlign = channels * (bits / 8);
  if (byteRate !== expectedRate || blockAlign !== expectedAlign) return { ok: false, reason: "malformed" };
  if (dataBytes === 0 || dataBytes % blockAlign !== 0) return { ok: false, reason: "malformed" };
  const durationMs = Math.round((dataBytes / byteRate) * 1000);
  if (durationMs > maxSeconds * 1000) return { ok: false, reason: "too_long" };
  const silent = pcmStart !== undefined && wavPeak(view, pcmStart, dataBytes) <= SILENT_PEAK;
  return { ok: true, durationMs, silent };
}

function wavPeak(view: DataView, start: number, size: number): number {
  let peak = 0;
  const end = start + size;
  for (let offset = start; offset + 1 < end; offset += 2) {
    const sample = Math.abs(view.getInt16(offset, true));
    if (sample > peak) peak = sample;
    if (peak > SILENT_PEAK) return peak;
  }
  return peak;
}

function synchsafe(bytes: Uint8Array, offset: number): number | null {
  let size = 0;
  for (let index = 0; index < 4; index += 1) {
    const byte = bytes[offset + index];
    if (byte === undefined || byte > 127) return null;
    size = (size << 7) | byte;
  }
  return size;
}

function bitrateKbps(mpeg1: boolean, layer: 1 | 2 | 3, index: number): number | undefined {
  const table = mpeg1
    ? layer === 1
      ? MPEG1_L1
      : layer === 2
        ? MPEG1_L2
        : MPEG1_L3
    : layer === 1
      ? MPEG2_L1
      : MPEG2_L3;
  return table[index];
}

function mp3Frame(bytes: Uint8Array, offset: number): { length: number; seconds: number } | null {
  if (offset + 4 > bytes.length) return null;
  const b0 = bytes[offset];
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  if (b0 !== 0xff || b1 === undefined || b2 === undefined || (b1 & 0xe0) !== 0xe0) return null;
  const versionBits = (b1 >> 3) & 3;
  const layerBits = (b1 >> 1) & 3;
  if (versionBits === 1 || layerBits === 0) return null;
  const bitrateIndex = (b2 >> 4) & 15;
  const sampleIndex = (b2 >> 2) & 3;
  const padding = (b2 >> 1) & 1;
  if (bitrateIndex === 0 || bitrateIndex === 15 || sampleIndex === 3) return null;
  const mpeg1 = versionBits === 3;
  const mpeg25 = versionBits === 0;
  const layer: 1 | 2 | 3 = layerBits === 3 ? 1 : layerBits === 2 ? 2 : 3;
  const sampleRates = mpeg1 ? [44100, 48000, 32000] : mpeg25 ? [11025, 12000, 8000] : [22050, 24000, 16000];
  const sampleRate = sampleRates[sampleIndex];
  const kbps = bitrateKbps(mpeg1, layer, bitrateIndex);
  if (sampleRate === undefined || kbps === undefined || kbps === 0) return null;
  const bitsPerSecond = kbps * 1000;
  let length: number;
  if (layer === 1) length = Math.floor((12 * bitsPerSecond) / sampleRate + padding) * 4;
  else if (layer === 3 && !mpeg1) length = Math.floor((72 * bitsPerSecond) / sampleRate) + padding;
  else length = Math.floor((144 * bitsPerSecond) / sampleRate) + padding;
  if (length < 4 || offset + length > bytes.length) return null;
  const samples = layer === 1 ? 384 : layer === 3 && !mpeg1 ? 576 : 1152;
  return { length, seconds: samples / sampleRate };
}

function inspectMp3(bytes: Uint8Array, maxSeconds: number): AudioVerdict {
  if (bytes.length < 4) return { ok: false, reason: "malformed" };
  let offset = 0;
  if (ascii(bytes, 0, "ID3")) {
    if (bytes.length < 10) return { ok: false, reason: "malformed" };
    const size = synchsafe(bytes, 6);
    if (size === null) return { ok: false, reason: "malformed" };
    offset = 10 + size;
    const flags = bytes[5] ?? 0;
    if ((flags & 0x10) !== 0) offset += 10;
    if (offset > bytes.length) return { ok: false, reason: "malformed" };
  }
  let duration = 0;
  let frames = 0;
  const payloads = new Set<number>();
  while (offset < bytes.length) {
    if (bytes.length - offset === 128 && ascii(bytes, offset, "TAG")) break;
    const frame = mp3Frame(bytes, offset);
    if (!frame) return { ok: false, reason: "malformed" };
    payloads.add(payloadHash(bytes, offset + 4, offset + frame.length));
    offset += frame.length;
    duration += frame.seconds;
    frames += 1;
    if (frames > 20_000 || duration > maxSeconds + 1) return { ok: false, reason: "too_long" };
  }
  if (frames === 0) return { ok: false, reason: "malformed" };
  const durationMs = Math.round(duration * 1000);
  if (durationMs > maxSeconds * 1000) return { ok: false, reason: "too_long" };
  // Digital silence repeats one or two payloads. Speech frames do not.
  const silent = frames >= 8 && payloads.size <= 3;
  return { ok: true, durationMs, silent };
}

function payloadHash(bytes: Uint8Array, start: number, end: number): number {
  let hash = 2166136261;
  for (let index = start; index < end; index += 1) {
    hash ^= bytes[index] ?? 0;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function inspectAudio(
  bytes: Uint8Array,
  format: "wav" | "mp3",
  maxSeconds: number,
  wavMode: "speech" | "voice" = "speech",
): AudioVerdict {
  return format === "wav" ? inspectWav(bytes, maxSeconds, wavMode === "speech") : inspectMp3(bytes, maxSeconds);
}

export function decodeBase64(value: string): Uint8Array | null {
  if (value.length === 0 || value.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

export function concatWav(parts: readonly Uint8Array[]): Uint8Array | null {
  if (parts.length === 0) return null;
  const first = parts[0];
  if (!first) return null;
  const checked = inspectWav(first, 60 * 60, false);
  if (!checked.ok) return null;
  const view = new DataView(first.buffer, first.byteOffset, first.byteLength);
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bits = view.getUint16(34, true);
  const chunks: Uint8Array[] = [];
  let dataBytes = 0;
  for (const part of parts) {
    const verdict = inspectWav(part, 60 * 60, false);
    if (!verdict.ok) return null;
    const partView = new DataView(part.buffer, part.byteOffset, part.byteLength);
    if (partView.getUint16(22, true) !== channels || partView.getUint32(24, true) !== sampleRate) return null;
    if (partView.getUint16(34, true) !== bits) return null;
    const data = pcmData(part);
    if (!data) return null;
    chunks.push(data);
    dataBytes += data.byteLength;
  }
  const header = 44;
  const out = new Uint8Array(header + dataBytes);
  const outView = new DataView(out.buffer);
  out.set(new TextEncoder().encode("RIFF"), 0);
  outView.setUint32(4, 36 + dataBytes, true);
  out.set(new TextEncoder().encode("WAVE"), 8);
  out.set(new TextEncoder().encode("fmt "), 12);
  outView.setUint32(16, 16, true);
  outView.setUint16(20, 1, true);
  outView.setUint16(22, channels, true);
  outView.setUint32(24, sampleRate, true);
  const byteRate = sampleRate * channels * (bits / 8);
  outView.setUint32(28, byteRate, true);
  outView.setUint16(32, channels * (bits / 8), true);
  outView.setUint16(34, bits, true);
  out.set(new TextEncoder().encode("data"), 36);
  outView.setUint32(40, dataBytes, true);
  let write = header;
  for (const chunk of chunks) {
    out.set(chunk, write);
    write += chunk.byteLength;
  }
  return out;
}

function pcmData(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = view.getUint32(4, true) + 8;
  let offset = 12;
  while (offset + 8 <= end) {
    const size = view.getUint32(offset + 4, true);
    const id = String.fromCharCode(bytes[offset] ?? 0, bytes[offset + 1] ?? 0, bytes[offset + 2] ?? 0, bytes[offset + 3] ?? 0);
    if (id === "data") return bytes.subarray(offset + 8, offset + 8 + size);
    offset = offset + 8 + size + (size % 2);
  }
  return null;
}
