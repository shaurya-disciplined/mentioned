import type { ReactElement } from "react";

export type Section = "body" | "mind";

export type ScreenRoute = {
  path: string;
  title: string;
  label: string;
  section?: Section;
  nav: boolean;
  element: ReactElement;
};
