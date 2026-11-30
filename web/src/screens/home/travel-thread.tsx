import { useCallback, useEffect, useRef, useState } from "react";

export type Point = { x: number; y: number };

export type ThreadGeometry = {
  width: number;
  height: number;
  mom: Point;
  k1: Point;
  k2: Point;
  k3: Point;
  k4: Point;
  end: Point;
  heroBottom: number;
  band1Bottom: number;
  ribbonTop: number;
  ribbonBottom: number;
  band3Bottom: number;
};

const DEFAULT_GEOMETRY: ThreadGeometry = {
  width: 1180,
  height: 2900,
  mom: { x: 1090, y: 520 },
  k1: { x: 60, y: 920 },
  k2: { x: 1120, y: 1460 },
  k3: { x: 60, y: 2120 },
  k4: { x: 1120, y: 2540 },
  end: { x: 990, y: 2820 },
  heroBottom: 820,
  band1Bottom: 1320,
  ribbonTop: 1740,
  ribbonBottom: 1960,
  band3Bottom: 2420,
};

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fmt(n: number): string {
  return n.toFixed(1);
}

function measurePoint(
  el: HTMLElement | null,
  jr: DOMRect,
  fallback: Point,
  padX = 20,
): Point {
  if (!el) return fallback;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return fallback;
  return {
    x: clamp(r.left - jr.left + r.width / 2, padX, Math.max(padX, jr.width - padX)),
    y: r.top - jr.top + r.height / 2,
  };
}

function measureTop(el: HTMLElement | null, jr: DOMRect, fallback: number): number {
  if (!el) return fallback;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return fallback;
  return r.top - jr.top;
}

function measureBottom(el: HTMLElement | null, jr: DOMRect, fallback: number): number {
  if (!el) return fallback;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return fallback;
  return r.bottom - jr.top;
}

