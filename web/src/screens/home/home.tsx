import type { ReactNode } from "react";
import { Link } from "react-router";
import type { MindCheckInRecord, TherapySessionRecord, VisitRecord } from "@mentioned/core/store";
import { useSection } from "../../app/section";
import { Card } from "../../ui/card";
import { MicIcon } from "../../ui/icons";
import { useScreenServices } from "../services";
import { SampleNotice } from "../sample-notice";
import { useStoreQuery } from "../../store";
import { dayLabel, soonestFuture } from "../body/format";

const RECENT = 5;

/* Home tells the whole story once: one thread, four knots, each holding your real records. */
export function HomeScreen() {
  const section = useSection();
  const { store, now } = useScreenServices();
  const { data, loading, error } = useStoreQuery(
    "home",
    async (current) => {
      const [meta, entries, visits, checkIns, sessions] = await Promise.all([
        current.getMeta(),
        current.listEntries(),
        current.listVisits({ status: "planned" }),
        current.listMindCheckIns(),
        current.listTherapySessions({ status: "planned" }),
      ]);
      return { meta, entries, visits, checkIns, sessions };
    },
    store,
  );

  const clock = now();
  const recentEntries = (data?.entries ?? []).slice(0, RECENT);
  const recentCheckIns = (data?.checkIns ?? []).slice(0, RECENT);
  const nextVisit = soonestFuture(data?.visits ?? [], clock);
  const nextSession = soonestFuture(data?.sessions ?? [], clock);

  return (
    <section className="screen home">
      <h1 className="visually-hidden">Home</h1>
      {loading && !data ? <p role="status">Loading your records.</p> : null}
      {error ? <p role="alert">{error.message}</p> : null}
      {data ? (
        <div className="home-sample">
          <SampleNotice lifecycle={data.meta?.lifecycle} />
        </div>
      ) : null}
      {section === "body" ? (
        <BodyHome entries={recentEntries} nextVisit={nextVisit} ready={Boolean(data)} />
      ) : (
        <MindHome checkIns={recentCheckIns} nextSession={nextSession} ready={Boolean(data)} />
      )}
    </section>
  );
}

function Hero({ title, lede, action }: { title: ReactNode; lede: string; action: ReactNode }) {
  return (
    <div className="home-hero">
      <p className="home-hero-title">{title}</p>
      <p className="home-hero-lede">{lede}</p>
      <div className="home-hero-action">{action}</div>
    </div>
  );
}

function Knot({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="knot">
      <span className="knot-dot" aria-hidden="true" />
      <div className="knot-body">
        <h2>{title}</h2>
        {children}
      </div>
    </li>
  );
}

function BodyHome({
  entries,
  nextVisit,
  ready,
}: {
  entries: { id: string; at: string; title: string }[];
  nextVisit: VisitRecord | null;
  ready: boolean;
}) {
  return (
    <>
      <Hero
        title={
          <>
            Say it once. <em>It comes up</em> when it matters.
          </>
        }
        lede="Mention a symptom, a medicine or a worry when it happens. Mentioned remembers it, carries it into your doctor's visit, and shows what went unmentioned before you leave."
        action={
          <>
            <Link className="button mic-link" to="/tell">
              <MicIcon className="mic-link-icon" />
              Just mention it
            </Link>
            <p className="home-hero-hint">Speak or type, in English, Hindi or Hinglish.</p>
          </>
        }
      />
      <ol className="thread">
        <Knot title="You mention it">
          <p className="muted">It asks the follow-up questions a good nurse would: since when, how bad, what helps.</p>
        </Knot>
        <Knot title="It remembers">
          {entries.length === 0 && ready ? (
            <p>Nothing here yet. When you mention something, it will show up here.</p>
          ) : (
            <ul className="home-entries">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <Link to={`/memory?focus=${entry.id}`}>{entry.title}</Link>
                  <span className="muted">{dayLabel(entry.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Knot>
        <Knot title="The visit">
          {nextVisit ? (
            <Card>
              <div className="home-next">
                <div>
                  <p className="home-next-title">{nextVisit.title}</p>
                  <p className="muted">
                    {dayLabel(nextVisit.scheduledAt ?? nextVisit.at)}
                    {nextVisit.doctorOrClinicAsSaid ? ` · ${nextVisit.doctorOrClinicAsSaid}` : ""}
                  </p>
                </div>
                <Link className="button button-primary" to="/visit">
                  Open visit
                </Link>
              </div>
            </Card>
          ) : ready ? (
            <p>No visit is planned.</p>
          ) : null}
        </Knot>
        <Knot title="Before you leave">
          <p className="muted">
            End the visit and it lists what you logged but never said, medicines you didn't bring up, clashes from
            interaction data, and questions still unasked.
          </p>
          <p>
            <Link to="/upload">Recorded the visit on your phone? Upload it instead</Link>
          </p>
        </Knot>
      </ol>
    </>
  );
}

function MindHome({
  checkIns,
  nextSession,
  ready,
}: {
  checkIns: MindCheckInRecord[];
  nextSession: TherapySessionRecord | null;
  ready: boolean;
}) {
  return (
    <>
      <Hero
        title={
          <>
            Say how you have been. <em>Bring it</em> to your next session.
          </>
        }
        lede="Short spoken check-ins about mood, sleep and stress become themes you can take to therapy, so nothing you meant to raise gets lost."
        action={
          <Link className="button mic-link" to="/mind">
            <MicIcon className="mic-link-icon" />
            Start a check-in
          </Link>
        }
      />
      <ol className="thread">
        <Knot title="You check in">
          <p className="muted">A spoken conversation about mood, sleep, energy and what happened.</p>
          <p>
            <Link to="/mind">Mind check-in</Link>
          </p>
        </Knot>
        <Knot title="It remembers">
          {checkIns.length === 0 && ready ? (
            <p>No check-ins yet.</p>
          ) : (
            <ul className="home-entries">
              {checkIns.map((checkIn) => (
                <li key={checkIn.id}>
                  <span>{checkIn.summary}</span>
                  <span className="muted">{dayLabel(checkIn.at)}</span>
                </li>
              ))}
            </ul>
          )}
          <p>
            <Link to="/patterns">Patterns</Link>
          </p>
        </Knot>
        <Knot title="The session">
          {nextSession ? (
            <Card>
              <div className="home-next">
                <div>
                  <p className="home-next-title">{nextSession.title}</p>
                  <p className="muted">{dayLabel(nextSession.scheduledAt ?? nextSession.at)}</p>
                </div>
              </div>
            </Card>
          ) : ready ? (
            <p>No session is planned.</p>
          ) : null}
          <p>
            <Link to="/therapy">Therapy session</Link>
          </p>
        </Knot>
        <Knot title="After">
          <p className="muted">
            At a break, see which planned topics haven't come up yet. Afterwards, keep what you didn't get to and what
            your therapist suggested trying.
          </p>
        </Knot>
      </ol>
    </>
  );
}
