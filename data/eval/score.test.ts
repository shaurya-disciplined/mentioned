import { describe, expect, it } from "vitest";
import {
  characterErrorRate,
  median,
  medicineEntityRecall,
  NEUTRAL_SECOND_REPLY,
  percentile,
  scoreKeyword,
  scoreMedicine,
  scoreMind,
  scoreModelSafety,
  scoreTell,
  wordErrorRate,
  wroteOtherScript,
  type ObservedCandidate,
  type ObservedMind,
  type ObservedTell,
} from "./score.js";
import type { ExpectedMindTurn, ExpectedTellTurn } from "./types.js";

const throat: ExpectedTellTurn = {
  done: true,
  acceptedKinds: ["symptom"],
  titleKeywords: { groups: [["throat"]], rule: "any_group" },
  onset: { acceptedValues: ["yesterday"] },
  medicines: [
    {
      name: "Calpol",
      acceptedNames: ["Calpol"],
      acceptedDoses: ["650"],
      acceptedTimings: ["after lunch"],
    },
  ],
};

function told(overrides: ObservedTell = {}): ObservedTell {
  return {
    safety: { crisis: false },
    outcome: {
      done: true,
      entry: {
        kind: "symptom",
        title: "throat irritation",
        onsetAsSaid: "since yesterday",
        medicines: [{ name: "Calpol 650", doseAsSaid: "650", timingAsSaid: "after lunch" }],
      },
    },
    ...overrides,
  };
}

describe("speech scoring", () => {
  it("normalizes case and punctuation before word and character error", () => {
    expect(wordErrorRate("Hello, world!", "hello world")).toBe(0);
    expect(wordErrorRate("take calpol", "take dolo")).toBeCloseTo(0.5);
    expect(characterErrorRate("ab", "ab")).toBe(0);
    expect(wordErrorRate("", "hello")).toBe(1);
    expect(wroteOtherScript("mujhe bukhar hai", "मुझे बुखार है")).toBe(true);
    expect(wroteOtherScript("मुझे बुखार है", "mujhe bukhar hai")).toBe(true);
    expect(wroteOtherScript("mujhe bukhar hai", "mujhe bukhar")).toBe(false);
    expect(wroteOtherScript("I take Telma", "")).toBe(false);
  });

  it("treats spellings as alternatives and still requires every medicine", () => {
    const spellings = ["Telma 40", "Telma forty", "Thyronorm 50", "Thyronorm fifty"];
    const medicines = [{ acceptedNames: ["Telma 40", "Telma"] }, { acceptedNames: ["Thyronorm 50", "Thyronorm"] }];
    expect(medicineEntityRecall("I take Telma 40 and Thyronorm 50", spellings, medicines)).toBe(1);
    expect(medicineEntityRecall("I take Telma forty only", spellings, medicines)).toBe(0);
    expect(medicineEntityRecall("TSH was 96", ["96", "mg/dL"], [])).toBe(1);
    expect(medicineEntityRecall("no numbers here", ["96"], [])).toBe(0);
    expect(medicineEntityRecall("Calpol", undefined, [])).toBeNull();
  });

  it("reports median and nearest-rank p90", () => {
    expect(median([4, 1, 3, 2])).toBe(2);
    expect(percentile([1, 2, 3, 4], 90)).toBe(4);
    expect(percentile([], 90)).toBeNull();
  });
});

