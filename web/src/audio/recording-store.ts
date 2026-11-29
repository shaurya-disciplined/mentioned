import {
  VISIT_MAX_MS,
  WAV_SAMPLE_RATE_HZ,
  type ApiError,
} from "@mentioned/core/contract";
import {
  createStoreId,
  type AudioRecord,
  type HealthStore,
  type Language,
  type TranscriptSegment,
} from "@mentioned/core/store";
import { msToSamples, samplesToMs, type FullPassSegmentSpan } from "./chunker";
import { assembleLiveTranscript, spanHasLiveActivity } from "./transcript";
import type { CaptureMode, LiveChunkEntry, RecoverableRecordingSummary } from "./types";

/** 15 seconds per persisted PCM page = 480,000 bytes (~469 KB). */
export const PCM_PAGE_SAMPLES = 15 * WAV_SAMPLE_RATE_HZ;
export const VISIT_MAX_SAMPLES = msToSamples(VISIT_MAX_MS);

const MANIFEST_MIME = "application/json";
const MANIFEST_ID_PREFIX = "audm";
const PCM_ID_PREFIX = "audc";
const PCM_MIME = "audio/L16;rate=16000;channels=1";
const MAX_CACHED_PAGES = 4;

export interface PersistedBlockMeta {
  id: string;
  startSample: number;
  endSample: number;
}

export interface PersistedLiveChunkMeta {
  index: number;
  startMs: number;
  endMs: number;
  status: LiveChunkEntry["status"];
  text: string;
  attempts: number;
  error?: ApiError;
}

export interface PersistedFullPassSegmentMeta {
  span: FullPassSegmentSpan;
  status: "pending" | "done" | "failed";
  segments?: TranscriptSegment[];
  error?: ApiError;
  confirmedEmpty?: boolean;
}

export interface RecordingManifest {
  version: 1;
  recordingId: string;
  ownerKind: AudioRecord["ownerKind"];
  ownerId: string;
  mode: CaptureMode;
  language: Language;
  createdAt: string;
  updatedAt: string;
  totalSamples: number;
  blocks: PersistedBlockMeta[];
  liveChunks: PersistedLiveChunkMeta[];
  fullPassSegments: PersistedFullPassSegmentMeta[];
}

function int16ToBytes(samples: Int16Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(i * 2, samples[i] ?? 0, true);
  }
  return bytes;
}

function bytesToInt16(bytes: Uint8Array): Int16Array {
  const count = Math.floor(bytes.byteLength / 2);
  const out = new Int16Array(count);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < count; i += 1) {
    out[i] = view.getInt16(i * 2, true);
  }
  return out;
}

/**
 * Bounded-memory paged PCM storage that checkpoints 15s PCM pages and manifest
 * progress to IndexedDB via `HealthStore.saveAudio` when a store is supplied.
 */
export class RecordingBuffer {
  readonly recordingId: string;
  readonly ownerKind: AudioRecord["ownerKind"];
  readonly ownerId: string;
  readonly mode: CaptureMode;
  readonly language: Language;
  readonly createdAt: string;

  private readonly store: HealthStore | undefined;
  private readonly pages = new Map<number, Int16Array>();
  private readonly pageOrder: number[] = [];
  private readonly blockMetas: PersistedBlockMeta[] = [];

  private activePage = new Int16Array(PCM_PAGE_SAMPLES);
  private activeFilled = 0;
  private activeStartSample = 0;
  private totalSamples = 0;
  private flushedPageCount = 0;
  private liveChunks: PersistedLiveChunkMeta[] = [];
  private fullPassSegments: PersistedFullPassSegmentMeta[] = [];
  private writeChain: Promise<void> = Promise.resolve();

  constructor(options: {
    recordingId?: string;
    ownerKind: AudioRecord["ownerKind"];
    ownerId: string;
    mode: CaptureMode;
    language: Language;
    store?: HealthStore;
    createdAt?: string;
  }) {
    this.recordingId = options.recordingId ?? createStoreId(MANIFEST_ID_PREFIX);
    this.ownerKind = options.ownerKind;
    this.ownerId = options.ownerId;
    this.mode = options.mode;
    this.language = options.language;
    this.store = options.store;
    this.createdAt = options.createdAt ?? new Date().toISOString();
  }

