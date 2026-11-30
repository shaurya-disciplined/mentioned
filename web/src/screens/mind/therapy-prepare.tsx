import { useState, type FormEvent } from "react";
import { BRIEF_ITEM_MAX, type ApiError } from "@mentioned/core/contract";
import type {
  HealthStore,
  Language,
  TherapySessionRecord,
  TherapyTopic,
} from "@mentioned/core/store";
import type { ApiClient } from "../../api/client";
import { useAudioController, type CaptureDependencies } from "../../audio";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { useCrisis } from "../../ui/crisis";
import { Choice, TextField } from "../../ui/field";
import { Notice } from "../../ui/notice";
import { dayInputValue, dayLabel } from "../body/format";
import type { TherapyBriefInfo } from "./therapy-logic";

export interface TherapyPrepareProps {
  store: HealthStore;
  api: ApiClient;
  language: Language;
  captureDeps?: CaptureDependencies;
  sessions: readonly TherapySessionRecord[];
  selectedSession: TherapySessionRecord | null;
  briefInfo: TherapyBriefInfo;
  loadingBrief: boolean;
  briefError: ApiError | null;
  briefNotice: string | null;
  onSelectSession: (sessionId: string) => void;
  onCreateSession: (title: string, dateIso: string) => Promise<void>;
  onUpdateSessionMeta: (session: TherapySessionRecord, title: string, dateIso: string) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onGenerateBrief: (isRefresh: boolean) => Promise<void>;
  onEditTopic: (topicId: string, newText: string) => Promise<void>;
  onRemoveTopic: (topicId: string) => Promise<void>;
  onAddTopic: (text: string) => Promise<void>;
  onEditBriefInfoItem: (section: "sinceLastSession" | "tried", id: string, newText: string) => Promise<void>;
  onRemoveBriefInfoItem: (section: "sinceLastSession" | "tried", id: string) => Promise<void>;
  onTogglePriorTry: (session: TherapySessionRecord, itemId: string, tried: boolean) => Promise<void>;
  onContinueToRecord: () => void;
}

