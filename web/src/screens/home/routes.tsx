import { UnbuiltScreen } from "../../ui/screen";
import type { ScreenRoute } from "../types";

export const homeRoutes: ScreenRoute[] = [
  {
    path: "/",
    title: "Home",
    label: "Home",
    nav: true,
    element: <UnbuiltScreen title="Home" />,
  },
];
