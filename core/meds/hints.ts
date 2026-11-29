// core/meds/hints.ts
// Vocabulary export for speech-to-text (STT) hints.
// No DOM, no browser APIs, no network, no runtime dependencies.

import { STT_HINTS } from './data/index.js';

export interface GetSttHintsOptions {
  limit?: number;
  minLength?: number;
}

/**
 * Get curated speech-to-text hint vocabulary containing Indian brand names,
 * active generic ingredients, and common clinical aliases.
 */
export function getSttHints(options?: GetSttHintsOptions): string[] {
  let list = STT_HINTS;
  if (options?.minLength && options.minLength > 0) {
    const min = options.minLength;
    list = list.filter((h) => h.length >= min);
  }
  if (options?.limit && options.limit > 0) {
    list = list.slice(0, options.limit);
  }
  return list;
}
