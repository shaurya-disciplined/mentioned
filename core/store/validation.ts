import {
  ERROR_MESSAGE_MAX_CHARS,
  ERROR_MESSAGES,
  RETRY_AFTER_MAX_SECONDS,
  VISIT_MAX_MS,
  idSchema,
  isoSchema,
  languageSchema,
} from "../contract";
import { storeError } from "./errors";
import type {
  AllergyRecord,
  AudioRecord,
  BodyEntry,
  CatchReportRecord,
  ConfirmedAfterVisit,
  MedicineRecord,
  MindCheckInRecord,
  MindThemeRecord,
  ReportRecord,
  TherapySessionRecord,
  UserSettings,
  VisitBriefRecord,
  VisitQuestionRecord,
  VisitRecord,
  VisitUncertainRange,
} from "./types";

function assertId(value: unknown, field: string): void {
  if (typeof value !== "string" || !idSchema.safeParse(value).success) {
    throw storeError("validation_failed", `Invalid ${field}.`);
  }
}

function assertIso(value: unknown, field: string): void {
  if (typeof value !== "string" || !isoSchema.safeParse(value).success) {
    throw storeError("validation_failed", `Invalid ${field}.`);
  }
}

function assertNonEmptyString(value: unknown, field: string): void {
  if (typeof value !== "string" || value.trim().length === 0 || value.includes("\u0000")) {
    throw storeError("validation_failed", `Invalid ${field}.`);
  }
}

function assertOptionalString(value: unknown, field: string): void {
  if (value !== undefined && (typeof value !== "string" || value.includes("\u0000"))) {
    throw storeError("validation_failed", `Invalid ${field}.`);
  }
}

function assertOptionalConversation(value: unknown, field: string): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) throw storeError("validation_failed", `Invalid ${field}.`);
  for (const turn of value as unknown[]) {
    const item = turn as { role?: unknown; text?: unknown } | null;
    if (!item || (item.role !== "user" && item.role !== "assistant")) {
      throw storeError("validation_failed", `Invalid ${field}.`);
    }
    if (typeof item.text !== "string" || item.text.includes("\u0000")) {
      throw storeError("validation_failed", `Invalid ${field}.`);
    }
  }
}

function assertUncertainRange(range: VisitUncertainRange, index: number): void {
  const field = `visit.uncertainRanges[${index}]`;
  if (!range || typeof range !== "object") {
    throw storeError("validation_failed", `Invalid ${field}.`);
  }
  if (!Number.isInteger(range.segmentIndex) || range.segmentIndex < 0 || range.segmentIndex > 10_000) {
    throw storeError("validation_failed", `Invalid ${field}.segmentIndex.`);
  }
  if (
    typeof range.startMs !== "number" ||
    !Number.isFinite(range.startMs) ||
    range.startMs < 0 ||
    range.startMs > VISIT_MAX_MS
  ) {
    throw storeError("validation_failed", `Invalid ${field}.startMs.`);
  }
  if (
    typeof range.endMs !== "number" ||
    !Number.isFinite(range.endMs) ||
    range.endMs < range.startMs ||
    range.endMs > VISIT_MAX_MS
  ) {
    throw storeError("validation_failed", `Invalid ${field}.endMs.`);
  }
  if (typeof range.usedLiveFallback !== "boolean") {
    throw storeError("validation_failed", `Invalid ${field}.usedLiveFallback.`);
  }
  if (range.emptyFullPass !== undefined && typeof range.emptyFullPass !== "boolean") {
    throw storeError("validation_failed", `Invalid ${field}.emptyFullPass.`);
  }
  const needsErrorReason =
    !range.emptyFullPass || range.reasonCode !== undefined || range.reasonMessage !== undefined;
  if (needsErrorReason) {
    if (!range.reasonCode || !(range.reasonCode in ERROR_MESSAGES)) {
      throw storeError("validation_failed", `Invalid ${field}.reasonCode.`);
    }
    if (
      typeof range.reasonMessage !== "string" ||
      range.reasonMessage.length === 0 ||
      range.reasonMessage.length > ERROR_MESSAGE_MAX_CHARS ||
      range.reasonMessage.includes("\u0000")
    ) {
      throw storeError("validation_failed", `Invalid ${field}.reasonMessage.`);
    }
  }
  if (range.retryAfterSeconds !== undefined) {
    if (
      !Number.isInteger(range.retryAfterSeconds) ||
      range.retryAfterSeconds < 0 ||
      range.retryAfterSeconds > RETRY_AFTER_MAX_SECONDS
    ) {
      throw storeError("validation_failed", `Invalid ${field}.retryAfterSeconds.`);
    }
  }
}

