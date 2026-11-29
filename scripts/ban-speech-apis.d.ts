export function findViolations(text: string): string[];

export function scanListed(
  entries: readonly { rel: string; text: string }[],
): { file: string; hits: string[] }[];

export function scanFiles(
  files: readonly { rel: string; abs: string }[],
): { file: string; hits: string[] }[];

export function bundleFiles(distDir: string, requireDist: boolean): { rel: string; abs: string }[];

export function scanTrackedTree(options: {
  requireDist: boolean;
}): { file: string; hits: string[] }[];
