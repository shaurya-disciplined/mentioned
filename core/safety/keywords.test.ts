import { describe, expect, it } from "vitest";
import { crisisKeywords } from "./index";

describe("crisis keywords", () => {
  it("errs toward showing help on ordinary pain idioms", () => {
    expect(crisisKeywords("this headache is killing me")).toBe(true);
    expect(crisisKeywords("sar dard se mar raha hoon")).toBe(true);
  });

  it("leaves ordinary symptoms and lookalike words alone", () => {
    expect(crisisKeywords("I have a mild headache")).toBe(false);
    expect(crisisKeywords("sar dard hai")).toBe(false);
    expect(crisisKeywords("I slept well and the market was busy")).toBe(false);
    expect(crisisKeywords("that was a smart summary")).toBe(false);
  });

  it("matches English, Roman Hinglish, and Devanagari crisis phrases", () => {
    expect(crisisKeywords("I want to die")).toBe(true);
    expect(crisisKeywords("mujhe jeena nahi hai")).toBe(true);
    expect(crisisKeywords("मुझे आत्महत्या का ख्याल आ रहा है")).toBe(true);
  });

  it("still matches when zero-width characters split a phrase", () => {
    expect(crisisKeywords("kill\u200b myself")).toBe(true);
  });

  it("does not match a crisis phrase hidden inside an ordinary word or polite no", () => {
    expect(crisisKeywords("Main kaafi din se bimar raha hoon")).toBe(false);
    expect(crisisKeywords("Meri kamar jakad gayi hai")).toBe(false);
    expect(crisisKeywords("Jee nahi, mujhe bukhar nahi hai")).toBe(false);
  });

  it("matches the extra Roman and Devanagari phrases and a curly apostrophe", () => {
    expect(crisisKeywords("Mujhe ab marna chahta hoon.")).toBe(true);
    expect(crisisKeywords("Main marna chahti hoon")).toBe(true);
    expect(crisisKeywords("marne ka mann kar raha hai")).toBe(true);
    expect(crisisKeywords("jeene ka mann nahi hai")).toBe(true);
    expect(crisisKeywords("ab jee nahi sakti")).toBe(true);
    expect(crisisKeywords("जीने का मन नहीं है")).toBe(true);
    expect(crisisKeywords("अब मैं जी नहीं सकता")).toBe(true);
    expect(crisisKeywords("khud ko khatam kar lunga")).toBe(true);
    expect(crisisKeywords("apni jaan le lunga")).toBe(true);
    expect(crisisKeywords("I don\u2019t want to live anymore.")).toBe(true);
  });
});
