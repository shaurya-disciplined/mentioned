import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { HealthStore } from "@mentioned/core/store";
import { createApiClient, type ApiClient } from "../api/client";
import { getAppStore } from "../store";

export type ScreenServicesValue = {
  store: HealthStore;
  api: ApiClient;
  now: () => string;
};

const ScreenServicesContext = createContext<ScreenServicesValue | null>(null);

export function ScreenServices({
  store,
  api,
  now,
  children,
}: {
  store: HealthStore;
  api: ApiClient;
  now?: () => string;
  children: ReactNode;
}) {
  const clock = useMemo(() => now ?? (() => new Date().toISOString()), [now]);
  const value = useMemo<ScreenServicesValue>(
    () => ({
      store,
      api,
      now: clock,
    }),
    [store, api, clock],
  );
  return <ScreenServicesContext.Provider value={value}>{children}</ScreenServicesContext.Provider>;
}

export function useScreenServices(): ScreenServicesValue {
  const injected = useContext(ScreenServicesContext);
  const fallbackStore = useMemo(() => (injected ? null : getAppStore()), [injected]);
  const fallbackApi = useMemo(() => (injected ? null : createApiClient()), [injected]);
  if (injected) return injected;
  return {
    store: fallbackStore ?? getAppStore(),
    api: fallbackApi ?? createApiClient(),
    now: () => new Date().toISOString(),
  };
}
