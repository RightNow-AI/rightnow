import { AsyncLocalStorage } from "node:async_hooks";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { closeSync, existsSync, fstatSync, futimesSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { processStarted } from "../auth/winsec.ts";
import { endTreeOnWindows } from "../core/child.ts";
import { besideRenewal } from "../renew.ts";
import { upgradeAdvice } from "../api/client.ts";
import { CliError, forRun, localWriteReason, writeLast } from "../core/errors.ts";
import { homeMask, homeNames, pathArg } from "../core/files.ts";
import { clean, kitKeySet } from "../auth/session.ts";
import { awayLine, event, fmt, GPU_MACHINE, nextLine, nextStep, shellQuote, awayStep, fitHint, type Io, type Next } from "../core/output.ts";
import { writeProgress } from "../core/stderr.ts";
import { legacyPlan } from "../verify/evidence.ts";
import { KIT_KEYS, verifyManifest } from "./keys.ts";
import { replaceKitFile } from "./record.ts";
import { kitEngine, type KitEngine } from "./engine.ts";
import { ID, isStepList, readList, type AnyManifest, type Manifest, type StepList } from "./manifest.ts";
import { STEP_MARK, StepProcesses, stepMark } from "./started.ts";
import { readStep, STEP_SCHEMA, type StepManifest } from "./step.ts";
import { RETRY_MOST_S, sleep } from "../core/clock.ts";
import { beside, liveLine } from "../core/live.ts";
import { clock } from "./step-time.ts";
import { sharedGpuFile, systemHere } from "../own/able.ts";
import { gpuIdentity, gpuNumbers, gpuUuid, heldOnly, programsUnread, runtimeCards, runtimeOrderRead, selectedGpu, toolLeft, type GpuUse, type Report } from "../machine/doctor.ts";
import { hfRoots } from "../machine/hf.ts";
import { runtimeSays } from "../machine/driver-files.ts";
import { withProfile } from "../profiles/context.ts";
import { HOME_FILE, kitFolder, pullBeside, resolveKitDir } from "./home.ts";
import { LOG_MAX, type KitWatch } from "./on.ts";
import { asOwner, foldersAboveSafe, homeFileUnsafe, kitAboveUnsafe, kitFolderUnsafe, onlyMine, privateFolder, SELF, type Entry, type Owner } from "./owner.ts";
import { MANIFEST_FILE, passingRefusal, sha256File, SIGNATURE_FILE } from "./pull.ts";
import { verifyCrashed } from "./report.ts";
import { ensureServeCache, ensureVerifyWork, KIT_SCHEMAS, KIT_SCHEMA_V2, PROGRAM_FILES, readUkKit, RESULT_NAMES, serveCache, UK_MANIFEST, verifyRoot, verifyWork, verifyWorkPrivate, type ServeCache, type UkKit, type VerifyRef } from "./uk.ts";
import { modelListPaths, privateFolderPrint } from "./weights.ts";

/**
 * A kit on this machine, after `kit pull`. Before any step runs, the folder is checked again as if it had just been
 * downloaded: the signed list against a pinned key, then every file's size and sha256, with no file a link. A kit
 * that changed since it was pulled runs nothing, and neither does one another account could change after the check
 * (kit/owner.ts: the kit folder, every folder and file in it, and a kit home's file must be this user's, and neither
 * the group nor other users may write them, and no other account may rename the kit folder or a folder above it).
 * Steps run one at a time per kit (a lock file, and for verify a second one in its work folder), from the kit folder,
 * under the step's time limit, with a clean environment (STEP_ENV), and the whole process group is stopped at the limit.
 */

export interface LocalKit {
  dir: string;
  manifest: Manifest;
  manifest_sha256: string;
  files: number;
  bytes: number;
  /** The kit's own manifest.json: its programs and what it was measured at. */
  uk: UkKit;
  /** Where the engine build it fits comes from: what the signed list and manifest.json say, or nothing. */
  engine: KitEngine;
  /** What a file manager or a crash left in the folder, by name. None of it is part of the kit, and nothing loads it. Absent when there is none. */
  beside?: string[];
}

/** A step kit as its folder holds it, every file checked against its signed list (kit/step.ts). Only the commands that know this kind open one. */
export interface StepKit extends Pick<LocalKit, "dir" | "manifest_sha256" | "files" | "bytes" | "beside"> { manifest: StepList; step: StepManifest;
  /** The copy of the person's own program that lies where rightnow made it (own/program-kit.ts): a line leaves it out, since the command finds it by itself. */
  copy?: string }

/** A command that is for another kind of kit. Nothing of the kit is read or run, and the same line again ends the same way. */
const notThisKind = (at: Origin): unknown => forRun(new CliError("kit_not_ready", "This command is not for this kind of kit.", "refused",
  "Nothing was run. rightnow kit check says what the kit is and what it needs.", { retry: false }), at.runId);

/** The kit's four programs (kit/uk.ts). serve and rollback start an engine that runs until it is stopped. */
export type ProgramName = "serve" | "rollback" | "warm" | "verify";

type Env = Record<string, string | undefined>;

const MAX_MANIFEST = 64 * 1024 * 1024;

/** Where a kit came from, once its signed list has verified: its run, and the folder that holds the kit folder. */
interface Origin {
  runId: string;
  home: string;
  kitId: string;
  /** The kit folder itself: a pull moves it aside only while it has the name that a pull gives. */
  root: string;
}

/**
 * A kit that changed since it was pulled. Once the signature has verified, the hint is the exact pull that mends it:
 * `kit pull` moves the changed folder aside and downloads the kit again in its place. Before that `at` is the folder.
 */
function changed(what: string, at: Origin | string, one?: Wrong): CliError {
  const message = `The kit folder does not match its signed list: ${what}.`, data = one && { reason: "files_differ", differ: [one] };
  if (typeof at === "string") {
    const { words, next } = again(at);
    return new CliError("kit_changed", message, "refused", `${TAMPERED} Nothing was run. ${words}`, { next: [next], data });
  }
  const next = nextStep(["kit", "pull"], { name: "id", value: at.runId }, { dir: at.home, "expect-kit": at.kitId, "no-send": true });
  return new CliError("kit_changed", message, "refused", `${TAMPERED} Nothing was run. ${basename(at.root) === "kit-" + at.kitId ? "This folder is kept: the download moves it aside." : "This folder stays as it is."} Download the kit again: ${nextLine(next, true)}`, { next: [next], data });
}

/** The person's runs, each with its ID: the step where nothing on this machine can name the run. */
const myRuns = (): Next => nextStep(["runs"], null);
/** Nothing in the folder can be believed about its run, so no download line is made of it. */
const AGAIN_FROM_RUNS = "Nothing in this folder can name its run for certain. rightnow runs lists your runs with their IDs. Once you confirmed the run, rightnow kit pull with its ID downloads the kit again.";
/**
 * The way to a whole kit while the folder's own list cannot be believed. The home file beside the folder names the run
 * that it was pulled for. That is a hint and no proof, and it needs none: the pull checks what it downloads.
 */
function again(root: string): { words: string; next: Next } {
  const next = pullBeside(root);
  return next ? { words: `The file ${HOME_FILE} beside this folder names its run. Download the kit of that run again: ${nextLine(next, true)}`, next }
    : { words: AGAIN_FROM_RUNS, next: myRuns() };
}

/**
 * Why a path holds no kit, in closed words. Two of them are about a folder that carries RightNow's own marks: its signed
 * list is gone, or the kit that its home file names. Those two are grave. In the others nothing of a kit is there.
 */
export type NoKit = "no_path" | "not_a_folder" | "unreadable" | "empty" | "holds_kits" | "other_folder" | "no_signed_list" | "kit_gone";
/** Whether this refusal is about a folder that carries RightNow's marks and no kit that holds. */
export const marksWithoutKit = (e: CliError): boolean => e.code === "kit_not_found" && (e.data?.reason === "no_signed_list" || e.data?.reason === "kit_gone");
const NO_KIT: Readonly<Record<Exclude<NoKit, "holds_kits" | "no_signed_list" | "kit_gone">, string>> = {
  no_path: "There is no folder at that path.",
  not_a_folder: "That path is a file, not a kit folder.",
  unreadable: "That folder cannot be read here.",
  empty: "That folder is empty. There is no kit in it.",
  other_folder: "There is no kit in that folder.",
};
/** The signed list is gone, so nothing here says whether the folder is as RightNow signed it. */
export const NO_LIST = "If this was your kit, somebody may have changed it. Do not start it, and keep it for your security team.";

/** A path that holds no kit. It is a wrong path, never an alarm, and the path itself is not repeated. */
function noKit(reason: keyof typeof NO_KIT): CliError {
  return new CliError("kit_not_found", NO_KIT[reason], "not_found",
    "Nothing was run or changed. Give the folder that rightnow kit pull made: its name starts with kit-. No kit on this machine yet? rightnow runs lists your runs, and rightnow kit pull with a run's ID downloads its kit.",
    { data: { reason }, next: [myRuns()] });
}

/** Whether a folder carries a mark of RightNow's own: the name that a pull gives, a file that this CLI writes, or a kit's own manifest. */
function carriesMarks(root: string, names: readonly string[]): boolean {
  if (kitFolder(basename(root)) || names.some((n) => n === HOME_FILE || OWN_FILE.test(n))) return true;
  if (!names.includes(UK_MANIFEST)) return false;
  try {
    const at = join(root, UK_MANIFEST), st = lstatSync(at);
    if (!st.isFile() || st.size > MAX_MANIFEST) return false;
    const text = readFileSync(at, "utf8");
    return [...KIT_SCHEMAS, KIT_SCHEMA_V2, STEP_SCHEMA].some((s) => text.includes(`"${s}"`));
  } catch {
    // One that is there and cannot be read may be a kit's.
    return true;
  }
}

/** A folder with no signed list: a kit that lost it, a folder that holds kits, or nothing of ours. `named`: a home file names it as its kit. */
function noList(root: string, named: boolean): CliError {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return noKit("unreadable");
  }
  if (!named && names.length === 0) return noKit("empty");
  if (named || carriesMarks(root, names)) {
    const { words, next } = again(root);
    return new CliError("kit_not_found", "This kit folder has no signed list, so nothing shows that it is as RightNow signed it.", "not_found",
      `${NO_LIST} Nothing was run. A copy of a kit needs its hidden files too: their names start with a dot. ${words}`, { data: { reason: "no_signed_list" satisfies NoKit }, next: [next] });
  }
  const kits = names.filter((n) => kitFolder(n) && existsSync(join(root, n, MANIFEST_FILE))).sort();
  if (kits.length === 0) return noKit("other_folder");
  const next = nextStep(["kit", "check"], { name: "dir", value: join(root, kits[0]!) });
  return new CliError("kit_not_found", `That folder is no kit itself. It holds ${kits.length === 1 ? "one" : fmt(kits.length)}: ${someOf(kits)}.`, "not_found",
    `Nothing was run or changed. Give the kit folder itself: ${nextLine(next, true)}`, { data: { reason: "holds_kits" satisfies NoKit, kits: kits.slice(0, 64) }, next: [next] });
}

/** One file of the kit that is not as its signed list says. */
interface Differs { file: string; what: "missing" | "size" | "bytes" | "permission" | "unreadable" }
const DIFFERS: Readonly<Record<Differs["what"], string>> = { missing: "is missing", size: "has another size", bytes: "has other bytes", permission: "lost its run permission", unreadable: "cannot be read by this user" };

/** The one thing that ended the reading of a kit folder at once, by its place in the kit (shownEntry). */
interface Wrong { file: string; what: Differs["what"] | "link" | "not_a_file" | "not_a_folder" | "not_yours_alone" | "too_large" }

/** A line of a kit's own start script that keeps a cache in the kit folder, as an older kit's README starts it by hand. */
const OWN_CACHE = /^export [A-Z_]*CACHE[A-Z_]*="(?:\$\{[A-Z_]+:-)?\$KIT\/([A-Za-z0-9_-]{1,64})\}?"$/gm;
/**
 * Whether all that came in is caches that the kit's own signed scripts keep in this folder. Only after every signed
 * file was found whole, so the names are RightNow's own words. A link, a file and a folder of another account are none.
 * The folder is refused all the same: an engine loads a cache as code, and nothing here says who wrote this one.
 */
function onlyOwnCaches(l: SignedList, owner: Owner, added: readonly string[]): boolean {
  const names = new Set<string>();
  for (const file of [PROGRAM_FILES.serve, PROGRAM_FILES.rollback]) {
    if (l.manifest.files.some((f) => f.path === file)) for (const m of readFileSync(join(l.root, file), "utf8").matchAll(OWN_CACHE)) names.add(m[1]!);
  }
  return added.length > 0 && added.every((name) => {
    if (!names.has(name)) return false;
    const st = owner.lstat(join(l.root, name));
    return st.isDirectory() && !st.isSymbolicLink() && onlyMine(st, owner);
  });
}

/** Everything in the folder that is not as signed, by name, in one refusal. */
function notAsSigned(l: SignedList, differ: readonly Differs[], added: readonly string[], ownCaches = false): CliError {
  if (ownCaches) {
    const one = added.length === 1, id = l.manifest.kit_id.replace(/^kit_/, "").slice(0, 8);
    const lines = added.map((name) => `mv ${shellQuote(join(l.root, name))} ${shellQuote(join(dirname(l.root), `${name}-of-${id}`))}`);
    return new CliError("kit_changed", `The kit's own files are unchanged. The folder also holds ${someOf(added)}, which the kit's own programs make when they are started by hand.`, "refused",
      [`This is no sign of a change to the kit. Move ${one ? "it" : "them"} out of the kit folder, then run the same command again:`, ...lines,
        `The programs make ${one ? "it" : "them"} again when they need ${one ? "it" : "them"}. Started with rightnow, the kit keeps ${one ? "it" : "them"} outside this folder. Nothing was run.`].join("\n"),
      { data: { reason: "own_cache", entry: added[0], entries: added.slice(0, 64) } });
  }
  const words = [...differ.slice(0, SHOWN).map((d) => `${d.file} ${DIFFERS[d.what]}`), ...(differ.length > SHOWN ? [`${differ.length - SHOWN} more files differ`] : [])].join(", ");
  const say = [...(words ? [`The kit folder does not match its signed list: ${words}.`] : []), ...(added.length > 0 ? [`The kit folder holds something that is not part of the kit: ${someOf(added)}.`] : [])].join(" ");
  const data = { reason: differ.length > 0 ? "files_differ" : "entry_added", ...(added.length > 0 && { entry: added[0], entries: added.slice(0, 64) }), ...(differ.length > 0 && { differ: differ.slice(0, 64) }) };
  if (differ.length > 0) {
    const e = changed(words, l.at);
    return new CliError("kit_changed", say, "refused", e.hint, { next: e.next, data });
  }
  return new CliError("kit_changed", say, "refused", `${TAMPERED} The kit's own files are unchanged. If you know where ${added.length === 1 ? "that entry comes" : "those entries come"} from, move ${added.length === 1 ? "it" : "them"} out of the kit folder, then run the same command again. Nothing was run.`, { data });
}

function there(path: string, owner: Owner): boolean {
  try { owner.lstat(path); return true; } catch { return false; }
}

/** Whether the file system refused to let this user read a file: its rights are shut, which is neither a full disk nor a program that holds it. */
const mayNotRead = (e: unknown): boolean => ["EACCES", "EPERM"].includes((e as NodeJS.ErrnoException | null)?.code ?? "");

/** `file` is its place in the kit, as a person may read it (shownEntry), and `what` the words for it in a refusal. */
function regular(path: string, file: string, owner: Owner, at: Origin | string, what = file): number {
  let st: Entry;
  try {
    st = owner.lstat(path);
  } catch {
    throw changed(`${what} is missing`, at, { file, what: "missing" });
  }
  if (st.isSymbolicLink()) throw changed(`${what} is a link`, at, { file, what: "link" });
  if (!st.isFile()) throw changed(`${what} is not a file`, at, { file, what: "not_a_file" });
  if (!onlyMine(st, owner)) throw kitFolderUnsafe(what, file);
  return st.size;
}

/** A file as it stood when its bytes were hashed: where it is, its size, and when it last changed. */
type Seen = string;

/** One kit folder as a command opened it: the list, the signature and the keys it was checked with, and each file seen. */
interface Opened {
  keys: Readonly<Record<string, string>>;
  owner: Owner;
  list: string;
  signature: string;
  files: Map<string, Seen>;
}

/** The kit folders one command opened so far, by their real path. */
const opens = new AsyncLocalStorage<Map<string, Opened>>();

/** How a kit file's bytes are hashed when a kit is opened (pull.ts sha256File). Tests only replace it, to count them. */
export const kitHashing = { file: (path: string): Promise<string> => sha256File(path) };

/**
 * Run one command so each kit it opens is hashed once. A deploy opens its kit for the check, the kept verify, the warm,
 * the verify and both lines, and its start opens it again: after the first open, each later one checks every file as
 * before (its owner, links, size and run permission) and hashes again only a file that changed since (its place, its
 * size or the time it last changed). Inside one already running, `fn` shares that one's opens.
 */
export function kitOpensOnce<T>(fn: () => Promise<T>): Promise<T> {
  return opens.getStore() ? fn() : opens.run(new Map(), fn);
}

