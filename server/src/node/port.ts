export function resolvePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 3000;
  if (!/^[0-9]+$/.test(raw.trim())) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }
  const port = Number(raw.trim());
  if (port < 1 || port > 65535) {
    throw new Error("PORT must be an integer from 1 to 65535");
  }
  return port;
}
