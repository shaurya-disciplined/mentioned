import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  isStoreError,
  storeError,
  type HealthStore,
  type StoreError,
} from "@mentioned/core/store";
import { createIndexedDbStore } from "./indexeddb-store";

let defaultAppStore: HealthStore | null = null;
const storeIds = new WeakMap<HealthStore, number>();
let nextStoreId = 1;

function getStoreInstanceId(store: HealthStore): number {
  let id = storeIds.get(store);
  if (id === undefined) {
    id = nextStoreId;
    nextStoreId += 1;
    storeIds.set(store, id);
  }
  return id;
}

/** Returns the lazy singleton IndexedDB-backed store for the web app. */
export function getAppStore(): HealthStore {
  if (!defaultAppStore) {
    defaultAppStore = createIndexedDbStore();
  }
  return defaultAppStore;
}

/** Subscribes a React component to store mutations and returns the current change version. */
export function useStoreVersion(store: HealthStore = getAppStore()): number {
  return useSyncExternalStore(
    (listener) => store.subscribe(listener),
    () => store.getVersion(),
    () => store.getVersion(),
  );
}

export type StoreDepsKey = string | number | boolean | null | undefined | readonly unknown[];

function serializeDepsKey(depsKey: StoreDepsKey): string {
  if (depsKey === undefined) return "undefined";
  return JSON.stringify(depsKey);
}

export interface StoreQueryState<T> {
  data: T | undefined;
  loading: boolean;
  error: StoreError | null;
  reload: () => void;
}

/**
 * Runs `store.initialize()` then `fetcher(store)` for the given `depsKey`,
 * automatically re-running when the store mutates or `depsKey` changes.
 * Never exposes data from a previous `depsKey` as the current result,
 * and surfaces `StoreError` cleanly without crashing React.
 */
export function useStoreQuery<T>(
  depsKey: StoreDepsKey,
  fetcher: (store: HealthStore) => Promise<T>,
  store: HealthStore = getAppStore(),
): StoreQueryState<T> {
  const version = useStoreVersion(store);
  const fetcherRef = useRef(fetcher);
  const [manualTick, setManualTick] = useState(0);
  const [settled, setSettled] = useState<{
    storeId: number;
    depsKey: string;
    requestKey: string;
    data: T | undefined;
    error: StoreError | null;
  }>({
    storeId: -1,
    depsKey: "",
    requestKey: "",
    data: undefined,
    error: null,
  });

  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  const reload = useCallback(() => {
    setManualTick((n) => n + 1);
  }, []);

  const storeId = getStoreInstanceId(store);
  const serializedDeps = serializeDepsKey(depsKey);
  const requestKey = `${storeId}:${serializedDeps}:${version}:${manualTick}`;

  useEffect(() => {
    let cancelled = false;

    store
      .initialize()
      .then(() => fetcherRef.current(store))
      .then((data) => {
        if (cancelled) return;
        setSettled({
          storeId,
          depsKey: serializedDeps,
          requestKey,
          data,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const typed = isStoreError(err) ? err : storeError("transaction_failed", undefined, err);
        setSettled({
          storeId,
          depsKey: serializedDeps,
          requestKey,
          data: undefined,
          error: typed,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [store, storeId, serializedDeps, requestKey]);

  const matchesCurrentDeps = settled.storeId === storeId && settled.depsKey === serializedDeps;

  return {
    data: matchesCurrentDeps ? settled.data : undefined,
    loading: settled.requestKey !== requestKey,
    error: matchesCurrentDeps ? settled.error : null,
    reload,
  };
}