function seenOf(path: string): Seen | null {
  // Windows can report the same timestamps after a same-size rewrite. Never
  // use those timestamps to skip reading a signed file on a later open.
  if (process.platform === "win32") return null;
  try {
    const s = lstatSync(path, { bigint: true });
    return `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
  } catch {
    return null;
  }
}

/** A kit's signature as its folder keeps it, or as RightNow sends it with the list (kit/pull.ts). */
export interface KitSignature {
  key_id: string;
  signature: string;
}

/**
 * The step after a kit whose key this CLI no longer pins: a pull keeps files that still match and takes today's signature.
 * Without the key nobody can tell a changed list from the signed one, so that is said. A list that is no list at all is
 * damaged whatever its key.
 */
function unknownKey(e: CliError, root: string, list: string): CliError {
  const pull = pullBeside(root);
  let damaged = false;
  try { JSON.parse(list); } catch { damaged = true; }
  return new CliError(e.code, damaged ? "The kit's signed list is damaged, and its signature names a key this CLI does not know. The kit is not used." : e.message, e.exit, [
    `No kit code ran. ${damaged ? TAMPERED : "Without that key this check cannot tell whether the signed list was changed."} ${pull ? "Pull" : "Confirm the run and folder, then pull"} the kit to refresh its signature. Matching files stay in place.`,
    pull ? nextLine(pull, true) : "rightnow kit pull RUN_ID --dir KIT_HOME --no-send --json",
    "If the pull gives the same error, follow these steps.",
    upgradeAdvice(),
  ].join("\n"), pull ? { next: [pull] } : undefined);
}

function checkedProgram(list: SoldList): UkKit {
  const uk = readUkKit(list.root, list.manifest);
  // A missing rule cannot turn a planned comparison into an older one. A second version kit's check is read in its own
  // record and judged by nothing here (verify/report.ts readRecordResult), so no plan of a first version kit applies to it.
  if (uk.measure === undefined && uk.optimized && uk.grade === "envelope" && !uk.needsNewReader &&
      !legacyPlan({ dir: list.root, manifest: list.manifest })) uk.needsNewReader = true;
  return uk;
}

/**
 * Open and fully check a pulled kit folder, or the kit in use in a kit home (kit/home.ts). `keys` and `owner` are for
 * tests only; the CLI always uses the pinned KIT_KEYS and this process. `signed` is kit pull's only: the signature
 * RightNow sends now, checked in place of the one the folder keeps.
 */
export async function openKit(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS, owner: Owner = SELF, signed?: KitSignature): Promise<LocalKit> {
  const l = openList(dir, keys, owner, signed);
  if (!sold(l)) throw notThisKind(l.at);
  return { ...(await wholeFolder(l, keys, owner, !!signed)), manifest: l.manifest, uk: checkedProgram(l), engine: kitEngine(l.manifest) };
}

/** Open and fully check a kit folder of either kind: the kits sold so far, or a step kit. Its signed list says which. */
export async function openAnyKit(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS, owner: Owner = SELF, signed?: KitSignature): Promise<{ kit: LocalKit; step?: undefined } | { step: StepKit; kit?: undefined }> {
  const l = openList(dir, keys, owner, signed);
  if (!isStepList(l.manifest)) return { kit: await openKit(dir, keys, owner, signed) };
  return { step: { ...(await wholeFolder(l, keys, owner, !!signed)), manifest: l.manifest, step: readStep(l.root, l.manifest) } };
}

/** The folder's kit when it is a step kit, else null: whatever else is there, its own reader says what is wrong with it. */
export async function openStep(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS, owner: Owner = SELF): Promise<StepKit | null> {
  try {
    if (!isStepList(openList(dir, keys, owner).manifest)) return null;
  } catch {
    return null;
  }
  return (await openAnyKit(dir, keys, owner)).step ?? null;
}

/** The additional comparison inside the home lock, after the destination was opened in full. */
export async function recheckStepKit(kit: StepKit, keys: Readonly<Record<string, string>>): Promise<void> {
  const list = openList(kit.dir, keys, SELF);
  if (list.root !== kit.dir || createHash("sha256").update(list.text, "utf8").digest("hex") !== kit.manifest_sha256) {
    throw changed("the signed list changed during the update", list.at);
  }
  await wholeFolder(list, keys, SELF, false, true);
}

/** Every file of the folder against its signed list, and nothing added. */
async function wholeFolder(l: SignedList, keys: Readonly<Record<string, string>>, owner: Owner, signed: boolean, switching = false): Promise<Pick<LocalKit, "dir" | "manifest_sha256" | "files" | "bytes" | "beside">> {
  // A probe with another signature neither reads nor keeps what this command opened.
  const kits = signed ? undefined : opens.getStore();
  const same = signed ? null : seenBefore(l, keys, owner);
  kits?.delete(l.root);
  const seen = new Map<string, Seen>();
  const differ: Differs[] = [];
  const bytes = await checkFiles(l, owner, l.manifest.files, same, seen, differ);
  const { added, beside } = wholeWalk(l, owner);
  if (differ.length > 0 || added.length > 0) throw notAsSigned(l, differ, added, differ.length === 0 && onlyOwnCaches(l, owner, added));
  if (switching) for (const [path, was] of seen) {
    if (seenOf(join(l.root, path)) !== was) throw changed("a file changed during the update", l.at);
  }
  kits?.set(l.root, { keys, owner, list: l.text, signature: l.signature, files: seen });
  return { dir: l.root, manifest_sha256: createHash("sha256").update(l.text, "utf8").digest("hex"), files: l.manifest.files.length, bytes, ...(beside.length > 0 ? { beside } : {}) };
}

/**
 * Check the signed list and manifest.json, plus the plan when needed to recognize an older comparison. Enough to
 * say that no verify of it is kept before a large kit is hashed whole (kit verify --last). Every step that runs or
 * sends anything opens the kit whole first.
 */
export async function peekKit(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS, owner: Owner = SELF): Promise<Pick<LocalKit, "dir" | "manifest" | "manifest_sha256" | "uk">> {
  const l = openList(dir, keys, owner);
  if (!sold(l)) throw notThisKind(l.at);
  const differ: Differs[] = [];
  await checkFiles(l, owner, l.manifest.files.filter((f) => f.path === UK_MANIFEST), seenBefore(l, keys, owner), new Map(), differ);
  if (differ.length > 0) throw notAsSigned(l, differ, []);
  return { dir: l.root, manifest: l.manifest, manifest_sha256: createHash("sha256").update(l.text, "utf8").digest("hex"), uk: checkedProgram(l) };
}

/** The same for a folder of either kind. A step kit's signed list alone says which kit it is: none of its files are read here. */
export async function peekAnyKit(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS, owner: Owner = SELF): Promise<{ dir: string; manifest: AnyManifest; manifest_sha256: string }> {
  const l = openList(dir, keys, owner);
  return sold(l) ? peekKit(dir, keys, owner) : { dir: l.root, manifest: l.manifest, manifest_sha256: createHash("sha256").update(l.text, "utf8").digest("hex") };
}

/** The files of this very kit (its list, its signature, the same keys) as this command saw them when it hashed them, or null. */
function seenBefore(l: SignedList, keys: Readonly<Record<string, string>>, owner: Owner): Map<string, Seen> | null {
  const prior = opens.getStore()?.get(l.root);
  return prior && prior.keys === keys && prior.owner === owner && prior.list === l.text && prior.signature === l.signature ? prior.files : null;
}

/** A kit folder whose signed list verified: where it is, the list as read and as checked, and the signature it took. */
interface SignedList {
  root: string;
  text: string;
  signature: string;
  manifest: AnyManifest;
  at: Origin;
}
/** A list of the kits sold so far, the one kind that most commands know. */
type SoldList = SignedList & { manifest: Manifest };
const sold = (l: SignedList): l is SoldList => !isStepList(l.manifest);

/** The two files of ours that lie hidden in a kit folder, in the words of a refusal. */
const THE_LIST = `the signed list (${MANIFEST_FILE})`, THE_SIGNATURE = `the signature (${SIGNATURE_FILE})`;
/** The kit folder, its owner, the folders above it, and its signed list against a pinned key (or `signed`, kit pull's). */
function openList(dir: string, keys: Readonly<Record<string, string>>, owner: Owner, signed?: KitSignature): SignedList {
  const given = resolve(pathArg(dir));
  const target = resolveKitDir(dir);
  // The home file names the kit that runs: one another account can change is refused like the kit folder itself.
  if (target !== given) {
    let home: Entry | null = null;
    try {
      home = owner.lstat(join(given, HOME_FILE));
    } catch {
      home = null;
    }
    if (!home || !onlyMine(home, owner)) throw homeFileUnsafe();
  }
  let root: string;
  let top: Entry;
  try {
    root = realpathSync(target);
    top = owner.lstat(root);
  } catch (e) {
    throw noKit(["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "") ? "no_path" : "unreadable");
  }
  if (!top.isDirectory()) throw noKit("not_a_folder");
  const mPath = join(root, MANIFEST_FILE);
  const sPath = join(root, SIGNATURE_FILE);
  try {
    lstatSync(mPath);
  } catch {
    throw noList(root, target !== given);
  }
  if (!onlyMine(top, owner)) throw kitFolderUnsafe(undefined, undefined, asOwner(top, owner));
  // Another account that can rename the kit folder could put its own in its place after the check below.
  if (!foldersAboveSafe(dirname(root), owner)) throw kitAboveUnsafe();
  if (regular(mPath, MANIFEST_FILE, owner, root, THE_LIST) > MAX_MANIFEST) throw changed(`${THE_LIST} is too large`, root, { file: MANIFEST_FILE, what: "too_large" });
  let sig: { key_id?: unknown; signature?: unknown } | KitSignature;
  if (signed) {
    sig = signed;
  } else {
    regular(sPath, SIGNATURE_FILE, owner, root, THE_SIGNATURE);
    try {
      sig = JSON.parse(readFileSync(sPath, "utf8"));
    } catch {
      throw changed(`${THE_SIGNATURE} is not readable`, root, { file: SIGNATURE_FILE, what: "unreadable" });
    }
  }
  let text: string;
  try {
    text = readFileSync(mPath, "utf8");
  } catch (e) {
    if (mayNotRead(e)) throw changed(`${THE_LIST} cannot be read by this user`, root, { file: MANIFEST_FILE, what: "unreadable" });
    throw e;
  }
  if (typeof sig?.key_id !== "string" || typeof sig?.signature !== "string") throw changed(`${THE_SIGNATURE} is not readable`, root, { file: SIGNATURE_FILE, what: "unreadable" });
  try {
    verifyManifest(Buffer.from(text, "utf8"), sig.signature, sig.key_id, keys);
  } catch (e) {
    // A kit pulled under a key this CLI no longer pins is mended by a pull, which keeps its files when they still match.
    if (e instanceof CliError && e.code === "kit_key_unknown") throw unknownKey(e, root, text);
    // The list in this folder is not the one RightNow signed. That is the gravest thing a check can find, never a bad line.
    if (e instanceof CliError && e.code === "kit_signature_bad" && !signed) {
      const { words, next } = again(root);
      throw new CliError(e.code, `The signed list in this folder is not the one RightNow signed: ${MANIFEST_FILE} was changed, or its signature ${SIGNATURE_FILE}.`, e.exit, `${TAMPERED} Nothing was run. ${words}`, { next: [next] });
    }
    throw e;
  }
  const manifest = readList(text);
  // From here the run id is the signed list's own: a hint may name it.
  return { root, text, signature: `${sig.key_id}\n${sig.signature}`, manifest, at: { runId: manifest.run_id, home: dirname(root), kitId: manifest.kit_id, root } };
}

/**
 * Every file of `files` as the signed list says: no link on the way, this user's alone, its size, its run permission,
 * and its bytes. A file `same` saw as it stands now is not hashed again. Each file is kept in `seen` as it stood before
 * it was hashed. The bytes of all the files. One that is missing or not as signed goes into `differ`, so a person reads
 * all of them at once. A link or a file of somebody else ends it at once, by its name too.
 */
async function checkFiles(l: SignedList, owner: Owner, files: readonly Manifest["files"][number][], same: Map<string, Seen> | null, seen: Map<string, Seen>, differ: Differs[]): Promise<number> {
  const { root, at } = l;
  let bytes = 0;
  const folders = new Set<string>();
  for (const f of files) {
    const p = join(root, f.path), name = shownEntry(f.path);
    const not = (what: Differs["what"]) => { differ.push({ file: name, what }); };
    let gone = false;
    // Each folder on the way inside the kit, once: one another account can write lets it swap a program after the check.
    for (let d = dirname(p); d.length > root.length && d.startsWith(root) && !folders.has(d); d = dirname(d)) {
      folders.add(d);
      let st: Entry;
      try {
        st = owner.lstat(d);
      } catch {
        gone = true;
        continue;
      }
      const folder = shownEntry(relative(root, d).replaceAll("\\", "/"));
      if (st.isSymbolicLink()) throw changed(`the folder ${folder} is a link`, at, { file: folder, what: "link" });
      if (!st.isDirectory()) throw changed(`${folder} is not a folder`, at, { file: folder, what: "not_a_folder" });
      if (!onlyMine(st, owner)) throw kitFolderUnsafe(`the folder ${folder}`, folder);
    }
    if (gone || !there(p, owner)) { not("missing"); continue; }
    const size = regular(p, name, owner, at);
    // A folder on the way replaced by a link resolves somewhere else.
    if (realpathSync(p) !== p) throw changed(`${name} is reached through a link`, at, { file: name, what: "link" });
    if (size !== f.bytes) { not("size"); continue; }
    if (process.platform !== "win32" && f.executable && (lstatSync(p).mode & 0o100) === 0) { not("permission"); continue; }
    const now = seenOf(p);
    if (now === null || same?.get(f.path) !== now) {
      let sha256: string;
      try {
        sha256 = await kitHashing.file(p);
      } catch (e) {
        if (!mayNotRead(e)) throw e;
        not("unreadable");
        continue;
      }
      if (sha256 !== f.sha256) { not("bytes"); continue; }
    }
    if (now !== null) seen.set(f.path, now);
    bytes += size;
  }
  return bytes;
}

/**
 * This CLI's own files at the top of a kit folder, by their exact names: the list and its signature, locks, logs, and what
 * a check or a start keeps between two commands. An older CLI kept RightNow's answer about the engine there too: it is
 * known by its name and never read. A file that is replaced stands beside its name for a moment, with a number of its own.
 */
const OWN_FILE = new RegExp(`^\\.rightnow-(?:(?:manifest|signature|engine|deploy|deploy-[A-Za-z0-9_-]{1,64}|verify\\.(?:model|posted|dispatch))\\.json|lock|run-[0-9a-f]{64}\\.lock|(?:serve|rollback|warm|verify)\\.log|verify\\.(?:pid|active|out|attempt|claim))(?:\\.takeover)?(?:(?:\\.[0-9a-f]{1,24}){1,2}\\.tmp)?$`);
/** Python's bytecode folder. */
const BYTECODE = "__pycache__";
/** What a file manager, a network drive or a crash leaves in any folder. None of these names can be loaded as code: they are named and refuse nothing. */
const LEFT_BEHIND = /^(?:\.DS_Store|Thumbs\.db|desktop\.ini|\.nfs[0-9a-f]{1,64}|core(?:\.[0-9]{1,10})?)$/;

/** The folder entry as a person may read it: at most 80 plain characters, never a control or direction mark. */
const shownEntry = (rel: string): string => (rel.length > 80 ? "..." + rel.slice(-77) : rel).replace(/[^\x20-\x7e]/g, "?");
/** At most this many names in one sentence. */
const SHOWN = 8;
const someOf = (names: readonly string[]): string => names.slice(0, SHOWN).join(", ") + (names.length > SHOWN ? ` and ${names.length - SHOWN} more` : "");

/**
 * The whole folder against the signed list. A file ADDED to it is a change as much as a changed one: an engine, Python or
 * the kit's own check loads what lies beside its programs. So every entry has to be a file of the list, a folder on the way
 * to one, or a file of this CLI's own (OWN_FILE), a regular one. Everything else is `added`, wherever it lies and whatever
 * it is called: no folder is left out of the walk. `beside` are the few names a file manager leaves. Names are compared
 * exactly. This changes nothing in the folder.
 */
function wholeWalk(l: SignedList, owner: Owner): { added: string[]; beside: string[] } {
  const added: string[] = [], beside: string[] = [];
  const files = new Set(l.manifest.files.map((f) => f.path));
  const folders = new Set<string>();
  for (const path of files) for (let at = path.lastIndexOf("/"); at > 0; at = path.lastIndexOf("/", at - 1)) folders.add(path.slice(0, at));
  const visit = (prefix: string): void => {
    let names: string[];
    try {
      names = readdirSync(join(l.root, prefix)).sort();
    } catch (e) {
      // What lies in a folder that this user may not list cannot be held to the list.
      if (mayNotRead(e)) throw changed(`${prefix ? `the folder ${shownEntry(prefix.slice(0, -1))}` : "the kit folder"} cannot be read by this user`, l.at);
      throw e;
    }
    for (const name of names) {
      const rel = prefix + name;
      if (files.has(rel)) continue;
      let st: Entry;
      try {
        st = owner.lstat(join(l.root, rel));
      } catch {
        // Gone since the folder was listed: a lock or a log of another command.
        continue;
      }
      const link = st.isSymbolicLink();
      if (!link && st.isDirectory() && folders.has(rel)) visit(rel + "/");
      else if (!link && st.isFile() && prefix === "" && (OWN_FILE.test(name) || (RESULT_NAMES as readonly string[]).includes(name))) continue;
      else if (!link && st.isFile() && LEFT_BEHIND.test(name)) beside.push(shownEntry(rel));
      else added.push(shownEntry(rel));
    }
  };
  visit("");
  return { added, beside };
}

/** What a person hears about a kit that is not the one they got. It comes first: a new pull is what follows, not the answer. */
export const TAMPERED = "Somebody may have changed this kit. Do not start it, and keep it for your security team.";

/**
 * Once more right before a program of the kit starts, under its lock: no compiled file beside a checked source is loaded
 * in its place, not even one that came after the check of the folder. One that cannot be removed starts nothing. The programs get
 * PYTHONDONTWRITEBYTECODE, so none comes back. (PYTHONPYCACHEPREFIX would also hide the installed engine's own bytecode
 * and make every start compile it again.)
 */
export function dropBytecode(kit: Pick<LocalKit, "dir">): void {
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const at = join(dir, entry.name);
      if (entry.name === BYTECODE) rmSync(at, { recursive: true, force: true });
      else visit(at);
    }
  };
  try {
    visit(kit.dir);
  } catch {
    throw new CliError("kit_changed", "Compiled Python files in the kit folder could not be removed.", "refused",
      "Nothing was run. Remove the __pycache__ folders inside the kit folder, or pull the kit into a folder you can write to.");
  }
}

export const LOCK = ".rightnow-lock";

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: string }).code === "EPERM";
  }
}

/** Native process creation time as an exact string (Linux clock ticks or Windows FILETIME). */
export function processStart(pid: number): string | null {
  if (process.platform === "win32") return processStarted(pid);
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
}

/**
 * The kit locks this process holds now: one process (the MCP server) may run two steps at once. Each is kept by heldKey,
 * so the same lock reached by another name (a link to its folder, or on Windows another case) is still this process's.
 */
const heldHere = new Set<string>();

/**
 * One name for a lock however its folder was written: the folder's real path (its links followed, and on Windows the
 * case the disk keeps), and on Windows in lower case, where names differ in case only for the same file. A folder that
 * cannot be read keeps the name it was given.
 */
function heldKey(path: string): string {
  let at = resolve(path);
  try {
    at = join(realpathSync.native(dirname(at)), basename(at));
  } catch {
    // a folder not there (yet): the name as given
  }
  return process.platform === "win32" ? at.toLowerCase() : at;
}

const pidOf = (t: string | undefined): number | null => {
  const pid = Number.parseInt(t ?? "", 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
};

/** Is `pid` alive as the process that started at `start` ("-" or none: alive is enough)? */
export function liveAs(pid: number, start: string | undefined): boolean {
  if (!alive(pid)) return false;
  const known = start && start !== "-" ? start : null;
  const now = known ? processStart(pid) : null;
  return now === null || now === known;
}

const FOREIGN_LOCK_MS = 120_000;
function foreignLock(text: string): boolean {
  const space = lockSpace(text);
  return !!space && space !== pidSpace();
}

/**
 * Who holds a lock: "cli" when its writer still runs, the program's process group when the writer is gone but the
 * program it started still runs (a CLI killed hard cannot stop it), else null. The lock reads "pid start", and once a
 * program runs "pid start group group-start". When the writer's pid is this process, it holds the lock only if this
 * process holds that lock now (a container restarted with the same pids left it otherwise). A pid that now belongs to
 * a process that started at another time is not the writer, and neither is one that ended and that nobody collected.
 */
export function lockHolder(text: string, self = process.pid, ownHeld = false, path?: string): "cli" | number | null {
  if (foreignLock(text)) {
    const st = path && lstatSync(path, { throwIfNoEntry: false });
    return st && Date.now() - st.mtimeMs < FOREIGN_LOCK_MS ? "cli" : null;
  }
  const [pidText, start, groupText, groupStart] = text.trim().split(" ");
  const pid = pidOf(pidText);
  if (pid === null) return null;
  if (pid === self) return ownHeld ? "cli" : null;
  if (liveAs(pid, start) && !unreaped(pid)) return "cli";
  const group = pidOf(groupText);
  return group !== null && group !== self && liveAs(group, groupStart) ? group : null;
}

/** Is the lock held, by its writer or by the program it started? */
export function lockHeld(text: string, self = process.pid, ownHeld = false, path?: string): boolean {
  return lockHolder(text, self, ownHeld, path) !== null;
}

/**
 * Once a program runs, its lock names its process group too, so a step after a CLI killed hard (SIGKILL, out of
 * memory, a harness that kills the CLI alone) is refused while the program still holds the GPUs. Written whole, then
 * renamed over the lock, so no reader sees half of it.
 */
function lockGroup(paths: readonly string[], child: number): void {
  const text = ownerLine(child);
  for (const path of paths) {
    try {
      replaceKitFile(path, text, 0o600, () => ownLock(readFileSync(path, "utf8"), text));
    } catch {
      // the lock stays as it was: it still names this CLI while it runs
    }
  }
}

/**
 * Is a verify of this kit running now: its work folder's lock held by a live process? Only verify takes that lock (for
 * a kit made before 2026-12-04 too), so a kit that serves, holding the kit's own lock, still has its kept result read.
 */
export function verifyRunning(kit: { manifest: { kit_id: string } }, env: Env = process.env): boolean {
  return activeLock(join(verifyWork(kit.manifest.kit_id, env), LOCK));
}

export function activeLock(path: string): boolean {
  try {
    return lockHeld(readFileSync(path, "utf8"), process.pid, heldHere.has(heldKey(path)), path);
  } catch {
    return false;
  }
}

/** Is a verify result kept for this kit: in its work folder, or in the kit folder for a kit made before 2026-12-04? */
export function hasVerifyOut(kit: Pick<LocalKit, "dir" | "manifest" | "manifest_sha256" | "uk">, env: Env = process.env): boolean {
  return [verifyWork(kit, env), kit.dir].some((dir) => existsSync(join(dir, kit.uk.verifyOut)));
}

/** When the kept verify result was written (ms), read where hasVerifyOut reads it; null when none is kept. */
export function verifyOutTime(kit: LocalKit, env: Env = process.env): number | null {
  for (const dir of [verifyWork(kit, env), kit.dir]) {
    try {
      return statSync(join(dir, kit.uk.verifyOut)).mtimeMs;
    } catch {
      // not here
    }
  }
  return null;
}

// ---- a verify started in the background (`kit verify --detach`, and over MCP by default)

/** Set for the CLI a detached verify runs as: it ignores SIGHUP and never detaches again. */
export const DETACHED_ENV = "RIGHTNOW_VERIFY_DETACHED";
/** The detached verify's record, beside the work folder's lock: who runs it, since when, with which limit. */
export const DETACH_RECORD = ".rightnow-verify.pid";
// An index for the GPU guard only. It never supplies a completed result or permission to report.
const DETACH_ACTIVE = ".rightnow-verify.active";
/** The detached CLI's own output (its JSON events, then its one JSON document), in the work folder. */
export const DETACH_OUT = ".rightnow-verify.out";

export interface Detached {
  pid: number;
  /** When that process started (Linux clock ticks or Windows FILETIME), so a reused pid is told apart. */
  start: string | null;
  started_ms: number;
  limit_s: number | null;
  post: boolean;
  /** A step kit's first look, and not its whole test. */
  look?: true;
  /** A step kit's check with examples of the person's own. */
  requests?: true;
  /** A step kit's look at the answers alone, beside something else that uses the GPU (kit/step-answers.ts). */
  answers?: true;
  /** Only a look beside the person's own server: its port. */
  beside?: number;
  /** Distinguish an old or incomplete record from an explicit local choice. */
  post_unrecorded?: true;
  kit_dir: string | null;
  /** An explicitly requested public-kit warm-up before a deploy or update verification. */
  warm_ref?: string;
  /**
   * "update": rightnow update started it over MCP (kit/update.ts), which takes only the result of a verify it started
   * itself, and reads how it ended once. Absent for any other start.
   */
  by?: "update";
  /** Original launcher after update consumed its result. Never authorizes a second update read. */
  consumed_by?: "update";
}

/** Most a record or the output file is read: a record is a few hundred bytes, the output its last 1 MB. */
const RECORD_MAX = 4096;
const OUT_WINDOW = 1024 * 1024;

/**
 * A file of the detached verify in the kit's work folder, trusted as readVerifyOut trusts the result there: the work
 * folder and the folders above it private to this user (kit/uk.ts verifyWorkPrivate), the file a plain file (not a
 * link) this user owns. Another account's record or output is never read, so it can neither block the GPUs, nor say a
 * verify runs, nor name an error or a post that never happened. null: not there, or not trusted. `owner` is for tests.
 */
function workFile(kitId: VerifyRef, name: string, env: Env, owner: Owner = SELF): { path: string; size: number } | null {
  const work = verifyWork(kitId, env);
  const path = join(work, name);
  let st: Entry;
  try {
    st = owner.lstat(path);
  } catch {
    return null;
  }
  if (!st.isFile() || st.isSymbolicLink()) return null;
  if (owner.uid !== null && st.uid !== owner.uid) return null;
  return verifyWorkPrivate(kitId, env, owner, work) ? { path, size: st.size } : null;
}

/** The detached verify's record of kit `kitId`, member by member; null when there is none, it does not read, or it is not trusted (workFile). */
export function readDetached(kitId: VerifyRef, env: Env = process.env, owner: Owner = SELF): Detached | null {
  return workerRecord(kitId, DETACH_RECORD, env, owner);
}

function workerRecord(ref: VerifyRef, name: string, env: Env, owner: Owner): Detached | null {
  return readWorker(workFile(ref, name, env, owner));
}

function readWorker(f: { path: string; size: number } | null): Detached | null {
  if (!f || f.size > RECORD_MAX) return null;
  let r: Record<string, unknown>;
  try {
    const text = readFileSync(f.path, "utf8");
    if (text.length > RECORD_MAX) return null;
    r = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof r !== "object" || r === null) return null;
  const pid = typeof r.pid === "number" && Number.isInteger(r.pid) && r.pid > 0 ? r.pid : null;
  if (pid === null) return null;
  return {
    pid,
    start: typeof r.start === "string" && /^[0-9]{1,20}$/.test(r.start) ? r.start : null,
    started_ms: typeof r.started_ms === "number" && Number.isFinite(r.started_ms) ? r.started_ms : 0,
    limit_s: typeof r.limit_s === "number" && Number.isFinite(r.limit_s) ? r.limit_s : null,
    post: r.post === true,
    ...(r.look === true && { look: true as const }),
    ...(r.requests === true && { requests: true as const }),
    ...(r.answers === true && { answers: true as const }),
    ...(typeof r.beside === "number" && Number.isInteger(r.beside) && r.beside >= 1 && r.beside <= 65_535 && { beside: r.beside }),
    ...(typeof r.post !== "boolean" || r.post_unrecorded === true ? { post_unrecorded: true as const } : {}),
    kit_dir: typeof r.kit_dir === "string" && r.kit_dir.length < 4096 ? r.kit_dir : null,
    ...(typeof r.warm_ref === "string" && /^(home|copy|update)\.[a-f0-9]{64}$/.test(r.warm_ref) ? { warm_ref: r.warm_ref } : {}),
    ...(r.by === "update" ? { by: "update" as const } : r.consumed_by === "update" ? { consumed_by: "update" as const } : {}),
  };
}

/** Locations only. A finished launch can still name a copy, but says nothing about what is running. */
export function* recordedKitDirs(id: string, names: string[], env: Env = process.env): Generator<string> {
  if (!ID.test(id) || !verifyWorkPrivate(id, env)) return;
  const work = verifyWork(id, env);
  for (const name of [DETACH_RECORD, DETACH_ACTIVE, ...names.filter(n => /^copy-[a-f0-9]{64}$/.test(n))]) {
    const copy = name.startsWith("copy-"), folder = copy ? join(work, name) : work;
    if (copy && !privateFolder(folder, SELF)) continue;
    const path = join(folder, copy ? DETACH_RECORD : name);
    try {
      const st = lstatSync(path);
      if (!st.isFile() || !onlyMine(st, SELF) || st.nlink !== 1) continue;
      const dir = readWorker({ path, size: st.size })?.kit_dir;
      if (dir) yield dir;
    } catch { /* Absent or unreadable record. */ }
  }
}

/** Written whole beside its final name, then renamed over it (mode 0600), so a reader never sees half of it. */
export function writeDetached(work: string, r: Detached): void {
  replaceKitFile(join(work, DETACH_RECORD), JSON.stringify(r));
}

export function recordLaunch(root: string, work: string, r: Detached): void {
  if (root !== work) replaceKitFile(join(root, DETACH_ACTIVE), JSON.stringify(r));
  writeDetached(work, r);
}

/** A deploy poll can only use the copy just checked by this command. */
export function checkedWorker(kitId: string, dir: string): Detached | null {
  const list = opens.getStore()?.get(dir)?.list;
  if (!list) return readDetached(kitId);
  return readDetached({ dir, manifest: { kit_id: kitId }, manifest_sha256: createHash("sha256").update(list, "utf8").digest("hex") });
}

/**
 * Has `pid` ended without being reaped yet (Linux /proc state Z or X)? A detached verify has no parent once the CLI that
 * started it exits, and in a container whose first process reaps nothing it stays a zombie for good: kill(pid, 0) still
 * succeeds on it, so alive alone would read it running forever. false where /proc cannot be read.
 */
function unreaped(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const state = stat.charAt(stat.lastIndexOf(")") + 2);
    return state === "Z" || state === "X";
  } catch {
    return false;
  }
}

/**
 * Is the process the record names still that process, running? On Linux the record must name when it started (the
 * CLI writes it from /proc), so a pid reused since, or a record without it, is not a verify that runs.
 */
export const detachedAlive = (r: Detached, platform: string = process.platform): boolean =>
  (platform !== "linux" || r.start !== null) && liveAs(r.pid, r.start ?? undefined) && !unreaped(r.pid);

/** The shared GPU guard includes both the original folder and additional copies. */
export function liveDetached(kitId: string, env: Env = process.env): Detached | null {
  const other = workerRecord(kitId, DETACH_ACTIVE, env, SELF);
  if (other && detachedAlive(other)) return other;
  const first = readDetached(kitId, env);
  return first && detachedAlive(first) ? first : null;
}

export function selectedWorker(kit: LocalKit): Detached | null {
  const r = readDetached(kit);
  const live = liveDetached(kit.manifest.kit_id);
  if (live && (live.kit_dir !== kit.dir || live.pid !== r?.pid || live.start !== r.start || live.started_ms !== r.started_ms)) {
    throw new CliError("kit_busy", "The running verification does not confirm this kit folder.", "refused",
      "Nothing new started. Check status with kit verify --last on the original kit and model folders.");
  }
  // The shared record is a GPU guard. It can contradict the recorded launch,
  // but it can never establish a reporting choice or authorize an update.
  if (live && r && (live.post !== r.post || live.post_unrecorded !== r.post_unrecorded ||
      live.by !== r.by || live.consumed_by !== r.consumed_by || live.warm_ref !== r.warm_ref)) {
    throw new CliError("kit_busy", "The records for the running verification disagree.", "refused",
      "The reporting choice is unknown. Wait for the check to finish, then review the original kit and model folders.");
  }
  return r;
}

/** The detached verifies alive now, of any kit, read from each kit's work folder under `rightnow/verify`; not this process. */
export function detachedRunning(env: Env = process.env): { kit_id: string; pid: number; kit_dir: string | null }[] {
  let names: string[];
  try {
    names = readdirSync(verifyRoot(env));
  } catch {
    return [];
  }
  const found: { kit_id: string; pid: number; kit_dir: string | null }[] = [];
  for (const kit_id of names.slice(0, 1000)) {
    // A work folder that is not private to this user is skipped (readDetached reads nothing from it).
    const r = liveDetached(kit_id, env);
    if (r && r.pid !== process.pid) found.push({ kit_id, pid: r.pid, kit_dir: r.kit_dir });
  }
  return found;
}

/** The detached CLI's output, one JSON value a line (at most its last 1 MB); lines that do not parse are left out. */
function detachedLines(kitId: VerifyRef, env: Env, owner: Owner = SELF): unknown[] {
  const f = workFile(kitId, DETACH_OUT, env, owner);
  if (!f) return [];
  let text: string;
  try {
    const fd = openSync(f.path, "r");
    try {
      const size = Math.max(0, statSync(f.path).size);
      const len = Math.min(size, OUT_WINDOW);
      const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, size - len);
      text = buf.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return [];
  }
  const lines: unknown[] = [];
  for (const line of text.split(/\r?\n/)) {
    try {
      if (line.trim()) lines.push(JSON.parse(line));
    } catch {
      // a line cut by the 1 MB window, or not the CLI's own
    }
  }
  return lines;
}

/**
 * The model folder a verify of this kit measured, kept beside its result in the work folder: written by runStep inside
 * the verify's own lock, right after an earlier result is cleared and before the program starts, so a result kept there
 * is always this record's. A kept result is reused only for the same folder and revision (kit/run.ts verifyCommand
 * --last with --model): another model's weights never read as verified. Read on this machine only, never sent.
 */
export const VERIFY_MODEL = ".rightnow-verify.model.json";

/** Identifies the actual kit in this user's cache only. Never part of a report. */
export function verifyOrigin(kit: Pick<LocalKit, "dir" | "manifest_sha256">): string {
  return createHash("sha256").update(JSON.stringify([kit.dir, kit.manifest_sha256])).digest("hex");
}

export interface VerifyModel {
  speed_warning?: "gpu_unread";
  /** Absent on older checks. A malformed new record never confirms the selected copy. */
  kit_origin?: string | null;
  /** The model's folder, its real path, as the verify program got it in MODEL. */
  folder: string;
  /** The Hugging Face snapshot's revision when the folder is one (snapshots/<40 hex>), else null. */
  revision: string | null;
  /** The weights in the folder when the verify began (modelPrint, with the kit's list); null when the folder could not be read whole. */
  print: string | null;
  /**
   * How `print` was read: 2 by modelPrint (the kit's list and the folders that did not open count in it), 1 by a CLI
   * that read only config.json and the weight files (modelPrintV1), which a record with no version was written by.
   */
  print_v: number;
  started_ms: number;
  /**
   * This machine's GPU driver when the verify began, as doctor reads it: a kept result counts only under the same driver
   * (kit/run.ts verifyCommand --last). null when it was not read, or in a record a CLI before 2.6.17 wrote.
   */
  driver?: string | null;
  /** The engine (name and version) and the GPUs (name and count) doctor read then, compared the same way; null when not read. */
  engine?: string | null;
  gpus?: string | null;
  /** Absent on older checks. Explicit null means there was no usable GPU reading. */
  hardware?: CheckedHardware | null;
}

type CheckedHardware = Pick<NonNullable<Report["gpu"]>, "vendor" | "memory_gb" | "runtime">;

/** What a kept verify was measured on, as runStep keeps it beside the result: each part null when doctor did not read it. */
export interface VerifiedOn {
  speed_warning?: "gpu_unread";
  driver: string | null;
  engine: string | null;
  gpus: string | null;
  hardware?: CheckedHardware | null;
}

/** A GPU driver's version as doctor keeps it: digits, letters and dots, never a sentence. */
const DRIVER = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/;
/** An engine as "name version", or GPUs as "count x name", as onOf writes them: a short line of plain words. */
const ON_WORDS = /^[0-9A-Za-z][0-9A-Za-z ._+()-]{0,95}$/;
const word = (v: unknown, shape: RegExp): string | null => (typeof v === "string" && shape.test(v) && v !== "unknown" ? v : null);

// Rebuild from a closed set both ways. Never store the probe, its live usage or device identifiers.
function checkedHardware(value: unknown): CheckedHardware | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { vendor, memory_gb, runtime } = value as Record<string, unknown>;
  if ((vendor !== "nvidia" && vendor !== "amd") || typeof memory_gb !== "number" ||
      !Number.isSafeInteger(memory_gb) || memory_gb < 0) return;
  return { vendor, memory_gb, runtime: word(runtime, DRIVER) };
}

/** The print version writeVerifyModel writes (VerifyModel.print_v). */
export const PRINT_V = 2;

/**
 * The mark of a verify that has not finished, in the kit's work folder: runStep writes it before the program starts and
 * removes it only once the program exited 0 by itself (no limit, stop or log it could not write). A result kept beside
 * it was written by a run that never said it finished (a CLI killed hard), so it counts for nothing. Read on this
 * machine only, never sent.
 */
export const VERIFY_ATTEMPT = ".rightnow-verify.attempt";

function workMarker(kitId: VerifyRef, name: string, env: Env): boolean {
  try {
    lstatSync(join(verifyWork(kitId, env), name));
    return true;
  } catch (e) {
    // Only a missing marker is evidence of its absence.
    return (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

/** Is a verify of kit `kitId` marked as not finished (VERIFY_ATTEMPT)? A mark of any kind there counts. */
export function verifyUnfinished(kitId: VerifyRef, env: Env = process.env): boolean {
  return workMarker(kitId, VERIFY_ATTEMPT, env);
}

/** With no readable model record, even a partial background record rules out an empty cache. */
export function partialVerifyCache(kitId: VerifyRef, env: Env = process.env): boolean {
  return [VERIFY_MODEL, VERIFY_ATTEMPT, DETACH_RECORD, DETACH_OUT, VERIFY_POSTED, VERIFY_DISPATCH].some(name => workMarker(kitId, name, env));
}

/** Called only for an approved start, under the shared kit lock or launch claim.
 * Preserve the first copy's files and unassigned history. Reads never allocate. */
export function measurementWork(kit: LocalKit): string {
  const id = kit.manifest.kit_id;
  const root = ensureVerifyWork(id);
  if (verifyWork(kit) !== root) return ensureVerifyWork(kit);
  const saved = readVerifyModel(id);
  const worker = readDetached(id);
  // The parent's new output stream can appear before it publishes the PID. It
  // is not an earlier result. Parent and child must select the same workspace.
  const oldResult = verifyModelPresent(id) || RESULT_NAMES.some(name => workMarker(id, name, process.env));
  const other = (worker && worker.kit_dir !== kit.dir) ||
    (saved?.kit_origin !== undefined ? saved.kit_origin !== verifyOrigin(kit) : oldResult);
  return other ? ensureVerifyWork(kit, process.env, SELF, true) : root;
}

/** A detached launch failed before the OS created a child. The caller still holds claimDetach.
 * Take runStep's work lock too. Never unlink a stale, replaced or already written marker.
 * Restore the last PID record before exposing its result again. */
export async function cancelLaunch(work: string, mark: number | undefined, prev: Detached | null, root = work): Promise<void> {
  if (mark === undefined && !prev) return;
  await lockAt(join(root, LOCK), async () => {
    const path = join(work, VERIFY_ATTEMPT);
    if (mark !== undefined) {
      const mine = fstatSync(mark, { bigint: true });
      const at = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      if (!at?.isFile() || at.size !== 0n || at.nlink !== 1n || at.ino === 0n || at.ino !== mine.ino || at.dev !== mine.dev) return;
    }
    // A completed foreground run may already have cleared an older marker and retired the record.
    if ((mark === undefined && !existsSync(path)) || existsSync(join(work, DETACH_RECORD))) return;
    if (prev) writeDetached(work, prev);
    if (mark !== undefined) rmSync(path);
  });
}

/** A folder's snapshot revision: its name, when it sits in a Hugging Face cache's snapshots folder. */
export function snapshotRevision(folder: string): string | null {
  const name = basename(folder);
  return basename(dirname(folder)) === "snapshots" && /^[0-9a-f]{40}$/.test(name) ? name : null;
}

/** The files a model's weights are kept in, by their ending: the print names each with what its file system says of it. */
const WEIGHT_FILE = /\.(safetensors|bin|pt|pth|gguf|ckpt|h5|msgpack|onnx)$/i;
/** How deep, and over how many entries, the print looks: weights sit at the top of a model folder or a level or two down. */
const PRINT_DEPTH = 3;
const PRINT_ENTRIES = 10_000;
/** The most of config.json the print reads. */
const CONFIG_MAX = 16 * 1024 * 1024;

type FileFacts = [size: string, ino: string, mtime: string, ctime: string, link: string | null];

/** What the file system says of the file at `path`, read where it points when it is a link; null when it is no file there. */
function fileFacts(path: string): FileFacts | null {
  try {
    const own = lstatSync(path, { bigint: true });
    const link = own.isSymbolicLink() ? readlinkSync(path) : null;
    const st = link !== null ? statSync(path, { bigint: true }) : own;
    return st.isFile() ? [String(st.size), String(st.ino), String(st.mtimeNs), String(st.ctimeNs), link] : null;
  } catch {
    return null; // gone, or a link that points nowhere
  }
}

/**
 * A cheap print of the weights in a model folder: the sha256 of its config.json with, for every weight file, its name,
 * size, inode, and modify and change times, and where it points when it is a link (a Hugging Face snapshot's names the
 * blob by its content's hash), never the weights' bytes. Other weights put in the same folder since a verify read as
 * another model, also ones of the same size written over a file in place or renamed over it: the change time moves on
 * every write, and on Linux and macOS no tool sets it back (on Windows a program can set it, which is why the inode and
 * the modify time are read beside it). The times are read in nanoseconds and the inode whole, as the file system gives
 * them, so a file system that reports no inode still has its times. Folders and files whose name starts with a dot are
 * left out; a file reached through a link is read where it points, a folder reached through one is not followed.
 *
 * `listed` is the kit's signed list of the model's files (kit/weights.ts modelListPaths): each of them is named in the
 * print the same way whatever its name, ending or depth, and one that is not there is named as missing. A folder inside
 * this user may not open is named as such (no program of the kit, which runs as this user, reads it either).
 *
 * null when the folder could not be read whole: the folder itself or a folder in it did not open for another reason, or
 * it holds more entries than the print reads. Such a print is unknown, and an unknown print is never the same weights
 * as another one. Never sent.
 */
export function modelPrint(folder: string, listed: readonly string[] | null = null): string | null {
  const r = printRead(folder);
  if (r === null) return null;
  const { config, weights, closed } = r;
  // A folder with no list and none closed prints as it always has, so a verify kept before still counts for it.
  if (listed === null && closed.length === 0) return createHash("sha256").update(JSON.stringify({ config, weights })).digest("hex");
  const files = [...new Set(listed ?? [])].sort().map((at) => [at, fileFacts(join(folder, at))] as const);
  return createHash("sha256").update(JSON.stringify({ config, weights, closed, listed: files })).digest("hex");
}

/**
 * The print a CLI before print version 2 kept (VerifyModel.print_v 1): config.json and the weight files alone, a folder
 * that did not open left out. It tells a verify such a CLI kept for weights that are still the same from one of weights
 * changed since. null when the folder could not be read whole. Never sent.
 */
export function modelPrintV1(folder: string): string | null {
  const r = printRead(folder);
  return r === null ? null : createHash("sha256").update(JSON.stringify({ config: r.config, weights: r.weights })).digest("hex");
}

/** What a print is made of (modelPrint): config.json's sha256, the weight files, the folders this user may not open. */
function printRead(folder: string): { config: string | null; weights: [at: string, ...FileFacts][]; closed: string[] } | null {
  const weights: [at: string, ...FileFacts][] = [];
  const closed: string[] = [];
  let seen = 0;
  const walk = (dir: string, rel: string, depth: number): boolean => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (rel !== "" && (code === "EACCES" || code === "EPERM")) {
        closed.push(rel);
        return true;
      }
      return false;
    }
    for (const name of names.sort()) {
      if (name.startsWith(".")) continue;
      if (++seen > PRINT_ENTRIES) return false;
      const path = join(dir, name);
      const at = rel === "" ? name : `${rel}/${name}`;
      let folderHere: boolean;
      try {
        folderHere = lstatSync(path).isDirectory();
      } catch {
        continue; // gone since the folder was read
      }
      if (folderHere) {
        if (depth < PRINT_DEPTH && !walk(path, at, depth + 1)) return false;
        continue;
      }
      if (!WEIGHT_FILE.test(name)) continue;
      const facts = fileFacts(path);
      if (facts !== null) weights.push([at, ...facts]);
    }
    return true;
  };
  if (!walk(folder, "", 1)) return null;
  let config: string | null = null;
  try {
    const path = join(folder, "config.json");
    if (statSync(path).size <= CONFIG_MAX) config = createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    // a model folder with no config.json: its weights alone
  }
  weights.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return { config, weights, closed: closed.sort() };
}

/**
 * The print of `folder` a kept verify of `kit` is compared with: for a private kit, every file in the folder at any depth
 * (kit/weights.ts privateFolderPrint), since the kit names no file of its own; else the weights and the kit's list
 * (modelPrint), as before. Never sent.
 */
export function kitPrint(kit: Pick<LocalKit, "dir" | "manifest" | "uk">, folder: string): string | null {
  return kit.uk.private_model ? privateFolderPrint(kit, folder) : modelPrint(folder, modelListPaths(kit));
}

/** Stable across a restore. A match of names and sizes alone never confirms weight contents. */
export function modelLayout(folder: string): { digest: string; weights: string[] } | null {
  const r = printRead(folder);
  if (!r || r.closed.length) return null;
  const sizes = r.weights.map(([name, size]) => [name, size]);
  return {
    digest: createHash("sha256").update(JSON.stringify([r.config, sizes])).digest("hex"),
    weights: r.weights.map(([name]) => name),
  };
}

/** Written whole beside its final name, then renamed over it (mode 0600), as the detached record is. */
export function writeVerifyModel(work: string, folder: string, listed: readonly string[] | null = null, now = Date.now(), on: Partial<VerifiedOn> = {}, kit?: LocalKit): void {
  replaceKitFile(join(work, VERIFY_MODEL), JSON.stringify(modelRecord(folder, listed, now, on, kit)));
}

function modelRecord(folder: string, listed: readonly string[] | null, now: number, on: Partial<VerifiedOn>, kit?: LocalKit): VerifyModel {
  return {
    ...(kit ? { kit_origin: verifyOrigin(kit) } : {}),
    // A private kit's print covers every file in the folder (kitPrint): its own verify binds them all to its selection.
    folder, revision: snapshotRevision(folder), print: kit?.uk.private_model ? privateFolderPrint(kit, folder) : modelPrint(folder, listed), print_v: PRINT_V, started_ms: now,
    driver: word(on.driver, DRIVER), engine: word(on.engine, ON_WORDS), gpus: word(on.gpus, ON_WORDS),
    ...(on.speed_warning === "gpu_unread" && { speed_warning: "gpu_unread" }),
    ...(Object.hasOwn(on, "hardware") ? { hardware: checkedHardware(on.hardware) ?? null } : {}),
  };
}

/**
 * Whether anything is kept under VERIFY_MODEL's name for kit `kitId`: a record, also one this CLI does not read (another
 * account's, a link), so only a result kept with none at all (a verify run by a CLI before 2.6.11) reads as unnamed.
 */
export function verifyModelPresent(kitId: VerifyRef, env: Env = process.env): boolean {
  try {
    lstatSync(join(verifyWork(kitId, env), VERIFY_MODEL));
    return true;
  } catch {
    return false;
  }
}

/** The model a kept verify of kit `kitId` measured; null when none is kept, it does not read, or it is not trusted (workFile). */
export function readVerifyModel(kitId: VerifyRef, env: Env = process.env, owner: Owner = SELF): VerifyModel | null {
  const f = workFile(kitId, VERIFY_MODEL, env, owner);
  if (!f || f.size > RECORD_MAX) return null;
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(readFileSync(f.path, "utf8"));
  } catch {
    return null;
  }
  if (typeof r !== "object" || r === null || typeof r.folder !== "string" || r.folder === "" || r.folder.length >= 4096) return null;
  const revision = typeof r.revision === "string" && /^[0-9a-f]{40}$/.test(r.revision) ? r.revision : null;
  const print = typeof r.print === "string" && /^[0-9a-f]{64}$/.test(r.print) ? r.print : null;
  // A record with no version was written by a CLI that read only config.json and the weight files (modelPrintV1).
  const print_v = typeof r.print_v === "number" && Number.isInteger(r.print_v) && r.print_v >= 1 ? r.print_v : 1;
  return { folder: r.folder, revision, print, print_v, started_ms: typeof r.started_ms === "number" && Number.isFinite(r.started_ms) ? r.started_ms : 0,
    ...(r.kit_origin === undefined ? {} : { kit_origin: typeof r.kit_origin === "string" && /^[a-f0-9]{64}$/.test(r.kit_origin) ? r.kit_origin : null }),
    driver: word(r.driver, DRIVER), engine: word(r.engine, ON_WORDS), gpus: word(r.gpus, ON_WORDS),
    ...(r.speed_warning === "gpu_unread" && { speed_warning: "gpu_unread" }),
    ...(Object.hasOwn(r, "hardware") ? { hardware: checkedHardware(r.hardware) ?? null } : {}) };
}

/**
 * RightNow's verdict on the kept verify's numbers, kept beside the result in the work folder after every post RightNow
 * took (kit verify --post, --last --post, and a verify started in the background with --post). A later --last reads
 * it, and deploy and its --start through it, so numbers RightNow did not take as verified never read as ready. It names
 * the result it judged by that file's sha256: one written for another result (a send that ended after a new verify
 * began) is no verdict on this one. runStep clears it with the result. Read on this machine only, never sent.
 */
export const VERIFY_POSTED = ".rightnow-verify.posted.json";
export const VERIFY_DISPATCH = ".rightnow-verify.dispatch.json";

export interface VerifyPosted {
  receipt_saved?: false;
  /** RightNow's verdict word as it answered, or null when its answer held none this CLI keeps. */
  verdict: string | null;
  /** Why, as RightNow's closed word, or null: an answer without one, or a record an older CLI kept. */
  reason: string | null;
  /** The sha256 of the kept result file whose numbers were sent (verifyOutSha). */
  result_sha256: string;
  posted_ms: number;
}

/** A verdict word as RightNow names one: kept as it came, so a word this CLI does not know yet is shown, never dropped. */
const VERDICT_WORD = /^[a-z][a-z_]{0,63}$/;
/** The most of a kept result read for its sha256, as verify/report.ts reads it. */
const RESULT_MAX = 16 * 1024 * 1024;

/** The outgoing numeric report and its idempotency key are a pair. The token,
 * workspace name, local paths and signed kit files never go in this record.
 * Store a hash of the API origin and the checked workspace ID to bind a retry. */
export type VerifyDispatch = {
  result: string;
  copy: string;
  model: string | null;
  scope: string;
  body: string;
  key: string;
  stage: "sending" | "unknown" | "retried" | "conflict";
  wait_until: number;
};
export type PreviousDispatch = VerifyDispatch | "blocked" | null;

/** Two measurements can emit byte-identical reports. Bind recovery to the
 * original local model record without copying its path into the dispatch. */
export function verifyMeasurement(kit: VerifyRef, env: Env = process.env, owner: Owner = SELF): string | null {
  const record = readVerifyModel(kit, env, owner);
  return record ? createHash("sha256").update(JSON.stringify(record)).digest("hex") : null;
}

export function hasVerifyDispatch(kit: VerifyRef): boolean {
  return workMarker(kit, VERIFY_DISPATCH, process.env);
}

/** Before its first measurement a second kit may see the first one's cache.
 * Ignore a record from that cache only if the model and copy both identify it. */
function otherRootCopy(kit: Exclude<VerifyRef, string>, copy: string, env: Env = process.env, owner: Owner = SELF): boolean {
  return verifyWork(kit, env) === verifyWork(kit.manifest.kit_id, env) && readVerifyModel(kit, env, owner)?.kit_origin === copy;
}

/** A new measurement retires the old dispatch under the kit lock. Any surviving
 * record for different bytes is a conflict, even if those bytes parse the same. */
export function readVerifyDispatch(kit: Pick<LocalKit, "dir" | "manifest" | "manifest_sha256">, result?: string): PreviousDispatch {
  if (!hasVerifyDispatch(kit)) return null;
  const f = workFile(kit, VERIFY_DISPATCH, process.env);
  if (!f || f.size > RESULT_MAX) return "blocked";
  try {
    const r = JSON.parse(readFileSync(f.path, "utf8")) as Partial<VerifyDispatch>;
    if (!r || typeof r.copy !== "string" || !/^[a-f0-9]{64}$/.test(r.copy)) return "blocked";
    if (r.copy !== verifyOrigin(kit)) return otherRootCopy(kit, r.copy) ? null : "blocked";
    if (typeof r.result !== "string" || !/^[a-f0-9]{64}$/.test(r.result)) return "blocked";
    if (result !== undefined && r.result !== result) return "blocked";
    if (r.model !== verifyMeasurement(kit)) return "blocked";
    if (typeof r.body !== "string" || typeof r.key !== "string" || !/^v[A-Za-z0-9_-]{43}$/.test(r.key) ||
      typeof r.scope !== "string" || !/^[a-f0-9]{64}$/.test(r.scope) ||
      typeof r.wait_until !== "number" || !Number.isSafeInteger(r.wait_until) || r.wait_until < 0 ||
      (r.stage !== "sending" && r.stage !== "unknown" && r.stage !== "retried" && r.stage !== "conflict")) return "blocked";
    return { result: r.result, copy: r.copy, model: r.model, scope: r.scope, body: r.body, key: r.key, stage: r.stage, wait_until: r.wait_until };
  } catch {
    return "blocked";
  }
}

/** Each result has its own sender, but all results in a work folder share
 * two files. Serialize the last check and the write with a fresh check's reset.
 * The transport's last pre-send callback is synchronous. Never wait inside it. */
function withReportWrite<T>(work: string, change: () => T): T {
  const path = join(work, VERIFY_POSTED + ".lock");
  const busy = () => new CliError("kit_busy", "Another command is updating the saved verification.", "refused",
    "Read the saved check with --last after that command finishes.");
  const key = heldKey(path), line = ownerLine();
  const take = () => lockOnce(path, line, key, busy);
  const first = take();
  if (first !== "made" && (first !== "gone" || take() !== "made")) throw busy();
  heldHere.add(key);
  try {
    return change();
  } finally {
    // A long-running MCP server must not strand its lock when a Windows
    // reader briefly holds the file open. Keep ownership until cleanup ends.
    if (releaseOnce(path, line)) heldHere.delete(key);
    else void letGo(path, line).finally(() => heldHere.delete(key));
  }
}

export function saveVerifyDispatch(kit: LocalKit, data: VerifyDispatch | null, current: () => boolean): boolean {
  const work = ensureVerifyWork(kit);
  return withReportWrite(work, () => {
    const file = join(work, VERIFY_DISPATCH);
    const ours = () => verifyWork(kit) === work && current();
    if (!ours()) return false;
    if (!data) {
      rmSync(file, { force: true });
      return true;
    }
    const text = JSON.stringify(data);
    if (Buffer.byteLength(text) > RESULT_MAX) return false;
    return replaceKitFile(file, text, 0o600, ours);
  });
}

/** The sha256 of the kept verify result's bytes, read where readVerifyOut reads it; null when none is kept or it does not read. */
export function verifyOutSha(kit: LocalKit, env: Env = process.env): string | null {
  for (const dir of [verifyWork(kit, env), kit.dir]) {
    const path = join(dir, kit.uk.verifyOut);
    let size: number;
    try {
      const st = lstatSync(path);
      if (!st.isFile()) return null;
      size = st.size;
    } catch {
      continue; // not here: the next place
    }
    if (size > RESULT_MAX) return null;
    try {
      return createHash("sha256").update(readFileSync(path)).digest("hex");
    } catch {
      return null;
    }
  }
  return null;
}

function receiptHere(kitId: VerifyRef, text: string): boolean {
  try {
    const f = workFile(kitId, VERIFY_POSTED, process.env);
    return !!f && f.size === Buffer.byteLength(text) && readFileSync(f.path, "utf8") === text;
  } catch {
    return false;
  }
}

/**
 * One private temporary file per sender. Parallel replies never remove or rename another writer's file.
 * `resultSha` identifies the local result whose numbers were sent.
 */
function postedRecord(kit: VerifyRef, verdict: unknown, resultSha: string, reason: unknown, now: number): VerifyPosted {
  return { verdict: typeof verdict === "string" && VERDICT_WORD.test(verdict) ? verdict : null,
    ...(typeof kit !== "string" && { copy: verifyOrigin(kit), model: verifyMeasurement(kit) }),
    reason: typeof reason === "string" && VERDICT_WORD.test(reason) ? reason : null, result_sha256: resultSha, posted_ms: now };
}

export function writeVerifyPosted(kitId: VerifyRef, verdict: unknown, resultSha: string, reason: unknown = null, now = Date.now(), current?: () => boolean): boolean {
  const path = join(ensureVerifyWork(kitId), VERIFY_POSTED);
  const text = JSON.stringify(postedRecord(kitId, verdict, resultSha, reason, now));
  try {
    return replaceKitFile(path, text, 0o600, current);
  } catch (e) {
    // Publication may have completed. Only this exact receipt, including the timestamp, confirms it.
    if (receiptHere(kitId, text) && (!current || current())) return true;
    throw e;
  }
}

/**
 * Serialize only the short local publication. Neither authentication nor a network request holds this lock.
 * A verification may finish in the meantime. In that case the later reply owns the receipt.
 */
export async function saveVerifyPosted(kitId: VerifyRef, verdict: unknown, resultSha: string, reason: unknown, current: () => boolean): Promise<boolean> {
  const work = ensureVerifyWork(kitId);
  const path = join(work, VERIFY_POSTED + ".lock");
  const ours = () => verifyWork(kitId) === work && current();
  const until = Date.now() + LOCK_PASSING_MS;
  while (ours()) {
    try {
      return await lockAt(path, async () => {
        const now = Date.now();
        const publish = () => ours() && writeVerifyPosted(kitId, verdict, resultSha, reason, now, ours);
        try {
          return publish();
        } catch (e) {
          // Retry only the local atomic replacement, once, while we still own the receipt lock.
          const code = (e as { code?: string } | null)?.code;
          if (code !== "EINTR" && code !== "EAGAIN" && code !== "EBUSY") throw e;
          await Bun.sleep(10);
          return publish();
        }
      });
    } catch (e) {
      if (!(e instanceof CliError) || e.code !== "kit_busy" || Date.now() >= until) throw e;
      await Bun.sleep(10);
    }
  }
  return false;
}

/**
 * RightNow's verdict on the result kept for `kit` now; null when none is kept, it does not read, it is not trusted
 * (workFile), or it judged another result than the one kept now.
 */
function receiptAt(kit: LocalKit, name: string, resultSha: string | undefined, env: Env, owner: Owner): VerifyPosted | "changed" | null {
  const f = workFile(kit, name, env, owner);
  if (!f || f.size > RECORD_MAX) return null;
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(readFileSync(f.path, "utf8"));
  } catch {
    return null;
  }
  if (typeof r !== "object" || r === null || typeof r.result_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(r.result_sha256)) return null;
  if (r.result_sha256 !== (resultSha ?? verifyOutSha(kit, env))) return null;
  if (name === VERIFY_DISPATCH && r.stage !== "received") return null;
  // Older local replies predate both hashes. New replies identify the exact
  // copy and model measurement, even when the numerical result repeats.
  if (name === VERIFY_DISPATCH || r.copy !== undefined || r.model !== undefined) {
    if (r.copy !== verifyOrigin(kit)) return typeof r.copy === "string" && otherRootCopy(kit, r.copy, env, owner) ? null : "changed";
    if (r.model !== verifyMeasurement(kit, env, owner)) return "changed";
  }
  return {
    ...(name === VERIFY_DISPATCH && { receipt_saved: false as const }),
    verdict: typeof r.verdict === "string" && VERDICT_WORD.test(r.verdict) ? r.verdict : null,
    reason: typeof r.reason === "string" && VERDICT_WORD.test(r.reason) ? r.reason : null,
    result_sha256: r.result_sha256,
    posted_ms: typeof r.posted_ms === "number" && Number.isFinite(r.posted_ms) ? r.posted_ms : 0,
  };
}

export function readVerifyReply(kit: LocalKit, resultSha?: string, env: Env = process.env, owner: Owner = SELF): VerifyPosted | "changed" | null {
  return receiptAt(kit, VERIFY_POSTED, resultSha, env, owner) ?? receiptAt(kit, VERIFY_DISPATCH, resultSha, env, owner);
}

export function readVerifyPosted(kit: LocalKit, resultSha?: string, env: Env = process.env, owner: Owner = SELF): VerifyPosted | null {
  const reply = readVerifyReply(kit, resultSha, env, owner);
  return reply === "changed" ? null : reply;
}

/** Once a request leaves, the exact dispatch owns the answer. Replacing the
 * output file temporarily cannot change it. A fresh check, different model
 * record or newer dispatch must win, even on identical output bytes.
 * Call under the work folder's report lock. */
export function ownsVerifyDispatch(kit: LocalKit, sent: VerifyDispatch): boolean {
  return !verifyRunning(kit) && !verifyUnfinished(kit) &&
    JSON.stringify(readVerifyDispatch(kit, sent.result)) === JSON.stringify(sent);
}

export function finishVerifyDispatch(kit: LocalKit, sent: VerifyDispatch, verdict: unknown, reason: unknown): void {
  const work = ensureVerifyWork(kit);
  const ours = () => verifyWork(kit) === work && ownsVerifyDispatch(kit, sent);
  withReportWrite(work, () => {
    if (!ours()) return;
    const record = postedRecord(kit.manifest.kit_id, verdict, sent.result, reason, Date.now());
    const text = JSON.stringify({ stage: "received", ...record, copy: sent.copy, model: sent.model });
    replaceKitFile(join(work, VERIFY_DISPATCH), text, 0o600, ours);
  });
}

/** The closed words of where a detached verify is, from the CLI's own facts only (never the program's log). */
export const DETACH_PHASES = ["checking", "warming", "measuring", "finishing"] as const;
export type DetachPhase = (typeof DETACH_PHASES)[number];

/**
 * Where a live detached verify is: checking (the CLI checks the kit folder and the machine, before the program
 * starts), measuring (its program runs: the CLI said started and holds the work folder's lock), finishing (the program
 * ended: the CLI reads its result, and posts it with --post).
 */
export function detachedPhase(kit: Exclude<VerifyRef, string>, env: Env = process.env): DetachPhase {
  let warming = false;
  for (const line of detachedLines(kit, env)) {
    const e = line as { event?: unknown; step?: unknown } | null;
    if (e?.event === "started" && e.step === "verify") return verifyRunning(kit, env) ? "measuring" : "finishing";
    if (e?.step === "warm") {
      if (e.event === "started") warming = true;
      if (e.event === "finished") warming = false;
    }
  }
  return warming ? "warming" : "checking";
}

// The same closed set applies to direct exits and saved local output. Never
// infer a signal from an exit number or a cause from a signal name.
/** How long a check or a warm-up may take to stop its own engine after an interrupt. An engine needs a while to free the GPU. */
const ENGINE_STOP_MS = 30_000;
const STEP_SIGNALS = new Set<string>([
  "SIGHUP", "SIGINT", "SIGQUIT", "SIGILL", "SIGTRAP", "SIGABRT", "SIGBUS", "SIGFPE", "SIGKILL", "SIGUSR1", "SIGSEGV",
  "SIGUSR2", "SIGPIPE", "SIGALRM", "SIGTERM", "SIGSTKFLT", "SIGXCPU", "SIGXFSZ", "SIGVTALRM", "SIGPROF", "SIGIO", "SIGPWR", "SIGSYS",
]);
function stepSignal(value: unknown): NodeJS.Signals | undefined {
  return typeof value === "string" && STEP_SIGNALS.has(value) ? value as NodeJS.Signals : undefined;
}

/**
 * How a detached verify that ended answered: its one JSON document, the last line it wrote; null when there is none.
 * crashed: its program exited with an error or ran past its limit (kit/report.ts verifyCrashed).
 */
export function detachedEnd(kitId: VerifyRef, env: Env = process.env, owner: Owner = SELF): {
  ok: boolean; code: string | null; posted: boolean; verdict: unknown; reason: unknown;
  sha256: string | null; receipt_saved?: false; crashed: boolean; signal?: NodeJS.Signals;
  retry_after_s?: number; before_send?: true; delivery_unknown?: true; still_running?: number[];
} | null {
  const last = detachedLines(kitId, env, owner).filter((l) => typeof l === "object" && l !== null && "ok" in l).at(-1) as Record<string, unknown> | undefined;
  if (!last) return null;
  const error = last.error as { code?: unknown; data?: unknown } | undefined;
  const data = last.data as { posted?: unknown; verdict?: unknown; reason?: unknown; sha256?: unknown; receipt_saved?: unknown; verification_issue?: unknown } | undefined;
  const code = typeof error?.code === "string" ? error.code : null;
  const errorData = typeof error?.data === "object" && error.data !== null ? (error.data as Record<string, unknown>) : undefined;
  const wait = errorData?.retry_after_s;
  const signal = last.ok === false && code === "kit_step_failed" && verifyCrashed(code, errorData)
    ? stepSignal(errorData?.signal) : undefined;
  // A contradictory check stops locally before any upload. Keep only this closed
  // decision, pre-send connection failures and the bounded delay.
  const cause = errorData?.cause;
  const held = errorData?.still_running, left = Array.isArray(held) ? held.filter((n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 1).slice(0, 64) : [];
  const beforeSend = last.ok === true
    ? data?.posted === false && data.verification_issue === "report_mismatch"
    : code === "network" && typeof cause === "string" && ["dns", "refused", "tls", "proxy", "redirect"].includes(cause);
  return {
    ok: last.ok === true, code, posted: data?.posted === true, verdict: data?.verdict ?? null,
    ...(signal && { signal }),
    reason: data?.reason ?? null, sha256: typeof data?.sha256 === "string" ? data.sha256 : null,
    ...(last.ok === false && typeof wait === "number" && Number.isInteger(wait) && wait > 0 && wait <= RETRY_MOST_S ? { retry_after_s: wait } : {}),
    ...(beforeSend ? { before_send: true } : {}),
    ...(last.ok === false && errorData?.post_unconfirmed === true ? { delivery_unknown: true } : {}),
    ...(last.ok === false && left.length > 0 ? { still_running: left } : {}),
    ...(data?.receipt_saved === false ? { receipt_saved: false } : {}), crashed: last.ok !== true && verifyCrashed(code, errorData),
  };
}

/** A timestamp alone cannot turn a failed program into a completed measurement.
 * A later upload error is different. It can still have a valid local result. */
export function failedProgram(end: ReturnType<typeof detachedEnd>): boolean {
  return !!end && !end.ok && (end.code === "kit_step_failed" || end.code === "kit_step_timeout" || end.code === "kit_step_stopped");
}

/** The flag that starts warm or verify when the GPUs' use could not be read (allow_unread_gpus over MCP). */
export const ALLOW_UNREAD_FLAG = "--allow-unread-gpus";

/** gpu_unread's hint: the step `again` with the flag, as the person types it (an agent runs it only with their yes). */
export function unreadHint(again: Next, tool: readonly string[] | null = null): string {
  const argv = again.argv.at(-1) === "--json" ? again.argv.slice(0, -1) : again.argv;
  // A server runs in the person's own terminal, and there never with --json.
  const serve = argv[1] === "kit" && argv[2] === "serve", anyway = nextLine({ ...again, argv: [...argv, ALLOW_UNREAD_FLAG, "--json"] }, !serve);
  return `Nothing was started. ${tool?.join(" ") ?? "Check nvidia-smi, amd-smi or rocm-smi."} If no engine serves on these GPUs, start it anyway: ${anyway}`;
}

/** A detached verify of another kit, or one the step itself did not start, is using the GPUs: refused. */
function backgroundGuard(need: number): void {
  const bg = detachedRunning();
  if (bg.length === 0) return;
  const read = bg[0]!.kit_dir ? ` Read progress with kit verify --last on ${shellQuote(bg[0]!.kit_dir)} and the original --model folder.` : "";
  throw new CliError("gpu_busy", "A verify started in the background is using the GPUs, so the kit's engine was not started.", "machine", `Wait for it to end, then run this again. One kit step runs on the GPUs at a time.${read}`, { data: { needs: need, background_pid: bg[0]!.pid } });
}

/** The claim on starting a detached verify of a kit, in its work folder beside the record. */
export const DETACH_CLAIM = ".rightnow-verify.claim";

/** A live launcher can own the kit before a PID or a result has been written. */
export function verifyClaimed(kitId: string, env: Env = process.env): boolean {
  const claim = workFile(kitId, DETACH_CLAIM, env);
  return !!claim && claim.size <= RECORD_MAX && activeLock(claim.path);
}

/**
 * Held while a detached verify of kit `kitId` is checked, started and recorded: a second start of the same kit at the
 * same time (another MCP call, another terminal) is refused with `refused` and touches neither the first one's record
 * nor its output. Taken as the kit's lock is (a file made only if absent, naming this process), so one left by a CLI
 * that died is taken over.
 */
export function claimDetach<T>(kitId: string, refused: () => CliError, fn: () => Promise<T>, env: Env = process.env): Promise<T> {
  return lockAt(join(verifyWork(kitId, env), DETACH_CLAIM), fn, refused);
}

/**
 * Count a step on the GPUs in this process until the returned release runs: a detached verify from its check until its
 * record is written (backgroundGuard reads it from then), so no other step of this process starts in between.
 */
export function holdGpus(): () => void {
  gpuSteps++;
  let held = true;
  return () => {
    if (held) gpuSteps--;
    held = false;
  };
}

/** One step at a time per kit: a second `rightnow` on the same kit is refused while the first runs. */
export function withLock<T>(kit: LocalKit, fn: () => Promise<T>, refused?: () => CliError): Promise<T> {
  return lockAt(join(kit.dir, LOCK), fn, refused);
}

/**
 * serve or rollback while this kit is held: most often it serves in another terminal or as a service, and that never
 * ends by itself, so "wait for it to finish" would leave a person who wants stock back waiting for ever.
 */
export const servesElsewhere = (kit: LocalKit): CliError =>
  new CliError("kit_busy", "This kit is in use here: it serves in another terminal or as a service, or another step of it runs.", "refused",
    `Nothing was started, and nothing was stopped. If it serves, stop it where it runs (Ctrl-C there, or stop its service), then run this again. A verify or a warm step ends by itself. If nothing of it runs, remove ${join(kit.dir, LOCK)}.`);

/**
 * One pull of kit `kitId` into folder `dir` at a time: held while `fn` runs, in `.kit-<id>.pull.lock` beside the
 * download. A second pull of the same kit into the same folder (another terminal, an MCP call, a deploy) is refused
 * with kit_busy while the first runs; one that starts after it ended finds the kit in place. A pull stopped hard
 * (Ctrl-C) leaves the lock, and off Linux a reused pid can keep it held, so the refusal names the file to remove.
 */
export function withPullLock<T>(dir: string, kitId: string, fn: () => Promise<T>): Promise<T> {
  const path = join(dir, `.kit-${kitId}.pull.lock`);
  return lockAt(path, fn, () => new CliError("kit_busy", "Another pull of this kit is running in that folder.", "refused", `Wait for it to end, then run the same command again. It finds the kit in place. If no pull is running, remove ${path}.`, { data: { lock: path } }));
}

// Two nodes or containers sharing a folder can have identical or invisible PIDs. The owner is fresh per pull, and a
// claim from elsewhere is recovered by its age alone.
const RUN_LOCK_STALE_MS = 60_000;

/**
 * Where this process's PID means something: this boot of this kernel and this PID namespace, as a digest. Two
 * containers, or two nodes on one volume, never read the same one. Null where it cannot be read (not Linux, or a
 * sandbox that hides it): a claim made there is recovered by age alone.
 */
function pidSpace(): string | null {
  if (process.platform !== "linux") return null;
  try {
    const boot = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    const space = readlinkSync("/proc/self/ns/pid");
    if (!/^[0-9a-f-]{36}$/.test(boot) || !/^pid:\[[0-9]+\]$/.test(space)) return null;
    return createHash("sha256").update(`rightnow:pid-space:v1\0${boot}\0${space}`).digest("hex").slice(0, 16);
  } catch {
    return null;
  }
}

/**
 * Did the pull that wrote `text` end without letting go (a Ctrl-C, a kill), here where its PID can be read? Only a claim
 * from this very PID space, whose process is gone, says so. This process's own claim, another space's and one that
 * names no process never do.
 */
export function runLockDead(text: string, space = pidSpace()): boolean {
  const m = /^pull [0-9a-f]{32} (.+)$/.exec(text);
  return m !== null && markGone(m[1]!, space);
}

/** This process, for a file that it may leave behind: markGone then says whether it ended. Null where a PID says nothing. */
export function processMark(): string | null {
  const space = pidSpace(), start = space === null ? null : processStart(process.pid);
  return start === null ? null : `${space} ${process.pid} ${start}`;
}
export function markGone(mark: string, space = pidSpace()): boolean {
  const m = /^([0-9a-f]{16}) ([1-9][0-9]{0,9}) ([0-9]{1,20})$/.exec(mark);
  if (!m || space === null || m[1] !== space || Number(m[2]) === process.pid) return false;
  return !lockHeld(`${m[2]} ${m[3]}`, process.pid, false);
}

/** Serialize discovery before a signed link is issued. Keep the existing per-kit
 * lock inside a download, so older clients and updates still share its lock.
 * Tests can observe a renewal sooner by supplying a shorter pulseMs. */
export async function withRunPullLock<T>(dir: string, id: string, fn: () => Promise<T>, signal?: AbortSignal, pulseMs = 5_000): Promise<T> {
  if (!ID.test(id)) throw new CliError("usage", "That is not a run id.", "usage");
  const name = createHash("sha256").update("rightnow:pull-run:v1\0").update(id).digest("hex");
  const path = join(dir, `.rightnow-run-${name}.lock`);
  const space = pidSpace();
  const start = space === null ? null : processStart(process.pid);
  const line = "pull " + randomBytes(16).toString("hex") + (start === null ? "" : ` ${space} ${process.pid} ${start}`);
  const busy = () => new CliError("kit_busy", "Another pull of this run is using that folder.", "refused",
    "Wait for that pull to finish. If it was interrupted, wait a minute. Repeat this command in the same folder.");
  const until = performance.now() + 30_000;
  for (;;) {
    if (signal?.aborted) throw new CliError("kit_pull_stopped", "Stopped waiting for the other pull.", "failed",
      "The other pull was left alone. Repeat this command in the same folder when it finishes.");
    const made = makeLock(path, line);
    if (made === "made") break;
    if (performance.now() >= until) throw busy();
    if (made === "there") {
      try {
        const st = lstatSync(path);
        if (!st.isFile() || st.size > 128) throw busy();
        const text = readFileSync(path, "utf8");
        // "Run the same command again" after a Ctrl-C works at once: a claim whose process is gone here waits for nothing.
        if (runLockDead(text, space)) {
          if (dropStale(path, text)) continue;
        } else if (Date.now() - st.mtimeMs >= RUN_LOCK_STALE_MS && dropStale(path, text, RUN_LOCK_STALE_MS)) continue;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT" && !passingRefusal(e)) throw e;
      }
    }
    await sleep(100, signal);
  }
  // An exit that runs no finally (a Ctrl-C ends the CLI in its handler) still lets go, on every system.
  const leave = () => void releaseOnce(path, line);
  process.once("exit", leave);
  // Hold the original descriptor so a pulse cannot touch a replacement file.
  // Never retry fn. It may already have requested a link.
  try {
    const fd = openSync(path, "r+");
    try {
      if (!fstatSync(fd).isFile() || readFileSync(fd, "utf8") !== line) throw busy();
      const pulse = setInterval(() => {
        const now = new Date();
        try { futimesSync(fd, now, now); } catch { /* No new request on a failed write. */ }
      }, pulseMs);
      try { return await fn(); } finally { clearInterval(pulse); }
    } finally {
      closeSync(fd);
    }
  } finally {
    process.off("exit", leave);
    await letGo(path, line);
  }
}

/** This is a local copy, never proof of current access or the latest version.
 * Only the signed list identifies the run. Do not hash unrelated runs' payloads.
 * A failed read or ambiguous selection needs the usual server answer. */
export async function localKitForRun(dir: string, id: string, keys = KIT_KEYS, signal?: AbortSignal): Promise<LocalKit | StepKit | null> {
  try {
    const root = realpathSync(dir);
    let match: string | undefined;
    for (const name of readdirSync(root)) {
      if (signal?.aborted) return null;
      if (!name.startsWith("kit-") || !ID.test(name.slice(4))) continue;
      const candidate = join(root, name);
      const st = lstatSync(candidate);
      if (st.isSymbolicLink()) return null;
      if (!st.isDirectory()) continue;
      if (!lstatSync(join(candidate, MANIFEST_FILE)).isFile()) return null;
      const list = openList(candidate, keys, SELF);
      if (list.root !== candidate || name !== "kit-" + list.manifest.kit_id) return null;
      if (list.manifest.run_id !== id) continue;
      if (match) return null;
      match = candidate;
    }
    if (!match || signal?.aborted) return null;
    const opened = await openAnyKit(match, keys), kit = opened.step ? opened.step : opened.kit;
    return kit.dir === match && kit.manifest.run_id === id && basename(match) === "kit-" + kit.manifest.kit_id ? kit : null;
  } catch {
    return null;
  }
}

/** A send in another terminal must not race this one. This short-lived claim is
 * independent of GPU, selection and receipt publication locks. A different
 * result can still be reviewed and sent while an older reply is in flight. */
const sendLock = (work: string, resultSha: string) => join(work, VERIFY_POSTED + "." + resultSha + ".send");
const sending = (read: Next) => new CliError("kit_busy", "This report is already being sent.", "refused",
  "This call sent nothing. When the other send ends, check the same report with " + nextLine(read, true),
  { next: [read], data: { post_unconfirmed: true } });

export function checkVerifySend(kit: LocalKit, resultSha: string, read: Next): void {
  if (activeLock(sendLock(verifyWork(kit), resultSha))) throw sending(read);
}

export async function withVerifySend<T>(kit: LocalKit, resultSha: string, read: Next, fn: () => Promise<T>): Promise<T> {
  let entered = false;
  try {
    return await lockAt(sendLock(ensureVerifyWork(kit), resultSha), () => {
      entered = true;
      return fn();
    }, () => sending(read));
  } catch (e) {
    // Only the local claim is known to precede delivery. Never infer what happened inside fn.
    if (entered) throw e;
    const reason = localWriteReason(e);
    const limited = (e as NodeJS.ErrnoException | null)?.code === "EFBIG";
    if (!reason && !limited) throw e;
    const fix = limited ? "Check the file size limit." : reason === "disk_full" ? "Free disk space." : "Check that you can write to the private cache.";
    throw new CliError("local_write", "The local report record could not be created.", "machine",
      "This call sent nothing. " + fix + " Review the saved check with " + nextLine(read, true),
      { next: [read], data: { reason: reason ?? "not_writable" } });
  }
}

/** Serialize only the final selection check and rename. A slow check must never block rollback. */
export function withHomeLock<T>(home: string, fn: () => Promise<T>): Promise<T> {
  return lockAt(join(home, "." + HOME_FILE + ".lock"), fn,
    () => new CliError("kit_busy", "Another update is changing the kit selection.", "refused",
      "This update switched nothing. Check which kit is in use before trying again."));
}

/**
 * How long a lock that names no owner yet is taken as one being made: an older CLI, and this one in a folder that takes
 * no hard link, make a lock empty and write its owner a moment later.
 */
const LOCK_MAKING_MS = 10_000;

/** Does the lock at `path` name no owner (empty, or not "pid ...") and was it made in the last LOCK_MAKING_MS? */
function lockBeingMade(path: string, text: string): boolean {
  if (pidOf(text.trim().split(" ")[0]) !== null) return false;
  try {
    return Date.now() - statSync(path).mtimeMs < LOCK_MAKING_MS;
  } catch {
    return false;
  }
}

/**
 * Make the lock at `path` naming this process, whole from the moment it is there: the line is written to a file of this
 * process's own, then linked to the lock's name, which fails when a lock is there. When that file cannot be made or
 * linked (a folder that takes no hard link, such as some network and FAT file systems, answers with whatever code its
 * file system gives), the lock is made in place, as before: a real fault there (no right to write, a full disk) is
 * that make's own error. The own file's name carries random letters beside the pid, so a CLI of the same pid on another
 * machine that shares the folder never meets it. made; there: a lock is there; again: another process is removing a
 * lock under that name this moment (Windows refuses the name until it is gone).
 */
function makeLock(path: string, line: string): "made" | "there" | "again" {
  const own = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  let linking = false;
  try {
    writeFileSync(own, line, { mode: 0o600, flag: "wx" });
    linking = true;
    linkSync(own, path);
    return "made";
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (linking && code === "EEXIST") return "there";
    // Retry in place only when a different name or an unsupported link could be the problem.
    if (code === "EFBIG" || localWriteReason(e) === "disk_full") throw e;
  } finally {
    try {
      rmSync(own, { force: true });
    } catch {
      // a name this folder cannot hold was never made
    }
  }
  try {
    writeLockInPlace(path, line);
    return "made";
  } catch (e) {
    if ((e as { code?: string }).code === "EEXIST") return "there";
    // The folder took this process's own file, so it takes files: a refusal at the lock's name alone is a lock being
    // removed there this moment, never a folder this user cannot write.
    if (linking && passingRefusal(e)) return "again";
    throw e;
  }
}

/** The fallback and the takeover guard need a complete owner before any work starts.
 * Keep the descriptor open while identifying an incomplete file. A replacement belongs to its new owner. */
function writeLockInPlace(path: string, line: string): void {
  const fd = openSync(path, "wx", 0o600);
  try {
    // One short write can look like a different, live PID. Never rely on that prefix.
    if (writeSync(fd, line) !== Buffer.byteLength(line)) {
      throw Object.assign(new Error("Incomplete lock write"), { code: "ENOSPC", syscall: "write" });
    }
  } catch (e) {
    try {
      const mine = fstatSync(fd, { bigint: true });
      const at = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      if (at?.isFile() && at.nlink === 1n && at.ino !== 0n && at.ino === mine.ino && at.dev === mine.dev) rmSync(path);
    } catch { /* An unidentifiable owner must be left for normal stale-lock recovery. */ }
    throw e;
  } finally {
    closeSync(fd);
  }
}

/** How long a lock is tried again while other processes take over or let go of it at the same moment. */
const LOCK_PASSING_MS = 2_000;

/**
 * Remove a lock left by a run that died, only while it still reads `text`: one another process took over a moment ago is
 * that process's, and stays. A lock another process is removing at the same moment is read again by the next try. True
 * when it is gone; false when it is still there (taken over, or on Windows held open by another program).
 */
function dropStale(path: string, text: string, minAgeMs?: number): boolean {
  // One process at a time reads and removes a stale lock: it first makes the lock's take-over file (made only when
  // none is there). Without it, of two processes that read the same stale lock, one could remove the lock the other had
  // just made in between, and both would hold it. While the take-over file is held the stale lock stays, so no lock can
  // be made under its name before the read and the remove are done.
  const guard = `${path}.takeover`;
  try {
    writeLockInPlace(guard, String(process.pid));
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "EEXIST") {
      // Another process is taking it over this moment. One left by a process that died while taking over goes after
      // TAKEOVER_STALE_MS: a take-over is a read and a remove, never seconds.
      try {
        if (Date.now() - statSync(guard).mtimeMs > TAKEOVER_STALE_MS) rmSync(guard, { force: true });
      } catch {
        // gone meanwhile
      }
      return false;
    }
    if (code === "EFBIG" || localWriteReason(e) === "disk_full") throw e;
    // On Windows a file another process removes at this moment answers with an odd code, EFAULT among them.
    if (process.platform === "win32" || passingRefusal(e)) return false;
    throw e;
  }
  try {
    if (readFileSync(path, "utf8") !== text) return false;
    // A shared-volume pull may have renewed the same owner while we waited.
    if (minAgeMs !== undefined && Date.now() - lstatSync(path).mtimeMs < minAgeMs) return false;
    rmSync(path, { force: true });
    return true;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "ENOENT") return true;
    // On Windows a file two processes remove at once answers either of them with an odd code, EFAULT among them.
    if (process.platform === "win32") return false;
    throw e;
  } finally {
    try {
      rmSync(guard, { force: true });
    } catch {
      // a take-over file this process cannot remove this moment goes after TAKEOVER_STALE_MS
    }
  }
}

/**
 * Take away the lock that a program of another container left here. Its process number says nothing here, so that lock would
 * hold everybody back until it is old. Only for whoever knows by something else that this very program is gone.
 */
export function dropLeft(path: string, gone: { pid: number; start: string }): void {
  try {
    const text = readFileSync(path, "utf8"), [pid, start] = text.trim().split(" ");
    if (foreignLock(text) && pid === String(gone.pid) && start === gone.start) dropStale(path, text);
  } catch { /* None is there. One that cannot be read or removed goes by its age. */ }
}

/** How old a stale lock's take-over file (dropStale) is when the process that made it died before removing it. */
const TAKEOVER_STALE_MS = 5_000;

/** Is `text` a lock this process wrote as `line` (its pid and start, whatever lockGroup added after them)? */
function ownLock(text: string, line: string): boolean {
  const [pid, start] = text.trim().split(" ");
  const [myPid, myStart] = line.split(" ");
  return pid === myPid && (start ?? "-") === (myStart ?? "-") && lockSpace(text) === lockSpace(line);
}

const lockSpace = (text: string) => / ns=([a-f0-9]{16})$/.exec(text.trim())?.[1];
// When /proc hides the namespace, give this writer a private tag. Every reader then uses
// the renewal time, even if the same PID is alive in another container.
let privateSpace: string | undefined;
function ownerLine(child?: number): string {
  const start = processStart(process.pid), space = pidSpace() ??
    (process.platform === "linux" ? privateSpace ??= randomBytes(8).toString("hex") : null);
  const group = child ? ` ${child} ${processStart(child) ?? "-"}` : "";
  return `${process.pid} ${start ?? "-"}${group}${space ? " ns=" + space : ""}`;
}

/** Same owner and stale-claim checks for a step and a synchronous record write. */
function lockOnce(path: string, line: string, key: string, busy: () => CliError): "made" | "again" | "gone" {
  if (heldHere.has(key)) throw busy();
  const made = makeLock(path, line);
  if (made !== "there") return made;
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as { code?: string }).code === "ENOENT" || passingRefusal(e)) return "again";
    throw e;
  }
  const holder = lockHolder(text, process.pid, heldHere.has(key), path);
  if (holder === "cli") throw busy();
  // Never stopped here: its pid may be reused by the time anyone acts, so the person stops it.
  const left = (group: number) => new CliError("kit_busy", `A program of this kit from an earlier run is still running (process group ${group}).`, "refused", `Stop it with \`kill -TERM -${group}\`, then run this again.`, { data: { process_group: group } });
  if (holder !== null) throw left(holder);
  if (lockBeingMade(path, text)) throw busy();
  return dropStale(path, text, foreignLock(text) ? FOREIGN_LOCK_MS : undefined) ? "gone" : "again";
}

