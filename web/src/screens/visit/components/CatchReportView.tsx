import type { ApiError } from "@mentioned/core/contract";
import type { ConfirmedAfterVisit, Language, MedicineRecord, VisitAfterData, VisitResearchResult } from "@mentioned/core/store";
import { Button } from "../../../ui/button";
import { Card } from "../../../ui/card";
import { Notice } from "../../../ui/notice";
import { ReadAloudButton } from "../../../ui/read-aloud";
import { catchSpokenText } from "../spoken-summary";
import {
  DDINTER_CREDIT,
  DOCTORS_JUDGEMENT_NOTE,
  describeUncheckedPair,
  researchClaim,
  type AfterVisitSelection,
  type ReconciledCatchReport,
  type VisitClashSummary,
} from "../logic";
import { AfterVisitSection } from "./AfterVisitSection";
import { CrisisCard } from "./CrisisCard";
import { ResearchAsk } from "./ResearchNote";

export interface CatchReportViewProps {
  reconciled: ReconciledCatchReport;
  language?: Language;
  afterData: VisitAfterData | null;
  afterError?: ApiError | null;
  untranscribedReason?: string | null;
  canRetryMissingParts?: boolean;
  retryingMissingParts?: boolean;
  retryProgressText?: string | null;
  onRetryMissingParts?: () => void;
  onRetryReport?: () => void;
  retryingReport?: boolean;
  reportProgressText?: string | null;
  confirmed?: ConfirmedAfterVisit;
  onConfirmAfter?: (selection: AfterVisitSelection) => Promise<void>;
  activeMedicines?: readonly MedicineRecord[];
  researchMode?: boolean;
  researchResults?: readonly VisitResearchResult[];
  pendingClaim?: string | null;
  researchError?: { claim: string; error: ApiError } | null;
  onResearch?: (claim: string) => Promise<void>;
}

