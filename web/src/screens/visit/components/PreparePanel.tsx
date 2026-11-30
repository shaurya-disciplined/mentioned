import { useState } from "react";
import { BRIEF_ITEM_MAX, type ApiError } from "@mentioned/core/contract";
import type { BriefItem, HealthStore, Language, VisitRecord } from "@mentioned/core/store";
import type { ApiClient } from "../../../api/client";
import { useAudioController, type CaptureDependencies } from "../../../audio";
import { Button } from "../../../ui/button";
import { Card } from "../../../ui/card";
import { LimitNote } from "../../../ui/field";
import { DEMO_LONG_TEXT_MAX, DEMO_SHORT_TEXT_MAX } from "../../../ui/limits";
import { Notice } from "../../../ui/notice";
import { ReadAloudButton } from "../../../ui/read-aloud";
import { briefSpokenText } from "../spoken-summary";
import {
  BRIEF_KIND_LABELS,
  BRIEF_KIND_ORDER,
  groupBriefItems,
  localDateYmd,
} from "../logic";

export interface PreparePanelProps {
  store: HealthStore;
  api: ApiClient;
  language: Language;
  captureDeps?: CaptureDependencies;
  visits: readonly VisitRecord[];
  selectedVisit: VisitRecord | null;
  briefItems: readonly BriefItem[];
  loadingBrief: boolean;
  briefError: ApiError | null;
  briefNotice: string | null;
  onSelectVisit: (visitId: string) => void;
  onCreateVisit: (title: string, dateIso: string) => Promise<void>;
  onGenerateBrief: (isRefresh: boolean) => Promise<void>;
  onEditItem: (itemId: string, newText: string) => Promise<void>;
  onRemoveItem: (itemId: string) => Promise<void>;
  onAddItem: (kind: BriefItem["kind"], text: string) => Promise<void>;
  onContinueToRecord: () => void;
}

