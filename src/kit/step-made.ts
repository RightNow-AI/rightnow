import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { homeFolder } from "../core/files.ts";
import { commandLine } from "../core/output.ts";
import { isOwnPython, ownPythonRoot, withOwnPython } from "../own/road.ts";
import { readHome } from "./home.ts";
import { DETACH_RECORD, openStep, readDetached, verifyOrigin, type StepKit } from "./local.ts";
import { ID, isStepList } from "./manifest.ts";
import { onlyMine, privateFolder, SELF } from "./owner.ts";
import { MANIFEST_FILE } from "./pull.ts";
import { replaceKitFile } from "./record.ts";
import { CHECK_ON, pythonOf } from "./step-check.ts";
import { lackedOf, listedNames, papersOf } from "./step-lacks.ts";
import { verifyRoot, verifyWork, verifyWorkPrivate } from "./uk.ts";

type Env = Record<string, string | undefined>;
/** Set by the build of a release that leaves src/own out (own/road.ts): no Python of ours is ever found there, and its words are not in it. */
declare const OWN_ROAD_LEFT_OUT: true | undefined;

const noteOf = (kit: StepKit): string => `python-${verifyOrigin(kit)}.json`;
export const pythonNote = (name: string): boolean => /^python-[a-f0-9]{64}\.json$/.test(name);
/** Keep the choice beside the Python itself. The cache can change from one terminal to the next. */
export function keepPython(kit: StepKit, env: Env, python: string): string {
  try {
    const root = ownPythonRoot(env);
    if (root && privateFolder(root, SELF)) replaceKitFile(join(root, noteOf(kit)), JSON.stringify({ id: kit.manifest.kit_id, dir: kit.dir, python }));
  } catch { /* A failed note does not stop a kit. */ }
  return python;
}

/** Missing is harmless. An unsafe or unreadable note leaves the choice unknown. */
function readNote(path: string): Record<string, unknown> | null | undefined {
  try {
    const file = lstatSync(path);
    if (!file.isFile() || !onlyMine(file, SELF) || file.size > 32768) return null;
    const note = JSON.parse(readFileSync(path, "utf8"));
    return note && typeof note === "object" && !Array.isArray(note) ? note : null;
  } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" ? undefined : null; }
}

/** Both the current Python notes and the earlier ones beside a check name the kit, never its home. */
export function pythonKitFolder(at: string, name: string, cachedId?: string): { id: string; dir: string } | null {
  if (!pythonNote(name)) return null;
  const note = readNote(join(at, name)), id = cachedId ?? note?.id;
  if (!note || typeof id !== "string" || !ID.test(id) || typeof note.dir !== "string" ||
      typeof note.python !== "string" || !isAbsolute(note.python)) return null;
  return { id, dir: note.dir };
}

const releasedCopies = (check: Record<string, unknown>): Set<string> =>
  new Set(Array.isArray(check.python_released) ? check.python_released.filter(c => typeof c === "string" && /^[a-f0-9]{64}$/.test(c)) : []);

/** A fresh pass in the person's Python retires only this folder and manifest's notes. */
export function forgetPython(kit: StepKit, env: Env): void {
  const root = ownPythonRoot(env), id = kit.manifest.kit_id;
  if (!root) return;
  const forget = (at: string) => {
    try {
      const path = join(at, noteOf(kit)), note = readNote(path);
      if (note && note.dir === kit.dir && (at !== root || note.id === id) && typeof note.python === "string" && isOwnPython(note.python, env)) rmSync(path);
    } catch { /* A missing note needs no change. An unreadable one still guards removal. */ }
  };
  if (privateFolder(root, SELF)) forget(root);
  if (!verifyWorkPrivate(id, env)) return;
  const work = verifyWork(id, env);
  forget(work);
  // A quick check can leave a whole test in place. Keep its history, but exclude this copy
  // from the older deployment lookup. A later note for this copy still counts in its own right.
  const path = join(work, CHECK_ON), check = readNote(path);
  if (check?.in_ours === true || check?.look_in_ours === true) {
    const released = releasedCopies(check);
    released.add(verifyOrigin(kit));
    try {
      replaceKitFile(path, JSON.stringify({ ...check, python_released: [...released] }), 0o600,
        () => JSON.stringify(readNote(path)) === JSON.stringify(check));
    } catch { /* The older record still protects the kit. */ }
  }
}

/** Only a copy still in its own folder with the same list counts. */
function stillHere(dir: unknown, id: string, origin: string | ReadonlySet<string>): dir is string {
  if (typeof dir !== "string" || !isAbsolute(dir) || /^[\\/]{2}|[\x00-\x1f\x7f]/.test(dir)) return false;
  try {
    if (!lstatSync(dir).isDirectory()) return false;
    const path = join(dir, MANIFEST_FILE), file = lstatSync(path);
    if (!file.isFile() || file.size > 64 * 1024 * 1024) return false;
    const text = readFileSync(path, "utf8"), list = JSON.parse(text);
    if (list.kit_id !== id || !isStepList(list)) return false;
    const copy = verifyOrigin({ dir, manifest_sha256: createHash("sha256").update(text).digest("hex") });
    return typeof origin === "string" ? copy === origin : !origin.has(copy);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT" || e instanceof SyntaxError) return false;
    throw e;
  }
}

/** Only a missing record means there is no note. Other errors must stop removal. */
function entries(at: string): string[] {
  try { return readdirSync(at); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return []; throw e; }
}

