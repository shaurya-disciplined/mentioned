# `@mentioned/core/store` & `web/src/store`

Local-first data model, repository, lifecycle flows, sample profile, and IndexedDB persistence for Mentioned.

All health data stays on the device (IndexedDB via Dexie). Nothing health-related is logged or written to `localStorage`.

## Modules

- `core/store/` — Pure TypeScript (no DOM, no IndexedDB, no network):
  - `types.ts`: Domain record types aligned directly with `core/contract` (`HistoryDigest`, `HistoryDigestScope`, `BriefItem`, `TranscriptSegment`, `WireClash`, `Language`) and `core/meds` (`StoredMedicineResolution`).
  - `repository.ts`: `HealthStore` interface.
  - `memory-store.ts`: `createMemoryStore()` in-memory implementation for Node/unit tests.
  - `helpers.ts`: `buildHistoryDigest()`, `recomputeMindThemes()`, `createMedicineRecord()`, `resolveMedicineToStored()`, `isClashCheckEnabledForVisit()`, `truncateSafe()`, `createStoreId()`.
  - `sample-profile.ts`: `buildSampleProfile(now)` deterministic 6-week fictional Indian diary.
  - `errors.ts`: `StoreError` (`storage_unavailable`, `storage_corrupted`, `transaction_failed`, `validation_failed`, `not_found`).
- `web/src/store/` — Browser persistence & React hooks (`getAppStore`, `useStoreVersion`, `useStoreQuery`, `createIndexedDbStore`, `IndexedDbStore`):
  - `indexeddb-store.ts`: `createIndexedDbStore()` backed by Dexie (`STORE_SCHEMA_VERSION = 1`).
  - `hooks.ts`: `getAppStore()`, `useStoreVersion(store?)`, `useStoreQuery(depsKey, fetcher, store?)`.

## Screen API Guide (for Home, Tell, Memory, Medicines, Settings)

### Getting the store & subscribing in React

```ts
import { getAppStore, useStoreQuery } from "../../store";

const store = getAppStore();
```

`useStoreQuery(depsKey, fetcher, store?)` automatically runs `await store.initialize()` before `fetcher`, subscribes to store mutations via `useStoreVersion`, clears stale data whenever `depsKey` changes (so visit A's data is never shown when switching to visit B), and surfaces any `StoreError` without crashing React:

```tsx
const { data, loading, error, reload } = useStoreQuery(
  ["visit", visitId],
  async (s) => {
    const [visit, settings] = await Promise.all([
      s.getVisit(visitId),
      s.getSettings(),
    ]);
    return { visit, settings };
  },
);

if (error) {
  // Typed StoreError (e.g. "storage_unavailable" in private mode, "storage_corrupted")
  return <Notice>{error.message}</Notice>;
}
```

### Home & AI History Digests (`body` vs `mind`)

`getHistoryDigest(scope)` **requires** an explicit `"body"` or `"mind"` scope so Mind notes are never sent in Body visit briefs and Body entries are never sent in Mind calls:

- `await store.getHistoryDigest("body")` — includes Body `entries`, `reports`, current `medicines`, `allergies`, and completed `pastVisits`, with `checkIns: []`.
- `await store.getHistoryDigest("mind")` — includes `checkIns` and current `medicines`, with `entries: []`, `allergies: []`, and `pastVisits: []`.

Other Home queries:
- Upcoming visits: `store.listVisits({ status: "planned" })` and upcoming therapy: `store.listTherapySessions({ status: "planned" })`.
- Recent entries/check-ins: `store.listEntries()`, `store.listMindCheckIns()`.

### Tell (Body & Mind logging)

- Save a symptom/other entry: `store.putEntry({ id: createStoreId("ent"), at: now, kind: "symptom", title, ..., createdAt: now, updatedAt: now })`.
- Save a report: `store.putReport({ id: createStoreId("rep"), at: now, title, notes, createdAt: now, updatedAt: now })`.
- Save an allergy: `store.putAllergy({ id: createStoreId("alg"), at: now, substance, reactionAsSaid, createdAt: now, updatedAt: now })`.
- Save a Mind check-in and atomically recompute `mindThemes` from current check-ins: `store.saveMindCheckIn(checkIn)`.

### Memory (History timeline)

- Body: `store.listEntries()`, `store.listReports()`, `store.listAllergies()`, `store.listVisits({ status: "completed" })`.
- Mind: `store.listMindCheckIns()`, `store.listMindThemes()`, `store.listTherapySessions()`.
- Deleting a visit (`deleteVisit`), therapy session (`deleteTherapySession`), entry (`deleteEntry`), report (`deleteReport`), or check-in (`deleteMindCheckIn`) atomically cascade-deletes owned child records and stored audio (and recomputes `mindThemes` for check-ins).

### Medicines

- List active or all medicines: `store.listMedicines({ activeOnly: true })` / `store.listMedicines()`.
- Add a medicine with automatic `core/meds` resolution:
  ```ts
  const med = createMedicineRecord({
    id: createStoreId("med"),
    phraseAsSaid: spokenPhrase,
    doseAsSaid,
    timingAsSaid,
    startedAt: todayIsoDate,
  });
  await store.putMedicine(med);
  ```
- Stop a medicine without losing its history: `await store.stopMedicine(id, stoppedAtIso)`.
- Run clash check on current medicines: pass `medicines.map((m) => m.phraseAsSaid)` to `checkClashes(...)` from `@mentioned/core/meds`.
- Per-visit clash check toggle: `isClashCheckEnabledForVisit(visit, settings)`.

### Settings

- Read/update preferences: `store.getSettings()` / `store.updateSettings({ language, clashCheckEnabled, researchModeEnabled, voiceEnabled })`.
  - Defaults: `language: "en"`, `clashCheckEnabled: true`, `researchModeEnabled: false`, `voiceEnabled: false`.
- Export all health records & settings as versioned JSON: `const json = await store.exportJson();` (`format: "mentioned.export"`, `version: 1`). **Export contains structured health records and settings only; stored audio is not included in the JSON export.**
- **Start fresh vs Delete everything** (important distinction for Settings UI copy):
  - **`store.startFresh()`**: Removes **all health records and stored audio** (Body entries, medicines, allergies, reports, visits, briefs, questions, catch reports, Mind check-ins, themes, therapy sessions, audio), **while keeping your Settings** (language, clash-check preference, research mode, voice preference). Reloading the app afterwards stays empty; the sample does not return automatically.
  - **`store.deleteEverything()`**: Removes **every health record and stored audio AND resets Settings back to factory defaults**. Reloading the app afterwards stays empty; the sample does not return automatically.
  - **`store.restoreSample()`**: Replaces current data with the deterministic six-week fictional sample profile (the only way the sample comes back after Start fresh or Delete everything).