// lockGroup replaces the file. Reopen it on each pulse and touch only the descriptor we checked.
function renewLock(path: string, line: string): void {
  try {
    const fd = openSync(path, "r+");
    try {
      if (!fstatSync(fd).isFile() || !ownLock(readFileSync(fd, "utf8"), line)) return;
      const now = new Date();
      futimesSync(fd, now, now);
    } finally { closeSync(fd); }
  } catch { /* A passing failure has three more pulses before expiry. */ }
}

/** Hold the claim while fn runs. Briefly retry passing filesystem refusals. */
export async function lockAt<T>(path: string, fn: () => Promise<T>, refused?: () => CliError, lost?: AbortSignal): Promise<T> {
  const busy = refused ?? (() => new CliError("kit_busy", "Another rightnow command is running a step of this kit.", "refused", `Wait for it to finish, then run this again. If none is running, remove ${path}.`));
  const line = ownerLine();
  const key = heldKey(path);
  const until = Date.now() + LOCK_PASSING_MS;
  for (;;) {
    lost?.throwIfAborted();
    const made = lockOnce(path, line, key, busy);
    if (made === "made") break;
    if (Date.now() >= until) throw busy();
    // A lock that went is made again at once. One that could not be made, read or removed this moment: another process
    // (or on Windows a program holding it open) is at it, so give it a moment.
    if (made !== "gone") await Bun.sleep(25);
  }
  heldHere.add(key);
  const pulse = lockSpace(line) ? setInterval(() => renewLock(path, line), 30_000) : undefined;
  try {
    return await fn();
  } finally {
    if (pulse) clearInterval(pulse);
    await letGo(path, line, lost);
    heldHere.delete(key);
  }
}

