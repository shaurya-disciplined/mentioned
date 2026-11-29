export type Ledger = {
  day: string;
  spent: number;
  reserved: number;
  reservations: Record<string, number>;
  hits: Record<string, number[]>;
  seq: number;
};

export type TakeOutcome =
  | { ok: true }
  | { ok: false; retryAfterSeconds: number };

export type ReserveOutcome =
  | { ok: true; id: string }
  | { ok: false; retryAfterSeconds: number };

const WINDOW_MS = 60_000;
const MAX_IPS = 500;

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function secondsUntilUtcMidnight(now: number): number {
  const date = new Date(now);
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
  return Math.max(1, Math.min(86_400, Math.ceil((next - now) / 1000)));
}

export function emptyLedger(now: number): Ledger {
  return { day: utcDay(now), spent: 0, reserved: 0, reservations: {}, hits: {}, seq: 0 };
}

export function toMicros(usd: number): number {
  if (!Number.isFinite(usd) || usd <= 0) return 0;
  return Math.ceil(usd * 1_000_000);
}

function roll(ledger: Ledger, now: number): Ledger {
  const day = utcDay(now);
  if (ledger.day === day) return ledger;
  return emptyLedger(now);
}

function pruneHits(hits: Record<string, number[]>, now: number): Record<string, number[]> {
  const next: Record<string, number[]> = {};
  for (const [ip, stamps] of Object.entries(hits)) {
    const fresh = stamps.filter((stamp) => now - stamp < WINDOW_MS);
    if (fresh.length > 0) next[ip] = fresh;
  }
  const ips = Object.keys(next);
  if (ips.length <= MAX_IPS) return next;
  const ranked = ips.sort((left, right) => {
    const leftLast = next[left]?.at(-1) ?? 0;
    const rightLast = next[right]?.at(-1) ?? 0;
    return leftLast - rightLast;
  });
  for (const ip of ranked.slice(0, ips.length - MAX_IPS)) delete next[ip];
  return next;
}

export function takeOn(ledger: Ledger, ip: string, limit: number, now: number): { ledger: Ledger; result: TakeOutcome } {
  const current = roll(ledger, now);
  const hits = pruneHits(current.hits, now);
  const mine = hits[ip] ?? [];
  if (mine.length >= limit) {
    const oldest = mine[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.min(86_400, Math.ceil((oldest + WINDOW_MS - now) / 1000)));
    return { ledger: { ...current, hits }, result: { ok: false, retryAfterSeconds } };
  }
  const nextMine = [...mine, now];
  return {
    ledger: { ...current, hits: { ...hits, [ip]: nextMine } },
    result: { ok: true },
  };
}

export function reserveOn(
  ledger: Ledger,
  usd: number,
  budgetUsd: number,
  now: number,
): { ledger: Ledger; result: ReserveOutcome } {
  const current = roll(ledger, now);
  const retryAfterSeconds = secondsUntilUtcMidnight(now);
  if (budgetUsd <= 0) return { ledger: current, result: { ok: false, retryAfterSeconds } };
  const need = Math.max(1, toMicros(usd));
  const cap = toMicros(budgetUsd);
  if (current.spent + current.reserved + need > cap) {
    return { ledger: current, result: { ok: false, retryAfterSeconds } };
  }
  const seq = current.seq + 1;
  const id = `${current.day}:${seq}`;
  return {
    ledger: {
      ...current,
      seq,
      reserved: current.reserved + need,
      reservations: { ...current.reservations, [id]: need },
    },
    result: { ok: true, id },
  };
}

export function settleOn(ledger: Ledger, id: string, usd: number, now: number): Ledger {
  const current = roll(ledger, now);
  if (current.day !== ledger.day) return current;
  const reserved = current.reservations[id];
  if (reserved === undefined) return current;
  const rest = { ...current.reservations };
  delete rest[id];
  const actual = Math.max(0, toMicros(usd));
  return {
    ...current,
    reserved: Math.max(0, current.reserved - reserved),
    spent: current.spent + actual,
    reservations: rest,
  };
}
