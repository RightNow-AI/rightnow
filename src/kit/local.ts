import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { CliError, tellPerson } from "../core/errors.ts";
import { pathArg } from "../core/files.ts";
import { clean } from "../auth/session.ts";
import { event, nextLine, nextStep, shellQuote, type Io, type Next } from "../core/output.ts";
import { KIT_KEYS, verifyManifest } from "./keys.ts";
import { checkManifest, type Manifest } from "./manifest.ts";
import type { Report } from "../machine/doctor.ts";
import { hfRoots } from "../machine/hf.ts";
import { HOME_FILE, resolveKitDir } from "./home.ts";
import { foldersAboveSafe, homeFileUnsafe, kitAboveUnsafe, kitFolderUnsafe, onlyMine, SELF, type Entry, type Owner } from "./owner.ts";
import { MANIFEST_FILE, SIGNATURE_FILE } from "./pull.ts";
import { verifyCrashed } from "./report.ts";
import { ensureVerifyWork, PROGRAM_FILES, readUkKit, VERIFY_OUTS, verifyRoot, verifyWork, verifyWorkPrivate, type UkKit } from "./uk.ts";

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
}

/** The kit's four programs (kit/uk.ts). serve and rollback start an engine that runs until it is stopped. */
export type ProgramName = "serve" | "rollback" | "warm" | "verify";

type Env = Record<string, string | undefined>;

const MAX_MANIFEST = 64 * 1024 * 1024;

/** Where a kit came from, once its signed list has verified: its run, and the folder that holds the kit folder. */
interface Origin {
  runId: string;
  home: string;
}

/**
 * A kit that changed since it was pulled. Once the signature has verified, the hint is the exact pull that mends it:
 * `kit pull` moves the changed folder aside and downloads the kit again in its place.
 */
function changed(what: string, at?: Origin): CliError {
  const message = `The kit folder does not match its signed list: ${what}.`;
  if (!at) return new CliError("kit_changed", message, "refused", "Nothing was run. Pull the kit again: rightnow kit pull <run id> --dir <folder> --json.");
  const next = nextStep(["kit", "pull"], { name: "id", value: at.runId }, { dir: at.home });
  return new CliError("kit_changed", message, "refused", `Nothing was run. Pull it again: ${nextLine(next, true)} (the changed folder is moved aside).`, { next: [next] });
}

function regular(path: string, what: string, owner: Owner, at?: Origin): number {
  let st: Entry;
  try {
    st = owner.lstat(path);
  } catch {
    throw changed(`${what} is missing`, at);
  }
  if (st.isSymbolicLink()) throw changed(`${what} is a link`, at);
  if (!st.isFile()) throw changed(`${what} is not a file`, at);
  if (!onlyMine(st, owner)) throw kitFolderUnsafe();
  return st.size;
}

async function sha256File(path: string): Promise<string> {
  const h = new Bun.CryptoHasher("sha256");
  for await (const part of Bun.file(path).stream()) h.update(part);
  return h.digest("hex");
}

/**
 * Open and fully check a pulled kit folder, or the kit in use in a kit home (kit/home.ts). `keys` and `owner` are for
 * tests only; the CLI always uses the pinned KIT_KEYS and this process.
 */