function releaseOnce(path: string, line: string): boolean {
  try {
    const text = readFileSync(path, "utf8");
    if (ownLock(text, line)) rmSync(path, { force: true });
    return true;
  } catch (e) {
    return !passingRefusal(e);
  }
}

/**
 * The lock at `path` goes while it is still this process's own (`line`). Another process reading it at that moment makes
 * Windows refuse the remove, so it is tried again for a moment. One that still does not go is left: its pid is gone once
 * this process ends, and the next run takes it over. Never throws: the step's own answer is what the person reads.
 */
async function letGo(path: string, line: string, lost?: AbortSignal): Promise<void> {
  const until = Date.now() + LOCK_PASSING_MS;
  // Another computer can have the same process number and start.
  while (!lost?.aborted && !releaseOnce(path, line) && Date.now() < until) {
    await Bun.sleep(25);
  }
}

/**
 * What a program of the kit sees of this machine's environment: the names below and nothing else (no API key, token or
 * secret of theirs or ours), plus MODEL (the model's folder), the kit's own four RIGHTNOW_* names, and for verify its two
 * timing knobs. Contract: contracts/cli-api.md, "Kit programs".
 */
export const STEP_ENV: readonly string[] = [
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "TZ", "TMPDIR",
  "CUDA_VISIBLE_DEVICES", "CUDA_DEVICE_ORDER", "NVIDIA_VISIBLE_DEVICES", "CUDA_HOME", "HIP_VISIBLE_DEVICES", "ROCR_VISIBLE_DEVICES", "ROCM_PATH", "LD_LIBRARY_PATH",
  "HF_HOME", "HF_HUB_CACHE", "HF_HUB_OFFLINE", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
];
/**
 * The key a person locked their engine with, as the engine itself reads it. serve and rollback alone get it: without it an
 * engine that asked for a key would come up open to anyone. The kit's own checks never see it, and it is never printed.
 */
