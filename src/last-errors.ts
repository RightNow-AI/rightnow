import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { privatePlace } from "./auth/store.ts";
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
const folder = (env: Env): string => join(cacheRoot(env), "rightnow-errors");
const notes = (dir: string) => readdirSync(dir).filter(name => /^last-\d{13}-[a-f0-9]{16}\.json$/.test(name)).sort();
const COMMAND = /^[a-z][a-z-]*(?: [a-z][a-z-]*)?$/, MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/;

function read(path: string, list = false): LastError[] {
  try {
    const st = lstatSync(path);
    if (!st.isFile() || st.nlink !== 1 || st.size > 20_000) return [];
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    const all = list ? value : [value];
    return !Array.isArray(all) ? [] : (all as (Partial<LastError> | null)[]).flatMap(e =>
      typeof e?.code === "string" && Object.hasOwn(ERRORS, e.code) && typeof e.command === "string" && COMMAND.test(e.command) &&
        typeof e.utc === "string" && MINUTE.test(e.utc) && Number.isFinite(Date.parse(e.utc))
        ? [{ code: e.code, command: e.command, utc: e.utc }] : []).slice(-MOST);
  } catch { return []; }
}

const ready = (dir: string) => privatePlace(dir, name => name === "last.json" && read(join(dir, name), true).length > 0);
/** A repeat after an interrupted move gets the same names, even for identical notes. */
function takeOver(dir: string, writable = false): Map<string, LastError> {
  const old = join(dir, "last.json"), previous = read(old, true);
  const legacy = new Map(previous.map((e, i) => [`last-${String(Date.parse(e.utc)).padStart(13, "0")}-${String(i).padStart(16, "0")}.json`, e] as const));
  if (!legacy.size) return legacy;
  try {
    if (!writable && !ready(dir)) return legacy;
    for (const [name, e] of legacy) {
      const file = join(dir, name);
      if (!existsSync(file)) replaceKitFile(file, JSON.stringify(e));
      else if (JSON.stringify(read(file)[0]) !== JSON.stringify(e)) return legacy;
    }
    if (JSON.stringify(read(old, true)) === JSON.stringify(previous)) rmSync(old, { force: true });
  } catch { /* a read can still use the old notes */ }
  return legacy;
}

/** Each writer publishes one complete note. Only notes with ten newer neighbours can go. */
export function lastErrors(env: Env = process.env, commands?: readonly string[]): LastError[] {
  try {
    const dir = folder(env);
    if (!lstatSync(dir).isDirectory()) return [];
    const old = takeOver(dir);
    const names = [...new Set([...old.keys(), ...notes(dir)])].sort().slice(-MOST);
    return names.flatMap(name => old.get(name) ?? read(join(dir, name))).filter(e => !commands || commands.includes(e.command));
  } catch { return []; }
}

/** Keeps one. A line that was typed wrong is none, and a computer without a cache folder gets none for it. A note that cannot be written is no error of its own. */
export function noteError(code: string, command: string, env: Env = process.env, now = new Date()): void {
  if (code === "usage" || command === "uninstall" || !Object.hasOwn(ERRORS, code) || !COMMAND.test(command)) return;
  try {
    const dir = folder(env);
    if (!lstatSync(dirname(dir)).isDirectory() || !ready(dir)) return;
    const path = join(dir, `last-${now.getTime()}-${randomBytes(8).toString("hex")}.json`);
    replaceKitFile(path, JSON.stringify({ code, command, utc: now.toISOString().slice(0, 16) + "Z" }));
    takeOver(dir, true);
    for (const name of notes(dir).slice(0, -MOST)) rmSync(join(dir, name), { force: true });
  } catch { /* a full disk, or a folder of somebody else */ }
}
