import { useState } from "react";
import type { ApiError } from "@mentioned/core/contract";
import type { ConfirmedAfterVisit, MedicineRecord, VisitAfterData, VisitResearchResult } from "@mentioned/core/store";
import { Button } from "../../../ui/button";
import { Card } from "../../../ui/card";
import { Notice } from "../../../ui/notice";
import { DEMO_LONG_TEXT_MAX, DEMO_SHORT_TEXT_MAX } from "../../../ui/limits";
import {
  classifyHeardPrescriptions,
  confirmedMedicineByHeardRow,
  researchClaim,
  type AfterVisitSelection,
} from "../logic";
import { ResearchAsk } from "./ResearchNote";

function draftFrom(
  after: VisitAfterData,
  confirmed: ConfirmedAfterVisit | undefined,
): AfterVisitSelection {
  const savedMeds = confirmedMedicineByHeardRow(after.heardPrescriptions, confirmed?.medicines);
  const savedNotes = new Map((confirmed?.instructions ?? []).map((item) => [item.quote, item]));
  const ticks = confirmed !== undefined;
  return {
    medicines: after.heardPrescriptions.map((item, index) => {
      const saved = savedMeds[index];
      return {
        included: ticks ? saved !== undefined : true,
        name: saved?.name ?? item.name,
        doseAsSaid: saved?.doseAsSaid ?? item.doseAsSaid ?? "",
        timingAsSaid: saved?.timingAsSaid ?? item.timingAsSaid ?? "",
        quote: item.quote,
      };
    }),
    instructions: after.heardInstructions.map((item) => {
      const saved = savedNotes.get(item.quote);
      return {
        included: ticks ? saved !== undefined : true,
        text: saved?.text ?? item.text,
        quote: item.quote,
      };
    }),
    followUp: after.followUp
      ? {
          included: ticks ? confirmed?.followUp?.quote === after.followUp.quote : true,
          whenAsSaid: confirmed?.followUp?.whenAsSaid ?? after.followUp.whenAsSaid,
          quote: after.followUp.quote,
        }
      : null,
  };
}

