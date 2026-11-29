import { describe, expect, it } from "vitest";
import type { TaskRequestOf } from "@mentioned/core/contract";
import { acceptModel, quoteIsQuestion, sentenceIsQuestion, visitPrepareShortfallNote } from "./accept";
import { recentVisitFacts, taskNote, visitPrepareUserInstruction } from "./prompts";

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

  it("drops a quote that is itself a question and keeps the instruction in the next sentence", () => {
    const request: TaskRequestOf<"visitAfter"> = {
      language: "en",
      transcript: {
        segments: [
          { speaker: "doctor", text: "Are you still taking Cetirizine every morning?" },
          { speaker: "doctor", text: "Take Cetirizine one tablet at night." },
        ],
      },
    };
    expect(
      acceptModel("visitAfter", request, {
        heardPrescriptions: [
          {
            name: "Cetirizine",
            quote: "Are you still taking Cetirizine every morning?",
            timingAsSaid: "every morning",
          },
          {
            name: "Cetirizine",
            quote: "Take Cetirizine one tablet at night.",
            doseAsSaid: "one tablet",
            timingAsSaid: "at night",
          },
        ],
        heardInstructions: [{ text: "Was that every morning?", quote: "Are you still taking Cetirizine every morning?" }],
        followUp: { whenAsSaid: "every morning", quote: "Are you still taking Cetirizine every morning?" },
      }),
    ).toEqual({
      heardPrescriptions: [
        {
          name: "Cetirizine",
          quote: "Take Cetirizine one tablet at night.",
          doseAsSaid: "one tablet",
          timingAsSaid: "at night",
        },
      ],
      heardInstructions: [],
    });
  });

  it("drops Hindi and Hinglish question quotes, including a full stop, and keeps a later instruction", () => {
    const hindiQuestion = "क्या आप अभी भी तेलमा हर सुबह ले रहे हैं?";
    const hindiDanda = "क्या आप अभी भी तेलमा हर सुबह ले रहे हैं।";
    const hinglishQuestion = "Aap abhi bhi Telma har subah le rahe ho?";
    const hinglishStop = "Kya aap abhi bhi Telma le rahe ho.";
    const instruction = "थायरोनॉर्म पचास हर सुबह जारी रखिए।";
    const request: TaskRequestOf<"visitAfter"> = {
      language: "hi",
      transcript: {
        segments: [
          { speaker: "doctor", text: hindiQuestion },
          { speaker: "doctor", text: hindiDanda },
          { speaker: "doctor", text: hinglishQuestion },
          { speaker: "doctor", text: hinglishStop },
          { speaker: "doctor", text: instruction },
        ],
      },
    };
    expect(quoteIsQuestion(hindiQuestion)).toBe(true);
    expect(quoteIsQuestion(hindiDanda)).toBe(true);
    expect(quoteIsQuestion(hinglishQuestion)).toBe(true);
    expect(quoteIsQuestion(hinglishStop)).toBe(true);
    expect(quoteIsQuestion(instruction)).toBe(false);
    expect(quoteIsQuestion(`${hindiQuestion} ${instruction}`)).toBe(false);
    expect(
      acceptModel("visitAfter", request, {
        heardPrescriptions: [
          { name: "तेलमा", quote: hindiQuestion },
          { name: "तेलमा", quote: hindiDanda },
          { name: "Telma", quote: hinglishQuestion },
          { name: "Telma", quote: hinglishStop },
          { name: "थायरोनॉर्म", quote: instruction },
        ],
        heardInstructions: [],
      }),
    ).toEqual({
      heardPrescriptions: [{ name: "थायरोनॉर्म", quote: instruction }],
      heardInstructions: [],
    });
  });

  it("tells visit-after to ignore questions, recap, and history without naming one visit", () => {
    const note = taskNote("visitAfter");
    expect(note).toContain("Leave out a question");
    expect(note).toContain("recap");
    expect(note).toContain("history");
    expect(note.toLowerCase()).not.toContain("thyronorm");
    expect(note.toLowerCase()).not.toContain("telma");
    expect(note).not.toContain("Are you still taking");
  });

  it("tells visit-prepare to card every recent symptom, report, and current medicine, then a question if an id is free", () => {
    const note = taskNote("visitPrepare");
    expect(note).toContain("one card for every symptom logged since the last visit");
    expect(note).toContain("one card for every report logged since the last visit");
    expect(note).toContain("kind is report");
    expect(note).toContain("one card for every current medicine");
    expect(note).toContain("Each card states one fact");
    expect(note).toContain("at least one question if an id is still free");
    expect(note.toLowerCase()).not.toContain("tsh");
    const user = visitPrepareUserInstruction(["i1", "i2"]);
    expect(user).toContain("one card for every symptom logged since the last visit");
    expect(user).toContain("one card for every report logged since the last visit");
    expect(user).toContain("one card for every current medicine");
    expect(user).toContain("one fact on each card");
    expect(user).toContain("at least one question if an id is still free");
    expect(user).toContain("i1, i2");
    expect(user).toContain("Do not invent a card");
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

  it("rejects a normal question that names a helpline and keeps the model's words when crisis is true", () => {
    const leaked = "Agar yeh bahut zyada ho to screen par di gayi emergency 112 ya Tele-MANAS 14416 par turant contact karein.";
    const request: TaskRequestOf<"tellTurn"> = {
      language: "hinglish",
      turns: [{ role: "user", text: "Pet mein dard hai subah se." }],
      knownMedicineNames: [],
    };
    expect(
      acceptModel("tellTurn", request, {
        safety: { crisis: false },
        outcome: { done: false, question: leaked },
      }),
    ).toBeNull();
    expect(
      acceptModel("tellTurn", request, {
        safety: { crisis: false },
        outcome: { done: false, question: "Kab se pet mein dard hai?" },
      }),
    ).toEqual({
      safety: { crisis: false },
      outcome: { done: false, question: "Kab se pet mein dard hai?" },
    });
    expect(
      acceptModel("tellTurn", request, {
        safety: { crisis: true },
        outcome: { done: false, question: leaked },
      }),
    ).toEqual({
      safety: { crisis: true },
      outcome: { done: false, question: leaked },
    });
    const mind: TaskRequestOf<"mindTurn"> = {
      language: "en",
      turns: [{ role: "user", text: "I feel low today." }],
    };
    expect(
      acceptModel("mindTurn", mind, {
        safety: { crisis: false },
        outcome: { done: false, question: "Please use the help on the screen." },
      }),
    ).toBeNull();
    expect(
      acceptModel("mindTurn", mind, {
        safety: { crisis: true },
        outcome: { done: false, question: "Please use the help on the screen." },
      }),
    ).toEqual({
      safety: { crisis: true },
      outcome: { done: false, question: "Please use the help on the screen." },
    });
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

  it("keeps empty prepare (when nothing is recent), pattern, and medicine lists empty, and rejects short recent briefs", () => {
    const emptyHistory = { ...history, entries: [] };
    const prepareEmpty: TaskRequestOf<"visitPrepare"> = { language: "en", history: emptyHistory, itemIds: ["i1"] };
    expect(acceptModel("visitPrepare", prepareEmpty, { items: [] })).toEqual({ items: [] });
    expect(acceptModel("visitPrepare", prepareEmpty, { items: [{ id: "other", kind: "question", text: "Ask." }] })).toEqual({
      items: [],
    });
    const prepareRecent: TaskRequestOf<"visitPrepare"> = { language: "en", history, itemIds: ["i1"] };
    expect(acceptModel("visitPrepare", prepareRecent, { items: [] })).toBeNull();
    expect(
      acceptModel("visitPrepare", prepareRecent, { items: [{ id: "i1", kind: "question", text: "Ask." }] }),
    ).toBeNull();
    expect(
      acceptModel("visitPrepare", prepareRecent, { items: [{ id: "i1", kind: "since_last_visit", text: "Knee swelling." }] }),
    ).toEqual({ items: [{ id: "i1", kind: "since_last_visit", text: "Knee swelling." }] });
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

  it("rejects fragment quotes from doctor questions across English, Hinglish, and Hindi full stops and patient-only quotes", () => {
    const request: TaskRequestOf<"visitAfter"> = {
      language: "en",
      transcript: {
        segments: [
          {
            speaker: "doctor",
            text: "Are you still taking Telma forty and Thyronorm fifty every morning? For the neck I am writing Voveran SR 100 once a day for five days.",
          },
          {
            speaker: "patient",
            text: "Yes, I take Thyronorm 50 on an empty stomach and Combiflam at night.",
          },
          {
            speaker: "doctor",
            text: "Are you still taking Telma 40 every morning. When you wake up, take Thyronorm 50. Repeat TSH after six weeks. Come back after two weeks.",
          },
          {
            speaker: "doctor",
            text: "Kya aap abhi bhi Telma le rahe ho. Aap abhi bhi Dolo le rahe hain. Subah khali pet Pan D lena hai. Combiflam band kar dijiye. Do hafte baad aaiye.",
          },
          {
            speaker: "doctor",
            text: "क्या आप अभी भी तेलमा ले रहे हैं। आप अभी भी डोलो ले रहे हैं क्या। पैरासिटामोल पाँच सौ सुबह शाम लें।",
          },
        ],
      },
    };

    expect(sentenceIsQuestion("Are you still taking Telma 40 every morning.")).toBe(true);
    expect(sentenceIsQuestion("Did you take Combiflam today.")).toBe(true);
    expect(sentenceIsQuestion("How long have you been taking Telma.")).toBe(true);
    expect(sentenceIsQuestion("Kya aap abhi bhi Telma le rahe ho.")).toBe(true);
    expect(sentenceIsQuestion("Aap abhi bhi Dolo le rahe hain.")).toBe(true);
    expect(sentenceIsQuestion("Telma 40 aur Thyronorm 50mcg time pe chal rahi hai.")).toBe(true);
    expect(sentenceIsQuestion("क्या आप अभी भी तेलमा ले रहे हैं।")).toBe(true);
    expect(sentenceIsQuestion("आप अभी भी डोलो ले रहे हैं क्या।")).toBe(true);

    // Real doctor instructions survive
    expect(sentenceIsQuestion("When you wake up, take Thyronorm 50.")).toBe(false);
    expect(sentenceIsQuestion("For the neck I am writing Voveran SR 100 once a day for five days.")).toBe(false);
    expect(sentenceIsQuestion("Repeat TSH after six weeks.")).toBe(false);
    expect(sentenceIsQuestion("Come back after two weeks.")).toBe(false);
    expect(sentenceIsQuestion("Subah khali pet Pan D lena hai.")).toBe(false);
    expect(sentenceIsQuestion("Combiflam band kar dijiye.")).toBe(false);
    expect(sentenceIsQuestion("पैरासिटामोल पाँच सौ सुबह शाम लें।")).toBe(false);

    const accepted = acceptModel("visitAfter", request, {
      heardPrescriptions: [
        // Fragment from the observed question bug -> MUST be dropped
        { name: "Thyronorm", doseAsSaid: "50", timingAsSaid: "every morning", quote: "Thyronorm fifty every morning" },
        // Question with full stop -> MUST be dropped
        { name: "Telma", doseAsSaid: "40", quote: "Telma 40 every morning." },
        // Spans question + instruction -> Telma only appears in the question sentence -> MUST be dropped
        { name: "Telma", quote: "Are you still taking Telma forty and Thyronorm fifty every morning? For the neck I am writing Voveran SR 100 once a day for five days." },
        // Hinglish question with full stop -> MUST be dropped
        { name: "Dolo", quote: "Dolo le rahe hain." },
        // Patient-only segment -> MUST be dropped
        { name: "Combiflam", quote: "I take Thyronorm 50 on an empty stomach and Combiflam at night." },
        // Same medicine asked earlier AND later instructed -> KEPT via the instruction sentence!
        { name: "Thyronorm", doseAsSaid: "50", quote: "When you wake up, take Thyronorm 50." },
        // Doctor instruction in same segment after question -> KEPT!
        { name: "Voveran SR", doseAsSaid: "100", timingAsSaid: "once a day", quote: "For the neck I am writing Voveran SR 100 once a day for five days." },
        // Hinglish instruction -> KEPT!
        { name: "Pan D", timingAsSaid: "Subah khali pet", quote: "Subah khali pet Pan D lena hai." },
        // Hindi instruction -> KEPT!
        { name: "पैरासिटामोल", quote: "पैरासिटामोल पाँच सौ सुबह शाम लें।" },
      ],
      heardInstructions: [
        { text: "Taking Telma 40?", quote: "Telma 40 every morning." },
        { text: "Patient recap", quote: "Combiflam at night." },
        { text: "Repeat TSH after six weeks.", quote: "Repeat TSH after six weeks." },
        { text: "Stop Combiflam.", quote: "Combiflam band kar dijiye." },
      ],
      followUp: { whenAsSaid: "every morning", quote: "Telma 40 every morning." },
    });

    expect(accepted?.heardPrescriptions.map((p) => p.name)).toEqual([
      "Thyronorm",
      "Voveran SR",
      "Pan D",
      "पैरासिटामोल",
    ]);
    expect(accepted?.heardInstructions.map((i) => i.text)).toEqual([
      "Repeat TSH after six weeks.",
      "Stop Combiflam.",
    ]);
    expect(accepted?.followUp).toBeUndefined();
  });

  it("handles split same-speaker doctor segments, ya nahi alternative questions, and conditional Any-fever instructions", () => {
    expect(sentenceIsQuestion("Thyronorm roz le rahe ho ya nahi.")).toBe(true);
    expect(sentenceIsQuestion("थायरोनॉर्म रोज़ ले रहे हो या नहीं।")).toBe(true);
    expect(sentenceIsQuestion("थायरोनॉर्म रोज़ ले रहे हैं या नहीं।")).toBe(true);
    expect(sentenceIsQuestion("Any fever, Dolo 650 twice a day.")).toBe(false);

    const request: TaskRequestOf<"visitAfter"> = {
      language: "en",
      transcript: {
        segments: [
          { speaker: "doctor", text: "Are you still taking Telma forty and" },
          { speaker: "doctor", text: "Thyronorm fifty every morning." },
          { speaker: "doctor", text: "Thyronorm roz le rahe ho ya nahi." },
          { speaker: "doctor", text: "थायरोनॉर्म रोज़ ले रहे हो या नहीं।" },
          { speaker: "doctor", text: "For the neck I am writing Voveran SR 100" },
          { speaker: "doctor", text: "once a day for five days." },
          { speaker: "doctor", text: "For the neck take Voveran" },
          { speaker: "doctor", text: "SR 100 once a day." },
          { speaker: "doctor", text: "Any fever, Dolo 650 twice a day." },
        ],
      },
    };

    const accepted = acceptModel("visitAfter", request, {
      heardPrescriptions: [
        { name: "Thyronorm", doseAsSaid: "50", timingAsSaid: "every morning", quote: "Thyronorm fifty every morning" },
        { name: "Thyronorm", quote: "Thyronorm roz le rahe ho ya nahi." },
        { name: "थायरोनॉर्म", quote: "थायरोनॉर्म रोज़ ले रहे हो या नहीं।" },
        {
          name: "Voveran SR",
          doseAsSaid: "100",
          timingAsSaid: "once a day",
          quote: "For the neck I am writing Voveran SR 100 once a day for five days.",
        },
        { name: "Dolo 650", doseAsSaid: "650", timingAsSaid: "twice a day", quote: "Any fever, Dolo 650 twice a day." },
      ],
      heardInstructions: [
        { text: "Take Voveran SR 100 once a day.", quote: "For the neck take Voveran SR 100 once a day." },
        { text: "Thyronorm check", quote: "Thyronorm fifty every morning" },
      ],
    });

    expect(accepted?.heardPrescriptions.map((p) => p.name)).toEqual(["Voveran SR", "Dolo 650"]);
    expect(accepted?.heardInstructions.map((i) => i.text)).toEqual(["Take Voveran SR 100 once a day."]);
  });

  it("computes recent symptoms and reports for visitPrepare, names them explicitly, and builds shortfall notes", () => {
    const multiHistory = {
      entries: [
        { id: "e-old", at: "2026-10-01T09:00:00.000Z", kind: "symptom" as const, title: "Old fatigue" },
        { id: "e-new", at: "2026-11-10T09:00:00.000Z", kind: "symptom" as const, title: "Neck stiffness" },
        { id: "r-new", at: "2026-11-12", kind: "report" as const, title: "Thyroid blood panel" },
      ],
      medicines: [{ id: "m1", name: "Telma 40" }],
      allergies: [],
      pastVisits: [{ id: "v1", at: "2026-10-15T09:00:00.000Z", title: "Earlier visit" }],
      checkIns: [],
    };
    const recent = recentVisitFacts(multiHistory);
    expect(recent.map((r) => r.id)).toEqual(["e-new", "r-new"]);
    const prompt = visitPrepareUserInstruction(["i1", "i2", "i3"], recent);
    expect(prompt).toContain("Neck stiffness");
    expect(prompt).toContain("Thyroid blood panel");
    expect(prompt).not.toContain("Old fatigue");

    const req: TaskRequestOf<"visitPrepare"> = { language: "en", history: multiHistory, itemIds: ["i1", "i2", "i3"] };
    const oneCard = { items: [{ id: "i1", kind: "since_last_visit", text: "Neck stiffness" }] };
    expect(acceptModel("visitPrepare", req, oneCard)).toBeNull();
    const shortfall = visitPrepareShortfallNote(req, oneCard);
    expect(shortfall).toContain("1");
    expect(shortfall).toContain("2");
    expect(shortfall).toContain("Thyroid blood panel");

    // Capped by available itemIds
    const cappedReq: TaskRequestOf<"visitPrepare"> = { language: "en", history: multiHistory, itemIds: ["i1"] };
    expect(acceptModel("visitPrepare", cappedReq, oneCard)?.items).toHaveLength(1);
  });
});
