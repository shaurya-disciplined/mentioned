import type { ScreenRoute } from "../types";
import { HomeScreen } from "./home";

export const homeRoutes: ScreenRoute[] = [
  {
    path: "/",
    title: "Home",
    label: "Home",
    nav: true,
    element: <HomeScreen />,
  },
];