export function AfterVisitSection({
  afterData,
  afterError,
  confirmed,
  activeMedicines,
  researchMode,
  researchResults,
  pendingClaim,
  researchError,
  retrying,
  onRetry,
  onConfirm,
  onResearch,
}: {
  afterData: VisitAfterData | null;
  afterError?: ApiError | null;
  confirmed?: ConfirmedAfterVisit;
  activeMedicines: readonly MedicineRecord[];
  researchMode: boolean;
  researchResults: readonly VisitResearchResult[];
  pendingClaim?: string | null;
  researchError?: { claim: string; error: ApiError } | null;
  retrying?: boolean;
  onRetry?: () => void;
  onConfirm?: (selection: AfterVisitSelection) => Promise<void>;
  onResearch?: (claim: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<AfterVisitSelection | null>(null);
  const [sourceKey, setSourceKey] = useState("");
  const [saving, setSaving] = useState(false);
  const key = JSON.stringify({
    prescriptions: afterData?.heardPrescriptions ?? [],
    instructions: afterData?.heardInstructions ?? [],
    followUp: afterData?.followUp ?? null,
    confirmed: confirmed ?? null,
  });
  if (afterData && key !== sourceKey) {
    setSourceKey(key);
    setDraft(draftFrom(afterData, confirmed));
  }
  const selection = draft;

  const save = async () => {
    if (!selection || !onConfirm || saving) return;
    setSaving(true);
    try {
      await onConfirm(selection);
    } finally {
      setSaving(false);
    }
  };

  if (afterError && !afterData) {
    return (
      <Card>
        <div className="visit-col" data-testid="after-visit">
          <h3 className="visit-section-heading">After the visit</h3>
          <Notice>{afterError.message}</Notice>
          {onRetry ? (
            <div className="visit-row">
              <Button className="button-subtle" disabled={retrying} onClick={onRetry}>
                {retrying ? "Trying again..." : "Try again"}
              </Button>
            </div>
          ) : null}
        </div>
      </Card>
    );
  }

  if (!afterData || !selection) return null;
  const hasItems =
    selection.medicines.length > 0 || selection.instructions.length > 0 || selection.followUp !== null;
  if (!hasItems) return null;

  const savedRows = confirmedMedicineByHeardRow(
    selection.medicines.map((row) => ({ name: row.name, quote: row.quote })),
    confirmed?.medicines,
  );
  const classified = classifyHeardPrescriptions(
    selection.medicines.map((item) => ({
      name: item.name,
      quote: item.quote,
      ...(item.doseAsSaid.trim() ? { doseAsSaid: item.doseAsSaid.trim() } : {}),
      ...(item.timingAsSaid.trim() ? { timingAsSaid: item.timingAsSaid.trim() } : {}),
    })),
    activeMedicines,
  );

  return (
    <Card>
      <div className="visit-col" data-testid="after-visit">
        <h3 className="visit-section-heading">After the visit</h3>
        <p className="visit-muted">Untick or edit anything before it is saved. Nothing is saved until you confirm.</p>
        {confirmed ? <p data-testid="after-saved">Saved in memory.</p> : null}
        <ul className="visit-list" data-testid="heard-prescriptions-list">
          {selection.medicines.map((item, index) => {
            const savedRow = savedRows[index];
            const status =
              classified.find((entry) => entry.prescription.quote === item.quote && entry.prescription.name === item.name) ??
              classified.find((entry) => entry.prescription.quote === item.quote);
            const claim = researchClaim([item.name, item.doseAsSaid, item.timingAsSaid]);
            return (
              <li key={`${item.quote}\n${index}`} className="visit-item">
                <label className="visit-check">
                  <input
                    type="checkbox"
                    checked={item.included}
                    aria-label={`Save ${item.name}`}
                    onChange={(event) => {
                      const included = event.target.checked;
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              medicines: current.medicines.map((row, rowIndex) =>
                                rowIndex === index ? { ...row, included } : row,
                              ),
                            }
                          : current,
                      );
                    }}
                  />
                  <span>
                    {savedRow?.created
                      ? "Saved from this visit"
                      : status?.status === "already_listed"
                        ? "Already in your list"
                        : status?.status === "changed"
                          ? `Changed from ${status.matchedActiveName}`
                          : "New"}
                  </span>
                </label>
                <label className="visit-label">
                  Medicine name
                  <input
                    className="visit-input"
                    value={item.name}
                    maxLength={DEMO_SHORT_TEXT_MAX}
                    onChange={(event) => {
                      const name = event.target.value;
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              medicines: current.medicines.map((row, rowIndex) =>
                                rowIndex === index ? { ...row, name } : row,
                              ),
                            }
                          : current,
                      );
                    }}
                  />
                </label>
                <label className="visit-label">
                  Dose as said
                  <input
                    className="visit-input"
                    value={item.doseAsSaid}
                    maxLength={DEMO_SHORT_TEXT_MAX}
                    onChange={(event) => {
                      const doseAsSaid = event.target.value;
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              medicines: current.medicines.map((row, rowIndex) =>
                                rowIndex === index ? { ...row, doseAsSaid } : row,
                              ),
                            }
                          : current,
                      );
                    }}
                  />
                </label>
                <label className="visit-label">
                  Timing as said
                  <input
                    className="visit-input"
                    value={item.timingAsSaid}
                    maxLength={DEMO_SHORT_TEXT_MAX}
                    onChange={(event) => {
                      const timingAsSaid = event.target.value;
                      setDraft((current) =>
                        current
                          ? {
                              ...current,
                              medicines: current.medicines.map((row, rowIndex) =>
                                rowIndex === index ? { ...row, timingAsSaid } : row,
                              ),
                            }
                          : current,
                      );
                    }}
                  />
                </label>
                <blockquote className="visit-quote">{item.quote}</blockquote>
                <ResearchAsk
                  enabled={researchMode}
                  claim={claim}
                  saved={researchResults}
                  pendingClaim={pendingClaim}
                  error={researchError}
                  onAsk={onResearch}
                />
              </li>
            );
          })}
        </ul>
        <ul className="visit-list">
          {selection.instructions.map((item, index) => (
            <li key={item.quote} className="visit-item">
              <label className="visit-check">
                <input
                  type="checkbox"
                  checked={item.included}
                  aria-label={`Save instruction ${index + 1}`}
                  onChange={(event) => {
                    const included = event.target.checked;
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            instructions: current.instructions.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, included } : row,
                            ),
                          }
                        : current,
                    );
                  }}
                />
                <span>Instruction</span>
              </label>
              <label className="visit-label">
                Instruction
                <textarea
                  className="visit-textarea visit-textarea-compact"
                  rows={2}
                  value={item.text}
                  maxLength={DEMO_LONG_TEXT_MAX}
                  onChange={(event) => {
                    const text = event.target.value;
                    setDraft((current) =>
                      current
                        ? {
                            ...current,
                            instructions: current.instructions.map((row, rowIndex) =>
                              rowIndex === index ? { ...row, text } : row,
                            ),
                          }
                        : current,
                    );
                  }}
                />
              </label>
              <blockquote className="visit-quote">{item.quote}</blockquote>
              <ResearchAsk
                enabled={researchMode}
                claim={researchClaim([item.text])}
                saved={researchResults}
                pendingClaim={pendingClaim}
                error={researchError}
                onAsk={onResearch}
              />
            </li>
          ))}
        </ul>
        {selection.followUp ? (
          <div className="visit-item">
            <label className="visit-check">
              <input
                type="checkbox"
                checked={selection.followUp.included}
                aria-label="Save follow-up"
                onChange={(event) => {
                  const included = event.target.checked;
                  setDraft((current) =>
                    current?.followUp ? { ...current, followUp: { ...current.followUp, included } } : current,
                  );
                }}
              />
              <span>Follow-up</span>
            </label>
            <label className="visit-label">
              Follow-up as said
              <input
                className="visit-input"
                data-testid="follow-up-as-said"
                value={selection.followUp.whenAsSaid}
                onChange={(event) => {
                  const whenAsSaid = event.target.value;
                  setDraft((current) =>
                    current?.followUp ? { ...current, followUp: { ...current.followUp, whenAsSaid } } : current,
                  );
                }}
              />
            </label>
            <blockquote className="visit-quote">{selection.followUp.quote}</blockquote>
          </div>
        ) : null}
        {onConfirm ? (
          <div className="visit-row">
            <Button className="button-primary" disabled={saving} onClick={() => void save()}>
              {saving ? "Saving..." : "Save to memory"}
            </Button>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
