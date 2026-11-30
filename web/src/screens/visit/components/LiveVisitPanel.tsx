import { useState } from "react";
import type { ApiError } from "@mentioned/core/contract";
import type { BriefItem } from "@mentioned/core/store";
import type { AudioControllerState } from "../../../audio";
import { Button } from "../../../ui/button";
import { Card } from "../../../ui/card";
import { Notice } from "../../../ui/notice";
import {
  formatDurationMs,
  getUnmentionedBriefItems,
  type MentionedItem,
  type VisitClashSummary,
} from "../logic";
import { EarlyClashesPreview } from "./CatchReportView";
import { ConsentPanel } from "./ConsentPanel";
import { CrisisCard } from "./CrisisCard";

export interface LiveVisitPanelProps {
  visitTitle: string;
  audioState: AudioControllerState;
  briefItems: readonly BriefItem[];
  mentionedItems: readonly MentionedItem[];
  consentChecked: boolean;
  consentAt?: string;
  clashCheckEnabled: boolean;
  checklistError: ApiError | null;
  endingVisit: boolean;
  processingStepText?: string | null;
  earlyClashes?: VisitClashSummary | null;
  hasRecoverableAudio: boolean;
  onConsentChange: (checked: boolean) => void;
  onClashCheckChange: (enabled: boolean) => void;
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onRetryLiveChunks: () => void;
  onEndVisit: () => void;
  onBackToPrepare: () => void;
  onDiscardRecovered?: () => void;
  crisisDetected?: boolean;
}

