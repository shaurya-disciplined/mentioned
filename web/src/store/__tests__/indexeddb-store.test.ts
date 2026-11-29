import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { defineStoreContractSuite } from "@mentioned/core/store/contract-suite";
import { isStoreError } from "@mentioned/core/store";
import { createIndexedDbStore } from "../indexeddb-store";

defineStoreContractSuite("IndexedDbStore (fake-indexeddb)", () =>
  createIndexedDbStore({
    dbName: `mentioned-test-${Math.random().toString(36).slice(2)}`,
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  }),
);

describe("IndexedDbStore failure modes, versioning, and reload persistence", () => {
  it("surfaces a typed storage_unavailable error when IndexedDB is unavailable or blocked", async () => {
    const unavailable = createIndexedDbStore({ indexedDB: null });
    await expect(unavailable.initialize()).rejects.toSatisfy(
      (err) => isStoreError(err) && err.code === "storage_unavailable",
    );
    await expect(unavailable.listEntries()).rejects.toSatisfy(
      (err) => isStoreError(err) && err.code === "storage_unavailable",
    );

    const blockedFactory = {
      open() {
        const err = new Error("Blocked in private browsing");
        err.name = "SecurityError";
        throw err;
      },
    } as unknown as IDBFactory;

    const blockedStore = createIndexedDbStore({
      dbName: "blocked-db",
      indexedDB: blockedFactory,
      IDBKeyRange,
    });
    await expect(blockedStore.initialize()).rejects.toSatisfy(
      (err) => isStoreError(err) && err.code === "storage_unavailable",
    );
  });

  it("surfaces storage_corrupted on higher schema version or corrupt metadata and never wipes user data", async () => {
    const idb = new IDBFactory();
    const dbName = "corrupt-version-db";

    // Create DB at higher version (v99) with a user entry
    await new Promise<void>((resolve, reject) => {
      const req = idb.open(dbName, 99);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore("entries", { keyPath: "id" });
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("entries", "readwrite");
        tx.objectStore("entries").put({
          id: "user-kept",
          at: "2026-11-29T10:00:00.000Z",
          kind: "symptom",
          title: "Keep me",
          createdAt: "2026-11-29T10:00:00.000Z",
          updatedAt: "2026-11-29T10:00:00.000Z",
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const store = createIndexedDbStore({ dbName, indexedDB: idb, IDBKeyRange });
    await expect(store.initialize()).rejects.toSatisfy(
      (err) => isStoreError(err) && err.code === "storage_corrupted",
    );

    // Verify user record was NOT wiped and native DB version was not mutated
    const stillThere = await new Promise<unknown>((resolve, reject) => {
      const req = idb.open(dbName);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("entries", "readonly");
        const getReq = tx.objectStore("entries").get("user-kept");
        getReq.onsuccess = () => {
          db.close();
          resolve(getReq.result);
        };
        getReq.onerror = () => reject(getReq.error);
      };
      req.onerror = () => reject(req.error);
    });
    expect(stillThere).toMatchObject({ id: "user-kept", title: "Keep me" });
  });

  it("surfaces storage_corrupted when user entries exist without valid meta and never wipes them", async () => {
    const idb = new IDBFactory();
    const dbName = "missing-meta-db";

    const first = createIndexedDbStore({ dbName, indexedDB: idb, IDBKeyRange });
    await first.initialize({ now: "2026-11-29T10:00:00.000Z" });
    await first.startFresh({ now: "2026-11-29T10:01:00.000Z" });
    await first.putEntry({
      id: "user-note-1",
      at: "2026-11-29T10:02:00.000Z",
      kind: "symptom",
      title: "User entry",
      createdAt: "2026-11-29T10:02:00.000Z",
      updatedAt: "2026-11-29T10:02:00.000Z",
    });

    // Corrupt meta row directly in IDB
    await new Promise<void>((resolve, reject) => {
      const req = idb.open(dbName);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("meta", "readwrite");
        tx.objectStore("meta").delete("state");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });

    const reopened = createIndexedDbStore({ dbName, indexedDB: idb, IDBKeyRange });
    await expect(reopened.initialize()).rejects.toSatisfy(
      (err) => isStoreError(err) && err.code === "storage_corrupted",
    );
    expect(await reopened.getEntry("user-note-1")).toMatchObject({ title: "User entry" });
  });

  it("persists cleared state across separate store instances (simulated reload) without re-seeding", async () => {
    const idb = new IDBFactory();
    const dbName = "reload-db";

    const firstSession = createIndexedDbStore({ dbName, indexedDB: idb, IDBKeyRange });
    const seedRes = await firstSession.initialize({ now: "2026-11-29T10:00:00.000Z" });
    expect(seedRes).toEqual({ seeded: true, lifecycle: "seeded" });
    expect(await firstSession.listMedicines()).toHaveLength(5);

    await firstSession.startFresh({ now: "2026-11-29T10:05:00.000Z" });

    // Simulate full page reload with a brand new store instance against the same IndexedDB
    const reloadedSession = createIndexedDbStore({ dbName, indexedDB: idb, IDBKeyRange });
    const reloadRes = await reloadedSession.initialize({ now: "2026-12-01T10:00:00.000Z" });
    expect(reloadRes).toEqual({ seeded: false, lifecycle: "cleared" });
    expect(await reloadedSession.listMedicines()).toHaveLength(0);
    expect(await reloadedSession.listEntries()).toHaveLength(0);
  });

  it("does not duplicate sample records when two store instances initialize concurrently", async () => {
    const idb = new IDBFactory();
    const dbName = "two-tabs-db";

    const tabA = createIndexedDbStore({ dbName, indexedDB: idb, IDBKeyRange });
    const tabB = createIndexedDbStore({ dbName, indexedDB: idb, IDBKeyRange });

    const [resA, resB] = await Promise.all([
      tabA.initialize({ now: "2026-11-29T10:00:00.000Z" }),
      tabB.initialize({ now: "2026-11-29T10:00:00.000Z" }),
    ]);

    expect(resA.lifecycle).toBe("seeded");
    expect(resB.lifecycle).toBe("seeded");
    expect(await tabA.listMedicines()).toHaveLength(5);
    expect(await tabB.listMindCheckIns()).toHaveLength(16);
  });
});
