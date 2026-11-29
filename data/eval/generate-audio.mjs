import { execFileSync } from "node:child_process";
import console from "node:console";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const evalDir = import.meta.dirname;
const jsonPath = path.join(evalDir, "phrases.json");
const outputDir = path.join(evalDir, "audio");
const powershellScript = path.join(evalDir, "synthesize-all.ps1");

export function parseWavInfo(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 44) {
    throw new Error(`File ${filePath} is too small to be a valid WAV file.`);
  }

  const riff = buf.toString("ascii", 0, 4);
  const wave = buf.toString("ascii", 8, 12);
  if (riff !== "RIFF" || wave !== "WAVE") {
    throw new Error(`File ${filePath} is not a valid RIFF/WAVE container.`);
  }

  let offset = 12;
  let audioFormat = null;
  let channels = null;
  let sampleRate = null;
  let bitsPerSample = null;
  let dataOffset = null;
  let dataLength = null;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === "fmt ") {
      audioFormat = buf.readUInt16LE(offset + 8);
      channels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      bitsPerSample = buf.readUInt16LE(offset + 22);
    } else if (chunkId === "data") {
      dataOffset = offset + 8;
      dataLength = chunkSize;
      break;
    }
    offset += 8 + chunkSize;
  }

  if (!dataOffset || dataLength === null) {
    throw new Error(`Could not locate data chunk in ${filePath}`);
  }

  const sampleCount = Math.floor(dataLength / 2);
  let peak = 0;
  let sumSq = 0;

  for (let i = 0; i < sampleCount; i++) {
    const sample = buf.readInt16LE(dataOffset + i * 2);
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    sumSq += sample * sample;
  }

  const rms = Math.sqrt(sumSq / sampleCount);
  const durationMs = Math.round((sampleCount / sampleRate) * 1000);

  return {
    filePath,
    audioFormat,
    channels,
    sampleRate,
    bitsPerSample,
    durationMs,
    durationSec: durationMs / 1000,
    sampleCount,
    peakAmplitude: peak,
    rmsAmplitude: Math.round(rms),
    isSilent: peak < 500 || rms < 50,
  };
}

/** Rules for a generated clip. Shared by the generator and the unit test. */
export function wavLimitProblems(info) {
  const problems = [];
  if (info.sampleRate !== 16000) problems.push("sampleRate");
  if (info.channels !== 1) problems.push("channels");
  if (info.bitsPerSample !== 16) problems.push("bitsPerSample");
  if (info.durationSec > 15) problems.push("tooLong");
  if (info.isSilent) problems.push("silent");
  return problems;
}

export function synthesizeAudioIfNeeded(force = false) {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const phrases = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  let missing = false;
  for (const phrase of phrases) {
    const wavPath = path.join(outputDir, `${phrase.id}.wav`);
    if (!fs.existsSync(wavPath)) {
      missing = true;
      break;
    }
  }

  if (missing || force) {
    console.log(`Generating audio via PowerShell synthesizer...`);
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        powershellScript,
        "-JsonPath",
        jsonPath,
        "-OutputDir",
        outputDir,
      ],
      { stdio: "inherit" },
    );
  }
}

export function verifyAllAudio() {
  const phrases = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  const results = [];

  for (const phrase of phrases) {
    const wavPath = path.join(outputDir, `${phrase.id}.wav`);
    if (!fs.existsSync(wavPath)) {
      throw new Error(`Missing audio file for ${phrase.id}: ${wavPath}`);
    }

    const info = parseWavInfo(wavPath);

    const problems = wavLimitProblems(info);
    if (problems.length > 0) {
      throw new Error(
        `${phrase.id}: ${problems.join(", ")} (rate=${info.sampleRate}, channels=${info.channels}, bits=${info.bitsPerSample}, duration=${info.durationSec}, peak=${info.peakAmplitude}, rms=${info.rmsAmplitude})`,
      );
    }

    results.push({
      id: phrase.id,
      language: phrase.language,
      voice: phrase.voice,
      durationSec: info.durationSec,
      peakAmplitude: info.peakAmplitude,
      rmsAmplitude: info.rmsAmplitude,
    });
  }

  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const force = process.argv.includes("--force");
  synthesizeAudioIfNeeded(force);
  const results = verifyAllAudio();
  console.log(`Verified ${results.length} audio clips:`);
  for (const r of results) {
    console.log(
      `  [${r.id}] ${r.language.padEnd(8)} | ${r.voice.padEnd(16)} | ${r.durationSec.toFixed(2)}s | peak=${r.peakAmplitude} | rms=${r.rmsAmplitude}`,
    );
  }
  console.log(`\nAll ${results.length} audio files confirmed: 16 kHz mono 16-bit WAV, < 15s duration, non-silent.`);
}
