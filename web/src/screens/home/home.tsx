import { Link } from "react-router";
import type { MindCheckInRecord, TherapySessionRecord, VisitRecord } from "@mentioned/core/store";
import { useSection } from "../../app/section";
import { Card } from "../../ui/card";
import { Screen } from "../../ui/screen";
import { useScreenServices } from "../services";
import { SampleNotice } from "../sample-notice";
import { useStoreQuery } from "../../store";
import { dayLabel, soonestFuture } from "../body/format";

const RECENT = 5;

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
    <Screen title="Home">
      <div className="stack">
        {loading && !data ? <p role="status">Loading your records.</p> : null}
        {error ? <p role="alert">{error.message}</p> : null}
        {data ? <SampleNotice lifecycle={data.meta?.lifecycle} /> : null}
        {section === "body" ? (
          <BodyHome entries={recentEntries} nextVisit={nextVisit} ready={Boolean(data)} />
        ) : (
          <MindHome checkIns={recentCheckIns} nextSession={nextSession} ready={Boolean(data)} />
        )}
      </div>
    </Screen>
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
      <Link className="button button-primary mic-link" to="/tell">
        Just mention it
      </Link>
      <section className="stack">
        <h2>Recent entries</h2>
        {entries.length === 0 && ready ? (
          <p>Nothing here yet. When you mention something, it will show up here.</p>
        ) : (
          <ul className="list">
            {entries.map((entry) => (
              <li key={entry.id}>
                <Card>
                  <Link to={`/memory?focus=${entry.id}`}>{entry.title}</Link>
                  <p className="muted">{dayLabel(entry.at)}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="stack">
        <h2>Next visit</h2>
        {nextVisit ? (
          <Card>
            <p>{nextVisit.title}</p>
            <p className="muted">{dayLabel(nextVisit.scheduledAt ?? nextVisit.at)}</p>
            {nextVisit.doctorOrClinicAsSaid ? <p>{nextVisit.doctorOrClinicAsSaid}</p> : null}
            <Link to="/visit">Open visit</Link>
          </Card>
        ) : ready ? (
          <p>No visit is planned.</p>
        ) : null}
      </section>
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
      <section className="stack">
        <h2>Recent check-ins</h2>
        {checkIns.length === 0 && ready ? (
          <p>No check-ins yet.</p>
        ) : (
          <ul className="list">
            {checkIns.map((checkIn) => (
              <li key={checkIn.id}>
                <Card>
                  <p>{checkIn.summary}</p>
                  <p className="muted">{dayLabel(checkIn.at)}</p>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="stack">
        <h2>Next session</h2>
        {nextSession ? (
          <Card>
            <p>{nextSession.title}</p>
            <p className="muted">{dayLabel(nextSession.scheduledAt ?? nextSession.at)}</p>
          </Card>
        ) : ready ? (
          <p>No session is planned.</p>
        ) : null}
      </section>
      <nav aria-label="Mind">
        <ul className="list">
          <li>
            <Link to="/mind">Mind check-in</Link>
          </li>
          <li>
            <Link to="/patterns">Patterns</Link>
          </li>
          <li>
            <Link to="/therapy">Therapy session</Link>
          </li>
        </ul>
      </nav>
    </>
  );
}
