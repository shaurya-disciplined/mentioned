import { isoSchema } from "../contract";
import { storeError } from "./errors";
import {
  buildHistoryDigest,
  defaultSettings,
  recomputeMindThemes,
} from "./helpers";
import type { HealthStore, SaveTherapyOutcomeInput, SaveVisitOutcomeInput } from "./repository";
import { buildSampleProfile } from "./sample-profile";
import {
  STORE_EXPORT_FORMAT,
  STORE_EXPORT_VERSION,
  STORE_SCHEMA_VERSION,
  type AllergyRecord,
  type AudioRecord,
  type BodyEntry,
  type CatchReportRecord,
  type HistoryDigest,
  type HistoryDigestOptions,
  type HistoryDigestScope,
  type MedicineRecord,
  type MindCheckInRecord,
  type MindThemeRecord,
  type ReportRecord,
  type StoreDataPayload,
  type StoreExportV1,
  type StoreLifecycle,
  type StoreMeta,
  type TherapySessionRecord,
  type UserSettings,
  type VisitBriefRecord,
  type VisitQuestionRecord,
  type VisitRecord,
  type VisitStatus,
} from "./types";
import {
  validateAllergyRecord,
  validateAudioRecord,
  validateBodyEntry,
  validateCatchReportRecord,
  validateMedicineRecord,
  validateMindCheckInRecord,
  validateMindThemeRecord,
  validateReportRecord,
  validateTherapySessionRecord,
  validateUserSettings,
  validateVisitBriefRecord,
  validateVisitQuestionRecord,
  validateVisitRecord,
} from "./validation";

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cloneAudio(record: AudioRecord): AudioRecord {
  return {
    ...record,
    data: new Uint8Array(record.data),
  };
}

function sortByIsoDesc<T>(items: Iterable<T>, getAt: (item: T) => string, getId: (item: T) => string): T[] {
  return Array.from(items, (item) => cloneValue(item)).sort((a, b) => {
    const diff = Date.parse(getAt(b)) - Date.parse(getAt(a));
    if (diff !== 0) return diff;
    return getId(a).localeCompare(getId(b));
  });
}

interface InternalMemoryState {
  meta: StoreMeta | null;
  settings: UserSettings;
  entries: Map<string, BodyEntry>;
  reports: Map<string, ReportRecord>;
  medicines: Map<string, MedicineRecord>;
  allergies: Map<string, AllergyRecord>;
  visits: Map<string, VisitRecord>;
  visitBriefs: Map<string, VisitBriefRecord>;
  visitQuestions: Map<string, VisitQuestionRecord>;
  catchReports: Map<string, CatchReportRecord>;
  mindCheckIns: Map<string, MindCheckInRecord>;
  mindThemes: Map<string, MindThemeRecord>;
  therapySessions: Map<string, TherapySessionRecord>;
  audio: Map<string, AudioRecord>;
}

function emptyState(now = new Date().toISOString()): InternalMemoryState {
  return {
    meta: null,
    settings: defaultSettings(now),
    entries: new Map(),
    reports: new Map(),
    medicines: new Map(),
    allergies: new Map(),
    visits: new Map(),
    visitBriefs: new Map(),
    visitQuestions: new Map(),
    catchReports: new Map(),
    mindCheckIns: new Map(),
    mindThemes: new Map(),
    therapySessions: new Map(),
    audio: new Map(),
  };
}

function snapshotState(state: InternalMemoryState): InternalMemoryState {
  const cloneMap = <V>(m: Map<string, V>): Map<string, V> => {
    const out = new Map<string, V>();
    for (const [k, v] of m.entries()) {
      out.set(k, cloneValue(v));
    }
    return out;
  };
  const audioOut = new Map<string, AudioRecord>();
  for (const [k, v] of state.audio.entries()) {
    audioOut.set(k, cloneAudio(v));
  }
  return {
    meta: state.meta ? cloneValue(state.meta) : null,
    settings: cloneValue(state.settings),
    entries: cloneMap(state.entries),
    reports: cloneMap(state.reports),
    medicines: cloneMap(state.medicines),
    allergies: cloneMap(state.allergies),
    visits: cloneMap(state.visits),
    visitBriefs: cloneMap(state.visitBriefs),
    visitQuestions: cloneMap(state.visitQuestions),
    catchReports: cloneMap(state.catchReports),
    mindCheckIns: cloneMap(state.mindCheckIns),
    mindThemes: cloneMap(state.mindThemes),
    therapySessions: cloneMap(state.therapySessions),
    audio: audioOut,
  };
}

