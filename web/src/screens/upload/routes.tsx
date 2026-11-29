import { UnbuiltScreen } from "../../ui/screen";
import type { ScreenRoute } from "../types";

export const uploadRoutes: ScreenRoute[] = [
  {
    path: "/upload",
    title: "Upload",
    label: "Upload",
    section: "body",
    nav: true,
    element: <UnbuiltScreen title="Upload" />,
  },
];
