import { Mp3Encoder } from "@breezystack/lamejs";
import {
  FULL_PASS_MP3_MAX_BYTES,
  mp3Magic,
  WAV_SAMPLE_RATE_HZ,
} from "@mentioned/core/contract";

export const MP3_ENCODER_KBPS = 64;
const MP3_BLOCK_SAMPLES = 1152;

function toUint8View(chunk: ArrayBufferView): Uint8Array {
  return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
}

/**
 * Encodes 16 kHz mono Int16 PCM into MP3 frames using @breezystack/lamejs (LGPL-3.0).
 * Validates MP3 frame magic bytes and the contract MP3 byte ceiling.
 */
export function encodePcmToMp3(
  samples: Int16Array,
  sampleRate: number = WAV_SAMPLE_RATE_HZ,
  kbps: number = MP3_ENCODER_KBPS,
): Uint8Array {
  if (samples.length === 0) {
    throw new Error("Cannot encode empty PCM buffer to MP3.");
  }

  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  for (let offset = 0; offset < samples.length; offset += MP3_BLOCK_SAMPLES) {
    const slice = samples.subarray(offset, Math.min(samples.length, offset + MP3_BLOCK_SAMPLES));
    const encoded = encoder.encodeBuffer(slice);
    if (encoded.length > 0) {
      const view = toUint8View(encoded);
      chunks.push(view);
      totalBytes += view.byteLength;
    }
  }

  const tail = encoder.flush();
  if (tail.length > 0) {
    const view = toUint8View(tail);
    chunks.push(view);
    totalBytes += view.byteLength;
  }

  const output = new Uint8Array(totalBytes);
  let writeOffset = 0;
  for (const chunk of chunks) {
    output.set(chunk, writeOffset);
    writeOffset += chunk.byteLength;
  }

  if (output.byteLength < 12 || !mp3Magic(output)) {
    throw new Error("Encoded MP3 output failed frame validation.");
  }
  if (output.byteLength > FULL_PASS_MP3_MAX_BYTES) {
    throw new Error("Encoded MP3 segment exceeds contract byte cap.");
  }

  return output;
}
