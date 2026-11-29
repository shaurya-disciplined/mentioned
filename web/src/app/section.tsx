import { createContext, useContext } from "react";
import type { Section } from "../screens/types";

export const SectionContext = createContext<Section>("body");

export function useSection(): Section {
  return useContext(SectionContext);
}