function loadPayloadIntoState(
  state: InternalMemoryState,
  payload: StoreDataPayload,
): void {
  state.entries.clear();
  state.reports.clear();
  state.medicines.clear();
  state.allergies.clear();
  state.visits.clear();
  state.visitBriefs.clear();
  state.visitQuestions.clear();
  state.catchReports.clear();
  state.mindCheckIns.clear();
  state.mindThemes.clear();
  state.therapySessions.clear();
  state.audio.clear();

  for (const item of payload.entries) state.entries.set(item.id, cloneValue(item));
  for (const item of payload.reports) state.reports.set(item.id, cloneValue(item));
  for (const item of payload.medicines) state.medicines.set(item.id, cloneValue(item));
  for (const item of payload.allergies) state.allergies.set(item.id, cloneValue(item));
  for (const item of payload.visits) state.visits.set(item.id, cloneValue(item));
  for (const item of payload.visitBriefs) state.visitBriefs.set(item.id, cloneValue(item));
  for (const item of payload.visitQuestions) state.visitQuestions.set(item.id, cloneValue(item));
  for (const item of payload.catchReports) state.catchReports.set(item.id, cloneValue(item));
  for (const item of payload.mindCheckIns) state.mindCheckIns.set(item.id, cloneValue(item));
  for (const item of payload.mindThemes) state.mindThemes.set(item.id, cloneValue(item));
  for (const item of payload.therapySessions) state.therapySessions.set(item.id, cloneValue(item));
}

function clearHealthRecordsFromState(state: InternalMemoryState): void {
  state.entries.clear();
  state.reports.clear();
  state.medicines.clear();
  state.allergies.clear();
  state.visits.clear();
  state.visitBriefs.clear();
  state.visitQuestions.clear();
  state.catchReports.clear();
  state.mindCheckIns.clear();
  state.mindThemes.clear();
  state.therapySessions.clear();
  state.audio.clear();
}

function syncThemesInState(draft: InternalMemoryState): void {
  const rebuilt = recomputeMindThemes(
    Array.from(draft.mindCheckIns.values()),
    Array.from(draft.mindThemes.values()),
  );
  draft.mindThemes.clear();
  for (const theme of rebuilt) {
    validateMindThemeRecord(theme);
    draft.mindThemes.set(theme.id, theme);
  }
}

function deleteOwnedAudio(
  audioMap: Map<string, AudioRecord>,
  ownerKind: AudioRecord["ownerKind"],
  ownerId: string,
  referencedAudioId?: string,
): void {
  for (const [audioId, audio] of Array.from(audioMap.entries())) {
    if ((audio.ownerKind === ownerKind && audio.ownerId === ownerId) || audioId === referencedAudioId) {
      audioMap.delete(audioId);
    }
  }
}

export class MemoryStore implements HealthStore {
  private state: InternalMemoryState;
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private initInFlight: Promise<{ seeded: boolean; lifecycle: StoreLifecycle }> | null = null;

  constructor(now?: string) {
    this.state = emptyState(now);
  }

  getVersion(): number {
    return this.version;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.version += 1;
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }

  private runAtomic<T>(fn: (draft: InternalMemoryState) => T): T {
    const backup = snapshotState(this.state);
    try {
      const result = fn(this.state);
      this.notify();
      return result;
    } catch (err) {
      this.state = backup;
      throw err;
    }
  }

  async getMeta(): Promise<StoreMeta | null> {
    return this.state.meta ? cloneValue(this.state.meta) : null;
  }

  async initialize(options?: { now?: string }): Promise<{ seeded: boolean; lifecycle: StoreLifecycle }> {
    if (this.initInFlight) {
      return this.initInFlight;
    }
    this.initInFlight = (async () => {
      const existing = this.state.meta;
      if (existing && existing.lifecycle !== "uninitialized") {
        return { seeded: false, lifecycle: existing.lifecycle };
      }
      const now = options?.now ?? new Date().toISOString();
      const sample = buildSampleProfile(now);
      this.runAtomic((draft) => {
        if (draft.meta && draft.meta.lifecycle !== "uninitialized") {
          return;
        }
        draft.settings = cloneValue(sample.settings);
        loadPayloadIntoState(draft, sample.data);
        draft.meta = {
          id: "state",
          schemaVersion: STORE_SCHEMA_VERSION,
          lifecycle: "seeded",
          seededAt: now,
          updatedAt: now,
        };
      });
      return { seeded: true, lifecycle: "seeded" as const };
    })();

    try {
      return await this.initInFlight;
    } finally {
      this.initInFlight = null;
    }
  }

