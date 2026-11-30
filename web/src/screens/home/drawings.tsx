/*
  Hand-drawn inline SVGs for the home page, matching Mom's ink style:
  uneven dark ink line (#17141a), crisp white fills, and sparse marigold,
  leaf green, lilac, and thread accents inside the artwork.
*/

export function ClockDrawing() {
  return (
    <svg className="home-drawing home-drawing-clock" viewBox="0 0 140 112" aria-hidden="true" focusable="false">
      {/* Night crescent & stars */}
      <path
        className="hd-lilac hd-ink-thin"
        d="M25 22c-7 2-11 10-8 17 3 6 10 9 16 7-5-1-8-6-8-12 0-5 2-9 5-12-2 0-3 0-5 0Z"
      />
      <path className="hd-marigold hd-ink-thin" d="M116 20l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" />
      <circle className="hd-marigold" cx="104" cy="36" r="2.6" />

      {/* Twin bells + legs */}
      <path className="hd-stroke" d="M46 95l-8 11M94 95l8 11M62 20c3-7 13-7 16 0" />
      <path className="hd-marigold hd-ink" d="M35 33c-9-7-3-20 9-17 5 1 9 6 8 11Z" />
      <path className="hd-marigold hd-ink" d="M105 33c9-7 3-20-9-17-5 1-9 6-8 11Z" />

      {/* Clock face */}
      <circle className="hd-white hd-ink" cx="70" cy="60" r="36" />
      <circle className="hd-clock-thin" cx="70" cy="60" r="29" />
      {/* 12, 3, 6, 9 ticks */}
      <path className="hd-clock-thin" d="M70 31v5M99 60h-5M70 89v-5M41 60h5" />
      {/* Hands at 3:00 */}
      <path className="hd-clock-hand" d="M70 60V41M70 60h17" />
      <circle className="hd-thread-fill hd-clock-thin" cx="70" cy="60" r="4.5" />
    </svg>
  );
}

export function VoiceNotesDrawing() {
  return (
    <svg className="home-drawing home-drawing-phone" viewBox="0 0 140 112" aria-hidden="true" focusable="false">
      {/* Spoken sound waves */}
      <path className="hd-green-stroke" d="M98 42c6 6 6 18 0 24" />
      <path className="hd-marigold-stroke" d="M109 34c9 11 9 29 0 40" />
      <path className="hd-thread-stroke" d="M120 27c12 16 12 38 0 54" />

      {/* Tilted phone */}
      <g transform="rotate(-7 54 56)">
        <rect className="hd-white hd-ink" x="26" y="14" width="56" height="86" rx="12" />
        <path className="hd-stroke-thin" d="M46 22h16" />
        <rect className="hd-paper hd-ink-thin" x="34" y="29" width="40" height="50" rx="5" />
        {/* Words kept on screen */}
        <path className="hd-stroke-thin" d="M41 40h24M41 50h19" />
        <path className="hd-thread-stroke" d="M41 61h26" />
        <path className="hd-stroke-thin" d="M41 70h14" />
        {/* Mic button */}
        <circle className="hd-thread-fill hd-ink-thin" cx="54" cy="89" r="5" />
      </g>
    </svg>
  );
}

export function BriefSlipDrawing() {
  return (
    <svg className="home-drawing home-drawing-slip" viewBox="0 0 140 112" aria-hidden="true" focusable="false">
      {/* Parchi / doctor's brief slip */}
      <g transform="rotate(4 66 56)">
        <path className="hd-white hd-ink" d="M32 16h52l18 18v62H32Z" />
        <path className="hd-paper hd-ink-thin" d="M84 16v18h18Z" />
        {/* Bullet points + lines */}
        <circle className="hd-thread-fill" cx="45" cy="40" r="3.5" />
        <path className="hd-stroke-thin" d="M55 40h34" />
        <circle className="hd-green-fill" cx="45" cy="56" r="3.5" />
        <path className="hd-stroke-thin" d="M55 56h30" />
        <circle className="hd-marigold" cx="45" cy="72" r="3.5" />
        <path className="hd-stroke-thin" d="M55 72h26" />
        {/* Check mark */}
        <path className="hd-green-stroke" d="M43 84l5 5 11-11" />
      </g>

      {/* Resting pen */}
      <g transform="rotate(26 108 64)">
        <rect className="hd-marigold hd-ink-thin" x="102" y="24" width="11" height="56" rx="4" />
        <path className="hd-white hd-ink-thin" d="M102 80l5.5 14 5.5-14Z" />
        <circle className="hd-ink-fill" cx="107.5" cy="93" r="1.8" />
      </g>
    </svg>
  );
}

