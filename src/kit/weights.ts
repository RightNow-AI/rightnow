import { createHash } from "node:crypto";
import { lstatSync, opendirSync, readFileSync, realpathSync, statSync, type BigIntStats, type Dir } from "node:fs";
import { join, resolve, sep } from "node:path";
import { clean } from "../auth/session.ts";
import { hfLine } from "../core/packages.ts";
import { CliError } from "../core/errors.ts";
import { hfHelp, hfStart, type HfStart } from "../hf-line.ts";
import { bindingEntryProblem, bindingName, privateFolderBinding, WALK_DEPTH, WALK_ENTRIES } from "./binding.ts";
import type { LocalKit } from "./local.ts";
import { MODEL_LIST, verifyWork, type UkKit } from "./uk.ts";

/**
 * The model's folder beside the kit's own list of the pinned revision's files, read before an engine starts. The kit's
 * verify compares every file of that list, the model's documents included, only once it has measured for many minutes: a
 * folder with one file left out then reads not comparable. Names and sizes only: no file of the model is opened, so the
 * check takes no time on any size of weights, and the verify program still compares the bytes.
 */

/** The kit's list: one of its signed files (kit/uk.ts MODEL_LIST). A kit that carries none is not checked here. */
export { MODEL_LIST };

/** A file of the pinned revision, with its size when the list names one. */
interface Listed {
  path: string;
  bytes: number | null;
}

/** A path inside the folder: never one that leaves it. */
const inside = (p: unknown): p is string =>
  typeof p === "string" && p.length > 0 && p.length <= 1024 && !/[\u0000-\u001f\u007f\\]/.test(p) && p.split("/").every((x) => x !== "" && x !== "." && x !== "..");

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function listed(path: unknown, entry: unknown, hashes?: Map<string, string>): Listed[] {
  if (!inside(path)) return [];
  const e = isObj(entry) ? entry : {};
  const hash = typeof entry === "string" ? entry : e.sha256;
  if (hashes && typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash)) hashes.set(path, hash);
  const size = e.bytes ?? e.size;
  return [{ path, bytes: typeof size === "number" && Number.isSafeInteger(size) && size >= 0 ? size : null }];
}

/**
 * The files under `files`, as a list of entries (`path`, or `name`, with `bytes`, or `size`) or as an object keyed by the
 * file's name. null when there is no such member or it holds no file: then nothing is checked.
 */
export function modelList(doc: unknown, hashes?: Map<string, string>): Listed[] | null {
  const files = isObj(doc) ? doc.files : undefined;
  const out = Array.isArray(files) ? files.flatMap((f) => (isObj(f) ? listed(f.path ?? f.name, f, hashes) : listed(f, null, hashes)))
    : isObj(files) ? Object.entries(files).flatMap(([name, f]) => listed(name, f, hashes)) : [];
  return out.length > 0 ? out : null;
}

/**
 * A file's name as it is handed on, whole: its maker wrote it, so no control character is left in it, nor one that turns the
 * direction of the text around it (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069) or ends a line (U+2028, U+2029).
 */
const shownName = (path: string): string => clean(path, 1024);

/** What a model folder lacks of the pinned revision: names not there, and names there in another size, as shownName gives them. */
export interface ModelFiles {
  missing: string[];
  differs: string[];
}

/** The kit's list as this CLI reads it; null when the kit carries none, or one that does not read. */
function kitList(kit: Pick<LocalKit, "dir" | "manifest">, hashes?: Map<string, string>): Listed[] | null {
  if (!kit.manifest.files.some((f) => f.path === MODEL_LIST)) return null;
  try {
    return modelList(JSON.parse(readFileSync(join(kit.dir, MODEL_LIST), "utf8")), hashes);
  } catch {
    return null;
  }
}

/**
 * The paths of the files the kit's list names, inside the model's folder: what a kept verify's print of the weights is
 * built on (kit/local.ts modelPrint). null when the kit carries no list this CLI reads.
 */
export function modelListPaths(kit: Pick<LocalKit, "dir" | "manifest">): string[] | null {
  return kitList(kit)?.map((f) => f.path) ?? null;
}

/** Only hashes from the checked kit's signed file list, never from the model folder. */
export function modelHashes(kit: LocalKit): Map<string, string> {
  const hashes = new Map<string, string>();
  kitList(kit, hashes);
  return hashes;
}

/** A content comparison needs every entry, including ancillary files. A partial
 * list that is useful for download advice cannot establish equality here. */
