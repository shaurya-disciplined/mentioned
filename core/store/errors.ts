export type StoreErrorCode =
  | "storage_unavailable"
  | "storage_corrupted"
  | "transaction_failed"
  | "validation_failed"
  | "not_found";

const DEFAULT_ERROR_MESSAGES: Record<StoreErrorCode, string> = {
  storage_unavailable: "Local storage is unavailable in this browser session.",
  storage_corrupted: "Local data could not be read safely.",
  transaction_failed: "Changes could not be saved. Please try again.",
  validation_failed: "That record is not valid.",
  not_found: "That record was not found.",
};

/**
 * Typed error surfaced by store implementations. Messages are kept generic and
 * never include user health data.
 */
export class StoreError extends Error {
  readonly code: StoreErrorCode;
  readonly cause?: unknown;

  constructor(code: StoreErrorCode, message?: string, cause?: unknown) {
    super(message ?? DEFAULT_ERROR_MESSAGES[code]);
    this.name = "StoreError";
    this.code = code;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

export function isStoreError(err: unknown): err is StoreError {
  return err instanceof StoreError;
}

export function storeError(code: StoreErrorCode, message?: string, cause?: unknown): StoreError {
  return new StoreError(code, message, cause);
}
