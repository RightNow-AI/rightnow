import { readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { CliError, usage } from "../core/errors.ts";
import { pathArg } from "../core/files.ts";
import { nextLine, type Next } from "../core/output.ts";
import type { StepKit } from "./local.ts";
import type { StepList } from "./manifest.ts";

/**
 * A kit that was judged on the buyer's own requests holds none of them: they stay theirs. So the person names the file with
 * them, and the kit's check reads it on this machine. This CLI hands on the file's path and nothing else: it opens no
 * request and copies none, no file it writes says where they are, and nothing of them is in a report. The log of the check,
 * which is never handed on, can name the file where the check itself fails.
 */
const CHECK = "check.json";
/** Where a line asks for the file. */
export const ROWS_ASK = "<file of requests>";
/** What the file has to hold, as the kit's own check reads it. */
export const ROWS_FORM = 'One request on each line of the file, as JSON, in one of these two forms:\n  {"messages": [{"role": "user", "content": "..."}]}\n  {"prompt": "..."}\nThe file stays on this machine. Nothing of it is ever sent.';
export const ROWS_SAYS = "It also needs the file with the person's own requests, given with --requests. It stays on this machine.";
export const ROWS_JUDGED = "This kit was judged on your own requests. Hand them in with --requests FILE.";

/** Whether the kit's own check.json, which is held to its form before (kit/step-how.ts), says that it was judged on the buyer's own requests. */
export const needsRows = (dir: string, files: StepList["files"]): boolean =>
  files.some(f => f.path === CHECK) && Object(Object(JSON.parse(readFileSync(join(dir, CHECK), "utf8"))).how).rows === true;

const placeOf = (given: string): string | null => {
  try { return given.trim() === "" ? null : realpathSync(resolve(pathArg(given))); } catch (e) { if (e instanceof CliError) throw e; return null; }
};
/** Whether --requests names a folder: examples for a comparison of its own (kit/step-requests.ts), and not the requests that this kit was judged on. */
export const namesFolder = (given: string): boolean => { const at = placeOf(given); return at !== null && statSync(at).isDirectory(); };

/** The person's file by its whole path, or null for a kit that needs none. `line`: the check with a place for the file. */
export function rowsOf(kit: StepKit, given: string | undefined, line: Next): string | null {
  if (!kit.step.check.rows) return null;
  const at = given === undefined ? null : placeOf(given);
  if (at !== null && statSync(at).isFile()) return at;
  // Never with the path that was typed.
  throw new CliError("needs_rows", given === undefined ? ROWS_JUDGED : "What --requests names is no file on this machine.", "usage",
    `Nothing was started. The check needs the file with your own requests.\n${ROWS_FORM}\nThen: ${nextLine(line)}`, { data: { kit_dir: kit.dir, needs: "requests" }, next: [line] });
}
/** The look beside a server that runs already asks that server the kit's made-up requests. The person's own go to no address, so such a kit has no look of that kind. */
export const noRowsBeside = (line: Next): CliError => usage("This kit was judged on your own requests, and they are sent to no server, so it has no look with --beside.", `Nothing was started. Its own check reads them on this machine: ${nextLine(line)}`);