export function LiveVisitPanel({
  visitTitle,
  audioState,
  briefItems,
  mentionedItems,
  consentChecked,
  consentAt,
  clashCheckEnabled,
  checklistError,
  endingVisit,
  processingStepText = null,
  earlyClashes = null,
  hasRecoverableAudio,
  onConsentChange,
  onClashCheckChange,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onRetryLiveChunks,
  onEndVisit,
  onBackToPrepare,
  onDiscardRecovered,
  crisisDetected = false,
}: LiveVisitPanelProps) {
  const [showPauseCheck, setShowPauseCheck] = useState(false);

  const isListening = audioState.status === "recording";
  const isStarting = audioState.status === "starting";
  const isPaused = audioState.status === "paused";
  const isActiveSession = isListening || isStarting || isPaused;
  const isStoppingOrProcessing =
    audioState.status === "stopping" || audioState.status === "processing" || endingVisit;

  const mentionedById = new Map(mentionedItems.map((m) => [m.id, m.quote]));
  const unmentioned = getUnmentionedBriefItems(briefItems, mentionedItems);
  const levelPercent = Math.min(100, Math.round(audioState.level * 100));

  return (
    <div className="visit-stack">
      {crisisDetected ? <CrisisCard /> : null}
      <Card>
        <div className="visit-row-between">
          <div>
            <h2 className="visit-card-title">{visitTitle}</h2>
            <p className="visit-muted">
              {isListening
                ? "Listening — live draft transcript and provisional checklist update as you speak."
                : isPaused
                  ? "Recording paused — tap Resume when ready, or Pause check to review."
                  : isStarting
                    ? "Starting microphone..."
                    : isStoppingOrProcessing
                      ? (processingStepText ?? "Finishing visit...")
                      : hasRecoverableAudio
                        ? "Recovered saved audio from your previous session."
                        : "Confirm consent below to begin recording."}
            </p>
          </div>
          {isListening ? (
            <span className="visit-badge visit-badge-accent" data-testid="listening-badge">
              Listening
            </span>
          ) : isPaused ? (
            <span className="visit-badge" data-testid="paused-badge">
              Paused
            </span>
          ) : null}
        </div>
      </Card>

      {isStoppingOrProcessing ? (
        <>
          <Card>
            <p className="notice" role="status" data-testid="visit-processing-step">
              {processingStepText ?? "Finishing visit..."}
            </p>
          </Card>
          <EarlyClashesPreview summary={earlyClashes} />
        </>
      ) : null}

      {!isActiveSession && !isStoppingOrProcessing ? (
        <ConsentPanel
          idPrefix="visit-live"
          consentChecked={consentChecked}
          consentAt={consentAt}
          onConsentChange={onConsentChange}
          showClashToggle
          clashCheckEnabled={clashCheckEnabled}
          onClashCheckChange={onClashCheckChange}
        />
      ) : null}

      <Card className={isActiveSession ? "visit-controls is-live" : "visit-controls"}>
        <div className="visit-col">
          <div className="visit-row-between">
            <strong className="visit-timer" data-testid="visit-timer">
              {formatDurationMs(audioState.elapsedMs)}
            </strong>
            <div className="visit-row">
              {!isActiveSession && !isStoppingOrProcessing ? (
                <>
                  <Button
                    className="button-primary"
                    disabled={!consentChecked}
                    onClick={onStartRecording}
                  >
                    {hasRecoverableAudio ? "Start new recording" : "Start recording"}
                  </Button>
                  {hasRecoverableAudio ? (
                    <Button
                      className="button-primary"
                      onClick={onEndVisit}
                    >
                      Finish saved recording
                    </Button>
                  ) : null}
                  {hasRecoverableAudio && onDiscardRecovered ? (
                    <Button className="button-subtle" onClick={onDiscardRecovered}>
                      Discard saved audio
                    </Button>
                  ) : null}
                </>
              ) : null}

              {isListening ? (
                <Button className="button-subtle" onClick={onPauseRecording}>
                  Pause
                </Button>
              ) : null}

              {isPaused ? (
                <Button className="button-primary" onClick={onResumeRecording}>
                  Resume
                </Button>
              ) : null}

              {(isActiveSession || audioState.status === "error") && !isStoppingOrProcessing ? (
                <Button className="button-primary" onClick={onEndVisit}>
                  End visit
                </Button>
              ) : null}

              {!isActiveSession && !isStoppingOrProcessing && !hasRecoverableAudio ? (
                <Button className="button-subtle" onClick={onEndVisit}>
                  End without recording
                </Button>
              ) : null}
            </div>
          </div>

          {isListening || isPaused ? (
            <div className="visit-col">
              <div
                className="visit-meter-track"
                role="progressbar"
                aria-label="Microphone level"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={levelPercent}
              >
                <div
                  className="visit-meter-fill"
                  style={{ width: `${levelPercent}%` }}
                />
              </div>
              <div className="visit-row">
                <Button
                  className="button-subtle"
                  onClick={() => setShowPauseCheck((v) => !v)}
                >
                  {showPauseCheck ? "Hide pause check" : `Pause check (${unmentioned.length} left)`}
                </Button>
              </div>
            </div>
          ) : null}

          {audioState.error ? (
            <div className="visit-callout" role="alert">
              <Notice>
                {audioState.error.message} You can still tap End visit to save what was captured.
              </Notice>
            </div>
          ) : null}

          {audioState.liveFailedCount > 0 ? (
            <div className="visit-callout">
              <div className="visit-row-between">
                <Notice>
                  {audioState.liveChunks.find((c) => c.status === "failed")?.error?.message ??
                    "AI is busy. Try again in a moment."}{" "}
                  ({audioState.liveFailedCount} chunk(s) could not transcribe live; recording is
                  continuing safely and full audio is kept.)
                </Notice>
                <Button className="button-subtle" onClick={onRetryLiveChunks}>
                  Retry live chunks
                </Button>
              </div>
            </div>
          ) : null}

          {checklistError ? (
            <Notice>{checklistError.message} Checklist will catch up automatically.</Notice>
          ) : null}

          {showPauseCheck ? (
            <div className="visit-callout visit-callout-strong" data-testid="pause-check-panel">
              <h3 className="visit-section-heading">Pause check — provisional unmentioned list</h3>
              {unmentioned.length === 0 ? (
                <p className="visit-muted">Everything on your brief has been ticked off in this draft.</p>
              ) : (
                <ul className="visit-list">
                  {unmentioned.map((item) => (
                    <li key={item.id} className="visit-item">
                      {item.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      </Card>

      <div className="visit-grid">
        <Card>
          <div className="visit-col">
            <h3 className="visit-section-heading">Live draft transcript</h3>
            <p className="visit-muted">
              Draft only — the saved transcript and final report come from the full recording after you end the visit.
            </p>
            <div
              className="visit-transcript-box"
              aria-live="polite"
              data-testid="live-transcript-box"
            >
              {audioState.liveTranscript ? (
                <p style={{ margin: 0 }}>{audioState.liveTranscript}</p>
              ) : (
                <p className="visit-muted">
                  {isListening
                    ? "Waiting for first speech chunk..."
                    : "Draft lines will appear here every few seconds."}
                </p>
              )}
            </div>
          </div>
        </Card>

        <Card>
          <div className="visit-col">
            <h3 className="visit-section-heading">
              Provisional checklist ({mentionedById.size}/{briefItems.length})
            </h3>
            <p className="visit-muted">
              Provisional help during the visit — the final Before you leave report checks the full recording.
            </p>
            {briefItems.length === 0 ? (
              <p className="visit-muted">No items in your brief for this visit.</p>
            ) : (
              <ul className="visit-list" data-testid="live-checklist">
                {briefItems.map((item) => {
                  const quote = mentionedById.get(item.id);
                  const ticked = quote !== undefined;
                  return (
                    <li
                      key={item.id}
                      className={`visit-item ${ticked ? "visit-item-ticked" : ""}`}
                    >
                      <div className="visit-row-between">
                        <span>{item.text}</span>
                        <span className={`visit-badge ${ticked ? "visit-badge-accent" : ""}`}>
                          {ticked ? "Mentioned" : "Not yet"}
                        </span>
                      </div>
                      {ticked ? (
                        <blockquote className="visit-quote">{quote}</blockquote>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
      </div>

      {!isActiveSession && !isStoppingOrProcessing ? (
        <div className="visit-row">
          <Button className="button-subtle" onClick={onBackToPrepare}>
            Back to prepare
          </Button>
        </div>
      ) : null}
    </div>
  );
}
