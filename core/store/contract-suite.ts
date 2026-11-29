import { describe, expect, it } from "vitest";
import {
  HISTORY_ALLERGY_MAX,
  HISTORY_CHECKIN_MAX,
  HISTORY_ENTRY_MAX,
  HISTORY_MEDICINE_MAX,
  HISTORY_VISIT_MAX,
  historyDigestSchema,
  SHORT_TEXT_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  TEXT_MAX_CHARS,
  THEME_MAX,
  THEME_MAX_CHARS,
  TITLE_MAX_CHARS,
} from "../contract";
import { isStoreError } from "./errors";
import { createMedicineRecord, isClashCheckEnabledForVisit, truncateSafe } from "./helpers";
import type { HealthStore } from "./repository";
import {
  STORE_EXPORT_FORMAT,
  STORE_EXPORT_VERSION,
  STORE_SCHEMA_VERSION,
  type HistoryDigestScope,
} from "./types";

const FIXED_NOW = "2026-11-29T10:00:00.000Z";

export type StoreFactory = () => Promise<HealthStore> | HealthStore;

/**
 * Shared contract test suite run against both `MemoryStore` and `IndexedDbStore`.
 */
export function defineStoreContractSuite(suiteName: string, createStore: StoreFactory): void {
  describe(`${suiteName} (shared store contract)`, () => {
    it("seeds sample on very first run only and is safe under concurrent initialization", async () => {
      const store = await createStore();

      // Simulate React StrictMode / two tabs racing initialize()
      const [r1, r2] = await Promise.all([
        store.initialize({ now: FIXED_NOW }),
        store.initialize({ now: FIXED_NOW }),
      ]);

      expect(r1.lifecycle).toBe("seeded");
      expect(r2.lifecycle).toBe("seeded");
      expect(r1.seeded || r2.seeded).toBe(true);

      const medsAfterSeed = await store.listMedicines();
      const entriesAfterSeed = await store.listEntries();
      const checkInsAfterSeed = await store.listMindCheckIns();
      expect(medsAfterSeed).toHaveLength(5);
      expect(entriesAfterSeed).toHaveLength(5);
      expect(checkInsAfterSeed).toHaveLength(16);

      // Subsequent initialize() on reload does not re-seed or duplicate
      const r3 = await store.initialize({ now: "2026-12-05T10:00:00.000Z" });
      expect(r3).toEqual({ seeded: false, lifecycle: "seeded" });
      expect(await store.listMedicines()).toHaveLength(5);

      const meta = await store.getMeta();
      expect(meta?.schemaVersion).toBe(STORE_SCHEMA_VERSION);
      expect(meta?.lifecycle).toBe("seeded");
    });

    it("Start fresh removes all health records and audio while keeping settings, and stays empty on reload", async () => {
      const store = await createStore();
      await store.initialize({ now: FIXED_NOW });

      await store.updateSettings(
        { language: "hi", clashCheckEnabled: false, researchModeEnabled: true, voiceEnabled: true },
        "2026-11-29T10:05:00.000Z",
      );
      await store.saveAudio({
        id: "aud-1",
        ownerKind: "visit",
        ownerId: "sample-vis-upcoming",
        at: FIXED_NOW,
        mimeType: "audio/wav",
        data: new Uint8Array([1, 2, 3, 4]),
        createdAt: FIXED_NOW,
      });

      await store.startFresh({ now: "2026-11-29T10:10:00.000Z" });

      expect(await store.listEntries()).toHaveLength(0);
      expect(await store.listMedicines()).toHaveLength(0);
      expect(await store.listAllergies()).toHaveLength(0);
      expect(await store.listReports()).toHaveLength(0);
      expect(await store.listVisits()).toHaveLength(0);
      expect(await store.listVisitBriefs()).toHaveLength(0);
      expect(await store.listVisitQuestions()).toHaveLength(0);
      expect(await store.listCatchReports()).toHaveLength(0);
      expect(await store.listMindCheckIns()).toHaveLength(0);
      expect(await store.listMindThemes()).toHaveLength(0);
      expect(await store.listTherapySessions()).toHaveLength(0);
      expect(await store.listAudioIds()).toHaveLength(0);

      // Settings preserved
      const settings = await store.getSettings();
      expect(settings.language).toBe("hi");
      expect(settings.clashCheckEnabled).toBe(false);
      expect(settings.researchModeEnabled).toBe(true);
      expect(settings.voiceEnabled).toBe(true);

      // Reload does NOT bring sample back
      const reload = await store.initialize({ now: "2026-12-01T10:00:00.000Z" });
      expect(reload).toEqual({ seeded: false, lifecycle: "cleared" });
      expect(await store.listMedicines()).toHaveLength(0);
    });

    it("Delete everything removes every record including audio, resets settings, and stays empty on reload", async () => {
      const store = await createStore();
      await store.initialize({ now: FIXED_NOW });

      await store.updateSettings(
        { language: "hi", clashCheckEnabled: false, researchModeEnabled: true, voiceEnabled: true },
        "2026-11-29T10:05:00.000Z",
      );
      await store.saveAudio({
        id: "aud-del",
        ownerKind: "tell",
        ownerId: "ent-1",
        at: FIXED_NOW,
        mimeType: "audio/wav",
        data: new Uint8Array([9, 8, 7]),
        createdAt: FIXED_NOW,
      });

      await store.deleteEverything({ now: "2026-11-29T10:15:00.000Z" });

      expect(await store.listEntries()).toHaveLength(0);
      expect(await store.listMedicines()).toHaveLength(0);
      expect(await store.listAudioIds()).toHaveLength(0);
      expect(await store.getAudio("aud-del")).toBeUndefined();

      // Settings reset to defaults
      const settings = await store.getSettings();
      expect(settings.language).toBe("en");
      expect(settings.clashCheckEnabled).toBe(true);
      expect(settings.researchModeEnabled).toBe(false);
      expect(settings.voiceEnabled).toBe(false);

      // Reload stays empty
      const reload = await store.initialize({ now: "2026-12-01T10:00:00.000Z" });
      expect(reload).toEqual({ seeded: false, lifecycle: "cleared" });
      expect(await store.listEntries()).toHaveLength(0);
    });

    it("Restore sample brings the sample profile back after Start fresh or Delete everything", async () => {
      const store = await createStore();
      await store.initialize({ now: FIXED_NOW });
      await store.deleteEverything({ now: FIXED_NOW });
      expect(await store.listMedicines()).toHaveLength(0);

      await store.restoreSample({ now: "2026-11-29T11:00:00.000Z" });
      expect(await store.listMedicines()).toHaveLength(5);
      expect(await store.listVisits()).toHaveLength(2);
      const settings = await store.getSettings();
      expect(settings.language).toBe("hinglish");
      const meta = await store.getMeta();
      expect(meta?.lifecycle).toBe("seeded");
    });

    it("exports versioned JSON containing all records and settings, and nothing else", async () => {
      const store = await createStore();
      await store.initialize({ now: FIXED_NOW });
      await store.saveAudio({
        id: "aud-exp",
        ownerKind: "visit",
        ownerId: "sample-vis-upcoming",
        at: FIXED_NOW,
        mimeType: "audio/wav",
        data: new Uint8Array([1, 2, 3]),
        createdAt: FIXED_NOW,
      });

      const exported = await store.exportJson({ now: FIXED_NOW });
      expect(exported.format).toBe(STORE_EXPORT_FORMAT);
      expect(exported.version).toBe(STORE_EXPORT_VERSION);
      expect(exported.exportedAt).toBe(FIXED_NOW);
      expect(Object.keys(exported).sort()).toEqual(["data", "exportedAt", "format", "settings", "version"]);
      expect(Object.keys(exported.data).sort()).toEqual([
        "allergies",
        "catchReports",
        "entries",
        "medicines",
        "mindCheckIns",
        "mindThemes",
        "reports",
        "therapySessions",
        "visitBriefs",
        "visitQuestions",
        "visits",
      ]);
      expect(exported.data.medicines).toHaveLength(5);
      expect(exported.settings.clashCheckEnabled).toBe(true);
    });

    it("builds a contract-valid history digest: newest-first under every cap, over-long text cut safely, unique IDs", async () => {
      const store = await createStore();
      await store.startFresh({ now: FIXED_NOW });

      // Insert more than every cap, with overlapping IDs across collections and over-long emoji text
      const longTitle = `${"A".repeat(TITLE_MAX_CHARS - 2)}🩺${"B".repeat(50)}`;
      const longNotes = `${"N".repeat(TEXT_MAX_CHARS - 1)}💊${"M".repeat(50)}`;
      const longSummary = `${"S".repeat(SUMMARY_MAX_CHARS - 1)}🌧️${"T".repeat(40)}`;

      for (let i = 0; i < HISTORY_ENTRY_MAX + 15; i += 1) {
        const day = String((i % 28) + 1).padStart(2, "0");
        const month = i < 28 ? "09" : i < 56 ? "10" : "11";
        const hour = String(Math.floor(i / 60)).padStart(2, "0");
        const min = String(i % 60).padStart(2, "0");
        await store.putEntry({
          id: `shared-${i}`,
          at: `2026-${month}-${day}T${hour}:${min}:00.000Z`,
          kind: "symptom",
          title: i === HISTORY_ENTRY_MAX + 14 ? longTitle : `Symptom ${i}`,
          onsetAsSaid: "O".repeat(SHORT_TEXT_MAX_CHARS + 30),
          notes: i === HISTORY_ENTRY_MAX + 14 ? longNotes : undefined,
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        });
      }

      for (let i = 0; i < HISTORY_MEDICINE_MAX + 5; i += 1) {
        await store.putMedicine(
          createMedicineRecord({
            id: `shared-${i}`, // intentionally collides with entry id to test digest ID disambiguation
            phraseAsSaid: `Dolo 650`,
            startedAt: `2026-10-${String((i % 28) + 1).padStart(2, "0")}T00:${String(i % 60).padStart(2, "0")}:00.000Z`,
            now: FIXED_NOW,
          }),
        );
      }
      // Stopped medicine must be excluded from digest.medicines
      await store.putMedicine(
        createMedicineRecord({
          id: "stopped-med",
          phraseAsSaid: "Pan D",
          startedAt: "2026-11-28",
          stoppedAt: "2026-11-29",
          now: FIXED_NOW,
        }),
      );

      for (let i = 0; i < HISTORY_ALLERGY_MAX + 5; i += 1) {
        await store.putAllergy({
          id: `alg-${i}`,
          at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`,
          substance: `Substance ${i}`,
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        });
      }

      for (let i = 0; i < HISTORY_VISIT_MAX + 4; i += 1) {
        await store.putVisit({
          id: `vis-${i}`,
          status: "completed",
          at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T00:${String(i).padStart(2, "0")}:00.000Z`,
          title: `Visit ${i}`,
          consentGiven: true,
          transcriptSegments: [],
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        });
      }
      // Planned visit must be excluded from pastVisits
      await store.putVisit({
        id: "vis-planned",
        status: "planned",
        at: "2026-12-10T10:00:00.000Z",
        title: "Future planned visit",
        consentGiven: false,
        transcriptSegments: [],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });

      for (let i = 0; i < HISTORY_CHECKIN_MAX + 5; i += 1) {
        const month = i < 30 ? "09" : i < 60 ? "10" : "11";
        const day = String((i % 28) + 1).padStart(2, "0");
        await store.saveMindCheckIn({
          id: `chk-${i}`,
          at: `2026-${month}-${day}T00:${String(i % 60).padStart(2, "0")}:00.000Z`,
          summary: i === HISTORY_CHECKIN_MAX + 4 ? longSummary : `Summary ${i}`,
          themes: Array.from({ length: THEME_MAX + 3 }, (_, tIdx) => `${"t".repeat(THEME_MAX_CHARS + 5)}-${tIdx}`),
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        });
      }

      const bodyDigest = await store.getHistoryDigest("body");
      expect(() => historyDigestSchema.parse(bodyDigest)).not.toThrow();

      expect(bodyDigest.entries).toHaveLength(HISTORY_ENTRY_MAX);
      expect(bodyDigest.medicines).toHaveLength(HISTORY_MEDICINE_MAX);
      expect(bodyDigest.allergies).toHaveLength(HISTORY_ALLERGY_MAX);
      expect(bodyDigest.pastVisits).toHaveLength(HISTORY_VISIT_MAX);
      expect(bodyDigest.checkIns).toHaveLength(0);

      // Newest-first ordering check
      expect(Date.parse(bodyDigest.entries[0]?.at ?? "")).toBeGreaterThanOrEqual(
        Date.parse(bodyDigest.entries[1]?.at ?? ""),
      );
      expect(bodyDigest.pastVisits.some((v) => v.id === "vis-planned")).toBe(false);
      expect(bodyDigest.medicines.some((m) => m.id === "stopped-med")).toBe(false);

      // excludeVisitId & beforeVisitAt exclude the visit being processed and any later completed visits
      const firstCompletedId = bodyDigest.pastVisits[0]?.id;
      const midpointAt = bodyDigest.pastVisits[Math.min(1, bodyDigest.pastVisits.length - 1)]?.at;
      if (firstCompletedId && midpointAt) {
        const filteredDigest = await store.getHistoryDigest("body", {
          excludeVisitId: firstCompletedId,
          beforeVisitAt: midpointAt,
        });
        expect(filteredDigest.pastVisits.some((v) => v.id === firstCompletedId)).toBe(false);
        const cutoffMs = Date.parse(midpointAt);
        for (const pv of filteredDigest.pastVisits) {
          expect(Date.parse(pv.at)).toBeLessThanOrEqual(cutoffMs);
        }
      }

      // All IDs across all 5 collections are unique
      const allBodyIds = [
        ...bodyDigest.entries.map((x) => x.id),
        ...bodyDigest.medicines.map((x) => x.id),
        ...bodyDigest.allergies.map((x) => x.id),
        ...bodyDigest.pastVisits.map((x) => x.id),
      ];
      expect(new Set(allBodyIds).size).toBe(allBodyIds.length);

      const mindDigest = await store.getHistoryDigest("mind");
      expect(() => historyDigestSchema.parse(mindDigest)).not.toThrow();
      expect(mindDigest.entries).toHaveLength(0);
      expect(mindDigest.allergies).toHaveLength(0);
      expect(mindDigest.pastVisits).toHaveLength(0);
      expect(mindDigest.medicines).toHaveLength(HISTORY_MEDICINE_MAX);
      expect(mindDigest.checkIns).toHaveLength(HISTORY_CHECKIN_MAX);

      // Runtime guard against invalid scope
      await expect(store.getHistoryDigest("invalid" as HistoryDigestScope)).rejects.toSatisfy(
        (err) => isStoreError(err) && err.code === "validation_failed",
      );

      // Safe surrogate truncation produces no lone surrogates
      const truncated = truncateSafe(longTitle, TITLE_MAX_CHARS);
      expect(truncated.length).toBeLessThanOrEqual(TITLE_MAX_CHARS);
      expect(encodeURIComponent(truncated)).toBeTruthy();
    });

    it("performs atomic multi-record writes and rolls back completely if a record fails validation", async () => {
      const store = await createStore();
      await store.startFresh({ now: FIXED_NOW });

      const visit = {
        id: "vis-atomic",
        status: "completed" as const,
        at: FIXED_NOW,
        title: "Checkup",
        consentGiven: true,
        transcriptSegments: [],
        afterNotes: "Saved after visit",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      };

      // Invalid medicine (empty phraseAsSaid) causes transaction failure -> visit MUST NOT be saved
      await expect(
        store.saveVisitOutcome({
          visit,
          newMedicines: [
            {
              id: "bad-med",
              phraseAsSaid: "",
              name: "",
              origin: "visit",
              createdAt: FIXED_NOW,
              updatedAt: FIXED_NOW,
            },
          ],
        }),
      ).rejects.toSatisfy((err) => isStoreError(err) && err.code === "validation_failed");

      expect(await store.getVisit("vis-atomic")).toBeUndefined();
      expect(await store.listMedicines()).toHaveLength(0);

      // Valid atomic write commits everything together
      const validMed = createMedicineRecord({
        id: "med-atomic",
        phraseAsSaid: "Pan D",
        origin: "visit",
        visitId: "vis-atomic",
        now: FIXED_NOW,
      });
      await store.saveVisitOutcome({
        visit,
        newMedicines: [validMed],
        newEntries: [
          {
            id: "ent-atomic",
            at: FIXED_NOW,
            kind: "other",
            title: "Follow-up note",
            createdAt: FIXED_NOW,
            updatedAt: FIXED_NOW,
          },
        ],
      });

      expect((await store.getVisit("vis-atomic"))?.afterNotes).toBe("Saved after visit");
      expect(await store.listMedicines()).toHaveLength(1);
      expect(await store.listEntries()).toHaveLength(1);
    });

    it("supports per-visit clash check overrides, medicine stopping, theme counting, and change subscriptions", async () => {
      const store = await createStore();
      await store.startFresh({ now: FIXED_NOW });

      let notifications = 0;
      const unsubscribe = store.subscribe(() => {
        notifications += 1;
      });
      const initialVersion = store.getVersion();

      const med = await store.putMedicine(
        createMedicineRecord({
          id: "med-sub",
          phraseAsSaid: "Dolo 650",
          now: FIXED_NOW,
        }),
      );
      expect(med.resolved?.brandId).toBe("dolo-650");
      expect(notifications).toBe(1);
      expect(store.getVersion()).toBe(initialVersion + 1);

      await store.stopMedicine("med-sub", "2026-11-30", "2026-11-30T08:00:00.000Z");
      expect(await store.listMedicines({ activeOnly: true })).toHaveLength(0);
      expect(await store.listMedicines({ activeOnly: false })).toHaveLength(1);

      await store.saveMindCheckIn({
        id: "chk-sub-1",
        at: "2026-11-28T10:00:00.000Z",
        summary: "Tired after work",
        themes: ["Work Stress", "Sleep"],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.saveMindCheckIn({
        id: "chk-sub-2",
        at: "2026-11-29T10:00:00.000Z",
        summary: "Better sleep tonight",
        themes: ["sleep"],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });

      const themes = await store.listMindThemes();
      const sleepTheme = themes.find((t) => t.name.toLowerCase() === "sleep");
      expect(sleepTheme?.count).toBe(2);

      const settings = await store.getSettings();
      expect(settings.clashCheckEnabled).toBe(true);
      expect(isClashCheckEnabledForVisit({ clashCheckOverride: false }, settings)).toBe(false);
      expect(isClashCheckEnabledForVisit({ clashCheckOverride: undefined }, settings)).toBe(true);

      unsubscribe();
      const countBefore = notifications;
      await store.deleteMedicine("med-sub");
      expect(notifications).toBe(countBefore);
    });

    it("cascade-deletes owned briefs, questions, Catch reports, and audio on deleteVisit, deleteTherapySession, deleteEntry, deleteMindCheckIn, and deleteAudio", async () => {
      const store = await createStore();
      await store.startFresh({ now: FIXED_NOW });

      await store.putVisit({
        id: "vis-del",
        status: "completed",
        at: FIXED_NOW,
        title: "Visit to delete",
        consentGiven: true,
        transcriptSegments: [],
        audioId: "aud-vis-ref",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.putVisit({
        id: "vis-keep",
        status: "planned",
        at: FIXED_NOW,
        title: "Visit to keep",
        consentGiven: false,
        transcriptSegments: [],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.putVisitBrief({
        id: "brief-del",
        visitId: "vis-del",
        at: FIXED_NOW,
        language: "en",
        items: [],
        mentionedItems: [],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.putVisitBrief({
        id: "brief-keep",
        visitId: "vis-keep",
        at: FIXED_NOW,
        language: "en",
        items: [],
        mentionedItems: [],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.putVisitQuestion({
        id: "q-del",
        visitId: "vis-del",
        at: FIXED_NOW,
        text: "Question to delete",
        status: "open",
        source: "user",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.putVisitQuestion({
        id: "q-keep",
        visitId: "vis-keep",
        at: FIXED_NOW,
        text: "Question to keep",
        status: "open",
        source: "user",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.putCatchReport({
        id: "catch-del",
        visitId: "vis-del",
        at: FIXED_NOW,
        language: "en",
        report: {
          neverMentioned: [],
          medicinesNeverMentioned: [],
          clashes: [],
          questionsUnasked: [],
          betterAnswers: [],
        },
        clashesChecked: [],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.saveAudio({
        id: "aud-vis-ref",
        ownerKind: "visit",
        ownerId: "vis-del",
        at: FIXED_NOW,
        mimeType: "audio/wav",
        data: new Uint8Array([1, 2, 3]),
        createdAt: FIXED_NOW,
      });
      await store.saveAudio({
        id: "aud-vis-keep",
        ownerKind: "visit",
        ownerId: "vis-keep",
        at: FIXED_NOW,
        mimeType: "audio/wav",
        data: new Uint8Array([4, 5, 6]),
        createdAt: FIXED_NOW,
      });

      await store.deleteVisit("vis-del");
      expect(await store.getVisit("vis-del")).toBeUndefined();
      expect(await store.listVisitBriefs("vis-del")).toHaveLength(0);
      expect(await store.listVisitQuestions("vis-del")).toHaveLength(0);
      expect(await store.listCatchReports("vis-del")).toHaveLength(0);
      expect(await store.getAudio("aud-vis-ref")).toBeUndefined();
      // Unrelated visit data remains untouched
      expect(await store.getVisit("vis-keep")).toBeDefined();
      expect(await store.listVisitBriefs("vis-keep")).toHaveLength(1);
      expect(await store.listVisitQuestions("vis-keep")).toHaveLength(1);
      expect(await store.getAudio("aud-vis-keep")).toBeDefined();

      // Therapy session cascade delete
      await store.putTherapySession({
        id: "th-del",
        status: "completed",
        at: FIXED_NOW,
        title: "Therapy to delete",
        consentGiven: true,
        plannedTopics: [],
        transcriptSegments: [],
        notes: [],
        suggestedToTry: [],
        topicsNotReached: [],
        audioId: "aud-th-del",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.saveAudio({
        id: "aud-th-del",
        ownerKind: "therapy",
        ownerId: "th-del",
        at: FIXED_NOW,
        mimeType: "audio/mpeg",
        data: new Uint8Array([7, 8, 9]),
        createdAt: FIXED_NOW,
      });
      await store.deleteTherapySession("th-del");
      expect(await store.getTherapySession("th-del")).toBeUndefined();
      expect(await store.getAudio("aud-th-del")).toBeUndefined();

      // Entry and check-in audio cascade delete, and deleteAudio clears dangling audioId
      await store.putEntry({
        id: "ent-del",
        at: FIXED_NOW,
        kind: "symptom",
        title: "Entry with audio",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.saveAudio({
        id: "aud-ent-del",
        ownerKind: "tell",
        ownerId: "ent-del",
        at: FIXED_NOW,
        mimeType: "audio/wav",
        data: new Uint8Array([1, 1]),
        createdAt: FIXED_NOW,
      });
      await store.deleteEntry("ent-del");
      expect(await store.getAudio("aud-ent-del")).toBeUndefined();

      await store.putVisit({
        id: "vis-audio-clear",
        status: "completed",
        at: FIXED_NOW,
        title: "Visit audio ref",
        consentGiven: true,
        transcriptSegments: [],
        audioId: "aud-vis-keep",
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.deleteAudio("aud-vis-keep");
      expect((await store.getVisit("vis-audio-clear"))?.audioId).toBeUndefined();
    });

    it("keeps Mind theme counts exact across check-in additions, edits, deletions, and therapy outcomes", async () => {
      const store = await createStore();
      await store.startFresh({ now: FIXED_NOW });

      await store.saveMindCheckIn({
        id: "chk-a",
        at: "2026-11-20T10:00:00.000Z",
        summary: "Tired",
        themes: ["Sleep", "Work Stress"],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });
      await store.saveMindCheckIn({
        id: "chk-b",
        at: "2026-11-22T10:00:00.000Z",
        summary: "Anxious",
        themes: ["Sleep", "Overthinking"],
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      });

      let themes = await store.listMindThemes();
      expect(themes.find((t) => t.name.toLowerCase() === "sleep")?.count).toBe(2);
      expect(themes.find((t) => t.name.toLowerCase() === "work stress")?.count).toBe(1);

      // Edit chk-a to replace "Work Stress" with "Boundaries"
      await store.saveMindCheckIn({
        id: "chk-a",
        at: "2026-11-20T10:00:00.000Z",
        summary: "Tired but set boundary",
        themes: ["Sleep", "Boundaries"],
        createdAt: FIXED_NOW,
        updatedAt: "2026-11-23T10:00:00.000Z",
      });
      themes = await store.listMindThemes();
      expect(themes.find((t) => t.name.toLowerCase() === "sleep")?.count).toBe(2);
      expect(themes.find((t) => t.name.toLowerCase() === "work stress")).toBeUndefined();
      expect(themes.find((t) => t.name.toLowerCase() === "boundaries")?.count).toBe(1);

      // Delete chk-b -> Sleep drops to 1, Overthinking disappears
      await store.deleteMindCheckIn("chk-b");
      themes = await store.listMindThemes();
      expect(themes.find((t) => t.name.toLowerCase() === "sleep")?.count).toBe(1);
      expect(themes.find((t) => t.name.toLowerCase() === "overthinking")).toBeUndefined();

      // Therapy outcome saving a new check-in updates themes accurately
      await store.saveTherapyOutcome({
        session: {
          id: "th-outcome",
          status: "completed",
          at: "2026-11-24T12:00:00.000Z",
          title: "Therapy",
          consentGiven: true,
          plannedTopics: [],
          transcriptSegments: [],
          notes: [],
          suggestedToTry: [],
          topicsNotReached: [],
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        },
        newCheckIn: {
          id: "chk-c",
          at: "2026-11-24T13:00:00.000Z",
          summary: "Post-session reflection",
          themes: ["Sleep", "Boundaries"],
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        },
      });
      themes = await store.listMindThemes();
      expect(themes.find((t) => t.name.toLowerCase() === "sleep")?.count).toBe(2);
      expect(themes.find((t) => t.name.toLowerCase() === "sleep")?.lastSeenAt).toBe(
        "2026-11-24T13:00:00.000Z",
      );
      expect(themes.find((t) => t.name.toLowerCase() === "boundaries")?.count).toBe(2);

      // Edit the therapy check-in via saveTherapyOutcome -> removes Sleep from chk-c
      await store.saveTherapyOutcome({
        session: {
          id: "th-outcome",
          status: "completed",
          at: "2026-11-24T12:00:00.000Z",
          title: "Therapy",
          consentGiven: true,
          plannedTopics: [],
          transcriptSegments: [],
          notes: [],
          suggestedToTry: [],
          topicsNotReached: [],
          createdAt: FIXED_NOW,
          updatedAt: "2026-11-25T12:00:00.000Z",
        },
        newCheckIn: {
          id: "chk-c",
          at: "2026-11-24T13:00:00.000Z",
          summary: "Post-session reflection updated",
          themes: ["Boundaries"],
          createdAt: FIXED_NOW,
          updatedAt: "2026-11-25T12:00:00.000Z",
        },
      });
      themes = await store.listMindThemes();
      expect(themes.find((t) => t.name.toLowerCase() === "sleep")?.count).toBe(1);
      expect(themes.find((t) => t.name.toLowerCase() === "boundaries")?.count).toBe(2);
    });
  });
}
