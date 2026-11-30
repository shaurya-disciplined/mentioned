function parseLocal(iso: string): Date | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (day) {
    const year = Number(day[1]);
    const month = Number(day[2]);
    const date = Number(day[3]);
    if (!year || !month || !date) return null;
    return new Date(year, month - 1, date);
  }
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function dayInputValue(iso: string): string {
  const date = parseLocal(iso);
  if (!date) return iso.slice(0, 10);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function dayLabel(iso: string): string {
  const date = parseLocal(iso);
  if (!date) return iso.slice(0, 10);
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function shortDayLabel(iso: string): string {
  const date = parseLocal(iso);
  if (!date) return iso.slice(0, 10);
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
  }).format(date);
}

export function timeValue(iso: string): number {
  const date = parseLocal(iso);
  return date ? date.getTime() : 0;
}

export function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function soonestFuture<T extends { at: string; scheduledAt?: string }>(
  items: readonly T[],
  nowIso: string,
): T | null {
  const now = timeValue(nowIso);
  const upcoming = items
    .map((item) => ({ item, when: timeValue(item.scheduledAt ?? item.at) }))
    .filter((row) => row.when >= now)
    .sort((a, b) => a.when - b.when);
  return upcoming[0]?.item ?? null;
}
