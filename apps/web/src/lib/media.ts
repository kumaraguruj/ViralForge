import { resolve, sep } from "node:path";

/** Maps URL segments to a file under DATA_DIR; null for anything that would escape it. */
export function resolveMediaPath(dataDir: string, segments: string[]): string | null {
  const root = resolve(dataDir);
  const decoded = segments.map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return "\0";
    }
  });
  if (decoded.some((s) => s === ".." || s.includes("/") || s.includes("\\") || s.includes("\0"))) return null;
  const full = resolve(root, ...decoded);
  return full.startsWith(root + sep) ? full : null;
}
