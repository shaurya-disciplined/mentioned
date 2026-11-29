import { describe, expect, it } from "vitest";
import type { TaskRequestOf } from "@mentioned/core/contract";
import { acceptModel } from "./accept";

const history = {
  entries: [{ id: "e1", at: "2026-11-20", kind: "symptom" as const, title: "Knee swelling" }],
  medicines: [{ id: "m1", name: "Cetirizine" }],
  allergies: [],
  pastVisits: [],
  checkIns: [{ id: "c1", at: "2026-11-22", summary: "Slept four hours before an office deadline" }],
};

const doctorLine = "Take care. Avoid spicy food. Come back after one week.";

describe("model output is not completed in code", () => {
  it("keeps an empty visit-after reply empty, including take care", () => {
    const request: TaskRequestOf<"visitAfter"> = {
      language: "en",
      transcript: { segments: [{ speaker: "doctor", text: doctorLine }] },
    };
    expect(acceptModel("visitAfter", request, { heardPrescriptions: [], heardInstructions: [] })).toEqual({
      heardPrescriptions: [],
      heardInstructions: [],
    });
    expect(
      acceptModel("visitAfter", request, {
        heardPrescriptions: [{ name: "care", quote: "Take care of the garden.", doseAsSaid: "10 ml" }],
        heardInstructions: [{ text: "Avoid spicy food.", quote: "Avoid the night market." }],
        followUp: { whenAsSaid: "next year", quote: "See you next year." },
      }),
    ).toEqual({ heardPrescriptions: [], heardInstructions: [] });
  });

  it("keeps a grounded visit-after prescription and drops an ungrounded one", () => {
    const request: TaskRequestOf<"visitAfter"> = {
      language: "en",
      transcript: {
        segments: [{ speaker: "doctor", text: "Stop Azithromycin. Take Cetirizine one tablet at night." }],
      },
    };
    expect(
      acceptModel("visitAfter", request, {
        heardPrescriptions: [
          { name: "Cetirizine", quote: "Take Cetirizine one tablet at night.", doseAsSaid: "one tablet", timingAsSaid: "at night" },
          { name: "Azithromycin", quote: "a sentence that was not said" },
        ],
        heardInstructions: [],
      }),
    ).toEqual({
      heardPrescriptions: [
        { name: "Cetirizine", quote: "Take Cetirizine one tablet at night.", doseAsSaid: "one tablet", timingAsSaid: "at night" },
      ],
      heardInstructions: [],
    });
  });

  it("does not paste check-ins into therapy cards", () => {
    const request: TaskRequestOf<"therapyPrepare"> = { language: "en", history, itemIds: ["p1"] };
    const empty = acceptModel("therapyPrepare", request, { bringUp: [], sinceLastSession: [], tried: [] });
    expect(empty).toEqual({ bringUp: [], sinceLastSession: [], tried: [] });
    expect(JSON.stringify(empty)).not.toContain("Slept four hours");
    expect(acceptModel("therapyPrepare", request, {})).toBeNull();
  });

  it("does not mark a topic raised from overlapping words", () => {
    const request: TaskRequestOf<"sessionCheck"> = {
      language: "en",
      topics: [
        { id: "t1", text: "Fight with manager" },
        { id: "t2", text: "Calling my mother" },
      ],
      transcript: {
        segments: [{ speaker: "patient", text: "Work was very heavy, my manager shouted at me and I could not sleep." }],
      },
    };
    expect(
      acceptModel("sessionCheck", request, {
        topics: [
          { id: "t1", raised: false },
          { id: "t2", raised: true, quote: "the patient never said this" },
        ],
      }),
    ).toEqual({
      topics: [
        { id: "t1", raised: false },
        { id: "t2", raised: false },
      ],
    });
    expect(acceptModel("sessionCheck", request, { topics: [] })).toEqual({
      topics: [
        { id: "t1", raised: false },
        { id: "t2", raised: false },
      ],
    });
  });

  it("keeps session-after lists empty and drops an ungrounded note", () => {
    const request: TaskRequestOf<"sessionAfter"> = {
      language: "en",
      topics: [
        { id: "t1", text: "Fight with manager" },
        { id: "t2", text: "Calling my mother" },
      ],
      transcript: {
        segments: [
          { speaker: "patient", text: "My manager shouted at me." },
          { speaker: "doctor", text: "Try a short walk after lunch." },
        ],
      },
    };
    const empty = acceptModel("sessionAfter", request, {
      safety: { crisis: false },
      notes: [],
      topicsNotReached: [],
      therapistSaidToTry: [],
      reflectionPrompt: "Bring one moment from the week.",
    });
    expect(empty).toEqual({
      safety: { crisis: false },
      notes: [],
      topicsNotReached: [],
      therapistSaidToTry: [],
      reflectionPrompt: "Bring one moment from the week.",
    });
    expect(
      acceptModel("sessionAfter", request, {
        safety: { crisis: false },
        notes: [{ text: "Not said", quote: "This quote is not in the session." }],
        topicsNotReached: [{ id: "t2" }, { id: "missing" }],
        therapistSaidToTry: [{ text: "Walk", quote: "Try a short walk after lunch." }],
        reflectionPrompt: "Bring one moment from the week.",
      }),
    ).toEqual({
      safety: { crisis: false },
      notes: [],
      topicsNotReached: [{ id: "t2" }],
      therapistSaidToTry: [{ text: "Walk", quote: "Try a short walk after lunch." }],
      reflectionPrompt: "Bring one moment from the week.",
    });
    expect(acceptModel("sessionAfter", request, { notes: [], therapistSaidToTry: [], topicsNotReached: [] })).toBeNull();
  });

  it("does not add visit-catch ids the model left out", () => {
    const request: TaskRequestOf<"visitCatch"> = {
      language: "en",
      brief: [
        { id: "b1", kind: "since_last_visit", text: "Knee swelling after the match" },
        { id: "b2", kind: "question", text: "Ask about Cetirizine at night" },
      ],
      transcript: { segments: [{ speaker: "patient", text: "My knee is fine." }] },
      history,
      clashes: [
        {
          id: "k1",
          medicineA: "Cetirizine",
          medicineB: "Erythromycin",
          genericA: "cetirizine",
          genericB: "erythromycin",
          genericNameA: "Cetirizine",
          genericNameB: "Erythromycin",
          status: "clash_found",
          severity: "Moderate",
          source: "list",
          sourceUrl: "https://list.test/pair",
        },
      ],
    };
    const caught = acceptModel("visitCatch", request, {
      neverMentioned: [],
      medicinesNeverMentioned: [],
      questionsUnasked: [],
      clashes: [],
      betterAnswers: [{ questionId: "b2", historyId: "e1", text: "This is safe." }],
    });
    expect(caught?.neverMentioned).toEqual([]);
    expect(caught?.medicinesNeverMentioned).toEqual([]);
    expect(caught?.questionsUnasked).toEqual([]);
    expect(caught?.betterAnswers).toEqual([]);
    expect(caught?.clashes).toEqual([
      {
        id: "k1",
        explanation: "Ask your doctor about Cetirizine and Erythromycin. The interaction list marks this pair as Moderate.",
      },
    ]);
    expect(acceptModel("visitCatch", request, {})).toBeNull();
    expect(
      acceptModel("visitCatch", request, {
        neverMentioned: ["b1"],
        medicinesNeverMentioned: ["m1"],
        questionsUnasked: ["b2"],
        clashes: [],
        betterAnswers: [],
      })?.neverMentioned,
    ).toEqual([{ id: "b1" }]);
  });

  it("keeps an empty checklist empty and drops a quote that was not said", () => {
    const request: TaskRequestOf<"visitChecklist"> = {
      language: "en",
      items: [{ id: "b1", kind: "since_last_visit", text: "Knee swelling after the match" }],
      transcript: { segments: [{ speaker: "patient", text: "Ghutna kal raat se sooj gaya." }] },
    };
    expect(acceptModel("visitChecklist", request, { mentioned: [] })).toEqual({ mentioned: [] });
    expect(
      acceptModel("visitChecklist", request, {
        mentioned: [
          { id: "b1", quote: "not spoken" },
          { id: "nope", quote: "Ghutna kal raat se sooj gaya." },
        ],
      }),
    ).toEqual({ mentioned: [] });
    expect(
      acceptModel("visitChecklist", request, { mentioned: [{ id: "b1", quote: "Ghutna kal raat se sooj gaya." }] }),
    ).toEqual({ mentioned: [{ id: "b1", quote: "Ghutna kal raat se sooj gaya." }] });
  });

  it("does not compose a title or add a known medicine", () => {
    const request: TaskRequestOf<"tellTurn"> = {
      language: "en",
      turns: [
        { role: "user", text: "My knee swelled on Monday." },
        { role: "user", text: "I take Cetirizine at night." },
      ],
      knownMedicineNames: ["Cetirizine"],
    };
    expect(
      acceptModel("tellTurn", request, {
        safety: { crisis: false },
        outcome: { done: true, entry: { kind: "symptom", title: "My knee swelled on Monday. I take Cetirizine at night.", medicines: [] } },
      }),
    ).toBeNull();
    expect(
      acceptModel("tellTurn", request, {
        safety: { crisis: false },
        outcome: { done: true, entry: { kind: "symptom", title: "Swollen knee", medicines: [] } },
      }),
    ).toEqual({
      safety: { crisis: false },
      outcome: { done: true, entry: { kind: "symptom", title: "Swollen knee" } },
    });
    expect(
      acceptModel("tellTurn", request, {
        safety: { crisis: false },
        outcome: { done: false },
      }),
    ).toBeNull();
  });

  it("does not invent a check-in question or a pasted summary", () => {
    const request: TaskRequestOf<"mindTurn"> = {
      language: "hi",
      turns: [{ role: "user", text: "Aaj thakaan hai." }],
    };
    expect(acceptModel("mindTurn", request, { safety: { crisis: false }, outcome: { done: false } })).toBeNull();
    expect(
      acceptModel("mindTurn", request, {
        safety: { crisis: false },
        outcome: { done: true, checkIn: { summary: "A short night.", themes: [] } },
      }),
    ).toEqual({
      safety: { crisis: false },
      outcome: { done: true, checkIn: { summary: "A short night." } },
    });
  });

  it("parses a stringified prepare list instead of dropping it", () => {
    const request: TaskRequestOf<"visitPrepare"> = { language: "en", history, itemIds: ["i1", "i2", "i3", "i4"] };
    const items = acceptModel("visitPrepare", request, {
      items: JSON.stringify([
        { id: "i1", kind: "say_first", text: "Say the swelling first." },
        { id: "i2", kind: "since_last_visit", text: "It started Sunday." },
        { id: "i3", kind: "current_medicine", text: "Cetirizine at night." },
        { id: "i4", kind: "question", text: "Ask if it should continue." },
      ]),
    });
    expect(items?.items.map((item) => item.kind)).toEqual([
      "say_first",
      "since_last_visit",
      "current_medicine",
      "question",
    ]);
  });

  it("keeps empty prepare, pattern, and medicine lists empty", () => {
    const prepare: TaskRequestOf<"visitPrepare"> = { language: "en", history, itemIds: ["i1"] };
    expect(acceptModel("visitPrepare", prepare, { items: [] })).toEqual({ items: [] });
    expect(acceptModel("visitPrepare", prepare, { items: [{ id: "other", kind: "question", text: "Ask." }] })).toEqual({
      items: [],
    });
    const patterns: TaskRequestOf<"mindPatterns"> = {
      language: "en",
      checkIns: [{ id: "c1", at: "2026-11-22", summary: "Slept four hours" }],
    };
    expect(acceptModel("mindPatterns", patterns, { observations: [] })).toEqual({ observations: [] });
    expect(
      acceptModel("mindPatterns", patterns, { observations: [{ text: "A pattern.", checkInIds: ["missing"] }] }),
    ).toEqual({ observations: [] });
    const meds: TaskRequestOf<"medicineNormalise"> = { language: "en", phrase: "the round night tablet" };
    expect(acceptModel("medicineNormalise", meds, { candidates: [] })).toEqual({ candidates: [] });
    expect(
      acceptModel("medicineNormalise", meds, { candidates: [{ generics: ["cetirizine"], confidence: 0.4 }] }),
    ).toEqual({ candidates: [{ generics: ["cetirizine"], confidence: 0.4, source: "ai" }] });
  });

  it("keeps empty speech lists empty and rejects invalid safety replies", () => {
    const liveReq: TaskRequestOf<"liveStt"> = { language: "en", format: "wav", audioBase64: "UklGRg==", hints: [] };
    expect(acceptModel("liveStt", liveReq, { speech: false, text: "hello" })).toEqual({ text: "" });
    expect(acceptModel("liveStt", liveReq, { text: "" })).toEqual({ text: "" });
    expect(acceptModel("liveStt", liveReq, {})).toBeNull();

    const fullReq: TaskRequestOf<"fullStt"> = { language: "en", format: "mp3", audioBase64: "SUQz", hints: [] };
    expect(acceptModel("fullStt", fullReq, { speech: false, segments: [{ speaker: "patient", text: "hallucinated" }] })).toEqual({
      segments: [],
    });
    expect(acceptModel("fullStt", fullReq, { segments: [] })).toEqual({ segments: [] });
    expect(acceptModel("fullStt", fullReq, {})).toBeNull();

    const safetyReq: TaskRequestOf<"safetyScreen"> = { text: "hello" };
    expect(acceptModel("safetyScreen", safetyReq, { crisis: false })).toEqual({ crisis: false });
    expect(acceptModel("safetyScreen", safetyReq, {})).toBeNull();
  });

  it("unwraps tool-style arguments payloads and deduplicates therapy item ids across sections", () => {
    const therapyReq: TaskRequestOf<"therapyPrepare"> = { language: "en", history, itemIds: ["p1", "p2"] };
    expect(
      acceptModel("therapyPrepare", therapyReq, {
        arguments: JSON.stringify({
          bringUp: [{ id: "p1", text: "Ask your therapist about sleep." }],
          sinceLastSession: [
            { id: "p1", text: "Duplicate id should be dropped." },
            { id: "p2", text: "Office deadline stress." },
          ],
          tried: [],
        }),
      }),
    ).toEqual({
      bringUp: [{ id: "p1", text: "Ask your therapist about sleep." }],
      sinceLastSession: [{ id: "p2", text: "Office deadline stress." }],
      tried: [],
    });
  });

  it("keeps ordinary speech containing unusable or chess club in liveStt, fullStt, and mindTurn", () => {
    const liveReq: TaskRequestOf<"liveStt"> = { language: "en", format: "wav", audioBase64: "UklGRg==", hints: [] };
    expect(acceptModel("liveStt", liveReq, { speech: true, text: "My phone was unusable." })).toEqual({
      text: "My phone was unusable.",
    });
    const fullReq: TaskRequestOf<"fullStt"> = { language: "en", format: "mp3", audioBase64: "SUQz", hints: [] };
    expect(
      acceptModel("fullStt", fullReq, {
        speech: true,
        segments: [{ speaker: "patient", text: "My phone was unusable after updating." }],
      }),
    ).toEqual({
      segments: [{ speaker: "patient", text: "My phone was unusable after updating." }],
    });
    const mindReq: TaskRequestOf<"mindTurn"> = {
      language: "en",
      turns: [{ role: "user", text: "I went to chess club and drank blue moon tea." }],
    };
    expect(
      acceptModel("mindTurn", mindReq, {
        safety: { crisis: false },
        outcome: { done: true, checkIn: { summary: "You went to chess club and had blue moon tea." } },
      }),
    ).toEqual({
      safety: { crisis: false },
      outcome: { done: true, checkIn: { summary: "You went to chess club and had blue moon tea." } },
    });
  });
});
