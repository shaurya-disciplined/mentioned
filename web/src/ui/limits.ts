// Typed-text limits for this demo build. They keep every text box short so the
// prototype stays fast and its AI costs stay predictable. Spoken words are not
// limited here; voice is the main way in.
export const DEMO_SHORT_TEXT_MAX = 100;
export const DEMO_LONG_TEXT_MAX = 600;
export const DEMO_WORDS_TEXT_MAX = 1500;

export function demoLimitMessage(max: number): string {
  return `Demo limit: ${max.toLocaleString("en-IN")} characters. The full version will take longer text.`;
}
