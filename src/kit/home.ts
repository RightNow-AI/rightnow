import { existsSync, lstatSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { CliError } from "../core/errors.ts";
import { pathArg } from "../core/files.ts";
import { ID } from "./manifest.ts";
import { MANIFEST_FILE } from "./pull.ts";

/**
 * A kit home: the folder that holds a run's kits (kit-<kit id>, as `kit pull` names them) and one small file naming the
 * kit in use and the one before it. `rightnow update` switches that file; `rightnow kit serve <home>` serves whatever
 * it names, so a person's process manager is set up once and an update is a restart.
 *
 * The file is not signed and needs no signature: it can only name a sibling folder (kit-<id>, never a path), and that
 * folder is checked against its own signed list before anything runs, like any kit folder.
 */

export const HOME_FILE = "rightnow-kit.json";
const SCHEMA = "rightnow-kit-home.v1";

export interface Home {
  schema: typeof SCHEMA;
  run_id: string;
  current: string;
  previous: string | null;
  switched_utc: string;
}

const kitFolder = (name: unknown): name is string => typeof name === "string" && name.startsWith("kit-") && ID.test(name.slice(4));

function bad(why: string): CliError {
  return new CliError("kit_home_invalid", `${HOME_FILE} is not readable: ${why}.`, "refused", "Give the kit folder you serve (kit-<id>) instead. `rightnow update` writes the file again.");
}

/** The home file of a folder, or null when there is none. */
export function readHome(home: string): Home | null {
  const path = join(home, HOME_FILE);
  if (!existsSync(path)) return null;
  if (!lstatSync(path).isFile()) throw bad("it is not a plain file");
  let h: Record<string, unknown>;
  try {
    h = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw bad("it is not JSON");
  }
  if (h?.schema !== SCHEMA || typeof h.run_id !== "string" || !ID.test(h.run_id)) throw bad("it is not a kit home file");
  if (!kitFolder(h.current)) throw bad("it does not name a kit folder");
  if (h.previous !== null && !kitFolder(h.previous)) throw bad("its previous kit is not a kit folder");
  return { schema: SCHEMA, run_id: h.run_id, current: h.current, previous: (h.previous as string | null) ?? null, switched_utc: typeof h.switched_utc === "string" ? h.switched_utc : "" };
}

/** Written next to its final name and renamed: a serve that starts mid-switch reads the old file or the new one. */
export function writeHome(home: string, h: Omit<Home, "schema" | "switched_utc">): Home {
  if (!kitFolder(h.current) || (h.previous !== null && !kitFolder(h.previous))) {
    throw new CliError("kit_home_invalid", "A kit home can only name kit folders as `rightnow kit pull` names them (kit-<id>).", "refused", "Pull the kit again with `rightnow kit pull <run id> --dir <folder>`, or rename its folder back to kit-<its kit id>.");
  }
  const full: Home = { schema: SCHEMA, ...h, switched_utc: new Date().toISOString().replace(/\.\d+Z$/, "Z") };
  const tmp = join(home, `.${HOME_FILE}.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(full, null, 2) + "\n", { mode: 0o644 });
  renameSync(tmp, join(home, HOME_FILE));
  return full;
}

/** A kit folder named by a home file, refused unless it is a real folder right there (no link, no path). */
export function homeKit(home: string, name: string): string {
  const dir = join(home, name);
  let ok = false;
  try {
    ok = lstatSync(dir).isDirectory();
  } catch {
    ok = false;
  }
  if (!ok) throw new CliError("kit_not_found", `${HOME_FILE} names ${name}, which is not a folder here.`, "not_found", "Pull it again with `rightnow kit pull <run id> --dir <this folder>`, or give a kit folder.");
  return dir;
}

/** The kit folder to open: the folder itself when it holds a kit, else the kit its home file names in use. */
export function resolveKitDir(dir: string): string {
  const full = resolve(pathArg(dir));
  if (existsSync(join(full, MANIFEST_FILE))) return full;
  const h = readHome(full);
  return h ? homeKit(full, h.current) : full;
}

/**
 * Where an update works: the home folder, the kit in use, the home file when it names that kit, and the run the folder's
 * home file belongs to (null when there is none), so an update never writes over the home file of another run.
 */
export function locate(dir: string): { home: string; current: string; file: Home | null; homeRun: string | null } {
  const full = resolve(pathArg(dir));
  if (existsSync(join(full, MANIFEST_FILE))) {
    const home = dirname(full);
    const file = readHome(home);
    // A kit folder given by hand is the one in use, whatever an older home file of its run says.
    return { home, current: full, file: file && file.current === basename(full) ? file : null, homeRun: file?.run_id ?? null };
  }
  const file = readHome(full);
  if (!file) throw new CliError("kit_not_found", "That folder holds no kit and no kit home file.", "not_found", "The first time, give the kit folder you serve (kit-<id>). After that, give the folder that holds it.");
  return { home: full, current: homeKit(full, file.current), file, homeRun: file.run_id };
}