export function signedModelFiles(kit: LocalKit): (Listed & { sha256: string })[] | null {
  const member = kit.manifest.files.find(f => f.path === MODEL_LIST);
  if (!member) return null;
  try {
    const raw = readFileSync(join(kit.dir, MODEL_LIST));
    if (raw.length !== member.bytes || createHash("sha256").update(raw).digest("hex") !== member.sha256) return null;
    const doc: unknown = JSON.parse(raw.toString("utf8"));
    const files = isObj(doc) ? doc.files : null;
    const count = Array.isArray(files) ? files.length : isObj(files) ? Object.keys(files).length : 0;
    const hashes = new Map<string, string>();
    const list = modelList(doc, hashes);
    // modelList omits unknown paths. Duplicate names collapse in the hash map.
    if (!list || list.length !== count || hashes.size !== count) return null;
    return list.map(f => ({ ...f, sha256: hashes.get(f.path)! }));
  } catch {
    return null;
  }
}

/** The files `folder` lacks of the kit's list; null when it holds them all, or the kit carries no list this CLI reads. */
export function modelFilesShort(kit: Pick<LocalKit, "dir" | "manifest">, folder: string): ModelFiles | null {
  const list = kitList(kit);
  const missing: string[] = [];
  const differs: string[] = [];
  for (const f of list ?? []) {
    let size: number | null = null;
    try {
      // Read through a link: a Hugging Face snapshot's files are links, and one that points nowhere is not there.
      const st = statSync(join(folder, f.path));
      if (st.isFile()) size = st.size;
    } catch {
      // not there
    }
    if (size === null) missing.push(shownName(f.path));
    else if (f.bytes !== null && size !== f.bytes) differs.push(shownName(f.path));
  }
  return missing.length + differs.length > 0 ? { missing, differs } : null;
}

/** The exact line that downloads the revision the kit pins, whole; null when the kit names no model or pins none. */
export const downloadLine = (model: UkKit["model"], hf?: string): string | null => (model?.revision ? hfLine(model.repo, model.revision, hf) : null);

/** How many names a sentence holds, and which names it may hold: one plain word each. error.data holds them all. */
const SHOWN = 10;
const PLAIN = /^[A-Za-z0-9._/+@=-]{1,200}$/;

function names(files: readonly string[]): string {
  const shown = files.filter((f) => PLAIN.test(f)).slice(0, SHOWN);
  const more = files.length - shown.length;
  return `${shown.join(", ")}${more > 0 ? `${shown.length > 0 ? " and " : ""}${more} more` : ""}`;
}

/** What the folder lacks, as the words after its name: "lacks 3 files of the revision the kit pins". */
export function shortWords({ missing, differs }: ModelFiles): string {
  const n = missing.length || differs.length;
  const some = `${n} file${n === 1 ? "" : "s"}`;
  return missing.length > 0 ? `lacks ${some} of the revision the kit pins` : `holds ${some} in another size than the kit's list`;
}

/**
 * The stop before anything starts: which files the folder lacks, and the line that gets the pinned revision whole. `then`
 * is what to run once they are there (the same command, unless the caller says another). `first` is a sentence to read
 * before the files: what else keeps this machine from measuring the kit, that those files would not mend. `hf`: how this
 * computer starts Hugging Face's command.
 */
export function modelFilesMissing(o: { model: UkKit["model"]; folder: string; files: ModelFiles; hf: HfStart; then?: string; first?: string; data?: Record<string, unknown> }): CliError {
  const { missing, differs } = o.files;
  const line = downloadLine(o.model, o.hf.start);
  const get = line === null ? "Give the folder that holds the kit's model revision whole with --model" : `Get that revision whole with ${line} (it prints the folder to give with --model)`;
  const hint = [
    "Nothing was started.",
    ...(o.first ? [o.first] : []),
    ...(missing.length > 0 ? [`Missing: ${names(missing)}.`] : []),
    ...(differs.length > 0 ? [`In another size: ${names(differs)}.`] : []),
    `${get}, then ${o.then ?? "run the same command again"}.`,
  ].join(" ") + (line === null ? "" : hfHelp(o.hf));
  return new CliError("model_files_missing", `The model folder ${shortWords(o.files)}.`, "usage", hint, {
    data: { ...o.data, model_dir: o.folder, revision: o.model?.revision ?? null, missing, differs, download_line: line, ...(line !== null && o.hf.help !== null && { download_help: o.hf.help }) },
  });
}

