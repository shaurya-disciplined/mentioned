import { BRIEF_ITEM_MAX, TEXT_MAX_CHARS } from "@mentioned/core/contract";
import {
  createStoreId,
  truncateSafe,
  type BriefItem,
  type VisitBriefRecord,
  type VisitQuestionRecord,
} from "@mentioned/core/store";
import { BRIEF_AI_ID_PREFIX, BRIEF_EDITED_ID_PREFIX, BRIEF_USER_ID_PREFIX } from "./types";

export const BRIEF_KIND_ORDER: readonly BriefItem["kind"][] = [
  "say_first",
  "since_last_visit",
  "current_medicine",
  "question",
];

export const BRIEF_KIND_LABELS: Record<BriefItem["kind"], string> = {
  say_first: "Say these first",
  since_last_visit: "Since last visit",
  current_medicine: "Current medicines",
  question: "Your questions",
};

export function isUserManagedBriefItem(item: Pick<BriefItem, "id">): boolean {
  return (
    item.id.startsWith(BRIEF_USER_ID_PREFIX) ||
    item.id.startsWith(BRIEF_EDITED_ID_PREFIX)
  );
}

export function createBriefCandidateIds(count = 20): string[] {
  const safeCount = Math.max(1, Math.min(BRIEF_ITEM_MAX, count));
  const ids: string[] = [];
  for (let i = 0; i < safeCount; i += 1) {
    ids.push(createStoreId(BRIEF_AI_ID_PREFIX.slice(0, -1)));
  }
  return ids;
}

export function createUserBriefItem(
  kind: BriefItem["kind"],
  rawText: string,
): BriefItem | null {
  const trimmed = truncateSafe(rawText.replaceAll("\u0000", "").trim(), TEXT_MAX_CHARS);
  if (!trimmed) return null;
  return {
    id: createStoreId(BRIEF_USER_ID_PREFIX.slice(0, -1)),
    kind,
    text: trimmed,
  };
}

export function editBriefItem(
  items: readonly BriefItem[],
  itemId: string,
  newText: string,
): BriefItem[] {
  const trimmed = truncateSafe(newText.replaceAll("\u0000", "").trim(), TEXT_MAX_CHARS);
  if (!trimmed) return items.slice();
  return items.map((item) => {
    if (item.id !== itemId) return item;
    // Preserve user prefix if already user-added; otherwise tag as user-edited so refresh keeps it.
    const nextId = item.id.startsWith(BRIEF_USER_ID_PREFIX) || item.id.startsWith(BRIEF_EDITED_ID_PREFIX)
      ? item.id
      : createStoreId(BRIEF_EDITED_ID_PREFIX.slice(0, -1));
    return {
      ...item,
      id: nextId,
      text: trimmed,
    };
  });
}

export function removeBriefItem(
  items: readonly BriefItem[],
  itemId: string,
): BriefItem[] {
  return items.filter((item) => item.id !== itemId);
}

export function appendBriefItem(
  items: readonly BriefItem[],
  kind: BriefItem["kind"],
  rawText: string,
): { items: BriefItem[]; added: BriefItem | null } {
  if (items.length >= BRIEF_ITEM_MAX) {
    return { items: items.slice(), added: null };
  }
  const created = createUserBriefItem(kind, rawText);
  if (!created) return { items: items.slice(), added: null };
  return {
    items: [...items, created],
    added: created,
  };
}