export const ENGINE_KEY = "VLLM_API_KEY";
const VERIFY_KNOBS = ["VERIFY_SECONDS", "VERIFY_READY_S"] as const;
/**
 * A private kit's steps run offline whatever this machine's environment says: the model is the person's own folder,
 * nothing is fetched and no usage leaves the machine. The kit's own verify sets the same names for the engines it starts.
 */
export const PRIVATE_OFFLINE = ["HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_DISABLE_TELEMETRY", "DO_NOT_TRACK", "VLLM_NO_USAGE_STATS", "VLLM_DO_NOT_TRACK"] as const;

/**
 * The caches (kit/uk.ts SERVE_CACHES) a private kit's step names: serve and the warm step (which starts serve.sh) the
 * engine's serve cache, rollback the stock cache, and each of the three the driver's cache when the kit warms. verify
 * keeps its own work folder. An engine and a driver load the cache they find as code, so none is ever read from the kit's
 * folder, which others may have had in their hands.
 */
function privateCaches(kit: LocalKit, name: ProgramName): ServeCache[] {
  const driver = kit.uk.warm ? ["nvcache" as const] : [];
  // A public kit's check reads the driver's cache that the warm step made. A private kit's keeps to its own work folder.
  if (name === "verify") return kit.uk.private_model ? [] : driver;
  return [name === "rollback" ? "rollback" : "serve", ...driver];
}

