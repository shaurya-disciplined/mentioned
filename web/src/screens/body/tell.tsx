import { useState } from "react";
import { Link } from "react-router";
import { KNOWN_MEDICINE_MAX, TITLE_MAX_CHARS, type TaskResponseOf } from "@mentioned/core/contract";
import {
  createStoreId,
  truncateSafe,
  type AllergyRecord,
  type BodyEntry,
  type Language,
  type ReportRecord,
} from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { TextField } from "../../ui/field";
import { useCrisis } from "../../ui/crisis";
import { useStoreQuery } from "../../store";
import { useScreenServices } from "../services";
import {
  classifyFullPass,
  InterviewView,
  useInterviewMic,
  type InterviewMic,
  type InterviewPass,
} from "../shared/interview";
import { keptTurns } from "../shared/interview-session";
import { blankToUndefined, dayLabel } from "./format";
import { MedicineMatch } from "./medicine-match";
import {
  offersFromTell,
  plainNoteEntry,
  readTellSession,
  tellSessionStore,
  userWords,
  type MedicineOffer,
  type SavedPointer,
  type TellSession,
} from "./tell-session";

type TellEntry = Extract<TaskResponseOf<"tellTurn">["outcome"], { done: true }>["entry"];

export type TellPass = InterviewPass;
export type TellMic = InterviewMic;
export { classifyFullPass };

function knownNames(phrases: readonly string[]): string[] {
  const names: string[] = [];
  for (const phrase of phrases) {
    const name = truncateSafe(phrase, TITLE_MAX_CHARS).trim();
    if (!name) continue;
    names.push(name);
    if (names.length >= KNOWN_MEDICINE_MAX) break;
  }
  return names;
}

export function TellScreen() {
  const mic = useInterviewMic("tell");
  return <TellInterview mic={mic} />;
}