function normalizedTextKey(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Merges freshly generated AI brief items with existing items and open user questions
 * without ever dropping user-edited items, user-added items, or open visit questions.
 */
export function mergeBriefOnRefresh(input: {
  existingItems: readonly BriefItem[];
  freshAiItems: readonly BriefItem[];
  openQuestions?: readonly VisitQuestionRecord[];
}): BriefItem[] {
  const preservedUserItems = input.existingItems.filter(isUserManagedBriefItem);
  const seenKeys = new Set(preservedUserItems.map((i) => `${i.kind}|${normalizedTextKey(i.text)}`));
  const seenIds = new Set(preservedUserItems.map((i) => i.id));

  const merged: BriefItem[] = [...preservedUserItems];

  for (const q of input.openQuestions ?? []) {
    if (merged.length >= BRIEF_ITEM_MAX) break;
    if (q.status === "answered") continue;
    const text = truncateSafe(q.text.replaceAll("\u0000", "").trim(), TEXT_MAX_CHARS);
    if (!text) continue;
    const key = `question|${normalizedTextKey(text)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const candidateId = seenIds.has(q.id) ? createStoreId(BRIEF_USER_ID_PREFIX.slice(0, -1)) : q.id;
    seenIds.add(candidateId);
    merged.push({
      id: candidateId,
      kind: "question",
      text,
    });
  }

  for (const aiItem of input.freshAiItems) {
    if (merged.length >= BRIEF_ITEM_MAX) break;
    const text = truncateSafe(aiItem.text.replaceAll("\u0000", "").trim(), TEXT_MAX_CHARS);
    if (!text) continue;
    const key = `${aiItem.kind}|${normalizedTextKey(text)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const id = seenIds.has(aiItem.id)
      ? createStoreId(BRIEF_AI_ID_PREFIX.slice(0, -1))
      : aiItem.id;
    seenIds.add(id);
    merged.push({
      id,
      kind: aiItem.kind,
      text,
    });
  }

  return sortBriefItems(merged);
}

/**
 * Ensures open VisitQuestionRecord items for a visit are present in a newly generated brief
 * if the AI brief did not already include them.
 */
export function includeOpenQuestionsInBrief(
  items: readonly BriefItem[],
  questions: readonly VisitQuestionRecord[],
): BriefItem[] {
  const seenKeys = new Set(items.map((i) => `${i.kind}|${normalizedTextKey(i.text)}`));
  const seenIds = new Set(items.map((i) => i.id));
  const out = items.slice();

  for (const q of questions) {
    if (out.length >= BRIEF_ITEM_MAX) break;
    if (q.status === "answered") continue;
    const text = truncateSafe(q.text.replaceAll("\u0000", "").trim(), TEXT_MAX_CHARS);
    if (!text) continue;
    const key = `question|${normalizedTextKey(text)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const id = seenIds.has(q.id) ? createStoreId(BRIEF_USER_ID_PREFIX.slice(0, -1)) : q.id;
    seenIds.add(id);
    out.push({ id, kind: "question", text });
  }

  return sortBriefItems(out);
}

export function sortBriefItems(items: readonly BriefItem[]): BriefItem[] {
  const rank = new Map<BriefItem["kind"], number>(
    BRIEF_KIND_ORDER.map((kind, idx) => [kind, idx]),
  );
  return items.slice().sort((a, b) => (rank.get(a.kind) ?? 99) - (rank.get(b.kind) ?? 99));
}

export function groupBriefItems(
  items: readonly BriefItem[],
): Array<{ kind: BriefItem["kind"]; label: string; items: BriefItem[] }> {
  const sorted = sortBriefItems(items);
  return BRIEF_KIND_ORDER.map((kind) => ({
    kind,
    label: BRIEF_KIND_LABELS[kind],
    items: sorted.filter((item) => item.kind === kind),
  })).filter((group) => group.items.length > 0);
}

export function remapMentionedAfterEdit(
  brief: VisitBriefRecord,
  oldItemId: string,
  newItemId: string,
): VisitBriefRecord["mentionedItems"] {
  if (oldItemId === newItemId) return brief.mentionedItems;
  return brief.mentionedItems.map((m) =>
    m.id === oldItemId ? { ...m, id: newItemId } : m,
  );
}

/**
 * Ensures brief items sent on the wire respect `BRIEF_ITEM_MAX`, unique IDs,
 * and `TEXT_MAX_CHARS` without empty or NUL-containing strings.
 */
export function sanitizeBriefItemsForWire(items: readonly BriefItem[]): BriefItem[] {
  const out: BriefItem[] = [];
  const seenIds = new Set<string>();
  for (const item of items) {
    if (out.length >= BRIEF_ITEM_MAX) break;
    const id = item.id.trim();
    if (!id || seenIds.has(id)) continue;
    const text = truncateSafe(item.text.replaceAll("\u0000", "").trim(), TEXT_MAX_CHARS);
    if (!text) continue;
    seenIds.add(id);
    out.push({ id, kind: item.kind, text });
  }
  return out;
}