/** Refuse a model folder that lacks files of the kit's list, before a program of the kit starts on it. `also` as modelFilesMissing reads it. */
export async function requireModelFiles(kit: LocalKit, folder: string, env: Record<string, string | undefined>, also: { first?: string; data?: Record<string, unknown> } = {}): Promise<void> {
  const files = modelFilesShort(kit, folder);
  if (files !== null) throw modelFilesMissing({ model: kit.uk.model, folder, files, hf: await hfStart(env), ...also });
}

/**
 * A private kit names no model: it holds the sha256 of the files the order selected (kit/uk.ts private_model), and its own
 * verify (verify/private_folder.py, one of its signed files) hashes every file of the folder against it. That check
 * refuses a folder with a link anywhere in it or above it, a hidden file or folder (.gitignore and .gitattributes aside), an
 * empty folder, a file with a second name (a hard link), anything that is not a file or a folder, and a folder that is the
 * kit's or its work folder, or holds or sits in one. Each of those is known here from the folder's entries alone, so it is
 * said before an engine starts. This check reads metadata only. A folder this walk cannot read whole is `unread`:
 * a folder that does not open, too many names, folders too deep, an unsupported name or missing file information.
 * `at` is the entry's path inside the folder ("." for the folder itself) and `depth` how deep it sits (0 for the
 * folder itself, 1 for a name in it).
 */
export type SelectionReason = "empty" | "link" | "hidden" | "hard_link" | "not_a_file" | "overlaps_kit" | "unread";
/** Why a folder reads unread. */
export type UnreadWhy = "not_readable" | "too_many_names" | "too_deep" | "not_statable";
export interface SelectionProblem {
  reason: SelectionReason;
  at: string;
  depth: number;
  /** For `unread` only. */
  why?: UnreadWhy;
}

const sameOrInside = (a: string, b: string): boolean => {
  const [x, y] = process.platform === "win32" ? [a.toLowerCase(), b.toLowerCase()] : [a, b];
  return x === y || x.startsWith(y.endsWith(sep) ? y : y + sep);
};
const overlap = (a: string, b: string): boolean => sameOrInside(a, b) || sameOrInside(b, a);

