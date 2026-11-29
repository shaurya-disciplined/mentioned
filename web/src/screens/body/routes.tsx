import { UnbuiltScreen } from "../../ui/screen";
import type { ScreenRoute } from "../types";

export const bodyRoutes: ScreenRoute[] = [
  { path: "/tell", title: "Tell", label: "Tell", section: "body", nav: true, element: <UnbuiltScreen title="Tell" /> },
  {
    path: "/memory",
    title: "Memory",
    label: "Memory",
    section: "body",
    nav: true,
    element: <UnbuiltScreen title="Memory" />,
  },
  {
    path: "/medicines",
    title: "Medicines",
    label: "Medicines",
    section: "body",
    nav: true,
    element: <UnbuiltScreen title="Medicines" />,
  },
];
