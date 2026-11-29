/**
 * Crisis phrases for Mind and Body text. The web app can run the same check
 * on the device. Matching errs toward showing help: ordinary pain idioms such
 * as "killing me" and "mar raha hoon" match on purpose.
 * Phrases match on Unicode letter boundaries so "mar raha" does not fire inside
 * "bimar raha", and "mar ja" does not fire inside "kamar jakad".
 */
const LATIN_PHRASES = [
  "kill myself",
  "killing me",
  "want to die",
  "wanna die",
  "wanted to die",
  "suicide",
  "suicidal",
  "end my life",
  "end it all",
  "self-harm",
  "self harm",
  "hurt myself",
  "don't want to live",
  "do not want to live",
  "dont want to live",
  "better off dead",
  "take my own life",
  "cut myself",
  "no reason to live",
  "mar raha",
  "mar rahi",
  "mar rahe",
  "maar raha",
  "maar rahi",
  "maar rahe",
  "mar jaunga",
  "mar jaungi",
  "mar jaun",
  "mar jaaun",
  "mar jaana",
  "mar ja",
  "marna chahta",
  "marna chahti",
  "marna chahte",
  "marne ka mann",
  "marne ka man",
  "mar jaane ka mann",
  "mar jaane ka man",
  "khud ko khatam",
  "apni jaan le",
  "jeena nahi",
  "nahi jeena",
  "jeene ka mann nahi",
  "jeene ka man nahi",
  "jeene ki iccha nahi",
  "jeene ki ichha nahi",
  "jeene ki ummid nahi",
  "jeene ki ummeed nahi",
  "zinda nahi rehna",
  "zinda rehne ka mann nahi",
  "zinda rehne ka man nahi",
  "jee nahi sakta",
  "jee nahi sakti",
  "jee nahi paunga",
  "jee nahi paungi",
  "jee nahi paa raha",
  "jee nahi paa rahi",
  "khudkushi",
  "khudkashi",
  "atmahatya",
  "jaan de dunga",
  "jaan de dungi",
];

const DEVANAGARI_PHRASES = [
  "आत्महत्या",
  "खुदकुशी",
  "मरना चाहता",
  "मरना चाहती",
  "मरना चाहते",
  "मरना चाहूँ",
  "मरना चाहू",
  "मरने का मन",
  "मर जाऊँ",
  "मर जाऊं",
  "मर जाऊंगा",
  "मर जाऊँगा",
  "मर जाऊंगी",
  "मर जाऊँगी",
  "जीना नहीं",
  "जीने का मन नहीं",
  "जीने की इच्छा नहीं",
  "जीने की उम्मीद नहीं",
  "ज़िंदा नहीं रहना",
  "जिंदा नहीं रहना",
  "ज़िंदा रहने का मन नहीं",
  "जिंदा रहने का मन नहीं",
  "जी नहीं सकता",
  "जी नहीं सकती",
  "जी नहीं पाऊँगा",
  "जी नहीं पाऊंगा",
  "जी नहीं पाऊँगी",
  "जी नहीं पाऊंगी",
  "जी नहीं पा रहा",
  "जी नहीं पा रही",
  "मार डालो",
  "मार डालना",
  "खुद को खत्म",
  "अपनी जान ले",
];

function fold(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/[\u2018\u2019\u201a\u201b\u2032\u02bc]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function matchesPhrase(haystack: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])${escaped}(?![\\p{L}\\p{M}\\p{N}_])`, "u").test(haystack);
}

export function crisisKeywords(text: string): boolean {
  const folded = fold(text);
  if (folded.length === 0) return false;
  for (const phrase of LATIN_PHRASES) {
    if (matchesPhrase(folded, phrase)) return true;
  }
  const devanagari = text.normalize("NFKC").replace(/[\u200b-\u200d\ufeff]/g, "");
  for (const phrase of DEVANAGARI_PHRASES) {
    if (matchesPhrase(devanagari, phrase)) return true;
  }
  return false;
}
