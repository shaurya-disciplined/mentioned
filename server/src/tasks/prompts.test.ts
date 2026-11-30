import { describe, expect, it } from "vitest";
import { systemPrompt, taskNote } from "./prompts";

describe("tell and mind prompts", () => {
  it("keeps helplines out of ordinary tell and mind questions", () => {
    const tell = systemPrompt("tellTurn", "hinglish", taskNote("tellTurn"));
    expect(tell).not.toContain("14416");
    expect(tell).not.toContain("Tele-MANAS");
    expect(tell).not.toContain("112");
    expect(tell.toLowerCase()).toContain("never name a helpline");
    expect(tell.toLowerCase()).toContain("do not ask about self-harm");
    expect(tell.toLowerCase()).toContain("do not give emergency instructions");
    expect(tell).toContain("Hindi-English");
    expect(tell).toContain("Do not switch them into English");

    const mind = systemPrompt("mindTurn", "hi", taskNote("mindTurn"));
    expect(mind).not.toContain("14416");
    expect(mind).not.toContain("Tele-MANAS");
    expect(mind.toLowerCase()).toContain("help on the screen");
    expect(mind.toLowerCase()).toContain("do not ask about self-harm");
    expect(mind).toContain("Devanagari");
    expect(mind).toContain("Do not switch them into English");
  });

  it("tells live and full transcription that Hinglish is Roman letters", () => {
    for (const task of ["liveStt", "fullStt"] as const) {
      const prompt = systemPrompt(task, "hinglish", taskNote(task));
      expect(prompt).toContain("Hinglish is written entirely in Roman letters");
      expect(prompt).toContain("Do not write Hinglish in Devanagari");
      expect(prompt.toLowerCase()).not.toContain("transliterat");
    }
    const hindi = systemPrompt("liveStt", "hi", taskNote("liveStt"));
    expect(hindi).not.toContain("Hinglish is written entirely in Roman letters");
    const english = systemPrompt("fullStt", "en", taskNote("fullStt"));
    expect(english).not.toContain("Hinglish is written entirely in Roman letters");
  });

  it("tells therapyPrepare to write short gender-neutral topics or facts", () => {
    const prompt = systemPrompt("therapyPrepare", "hinglish", taskNote("therapyPrepare"));
    expect(prompt).toContain("15 words");
    expect(prompt.toLowerCase()).toContain("gender-neutral");
    expect(prompt).toContain("not a paragraph");
  });
  it("keeps the interviewer short, in the person's register, and out of loops", () => {
    const hinglish = systemPrompt("tellTurn", "hinglish", taskNote("tellTurn"));
    expect(hinglish).toContain("city Hinglish in Roman letters");
    expect(hinglish).toContain("no 'aap ka kasht'");
    expect(hinglish).toContain("Never ask it again");
    expect(hinglish).toContain("at most 4 questions");
    expect(hinglish).toContain("still closes that slot");
    expect(hinglish).toContain("medicines");
    expect(hinglish.toLowerCase()).toContain("never name a condition");
    expect(hinglish.toLowerCase()).toContain("never advise");
    const hindi = systemPrompt("mindTurn", "hi", taskNote("mindTurn"));
    expect(hindi).toContain("Devanagari");
    expect(hindi).toContain("Not formal or Sanskritised");
    expect(hindi).toContain("at most 4 questions");
    const english = systemPrompt("tellTurn", "en", taskNote("tellTurn"));
    expect(english).toContain("plain, friendly English");
    expect(systemPrompt("visitPrepare", "hinglish", taskNote("visitPrepare"))).not.toContain("city Hinglish");
  });
});
