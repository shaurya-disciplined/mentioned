// core/meds/mentions.ts
// Clinical transcript mention finder sharing exact matching rules with resolver.ts.
// Fast single-pass token scanner (< 5ms on 5,000-char transcripts).
// No DOM, no browser APIs, no network, no runtime dependencies.

import type { Mention } from './types.js';
import {
  DEVANAGARI_FAMILY_MAP,
  IGNORED_FORM_UNIT_WORDS,
  KNOWN_FAMILY_WORDS,
  KNOWN_GENERIC_FIRST_WORDS,
  ORDINARY_WORD_GUARDS,
  normalizeDevanagariDigits,
  resolveMedicine,
} from './resolver.js';

interface TextToken {
  text: string;
  lower: string;
  start: number;
  end: number;
}

const TOKEN_REGEX = /[\p{L}\p{M}\p{N}]+(?:\.[\p{N}]+)*/gu;
const JOINABLE_GAP_REGEX = /^[\s\-/]+$/;

// Non-medicine prose words that may follow a family word (or appear uppercase/hyphens)
// and must never be treated as a pharmaceutical suffix/variant token.
const PROSE_NON_VARIANT_WORDS = new Set([
  'a', 'i', 'in', 'on', 'at', 'by', 'of', 'or', 'to', 'as', 'is', 'it', 'an',
  'if', 'so', 'no', 'he', 'me', 'my', 'we', 'up', 'do', 'for', 'and', 'the',
  'was', 'are', 'but', 'not', 'you', 'she', 'her', 'his', 'our', 'can', 'had',
  'has', 'have', 'with', 'from', 'that', 'this', 'when', 'then', 'than', 'only',
  'also', 'just', 'once', 'more', 'some', 'such', 'well', 'been', 'will',
  'ka', 'ki', 'ke', 'ko', 'se', 'me', 'ne', 'par', 'aur', 'hai', 'ho', 'tha', 'thi',
]);

const KNOWN_PHARMA_VARIANT_WORDS = new Set([
  'plus', 'forte', 'extra', 'advance', 'max', 'ultra', 'duo', 'rapid',
  'junior', 'kid', 'kids', 'regular', 'new', 'gold', 'activ', 'active', 'aqua',
  'd', 'dsr', 'sr', 'cr', 'er', 'mr', 'xr', 'dr', 'ir', 'pr', 'od', 'xl',
  'h', 'am', 'at', 'av', 'gp', 'cv', 'tz', 'rf', 'lc', 'xt', 'rd', 'md',
  'dt', 'th', 'sp', 'ls', 'p', 'm', 'z', 'a', 'l',
]);

function isTriggerStart(tokens: TextToken[], idx: number): boolean {
  const tok = tokens[idx];
  if (!tok) return false;

  if (
    KNOWN_FAMILY_WORDS.has(tok.lower) ||
    KNOWN_GENERIC_FIRST_WORDS.has(tok.lower) ||
    DEVANAGARI_FAMILY_MAP.has(tok.text)
  ) {
    return true;
  }

  // Allow leading form word (e.g. "tablet Dolo 650") only when followed by a trigger word
  if (IGNORED_FORM_UNIT_WORDS.has(tok.lower) && idx + 1 < tokens.length) {
    const nextTok = tokens[idx + 1];
    if (
      nextTok &&
      (KNOWN_FAMILY_WORDS.has(nextTok.lower) ||
        KNOWN_GENERIC_FIRST_WORDS.has(nextTok.lower) ||
        DEVANAGARI_FAMILY_MAP.has(nextTok.text))
    ) {
      return true;
    }
  }

  return false;
}

function isLikelyUnresolvedVariantContinuation(gap: string, tok: TextToken): boolean {
  if (PROSE_NON_VARIANT_WORDS.has(tok.lower)) return false;
  if (IGNORED_FORM_UNIT_WORDS.has(tok.lower)) return false;
  if (/^\d+(?:\.\d+)?$/.test(normalizeDevanagariDigits(tok.lower))) return false;

  // Hyphenated suffix directly attached to brand family (e.g. "Telma-XY", "Rantac-D")
  if (gap.includes('-')) return true;

  // Explicit pharmaceutical suffix keyword or short uppercase code (e.g. "Rantac D", "Cipcal XT")
  if (KNOWN_PHARMA_VARIANT_WORDS.has(tok.lower)) return true;
  if (/^[A-Z]{1,4}$/.test(tok.text)) return true;

  return false;
}

