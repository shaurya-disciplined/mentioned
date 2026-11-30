/*
  Mom: the person who always asks "kuch reh toh nahi gaya?" before you leave.
  Drawn for Mentioned in one ink style: thick uneven ink line, white fills, kalava red only where it means
  something (sindoor, bindi, the saree border, blush, and the thread she holds). The thread she holds is the
  same red thread that runs down the home page. With reduced motion she is simply there.
*/

function Heart({ x, y }: { x: number; y: number }) {
  return (
    <path
      className="m-red"
      transform={`translate(${x} ${y})`}
      d="M0 -2c-2.6-4.4-9.4-2.6-8.4 2.6.6 3.2 4.2 5.8 8.4 8.6 4.2-2.8 7.8-5.4 8.4-8.6 1-5.2-5.8-7-8.4-2.6Z"
    />
  );
}

/* Mom as the agent: her face in a round frame. `state` lets the frame breathe while she listens or thinks. */
export function MomAvatar({ state = "idle", size = "sm" }: { state?: "idle" | "listening" | "thinking"; size?: "sm" | "lg" }) {
  return (
    <span className={`mom-avatar mom-avatar-${size}`} data-state={state} aria-hidden="true">
      <MomIllustration crop decorative />
    </span>
  );
}

export function MomIllustration({
  className,
  variant = "door",
  crop = false,
  decorative = false,
}: {
  className?: string;
  variant?: "door" | "wave";
  /* Just her face, for the avatar. */
  crop?: boolean;
  decorative?: boolean;
}) {
  return (
    <svg
      className={className ? `mom mom-v2 ${className}` : "mom mom-v2"}
      viewBox={crop ? "78 18 144 170" : "0 0 300 340"}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : "A mother holding up a red thread, asking if you forgot anything"}
      focusable="false"
    >
      {/* The thread she holds, trailing down off the page */}
      {crop ? null : (
        <path
          className="m-thread m-thread-tail"
          d="M252 128c10 34-12 70 2 108 10 28-6 58 2 104"
          pathLength={1}
        />
      )}

      {/* Body: white saree */}
      <path className="m-white m-ink" d="M56 340c2-76 34-128 94-136 60 8 92 60 94 136Z" />
      {/* Saree folds */}
      <path className="m-thin" d="M118 286c8 18 6 36 4 54" />
      <path className="m-thin" d="M206 276c-6 22-4 44-2 64" />
      <path className="m-thin" d="M92 300c6 10 8 24 6 40" />
      {/* Left sleeve */}
      <path className="m-red m-ink" d="M70 266c4-26 16-44 34-52l10 22c-14 8-22 20-24 34Z" />
      {/* Blouse at the neckline */}
      <path className="m-red m-ink" d="M124 204c8 20 18 28 26 28s18-8 26-28c-8-3-17-4-26-4s-18 1-26 4Z" />
      {/* Pallu across the chest, with its red border */}
      <path className="m-white m-ink" d="M96 222c18-14 36-18 56-16l78 134h-50Z" />
      <path className="m-border" d="M104 226 186 340" />
      <path className="m-border-dots" d="M104 226 186 340" />

      {/* Neck */}
      <path className="m-white m-ink" d="M135 160v26c8 9 22 9 30 0v-26Z" />

      {/* Bun and hair */}
      <circle className="m-hair m-ink" cx="150" cy="48" r="23" />
      <path className="m-shine" d="M138 38c4-6 10-8 16-7" />
      {/* Ears and jhumkas */}
      <path className="m-white m-ink" d="M103 118c-14-3-16 19-1 21" />
      <path className="m-white m-ink" d="M197 118c14-3 16 19 1 21" />
      <path className="m-white m-ink" d="M91 141h13l3 10c-4 6-15 6-19 0Z" />
      <path className="m-white m-ink" d="M196 141h13l3 10c-4 6-15 6-19 0Z" />
      <circle className="m-red" cx="97.5" cy="157" r="2.6" />
      <circle className="m-red" cx="202.5" cy="157" r="2.6" />
      {/* Face */}
      <ellipse className="m-white m-ink" cx="150" cy="122" rx="50" ry="48" />
      <path
        className="m-hair m-ink"
        d="M99 128c-8-50 20-70 51-70s59 20 51 70c-5-20-15-32-30-39-9-4-16-4-21 2-5-6-12-6-21-2-15 7-25 19-30 39Z"
      />
      {/* Sindoor in the parting, bindi */}
      <path className="m-redline" d="M150 66v24" />
      <circle className="m-red" cx="150" cy="104" r="5" />
      {/* Brows: one raised, the question */}
      <path className="m-stroke" d="M117 112c7-6 15-7 21-3" />
      <path className="m-stroke" d="M162 103c8-8 17-9 24-4" />
      {/* Closed, knowing eyes */}
      <path className="m-stroke" d="M119 126c5 6 13 6 18 0" />
      <path className="m-stroke" d="M164 124c5 6 13 6 18 0" />
      {/* Nose and the open mouth, mid-question */}
      <path className="m-stroke m-fine" d="M150 128c-4 8-3 12 3 13" />
      <ellipse className="m-red m-ink" cx="153" cy="152" rx="7.5" ry="6.5" />
      <Heart x={119} y={142} />
      <Heart x={183} y={140} />

      {crop ? null : variant === "door" ? (
        <g>
          {/* Raised arm holding the thread */}
          <path className="m-red m-ink" d="M200 222c14-8 22-22 26-38l20 6c-4 24-16 42-34 52Z" />
          <path className="m-white m-ink" d="M228 190c4-22 6-42 4-58l20-2c4 20 2 42-4 64Z" />
          <path className="m-wrap" d="M230 154l21 2M229 163l21 2" />
          <path className="m-white m-ink" d="M232 132c-6-14 2-26 14-25 12 1 17 12 12 24-4 8-20 9-26 1Z" />
          {/* The knot she holds up */}
          <path className="m-thread" d="M246 110c-8-22 10-40 24-28 12 10-2 28-14 20" pathLength={1} />
          {/* A little ink question mark */}
          <path className="m-stroke" d="M206 42c2-12 22-12 22 0 0 8-10 9-10 18" />
          <circle className="m-dot" cx="218" cy="70" r="3" />
        </g>
      ) : (
        <g>
          {/* A raised hand: "ek minute" */}
          <path className="m-red m-ink" d="M200 222c14-8 22-22 26-38l20 6c-4 24-16 42-34 52Z" />
          <path className="m-white m-ink" d="M228 190c4-22 6-42 4-58l20-2c4 20 2 42-4 64Z" />
          <path className="m-wrap" d="M230 154l21 2M229 163l21 2" />
          <path
            className="m-white m-ink"
            d="M230 134c-8-16-8-38 0-42 6-2 9 4 10 12 1-12 4-21 10-20 6 1 6 11 4 23 3-9 8-13 12-11 5 3 1 15-6 26l-8 14Z"
          />
        </g>
      )}
    </svg>
  );
}
