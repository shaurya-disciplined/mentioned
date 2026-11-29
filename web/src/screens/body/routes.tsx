import type { ScreenRoute } from "../types";
import { MedicinesScreen } from "./medicines";
import { MemoryScreen } from "./memory";
import { TellScreen } from "./tell";

export const bodyRoutes: ScreenRoute[] = [
  { path: "/tell", title: "Tell", label: "Tell", section: "body", nav: true, element: <TellScreen /> },
  {
    path: "/memory",
    title: "Memory",
    label: "Memory",
    section: "body",
    nav: true,
    element: <MemoryScreen />,
  },
  {
    path: "/medicines",
    title: "Medicines",
    label: "Medicines",
    section: "body",
    nav: true,
    element: <MedicinesScreen />,
  },
];
