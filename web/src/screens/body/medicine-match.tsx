import { useEffect, useState } from "react";
import { resolutionFromResolvedMedicine, type Language, type MedicineRecord } from "@mentioned/core/store";
import { Button } from "../../ui/button";
import { useCrisis } from "../../ui/crisis";
import { useScreenServices } from "../services";
import {
  candidateLabel,
  decideLocal,
  genericLine,
  medicineFromResolution,
  resolutionForCandidate,
  resolutionForLocalCandidate,
  typedResolution,
  type ServerCandidate,
} from "./meds-flow";

type Phase =
  | { kind: "working" }
  | { kind: "confirm"; name: string; generics: string }
  | { kind: "choose"; names: { id: string; name: string }[] }
  | { kind: "server"; candidates: ServerCandidate[] }
  | { kind: "busy"; message: string }
  | { kind: "empty" };

function localPhaseFor(phrase: string, decision: ReturnType<typeof decideLocal>, askServer: boolean): Phase | null {
  if (askServer || decision.kind === "ask-server") return null;
  if (decision.kind === "confirm") {
    const resolved = decision.resolved;
    return {
      kind: "confirm",
      name: resolved.brand?.name ?? resolved.generic?.name ?? resolved.matchedName ?? phrase,
      generics: genericLine(resolved),
    };
  }
  return {
    kind: "choose",
    names: (decision.resolved.candidates ?? []).map((candidate) => ({
      id: candidate.id,
      name: candidate.name,
    })),
  };
}

export function MedicineMatch({
  phrase,
  language,
  doseAsSaid,
  timingAsSaid,
  startedAt,
  notes,
  existing,
  onSaved,
  onCancel,
}: {
  phrase: string;
  language: Language;
  doseAsSaid?: string;
  timingAsSaid?: string;
  startedAt?: string;
  notes?: string;
  existing?: MedicineRecord;
  onSaved: (medicine: MedicineRecord) => void;
  onCancel?: () => void;
}) {
  const { api, store, now } = useScreenServices();
  const crisis = useCrisis();
  const [attempt, setAttempt] = useState(0);
  const [askServer, setAskServer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decision = decideLocal(phrase);
  const localPhase = localPhaseFor(phrase, decision, askServer);
  const needsServer = localPhase === null;
  const requestKey = `${language}\n${phrase}\n${attempt}\n${askServer ? "server" : "local"}`;
  const [serverPhase, setServerPhase] = useState<Phase | null>(null);
  const [serverKey, setServerKey] = useState<string | null>(null);
  const phase: Phase = localPhase ?? (serverKey === requestKey && serverPhase ? serverPhase : { kind: "working" });

  useEffect(() => {
    if (!needsServer) return;
    let cancel = false;
    const key = requestKey;
    void api.medicineNormalise({ language, phrase }).then((result) => {
      if (cancel) return;
      if (!result.ok) {
        setServerKey(key);
        setServerPhase({
          kind: "busy",
          message: `${result.error.message} You can still save the name as you typed it.`,
        });
        return;
      }
      setServerKey(key);
      if (result.data.candidates.length === 0) {
        setServerPhase({ kind: "empty" });
        return;
      }
      setServerPhase({ kind: "server", candidates: result.data.candidates });
    });
    return () => {
      cancel = true;
    };
  }, [api, language, needsServer, phrase, requestKey]);

  async function save(resolved: Parameters<typeof medicineFromResolution>[0]["resolved"]) {
    setError(null);
    crisis.considerAnswer([phrase, doseAsSaid, timingAsSaid, notes].filter(Boolean).join("\n"));
    const record = medicineFromResolution({
      phrase,
      resolved,
      now: now(),
      ...(existing ? { existing } : {}),
      ...(doseAsSaid ? { doseAsSaid } : {}),
      ...(timingAsSaid ? { timingAsSaid } : {}),
      ...(startedAt ? { startedAt } : {}),
      ...(notes ? { notes } : {}),
    });
    try {
      onSaved(await store.putMedicine(record));
    } catch (err) {
      setError(err instanceof Error ? err.message : "That medicine could not be saved.");
    }
  }

  function saveLocalConfirm() {
    const decision = decideLocal(phrase);
    if (decision.kind !== "confirm") return;
    void save(resolutionFromResolvedMedicine(decision.resolved));
  }

  const typed = (
    <Button onClick={() => void save(typedResolution())}>Save the name as typed</Button>
  );

  return (
    <div className="card stack">
      <p>You wrote {phrase}.</p>
      {phase.kind === "working" ? <p role="status">Checking this name.</p> : null}
      {phase.kind === "confirm" ? (
        <>
          <p>
            This matches {phase.name}.
            {phase.generics ? ` Generics: ${phase.generics}.` : ""}
          </p>
          <div className="row">
            <Button className="button-primary" onClick={saveLocalConfirm}>
              Save this match
            </Button>
            {typed}
          </div>
        </>
      ) : null}
      {phase.kind === "choose" ? (
        <>
          <p>This name matches more than one medicine. Choose one, or save it as you typed it.</p>
          <div className="row">
            {phase.names.map((candidate) => (
              <Button
                key={candidate.id}
                onClick={() => void save(resolutionForLocalCandidate({ ...candidate, kind: "brand", score: 0 }))}
              >
                Use {candidate.name}
              </Button>
            ))}
            <Button
              onClick={() => {
                setAskServer(true);
                setAttempt((value) => value + 1);
              }}
            >
              None of these
            </Button>
            {typed}
          </div>
        </>
      ) : null}
      {phase.kind === "server" ? (
        <>
          <p>Confirm a match, or save the name as you typed it.</p>
          <ul className="list">
            {phase.candidates.map((candidate) => (
              <li key={candidateLabel(candidate)}>
                <p>
                  {candidateLabel(candidate)}.{" "}
                  {candidate.source === "data" ? "From the medicine list." : "From the model."}
                </p>
                <Button onClick={() => void save(resolutionForCandidate(candidate))}>Use this match</Button>
              </li>
            ))}
          </ul>
          {typed}
        </>
      ) : null}
      {phase.kind === "busy" ? (
        <>
          <p role="status">{phase.message}</p>
          <div className="row">
            <Button onClick={() => setAttempt((value) => value + 1)}>Try the match again</Button>
            {typed}
          </div>
        </>
      ) : null}
      {phase.kind === "empty" ? (
        <>
          <p role="status">No match came back. You can save the name as you typed it.</p>
          {typed}
        </>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {onCancel ? <Button onClick={onCancel}>Cancel</Button> : null}
    </div>
  );
}
