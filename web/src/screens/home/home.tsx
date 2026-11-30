import type { ReactNode } from "react";
import { Link } from "react-router";
import type {
  BodyEntry,
  CatchReportRecord,
  MindCheckInRecord,
  MindThemeRecord,
  TherapySessionRecord,
  VisitBriefRecord,
  VisitRecord,
} from "@mentioned/core/store";
import { useSection } from "../../app/section";
import { useStoreQuery } from "../../store";
import { MicIcon } from "../../ui/icons";
import { MomIllustration } from "../../ui/mom";
import { LooseEnds, MentionDial, VisitToken } from "../../ui/story";
import { dayLabel, soonestFuture } from "../body/format";
import { SampleNotice } from "../sample-notice";
import { useScreenServices } from "../services";
import { BriefSlipDrawing, ClockDrawing, PillStripDrawing, VoiceNotesDrawing } from "./drawings";
import { HomeFaq } from "./faq";
import { Hero, type HeroLine } from "./hero";
import { CurvedRibbon } from "./ribbon";
import { StoryStop } from "./stops";
import { TravellingThreadLayer, useJourneyMotion } from "./travel-thread";
import "./home.css";

const DAY_MS = 86_400_000;

function daysUntil(iso: string, nowIso: string): number {
  return Math.ceil((new Date(iso).getTime() - new Date(nowIso).getTime()) / DAY_MS);
}

