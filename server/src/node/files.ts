import { readFileSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import type { Asset, StaticHost } from "../app";
import { safeRelativePath } from "../safe-path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};

export function contentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return TYPES[ext] ?? "application/octet-stream";
}

export function resolveInside(root: string, relativePath: string): string | null {
  if (relativePath === "") return null;
  const full = path.resolve(root, relativePath);
  const relative = path.relative(root, full);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return full;
}

function staysInside(rootReal: string, fileReal: string): boolean {
  const fromRoot = path.relative(rootReal, fileReal);
  return fromRoot !== "" && !fromRoot.startsWith("..") && !path.isAbsolute(fromRoot);
}

export async function readPublishedAsset(webDist: string, urlPath: string): Promise<Asset | null> {
  const relative = safeRelativePath(urlPath);
  if (relative === null || relative === "" || relative === "index.html") return null;
  const full = resolveInside(webDist, relative);
  if (full === null) return null;
  try {
    const rootReal = await realpath(webDist);
    const fileReal = await realpath(full);
    if (!staysInside(rootReal, fileReal)) return null;
    const data = await readFile(fileReal);
    return { body: new Uint8Array(data), type: contentType(fileReal) };
  } catch {
    return null;
  }
}

export function createStaticHost(webDist: string): StaticHost {
  const indexPath = path.join(webDist, "index.html");
  let indexHtml: Buffer;
  try {
    indexHtml = readFileSync(indexPath);
  } catch {
    throw new Error("Built web app is missing. Run npm run build before npm start.");
  }
  return {
    indexHtml: new Uint8Array(indexHtml),
    readAsset: (urlPath) => readPublishedAsset(webDist, urlPath),
  };
}
