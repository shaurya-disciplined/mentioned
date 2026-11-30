import { describe, expect, it } from "vitest";
import type { BriefItem } from "@mentioned/core/store";
import { briefSpokenText, catchSpokenText, SPOKEN_MAX_CHARS } from "../spoken-summary";

type CatchInput = Parameters<typeof catchSpokenText>[0];

function report(partial: Partial<CatchInput> = {}): CatchInput {
  return {
    clashCheckEnabled: true,
    gradedClashGroups: [],
    neverMentioned: [],
    questionsUnasked: [],
    medicinesNeverMentioned: [],
    noSpeechHeard: false,
    hasUntranscribedParts: false,
    ...partial,
  };
}

const clash = { key: "k", productA: "Telmisartan", productB: "Ibuprofen", highestSeverity: "Moderate", items: [] };
const gap = (id: string, text: string, kind: BriefItem["kind"] = "since_last_visit") => ({
  id,
  kind,
  text,
  sourceLabel: "Body",
});

const full = report({
  gradedClashGroups: [clash as never],
  neverMentioned: [gap("a", "Knee pain on stairs")],
  questionsUnasked: [gap("q", "Can I stop the antacid?", "question")],
  medicinesNeverMentioned: [{ id: "m", name: "Ecosprin", sourceLabel: "Body" }],
});

describe("catchSpokenText", () => {
  it("speaks clash, never-mentioned and unasked in English with ask-your-doctor framing", () => {
    const text = catchSpokenText(full, "en");
    expect(text).toContain("Telmisartan and Ibuprofen may clash. Ask your doctor.");
    expect(text).toContain("Knee pain on stairs");
    expect(text).toContain("Ecosprin");
    expect(text).toContain("Can I stop the antacid?");
    expect(text.length).toBeLessThanOrEqual(SPOKEN_MAX_CHARS);
  });

  it("speaks Hindi in Devanagari", () => {
    const text = catchSpokenText(full, "hi");
    expect(text).toContain("अपने डॉक्टर से पूछिए");
    expect(text).toMatch(/[ऀ-ॿ]/);
    expect(text).toContain("Telmisartan और Ibuprofen");
  });

  it("speaks Hinglish in city register", () => {
    const text = catchSpokenText(full, "hinglish");
    expect(text).toContain("Doctor se poochiye");
    expect(text).toContain("Telmisartan aur Ibuprofen");
  });

  it("says so plainly when there is nothing to report", () => {
    expect(catchSpokenText(report(), "en")).toContain("no medicine clash");
    expect(catchSpokenText(report(), "hi")).toMatch(/[ऀ-ॿ]/);
    expect(catchSpokenText(report({ noSpeechHeard: true }), "hinglish")).toContain("Screen dekhiye");
    expect(catchSpokenText(report({ hasUntranscribedParts: true }), "en")).toContain("read the screen");
  });

  it("makes no unmentioned claim when no speech was heard, and skips clashes when the check was off", () => {
    const text = catchSpokenText({ ...full, noSpeechHeard: true, clashCheckEnabled: false }, "en");
    expect(text).not.toContain("Knee");
    expect(text).not.toContain("clash");
  });

  it("does not repeat a medicine that is already in the medicines list", () => {
    const text = catchSpokenText(
      report({
        neverMentioned: [gap("x", "Ecosprin 75 every night", "current_medicine")],
        medicinesNeverMentioned: [{ id: "m", name: "Ecosprin", sourceLabel: "Body" }],
      }),
      "en",
    );
    expect(text.match(/Ecosprin/g)).toHaveLength(1);
  });

  it("caps near 600 characters and says the rest is on screen", () => {
    const many = report({
      gradedClashGroups: Array.from({ length: 4 }, (_, i) => ({
        ...clash,
        key: `k${i}`,
        productA: `Medicine${i}`,
        productB: `Other${i}`,
      })) as never,
      neverMentioned: Array.from({ length: 4 }, (_, i) =>
        gap(`n${i}`, `A long logged symptom number ${i} ${"word ".repeat(30)}`),
      ),
      questionsUnasked: Array.from({ length: 4 }, (_, i) =>
        gap(`u${i}`, `A long unasked question ${i} ${"word ".repeat(30)}`, "question"),
      ),
    });
    for (const [language, tail] of [
      ["en", "The rest is on screen."],
      ["hi", "बाकी स्क्रीन पर है।"],
      ["hinglish", "Baaki screen par hai."],
    ] as const) {
      const text = catchSpokenText(many, language);
      expect(text.length).toBeLessThanOrEqual(SPOKEN_MAX_CHARS);
      expect(text.endsWith(tail)).toBe(true);
      expect(text).toContain("Medicine0");
    }
  });
});

describe("briefSpokenText", () => {
  const items: BriefItem[] = [
    { id: "1", kind: "since_last_visit", text: "Brief tingling in left fingers" },
    { id: "2", kind: "current_medicine", text: "Telmisartan 40" },
    { id: "3", kind: "current_medicine", text: "Ecosprin 75" },
    { id: "4", kind: "question", text: "Is the tingling related to my medicines?" },
  ];

  it("speaks what changed, current medicines and questions", () => {
    const text = briefSpokenText(items, "en");
    expect(text).toContain("Since your last visit: Brief tingling in left fingers.");
    expect(text).toContain("Current medicines: Telmisartan 40 and Ecosprin 75.");
    expect(text).toContain("Questions to ask: Is the tingling related to my medicines?");
  });

  it("speaks Hindi and Hinglish", () => {
    expect(briefSpokenText(items, "hi")).toContain("पिछली विज़िट के बाद");
    expect(briefSpokenText(items, "hinglish")).toContain("Telmisartan 40 aur Ecosprin 75");
  });

  it("handles an empty brief and caps a long one", () => {
    expect(briefSpokenText([], "en")).toContain("empty");
    const long: BriefItem[] = Array.from({ length: 12 }, (_, i) => ({
      id: String(i),
      kind: i % 2 ? "since_last_visit" : "question",
      text: `Item ${i} ${"detail ".repeat(25)}`,
    }));
    const text = briefSpokenText(long, "hinglish");
    expect(text.length).toBeLessThanOrEqual(SPOKEN_MAX_CHARS);
    expect(text.endsWith("Baaki screen par hai.")).toBe(true);
  });
});