function newest(briefs: readonly VisitBriefRecord[]): VisitBriefRecord | null {
  return [...briefs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}

const BODY_HERO_LINES: readonly HeroLine[] = [
  {
    text: "Kuch reh",
    align: "left",
    sticker: { text: "at 3 AM", place: "after-line", tilt: -5 },
  },
  {
    text: "toh nahi",
    align: "right",
    sticker: { text: "in your words", place: "before-line", tilt: 4 },
  },
  {
    text: "gaya?",
    align: "left",
    accentWord: "gaya?",
    sticker: { text: "English · Hindi · Hinglish", place: "phone-space", tilt: -3, showOnPhone: true },
  },
];

const MIND_HERO_LINES: readonly HeroLine[] = [
  {
    text: "Sab theek",
    align: "left",
    sticker: { text: "between sessions", place: "after-line", tilt: -4 },
  },
  {
    text: "hai",
    align: "right",
    sticker: { text: "in your words", place: "before-line", tilt: 4 },
  },
  {
    text: "na?",
    align: "left",
    accentWord: "na?",
    sticker: { text: "stays on device", place: "phone-space", tilt: -3, showOnPhone: true },
  },
];

/*
  Home tells the whole story once, the way every Indian mom asks it at the door: "kuch reh toh nahi gaya?"
  Mom holds the end of a red kalava thread. It sweeps across the page through four stops and ties a knot at each one.
*/
export function HomeScreen() {
  const section = useSection();
  const { store, now } = useScreenServices();
  const clock = now();
  const { data, loading, error } = useStoreQuery(
    "home",
    async (current) => {
      const [meta, entries, visits, checkIns, sessions, themes, catches] = await Promise.all([
        current.getMeta(),
        current.listEntries(),
        current.listVisits({ status: "planned" }),
        current.listMindCheckIns(),
        current.listTherapySessions({ status: "planned" }),
        current.listMindThemes(),
        current.listCatchReports(),
      ]);
      const next = soonestFuture(visits, clock);
      const latestCatch = [...catches].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
      const [nextBriefs, catchBriefs] = await Promise.all([
        next ? current.listVisitBriefs(next.id) : Promise.resolve([]),
        latestCatch ? current.listVisitBriefs(latestCatch.visitId) : Promise.resolve([]),
      ]);
      return { meta, entries, visits, checkIns, sessions, themes, latestCatch, nextBriefs, catchBriefs };
    },
    store,
  );

  const nextVisit = soonestFuture(data?.visits ?? [], clock);
  const nextSession = soonestFuture(data?.sessions ?? [], clock);
  const nextBrief = newest(data?.nextBriefs ?? []);
  const latestCatch = data?.latestCatch ?? null;
  const catchBrief = latestCatch
    ? ((data?.catchBriefs ?? []).find((brief) => brief.id === latestCatch.briefId) ?? newest(data?.catchBriefs ?? []))
    : null;

  const sample = data ? <SampleNotice lifecycle={data.meta?.lifecycle} /> : null;
  const motionDeps = `${section}:${Boolean(data)}:${data?.entries.length ?? 0}:${data?.checkIns.length ?? 0}:${nextVisit?.id ?? ""}:${nextSession?.id ?? ""}`;

  return (
    <section className="screen home" data-section={section}>
      <h1 className="visually-hidden">Home</h1>
      {loading && !data ? <p className="working" role="status">Loading your records.</p> : null}
      {error ? <p role="alert">{error.message}</p> : null}
      {section === "body" ? (
        <BodyStory
          entries={data?.entries ?? []}
          nextVisit={nextVisit}
          nextBrief={nextBrief}
          latestCatch={latestCatch}
          catchBrief={catchBrief}
          clock={clock}
          ready={Boolean(data)}
          sample={sample}
          motionDeps={motionDeps}
        />
      ) : (
        <MindStory
          checkIns={data?.checkIns ?? []}
          themes={data?.themes ?? []}
          nextSession={nextSession}
          clock={clock}
          ready={Boolean(data)}
          sample={sample}
          motionDeps={motionDeps}
        />
      )}
      <HomeFaq />
    </section>
  );
}

function BodyStory({
  entries,
  nextVisit,
  nextBrief,
  latestCatch,
  catchBrief,
  clock,
  ready,
  sample,
  motionDeps,
}: {
  entries: BodyEntry[];
  nextVisit: VisitRecord | null;
  nextBrief: VisitBriefRecord | null;
  latestCatch: CatchReportRecord | null;
  catchBrief: VisitBriefRecord | null;
  clock: string;
  ready: boolean;
  sample: ReactNode;
  motionDeps: string;
}) {
  const { journeyRef, momHandRef, endRef, setBandRef, setKnotRef, geometry, reduced } = useJourneyMotion(motionDeps);
  const recent = entries.slice(0, 3);
  const briefItems = nextBrief?.items ?? [];
  const count = (kind: string) => briefItems.filter((item) => item.kind === kind).length;
  const unsaid = new Set([
    ...(latestCatch?.report.neverMentioned ?? []).map((item) => item.id),
    ...(latestCatch?.report.questionsUnasked ?? []).map((item) => item.id),
  ]);
  const looseItems =
    latestCatch && catchBrief
      ? catchBrief.items.map((item) => ({ id: item.id, text: item.text, tied: !unsaid.has(item.id) }))
      : briefItems.map((item) => ({ id: item.id, text: item.text, tied: false }));

  return (
    <div className="home-journey" ref={journeyRef} data-reduced={reduced ? "true" : "false"}>
      <TravellingThreadLayer geometry={geometry} />
      <Hero
        question="Kuch reh toh nahi gaya?"
        lines={BODY_HERO_LINES}
        bubble="Beta, doctor ko sab bataya?"
        promise="Mom asks it at the door. Mentioned asks it at the doctor's."
        sample={sample}
        inView
        bandRef={setBandRef("hero")}
        momHandRef={momHandRef}
        action={
          <Link className="button mic-link home-mic-link" to="/tell" viewTransition>
            <MicIcon className="mic-link-icon" />
            Just mention it
          </Link>
        }
      />

      <ol className="home-stops" aria-label="The story of one visit">
        <StoryStop
          id="stop-3am"
          tone="night"
          align="left"
          wordBefore="3 AM"
          drawing={<ClockDrawing />}
          wordAfter="thought"
          bubble="It happens at 3 AM, not at the clinic."
          inView
          bandRef={setBandRef("stop1")}
          knotRef={setKnotRef(0)}
        >
          <div className="home-split">
            <MentionDial times={entries.map((entry) => entry.at)} />
            {recent[0] ? (
              <blockquote className="home-said">
                <p>{recent[0].title}</p>
                <footer>Mentioned {dayLabel(recent[0].at)}</footer>
              </blockquote>
            ) : null}
          </div>
        </StoryStop>

        <StoryStop
          id="stop-kept"
          tone="blush"
          align="right"
          wordBefore="Said,"
          drawing={<VoiceNotesDrawing />}
          wordAfter="kept."
          bubble="Kept in your words, with the date."
          inView
          bandRef={setBandRef("stop2")}
          knotRef={setKnotRef(1)}
        >
          {entries.length === 0 && ready ? (
            <p className="home-empty">Nothing here yet. When you mention something, it will show up here.</p>
          ) : (
            <ul className="home-kept">
              {recent.map((entry) => (
                <li key={entry.id}>
                  <Link to={`/memory?focus=${entry.id}`} viewTransition>
                    {entry.title}
                  </Link>
                  <span>{dayLabel(entry.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </StoryStop>

        <li className="home-ribbon-slot">
          <div ref={setBandRef("ribbon")}>
            <CurvedRibbon phrase="3 AM TO CLINIC · WALK IN READY" inView />
          </div>
        </li>

        <StoryStop
          id="stop-brief"
          tone="butter"
          align="left"
          wordBefore="Walk in"
          drawing={<BriefSlipDrawing />}
          wordAfter="ready."
          bubble="Walk in with a one-page brief."
          inView
          bandRef={setBandRef("stop3")}
          knotRef={setKnotRef(2)}
        >
          {nextVisit ? (
            <VisitToken
              days={daysUntil(nextVisit.scheduledAt ?? nextVisit.at, clock)}
              title={nextVisit.title}
              where={`${dayLabel(nextVisit.scheduledAt ?? nextVisit.at)}${nextVisit.doctorOrClinicAsSaid ? ` · ${nextVisit.doctorOrClinicAsSaid}` : ""}`}
              counts={[
                { label: "to say first", value: count("say_first") },
                { label: "questions", value: count("question") },
              ].filter((item) => item.value > 0)}
              action={
                <Link className="button button-primary" to="/visit" viewTransition>
                  Open visit
                </Link>
              }
            />
          ) : ready ? (
            <p className="home-empty">No visit is planned.</p>
          ) : null}
        </StoryStop>

        <StoryStop
          id="stop-leave"
          tone="white"
          align="right"
          wordBefore="Sab"
          drawing={<PillStripDrawing />}
          wordAfter="bataya?"
          bubble={latestCatch ? "Tied knots came up. Loose ends didn't." : "Before you leave, it asks what she would."}
          inView
          bandRef={setBandRef("stop4")}
          knotRef={setKnotRef(3)}
        >
          <div className="home-close">
            {looseItems.length ? (
              <LooseEnds items={looseItems} />
            ) : (
              <p className="home-empty">Your brief is empty, so nothing hangs loose yet.</p>
            )}
            <div className="home-close-mom">
              <MomIllustration className="home-chapter-mom" variant="wave" />
              <span ref={endRef} className="home-thread-end" aria-hidden="true" />
            </div>
          </div>
          <p className="home-chapter-aside">
            <Link to="/upload" viewTransition>
              Recorded it on your phone? Upload it
            </Link>
          </p>
        </StoryStop>
      </ol>
    </div>
  );
}

function MindStory({
  checkIns,
  themes,
  nextSession,
  clock,
  ready,
  sample,
  motionDeps,
}: {
  checkIns: MindCheckInRecord[];
  themes: MindThemeRecord[];
  nextSession: TherapySessionRecord | null;
  clock: string;
  ready: boolean;
  sample: ReactNode;
  motionDeps: string;
}) {
  const { journeyRef, momHandRef, endRef, setBandRef, setKnotRef, geometry, reduced } = useJourneyMotion(motionDeps);
  const recent = checkIns.slice(0, 3);
  const top = [...themes].sort((a, b) => b.count - a.count).slice(0, 8);
  const most = Math.max(1, top[0]?.count ?? 1);

  return (
    <div className="home-journey" ref={journeyRef} data-reduced={reduced ? "true" : "false"}>
      <TravellingThreadLayer geometry={geometry} />
      <Hero
        question="Sab theek hai na?"
        lines={MIND_HERO_LINES}
        bubble="Beta, sab theek hai na?"
        promise="Mom asks it on every call. Bring the real answer to therapy."
        sample={sample}
        inView
        bandRef={setBandRef("hero")}
        momHandRef={momHandRef}
        action={
          <Link className="button mic-link home-mic-link" to="/mind" viewTransition>
            <MicIcon className="mic-link-icon" />
            Start a check-in
          </Link>
        }
      />

      <ol className="home-stops" aria-label="The story between sessions">
        <StoryStop
          id="stop-mind-week"
          tone="night"
          align="left"
          wordBefore="This"
          drawing={<ClockDrawing />}
          wordAfter="week"
          bubble="It happens at 3 AM, between sessions."
          inView
          bandRef={setBandRef("stop1")}
          knotRef={setKnotRef(0)}
        >
          {checkIns.length === 0 && ready ? (
            <p className="home-empty">No check-ins yet.</p>
          ) : (
            <ul className="home-kept home-kept-night">
              {recent.map((checkIn) => (
                <li key={checkIn.id}>
                  <span className="home-kept-text">{checkIn.summary}</span>
                  <span>{dayLabel(checkIn.at)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="home-chapter-aside">
            <Link to="/mind" viewTransition>
              Mind check-in
            </Link>
          </p>
        </StoryStop>

        <StoryStop
          id="stop-mind-patterns"
          tone="blush"
          align="right"
          wordBefore="Again,"
          drawing={<VoiceNotesDrawing />}
          wordAfter="again."
          bubble="Kept in your words, as themes repeat."
          inView
          bandRef={setBandRef("stop2")}
          knotRef={setKnotRef(1)}
        >
          {top.length ? (
            <ul className="tides home-tides" aria-label="Themes by how often they came up">
              {top.map((theme, index) => (
                <li
                  key={theme.id}
                  className="tide"
                  style={{
                    fontSize: `${(1 + (theme.count / most) * 1.4).toFixed(2)}rem`,
                    animationDelay: `${index * 80}ms`,
                  }}
                >
                  {theme.name}
                  <span className="tide-count">×{theme.count}</span>
                </li>
              ))}
            </ul>
          ) : ready ? (
            <p className="home-empty">Themes appear after a few check-ins.</p>
          ) : null}
          <p className="home-chapter-aside">
            <Link to="/patterns" viewTransition>
              Patterns
            </Link>
          </p>
        </StoryStop>

        <li className="home-ribbon-slot">
          <div ref={setBandRef("ribbon")}>
            <CurvedRibbon phrase="HOW IT WENT · BRING IT IN" inView />
          </div>
        </li>

        <StoryStop
          id="stop-mind-hour"
          tone="butter"
          align="left"
          wordBefore="The"
          drawing={<BriefSlipDrawing />}
          wordAfter="hour."
          bubble="Walk in with what you meant to say."
          inView
          bandRef={setBandRef("stop3")}
          knotRef={setKnotRef(2)}
        >
          {nextSession ? (
            <VisitToken
              days={daysUntil(nextSession.scheduledAt ?? nextSession.at, clock)}
              title={nextSession.title}
              where={dayLabel(nextSession.scheduledAt ?? nextSession.at)}
              counts={[]}
              action={
                <Link className="button button-primary" to="/therapy" viewTransition>
                  Therapy session
                </Link>
              }
            />
          ) : ready ? (
            <p className="home-empty">No session is planned.</p>
          ) : null}
        </StoryStop>

        <StoryStop
          id="stop-mind-after"
          tone="white"
          align="right"
          wordBefore="Nothing"
          drawing={<PillStripDrawing />}
          wordAfter="lost."
          bubble="Before you leave, it asks what she would."
          inView
          bandRef={setBandRef("stop4")}
          knotRef={setKnotRef(3)}
        >
          <div className="home-close">
            <p className="home-chapter-promise">See what didn&apos;t come up, and keep what to try next.</p>
            <div className="home-close-mom">
              <MomIllustration className="home-chapter-mom" variant="wave" />
              <span ref={endRef} className="home-thread-end" aria-hidden="true" />
            </div>
          </div>
        </StoryStop>
      </ol>
    </div>
  );
}
