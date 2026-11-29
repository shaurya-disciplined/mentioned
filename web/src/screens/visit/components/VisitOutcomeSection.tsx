import type { ApiError } from "@mentioned/core/contract";
import type { MedicineRecord, VisitAfterData } from "@mentioned/core/store";
import type { CompleteVisitOutcome } from "../logic";
import { CatchReportView } from "./CatchReportView";
import { TranscriptView } from "./TranscriptView";

export interface VisitOutcomeSectionProps {
  outcome: Omit<CompleteVisitOutcome, "afterError"> & { afterError?: ApiError | null };
  canRetryMissingParts: boolean;
  retryingMissingParts?: boolean;
  onRetryMissingParts?: () => void;
  onRetryReport?: () => void;
  retryingReport?: boolean;
  onSaveHeardPrescriptions?: (items: VisitAfterData["heardPrescriptions"]) => Promise<void>;
  activeMedicines?: readonly MedicineRecord[];
}

export function VisitOutcomeSection({
  outcome,
  canRetryMissingParts,
  retryingMissingParts = false,
  onRetryMissingParts,
  onRetryReport,
  retryingReport = false,
  onSaveHeardPrescriptions,
  activeMedicines,
}: VisitOutcomeSectionProps) {
  return (
    <div className="visit-stack">
      <CatchReportView
        reconciled={outcome.reconciled}
        afterData={outcome.afterData}
        afterError={outcome.afterError ?? null}
        onRetryReport={onRetryReport}
        retryingReport={retryingReport}
        onSaveHeardPrescriptions={onSaveHeardPrescriptions}
        activeMedicines={activeMedicines ?? outcome.activeMedicines}
      />
      <TranscriptView
        segments={outcome.mergedTranscript.segments}
        uncertainRanges={outcome.mergedTranscript.uncertainRanges}
        hasUntranscribedAudio={outcome.mergedTranscript.hasUntranscribedAudio}
        usedAnyLiveFallback={outcome.mergedTranscript.usedAnyLiveFallback}
        canRetryMissingParts={canRetryMissingParts}
        retrying={retryingMissingParts}
        onRetryMissingParts={onRetryMissingParts}
      />
    </div>
  );
}