export function EarlyClashesPreview({ summary }: { summary: VisitClashSummary | null }) {
  if (!summary || !summary.enabled) return null;
  const clashes = Array.from(summary.clashByWireId.values());
  if (clashes.length === 0 && summary.duplicateIngredients.length === 0) return null;

  return (
    <Card>
      <div className="visit-col" data-testid="early-clashes-preview">
        <h3 className="visit-section-heading">Medicine clashes found from your local data</h3>
        <ul className="visit-list">
          {clashes
            .filter((c) => c.severity !== "Unknown")
            .map((c, idx) => (
              <li key={`${c.genericA}-${c.genericB}-${idx}`} className="visit-item">
                <div className="visit-row-between">
                  <strong>
                    {c.medicineA} and {c.medicineB}
                  </strong>
                  <span className="visit-badge visit-badge-accent" data-severity={c.severity}>{c.severity}</span>
                </div>
                <p className="visit-muted" style={{ margin: "var(--space-1) 0 0" }}>
                  {c.genericNameA} with {c.genericNameB} — {c.advice}
                </p>
              </li>
            ))}
          {summary.duplicateIngredients.map((dup) => (
            <li key={dup.genericId} className="visit-item">
              <strong>Duplicate active ingredient: {dup.genericName}</strong>
              <p className="visit-muted" style={{ margin: "var(--space-1) 0 0" }}>
                {dup.advice}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

export function CatchReportView({
  reconciled,
  language = "en",
  afterData,
  afterError = null,
  untranscribedReason = null,
  canRetryMissingParts = false,
  retryingMissingParts = false,
  retryProgressText = null,
  onRetryMissingParts,
  onRetryReport,
  retryingReport = false,
  reportProgressText = null,
  confirmed,
  onConfirmAfter,
  activeMedicines = [],
  researchMode = false,
  researchResults = [],
  pendingClaim = null,
  researchError = null,
  onResearch,
}: CatchReportViewProps) {
  const gradedClashes = reconciled.gradedClashGroups;
  const ungradedClashes = reconciled.ungradedClashGroups;
  // Display only: a medicine shows once in section 4, even if the catch data lists it twice
  // (same record id, or the same name and dose) or it already shows as possibly mentioned.
  const possiblyMentionedIds = new Set(reconciled.possiblyMentionedMedicines.map((pm) => pm.medicineId));
  const seenMedicines = new Set<string>();
  const medicinesNeverMentioned = reconciled.medicinesNeverMentioned.filter((med) => {
    const nameKey = `${med.name.trim().toLowerCase()}|${(med.doseAsSaid ?? "").trim().toLowerCase()}`;
    if (possiblyMentionedIds.has(med.id) || seenMedicines.has(med.id) || seenMedicines.has(nameKey)) {
      return false;
    }
    seenMedicines.add(med.id);
    seenMedicines.add(nameKey);
    return true;
  });
  // Display only: a current medicine from the brief that section 4 already lists is not repeated in section 2.
  const sectionFourNames = medicinesNeverMentioned.map((med) => med.name.trim().toLowerCase()).filter(Boolean);
  const neverMentioned = reconciled.neverMentioned.filter(
    (item) =>
      item.kind !== "current_medicine" ||
      !sectionFourNames.some((name) => item.text.trim().toLowerCase().startsWith(name)),
  );
  // Display only: the same unmatched medicine phrase is listed once under "What could not be checked".
  const seenUnresolved = new Set<string>();
  const unresolvedMedicines = reconciled.unresolvedMedicines.filter((med) => {
    const key = `${med.phrase.trim().toLowerCase()}|${med.ambiguousFamily ? "family" : "unmatched"}`;
    if (seenUnresolved.has(key)) return false;
    seenUnresolved.add(key);
    return true;
  });
  const ungradedCount = ungradedClashes.reduce((count, group) => count + group.items.length, 0);

  return (
    <div className="visit-stack" data-testid="catch-report">
      <div className="visit-callout visit-callout-strong">
        <h2 className="visit-card-title">Before you leave</h2>
        <p className="catch-mom-line">Kuch reh toh nahi gaya? Here is what didn't come up yet.</p>
        <p style={{ margin: 0 }}>{DOCTORS_JUDGEMENT_NOTE}</p>
        <ReadAloudButton
          language={language}
          buildText={(lang) => catchSpokenText(reconciled, lang)}
          testId="read-aloud-catch"
        />
      </div>

      {reconciled.crisisDetected ? <CrisisCard /> : null}

      {reconciled.noSpeechHeard ? (
        <Card>
          <p className="notice" data-testid="no-speech-notice">
            No speech was heard in this recording, so no items were marked as never mentioned or
            unasked.
          </p>
        </Card>
      ) : null}

      {reconciled.hasUntranscribedParts ? (
        <Card>
          <div className="visit-col" data-testid="untranscribed-top-banner">
            <div className="visit-row-between">
              <Notice>
                {!reconciled.hasTranscript
                  ? `The recording was not transcribed yet${untranscribedReason ? ` (${untranscribedReason})` : ""}, so mentions and unasked questions could not be checked. Data-backed medicine clashes from your list are still shown below.`
                  : `Part of this recording was not transcribed${untranscribedReason ? ` (${untranscribedReason})` : ""}, so some mentions and questions could not be checked.`}
              </Notice>
              {canRetryMissingParts && onRetryMissingParts ? (
                <Button
                  className="button-primary"
                  disabled={retryingMissingParts}
                  onClick={onRetryMissingParts}
                >
                  {retryingMissingParts ? "Retrying parts..." : "Retry missing parts"}
                </Button>
              ) : reconciled.hasTranscript &&
                (reconciled.aiFailed || reconciled.briefPrepareError) &&
                onRetryReport ? (
                <Button
                  className="button-primary"
                  disabled={retryingReport}
                  onClick={onRetryReport}
                >
                  {retryingReport ? "Retrying report..." : "Retry report"}
                </Button>
              ) : null}
            </div>
            {retryingMissingParts && retryProgressText ? (
              <p className="visit-muted" role="status" data-testid="retry-missing-progress">
                {retryProgressText}
              </p>
            ) : null}
          </div>
        </Card>
      ) : reconciled.hasTranscript && (reconciled.aiFailed || reconciled.briefPrepareError) ? (
        <Card>
          <div className="visit-col">
            <div className="visit-row-between">
              <Notice>
                {reconciled.aiFailed
                  ? `${reconciled.aiError?.message ?? "AI is busy."} Could not check which items or medicines went unmentioned. Data-backed medicine clashes from your list are still shown below.`
                  : `${reconciled.briefPrepareError?.message ?? "AI is busy."} Could not prepare a visit brief from your history, so ${
                      reconciled.questionsChecked
                        ? "logged symptoms and reports were not checked. Your planned questions, active"
                        : "logged symptoms, reports, and planned questions were not checked. Active"
                    } medicines and medicine clashes from your list were still checked below.`}
              </Notice>
              {onRetryReport ? (
                <Button
                  className="button-primary"
                  disabled={retryingReport}
                  onClick={onRetryReport}
                >
                  {retryingReport ? "Retrying report..." : "Retry report"}
                </Button>
              ) : null}
            </div>
            {retryingReport && reportProgressText ? (
              <p className="visit-muted" role="status">
                {reportProgressText}
              </p>
            ) : null}
          </div>
        </Card>
      ) : null}

      {/* 1. Medicine clashes & duplicates */}
      <Card>
        <div className="visit-col">
          <h3 className="visit-section-heading">1. Medicine clashes</h3>
          {!reconciled.clashCheckEnabled ? (
            <p className="notice">Medicine clash check was off for this visit.</p>
          ) : (
            <>
              {gradedClashes.length > 0 || ungradedCount > 0 ? (
                <div className="visit-col" data-testid="clash-list">
                  {gradedClashes.map((group) => {
                    if (group.items.length === 1) {
                      const single = group.items[0]!;
                      return (
                        <div key={group.key} className="visit-item visit-item-surface">
                          <div className="visit-row-between">
                            <strong>
                              {group.productA} and {group.productB}
                            </strong>
                            <span className="visit-badge visit-badge-accent" data-severity={single.clash.severity}>
                              {single.clash.severity}
                            </span>
                          </div>
                          <p className="visit-muted" style={{ margin: "var(--space-1) 0 0" }}>
                            {single.clash.genericNameA} with {single.clash.genericNameB}
                          </p>
                          <p style={{ margin: "var(--space-2) 0 0" }}>
                            {single.aiExplanation ?? single.clash.advice}
                          </p>
                          <ResearchAsk
                            enabled={researchMode}
                            claim={researchClaim([single.aiExplanation ?? single.clash.advice])}
                            saved={researchResults}
                            pendingClaim={pendingClaim}
                            error={researchError}
                            onAsk={onResearch}
                          />
                          <p className="visit-source">
                            Source: {single.clash.source} ·{" "}
                            <a href={single.clash.sourceUrl} target="_blank" rel="noreferrer">
                              DDInter record
                            </a>
                          </p>
                        </div>
                      );
                    }
                    return (
                      <div key={group.key} className="visit-item visit-item-surface">
                        <div className="visit-row-between">
                          <strong>
                            {group.productA} and {group.productB}
                          </strong>
                          <span className="visit-badge visit-badge-accent" data-severity={group.highestSeverity}>
                            {group.highestSeverity}
                          </span>
                        </div>
                        <ul className="visit-list" style={{ marginTop: "var(--space-2)" }}>
                          {group.items.map((item) => (
                            <li key={item.id} className="visit-item">
                              <div className="visit-row-between">
                                <span>
                                  {item.clash.genericNameA} with {item.clash.genericNameB}
                                </span>
                                <span className="visit-badge">{item.clash.severity}</span>
                              </div>
                              <p style={{ margin: "var(--space-2) 0 0" }}>
                                {item.aiExplanation ?? item.clash.advice}
                              </p>
                              <ResearchAsk
                                enabled={researchMode}
                                claim={researchClaim([item.aiExplanation ?? item.clash.advice])}
                                saved={researchResults}
                                pendingClaim={pendingClaim}
                                error={researchError}
                                onAsk={onResearch}
                              />
                              <p className="visit-source">
                                Source: {item.clash.source} ·{" "}
                                <a href={item.clash.sourceUrl} target="_blank" rel="noreferrer">
                                  DDInter record
                                </a>
                              </p>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                  {ungradedCount > 0 ? (
                    <details className="visit-disclosure" data-testid="ungraded-clashes">
                      <summary>
                        {ungradedCount} {ungradedCount === 1 ? "pair" : "pairs"} listed in DDInter,
                        severity not graded
                      </summary>
                      <div className="visit-col" style={{ marginTop: "var(--space-2)" }}>
                        {ungradedClashes.map((group) => (
                          <div key={group.key}>
                            <strong>
                              {group.productA} and {group.productB}
                            </strong>
                            <ul className="visit-list">
                              {group.items.map((item) => (
                                <li key={item.id} className="visit-item">
                                  {item.clash.genericNameA} with {item.clash.genericNameB}.{" "}
                                  {item.aiExplanation ?? item.clash.advice}{" "}
                                  <a href={item.clash.sourceUrl} target="_blank" rel="noreferrer">
                                    DDInter record
                                  </a>
                                  <ResearchAsk
                                    enabled={researchMode}
                                    claim={researchClaim([item.aiExplanation ?? item.clash.advice])}
                                    saved={researchResults}
                                    pendingClaim={pendingClaim}
                                    error={researchError}
                                    onAsk={onResearch}
                                  />
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </details>
                  ) : null}
                </div>
              ) : (
                <p className="notice" data-testid="no-clash-notice">
                  No clash found in our data.
                </p>
              )}

              {reconciled.duplicateIngredients.length > 0 ? (
                <div className="visit-col" style={{ marginTop: "var(--space-2)" }}>
                  <h4 className="visit-card-title" style={{ margin: 0 }}>
                    Duplicate active ingredients
                  </h4>
                  <ul className="visit-list" data-testid="duplicate-list">
                    {reconciled.duplicateIngredients.map((dup) => (
                      <li key={dup.genericId} className="visit-item">
                        <strong>{dup.genericName}</strong>{" "}
                        ({dup.products.map((p) => p.brandName ?? p.medicinePhrase).join(", ")})
                        <p style={{ margin: "var(--space-1) 0 0" }}>{dup.advice}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {unresolvedMedicines.length > 0 || reconciled.notCovered.length > 0 ? (
                <div className="visit-callout" data-testid="unchecked-meds">
                  <h4 className="visit-card-title">What could not be checked</h4>
                  {unresolvedMedicines.length > 0 ? (
                    <ul className="visit-list">
                      {unresolvedMedicines.map((med, idx) => (
                        <li key={`${med.phrase}-${idx}`} className="visit-item">
                          <strong>{med.phrase}</strong> —{" "}
                          {med.ambiguousFamily
                            ? "Ambiguous brand family; exact product not confirmed. Ask your doctor."
                            : "Not matched in our local medicine list. Ask your doctor."}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {reconciled.notCovered.length > 0 ? (
                    <ul
                      className="visit-list"
                      style={{ marginTop: unresolvedMedicines.length > 0 ? "var(--space-2)" : 0 }}
                    >
                      {reconciled.notCovered.map((pair, idx) => (
                        <li key={`${pair.genericA}-${pair.genericB}-${idx}`} className="visit-item">
                          {describeUncheckedPair(pair)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              <p className="visit-muted">{DDINTER_CREDIT}</p>
            </>
          )}
        </div>
      </Card>

      {/* 2. Logged things never mentioned */}
      <Card>
        <div className="visit-col">
          <h3 className="visit-section-heading">2. Logged things never mentioned</h3>
          {reconciled.noSpeechHeard ? (
            <p className="visit-muted">No speech was heard, so no unmentioned claim is made.</p>
          ) : !reconciled.loggedItemsChecked ? (
            <p className="visit-muted" data-testid="logged-items-not-checked">
              {reconciled.briefPrepareError
                ? `${reconciled.briefPrepareError.message} Logged brief items were not checked.`
                : reconciled.hasUntranscribedParts && !reconciled.hasTranscript
                  ? "Not checked — recording was not transcribed yet."
                  : reconciled.hasBrief
                    ? "No logged brief items were in this visit's brief."
                    : "Not checked — no visit brief was prepared from your history."}
            </p>
          ) : neverMentioned.length === 0 ? (
            <p className="visit-muted">
              {reconciled.neverMentioned.length > 0
                ? "The medicines from your brief are listed under 4. Medicines never mentioned."
                : reconciled.hasUntranscribedParts
                  ? "Unknown — part of the recording was not transcribed."
                  : reconciled.aiFailed
                    ? `Could not check — ${reconciled.aiError?.message ?? "AI is busy."} Use Retry report above.`
                    : "Nothing from your logged brief items appears unmentioned."}
            </p>
          ) : (
            <>
            <p className="visit-ask-lead">Ask your doctor about:</p>
            <ul className="visit-list" data-testid="never-mentioned-list">
              {neverMentioned.map((item) => (
                <li key={item.id} className="visit-item">
                  <p style={{ margin: 0 }}>{item.text}</p>
                  <p className="visit-source">Source: {item.sourceLabel}</p>
                </li>
              ))}
            </ul>
            </>
          )}
        </div>
      </Card>

      {/* 3. Questions still unasked */}
      <Card>
        <div className="visit-col">
          <h3 className="visit-section-heading">3. Questions still unasked</h3>
          {reconciled.noSpeechHeard ? (
            <p className="visit-muted">No speech was heard, so no unasked claim is made.</p>
          ) : !reconciled.questionsChecked ? (
            <p className="visit-muted" data-testid="questions-not-checked">
              {reconciled.briefPrepareError
                ? `${reconciled.briefPrepareError.message} Planned questions were not checked.`
                : reconciled.hasUntranscribedParts && !reconciled.hasTranscript
                  ? "Not checked — recording was not transcribed yet."
                  : reconciled.hasBrief
                    ? "No planned questions were in this visit's brief."
                    : "Not checked — no visit brief was prepared for this visit."}
            </p>
          ) : reconciled.questionsUnasked.length === 0 ? (
            <p className="visit-muted">
              {reconciled.hasUntranscribedParts
                ? "Unknown — part of the recording was not transcribed."
                : reconciled.aiFailed
                  ? `Could not check — ${reconciled.aiError?.message ?? "AI is busy."} Use Retry report above.`
                  : "No planned questions were left unasked."}
            </p>
          ) : (
            <>
            <p className="visit-ask-lead">Ask your doctor:</p>
            <ul className="visit-list" data-testid="questions-unasked-list">
              {reconciled.questionsUnasked.map((item) => (
                <li key={item.id} className="visit-item">
                  <p style={{ margin: 0 }}>{item.text}</p>
                  <p className="visit-source">Source: {item.sourceLabel}</p>
                </li>
              ))}
            </ul>
            </>
          )}
        </div>
      </Card>

      {/* 4. Medicines never mentioned */}
      <Card>
        <div className="visit-col">
          <h3 className="visit-section-heading">4. Medicines never mentioned</h3>
          {reconciled.possiblyMentionedMedicines.length > 0 ? (
            <ul className="visit-list" data-testid="possibly-mentioned-meds">
              {reconciled.possiblyMentionedMedicines.map((pm) => (
                <li key={pm.medicineId} className="visit-item">
                  <strong>{pm.medicineName}</strong> — Heard &ldquo;{pm.matchedText}&rdquo; in
                  the transcript; ask your doctor if this covered {pm.medicineName}.
                  <blockquote className="visit-quote">{pm.quote}</blockquote>
                </li>
              ))}
            </ul>
          ) : null}

          {medicinesNeverMentioned.length === 0 ? (
            <p className="visit-muted">
              {reconciled.noSpeechHeard
                ? "No speech was heard, so no unmentioned claim is made."
                : reconciled.hasUntranscribedParts
                  ? "Unknown — part of the recording was not transcribed."
                  : reconciled.aiFailed
                    ? `Could not check — ${reconciled.aiError?.message ?? "AI is busy."} Use Retry report above.`
                    : "No active medicines appear unmentioned."}
            </p>
          ) : (
            <>
            <p className="visit-ask-lead">Ask your doctor about these active medicines:</p>
            <ul className="visit-list" data-testid="meds-never-mentioned-list">
              {medicinesNeverMentioned.map((med) => (
                <li key={med.id} className="visit-item">
                  <p style={{ margin: 0 }}>
                    <strong>{med.name}</strong>
                    {med.doseAsSaid ? ` (${med.doseAsSaid})` : ""}
                  </p>
                  <p className="visit-source">Source: {med.sourceLabel}</p>
                </li>
              ))}
            </ul>
            </>
          )}
        </div>
      </Card>

      {/* Unknown status when parts were not transcribed */}
      {reconciled.unknownItems.length > 0 || reconciled.unknownMedicines.length > 0 ? (
        <Card>
          <div className="visit-col" data-testid="unknown-mention-section">
            <h3 className="visit-section-heading">Could not verify (incomplete transcript)</h3>
            <p className="visit-muted">
              Part of the recording was not transcribed, so we cannot say whether these came up:
            </p>
            <ul className="visit-list">
              {reconciled.unknownItems.map((item) => (
                <li key={item.id} className="visit-item">
                  {item.text} <span className="visit-muted">({item.sourceLabel})</span>
                </li>
              ))}
              {reconciled.unknownMedicines.map((med) => (
                <li key={med.id} className="visit-item">
                  {med.name} <span className="visit-muted">({med.sourceLabel})</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      ) : null}

      {/* 5. Better answers using your history */}
      <Card>
        <div className="visit-col">
          <h3 className="visit-section-heading">5. Better answers using your history</h3>
          {reconciled.betterAnswers.length === 0 ? (
            <p className="visit-muted">
              No extra history follow-ups noted for this visit.
            </p>
          ) : (
            <ul className="visit-list" data-testid="better-answers-list">
              {reconciled.betterAnswers.map((ans) => (
                <li key={`${ans.questionId}-${ans.historyId}`} className="visit-item">
                  <strong>{ans.questionText}</strong>
                  <p style={{ margin: "var(--space-1) 0 0" }}>{ans.text}</p>
                  <p className="visit-source">Source: {ans.historySourceLabel}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      <AfterVisitSection
        afterData={afterData}
        afterError={afterError}
        confirmed={confirmed}
        activeMedicines={activeMedicines}
        researchMode={researchMode}
        researchResults={researchResults}
        pendingClaim={pendingClaim}
        researchError={researchError}
        retrying={retryingReport}
        onRetry={onRetryReport}
        onConfirm={onConfirmAfter}
        onResearch={onResearch}
      />
    </div>
  );
}
