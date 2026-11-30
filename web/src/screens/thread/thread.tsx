import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import type { ConversationTurn } from "@mentioned/core/store";
import { useStoreQuery } from "../../store";
import { useScreenServices } from "../services";
import { dayLabel } from "../body/format";
import { Card } from "../../ui/card";
import { MomAvatar } from "../../ui/mom";

type Thread = {
  title: string;
  at: string;
  turns: ConversationTurn[];
  facts: [string, string | undefined][];
};

const KINDS = ["body", "report", "allergy", "mind"] as const;
type Kind = (typeof KINDS)[number];

/* One past conversation: the messages exactly as they were, then what was kept from them. */
export function ThreadScreen() {
  const [params] = useSearchParams();
  const kind: Kind = KINDS.find((item) => item === params.get("kind")) ?? "body";
  const id = params.get("id") ?? "";
  const { store } = useScreenServices();
  const query = useStoreQuery(
    `thread-${kind}-${id}`,
    async (current): Promise<Thread | null> => {
      if (kind === "mind") {
        const item = (await current.listMindCheckIns()).find((row) => row.id === id);
        if (!item) return null;
        return {
          title: item.summary,
          at: item.at,
          turns: item.conversation ?? [],
          facts: [
            ["Mood", item.mood],
            ["Sleep", item.sleep],
            ["Energy", item.energy],
            ["Stress", item.stress],
            ["Themes", item.themes.join(", ")],
            ["What happened", item.whatHappened],
          ],
        };
      }
      if (kind === "report") {
        const item = (await current.listReports()).find((row) => row.id === id);
        if (!item) return null;
        return { title: item.title, at: item.at, turns: item.conversation ?? [], facts: [["Notes", item.notes]] };
      }
      if (kind === "allergy") {
        const item = (await current.listAllergies()).find((row) => row.id === id);
        if (!item) return null;
        return {
          title: item.substance,
          at: item.at,
          turns: item.conversation ?? [],
          facts: [
            ["Reaction", item.reactionAsSaid],
            ["Notes", item.notes],
          ],
        };
      }
      const item = (await current.listEntries()).find((row) => row.id === id);
      if (!item) return null;
      return {
        title: item.title,
        at: item.at,
        turns: item.conversation ?? [],
        facts: [
          ["Since when", item.onsetAsSaid],
          ["How bad", item.severityAsSaid],
          ["Better or worse", item.betterWorseAsSaid],
          ["Notes", item.notes],
        ],
      };
    },
    store,
  );
  const thread = query.data;
  const facts = (thread?.facts ?? []).filter(([, value]) => value?.trim());

  let body: ReactNode;
  if (query.error) body = <p role="alert">{query.error.message}</p>;
  else if (thread === undefined) body = <p className="working" role="status">Opening the thread.</p>;
  else if (thread === null) body = <p className="chat-note">This thread isn&apos;t here any more.</p>;
  else
    body = (
      <>
        {thread.turns.length > 0 ? (
          <ol className="chat-turns">
            {thread.turns.map((turn, index) => (
              <li key={`${index}-${turn.role}`} className={turn.role === "user" ? "turn turn-you" : "turn turn-asked"}>
                {turn.role === "user" ? null : <MomAvatar />}
                <div className="turn-body">
                  <p className="visually-hidden">{turn.role === "user" ? "You" : "Question"}</p>
                  <p>{turn.text}</p>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        <Card>
          <p className="thread-title-line">{thread.title}</p>
          <p className="muted">
            {dayLabel(thread.at)}
            {thread.turns.length > 0 ? "" : " · Summary only, the messages were not kept"}
          </p>
          {facts.length > 0 ? (
            <dl className="thread-facts">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </Card>
      </>
    );

  return (
    <section className="screen chat chat-thread">
      <h1 className="visually-hidden">Thread</h1>
      <div className="chat-log">{body}</div>
      {thread ? (
        <div className="chat-foot">
          <Link className="button button-primary" to={kind === "mind" ? "/therapy" : "/visit"} viewTransition>
            {kind === "mind" ? "Take it to therapy" : "Take it to my next visit"}
          </Link>
          <Link
            className="button"
            to={`${kind === "mind" ? "/patterns" : "/memory"}?focus=${encodeURIComponent(id)}`}
            viewTransition
          >
            Edit or delete
          </Link>
        </div>
      ) : null}
    </section>
  );
}
