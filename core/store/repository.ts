import type {
  AllergyRecord,
  AudioRecord,
  BodyEntry,
  CatchReportRecord,
  HistoryDigest,
  HistoryDigestOptions,
  HistoryDigestScope,
  MedicineRecord,
  MindCheckInRecord,
  MindThemeRecord,
  ReportRecord,
  StoreExportV1,
  StoreLifecycle,
  StoreMeta,
  TherapySessionRecord,
  UserSettings,
  VisitBriefRecord,
  VisitQuestionRecord,
  VisitRecord,
  VisitStatus,
} from "./types";

export interface SaveVisitOutcomeInput {
  visit: VisitRecord;
  newMedicines?: readonly MedicineRecord[];
  newEntries?: readonly BodyEntry[];
  catchReport?: CatchReportRecord;
}

export interface SaveTherapyOutcomeInput {
  session: TherapySessionRecord;
  newCheckIn?: MindCheckInRecord;
}

export interface HealthStore {
  getVersion(): number;
  subscribe(listener: () => void): () => void;

  getMeta(): Promise<StoreMeta | null>;

  /** Seeds the sample profile on the very first run only. Concurrency-safe. */
  initialize(options?: { now?: string }): Promise<{ seeded: boolean; lifecycle: StoreLifecycle }>;
  /** Removes all health records and stored audio while preserving user settings. */
  startFresh(options?: { now?: string }): Promise<void>;
  /** Removes all health records and stored audio AND resets settings to defaults. */
  deleteEverything(options?: { now?: string }): Promise<void>;
  /** Replaces stored data with the deterministic sample profile built at `now`. */
  restoreSample(options?: { now?: string }): Promise<void>;
  /** Produces a versioned JSON export containing all health records and settings. */
  exportJson(options?: { now?: string }): Promise<StoreExportV1>;
  /** Builds a schema-valid API history digest scoped to either `"body"` or `"mind"`. */
  getHistoryDigest(scope: HistoryDigestScope, options?: HistoryDigestOptions): Promise<HistoryDigest>;

  getSettings(): Promise<UserSettings>;
  updateSettings(
    patch: Partial<Omit<UserSettings, "updatedAt">>,
    now?: string,
  ): Promise<UserSettings>;

  listEntries(): Promise<BodyEntry[]>;
  getEntry(id: string): Promise<BodyEntry | undefined>;
  putEntry(entry: BodyEntry): Promise<BodyEntry>;
  deleteEntry(id: string): Promise<void>;

  listReports(): Promise<ReportRecord[]>;
  getReport(id: string): Promise<ReportRecord | undefined>;
  putReport(report: ReportRecord): Promise<ReportRecord>;
  deleteReport(id: string): Promise<void>;

  listMedicines(options?: { activeOnly?: boolean }): Promise<MedicineRecord[]>;
  getMedicine(id: string): Promise<MedicineRecord | undefined>;
  putMedicine(medicine: MedicineRecord): Promise<MedicineRecord>;
  stopMedicine(id: string, stoppedAt: string, now?: string): Promise<MedicineRecord>;
  deleteMedicine(id: string): Promise<void>;

  listAllergies(): Promise<AllergyRecord[]>;
  getAllergy(id: string): Promise<AllergyRecord | undefined>;
  putAllergy(allergy: AllergyRecord): Promise<AllergyRecord>;
  deleteAllergy(id: string): Promise<void>;

  listVisits(options?: { status?: VisitStatus }): Promise<VisitRecord[]>;
  getVisit(id: string): Promise<VisitRecord | undefined>;
  putVisit(visit: VisitRecord): Promise<VisitRecord>;
  deleteVisit(id: string): Promise<void>;

  listVisitBriefs(visitId?: string): Promise<VisitBriefRecord[]>;
  getVisitBrief(id: string): Promise<VisitBriefRecord | undefined>;
  putVisitBrief(brief: VisitBriefRecord): Promise<VisitBriefRecord>;

  listVisitQuestions(visitId?: string): Promise<VisitQuestionRecord[]>;
  putVisitQuestion(question: VisitQuestionRecord): Promise<VisitQuestionRecord>;
  deleteVisitQuestion(id: string): Promise<void>;

  listCatchReports(visitId?: string): Promise<CatchReportRecord[]>;
  putCatchReport(report: CatchReportRecord): Promise<CatchReportRecord>;

  listMindCheckIns(): Promise<MindCheckInRecord[]>;
  getMindCheckIn(id: string): Promise<MindCheckInRecord | undefined>;
  /** Atomically saves a check-in and updates MindThemeRecord counts/dates. */
  saveMindCheckIn(checkIn: MindCheckInRecord): Promise<MindCheckInRecord>;
  deleteMindCheckIn(id: string): Promise<void>;

  listMindThemes(): Promise<MindThemeRecord[]>;
  putMindTheme(theme: MindThemeRecord): Promise<MindThemeRecord>;

  listTherapySessions(options?: { status?: VisitStatus }): Promise<TherapySessionRecord[]>;
  getTherapySession(id: string): Promise<TherapySessionRecord | undefined>;
  putTherapySession(session: TherapySessionRecord): Promise<TherapySessionRecord>;
  deleteTherapySession(id: string): Promise<void>;

  saveAudio(audio: AudioRecord): Promise<AudioRecord>;
  getAudio(id: string): Promise<AudioRecord | undefined>;
  listAudioIds(): Promise<string[]>;
  deleteAudio(id: string): Promise<void>;

  /** Atomically persists visit after-notes, newly heard prescriptions/entries, and catch report. */
  saveVisitOutcome(input: SaveVisitOutcomeInput): Promise<void>;
  /** Atomically persists therapy session after-notes and an optional reflection check-in. */
  saveTherapyOutcome(input: SaveTherapyOutcomeInput): Promise<void>;
}
