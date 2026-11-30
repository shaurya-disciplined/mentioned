import { useState } from "react";
import { useSearchParams } from "react-router";
import type {
  AllergyRecord,
  BodyEntry,
  MedicineRecord,
  ReportRecord,
  VisitRecord,
} from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { Choice, Fieldset, TextField } from "../../ui/field";
import { Screen } from "../../ui/screen";
import { ScrollTarget } from "../../ui/scroll-target";
import { useCrisis } from "../../ui/crisis";
import { useStoreQuery } from "../../store";
import { SampleNotice } from "../sample-notice";
import { useScreenServices } from "../services";
import { dayInputValue, dayLabel, timeValue, blankToUndefined } from "./format";
import { MedicineMatch } from "./medicine-match";

type Filters = {
  symptoms: boolean;
  medicines: boolean;
  visits: boolean;
  reports: boolean;
};

type ItemKind = "entry" | "medicine" | "visit" | "report" | "allergy";

type Item = {
  id: string;
  kind: ItemKind;
  at: string;
  title: string;
  label: string;
};

type Bundle = {
  entries: BodyEntry[];
  medicines: MedicineRecord[];
  visits: VisitRecord[];
  reports: ReportRecord[];
  allergies: AllergyRecord[];
  language: "en" | "hi" | "hinglish";
  lifecycle: string | undefined;
};

const DEFAULT_FILTERS: Filters = {
  symptoms: true,
  medicines: true,
  visits: true,
  reports: true,
};

function dateOrOriginal(field: string, original: string): string {
  if (!field) return original;
  if (field === dayInputValue(original)) return original;
  return field;
}

function entryItem(entry: BodyEntry): Item {
  return {
    id: entry.id,
    kind: "entry",
    at: entry.at,
    title: entry.title,
    label: entry.kind === "symptom" ? "symptom" : "note",
  };
}