export function PreparePanel({
  store,
  api,
  language,
  captureDeps,
  visits,
  selectedVisit,
  briefItems,
  loadingBrief,
  briefError,
  briefNotice,
  onSelectVisit,
  onCreateVisit,
  onGenerateBrief,
  onEditItem,
  onRemoveItem,
  onAddItem,
  onContinueToRecord,
}: PreparePanelProps) {
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDate, setNewDate] = useState(() => localDateYmd());
  const [creatingVisit, setCreatingVisit] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  const [addKind, setAddKind] = useState<BriefItem["kind"]>("question");
  const [addText, setAddText] = useState("");
  const [savingItem, setSavingItem] = useState(false);

  const { state: voiceState, controller: voiceController } = useAudioController({
    mode: "tell",
    language,
    api,
    store,
    captureDeps,
  });
  const [voiceActive, setVoiceActive] = useState(false);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || creatingVisit) return;
    setCreatingVisit(true);
    try {
      await onCreateVisit(newTitle.trim(), newDate || localDateYmd());
      setNewTitle("");
      setShowNewForm(false);
    } finally {
      setCreatingVisit(false);
    }
  };

  const handleStartVoiceQuestion = async () => {
    setVoiceActive(true);
    setAddKind("question");
    await voiceController.start({
      mode: "tell",
      language,
      enableFullPass: false,
    });
  };

  const handleStopVoiceQuestion = async () => {
    await voiceController.stop();
    const spoken = voiceController.getState().liveTranscript.trim();
    if (spoken) {
      setAddText((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
    }
    setVoiceActive(false);
  };

  const handleSaveNewItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addText.trim() || savingItem) return;
    setSavingItem(true);
    try {
      await onAddItem(addKind, addText.trim());
      setAddText("");
      await voiceController.cancel();
    } finally {
      setSavingItem(false);
    }
  };

  const grouped = groupBriefItems(briefItems);
  const atBriefLimit = briefItems.length >= BRIEF_ITEM_MAX;

  return (
    <div className="visit-stack">
      <Card>
        <div className="visit-col">
          <div className="visit-row-between">
            <h2 className="visit-card-title">Choose or create a visit</h2>
            <Button
              className="button-subtle"
              onClick={() => setShowNewForm((v) => !v)}
            >
              {showNewForm ? "Close form" : "+ New visit"}
            </Button>
          </div>

          {visits.length > 0 ? (
            <label className="visit-label" htmlFor="visit-select">
              Visit
              <select
                id="visit-select"
                className="visit-select"
                value={selectedVisit?.id ?? ""}
                onChange={(e) => onSelectVisit(e.target.value)}
              >
                {visits.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title} ({v.at.slice(0, 10)} · {v.status.replace("_", " ")})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="visit-muted">No visits yet. Create your upcoming visit below.</p>
          )}

          {showNewForm || visits.length === 0 ? (
            <form className="visit-col" onSubmit={(e) => void handleCreateSubmit(e)}>
              <label className="visit-label" htmlFor="new-visit-title">
                Visit title
                <input
                  id="new-visit-title"
                  className="visit-input"
                  type="text"
                  value={newTitle}
                  maxLength={DEMO_SHORT_TEXT_MAX}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Physician follow-up"
                  required
                />
                <LimitNote length={newTitle.length} max={DEMO_SHORT_TEXT_MAX} />
              </label>
              <label className="visit-label" htmlFor="new-visit-date">
                Date
                <input
                  id="new-visit-date"
                  className="visit-input"
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  required
                />
              </label>
              <div className="visit-row">
                <Button
                  type="submit"
                  className="button-primary"
                  disabled={creatingVisit || !newTitle.trim()}
                >
                  {creatingVisit ? "Creating..." : "Create visit"}
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      </Card>

      {selectedVisit ? (
        <>
          <Card>
            <div className="visit-col">
              <div className="visit-row-between">
                <div>
                  <h2 className="visit-card-title">One-page visit brief</h2>
                  <p className="visit-muted">
                    Built from your Body history only. Edit, remove, or add anything before you go in.
                  </p>
                </div>
                <div className="visit-row">
                  {briefItems.length > 0 ? (
                    <ReadAloudButton
                      language={language}
                      buildText={(lang) => briefSpokenText(briefItems, lang)}
                      testId="read-aloud-brief"
                    />
                  ) : null}
                  <Button
                    className="button-subtle"
                    disabled={loadingBrief}
                    onClick={() => void onGenerateBrief(briefItems.length > 0)}
                  >
                    {loadingBrief
                      ? "Updating brief..."
                      : briefItems.length > 0
                        ? "Refresh brief"
                        : "Create brief from history"}
                  </Button>
                  {selectedVisit.status !== "completed" ? (
                    <Button
                      className="button-primary"
                      onClick={onContinueToRecord}
                    >
                      Consent &amp; record
                    </Button>
                  ) : null}
                </div>
              </div>

              {briefNotice ? <Notice>{briefNotice}</Notice> : null}
              {briefError ? (
                <div className="visit-callout" role="alert">
                  <div className="visit-row-between">
                    <Notice>{briefError.message}</Notice>
                    <Button
                      className="button-subtle"
                      disabled={loadingBrief}
                      onClick={() => void onGenerateBrief(briefItems.length > 0)}
                    >
                      Try again
                    </Button>
                  </div>
                </div>
              ) : null}

              {grouped.length === 0 ? (
                <p className="visit-muted">
                  No brief items yet. Generate a brief from your Body history or add your own below.
                </p>
              ) : (
                <div className="visit-col" data-testid="brief-sections">
                  {grouped.map((group) => (
                    <section key={group.kind} aria-label={group.label}>
                      <h3 className="visit-section-heading">{group.label}</h3>
                      <ul className="visit-list">
                        {group.items.map((item) => (
                          <li key={item.id} className="visit-item">
                            {editingId === item.id ? (
                              <div className="visit-col">
                                <textarea
                                  aria-label="Edit brief item"
                                  className="visit-textarea"
                                  value={editingText}
                                  maxLength={DEMO_LONG_TEXT_MAX}
                                  onChange={(e) => setEditingText(e.target.value)}
                                />
                                <LimitNote length={editingText.length} max={DEMO_LONG_TEXT_MAX} />
                                <div className="visit-row">
                                  <Button
                                    className="button-primary"
                                    onClick={() => {
                                      void onEditItem(item.id, editingText).then(() => {
                                        setEditingId(null);
                                        setEditingText("");
                                      });
                                    }}
                                  >
                                    Save edit
                                  </Button>
                                  <Button
                                    className="button-subtle"
                                    onClick={() => {
                                      setEditingId(null);
                                      setEditingText("");
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="visit-row-between">
                                <span style={{ flex: "1 1 12rem" }}>{item.text}</span>
                                <div className="visit-row">
                                  <Button
                                    className="button-subtle"
                                    onClick={() => {
                                      setEditingId(item.id);
                                      setEditingText(item.text);
                                    }}
                                  >
                                    Edit
                                  </Button>
                                  <Button
                                    className="button-subtle"
                                    onClick={() => void onRemoveItem(item.id)}
                                  >
                                    Remove
                                  </Button>
                                </div>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <Card>
            <form className="visit-col" onSubmit={(e) => void handleSaveNewItem(e)}>
              <h2 className="visit-card-title">Add to your brief (type or speak)</h2>
              <label className="visit-label" htmlFor="add-brief-kind">
                Section
                <select
                  id="add-brief-kind"
                  className="visit-select"
                  value={addKind}
                  onChange={(e) => setAddKind(e.target.value as BriefItem["kind"])}
                >
                  {BRIEF_KIND_ORDER.map((k) => (
                    <option key={k} value={k}>
                      {BRIEF_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>

              <div className="visit-row">
                {voiceState.status === "recording" || voiceState.status === "starting" ? (
                  <Button
                    className="button-primary"
                    onClick={() => void handleStopVoiceQuestion()}
                  >
                    Stop voice note
                  </Button>
                ) : (
                  <Button
                    className="button-subtle"
                    disabled={atBriefLimit}
                    onClick={() => void handleStartVoiceQuestion()}
                  >
                    Add question by voice
                  </Button>
                )}
                {voiceState.status === "recording" ? (
                  <span className="visit-badge visit-badge-accent">Listening...</span>
                ) : null}
              </div>

              {voiceActive || voiceState.liveTranscript ? (
                <p className="visit-muted" aria-live="polite">
                  {voiceState.liveTranscript
                    ? `Heard: "${voiceState.liveTranscript}" — review or edit below before saving.`
                    : "Speak your question clearly, then tap Stop voice note."}
                </p>
              ) : null}

              {voiceState.error ? (
                <Notice>{voiceState.error.message}</Notice>
              ) : null}

              {voiceState.liveFailedCount > 0 ? (
                <Notice>
                  {voiceState.liveChunks.find((c) => c.status === "failed")?.error?.message ??
                    "AI is busy. Try again in a moment."}
                </Notice>
              ) : null}

              <label className="visit-label" htmlFor="add-brief-text">
                Item or question text
                <textarea
                  id="add-brief-text"
                  className="visit-textarea"
                  value={addText}
                  maxLength={DEMO_LONG_TEXT_MAX}
                  onChange={(e) => setAddText(e.target.value)}
                  placeholder="Write or dictate what you want to bring up..."
                  disabled={atBriefLimit}
                />
                <LimitNote length={addText.length} max={DEMO_LONG_TEXT_MAX} />
              </label>

              <div className="visit-row">
                <Button
                  type="submit"
                  className="button-primary"
                  disabled={atBriefLimit || savingItem || !addText.trim()}
                >
                  {savingItem ? "Saving..." : "Save to brief"}
                </Button>
                {atBriefLimit ? (
                  <span className="visit-muted">Brief limit ({BRIEF_ITEM_MAX} items) reached.</span>
                ) : null}
              </div>
            </form>
          </Card>
        </>
      ) : null}
    </div>
  );
}