export function validateBodyEntry(entry: BodyEntry): void {
  assertId(entry.id, "entry.id");
  assertIso(entry.at, "entry.at");
  if (entry.kind !== "symptom" && entry.kind !== "other") {
    throw storeError("validation_failed", "Invalid entry.kind.");
  }
  assertNonEmptyString(entry.title, "entry.title");
  assertOptionalString(entry.onsetAsSaid, "entry.onsetAsSaid");
  assertOptionalString(entry.severityAsSaid, "entry.severityAsSaid");
  assertOptionalString(entry.betterWorseAsSaid, "entry.betterWorseAsSaid");
  assertOptionalString(entry.notes, "entry.notes");
  assertOptionalConversation(entry.conversation, "entry.conversation");
  assertIso(entry.createdAt, "entry.createdAt");
  assertIso(entry.updatedAt, "entry.updatedAt");
}

export function validateReportRecord(report: ReportRecord): void {
  assertId(report.id, "report.id");
  assertIso(report.at, "report.at");
  assertNonEmptyString(report.title, "report.title");
  assertOptionalString(report.sourceAsSaid, "report.sourceAsSaid");
  assertOptionalString(report.notes, "report.notes");
  assertOptionalConversation(report.conversation, "report.conversation");
  assertIso(report.createdAt, "report.createdAt");
  assertIso(report.updatedAt, "report.updatedAt");
}

export function validateMedicineRecord(medicine: MedicineRecord): void {
  assertId(medicine.id, "medicine.id");
  assertNonEmptyString(medicine.phraseAsSaid, "medicine.phraseAsSaid");
  assertNonEmptyString(medicine.name, "medicine.name");
  assertOptionalString(medicine.doseAsSaid, "medicine.doseAsSaid");
  assertOptionalString(medicine.timingAsSaid, "medicine.timingAsSaid");
  if (medicine.startedAt !== undefined) assertIso(medicine.startedAt, "medicine.startedAt");
  if (medicine.stoppedAt !== undefined) assertIso(medicine.stoppedAt, "medicine.stoppedAt");
  assertOptionalString(medicine.notes, "medicine.notes");
  if (medicine.origin !== "user" && medicine.origin !== "visit") {
    throw storeError("validation_failed", "Invalid medicine.origin.");
  }
  if (medicine.visitId !== undefined) assertId(medicine.visitId, "medicine.visitId");
  assertIso(medicine.createdAt, "medicine.createdAt");
  assertIso(medicine.updatedAt, "medicine.updatedAt");
}

export function validateAllergyRecord(allergy: AllergyRecord): void {
  assertId(allergy.id, "allergy.id");
  assertIso(allergy.at, "allergy.at");
  assertNonEmptyString(allergy.substance, "allergy.substance");
  assertOptionalString(allergy.reactionAsSaid, "allergy.reactionAsSaid");
  assertOptionalString(allergy.notes, "allergy.notes");
  assertOptionalConversation(allergy.conversation, "allergy.conversation");
  assertIso(allergy.createdAt, "allergy.createdAt");
  assertIso(allergy.updatedAt, "allergy.updatedAt");
}

export function validateVisitRecord(visit: VisitRecord): void {
  assertId(visit.id, "visit.id");
  if (visit.status !== "planned" && visit.status !== "in_progress" && visit.status !== "completed") {
    throw storeError("validation_failed", "Invalid visit.status.");
  }
  assertIso(visit.at, "visit.at");
  if (visit.scheduledAt !== undefined) assertIso(visit.scheduledAt, "visit.scheduledAt");
  assertNonEmptyString(visit.title, "visit.title");
  assertOptionalString(visit.doctorOrClinicAsSaid, "visit.doctorOrClinicAsSaid");
  if (typeof visit.consentGiven !== "boolean") {
    throw storeError("validation_failed", "Invalid visit.consentGiven.");
  }
  if (visit.consentAt !== undefined) assertIso(visit.consentAt, "visit.consentAt");
  if (!Array.isArray(visit.transcriptSegments)) {
    throw storeError("validation_failed", "Invalid visit.transcriptSegments.");
  }
  if (visit.uncertainRanges !== undefined) {
    if (!Array.isArray(visit.uncertainRanges)) {
      throw storeError("validation_failed", "Invalid visit.uncertainRanges.");
    }
    visit.uncertainRanges.forEach((range, index) => assertUncertainRange(range, index));
  }
  if (
    visit.hasUntranscribedParts !== undefined &&
    typeof visit.hasUntranscribedParts !== "boolean"
  ) {
    throw storeError("validation_failed", "Invalid visit.hasUntranscribedParts.");
  }
  if (visit.usedLiveFallback !== undefined && typeof visit.usedLiveFallback !== "boolean") {
    throw storeError("validation_failed", "Invalid visit.usedLiveFallback.");
  }
  if (visit.crisisDetected !== undefined && typeof visit.crisisDetected !== "boolean") {
    throw storeError("validation_failed", "Invalid visit.crisisDetected.");
  }
  assertOptionalString(visit.afterNotes, "visit.afterNotes");
  assertConfirmedAfter(visit.afterConfirmed);
  assertResearchResults(visit.researchResults);
  if (visit.audioId !== undefined) assertId(visit.audioId, "visit.audioId");
  assertIso(visit.createdAt, "visit.createdAt");
  assertIso(visit.updatedAt, "visit.updatedAt");
}

