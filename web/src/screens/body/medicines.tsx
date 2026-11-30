import { useState } from "react";
import { useSearchParams } from "react-router";
import type { Language, MedicineRecord } from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { TextField } from "../../ui/field";
import { Screen } from "../../ui/screen";
import { ScrollTarget } from "../../ui/scroll-target";
import { useCrisis } from "../../ui/crisis";
import { useStoreQuery } from "../../store";
import { SampleNotice } from "../sample-notice";
import { useScreenServices } from "../services";
import { ClashPanel } from "./clash-panel";
import { blankToUndefined, dayInputValue, dayLabel } from "./format";
import { MedicineMatch } from "./medicine-match";
import "../care.css";

type Draft = {
  phrase: string;
  dose: string;
  timing: string;
  startedAt: string;
  notes: string;
};

const EMPTY_DRAFT: Draft = { phrase: "", dose: "", timing: "", startedAt: "", notes: "" };

function draftFrom(medicine: MedicineRecord): Draft {
  return {
    phrase: medicine.phraseAsSaid,
    dose: medicine.doseAsSaid ?? "",
    timing: medicine.timingAsSaid ?? "",
    startedAt: medicine.startedAt ? dayInputValue(medicine.startedAt) : "",
    notes: medicine.notes ?? "",
  };
}

function genericText(medicine: MedicineRecord): string {
  const ingredients = medicine.resolved?.ingredients ?? [];
  if (ingredients.length > 0) {
    return ingredients
      .map((item) => (item.strength ? `${item.genericName} ${item.strength}` : item.genericName))
      .join(", ");
  }
  if (medicine.resolved?.confidence === "unknown") {
    return "Saved as typed. No generic match is stored for this name.";
  }
  return "No generic match is stored for this name.";
}

export function MedicinesScreen() {
  const { store, now } = useScreenServices();
  const crisis = useCrisis();
  const [params] = useSearchParams();
  const focus = params.get("focus");
  const query = useStoreQuery(
    "medicines",
    async (current) => {
      const [meta, settings, medicines] = await Promise.all([
        current.getMeta(),
        current.getSettings(),
        current.listMedicines(),
      ]);
      return { meta, settings, medicines };
    },
    store,
  );
  const [manualId, setManualId] = useState<string | null | undefined>(undefined);
  const [addNonce, setAddNonce] = useState(0);
  const [pending, setPending] = useState<MedicineRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stoppedChoice, setStoppedChoice] = useState<boolean | null>(null);
  const data = query.data;
  const openId = manualId === undefined ? focus : manualId;
  const editing = data?.medicines.find((medicine) => medicine.id === openId) ?? null;
  const current = (data?.medicines ?? []).filter((medicine) => medicine.stoppedAt === undefined);
  const stopped = (data?.medicines ?? []).filter((medicine) => medicine.stoppedAt !== undefined);

  async function remove(medicine: MedicineRecord) {
    setError(null);
    await store.deleteMedicine(medicine.id);
    setPending(null);
    setManualId(null);
    setNotice("Removed.");
  }

  async function saveUnchanged(medicine: MedicineRecord, draft: Draft) {
    setError(null);
    crisis.considerAnswer([draft.phrase, draft.dose, draft.timing, draft.notes].filter(Boolean).join("\n"));
    const next: MedicineRecord = { ...medicine, updatedAt: now() };
    const dose = blankToUndefined(draft.dose);
    const timing = blankToUndefined(draft.timing);
    const started = blankToUndefined(draft.startedAt);
    const notes = blankToUndefined(draft.notes);
    if (dose) next.doseAsSaid = dose;
    else delete next.doseAsSaid;
    if (timing) next.timingAsSaid = timing;
    else delete next.timingAsSaid;
    if (started) next.startedAt = started;
    else delete next.startedAt;
    if (notes) next.notes = notes;
    else delete next.notes;
    await store.putMedicine(next);
    setManualId(null);
    setNotice("Saved.");
  }

  return (
    <Screen title="Medicines">
      <div className="stack">
        {query.loading && !data ? <p className="working" role="status">Loading your records.</p> : null}
        {query.error ? <p role="alert">{query.error.message}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {notice ? <p role="status">{notice}</p> : null}
        {data ? <SampleNotice lifecycle={data.meta?.lifecycle} /> : null}
        {data ? (
          <ClashPanel medicines={data.medicines} enabled={data.settings.clashCheckEnabled} />
        ) : null}
        {data && !editing ? (
          <MedicineForm
            key={`add-${addNonce}`}
            language={data.settings.language}
            onSaved={() => {
              setAddNonce((value) => value + 1);
              setNotice("Saved.");
            }}
          />
        ) : null}
        <MedicineList
          title="Current medicines"
          empty={data && current.length === 0 ? "No current medicines." : ""}
          medicines={current}
          editing={editing}
          pending={pending}
          language={data?.settings.language ?? "en"}
          onEdit={(medicine) => {
            setNotice(null);
            setManualId(medicine.id);
          }}
          onDelete={(medicine) => {
            setNotice(null);
            setPending(medicine);
          }}
          onCancelEdit={() => setManualId(null)}
          onSaved={() => {
            setManualId(null);
            setNotice("Saved.");
          }}
          onUnchanged={(medicine, draft) => {
            void saveUnchanged(medicine, draft).catch((err: unknown) => {
              setError(err instanceof Error ? err.message : "That medicine could not be saved.");
            });
          }}
          onConfirmDelete={() => {
            if (!pending) return;
            void remove(pending).catch((err: unknown) => {
              setError(err instanceof Error ? err.message : "That medicine could not be removed.");
            });
          }}
          onCancelDelete={() => setPending(null)}
        />
        {stopped.length > 0 ? (
        <details
          className="disclosure"
          open={stoppedChoice ?? stopped.some((medicine) => medicine.id === openId)}
          onToggle={(event) => setStoppedChoice(event.currentTarget.open)}
        >
          <summary>
            <h2 className="care-summary-title">Stopped</h2>
            <span className="muted">{stopped.length}</span>
          </summary>
          <p className="muted">To start one again, add it once more.</p>
          <MedicineCards
            medicines={stopped}
            editing={editing}
            pending={pending}
            language={data?.settings.language ?? "en"}
            onEdit={(medicine) => setManualId(medicine.id)}
            onDelete={setPending}
            onCancelEdit={() => setManualId(null)}
            onSaved={() => {
              setManualId(null);
              setNotice("Saved.");
            }}
            onUnchanged={(medicine, draft) => {
              void saveUnchanged(medicine, draft).catch((err: unknown) => {
                setError(err instanceof Error ? err.message : "That medicine could not be saved.");
              });
            }}
            onConfirmDelete={() => {
              if (!pending) return;
              void remove(pending).catch((err: unknown) => {
                setError(err instanceof Error ? err.message : "That medicine could not be removed.");
              });
            }}
            onCancelDelete={() => setPending(null)}
          />
        </details>
        ) : null}
      </div>
    </Screen>
  );
}