export function TellInterview({ mic }: { mic: TellMic }) {
  const { store, api } = useScreenServices();
  const medicinesQuery = useStoreQuery(
    "tell-meds",
    (current) => current.listMedicines({ activeOnly: true }),
    store,
  );

  async function persistDone(base: TellSession, entry: TellEntry, clock: string): Promise<TellSession> {
    const offers = offersFromTell(userWords(base).join("\n"), entry);
    if (entry.kind === "allergy") {
      const record: AllergyRecord = {
        id: createStoreId("alg"),
        at: clock,
        substance: entry.title,
        ...(entry.notes ? { notes: entry.notes } : {}),
        conversation: keptTurns(base),
        createdAt: clock,
        updatedAt: clock,
      };
      const saved = await store.putAllergy(record);
      return {
        ...base,
        finished: true,
        notice: null,
        extra: { ...base.extra, offers },
        saved: { store: "allergy", id: saved.id, title: saved.substance, at: saved.at },
      };
    }
    if (entry.kind === "report") {
      const record: ReportRecord = {
        id: createStoreId("rep"),
        at: clock,
        title: entry.title,
        ...(entry.notes ? { notes: entry.notes } : {}),
        conversation: keptTurns(base),
        createdAt: clock,
        updatedAt: clock,
      };
      const saved = await store.putReport(record);
      return {
        ...base,
        finished: true,
        notice: null,
        extra: { ...base.extra, offers },
        saved: { store: "report", id: saved.id, title: saved.title, at: saved.at },
      };
    }
    const body: BodyEntry = {
      id: createStoreId("ent"),
      at: clock,
      kind: entry.kind === "symptom" ? "symptom" : "other",
      title: entry.title,
      ...(entry.onsetAsSaid ? { onsetAsSaid: entry.onsetAsSaid } : {}),
      ...(entry.severityAsSaid ? { severityAsSaid: entry.severityAsSaid } : {}),
      ...(entry.betterWorseAsSaid ? { betterWorseAsSaid: entry.betterWorseAsSaid } : {}),
      ...(entry.notes ? { notes: entry.notes } : {}),
      conversation: keptTurns(base),
      createdAt: clock,
      updatedAt: clock,
    };
    const saved = await store.putEntry(body);
    return {
      ...base,
      finished: true,
      notice: null,
      extra: { ...base.extra, offers },
      saved: { store: "entry", id: saved.id, title: saved.title, at: saved.at },
    };
  }

  async function persistPlain(current: TellSession, words: string[], clock: string): Promise<TellSession | null> {
    const entry = plainNoteEntry(current, clock);
    if (!entry) return null;
    const saved = await store.putEntry(entry);
    const offers = offersFromTell(words.join("\n"), {
      kind: "other",
      title: entry.title,
    });
    return {
      ...current,
      extra: { ...current.extra, offers },
      saved: { store: "entry", id: saved.id, title: saved.title, at: saved.at },
    };
  }

  async function removeSaved(pointer: SavedPointer) {
    if (pointer.store === "entry") await store.deleteEntry(pointer.id);
    else if (pointer.store === "report") await store.deleteReport(pointer.id);
    else await store.deleteAllergy(pointer.id);
  }

  return (
    <InterviewView
      title="Tell"
      greeting={{ title: "Kuch reh toh nahi gaya?", line: "Tell me what happened, in any language." }}
      composerExtra={
        <Link className="composer-upload" to="/upload" viewTransition aria-label="Upload a recording" title="Upload a recording">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
            <path
              d="M20 11.5 12.6 19a5 5 0 0 1-7.1-7.1l8-8a3.3 3.3 0 0 1 4.7 4.7l-8 8a1.7 1.7 0 0 1-2.4-2.4l7.3-7.3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Link>
      }
      anotherLabel="Another mention"
      deleteTitle="Delete this record"
      deleteBody="This removes the saved record from this browser. The words from this conversation stay on screen until you start another mention."
      ownerKind="tell"
      queryKeyPrefix="tell"
      mic={mic}
      sessionStore={tellSessionStore}
      getStartOptions={async () => {
        const medicines = await store.listMedicines({ activeOnly: true });
        return { userMedicineNames: knownNames(medicines.map((medicine) => medicine.phraseAsSaid)) };
      }}
      submitTurn={async ({ settings, turns, signal }) => {
        const medicines = await store.listMedicines({ activeOnly: true });
        const result = await api.tellTurn(
          {
            language: settings.language,
            turns,
            knownMedicineNames: knownNames(medicines.map((medicine) => medicine.phraseAsSaid)),
          },
          { signal },
        );
        if (!result.ok) return result;
        return {
          ok: true,
          data: {
            safety: result.data.safety,
            outcome: result.data.outcome.done
              ? { done: true, data: result.data.outcome.entry }
              : { done: false, question: result.data.outcome.question },
          },
        };
      }}
      persistDone={persistDone}
      persistPlain={persistPlain}
      removeSaved={removeSaved}
      renderSaved={({ session, saved, language, publish, onDelete }) => {
        const listed = new Set(
          (medicinesQuery.data ?? []).flatMap((medicine) => [
            medicine.phraseAsSaid.trim().toLowerCase(),
            medicine.name.trim().toLowerCase(),
          ]),
        );
        const added = new Set(session.extra.added);
        const pendingOffers = session.extra.offers.filter((offer) => {
          const key = offer.phrase.trim().toLowerCase();
          return !added.has(key) && !listed.has(key);
        });
        const knownOffers = session.extra.offers.filter((offer) => {
          const key = offer.phrase.trim().toLowerCase();
          return listed.has(key) && !added.has(key);
        });
        const addedOffers = session.extra.offers.filter((offer) => {
          const key = offer.phrase.trim().toLowerCase();
          return listed.has(key) && added.has(key);
        });
        const currentOffer = pendingOffers[0];
        const laterOffers = pendingOffers.slice(1);
        return (
          <>
            <SavedCard pointer={saved} onChange={publish} onDelete={onDelete} />
            {knownOffers.map((offer) => (
              <p key={offer.phrase}>{offer.phrase} is already on your medicine list.</p>
            ))}
            {addedOffers.map((offer) => (
              <p key={offer.phrase}>Added {offer.phrase} to your medicine list.</p>
            ))}
            {currentOffer ? (
              <OfferMatch
                offer={currentOffer}
                language={language}
                onDone={(phrase) => {
                  const latest = readTellSession();
                  publish({
                    ...latest,
                    extra: {
                      ...latest.extra,
                      added: [...latest.extra.added, phrase.trim().toLowerCase()],
                    },
                  });
                }}
              />
            ) : null}
            {laterOffers.map((offer) => (
              <p key={offer.phrase}>Still to check: {offer.phrase}</p>
            ))}
          </>
        );
      }}
    />
  );
}