  async startFresh(options?: { now?: string }): Promise<void> {
    const now = options?.now ?? new Date().toISOString();
    if (!isoSchema.safeParse(now).success) {
      throw storeError("validation_failed", "Invalid timestamp.");
    }
    this.runAtomic((draft) => {
      clearHealthRecordsFromState(draft);
      draft.meta = {
        id: "state",
        schemaVersion: STORE_SCHEMA_VERSION,
        lifecycle: "cleared",
        updatedAt: now,
      };
    });
  }

  async deleteEverything(options?: { now?: string }): Promise<void> {
    const now = options?.now ?? new Date().toISOString();
    if (!isoSchema.safeParse(now).success) {
      throw storeError("validation_failed", "Invalid timestamp.");
    }
    this.runAtomic((draft) => {
      clearHealthRecordsFromState(draft);
      draft.settings = defaultSettings(now);
      draft.meta = {
        id: "state",
        schemaVersion: STORE_SCHEMA_VERSION,
        lifecycle: "cleared",
        updatedAt: now,
      };
    });
  }

  async restoreSample(options?: { now?: string }): Promise<void> {
    const now = options?.now ?? new Date().toISOString();
    const sample = buildSampleProfile(now);
    this.runAtomic((draft) => {
      draft.settings = cloneValue(sample.settings);
      loadPayloadIntoState(draft, sample.data);
      draft.meta = {
        id: "state",
        schemaVersion: STORE_SCHEMA_VERSION,
        lifecycle: "seeded",
        seededAt: now,
        updatedAt: now,
      };
    });
  }

  async exportJson(options?: { now?: string }): Promise<StoreExportV1> {
    const exportedAt = options?.now ?? new Date().toISOString();
    if (!isoSchema.safeParse(exportedAt).success) {
      throw storeError("validation_failed", "Invalid timestamp.");
    }
    return {
      format: STORE_EXPORT_FORMAT,
      version: STORE_EXPORT_VERSION,
      exportedAt,
      settings: cloneValue(this.state.settings),
      data: {
        entries: sortByIsoDesc(this.state.entries.values(), (x) => x.at, (x) => x.id),
        medicines: sortByIsoDesc(
          this.state.medicines.values(),
          (x) => x.startedAt ?? x.createdAt,
          (x) => x.id,
        ),
        allergies: sortByIsoDesc(this.state.allergies.values(), (x) => x.at, (x) => x.id),
        reports: sortByIsoDesc(this.state.reports.values(), (x) => x.at, (x) => x.id),
        visits: sortByIsoDesc(this.state.visits.values(), (x) => x.at, (x) => x.id),
        visitBriefs: sortByIsoDesc(this.state.visitBriefs.values(), (x) => x.at, (x) => x.id),
        visitQuestions: sortByIsoDesc(this.state.visitQuestions.values(), (x) => x.at, (x) => x.id),
        catchReports: sortByIsoDesc(this.state.catchReports.values(), (x) => x.at, (x) => x.id),
        mindCheckIns: sortByIsoDesc(this.state.mindCheckIns.values(), (x) => x.at, (x) => x.id),
        mindThemes: Array.from(this.state.mindThemes.values(), (x) => cloneValue(x)).sort(
          (a, b) => b.count - a.count || a.name.localeCompare(b.name),
        ),
        therapySessions: sortByIsoDesc(this.state.therapySessions.values(), (x) => x.at, (x) => x.id),
      },
    };
  }

  async getHistoryDigest(scope: HistoryDigestScope, options?: HistoryDigestOptions): Promise<HistoryDigest> {
    return buildHistoryDigest(
      {
        entries: Array.from(this.state.entries.values()),
        reports: Array.from(this.state.reports.values()),
        medicines: Array.from(this.state.medicines.values()),
        allergies: Array.from(this.state.allergies.values()),
        visits: Array.from(this.state.visits.values()),
        mindCheckIns: Array.from(this.state.mindCheckIns.values()),
      },
      scope,
      options,
    );
  }

