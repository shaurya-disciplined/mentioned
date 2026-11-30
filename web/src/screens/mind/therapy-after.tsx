import { useState } from "react";
import { Link } from "react-router";
import type { ApiError } from "@mentioned/core/contract";
import {
  createStoreId,
  type Language,
  type TherapySessionRecord,
} from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { useCrisis } from "../../ui/crisis";
import { Choice, TextField } from "../../ui/field";
import { Notice } from "../../ui/notice";
import { dayLabel } from "../body/format";
import { crisisAfterPauseMessage, CrisisPausePanel } from "../shared/crisis-copy";
import { quoteDiffers, sessionHappenedDateIso } from "./therapy-logic";

export interface TherapyAfterProps {
  session: TherapySessionRecord;
  language: Language;
  afterError: ApiError | null;
  retryingAfter: boolean;
  crisisPaused: boolean;
  stoppedWithoutNotes: boolean;
  plainNoteSaved: boolean;
  plainNoteNotice: string | null;
  onCrisisContinue: () => void;
  onCrisisSavePlainNote: () => void;
  onCrisisStop: () => void;
  onRetryAfter: () => void;
  onUpdateSession: (next: TherapySessionRecord) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onBackToPrepare: () => void;
}

export function TherapyAfterPanel({
  session,
  language,
  afterError,
  retryingAfter,
  crisisPaused,
  stoppedWithoutNotes,
  plainNoteSaved,
  plainNoteNotice,
  onCrisisContinue,
  onCrisisSavePlainNote,
  onCrisisStop,
  onRetryAfter,
  onUpdateSession,
  onDeleteSession,
  onBackToPrepare,
}: TherapyAfterProps) {
  const crisis = useCrisis();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [editingNoteIdx, setEditingNoteIdx] = useState<number | null>(null);
  const [noteText, setNoteText] = useState("");
  const [noteQuote, setNoteQuote] = useState("");
  const [addingNote, setAddingNote] = useState(false);

  const [editingTryId, setEditingTryId] = useState<string | null>(null);
  const [tryText, setTryText] = useState("");
  const [addingTry, setAddingTry] = useState(false);

  const [editingReflection, setEditingReflection] = useState(false);
  const [reflectionText, setReflectionText] = useState("");

  const topicById = new Map(session.plannedTopics.map((t) => [t.id, t]));
  const unreachedTopics = session.topicsNotReached
    .map((ref) => topicById.get(ref.id))
    .filter((topic): topic is NonNullable<typeof topic> => Boolean(topic));

  async function saveEditedNote(index: number) {
    const clean = noteText.trim();
    if (!clean) return;
    crisis.considerAnswer([clean, noteQuote].filter(Boolean).join("\n"));
    const nextNotes = session.notes.map((n, i) =>
      i === index ? { text: clean, quote: noteQuote.trim() || n.quote } : n,
    );
    await onUpdateSession({ ...session, notes: nextNotes, updatedAt: new Date().toISOString() });
    setEditingNoteIdx(null);
    setNoteText("");
    setNoteQuote("");
  }

  async function addNewNote() {
    const clean = noteText.trim();
    if (!clean) return;
    crisis.considerAnswer([clean, noteQuote].filter(Boolean).join("\n"));
    const nextNotes = [...session.notes, { text: clean, quote: noteQuote.trim() || clean }];
    await onUpdateSession({ ...session, notes: nextNotes, updatedAt: new Date().toISOString() });
    setAddingNote(false);
    setNoteText("");
    setNoteQuote("");
  }

  async function removeNote(index: number) {
    const nextNotes = session.notes.filter((_, i) => i !== index);
    await onUpdateSession({ ...session, notes: nextNotes, updatedAt: new Date().toISOString() });
  }

  async function toggleSuggested(itemId: string, tried: boolean) {
    const nextSuggested = session.suggestedToTry.map((item) =>
      item.id === itemId ? { ...item, tried } : item,
    );
    await onUpdateSession({ ...session, suggestedToTry: nextSuggested, updatedAt: new Date().toISOString() });
  }

  async function saveEditedTry(itemId: string) {
    const clean = tryText.trim();
    if (!clean) return;
    crisis.considerAnswer(clean);
    const nextSuggested = session.suggestedToTry.map((item) =>
      item.id === itemId ? { ...item, text: clean } : item,
    );
    await onUpdateSession({ ...session, suggestedToTry: nextSuggested, updatedAt: new Date().toISOString() });
    setEditingTryId(null);
    setTryText("");
  }

  async function addNewTry() {
    const clean = tryText.trim();
    if (!clean) return;
    crisis.considerAnswer(clean);
    const nextSuggested = [
      ...session.suggestedToTry,
      { id: createStoreId("try"), text: clean, tried: false },
    ];
    await onUpdateSession({ ...session, suggestedToTry: nextSuggested, updatedAt: new Date().toISOString() });
    setAddingTry(false);
    setTryText("");
  }

  async function removeTry(itemId: string) {
    const nextSuggested = session.suggestedToTry.filter((item) => item.id !== itemId);
    await onUpdateSession({ ...session, suggestedToTry: nextSuggested, updatedAt: new Date().toISOString() });
  }

  async function saveReflection() {
    const clean = reflectionText.trim();
    if (clean) crisis.considerAnswer(clean);
    const nextSession: TherapySessionRecord = {
      ...session,
      updatedAt: new Date().toISOString(),
    };
    if (clean) nextSession.reflectionPrompt = clean;
    else delete nextSession.reflectionPrompt;
    await onUpdateSession(nextSession);
    setEditingReflection(false);
  }

  return (
    <div className="stack">
      {crisisPaused ? (
        <CrisisPausePanel
          language={language}
          message={crisisAfterPauseMessage(language)}
          continueLabel="Continue to session notes"
          saveNoteLabel="Save transcript as a plain note"
          stopLabel="Stop for now"
          onContinue={onCrisisContinue}
          onSaveNote={onCrisisSavePlainNote}
          onStop={onCrisisStop}
        />
      ) : null}

      {plainNoteNotice ? <p role="status">{plainNoteNotice}</p> : null}

      {!crisisPaused && stoppedWithoutNotes && session.transcriptSegments.length > 0 && !plainNoteSaved ? (
        <div className="row">
          <Button onClick={onCrisisSavePlainNote}>Save transcript as a plain note</Button>
        </div>
      ) : null}

        <div className="stack care-tight">
          <div className="mind-row-between">
            <div>
              <h2>{session.title}</h2>
              <p className="muted">{dayLabel(sessionHappenedDateIso(session))}</p>
            </div>
            <Button className="button-subtle" onClick={() => setConfirmDelete(true)}>Delete this session</Button>
          </div>
          {confirmDelete ? (
            <ConfirmPanel
              title="Delete this session"
              body="This removes the therapy session and all notes stored with it from this browser."
              confirmLabel="Delete"
              onConfirm={() => {
                void onDeleteSession(session.id).then(() => setConfirmDelete(false));
              }}
              onCancel={() => setConfirmDelete(false)}
            />
          ) : null}
        </div>

      {!crisisPaused && !stoppedWithoutNotes ? (
        <>
          {afterError ||
          (session.transcriptSegments.length > 0 &&
            session.notes.length === 0 &&
            !session.reflectionPrompt &&
            session.suggestedToTry.length === 0 &&
            session.topicsNotReached.length === 0) ? (
            <Card>
              <div className="stack">
                {afterError ? <Notice>{afterError.message}</Notice> : null}
                {session.transcriptSegments.length > 0 ? (
                  <div className="row">
                    <Button className="button-primary" onClick={onRetryAfter} disabled={retryingAfter}>
                      {retryingAfter ? "Generating notes..." : "Retry session notes"}
                    </Button>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          <Card>
            <div className="stack">
              <div className="mind-row-between">
                <h3>Session notes</h3>
                <Button
                  className="button-subtle"
                  onClick={() => {
                    setAddingNote((v) => !v);
                    setEditingNoteIdx(null);
                    setNoteText("");
                    setNoteQuote("");
                  }}
                >
                  {addingNote ? "Cancel" : "+ Add note"}
                </Button>
              </div>
              {session.notes.length === 0 ? (
                <p className="muted">No session notes saved yet.</p>
              ) : (
                <ul className="list care-rows">
                  {session.notes.map((note, idx) => (
                    <li key={`${idx}-${note.text.slice(0, 20)}`} className="mind-item">
                      {editingNoteIdx === idx ? (
                        <div className="stack">
                          <TextField
                            id={`edit-note-text-${idx}`}
                            label="Note"
                            value={noteText}
                            onChange={setNoteText}
                            multiline
                          />
                          <TextField
                            id={`edit-note-quote-${idx}`}
                            label="Quote"
                            value={noteQuote}
                            onChange={setNoteQuote}
                          />
                          <div className="row">
                            <Button className="button-primary" onClick={() => void saveEditedNote(idx)}>
                              Save note
                            </Button>
                            <Button onClick={() => setEditingNoteIdx(null)}>Cancel</Button>
                          </div>
                        </div>
                      ) : (
                        <div className="stack">
                          <p>{note.text}</p>
                          {quoteDiffers(note.text, note.quote) ? (
                            <blockquote className="mind-quote">{note.quote}</blockquote>
                          ) : null}
                          <div className="row care-actions">
                            <Button
                              onClick={() => {
                                setEditingNoteIdx(idx);
                                setAddingNote(false);
                                setNoteText(note.text);
                                setNoteQuote(note.quote);
                              }}
                            >
                              Edit note
                            </Button>
                            <Button onClick={() => void removeNote(idx)}>Delete note</Button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {addingNote ? (
                <div className="stack">
                  <TextField id="add-note-text" label="Note" value={noteText} onChange={setNoteText} multiline />
                  <TextField id="add-note-quote" label="Quote (optional)" value={noteQuote} onChange={setNoteQuote} />
                  <div className="row">
                    <Button className="button-primary" onClick={() => void addNewNote()} disabled={!noteText.trim()}>
                      Save note
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </Card>

          {unreachedTopics.length > 0 ? (
          <Card>
            <div className="stack">
              <h3>Topics not reached</h3>
                <ul className="list care-rows">
                  {unreachedTopics.map((topic) => (
                    <li key={topic.id} className="mind-item">
                      {topic.text}
                    </li>
                  ))}
                </ul>
            </div>
          </Card>
          ) : null}

          <Card>
            <div className="stack">
              <div className="mind-row-between">
                <h3>What your therapist suggested trying</h3>
                <Button
                  className="button-subtle"
                  onClick={() => {
                    setAddingTry((v) => !v);
                    setEditingTryId(null);
                    setTryText("");
                  }}
                >
                  {addingTry ? "Cancel" : "+ Add item"}
                </Button>
              </div>
              {session.suggestedToTry.length === 0 ? (
                <p className="muted">Nothing listed to try yet.</p>
              ) : (
                <ul className="list care-rows">
                  {session.suggestedToTry.map((item) => (
                    <li key={item.id} className="mind-item">
                      {editingTryId === item.id ? (
                        <div className="stack">
                          <TextField
                            id={`edit-try-${item.id}`}
                            label="Suggestion to try"
                            value={tryText}
                            onChange={setTryText}
                          />
                          <div className="row">
                            <Button className="button-primary" onClick={() => void saveEditedTry(item.id)}>
                              Save item
                            </Button>
                            <Button onClick={() => setEditingTryId(null)}>Cancel</Button>
                          </div>
                        </div>
                      ) : (
                        <div className="stack">
                          <Choice
                            id={`try-check-${item.id}`}
                            label={item.text}
                            checked={Boolean(item.tried)}
                            onChange={(checked) => void toggleSuggested(item.id, checked)}
                          />
                          {quoteDiffers(item.text, item.quote) ? (
                            <blockquote className="mind-quote">{item.quote}</blockquote>
                          ) : null}
                          <div className="row care-actions">
                            <Button
                              onClick={() => {
                                setEditingTryId(item.id);
                                setAddingTry(false);
                                setTryText(item.text);
                              }}
                            >
                              Edit
                            </Button>
                            <Button onClick={() => void removeTry(item.id)}>Remove</Button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {addingTry ? (
                <div className="stack">
                  <TextField id="add-try-text" label="Suggestion to try" value={tryText} onChange={setTryText} />
                  <div className="row">
                    <Button className="button-primary" onClick={() => void addNewTry()} disabled={!tryText.trim()}>
                      Save item
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </Card>

          <Card>
            <div className="stack">
              <h3>Reflection prompt</h3>
              {editingReflection ? (
                <div className="stack">
                  <TextField
                    id="edit-reflection-prompt"
                    label="Reflection prompt"
                    value={reflectionText}
                    onChange={setReflectionText}
                    multiline
                  />
                  <div className="row">
                    <Button className="button-primary" onClick={() => void saveReflection()}>
                      Save prompt
                    </Button>
                    <Button onClick={() => setEditingReflection(false)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <>
                  <p>{session.reflectionPrompt || "No reflection prompt saved yet."}</p>
                  <div className="row">
                    <Link className={session.reflectionPrompt ? "button button-primary" : "button"} to="/mind">
                      Check in on this
                    </Link>
                    <Button
                      className="button-subtle"
                      onClick={() => {
                        setReflectionText(session.reflectionPrompt ?? "");
                        setEditingReflection(true);
                      }}
                    >
                      Edit reflection prompt
                    </Button>
                  </div>
                </>
              )}
            </div>
          </Card>
        </>
      ) : null}

      {session.transcriptSegments.length > 0 ? (
        <details className="disclosure">
          <summary>Full transcript ({session.transcriptSegments.length} segments)</summary>
          <ul className="compact">
            {session.transcriptSegments.map((seg, idx) => (
              <li key={`${idx}-${seg.speaker}`}>
                <strong>
                  {seg.speaker === "doctor" ? "Therapist" : seg.speaker === "patient" ? "You" : "Other"}:
                </strong>{" "}
                {seg.text}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="row">
        <Button className="button-subtle" onClick={onBackToPrepare}>Back to prepare</Button>
      </div>
    </div>
  );
}