function assertQuoted(text: unknown, quote: unknown, field: string): void {
  assertNonEmptyString(text, `${field}.text`);
  assertNonEmptyString(quote, `${field}.quote`);
}

function assertConfirmedAfter(value: ConfirmedAfterVisit | undefined): void {
  if (value === undefined) return;
  if (!value || typeof value !== "object" || !Array.isArray(value.medicines) || !Array.isArray(value.instructions)) {
    throw storeError("validation_failed", "Invalid visit.afterConfirmed.");
  }
  value.medicines.forEach((item, index) => {
    const field = `visit.afterConfirmed.medicines[${index}]`;
    assertNonEmptyString(item?.name, `${field}.name`);
    assertNonEmptyString(item?.quote, `${field}.quote`);
    assertId(item?.medicineId, `${field}.medicineId`);
    assertOptionalString(item?.doseAsSaid, `${field}.doseAsSaid`);
    assertOptionalString(item?.timingAsSaid, `${field}.timingAsSaid`);
    if (typeof item?.created !== "boolean") {
      throw storeError("validation_failed", `Invalid ${field}.created.`);
    }
  });
  value.instructions.forEach((item, index) => {
    assertQuoted(item?.text, item?.quote, `visit.afterConfirmed.instructions[${index}]`);
  });
  if (value.followUp !== undefined) {
    assertNonEmptyString(value.followUp.whenAsSaid, "visit.afterConfirmed.followUp.whenAsSaid");
    assertNonEmptyString(value.followUp.quote, "visit.afterConfirmed.followUp.quote");
  }
}

function assertResearchResults(value: VisitRecord["researchResults"]): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    throw storeError("validation_failed", "Invalid visit.researchResults.");
  }
  value.forEach((item, index) => {
    const field = `visit.researchResults[${index}]`;
    assertNonEmptyString(item?.claim, `${field}.claim`);
    if (!item?.result || (item.result.found !== true && item.result.found !== false)) {
      throw storeError("validation_failed", `Invalid ${field}.result.`);
    }
  });
}

export function validateVisitBriefRecord(brief: VisitBriefRecord): void {
  assertId(brief.id, "brief.id");
  assertId(brief.visitId, "brief.visitId");
  assertIso(brief.at, "brief.at");
  if (!languageSchema.safeParse(brief.language).success) {
    throw storeError("validation_failed", "Invalid brief.language.");
  }
  if (!Array.isArray(brief.items) || !Array.isArray(brief.mentionedItems)) {
    throw storeError("validation_failed", "Invalid brief items.");
  }
  assertIso(brief.createdAt, "brief.createdAt");
  assertIso(brief.updatedAt, "brief.updatedAt");
}

export function validateVisitQuestionRecord(question: VisitQuestionRecord): void {
  assertId(question.id, "question.id");
  if (question.visitId !== undefined) assertId(question.visitId, "question.visitId");
  assertIso(question.at, "question.at");
  assertNonEmptyString(question.text, "question.text");
  if (question.status !== "open" && question.status !== "asked" && question.status !== "answered") {
    throw storeError("validation_failed", "Invalid question.status.");
  }
  if (question.source !== "user" && question.source !== "ai") {
    throw storeError("validation_failed", "Invalid question.source.");
  }
  assertIso(question.createdAt, "question.createdAt");
  assertIso(question.updatedAt, "question.updatedAt");
}

export function validateCatchReportRecord(report: CatchReportRecord): void {
  assertId(report.id, "catchReport.id");
  assertId(report.visitId, "catchReport.visitId");
  if (report.briefId !== undefined) assertId(report.briefId, "catchReport.briefId");
  assertIso(report.at, "catchReport.at");
  if (!languageSchema.safeParse(report.language).success) {
    throw storeError("validation_failed", "Invalid catchReport.language.");
  }
  assertIso(report.createdAt, "catchReport.createdAt");
  assertIso(report.updatedAt, "catchReport.updatedAt");
}

