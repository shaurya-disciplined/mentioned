import { WAV_SAMPLE_RATE_HZ } from "@mentioned/core/contract";
import { MP3_ENCODER_KBPS } from "./mp3-encoder";
import type { Mp3WorkerRequest, Mp3WorkerResponse } from "./mp3-worker";

export type Mp3EncodeFn = (samples: Int16Array, sampleRate?: number, kbps?: number) => Promise<Uint8Array>;

export interface Mp3WorkerHandle {
  encode(samples: Int16Array, sampleRate?: number, kbps?: number): Promise<Uint8Array>;
  terminate(): void;
}

interface PendingJob {
  resolve: (bytes: Uint8Array) => void;
  reject: (err: Error) => void;
}

/**
 * Manages a few dedicated Web Workers (one per segment, up to half the cores) running @breezystack/lamejs using same-origin module URL
 * so CSP worker-src 'self' holds in production builds.
 */
export function createMp3WorkerClient(): Mp3WorkerHandle {
  const poolSize = Math.min(4, Math.max(1, Math.floor((globalThis.navigator?.hardwareConcurrency ?? 2) / 2)));
  const workers: Worker[] = [];
  let nextId = 1;
  let terminated = false;
  const pending = new Map<number, PendingJob>();

  const rejectAll = (reason: string) => {
    for (const job of pending.values()) {
      job.reject(new Error(reason));
    }
    pending.clear();
  };

  const stopWorkers = () => {
    for (const worker of workers.splice(0)) worker.terminate();
  };

  const ensureWorker = (): Worker => {
    if (terminated) {
      throw new Error("MP3 worker was terminated.");
    }
    const existing = workers[nextId % poolSize];
    if (workers.length === poolSize && existing) return existing;
    const instance = new Worker(new URL("./mp3-worker.ts", import.meta.url), {
      type: "module",
    });
    instance.addEventListener("message", (event: MessageEvent<Mp3WorkerResponse>) => {
      const msg = event.data;
      const job = pending.get(msg.id);
      if (!job) return;
      pending.delete(msg.id);
      if (msg.ok) {
        job.resolve(new Uint8Array(msg.mp3Buffer));
      } else {
        job.reject(new Error(msg.message));
      }
    });
    instance.addEventListener("error", () => {
      rejectAll("MP3 encoder worker failed.");
      stopWorkers();
    });
    workers.push(instance);
    return instance;
  };

  return {
    encode(samples: Int16Array, sampleRate = WAV_SAMPLE_RATE_HZ, kbps = MP3_ENCODER_KBPS): Promise<Uint8Array> {
      const instance = ensureWorker();
      const id = nextId;
      nextId += 1;

      const copy = new Int16Array(samples.length);
      copy.set(samples);

      return new Promise<Uint8Array>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        const req: Mp3WorkerRequest = {
          id,
          pcmBuffer: copy.buffer,
          sampleRate,
          kbps,
        };
        instance.postMessage(req, [copy.buffer]);
      });
    },
    terminate() {
      terminated = true;
      rejectAll("MP3 worker terminated.");
      stopWorkers();
    },
  };
}