function realOr(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * The walk's two reads of the file system. Tests only pass others: chmod keeps a folder from another user, never from
 * root, so a stand-in is how a test run as root still sees a folder that does not open or a name that does not lstat.
 */
export interface WalkFs {
  opendir: (dir: string) => Dir;
  lstat: (path: string) => BigIntStats;
}
const FS: WalkFs = { opendir: (dir) => opendirSync(dir), lstat: (path) => lstatSync(path, { bigint: true }) };

/**
 * A folder's names, read one entry at a time and counted against the walk's bound as they are read: a folder of a
 * million names stops at the bound, never read whole first. "bound" when the bound is passed, null when the folder does
 * not open or read for this user.
 */
function namesOf(dir: string, count: () => boolean, fs: WalkFs): string[] | "bound" | null {
  let handle: Dir;
  try {
    handle = fs.opendir(dir);
  } catch {
    return null;
  }
  const names: string[] = [];
  try {
    for (let e = handle.readSync(); e !== null; e = handle.readSync()) {
      if (!count()) return "bound";
      names.push(e.name);
    }
  } catch {
    return null;
  } finally {
    handle.closeSync();
  }
  return names.sort();
}

/**
 * Walk `root` as a private kit's verify reads it. Every name of a folder is judged (lstat) before any folder in it is
 * read, so a folder that sorts early can never hide a later name's link, hard link or hidden folder. The first problem
 * with a name is returned; a folder that cannot be read whole is remembered and the walk goes on looking for one, and it
 * is returned only when the rest holds none (the bound on names ends the walk at once). `files` gets every regular file
 * judged, with its lstat: whole only when the walk returns null.
 */
function walkFolder(root: string, entries: number, files?: [at: string, stat: BigIntStats][], fs: WalkFs = FS): SelectionProblem | null {
  let seen = 0;
  let unread: SelectionProblem | null = null;
  let bound = false;
  const shut = (why: UnreadWhy, at: string, depth: number) => {
    unread ??= { reason: "unread", at: at || ".", depth, why };
    if (why === "too_many_names") bound = true;
  };
  const walk = (dir: string, at: string, depth: number): SelectionProblem | null => {
    if (depth > WALK_DEPTH) {
      shut("too_deep", at, depth);
      return null;
    }
    const names = namesOf(dir, () => ++seen <= entries, fs);
    if (names === "bound") {
      shut("too_many_names", at, depth);
      return null;
    }
    if (names === null) {
      shut("not_readable", at, depth);
      return null;
    }
    if (names.length === 0) return { reason: "empty", at: at || ".", depth };
    const folders: [path: string, at: string][] = [];
    for (const name of names) {
      const rel = at ? `${at}/${name}` : name;
      const d = depth + 1;
      if (!bindingName(name)) {
        shut("not_statable", rel, d);
        continue;
      }
      const path = join(dir, name);
      let st: BigIntStats;
      try {
        st = fs.lstat(path);
      } catch {
        shut("not_statable", rel, d);
        continue;
      }
      const reason = bindingEntryProblem(name, st);
      if (reason) return { reason, at: rel, depth: d };
      if (st.isDirectory()) {
        folders.push([path, rel]);
        continue;
      }
      files?.push([rel, st]);
    }
    for (const [path, rel] of folders) {
      if (bound) return null;
      const inner = walk(path, rel, depth + 1);
      if (inner !== null) return inner;
    }
    return null;
  };
  return walk(root, "", 0) ?? unread;
}

/**
 * The first entry of `folder` that keeps it from matching a private kit's selection, or why it could not be read whole;
 * null only when the whole folder was read and holds none. `entries` and `fs`: the walk's bound and its reads (tests only).
 */
export function privateFolderProblem(kit: Pick<LocalKit, "dir" | "manifest">, folder: string, env: Record<string, string | undefined> = process.env,
  entries = WALK_ENTRIES, fs: WalkFs = FS): SelectionProblem | null {
  const root = realOr(folder);
  if (overlapsKit(kit, root, env)) return { reason: "overlaps_kit", at: ".", depth: 0 };
  return walkFolder(root, entries, undefined, fs);
}

/** Is `root` (a real path) the kit's folder or its work folder, or does it hold or sit in one? */
const overlapsKit = (kit: Pick<LocalKit, "dir" | "manifest">, root: string, env: Record<string, string | undefined>): boolean =>
  overlap(root, realOr(kit.dir)) || overlap(root, realOr(verifyWork(kit.manifest.kit_id, env)));

/**
 * Linux compares every file and directory with the private verifier's own reading. Elsewhere
 * only the preview's file change detector is available. It never authorizes a start. Neither
 * digest is sent. A failed Linux read never falls back to the preview. `fs` is for tests.
 */
export function privateFolderPrint(kit: Pick<LocalKit, "dir" | "manifest">, folder: string, env: Record<string, string | undefined> = process.env,
  fs: WalkFs = FS): string | null {
  const root = realOr(folder);
  if (overlapsKit(kit, root, env)) return null;
  if (process.platform === "linux" && fs === FS) return privateFolderBinding(folder);
  const files: [at: string, stat: BigIntStats][] = [];
  if (walkFolder(root, WALK_ENTRIES, files, fs) !== null) return null;
  const facts = files.map(([at, st]) => [at, String(st.size), String(st.ino), String(st.mtimeNs), String(st.ctimeNs)]);
  facts.sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0));
  return createHash("sha256").update(JSON.stringify({ private_files: facts })).digest("hex");
}

/** Why a folder reads unread, as words after "The model folder" (or "that folder" in kit check's rows). */
const UNREAD_WORDS: Record<UnreadWhy, (depth: number) => string> = {
  not_readable: (depth) => (depth === 0 ? "does not open for this user" : "holds a folder that does not open for this user"),
  too_many_names: () => `holds more than ${WALK_ENTRIES.toLocaleString("en-US")} names`,
  too_deep: () => `holds folders more than ${WALK_DEPTH} deep`,
  not_statable: () => "holds a name that could not be read",
};

/** The closed words for why a folder reads unread, as data carries them (selectionAt). */
export const UNREAD_WHYS: readonly UnreadWhy[] = ["not_readable", "too_many_names", "too_deep", "not_statable"];

/** What the folder holds, as the words after "The model folder" (or "that folder" in kit check's rows). */
const SELECTION_WORDS: Record<Exclude<SelectionReason, "unread">, (depth: number) => string> = {
  empty: (depth) => (depth === 0 ? "is empty" : "holds an empty folder"),
  link: () => "holds a link",
  hidden: () => "holds a hidden file or folder",
  hard_link: () => "holds a file with a second name on this disk",
  not_a_file: () => "holds something that is not a file or a folder",
  overlaps_kit: () => "overlaps the kit folder or the kit's work folder",
};

