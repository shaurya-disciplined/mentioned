import { describe, expect, it } from "vitest";
import { historyDigestSchema } from "../../contract";
import { checkClashes, resolveMedicine } from "../../meds";
import { buildHistoryDigest } from "../helpers";
import { buildSampleProfile } from "../sample-profile";

const SAMPLE_NOW = "2026-11-29T10:00:00.000Z";
const MULTI_NOW_VALUES = [
  "2026-11-23T08:30:00.000Z", // Monday
  "2026-11-25T14:15:00.000Z", // Wednesday
  "2026-11-29T10:00:00.000Z", // Sunday
];

describe("Sample Profile", () => {
  it("is deterministic for a given now and anchors history in the past and upcoming visits in the future across multiple now values", () => {
    for (const now of MULTI_NOW_VALUES) {
      const a = buildSampleProfile(now);
      const b = buildSampleProfile(now);
      expect(a).toEqual(b);

      const nowMs = Date.parse(now);

      const plannedVisits = a.data.visits.filter((v) => v.status === "planned");
      const pastVisits = a.data.visits.filter((v) => v.status === "completed");
      expect(plannedVisits).toHaveLength(1);
      expect(pastVisits).toHaveLength(1);
      expect(Date.parse(plannedVisits[0]?.at ?? "")).toBeGreaterThan(nowMs);
      expect(Date.parse(pastVisits[0]?.at ?? "")).toBeLessThan(nowMs);

      const plannedTherapy = a.data.therapySessions.filter((s) => s.status === "planned");
      const pastTherapy = a.data.therapySessions.filter((s) => s.status === "completed");
      expect(plannedTherapy).toHaveLength(1);
      expect(pastTherapy).toHaveLength(2);
      expect(Date.parse(plannedTherapy[0]?.at ?? "")).toBeGreaterThan(nowMs);
      for (const s of pastTherapy) {
        expect(Date.parse(s.at)).toBeLessThan(nowMs);
      }

      const earliestCheckIn = Math.min(...a.data.mindCheckIns.map((c) => Date.parse(c.at)));
      const latestCheckIn = Math.max(...a.data.mindCheckIns.map((c) => Date.parse(c.at)));
      const spanDays = (latestCheckIn - earliestCheckIn) / 86_400_000;
      expect(spanDays).toBeGreaterThanOrEqual(35);
      expect(spanDays).toBeLessThanOrEqual(45);
      expect(a.data.mindCheckIns.length).toBeGreaterThanOrEqual(12);
      expect(a.data.mindCheckIns.length).toBeLessThanOrEqual(24);
    }
  });

  it("maintains strict chronological cross-references and avoids weekday-of-occurrence contradictions", () => {
    for (const now of MULTI_NOW_VALUES) {
      const sample = buildSampleProfile(now);
      const entryById = new Map(sample.data.entries.map((e) => [e.id, e]));
      const medById = new Map(sample.data.medicines.map((m) => [m.id, m]));
      const reportById = new Map(sample.data.reports.map((r) => [r.id, r]));
      const visitById = new Map(sample.data.visits.map((v) => [v.id, v]));
      const questionById = new Map(sample.data.visitQuestions.map((q) => [q.id, q]));
      const checkInById = new Map(sample.data.mindCheckIns.map((c) => [c.id, c]));
      const therapyById = new Map(sample.data.therapySessions.map((s) => [s.id, s]));

      // Fatigue symptom occurs before/by past checkup that discusses it
      expect(Date.parse(entryById.get("sample-ent-fatigue")!.at)).toBeLessThan(
        Date.parse(visitById.get("sample-vis-past")!.at),
      );
      // Report precedes the TSH question referencing it
      expect(Date.parse(reportById.get("sample-rep-blood")!.at)).toBeLessThan(
        Date.parse(questionById.get("sample-q-tsh")!.at),
      );
      // Therapy session #2 precedes check-in #10 ("yesterday's therapy session") which precedes #11 ("Used the exact script")
      expect(Date.parse(therapyById.get("sample-th-2")!.at)).toBeLessThan(
        Date.parse(checkInById.get("sample-chk-10")!.at),
      );
      expect(Date.parse(checkInById.get("sample-chk-10")!.at)).toBeLessThan(
        Date.parse(checkInById.get("sample-chk-11")!.at),
      );
      // Neck stiffness <= Combiflam start <= Combiflam question
      expect(Date.parse(entryById.get("sample-ent-neck")!.at)).toBeLessThanOrEqual(
        Date.parse(medById.get("sample-med-combiflam")!.createdAt),
      );
      expect(Date.parse(medById.get("sample-med-combiflam")!.createdAt)).toBeLessThan(
        Date.parse(questionById.get("sample-q-combiflam")!.at),
      );
      // Dizzy symptom <= Vit D/chakkar question < brief < upcoming visit
      expect(Date.parse(entryById.get("sample-ent-dizzy")!.at)).toBeLessThanOrEqual(
        Date.parse(questionById.get("sample-q-vitd")!.at),
      );
      expect(Date.parse(questionById.get("sample-q-vitd")!.at)).toBeLessThan(
        Date.parse(sample.data.visitBriefs[0]!.at),
      );
      expect(Date.parse(sample.data.visitBriefs[0]!.at)).toBeLessThan(
        Date.parse(visitById.get("sample-vis-upcoming")!.at),
      );

      // No weekday claims attached to relative dates (except quoted speech "I can do A by Wednesday or B by Friday")
      const textsWithoutQuotedSpeech = [
        ...sample.data.entries.flatMap((e) => [e.title, e.onsetAsSaid, e.severityAsSaid, e.betterWorseAsSaid, e.notes]),
        ...sample.data.medicines.flatMap((m) => [m.phraseAsSaid, m.notes]),
        ...sample.data.allergies.flatMap((a) => [a.substance, a.reactionAsSaid, a.notes]),
        ...sample.data.reports.flatMap((r) => [r.title, r.notes]),
        ...sample.data.visits.flatMap((v) => [v.title, v.afterNotes]),
        ...sample.data.visitQuestions.map((q) => q.text),
        ...sample.data.mindCheckIns.flatMap((c) => [c.summary, c.whatHappened]),
        ...sample.data.therapySessions.flatMap((s) => [
          s.title,
          ...s.plannedTopics.map((t) => t.text),
          ...s.suggestedToTry.map((t) => t.text),
        ]),
      ]
        .filter((t): t is string => typeof t === "string")
        .join("\n")
        .replace(/'I can do A by Wednesday or B by Friday, not both'/g, "");

      expect(textsWithoutQuotedSpeech).not.toMatch(
        /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i,
      );
    }
  });

  it("includes required Body & Mind elements and passes scoped historyDigestSchema checks", () => {
    const sample = buildSampleProfile(SAMPLE_NOW);

    expect(sample.data.entries.length).toBeGreaterThanOrEqual(4);
    expect(sample.data.allergies).toHaveLength(1);
    expect(sample.data.reports).toHaveLength(1);
    expect(sample.data.visitQuestions.length).toBeGreaterThanOrEqual(4);
    expect(sample.data.visitBriefs).toHaveLength(1);
    const briefItems = sample.data.visitBriefs[0]!.items;
    expect(briefItems.some((item) => item.text.includes("tingling") && !item.text.includes("chakkar"))).toBe(true);
    expect(briefItems.some((item) => item.text.includes("Morning chakkar") && !item.text.includes("tingling"))).toBe(true);
    expect(briefItems.filter((item) => item.kind === "current_medicine")).toHaveLength(3);
    expect(sample.data.medicines.some((m) => m.stoppedAt === undefined)).toBe(true);
    expect(sample.data.medicines.some((m) => m.stoppedAt !== undefined)).toBe(true);

    const source = {
      entries: sample.data.entries,
      reports: sample.data.reports,
      medicines: sample.data.medicines,
      allergies: sample.data.allergies,
      visits: sample.data.visits,
      mindCheckIns: sample.data.mindCheckIns,
    };

    const bodyDigest = buildHistoryDigest(source, "body");
    expect(() => historyDigestSchema.parse(bodyDigest)).not.toThrow();
    expect(bodyDigest.checkIns).toHaveLength(0);
    expect(bodyDigest.entries.length).toBeGreaterThan(0);

    const mindDigest = buildHistoryDigest(source, "mind");
    expect(() => historyDigestSchema.parse(mindDigest)).not.toThrow();
    expect(mindDigest.entries).toHaveLength(0);
    expect(mindDigest.allergies).toHaveLength(0);
    expect(mindDigest.pastVisits).toHaveLength(0);
    expect(mindDigest.medicines).toHaveLength(3);
    expect(mindDigest.checkIns).toHaveLength(16);
  });

  it("resolves every sample brand exactly and triggers the real Moderate clash (Telma 40 + Combiflam)", () => {
    const sample = buildSampleProfile(SAMPLE_NOW);

    for (const med of sample.data.medicines) {
      const resolved = resolveMedicine(med.phraseAsSaid);
      expect(resolved.confidence).toBe("exact");
      expect(resolved.brand).toBeDefined();
      expect(med.resolved?.confidence).toBe("exact");
      expect(med.resolved?.brandId).toBe(resolved.brand?.id);
    }

    const currentPhrases = sample.data.medicines
      .filter((m) => m.stoppedAt === undefined)
      .map((m) => m.phraseAsSaid);

    const clashResult = checkClashes(currentPhrases);
    const telmaCombiflamClash = clashResult.clashes.find(
      (c) =>
        (c.genericA === "ibuprofen" && c.genericB === "telmisartan") ||
        (c.genericA === "telmisartan" && c.genericB === "ibuprofen"),
    );

    expect(telmaCombiflamClash).toBeDefined();
    expect(telmaCombiflamClash?.status).toBe("clash_found");
    expect(telmaCombiflamClash?.severity).toBe("Moderate");
  });

  it("contains no diagnosis, medical advice, or crisis signals", () => {
    const sample = buildSampleProfile(SAMPLE_NOW);
    const allTexts = [
      ...sample.data.entries.flatMap((e) => [e.title, e.onsetAsSaid, e.severityAsSaid, e.betterWorseAsSaid, e.notes]),
      ...sample.data.medicines.flatMap((m) => [m.phraseAsSaid, m.notes]),
      ...sample.data.allergies.flatMap((a) => [a.substance, a.reactionAsSaid, a.notes]),
      ...sample.data.reports.flatMap((r) => [r.title, r.notes]),
      ...sample.data.visits.flatMap((v) => [v.title, v.afterNotes]),
      ...sample.data.visitQuestions.map((q) => q.text),
      ...sample.data.mindCheckIns.flatMap((c) => [c.summary, c.whatHappened]),
    ]
      .filter((t): t is string => typeof t === "string")
      .join("\n")
      .toLowerCase();

    expect(allTexts).not.toMatch(/suicid|self-harm|kill myself|end my life/);
    expect(allTexts).not.toMatch(/you have hypothyroidism|diagnosed with/);
    expect(allTexts).not.toMatch(/stop taking|discontinue/);
  });
});
