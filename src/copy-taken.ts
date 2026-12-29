import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { CliError } from "./core/errors.ts";
import type { Next } from "./core/output.ts";
import { replaceKitFile } from "./kit/record.ts";
import { cacheRoot } from "./kit/uk.ts";

/**
 * The models of which RightNow said, in an answer on this computer, that it takes a converted copy: the digests of their names alone.
 * It has no last day, because the line of a yes can be run later.
 */
type Env = Record<string, string | undefined>;
const MOST = 200, heard = new Set<string>(), digestOf = (model: string): string => createHash("sha256").update(model.toLowerCase()).digest("hex");
const takenFile = (env: Env): string => join(cacheRoot(env), "rightnow-copies", "taken.json");
function taken(env: Env): string[] {
  try {
    if (statSync(takenFile(env)).size > 50_000) return [];
    const list: unknown = JSON.parse(readFileSync(takenFile(env), "utf8"));
    return Array.isArray(list) ? list.filter((one): one is string => typeof one === "string" && /^[0-9a-f]{64}$/.test(one)) : [];
  } catch { return []; }
}
export function noteCopyTaken(model: string, env: Env = process.env): void {
  const one = digestOf(model), before = taken(env);
  heard.add(one);
  if (before.includes(one)) return;
  try {
    mkdirSync(dirname(takenFile(env)), { recursive: true, mode: 0o700 });
    replaceKitFile(takenFile(env), JSON.stringify([...before, one].slice(-MOST)));
  } catch { /* This process still knows it. */ }
}
/** Another user of this process begins without a word of it: the tests run many homes in one process. */
export const forgetCopies = (): void => heard.clear();

/** Only a line that RightNow printed after its own word carries one of these, so it goes on. */
const BOUND = ["body-sha256", "check-sha256", "start-sha256", "start-attempt"];
export const COPY_NOT_TAKEN = "RightNow has not said that it takes a converted copy of this model.";
const WITHOUT = "Nothing was sent. Check the model itself, without --converted-copy-of and its --revision. That check offers a copy where one can be used.";
/** Ends a line with a converted copy that no answer of RightNow led to, before a question or a sign-in that could bring nothing. `without`: the same line without the copy. */
export function copyTaken(model: string, flags: { has(name: string): boolean }, without?: () => Next, env: Env = process.env): void {
  if (!flags.has("converted-copy-of") || BOUND.some(name => flags.has(name)) || heard.has(digestOf(model)) || taken(env).includes(digestOf(model))) return;
  throw new CliError("usage", COPY_NOT_TAKEN, "usage", WITHOUT, without && { next: [without()] });
}