  getTotalSamples(): number {
    return this.totalSamples;
  }

  getDurationMs(): number {
    return samplesToMs(this.totalSamples);
  }

  getRemainingCapacitySamples(): number {
    return Math.max(0, VISIT_MAX_SAMPLES - this.totalSamples);
  }

  append(samples: Int16Array): { accepted: Int16Array; capped: boolean } {
    const remaining = this.getRemainingCapacitySamples();
    if (remaining <= 0) {
      return { accepted: new Int16Array(0), capped: true };
    }
    const capped = samples.length > remaining;
    const accepted = capped ? samples.subarray(0, remaining) : samples;

    let offset = 0;
    while (offset < accepted.length) {
      const space = PCM_PAGE_SAMPLES - this.activeFilled;
      const take = Math.min(space, accepted.length - offset);
      this.activePage.set(accepted.subarray(offset, offset + take), this.activeFilled);
      this.activeFilled += take;
      this.totalSamples += take;
      offset += take;

      if (this.activeFilled === PCM_PAGE_SAMPLES) {
        this.commitActivePage(true);
      }
    }

    return { accepted, capped };
  }

  async flush(): Promise<void> {
    if (this.activeFilled > 0) {
      this.commitActivePage(false);
    }
    await this.persistManifest();
    await this.writeChain;
  }

  setLiveChunks(chunks: readonly LiveChunkEntry[]): void {
    this.liveChunks = chunks.map((c) => ({
      index: c.index,
      startMs: c.startMs,
      endMs: c.endMs,
      status: c.status,
      text: c.text,
      attempts: c.attempts,
      ...(c.error ? { error: c.error } : {}),
    }));
  }

  setFullPassSegments(segments: readonly PersistedFullPassSegmentMeta[]): void {
    this.fullPassSegments = segments.map((s) => ({ ...s }));
  }

  getLiveChunks(): LiveChunkEntry[] {
    return this.liveChunks.map((c) => ({ ...c }));
  }

  getFullPassSegments(): PersistedFullPassSegmentMeta[] {
    return this.fullPassSegments.map((s) => ({ ...s }));
  }

  async persistManifest(): Promise<void> {
    if (!this.store) return;
    const manifest: RecordingManifest = {
      version: 1,
      recordingId: this.recordingId,
      ownerKind: this.ownerKind,
      ownerId: this.ownerId,
      mode: this.mode,
      language: this.language,
      createdAt: this.createdAt,
      updatedAt: new Date().toISOString(),
      totalSamples: this.totalSamples,
      blocks: this.blockMetas.slice(),
      liveChunks: this.liveChunks.slice(),
      fullPassSegments: this.fullPassSegments.slice(),
    };
    const rawBytes = new TextEncoder().encode(JSON.stringify(manifest));
    const bytes = new Uint8Array(rawBytes.length);
    bytes.set(rawBytes);
    this.enqueueWrite(async () => {
      await this.store!.saveAudio({
        id: this.recordingId,
        ownerKind: this.ownerKind,
        ownerId: this.ownerId,
        at: this.createdAt,
        mimeType: MANIFEST_MIME,
        data: bytes,
        durationMs: this.getDurationMs(),
        createdAt: this.createdAt,
      });
    });
    await this.writeChain;
  }

  async readRange(startSample: number, endSample: number): Promise<Int16Array> {
    const start = Math.max(0, startSample);
    const end = Math.min(this.totalSamples, endSample);
    if (end <= start) return new Int16Array(0);

    const out = new Int16Array(end - start);
    let writePos = 0;

    for (let blockIdx = 0; blockIdx < this.blockMetas.length; blockIdx += 1) {
      const meta = this.blockMetas[blockIdx]!;
      if (meta.endSample <= start || meta.startSample >= end) continue;
      const page = await this.loadPage(blockIdx);
      const localStart = Math.max(0, start - meta.startSample);
      const localEnd = Math.min(page.length, end - meta.startSample);
      if (localEnd > localStart) {
        out.set(page.subarray(localStart, localEnd), writePos);
        writePos += localEnd - localStart;
      }
    }

    if (this.activeFilled > 0) {
      const activeEnd = this.activeStartSample + this.activeFilled;
      if (activeEnd > start && this.activeStartSample < end) {
        const localStart = Math.max(0, start - this.activeStartSample);
        const localEnd = Math.min(this.activeFilled, end - this.activeStartSample);
        if (localEnd > localStart) {
          out.set(this.activePage.subarray(localStart, localEnd), writePos);
        }
      }
    }

    return out;
  }

