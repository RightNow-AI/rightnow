import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ERRORS, type ErrorCode } from "./core/codes.ts";
import { replaceKitFile } from "./kit/record.ts";
import { cacheRoot } from "./kit/uk.ts";

type Env = Record<string, string | undefined>;

/**
 * The last errors of this program on this computer, for `rightnow doctor --report` (machine/report.ts). One is a closed code of
 * core/codes.ts, the command's own words and the minute, and nothing else: no message, no argument, no path. It is sent nowhere.
 */
export interface LastError { code: ErrorCode; command: string; utc: string }
const MOST = 10;
const fileOf = (env: Env): string => join(cacheRoot(env), "rightnow-errors", "last.json");
const COMMAND = /^[a-z][a-z-]*(?: [a-z][a-z-]*)?$/, MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/;

/** The newest last. What does not read as a note of ours is left out. `commands`: the names that this release has, where the reader shows them. */
export function lastErrors(env: Env = process.env, commands?: readonly string[]): LastError[] {
  try {
    const path = fileOf(env), st = lstatSync(path);
    if (!st.isFile() || st.size > 20_000) return [];
    const all: unknown = JSON.parse(readFileSync(path, "utf8"));
    return !Array.isArray(all) ? [] : (all as (Partial<LastError> | null)[]).flatMap(e =>
      typeof e?.code === "string" && Object.hasOwn(ERRORS, e.code) && typeof e.command === "string" && COMMAND.test(e.command) && (!commands || commands.includes(e.command)) && typeof e.utc === "string" && MINUTE.test(e.utc)
        ? [{ code: e.code, command: e.command, utc: e.utc }] : []).slice(-MOST);
  } catch { return []; }
}

/** Keeps one. A line that was typed wrong is none, and a computer without a cache folder gets none for it. A note that cannot be written is no error of its own. */
export function noteError(code: string, command: string, env: Env = process.env, now = new Date()): void {
  if (code === "usage" || command === "uninstall" || !Object.hasOwn(ERRORS, code) || !COMMAND.test(command)) return;
  try {
    const path = fileOf(env), dir = dirname(path);
    if (!lstatSync(dirname(dir)).isDirectory()) return;
    mkdirSync(dir, { mode: 0o700, recursive: true });
    if (!lstatSync(dir).isDirectory()) return;
    replaceKitFile(path, JSON.stringify([...lastErrors(env), { code, command, utc: now.toISOString().slice(0, 16) + "Z" }].slice(-MOST)));
  } catch { /* a full disk, or a folder of somebody else */ }
}
