import type { ScreenRoute } from "../types";
import { UploadScreen } from "./UploadScreen";

export const uploadRoutes: ScreenRoute[] = [
  {
    path: "/upload",
    title: "Upload",
    label: "Upload",
    section: "body",
    nav: true,
    element: <UploadScreen />,
  },
];