  readRangeSync(startSample: number, endSample: number): Int16Array {
    const start = Math.max(0, startSample);
    const end = Math.min(this.totalSamples, endSample);
    if (end <= start) return new Int16Array(0);

    const out = new Int16Array(end - start);
    let writePos = 0;

    for (let blockIdx = 0; blockIdx < this.blockMetas.length; blockIdx += 1) {
      const meta = this.blockMetas[blockIdx]!;
      if (meta.endSample <= start || meta.startSample >= end) continue;
      const page = this.pages.get(blockIdx);
      if (!page) continue;
      const localStart = Math.max(0, start - meta.startSample);
      const localEnd = Math.min(page.length, end - meta.startSample);
      if (localEnd > localStart) {
        out.set(page.subarray(localStart, localEnd), writePos);
        writePos += localEnd - localStart;
      }
    }

    if (this.activeFilled > 0) {
      const activeEnd = this.activeStartSample + this.activeFilled;
      if (activeEnd > start && this.activeStartSample < end) {
        const localStart = Math.max(0, start - this.activeStartSample);
        const localEnd = Math.min(this.activeFilled, end - this.activeStartSample);
        if (localEnd > localStart) {
          out.set(this.activePage.subarray(localStart, localEnd), writePos);
        }
      }
    }

    return out;
  }

  async deletePersisted(): Promise<void> {
    if (!this.store) return;
    await this.writeChain.catch(() => undefined);
    for (const meta of this.blockMetas) {
      await this.store.deleteAudio(meta.id);
    }
    await this.store.deleteAudio(this.recordingId);
  }

  static async loadFromStore(store: HealthStore, recordingId: string): Promise<RecordingBuffer | null> {
    const record = await store.getAudio(recordingId);
    if (!record || record.mimeType !== MANIFEST_MIME) return null;
    const parsed = JSON.parse(new TextDecoder().decode(record.data)) as RecordingManifest;
    if (parsed.version !== 1) return null;

    const buffer = new RecordingBuffer({
      recordingId: parsed.recordingId,
      ownerKind: parsed.ownerKind,
      ownerId: parsed.ownerId,
      mode: parsed.mode,
      language: parsed.language,
      store,
      createdAt: parsed.createdAt,
    });
    buffer.totalSamples = parsed.totalSamples;
    buffer.activeStartSample = parsed.totalSamples;
    buffer.flushedPageCount = parsed.blocks.length;
    buffer.blockMetas.push(...parsed.blocks);
    buffer.liveChunks = parsed.liveChunks ?? [];
    buffer.fullPassSegments = parsed.fullPassSegments ?? [];
    return buffer;
  }

  private commitActivePage(allocateFresh: boolean): void {
    const pageIndex = this.flushedPageCount;
    this.flushedPageCount += 1;
    const pageData =
      this.activeFilled === PCM_PAGE_SAMPLES
        ? this.activePage
        : this.activePage.slice(0, this.activeFilled);
    const id = createStoreId(PCM_ID_PREFIX);
    const meta: PersistedBlockMeta = {
      id,
      startSample: this.activeStartSample,
      endSample: this.activeStartSample + pageData.length,
    };

    this.blockMetas.push(meta);
    this.cachePage(pageIndex, pageData);

    this.activeStartSample = meta.endSample;
    this.activeFilled = 0;
    if (allocateFresh) {
      this.activePage = new Int16Array(PCM_PAGE_SAMPLES);
    }

    if (this.store) {
      const encoded = int16ToBytes(pageData);
      const durationMs = samplesToMs(pageData.length);
      this.enqueueWrite(async () => {
        await this.store!.saveAudio({
          id: meta.id,
          ownerKind: this.ownerKind,
          ownerId: this.ownerId,
          at: this.createdAt,
          mimeType: PCM_MIME,
          data: encoded,
          durationMs,
          createdAt: this.createdAt,
        });
        this.evictOldPages();
      });
    }
  }

