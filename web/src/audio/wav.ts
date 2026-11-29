import {
  WAV_BYTES_PER_SAMPLE,
  WAV_BYTES_PER_SECOND,
  WAV_CHANNEL_COUNT,
  WAV_SAMPLE_RATE_HZ,
  wavMagic,
} from "@mentioned/core/contract";

export const WAV_HEADER_BYTES = 44;

export function float32ToInt16Sample(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
  return clamped < 0 ? Math.round(clamped * 32_768) : Math.round(clamped * 32_767);
}

export function mixChannelsToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  const first = channels[0]!;
  if (channels.length === 1) return first;
  const length = first.length;
  const mono = new Float32Array(length);
  const inv = 1 / channels.length;
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (let ch = 0; ch < channels.length; ch += 1) {
      sum += channels[ch]?.[i] ?? 0;
    }
    mono[i] = sum * inv;
  }
  return mono;
}

/** Encodes 16 kHz mono 16-bit PCM samples as a standard 44-byte header RIFF/WAVE file. */
export function encodeWav16kMono(samples: Int16Array): Uint8Array {
  const dataBytes = samples.length * WAV_BYTES_PER_SAMPLE;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      bytes[offset + i] = text.charCodeAt(i);
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, WAV_CHANNEL_COUNT, true);
  view.setUint32(24, WAV_SAMPLE_RATE_HZ, true);
  view.setUint32(28, WAV_BYTES_PER_SECOND, true);
  view.setUint16(32, WAV_BYTES_PER_SAMPLE * WAV_CHANNEL_COUNT, true);
  view.setUint16(34, WAV_BYTES_PER_SAMPLE * 8, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = WAV_HEADER_BYTES;
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(offset, samples[i] ?? 0, true);
    offset += 2;
  }

  return bytes;
}

export function isValidWav16kMono(bytes: Uint8Array): boolean {
  if (bytes.byteLength < WAV_HEADER_BYTES || !wavMagic(bytes)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const format = view.getUint16(20, true);
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataSize = view.getUint32(40, true);
  return (
    format === 1 &&
    channels === WAV_CHANNEL_COUNT &&
    sampleRate === WAV_SAMPLE_RATE_HZ &&
    bitsPerSample === 16 &&
    WAV_HEADER_BYTES + dataSize <= bytes.byteLength
  );
}