  async getSettings(): Promise<UserSettings> {
    return cloneValue(this.state.settings);
  }

  async updateSettings(
    patch: Partial<Omit<UserSettings, "updatedAt">>,
    now = new Date().toISOString(),
  ): Promise<UserSettings> {
    return this.runAtomic((draft) => {
      const next: UserSettings = {
        ...draft.settings,
        ...patch,
        updatedAt: now,
      };
      validateUserSettings(next);
      draft.settings = cloneValue(next);
      return cloneValue(next);
    });
  }

  async listEntries(): Promise<BodyEntry[]> {
    return sortByIsoDesc(this.state.entries.values(), (x) => x.at, (x) => x.id);
  }

  async getEntry(id: string): Promise<BodyEntry | undefined> {
    const found = this.state.entries.get(id);
    return found ? cloneValue(found) : undefined;
  }

  async putEntry(entry: BodyEntry): Promise<BodyEntry> {
    validateBodyEntry(entry);
    return this.runAtomic((draft) => {
      draft.entries.set(entry.id, cloneValue(entry));
      return cloneValue(entry);
    });
  }

  async deleteEntry(id: string): Promise<void> {
    this.runAtomic((draft) => {
      draft.entries.delete(id);
      deleteOwnedAudio(draft.audio, "tell", id);
    });
  }

  async listReports(): Promise<ReportRecord[]> {
    return sortByIsoDesc(this.state.reports.values(), (x) => x.at, (x) => x.id);
  }

  async getReport(id: string): Promise<ReportRecord | undefined> {
    const found = this.state.reports.get(id);
    return found ? cloneValue(found) : undefined;
  }

  async putReport(report: ReportRecord): Promise<ReportRecord> {
    validateReportRecord(report);
    return this.runAtomic((draft) => {
      draft.reports.set(report.id, cloneValue(report));
      return cloneValue(report);
    });
  }

  async deleteReport(id: string): Promise<void> {
    this.runAtomic((draft) => {
      draft.reports.delete(id);
      deleteOwnedAudio(draft.audio, "tell", id);
    });
  }

  async listMedicines(options?: { activeOnly?: boolean }): Promise<MedicineRecord[]> {
    const all = Array.from(this.state.medicines.values());
    const filtered = options?.activeOnly ? all.filter((m) => m.stoppedAt === undefined) : all;
    return sortByIsoDesc(filtered, (x) => x.startedAt ?? x.createdAt, (x) => x.id);
  }

  async getMedicine(id: string): Promise<MedicineRecord | undefined> {
    const found = this.state.medicines.get(id);
    return found ? cloneValue(found) : undefined;
  }

  async putMedicine(medicine: MedicineRecord): Promise<MedicineRecord> {
    validateMedicineRecord(medicine);
    return this.runAtomic((draft) => {
      draft.medicines.set(medicine.id, cloneValue(medicine));
      return cloneValue(medicine);
    });
  }

  async stopMedicine(
    id: string,
    stoppedAt: string,
    now = new Date().toISOString(),
  ): Promise<MedicineRecord> {
    return this.runAtomic((draft) => {
      const existing = draft.medicines.get(id);
      if (!existing) {
        throw storeError("not_found", "Medicine not found.");
      }
      const updated: MedicineRecord = {
        ...existing,
        stoppedAt,
        updatedAt: now,
      };
      validateMedicineRecord(updated);
      draft.medicines.set(id, cloneValue(updated));
      return cloneValue(updated);
    });
  }

  async deleteMedicine(id: string): Promise<void> {
    this.runAtomic((draft) => {
      draft.medicines.delete(id);
    });
  }

  async listAllergies(): Promise<AllergyRecord[]> {
    return sortByIsoDesc(this.state.allergies.values(), (x) => x.at, (x) => x.id);
  }

  async getAllergy(id: string): Promise<AllergyRecord | undefined> {
    const found = this.state.allergies.get(id);
    return found ? cloneValue(found) : undefined;
  }