const MENTION_FREQUENCY_STOPS = new Set([
  'once', 'twice', 'thrice', 'daily', 'roz', 'रोज', 'रोज़',
  'time', 'times', 'baar', 'bar', 'dafa', 'martaba', 'बार', 'दफा', 'मर्तबा',
]);

const MENTION_COUNT_WORDS = new Set([
  'tablet', 'tablets', 'tab', 'tabs', 'capsule', 'capsules', 'cap', 'caps',
  'goli', 'goliyan', 'golian', 'pill', 'pills', 'drop', 'drops', 'puff', 'puffs',
  'spoon', 'spoons', 'chamach', 'chammach', 'sachet', 'sachets',
  'गोली', 'गोलियां', 'गोलियाँ', 'टैबलेट', 'कैप्सूल', 'चम्मच', 'बूंद', 'बूंदें',
  'time', 'times', 'baar', 'bar', 'dafa', 'martaba', 'बार', 'दफा', 'मर्तबा',
]);

const MENTION_NUMBER_WORDS = new Set([
  'one', 'two', 'three', 'four', 'five', 'six', 'half', 'quarter',
  'ek', 'do', 'teen', 'char', 'chaar', 'paanch', 'panch', 'aadhi', 'aadha', 'adha', 'adhi',
  'एक', 'दो', 'तीन', 'चार', 'पांच', 'पाँच', 'आधी', 'आधा',
]);

function startsCountOrFrequencyInTranscript(tokens: TextToken[], idx: number): boolean {
  const cur = tokens[idx];
  if (!cur) return false;
  if (MENTION_FREQUENCY_STOPS.has(cur.lower)) return true;
  const next = tokens[idx + 1];
  if (!next) return false;
  const asciiCur = normalizeDevanagariDigits(cur.lower);
  if (/^\d+(?:\.\d+)?$/.test(asciiCur)) {
    const val = Number(asciiCur);
    if (MENTION_COUNT_WORDS.has(next.lower)) {
      const isPluralOrFreq =
        next.lower.endsWith('s') ||
        next.lower === 'goliyan' ||
        next.lower === 'golian' ||
        next.lower === 'गोलियां' ||
        next.lower === 'गोलियाँ' ||
        MENTION_FREQUENCY_STOPS.has(next.lower);
      if (isPluralOrFreq || (Number.isFinite(val) && val <= 6)) return true;
    }
  }
  if (MENTION_NUMBER_WORDS.has(cur.lower) && MENTION_COUNT_WORDS.has(next.lower)) {
    return true;
  }
  return false;
}

/**
 * Scan a clinical transcript for mentions of known brands, generics,
 * ambiguous brand families ("Telma", "टेल्मा", "Zerodol"), and unresolved
 * variant words on known families ("Rantac D", "Pantocid D").
 *
 * Ordinary standalone words ("pan", "can", "pain", "nice") remain unmatched.
 */
