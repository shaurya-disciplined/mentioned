/*
  Mom at the door: the person who always asks "kuch reh toh nahi gaya?" before you leave.
  Hand-drawn line style: one heavy ink line, flat fills, haldi saree, sindoor in the parting.
  The line draws itself in once (see story.css); with reduced motion it is simply there.
*/
export function MomIllustration({ className, variant = "door" }: { className?: string; variant?: "door" | "wave" }) {
  return (
    <svg
      className={className ? `mom ${className}` : "mom"}
      viewBox="0 0 260 300"
      role="img"
      aria-label="A mother at the door, holding up a list and asking if you forgot anything"
      focusable="false"
    >
      {/* Door frame behind her */}
      <path className="mom-door" d="M28 300V22h204v278" />
      <path className="mom-door-inner" d="M44 300V38h172v262" />
      {/* Bun behind the head */}
      <circle className="mom-hair mom-line" cx="130" cy="44" r="17" />
      {/* Body: haldi saree, teal blouse sleeve, pallu with a border */}
      <path
        className="mom-saree mom-line"
        d="M58 300c2-58 14-92 40-108 10-6 20-9 32-10 12 1 22 4 32 10 26 16 38 50 40 108Z"
      />
      <path className="mom-pallu mom-line" d="M96 194c10-8 22-12 34-12l60 118h-38Z" />
      <path className="mom-pallu-border" d="M104 190 162 300" />
      <path className="mom-pallu-border" d="M118 185 176 300" />
      {/* Neck */}
      <path className="mom-skin mom-line" d="M116 140v26c8 8 20 8 28 0v-26Z" />
      {/* Face */}
      <ellipse className="mom-skin mom-line" cx="130" cy="104" rx="40" ry="46" />
      {/* Ears and jhumkas */}
      <path className="mom-skin mom-line" d="M91 100c-9-2-12 12-3 17" />
      <path className="mom-skin mom-line" d="M169 100c9-2 12 12 3 17" />
      <path className="mom-gold mom-line" d="M84 124h10l3 10c-3 4-13 4-16 0Z" />
      <path className="mom-gold mom-line" d="M166 124h10l3 10c-3 4-13 4-16 0Z" />
      {/* Hair with a centre parting */}
      <path
        className="mom-hair mom-line"
        d="M89 112c-6-44 16-66 41-66s47 22 41 66c-4-16-12-28-24-34-7-4-13-5-17-2-4-3-10-2-17 2-12 6-20 18-24 34Z"
      />
      {/* Sindoor in the parting, bindi on the forehead */}
      <path className="mom-sindoor-line" d="M130 50v26" />
      <circle className="mom-sindoor" cx="130" cy="88" r="4" />
      {/* One eyebrow up: the question */}
      <path className="mom-stroke" d="M104 94c6-5 13-6 19-3" />
      <path className="mom-stroke" d="M138 88c7-6 15-7 21-2" />
      <circle className="mom-ink" cx="114" cy="104" r="3.4" />
      <circle className="mom-ink" cx="147" cy="102" r="3.4" />
      <path className="mom-stroke mom-thin" d="M130 106c-3 7-3 11 3 12" />
      {/* Talking */}
      <ellipse className="mom-mouth mom-line" cx="132" cy="127" rx="7" ry="5.5" />
      <circle className="mom-blush" cx="104" cy="118" r="6" />
      <circle className="mom-blush" cx="158" cy="116" r="6" />
      {variant === "door" ? (
        <g className="mom-list-arm">
          {/* Raised arm holding up the list (the parchi) */}
          <path className="mom-sleeve mom-line" d="M176 206c10-22 18-46 22-66l18 4c-4 26-12 52-24 74Z" />
          <path className="mom-skin mom-line" d="M198 146c-4-8-2-18 6-20 7-2 14 4 13 12l-2 9Z" />
          <g className="mom-list">
            <path className="mom-paper mom-line" d="M180 54l50-6 6 74-50 6Z" />
            <path className="mom-tick" d="M190 70l4 5 8-10" />
            <path className="mom-list-line" d="M207 68l18-2" />
            <path className="mom-tick" d="M192 88l4 5 8-10" />
            <path className="mom-list-line" d="M209 86l18-2" />
            <rect className="mom-box" x="191" y="100" width="11" height="11" rx="1.5" transform="rotate(-7 196 105)" />
            <path className="mom-list-line mom-list-open" d="M210 104l17-2" />
          </g>
          {/* Fingers over the list's edge */}
          <path className="mom-skin mom-line" d="M200 128c0-7 4-10 8-9s5 6 4 12" />
        </g>
      ) : (
        <g>
          {/* A raised hand: "ek minute" */}
          <path className="mom-sleeve mom-line" d="M176 206c10-22 18-44 22-62l18 4c-4 24-12 50-24 72Z" />
          <path className="mom-skin mom-line" d="M196 150c-6-14-6-34 2-38 5-2 8 4 9 12 1-12 4-20 9-19 5 1 5 10 4 22 3-8 7-12 11-10 4 3 0 14-6 24l-6 14Z" />
        </g>
      )}
    </svg>
  );
}
