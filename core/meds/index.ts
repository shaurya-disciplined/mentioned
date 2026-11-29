// core/meds/index.ts
// Unified public entry point for Mentioned medicine library.
// Pure TypeScript domain logic: no DOM, no browser APIs, no network, no runtime dependencies.

export * from './types.js';
export * from './resolver.js';
export * from './clash.js';
export * from './mentions.js';
export * from './hints.js';
export { BRANDS, GENERICS, INTERACTIONS, STT_HINTS } from './data/index.js';
