import { readFileSync } from "node:fs";
import { join } from "node:path";
import { uniqueNames } from "./contract.ts";
import type { StepList } from "./manifest.ts";

/**
 * What a step kit's other JSON files are held to before anything of it runs. RightNow's own check reads them, and a person
 * can: so both have to see the same. The words by which the check starts the original stand in one of them.
 */
const FILE = "check.json", MOST = 64 * 1024 * 1024;
/** A way up in a path, wherever it stands in a word. */
const UP = /(?:^|[/\\=:,"'\s])\.\.(?:[/\\]|$)/;
const strings = (v: unknown): string[] => typeof v === "string" ? [v] : typeof v !== "object" || v === null ? [] : Object.values(v).flatMap(strings);
const row = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null);

/** Why the original's start is none, or null. It never names the kit's own folder, or the kit would be held to itself. It says where it listens: an engine's own choice can be every address of the machine. */
function startProblem(server: unknown): string | null {
  const words = row(server)?.words;
  if (!Array.isArray(words) || words.length < 1 || !words.every(w => typeof w === "string")) return "how.server.words";
  const host = words.flatMap((w: string, i) => w === "--host" ? [words[i + 1]] : w.startsWith("--host=") ? [w.slice(7)] : []);
  return words.some((w: string) => w.includes("{folder}")) || host.length !== 1 || host[0] !== "127.0.0.1" ? "how.server.words" : null;
}

const LOOK = ["beside", "level", "kit_bytes"] as const;
const wholeTo = (v: unknown, most: number): boolean => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= most;

/**
 * What the look beside a server that runs already goes by: how many requests it sends at the most, how far the original's
 * own answers lay from the exact ones (two sizes and a count), and how much memory the kit's own server holds, null where
 * nobody could say it. A kit says all three or none. The name of the one that is wrong, or null.
 */
function lookProblem(how: Record<string, unknown>): string | null {
  const level = row(how.level);
  if (!wholeTo(how.beside, 1_000_000)) return "how.beside";
  if (!level || Object.keys(level).sort().join() !== "rms,worst,wrong" || !Object.values(level).every(v => typeof v === "number" && Number.isFinite(v) && v >= 0) || !Number.isSafeInteger(level.wrong)) return "how.level";
  return how.kit_bytes === null || wholeTo(how.kit_bytes, 2 ** 42) ? null : "how.kit_bytes";
}

/** What is wrong with one of these files, or null. `whole`: whether the kit says that it can start the original by itself. */
export function jsonProblem(dir: string, files: StepList["files"], whole: boolean): string | null {
  let looks = false;
  for (const f of files.filter(f => f.path.toLowerCase().endsWith(".json"))) {
    let v: unknown;
    try {
      if (f.bytes > MOST) return "a JSON file that is too large";
      const text = readFileSync(join(dir, f.path), "utf8");
      // The parser keeps the last of two members with one name, and another reader can keep the first.
      if (!uniqueNames(text)) return "a member twice";
      v = JSON.parse(text);
    } catch { return "a JSON file that is none"; }
    if (f.path !== FILE) continue;
    const how = row(row(v)?.how);
    if (strings(row(v)?.how).some(s => UP.test(s))) return "a way up in how";
    // The check needs recordings and the kit has none (kit/step-sounds.ts): said as true, or not at all.
    if (how && Object.hasOwn(how, "sounds") && how.sounds !== true) return "how.sounds";
    // It was judged on the buyer's own requests and holds none of them (kit/step-rows.ts): said as true, or not at all.
    if (how && Object.hasOwn(how, "rows") && how.rows !== true) return "how.rows";
    // The original ran with the person's own settings: said as true, or not at all.
    if (how && Object.hasOwn(how, "yours") && how.yours !== true) return "how.yours";
    if (how && Object.hasOwn(how, "server")) { if (!whole) return "how.server"; const no = startProblem(how.server); if (no) return no; }
    if (how && LOOK.some(k => Object.hasOwn(how, k))) { const no = lookProblem(how); if (no) return no; looks = true; }
  }
  // Its one look is beside a server that runs already, so it has to say how many requests that one gets.
  return whole || looks ? null : "how.beside";
}

/** Whether the original ran with the settings that the person gave. Read once jsonProblem held the file to its form. */
export const theirSettings = (dir: string, files: StepList["files"]): boolean =>
  files.some(f => f.path === FILE) && row(row(JSON.parse(readFileSync(join(dir, FILE), "utf8")))?.how)?.yours === true;
