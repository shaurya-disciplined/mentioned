import type { ScreenRoute } from "../types";
import { SettingsScreen } from "./settings";

export const settingsRoutes: ScreenRoute[] = [
  {
    path: "/settings",
    title: "Settings",
    label: "Settings",
    nav: true,
    element: <SettingsScreen />,
  },
];