export function kitsUsingPython(env: Env, folders: string[]): string[] | null {
  if (!folders.length) return [];
  const inside = (python: string) => folders.some(at => {
    const path = relative(at, python);
    return path !== "" && !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
  });
  const dirs = new Set<string>(), older = new Map<string, Set<string>>();
  const readNotes = (work: string, cachedId?: string): boolean => {
    for (const name of entries(work).filter(pythonNote)) {
      const note = readNote(join(work, name));
      if (note === undefined) continue;
      if (note === null) return false;
      const { dir, python } = note, id = cachedId ?? note.id;
      if (typeof id !== "string" || !ID.test(id) || typeof dir !== "string" || !isAbsolute(dir) || typeof python !== "string" || !isAbsolute(python)) return false;
      if (inside(python) && stillHere(dir, id, name.slice(7, -5))) dirs.add(dir);
    }
    return true;
  };
  const root = ownPythonRoot(env);
  if (!root || !privateFolder(root, SELF) || !readNotes(root)) return null;
  const cache = verifyRoot(env);
  if (lstatSync(cache, { throwIfNoEntry: false }) && !privateFolder(cache, SELF)) return null;
  for (const id of entries(cache)) {
    if (!ID.test(id)) continue;
    const work = verifyWork(id, env);
    if (!lstatSync(work, { throwIfNoEntry: false })) continue;
    if (!verifyWorkPrivate(id, env) || !readNotes(work, id)) return null;
    // Another copy's note says nothing about an older check that kept no path.
    const check = readNote(join(work, CHECK_ON));
    if (check === null) return null;
    if (check?.in_ours === true || check?.look_in_ours === true) {
      const released = releasedCopies(check);
      const detached = readDetached(id, env);
      if (!detached && lstatSync(join(work, DETACH_RECORD), { throwIfNoEntry: false })) return null;
      const dir = detached?.kit_dir;
      if (stillHere(dir, id, released)) dirs.add(dir);
      older.set(id, released);
    }
  }
  // Only deploy's own homes, and only their current and previous copies.
  if (older.size) {
    const root = join(homeFolder(env), "rightnow");
    if (lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) for (const run of readdirSync(root, { withFileTypes: true })) {
      if (!run.isDirectory() || !ID.test(run.name)) continue;
      const at = join(root, run.name), home = readHome(at, "lookup");
      if (home?.run_id !== run.name) continue;
      for (const name of [home.current, home.previous]) {
        if (!name) continue;
        const id = name.slice(4), released = older.get(id), dir = join(at, name);
        if (released && stillHere(dir, id, released)) dirs.add(dir);
      }
    }
  }
  return [...dirs].sort();
}

/**
 * The Python that `rightnow connect` made on this computer, where it has every package of the kit and the person's own lacks
 * one of those that the kit names: the kit's check and its server then use it by themselves (own/environment.ts). Null: none is
 * here, theirs has them all, or this one lacks something too. It is asked for the names of what is installed in it, and
 * nothing of the kit is started. A kit for the person's own engine works in the Python of that engine, so none is named for it.
 */
export async function madePython(kit: StepKit, env: Env): Promise<string | null> {
  const { runtime, engine } = kit.step, plain = (v: string | null | undefined): string | undefined => v?.split("+")[0];
  // Where none of ours lies here, theirs is not looked at.
  if (engine || withOwnPython(env, runtime, null) === env) return null;
  const on = withOwnPython(env, runtime, pythonOf(env)), python = pythonOf(on);
  if (python === null || !isOwnPython(python, on)) return null;
  const listed = listedNames(kit), has = await papersOf(listed, on);
  // The versions of what the kit names, and of the rest of its list that it is there with all that it asks for.
  return has !== null && [runtime, ...runtime.packages].every(p => plain(has.found[p.name]?.version) === plain(p.version)) && lackedOf(listed, has).length === 0 ? keepPython(kit, env, python) : null;
}
/** The one line of that Python for the person's own program. A kit with a server of its own is started by kit serve, which finds it. */
const startOf = (kit: StepKit, python: string): string | null => kit.step.serve ? null : commandLine([python, "your_program.py"]);
/** What is said of it, for a person and for an agent. */
export const madeSays = (kit: StepKit): string[] => typeof OWN_ROAD_LEFT_OUT === "undefined" ? ["The Python that rightnow connect made here has all that this kit needs.",
  `Its check${kit.step.serve ? " and its server use" : " uses"} that one by ${kit.step.serve ? "themselves" : "itself"}, so nothing has to be installed.`] : [];
/** The line for their own program, as a text gives it. */
export function startText(kit: StepKit, python: string): string[] {
  const line = startOf(kit, python);
  return line === null ? [] : ["This line starts your own program with that Python:", `  ${line}`];
}
/** The same as a member of the answer. */
export interface Made { path: string; says: string; start?: string }
export function madeData(kit: StepKit, python: string): { made_python: Made } {
  const start = startOf(kit, python);
  return { made_python: { path: python, says: madeSays(kit).join(" "), ...(start !== null && { start }) } };
}
/** Of a kit that was just pulled into this folder: both, or null where nothing is to be said. The kit lies there whole, so a look that fails takes nothing from the pull. */
export async function pulledPython(dir: string, keys: Readonly<Record<string, string>> | undefined, env: Env): Promise<{ data: { made_python: Made }; lines: string[] } | null> {
  try {
    const kit = await openStep(dir, keys), python = kit && await madePython(kit, env);
    return python ? { data: madeData(kit!, python), lines: [...madeSays(kit!), ...startText(kit!, python)] } : null;
  } catch { return null; }
}
