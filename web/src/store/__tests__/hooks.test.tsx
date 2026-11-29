import { StrictMode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { HealthStore } from "@mentioned/core/store";
import { createIndexedDbStore, useStoreQuery } from "../index";

function TestViewer({ store }: { store: HealthStore }) {
  // Caller does NOT call store.initialize(); hook runs initialization automatically.
  const { data, loading, error } = useStoreQuery("entries", (s) => s.listEntries(), store);

  if (error) return <div role="alert">{error.code}</div>;
  if (loading && !data) return <div>loading</div>;
  return <div data-testid="count">{data?.length ?? 0}</div>;
}

function VisitDetailViewer({
  store,
  visitId,
  fetcher,
}: {
  store: HealthStore;
  visitId: string;
  fetcher: (s: HealthStore, id: string) => Promise<string>;
}) {
  const { data, loading } = useStoreQuery(["visit", visitId], (s) => fetcher(s, visitId), store);

  return (
    <div>
      <div data-testid="loading">{String(loading)}</div>
      <div data-testid="visit-title">{data ?? "none"}</div>
    </div>
  );
}

describe("useStoreQuery", () => {
  it("initializes automatically in React StrictMode and updates when the store mutates", async () => {
    const store = createIndexedDbStore({
      dbName: "hook-test-db",
      indexedDB: new IDBFactory(),
      IDBKeyRange,
    });

    render(
      <StrictMode>
        <TestViewer store={store} />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("count")).toHaveTextContent("5");
    });

    await act(async () => {
      await store.putEntry({
        id: "ent-new",
        at: "2026-11-29T12:00:00.000Z",
        kind: "symptom",
        title: "Evening headache",
        createdAt: "2026-11-29T12:00:00.000Z",
        updatedAt: "2026-11-29T12:00:00.000Z",
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("count")).toHaveTextContent("6");
    });
  });

  it("re-runs when depsKey changes and never shows the previous key's data as current", async () => {
    const store = createIndexedDbStore({
      dbName: "hook-deps-db",
      indexedDB: new IDBFactory(),
      IDBKeyRange,
    });

    let resolveVisitB: ((title: string) => void) | null = null;
    const fetcher = async (s: HealthStore, id: string) => {
      if (id === "vis-a") {
        expect(await s.getMeta()).not.toBeNull();
        return "Visit A Title";
      }
      return new Promise<string>((resolve) => {
        resolveVisitB = resolve;
      });
    };

    const { rerender } = render(<VisitDetailViewer store={store} visitId="vis-a" fetcher={fetcher} />);

    await waitFor(() => {
      expect(screen.getByTestId("visit-title")).toHaveTextContent("Visit A Title");
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    // Switch depsKey to "vis-b": Visit A's title must disappear immediately while Visit B loads
    rerender(<VisitDetailViewer store={store} visitId="vis-b" fetcher={fetcher} />);
    expect(screen.getByTestId("visit-title")).toHaveTextContent("none");
    expect(screen.getByTestId("loading")).toHaveTextContent("true");

    await waitFor(() => {
      expect(resolveVisitB).not.toBeNull();
    });

    await act(async () => {
      resolveVisitB?.("Visit B Title");
    });

    await waitFor(() => {
      expect(screen.getByTestId("visit-title")).toHaveTextContent("Visit B Title");
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });
  });

  it("surfaces StoreError cleanly when IndexedDB is unavailable", async () => {
    const brokenStore = createIndexedDbStore({ indexedDB: null });

    render(<TestViewer store={brokenStore} />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("storage_unavailable");
    });
  });
});
