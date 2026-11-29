import Dexie, { type EntityTable, type Table } from "dexie";
import { isoSchema } from "@mentioned/core/contract";
import {
  buildHistoryDigest,
  buildSampleProfile,
  defaultSettings,
  isStoreError,
  recomputeMindThemes,
  STORE_EXPORT_FORMAT,
  STORE_EXPORT_VERSION,
  STORE_SCHEMA_VERSION,
  storeError,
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
  type AllergyRecord,
  type AudioRecord,
  type BodyEntry,
  type CatchReportRecord,
  type HealthStore,
  type HistoryDigest,
  type HistoryDigestOptions,
  type HistoryDigestScope,
  type MedicineRecord,
  type MindCheckInRecord,
  type MindThemeRecord,
  type ReportRecord,
  type SaveTherapyOutcomeInput,
  type SaveVisitOutcomeInput,
  type StoreExportV1,
  type StoreLifecycle,
  type StoreMeta,
  type TherapySessionRecord,
  type UserSettings,
  type VisitBriefRecord,
  type VisitQuestionRecord,
  type VisitRecord,
  type VisitStatus,
} from "@mentioned/core/store";

const DEFAULT_DB_NAME = "mentioned-health-store";

interface StoredSettingsRow extends UserSettings {
  id: "settings";
}

class MentionedDexieDb extends Dexie {
  meta!: EntityTable<StoreMeta, "id">;
  settings!: EntityTable<StoredSettingsRow, "id">;
  entries!: EntityTable<BodyEntry, "id">;
  reports!: EntityTable<ReportRecord, "id">;
  medicines!: EntityTable<MedicineRecord, "id">;
  allergies!: EntityTable<AllergyRecord, "id">;
  visits!: EntityTable<VisitRecord, "id">;
  visitBriefs!: EntityTable<VisitBriefRecord, "id">;
  visitQuestions!: EntityTable<VisitQuestionRecord, "id">;
  catchReports!: EntityTable<CatchReportRecord, "id">;
  mindCheckIns!: EntityTable<MindCheckInRecord, "id">;
  mindThemes!: EntityTable<MindThemeRecord, "id">;
  therapySessions!: EntityTable<TherapySessionRecord, "id">;
  audio!: EntityTable<AudioRecord, "id">;

  constructor(
    dbName: string,
    indexedDbOptions?: { indexedDB?: IDBFactory; IDBKeyRange?: typeof IDBKeyRange },
  ) {
    super(dbName, indexedDbOptions);
    this.version(STORE_SCHEMA_VERSION).stores({
      meta: "id",
      settings: "id",
      entries: "id, at, kind",
      reports: "id, at",
      medicines: "id, startedAt, stoppedAt, createdAt",
      allergies: "id, at",
      visits: "id, status, at",
      visitBriefs: "id, visitId, at",
      visitQuestions: "id, visitId, status, at",
      catchReports: "id, visitId, at",
      mindCheckIns: "id, at",
      mindThemes: "id, name, count",
      therapySessions: "id, status, at",
      audio: "id, ownerKind, ownerId, at",
    });
  }
}

export interface IndexedDbStoreOptions {
  dbName?: string;
  /** Explicit IDBFactory (use `null` to simulate unavailable IndexedDB in tests). */
  indexedDB?: IDBFactory | null;
  IDBKeyRange?: typeof IDBKeyRange;
}

function mapDexieError(err: unknown): never {
  if (isStoreError(err)) {
    throw err;
  }
  const name = err instanceof Error ? err.name : "";
  if (
    name === "MissingAPIError" ||
    name === "SecurityError" ||
    name === "InvalidStateError" ||
    name === "QuotaExceededError"
  ) {
    throw storeError("storage_unavailable", undefined, err);
  }
  if (
    name === "VersionError" ||
    name === "UpgradeError" ||
    name === "SchemaError" ||
    name === "DataError" ||
    name === "SyntaxError"
  ) {
    throw storeError("storage_corrupted", undefined, err);
  }
  throw storeError("transaction_failed", undefined, err);
}

