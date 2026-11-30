import type { ReactNode, RefObject } from "react";
import { MomIllustration } from "../../ui/mom";

export type HeroStickerPlace = "after-line" | "before-line" | "phone-space";

export type HeroLine = {
  text: string;
  align: "left" | "right";
  accentWord?: string;
  sticker?: {
    text: string;
    place: HeroStickerPlace;
    tilt: -5 | -4 | -3 | 3 | 4;
    showOnPhone?: boolean;
  };
};

/*
  Device 1: Enormous staggered full-width headline (about 190-230px at 1440,
  76-84px at 390), small tilted ink pills in open pockets/edges without covering
  words (max one on phones), and large Mom standing in front overlapping the lower-right.
*/
export function Hero({
  question,
  lines,
  bubble,
  promise,
  action,
  sample,
  inView,
  bandRef,
  momHandRef,
}: {
  question: string;
  lines: readonly HeroLine[];
  bubble: string;
  promise: string;
  action: ReactNode;
  sample: ReactNode;
  inView: boolean;
  bandRef: (el: HTMLElement | null) => void;
  momHandRef: RefObject<HTMLSpanElement | null>;
}) {
  return (
    <section
      className="home-band home-band-paper home-opener"
      ref={bandRef}
      data-inview={inView ? "true" : "false"}
    >
      <div className="home-band-bg" aria-hidden="true" />
      <div className="home-band-inner home-opener-stage">
        {sample}
        <p className="home-opener-question">
          <span className="visually-hidden">{question}</span>
          <span className="home-opener-lines" aria-hidden="true">
            {lines.map((line, lineIndex) => {
              const words = line.text.split(" ");
              return (
                <span key={`${line.text}-${lineIndex}`} className={`home-opener-line home-opener-line-${line.align}`}>
                  <span className="home-opener-line-words">
                    {words.map((word, wordIndex) => (
                      <span key={`${word}-${wordIndex}`}>
                        <span
                          className={word === line.accentWord ? "home-opener-word home-opener-accent" : "home-opener-word"}
                          style={{ animationDelay: `${80 + (lineIndex * 2 + wordIndex) * 75}ms` }}
                        >
                          {word}
                        </span>
                        {wordIndex < words.length - 1 ? " " : null}
                      </span>
                    ))}
                    {line.sticker ? (
                      <span
                        className={`home-ink-pill home-ink-pill-${line.sticker.place}${line.sticker.showOnPhone ? " is-phone-pill" : ""}`}
                        data-tilt={line.sticker.tilt}
                      >
                        {line.sticker.text}
                      </span>
                    ) : null}
                  </span>
                </span>
              );
            })}
          </span>
        </p>

        <div className="home-opener-foot">
          <p className="home-opener-promise">{promise}</p>
          <div className="home-opener-action">{action}</div>
        </div>

        <div className="home-opener-mom">
          <p className="home-opener-bubble" aria-hidden="true">
            {bubble}
          </p>
          <div className="home-mom-stage">
            <MomIllustration className="home-opener-mom-svg" />
            <span ref={momHandRef} className="home-mom-hand-anchor" aria-hidden="true" />
          </div>
        </div>
      </div>
    </section>
  );
}