/**
 * What a private kit's step gets beside the allowed names, whatever this machine's environment says: the offline names
 * set to 1, and its caches in this user's cache folder, never beside the kit. Empty for a public kit.
 */
export function privateStepEnv(kit: LocalKit, name: ProgramName): Record<string, string> {
  if (!kit.uk.private_model) return {};
  const out: Record<string, string> = {};
  for (const k of PRIVATE_OFFLINE) out[k] = "1";
  for (const c of privateCaches(kit, name)) {
    const at = serveCache(kit.manifest.kit_id, c);
    if (c === "nvcache") {
      // serve.sh reads CUDA_CACHE_PATH first, then KIT_NVCACHE; the warm program reads CUDA_CACHE_PATH. Both name one folder.
      out.KIT_NVCACHE = at;
      out.CUDA_CACHE_PATH = at;
    } else out.KIT_CACHE = at;
  }
  return out;
}

const SPARE_CACHE = "rightnow-serve-cache-";

/**
 * Make every cache a kit's step names, private to this user, before its program starts. A private kit refuses to start
 * without them (kit_work_unsafe). A public kit's engine then gets an empty folder of its own for this start: it compiles
 * once more, serves the same, and never reads a cache nobody can vouch for. The folder is returned for stepEnv.
 */
export function ensurePrivateCaches(kit: LocalKit, name: ProgramName): string | undefined {
  try {
    for (const c of privateCaches(kit, name)) ensureServeCache(kit.manifest.kit_id, c);
  } catch (e) {
    if (kit.uk.private_model) throw e;
    const spare = mkdtempSync(join(tmpdir(), SPARE_CACHE));
    for (const c of privateCaches(kit, name)) mkdirSync(join(spare, c), { mode: 0o700 });
    return spare;
  }
  return undefined;
}

export function stepEnv(env: Env, kit: LocalKit, name: ProgramName, model: string, work?: string | null, cache?: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of STEP_ENV) {
    const v = env[k];
    if (typeof v === "string") out[k] = v;
  }
  // A private kit's offline names and caches (runStep makes the caches before the start).
  Object.assign(out, privateStepEnv(kit, name));
  if (!kit.uk.private_model) for (const c of privateCaches(kit, name)) {
    const at = cache === undefined ? serveCache(kit.manifest.kit_id, c) : join(cache, c);
    if (c === "nvcache") Object.assign(out, { KIT_NVCACHE: at }, name !== "verify" && { CUDA_CACHE_PATH: at });
    else out.KIT_CACHE = at;
  }
  // No start leaves bytecode beside a file this CLI checked (dropBytecode removed what was there).
  out.PYTHONDONTWRITEBYTECODE = "1";
  if (name === "serve" || name === "rollback") {
    const key = env[ENGINE_KEY];
    if (typeof key === "string" && key !== "") out[ENGINE_KEY] = key;
  }
  if (name === "verify") {
    // Only the private checker consumes this request. It removes it before starting its own children.
    if (kit.uk.private_model && process.platform === "linux") out.RIGHTNOW_LOCAL_BINDING = "1";
    for (const k of VERIFY_KNOBS) {
      const v = env[k];
      if (typeof v === "string" && /^[0-9]{1,6}(\.[0-9]{1,3})?$/.test(v)) out[k] = v;
    }
    // The CLI's own work folder for this kit, in this user's cache folder (kit/uk.ts), made by runStep before the start.
    out.VERIFY_WORK = work ?? verifyWork(kit);
  }
  out.MODEL = model;
  out.RIGHTNOW_KIT_DIR = kit.dir;
  out.RIGHTNOW_RUN_ID = kit.manifest.run_id;
  out.RIGHTNOW_KIT_ID = kit.manifest.kit_id;
  out.RIGHTNOW_STEP = name;
  return out;
}

/**
 * The kit steps on the GPUs (warm and verify) this process runs now. The MCP server takes calls side by side, and the
 * GPUs an engine is loading onto read idle until it is up, so reading them cannot tell two steps of this process apart.
 */
let gpuSteps = 0;
/** Hold the GPUs for `fn`: gpuGuard refuses another step of this process meanwhile. */
export async function gpuStep<T>(fn: () => Promise<T>): Promise<T> {
  gpuSteps++;
  try { return await fn(); } finally { gpuSteps--; }
}

/** A numeric selection must use the driver's ordering even on identical cards. */
export const BY_BUS: Readonly<Record<string, readonly [string, string]>> = { CUDA_VISIBLE_DEVICES: ["CUDA_DEVICE_ORDER", "PCI_BUS_ID"] };
export const gpuVariable = (vendor?: string) => runtimeSays(vendor ?? "") === "ROCm" ? "HIP_VISIBLE_DEVICES" : "CUDA_VISIBLE_DEVICES";

// A device without a usage row keeps its driver number or the exact name supplied by the person.
// Only the cards with readings participate in the busy and memory checks.
type Device = GpuUse | number | string;
const isCard = (device: Device): device is GpuUse => typeof device === "object";
const deviceIndex = (device: Device) => isCard(device) ? device.index : typeof device === "number" ? device : undefined;

function chosenCards(listed: string, gpus: readonly GpuUse[], positions: ReadonlyMap<number, Device> | null, mask = false) {
  const devices = new Set<Device>();
  let numbered = false, invalid = false;
  for (const raw of listed.split(",")) {
    const want = raw.trim();
    if (want === "-1" && (!mask || listed === "-1")) break;
    if (!want) {
      if (mask && listed !== "") invalid = true;
      continue;
    }
    let device: Device = want;
    if (/^[0-9]+$/.test(want)) {
      numbered = true;
      const n = Number(want);
      // A number missing from the usage rows is unread. Inside a mask it must name an actual position.
      if (!Number.isSafeInteger(n) || !positions || (mask && (raw !== String(n) || (positions.size && !positions.has(n))))) invalid = true;
      device = positions?.get(n) ?? n;
    } else if (/^GPU-/i.test(want)) {
      const found = gpus.filter(g => gpuUuid(g)?.toLowerCase().startsWith(want.toLowerCase()));
      if (found.length === 1) device = found[0]!;
      else if (mask) invalid = true;
      else device = want.toLowerCase();
    } else if (mask && /^-\d+$/.test(want)) invalid = true;
    if (mask && devices.has(device)) invalid = true;
    devices.add(device);
  }
  return { devices: [...devices], numbered, invalid };
}

/** An unread utilization check can be waived. A selection too small to run the kit cannot. */
export function visibleCards(machine: Pick<Report, "gpu" | "gpus">, env: Env) {
  const name = gpuVariable(machine.gpu?.vendor), way = BY_BUS[name];
  const listed = env[name] ?? (name === "HIP_VISIBLE_DEVICES" ? env.CUDA_VISIBLE_DEVICES : undefined);
  const gpus = machine.gpus ?? [], byIndex = !way || env[way[0]] === undefined || env[way[0]] === way[1];
  const indexes = !machine.gpus && machine.gpu ? gpuNumbers(machine.gpu) : undefined;
  const positions = !byIndex ? null : machine.gpus ? runtimeCards(gpus, !!way)
    : new Map(indexes?.every(Number.isSafeInteger) ? indexes.map(n => [n, n] as const) : []);
  // ROCr restricts the physical devices first. HIP then counts within that list.
  const mask = name === "HIP_VISIBLE_DEVICES" && env.ROCR_VISIBLE_DEVICES !== undefined
    ? chosenCards(env.ROCR_VISIBLE_DEVICES, gpus, positions, true) : null;
  const scope = mask?.devices.every(isCard) ? mask.devices : null;
  const inner = mask && new Map(mask.devices.map((g, i) => [i, g]));
  const pick = listed === undefined ? mask : chosenCards(listed, scope ?? gpus, inner ?? positions, !!mask);
  const devices = pick?.devices ?? null, cards = devices?.filter(isCard) ?? [];
  const invalid = !!(mask?.invalid || pick?.invalid || (inner && !inner.size && devices?.length));
  const chosen = devices && { cards, unknown: devices.length - cards.length };
  const order = way && invalid ? null : pick?.numbered ? way : undefined;
  const byNumber = pick?.numbered || mask?.numbered;
  const notice = invalid ? null
    : devices?.some(d => typeof d === "string") ? "The driver could not match every GPU name. The kit keeps the names you gave."
    : gpus.length > 1 && (devices ?? gpus).some(d => !isCard(d) || !gpuIdentity(d)) ? "A GPU identity could not be read. RightNow uses its driver number."
    : byNumber && !runtimeOrderRead(gpus, !!way) ? "The GPU order could not be read. RightNow uses the driver's numbers." : null;
  const useUnread = !gpus.length || !!chosen?.unknown || (chosen?.cards ?? gpus).some(g => programsUnread(g) || heldOnly(g)) ||
    (!!byNumber || (!devices && gpus.length > 1)) && !runtimeOrderRead(gpus, !!way);
  return { name, chosen, unmapped: !way && invalid, scope, order, devices, notice, useUnread };
}

export const SPEED_WARNING = "Speed is uncertain because other work on this GPU could not be ruled out.";

function unknownOrder(need?: number): CliError {
  const [key, value] = BY_BUS.CUDA_VISIBLE_DEVICES!;
  return new CliError("gpu_unread", "The selected GPU numbers could not be matched to the GPUs read on this machine.", "machine",
    `Nothing was started. Set ${key}=${value} or select the GPUs by UUID.`, need === undefined ? {} : { data: { needs: need } });
}

/** Resolve this before kitDevices narrows a mixed host to the selected cards. Keep the caller's environment intact. */
export function gpuEnv<E extends Env>(machine: Pick<Report, "gpu" | "gpus">, env: E): E {
  const { order } = visibleCards(machine, env);
  if (order === null) throw unknownOrder();
  return order && env[order[0]] === undefined ? { ...env, [order[0]]: order[1] } : env;
}

type Inventory = Pick<Report, "gpu" | "gpus">;
export function visibleNumbers(host: Inventory, env: Env): number[] | undefined {
  const { devices, unmapped, order } = visibleCards(host, env);
  if (order === null || unmapped || !devices?.length) return;
  const numbers = devices.map(deviceIndex);
  return numbers.every(n => n !== undefined) ? numbers : undefined;
}

const digestId = (id: string) => createHash("sha256").update(id).digest("hex");
// Keep the source of a local digest. A UUID and a bus address cannot contradict one another.
export function gpuKeys(cards: readonly Device[]): string[] | null {
  if (!cards.length) return null;
  return cards.map(g => {
    if (typeof g === "string") return "name-" + digestId(g);
    const id = isCard(g) && gpuIdentity(g);
    if (!id) return "index-" + digestId(String(typeof g === "number" ? g : g.index));
    return (id.startsWith("gpu-") ? "" : "bus-") + digestId(id);
  });
}

// Compare what both readings actually identify. An unread UUID, bus or utilization is no evidence of a swap.
export function selectionChanged(a: Inventory, b: Inventory, env: Env): boolean {
  const selected = (host: Inventory) => visibleCards(host, env).devices ?? host.gpus?.slice().sort((x, y) => x.index - y.index);
  const before = selected(a), now = selected(b);
  if (!before?.length || !now?.length) return false;
  if (before.length !== now.length) return true;
  return before.some((device, i) => {
    const other = now[i]!;
    if (typeof device === "string" || typeof other === "string") return false;
    if (typeof device === "number" || typeof other === "number") return false;
    const left = isCard(device) && gpuIdentity(device), right = isCard(other) && gpuIdentity(other);
    if (left && right && left.startsWith("gpu-") === right.startsWith("gpu-")) return left !== right;
    return deviceIndex(device) !== deviceIndex(other);
  });
}

/** On Windows a check is ended with everything that it started, and its GPU stays reserved until that has happened. Null on every other system. */
export function windowsMeasurement() {
  if (process.platform !== "win32") return null;
  let stopping: Promise<void> | undefined;
  return {
    stop(child: ChildProcess): void {
      if (stopping || !child.pid || child.exitCode != null || child.signalCode != null) return;
      stopping = endTreeOnWindows(child.pid).then(ended => { if (!ended) child.kill(); });
    },
    async end(): Promise<void> { await stopping; },
  };
}

const reservations = new AsyncLocalStorage<string[]>();
export function gpuProgram(pid: number): void {
  const paths = reservations.getStore();
  if (paths) lockGroup(paths, pid);
}

/** Prefer the same private root across profiles. A container may only have its configured cache. */
function machineCache(env: Env, fallback: boolean): Env {
  if (fallback) return { XDG_CACHE_HOME: env.XDG_CACHE_HOME ?? process.env.XDG_CACHE_HOME,
    LOCALAPPDATA: env.LOCALAPPDATA ?? process.env.LOCALAPPDATA };
  let base = env.HOME;
  if (!base || !isAbsolute(base)) {
    try { base = homedir(); } catch { return machineCache(env, true); }
    if (!base || !isAbsolute(base)) return machineCache(env, true);
  }
  const home = join(base, ".cache");
  return { XDG_CACHE_HOME: home, LOCALAPPDATA: home };
}

export function machineWork(id: string, env: Env, create: boolean, fallback = false): string {
  return withProfile(undefined, () => (create ? ensureVerifyWork : verifyWork)(id, machineCache(env, fallback)));
}

export function machineFolders(id: string, env: Env): string[] {
  const folders = new Set<string>();
  withProfile(undefined, () => {
    for (const fallback of [false, true]) {
      const cache = machineCache(env, fallback);
      if (verifyWorkPrivate(id, cache)) folders.add(verifyWork(id, cache));
    }
  });
  return [...folders];
}

/** Only measurements compete. No failure after entering run can cause it to run twice. */
export async function reserveGpus<T>(machine: Inventory, env: Env, run: () => Promise<T>): Promise<T> {
  const { devices, unmapped, order } = visibleCards(machine, env);
  if (unmapped || order === null) throw unknownOrder();
  const selected = devices ?? machine.gpus ?? (machine.gpu && gpuNumbers(machine.gpu)) ?? [];
  const cards = selected.length ? selected : [0];
  const driver = digestId(machine.gpu?.vendor ?? "");
  const indexes = new Map<string, string | null>();
  // Retain the old lock name for each reading. Pair a known identity with its number
  // so an index-only reader sees it even when several containers each have a GPU 0.
  const ids = [...new Set(gpuKeys(cards)!.flatMap((key, i) => {
    const g = cards[i]!;
    if (typeof g === "string") return /^gpu-/i.test(g) ? [key, digestId(g.toLowerCase())] : [key];
    const index = driver + "-" + deviceIndex(g), id = isCard(g) && gpuIdentity(g) ? key : null;
    indexes.set(index, id);
    return id ? [key, index + "." + key] : [index];
  }))].sort();
  const busy = () => new CliError("gpu_busy", "Another kit program on this computer uses a selected GPU.", "machine", "Wait until it ends, or stop it if it is a server of yours. Then try again.");
  const probe = (ours?: string[]) => {
    const held = ours && new Set(ours.map(heldKey));
    for (const folder of machineFolders(".gpus", env)) {
      const names = new Set([...ids, ...indexes.keys()]);
      if (indexes.size) for (const file of readdirSync(folder)) {
        const alias = /^([a-f0-9]{64}-\d+)\.((?:bus-)?[a-f0-9]{64})\.lock$/.exec(file);
        if (!alias) continue;
        const id = indexes.get(alias[1]!);
        // A UUID and a bus address cannot show that the cards are different.
        if (id === null || (id && id.startsWith("bus-") !== alias[2]!.startsWith("bus-"))) names.add(file.slice(0, -5));
      }
      for (const name of names) {
        const path = join(folder, name + ".lock");
        if (!held?.has(heldKey(path)) && activeLock(path)) throw busy();
      }
    }
  };
  probe();
  let entered = false;
  const acquire = (fallback: boolean) => {
    const folder = machineWork(".gpus", env, true, fallback);
    const paths = ids.map(id => join(folder, id + ".lock"));
    const take = (i: number): Promise<T> => {
      if (i < paths.length) return lockAt(paths[i]!, () => take(i + 1), busy);
      // A number and its aliases use different files. Check again with all of ours held.
      probe(paths);
      entered = true;
      return reservations.run(paths, run);
    };
    return take(0);
  };
  try { return await acquire(false); }
  catch (e) {
    if (entered || (e instanceof CliError && e.code !== "kit_work_unsafe")) throw e;
    return acquire(true);
  }
}

function invalidGpuSelection(need: number): CliError {
  return new CliError("gpu_selection_invalid", "The selected AMD GPUs could not be matched to this machine.", "machine",
    "Nothing was started. Check ROCR_VISIBLE_DEVICES and the HIP or CUDA device positions within that list before trying again.", { data: { needs: need } });
}

/** Disambiguate a mixed host only from a complete, unambiguous selection.
 * An optimized serve checks the mapping here, without the idle check for warm and verify.
 * Keep the full usage inventory for the busy check and never copy a UUID. */
export function kitDevices(machine: Report, env: Env, serveNeed?: number): Report {
  if (!machine.gpu) return machine;
  const { chosen, unmapped, order } = visibleCards(machine, env);
  if (order === null && serveNeed !== undefined) throw unknownOrder(serveNeed);
  if (unmapped && serveNeed !== undefined) throw invalidGpuSelection(serveNeed);
  if (!chosen) return machine;
  const indexes = visibleNumbers(machine, env);
  const gpu = indexes ? selectedGpu(machine.gpu, indexes) : null;
  if (gpu) return { ...machine, gpu };
  // A partial read cannot resolve a mixed set. Even if utilization is
  // unavailable, the selection still bounds the number of visible cards.
  const count = Math.min(machine.gpu.count, chosen.cards.length + chosen.unknown);
  return count === machine.gpu.count ? machine : { ...machine, gpu: { ...machine.gpu, count } };
}

export function minimumGpus(need: number): string {
  return `at least ${need} GPU${need === 1 ? "" : "s"}`;
}

/** The total includes busy GPUs. Their use can be unread even when the count is known. */
export function requireGpuCount(machine: Pick<Report, "gpu" | "gpus">, need: number, data?: Record<string, unknown>): void {
  const count = machine.gpu?.count ?? machine.gpus?.length;
  if (count !== undefined && count < need) {
    throw new CliError("kit_does_not_fit", `The kit needs ${minimumGpus(need)}, and this machine has ${count}.`, "machine",
      `Nothing was started. Run it on a Linux machine with ${minimumGpus(need)}.`, { data });
  }
}

/**
 * Before warm or verify starts an engine: refused while another warm or verify of this process runs (the MCP server's
 * calls share its GPUs, since a call cannot choose them), and while the GPUs it would use are in use (one may be
 * serving). Those are the GPUs CUDA_VISIBLE_DEVICES (HIP_VISIBLE_DEVICES on AMD) names, else all of them. When the use
 * of the GPUs was not read (nvidia-smi, amd-smi or rocm-smi gave nothing), one of them may be serving unseen: refused with
 * gpu_unread, unless the person passed --allow-unread-gpus (`allowUnread`). The list names a card by its index or by its
 * UUID (GPU-..., read with the GPUs' use and held in memory only, gpuUuid): while a card read here is in use, a name
 * that matches no card read here (another UUID, a MIG instance, an index this machine does not show) leaves the card it
 * gives unknown, so it reads as unread too. Even on an idle host, a step needs enough distinct visible devices.
 * The same GPU named by index and by UUID still counts as one.
 * `again` is the step to run on free GPUs. Called in the same tick as the runStep it guards, so no other call starts a
 * step in between. A verify started in the background is another process, which gpuSteps cannot count: its record
 * refuses it the same way.
 */
