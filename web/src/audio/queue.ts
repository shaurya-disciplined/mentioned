import type { ApiError } from "@mentioned/core/contract";
import type { ApiResult } from "../api/client";
import { isAbortError } from "./errors";

export type SleepFn = (ms: number, signal?: AbortSignal) => Promise<void>;

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
  }
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface RetryPolicy {
  maxRetries: number;
  baseBackoffMs: number;
  maxRetryDelayMs: number;
  sleep: SleepFn;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxRetries: 2,
  baseBackoffMs: 500,
  maxRetryDelayMs: 60_000,
  sleep: defaultSleep,
};

export async function runWithRetry<T>(
  operation: (attempt: number) => Promise<ApiResult<T>>,
  options?: {
    signal?: AbortSignal;
    policy?: Partial<RetryPolicy>;
    onAttempt?: (attempt: number) => void;
  },
): Promise<{ result: ApiResult<T>; attempts: number }> {
  const policy: RetryPolicy = { ...DEFAULT_RETRY_POLICY, ...options?.policy };
  let attempts = 0;

  while (true) {
    if (options?.signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }
    attempts += 1;
    options?.onAttempt?.(attempts);

    const result = await operation(attempts);
    if (result.ok) {
      return { result, attempts };
    }

    const err: ApiError = result.error;
    if (err.code !== "ai_busy" || attempts > policy.maxRetries) {
      return { result, attempts };
    }

    let delayMs: number;
    if (err.retryAfterSeconds !== undefined) {
      delayMs = err.retryAfterSeconds * 1000;
      if (delayMs > policy.maxRetryDelayMs) {
        return { result, attempts };
      }
    } else {
      delayMs = Math.min(policy.maxRetryDelayMs, policy.baseBackoffMs * 2 ** (attempts - 1));
    }

    try {
      await policy.sleep(delayMs, options?.signal);
    } catch (sleepErr) {
      if (isAbortError(sleepErr)) throw sleepErr;
      return { result, attempts };
    }
  }
}

export class BoundedQueue {
  private readonly concurrency: number;
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(concurrency = 2) {
    this.concurrency = Math.max(1, Math.floor(concurrency));
  }

  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    if (this.active >= this.concurrency) {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          const idx = this.waiting.indexOf(start);
          if (idx >= 0) this.waiting.splice(idx, 1);
          reject(new DOMException("The operation was aborted.", "AbortError"));
        };
        const start = () => {
          signal?.removeEventListener("abort", onAbort);
          resolve();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        this.waiting.push(start);
      });
    }

    if (signal?.aborted) {
      this.releaseNext();
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.releaseNext();
    }
  }

  private releaseNext(): void {
    const next = this.waiting.shift();
    if (next) next();
  }
}
