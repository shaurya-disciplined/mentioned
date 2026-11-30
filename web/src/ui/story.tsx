import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";

/*
  The story kit. One thread runs down the home page; it draws as you scroll and ties a knot at every chapter.
  Everything here is SVG and CSS, driven by one passive scroll listener. No canvas, no WebGL, no library.
*/

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/* A hand-drawn wave the exact height of the story, so the stroke never stretches. */
function wavePath(height: number): string {
  const step = 180;
  let d = "M20 0";
  for (let y = 0, flip = 1; y < height; y += step, flip = -flip) {
    const end = Math.min(height, y + step);
    const mid = (y + end) / 2;
    d += `Q${20 + flip * 14} ${mid.toFixed(1)} 20 ${end.toFixed(1)}`;
  }
  return d;
}

export function StoryThread({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLOListElement>(null);
  const [height, setHeight] = useState(1000);

  useEffect(() => {
    const story = ref.current;
    if (!story || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(() => setHeight(Math.max(1, Math.round(story.offsetHeight))));
    observer.observe(story);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const story = ref.current;
    if (!story) return;
    const knots = Array.from(story.querySelectorAll<HTMLElement>(".chapter-knot"));
    if (prefersReducedMotion() || typeof window.requestAnimationFrame !== "function") {
      story.style.setProperty("--p", "1");
      for (const knot of knots) knot.dataset.tied = "true";
      return;
    }
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = story.getBoundingClientRect();
      const line = window.innerHeight * 0.62;
      const progress = Math.min(1, Math.max(0, (line - rect.top) / Math.max(1, rect.height)));
      story.style.setProperty("--p", progress.toFixed(4));
      for (const knot of knots) {
        const at = knot.getBoundingClientRect().top + knot.offsetHeight / 2;
        const tied = at <= line;
        if ((knot.dataset.tied === "true") !== tied) knot.dataset.tied = tied ? "true" : "false";
      }
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <ol className="story" ref={ref} aria-label={label}>
      <svg
        className="story-line"
        viewBox={`0 0 40 ${height}`}
        style={{ height: `${height}px` }}
        aria-hidden="true"
        focusable="false"
      >
        <path className="story-line-track" d={wavePath(height)} />
        <path className="story-line-ink" pathLength={1} d={wavePath(height)} />
      </svg>
      {children}
    </ol>
  );
}

/* A knot: loose loop until the thread reaches it, then it pulls tight. */
function Knot() {
  return (
    <span className="chapter-knot" data-tied="false" aria-hidden="true">
      <svg viewBox="0 0 44 44" focusable="false">
        <path className="knot-loop" d="M22 6c9 0 16 7 16 16s-7 16-16 16S6 31 6 22c0-6 3-11 8-14" />
        <path className="knot-tail" d="M14 8 8 2" />
        <circle className="knot-core" cx="22" cy="22" r="9" />
      </svg>
    </span>
  );
}

export function Chapter({
  n,
  title,
  tone,
  lede,
  children,
}: {
  n: number;
  title: ReactNode;
  tone: "night" | "haldi" | "paper" | "sindoor";
  lede?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className={`chapter chapter-${tone}`}>
      <Knot />
      <div className="chapter-band">
        <p className="chapter-n" aria-hidden="true">
          {String(n).padStart(2, "0")}
        </p>
        <h2 className="chapter-title">{title}</h2>
        {lede ? <p className="chapter-lede">{lede}</p> : null}
        <div className="chapter-body">{children}</div>
      </div>
    </li>
  );
}

/* 24-hour dial: when the things you mention actually happen. Clinic hours are the pale arc. */
export function MentionDial({ times }: { times: readonly string[] }) {
  const hours = times
    .map((at) => new Date(at))
    .filter((date) => !Number.isNaN(date.getTime()))
    .map((date) => date.getHours() + date.getMinutes() / 60);
  const outside = hours.filter((hour) => hour < 9 || hour >= 18).length;
  const point = (hour: number, radius: number) => {
    const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
    return { x: 100 + Math.cos(angle) * radius, y: 100 + Math.sin(angle) * radius };
  };
  const arc = (from: number, to: number, radius: number) => {
    const a = point(from, radius);
    const b = point(to, radius);
    const large = to - from > 12 ? 1 : 0;
    return `M${a.x.toFixed(2)} ${a.y.toFixed(2)}A${radius} ${radius} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
  };
  return (
    <figure className="dial">
      <svg viewBox="0 0 200 200" role="img" aria-label={`${hours.length} mentions placed on a 24-hour clock`}>
        <circle className="dial-face" cx="100" cy="100" r="84" />
        <path className="dial-clinic" d={arc(9, 18, 84)} />
        {Array.from({ length: 24 }, (_, hour) => {
          const outer = point(hour, 84);
          const inner = point(hour, hour % 6 === 0 ? 72 : 78);
          return (
            <line
              key={hour}
              className={hour % 6 === 0 ? "dial-tick dial-tick-major" : "dial-tick"}
              x1={outer.x}
              y1={outer.y}
              x2={inner.x}
              y2={inner.y}
            />
          );
        })}
        {[0, 6, 12, 18].map((hour) => {
          const at = point(hour, 58);
          return (
            <text key={hour} className="dial-hour" x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central">
              {hour === 0 ? "12a" : hour === 12 ? "12p" : hour === 6 ? "6a" : "6p"}
            </text>
          );
        })}
        {hours.map((hour, index) => {
          const at = point(hour, 84);
          return (
            <g key={`${hour}-${index}`} className="dial-mention" style={{ animationDelay: `${300 + index * 120}ms` }}>
              <line className="dial-spoke" x1="100" y1="100" x2={at.x} y2={at.y} />
              <circle className="dial-dot" cx={at.x} cy={at.y} r="6" />
            </g>
          );
        })}
        <circle className="dial-hub" cx="100" cy="100" r="5" />
      </svg>
      <figcaption>
        {hours.length === 0 ? (
          "Nothing mentioned yet. Each mention lands on this clock at the hour you said it."
        ) : (
          <>
            <strong>
              {outside} of {hours.length}
            </strong>{" "}
            of your mentions came outside clinic hours (9 AM to 6 PM, the pale arc).
          </>
        )}
      </figcaption>
    </figure>
  );
}

/* The clinic token board: how many days until you are in the chair. */
export function VisitToken({
  days,
  title,
  where,
  counts,
  action,
}: {
  days: number;
  title: string;
  where?: string;
  counts: { label: string; value: number }[];
  action?: ReactNode;
}) {
  const shown = String(Math.max(0, days)).padStart(2, "0");
  return (
    <div className="token">
      <div className="token-board" role="img" aria-label={days <= 0 ? "Today" : `${days} days to go`}>
        <span className="token-word" aria-hidden="true">
          {days <= 0 ? "Today" : days === 1 ? "Day to go" : "Days to go"}
        </span>
        <span className="token-digits" aria-hidden="true">
          {shown.split("").map((digit, index) => (
            <span key={index} className="token-digit" style={{ animationDelay: `${index * 140}ms` }}>
              {digit}
            </span>
          ))}
        </span>
      </div>
      <div className="token-slip">
        <p className="token-title">{title}</p>
        {where ? <p className="token-where">{where}</p> : null}
        {counts.length ? (
          <ul className="token-counts">
            {counts.map((count) => (
              <li key={count.label}>
                <span className="token-count">{count.value}</span> {count.label}
              </li>
            ))}
          </ul>
        ) : null}
        {action ? <div className="token-action">{action}</div> : null}
      </div>
    </div>
  );
}

/* Loose ends: every brief item is a knot on one line. Said ones are tied; the rest hang loose. */
export function LooseEnds({ items }: { items: { id: string; text: string; tied: boolean }[] }) {
  const width = 640;
  const step = items.length > 1 ? (width - 48) / (items.length - 1) : 0;
  return (
    <figure className="loose">
      <svg
        viewBox={`0 0 ${width} 120`}
        role="img"
        aria-label={`${items.filter((item) => item.tied).length} tied, ${items.filter((item) => !item.tied).length} still loose`}
      >
        <path className="loose-line" d={`M0 50C${width * 0.25} 30 ${width * 0.75} 70 ${width} 50`} pathLength={1} />
        {items.map((item, index) => {
          const x = items.length > 1 ? 24 + index * step : width / 2;
          const y = 50 + Math.sin((x / width) * Math.PI * 2) * -10;
          return item.tied ? (
            <g key={item.id} className="loose-knot is-tied" style={{ animationDelay: `${400 + index * 90}ms` }}>
              <circle cx={x} cy={y} r="9" />
            </g>
          ) : (
            <g key={item.id} className="loose-knot is-loose" style={{ animationDelay: `${400 + index * 90}ms` }}>
              <path d={`M${x} ${y}c-6 14 8 22 2 38`} />
              <circle cx={x} cy={y} r="5" />
            </g>
          );
        })}
      </svg>
      <ul className="loose-list">
        {items.slice(0, 6).map((item) => (
          <li key={item.id} className={item.tied ? "is-tied" : "is-loose"}>
            <span className="loose-mark" aria-hidden="true" />
            <span>{item.text}</span>
            <span className="visually-hidden">{item.tied ? " (said)" : " (not said yet)"}</span>
          </li>
        ))}
      </ul>
      {items.length > 6 ? <p className="loose-more">and {items.length - 6} more on the brief.</p> : null}
    </figure>
  );
}

/* The page turn at the end of a screen: the next chapter of the same story. */
export function NextChapter({ to, chapter, line }: { to: string; chapter: string; line: string }) {
  return (
    <Link className="next-chapter" to={to} viewTransition aria-label={`Next chapter: ${chapter}`}>
      <span className="next-chapter-kicker" aria-hidden="true">
        Next chapter
      </span>
      <span className="next-chapter-title" aria-hidden="true">
        {chapter}
      </span>
      <span className="next-chapter-line" aria-hidden="true">
        {line}
      </span>
      <svg className="next-chapter-arrow" viewBox="0 0 48 24" aria-hidden="true" focusable="false">
        <path d="M2 12c8-6 14 6 22 0s14-6 20 0M36 4l8 8-8 8" />
      </svg>
    </Link>
  );
}