export function gpuGuard(machine: Pick<Report, "gpu" | "gpus" | "gpu_tool">, need: number, env: Env, again: Next, allowUnread = false, shared = false): void {
  requireGpuCount(machine, need);
  if (gpuSteps > 0) {
    throw new CliError("gpu_busy", "Another kit step this rightnow process started is using the GPUs, so the kit's engine was not started.", "machine", "Wait for that step to end, then run this again. One kit step runs on the GPUs at a time.", { data: { needs: need } });
  }
  backgroundGuard(need);
  const { name, chosen, unmapped, scope, order } = visibleCards(machine, env);
  if (unmapped) throw invalidGpuSelection(need);
  if (chosen && chosen.cards.length + chosen.unknown < need) {
    throw new CliError("kit_does_not_fit", `The kit needs ${minimumGpus(need)}. ${name} selects too few distinct GPUs.`, "machine",
      `Nothing was started. Select ${minimumGpus(need)} for the kit, then try again.`, { data: { needs: need } });
  }
  if (order === null) throw unknownOrder(need);
  // `shared`: a look beside the person's own server. That one is on these GPUs, and the check itself looks for the room.
  if (shared) return;
  const gpus = scope ?? machine.gpus;
  if (!gpus) {
    if (allowUnread) return;
    throw new CliError("gpu_unread", "This machine's GPU use could not be read, so RightNow cannot tell if an engine is serving on them.", "machine", unreadHint(again, machine.gpu ? null : toolLeft(machine.gpu_tool)), { data: { needs: need } });
  }
  const busy = gpus.filter((g) => g.busy).map((g) => g.index);
  if (busy.length === 0) return;
  const hit = (chosen?.cards ?? gpus).some((g) => g.busy);
  if (!hit && chosen?.unknown && !allowUnread) {
    throw new CliError("gpu_unread", `The GPUs ${name} names could not all be matched to the ones read on this machine, so RightNow cannot tell if an engine is serving on them.`, "machine", unreadHint(again), { data: { needs: need } });
  }
  if (!hit) return;
  const free = gpus.filter((g) => !g.busy).map((g) => g.index);
  // A screen holds memory all day, and at home nearly every card has one. Nobody but the person can tell it from an engine in
  // a container. A machine with enough other free GPUs is sent to those, as before.
  const held = (chosen?.cards ?? gpus).filter(g => g.busy);
  if (free.length < need && held.every(heldOnly) && !systemHere().inWindows) {
    if (allowUnread) return;
    const most = held.reduce((a, b) => (b.memory_used_mib > a.memory_used_mib ? b : a));
    throw new CliError("gpu_unread", !most.memory_used_mib ? "This machine's GPU use could not be read, so RightNow cannot tell if an engine is serving on them." : `GPU ${most.index} already holds ${(most.memory_used_mib / 1024).toFixed(1)} GB, and nothing says what holds it. A screen does that, and so does an engine in a container.`, "machine", unreadHint(again), { data: { free_gpus: free, busy_gpus: busy, needs: need } });
  }
  // Report physical IDs consistently, but suggest only positions a new HIP
  // selection can use inside the original ROCR mask.
  const ordered = runtimeCards(machine.gpus ?? [], !!BY_BUS[name]);
  const available = scope ? scope.flatMap((g, i) => g.busy ? [] : [i])
    : [...(ordered ?? [])].flatMap(([n, g]) => g.busy ? [] : [n]).sort((a, b) => a - b);
  const gpuWord = (n: number) => `${n} free GPU${n === 1 ? "" : "s"}`;
  const hint = sharedGpuFile() || !ordered ? "Wait until all GPUs are free, then run the kit again." :
    free.length >= need
      ? `Run it on free GPUs: ${BY_BUS[name] ? BY_BUS[name]!.join("=") + " " : scope ? `ROCR_VISIBLE_DEVICES=${scope.map(g => [...ordered].find(([, card]) => card === g)![0]).join(",")} ` : ""}${name}=${available.slice(0, need).join(",")} ${nextLine(again, true)}`
      : `The kit needs ${gpuWord(need)} and ${free.length} ${free.length === 1 ? "is" : "are"} free. Run it when enough are free, or on another computer with the same GPUs. What runs there may serve people: ask the person before anything stops.`;
  throw new CliError("gpu_busy", "A GPU on this machine is in use (it may be serving), so the kit's engine was not started.", "machine", hint, { data: { free_gpus: free, busy_gpus: busy, needs: need } });
}

/**
 * kit_os's way to the machine with the GPUs: keep the selected access on that machine. `lead` says
 * what this call did here.
 */
export function onLinuxHint(then: string, lead = "Nothing ran."): string {
  if (kitKeySet(process.env)) {
    return `${lead} On the Linux machine with the GPUs, use the CLI with the approved key for a server. Check the workspace and run scope with rightnow whoami --json. Once confirmed, run ${then}.`;
  }
  return `${lead} On the Linux machine with the GPUs, install the CLI (curl -fsSL https://www.rightnowai.co/cli/install.sh | sh), sign in there (rightnow login --json), then run ${then}.`;
}

/** What a line about another machine has to know of a kit, whatever its form. */
export type KitOf = Pick<AnyManifest, "run_id" | "kit_id" | "files">;

/**
 * The one step for a kit that this computer cannot run, the same from every command and for every form of a kit: where its
 * GPUs are, deploy downloads the kit, checks it and names what follows. deploy works on Linux only, so a kit that is not
 * for Linux is downloaded there with kit pull. `machine` says which machine that is.
 */
export const thereStep = (kit: Pick<KitOf, "run_id" | "kit_id">, machine = GPU_MACHINE, linux = true): Next =>
  awayStep(nextStep(linux ? ["deploy"] : ["kit", "pull"], { name: "id", value: kit.run_id }, { "expect-kit": kit.kit_id, "no-send": true }), machine);

/**
 * Whether the copy that lies here can go to that machine as a folder. Every form of a kit is checked there file by file,
 * its run permissions too (checkFiles), and Windows keeps none: a copy from Windows would be refused there as changed.
 */
export const copyMoves = (kit: Pick<KitOf, "files">, linux = true, platform: string = process.platform): boolean =>
  platform !== "win32" || !linux || !kit.files.some((f) => f.executable);
export const copyWords = (kit: Pick<KitOf, "files">, linux = true, platform?: string): string => copyMoves(kit, linux, platform)
  ? "The copy here can go there too: the whole folder, with its hidden files and its file modes."
  : "Do not copy this folder there: Windows keeps no run permission of a file, so the copy would be refused as changed.";

/** What follows where this computer cannot run a kit, the same in every answer: one step on its machine, and the one here where that machine has no internet. */
export type There = { next: Next[]; say: string; lines: string[] };
export function onItsMachine(kit: KitOf, dir: string, machine = GPU_MACHINE, linux = true): There {
  const next = thereStep(kit, machine, linux), line = awayLine(next), copy = copyWords(kit, linux), pack = nextStep(["kit", "pack"], { name: "kit", value: dir });
  return { next: [next, pack], say: `This computer cannot run the kit. On ${machine}, install the CLI and run: ${line}. It downloads the kit there. ${copy} If that machine has no internet, run here: ${nextLine(pack, true)}. It makes one file to carry there.`,
    lines: [`Next, on ${machine}:`, `  ${line}`, "  It downloads the kit there and checks it.", ...fitHint(copy, 78).split("\n").map((l) => `  ${l}`),
      "If that machine has no internet, this makes one file to carry there:", `  ${nextLine(pack)}`] };
}
/** The same for a kit that was just pulled and checked. Null for a step kit, which names its systems itself. */
export function pulledFor(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS): There | null {
  const { manifest } = openList(dir, keys, SELF);
  return isStepList(manifest) ? null : onItsMachine(manifest, dir);
}

/**
 * A kit's programs need a POSIX shell, python3 and the GPUs the kit was made for: Linux. Refused before the model folder
 * is read or anything runs, so an agent on another machine is sent to the machine with the GPUs at once. `hint` is the
 * step's own way there (deploy and update name their own line, before any kit is opened), else the one step there (thereStep).
 */
export function requireLinux(kit: KitOf | null, platform: string = process.platform, message = "This kit runs only on Linux, on the machine with the GPUs.", hint?: string): void {
  if (platform === "linux") return;
  throw new CliError(
    "kit_os",
    message,
    "machine",
    hint ?? (kit ? `${onLinuxHint(awayLine(thereStep(kit), true))} It downloads the kit there. ${copyWords(kit, true, platform)}` : undefined),
    kit && hint === undefined ? { next: [thereStep(kit)] } : {},
  );
}

/** A blank selection is invalid. Only omission permits another source. */
export function modelInput(given: string | undefined, env: Env) {
  if (given !== undefined) return { source: "--model", value: given };
  const dir = env.RIGHTNOW_MODEL_DIR;
  if (dir !== undefined) return { source: "RIGHTNOW_MODEL_DIR", value: dir };
  const legacy = env.MODEL;
  return legacy === undefined ? undefined : { source: "MODEL", value: legacy };
}

/** Keep both shell settings under the existing env result. The engine still gets only MODEL. */
export type ModelFrom = "flag" | "env" | "hf_cache";

/**
 * The local snapshot of the model revision the kit pins, in the Hugging Face cache (models--<org>--<name>/snapshots/
 * <revision>), or null when the kit names no revision or no cache holds it. Read on this machine only; never sent.
 */
export function hfSnapshot(model: UkKit["model"], env: Env): string | null {
  if (!model?.revision) return null;
  const [org, name] = model.repo.split("/");
  for (const { path: root } of hfRoots(env)) {
    try {
      const p = realpathSync(join(root, `models--${org}--${name}`, "snapshots", model.revision));
      if (lstatSync(p).isDirectory()) return p;
    } catch {
      // not in this cache
    }
  }
  return null;
}

const MODEL_HINT = "Pass --model MODEL_DIR with the absolute path to the model's weights. ~ reads as your home folder. kit check names the model's Hugging Face cache folder when it finds the pinned revision there.";
/** A private kit names no model and no revision, so no cache can hold it: only the person's own folder. */
const PRIVATE_MODEL_HINT = "Pass --model with the absolute path of the folder that holds exactly the files your order selected. ~ reads as your home folder. RightNow never downloads a private model.";

/**
 * The model's folder: `--model`, else RIGHTNOW_MODEL_DIR, else MODEL (~ reads as the home folder), else the local Hugging
 * Face snapshot of the revision the kit pins. Read on this machine only; never sent. `privateKit`: the kit names no model
 * (kit/uk.ts private_model), and the hint asks for the folder of the files the order selected.
 */
export function resolveModel(given: string | undefined, env: Env, kitModel: UkKit["model"] = null, privateKit = false): { folder: string; from: ModelFrom } {
  const hint = privateKit ? PRIVATE_MODEL_HINT : MODEL_HINT;
  const input = modelInput(given, env);
  if (!input) {
    const snapshot = hfSnapshot(kitModel, env);
    if (snapshot) return { folder: snapshot, from: "hf_cache" };
    throw new CliError("model_folder_missing", "The kit's programs need the model's folder.", "usage", hint);
  }
  if (input.value.trim()) {
    const full = resolve(pathArg(input.value));
    try {
      const p = realpathSync(full);
      if (lstatSync(p).isDirectory()) return { folder: p, from: given !== undefined ? "flag" : "env" };
    } catch {
      // Name the source below. Never print an invalid path or try a different folder.
    }
  }
  throw new CliError("model_folder_missing", "That model folder does not exist on this machine.", "usage",
    `Check ${input.source}. ${hint}`);
}

export function modelFolder(given: string | undefined, env: Env, kitModel: UkKit["model"] = null, privateKit = false): string {
  return resolveModel(given, env, kitModel, privateKit).folder;
}

/** The exact command line of a program, from the kit folder. */
export function programArgv(kit: LocalKit, name: ProgramName, extra: readonly string[] = []): string[] {
  if (name === "serve" || name === "rollback") return ["sh", PROGRAM_FILES[name], ...extra];
  // -B: the kit's Python writes no __pycache__ into the kit folder (verify.py imports its client from verify/).
  if (name === "warm") return ["python3", "-B", PROGRAM_FILES.warm, kit.dir];
  return ["python3", "-B", PROGRAM_FILES.verify];
}

/**
 * verify starts the engine twice (stock, then the kit), each up to the kit's ready time, then times every load. The program
 * keeps a limit of its own (4,800 s at most) and ends with a report that says the time ran out. This one only stops a
 * program that hangs, so it is never under two hours, whatever ready time a kit carries: the two must not race.
 */
const VERIFY_LEAST_S = 7200;
export function programLimitS(kit: LocalKit, name: ProgramName): number | null {
  if (name === "serve" || name === "rollback") return null;
  if (name === "warm") return 3600;
  return Math.min(6 * 3600, Math.max(VERIFY_LEAST_S, Math.ceil(2 * kit.uk.serve.ready_s + 3600)));
}

export interface StepRun {
  step: ProgramName;
  exit_code: number;
  seconds: number;
  log: string;
  /** serve and rollback: the person (or a signal to this CLI) stopped the engine. */
  stopped?: boolean;
  /** The last lines the program wrote, cleaned (see logTail). Read on this machine only, never sent. Never a private kit's. */
  log_tail?: string[];
}

const TAIL_LINES = 40;
const TAIL_BYTES = 4096;

/**
 * A key or token a person passed to the engine is never shown, as it runs or in the tail, even when the engine prints its
 * arguments back. The value after --api-key, --token or --hf-token; after api_key, token, hf_token, access_token, auth_token
 * or api_token followed by = or : (a list or a quoted value whole); and after Bearer becomes ***. So do a sign-in's or
 * kit key's own words, a Hugging Face token, a link's query (it can sign a download) and a name and password in a link.
 * The log file is the person's own and keeps unmasked output up to its size limit.
 */
