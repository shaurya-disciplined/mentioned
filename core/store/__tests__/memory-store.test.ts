import { describe, expect, it } from "vitest";
import { historyDigestSchema, TITLE_MAX_CHARS } from "../../contract";
import { defineStoreContractSuite } from "../contract-suite";
import { buildHistoryDigest } from "../helpers";
import { createMemoryStore } from "../memory-store";

defineStoreContractSuite("MemoryStore", () => createMemoryStore());

describe("buildHistoryDigest edge cases", () => {
  it("strips NUL characters, avoids splitting UTF-16 surrogate pairs, and enforces scope separation", () => {
    const source = {
      entries: [
        {
          id: "ent-nul",
          at: "2026-11-29T10:00:00.000Z",
          kind: "symptom" as const,
          title: `${"X".repeat(TITLE_MAX_CHARS - 2)}🩺\u0000extra`,
          notes: "Note with\u0000nul",
          createdAt: "2026-11-29T10:00:00.000Z",
          updatedAt: "2026-11-29T10:00:00.000Z",
        },
      ],
      reports: [],
      medicines: [],
      allergies: [],
      visits: [],
      mindCheckIns: [
        {
          id: "chk-1",
          at: "2026-11-29T10:00:00.000Z",
          summary: "Mind note",
          themes: ["sleep"],
          createdAt: "2026-11-29T10:00:00.000Z",
          updatedAt: "2026-11-29T10:00:00.000Z",
        },
      ],
    };

    const bodyDigest = buildHistoryDigest(source, "body");
    expect(() => historyDigestSchema.parse(bodyDigest)).not.toThrow();
    expect(bodyDigest.entries[0]?.title).not.toContain("\u0000");
    expect(bodyDigest.entries[0]?.notes).toBe("Note withnul");
    expect(bodyDigest.checkIns).toHaveLength(0);

    const mindDigest = buildHistoryDigest(source, "mind");
    expect(() => historyDigestSchema.parse(mindDigest)).not.toThrow();
    expect(mindDigest.entries).toHaveLength(0);
    expect(mindDigest.checkIns).toHaveLength(1);
  });
});