export function findMentions(text: string): Mention[] {
  if (!text || typeof text !== 'string') return [];

  const tokens: TextToken[] = [];
  TOKEN_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_REGEX.exec(text)) !== null) {
    tokens.push({
      text: m[0],
      lower: m[0].toLowerCase(),
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  const mentions: Mention[] = [];
  let i = 0;

  while (i < tokens.length) {
    if (!isTriggerStart(tokens, i)) {
      i++;
      continue;
    }

    const startTok = tokens[i];
    if (!startTok) {
      i++;
      continue;
    }

    // Collect up to 4 contiguous tokens joined only by spaces, hyphens, or slashes,
    // stopping before count/frequency phrases so prose like "Dolo 650 twice daily" keeps matchedText = "Dolo 650".
    const maxEnd = Math.min(tokens.length - 1, i + 4);
    let maxValidEnd = i;
    for (let j = i + 1; j <= maxEnd; j++) {
      const prevTok = tokens[j - 1];
      const curTok = tokens[j];
      if (!prevTok || !curTok) break;
      const gap = text.slice(prevTok.end, curTok.start);
      if (!JOINABLE_GAP_REGEX.test(gap)) break;
      if (startsCountOrFrequencyInTranscript(tokens, j)) break;
      maxValidEnd = j;
    }

    // Also evaluate 2-token unresolved variant candidate (e.g. "Rantac D") if applicable
    let bestMention: Mention | null = null;
    let bestTokenEnd = i;

    for (let j = maxValidEnd; j >= i; j--) {
      const endTok = tokens[j];
      if (!endTok) continue;

      const spanText = text.slice(startTok.start, endTok.end);
      const trimmedLower = spanText.toLowerCase().trim();
      if (trimmedLower.length < 3 || ORDINARY_WORD_GUARDS.has(trimmedLower)) {
        continue;
      }

      const resolved = resolveMedicine(spanText, { mode: 'mention' });

      // 1. Exact or alias match (product or generic or uniform family or variant without strength)
      if (resolved.confidence === 'exact' || resolved.confidence === 'alias') {
        const id = resolved.brand?.id ?? resolved.generic?.id ?? resolved.familyName ?? trimmedLower;
        const kind: Mention['kind'] = resolved.generic ? 'generic' : resolved.brand ? 'brand' : 'brand_family';
        bestMention = {
          matchedText: spanText,
          id,
          name: resolved.matchedName ?? spanText,
          kind,
          start: startTok.start,
          end: endTok.end,
          confidence: resolved.confidence,
          ingredients: resolved.ingredients,
          ...(resolved.strengthMismatch ? { strengthMismatch: true } : {}),
          ...(resolved.statedStrengths ? { statedStrengths: resolved.statedStrengths } : {}),
          ...(resolved.familyName ? { familyName: resolved.familyName } : {}),
        };
        bestTokenEnd = j;
        break;
      }

      // 2. Ambiguous mixed brand family mention (e.g. "Telma", "टेल्मा", "Zerodol", "Allegra")
      if (
        resolved.confidence === 'fuzzy' &&
        resolved.ambiguousFamily &&
        resolved.candidates &&
        resolved.candidates.length > 0
      ) {
        bestMention = {
          matchedText: spanText,
          id: resolved.familyName ?? trimmedLower,
          name: spanText,
          kind: 'brand_family',
          start: startTok.start,
          end: endTok.end,
          confidence: 'ambiguous',
          ingredients: [],
          candidates: resolved.candidates,
          ...(resolved.familyName ? { familyName: resolved.familyName } : {}),
        };
        bestTokenEnd = j;
        break;
      }

      // 3. Unresolved family + unknown variant word(s) (e.g. "Rantac D", "Pantocid D", "Telma AM Extra")
      if (resolved.unresolvedVariant && j >= i + 1) {
        let allContinuationValid = true;
        for (let k = i + 1; k <= j; k++) {
          const prevTok = tokens[k - 1];
          const curTok = tokens[k];
          if (!prevTok || !curTok) {
            allContinuationValid = false;
            break;
          }
          const gap = text.slice(prevTok.end, curTok.start);
          const isNumericOrForm =
            /^\d+(?:\.\d+)?$/.test(normalizeDevanagariDigits(curTok.lower)) ||
            IGNORED_FORM_UNIT_WORDS.has(curTok.lower);
          if (!isNumericOrForm && !isLikelyUnresolvedVariantContinuation(gap, curTok)) {
            allContinuationValid = false;
            break;
          }
        }
        if (allContinuationValid) {
          bestMention = {
            matchedText: spanText,
            id: resolved.familyName ?? trimmedLower,
            name: spanText,
            kind: 'brand_family',
            start: startTok.start,
            end: endTok.end,
            confidence: 'unresolved',
            unresolvedVariant: true,
            ingredients: [],
            ...(resolved.familyName ? { familyName: resolved.familyName } : {}),
          };
          bestTokenEnd = j;
          break;
        }
      }
    }

    if (bestMention) {
      mentions.push(bestMention);
      i = bestTokenEnd + 1;
    } else {
      i++;
    }
  }

  return mentions;
}
