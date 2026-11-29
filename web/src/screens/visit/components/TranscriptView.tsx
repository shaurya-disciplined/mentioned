import type { TranscriptSegment } from "@mentioned/core/store";
import { Button } from "../../../ui/button";
import { Card } from "../../../ui/card";
import { Notice } from "../../../ui/notice";
import { formatDurationMs, type UncertainRange } from "../logic";

export interface TranscriptViewProps {
  segments: readonly TranscriptSegment[];
  uncertainRanges: readonly UncertainRange[];
  hasUntranscribedAudio: boolean;
  usedAnyLiveFallback: boolean;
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
  usedAnyLiveFallback,
  canRetryMissingParts,
  retrying = false,
  onRetryMissingParts,
}: TranscriptViewProps) {
  return (
    <Card>
      <div className="visit-col">
        <div className="visit-row-between">
          <h2 className="visit-card-title">Visit transcript</h2>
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
              {usedAnyLiveFallback
                ? uncertainRanges.every((r) => r.emptyFullPass)
                  ? "Full pass did not detect speech for part of this recording. Live transcript is shown for those times and speaker labels may be approximate."
                  : "Some parts could not finish full transcription. Live text is shown for those times and speaker labels may be approximate."
                : uncertainRanges.find((r) => r.reason)?.reason?.message
                  ? `Part of this recording could not be transcribed. ${uncertainRanges.find((r) => r.reason)?.reason?.message}`
                  : "Part of this recording could not be transcribed."}
            </Notice>
            {uncertainRanges.length > 0 ? (
              <ul className="visit-list" style={{ marginTop: "var(--space-2)" }}>
                {uncertainRanges.map((range) => (
                  <li key={`${range.segmentIndex}-${range.startMs}`} className="visit-muted">
                    {formatDurationMs(range.startMs)} – {formatDurationMs(range.endMs)}:{" "}
                    {range.emptyFullPass
                      ? range.usedLiveFallback
                        ? "Full pass heard no speech; using live transcript (uncertain speaker/wording)"
                        : "Full pass heard no speech (uncertain — live audio could not transcribe)"
                      : range.usedLiveFallback
                        ? `Using live transcript (uncertain speaker/wording${range.reason ? ` — ${range.reason.message}` : ""})`
                        : `Not transcribed (${range.reason?.message ?? "unknown what was said"})`}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {segments.length === 0 ? (
          <p className="visit-muted">No speech was heard in this recording.</p>
        ) : (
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
        )}
      </div>
    </Card>
  );
}
