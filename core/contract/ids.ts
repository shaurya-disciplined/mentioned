/** True when every id is in `allowed` and none is repeated. */
export function idsAreSubset(ids: readonly string[], allowed: ReadonlySet<string>): boolean {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id) || !allowed.has(id)) return false;
    seen.add(id);
  }
  return true;
}

export function idSet(items: readonly { id: string }[]): Set<string> {
  return new Set(items.map((item) => item.id));
}
