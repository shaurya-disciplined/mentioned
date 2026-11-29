import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bundleFiles, findViolations, scanFiles, scanListed, scanTrackedTree } from "./ban-speech-apis.mjs";

describe("ban check", () => {
  it("catches a planted violation", () => {
    expect(findViolations("const heard = window.SpeechRecognition")).toEqual(["SpeechRecognition"]);
    expect(findViolations("window.webkitSpeechRecognition")).toEqual(["webkitSpeechRecognition"]);
    expect(findViolations("window.speechSynthesis")).toEqual(["speechSynthesis"]);
  });

  it("passes clean input", () => {
    expect(findViolations("the page asks for the microphone")).toEqual([]);
  });

  it("ignores the checker, its test, and the rule document", () => {
    expect(
      scanListed([
        { rel: "scripts/ban-speech-apis.mjs", text: "SpeechRecognition" },
        { rel: "scripts/ban-speech-apis.test.ts", text: "speechSynthesis" },
        { rel: "AGENTS.md", text: "webkitSpeechRecognition" },
        { rel: "web/src/app/shell.tsx", text: "clean" },
      ]),
    ).toEqual([]);
  });

  it("reports a violation outside the exclusion list", () => {
    expect(scanListed([{ rel: "web/src/bad.ts", text: "new webkitSpeechRecognition()" }])).toEqual([
      { file: "web/src/bad.ts", hits: ["webkitSpeechRecognition"] },
    ]);
  });

  it("fails when the built bundle is missing", () => {
    const missing = path.join(tmpdir(), "mentioned-ban-missing");
    expect(() => bundleFiles(missing, true)).toThrow(/npm run build/);
  });

  it("catches a violation planted in a built file", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mentioned-ban-"));
    const abs = path.join(dir, "app.js");
    writeFileSync(abs, "window.speechSynthesis.speak()");
    expect(scanFiles([{ rel: "web/dist/app.js", abs }])).toEqual([
      { file: "web/dist/app.js", hits: ["speechSynthesis"] },
    ]);
  });

  it("finds no banned browser speech calls in tracked files", () => {
    expect(scanTrackedTree({ requireDist: false })).toEqual([]);
  });
});
