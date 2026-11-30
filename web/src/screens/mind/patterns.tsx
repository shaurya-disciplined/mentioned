import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  HISTORY_CHECKIN_MAX,
  SHORT_TEXT_MAX_CHARS,
  SUMMARY_MAX_CHARS,
  THEME_MAX,
  THEME_MAX_CHARS,
  type TaskRequestOf,
  type TaskResponseOf,
} from "@mentioned/core/contract";
import {
  truncateSafe,
  type MindCheckInRecord,
  type MindThemeRecord,
} from "@mentioned/core/store";
import { useStoreQuery } from "../../store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ConfirmPanel } from "../../ui/confirm";
import { Notice } from "../../ui/notice";
import { Screen } from "../../ui/screen";
import "../care.css";
import { ScrollTarget } from "../../ui/scroll-target";
import { dayLabel, shortDayLabel, timeValue } from "../body/format";
import { SampleNotice } from "../sample-notice";
import { useScreenServices } from "../services";
import { CheckInEditorCard, CheckInFacts } from "./check-in-editor";
import "./mind.css";

const COMPACT_CHECKIN_LINKS = 3;

type Observation = TaskResponseOf<"mindPatterns">["observations"][number];

function wireCheckIns(checkIns: readonly MindCheckInRecord[]): TaskRequestOf<"mindPatterns">["checkIns"] {
  const seen = new Set<string>();
  const out: TaskRequestOf<"mindPatterns">["checkIns"] = [];
  for (const c of checkIns.slice(0, HISTORY_CHECKIN_MAX)) {
    if (!c.id || seen.has(c.id)) continue;
    seen.add(c.id);
    const themes = c.themes
      .map((t) => truncateSafe(t.trim(), THEME_MAX_CHARS).trim())
      .filter(Boolean)
      .slice(0, THEME_MAX);
    out.push({
      id: c.id,
      at: c.at,
      summary: truncateSafe(c.summary.trim() || "Check-in", SUMMARY_MAX_CHARS),
      ...(c.mood?.trim() ? { mood: truncateSafe(c.mood.trim(), SHORT_TEXT_MAX_CHARS) } : {}),
      ...(c.sleep?.trim() ? { sleep: truncateSafe(c.sleep.trim(), SHORT_TEXT_MAX_CHARS) } : {}),
      ...(c.energy?.trim() ? { energy: truncateSafe(c.energy.trim(), SHORT_TEXT_MAX_CHARS) } : {}),
      ...(c.stress?.trim() ? { stress: truncateSafe(c.stress.trim(), SHORT_TEXT_MAX_CHARS) } : {}),
      ...(themes.length > 0 ? { themes } : {}),
    });
  }
  return out;
}

/** Themes and check-ins shown before "All". */
const SHORT_LIST = 5;

