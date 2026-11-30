import type { Section } from "../screens/types";

/* The signature device: one thread with four knots, the story of every visit. */

export const KNOTS: Record<Section, readonly string[]> = {
  body: ["It happens", "It keeps your words", "In the chair", "Before you leave"],
  mind: ["Between sessions", "What keeps coming back", "In the room", "After"],
};

/* The brand mark: a spoken line that settles into a knot. */
export function ThreadMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 24" width="40" height="24" aria-hidden="true" focusable="false">
      <path
        d="M2 14c3.5 0 3.5-8 7-8s3.5 12 7 12 3.5-9 7-9 3 4 6 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="34" cy="13" r="4.2" className="thread-mark-knot" />
    </svg>
  );
}

/* The small thread every screen opens with: where this screen sits in the story. */
export function ThreadPosition({ section, at }: { section: Section; at: number }) {
  const knots = KNOTS[section];
  return (
    <div className="thread-position" aria-hidden="true">
      {knots.map((knot, index) => (
        <span
          key={knot}
          className={index === at ? "thread-step is-here" : index < at ? "thread-step is-past" : "thread-step"}
        >
          <span className="thread-knot" />
          <span className="thread-step-label">{knot}</span>
        </span>
      ))}
    </div>
  );
}