function OfferMatch({
  offer,
  language,
  onDone,
}: {
  offer: MedicineOffer;
  language: Language;
  onDone: (phrase: string) => void;
}) {
  return (
    <div className="stack">
      <MedicineMatch
        phrase={offer.phrase}
        language={language}
        {...(offer.doseAsSaid ? { doseAsSaid: offer.doseAsSaid } : {})}
        {...(offer.timingAsSaid ? { timingAsSaid: offer.timingAsSaid } : {})}
        onSaved={() => onDone(offer.phrase)}
      />
      <Button onClick={() => onDone(offer.phrase)}>Leave this off the list</Button>
    </div>
  );
}

function SavedCard({
  pointer,
  onChange,
  onDelete,
}: {
  pointer: SavedPointer;
  onChange: (next: TellSession) => void;
  onDelete: () => void;
}) {
  const { store, now } = useScreenServices();
  const crisis = useCrisis();
  const record = useStoreQuery(
    ["tell-saved", pointer.store, pointer.id],
    async (current) => {
      if (pointer.store === "entry") return current.getEntry(pointer.id);
      if (pointer.store === "report") return current.getReport(pointer.id);
      return current.getAllergy(pointer.id);
    },
    store,
  );
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(pointer.title);
  const [notes, setNotes] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const entry = pointer.store === "entry" ? (record.data as BodyEntry | undefined) : undefined;
  const report = pointer.store === "report" ? (record.data as ReportRecord | undefined) : undefined;
  const allergy = pointer.store === "allergy" ? (record.data as AllergyRecord | undefined) : undefined;

  async function save() {
    const nextTitle = title.trim();
    if (!nextTitle) {
      setFailure("A title is needed.");
      return;
    }
    setFailure(null);
    crisis.considerAnswer([nextTitle, notes].filter(Boolean).join("\n"));
    const clock = now();
    try {
      if (entry) {
        const next: BodyEntry = { ...entry, title: nextTitle, updatedAt: clock };
        const written = blankToUndefined(notes);
        if (written) next.notes = written;
        else delete next.notes;
        await store.putEntry(next);
      } else if (report) {
        const next: ReportRecord = { ...report, title: nextTitle, updatedAt: clock };
        const written = blankToUndefined(notes);
        if (written) next.notes = written;
        else delete next.notes;
        await store.putReport(next);
      } else if (allergy) {
        const next: AllergyRecord = { ...allergy, substance: nextTitle, updatedAt: clock };
        const written = blankToUndefined(notes);
        if (written) next.notes = written;
        else delete next.notes;
        await store.putAllergy(next);
      }
      onChange({ ...readTellSession(), saved: { ...pointer, title: nextTitle } });
      setEditing(false);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "That record could not be saved.");
    }
  }

  return (
    <Card>
      <div className="stack">
        <h2>{pointer.title}</h2>
        <p>Saved in this browser.</p>
        <p className="muted">{dayLabel(pointer.at)}</p>
        {entry ? (
          <dl className="facts">
            {entry.onsetAsSaid ? (
              <div>
                <dt>Onset</dt>
                <dd>{entry.onsetAsSaid}</dd>
              </div>
            ) : null}
            {entry.severityAsSaid ? (
              <div>
                <dt>Severity</dt>
                <dd>{entry.severityAsSaid}</dd>
              </div>
            ) : null}
            {entry.betterWorseAsSaid ? (
              <div>
                <dt>Better or worse</dt>
                <dd>{entry.betterWorseAsSaid}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {entry?.notes ? <p>{entry.notes}</p> : null}
        {report?.notes ? <p>{report.notes}</p> : null}
        {allergy?.notes ? <p>{allergy.notes}</p> : null}
        {failure ? <p role="alert">{failure}</p> : null}
        {editing ? (
          <>
            <TextField id="saved-title" label={allergy ? "Substance" : "Title"} value={title} onChange={setTitle} />
            <TextField id="saved-notes" label="Notes" value={notes} onChange={setNotes} multiline />
            <div className="row">
              <Button className="button-primary" onClick={() => void save()}>
                Save changes
              </Button>
              <Button onClick={() => setEditing(false)}>Cancel</Button>
            </div>
          </>
        ) : (
          <div className="row">
            <Button
              onClick={() => {
                const current = entry ?? report ?? allergy;
                setTitle(current && "substance" in current ? current.substance : current && "title" in current ? current.title : pointer.title);
                setNotes(current && "notes" in current && current.notes ? current.notes : "");
                setEditing(true);
              }}
            >
              Edit this record
            </Button>
            <Button onClick={onDelete}>Delete this record</Button>
          </div>
        )}
      </div>
    </Card>
  );
}