export function PatternsScreen() {
  const { store, api } = useScreenServices();
  const [params] = useSearchParams();
  const focus = params.get("focus");
  const query = useStoreQuery(
    "patterns",
    async (current) => {
      const [meta, settings, checkIns, themes] = await Promise.all([
        current.getMeta(),
        current.getSettings(),
        current.listMindCheckIns(),
        current.listMindThemes(),
      ]);
      const sorted = checkIns
        .slice()
        .sort((a, b) => timeValue(b.at) - timeValue(a.at) || a.id.localeCompare(b.id));
      return { meta, language: settings.language, checkIns: sorted, themes };
    },
    store,
  );

  const [manual, setManual] = useState<{ id: string; mode: "view" | "edit" } | null | undefined>(undefined);
  const [pendingDelete, setPendingDelete] = useState<MindCheckInRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showThemes, setShowThemes] = useState(false);
  const [asking, setAsking] = useState(false);
  const [observations, setObservations] = useState<Observation[] | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      seqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const data = query.data;
  const checkIns = data?.checkIns ?? [];
  const themes: MindThemeRecord[] = data?.themes ?? [];
  const checkInById = new Map(checkIns.map((c) => [c.id, c]));
  const open = manual === undefined ? (focus ? { id: focus, mode: "view" as const } : null) : manual;
  const openCheckIn = open ? checkInById.get(open.id) ?? null : null;
  const openIsOlder = openCheckIn !== null && checkIns.indexOf(openCheckIn) >= SHORT_LIST;
  const visibleCheckIns = showAll || openIsOlder ? checkIns : checkIns.slice(0, SHORT_LIST);

  async function askForPatterns() {
    if (!data || checkIns.length < 2 || asking) return;
    seqRef.current += 1;
    const token = seqRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAsking(true);
    setAiError(null);
    try {
      const payload = wireCheckIns(checkIns);
      const sentIds = new Set(payload.map((item) => item.id));
      const result = await api.mindPatterns(
        {
          language: data.language,
          checkIns: payload,
        },
        { signal: controller.signal },
      );
      if (seqRef.current !== token) return;
      if (!result.ok) {
        setAiError(result.error.message);
        return;
      }
      const filtered = result.data.observations
        .map((obs) => ({
          text: obs.text,
          checkInIds: obs.checkInIds.filter((id) => sentIds.has(id)),
        }))
        .filter((obs) => obs.checkInIds.length > 0);
      setObservations(filtered);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      if (seqRef.current !== token) return;
      setAiError("AI is busy. Try again in a moment.");
    } finally {
      if (seqRef.current === token) setAsking(false);
    }
  }

  async function remove(checkIn: MindCheckInRecord) {
    setError(null);
    await store.deleteMindCheckIn(checkIn.id);
    setPendingDelete(null);
    setManual(null);
    setObservations((prev) =>
      prev
        ? prev
            .map((obs) => ({
              ...obs,
              checkInIds: obs.checkInIds.filter((id) => id !== checkIn.id),
            }))
            .filter((obs) => obs.checkInIds.length > 0)
        : null,
    );
    setNotice("Removed.");
  }

  return (
    <Screen title="Patterns">
      <div className="stack">
        {query.loading && !data ? <p className="working" role="status">Loading your check-ins.</p> : null}
        {query.error ? <p role="alert">{query.error.message}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {notice ? <p role="status">{notice}</p> : null}
        {data ? <SampleNotice lifecycle={data.meta?.lifecycle} /> : null}
        <p className="muted">
          Your timeline works without AI and stays on this device. Reflections are not a diagnosis; your therapist&apos;s judgement comes first.
        </p>

        <section className="stack" aria-label="Observations">
          {data && checkIns.length === 0 ? (
            <div className="stack">
              <p>No check-ins yet. Once you have a couple of check-ins, you can ask for patterns here.</p>
              <Link className="button" to="/mind">
                Start a check-in
              </Link>
            </div>
          ) : data && checkIns.length === 1 ? (
            <p>There is only one check-in so far. Add another check-in or two so there is enough to go on.</p>
          ) : data ? (
            <div className="stack">
              <div className="row">
                <Button
                  className="button-primary"
                  onClick={() => void askForPatterns()}
                  disabled={asking}
                >
                  {asking
                    ? "Looking for patterns..."
                    : observations !== null
                      ? "Look for patterns again"
                      : "Look for patterns"}
                </Button>
              </div>
              {aiError ? <Notice>{aiError}</Notice> : null}
              {observations !== null && observations.length === 0 && !aiError ? (
                <p>Not enough clear patterns stood out across these check-ins yet.</p>
              ) : null}
              {observations && observations.length > 0 ? (
                <ul className="list care-rows">
                  {observations.map((obs, index) => (
                    <li key={`${index}-${obs.checkInIds.join(",")}`}>
                      <ObservationCard
                        observation={obs}
                        checkInById={checkInById}
                        onOpenCheckIn={(id) => setManual({ id, mode: "view" })}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </section>

        {themes.length > 0 ? (
          <section className="stack care-tight">
            <h2>Themes over time</h2>
            <ul className="list theme-bars">
              {(showThemes ? themes : themes.slice(0, SHORT_LIST)).map((theme) => (
                <li key={theme.id}>
                  <p>
                    {theme.name} ({theme.count}) · <span className="muted">last seen {dayLabel(theme.lastSeenAt)}</span>
                  </p>
                  <span className="theme-bar" aria-hidden="true">
                    <span
                      className="theme-bar-fill"
                      style={{ width: `${Math.max(6, (theme.count / Math.max(...themes.map((t) => t.count), 1)) * 100)}%` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
            {themes.length > SHORT_LIST ? (
              <Button
                className="button-subtle"
                aria-expanded={showThemes}
                onClick={() => setShowThemes((value) => !value)}
              >
                {showThemes ? "Fewer themes" : `All ${themes.length} themes`}
              </Button>
            ) : null}
          </section>
        ) : null}

        <section className="stack care-tight">
          <h2>Check-in timeline</h2>
          {data && checkIns.length === 0 ? <p>No check-ins are stored yet.</p> : null}
          <ul className="list care-rows">
            {visibleCheckIns.map((checkIn) => {
              const metaParts = [
                dayLabel(checkIn.at),
                checkIn.mood ? `Mood: ${checkIn.mood}` : null,
              ].filter(Boolean);

              return (
                <li key={checkIn.id}>
                  <Card>
                    <div className="stack">
                      <p>{checkIn.summary}</p>
                      <p className="muted">{metaParts.join(" · ")}</p>
                      <div className="row item-actions">
                        <Button
                          aria-label={`View check-in ${checkIn.summary}`}
                          onClick={() => setManual({ id: checkIn.id, mode: "view" })}
                        >
                          View
                        </Button>
                        <Button
                          aria-label={`Edit check-in ${checkIn.summary}`}
                          onClick={() => setManual({ id: checkIn.id, mode: "edit" })}
                        >
                          Edit
                        </Button>
                        <Button
                          aria-label={`Delete check-in ${checkIn.summary}`}
                          onClick={() => {
                            setNotice(null);
                            setPendingDelete(checkIn);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  </Card>

                  {pendingDelete?.id === checkIn.id ? (
                    <ConfirmPanel
                      title="Delete this check-in"
                      body="This removes this check-in from this browser."
                      confirmLabel="Delete"
                      onConfirm={() => {
                        void remove(pendingDelete).catch((err: unknown) => {
                          setError(err instanceof Error ? err.message : "That check-in could not be removed.");
                        });
                      }}
                      onCancel={() => setPendingDelete(null)}
                    />
                  ) : null}

                  {openCheckIn?.id === checkIn.id && pendingDelete?.id !== checkIn.id ? (
                    <ScrollTarget>
                      {open?.mode === "edit" ? (
                        <CheckInEditorCard
                          key={`edit-${checkIn.id}`}
                          checkIn={checkIn}
                          showDate
                          onSaved={() => {
                            setManual(null);
                            setNotice("Saved.");
                          }}
                          onCancel={() => setManual(null)}
                        />
                      ) : (
                        <Card>
                          <div className="stack">
                            <h3>{checkIn.summary}</h3>
                            <CheckInFacts checkIn={checkIn} />
                            <div className="row">
                              <Button onClick={() => setManual({ id: checkIn.id, mode: "edit" })}>
                                Edit this check-in
                              </Button>
                              <Button onClick={() => setManual(null)}>Close</Button>
                            </div>
                          </div>
                        </Card>
                      )}
                    </ScrollTarget>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {checkIns.length > SHORT_LIST && !openIsOlder ? (
            <Button
              className="button-subtle"
              aria-expanded={showAll}
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll ? "Fewer check-ins" : `All ${checkIns.length} check-ins`}
            </Button>
          ) : null}
        </section>
      </div>
    </Screen>
  );
}

function ObservationCard({
  observation,
  checkInById,
  onOpenCheckIn,
}: {
  observation: Observation;
  checkInById: Map<string, MindCheckInRecord>;
  onOpenCheckIn: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const seen = new Set<string>();
  const linked: MindCheckInRecord[] = [];
  for (const id of observation.checkInIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const record = checkInById.get(id);
    if (record) linked.push(record);
  }
  const hasMore = linked.length > COMPACT_CHECKIN_LINKS;
  const visible = expanded || !hasMore ? linked : linked.slice(0, COMPACT_CHECKIN_LINKS);
  const hiddenCount = linked.length - COMPACT_CHECKIN_LINKS;

  return (
    <Card>
      <div className="stack">
        <p>{observation.text}</p>
        <div className="mind-checkin-links">
          {visible.map((item) => (
            <Button
              key={item.id}
              className="mind-checkin-chip"
              aria-label={`Check-in: ${dayLabel(item.at)}`}
              onClick={() => onOpenCheckIn(item.id)}
            >
              {shortDayLabel(item.at)}
            </Button>
          ))}
          {hasMore ? (
            <Button
              className="mind-checkin-chip"
              aria-expanded={expanded}
              onClick={() => setExpanded((current) => !current)}
            >
              {expanded ? "Show fewer" : `+${hiddenCount} more`}
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