/*
  One calm curve through the page, no loops and no knots in the line.
  It runs down the side of each stop, behind the records, and crosses the page only in the gap above the next stop,
  so it never cuts through a headline. A Catmull-Rom spline through those waypoints, turned into cubic Beziers,
  keeps every join smooth.
*/
function splineThrough(points: readonly Point[]): string {
  const first = points[0];
  if (!first) return "";
  const parts = [`M ${fmt(first.x)} ${fmt(first.y)}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    parts.push(`C ${fmt(c1.x)} ${fmt(c1.y)}, ${fmt(c2.x)} ${fmt(c2.y)}, ${fmt(p2.x)} ${fmt(p2.y)}`);
  }
  return parts.join(" ");
}

function buildThreadPath(g: ThreadGeometry): string {
  const W = Math.max(300, g.width);
  const { mom, k1, k2, k3, k4, end } = g;
  const gap = W >= 680 ? 90 : 52;
  const side = (k: Point): number => (k.x < W / 2 ? Math.min(k.x, W * 0.06) : Math.max(k.x, W * 0.94));
  const knots = [k1, k2, k3, k4];
  const points: Point[] = [mom];
  let from: Point = mom;
  for (const k of knots) {
    const x = side(k);
    const crossY = Math.max(from.y + gap, k.y - gap);
    /* Leave the current side, cross the page in the gap above the stop, and arrive at its knot. */
    points.push({ x: from === mom ? from.x : side(from), y: Math.max(from.y + gap * 0.8, (from.y + crossY) / 2) });
    points.push({ x: W / 2 + (x - W / 2) * 0.55, y: crossY });
    points.push({ x, y: k.y });
    from = k;
  }
  points.push({ x: side(k4), y: Math.max(k4.y + gap, (k4.y + end.y) / 2) });
  points.push(end);
  return splineThrough(points);
}

function geometryDiffers(a: ThreadGeometry, b: ThreadGeometry): boolean {
  const eps = 2;
  return (
    Math.abs(a.width - b.width) > eps ||
    Math.abs(a.height - b.height) > eps ||
    Math.abs(a.mom.y - b.mom.y) > eps ||
    Math.abs(a.k1.y - b.k1.y) > eps ||
    Math.abs(a.k2.y - b.k2.y) > eps ||
    Math.abs(a.k3.y - b.k3.y) > eps ||
    Math.abs(a.k4.y - b.k4.y) > eps ||
    Math.abs(a.end.y - b.end.y) > eps ||
    Math.abs(a.ribbonTop - b.ribbonTop) > eps ||
    Math.abs(a.ribbonBottom - b.ribbonBottom) > eps
  );
}

/*
  Hooks up the single passive scroll listener + rAF choreography for the entire Home journey:
  - Updates `--home-vw` to documentElement.clientWidth for exact full-bleed ribbon without horizontal scroll.
  - Measures anchor coordinates (with deterministic jsdom fallback; no ResizeObserver/IntersectionObserver).
  - Drives `--thread-p` so the thick thread draws itself smoothly over its pale guide.
  - Ties each knot when the scroll line reaches it.
  - Marks bands in-view / off-screen so off-screen CSS animations pause.
*/
export function useJourneyMotion(depsKey: string) {
  const journeyRef = useRef<HTMLDivElement>(null);
  const momHandRef = useRef<HTMLSpanElement>(null);
  const endRef = useRef<HTMLSpanElement>(null);
  const knotRefs = useRef<(HTMLSpanElement | null)[]>([null, null, null, null]);
  const bandRefs = useRef<Record<string, HTMLElement | null>>({});

  const [geometry, setGeometry] = useState<ThreadGeometry>(DEFAULT_GEOMETRY);
  const geometryRef = useRef<ThreadGeometry>(DEFAULT_GEOMETRY);
  const [reduced] = useState<boolean>(() => prefersReducedMotion());

  const setBandRef = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      bandRefs.current[key] = el;
    },
    [],
  );

  const setKnotRef = useCallback(
    (index: number) => (el: HTMLSpanElement | null) => {
      knotRefs.current[index] = el;
    },
    [],
  );

  useEffect(() => {
    const journey = journeyRef.current;
    if (!journey) return;

    const syncViewportVar = () => {
      const home = journey.closest<HTMLElement>(".screen.home");
      if (!home) return;
      const cw = Math.floor(document.documentElement.clientWidth);
      if (cw > 0) home.style.setProperty("--home-vw", `${cw}px`);
    };

    const measure = (): ThreadGeometry => {
      const jr = journey.getBoundingClientRect();
      if (jr.width <= 0 || jr.height <= 0) return DEFAULT_GEOMETRY;
      return {
        width: jr.width,
        height: jr.height,
        mom: measurePoint(momHandRef.current, jr, DEFAULT_GEOMETRY.mom, 18),
        k1: measurePoint(knotRefs.current[0] ?? null, jr, DEFAULT_GEOMETRY.k1, 20),
        k2: measurePoint(knotRefs.current[1] ?? null, jr, DEFAULT_GEOMETRY.k2, 20),
        k3: measurePoint(knotRefs.current[2] ?? null, jr, DEFAULT_GEOMETRY.k3, 20),
        k4: measurePoint(knotRefs.current[3] ?? null, jr, DEFAULT_GEOMETRY.k4, 20),
        end: measurePoint(endRef.current, jr, DEFAULT_GEOMETRY.end, 20),
        heroBottom: measureBottom(bandRefs.current.hero ?? null, jr, DEFAULT_GEOMETRY.heroBottom),
        band1Bottom: measureBottom(bandRefs.current.stop1 ?? null, jr, DEFAULT_GEOMETRY.band1Bottom),
        ribbonTop: measureTop(bandRefs.current.ribbon ?? null, jr, DEFAULT_GEOMETRY.ribbonTop),
        ribbonBottom: measureBottom(bandRefs.current.ribbon ?? null, jr, DEFAULT_GEOMETRY.ribbonBottom),
        band3Bottom: measureBottom(bandRefs.current.stop3 ?? null, jr, DEFAULT_GEOMETRY.band3Bottom),
      };
    };

    const applyStaticDom = () => {
      syncViewportVar();
      journey.style.setProperty("--thread-p", "1");
      for (const knot of knotRefs.current) {
        if (knot && knot.dataset.tied !== "true") knot.dataset.tied = "true";
      }
      for (const band of Object.values(bandRefs.current)) {
        if (band && band.dataset.inview !== "true") band.dataset.inview = "true";
      }
    };

    const update = () => {
      syncViewportVar();
      const next = measure();
      if (geometryDiffers(geometryRef.current, next)) {
        geometryRef.current = next;
        setGeometry(next);
      }

      if (reduced) {
        applyStaticDom();
        return;
      }

      const jr = journey.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const leadLine = vh * 0.66;

      if (jr.height > 0) {
        const startY = jr.top + next.mom.y;
        const endY = jr.top + next.end.y;
        const raw = (leadLine - startY) / Math.max(1, endY - startY);
        const progress = clamp(raw, 0.08, 1);
        journey.style.setProperty("--thread-p", progress.toFixed(4));
      } else {
        journey.style.setProperty("--thread-p", "1");
      }

      for (const knot of knotRefs.current) {
        if (!knot) continue;
        const kr = knot.getBoundingClientRect();
        const at = kr.top + kr.height / 2;
        const tied = kr.height > 0 ? at <= leadLine : true;
        const nextVal = tied ? "true" : "false";
        if (knot.dataset.tied !== nextVal) knot.dataset.tied = nextVal;
      }

      for (const band of Object.values(bandRefs.current)) {
        if (!band) continue;
        const br = band.getBoundingClientRect();
        const visible = br.height === 0 || (br.bottom >= -120 && br.top <= vh + 120);
        const nextVal = visible ? "true" : "false";
        if (band.dataset.inview !== nextVal) band.dataset.inview = nextVal;
      }
    };

    let frame = 0;
    const schedule = () => {
      if (typeof window.requestAnimationFrame !== "function") {
        applyStaticDom();
        return;
      }
      if (!frame) {
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          update();
        });
      }
    };

    if (reduced) {
      applyStaticDom();
    }
    schedule();
    if (reduced) {
      window.addEventListener("resize", schedule, { passive: true });
      return () => {
        window.removeEventListener("resize", schedule);
        if (frame) window.cancelAnimationFrame(frame);
      };
    }

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [depsKey, reduced]);

  return {
    journeyRef,
    momHandRef,
    endRef,
    setBandRef,
    setKnotRef,
    geometry,
    reduced,
  };
}

export function TravellingThreadLayer({ geometry }: { geometry: ThreadGeometry }) {
  const path = buildThreadPath(geometry);

  return (
    <svg
      className="home-thread-svg home-thread-back"
      viewBox={`0 0 ${Math.round(geometry.width)} ${Math.round(geometry.height)}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path className="home-thread-track" d={path} vectorEffect="non-scaling-stroke" />
      <path className="home-thread-ink" pathLength={1} d={path} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
