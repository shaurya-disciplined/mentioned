import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FULL_PASS_MAX_SECONDS,
  FULL_PASS_MP3_MAX_BYTES,
  LIVE_CHUNK_MAX_BYTES,
  LIVE_CHUNK_MAX_SECONDS,
  mp3Magic,
  parseTaskRequest,
  WAV_BYTES_PER_SECOND,
  WAV_SAMPLE_RATE_HZ,
  wavMagic,
  type TaskRequestOf,
} from "@mentioned/core/contract";
import { expect, test } from "@playwright/test";
import { contentSecurityPolicy, permissionsPolicy } from "../../server/src/headers";
import { startHarnessServer, type HarnessServerHandle } from "./build-harness.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const syntheticWav = path.join(root, "fixtures", "audio", "synthetic-visit.wav");
const uploadWav = path.join(root, "fixtures", "audio", "tone.wav");

test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      `--use-file-for-fake-audio-capture=${syntheticWav}`,
    ],
  },
});

function inspectWav16kMono(bytes: Uint8Array): { valid: boolean; durationMs: number } {
  if (bytes.byteLength < 44 || !wavMagic(bytes)) {
    return { valid: false, durationMs: 0 };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const format = view.getUint16(20, true);
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataSize = view.getUint32(40, true);
  const valid =
    format === 1 &&
    channels === 1 &&
    sampleRate === WAV_SAMPLE_RATE_HZ &&
    bitsPerSample === 16 &&
    44 + dataSize <= bytes.byteLength;
  return {
    valid,
    durationMs: Math.round((dataSize / WAV_BYTES_PER_SECOND) * 1000),
  };
}

const MPEG1_L3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG2_L3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};

function inspectMp3(bytes: Uint8Array): { valid: boolean; frames: number; durationMs: number } {
  if (bytes.byteLength < 12 || !mp3Magic(bytes)) {
    return { valid: false, frames: 0, durationMs: 0 };
  }
  let offset = 0;
  // Skip optional ID3v2 header if present
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33 && bytes.length >= 10) {
    const size =
      ((bytes[6]! & 0x7f) << 21) |
      ((bytes[7]! & 0x7f) << 14) |
      ((bytes[8]! & 0x7f) << 7) |
      (bytes[9]! & 0x7f);
    offset = 10 + size;
  }

  let frames = 0;
  let totalDurationSec = 0;

  while (offset + 4 <= bytes.length) {
    const b0 = bytes[offset]!;
    const b1 = bytes[offset + 1]!;
    const b2 = bytes[offset + 2]!;
    if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) break;

    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    const bitrateIndex = (b2 >> 4) & 0x0f;
    const srIndex = (b2 >> 2) & 0x03;
    const padding = (b2 >> 1) & 0x01;

    if (versionBits === 1 || layerBits !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || srIndex === 3) {
      break;
    }

    const srTable = SAMPLE_RATES[versionBits];
    const sampleRate = srTable?.[srIndex];
    if (!sampleRate) break;

    const isMpeg1 = versionBits === 3;
    const bitrateKbps = isMpeg1 ? MPEG1_L3_BITRATES[bitrateIndex] : MPEG2_L3_BITRATES[bitrateIndex];
    if (!bitrateKbps) break;

    const samplesPerFrame = isMpeg1 ? 1152 : 576;
    const frameSize = Math.floor(((samplesPerFrame / 8) * (bitrateKbps * 1000)) / sampleRate) + padding;
    if (frameSize < 4 || offset + frameSize > bytes.length) break;

    frames += 1;
    totalDurationSec += samplesPerFrame / sampleRate;
    offset += frameSize;
  }

  return {
    valid: frames > 0,
    frames,
    durationMs: Math.round(totalDurationSec * 1000),
  };
}

let harnessServer: HarnessServerHandle;

test.beforeAll(async () => {
  harnessServer = await startHarnessServer("http://127.0.0.1:3000", {
    csp: contentSecurityPolicy,
    permissions: permissionsPolicy,
  });
});

test.afterAll(async () => {
  await harnessServer?.close();
});

