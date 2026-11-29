/**
 * Turn a URL pathname into a relative path that cannot escape the static root.
 * Returns null when the path is unsafe. An empty string means the site root.
 */
export function safeRelativePath(urlPath: string): string | null {
  if (urlPath === "") return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/")) return null;
  if (decoded.includes("\0") || decoded.includes("\\")) return null;

  const out: string[] = [];
  for (const segment of decoded.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") return null;
    if (segment.startsWith(".")) return null;
    if (segment.includes(":") || segment.includes("\0")) return null;
    out.push(segment);
  }
  return out.join("/");
}
