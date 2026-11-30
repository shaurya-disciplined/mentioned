import type { ReactNode } from "react";
import { useSection } from "../app/section";
import { Card } from "./card";
import { Notice } from "./notice";
import { NextChapter } from "./story";
import { ThreadPosition } from "./thread";

export const NOT_BUILT = "This screen isn't built yet.";

type Opener = {
  at?: number;
  /* The chapter's line in the story, set large under the place name. */
  story?: string;
  lede?: string;
  /* The page turn at the bottom: where the story goes next. */
  next?: { to: string; chapter: string; line: string };
};

/* Every screen opens the same way: where it sits in the story, its name, its line, and one plain sentence. */
const OPENERS: Record<string, Opener> = {
  Tell: {
    at: 0,
    story: "Say it the moment it happens.",
    lede: "Say what's going on, in English, Hindi or Hinglish. It asks a few follow-up questions, then saves a dated entry.",
    next: { to: "/memory", chapter: "It keeps your words", line: "Everything you have said, the way you said it." },
  },
  Memory: {
    at: 1,
    story: "Your words, kept the way you said them.",
    lede: "Everything you have mentioned, newest first. Open, edit or delete any of it.",
    next: { to: "/visit", chapter: "In the chair", line: "Walk in with a one-page brief." },
  },
  Medicines: {
    at: 1,
    story: "What you take, and what shouldn't mix.",
    lede: "What you take, matched to its generic name. Clashes come from interaction data, not from the AI.",
    next: { to: "/visit", chapter: "In the chair", line: "Walk in with a one-page brief." },
  },
  Visit: {
    at: 2,
    story: "Walk in with everything. Leave with nothing unsaid.",
    lede: "Prepare a one-page brief, record the visit once your doctor agrees, and see what went unmentioned before you leave.",
  },
  Upload: {
    at: 3,
    story: "Recorded it on your phone? Bring it here.",
    lede: "Recorded a visit on your phone already? Add the file here to get the same report of what went unmentioned.",
  },
  "Mind check-in": {
    at: 0,
    story: "Say how the week has really been.",
    next: { to: "/patterns", chapter: "What keeps coming back", line: "The themes across your check-ins." },
  },
  Patterns: {
    at: 1,
    story: "The things that keep coming back.",
    next: { to: "/therapy", chapter: "In the room", line: "Bring what you meant to say." },
  },
  "Therapy session": { at: 2, story: "Bring what you meant to say." },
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
        {opener?.story ? <p className="screen-story">{opener.story}</p> : null}
        {opener?.lede ? <p className="screen-lede">{opener.lede}</p> : null}
      </header>
      {children}
      {opener?.next ? <NextChapter {...opener.next} /> : null}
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
