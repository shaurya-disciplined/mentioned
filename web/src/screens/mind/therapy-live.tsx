import { useState } from "react";
import type { ApiError } from "@mentioned/core/contract";
import type { TherapyTopic } from "@mentioned/core/store";
import type { AudioControllerState } from "../../audio";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { Choice } from "../../ui/field";
import { Notice } from "../../ui/notice";
import { formatSessionDuration, type TopicCheckStatus } from "./therapy-logic";

export interface TherapyLiveProps {
  sessionTitle: string;
  audioState: AudioControllerState;
  plannedTopics: readonly TherapyTopic[];
  topicChecks: readonly TopicCheckStatus[];
  consentChecked: boolean;
  consentAt?: string;
  checkError: ApiError | null;
  endingSession: boolean;
  fullPassError: string | null;
  fullPassEmptyNotice: string | null;
  hasRecoverableAudio: boolean;
  onConsentChange: (checked: boolean) => void;
  onStartRecording: () => void;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onRetryLiveChunks: () => void;
  onEndSession: () => void;
  onRetryFullPass: () => void;
  onDiscardAudio: () => void;
  onBackToPrepare: () => void;
}

export function TherapyLivePanel({
  sessionTitle,
  audioState,
  plannedTopics,
  topicChecks,
  consentChecked,
  consentAt,
  checkError,
  endingSession,
  fullPassError,
  fullPassEmptyNotice,
  hasRecoverableAudio,
  onConsentChange,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onRetryLiveChunks,
  onEndSession,
  onRetryFullPass,
  onDiscardAudio,
  onBackToPrepare,
}: TherapyLiveProps) {
  const [showPauseCheck, setShowPauseCheck] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const isListening = audioState.status === "recording";
  const isStarting = audioState.status === "starting";
  const isPaused = audioState.status === "paused";
  const isActive = isListening || isStarting || isPaused;
  const isProcessing =
    audioState.status === "stopping" || audioState.status === "processing" || endingSession;

  const raisedMap = new Map(topicChecks.map((t) => [t.id, t]));
  const unraised = plannedTopics.filter((topic) => raisedMap.get(topic.id)?.raised !== true);
  const raisedTopics = plannedTopics.filter((topic) => raisedMap.get(topic.id)?.raised === true);
  const levelPercent = Math.min(100, Math.round(audioState.level * 100));

  const hasRetryableFullPass =
    fullPassError !== null ||
    audioState.fullPassStatus === "failed" ||
    audioState.fullPassStatus === "partial";
  const hasUnfinishedAudio =
    !isActive &&
    !isProcessing &&
    (hasRecoverableAudio || (hasRetryableFullPass && audioState.hasRecordedAudio));

  return (
    <div className="stack">
      <Card>
        <div className="stack">
          <div className="mind-row-between">
            <h2>{sessionTitle}</h2>
            {isListening ? <span role="status">Listening</span> : isPaused ? <span role="status">Paused</span> : null}
          </div>
          <p className="muted">
            {isListening
              ? "Recording in progress. Saved words come only from the full transcription when you end the session."
              : isPaused
                ? "Recording paused. Tap Resume when ready, or open Pause check."
                : isStarting
                  ? "Starting the microphone."
                  : isProcessing
                    ? "Finishing full transcription..."
                    : hasUnfinishedAudio
                      ? "Saved audio is still on this device. Retry or finish it, or discard it before starting a new recording."
                      : "Confirm consent below before recording."}
          </p>
        </div>
      </Card>

      {!isActive && !isProcessing ? (
        <Card>
          <div className="stack">
            <h3>Therapist recording consent</h3>
            <Choice
              id="therapy-consent-checkbox"
              label="I asked my therapist and they agreed to recording."
              checked={consentChecked}
              onChange={onConsentChange}
            />
            {consentChecked && consentAt ? (
              <p className="muted" role="status">
                Consent confirmed at {new Date(consentAt).toLocaleString()}.
              </p>
            ) : (
              <p className="muted">Nothing records until you confirm your therapist agreed.</p>
            )}
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="stack">
          <div className="mind-row-between">
            <strong>{formatSessionDuration(audioState.elapsedMs)}</strong>
            <div className="row">
              {!isActive && !isProcessing ? (
                <>
                  {!hasUnfinishedAudio ? (
                    <Button
                      className="button-primary"
                      disabled={!consentChecked}
                      onClick={onStartRecording}
                    >
                      Start recording
                    </Button>
                  ) : null}
                  {hasUnfinishedAudio && hasRetryableFullPass ? (
                    <Button className="button-primary" onClick={onRetryFullPass}>
                      Retry transcription
                    </Button>
                  ) : null}
                  {hasUnfinishedAudio && !hasRetryableFullPass ? (
                    <Button className="button-primary" onClick={onEndSession}>
                      Finish saved recording
                    </Button>
                  ) : null}
                  {hasUnfinishedAudio ? (
                    <Button onClick={() => setConfirmDiscard(true)}>Discard saved audio</Button>
                  ) : null}
                </>
              ) : null}

              {isListening ? <Button onClick={onPauseRecording}>Pause</Button> : null}
              {isPaused ? (
                <Button className="button-primary" onClick={onResumeRecording}>
                  Resume
                </Button>
              ) : null}

              {(isActive || audioState.status === "error") && !isProcessing ? (
                <Button className="button-primary" onClick={onEndSession}>
                  End session
                </Button>
              ) : null}
            </div>
          </div>

          {confirmDiscard && hasUnfinishedAudio ? (
            <ConfirmPanel
              title="Discard saved audio"
              body="This removes the untranscribed recording from this browser. Earlier words from this recording cannot be recovered."
              confirmLabel="Discard audio"
              onConfirm={() => {
                setConfirmDiscard(false);
                onDiscardAudio();
              }}
              onCancel={() => setConfirmDiscard(false)}
            />
          ) : null}

          {isListening || isPaused ? (
            <div className="stack">
              <progress
                className="mind-meter"
                max={100}
                value={levelPercent}
                aria-label="Microphone level"
              />
              <div className="row">
                <Button onClick={() => setShowPauseCheck((v) => !v)}>
                  {showPauseCheck ? "Hide pause check" : `Pause check (${unraised.length} left)`}
                </Button>
              </div>
            </div>
          ) : null}

          {fullPassError ? <Notice>{fullPassError}</Notice> : null}
          {fullPassEmptyNotice ? <Notice>{fullPassEmptyNotice}</Notice> : null}

          {audioState.error ? (
            <p role="alert">
              {audioState.error.message} You can still tap End session if audio was captured, or use notes later.
            </p>
          ) : null}

          {audioState.liveFailedCount > 0 ? (
            <div className="row">
              <Notice>
                Live preview missed {audioState.liveFailedCount} chunk(s); your full recording is still kept safely.
              </Notice>
              <Button onClick={onRetryLiveChunks}>Retry live chunks</Button>
            </div>
          ) : null}

          {checkError ? (
            <Notice>{checkError.message} Pause check will update when AI responds.</Notice>
          ) : null}

          {showPauseCheck ? (
            <div className="mind-callout" data-testid="therapy-pause-check">
              <div className="stack">
                <h3>Pause check — not yet raised</h3>
                <p className="muted">
                  Provisional — from live preview only. Reminders for you only, never guidance.
                </p>
                {plannedTopics.length === 0 ? (
                  <p className="muted">No planned topics were added for this session.</p>
                ) : unraised.length === 0 ? (
                  <p className="muted">Every planned topic looks raised so far.</p>
                ) : (
                  <ul className="list">
                    {unraised.map((topic) => (
                      <li key={topic.id} className="mind-item">
                        {topic.text}
                      </li>
                    ))}
                  </ul>
                )}
                {raisedTopics.length > 0 ? (
                  <div className="stack">
                    <h4>Raised so far</h4>
                    <ul className="list">
                      {raisedTopics.map((topic) => {
                        const quote = raisedMap.get(topic.id)?.quote;
                        return (
                          <li key={topic.id} className="mind-item">
                            <p>{topic.text}</p>
                            {quote ? <blockquote className="mind-quote">{quote}</blockquote> : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      <Card>
        <div className="stack">
          <h3>Live preview</h3>
          <p className="muted">
            Live preview — these words are checked after you stop. Nothing is saved from the preview.
          </p>
          <div className="mind-transcript" aria-live="polite">
            {audioState.liveTranscript ? (
              <p>{audioState.liveTranscript}</p>
            ) : (
              <p className="muted">
                {isListening ? "Listening..." : "Live preview words will appear here while recording."}
              </p>
            )}
          </div>
        </div>
      </Card>

      {!isActive && !isProcessing ? (
        <div className="row">
          <Button onClick={onBackToPrepare}>Back to prepare</Button>
        </div>
      ) : null}
    </div>
  );
}