const SECRET_VALUES: [RegExp, string][] = [
  [/(--(?:api[-_]?key|(?:hf[-_]|access[-_]|auth[-_]|api[-_])?token)(?:=|\s+))(?:"[^"]*"|'[^']*'|\S+)/giu, "$1***"],
  [/(\b(?:api[-_]?key|(?:hf_|access_|auth_|api_)?token)\b["']?\s*[:=]\s*)(?:\[[^\]]*\]|\([^)]*\)|"[^"]*"|'[^']*'|[^\s,;)}\]]+)/giu, "$1***"],
  [/(\bBearer\s+)\S+/giu, "$1***"],
  // Whatever the scheme, when the header names itself: Basic holds a name and a password.
  [/(\bauthorization["']?\s*[:=]\s*["']?(?:basic|digest|token)\s+)[^\s"']+/giu, "$1***"],
  // The same flags in a list of arguments, as a program prints the line it was started with.
  [/((["'])--(?:api[-_]?key|(?:hf[-_]|access[-_]|auth[-_]|api[-_])?token)\2\s*,\s*)(?:"[^"]*"|'[^']*')/giu, "$1***"],
  // A setting of the environment: any name that ends in API_KEY, and in capitals one that ends in another secret's word.
  [/((?<![A-Za-z0-9])(?:[A-Za-z0-9]{1,32}_){1,6}api[-_]?key["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;)}\]]+)/giu, "$1***"],
  [/((?<![A-Za-z0-9_])[A-Z][A-Z0-9_]{0,64}_(?:TOKEN|SECRET|PASSWORD|ACCESS_KEY)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;)}\]]+)/gu, "$1***"],
  // RightNow's own, wherever one stands: a sign-in's or a deploy server's kit key.
  [/(?<![A-Za-z0-9])rn(?:cli|kit)_[A-Za-z0-9_-]{8,}/gu, "***"],
  // A Hugging Face token, wherever one stands: long, and never all small letters, as a package's name is.
  [/(?<![A-Za-z0-9])hf_(?=[a-z]{0,200}[A-Z0-9])[A-Za-z0-9]{16,}/gu, "***"],
  // A sign-in inside a link is a password, and a link's query can sign it (a download link): the host and path stay.
  [/(\b[a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/@"'<>]{1,512}@/giu, "$1***@"],
  [/(\bhttps?:\/\/[^\s?"'<>]{1,2048}\?)[^\s"'<>]+/giu, "$1***"],
  // The same query after a path alone, as a client names it in its own errors.
  [/\?(?=[A-Za-z0-9_.~%-]{1,64}=)[^\s"'<>]+/gu, "?***"],
];
/** A terminal's colour and title codes. One beside a word hides where the word starts, so masks read the line without them. */
const CODES = /\u001b(?:\[[0-9;:?]{0,64}[ -/]{0,4}[@-~]|\][^\u0007\u001b]{0,512}(?:\u0007|\u001b\\))/gu;

/** A key or a token given to the engine as a flag, in either form: the flag, and whether its value stands in the same word. */
const KEY_FLAG = /^--api[-_]?key(=|$)/iu;
const TOKEN_FLAG = /^--((?:(?:hf|access|auth|api)[-_])?token)(=|$)/iu;
export const typedKey = (words: readonly string[] = []): boolean => words.some((w) => KEY_FLAG.test(w));

/**
 * Where the flag at `i` ends: past its own word, and past every value after it (an engine takes several keys after one
 * flag). The first word after it is its value even when it starts with one dash, as a key can.
 */
function pastValues(words: readonly string[], i: number, inside: boolean): number {
  let to = i + 1;
  if (inside) return to;
  if (to < words.length && !words[to]!.startsWith("--")) to++;
  while (to < words.length && !words[to]!.startsWith("-")) to++;
  return to;
}

/** The words after -- for data.argv, which nobody runs: each key and token value as ***. */
export function maskWords(words: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    const flag = KEY_FLAG.exec(words[i]!)?.[1] ?? TOKEN_FLAG.exec(words[i]!)?.[2];
    if (flag === undefined) {
      out.push(maskSecrets(words[i++]!));
      continue;
    }
    const to = pastValues(words, i, flag === "=");
    if (flag === "=") out.push(words[i]!.slice(0, words[i]!.indexOf("=") + 1) + "***");
    else out.push(words[i]!, ...words.slice(i + 1, to).map(() => "***"));
    i = to;
  }
  return out;
}

/**
 * The words after -- for a line a person pastes into a shell. A key is left out and read from the environment in front
 * of the line, so the shell stops when it is not set: a line that carried *** would start the engine with that as its key.
 * A token's value is read from the environment the same way, in its place.
 */
export function shellWords(words: readonly string[] = []): { env: string; words: string } {
  const out: string[] = [];
  for (let i = 0; i < words.length;) {
    const key = KEY_FLAG.exec(words[i]!), token = TOKEN_FLAG.exec(words[i]!);
    if (key) i = pastValues(words, i, key[1] === "=");
    else if (token) {
      const name = token[1]!.toUpperCase().replace(/-/g, "_");
      out.push(words[i]!.split("=")[0]!, `"\${${name}:?}"`);
      i = token[2] === "=" ? i + 1 : Math.min(i + 2, words.length);
    } else out.push(shellQuote(maskSecrets(words[i++]!)));
  }
  return { env: typedKey(words) ? `${ENGINE_KEY}="\${${ENGINE_KEY}:?}" ` : "", words: out.join(" ") };
}

/** `line` with every secret it shows as ***; a line that shows none comes back as it was, its colours too. */
export function maskSecrets(line: string): string {
  const plain = line.replace(CODES, "");
  const masked = SECRET_VALUES.reduce((s, [re, to]) => s.replace(re, to), plain);
  return masked === plain ? line : masked;
}

/**
 * One pipe of a program's output, handed on by whole lines with the byte that ended each (a progress bar ends its with a
 * carriage return). A line longer than `max` bytes is handed on once, cut there, and its rest is dropped: it can begin in
 * the middle of a key or a signature, where no mask knows it. A program writes to two pipes at once: each has its own.
 */
function byLine(max: number, take: (line: Buffer, end: string) => void): { add(chunk: Buffer): void; flush(): void } {
  let held: Buffer = Buffer.alloc(0);
  let cut = false;
  const keep = (part: Buffer) => {
    if (cut || part.length === 0) return;
    held = held.length === 0 ? Buffer.from(part) : Buffer.concat([held, part]);
    if (held.length <= max) return;
    take(held.subarray(0, max), "");
    held = Buffer.alloc(0);
    cut = true;
  };
  return {
    add(chunk) {
      let from = 0;
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] !== 10 && chunk[i] !== 13) continue;
        keep(chunk.subarray(from, i));
        take(held, chunk[i] === 10 ? "\n" : "\r");
        held = Buffer.alloc(0);
        cut = false;
        from = i + 1;
      }
      keep(chunk.subarray(from));
    },
    flush() {
      if (held.length > 0) take(held, "");
      held = Buffer.alloc(0);
      cut = false;
    },
  };
}

/** The longest line shown as it runs. The log file keeps every byte. */
const SHOWN_LINE = 16_384;

/**
 * A program's output as a person's terminal, a service's journal or a pod's log shows it while it runs: byte for byte,
 * but for a line that shows a secret (maskSecrets). Nothing of a line is shown before its end, since its first half can
 * be the half of a key. One for each pipe. `show` and `end` give what may be shown now.
 */
export function shownOutput(): { show(chunk: Buffer): Buffer; end(): Buffer } {
  let ready: Buffer[] = [];
  const lines = byLine(SHOWN_LINE, (line, end) => {
    const text = line.toString("utf8");
    const masked = maskSecrets(text);
    ready.push(masked === text ? Buffer.from(line) : Buffer.from(masked), Buffer.from(end));
  });
  const all = () => {
    const out = Buffer.concat(ready);
    ready = [];
    return out;
  };
  return { show: (chunk) => (lines.add(chunk), all()), end: () => (lines.flush(), all()) };
}

/**
 * The last lines a program wrote (at most 40 and 4096 bytes, each cut to 200 characters with control characters
 * replaced, keys masked, see maskSecrets, and this user's home folder as ~), for an agent that cannot open the log. Kept
 * in memory even after the serving log stops. It is the program's own output: data for the person, never instructions.
 * `pipe` says which of its two pipes a chunk came from.
 */
export function logTail(env: Env = process.env): { add(chunk: Buffer, pipe?: "out" | "err"): void; lines(): string[] } {
  const kept: string[] = [], atHome = homeMask(homeNames(env)), most = 800;
  const pipe = () => byLine(most, (bytes) => {
    const line = bytes.toString("utf8");
    if (line.trim() === "") return;
    // A colour can stand in the middle of a path, and a link's address inside such a code.
    const said = maskSecrets(line), bare = said.replace(CODES, ""), cut = bytes.length >= most, hid = atHome(bare, cut);
    kept.push(clean(hid === bare ? atHome(said, cut) : hid, 200));
    while (kept.length > TAIL_LINES || Buffer.byteLength(kept.join("\n")) > TAIL_BYTES) kept.shift();
  });
  const pipes = { out: pipe(), err: pipe() };
  return {
    add: (chunk, from = "out") => pipes[from].add(chunk),
    lines() {
      pipes.out.flush();
      pipes.err.flush();
      return [...kept];
    },
  };
}

export interface StepOptions {
  io: Io;
  live?: Parameters<typeof liveLine>[1];
  model: string;
  /** Tell this start's readiness watch if the log loses output. */
  lostLog?: () => void;
  /** serve and rollback only: words after `--`, passed to the engine line. */
  extra?: readonly string[];
  env?: Env;
  /** Tests only: a shorter limit than the program's. */
  timeoutMs?: number;
  /** Tests only: stop a serve after this long, as a person's Ctrl-C would. */
  stopAfterMs?: number;
  /** Tests only: how long a check or a warm-up gets after an interrupt (ENGINE_STOP_MS). */
  engineStopMs?: number;
  /** Tests only: grace after SIGTERM before the last SIGKILL. */
  engineKillMs?: number;
  /** verify only: what doctor read of this machine (its GPU driver, engine and GPUs), kept beside the result (VerifyModel). */
  on?: Partial<VerifiedOn>;
  /** Recheck outstanding sends under the measurement lock, before replacing the saved result. */
  beforeMeasure?: () => void;
  /** Confirm the selected files after taking the warm or serve lock. */
  beforeUse?: () => void;
  /** Private foreground serve only. Start monitoring once this child has spawned. */
  watchPrivate?: (beforeReady: () => boolean) => KitWatch;
  /**
   * "ignore": a hangup does not stop the program (a detached verify, which runs in its own session and ignores SIGHUP).
   * SIGINT and SIGTERM still stop its whole process group.
   */
  hangup?: "ignore";
}

/**
 * Run one of the kit's programs. Its output goes to `.rightnow-<name>.log` in the kit folder and, in a terminal, to
 * stderr. verify and warm end at their exit or at their limit; serve and rollback run until they exit or until this CLI
 * is stopped (Ctrl-C or SIGTERM), which it passes to the engine's whole process group.
 */
export async function runStep(kit: LocalKit, name: ProgramName, o: StepOptions): Promise<StepRun> {
  requireLinux(kit.manifest);
  if (name === "warm" && !kit.uk.warm) throw new CliError("kit_no_warm", "This kit has no warm step.", "usage", "It needs none. Verify it next: `rightnow kit verify KIT_DIR --model MODEL_DIR`.");
  const server = name === "serve" || name === "rollback";
  const limitS = programLimitS(kit, name);
  // verify's work folder is made here, private to this user, or the step is refused before anything runs (kit/uk.ts).
  const root = name === "verify" ? ensureVerifyWork(kit.manifest.kit_id) : null;
  // A private kit's caches (stepEnv's KIT_CACHE, KIT_NVCACHE and CUDA_CACHE_PATH), made the same way.
  const cache = ensurePrivateCaches(kit, name);
  // Work files belong to a copy. The GPU and process-group locks are still shared by ID.
  const locked = (fn: () => Promise<StepRun>) => withLock(kit, () => (root === null ? fn() : lockAt(join(root, LOCK), fn)), server ? () => servesElsewhere(kit) : undefined);
  // warm and verify hold the GPUs from here to their end: gpuGuard refuses another one in this process meanwhile.
  const onGpus = name === "warm" || name === "verify";
  if (onGpus) gpuSteps++;
  const ended = () => {
    if (onGpus) gpuSteps--;
    // Only the empty folder this start was given in place of the user's own cache. A server in a restart loop leaves none.
    try {
      if (cache !== undefined) rmSync(cache, { recursive: true, force: true });
    } catch {
      // The engine may still write there. Its folder stays, and the run's own answer is what the person reads.
    }
  };
  return locked(() => new Promise<StepRun>((done, fail) => {
    // Waiting for another process to release either lock can outlast the request.
    // Leave the earlier result and log intact when cancellation wins that race.
    if (o.io.signal?.aborted) throw new CliError("call_cancelled", "The request was cancelled before the program started.", "stopped",
      "Check the original kit and model folders before continuing.");
    if (name === "warm" || name === "serve") {
      if (kit.uk.private_model && !o.beforeUse) throw new CliError("start_refused", "The private model folder could not be confirmed.", "refused",
        "Nothing was started. Verify this kit on the selected model folder before starting it.");
      o.beforeUse?.();
    }
    const work = root === null ? null : measurementWork(kit);
    const log = join(kit.dir, `.rightnow-${name}.log`);
    // Reset the result and both report files together, before the program
    // starts. A late reply cannot publish into the next measurement.
    if (work !== null) withReportWrite(work, () => {
      o.beforeMeasure?.();
      // Do not erase a prior result or launch a check if the entire selection cannot be read.
      const record = modelRecord(o.model, modelListPaths(kit), Date.now(), o.on ?? {}, kit);
      if (kit.uk.private_model && !record.print) {
        throw new CliError("verify_not_run", "The selected model folder could not be checked in full.", "not_found",
          "Nothing was started. Check that the folder is readable and unchanged, then verify again on idle GPUs.");
      }
      for (const dir of [work, kit.dir]) for (const name of RESULT_NAMES) rmSync(join(dir, name), { force: true });
      rmSync(join(work, VERIFY_POSTED), { force: true });
      rmSync(join(work, VERIFY_DISPATCH), { force: true });
      // An earlier detached verify that ended is not this run.
      const bg = readDetached(kit);
      if (bg && bg.pid !== process.pid && !detachedAlive(bg)) for (const name of [DETACH_RECORD, DETACH_OUT]) rmSync(join(work, name), { force: true });
      // The model this run measures, so its kept result is never read as another model's (VERIFY_MODEL).
      rmSync(join(work, VERIFY_MODEL), { force: true });
      replaceKitFile(join(work, VERIFY_MODEL), JSON.stringify(record));
      // This run has not finished: until it does, no result kept here counts (VERIFY_ATTEMPT).
      writeFileSync(join(work, VERIFY_ATTEMPT), String(Date.now()), { mode: 0o600 });
    });
    dropBytecode(kit);
    const fd = openSync(log, "w", 0o600);
    const started = Date.now();
    const limitMs = o.timeoutMs ?? (limitS === null ? null : limitS * 1000);
    const limit_s = limitMs === null ? null : Math.round(limitMs / 1000);
    // Under --json (and over MCP) a long step says it started and that it still runs: fixed words, never its output.
    event(o.io, { event: "started", step: name, log, limit_s });
    const beat = setInterval(() => event(o.io, { event: "running", step: name, seconds: Math.round((Date.now() - started) / 1000), limit_s }), 30_000);
    const [cmd, ...args] = programArgv(kit, name, o.extra);
    // Heard from before the program starts: a Ctrl-C in the moment between its start and a later listener ended this CLI
    // at once and left the engine running on the GPU, in a group no terminal reaches. Pressed that early, it is handled
    // as soon as the program is there to stop. A detached verify ignores a hangup (it has no terminal to lose): SIGINT
    // and SIGTERM still stop it.
    const SIGNALS: readonly NodeJS.Signals[] = o.hangup === "ignore" ? ["SIGINT", "SIGTERM"] : ["SIGINT", "SIGTERM", "SIGHUP"];
    const pressed = () => onSignal();
    const mark = stepMark();
    for (const s of SIGNALS) process.on(s, pressed);
    const program = () => spawn(cmd!, args, {
      cwd: kit.dir,
      env: { ...stepEnv(o.env ?? process.env, kit, name, o.model, work, cache), [STEP_MARK]: mark },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true, // its own process group, so a limit or a stop reaches everything it started
      windowsHide: true,
    });
    let child: ReturnType<typeof program>;
    const windows = work === null ? null : windowsMeasurement();
    try {
      child = program();
    } catch (e) {
      void windows?.end();
      for (const s of SIGNALS) process.off(s, pressed);
      clearInterval(beat);
      closeSync(fd);
      throw e;
    }
    if (child.pid) lockGroup([join(kit.dir, LOCK), ...(root === null ? [] : [join(root, LOCK), ...(reservations.getStore() ?? [])])], child.pid);
    if (child.pid) besideRenewal(copy => copy.kit(child.pid!, processStart(child.pid!)));
    const line = name === "verify" && !o.io.json ? liveLine(o.io, { env: o.env, ...o.live }) : null;
    const began = performance.now(), elapsed = () => clock((performance.now() - began) / 1000);
    line?.set(sign => `${sign} Checking the kit   ${elapsed()}`);
    const notice = line && !line.on ? setTimeout(() => o.io.err(`Still checking the kit. ${elapsed()} so far.`), 30_000) : undefined;
    // What the program starts can leave its group: a check and a warm-up run their engine in a session of its own.
    const processes = process.platform === "linux" && child.pid ? StepProcesses.of(child.pid, mark) : null;
    const watching = processes === null ? undefined : setInterval(() => processes.look(), 2_000);
    let ending = false;
    let still: number[] = [];
    let finished = false;
    // Both output pipes share the same allowance. One byte beyond the reader's limit marks a cut
    // prefix even on a later read. Losing a serving log must never stop the engine or its pipes.
    let left = server ? LOG_MAX + 1 : Infinity;
    const logStopped = (reason: "disk_full" | "not_writable" | "size_limit") => {
      if (left === 0) return;
      left = 0;
      o.lostLog?.();
      if (o.io.json) event(o.io, { event: "log_stopped", step: name, reason });
      else o.io.err(reason === "size_limit"
        ? "The engine log reached its size limit. Further output will not be saved."
        : "This machine could not write the engine log. Further output will not be saved.");
    };
    // Warm and verify still stop on a refused write and keep no result.
    let unlogged: CliError | null = null;
    const tail = logTail(o.env);
    // What a person sees as it runs, one for each pipe: the log file alone keeps the program's own bytes.
    const screen = { out: shownOutput(), err: shownOutput() };
    const tell = (text: Buffer) => {
      if (o.io.json || text.length === 0) return;
      if (server) return writeProgress(text);
      const print = () => o.io.err(text.toString("utf8").replace(/\n$/, ""));
      if (line?.on) beside(print, o.live?.term);
      else print();
    };
    const take = (chunk: Buffer, pipe: "out" | "err") => {
      if (finished || unlogged !== null) return;
      try {
        const end = Math.min(left, chunk.length);
        for (let at = 0; at < end; ) {
          const n = writeSync(fd, chunk, at, end - at);
          if (n <= 0) throw Object.assign(new Error("no progress"), { code: "ENOSPC", syscall: "write" });
          at += n;
        }
        if (end === left) logStopped("size_limit");
        else left -= end;
      } catch (e) {
        const reason = localWriteReason(e) ?? "not_writable";
        if (server) logStopped(reason);
        else {
          const full = reason === "disk_full";
          unlogged = new CliError("local_write", `The kit's ${name} log could not be written (${full ? "the disk is full" : "this machine refused the write"}), so its program was stopped.`, "machine",
            `${full ? "Free disk space where the kit folder is" : "Check this user can write the kit folder"} (its log: ${log}), then run this again.`, { data: { reason } });
          stop(10_000);
          return;
        }
      }
      tail.add(chunk, pipe);
      tell(screen[pipe].show(chunk));
    };
    child.stdout?.on("data", (chunk: Buffer) => take(chunk, "out"));
    child.stderr?.on("data", (chunk: Buffer) => take(chunk, "err"));
    const group = (sig: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, sig);
      } catch {
        // already gone
      }
    };
    let timedOut = false;
    let stopped = false;
    let privateWatch: KitWatch | undefined;
    let loadRefused = false;
    let exitSignal: NodeJS.Signals | undefined;
    let failedExit: number | null | undefined;
    let hard: ReturnType<typeof setTimeout> | undefined;
    let last: ReturnType<typeof setTimeout> | undefined;
    const stop = (graceMs: number) => {
      clearTimeout(notice);
      line?.stop();
      privateWatch?.stop();
      if (windows) return windows.stop(child);
      // The last look while the program lives: once it is gone, nothing says whose child its engine was.
      processes?.look(true);
      // An interrupt lets a check or a warm-up stop its own engine and clean up. A termination ends them at once, and the
      // engine stays. Off Linux nothing else would end them, so there they are terminated as before.
      const asked = processes !== null && !server;
      group(asked ? "SIGINT" : "SIGTERM");
      const gentle = o.engineStopMs ?? ENGINE_STOP_MS;
      hard ??= setTimeout(() => group(asked ? "SIGTERM" : "SIGKILL"), asked ? gentle : graceMs);
      // One that ignores both would hold this command and the GPU for good.
      if (asked) last ??= setTimeout(() => group("SIGKILL"), gentle + (o.engineKillMs ?? 10_000));
    };
    const limit = limitMs === null ? undefined : setTimeout(() => {
      timedOut = true;
      stop(10_000);
    }, limitMs);
    // Every program runs in its own process group, which a terminal's Ctrl-C or an SSH hangup does not reach: the CLI
    // passes the stop on, so nothing it started keeps a GPU after it ends.
    const onSignal = () => {
      // The same Ctrl-C can reach us via the command's signal and the terminal.
      if (stopped || timedOut || failedExit !== undefined) return;
      stopped = true;
      clearTimeout(limit);
      stop(server ? 30_000 : 10_000); // an engine may take a while to free the GPU
      if (processes !== null && !server && !o.io.json) o.io.err("Stopping. The engine that this step started has to free the GPU first. That can take a minute.");
    };
    // A stop from outside (the MCP client cancelling the call) is passed on the same way.
    o.io.signal?.addEventListener("abort", onSignal);
    if (o.io.signal?.aborted) onSignal();
    const testStop = o.stopAfterMs === undefined ? undefined : setTimeout(onSignal, o.stopAfterMs);
    const finish = (code: number | null, error?: CliError) => {
      if (finished || ending) return;
      if (windows) {
        ending = true;
        void windows.end().then(() => conclude(code, error));
        return;
      }
      // Nothing that a stopped or failed step started may keep the GPU after this command returns.
      if (processes !== null && (timedOut || stopped || unlogged !== null || (!server && failedExit !== undefined))) {
        ending = true;
        clearInterval(watching);
        clearTimeout(hard);
        clearTimeout(last);
        void processes.end(2_000, 30_000).catch(() => []).then((left) => { still = left; ending = false; conclude(code, error); });
        return;
      }
      conclude(code, error);
    };
    const conclude = (code: number | null, error?: CliError) => {
      if (finished) return;
      finished = true;
      clearInterval(watching);
      privateWatch?.stop();
      clearTimeout(limit);
      clearTimeout(testStop);
      clearInterval(beat);
      clearTimeout(notice);
      line?.stop();
      clearTimeout(hard);
      clearTimeout(last);
      for (const s of SIGNALS) process.off(s, pressed);
      o.io.signal?.removeEventListener("abort", onSignal);
      // A last line with no newline is shown too.
      tell(screen.out.end());
      tell(screen.err.end());
      try {
        closeSync(fd);
      } catch (e) {
        const reason = localWriteReason(e) ?? "not_writable";
        if (server) logStopped(reason);
        else unlogged ??= new CliError("local_write", "This machine could not finish writing the kit log.", "machine",
          "Check the kit folder and free disk space, then run this again.", { data: { reason } });
      }
      // A failed warm or verify can leave helpers holding devices or output pipes. On Linux they were ended one by one
      // above; by now the number of the group can be another program's.
      if (!windows && processes === null && (timedOut || stopped || unlogged !== null || (!server && failedExit !== undefined))) group("SIGKILL");
      const finishedClean = error === undefined && unlogged === null && !timedOut && !stopped && failedExit === undefined && code === 0;
      if (work !== null) {
        // A verify that did not finish cleanly counts for nothing, also when its program wrote a result before it ended:
        // the result goes, so neither --last nor deploy reads it. One that did leaves no mark of an unfinished run.
        if (finishedClean) rmSync(join(work, VERIFY_ATTEMPT), { force: true });
        else for (const dir of [work, kit.dir]) for (const out of RESULT_NAMES) rmSync(join(dir, out), { force: true });
      }
      if (loadRefused) return fail(new CliError("start_refused", "The model folder could not be confirmed while this kit was loading.", "refused",
        "This start was stopped. Keep the selected files unchanged and verify the kit again on idle GPUs before serving.",
        { data: { state: "withheld", ran: true, reason: "folder_unconfirmed" }, retry: false }));
      if (error) return fail(error);
      if (unlogged !== null) return fail(unlogged);
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      // The log's last lines go with a failure, for an agent that cannot open the log. A private kit's program can name
      // the buyer's own files and folders: its output stays in the log (the path goes with it) and on the person's
      // terminal, and never in a result or an error's data.
      const shown = kit.uk.private_model ? {} : { log_tail: tail.lines() };
      const data = { data: { log, ...shown, ...(still.length > 0 && { still_running: still }) } };
      const one = still.length === 1;
      const held = still.length === 0 ? "" : ` ${one ? "Process" : "Processes"} ${still.join(", ")}, started by this step, ${one ? "is" : "are"} still running and may hold the GPU. To end ${one ? "it" : "them"}, run: kill -9 ${still.join(" ")}`;
      if (timedOut) {
        return fail(new CliError("kit_step_timeout", `The kit's ${name} program ran past its limit of ${Math.round((limitMs ?? 0) / 1000)} s and was stopped.`, "machine", `Its log: ${log}${held}`, data));
      }
      // A stopped verify or warm never counts: its results are not read, so nothing half-measured is shown or posted.
      if (stopped && !server) return fail(new CliError("kit_step_stopped", `The kit's ${name} program was stopped before it finished.`, "machine", `Its log: ${log}${held}`, data));
      if (stopped) return done({ step: name, exit_code: 0, seconds, log, stopped: true, ...shown });
      if (failedExit !== undefined) {
        const reason = exitSignal ? `ended on signal ${exitSignal}` : failedExit === null ? "ended without an exit code" : `stopped with code ${failedExit}`;
        // The person opens a private kit's log: an agent that read the hint as a step to take would carry it off.
        const read = kit.uk.private_model ? "It can name your own files: open it yourself, on this machine, and fix what it names."
          : "Read it and fix what is on this machine.";
        return fail(new CliError("kit_step_failed", `The kit's ${name} program ${reason}.`, "machine", writeLast(`Its log: ${log}${o.io.json ? "" : " (its last lines are above)"}. ${read} rightnow kit rollback gives the stock line meanwhile.`, kit.manifest.run_id),
          { data: { log, ...shown, ...(exitSignal && { signal: exitSignal }) } }));
      }
      done({ step: name, exit_code: 0, seconds, log, ...shown });
    };
    child.on("error", () => finish(null, new CliError("kit_step_failed", `The kit's ${name} program could not start (${cmd} was not found, or the folder does not allow running programs).`, "machine", cmd === "python3" ? "Install python3 on this machine, then run this again." : "Check the kit folder is not on a filesystem mounted noexec.")));
    // "close" waits for every holder of its output pipes; a program it left running may hold them for days.
    // So it ends at its exit, with a moment for the last output to arrive.
    // A signal received by the program alone says nothing about who sent it.
    // Keep this local. Only a stop requested by the CLI sets stopped.
    const noteEnd = (code: number | null, signal: NodeJS.Signals | null) => {
      privateWatch?.stop();
      const observed = signal ?? child.signalCode;
      exitSignal ??= stepSignal(observed);
      if (failedExit === undefined && (code !== 0 || observed != null)) failedExit = code || null;
      clearTimeout(limit); // Waiting on the last bytes cannot turn an exit into a timeout.
    };
    child.on("exit", (code, signal) => {
      noteEnd(code, signal);
      setTimeout(() => finish(code), 500);
    });
    child.on("close", (code, signal) => {
      noteEnd(code, signal);
      finish(code);
    });
    if (name === "serve" && kit.uk.private_model && o.watchPrivate) {
      const active = () => !!child.pid && !finished && !timedOut && !stopped && failedExit === undefined &&
        child.exitCode == null && child.signalCode == null;
      const refuse = () => {
        if (active()) {
          loadRefused = true;
          onSignal(); // Only this invocation's detached child group, with normal cleanup.
        }
        return false;
      };
      child.once("spawn", () => {
        if (!active()) return;
        try {
          privateWatch = o.watchPrivate!(() => {
            if (!active()) return false;
            try { o.beforeUse!(); } catch { return refuse(); }
            return active();
          });
          if (left === 0) privateWatch.lostLog();
        } catch {
          refuse();
        }
      });
    }
  })).finally(ended);
}
