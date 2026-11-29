import { UnbuiltScreen } from "../../ui/screen";
import type { ScreenRoute } from "../types";

export const settingsRoutes: ScreenRoute[] = [
  {
    path: "/settings",
    title: "Settings",
    label: "Settings",
    nav: true,
    element: <UnbuiltScreen title="Settings" />,
  },
];