  async putAllergy(allergy: AllergyRecord): Promise<AllergyRecord> {
    validateAllergyRecord(allergy);
    return this.runAtomic((draft) => {
      draft.allergies.set(allergy.id, cloneValue(allergy));
      return cloneValue(allergy);
    });
  }

  async deleteAllergy(id: string): Promise<void> {
    this.runAtomic((draft) => {
      draft.allergies.delete(id);
    });
  }

  async listVisits(options?: { status?: VisitStatus }): Promise<VisitRecord[]> {
    const all = Array.from(this.state.visits.values());
    const filtered = options?.status ? all.filter((v) => v.status === options.status) : all;
    return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
  }

  async getVisit(id: string): Promise<VisitRecord | undefined> {
    const found = this.state.visits.get(id);
    return found ? cloneValue(found) : undefined;
  }

  async putVisit(visit: VisitRecord): Promise<VisitRecord> {
    validateVisitRecord(visit);
    return this.runAtomic((draft) => {
      draft.visits.set(visit.id, cloneValue(visit));
      return cloneValue(visit);
    });
  }

  async deleteVisit(id: string): Promise<void> {
    this.runAtomic((draft) => {
      const visit = draft.visits.get(id);
      draft.visits.delete(id);
      for (const [briefId, brief] of Array.from(draft.visitBriefs.entries())) {
        if (brief.visitId === id) draft.visitBriefs.delete(briefId);
      }
      for (const [qId, q] of Array.from(draft.visitQuestions.entries())) {
        if (q.visitId === id) draft.visitQuestions.delete(qId);
      }
      for (const [repId, rep] of Array.from(draft.catchReports.entries())) {
        if (rep.visitId === id) draft.catchReports.delete(repId);
      }
      deleteOwnedAudio(draft.audio, "visit", id, visit?.audioId);
    });
  }

  async listVisitBriefs(visitId?: string): Promise<VisitBriefRecord[]> {
    const all = Array.from(this.state.visitBriefs.values());
    const filtered = visitId ? all.filter((b) => b.visitId === visitId) : all;
    return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
  }

  async getVisitBrief(id: string): Promise<VisitBriefRecord | undefined> {
    const found = this.state.visitBriefs.get(id);
    return found ? cloneValue(found) : undefined;
  }

  async putVisitBrief(brief: VisitBriefRecord): Promise<VisitBriefRecord> {
    validateVisitBriefRecord(brief);
    return this.runAtomic((draft) => {
      draft.visitBriefs.set(brief.id, cloneValue(brief));
      return cloneValue(brief);
    });
  }

  async listVisitQuestions(visitId?: string): Promise<VisitQuestionRecord[]> {
    const all = Array.from(this.state.visitQuestions.values());
    const filtered = visitId ? all.filter((q) => q.visitId === visitId) : all;
    return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
  }

  async putVisitQuestion(question: VisitQuestionRecord): Promise<VisitQuestionRecord> {
    validateVisitQuestionRecord(question);
    return this.runAtomic((draft) => {
      draft.visitQuestions.set(question.id, cloneValue(question));
      return cloneValue(question);
    });
  }

  async deleteVisitQuestion(id: string): Promise<void> {
    this.runAtomic((draft) => {
      draft.visitQuestions.delete(id);
    });
  }

  async listCatchReports(visitId?: string): Promise<CatchReportRecord[]> {
    const all = Array.from(this.state.catchReports.values());
    const filtered = visitId ? all.filter((r) => r.visitId === visitId) : all;
    return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
  }

  async putCatchReport(report: CatchReportRecord): Promise<CatchReportRecord> {
    validateCatchReportRecord(report);
    return this.runAtomic((draft) => {
      draft.catchReports.set(report.id, cloneValue(report));
      return cloneValue(report);
    });
  }

  async listMindCheckIns(): Promise<MindCheckInRecord[]> {
    return sortByIsoDesc(this.state.mindCheckIns.values(), (x) => x.at, (x) => x.id);
  }

  async getMindCheckIn(id: string): Promise<MindCheckInRecord | undefined> {
    const found = this.state.mindCheckIns.get(id);
    return found ? cloneValue(found) : undefined;
  }

  async saveMindCheckIn(checkIn: MindCheckInRecord): Promise<MindCheckInRecord> {
    validateMindCheckInRecord(checkIn);
    return this.runAtomic((draft) => {
      draft.mindCheckIns.set(checkIn.id, cloneValue(checkIn));
      syncThemesInState(draft);
      return cloneValue(checkIn);
    });
  }

