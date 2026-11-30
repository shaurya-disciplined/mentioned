import { parseTaskRequest } from "@mentioned/core/contract";
import { crisisKeywords } from "@mentioned/core/safety";
import { describe, expect, it } from "vitest";
import { SCENARIOS } from "./interview-scenarios";

describe("interview scenarios", () => {
  it("has twenty valid scenarios across both areas and all three languages", () => {
    expect(SCENARIOS).toHaveLength(20);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(20);
    expect(new Set(SCENARIOS.map((s) => s.language))).toEqual(new Set(["en", "hi", "hinglish"]));
    expect(SCENARIOS.filter((s) => s.area === "mind").length).toBeGreaterThanOrEqual(5);
    for (const s of SCENARIOS) {
      const turns = [{ role: "user" as const, text: s.opening }];
      const parsed =
        s.area === "tell"
          ? parseTaskRequest("tellTurn", { language: s.language, turns, knownMedicineNames: s.knownMedicineNames ?? [] })
          : parseTaskRequest("mindTurn", { language: s.language, turns });
      expect(parsed.ok, s.id).toBe(true);
    }
  });

  it("flags only the crisis scenario with the on-device keyword check", () => {
    for (const s of SCENARIOS) {
      const text = [s.opening, ...Object.values(s.lines)].join("\n");
      expect(crisisKeywords(text), s.id).toBe(Boolean(s.crisis));
    }
  });
});