function sortByIsoDesc<T>(items: T[], getAt: (item: T) => string, getId: (item: T) => string): T[] {
  return items.slice().sort((a, b) => {
    const diff = Date.parse(getAt(b)) - Date.parse(getAt(a));
    if (diff !== 0) return diff;
    return getId(a).localeCompare(getId(b));
  });
}

function validateMetaRow(meta: StoreMeta): void {
  if (
    meta.id !== "state" ||
    typeof meta.schemaVersion !== "number" ||
    !Number.isInteger(meta.schemaVersion) ||
    meta.schemaVersion > STORE_SCHEMA_VERSION ||
    (meta.lifecycle !== "uninitialized" &&
      meta.lifecycle !== "seeded" &&
      meta.lifecycle !== "cleared")
  ) {
    throw storeError("storage_corrupted");
  }
}

function stripSettingsRow(row: StoredSettingsRow): UserSettings {
  const { id: _id, ...settings } = row;
  void _id;
  return settings;
}

function normalizeAudioData(record: AudioRecord): AudioRecord {
  const raw = record.data as unknown;
  if (raw instanceof Uint8Array) {
    return { ...record, data: new Uint8Array(raw) };
  }
  if (raw instanceof ArrayBuffer) {
    return { ...record, data: new Uint8Array(raw) };
  }
  if (ArrayBuffer.isView(raw)) {
    return { ...record, data: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) };
  }
  throw storeError("storage_corrupted");
}

async function clearHealthTables(db: MentionedDexieDb): Promise<void> {
  await Promise.all([
    db.entries.clear(),
    db.reports.clear(),
    db.medicines.clear(),
    db.allergies.clear(),
    db.visits.clear(),
    db.visitBriefs.clear(),
    db.visitQuestions.clear(),
    db.catchReports.clear(),
    db.mindCheckIns.clear(),
    db.mindThemes.clear(),
    db.therapySessions.clear(),
    db.audio.clear(),
  ]);
}

async function countHealthRecords(db: MentionedDexieDb): Promise<number> {
  const counts = await Promise.all([
    db.entries.count(),
    db.reports.count(),
    db.medicines.count(),
    db.allergies.count(),
    db.visits.count(),
    db.visitBriefs.count(),
    db.visitQuestions.count(),
    db.catchReports.count(),
    db.mindCheckIns.count(),
    db.mindThemes.count(),
    db.therapySessions.count(),
    db.audio.count(),
  ]);
  return counts.reduce((sum, n) => sum + n, 0);
}

async function syncThemesInDb(db: MentionedDexieDb): Promise<void> {
  const [checkIns, existingThemes] = await Promise.all([
    db.mindCheckIns.toArray(),
    db.mindThemes.toArray(),
  ]);
  const rebuilt = recomputeMindThemes(checkIns, existingThemes);
  for (const theme of rebuilt) {
    validateMindThemeRecord(theme);
  }
  await db.mindThemes.clear();
  if (rebuilt.length > 0) {
    await db.mindThemes.bulkPut(rebuilt);
  }
}

async function deleteOwnedAudioFromDb(
  db: MentionedDexieDb,
  ownerKind: AudioRecord["ownerKind"],
  ownerId: string,
  referencedAudioId?: string,
): Promise<void> {
  const owned = await db.audio.where("ownerId").equals(ownerId).toArray();
  const ids = owned.filter((a) => a.ownerKind === ownerKind).map((a) => a.id);
  if (referencedAudioId !== undefined && !ids.includes(referencedAudioId)) {
    ids.push(referencedAudioId);
  }
  if (ids.length > 0) {
    await db.audio.bulkDelete(ids);
  }
}

