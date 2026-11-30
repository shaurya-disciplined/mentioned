import { useId } from "react";

/*
  Device 4: Full-bleed edge-to-edge leaf green (#1f6f4d) curved ribbon (~150px thick
  at 1440) with continuous ~72px paper words gliding smoothly along the curve using
  CSS transform: rotate(...) around the circle center.
*/
const ARC_RADIUS = 2400;
const HALF_SPAN_RAD = (75 * Math.PI) / 180;
const ARC_START_X = -(ARC_RADIUS * Math.sin(HALF_SPAN_RAD));
const ARC_START_Y = -(ARC_RADIUS * Math.cos(HALF_SPAN_RAD));
const CONTINUOUS_ARC = `M ${ARC_START_X.toFixed(2)} ${ARC_START_Y.toFixed(2)} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 ${(-ARC_START_X).toFixed(2)} ${ARC_START_Y.toFixed(2)}`;

export function CurvedRibbon({ phrase, inView }: { phrase: string; inView: boolean }) {
  const uid = useId().replace(/:/g, "");
  const arcId = `home-ribbon-arc-${uid}`;
  const clean = phrase.replace(/[\s·]+$/g, "");
  const trackText = Array.from({ length: 6 }, () => clean).join(" · ");

  return (
    <div className="home-band home-band-ribbon" data-inview={inView ? "true" : "false"}>
      <div className="home-band-bg" aria-hidden="true" />
      <div className="home-ribbon-bleed">
        <p className="visually-hidden">{phrase}</p>
        <svg
          className="home-ribbon-svg"
          viewBox="0 0 1440 340"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <path id={arcId} d={CONTINUOUS_ARC} />
          </defs>
          {/* Wide leaf-green curved ribbon spanning edge to edge */}
          <path
            className="home-ribbon-band"
            d={`M -60 258.56 A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 1 1500 258.56`}
          />
          <g transform="translate(720 2530)">
            <g className="home-ribbon-spinner">
              <text className="home-ribbon-text" textAnchor="middle" dominantBaseline="central">
                <textPath href={`#${arcId}`} startOffset="50%">
                  {trackText}
                </textPath>
              </text>
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
}
