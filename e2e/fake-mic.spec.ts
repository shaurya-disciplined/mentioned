import { expect, test } from "@playwright/test";

test("the served app reads a non-silent microphone signal", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  const result = await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    const track = stream.getAudioTracks()[0];
    const context = new AudioContext();
    await context.resume();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let peak = 0;
    const started = performance.now();
    while (performance.now() - started < 1500) {
      analyser.getByteTimeDomainData(samples);
      for (const value of samples) {
        const delta = Math.abs(value - 128);
        if (delta > peak) peak = delta;
      }
      if (peak > 4) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const live = track?.readyState === "live";
    for (const item of stream.getTracks()) item.stop();
    await context.close();
    return { peak, live };
  });
  expect(result.live).toBe(true);
  expect(result.peak).toBeGreaterThan(4);
});