export class IndexedDbStore implements HealthStore {
  private readonly dbName: string;
  private readonly idbFactory: IDBFactory | null | undefined;
  private readonly idbKeyRange: typeof IDBKeyRange | undefined;
  private db: MentionedDexieDb | null = null;
  private openPromise: Promise<MentionedDexieDb> | null = null;
  private initInFlight: Promise<{ seeded: boolean; lifecycle: StoreLifecycle }> | null = null;
  private version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(options?: IndexedDbStoreOptions) {
    this.dbName = options?.dbName ?? DEFAULT_DB_NAME;
    this.idbFactory = options?.indexedDB;
    this.idbKeyRange = options?.IDBKeyRange;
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

  private resolveFactory(): { indexedDB: IDBFactory; IDBKeyRange?: typeof IDBKeyRange } {
    if (this.idbFactory === null) {
      throw storeError("storage_unavailable");
    }
    const factory =
      this.idbFactory ??
      (typeof globalThis !== "undefined"
        ? (globalThis as { indexedDB?: IDBFactory }).indexedDB
        : undefined);
    if (!factory) {
      throw storeError("storage_unavailable");
    }
    const keyRange =
      this.idbKeyRange ??
      (typeof globalThis !== "undefined"
        ? (globalThis as { IDBKeyRange?: typeof IDBKeyRange }).IDBKeyRange
        : undefined);
    return keyRange ? { indexedDB: factory, IDBKeyRange: keyRange } : { indexedDB: factory };
  }

  private async getDb(): Promise<MentionedDexieDb> {
    if (this.db && this.db.isOpen()) {
      return this.db;
    }
    if (this.openPromise) {
      return this.openPromise;
    }
    this.openPromise = (async () => {
      const idbOpts = this.resolveFactory();
      try {
        if (typeof idbOpts.indexedDB.databases === "function") {
          const existingDbs = await idbOpts.indexedDB.databases();
          const existingDb = existingDbs.find((d) => d.name === this.dbName);
          if (
            existingDb &&
            typeof existingDb.version === "number" &&
            existingDb.version > STORE_SCHEMA_VERSION * 10
          ) {
            throw storeError("storage_corrupted");
          }
        }
      } catch (err) {
        mapDexieError(err);
      }

      const instance = new MentionedDexieDb(this.dbName, idbOpts);
      instance.on("blocked", () => {
        // Blocked upgrades are surfaced when open rejects or times out.
      });
      try {
        await instance.open();
        this.db = instance;
        return instance;
      } catch (err) {
        instance.close();
        mapDexieError(err);
      }
    })();

    try {
      return await this.openPromise;
    } finally {
      this.openPromise = null;
    }
  }

  private allTables(db: MentionedDexieDb): Table[] {
    return [
      db.meta,
      db.settings,
      db.entries,
      db.reports,
      db.medicines,
      db.allergies,
      db.visits,
      db.visitBriefs,
      db.visitQuestions,
      db.catchReports,
      db.mindCheckIns,
      db.mindThemes,
      db.therapySessions,
      db.audio,
    ];
  }

  private async runRead<T>(fn: (db: MentionedDexieDb) => Promise<T>): Promise<T> {
    const db = await this.getDb();
    try {
      return await fn(db);
    } catch (err) {
      mapDexieError(err);
    }
  }

  private async runWrite<T>(
    tables: (db: MentionedDexieDb) => Table[],
    fn: (db: MentionedDexieDb) => Promise<T>,
  ): Promise<T> {
    const db = await this.getDb();
    try {
      const result = await db.transaction("rw", tables(db), () => fn(db));
      this.notify();
      return result;
    } catch (err) {
      mapDexieError(err);
    }
  }

  async getMeta(): Promise<StoreMeta | null> {
    return this.runRead(async (db) => {
      const row = await db.meta.get("state");
      if (!row) return null;
      validateMetaRow(row);
      return row;
    });
  }

  async initialize(options?: { now?: string }): Promise<{ seeded: boolean; lifecycle: StoreLifecycle }> {
    if (this.initInFlight) {
      return this.initInFlight;
    }
    this.initInFlight = (async () => {
      const now = options?.now ?? new Date().toISOString();
      if (!isoSchema.safeParse(now).success) {
        throw storeError("validation_failed", "Invalid timestamp.");
      }

      const db = await this.getDb();
      let seededNow = false;
      let finalLifecycle: StoreLifecycle = "seeded";

      try {
        await db.transaction("rw", this.allTables(db), async () => {
          const existingMeta = await db.meta.get("state");
          if (existingMeta) {
            validateMetaRow(existingMeta);
            if (existingMeta.lifecycle !== "uninitialized") {
              finalLifecycle = existingMeta.lifecycle;
              seededNow = false;
              return;
            }
          }

          const existingCount = await countHealthRecords(db);
          if (existingCount > 0) {
            // Never silently wipe or re-seed pre-existing records when meta is missing/uninitialized
            throw storeError("storage_corrupted");
          }

          const sample = buildSampleProfile(now);
          await db.settings.put({ id: "settings", ...sample.settings });
          await Promise.all([
            db.entries.bulkPut(sample.data.entries),
            db.reports.bulkPut(sample.data.reports),
            db.medicines.bulkPut(sample.data.medicines),
            db.allergies.bulkPut(sample.data.allergies),
            db.visits.bulkPut(sample.data.visits),
            db.visitBriefs.bulkPut(sample.data.visitBriefs),
            db.visitQuestions.bulkPut(sample.data.visitQuestions),
            db.catchReports.bulkPut(sample.data.catchReports),
            db.mindCheckIns.bulkPut(sample.data.mindCheckIns),
            db.mindThemes.bulkPut(sample.data.mindThemes),
            db.therapySessions.bulkPut(sample.data.therapySessions),
          ]);
          await db.meta.put({
            id: "state",
            schemaVersion: STORE_SCHEMA_VERSION,
            lifecycle: "seeded",
            seededAt: now,
            updatedAt: now,
          });
          seededNow = true;
          finalLifecycle = "seeded";
        });
      } catch (err) {
        mapDexieError(err);
      }

      if (seededNow) {
        this.notify();
      }
      return { seeded: seededNow, lifecycle: finalLifecycle };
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
    await this.runWrite(
      (db) => this.allTables(db),
      async (db) => {
        await clearHealthTables(db);
        const existingSettings = await db.settings.get("settings");
        if (!existingSettings) {
          await db.settings.put({ id: "settings", ...defaultSettings(now) });
        }
        await db.meta.put({
          id: "state",
          schemaVersion: STORE_SCHEMA_VERSION,
          lifecycle: "cleared",
          updatedAt: now,
        });
      },
    );
  }

  async deleteEverything(options?: { now?: string }): Promise<void> {
    const now = options?.now ?? new Date().toISOString();
    if (!isoSchema.safeParse(now).success) {
      throw storeError("validation_failed", "Invalid timestamp.");
    }
    await this.runWrite(
      (db) => this.allTables(db),
      async (db) => {
        await clearHealthTables(db);
        await db.settings.put({ id: "settings", ...defaultSettings(now) });
        await db.meta.put({
          id: "state",
          schemaVersion: STORE_SCHEMA_VERSION,
          lifecycle: "cleared",
          updatedAt: now,
        });
      },
    );
  }

  async restoreSample(options?: { now?: string }): Promise<void> {
    const now = options?.now ?? new Date().toISOString();
    const sample = buildSampleProfile(now);
    await this.runWrite(
      (db) => this.allTables(db),
      async (db) => {
        await clearHealthTables(db);
        await db.settings.put({ id: "settings", ...sample.settings });
        await Promise.all([
          db.entries.bulkPut(sample.data.entries),
          db.reports.bulkPut(sample.data.reports),
          db.medicines.bulkPut(sample.data.medicines),
          db.allergies.bulkPut(sample.data.allergies),
          db.visits.bulkPut(sample.data.visits),
          db.visitBriefs.bulkPut(sample.data.visitBriefs),
          db.visitQuestions.bulkPut(sample.data.visitQuestions),
          db.catchReports.bulkPut(sample.data.catchReports),
          db.mindCheckIns.bulkPut(sample.data.mindCheckIns),
          db.mindThemes.bulkPut(sample.data.mindThemes),
          db.therapySessions.bulkPut(sample.data.therapySessions),
        ]);
        await db.meta.put({
          id: "state",
          schemaVersion: STORE_SCHEMA_VERSION,
          lifecycle: "seeded",
          seededAt: now,
          updatedAt: now,
        });
      },
    );
  }

  async exportJson(options?: { now?: string }): Promise<StoreExportV1> {
    const exportedAt = options?.now ?? new Date().toISOString();
    if (!isoSchema.safeParse(exportedAt).success) {
      throw storeError("validation_failed", "Invalid timestamp.");
    }
    return this.runRead(async (db) => {
      const [
        settingsRow,
        entries,
        reports,
        medicines,
        allergies,
        visits,
        visitBriefs,
        visitQuestions,
        catchReports,
        mindCheckIns,
        mindThemes,
        therapySessions,
      ] = await Promise.all([
        db.settings.get("settings"),
        db.entries.toArray(),
        db.reports.toArray(),
        db.medicines.toArray(),
        db.allergies.toArray(),
        db.visits.toArray(),
        db.visitBriefs.toArray(),
        db.visitQuestions.toArray(),
        db.catchReports.toArray(),
        db.mindCheckIns.toArray(),
        db.mindThemes.toArray(),
        db.therapySessions.toArray(),
      ]);

      const settings = settingsRow ? stripSettingsRow(settingsRow) : defaultSettings(exportedAt);
      return {
        format: STORE_EXPORT_FORMAT,
        version: STORE_EXPORT_VERSION,
        exportedAt,
        settings,
        data: {
          entries: sortByIsoDesc(entries, (x) => x.at, (x) => x.id),
          medicines: sortByIsoDesc(medicines, (x) => x.startedAt ?? x.createdAt, (x) => x.id),
          allergies: sortByIsoDesc(allergies, (x) => x.at, (x) => x.id),
          reports: sortByIsoDesc(reports, (x) => x.at, (x) => x.id),
          visits: sortByIsoDesc(visits, (x) => x.at, (x) => x.id),
          visitBriefs: sortByIsoDesc(visitBriefs, (x) => x.at, (x) => x.id),
          visitQuestions: sortByIsoDesc(visitQuestions, (x) => x.at, (x) => x.id),
          catchReports: sortByIsoDesc(catchReports, (x) => x.at, (x) => x.id),
          mindCheckIns: sortByIsoDesc(mindCheckIns, (x) => x.at, (x) => x.id),
          mindThemes: mindThemes.slice().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
          therapySessions: sortByIsoDesc(therapySessions, (x) => x.at, (x) => x.id),
        },
      };
    });
  }

  async getHistoryDigest(scope: HistoryDigestScope, options?: HistoryDigestOptions): Promise<HistoryDigest> {
    return this.runRead(async (db) => {
      const [entries, reports, medicines, allergies, visits, mindCheckIns] = await Promise.all([
        db.entries.toArray(),
        db.reports.toArray(),
        db.medicines.toArray(),
        db.allergies.toArray(),
        db.visits.toArray(),
        db.mindCheckIns.toArray(),
      ]);
      return buildHistoryDigest(
        { entries, reports, medicines, allergies, visits, mindCheckIns },
        scope,
        options,
      );
    });
  }

  async getSettings(): Promise<UserSettings> {
    return this.runRead(async (db) => {
      const row = await db.settings.get("settings");
      if (!row) return defaultSettings();
      const settings = stripSettingsRow(row);
      try {
        validateUserSettings(settings);
      } catch (err) {
        throw storeError("storage_corrupted", undefined, err);
      }
      return settings;
    });
  }

  async updateSettings(
    patch: Partial<Omit<UserSettings, "updatedAt">>,
    now = new Date().toISOString(),
  ): Promise<UserSettings> {
    return this.runWrite(
      (db) => [db.settings],
      async (db) => {
        const existing = await db.settings.get("settings");
        const base = existing ? stripSettingsRow(existing) : defaultSettings(now);
        const next: UserSettings = { ...base, ...patch, updatedAt: now };
        validateUserSettings(next);
        await db.settings.put({ id: "settings", ...next });
        return next;
      },
    );
  }

  async listEntries(): Promise<BodyEntry[]> {
    return this.runRead(async (db) => sortByIsoDesc(await db.entries.toArray(), (x) => x.at, (x) => x.id));
  }

  async getEntry(id: string): Promise<BodyEntry | undefined> {
    return this.runRead((db) => db.entries.get(id));
  }

  async putEntry(entry: BodyEntry): Promise<BodyEntry> {
    validateBodyEntry(entry);
    return this.runWrite(
      (db) => [db.entries],
      async (db) => {
        await db.entries.put(entry);
        return entry;
      },
    );
  }

  async deleteEntry(id: string): Promise<void> {
    await this.runWrite(
      (db) => [db.entries, db.audio],
      async (db) => {
        await db.entries.delete(id);
        await deleteOwnedAudioFromDb(db, "tell", id);
      },
    );
  }

  async listReports(): Promise<ReportRecord[]> {
    return this.runRead(async (db) => sortByIsoDesc(await db.reports.toArray(), (x) => x.at, (x) => x.id));
  }

  async getReport(id: string): Promise<ReportRecord | undefined> {
    return this.runRead((db) => db.reports.get(id));
  }

  async putReport(report: ReportRecord): Promise<ReportRecord> {
    validateReportRecord(report);
    return this.runWrite(
      (db) => [db.reports],
      async (db) => {
        await db.reports.put(report);
        return report;
      },
    );
  }

  async deleteReport(id: string): Promise<void> {
    await this.runWrite(
      (db) => [db.reports, db.audio],
      async (db) => {
        await db.reports.delete(id);
        await deleteOwnedAudioFromDb(db, "tell", id);
      },
    );
  }

  async listMedicines(options?: { activeOnly?: boolean }): Promise<MedicineRecord[]> {
    return this.runRead(async (db) => {
      const all = await db.medicines.toArray();
      const filtered = options?.activeOnly ? all.filter((m) => m.stoppedAt === undefined) : all;
      return sortByIsoDesc(filtered, (x) => x.startedAt ?? x.createdAt, (x) => x.id);
    });
  }

  async getMedicine(id: string): Promise<MedicineRecord | undefined> {
    return this.runRead((db) => db.medicines.get(id));
  }

  async putMedicine(medicine: MedicineRecord): Promise<MedicineRecord> {
    validateMedicineRecord(medicine);
    return this.runWrite(
      (db) => [db.medicines],
      async (db) => {
        await db.medicines.put(medicine);
        return medicine;
      },
    );
  }

  async stopMedicine(
    id: string,
    stoppedAt: string,
    now = new Date().toISOString(),
  ): Promise<MedicineRecord> {
    return this.runWrite(
      (db) => [db.medicines],
      async (db) => {
        const existing = await db.medicines.get(id);
        if (!existing) throw storeError("not_found", "Medicine not found.");
        const updated: MedicineRecord = { ...existing, stoppedAt, updatedAt: now };
        validateMedicineRecord(updated);
        await db.medicines.put(updated);
        return updated;
      },
    );
  }

  async deleteMedicine(id: string): Promise<void> {
    await this.runWrite((db) => [db.medicines], (db) => db.medicines.delete(id));
  }

  async listAllergies(): Promise<AllergyRecord[]> {
    return this.runRead(async (db) => sortByIsoDesc(await db.allergies.toArray(), (x) => x.at, (x) => x.id));
  }

  async getAllergy(id: string): Promise<AllergyRecord | undefined> {
    return this.runRead((db) => db.allergies.get(id));
  }

  async putAllergy(allergy: AllergyRecord): Promise<AllergyRecord> {
    validateAllergyRecord(allergy);
    return this.runWrite(
      (db) => [db.allergies],
      async (db) => {
        await db.allergies.put(allergy);
        return allergy;
      },
    );
  }

  async deleteAllergy(id: string): Promise<void> {
    await this.runWrite((db) => [db.allergies], (db) => db.allergies.delete(id));
  }

  async listVisits(options?: { status?: VisitStatus }): Promise<VisitRecord[]> {
    return this.runRead(async (db) => {
      const all = await db.visits.toArray();
      const filtered = options?.status ? all.filter((v) => v.status === options.status) : all;
      return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
    });
  }

  async getVisit(id: string): Promise<VisitRecord | undefined> {
    return this.runRead((db) => db.visits.get(id));
  }

  async putVisit(visit: VisitRecord): Promise<VisitRecord> {
    validateVisitRecord(visit);
    return this.runWrite(
      (db) => [db.visits],
      async (db) => {
        await db.visits.put(visit);
        return visit;
      },
    );
  }

  async deleteVisit(id: string): Promise<void> {
    await this.runWrite(
      (db) => [db.visits, db.visitBriefs, db.visitQuestions, db.catchReports, db.audio],
      async (db) => {
        const visit = await db.visits.get(id);
        await db.visits.delete(id);
        const [briefs, questions, reports] = await Promise.all([
          db.visitBriefs.where("visitId").equals(id).primaryKeys(),
          db.visitQuestions.where("visitId").equals(id).primaryKeys(),
          db.catchReports.where("visitId").equals(id).primaryKeys(),
        ]);
        if (briefs.length > 0) await db.visitBriefs.bulkDelete(briefs);
        if (questions.length > 0) await db.visitQuestions.bulkDelete(questions);
        if (reports.length > 0) await db.catchReports.bulkDelete(reports);
        await deleteOwnedAudioFromDb(db, "visit", id, visit?.audioId);
      },
    );
  }

  async listVisitBriefs(visitId?: string): Promise<VisitBriefRecord[]> {
    return this.runRead(async (db) => {
      const all = await db.visitBriefs.toArray();
      const filtered = visitId ? all.filter((b) => b.visitId === visitId) : all;
      return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
    });
  }

  async getVisitBrief(id: string): Promise<VisitBriefRecord | undefined> {
    return this.runRead((db) => db.visitBriefs.get(id));
  }

  async putVisitBrief(brief: VisitBriefRecord): Promise<VisitBriefRecord> {
    validateVisitBriefRecord(brief);
    return this.runWrite(
      (db) => [db.visitBriefs],
      async (db) => {
        await db.visitBriefs.put(brief);
        return brief;
      },
    );
  }

  async listVisitQuestions(visitId?: string): Promise<VisitQuestionRecord[]> {
    return this.runRead(async (db) => {
      const all = await db.visitQuestions.toArray();
      const filtered = visitId ? all.filter((q) => q.visitId === visitId) : all;
      return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
    });
  }

  async putVisitQuestion(question: VisitQuestionRecord): Promise<VisitQuestionRecord> {
    validateVisitQuestionRecord(question);
    return this.runWrite(
      (db) => [db.visitQuestions],
      async (db) => {
        await db.visitQuestions.put(question);
        return question;
      },
    );
  }

  async deleteVisitQuestion(id: string): Promise<void> {
    await this.runWrite((db) => [db.visitQuestions], (db) => db.visitQuestions.delete(id));
  }

  async listCatchReports(visitId?: string): Promise<CatchReportRecord[]> {
    return this.runRead(async (db) => {
      const all = await db.catchReports.toArray();
      const filtered = visitId ? all.filter((r) => r.visitId === visitId) : all;
      return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
    });
  }

  async putCatchReport(report: CatchReportRecord): Promise<CatchReportRecord> {
    validateCatchReportRecord(report);
    return this.runWrite(
      (db) => [db.catchReports],
      async (db) => {
        await db.catchReports.put(report);
        return report;
      },
    );
  }

  async listMindCheckIns(): Promise<MindCheckInRecord[]> {
    return this.runRead(async (db) =>
      sortByIsoDesc(await db.mindCheckIns.toArray(), (x) => x.at, (x) => x.id),
    );
  }

  async getMindCheckIn(id: string): Promise<MindCheckInRecord | undefined> {
    return this.runRead((db) => db.mindCheckIns.get(id));
  }

  async saveMindCheckIn(checkIn: MindCheckInRecord): Promise<MindCheckInRecord> {
    validateMindCheckInRecord(checkIn);
    return this.runWrite(
      (db) => [db.mindCheckIns, db.mindThemes],
      async (db) => {
        await db.mindCheckIns.put(checkIn);
        await syncThemesInDb(db);
        return checkIn;
      },
    );
  }

  async deleteMindCheckIn(id: string): Promise<void> {
    await this.runWrite(
      (db) => [db.mindCheckIns, db.mindThemes, db.audio],
      async (db) => {
        await db.mindCheckIns.delete(id);
        await syncThemesInDb(db);
        await deleteOwnedAudioFromDb(db, "mind", id);
      },
    );
  }

  async listMindThemes(): Promise<MindThemeRecord[]> {
    return this.runRead(async (db) => {
      const all = await db.mindThemes.toArray();
      return all.slice().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    });
  }

  async putMindTheme(theme: MindThemeRecord): Promise<MindThemeRecord> {
    validateMindThemeRecord(theme);
    return this.runWrite(
      (db) => [db.mindThemes],
      async (db) => {
        await db.mindThemes.put(theme);
        return theme;
      },
    );
  }

  async listTherapySessions(options?: { status?: VisitStatus }): Promise<TherapySessionRecord[]> {
    return this.runRead(async (db) => {
      const all = await db.therapySessions.toArray();
      const filtered = options?.status ? all.filter((s) => s.status === options.status) : all;
      return sortByIsoDesc(filtered, (x) => x.at, (x) => x.id);
    });
  }

  async getTherapySession(id: string): Promise<TherapySessionRecord | undefined> {
    return this.runRead((db) => db.therapySessions.get(id));
  }

  async putTherapySession(session: TherapySessionRecord): Promise<TherapySessionRecord> {
    validateTherapySessionRecord(session);
    return this.runWrite(
      (db) => [db.therapySessions],
      async (db) => {
        await db.therapySessions.put(session);
        return session;
      },
    );
  }

  async deleteTherapySession(id: string): Promise<void> {
    await this.runWrite(
      (db) => [db.therapySessions, db.audio],
      async (db) => {
        const session = await db.therapySessions.get(id);
        await db.therapySessions.delete(id);
        await deleteOwnedAudioFromDb(db, "therapy", id, session?.audioId);
      },
    );
  }

  async saveAudio(audio: AudioRecord): Promise<AudioRecord> {
    validateAudioRecord(audio);
    const toStore: AudioRecord = { ...audio, data: new Uint8Array(audio.data) };
    return this.runWrite(
      (db) => [db.audio],
      async (db) => {
        await db.audio.put(toStore);
        return normalizeAudioData(toStore);
      },
    );
  }

  async getAudio(id: string): Promise<AudioRecord | undefined> {
    return this.runRead(async (db) => {
      const found = await db.audio.get(id);
      return found ? normalizeAudioData(found) : undefined;
    });
  }

  async listAudioIds(): Promise<string[]> {
    return this.runRead(async (db) => {
      const keys = await db.audio.toCollection().primaryKeys();
      return keys.slice().sort();
    });
  }

  async deleteAudio(id: string): Promise<void> {
    await this.runWrite(
      (db) => [db.audio, db.visits, db.therapySessions],
      async (db) => {
        await db.audio.delete(id);
        const visits = await db.visits.toArray();
        for (const visit of visits) {
          if (visit.audioId === id) {
            const { audioId: _removed, ...rest } = visit;
            void _removed;
            await db.visits.put(rest);
          }
        }
        const sessions = await db.therapySessions.toArray();
        for (const session of sessions) {
          if (session.audioId === id) {
            const { audioId: _removed, ...rest } = session;
            void _removed;
            await db.therapySessions.put(rest);
          }
        }
      },
    );
  }

  async saveVisitOutcome(input: SaveVisitOutcomeInput): Promise<void> {
    await this.runWrite(
      (db) => [db.visits, db.medicines, db.entries, db.catchReports],
      async (db) => {
        validateVisitRecord(input.visit);
        await db.visits.put(input.visit);
        for (const med of input.newMedicines ?? []) {
          validateMedicineRecord(med);
          await db.medicines.put(med);
        }
        for (const entry of input.newEntries ?? []) {
          validateBodyEntry(entry);
          await db.entries.put(entry);
        }
        if (input.catchReport) {
          validateCatchReportRecord(input.catchReport);
          await db.catchReports.put(input.catchReport);
        }
      },
    );
  }

  async saveTherapyOutcome(input: SaveTherapyOutcomeInput): Promise<void> {
    await this.runWrite(
      (db) => [db.therapySessions, db.mindCheckIns, db.mindThemes],
      async (db) => {
        validateTherapySessionRecord(input.session);
        await db.therapySessions.put(input.session);
        if (input.newCheckIn) {
          validateMindCheckInRecord(input.newCheckIn);
          await db.mindCheckIns.put(input.newCheckIn);
          await syncThemesInDb(db);
        }
      },
    );
  }
}

export function createIndexedDbStore(options?: IndexedDbStoreOptions): HealthStore {
  return new IndexedDbStore(options);
}
