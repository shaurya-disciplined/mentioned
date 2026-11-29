import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

function toneWav() {
  const sampleRate = 48000;
  const seconds = 1;
  const frequency = 440;
  const amplitude = 0.35;
  const samples = sampleRate * seconds;
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  let offset = 44;
  for (let index = 0; index < samples; index += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * frequency * index) / sampleRate) * amplitude * 32767);
    buffer.writeInt16LE(value, offset);
    offset += 2;
  }
  return buffer;
}

function favicon() {
  const size = 16;
  const xorSize = size * size * 4;
  const andStride = 4;
  const andSize = andStride * size;
  const dib = 40;
  const offset = 22;
  const buffer = Buffer.alloc(offset + dib + xorSize + andSize);
  buffer.writeUInt16LE(0, 0);
  buffer.writeUInt16LE(1, 2);
  buffer.writeUInt16LE(1, 4);
  buffer.writeUInt8(size, 6);
  buffer.writeUInt8(size, 7);
  buffer.writeUInt16LE(1, 10);
  buffer.writeUInt16LE(32, 12);
  buffer.writeUInt32LE(dib + xorSize + andSize, 14);
  buffer.writeUInt32LE(offset, 18);
  buffer.writeUInt32LE(40, offset);
  buffer.writeInt32LE(size, offset + 4);
  buffer.writeInt32LE(size * 2, offset + 8);
  buffer.writeUInt16LE(1, offset + 12);
  buffer.writeUInt16LE(32, offset + 14);
  buffer.writeUInt32LE(xorSize, offset + 20);
  let pixel = offset + 40;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      buffer[pixel] = 0x56;
      buffer[pixel + 1] = 0x5c;
      buffer[pixel + 2] = 0x0c;
      buffer[pixel + 3] = 0xff;
      pixel += 4;
    }
  }
  return buffer;
}

const audioDir = path.join(root, "fixtures", "audio");
mkdirSync(audioDir, { recursive: true });
writeFileSync(path.join(audioDir, "tone.wav"), toneWav());
writeFileSync(path.join(root, "web", "public", "favicon.ico"), favicon());
