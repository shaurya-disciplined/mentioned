import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { ApiError } from "@mentioned/core/contract";
import {
  createStoreId,
  type HealthStore,
  type Language,
  type MedicineRecord,
  type UserSettings,
  type VisitRecord,
} from "@mentioned/core/store";
import { createApiClient, type ApiClient } from "../../api/client";
import { useAudioController, type CaptureDependencies, type Mp3EncodeFn } from "../../audio";
import { getAppStore, useStoreQuery } from "../../store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { LimitNote } from "../../ui/field";
import { DEMO_SHORT_TEXT_MAX } from "../../ui/limits";
import { MomAvatar } from "../../ui/mom";
import { Notice } from "../../ui/notice";
import { EarlyClashesPreview } from "../visit/components/CatchReportView";
import { useResearchMode } from "../visit/components/ResearchNote";
import { VisitOutcomeSection } from "../visit/components/VisitOutcomeSection";
import {
  completeVisitAndGenerateCatch,
  confirmAfterVisit,
  describeVisitProcessingStep,
  localDateYmd,
  saveResearchResult,
  SingleFlightLock,
  type AfterVisitSelection,
  type CompleteVisitOutcome,
  type VisitClashSummary,
  type VisitProcessingStep,
} from "../visit/logic";
import "../visit/visit.css";
import "./upload.css";

export interface UploadScreenProps {
  store?: HealthStore;
  api?: ApiClient;
  captureDeps?: CaptureDependencies;
  mp3Encode?: Mp3EncodeFn;
}

interface UploadLoaderData {
  visits: VisitRecord[];
  settings: UserSettings;
  activeMedicines: MedicineRecord[];
  activeMedicineNames: string[];
}