/**
 * Where the problem is, as data an agent reads (error.data.at, kit check's data.model_selection_at): a closed reason (the
 * problem's, or for `unread` why) and how deep the entry sits, never its name. A private folder's file names stay out of
 * every agent's and MCP client's output: only the person's own terminal lines name the entry (selectionWords, named).
 */
export const selectionAt = (p: SelectionProblem): { reason: string; depth: number } =>
  ({ reason: p.reason === "unread" ? p.why ?? "not_readable" : p.reason, depth: p.depth });

/** The entry's path as a person's terminal says it: whole when it is a plain name, else null (never printed). */
const nameShown = (p: SelectionProblem): string | null =>
  p.at === "." || p.reason === "overlaps_kit" || !PLAIN.test(shownName(p.at)) ? null : shownName(p.at);

/**
 * What the folder holds that keeps it from the selection, as words after a subject: "holds a link". `named`: words a
 * person reads in their own terminal (kit check's rows), with the entry's path when it prints: "holds a link (a/b)".
 */
export const selectionWords = (p: SelectionProblem, named = false): string => {
  const words = p.reason === "unread" ? UNREAD_WORDS[p.why ?? "not_readable"](p.depth) : SELECTION_WORDS[p.reason](p.depth);
  const name = named ? nameShown(p) : null;
  return name === null ? words : `${words} (${name})`;
};

/** What a person does about it: the folder rules, then the same command again. */
export const SELECTION_HINT = "Nothing was started. Give --model a folder that holds exactly the files your order selected: real files only, so not a Hugging Face cache snapshot (its files are links), no hidden files or folders such as .git or .cache, no empty folders, and kept apart from the kit folder. RightNow never downloads a private model.";

/** What a person does about a folder that could not be read whole: the same rules, read whole first. */
const UNREAD_HINT = `Nothing was started. RightNow reads every folder in it before a start: each must open for you, with at most ${WALK_ENTRIES.toLocaleString("en-US")} names in all and at most ${WALK_DEPTH} folders deep.${SELECTION_HINT.slice("Nothing was started.".length)}`;

/** The reasons a selection problem reads as, for a value that comes back from kit check's data (deploy). */
export const SELECTION_REASONS: readonly SelectionReason[] = ["empty", "link", "hidden", "hard_link", "not_a_file", "overlaps_kit", "unread"];

/** model_selection_differs: the folder cannot match the selection a private kit holds. `then` as modelFilesMissing reads it. */
export function selectionDiffers(o: { run_id: string; kit_dir: string; folder: string; problem: SelectionProblem; then?: string }): CliError {
  const unread = o.problem.reason === "unread";
  const names = o.problem.why === "not_statable" ? " Check file permissions and use printable ASCII names without backslashes or double quotes." : "";
  const hint = `${unread ? UNREAD_HINT : SELECTION_HINT}${names} Then ${o.then ?? "run the same command again"}.`;
  const e = new CliError("model_selection_differs",
    `The model folder ${selectionWords(o.problem)}, so ${unread ? "it cannot be checked against" : "it does not hold exactly"} the files your order selected.`, "usage",
    hint, { data: { run_id: o.run_id, kit_dir: o.kit_dir, model_dir: o.folder, reason: o.problem.reason, at: selectionAt(o.problem) } });
  // The entry's name goes in the person's terminal lines only (core/output.ts personWords), never in error.data or the
  // message an agent or an MCP client reads.
  const name = nameShown(o.problem);
  return name === null ? e : Object.assign(e, { person: `The entry: ${name}\n${hint}` });
}

/**
 * Refuse a model folder a private kit's selection cannot match, or one that could not be read whole, before a program of
 * the kit starts on it. A public kit: nothing. `entries`: the walk's bound (tests only).
 */
export function requirePrivateFolder(kit: Pick<LocalKit, "dir" | "manifest" | "uk">, folder: string,
  also: { then?: string; env?: Record<string, string | undefined>; entries?: number } = {}): void {
  if (!kit.uk.private_model) return;
  const problem = privateFolderProblem(kit, folder, also.env, also.entries);
  if (problem !== null) throw selectionDiffers({ run_id: kit.manifest.run_id, kit_dir: kit.dir, folder, problem, ...(also.then !== undefined ? { then: also.then } : {}) });
}