  private cachePage(index: number, page: Int16Array): void {
    this.pages.set(index, page);
    const existing = this.pageOrder.indexOf(index);
    if (existing >= 0) this.pageOrder.splice(existing, 1);
    this.pageOrder.push(index);
    if (this.store) {
      this.evictOldPages();
    }
  }

  private evictOldPages(): void {
    if (!this.store) return;
    while (this.pageOrder.length > MAX_CACHED_PAGES) {
      const oldest = this.pageOrder.shift();
      if (oldest !== undefined) {
        this.pages.delete(oldest);
      }
    }
  }

  private async loadPage(index: number): Promise<Int16Array> {
    const cached = this.pages.get(index);
    if (cached) return cached;
    const meta = this.blockMetas[index];
    if (!meta || !this.store) {
      throw new Error(`Missing PCM page ${index}`);
    }
    const record = await this.store.getAudio(meta.id);
    if (!record) {
      throw new Error(`Missing persisted PCM page ${meta.id}`);
    }
    const page = bytesToInt16(record.data);
    this.cachePage(index, page);
    return page;
  }

  private enqueueWrite(fn: () => Promise<void>): void {
    this.writeChain = this.writeChain.then(fn).catch(() => {
      // Storage write errors are handled at flush/manifest boundaries without crashing audio capture.
    });
  }
}

/**
 * Finds persisted audio recordings stored in IndexedDB for a given owner (e.g. a Visit or Therapy session)
 * so screens can recover interrupted or failed recordings after a reload without storing recording IDs separately.
 */
export async function listRecoverableRecordings(
  store: HealthStore,
  ownerId?: string,
  ownerKind?: AudioRecord["ownerKind"],
): Promise<RecoverableRecordingSummary[]> {
  const ids = await store.listAudioIds();
  const summaries: RecoverableRecordingSummary[] = [];

  for (const id of ids) {
    if (id.startsWith(`${PCM_ID_PREFIX}-`)) continue;
    const record = await store.getAudio(id);
    if (!record || record.mimeType !== MANIFEST_MIME) continue;
    if (ownerId !== undefined && record.ownerId !== ownerId) continue;
    if (ownerKind !== undefined && record.ownerKind !== ownerKind) continue;

    let parsed: RecordingManifest;
    try {
      parsed = JSON.parse(new TextDecoder().decode(record.data)) as RecordingManifest;
    } catch {
      continue;
    }
    if (parsed.version !== 1 || parsed.totalSamples <= 0) continue;

    const fullPassTotalCount = parsed.fullPassSegments?.length ?? 0;
    const fullPassDoneCount =
      parsed.fullPassSegments?.filter((s) => s.status === "done").length ?? 0;
    const liveChunks = parsed.liveChunks ?? [];
    const hasUnconfirmedEmpty =
      parsed.fullPassSegments?.some(
        (s) =>
          s.status === "done" &&
          (s.segments?.length ?? 0) === 0 &&
          !s.confirmedEmpty &&
          spanHasLiveActivity(s.span, liveChunks),
      ) ?? false;

    summaries.push({
      recordingId: parsed.recordingId,
      ownerKind: parsed.ownerKind,
      ownerId: parsed.ownerId,
      mode: parsed.mode,
      language: parsed.language,
      durationMs: samplesToMs(parsed.totalSamples),
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
      liveTranscript: assembleLiveTranscript(liveChunks),
      fullPassDoneCount,
      fullPassTotalCount,
      hasPendingFullPass:
        fullPassTotalCount === 0 || fullPassDoneCount < fullPassTotalCount || hasUnconfirmedEmpty,
    });
  }

  return summaries.sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.recordingId.localeCompare(b.recordingId),
  );
}