test("audio pipeline: fake-mic live WAV chunks, MP3 full pass, and file upload", async ({ page }) => {
  test.setTimeout(90_000);

  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  const liveRequests: Array<{ req: TaskRequestOf<"liveStt">; durationMs: number; bytes: number }> = [];
  const fullRequests: Array<{ req: TaskRequestOf<"fullStt">; durationMs: number; bytes: number; frames: number }> = [];

  await page.route("**/api/stt/live", async (route) => {
    const raw = JSON.parse(route.request().postData() ?? "{}") as unknown;
    const parsed = parseTaskRequest("liveStt", raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { code: "invalid_request", message: "That request is not valid." } }) });
      return;
    }
    const wavBytes = new Uint8Array(Buffer.from(parsed.data.audioBase64, "base64"));
    const info = inspectWav16kMono(wavBytes);
    expect(info.valid).toBe(true);
    expect(wavBytes.byteLength).toBeLessThanOrEqual(LIVE_CHUNK_MAX_BYTES);
    expect(info.durationMs).toBeGreaterThan(200);
    expect(info.durationMs).toBeLessThanOrEqual(LIVE_CHUNK_MAX_SECONDS * 1000);

    const idx = liveRequests.length;
    liveRequests.push({ req: parsed.data, durationMs: info.durationMs, bytes: wavBytes.byteLength });

    const lines = [
      "Hello doctor, mild headache in the evening.",
      "Taking Dolo 650 and Metformin 500.",
      "Should I change timing after meals?",
    ];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ text: lines[idx % lines.length] }),
    });
  });

  await page.route("**/api/stt/full", async (route) => {
    const raw = JSON.parse(route.request().postData() ?? "{}") as unknown;
    const parsed = parseTaskRequest("fullStt", raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: { code: "invalid_request", message: "That request is not valid." } }) });
      return;
    }
    expect(parsed.data.format).toBe("mp3");
    const mp3Bytes = new Uint8Array(Buffer.from(parsed.data.audioBase64, "base64"));
    const info = inspectMp3(mp3Bytes);
    expect(info.valid).toBe(true);
    expect(mp3Bytes.byteLength).toBeLessThanOrEqual(FULL_PASS_MP3_MAX_BYTES);
    expect(info.durationMs).toBeGreaterThan(400);
    expect(info.durationMs).toBeLessThanOrEqual(FULL_PASS_MAX_SECONDS * 1000);

    const callIdx = fullRequests.length;
    fullRequests.push({
      req: parsed.data,
      durationMs: info.durationMs,
      bytes: mp3Bytes.byteLength,
      frames: info.frames,
    });

    const body =
      callIdx === 0
        ? {
            segments: [
              { speaker: "patient", text: "I have had a mild headache for three days.", startMs: 0, endMs: 5000 },
              { speaker: "doctor", text: "Continue Metformin and note the evening timing.", startMs: 5500, endMs: 11000 },
            ],
          }
        : {
            segments: [{ speaker: "other", text: "Uploaded audio tone verified.", startMs: 0, endMs: 900 }],
          };

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });

  await page.goto(harnessServer.url);
  await expect(page.getByRole("heading", { name: "Audio Pipeline Harness" })).toBeVisible();

  // 1. Start visit recording with fake synthetic speech WAV
  await page.getByRole("button", { name: "Start recording" }).click();
  await page.waitForFunction(
    () => {
      const s = document.querySelector('[data-testid="status"]')?.textContent;
      return s === "recording" || s === "error";
    },
    null,
    { timeout: 10_000 },
  );
  if ((await page.getByTestId("status").textContent()) === "error") {
    const errText = await page.getByTestId("error").textContent();
    throw new Error(`Harness failed to start recording: ${errText} | console=${errors.join("; ")}`);
  }
  await expect(page.getByTestId("status")).toHaveText("recording");

  // Visit mode explicitly requested echoCancellation=false, noiseSuppression=false, autoGainControl=false
  const trackSettingsText = await page.getByTestId("track-settings").textContent();
  const trackSettings = JSON.parse(trackSettingsText || "{}") as Record<string, unknown>;
  expect(trackSettings.echoCancellation).toBe(false);
  expect(trackSettings.noiseSuppression).toBe(false);
  expect(trackSettings.autoGainControl).toBe(false);

  // Wait until at least 2 live chunks have flowed and rendered in UI (~14-16s)
  await expect
    .poll(async () => Number(await page.getByTestId("live-chunk-count").textContent()), {
      timeout: 30_000,
    })
    .toBeGreaterThanOrEqual(2);

  await expect(page.getByTestId("live-transcript")).toContainText("Hello doctor");
  await expect(page.getByTestId("live-transcript")).toContainText("Dolo 650");

  // 2. Stop recording -> short final chunk flushes + MP3 Web Worker full pass runs
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expect(page.getByTestId("status")).toHaveText("ready", { timeout: 25_000 });
  await expect(page.getByTestId("full-pass-status")).toHaveText("done");

  expect(liveRequests.length).toBeGreaterThanOrEqual(2);
  expect(liveRequests[0]!.req.hints[0]).toBe("Dolo 650");
  expect(liveRequests[0]!.req.hints[1]).toBe("Metformin 500");

  expect(fullRequests.length).toBe(1);
  expect(fullRequests[0]!.durationMs).toBeGreaterThanOrEqual(11_000);
  await expect(page.getByTestId("full-transcript")).toContainText("Continue Metformin");

  // 3. Upload a 48 kHz 1.0s WAV file -> decoded, resampled to 16 kHz, encoded to MP3, transcribed
  await page.locator("#upload-audio").setInputFiles(uploadWav);
  await expect(page.getByTestId("full-transcript")).toContainText("Uploaded audio tone verified.", {
    timeout: 15_000,
  });

  expect(fullRequests.length).toBe(2);
  expect(fullRequests[1]!.durationMs).toBeGreaterThanOrEqual(800);
  expect(fullRequests[1]!.durationMs).toBeLessThanOrEqual(1_400);
  expect(errors).toEqual([]);
});
