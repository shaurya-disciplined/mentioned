import type { ReactNode } from "react";
import { Card } from "./card";
import { Notice } from "./notice";

export const NOT_BUILT = "This screen isn't built yet.";

type Opener = {
  /* One short line under the place name. Nothing else: the screen itself explains the rest. */
  story?: string;
};

/* Every screen opens the same way: a big name, one short line in the thread colour. */
const OPENERS: Record<string, Opener> = {
  Tell: { story: "Say it the moment it happens." },
  Memory: { story: "Your words, as you said them." },
  Medicines: { story: "What you take. What shouldn't mix." },
  Visit: { story: "Walk in with everything." },
  Upload: { story: "Recorded it on your phone? Bring it here." },
  "Mind check-in": { story: "How has the week really been?" },
  Patterns: { story: "What keeps coming back." },
  "Therapy session": { story: "Bring what you meant to say." },
  Settings: { story: "Language, voice and your data." },
};

/* `at` is kept for callers that walk through steps; the opener no longer draws a step tracker. */
export function Screen({ title, children }: { title: string; at?: number; children: ReactNode }) {
  const opener = OPENERS[title];
  return (
    <section className="screen">
      <header className="screen-open">
        <h1>{title}</h1>
        {opener?.story ? <p className="screen-story">{opener.story}</p> : null}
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