function MedicineList({
  title,
  empty,
  medicines,
  editing,
  pending,
  language,
  onEdit,
  onDelete,
  onCancelEdit,
  onSaved,
  onUnchanged,
  onConfirmDelete,
  onCancelDelete,
}: {
  title: string;
  empty: string;
  medicines: MedicineRecord[];
  editing: MedicineRecord | null;
  pending: MedicineRecord | null;
  language: Language;
  onEdit: (medicine: MedicineRecord) => void;
  onDelete: (medicine: MedicineRecord) => void;
  onCancelEdit: () => void;
  onSaved: () => void;
  onUnchanged: (medicine: MedicineRecord, draft: Draft) => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}) {
  return (
    <section className="stack">
      <h2>{title}</h2>
      {empty ? <p>{empty}</p> : null}
      <MedicineCards
        medicines={medicines}
        editing={editing}
        pending={pending}
        language={language}
        onEdit={onEdit}
        onDelete={onDelete}
        onCancelEdit={onCancelEdit}
        onSaved={onSaved}
        onUnchanged={onUnchanged}
        onConfirmDelete={onConfirmDelete}
        onCancelDelete={onCancelDelete}
      />
    </section>
  );
}

function MedicineCards({
  medicines,
  editing,
  pending,
  language,
  onEdit,
  onDelete,
  onCancelEdit,
  onSaved,
  onUnchanged,
  onConfirmDelete,
  onCancelDelete,
}: {
  medicines: MedicineRecord[];
  editing: MedicineRecord | null;
  pending: MedicineRecord | null;
  language: Language;
  onEdit: (medicine: MedicineRecord) => void;
  onDelete: (medicine: MedicineRecord) => void;
  onCancelEdit: () => void;
  onSaved: () => void;
  onUnchanged: (medicine: MedicineRecord, draft: Draft) => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
}) {
  return (
    <ul className="list care-rows">
      {medicines.map((medicine) => (
        <li key={medicine.id}>
          {editing?.id === medicine.id ? (
            <ScrollTarget>
              <MedicineForm
                key={medicine.id}
                language={language}
                existing={medicine}
                onCancel={onCancelEdit}
                onSaved={onSaved}
                onUnchanged={(draft) => onUnchanged(medicine, draft)}
              />
            </ScrollTarget>
          ) : (
            <Card>
              <p className="med-name">{medicine.name}</p>
              {medicine.name !== medicine.phraseAsSaid ? <p className="med-said">You wrote {medicine.phraseAsSaid}.</p> : null}
              {medicine.doseAsSaid || medicine.timingAsSaid ? (
                <p className="med-detail">
                  {[medicine.doseAsSaid, medicine.timingAsSaid].filter(Boolean).join(" · ")}
                </p>
              ) : null}
              <p className="med-generic">{genericText(medicine)}</p>
              {medicine.stoppedAt ? <p className="muted">Stopped {dayLabel(medicine.stoppedAt)}</p> : null}
              <div className="row care-actions">
                <Button aria-label={`Edit ${medicine.phraseAsSaid}`} onClick={() => onEdit(medicine)}>
                  Edit
                </Button>
                <Button aria-label={`Delete ${medicine.phraseAsSaid}`} onClick={() => onDelete(medicine)}>
                  Delete
                </Button>
              </div>
            </Card>
          )}
          {pending?.id === medicine.id ? (
            <ConfirmPanel
              title="Delete this medicine"
              body="This removes this medicine from this browser."
              confirmLabel="Delete"
              onConfirm={onConfirmDelete}
              onCancel={onCancelDelete}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function MedicineForm({
  language,
  existing,
  onCancel,
  onSaved,
  onUnchanged,
}: {
  language: Language;
  existing?: MedicineRecord;
  onCancel?: () => void;
  onSaved: () => void;
  onUnchanged?: (draft: Draft) => void;
}) {
  const crisis = useCrisis();
  const [draft, setDraft] = useState<Draft>(existing ? draftFrom(existing) : EMPTY_DRAFT);
  const [matching, setMatching] = useState(false);
  const phrase = draft.phrase.trim();
  const changed = !existing || phrase !== existing.phraseAsSaid;

  function update(partial: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...partial }));
  }

  if (matching && phrase) {
    return (
      <MedicineMatch
        phrase={phrase}
        language={language}
        {...(existing ? { existing } : {})}
        {...(blankToUndefined(draft.dose) ? { doseAsSaid: blankToUndefined(draft.dose) } : {})}
        {...(blankToUndefined(draft.timing) ? { timingAsSaid: blankToUndefined(draft.timing) } : {})}
        {...(blankToUndefined(draft.startedAt) ? { startedAt: blankToUndefined(draft.startedAt) } : {})}
        {...(blankToUndefined(draft.notes) ? { notes: blankToUndefined(draft.notes) } : {})}
        onSaved={onSaved}
        onCancel={() => setMatching(false)}
      />
    );
  }

  return (
    <Card>
      <div className="stack">
        <h2>{existing ? "Edit medicine" : "Add a medicine"}</h2>
        <TextField id="med-phrase" label="Medicine name" value={draft.phrase} onChange={(value) => update({ phrase: value })} />
        <details className="care-more" open={existing ? true : undefined}>
          <summary>Dose, timing, notes</summary>
          <div className="stack">
        <TextField id="med-dose" label="Dose" value={draft.dose} onChange={(value) => update({ dose: value })} />
        <TextField id="med-timing" label="Timing" value={draft.timing} onChange={(value) => update({ timing: value })} />
        <TextField
          id="med-started"
          label="Started"
          type="date"
          value={draft.startedAt}
          onChange={(value) => update({ startedAt: value })}
        />
        <TextField id="med-notes" label="Notes" value={draft.notes} onChange={(value) => update({ notes: value })} multiline />
          </div>
        </details>
        <div className="row">
          <Button
            className="button-primary"
            disabled={!phrase}
            onClick={() => {
              crisis.considerAnswer([phrase, draft.dose, draft.timing, draft.notes].filter(Boolean).join("\n"));
              if (changed) setMatching(true);
              else onUnchanged?.(draft);
            }}
          >
            {changed ? "Check this medicine" : "Save changes"}
          </Button>
          {onCancel ? <Button className="button-subtle" onClick={onCancel}>Cancel</Button> : null}
        </div>
      </div>
    </Card>
  );
}
