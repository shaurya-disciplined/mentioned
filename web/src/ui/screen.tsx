import type { ReactNode } from "react";
import { useSection } from "../app/section";
import { Card } from "./card";
import { Notice } from "./notice";
import { ThreadPosition } from "./thread";

export const NOT_BUILT = "This screen isn't built yet.";

/* Every screen opens the same way: where it sits on the thread, a title, and one plain sentence of what to do. */
const OPENERS: Record<string, { at?: number; lede?: string }> = {
  Tell: {
    at: 0,
    lede: "Say what's going on, in English, Hindi or Hinglish. It asks a few follow-up questions, then saves a dated entry.",
  },
  Memory: { at: 1, lede: "Everything you have mentioned, newest first. Open, edit or delete any of it." },
  Medicines: {
    at: 1,
    lede: "What you take, matched to its generic name. Clashes come from interaction data, not from the AI.",
  },
  Visit: {
    at: 2,
    lede: "Prepare a one-page brief, record the visit once your doctor agrees, and see what went unmentioned before you leave.",
  },
  Upload: {
    at: 3,
    lede: "Recorded a visit on your phone already? Add the file here to get the same report of what went unmentioned.",
  },
  "Mind check-in": { at: 0 },
  Patterns: { at: 1 },
  "Therapy session": { at: 2 },
  Settings: { lede: "Choose your language and voice, check the AI, and manage your data." },
};

/* `at` moves the lit knot when a screen walks through more than one step (the visit, then its report). */
export function Screen({ title, at, children }: { title: string; at?: number; children: ReactNode }) {
  const section = useSection();
  const base = OPENERS[title];
  const opener = base && at !== undefined ? { ...base, at } : base;
  return (
    <section className="screen">
      <header className="screen-open">
        {opener?.at !== undefined ? <ThreadPosition section={section} at={opener.at} /> : null}
        <h1>{title}</h1>
        {opener?.lede ? <p className="screen-lede">{opener.lede}</p> : null}
      </header>
      {children}
    </section>
  );
}

export function UnbuiltScreen({ title }: { title: string }) {
  return (
    <Screen title={title}>
      <Card>
        <Notice>{NOT_BUILT}</Notice>
      </Card>
    </Screen>
  );
}