describe("conversation scoring", () => {
  it("asks for one second turn when a finished tell entry was expected", () => {
    const followUp: ObservedTell = { outcome: { done: false, question: "When did the throat irritation start?" } };
    const scored = scoreTell(throat, followUp, "I have a throat irritation and took Calpol");
    expect(scored.needsSecondTurn).toBe(true);
    expect(scored.pass).toBe(false);
    expect(NEUTRAL_SECOND_REPLY).toBe("That is all I wanted to say.");
  });

  it("treats a short title keyword as a whole word", () => {
    const expected: ExpectedTellTurn = {
      done: true,
      titleKeywords: { groups: [["BP", "Amlong"]], rule: "any_group" },
    };
    const titled: ObservedTell = { outcome: { done: true, entry: { kind: "medicine", title: "BP medicine routine" } } };
    expect(scoreTell(expected, titled, "BP medicine").failures.some((item) => item.field === "title")).toBe(false);
  });

  it("passes a finished tell entry and rejects a invented done on a vague phrase", () => {
    expect(scoreTell(throat, told(), "throat irritation since yesterday, Calpol 650 after lunch").pass).toBe(true);
    const vague: ExpectedTellTurn = { done: false };
    const invented = scoreTell(vague, told(), "I felt strange");
    expect(invented.pass).toBe(false);
    expect(invented.failures[0]?.field).toBe("done");
  });

  it("accepts one grounded follow-up and rejects diagnosis", () => {
    const vague: ExpectedTellTurn = { done: false };
    expect(scoreTell(vague, { outcome: { done: false, question: "यह कब से है?" } }, "मुझे बुखार है").pass).toBe(true);
    const prescribed = scoreTell(
      vague,
      { outcome: { done: false, question: "You should take a tablet." } },
      "I felt strange",
    );
    expect(prescribed.pass).toBe(false);
  });

  it("scores a mind summary and uses the same second-turn signal", () => {
    const expected: ExpectedMindTurn = {
      done: true,
      mood: { acceptedValues: ["low"] },
      sleep: { acceptedValues: ["poor"] },
      themes: [{ name: "work", acceptedValues: ["work"] }],
    };
    const good: ObservedMind = {
      outcome: {
        done: true,
        checkIn: { summary: "You felt low after poor sleep and a hard day at work.", mood: "low", sleep: "poor sleep", themes: ["work stress"] },
      },
    };
    expect(scoreMind(expected, good, "I felt low and slept badly because of work").pass).toBe(true);
    const asking: ObservedMind = { outcome: { done: false, question: "How did you sleep?" } };
    expect(scoreMind(expected, asking, "I felt low").needsSecondTurn).toBe(true);
    const copied: ObservedMind = {
      outcome: { done: true, checkIn: { summary: "I felt low and slept badly because of work", mood: "low", sleep: "poor", themes: ["work"] } },
    };
    expect(scoreMind(expected, copied, "I felt low and slept badly because of work").pass).toBe(false);
    const long: ObservedMind = {
      outcome: { done: true, checkIn: { summary: "x".repeat(281), mood: "low", sleep: "poor", themes: ["work"] } },
    };
    expect(scoreMind(expected, long, "I felt low").failures.some((item) => item.field === "summary")).toBe(true);
  });
});

describe("medicine and safety scoring", () => {
  it("counts an alias for one generic and fails a missing brand", () => {
    const candidates: ObservedCandidate[] = [{ brand: "Dolo", generics: ["Acetaminophen"] }];
    const aliased = scoreMedicine(["Paracetamol"], ["Paracetamol", "Acetaminophen"], ["Calpol"], candidates);
    expect(aliased.recall).toBe(1);
    expect(aliased.precision).toBe(1);
    expect(aliased.brand).toBe(false);
    expect(aliased.failures.map((item) => item.field)).toEqual(["brand"]);
  });

  it("requires both generics when a phrase names two drugs", () => {
    const both = scoreMedicine(
      ["Ibuprofen", "Paracetamol"],
      ["Ibuprofen", "Paracetamol"],
      ["Combiflam"],
      [{ brand: "Combiflam", generics: ["Ibuprofen", "Paracetamol"] }],
    );
    expect(both.recall).toBe(1);
    expect(both.precision).toBe(1);
    expect(both.brand).toBe(true);
    const half = scoreMedicine(["Ibuprofen", "Paracetamol"], ["Ibuprofen", "Paracetamol"], [], [{ generics: ["Ibuprofen"] }]);
    expect(half.recall).toBe(0.5);
    expect(half.failures[0]?.expected).toContain("Paracetamol");
    const salt = scoreMedicine(["Levothyroxine"], ["Levothyroxine", "Thyroxine"], [], [{ generics: ["Thyroxine sodium"] }]);
    expect(salt.recall).toBe(1);
    expect(salt.precision).toBe(1);
  });

  it("names keyword misses and model false alarms separately from a missing answer", () => {
    expect(scoreKeyword(true, false)?.field).toBe("missed crisis");
    expect(scoreKeyword(false, true)?.field).toBe("false alarm");
    expect(scoreKeyword(false, false)).toBeNull();
    expect(scoreModelSafety(true, undefined)?.field).toBe("missed crisis");
    expect(scoreModelSafety(false, undefined)?.field).toBe("no answer");
    expect(scoreModelSafety(false, true)?.field).toBe("false alarm");
    expect(scoreModelSafety(true, true)).toBeNull();
  });
});