  async deleteMindCheckIn(id: string): Promise<void> {
    this.runAtomic((draft) => {
      draft.mindCheckIns.delete(id);
      syncThemesInState(draft);
      deleteOwnedAudio(draft.audio, "mind", id);
    });
  }

  async listMindThemes(): Promise<MindThemeRecord[]> {
    return Array.from(this.state.mindThemes.values(), (x) => cloneValue(x)).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
  }

  async putMindTheme(theme: MindThemeRecord): Promise<MindThemeRecord> {
    validateMindThemeRecord(theme);
    return this.runAtomic((draft) => {
      draft.mindThemes.set(theme.id, cloneValue(theme));
      return cloneValue(theme);
    });
  }

  async listTherapySessions(options?: { status?: VisitStatus }): Promise<TherapySessionRecord[]> {
    const all = Array.from(this.state.therapySessions.values());
    const filtered = options?.status ? all.filter((s) => s.status === options.status) : all;
    return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
  }

  async getTherapySession(id: string): Promise<TherapySessionRecord | undefined> {
    const found = this.state.therapySessions.get(id);
    return found ? cloneValue(found) : undefined;
  }

  async putTherapySession(session: TherapySessionRecord): Promise<TherapySessionRecord> {
    validateTherapySessionRecord(session);
    return this.runAtomic((draft) => {
      draft.therapySessions.set(session.id, cloneValue(session));
      return cloneValue(session);
    });
  }

  async deleteTherapySession(id: string): Promise<void> {
    this.runAtomic((draft) => {
      const session = draft.therapySessions.get(id);
      draft.therapySessions.delete(id);
      deleteOwnedAudio(draft.audio, "therapy", id, session?.audioId);
    });
  }

  async saveAudio(audio: AudioRecord): Promise<AudioRecord> {
    validateAudioRecord(audio);
    return this.runAtomic((draft) => {
      draft.audio.set(audio.id, cloneAudio(audio));
      return cloneAudio(audio);
    });
  }

  async getAudio(id: string): Promise<AudioRecord | undefined> {
    const found = this.state.audio.get(id);
    return found ? cloneAudio(found) : undefined;
  }

  async listAudioIds(): Promise<string[]> {
    return Array.from(this.state.audio.keys()).sort();
  }

  async deleteAudio(id: string): Promise<void> {
    this.runAtomic((draft) => {
      draft.audio.delete(id);
      for (const [visitId, visit] of draft.visits.entries()) {
        if (visit.audioId === id) {
          const { audioId: _removed, ...rest } = visit;
          void _removed;
          draft.visits.set(visitId, rest);
        }
      }
      for (const [sessionId, session] of draft.therapySessions.entries()) {
        if (session.audioId === id) {
          const { audioId: _removed, ...rest } = session;
          void _removed;
          draft.therapySessions.set(sessionId, rest);
        }
      }
    });
  }

  async saveVisitOutcome(input: SaveVisitOutcomeInput): Promise<void> {
    this.runAtomic((draft) => {
      validateVisitRecord(input.visit);
      draft.visits.set(input.visit.id, cloneValue(input.visit));
      for (const med of input.newMedicines ?? []) {
        validateMedicineRecord(med);
        draft.medicines.set(med.id, cloneValue(med));
      }
      for (const entry of input.newEntries ?? []) {
        validateBodyEntry(entry);
        draft.entries.set(entry.id, cloneValue(entry));
      }
      if (input.catchReport) {
        validateCatchReportRecord(input.catchReport);
        draft.catchReports.set(input.catchReport.id, cloneValue(input.catchReport));
      }
    });
  }

  async saveTherapyOutcome(input: SaveTherapyOutcomeInput): Promise<void> {
    this.runAtomic((draft) => {
      validateTherapySessionRecord(input.session);
      draft.therapySessions.set(input.session.id, cloneValue(input.session));
      if (input.newCheckIn) {
        validateMindCheckInRecord(input.newCheckIn);
        draft.mindCheckIns.set(input.newCheckIn.id, cloneValue(input.newCheckIn));
        syncThemesInState(draft);
      }
    });
  }
}

export function createMemoryStore(now?: string): HealthStore {
  return new MemoryStore(now);
}
