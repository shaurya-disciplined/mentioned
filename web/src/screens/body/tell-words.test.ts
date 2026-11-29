import { describe, expect, it } from "vitest";
import { combineOnce, viewWords, type TellSession } from "./tell-session";

function words(patch: Partial<Pick<TellSession, "draft" | "spoken" | "lead" | "hold">>) {
  return viewWords({ draft: "", spoken: "", lead: null, hold: "", ...patch }, patch.spoken ?? "");
}

describe("tell words", () => {
  it("joins typed and spoken once, in the order they arrived", () => {
    expect(combineOnce("Typed first.", "Spoken line.", "typed")).toBe("Typed first.\nSpoken line.");
    expect(combineOnce("Typed after", "Spoken line.", "spoken")).toBe("Spoken line.\nTyped after");
    expect(combineOnce("Typed first.", "", "typed")).toBe("Typed first.");
  });

  it("replaces a growing transcript instead of appending each chunk", () => {
    const typed = { draft: "Typed first.", spoken: "", lead: "typed" as const, hold: "" };
    expect(viewWords(typed, "Pan D line")).toBe("Typed first.\nPan D line");
    expect(viewWords(typed, "Pan D line and more")).toBe("Typed first.\nPan D line and more");
    expect(viewWords(typed, "Pan D line and more. End.")).toBe("Typed first.\nPan D line and more. End.");
    expect(viewWords(typed, "Pan D line and more. End.").match(/Pan D line/g)).toHaveLength(1);
  });

  it("uses a retry transcript once, with a filled gap in spoken order", () => {
    expect(words({ spoken: "Start. End.", lead: "spoken" })).toBe("Start. End.");
    const filled = words({ spoken: "Start. Middle. End.", lead: "spoken" });
    expect(filled).toBe("Start. Middle. End.");
    expect(filled.match(/Start\./g)).toHaveLength(1);
    expect(filled.match(/Middle\./g)).toHaveLength(1);
    expect(filled.match(/End\./g)).toHaveLength(1);
  });

  it("keeps an edit and only the new tail when the transcript grows", () => {
    const edited = {
      draft: "Edit Typed first.\nAlpha",
      spoken: "Alpha",
      lead: "typed" as const,
      hold: "Alpha",
    };
    expect(viewWords(edited, "Alpha")).toBe("Edit Typed first.\nAlpha");
    expect(viewWords(edited, "Alpha Beta")).toBe("Edit Typed first.\nAlpha\nBeta");
    expect(viewWords(edited, "Alpha Beta").match(/Alpha/g)).toHaveLength(1);
  });
});
