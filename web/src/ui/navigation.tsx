import type { ReactNode } from "react";

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const NAV_ICONS: Record<string, ReactNode> = {
  "/": (
    <Glyph>
      <path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1Z" />
    </Glyph>
  ),
  "/tell": (
    <Glyph>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </Glyph>
  ),
  "/memory": (
    <Glyph>
      <path d="M6 4h9l3 3v13H6Z" />
      <path d="M9 10h6M9 14h6M9 18h3" />
    </Glyph>
  ),
  "/medicines": (
    <Glyph>
      <rect x="3.5" y="8.5" width="17" height="7" rx="3.5" transform="rotate(-35 12 12)" />
      <path d="m9.2 8.2 5.6 7.6" />
    </Glyph>
  ),
  "/visit": (
    <Glyph>
      <path d="M8 3v4M16 3v4M4 9h16" />
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="m9 14.5 2 2 4-4" />
    </Glyph>
  ),
  "/upload": (
    <Glyph>
      <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v4h14v-4" />
    </Glyph>
  ),
  "/mind": (
    <Glyph>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </Glyph>
  ),
  "/patterns": (
    <Glyph>
      <path d="M3 17c3 0 3-8 6-8s3 6 6 6 3-9 6-9" />
    </Glyph>
  ),
  "/therapy": (
    <Glyph>
      <path d="M5 19v-1.5a7 7 0 0 1 14 0V19" />
      <circle cx="12" cy="7.5" r="3.2" />
    </Glyph>
  ),
  "/settings": (
    <Glyph>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
    </Glyph>
  ),
};
