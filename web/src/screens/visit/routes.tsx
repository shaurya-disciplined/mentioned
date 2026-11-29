import { UnbuiltScreen } from "../../ui/screen";
import type { ScreenRoute } from "../types";

export const visitRoutes: ScreenRoute[] = [
  {
    path: "/visit",
    title: "Visit",
    label: "Visit",
    section: "body",
    nav: true,
    element: <UnbuiltScreen title="Visit" />,
  },
];