export function validateMindCheckInRecord(checkIn: MindCheckInRecord): void {
  assertId(checkIn.id, "checkIn.id");
  assertIso(checkIn.at, "checkIn.at");
  assertOptionalString(checkIn.mood, "checkIn.mood");
  assertOptionalString(checkIn.sleep, "checkIn.sleep");
  assertOptionalString(checkIn.energy, "checkIn.energy");
  assertOptionalString(checkIn.stress, "checkIn.stress");
  if (!Array.isArray(checkIn.themes)) {
    throw storeError("validation_failed", "Invalid checkIn.themes.");
  }
  for (const theme of checkIn.themes) {
    assertNonEmptyString(theme, "checkIn.theme");
  }
  assertOptionalString(checkIn.whatHappened, "checkIn.whatHappened");
  assertNonEmptyString(checkIn.summary, "checkIn.summary");
  assertOptionalConversation(checkIn.conversation, "checkIn.conversation");
  assertIso(checkIn.createdAt, "checkIn.createdAt");
  assertIso(checkIn.updatedAt, "checkIn.updatedAt");
}

export function validateMindThemeRecord(theme: MindThemeRecord): void {
  assertId(theme.id, "theme.id");
  assertNonEmptyString(theme.name, "theme.name");
  assertIso(theme.firstSeenAt, "theme.firstSeenAt");
  assertIso(theme.lastSeenAt, "theme.lastSeenAt");
  if (!Number.isInteger(theme.count) || theme.count < 0) {
    throw storeError("validation_failed", "Invalid theme.count.");
  }
  assertOptionalString(theme.notes, "theme.notes");
  assertIso(theme.createdAt, "theme.createdAt");
  assertIso(theme.updatedAt, "theme.updatedAt");
}

export function validateTherapySessionRecord(session: TherapySessionRecord): void {
  assertId(session.id, "therapy.id");
  if (
    session.status !== "planned" &&
    session.status !== "in_progress" &&
    session.status !== "completed"
  ) {
    throw storeError("validation_failed", "Invalid therapy.status.");
  }
  assertIso(session.at, "therapy.at");
  if (session.scheduledAt !== undefined) assertIso(session.scheduledAt, "therapy.scheduledAt");
  assertNonEmptyString(session.title, "therapy.title");
  if (typeof session.consentGiven !== "boolean") {
    throw storeError("validation_failed", "Invalid therapy.consentGiven.");
  }
  if (session.consentAt !== undefined) assertIso(session.consentAt, "therapy.consentAt");
  if (
    !Array.isArray(session.plannedTopics) ||
    !Array.isArray(session.transcriptSegments) ||
    !Array.isArray(session.notes) ||
    !Array.isArray(session.suggestedToTry) ||
    !Array.isArray(session.topicsNotReached)
  ) {
    throw storeError("validation_failed", "Invalid therapy lists.");
  }
  assertOptionalString(session.reflectionPrompt, "therapy.reflectionPrompt");
  if (session.audioId !== undefined) assertId(session.audioId, "therapy.audioId");
  assertIso(session.createdAt, "therapy.createdAt");
  assertIso(session.updatedAt, "therapy.updatedAt");
}

export function validateAudioRecord(audio: AudioRecord): void {
  assertId(audio.id, "audio.id");
  if (
    audio.ownerKind !== "visit" &&
    audio.ownerKind !== "therapy" &&
    audio.ownerKind !== "tell" &&
    audio.ownerKind !== "mind"
  ) {
    throw storeError("validation_failed", "Invalid audio.ownerKind.");
  }
  assertId(audio.ownerId, "audio.ownerId");
  assertIso(audio.at, "audio.at");
  assertNonEmptyString(audio.mimeType, "audio.mimeType");
  if (!(audio.data instanceof Uint8Array)) {
    throw storeError("validation_failed", "Invalid audio.data.");
  }
  assertIso(audio.createdAt, "audio.createdAt");
}

export function validateUserSettings(settings: UserSettings): void {
  if (!languageSchema.safeParse(settings.language).success) {
    throw storeError("validation_failed", "Invalid settings.language.");
  }
  if (
    typeof settings.clashCheckEnabled !== "boolean" ||
    typeof settings.researchModeEnabled !== "boolean" ||
    typeof settings.voiceEnabled !== "boolean"
  ) {
    throw storeError("validation_failed", "Invalid settings boolean flag.");
  }
  assertIso(settings.updatedAt, "settings.updatedAt");
}
