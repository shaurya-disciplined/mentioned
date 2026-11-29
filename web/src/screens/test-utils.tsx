import { render, type RenderResult } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { createMemoryStore, type HealthStore } from "@mentioned/core/store";
import { createApiClient, type ApiClient, type FetchLike } from "../api/client";
import { SectionContext } from "../app/section";
import type { Section } from "./types";
import { ScreenServices } from "./services";
import { CrisisProvider } from "../ui/crisis";

export const NOW = "2026-11-29T12:00:00.000Z";

export async function freshStore(): Promise<HealthStore> {
  const store = createMemoryStore();
  await store.initialize({ now: NOW });
  await store.deleteEverything({ now: NOW });
  return store;
}

export async function sampleStore(): Promise<HealthStore> {
  const store = createMemoryStore();
  await store.initialize({ now: NOW });
  return store;
}

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function busyResponse(): Response {
  return jsonResponse(503, {
    error: { code: "ai_busy", message: "AI is busy. Try again in a moment." },
  });
}

export function apiFrom(fetchImpl: FetchLike): ApiClient {
  return createApiClient({ fetch: fetchImpl });
}

export function renderScreen(
  ui: ReactElement,
  options: { store: HealthStore; api?: ApiClient; path?: string; section?: Section },
): RenderResult {
  const api =
    options.api ??
    apiFrom(async () => busyResponse());
  return render(
    <ScreenServices store={options.store} api={api} now={() => NOW}>
      <SectionContext.Provider value={options.section ?? "body"}>
        <CrisisProvider>
          <MemoryRouter initialEntries={[options.path ?? "/"]}>{ui}</MemoryRouter>
        </CrisisProvider>
      </SectionContext.Provider>
    </ScreenServices>,
  );
}