export function TherapyPreparePanel({
  store,
  api,
  language,
  captureDeps,
  sessions,
  selectedSession,
  briefInfo,
  loadingBrief,
  briefError,
  briefNotice,
  onSelectSession,
  onCreateSession,
  onUpdateSessionMeta,
  onDeleteSession,
  onGenerateBrief,
  onEditTopic,
  onRemoveTopic,
  onAddTopic,
  onEditBriefInfoItem,
  onRemoveBriefInfoItem,
  onTogglePriorTry,
  onContinueToRecord,
}: TherapyPrepareProps) {
  const crisis = useCrisis();
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [creating, setCreating] = useState(false);

  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDate, setMetaDate] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  const [addText, setAddText] = useState("");
  const [savingTopic, setSavingTopic] = useState(false);

  const { state: voiceState, controller: voiceController } = useAudioController({
    mode: "tell",
    language,
    api,
    store,
    captureDeps,
  });
  const [voiceActive, setVoiceActive] = useState(false);
  const voiceRunning = voiceState.status === "recording" || voiceState.status === "starting";

  async function handleCreateSubmit(event: FormEvent) {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title || creating) return;
    crisis.considerAnswer(title);
    setCreating(true);
    try {
      await onCreateSession(title, newDate || new Date().toISOString().slice(0, 10));
      setNewTitle("");
      setShowNewForm(false);
    } finally {
      setCreating(false);
    }
  }

  async function handleStartVoice() {
    setVoiceActive(true);
    await voiceController.start({
      mode: "tell",
      ownerKind: "mind",
      language,
      enableFullPass: false,
    });
  }

  async function handleStopVoice() {
    await voiceController.stop();
    const spoken = voiceController.getState().liveTranscript.trim();
    if (spoken) {
      crisis.considerLive(spoken);
      setAddText((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
    }
    setVoiceActive(false);
  }

  async function handleAddSubmit(event: FormEvent) {
    event.preventDefault();
    const text = addText.trim();
    if (!text || savingTopic) return;
    crisis.considerAnswer(text);
    setSavingTopic(true);
    try {
      await onAddTopic(text);
      setAddText("");
      await voiceController.cancel();
    } finally {
      setSavingTopic(false);
    }
  }

  const plannedTopics: readonly TherapyTopic[] = selectedSession?.plannedTopics ?? [];
  const hasAnyBrief =
    plannedTopics.length > 0 || briefInfo.sinceLastSession.length > 0 || briefInfo.tried.length > 0;
  const atLimit = plannedTopics.length >= BRIEF_ITEM_MAX;

  const priorTriedSessions = sessions.filter(
    (s) => s.id !== selectedSession?.id && s.suggestedToTry.length > 0,
  );

  function renderEditableList(
    items: readonly TherapyTopic[],
    keyPrefix: string,
    onSave: (id: string, text: string) => Promise<void>,
    onRemove: (id: string) => Promise<void>,
  ) {
    return (
      <ul className="list care-rows">
        {items.map((item) => {
          const itemKey = `${keyPrefix}:${item.id}`;
          return (
            <li key={item.id} className="mind-item">
              {editingKey === itemKey ? (
                <div className="stack">
                  <TextField
                    id={`edit-item-${itemKey}`}
                    label="Edit item"
                    value={editingText}
                    onChange={setEditingText}
                    multiline
                  />
                  <div className="row">
                    <Button
                      className="button-primary"
                      onClick={() => {
                        const nextText = editingText.trim();
                        if (!nextText) return;
                        crisis.considerAnswer(nextText);
                        void onSave(item.id, nextText).then(() => {
                          setEditingKey(null);
                          setEditingText("");
                        });
                      }}
                    >
                      Save edit
                    </Button>
                    <Button
                      onClick={() => {
                        setEditingKey(null);
                        setEditingText("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mind-row-between">
                  <span>{item.text}</span>
                  <div className="row care-actions">
                    <Button
                      onClick={() => {
                        setEditingKey(itemKey);
                        setEditingText(item.text);
                      }}
                    >
                      Edit
                    </Button>
                    <Button onClick={() => void onRemove(item.id)}>Remove</Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="stack care-page">
        <div className="stack care-tight">
          {sessions.length > 0 ? (
            <div className="care-picker">
              <select
                id="therapy-session-select"
                aria-label="Therapy session"
                value={selectedSession?.id ?? ""}
                onChange={(e) => onSelectSession(e.target.value)}
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({dayLabel(s.scheduledAt ?? s.at)} · {s.status.replace("_", " ")})
                  </option>
                ))}
              </select>
              <Button className="button-subtle" onClick={() => setShowNewForm((v) => !v)}>
                {showNewForm ? "Close form" : "+ New session"}
              </Button>
            </div>
          ) : null}

          {selectedSession && !editingMeta ? (
            <details className="care-more">
            <summary>Session options</summary>
            <div className="row">
              <Button
                className="button-subtle"
                onClick={() => {
                  setMetaTitle(selectedSession.title);
                  setMetaDate(dayInputValue(selectedSession.scheduledAt ?? selectedSession.at));
                  setEditingMeta(true);
                }}
              >
                Edit session details
              </Button>
              <Button className="button-subtle" onClick={() => setConfirmDelete(true)}>
                Delete session
              </Button>
            </div>
            </details>
          ) : null}

          {selectedSession && editingMeta ? (
            <div className="stack">
              <TextField
                id="edit-session-title"
                label="Session title"
                value={metaTitle}
                onChange={setMetaTitle}
              />
              <TextField
                id="edit-session-date"
                label="Date"
                type="date"
                value={metaDate}
                onChange={setMetaDate}
              />
              <div className="row">
                <Button
                  className="button-primary"
                  onClick={() => {
                    const clean = metaTitle.trim();
                    if (!clean) return;
                    crisis.considerAnswer(clean);
                    void onUpdateSessionMeta(
                      selectedSession,
                      clean,
                      metaDate || dayInputValue(selectedSession.scheduledAt ?? selectedSession.at),
                    ).then(() => setEditingMeta(false));
                  }}
                >
                  Save session details
                </Button>
                <Button className="button-subtle" onClick={() => setEditingMeta(false)}>Cancel</Button>
              </div>
            </div>
          ) : null}

          {confirmDelete && selectedSession ? (
            <ConfirmPanel
              title="Delete this session"
              body="This removes the therapy session, its planned topics, and its notes from this browser."
              confirmLabel="Delete"
              onConfirm={() => {
                void onDeleteSession(selectedSession.id).then(() => setConfirmDelete(false));
              }}
              onCancel={() => setConfirmDelete(false)}
            />
          ) : null}

          {showNewForm || sessions.length === 0 ? (
            <form className="stack" onSubmit={(e) => void handleCreateSubmit(e)}>
              <TextField
                id="new-therapy-title"
                label="Session title"
                value={newTitle}
                onChange={setNewTitle}
              />
              <TextField
                id="new-therapy-date"
                label="Date"
                type="date"
                value={newDate}
                onChange={setNewDate}
              />
              <div className="row">
                <Button type="submit" className="button-primary" disabled={creating || !newTitle.trim()}>
                  {creating ? "Creating..." : "Create session"}
                </Button>
              </div>
            </form>
          ) : null}
        </div>

      {selectedSession ? (
        <>
          <Card>
            <div className="stack">
              <div className="mind-row-between">
                <div>
                  <h2>Therapy brief</h2>
                  <p className="muted">
                    From your Mind check-ins and current medicine list.
                  </p>
                </div>
                <div className="row">
                  <Button
                    className={hasAnyBrief || selectedSession.status === "completed" ? "button-subtle" : "button-primary"}
                    disabled={loadingBrief}
                    onClick={() => void onGenerateBrief(hasAnyBrief)}
                  >
                    {loadingBrief
                      ? "Updating brief..."
                      : hasAnyBrief
                        ? "Refresh brief"
                        : "Create brief from history"}
                  </Button>
                  {selectedSession.status !== "completed" ? (
                    <Button className={hasAnyBrief ? "button-primary" : "button-subtle"} onClick={onContinueToRecord}>
                      Consent &amp; record
                    </Button>
                  ) : null}
                </div>
              </div>

              {briefNotice ? <Notice>{briefNotice}</Notice> : null}
              {briefError ? <Notice>{briefError.message}</Notice> : null}

              {!hasAnyBrief ? null : (
                <div className="stack">
                  {plannedTopics.length > 0 ? (
                    <section aria-label="What to bring up">
                      <h3>What to bring up</h3>
                      {renderEditableList(plannedTopics, "planned", onEditTopic, onRemoveTopic)}
                    </section>
                  ) : null}
                  {briefInfo.sinceLastSession.length > 0 ? (
                    <section aria-label="What happened since last time">
                      <details className="care-more">
                      <summary>What happened since last time ({briefInfo.sinceLastSession.length})</summary>
                      {renderEditableList(
                        briefInfo.sinceLastSession,
                        "since",
                        (id, text) => onEditBriefInfoItem("sinceLastSession", id, text),
                        (id) => onRemoveBriefInfoItem("sinceLastSession", id),
                      )}
                      </details>
                    </section>
                  ) : null}
                  {briefInfo.tried.length > 0 ? (
                    <section aria-label="What was tried">
                      <details className="care-more">
                      <summary>What was tried ({briefInfo.tried.length})</summary>
                      {renderEditableList(
                        briefInfo.tried,
                        "tried",
                        (id, text) => onEditBriefInfoItem("tried", id, text),
                        (id) => onRemoveBriefInfoItem("tried", id),
                      )}
                      </details>
                    </section>
                  ) : null}
                </div>
              )}
            </div>
          </Card>

          <details
            className="disclosure"
            onToggle={(event) => {
              // A running microphone keeps its Stop control in view.
              if (voiceRunning && !event.currentTarget.open) event.currentTarget.open = true;
            }}
          >
            <summary>Add your own topic</summary>
            <form className="stack care-tight" onSubmit={(e) => void handleAddSubmit(e)}>
              <div className="row">
                {voiceRunning ? (
                  <Button className="button-primary" onClick={() => void handleStopVoice()}>
                    Stop voice note
                  </Button>
                ) : (
                  <Button disabled={atLimit} onClick={() => void handleStartVoice()}>
                    Speak topic
                  </Button>
                )}
              </div>
              {voiceActive || voiceState.liveTranscript ? (
                <p className="muted" aria-live="polite">
                  {voiceState.liveTranscript
                    ? `Live preview: "${voiceState.liveTranscript}"`
                    : "Listening. Tap Stop voice note when done."}
                </p>
              ) : null}
              {voiceState.error ? <Notice>{voiceState.error.message}</Notice> : null}
              <TextField
                id="add-topic-text"
                label="Topic"
                value={addText}
                onChange={setAddText}
                multiline
              />
              <div className="row">
                <Button type="submit" className="button-primary" disabled={atLimit || savingTopic || !addText.trim()}>
                  {savingTopic ? "Saving..." : "Add topic"}
                </Button>
                {atLimit ? (
                  <p className="muted">Topic limit ({BRIEF_ITEM_MAX} items) reached.</p>
                ) : null}
              </div>
            </form>
          </details>
        </>
      ) : null}

      {priorTriedSessions.length > 0 ? (
        <details className="disclosure">
            <summary>Suggested to try from earlier sessions</summary>
            <ul className="list">
              {priorTriedSessions.flatMap((sess) =>
                sess.suggestedToTry.map((item) => (
                  <li key={`${sess.id}-${item.id}`}>
                    <Choice
                      id={`prep-try-${sess.id}-${item.id}`}
                      label={`${item.text} (${dayLabel(sess.at)})`}
                      checked={Boolean(item.tried)}
                      onChange={(checked) => void onTogglePriorTry(sess, item.id, checked)}
                    />
                  </li>
                )),
              )}
            </ul>
        </details>
      ) : null}
    </div>
  );
}
