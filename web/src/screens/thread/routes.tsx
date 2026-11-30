import type { ScreenRoute } from "../types";
import { ThreadScreen } from "./thread";

export const threadRoutes: ScreenRoute[] = [
  { path: "/thread", title: "Thread", label: "Thread", nav: false, element: <ThreadScreen /> },
];
