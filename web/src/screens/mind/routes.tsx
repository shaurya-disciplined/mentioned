import type { ScreenRoute } from "../types";
import { MindCheckInScreen } from "./mind-checkin";
import { PatternsScreen } from "./patterns";
import { TherapyScreen } from "./therapy";

export const mindRoutes: ScreenRoute[] = [
  {
    path: "/mind",
    title: "Mind check-in",
    label: "Mind check-in",
    section: "mind",
    nav: true,
    element: <MindCheckInScreen />,
  },
  {
    path: "/patterns",
    title: "Patterns",
    label: "Patterns",
    section: "mind",
    nav: true,
    element: <PatternsScreen />,
  },
  {
    path: "/therapy",
    title: "Therapy session",
    label: "Therapy session",
    section: "mind",
    nav: true,
    element: <TherapyScreen />,
  },
];
