import type { ApiError } from "@mentioned/core/contract";
import type { Language, MedicineRecord, VisitResearchResult } from "@mentioned/core/store";
import type { AfterVisitSelection, CompleteVisitOutcome } from "../logic";
import { CatchReportView } from "./CatchReportView";
import { ResearchModeSwitch } from "./ResearchNote";
import { TranscriptView } from "./TranscriptView";

export interface VisitOutcomeSectionProps {
  outcome: Omit<CompleteVisitOutcome, "afterError"> & { afterError?: ApiError | null };
  language?: Language;
  canRetryMissingParts: boolean;
  retryingMissingParts?: boolean;
  retryProgressText?: string | null;
  reportProgressText?: string | null;
  onRetryMissingParts?: () => void;
  onRetryReport?: () => void;
  retryingReport?: boolean;
  onConfirmAfter?: (selection: AfterVisitSelection) => Promise<void>;
  activeMedicines?: readonly MedicineRecord[];
  researchMode?: boolean;
  onResearchMode?: (enabled: boolean) => void;
  researchResults?: readonly VisitResearchResult[];
  pendingClaim?: string | null;
  researchError?: { claim: string; error: ApiError } | null;
  onResearch?: (claim: string) => Promise<void>;
}

export function VisitOutcomeSection({
  outcome,
  language,
  canRetryMissingParts,
  retryingMissingParts = false,
  retryProgressText = null,
  reportProgressText = null,
  onRetryMissingParts,
  onRetryReport,
  retryingReport = false,
  onConfirmAfter,
  activeMedicines,
  researchMode = false,
  onResearchMode,
  researchResults,
  pendingClaim = null,
  researchError = null,
  onResearch,
}: VisitOutcomeSectionProps) {
  return (
    <div className="visit-stack">
      <CatchReportView
        reconciled={outcome.reconciled}
        language={language}
        afterData={outcome.afterData}
        afterError={outcome.afterError ?? null}
        untranscribedReason={
          outcome.mergedTranscript.uncertainRanges.find((r) => r.reason)?.reason?.message ?? null
        }
        canRetryMissingParts={canRetryMissingParts}
        retryingMissingParts={retryingMissingParts}
        retryProgressText={retryProgressText}
        onRetryMissingParts={onRetryMissingParts}
        onRetryReport={onRetryReport}
        retryingReport={retryingReport}
        reportProgressText={reportProgressText}
        confirmed={outcome.visit.afterConfirmed}
        onConfirmAfter={onConfirmAfter}
        activeMedicines={activeMedicines ?? outcome.activeMedicines}
        researchMode={researchMode}
        researchResults={researchResults ?? outcome.visit.researchResults ?? []}
        pendingClaim={pendingClaim}
        researchError={researchError}
        onResearch={onResearch}
      />
      <TranscriptView
        segments={outcome.mergedTranscript.segments}
        uncertainRanges={outcome.mergedTranscript.uncertainRanges}
        hasUntranscribedAudio={outcome.mergedTranscript.hasUntranscribedAudio}
        canRetryMissingParts={canRetryMissingParts}
        retrying={retryingMissingParts}
        onRetryMissingParts={onRetryMissingParts}
      />
      {onResearchMode ? <ResearchModeSwitch enabled={researchMode} onChange={onResearchMode} /> : null}
    </div>
  );
}