export function UploadScreen({
  store: providedStore,
  api: providedApi,
  captureDeps,
  mp3Encode,
}: UploadScreenProps = {}) {
  const store = useMemo(() => providedStore ?? getAppStore(), [providedStore]);
  const api = useMemo(() => providedApi ?? createApiClient(), [providedApi]);

  const { data, loading, error, reload } = useStoreQuery<UploadLoaderData>(
    ["upload-screen"],
    async (s) => {
      const [visits, settings, activeMeds] = await Promise.all([
        s.listVisits(),
        s.getSettings(),
        s.listMedicines({ activeOnly: true }),
      ]);
      return {
        visits,
        settings,
        activeMedicines: activeMeds,
        activeMedicineNames: activeMeds.map((m) => m.name || m.phraseAsSaid),
      };
    },
    store,
  );

  const language: Language = data?.settings.language ?? "en";
  const { state: audioState, controller } = useAudioController({
    mode: "visit",
    language,
    api,
    store,
    captureDeps,
    mp3Encode,
  });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentAt, setConsentAt] = useState<string | undefined>(undefined);
  const [visitChoiceOverride, setVisitChoiceOverride] = useState<string | null>(null);
  const [newVisitTitle, setNewVisitTitle] = useState("Uploaded visit recording");
  const [newVisitDate, setNewVisitDate] = useState(() => localDateYmd());
  const [processing, setProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState<VisitProcessingStep | null>(null);
  const [earlyClashes, setEarlyClashes] = useState<VisitClashSummary | null>(null);
  const [retryingMissingParts, setRetryingMissingParts] = useState(false);
  const [retryingReport, setRetryingReport] = useState(false);
  const [outcome, setOutcome] = useState<CompleteVisitOutcome | null>(null);
  const [pendingClaim, setPendingClaim] = useState<string | null>(null);
  const [researchError, setResearchError] = useState<{ claim: string; error: ApiError } | null>(null);
  const [uploadErrorMessage, setUploadErrorMessage] = useState<string | null>(null);

  const runLockRef = useRef(new SingleFlightLock());
  const saveMedsLockRef = useRef(new SingleFlightLock());

  const defaultVisitChoice = useMemo(() => {
    const visits = data?.visits ?? [];
    return (
      visits.find((v) => v.status === "planned")?.id ??
      visits.find((v) => v.status === "in_progress")?.id ??
      "new"
    );
  }, [data?.visits]);

  const visitChoice = visitChoiceOverride ?? defaultVisitChoice;

  const handleConsentChange = (checked: boolean) => {
    setConsentChecked(checked);
    setConsentAt(checked ? new Date().toISOString() : undefined);
  };

  const resolveOrCreateTargetVisit = async (consentTime: string): Promise<VisitRecord> => {
    if (visitChoice !== "new") {
      const existing = data?.visits.find((v) => v.id === visitChoice);
      if (existing) {
        const updated: VisitRecord = {
          ...existing,
          consentGiven: true,
          consentAt: consentTime,
          updatedAt: consentTime,
        };
        await store.putVisit(updated);
        return updated;
      }
    }

    const visitId = createStoreId("vis");
    const created: VisitRecord = {
      id: visitId,
      status: "in_progress",
      at: newVisitDate && newVisitDate !== localDateYmd(consentTime) ? newVisitDate : consentTime,
      scheduledAt: newVisitDate || localDateYmd(consentTime),
      title: newVisitTitle.trim() || "Uploaded visit recording",
      consentGiven: true,
      consentAt: consentTime,
      transcriptSegments: [],
      createdAt: consentTime,
      updatedAt: consentTime,
    };
    await store.putVisit(created);
    return created;
  };

  const handleUploadAndProcess = async () => {
    if (!selectedFile || !consentChecked || !data) return;
    await runLockRef.current.run(async () => {
      setProcessing(true);
      setProcessingStep(null);
      setEarlyClashes(null);
      setUploadErrorMessage(null);
      try {
        const now = new Date().toISOString();
        const consentTime = consentAt ?? now;
        const targetVisit = await resolveOrCreateTargetVisit(consentTime);

        const fullPassResult = await controller.transcribeUpload(selectedFile, {
          language,
          ownerKind: "visit",
          ownerId: targetVisit.id,
          userMedicineNames: data.activeMedicineNames,
        });

        const latestAudioState = controller.getState();
        if (!fullPassResult) {
          if (latestAudioState.recordingId) {
            await store.putVisit({
              ...targetVisit,
              audioId: latestAudioState.recordingId,
              hasUntranscribedParts: true,
              updatedAt: new Date().toISOString(),
            });
          }
          setUploadErrorMessage(
            latestAudioState.error?.message ?? "Could not transcribe this audio file.",
          );
          return;
        }

        const briefs = await store.listVisitBriefs(targetVisit.id);
        const brief = briefs[0] ?? null;

        const completed = await completeVisitAndGenerateCatch({
          store,
          api,
          visit: targetVisit,
          brief,
          settings: data.settings,
          language,
          fullPassResult,
          liveChunks: [],
          hasRecordedAudio: true,
          recordingId: latestAudioState.recordingId,
          now,
          onStep: setProcessingStep,
          onLocalClashes: setEarlyClashes,
        });

        setOutcome(completed);
        setVisitChoiceOverride(completed.visit.id);
      } finally {
        setProcessing(false);
        setProcessingStep(null);
        setEarlyClashes(null);
      }
    });
  };

  const handleRetryMissingParts = async () => {
    if (!outcome || !data || retryingMissingParts) return;
    setRetryingMissingParts(true);
    setProcessingStep(null);
    try {
      const retried = await controller.retryFullPass();
      if (!retried) return;
      const briefs = await store.listVisitBriefs(outcome.visit.id);
      const completed = await completeVisitAndGenerateCatch({
        store,
        api,
        visit: outcome.visit,
        brief: briefs[0] ?? null,
        settings: data.settings,
        language,
        fullPassResult: retried,
        liveChunks: [],
        hasRecordedAudio: true,
        recordingId: controller.getState().recordingId ?? outcome.visit.audioId,
        onStep: setProcessingStep,
      });
      setOutcome(completed);
      reload();
    } finally {
      setRetryingMissingParts(false);
      setProcessingStep(null);
    }
  };

  const handleRetryReport = async () => {
    if (!outcome || !data || retryingReport) return;
    setRetryingReport(true);
    setProcessingStep(null);
    try {
      const briefs = await store.listVisitBriefs(outcome.visit.id);
      const completed = await completeVisitAndGenerateCatch({
        store,
        api,
        visit: outcome.visit,
        brief: briefs[0] ?? null,
        settings: data.settings,
        language,
        fullPassResult: controller.getState().fullPassResult,
        liveChunks: [],
        hasRecordedAudio: true,
        recordingId: controller.getState().recordingId ?? outcome.visit.audioId,
        reuseStoredTranscript: !controller.getState().fullPassResult,
        onStep: setProcessingStep,
      });
      setOutcome(completed);
    } finally {
      setRetryingReport(false);
      setProcessingStep(null);
    }
  };

  const research = useResearchMode(data?.settings.researchModeEnabled ?? false, (enabled) =>
    store.updateSettings({ researchModeEnabled: enabled }).then(() => undefined),
  );

  const handleConfirmAfter = async (selection: AfterVisitSelection) => {
    if (!outcome) return;
    await saveMedsLockRef.current.run(async () => {
      const saved = await confirmAfterVisit(store, outcome.visit.id, selection);
      setOutcome((prev) =>
        prev ? { ...prev, visit: saved.visit, activeMedicines: saved.activeMedicines } : prev,
      );
      reload();
    });
  };

  const handleResearch = async (claim: string) => {
    if (!outcome || !research.enabled) return;
    const current = await store.getVisit(outcome.visit.id);
    if (current?.researchResults?.some((item) => item.claim === claim)) return;
    setPendingClaim(claim);
    try {
      const result = await api.researchLookup({ language, claim });
      if (!result.ok) {
        setResearchError({ claim, error: result.error });
        return;
      }
      setResearchError(null);
      const next = await saveResearchResult(store, outcome.visit.id, claim, result.data);
      setOutcome((prev) => (prev ? { ...prev, visit: next } : prev));
      reload();
    } finally {
      setPendingClaim(null);
    }
  };

  const canStart =
    Boolean(selectedFile) &&
    consentChecked &&
    (visitChoice !== "new" || newVisitTitle.trim().length > 0) &&
    !processing;

  const progressText =
    processing ||
    retryingMissingParts ||
    retryingReport ||
    audioState.fullPassStatus === "encoding" ||
    audioState.fullPassStatus === "transcribing"
      ? describeVisitProcessingStep({
          fullPassStatus: audioState.fullPassStatus,
          fullPassProgress: audioState.fullPassProgress,
          workflowStep: processingStep,
        })
      : null;

  return (
    <section className="screen upload">
      <header className="upload-hello">
        <MomAvatar state={progressText ? "thinking" : "idle"} />
        <h1>Upload</h1>
      </header>
      {error ? (
        <Card>
          <div className="visit-col">
            <Notice>{error.message}</Notice>
            <div className="visit-row">
              <Button className="button-subtle" onClick={reload}>
                Try again
              </Button>
            </div>
          </div>
        </Card>
      ) : loading && !data ? (
        <Notice>Loading your visits...</Notice>
      ) : (
        <div className="visit-stack">
          <div className="upload-box">
            <div className={selectedFile ? "upload-drop has-file" : "upload-drop"} data-over={dragOver}>
              <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
                <path
                  d="M12 16V4m0 0L7 9m5-5 5 5M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <label className="upload-drop-title" htmlFor="upload-recording-input">
                Audio file
              </label>
              <p id="upload-hint" className="upload-hint">
                {selectedFile
                  ? `${selectedFile.name} · ${Math.max(1, Math.round(selectedFile.size / 1024))} KB`
                  : "Drop it here or tap to pick. Up to 20 minutes."}
              </p>
              {/* The real file input covers the whole area, so tap, keyboard and drop all work natively. */}
              <input
                id="upload-recording-input"
                className="upload-input"
                type="file"
                accept="audio/*"
                aria-describedby="upload-hint upload-privacy"
                disabled={processing}
                onDragEnter={() => setDragOver(true)}
                onDragLeave={() => setDragOver(false)}
                onDrop={() => setDragOver(false)}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  setUploadErrorMessage(null);
                }}
              />
            </div>

            <div className="upload-row upload-consent">
              <input
                id="upload-consent"
                type="checkbox"
                aria-describedby="upload-consent-note"
                checked={consentChecked}
                disabled={processing}
                onChange={(e) => handleConsentChange(e.target.checked)}
              />
              <div>
                <label htmlFor="upload-consent">I asked my doctor and they agreed to recording.</label>
                <p id="upload-consent-note" className="upload-note">
                  {consentChecked && consentAt
                    ? `Consent confirmed at ${new Date(consentAt).toLocaleString()}.`
                    : "Needed before transcribing."}
                </p>
              </div>
            </div>

            <label className="upload-row" htmlFor="upload-visit-choice">
              <span>Visit</span>
              <select
                id="upload-visit-choice"
                value={visitChoice}
                disabled={processing}
                onChange={(e) => setVisitChoiceOverride(e.target.value)}
              >
                <option value="new">New visit</option>
                {(data?.visits ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title} ({v.at.slice(0, 10)} · {v.status.replace("_", " ")})
                  </option>
                ))}
              </select>
            </label>

            {visitChoice === "new" ? (
              <>
                <label className="upload-row" htmlFor="upload-visit-title">
                  <span>New visit title</span>
                  <input
                    id="upload-visit-title"
                    type="text"
                    value={newVisitTitle}
                    maxLength={DEMO_SHORT_TEXT_MAX}
                    disabled={processing}
                    onChange={(e) => setNewVisitTitle(e.target.value)}
                  />
                  <LimitNote length={newVisitTitle.length} max={DEMO_SHORT_TEXT_MAX} />
                </label>
                <label className="upload-row" htmlFor="upload-visit-date">
                  <span>Visit date</span>
                  <input
                    id="upload-visit-date"
                    type="date"
                    value={newVisitDate}
                    disabled={processing}
                    onChange={(e) => setNewVisitDate(e.target.value)}
                  />
                </label>
              </>
            ) : null}

            <div className="upload-send">
              <p id="upload-privacy" className="upload-note">
                Your audio stays on your device except for transcription.
              </p>
              <Button className="button-primary" disabled={!canStart} onClick={() => void handleUploadAndProcess()}>
                {processing ? "Transcribing..." : "Transcribe and check visit"}
              </Button>
            </div>
          </div>

          {progressText ? (
            <p className="notice working" role="status" data-testid="upload-processing-step">
              {progressText}
            </p>
          ) : null}

          {processing ? <EarlyClashesPreview summary={earlyClashes} /> : null}

          {uploadErrorMessage ? (
            <div className="visit-callout" role="alert">
              <Notice>{uploadErrorMessage}</Notice>
            </div>
          ) : null}

          {outcome ? (
            <div className="visit-stack">
              <Card>
                <div className="visit-row-between">
                  <Notice>
                    Saved under <strong>{outcome.visit.title}</strong>.
                  </Notice>
                  <Link className="nav-link" to={`/visit?id=${encodeURIComponent(outcome.visit.id)}`}>
                    Open in Visit
                  </Link>
                </div>
              </Card>
              <VisitOutcomeSection
                outcome={outcome}
                canRetryMissingParts={
                  audioState.fullPassStatus === "partial" ||
                  audioState.fullPassStatus === "failed" ||
                  outcome.mergedTranscript.hasUntranscribedAudio
                }
                retryingMissingParts={retryingMissingParts}
                retryProgressText={retryingMissingParts ? (progressText ?? "Retrying missing parts...") : null}
                reportProgressText={retryingReport ? (progressText ?? "Retrying report...") : null}
                onRetryMissingParts={() => void handleRetryMissingParts()}
                onRetryReport={() => void handleRetryReport()}
                retryingReport={retryingReport}
                onConfirmAfter={handleConfirmAfter}
                activeMedicines={data?.activeMedicines ?? outcome.activeMedicines}
                researchMode={research.enabled}
                onResearchMode={(enabled) => void research.change(enabled)}
                pendingClaim={pendingClaim}
                researchError={researchError}
                onResearch={handleResearch}
              />
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
