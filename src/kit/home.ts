import { closeSync, existsSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { CliError } from "../core/errors.ts";
import { pathArg } from "../core/files.ts";
import { nextLine, nextStep, type Next } from "../core/output.ts";
import { ID } from "./manifest.ts";
import { MANIFEST_FILE } from "./pull.ts";
import { homeFileUnsafe, onlyMine, SELF } from "./owner.ts";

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

/** Only local digests. The file metadata can change during a restore without changing the model. */
export interface ModelRef {
  selection: string;
  print: string;
  layout: string | null;
}

export interface Home {
  schema: typeof SCHEMA;
  run_id: string;
  current: string;
  previous: string | null;
  /** Local comparison values only. A home can be readable by others. Never store a weights path here. */
  current_model_ref?: ModelRef;
  previous_model_ref?: ModelRef;
  switched_utc: string;
}

export const kitFolder = (name: unknown): name is string => typeof name === "string" && name.startsWith("kit-") && ID.test(name.slice(4));

/**
 * The way out of a home file that does not read. rightnow update writes it again, and it runs only where the kit runs:
 * off Linux the file goes, and the pull of the run writes a new one.
 */
export function brokenHomeHint(path: string, linux = process.platform === "linux"): string {
  return linux ? `Give the kit folder you serve (kit-<id>) instead: rightnow update with that kit folder writes the file again. Or delete ${path}.`
    : `Delete ${path}. The kit folders beside it stay as they are. Then rightnow kit pull with the run's ID and this folder as --dir writes the file again.`;
}

function badHome(why: string, path: string): CliError {
  return new CliError("kit_home_invalid", `${HOME_FILE} is not readable: ${why}.`, "refused", brokenHomeHint(path));
}

// Old homes and a deliberate update without verification have no reference. A malformed one
// must not silently turn a verified selection into one of those cases.
type HomeRead = Home & { unreadable?: ("current" | "previous")[] };

function modelRefs(h: { current_model_ref?: unknown; previous_model_ref?: unknown; previous?: unknown }, lookup = false) {
  const digest = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
  const unreadable: ("current" | "previous")[] = [];
  function parse(v: unknown, slot: "current" | "previous"): ModelRef | undefined {
    if (v === undefined) return undefined;
    if (v && typeof v === "object" && !Array.isArray(v) && (slot === "current" || h.previous)) {
      const { selection, print, layout } = v as Partial<ModelRef>;
      // Newer writers may add fields. Never copy unrecognized data into a shared file.
      if (digest(selection) && digest(print) && (layout === null || digest(layout))) return { selection, print, layout };
    }
    if (!lookup) throw new CliError("kit_home_invalid", "The kit home's saved model selection is not readable.", "refused",
      "Check and verify the exact kit folder with the model you intend to serve.", { data: { reason: "invalid_model_ref" } });
    unreadable.push(slot);
    return undefined;
  }
  const current = parse(h.current_model_ref, "current"), previous = parse(h.previous_model_ref, "previous");
  return {
    ...(current ? { current_model_ref: current } : {}),
    ...(previous ? { previous_model_ref: previous } : {}),
    ...(unreadable.length ? { unreadable } : {}),
  };
}

/** The home file of a folder, or null when there is none. */
export function readHome(home: string, mode: "strict" | "lookup" = "strict"): HomeRead | null {
  const path = join(home, HOME_FILE);
  const bad = (why: string) => badHome(why, path);
  let info;
  try {
    info = lstatSync(path);
  } catch (e) {
    // A path through a file (ENOTDIR) holds no home file either: the caller says that the path is no folder.
    if (["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "")) return null;
    throw homeFileUnsafe();
  }
  // An explicitly named child also consults this file. Never use or replace an unsafe sibling.
  if (!onlyMine(info, SELF) || info.isSymbolicLink()) throw homeFileUnsafe();
  if (!info.isFile()) throw bad("it is not a plain file");
  let h: Record<string, unknown>;
  try {
    h = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw bad("it is not JSON");
  }
  if (h?.schema !== SCHEMA || typeof h.run_id !== "string" || !ID.test(h.run_id)) throw bad("it is not a kit home file");
  if (!kitFolder(h.current)) throw bad("it does not name a kit folder");
  if (h.previous !== null && !kitFolder(h.previous)) throw bad("its previous kit is not a kit folder");
  return { schema: SCHEMA, run_id: h.run_id, current: h.current, previous: (h.previous as string | null) ?? null, ...modelRefs(h, mode === "lookup"), switched_utc: typeof h.switched_utc === "string" ? h.switched_utc : "" };
}

function homeOf(h: Omit<Home, "schema" | "switched_utc">): Home {
  if (!kitFolder(h.current) || (h.previous !== null && !kitFolder(h.previous))) {
    throw new CliError("kit_home_invalid", "A kit home can only name kit folders as rightnow kit pull names them: kit- and then the kit's ID.", "refused",
      "Rename the folder back to that name. Or download the kit again: rightnow kit pull with the run's ID, --refresh and the kit home as --dir.");
  }
  return { schema: SCHEMA, run_id: h.run_id, current: h.current, previous: h.previous, ...modelRefs(h), switched_utc: new Date().toISOString().replace(/\.\d+Z$/, "Z") };
}

/**
 * The file written next to its final name, made new by this process alone: whatever stands at that name (a file left by
 * a process that stopped hard, a link) goes first, never what it names.
 */
function written(home: string, body: string): string {
  const tmp = join(home, `.${HOME_FILE}.${process.pid}.tmp`);
  rmSync(tmp, { force: true });
  // On the disk before it takes the home file's name: a machine that stops hard right after never finds the name on an
  // empty file.
  const fd = openSync(tmp, "wx", 0o644);
  try {
    writeFileSync(fd, body);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return tmp;
}

const text = (h: Home) => JSON.stringify(h, null, 2) + "\n";

/** The first home file of a folder that is made elsewhere (kit/pack.ts): the kit's own time stands in it, so it tells nothing of the computer that made it. */
export const homeText = (run: string, current: string, utc: string): string => text({ ...homeOf({ run_id: run, current, previous: null }), switched_utc: utc });

/** Written next to its final name and renamed: a serve that starts mid-switch reads the old file or the new one. */
export function writeHome(home: string, h: Omit<Home, "schema" | "switched_utc">): Home {
  const full = homeOf(h);
  renameSync(written(home, text(full)), join(home, HOME_FILE));
  return full;
}

/** Errors of a file system that keeps no second name for a file (a hard link): FAT, some network shares. */
const NO_LINKS = new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"]);
const errCode = (e: unknown) => (e as { code?: string }).code;

/**
 * The first home file of a folder, written only while it has none: two pulls of two runs into one folder at the same
 * moment, and one of them wins whole, never replaced by the other. What the folder's home file names after it: this one,
 * or the one that won (null when that one does not read). Switching a home that is there is `writeHome`'s, after verify.
 */
export function createHome(home: string, h: Omit<Home, "schema" | "switched_utc">): Home | null {
  const full = homeOf(h);
  const path = join(home, HOME_FILE);
  const tmp = written(home, text(full));
  try {
    try {
      // Whole or not at all, and only where no file is: a reader never sees half of it.
      linkSync(tmp, path);
      return full;
    } catch (e) {
      if (errCode(e) === "EEXIST") return readHome(home);
      if (!NO_LINKS.has(errCode(e) ?? "")) throw e;
    }
    try {
      writeFileSync(path, text(full), { mode: 0o644, flag: "wx" });
      return full;
    } catch (e) {
      if (errCode(e) === "EEXIST") return readHome(home);
      throw e;
    }
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** The download of a run's kit into a kit home. A pull reads and checks the kit itself, whatever the home file says. */
export const pullInto = (home: string, runId: string): Next =>
  nextStep(["kit", "pull"], { name: "id", value: runId }, { dir: home, refresh: true, "no-send": true });

/** The download that a home file names for a kit folder beside it. Null where no home file that is this user's own names it. */
export function pullBeside(root: string): Next | null {
  try {
    const h = readHome(dirname(root), "lookup"), name = basename(root);
    return h && (h.current === name || h.previous === name) ? pullInto(dirname(root), h.run_id) : null;
  } catch {
    return null;
  }
}

/** A kit folder named by a home file, refused unless it is a real folder right there (no link, no path). `runId`: the home file's own. */
export function homeKit(home: string, name: string, runId?: string): string {
  const dir = join(home, name);
  let ok = false;
  try {
    ok = lstatSync(dir).isDirectory();
  } catch {
    ok = false;
  }
  if (!ok) {
    const pull = runId === undefined ? null : pullInto(home, runId);
    throw new CliError("kit_not_found", `${HOME_FILE} names ${name}, which is not a folder here.`, "not_found",
      `Download the kit of this run again: ${pull ? nextLine(pull, true) : "rightnow kit pull with the run's ID, --refresh and this folder as --dir."}\nIt may be a newer kit than the one that is gone. Then give the folder that the download prints.`,
      { data: { reason: "kit_gone" }, ...(pull && { next: [pull] }) });
  }
  return dir;
}

/** The kit folder to open: the folder itself when it holds a kit, else the kit its home file names in use. */
export function resolveKitDir(dir: string): string {
  const full = resolve(pathArg(dir));
  if (existsSync(join(full, MANIFEST_FILE))) return full;
  const h = readHome(full, "lookup");
  return h ? homeKit(full, h.current, h.run_id) : full;
}

/**
 * Where an update works: the home folder, the kit in use, the home file when it names that kit, and the run the folder's
 * home file belongs to (null when there is none), so an update never writes over the home file of another run.
 */
export function locate(dir: string): { home: string; current: string; file: Home | null; homeRun: string | null; modelRef?: ModelRef; otherHome?: Home } {
  let full = resolve(pathArg(dir));
  if (existsSync(join(full, MANIFEST_FILE))) {
    // An alias names the actual child. Its home and model selection live beside that child.
    try {
      full = realpathSync(full);
    } catch {
      throw new CliError("kit_not_found", "The selected kit folder is no longer available.", "not_found");
    }
    const home = dirname(full);
    // A home file beside it that does not read is none: given the kit folder, update writes a whole one in its place.
    let file: Home | null;
    try {
      file = readHome(home);
    } catch (e) {
      // Keep recovery of a torn home, but never drop an explicitly recorded, unreadable selection.
      if (!(e instanceof CliError) || e.code !== "kit_home_invalid" || e.data?.reason === "invalid_model_ref") throw e;
      file = null;
    }
    // An explicit child selects the kit to update. Keep the active kit for rollback.
    const name = basename(full);
    const modelRef = file?.current === name ? file.current_model_ref : file?.previous === name ? file.previous_model_ref : undefined;
    return { home, current: full, file: file?.current === name ? file : null, homeRun: file?.run_id ?? null,
      ...(modelRef && { modelRef }), ...(file && file.current !== name && { otherHome: file }) };
  }
  const file = readHome(full);
  if (!file) throw new CliError("kit_not_found", "That folder holds no kit and no kit home file.", "not_found", "The first time, give the kit folder you serve (kit-<id>). After that, give the folder that holds it.");
  return { home: full, current: homeKit(full, file.current, file.run_id), file, homeRun: file.run_id, ...(file.current_model_ref && { modelRef: file.current_model_ref }) };
}
