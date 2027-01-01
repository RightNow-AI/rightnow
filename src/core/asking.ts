import { createHash, randomBytes } from "node:crypto";
import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";

/**
 * A yes that a coding agent brings from its person. The first call gives the question and a code: made of the question and
 * of a number that this computer drew for that one asking. So nobody can reckon a code from the question alone, a changed
 * question asks again, and the number is gone once the yes was used. `file` holds the number while an asking is open: for a
 * day, so that a code which lies in an old conversation opens nothing.
 */
export const CODE = /^[0-9a-f]{64}$/;
const OPEN_MS = 24 * 3_600_000;
/** The number of the asking that is open here, or a new one. A start after a crash finds it again, within the day. */
export function askingOf(file: string, now: number = Date.now()): string {
  try { const kept = readFileSync(file, "utf8"); if (CODE.test(kept) && Math.abs(now - statSync(file).mtimeMs) < OPEN_MS) return kept; } catch { /* None is open. */ }
  const made = randomBytes(32).toString("hex");
  writeFileSync(file, made, { mode: 0o600 });
  return made;
}
export const codeOf = (asking: string, question: string): string => createHash("sha256").update(`${asking}\n${question}`).digest("hex");
/** Whether that number is still the one of the asking that is open: somebody who takes a yes back takes it away. */
export const stillOpen = (file: string, asking: string): boolean => { try { return readFileSync(file, "utf8") === asking; } catch { return false; } };
/** When that number was drawn, so no yes with it is older. Null: none is open. A number that was moved keeps its moment. */
export const askedWhen = (file: string): number | null => { try { return statSync(file).mtimeMs; } catch { return null; } };
/** The same, and null also where that asking is over by its age. */
export const askedSince = (file: string, now: number = Date.now()): number | null => { const at = askedWhen(file); return at !== null && Math.abs(now - at) < OPEN_MS ? at : null; };
export const usedUp = (file: string): void => rmSync(file, { force: true });
