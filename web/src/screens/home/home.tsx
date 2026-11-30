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
import { MicIcon } from "../../ui/icons";
import { MomIllustration } from "../../ui/mom";
import { Chapter, LooseEnds, MentionDial, StoryThread, VisitToken } from "../../ui/story";
import { useScreenServices } from "../services";
import { SampleNotice } from "../sample-notice";
import { useStoreQuery } from "../../store";
import { dayLabel, soonestFuture } from "../body/format";

const DAY_MS = 86_400_000;

function daysUntil(iso: string, nowIso: string): number {
  return Math.ceil((new Date(iso).getTime() - new Date(nowIso).getTime()) / DAY_MS);
}

function newest(briefs: readonly VisitBriefRecord[]): VisitBriefRecord | null {
  return [...briefs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}

/*
  Home tells the whole story once, the way every Indian mom asks it at the door: "kuch reh toh nahi gaya?"
  Mom holds the end of a red thread (a kalava). It runs down four short beats and ties a knot at each one.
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

  return (
    <section className="screen home">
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
        />
      ) : (
        <MindStory
          checkIns={data?.checkIns ?? []}
          themes={data?.themes ?? []}
          nextSession={nextSession}
          clock={clock}
          ready={Boolean(data)}
          sample={sample}
        />
      )}
    </section>
  );
}

/* The opening: Mom at the door with her question, holding the end of the thread. One line, one action. */
function Doorway({
  question,
  accent,
  bubble,
  promise,
  action,
  sample,
}: {
  question: string;
  /* The last word of the question, set in the thread colour. */
  accent: string;
  bubble: string;
  promise: string;
  action: ReactNode;
  sample: ReactNode;
}) {
  const words = question.split(" ");
  return (
    <div className="doorway">
      <div className="doorway-words">
        {sample}
        <p className="doorway-question">
          <span className="visually-hidden">{question}</span>
          <span aria-hidden="true">
            {words.map((word, index) => (
              <span
                key={`${word}-${index}`}
                className={word === accent ? "doorway-word doorway-accent" : "doorway-word"}
                style={{ animationDelay: `${120 + index * 90}ms` }}
              >
                {word}
                {index < words.length - 1 ? " " : ""}
              </span>
            ))}
          </span>
        </p>
        <p className="doorway-promise">{promise}</p>
        <div className="doorway-action">{action}</div>
      </div>
      <div className="doorway-mom">
        <p className="doorway-bubble" aria-hidden="true">
          {bubble}
        </p>
        <MomIllustration className="doorway-figure" />
      </div>
    </div>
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
}: {
  entries: BodyEntry[];
  nextVisit: VisitRecord | null;
  nextBrief: VisitBriefRecord | null;
  latestCatch: CatchReportRecord | null;
  catchBrief: VisitBriefRecord | null;
  clock: string;
  ready: boolean;
  sample: ReactNode;
}) {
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
    <>
      <Doorway
        question="Kuch reh toh nahi gaya?"
        accent="gaya?"
        bubble="Beta, doctor ko sab bataya?"
        promise="Mom asks it at the door. Mentioned asks it at the doctor's."
        sample={sample}
        action={
          <Link className="button mic-link" to="/tell" viewTransition>
            <MicIcon className="mic-link-icon" />
            Just mention it
          </Link>
        }
      />
      <StoryThread label="The story of one visit">
        <Chapter tone="night" title="3 AM." lede="It happens at home, not in the clinic. Say it then.">
          <div className="chapter-split">
            <MentionDial times={entries.map((entry) => entry.at)} />
            {recent[0] ? (
              <blockquote className="said">
                <p>{recent[0].title}</p>
                <footer>Mentioned {dayLabel(recent[0].at)}</footer>
              </blockquote>
            ) : null}
          </div>
        </Chapter>
        <Chapter tone="haldi" title="Kept." lede="Your words, in your language, with the date.">
          {entries.length === 0 && ready ? (
            <p>Nothing here yet. When you mention something, it will show up here.</p>
          ) : (
            <ul className="kept">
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
        </Chapter>
        <Chapter tone="paper" title="“Aur kuch?”" lede="Walk in with a one-page brief.">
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
            <p>No visit is planned.</p>
          ) : null}
        </Chapter>
        <Chapter
          tone="sindoor"
          title="Sab bataya?"
          lede={latestCatch ? "Tied knots came up. Loose ends didn't." : "Before you leave, every loose end shows."}
        >
          <div className="chapter-close">
            {looseItems.length ? (
              <LooseEnds items={looseItems} />
            ) : (
              <p>Your brief is empty, so nothing hangs loose yet.</p>
            )}
            <MomIllustration className="chapter-mom" variant="wave" />
          </div>
          <p className="chapter-aside">
            <Link to="/upload" viewTransition>
              Recorded it on your phone? Upload it
            </Link>
          </p>
        </Chapter>
      </StoryThread>
    </>
  );
}

function MindStory({
  checkIns,
  themes,
  nextSession,
  clock,
  ready,
  sample,
}: {
  checkIns: MindCheckInRecord[];
  themes: MindThemeRecord[];
  nextSession: TherapySessionRecord | null;
  clock: string;
  ready: boolean;
  sample: ReactNode;
}) {
  const recent = checkIns.slice(0, 3);
  const top = [...themes].sort((a, b) => b.count - a.count).slice(0, 8);
  const most = Math.max(1, top[0]?.count ?? 1);
  return (
    <>
      <Doorway
        question="Sab theek hai na?"
        accent="na?"
        bubble="Beta, sab theek hai na?"
        promise="Mom asks it on every call. Bring the real answer to therapy."
        sample={sample}
        action={
          <Link className="button mic-link" to="/mind" viewTransition>
            <MicIcon className="mic-link-icon" />
            Start a check-in
          </Link>
        }
      />
      <StoryThread label="The story between sessions">
        <Chapter tone="night" title="The week." lede="Say how it really went.">
          {checkIns.length === 0 && ready ? (
            <p>No check-ins yet.</p>
          ) : (
            <ul className="kept kept-night">
              {recent.map((checkIn) => (
                <li key={checkIn.id}>
                  <span className="kept-text">{checkIn.summary}</span>
                  <span>{dayLabel(checkIn.at)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="chapter-aside">
            <Link to="/mind" viewTransition>
              Mind check-in
            </Link>
          </p>
        </Chapter>
        <Chapter tone="haldi" title="Again." lede="The bigger the word, the more it came up.">
          {top.length ? (
            <ul className="tides" aria-label="Themes by how often they came up">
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
            <p>Themes appear after a few check-ins.</p>
          ) : null}
          <p className="chapter-aside">
            <Link to="/patterns" viewTransition>
              Patterns
            </Link>
          </p>
        </Chapter>
        <Chapter tone="paper" title="The hour." lede="Walk in with what you meant to say.">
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
            <p>No session is planned.</p>
          ) : null}
        </Chapter>
        <Chapter tone="sindoor" title="After." lede="Nothing you meant to raise gets lost.">
          <div className="chapter-close">
            <p className="chapter-promise">See what didn&apos;t come up, and keep what to try next.</p>
            <MomIllustration className="chapter-mom" variant="wave" />
          </div>
        </Chapter>
      </StoryThread>
    </>
  );
}
