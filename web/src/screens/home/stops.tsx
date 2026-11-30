import type { ReactNode } from "react";

export type StopTone = "night" | "blush" | "butter" | "white";
export type StopAlign = "left" | "right";

/*
  Device 3: Each stop on the thread alternates left/right composition, pairing two
  mixed-case huge words (~130px desktop, ~56px phone) with a ~120px hand-drawn object
  between them, one tilted sticker caption bubble overlapping the lower edge of the
  words, a knot anchor, and the user's real records from the store.
*/
export function StoryStop({
  id,
  tone,
  align,
  wordBefore,
  drawing,
  wordAfter,
  bubble,
  inView,
  bandRef,
  knotRef,
  children,
}: {
  id: string;
  tone: StopTone;
  align: StopAlign;
  wordBefore: string;
  drawing: ReactNode;
  wordAfter: string;
  bubble: string;
  inView: boolean;
  bandRef: (el: HTMLElement | null) => void;
  knotRef: (el: HTMLSpanElement | null) => void;
  children: ReactNode;
}) {
  return (
    <li
      id={id}
      ref={bandRef}
      className={`home-band home-band-${tone} home-stop home-stop-${align}`}
      data-inview={inView ? "true" : "false"}
    >
      <div className="home-band-bg" aria-hidden="true" />
      <span ref={knotRef} className="home-stop-knot" data-tied="false" aria-hidden="true">
        <svg viewBox="0 0 48 48" focusable="false">
          <path className="home-knot-loop" d="M24 7c10 0 17 7 17 17s-7 17-17 17S7 34 7 24c0-7 4-12 9-15" />
          <path className="home-knot-tail" d="M16 9 9 3" />
          <circle className="home-knot-core" cx="24" cy="24" r="10" />
        </svg>
      </span>
      <div className="home-band-inner home-stop-inner">
        <header className="home-stop-head">
          <h2 className="home-stop-title">
            <span className="home-stop-word">{wordBefore}</span>{" "}
            <span className="home-stop-object" aria-hidden="true">
              {drawing}
            </span>{" "}
            <span className="home-stop-word">{wordAfter}</span>
          </h2>
          <p className="home-stop-bubble">{bubble}</p>
        </header>
        <div className="home-stop-body">{children}</div>
      </div>
    </li>
  );
}