export function PillStripDrawing() {
  return (
    <svg className="home-drawing home-drawing-pills" viewBox="0 0 140 112" aria-hidden="true" focusable="false">
      {/* Blister pack */}
      <g transform="rotate(-7 64 56)">
        <rect className="hd-white hd-ink" x="24" y="22" width="76" height="62" rx="10" />
        <path className="hd-stroke-thin" d="M25 53h74" />
        {/* Top row */}
        <ellipse className="hd-marigold hd-ink-thin" cx="42" cy="37" rx="8" ry="6" />
        <ellipse className="hd-white hd-ink-thin" cx="62" cy="37" rx="8" ry="6" />
        <ellipse className="hd-lilac hd-ink-thin" cx="82" cy="37" rx="8" ry="6" />
        {/* Bottom row: one popped */}
        <ellipse className="hd-white hd-ink-thin" cx="42" cy="69" rx="8" ry="6" />
        <ellipse className="hd-dash" cx="62" cy="69" rx="8" ry="6" />
        <ellipse className="hd-green-fill hd-ink-thin" cx="82" cy="69" rx="8" ry="6" />
      </g>
      {/* Knotted thread charm */}
      <path className="hd-thread-stroke-wide" d="M96 86c14-12 28 2 18 14-8 9-20-2-12-12 6-8 22-4 28 6" />
      <circle className="hd-thread-fill hd-ink-thin" cx="106" cy="88" r="5" />
    </svg>
  );
}

/*
  FAQ artwork (~340px): Mom fast asleep in a cozy armchair with Zzz rising above
  her head and the kalava red thread wrapped at her wrist trailing down to the floor.
  Always keeps Mom's kalava red (#e5372a), even in Mind.
*/
export function FaqMomArmchairDrawing() {
  return (
    <svg
      className="home-drawing home-drawing-faq-mom"
      viewBox="0 0 340 310"
      role="img"
      aria-label="Mom asleep in an armchair with Zzz above her and the red thread trailing from her wrist"
      focusable="false"
    >
      {/* Floor shadow */}
      <ellipse className="hd-paper" cx="166" cy="274" rx="116" ry="14" />

      {/* Zzz rising */}
      <path className="hd-stroke" d="M214 58h24l-22 24h24" />
      <path className="hd-stroke-thin" d="M248 36h18l-16 18h18" />
      <path className="hd-stroke-thin" d="M272 20h13l-12 13h14" />

      {/* Chair back & wing */}
      <path className="hd-paper hd-ink" d="M68 106c0-44 26-66 86-66s86 22 86 66v116H68Z" />
      {/* Cushion behind Mom */}
      <rect className="hd-marigold hd-ink-thin" x="88" y="138" width="128" height="72" rx="20" />

      {/* Chair wooden legs */}
      <path className="hd-white hd-ink" d="M84 252l-8 24h16l8-24Z" />
      <path className="hd-white hd-ink" d="M224 252l8 24h16l-8-24Z" />

      {/* Mom curled in the armchair */}
      {/* Saree body */}
      <path className="hd-white hd-ink" d="M96 224c6-48 32-76 74-76 38 0 60 28 66 76Z" />
      {/* Red blouse sleeve on left */}
      <path className="hd-mom-red hd-ink" d="M106 168c16-14 34-18 46-12l-10 26c-12 0-22 4-30 12Z" />
      {/* Pallu & red saree border */}
      <path className="hd-white hd-ink" d="M128 152c22-6 44 6 66 72h-42Z" />
      <path className="hd-mom-red-stroke" d="M132 156l52 68" />

      {/* Mom's head tilted back peacefully on the wing */}
      <g transform="rotate(-11 154 114)">
        <circle className="hd-ink-fill hd-ink" cx="122" cy="74" r="18" />
        <path className="hd-white hd-ink" d="M142 138v18c8 7 18 7 24 0v-18Z" />
        <ellipse className="hd-white hd-ink" cx="154" cy="112" rx="34" ry="33" />
        <path
          className="hd-ink-fill hd-ink"
          d="M119 114c-4-34 15-48 35-48 22 0 39 14 35 48-4-14-12-23-23-27-6-2-10-1-12 3-3-4-7-5-13-3-11 4-19 13-22 27Z"
        />
        {/* Sindoor & bindi */}
        <path className="hd-mom-red-stroke" d="M154 70v16" />
        <circle className="hd-mom-red" cx="154" cy="96" r="3.6" />
        {/* Peaceful closed sleeping eyes & gentle smile */}
        <path className="hd-stroke-thin" d="M134 114c4 5 10 5 14 0M162 114c4 5 10 5 14 0" />
        <path className="hd-stroke-thin" d="M149 128c4 4 9 4 12 0" />
      </g>

      {/* Cozy folded blanket/seat base */}
      <rect className="hd-white hd-ink" x="72" y="218" width="164" height="36" rx="14" />

      {/* Armrests (right armrest holds Mom's resting wrist & trailing red thread) */}
      <path className="hd-white hd-ink" d="M54 178c0-14 10-22 26-22 14 0 22 10 22 24v46H54Z" />
      <path className="hd-white hd-ink" d="M206 180c0-14 8-24 22-24 16 0 26 8 26 22v48h-48Z" />

      {/* Mom's arm resting over the right armrest */}
      <path className="hd-white hd-ink" d="M190 176c20 0 38 6 46 18 6 10-2 22-14 18-10-4-20-12-34-12Z" />
      {/* Kalava wrapped around her wrist and trailing loosely onto the floor */}
      <path className="hd-mom-red-stroke" d="M222 184l-6 18M228 188l-6 17" />
      <path
        className="hd-mom-thread"
        d="M226 202c16 18 28 38 14 58-12 18-2 30 22 30 20 0 36-8 50-4"
      />
    </svg>
  );
}
