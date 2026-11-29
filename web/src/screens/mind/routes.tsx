import { UnbuiltScreen } from "../../ui/screen";
import type { ScreenRoute } from "../types";

export const mindRoutes: ScreenRoute[] = [
  {
    path: "/mind",
    title: "Mind check-in",
    label: "Mind check-in",
    section: "mind",
    nav: true,
    element: <UnbuiltScreen title="Mind check-in" />,
  },
  {
    path: "/patterns",
    title: "Patterns",
    label: "Patterns",
    section: "mind",
    nav: true,
    element: <UnbuiltScreen title="Patterns" />,
  },
  {
    path: "/therapy",
    title: "Therapy session",
    label: "Therapy session",
    section: "mind",
    nav: true,
    element: <UnbuiltScreen title="Therapy session" />,
  },
];
