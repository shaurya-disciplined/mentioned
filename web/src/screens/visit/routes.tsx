import type { ScreenRoute } from "../types";
import { VisitScreen } from "./VisitScreen";

export const visitRoutes: ScreenRoute[] = [
  {
    path: "/visit",
    title: "Visit",
    label: "Visit",
    section: "body",
    nav: true,
    element: <VisitScreen />,
  },
];
