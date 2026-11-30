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
  Generates one generous, mathematically G1-smooth cursive loop centered at (cx, cy).
  Radius R gives width ~2*R (~190px at 1440 with R=95, ~80px at 390 with R=40).
  All joins use SVG S commands so incoming/outgoing tangents are strictly collinear.
*/
function appendSmoothLoop(
  segments: string[],
  cx: number,
  cy: number,
  r: number,
  dir: 1 | -1,
  prevPoint: Point,
): Point {
  const s = dir;
  const bot: Point = { x: cx + s * r * 0.1, y: cy + r * 0.95 };
  const top: Point = { x: cx, y: cy - r * 0.95 };
  const side: Point = { x: cx - s * r * 0.95, y: cy };
  const out: Point = { x: cx + s * r * 0.95, y: cy + r * 0.95 };

  /* Approach bot smoothly via appendSmoothWave so every chord stays under ~250px */
  const approach: Point = {
    x: bot.x - s * r * 0.65,
    y: bot.y - r * 0.35,
  };
  appendSmoothWave(segments, prevPoint, approach, 36, s);

  segments.push(
    `S ${fmt(bot.x - s * r * 0.65)} ${fmt(bot.y)}, ${fmt(bot.x)} ${fmt(bot.y)}`,
    `S ${fmt(cx + s * r * 0.65)} ${fmt(top.y)}, ${fmt(top.x)} ${fmt(top.y)}`,
    `S ${fmt(side.x)} ${fmt(cy - r * 0.55)}, ${fmt(side.x)} ${fmt(side.y)}`,
    `S ${fmt(out.x - s * r * 0.65)} ${fmt(out.y - r * 0.45)}, ${fmt(out.x)} ${fmt(out.y)}`,
  );
  return out;
}

/*
  Connects from `from` to `to` with G1-smooth S segments, subdividing whenever the
  chord exceeds ~250px so there is never a straight diagonal run longer than 300px.
*/
function appendSmoothWave(
  segments: string[],
  from: Point,
  to: Point,
  swayAmp: number,
  dir: 1 | -1,
): void {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const count = Math.max(1, Math.ceil(dist / 250));
  for (let i = 1; i <= count; i += 1) {
    const t = i / count;
    const isLast = i === count;
    const sway = isLast ? 0 : Math.sin(t * Math.PI) * swayAmp * (i % 2 === 1 ? dir : -dir);
    const px = from.x + (to.x - from.x) * t + sway;
    const py = from.y + (to.y - from.y) * t;
    const prevT = (i - 1) / count;
    const prevX = from.x + (to.x - from.x) * prevT;
    const prevY = from.y + (to.y - from.y) * prevT;
    const ctrlX = px - (px - prevX) * 0.35;
    const ctrlY = py - (py - prevY) * 0.45;
    segments.push(`S ${fmt(ctrlX)} ${fmt(ctrlY)}, ${fmt(px)} ${fmt(py)}`);
  }
}

function buildThreadPath(g: ThreadGeometry): string {
  const W = Math.max(300, g.width);
  const { mom, k1, k2, k3, k4, end, heroBottom, band1Bottom, ribbonBottom } = g;
  const isDesktop = W >= 680;
  const minX = 18;
  const maxX = W - 18;
  const loopR = isDesktop ? 95 : 40;
  const sway = isDesktop ? 55 : 26;

  /* Start right at Mom's hand with initial cubic curve */
  const momCtrlX = clamp(mom.x + (isDesktop ? 24 : 14), minX, maxX);
  const heroSeam: Point = {
    x: W * 0.56,
    y: Math.max(mom.y + 90, heroBottom - 10),
  };

  const segments: string[] = [
    `M ${fmt(mom.x)} ${fmt(mom.y)}`,
    `C ${fmt(momCtrlX)} ${fmt(mom.y + 85)}, ${fmt(W * 0.72)} ${fmt(heroSeam.y - 75)}, ${fmt(heroSeam.x)} ${fmt(heroSeam.y)}`,
  ];

  /* Hero seam -> Knot 1 */
  appendSmoothWave(segments, heroSeam, k1, sway, -1);

  /* Knot 1 -> Loop #1 (~190px desktop / ~80px phone) -> Knot 2 */
  const loop1Y = Math.max(k1.y + 110, band1Bottom - 10);
  const loop1Out = appendSmoothLoop(segments, W * 0.52, loop1Y, loopR, 1, k1);
  appendSmoothWave(segments, loop1Out, k2, sway, 1);

  /* Knot 2 -> behind ribbon -> Loop #2 (desktop) / smooth S-wave (phone) -> Knot 3 */
  if (isDesktop) {
    const loop2Y = Math.max(ribbonBottom + 54, (ribbonBottom + k3.y) * 0.5 - 6);
    const loop2Out = appendSmoothLoop(segments, W * 0.46, loop2Y, loopR, -1, k2);
    appendSmoothWave(segments, loop2Out, k3, sway, -1);
  } else {
    appendSmoothWave(segments, k2, k3, sway, -1);
  }

  /* Knot 3 -> Knot 4 -> waving Mom */
  appendSmoothWave(segments, k3, k4, sway, 1);
  appendSmoothWave(segments, k4, end, sway * 0.6, -1);

  return segments.join(" ");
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
