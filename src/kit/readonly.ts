import { chmodSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * A step kit is used from the person's own Python, and Python puts files of its own beside what it imports. A kit's folder
 * holds its own files alone, so such a kit would be refused after its first use. In a folder without the right to write
 * nothing lands by accident. It guards against no one: whoever owns the folder can take the right back. Windows has no such
 * right on a folder, and a drive that keeps none keeps none.
 */
export const canClose = process.platform !== "win32";

function folders(dir: string): string[] {
  const inner = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).flatMap((e) => folders(join(dir, e.name)));
  return [...inner, dir];
}
const each = (dir: string, mode: number): void => {
  try { for (const at of folders(dir)) chmodSync(at, mode); } catch { /* A drive without such rights: the check of the folder still names what lands there. */ }
};

/** After a pull: read and enter, for whoever could before. */
export const closeKit = (dir: string, shared = false): void => { if (canClose) each(dir, shared ? 0o555 : 0o500); };
/** Before a kit is moved aside or taken away: its owner may write again, so the folder can be removed like any other. */
export const openKitFolders = (dir: string, shared = false): void => { if (canClose) each(dir, shared ? 0o755 : 0o700); };
/** One file of this CLI's own at the top of a closed kit: open for that moment alone. */
export function whileOpen<T>(dir: string, mode: number, fn: () => T): T {
  if (!canClose || (mode & 0o200) !== 0) return fn();
  chmodSync(dir, mode | 0o200);
  try { return fn(); } finally { chmodSync(dir, mode); }
}