export async function openKit(dir: string, keys: Readonly<Record<string, string>> = KIT_KEYS, owner: Owner = SELF): Promise<LocalKit> {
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
    if (!top.isDirectory()) throw new Error("not a folder");
  } catch {
    throw new CliError("kit_not_found", "That folder is not a kit folder.", "not_found", "Give the folder `rightnow kit pull` printed (kit-<id>).");
  }
  const mPath = join(root, MANIFEST_FILE);
  const sPath = join(root, SIGNATURE_FILE);
  try {
    lstatSync(mPath);
  } catch {
    throw new CliError("kit_not_found", "That folder is not a kit folder (it has no signed list).", "not_found", "Give the folder `rightnow kit pull` printed (kit-<id>).");
  }
  if (!onlyMine(top, owner)) throw kitFolderUnsafe();
  // Another account that can rename the kit folder could put its own in its place after the check below.
  if (!foldersAboveSafe(dirname(root), owner)) throw kitAboveUnsafe();
  if (regular(mPath, "the signed list", owner) > MAX_MANIFEST) throw changed("the signed list is too large");
  regular(sPath, "the signature", owner);
  const text = readFileSync(mPath, "utf8");
  let sig: { key_id?: unknown; signature?: unknown };
  try {
    sig = JSON.parse(readFileSync(sPath, "utf8"));
  } catch {
    throw changed("the signature is not readable");
  }
  if (typeof sig?.key_id !== "string" || typeof sig?.signature !== "string") throw changed("the signature is not readable");
  verifyManifest(Buffer.from(text, "utf8"), sig.signature, sig.key_id, keys);
  const manifest = checkManifest(JSON.parse(text));
  // From here the run id is the signed list's own: a hint may name it.
  const at: Origin = { runId: manifest.run_id, home: dirname(root) };
  let bytes = 0;
  const folders = new Set<string>();
  for (const f of manifest.files) {
    const p = join(root, f.path);
    // Each folder on the way inside the kit, once: one another account can write lets it swap a program after the check.
    for (let d = dirname(p); d.length > root.length && d.startsWith(root) && !folders.has(d); d = dirname(d)) {
      folders.add(d);
      let st: Entry;
      try {
        st = owner.lstat(d);
      } catch {
        throw changed("a file of the kit is missing", at);
      }
      if (st.isSymbolicLink() || !st.isDirectory()) throw changed("a file of the kit is reached through a link", at);
      if (!onlyMine(st, owner)) throw kitFolderUnsafe();
    }
    const size = regular(p, "a file of the kit", owner, at);
    // A folder on the way replaced by a link resolves somewhere else.
    if (realpathSync(p) !== p) throw changed("a file of the kit is reached through a link", at);
    if (size !== f.bytes) throw changed("a file's size differs", at);
    if (process.platform !== "win32" && f.executable && (lstatSync(p).mode & 0o100) === 0) throw changed("a program lost its run permission", at);
    if ((await sha256File(p)) !== f.sha256) throw changed("a file's bytes differ", at);
    bytes += size;
  }
  return { dir: root, manifest, manifest_sha256: createHash("sha256").update(text, "utf8").digest("hex"), files: manifest.files.length, bytes, uk: readUkKit(root, manifest) };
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

/** When a process started, in clock ticks since boot (Linux /proc, field 22), so a reused pid is told apart. */
export function processStart(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
}

/** The kit locks this process holds now: one process (the MCP server) may run two steps at once. */
const heldHere = new Set<string>();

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

/**
 * Who holds a lock: "cli" when its writer still runs, the program's process group when the writer is gone but the
 * program it started still runs (a CLI killed hard cannot stop it), else null. The lock reads "pid start", and once a
 * program runs "pid start group group-start". When the writer's pid is this process, it holds the lock only if this
 * process holds that lock now (a container restarted with the same pids left it otherwise). A pid that now belongs to
 * a process that started at another time is not the writer.
 */
export function lockHolder(text: string, self = process.pid, ownHeld = false): "cli" | number | null {
  const [pidText, start, groupText, groupStart] = text.trim().split(" ");
  const pid = pidOf(pidText);
  if (pid === null) return null;
  if (pid === self) return ownHeld ? "cli" : null;
  if (liveAs(pid, start)) return "cli";
  const group = pidOf(groupText);
  return group !== null && group !== self && liveAs(group, groupStart) ? group : null;
}

/** Is the lock held, by its writer or by the program it started? */
export function lockHeld(text: string, self = process.pid, ownHeld = false): boolean {
  return lockHolder(text, self, ownHeld) !== null;
}

/**
 * Once a program runs, its lock names its process group too, so a step after a CLI killed hard (SIGKILL, out of
 * memory, a harness that kills the CLI alone) is refused while the program still holds the GPUs. Written whole, then
 * renamed over the lock, so no reader sees half of it.
 */
function lockGroup(paths: readonly string[], child: number): void {
  const text = `${process.pid} ${processStart(process.pid) ?? "-"} ${child} ${processStart(child) ?? "-"}`;
  for (const path of paths) {
    try {
      writeFileSync(`${path}.new`, text, { mode: 0o600 });
      renameSync(`${path}.new`, path);
    } catch {
      // the lock stays as it was: it still names this CLI while it runs
    }
  }
}

/**
 * Is a verify of this kit running now: its work folder's lock held by a live process? Only verify takes that lock (for
 * a kit made before 2026-12-04 too), so a kit that serves, holding the kit's own lock, still has its kept result read.
 */
export function verifyRunning(kit: LocalKit, env: Env = process.env): boolean {
  const path = join(verifyWork(kit.manifest.kit_id, env), LOCK);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return false;
  }
  return lockHeld(text, process.pid, heldHere.has(path));
}