export function MemoryScreen() {
  const { store } = useScreenServices();
  const [params] = useSearchParams();
  const focus = params.get("focus");
  const query = useStoreQuery(
    "memory",
    async (current) => {
      const [meta, settings, entries, medicines, visits, reports, allergies] = await Promise.all([
        current.getMeta(),
        current.getSettings(),
        current.listEntries(),
        current.listMedicines(),
        current.listVisits(),
        current.listReports(),
        current.listAllergies(),
      ]);
      const bundle: Bundle = {
        entries,
        medicines,
        visits,
        reports,
        allergies,
        language: settings.language,
        lifecycle: meta?.lifecycle,
      };
      return bundle;
    },
    store,
  );
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [manual, setManual] = useState<{ id: string; mode: "view" | "edit" } | null | undefined>(undefined);
  const [pending, setPending] = useState<Item | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const data = query.data;
  const open = manual === undefined ? (focus ? { id: focus, mode: "view" as const } : null) : manual;

  const timeline = data ? visibleTimeline(data, filters) : [];
  const openItem = data && open ? findItem(data, open.id) : null;

  async function remove(item: Item) {
    setError(null);
    if (item.kind === "entry") await store.deleteEntry(item.id);
    else if (item.kind === "medicine") await store.deleteMedicine(item.id);
    else if (item.kind === "visit") await store.deleteVisit(item.id);
    else if (item.kind === "report") await store.deleteReport(item.id);
    else await store.deleteAllergy(item.id);
    setPending(null);
    setManual(null);
    setNotice("Removed.");
  }

  return (
    <Screen title="Memory">
      <div className="stack">
        {query.loading && !data ? <p className="working" role="status">Loading your records.</p> : null}
        {query.error ? <p role="alert">{query.error.message}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {notice ? <p role="status">{notice}</p> : null}
        {data ? <SampleNotice lifecycle={data.lifecycle} /> : null}
        <Fieldset legend="Show">
          <Choice
            id="filter-symptoms"
            label="Symptoms"
            checked={filters.symptoms}
            onChange={(symptoms) => setFilters((current) => ({ ...current, symptoms }))}
          />
          <Choice
            id="filter-medicines"
            label="Medicines"
            checked={filters.medicines}
            onChange={(medicines) => setFilters((current) => ({ ...current, medicines }))}
          />
          <Choice
            id="filter-visits"
            label="Visits"
            checked={filters.visits}
            onChange={(visits) => setFilters((current) => ({ ...current, visits }))}
          />
          <Choice
            id="filter-reports"
            label="Reports"
            checked={filters.reports}
            onChange={(reports) => setFilters((current) => ({ ...current, reports }))}
          />
        </Fieldset>
        <section className="stack">
          <h2>Timeline</h2>
          {data && timeline.length === 0 ? <p>Nothing matches these filters.</p> : null}
          <ul className="list">
            {timeline.map((item) => (
              <li key={`${item.kind}-${item.id}`}>
                <Card>
                  <p>{item.title}</p>
                  <p className="muted">
                    {dayLabel(item.at)} · {item.label}
                  </p>
                  <div className="row item-actions">
                    <Button aria-label={`View ${item.label} ${item.title}`} onClick={() => setManual({ id: item.id, mode: "view" })}>
                      View
                    </Button>
                    <Button aria-label={`Edit ${item.label} ${item.title}`} onClick={() => setManual({ id: item.id, mode: "edit" })}>
                      Edit
                    </Button>
                    <Button
                      aria-label={`Delete ${item.label} ${item.title}`}
                      onClick={() => {
                        setNotice(null);
                        setPending(item);
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </Card>
                {pending?.id === item.id && pending.kind === item.kind ? (
                  <ConfirmPanel
                    title={`Delete this ${pending.label}`}
                    body={deleteBody(pending.kind)}
                    confirmLabel="Delete"
                    onConfirm={() => {
                      void remove(pending).catch((err: unknown) => {
                        setError(err instanceof Error ? err.message : "That record could not be removed.");
                      });
                    }}
                    onCancel={() => setPending(null)}
                  />
                ) : null}
                {data && openItem?.id === item.id && openItem.kind === item.kind && pending?.id !== item.id ? (
                  <ScrollTarget>
                    <Panel
                      key={`${openItem.kind}-${openItem.id}-${open?.mode ?? "view"}`}
                      bundle={data}
                      item={openItem}
                      mode={open?.mode ?? "view"}
                      onClose={() => setManual(null)}
                      onEdit={() => setManual({ id: openItem.id, mode: "edit" })}
                      onError={setError}
                    />
                  </ScrollTarget>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
        <section className="stack">
          <h2>Allergies</h2>
          {data && data.allergies.length === 0 ? <p>No allergies are stored.</p> : null}
          <ul className="list">
            {(data?.allergies ?? []).map((allergy) => (
              <li key={allergy.id}>
                <Card>
                  <p>{allergy.substance}</p>
                  <p className="muted">{dayLabel(allergy.at)} · allergy</p>
                  <div className="row item-actions">
                    <Button aria-label={`View allergy ${allergy.substance}`} onClick={() => setManual({ id: allergy.id, mode: "view" })}>
                      View
                    </Button>
                    <Button aria-label={`Edit allergy ${allergy.substance}`} onClick={() => setManual({ id: allergy.id, mode: "edit" })}>
                      Edit
                    </Button>
                    <Button
                      aria-label={`Delete allergy ${allergy.substance}`}
                      onClick={() => {
                        setNotice(null);
                        setPending({
                          id: allergy.id,
                          kind: "allergy",
                          at: allergy.at,
                          title: allergy.substance,
                          label: "allergy",
                        });
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </Card>
                {pending?.id === allergy.id && pending.kind === "allergy" ? (
                  <ConfirmPanel
                    title={`Delete this ${pending.label}`}
                    body={deleteBody(pending.kind)}
                    confirmLabel="Delete"
                    onConfirm={() => {
                      void remove(pending).catch((err: unknown) => {
                        setError(err instanceof Error ? err.message : "That record could not be removed.");
                      });
                    }}
                    onCancel={() => setPending(null)}
                  />
                ) : null}
                {data && openItem?.id === allergy.id && openItem.kind === "allergy" && !(pending?.id === allergy.id && pending.kind === "allergy") ? (
                  <ScrollTarget>
                    <Panel
                      key={`${openItem.kind}-${openItem.id}-${open?.mode ?? "view"}`}
                      bundle={data}
                      item={openItem}
                      mode={open?.mode ?? "view"}
                      onClose={() => setManual(null)}
                      onEdit={() => setManual({ id: openItem.id, mode: "edit" })}
                      onError={setError}
                    />
                  </ScrollTarget>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Screen>
  );
}

function deleteBody(kind: ItemKind): string {
  if (kind === "visit") return "This removes the visit and the notes stored with it.";
  if (kind === "medicine") return "This removes this medicine from this browser.";
  if (kind === "report") return "This removes this report from this browser.";
  if (kind === "allergy") return "This removes this allergy from this browser.";
  return "This removes this entry from this browser.";
}

function visibleTimeline(data: Bundle, filters: Filters): Item[] {
  const items: Item[] = [];
  for (const entry of data.entries) {
    if (entry.kind === "symptom" && !filters.symptoms) continue;
    items.push(entryItem(entry));
  }
  if (filters.medicines) {
    for (const medicine of data.medicines) {
      items.push({
        id: medicine.id,
        kind: "medicine",
        at: medicine.startedAt ?? medicine.createdAt,
        title: medicine.name || medicine.phraseAsSaid,
        label: "medicine",
      });
    }
  }
  if (filters.visits) {
    for (const visit of data.visits) {
      items.push({
        id: visit.id,
        kind: "visit",
        at: visit.scheduledAt ?? visit.at,
        title: visit.title,
        label: "visit",
      });
    }
  }
  if (filters.reports) {
    for (const report of data.reports) {
      items.push({
        id: report.id,
        kind: "report",
        at: report.at,
        title: report.title,
        label: "report",
      });
    }
  }
  return items.sort((a, b) => timeValue(b.at) - timeValue(a.at) || a.id.localeCompare(b.id));
}

function findItem(data: Bundle, id: string): Item | null {
  const entry = data.entries.find((item) => item.id === id);
  if (entry) return entryItem(entry);
  const medicine = data.medicines.find((item) => item.id === id);
  if (medicine) {
    return {
      id: medicine.id,
      kind: "medicine",
      at: medicine.startedAt ?? medicine.createdAt,
      title: medicine.name || medicine.phraseAsSaid,
      label: "medicine",
    };
  }
  const visit = data.visits.find((item) => item.id === id);
  if (visit) {
    return {
      id: visit.id,
      kind: "visit",
      at: visit.scheduledAt ?? visit.at,
      title: visit.title,
      label: "visit",
    };
  }
  const report = data.reports.find((item) => item.id === id);
  if (report) {
    return { id: report.id, kind: "report", at: report.at, title: report.title, label: "report" };
  }
  const allergy = data.allergies.find((item) => item.id === id);
  if (allergy) {
    return {
      id: allergy.id,
      kind: "allergy",
      at: allergy.at,
      title: allergy.substance,
      label: "allergy",
    };
  }
  return null;
}

function Panel({
  bundle,
  item,
  mode,
  onClose,
  onEdit,
  onError,
}: {
  bundle: Bundle;
  item: Item;
  mode: "view" | "edit";
  onClose: () => void;
  onEdit: () => void;
  onError: (message: string) => void;
}) {
  if (mode === "edit") {
    return <Editor bundle={bundle} item={item} onClose={onClose} onError={onError} />;
  }
  return <Viewer bundle={bundle} item={item} onClose={onClose} onEdit={onEdit} />;
}

function Viewer({
  bundle,
  item,
  onClose,
  onEdit,
}: {
  bundle: Bundle;
  item: Item;
  onClose: () => void;
  onEdit: () => void;
}) {
  return (
    <Card>
      <div className="stack">
        <h2>{item.title}</h2>
        <Facts bundle={bundle} item={item} />
        <div className="row">
          <Button onClick={onEdit}>Edit this record</Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </Card>
  );
}

function Facts({ bundle, item }: { bundle: Bundle; item: Item }) {
  if (item.kind === "entry") {
    const entry = bundle.entries.find((row) => row.id === item.id);
    if (!entry) return <p>That record is no longer stored.</p>;
    return (
      <dl className="facts">
        <dt>Date</dt>
        <dd>{dayLabel(entry.at)}</dd>
        {entry.onsetAsSaid ? (
          <>
            <dt>Onset</dt>
            <dd>{entry.onsetAsSaid}</dd>
          </>
        ) : null}
        {entry.severityAsSaid ? (
          <>
            <dt>Severity</dt>
            <dd>{entry.severityAsSaid}</dd>
          </>
        ) : null}
        {entry.betterWorseAsSaid ? (
          <>
            <dt>Better or worse</dt>
            <dd>{entry.betterWorseAsSaid}</dd>
          </>
        ) : null}
        {entry.notes ? (
          <>
            <dt>Notes</dt>
            <dd>{entry.notes}</dd>
          </>
        ) : null}
      </dl>
    );
  }
  if (item.kind === "medicine") {
    const medicine = bundle.medicines.find((row) => row.id === item.id);
    if (!medicine) return <p>That record is no longer stored.</p>;
    const generics = (medicine.resolved?.ingredients ?? [])
      .map((ingredient) =>
        ingredient.strength ? `${ingredient.genericName} ${ingredient.strength}` : ingredient.genericName,
      )
      .join(", ");
    return (
      <dl className="facts">
        <dt>Name</dt>
        <dd>{medicine.name}</dd>
        {medicine.doseAsSaid ? (
          <>
            <dt>Dose</dt>
            <dd>{medicine.doseAsSaid}</dd>
          </>
        ) : null}
        {medicine.timingAsSaid ? (
          <>
            <dt>Timing</dt>
            <dd>{medicine.timingAsSaid}</dd>
          </>
        ) : null}
        <dt>Generic</dt>
        <dd>{generics || "No generic match is stored for this name."}</dd>
        {medicine.stoppedAt ? (
          <>
            <dt>Stopped</dt>
            <dd>{dayLabel(medicine.stoppedAt)}</dd>
          </>
        ) : null}
      </dl>
    );
  }
  if (item.kind === "visit") {
    const visit = bundle.visits.find((row) => row.id === item.id);
    if (!visit) return <p>That record is no longer stored.</p>;
    return (
      <dl className="facts">
        <dt>Date</dt>
        <dd>{dayLabel(visit.scheduledAt ?? visit.at)}</dd>
        {visit.doctorOrClinicAsSaid ? (
          <>
            <dt>Doctor or clinic</dt>
            <dd>{visit.doctorOrClinicAsSaid}</dd>
          </>
        ) : null}
        {visit.afterNotes ? (
          <>
            <dt>After the visit</dt>
            <dd>{visit.afterNotes}</dd>
          </>
        ) : null}
      </dl>
    );
  }
  if (item.kind === "report") {
    const report = bundle.reports.find((row) => row.id === item.id);
    if (!report) return <p>That record is no longer stored.</p>;
    return (
      <dl className="facts">
        <dt>Date</dt>
        <dd>{dayLabel(report.at)}</dd>
        {report.sourceAsSaid ? (
          <>
            <dt>Source</dt>
            <dd>{report.sourceAsSaid}</dd>
          </>
        ) : null}
        {report.notes ? (
          <>
            <dt>Notes</dt>
            <dd>{report.notes}</dd>
          </>
        ) : null}
      </dl>
    );
  }
  const allergy = bundle.allergies.find((row) => row.id === item.id);
  if (!allergy) return <p>That record is no longer stored.</p>;
  return (
    <dl className="facts">
      <dt>Date</dt>
      <dd>{dayLabel(allergy.at)}</dd>
      {allergy.reactionAsSaid ? (
        <>
          <dt>Reaction</dt>
          <dd>{allergy.reactionAsSaid}</dd>
        </>
      ) : null}
      {allergy.notes ? (
        <>
          <dt>Notes</dt>
          <dd>{allergy.notes}</dd>
        </>
      ) : null}
    </dl>
  );
}

function Editor({
  bundle,
  item,
  onClose,
  onError,
}: {
  bundle: Bundle;
  item: Item;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const { store, now } = useScreenServices();
  const crisis = useCrisis();
  const [failure, setFailure] = useState<string | null>(null);

  async function commit(work: () => Promise<void>) {
    setFailure(null);
    try {
      await work();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : "That record could not be saved.";
      setFailure(message);
      onError(message);
    }
  }

  if (item.kind === "entry") {
    const entry = bundle.entries.find((row) => row.id === item.id);
    if (!entry) return <p>That record is no longer stored.</p>;
    return (
      <EntryEditor
        entry={entry}
        failure={failure}
        onCancel={onClose}
        onSave={(fields) => {
          const title = fields.title.trim();
          if (!title) {
            setFailure("A title is needed.");
            return;
          }
          crisis.considerAnswer(
            [title, fields.onset, fields.severity, fields.better, fields.notes].filter(Boolean).join("\n"),
          );
          void commit(async () => {
            const next: BodyEntry = {
              ...entry,
              title,
              at: dateOrOriginal(fields.at, entry.at),
              updatedAt: now(),
            };
            const onset = blankToUndefined(fields.onset);
            const severity = blankToUndefined(fields.severity);
            const better = blankToUndefined(fields.better);
            const notes = blankToUndefined(fields.notes);
            if (onset) next.onsetAsSaid = onset;
            else delete next.onsetAsSaid;
            if (severity) next.severityAsSaid = severity;
            else delete next.severityAsSaid;
            if (better) next.betterWorseAsSaid = better;
            else delete next.betterWorseAsSaid;
            if (notes) next.notes = notes;
            else delete next.notes;
            await store.putEntry(next);
          });
        }}
      />
    );
  }

  if (item.kind === "medicine") {
    const medicine = bundle.medicines.find((row) => row.id === item.id);
    if (!medicine) return <p>That record is no longer stored.</p>;
    return (
      <MedicineEditor
        medicine={medicine}
        language={bundle.language}
        failure={failure}
        onCancel={onClose}
        onSaved={onClose}
        onSave={(fields) => {
          crisis.considerAnswer([fields.phrase, fields.dose, fields.timing, fields.notes].filter(Boolean).join("\n"));
          void commit(async () => {
            const next: MedicineRecord = { ...medicine, updatedAt: now() };
            const dose = blankToUndefined(fields.dose);
            const timing = blankToUndefined(fields.timing);
            const started = blankToUndefined(fields.startedAt);
            const notes = blankToUndefined(fields.notes);
            if (dose) next.doseAsSaid = dose;
            else delete next.doseAsSaid;
            if (timing) next.timingAsSaid = timing;
            else delete next.timingAsSaid;
            if (started) next.startedAt = started;
            else delete next.startedAt;
            if (notes) next.notes = notes;
            else delete next.notes;
            await store.putMedicine(next);
          });
        }}
      />
    );
  }

  if (item.kind === "visit") {
    const visit = bundle.visits.find((row) => row.id === item.id);
    if (!visit) return <p>That record is no longer stored.</p>;
    return (
      <VisitEditor
        visit={visit}
        failure={failure}
        onCancel={onClose}
        onSave={(fields) => {
          const title = fields.title.trim();
          if (!title) {
            setFailure("A title is needed.");
            return;
          }
          crisis.considerAnswer([title, fields.doctor, fields.notes].filter(Boolean).join("\n"));
          void commit(async () => {
            const next: VisitRecord = {
              ...visit,
              title,
              at: dateOrOriginal(fields.at, visit.at),
              updatedAt: now(),
            };
            const doctor = blankToUndefined(fields.doctor);
            const notes = blankToUndefined(fields.notes);
            const planned = blankToUndefined(fields.planned);
            if (doctor) next.doctorOrClinicAsSaid = doctor;
            else delete next.doctorOrClinicAsSaid;
            if (notes) next.afterNotes = notes;
            else delete next.afterNotes;
            if (visit.scheduledAt || planned) {
              if (planned) next.scheduledAt = dateOrOriginal(planned, visit.scheduledAt ?? visit.at);
              else delete next.scheduledAt;
            }
            await store.putVisit(next);
          });
        }}
      />
    );
  }

  if (item.kind === "report") {
    const report = bundle.reports.find((row) => row.id === item.id);
    if (!report) return <p>That record is no longer stored.</p>;
    return (
      <ReportEditor
        report={report}
        failure={failure}
        onCancel={onClose}
        onSave={(fields) => {
          const title = fields.title.trim();
          if (!title) {
            setFailure("A title is needed.");
            return;
          }
          crisis.considerAnswer([title, fields.source, fields.notes].filter(Boolean).join("\n"));
          void commit(async () => {
            const next: ReportRecord = {
              ...report,
              title,
              at: dateOrOriginal(fields.at, report.at),
              updatedAt: now(),
            };
            const source = blankToUndefined(fields.source);
            const notes = blankToUndefined(fields.notes);
            if (source) next.sourceAsSaid = source;
            else delete next.sourceAsSaid;
            if (notes) next.notes = notes;
            else delete next.notes;
            await store.putReport(next);
          });
        }}
      />
    );
  }

  const allergy = bundle.allergies.find((row) => row.id === item.id);
  if (!allergy) return <p>That record is no longer stored.</p>;
  return (
    <AllergyEditor
      allergy={allergy}
      failure={failure}
      onCancel={onClose}
      onSave={(fields) => {
        const substance = fields.substance.trim();
        if (!substance) {
          setFailure("A substance is needed.");
          return;
        }
        crisis.considerAnswer([substance, fields.reaction, fields.notes].filter(Boolean).join("\n"));
        void commit(async () => {
          const next: AllergyRecord = {
            ...allergy,
            substance,
            at: dateOrOriginal(fields.at, allergy.at),
            updatedAt: now(),
          };
          const reaction = blankToUndefined(fields.reaction);
          const notes = blankToUndefined(fields.notes);
          if (reaction) next.reactionAsSaid = reaction;
          else delete next.reactionAsSaid;
          if (notes) next.notes = notes;
          else delete next.notes;
          await store.putAllergy(next);
        });
      }}
    />
  );
}

function EntryEditor({
  entry,
  failure,
  onCancel,
  onSave,
}: {
  entry: BodyEntry;
  failure: string | null;
  onCancel: () => void;
  onSave: (fields: { title: string; at: string; onset: string; severity: string; better: string; notes: string }) => void;
}) {
  const [title, setTitle] = useState(entry.title);
  const [at, setAt] = useState(dayInputValue(entry.at));
  const [onset, setOnset] = useState(entry.onsetAsSaid ?? "");
  const [severity, setSeverity] = useState(entry.severityAsSaid ?? "");
  const [better, setBetter] = useState(entry.betterWorseAsSaid ?? "");
  const [notes, setNotes] = useState(entry.notes ?? "");
  return (
    <Card>
      <div className="stack">
        <h2>Edit {entry.title}</h2>
        {failure ? <p role="alert">{failure}</p> : null}
        <TextField id={`entry-title-${entry.id}`} label="Title" value={title} onChange={setTitle} />
        <TextField id={`entry-date-${entry.id}`} label="Date" type="date" value={at} onChange={setAt} />
        <TextField id={`entry-onset-${entry.id}`} label="Onset" value={onset} onChange={setOnset} />
        <TextField id={`entry-severity-${entry.id}`} label="Severity" value={severity} onChange={setSeverity} />
        <TextField id={`entry-better-${entry.id}`} label="Better or worse" value={better} onChange={setBetter} />
        <TextField id={`entry-notes-${entry.id}`} label="Notes" value={notes} onChange={setNotes} multiline />
        <div className="row">
          <Button className="button-primary" onClick={() => onSave({ title, at, onset, severity, better, notes })}>
            Save changes
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </Card>
  );
}

function MedicineEditor({
  medicine,
  language,
  failure,
  onCancel,
  onSave,
  onSaved,
}: {
  medicine: MedicineRecord;
  language: Bundle["language"];
  failure: string | null;
  onCancel: () => void;
  onSave: (fields: { phrase: string; dose: string; timing: string; startedAt: string; notes: string }) => void;
  onSaved: () => void;
}) {
  const [phrase, setPhrase] = useState(medicine.phraseAsSaid);
  const [dose, setDose] = useState(medicine.doseAsSaid ?? "");
  const [timing, setTiming] = useState(medicine.timingAsSaid ?? "");
  const [startedAt, setStartedAt] = useState(medicine.startedAt ? dayInputValue(medicine.startedAt) : "");
  const [notes, setNotes] = useState(medicine.notes ?? "");
  const [matching, setMatching] = useState(false);
  const changed = phrase.trim() !== medicine.phraseAsSaid;
  if (matching) {
    return (
      <MedicineMatch
        phrase={phrase.trim()}
        language={language}
        existing={medicine}
        {...(blankToUndefined(dose) ? { doseAsSaid: blankToUndefined(dose) } : {})}
        {...(blankToUndefined(timing) ? { timingAsSaid: blankToUndefined(timing) } : {})}
        {...(blankToUndefined(startedAt) ? { startedAt: blankToUndefined(startedAt) } : {})}
        {...(blankToUndefined(notes) ? { notes: blankToUndefined(notes) } : {})}
        onSaved={onSaved}
        onCancel={() => setMatching(false)}
      />
    );
  }
  return (
    <Card>
      <div className="stack">
        <h2>Edit {medicine.phraseAsSaid}</h2>
        {failure ? <p role="alert">{failure}</p> : null}
        <TextField id={`mem-med-phrase-${medicine.id}`} label="Medicine name" value={phrase} onChange={setPhrase} />
        <TextField id={`mem-med-dose-${medicine.id}`} label="Dose" value={dose} onChange={setDose} />
        <TextField id={`mem-med-timing-${medicine.id}`} label="Timing" value={timing} onChange={setTiming} />
        <TextField id={`mem-med-started-${medicine.id}`} label="Started" type="date" value={startedAt} onChange={setStartedAt} />
        <TextField id={`mem-med-notes-${medicine.id}`} label="Notes" value={notes} onChange={setNotes} multiline />
        <div className="row">
          <Button
            className="button-primary"
            disabled={!phrase.trim()}
            onClick={() => {
              if (changed) setMatching(true);
              else onSave({ phrase, dose, timing, startedAt, notes });
            }}
          >
            {changed ? "Check this medicine" : "Save changes"}
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </Card>
  );
}

function VisitEditor({
  visit,
  failure,
  onCancel,
  onSave,
}: {
  visit: VisitRecord;
  failure: string | null;
  onCancel: () => void;
  onSave: (fields: { title: string; at: string; planned: string; doctor: string; notes: string }) => void;
}) {
  const [title, setTitle] = useState(visit.title);
  const [at, setAt] = useState(dayInputValue(visit.at));
  const [planned, setPlanned] = useState(visit.scheduledAt ? dayInputValue(visit.scheduledAt) : "");
  const [doctor, setDoctor] = useState(visit.doctorOrClinicAsSaid ?? "");
  const [notes, setNotes] = useState(visit.afterNotes ?? "");
  return (
    <Card>
      <div className="stack">
        <h2>Edit {visit.title}</h2>
        {failure ? <p role="alert">{failure}</p> : null}
        <TextField id={`visit-title-${visit.id}`} label="Title" value={title} onChange={setTitle} />
        <TextField id={`visit-date-${visit.id}`} label="Date" type="date" value={at} onChange={setAt} />
        <TextField id={`visit-planned-${visit.id}`} label="Planned date" type="date" value={planned} onChange={setPlanned} />
        <TextField id={`visit-doctor-${visit.id}`} label="Doctor or clinic" value={doctor} onChange={setDoctor} />
        <TextField id={`visit-notes-${visit.id}`} label="After the visit" value={notes} onChange={setNotes} multiline />
        <div className="row">
          <Button className="button-primary" onClick={() => onSave({ title, at, planned, doctor, notes })}>
            Save changes
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </Card>
  );
}

function ReportEditor({
  report,
  failure,
  onCancel,
  onSave,
}: {
  report: ReportRecord;
  failure: string | null;
  onCancel: () => void;
  onSave: (fields: { title: string; at: string; source: string; notes: string }) => void;
}) {
  const [title, setTitle] = useState(report.title);
  const [at, setAt] = useState(dayInputValue(report.at));
  const [source, setSource] = useState(report.sourceAsSaid ?? "");
  const [notes, setNotes] = useState(report.notes ?? "");
  return (
    <Card>
      <div className="stack">
        <h2>Edit {report.title}</h2>
        {failure ? <p role="alert">{failure}</p> : null}
        <TextField id={`report-title-${report.id}`} label="Title" value={title} onChange={setTitle} />
        <TextField id={`report-date-${report.id}`} label="Date" type="date" value={at} onChange={setAt} />
        <TextField id={`report-source-${report.id}`} label="Source" value={source} onChange={setSource} />
        <TextField id={`report-notes-${report.id}`} label="Notes" value={notes} onChange={setNotes} multiline />
        <div className="row">
          <Button className="button-primary" onClick={() => onSave({ title, at, source, notes })}>
            Save changes
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </Card>
  );
}

function AllergyEditor({
  allergy,
  failure,
  onCancel,
  onSave,
}: {
  allergy: AllergyRecord;
  failure: string | null;
  onCancel: () => void;
  onSave: (fields: { substance: string; at: string; reaction: string; notes: string }) => void;
}) {
  const [substance, setSubstance] = useState(allergy.substance);
  const [at, setAt] = useState(dayInputValue(allergy.at));
  const [reaction, setReaction] = useState(allergy.reactionAsSaid ?? "");
  const [notes, setNotes] = useState(allergy.notes ?? "");
  return (
    <Card>
      <div className="stack">
        <h2>Edit {allergy.substance}</h2>
        {failure ? <p role="alert">{failure}</p> : null}
        <TextField id={`allergy-substance-${allergy.id}`} label="Substance" value={substance} onChange={setSubstance} />
        <TextField id={`allergy-date-${allergy.id}`} label="Date" type="date" value={at} onChange={setAt} />
        <TextField id={`allergy-reaction-${allergy.id}`} label="Reaction" value={reaction} onChange={setReaction} />
        <TextField id={`allergy-notes-${allergy.id}`} label="Notes" value={notes} onChange={setNotes} multiline />
        <div className="row">
          <Button className="button-primary" onClick={() => onSave({ substance, at, reaction, notes })}>
            Save changes
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </Card>
  );
}

