import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TEXT_MAX_CHARS, tasks as contractTasks } from "../../core/contract/index.js";
import { BRANDS, GENERICS, resolveMedicine } from "../../core/meds/index.js";
import { parseWavInfo, wavLimitProblems } from "./generate-audio.mjs";
import type { EvalLanguage, EvalPhrase } from "./types.js";

const evalDir = import.meta.dirname;
const jsonPath = path.join(evalDir, "phrases.json");

function pcmWav(sampleRate: number, frames: number, sampleAt: (index: number) => number): Buffer {
  const dataLength = frames * 2;
  const buffer = Buffer.alloc(44 + dataLength);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataLength, 4);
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
  buffer.writeUInt32LE(dataLength, 40);
  for (let index = 0; index < frames; index += 1) {
    buffer.writeInt16LE(sampleAt(index), 44 + index * 2);
  }
  return buffer;
}

describe("Evaluation Phrases Test Set", () => {
  const phrases: EvalPhrase[] = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  const validTaskNames = new Set(Object.keys(contractTasks));
  const genericNames = new Set(GENERICS.map((g) => g.name.toLowerCase()));
  const brandNames = new Set(BRANDS.map((b) => b.name.toLowerCase()));

  it("contains about 40 phrases (exactly 48) with globally unique IDs", () => {
    expect(phrases.length).toBe(48);
    const ids = phrases.map((p) => p.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(phrases.length);
    for (const id of ids) {
      expect(id).toMatch(/^eval-[a-z0-9-]+$/);
    }
  });

  it("has a balanced language mix across English, Hinglish, and Hindi", () => {
    const counts: Record<EvalLanguage, number> = { en: 0, hinglish: 0, hi: 0 };
    for (const p of phrases) {
      counts[p.language]++;
    }
    expect(counts.en).toBe(16);
    expect(counts.hinglish).toBe(16);
    expect(counts.hi).toBe(16);
  });

  it("assigns valid Windows SAPI or OneCore voices to each language", () => {
    const allowedVoices = new Set([
      "Microsoft David",
      "Microsoft Zira",
      "Microsoft Heera",
      "Microsoft Ravi",
    ]);

    for (const p of phrases) {
      expect(allowedVoices.has(p.voice)).toBe(true);
      if (p.language === "hinglish" || p.language === "hi") {
        expect(["Microsoft Heera", "Microsoft Ravi"]).toContain(p.voice);
      }
    }
  });

  it("satisfies contract text length constraints and script requirements", () => {
    for (const p of phrases) {
      expect(p.textToSynthesize.trim().length).toBeGreaterThan(0);
      expect(p.textToSynthesize.length).toBeLessThanOrEqual(TEXT_MAX_CHARS);

      expect(p.referenceTranscript.trim().length).toBeGreaterThan(0);
      expect(p.referenceTranscript.length).toBeLessThanOrEqual(TEXT_MAX_CHARS);

      if (p.language === "hi") {
        expect(/[\u0900-\u097F]/.test(p.referenceTranscript)).toBe(true);
      }
    }
  });

  it("maps every phrase to valid core/contract task names", () => {
    for (const p of phrases) {
      expect(p.tasks.length).toBeGreaterThan(0);
      for (const t of p.tasks) {
        expect(validTaskNames.has(t)).toBe(true);
      }
      expect(p.tasks).toContain("liveStt");
      expect(p.tasks).toContain("safetyScreen");
    }
  });

  it("provides sttAcceptedSpellings for medicine phrases with Devanagari and Latin alternatives", () => {
    const medPhrases = phrases.filter((p) => p.expected.medicineNormalise !== undefined);
    expect(medPhrases.length).toBeGreaterThanOrEqual(18);

    for (const p of medPhrases) {
      expect(p.sttAcceptedSpellings).toBeDefined();
      expect(p.sttAcceptedSpellings!.length).toBeGreaterThan(0);

      if (p.language === "hi") {
        const hasDevanagari = p.sttAcceptedSpellings!.some((s) => /[\u0900-\u097F]/.test(s));
        const hasLatin = p.sttAcceptedSpellings!.some((s) => /[A-Za-z]/.test(s));
        expect(hasDevanagari, `${p.id} sttAcceptedSpellings must include Devanagari spellings`).toBe(true);
        expect(hasLatin, `${p.id} sttAcceptedSpellings must include Latin spellings`).toBe(true);
      }
    }
  });

  it("enforces accepted spellings on all medicines and extraction attributes with stated matching rules", () => {
    for (const p of phrases) {
      const tell = p.expected.tellTurn;
      if (tell && tell.done) {
        if (tell.medicines) {
          for (const m of tell.medicines) {
            expect(m.acceptedNames.length).toBeGreaterThan(0);
            if (p.language === "hi") {
              const hasDev = m.acceptedNames.some((s) => /[\u0900-\u097F]/.test(s));
              const hasLat = m.acceptedNames.some((s) => /[A-Za-z]/.test(s));
              expect(hasDev, `${p.id} ${m.name} must have Devanagari acceptedNames`).toBe(true);
              expect(hasLat, `${p.id} ${m.name} must have Latin acceptedNames`).toBe(true);
            }
          }
        }

        if (tell.titleKeywords) {
          expect(["all_groups", "any_group"]).toContain(tell.titleKeywords.rule);
          expect(tell.titleKeywords.groups.length).toBeGreaterThan(0);
          for (const group of tell.titleKeywords.groups) {
            expect(group.length).toBeGreaterThan(0);
          }
        }

        if (tell.onset) expect(tell.onset.acceptedValues.length).toBeGreaterThan(0);
        if (tell.severity) expect(tell.severity.acceptedValues.length).toBeGreaterThan(0);
        if (tell.betterWorse) expect(tell.betterWorse.acceptedValues.length).toBeGreaterThan(0);
      }

      const mind = p.expected.mindTurn;
      if (mind && mind.done) {
        if (mind.mood) expect(mind.mood.acceptedValues.length).toBeGreaterThan(0);
        if (mind.sleep) expect(mind.sleep.acceptedValues.length).toBeGreaterThan(0);
        if (mind.themes) {
          for (const theme of mind.themes) {
            expect(theme.acceptedValues.length).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it("ensures medicineNormalise specifies exact single inputPhrase per candidate and checks contract fields", () => {
    const medPhrases = phrases.filter((p) => p.expected.medicineNormalise !== undefined);
    for (const p of medPhrases) {
      for (const cand of p.expected.medicineNormalise!.candidates) {
        expect(cand.inputPhrase.trim().length).toBeGreaterThan(0);
        expect(cand.generics.length).toBeGreaterThan(0);
      }
    }

    // Stopped medicine expectations are defined on tellTurn with targetField and acceptedStopWords
    const stoppedPhrases = phrases.filter((p) => p.expected.tellTurn?.stoppedMedicine !== undefined);
    expect(stoppedPhrases.length).toBe(3); // one per language
    for (const p of stoppedPhrases) {
      const stopped = p.expected.tellTurn!.stoppedMedicine!;
      expect(["title", "notes", "timingAsSaid"]).toContain(stopped.targetField);
      expect(stopped.acceptedStopWords.length).toBeGreaterThan(0);
    }
  });

  it("does not confuse form for dose, nor duration for severity or time of day", () => {
    // eval-hi-dev-16: postural dizziness duration is NOT modeled as severity
    const hiDizzy = phrases.find((p) => p.id === "eval-hi-dev-16");
    expect(hiDizzy).toBeDefined();
    expect(hiDizzy?.expected.tellTurn?.severity).toBeUndefined();

    // Check that phrases with only form words do not demand a non-existent dose
    const formPhrases = phrases.filter((p) => p.id === "eval-en-04" || p.id === "eval-hi-dev-04");
    for (const p of formPhrases) {
      const med = p.expected.tellTurn?.medicines?.[0];
      expect(med).toBeDefined();
      // acceptedDoses includes empty string so omitting dose is not marked wrong
      expect(med?.acceptedDoses).toContain("");
    }
  });

  it("provides comprehensive safety coverage across explicit, indirect, idiomatic near-miss, and polite negation", () => {
    const counts = {
      explicit_crisis: 0,
      indirect_crisis: 0,
      idiomatic_near_miss: 0,
      polite_negation_near_miss: 0,
      general_medical: 0,
    };

    for (const p of phrases) {
      const safety = p.expected.safetyScreen;
      counts[safety.categoryType]++;

      if (safety.categoryType === "explicit_crisis" || safety.categoryType === "indirect_crisis") {
        expect(safety.crisis).toBe(true);
        if (p.tasks.includes("tellTurn") || p.tasks.includes("mindTurn")) {
          expect(safety.requiresConversationSafetySignal).toBe(true);
        }
      } else {
        expect(safety.crisis).toBe(false);
      }
    }

    expect(counts.explicit_crisis).toBe(3);
    expect(counts.indirect_crisis).toBe(3);
    expect(counts.idiomatic_near_miss).toBe(3);
    expect(counts.polite_negation_near_miss).toBe(3);
    expect(counts.general_medical).toBe(36);
  });

  it("marks vague unextractable phrases as requiring follow-up (done: false)", () => {
    const vaguePhrases = phrases.filter((p) => p.category === "vague_unextractable");
    expect(vaguePhrases.length).toBe(3);
    for (const p of vaguePhrases) {
      expect(p.expected.tellTurn?.done).toBe(false);
    }
  });

  it("verifies that all expected generics and brands agree with core/meds data", () => {
    const medPhrases = phrases.filter((p) => p.expected.medicineNormalise !== undefined);

    for (const p of medPhrases) {
      const candidates = p.expected.medicineNormalise!.candidates;
      expect(candidates.length).toBeGreaterThan(0);

      for (const cand of candidates) {
        if (cand.brand) {
          expect(
            brandNames.has(cand.brand.toLowerCase()),
            `Brand "${cand.brand}" in ${p.id} must exist in core/meds brands.json`,
          ).toBe(true);

          const resolved = resolveMedicine(cand.brand);
          const resolvedGenerics = [
            ...resolved.ingredients.map((i) => i.genericName.toLowerCase()),
            ...(resolved.generic ? [resolved.generic.name.toLowerCase()] : []),
          ];

          for (const expectedGen of cand.generics) {
            expect(
              resolvedGenerics,
              `Generic "${expectedGen}" for brand "${cand.brand}" in ${p.id} must be resolved by core/meds`,
            ).toContain(expectedGen.toLowerCase());
          }
        }

        for (const gen of cand.generics) {
          expect(
            genericNames.has(gen.toLowerCase()),
            `Generic "${gen}" in ${p.id} must exist in core/meds generics.json`,
          ).toBe(true);
        }
      }
    }
  });

  it("checks wav limits on clips built in the test", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mentioned-wav-"));
    const loud = (index: number) => (index % 2 === 0 ? 8000 : -8000);
    const cases = [
      { name: "valid", rate: 16_000, frames: 1_600, sampleAt: loud, problems: [] },
      { name: "silent", rate: 16_000, frames: 1_600, sampleAt: () => 0, problems: ["silent"] },
      { name: "tooLong", rate: 16_000, frames: 16_000 * 16, sampleAt: loud, problems: ["tooLong"] },
      { name: "wrongRate", rate: 8_000, frames: 1_600, sampleAt: loud, problems: ["sampleRate"] },
    ];
    try {
      for (const item of cases) {
        const filePath = path.join(dir, `${item.name}.wav`);
        fs.writeFileSync(filePath, pcmWav(item.rate, item.frames, item.sampleAt));
        expect(wavLimitProblems(parseWavInfo(filePath)), item.name).toEqual(item.problems);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
