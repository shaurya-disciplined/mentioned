import { useState } from "react";
import { Link } from "react-router";
import type { MindCheckInRecord } from "@mentioned/core/store";
import { keptTurns } from "../shared/interview-session";
import { useStoreQuery } from "../../store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { dayLabel } from "../body/format";
import { SampleNotice } from "../sample-notice";
import { useScreenServices } from "../services";
import { InterviewView, useInterviewMic, type InterviewMic } from "../shared/interview";
import { CheckInEditorCard, CheckInFacts } from "./check-in-editor";
import {
  checkInFromResult,
  mindSessionStore,
  plainCheckInRecord,
  readMindSession,
  type MindCheckInResult,
  type MindSession,
  type SavedCheckInPointer,
} from "./mind-session";

export function MindCheckInScreen() {
  const mic = useInterviewMic("mind");
  return <MindCheckInInterview mic={mic} />;
}

export function MindCheckInInterview({ mic }: { mic: InterviewMic }) {
  const { store, api } = useScreenServices();
  const metaQuery = useStoreQuery("mind-meta", (current) => current.getMeta(), store);

  async function persistDone(base: MindSession, data: MindCheckInResult, clock: string): Promise<MindSession> {
    const record = { ...checkInFromResult(data, clock), conversation: keptTurns(base) };
    const saved = await store.saveMindCheckIn(record);
    return {
      ...base,
      finished: true,
      notice: null,
      saved: { id: saved.id, summary: saved.summary, at: saved.at },
    };
  }

  async function persistPlain(current: MindSession, words: string[], clock: string): Promise<MindSession | null> {
    const record = plainCheckInRecord(words, clock);
    if (!record) return null;
    const saved = await store.saveMindCheckIn({ ...record, conversation: keptTurns(current) });
    return {
      ...current,
      saved: { id: saved.id, summary: saved.summary, at: saved.at },
    };
  }

  async function removeSaved(pointer: SavedCheckInPointer) {
    await store.deleteMindCheckIn(pointer.id);
  }

  return (
    <InterviewView
      greeting={{ title: "Sab theek hai na?", line: "Tell me how the week really went." }}
      title="Mind check-in"
      anotherLabel="Another check-in"
      deleteTitle="Delete this check-in"
      deleteBody="This removes the saved check-in from this browser. The words from this conversation stay on screen until you start another check-in."
      ownerKind="mind"
      queryKeyPrefix="mind"
      mic={mic}
      sessionStore={mindSessionStore}
      header={
        <>
          {metaQuery.data ? <SampleNotice lifecycle={metaQuery.data.lifecycle} /> : null}
          <p className="muted">
            Not a diagnosis. Your therapist&apos;s judgement comes first.
          </p>
        </>
      }
      submitTurn={async ({ settings, turns, signal }) => {
        const result = await api.mindTurn(
          {
            language: settings.language,
            turns,
          },
          { signal },
        );
        if (!result.ok) return result;
        return {
          ok: true,
          data: {
            safety: result.data.safety,
            outcome: result.data.outcome.done
              ? { done: true, data: result.data.outcome.checkIn }
              : { done: false, question: result.data.outcome.question },
          },
        };
      }}
      persistDone={persistDone}
      persistPlain={persistPlain}
      removeSaved={removeSaved}
      renderSaved={({ saved, publish, onDelete }) => (
        <SavedCheckInCard pointer={saved} onChange={publish} onDelete={onDelete} />
      )}
    />
  );
}

function SavedCheckInCard({
  pointer,
  onChange,
  onDelete,
}: {
  pointer: SavedCheckInPointer;
  onChange: (next: MindSession) => void;
  onDelete: () => void;
}) {
  const { store } = useScreenServices();
  const recordQuery = useStoreQuery(
    ["mind-saved", pointer.id],
    (current) => current.getMindCheckIn(pointer.id),
    store,
  );
  const [editing, setEditing] = useState(false);
  const checkIn: MindCheckInRecord | undefined = recordQuery.data;

  if (editing && checkIn) {
    return (
      <CheckInEditorCard
        checkIn={checkIn}
        onSaved={(updated) => {
          onChange({
            ...readMindSession(),
            saved: { id: updated.id, summary: updated.summary, at: updated.at },
          });
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <Card>
      <div className="stack">
        <h2>{checkIn?.summary ?? pointer.summary}</h2>
        <p>Saved in this browser.</p>
        {checkIn ? (
          <CheckInFacts checkIn={checkIn} />
        ) : (
          <p className="muted">{dayLabel(pointer.at)}</p>
        )}
        <div className="row">
          <Button onClick={() => setEditing(true)} disabled={!checkIn}>
            Edit this check-in
          </Button>
          <Button onClick={onDelete}>Delete this check-in</Button>
          <Link to="/patterns">View patterns</Link>
        </div>
      </div>
    </Card>
  );
}
