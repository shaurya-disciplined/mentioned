import type { TranscriptSegment } from "@mentioned/core/store";
import { Button } from "../../../ui/button";
import { Card } from "../../../ui/card";
import { Notice } from "../../../ui/notice";
import { formatDurationMs, type UncertainRange } from "../logic";

export interface TranscriptViewProps {
  segments: readonly TranscriptSegment[];
  uncertainRanges: readonly UncertainRange[];
  hasUntranscribedAudio: boolean;
  canRetryMissingParts: boolean;
  retrying?: boolean;
  onRetryMissingParts?: () => void;
}

const SPEAKER_LABELS: Record<TranscriptSegment["speaker"], string> = {
  doctor: "Doctor",
  patient: "Patient",
  other: "Speaker",
};

export function TranscriptView({
  segments,
  uncertainRanges,
  hasUntranscribedAudio,
  canRetryMissingParts,
  retrying = false,
  onRetryMissingParts,
}: TranscriptViewProps) {
  return (
    <Card>
      <div className="visit-col">
        <div className="visit-row-between">
          {segments.length === 0 ? <h2 className="visit-card-title">Visit transcript</h2> : null}
          {canRetryMissingParts && onRetryMissingParts ? (
            <Button
              className="button-subtle"
              disabled={retrying}
              onClick={onRetryMissingParts}
            >
              {retrying ? "Retrying parts..." : "Retry missing parts"}
            </Button>
          ) : null}
        </div>

        {uncertainRanges.length > 0 || hasUntranscribedAudio ? (
          <div className="visit-callout">
            <Notice>
              {uncertainRanges.find((r) => r.reason)?.reason?.message
                ? `Part of this recording could not be transcribed. ${uncertainRanges.find((r) => r.reason)?.reason?.message} Your recording is kept — tap Retry missing parts to try again.`
                : uncertainRanges.some((r) => r.emptyFullPass)
                  ? "Part of this recording had speech that was not transcribed. Your recording is kept — tap Retry missing parts to try again."
                  : "Part of this recording could not be transcribed. Your recording is kept — tap Retry missing parts to try again."}
            </Notice>
            {uncertainRanges.length > 0 ? (
              <ul className="visit-list" style={{ marginTop: "var(--space-2)" }}>
                {uncertainRanges.map((range) => (
                  <li key={`${range.segmentIndex}-${range.startMs}`} className="visit-muted">
                    {range.endMs > range.startMs
                      ? `${formatDurationMs(range.startMs)} – ${formatDurationMs(range.endMs)}: `
                      : ""}
                    Not transcribed (
                    {range.emptyFullPass
                      ? "speech was heard in draft, retry missing parts to transcribe"
                      : (range.reason?.message ?? "retry missing parts to transcribe")}
                    )
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {segments.length === 0 ? (
          <p className="visit-muted">
            {hasUntranscribedAudio
              ? "No transcript yet — your recording is kept. Tap Retry missing parts to transcribe it."
              : "No speech was heard in this recording."}
          </p>
        ) : (
          <details className="care-more" data-testid="visit-transcript">
          <summary>Visit transcript</summary>
          <div className="visit-transcript-box" aria-label="Transcript segments">
            {segments.map((seg, index) => (
              <div key={`${index}-${seg.startMs ?? index}`} className="visit-segment">
                <div className="visit-row-between">
                  <span className="visit-speaker">{SPEAKER_LABELS[seg.speaker]}</span>
                  {seg.startMs !== undefined ? (
                    <span className="visit-muted">{formatDurationMs(seg.startMs)}</span>
                  ) : null}
                </div>
                <p style={{ margin: 0 }}>{seg.text}</p>
              </div>
            ))}
          </div>
          </details>
        )}
      </div>
    </Card>
  );
}