/** Is a verify result kept for this kit: in its work folder, or in the kit folder for a kit made before 2026-12-04? */
export function hasVerifyOut(kit: LocalKit, env: Env = process.env): boolean {
  return [verifyWork(kit.manifest.kit_id, env), kit.dir].some((dir) => existsSync(join(dir, kit.uk.verifyOut)));
}

/** When the kept verify result was written (ms), read where hasVerifyOut reads it; null when none is kept. */
export function verifyOutTime(kit: LocalKit, env: Env = process.env): number | null {
  for (const dir of [verifyWork(kit.manifest.kit_id, env), kit.dir]) {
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
/** The detached CLI's own output (its JSON events, then its one JSON document), in the work folder. */
export const DETACH_OUT = ".rightnow-verify.out";

export interface Detached {
  pid: number;
  /** When that process started (Linux /proc ticks), so a reused pid is told apart. */
  start: string | null;
  started_ms: number;
  limit_s: number | null;
  post: boolean;
  kit_dir: string | null;
  /**
   * "update": rightnow update started it over MCP (kit/update.ts), which takes only the result of a verify it started
   * itself, and reads how it ended once. Absent for any other start.
   */
  by?: "update";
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
function workFile(kitId: string, name: string, env: Env, owner: Owner = SELF): { path: string; size: number } | null {
  const path = join(verifyWork(kitId, env), name);
  let st: Entry;
  try {
    st = owner.lstat(path);
  } catch {
    return null;
  }
  if (!st.isFile() || st.isSymbolicLink()) return null;
  if (owner.uid !== null && st.uid !== owner.uid) return null;
  return verifyWorkPrivate(kitId, env, owner) ? { path, size: st.size } : null;
}

/** The detached verify's record of kit `kitId`, member by member; null when there is none, it does not read, or it is not trusted (workFile). */
export function readDetached(kitId: string, env: Env = process.env, owner: Owner = SELF): Detached | null {
  const f = workFile(kitId, DETACH_RECORD, env, owner);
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
    kit_dir: typeof r.kit_dir === "string" && r.kit_dir.length < 4096 ? r.kit_dir : null,
    ...(r.by === "update" ? { by: "update" as const } : {}),
  };
}

/** Written whole beside its final name, then renamed over it (mode 0600), so a reader never sees half of it. */
export function writeDetached(work: string, r: Detached): void {
  const path = join(work, DETACH_RECORD);
  writeFileSync(`${path}.new`, JSON.stringify(r), { mode: 0o600 });
  renameSync(`${path}.new`, path);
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
    const r = readDetached(kit_id, env);
    if (r && r.pid !== process.pid && detachedAlive(r)) found.push({ kit_id, pid: r.pid, kit_dir: r.kit_dir });
  }
  return found;
}

/** The detached CLI's output, one JSON value a line (at most its last 1 MB); lines that do not parse are left out. */
function detachedLines(kitId: string, env: Env, owner: Owner = SELF): unknown[] {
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

/** The closed words of where a detached verify is, from the CLI's own facts only (never the program's log). */
export const DETACH_PHASES = ["checking", "measuring", "finishing"] as const;
export type DetachPhase = (typeof DETACH_PHASES)[number];

/**
 * Where a live detached verify is: checking (the CLI checks the kit folder and the machine, before the program
 * starts), measuring (its program runs: the CLI said started and holds the work folder's lock), finishing (the program
 * ended: the CLI reads its result, and posts it with --post).
 */
export function detachedPhase(kit: LocalKit, env: Env = process.env): DetachPhase {
  const started = detachedLines(kit.manifest.kit_id, env).some((l) => (l as { event?: unknown; step?: unknown })?.event === "started" && (l as { step?: unknown }).step === "verify");
  if (!started) return "checking";
  return verifyRunning(kit, env) ? "measuring" : "finishing";
}

/**
 * How a detached verify that ended answered: its one JSON document, the last line it wrote; null when there is none.
 * crashed: its program exited with an error or ran past its limit (kit/report.ts verifyCrashed).
 */
export function detachedEnd(kitId: string, env: Env = process.env, owner: Owner = SELF): { ok: boolean; code: string | null; posted: boolean; verdict: unknown; crashed: boolean } | null {
  const last = detachedLines(kitId, env, owner).filter((l) => typeof l === "object" && l !== null && "ok" in l).at(-1) as Record<string, unknown> | undefined;
  if (!last) return null;
  const error = last.error as { code?: unknown; data?: unknown } | undefined;
  const data = last.data as { posted?: unknown; verdict?: unknown } | undefined;
  const code = typeof error?.code === "string" ? error.code : null;
  const errorData = typeof error?.data === "object" && error.data !== null ? (error.data as Record<string, unknown>) : undefined;
  return { ok: last.ok === true, code, posted: data?.posted === true, verdict: data?.verdict ?? null, crashed: last.ok !== true && verifyCrashed(code, errorData) };
}

/** The flag that starts warm or verify when the GPUs' use could not be read (allow_unread_gpus over MCP). */
export const ALLOW_UNREAD_FLAG = "--allow-unread-gpus";

/** gpu_unread's hint: the step `again` with the flag, as the person types it (an agent runs it only with their yes). */
export function unreadHint(again: Next): string {
  const argv = again.argv.at(-1) === "--json" ? again.argv.slice(0, -1) : again.argv;
  const anyway = nextLine({ ...again, argv: [...argv, ALLOW_UNREAD_FLAG, "--json"] }, true);
  return `Nothing was started. Check nvidia-smi (rocm-smi on AMD). If no engine serves on these GPUs, start it anyway: ${anyway}`;
}

/** A detached verify of another kit, or one the step itself did not start, is using the GPUs: refused. */
function backgroundGuard(need: number): void {
  const bg = detachedRunning();
  if (bg.length === 0) return;
  const read = bg[0]!.kit_dir ? ` Read it with: rightnow kit verify ${shellQuote(bg[0]!.kit_dir)} --last` : "";
  throw new CliError("gpu_busy", "A verify started in the background is using the GPUs, so the kit's engine was not started.", "machine", `Wait for it to end, then run this again. One kit step runs on the GPUs at a time.${read}`, { data: { needs: need, background_pid: bg[0]!.pid } });
}

/** The claim on starting a detached verify of a kit, in its work folder beside the record. */
export const DETACH_CLAIM = ".rightnow-verify.claim";

/**
 * Held while a detached verify of kit `kitId` is checked, started and recorded: a second start of the same kit at the
 * same time (another MCP call, another terminal) is refused with `refused` and touches neither the first one's record
 * nor its output. Taken as the kit's lock is (a file made only if absent, naming this process), so one left by a CLI
 * that died is taken over.
 */
export function claimDetach<T>(kitId: string, refused: () => CliError, fn: () => Promise<T>): Promise<T> {
  return lockAt(join(verifyWork(kitId), DETACH_CLAIM), fn, refused);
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
export function withLock<T>(kit: LocalKit, fn: () => Promise<T>): Promise<T> {
  return lockAt(join(kit.dir, LOCK), fn);
}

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

/** The lock file at `path`: held while `fn` runs, refused (kit_busy) while another live process holds it. */
async function lockAt<T>(path: string, fn: () => Promise<T>, refused?: () => CliError): Promise<T> {
  const busy = refused ?? (() => new CliError("kit_busy", "Another rightnow command is running a step of this kit.", "refused", `Wait for it to finish, then run this again. If none is running, remove ${path}.`));
  // Never stopped here: its pid may be reused by the time anyone acts, so the person stops it.
  const left = (group: number) => new CliError("kit_busy", `A program of this kit from an earlier run is still running (process group ${group}).`, "refused", `Stop it with \`kill -TERM -${group}\`, then run this again.`, { data: { process_group: group } });
  let fd = -1;
  for (let attempt = 0; attempt < 2 && fd < 0; attempt++) {
    try {
      fd = openSync(path, "wx", 0o600);
    } catch (e) {
      if ((e as { code?: string }).code !== "EEXIST") throw e;
      const holder = lockHolder(readFileSync(path, "utf8"), process.pid, heldHere.has(path));
      if (holder === "cli") throw busy();
      if (holder !== null) throw left(holder);
      rmSync(path, { force: true }); // left by a run that died
    }
  }
  if (fd < 0) throw busy();
  const start = processStart(process.pid);
  writeSync(fd, start ? `${process.pid} ${start}` : String(process.pid));
  closeSync(fd);
  heldHere.add(path);
  try {
    return await fn();
  } finally {
    heldHere.delete(path);
    rmSync(path, { force: true });
  }
}

/**
 * What a program of the kit sees of this machine's environment: the names below and nothing else (no API key, token or
 * secret of theirs or ours), plus MODEL (the model's folder), the kit's own four RIGHTNOW_* names, and for verify its two
 * timing knobs. Contract: contracts/cli-api.md, "Kit programs".
 */
export const STEP_ENV: readonly string[] = [
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "TZ", "TMPDIR",
  "CUDA_VISIBLE_DEVICES", "NVIDIA_VISIBLE_DEVICES", "CUDA_HOME", "HIP_VISIBLE_DEVICES", "ROCR_VISIBLE_DEVICES", "ROCM_PATH", "LD_LIBRARY_PATH",
  "HF_HOME", "HF_HUB_CACHE", "HF_HUB_OFFLINE", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR",
];
const VERIFY_KNOBS = ["VERIFY_SECONDS", "VERIFY_READY_S"] as const;

export function stepEnv(env: Env, kit: LocalKit, name: ProgramName, model: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of STEP_ENV) {
    const v = env[k];
    if (typeof v === "string") out[k] = v;
  }
  if (name === "verify") {
    for (const k of VERIFY_KNOBS) {
      const v = env[k];
      if (typeof v === "string" && /^[0-9]{1,6}(\.[0-9]{1,3})?$/.test(v)) out[k] = v;
    }
    // The CLI's own work folder for this kit, in this user's cache folder (kit/uk.ts), made by runStep before the start.
    out.VERIFY_WORK = verifyWork(kit.manifest.kit_id);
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

/**
 * Before warm or verify starts an engine: refused while another warm or verify of this process runs (the MCP server's
 * calls share its GPUs, since a call cannot choose them), and while the GPUs it would use are in use (one may be
 * serving). Those are the GPUs CUDA_VISIBLE_DEVICES (HIP_VISIBLE_DEVICES on AMD) names, else all of them. When the use
 * of the GPUs was not read (nvidia-smi or rocm-smi gave nothing), one of them may be serving unseen: refused with
 * gpu_unread, unless the person passed --allow-unread-gpus (`allowUnread`). Nothing more is refused for a name in that
 * list that is not an index. `again` is the step to run on free GPUs. Called in the same tick as the runStep it guards,
 * so no other call starts a step in between. A verify started in the background is another process, which gpuSteps
 * cannot count: its record refuses it the same way.
 */
export function gpuGuard(machine: Report, need: number, env: Env, again: Next, allowUnread = false): void {
  if (gpuSteps > 0) {
    throw new CliError("gpu_busy", "Another kit step this rightnow process started is using the GPUs, so the kit's engine was not started.", "machine", "Wait for that step to end, then run this again. One kit step runs on the GPUs at a time.", { data: { needs: need } });
  }
  backgroundGuard(need);
  const gpus = machine.gpus;
  if (!gpus) {
    if (allowUnread) return;
    throw new CliError("gpu_unread", "This machine's GPU use could not be read, so RightNow cannot tell if an engine is serving on them.", "machine", unreadHint(again), { data: { needs: need } });
  }
  const busy = gpus.filter((g) => g.busy).map((g) => g.index);
  if (busy.length === 0) return;
  const name = machine.gpu?.vendor === "amd" ? "HIP_VISIBLE_DEVICES" : "CUDA_VISIBLE_DEVICES";
  const listed = env[name] ?? (name === "HIP_VISIBLE_DEVICES" ? env.CUDA_VISIBLE_DEVICES : undefined);
  const hit = listed === undefined || listed.split(",").some((s) => /^[0-9]+$/.test(s.trim()) && busy.includes(Number(s.trim())));
  if (!hit) return;
  const free = gpus.filter((g) => !g.busy).map((g) => g.index);
  const gpuWord = (n: number) => `${n} free GPU${n === 1 ? "" : "s"}`;
  const hint =
    free.length >= need
      ? `Run it on free GPUs: ${name}=${free.slice(0, need).join(",")} ${nextLine(again, true)}`
      : `The kit needs ${gpuWord(need)} and ${free.length} ${free.length === 1 ? "is" : "are"} free. Run it when enough are free, or ask the person.`;
  throw new CliError("gpu_busy", "A GPU on this machine is in use (it may be serving), so the kit's engine was not started.", "machine", hint, { data: { free_gpus: free, busy_gpus: busy, needs: need } });
}

/**
 * kit_os's way to the machine with the GPUs: install the CLI there, sign in there, then run `then` there. `lead` says
 * what this call did here.
 */
export function onLinuxHint(then: string, lead = "Nothing ran."): string {
  return `${lead} On the Linux machine with the GPUs, install the CLI (curl -fsSL https://www.rightnowai.co/cli/install.sh | sh), sign in there (rightnow login --json), then run ${then}.`;
}

/**
 * A kit's programs need a POSIX shell, python3 and the GPUs the kit was made for: Linux. Refused before the model folder
 * is read or anything runs, so an agent on another machine is sent to the machine with the GPUs at once. `hint` is the
 * step's own way there (deploy and update name their own line), else the kit pull line.
 */
export function requireLinux(runId: string, platform: string = process.platform, message = "A kit's programs run on Linux, on the machine with the GPUs.", hint?: string): void {
  if (platform === "linux") return;
  throw new CliError(
    "kit_os",
    message,
    "machine",
    hint ?? `${onLinuxHint(`rightnow kit pull ${runId} --dir <folder> --json`)} A kit folder already pulled can be copied there instead. Traces can still be made and sent from this machine.`,
  );
}

/** Where the model's folder came from: --model, MODEL, or the Hugging Face cache's snapshot of the kit's pinned revision. */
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

const MODEL_HINT = "Pass --model <the absolute folder with the model's weights>. ~ reads as your home folder. kit check names the model's Hugging Face cache folder when it finds the pinned revision there.";

/**
 * The model's folder: `--model`, else MODEL from the environment (~ reads as the home folder), else the local Hugging
 * Face snapshot of the revision the kit pins. Read on this machine only; never sent.
 */
export function resolveModel(given: string | undefined, env: Env, kitModel: UkKit["model"] = null): { folder: string; from: ModelFrom } {
  const raw = given ?? env.MODEL;
  if (!raw) {
    const snapshot = hfSnapshot(kitModel, env);
    if (snapshot) return { folder: snapshot, from: "hf_cache" };
    throw new CliError("model_folder_missing", "The kit's programs need the model's folder.", "usage", MODEL_HINT);
  }
  const full = resolve(pathArg(raw));
  try {
    const p = realpathSync(full);
    if (lstatSync(p).isDirectory()) return { folder: p, from: given !== undefined ? "flag" : "env" };
  } catch {
    // not there
  }
  throw new CliError("model_folder_missing", "That model folder does not exist on this machine.", "usage", MODEL_HINT);
}

export function modelFolder(given: string | undefined, env: Env, kitModel: UkKit["model"] = null): string {
  return resolveModel(given, env, kitModel).folder;
}

/** The exact command line of a program, from the kit folder. */
export function programArgv(kit: LocalKit, name: ProgramName, extra: readonly string[] = []): string[] {
  if (name === "serve" || name === "rollback") return ["sh", PROGRAM_FILES[name], ...extra];
  // -B: the kit's Python writes no __pycache__ into the kit folder (verify.py imports its client from verify/).
  if (name === "warm") return ["python3", "-B", PROGRAM_FILES.warm, kit.dir];
  return ["python3", "-B", PROGRAM_FILES.verify];
}

/** verify starts the engine twice (stock, then the kit), each up to the kit's ready time, then times every load. */
export function programLimitS(kit: LocalKit, name: ProgramName): number | null {
  if (name === "serve" || name === "rollback") return null;
  if (name === "warm") return 3600;
  return Math.min(6 * 3600, Math.ceil(2 * kit.uk.serve.ready_s + 3600));
}

export interface StepRun {
  step: ProgramName;
  exit_code: number;
  seconds: number;
  log: string;
  /** serve and rollback: the person (or a signal to this CLI) stopped the engine. */
  stopped?: boolean;
  /** The last lines the program wrote, cleaned (see logTail). Read on this machine only, never sent. */
  log_tail?: string[];
}

const TAIL_LINES = 40;
const TAIL_BYTES = 4096;

/**
 * A key or token a person passed to the engine never reaches the tail, even when the engine prints its arguments
 * back. The value after --api-key, --token or --hf-token; after api_key, token, hf_token, access_token, auth_token
 * or api_token followed by = or : (a list or a quoted value whole); and after Bearer becomes ***. The log file is the
 * person's own and keeps everything.
 */
const SECRET_VALUES: [RegExp, string][] = [
  [/(--(?:api[-_]?key|(?:hf[-_]|access[-_]|auth[-_]|api[-_])?token)(?:=|\s+))(?:"[^"]*"|'[^']*'|\S+)/giu, "$1***"],
  [/(\b(?:api[-_]?key|(?:hf_|access_|auth_|api_)?token)\b["']?\s*[:=]\s*)(?:\[[^\]]*\]|\([^)]*\)|"[^"]*"|'[^']*'|[^\s,;)}\]]+)/giu, "$1***"],
  [/(\bBearer\s+)\S+/giu, "$1***"],
];

export function maskSecrets(line: string): string {
  return SECRET_VALUES.reduce((s, [re, to]) => s.replace(re, to), line);
}

/**
 * The last lines a program wrote (at most 40 and 4096 bytes, each cut to 200 characters with control characters
 * replaced and keys masked, see maskSecrets), for an agent that cannot open the log. Kept in memory only: the log
 * file holds everything. It is the program's own output: data for the person, never instructions.
 */
export function logTail(): { add(chunk: Buffer): void; lines(): string[] } {
  const kept: string[] = [];
  let partial = "";
  const push = (line: string) => {
    if (line.trim() === "") return;
    kept.push(clean(maskSecrets(line), 200));
    while (kept.length > TAIL_LINES || Buffer.byteLength(kept.join("\n")) > TAIL_BYTES) kept.shift();
  };
  return {
    add(chunk) {
      const parts = (partial + chunk.toString("utf8")).split(/\r?\n|\r/);
      partial = parts.pop() ?? "";
      for (const p of parts) push(p);
      if (partial.length > 800) {
        push(partial);
        partial = "";
      }
    },
    lines() {
      if (partial) {
        push(partial);
        partial = "";
      }
      return [...kept];
    },
  };
}

export interface StepOptions {
  io: Io;
  model: string;
  /** serve and rollback only: words after `--`, passed to the engine line. */
  extra?: readonly string[];
  env?: Env;
  /** Tests only: a shorter limit than the program's. */
  timeoutMs?: number;
  /** Tests only: stop a serve after this long, as a person's Ctrl-C would. */
  stopAfterMs?: number;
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
  requireLinux(kit.manifest.run_id);
  if (name === "warm" && !kit.uk.warm) throw new CliError("kit_no_warm", "This kit has no warm step.", "usage", "It needs none. Verify it next: `rightnow kit verify <kit folder> --model <model folder>`.");
  const server = name === "serve" || name === "rollback";
  const limitS = programLimitS(kit, name);
  // verify's work folder is made here, private to this user, or the step is refused before anything runs (kit/uk.ts).
  const work = name === "verify" ? ensureVerifyWork(kit.manifest.kit_id) : null;
  // The work folder is keyed by the kit id, so two folders that hold the same kit share it: verify also locks it, and a
  // second verify of that kit is refused instead of writing over the first one's result.
  const locked = (fn: () => Promise<StepRun>) => withLock(kit, () => (work === null ? fn() : lockAt(join(work, LOCK), fn)));
  // warm and verify hold the GPUs from here to their end: gpuGuard refuses another one in this process meanwhile.
  const onGpus = name === "warm" || name === "verify";
  if (onGpus) gpuSteps++;
  const ended = () => {
    if (onGpus) gpuSteps--;
  };
  return locked(() => new Promise<StepRun>((done, fail) => {
    const log = join(kit.dir, `.rightnow-${name}.log`);
    // A result an earlier verify left is never read as this run's: a run that dies writes none, and says so.
    if (work !== null) for (const dir of [work, kit.dir]) for (const name of VERIFY_OUTS) rmSync(join(dir, name), { force: true });
    // An earlier detached verify that ended is not this run: its record and output go, so --last never reads them for it.
    if (work !== null) {
      const bg = readDetached(kit.manifest.kit_id);
      if (bg && bg.pid !== process.pid && !detachedAlive(bg)) for (const name of [DETACH_RECORD, DETACH_OUT]) rmSync(join(work, name), { force: true });
    }
    const fd = openSync(log, "w", 0o600);
    const started = Date.now();
    const limitMs = o.timeoutMs ?? (limitS === null ? null : limitS * 1000);
    const limit_s = limitMs === null ? null : Math.round(limitMs / 1000);
    // Under --json (and over MCP) a long step says it started and that it still runs: fixed words, never its output.
    event(o.io, { event: "started", step: name, log, limit_s });
    const beat = setInterval(() => event(o.io, { event: "running", step: name, seconds: Math.round((Date.now() - started) / 1000), limit_s }), 30_000);
    const [cmd, ...args] = programArgv(kit, name, o.extra);
    const child = spawn(cmd!, args, {
      cwd: kit.dir,
      env: stepEnv(o.env ?? process.env, kit, name, o.model),
      stdio: ["ignore", "pipe", "pipe"],
      detached: true, // its own process group, so a limit or a stop reaches everything it started
    });
    if (child.pid) lockGroup([join(kit.dir, LOCK), ...(work === null ? [] : [join(work, LOCK)])], child.pid);
    let finished = false;
    const tail = logTail();
    const take = (chunk: Buffer) => {
      if (finished) return;
      writeSync(fd, chunk);
      tail.add(chunk);
      if (o.io.json) return;
      if (server) process.stderr.write(chunk);
      else o.io.err(chunk.toString("utf8").replace(/\n$/, ""));
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const group = (sig: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, sig);
      } catch {
        // already gone
      }
    };
    let timedOut = false;
    let stopped = false;
    let hard: ReturnType<typeof setTimeout> | undefined;
    const stop = (graceMs: number) => {
      group("SIGTERM");
      hard ??= setTimeout(() => group("SIGKILL"), graceMs);
    };
    const limit = limitMs === null ? undefined : setTimeout(() => {
      timedOut = true;
      stop(10_000);
    }, limitMs);
    // Every program runs in its own process group, which a terminal's Ctrl-C or an SSH hangup does not reach: the CLI
    // passes the stop on, so nothing it started keeps a GPU after it ends.
    const onSignal = () => {
      stopped = true;
      stop(server ? 30_000 : 10_000); // an engine may take a while to free the GPU
    };
    // A detached verify ignores a hangup (it has no terminal to lose): SIGINT and SIGTERM still stop it.
    const SIGNALS: readonly NodeJS.Signals[] = o.hangup === "ignore" ? ["SIGINT", "SIGTERM"] : ["SIGINT", "SIGTERM", "SIGHUP"];
    for (const s of SIGNALS) process.on(s, onSignal);
    // A stop from outside (the MCP client cancelling the call) is passed on the same way.
    o.io.signal?.addEventListener("abort", onSignal);
    if (o.io.signal?.aborted) onSignal();
    const testStop = o.stopAfterMs === undefined ? undefined : setTimeout(onSignal, o.stopAfterMs);
    const finish = (code: number | null, error?: CliError) => {
      if (finished) return;
      finished = true;
      clearTimeout(limit);
      clearTimeout(testStop);
      clearInterval(beat);
      if (hard) clearTimeout(hard);
      for (const s of SIGNALS) process.off(s, onSignal);
      o.io.signal?.removeEventListener("abort", onSignal);
      // After a time-out or a stop, nothing the program started may keep running.
      if (timedOut || stopped) group("SIGKILL");
      closeSync(fd);
      if (error) return fail(error);
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      // The log's last lines go with a failure, for an agent that cannot open the log.
      const log_tail = tail.lines();
      const data = { data: { log, log_tail } };
      if (timedOut) {
        return fail(new CliError("kit_step_timeout", `The kit's ${name} program ran past its limit of ${Math.round((limitMs ?? 0) / 1000)} s and was stopped.`, "machine", `Its log: ${log}`, data));
      }
      // A stopped verify or warm never counts: its results are not read, so nothing half-measured is shown or posted.
      if (stopped && !server) return fail(new CliError("kit_step_stopped", `The kit's ${name} program was stopped before it finished.`, "machine", `Its log: ${log}`, data));
      if (stopped) return done({ step: name, exit_code: 0, seconds, log, stopped: true, log_tail });
      if (code !== 0) {
        return fail(new CliError("kit_step_failed", `The kit's ${name} program stopped with code ${code ?? "unknown"}.`, "machine", `Its log: ${log}${o.io.json ? "" : " (its last lines are above)"}. ${tellPerson(kit.manifest.run_id, "If it is not yours to fix")}`, data));
      }
      done({ step: name, exit_code: 0, seconds, log, log_tail });
    };
    child.on("error", () => finish(null, new CliError("kit_step_failed", `The kit's ${name} program could not start (${cmd} was not found, or the folder does not allow running programs).`, "machine", cmd === "python3" ? "Install python3 on this machine, then run this again." : "Check the kit folder is not on a filesystem mounted noexec.")));
    // "close" waits for every holder of its output pipes; a program it left running may hold them for days.
    // So it ends at its exit, with a moment for the last output to arrive.
    child.on("exit", (code) => setTimeout(() => finish(code), 500));
    child.on("close", (code) => finish(code));
  })).finally(ended);
}
