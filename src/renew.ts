import { spawn, spawnSync } from "node:child_process";
import { createHash, randomInt, randomUUID, type KeyObject } from "node:crypto";
import { constants, copyFileSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { npmPackage, upgradeExample } from "./api/client.ts";
import { inCi } from "./auth/login.ts";
import { agentMarks } from "./core/agent.ts";
import { CliError } from "./core/errors.ts";
import type { Io } from "./core/output.ts";
import { TARGETS } from "./core/platform-targets.ts";
import { advanceOffer, DAY, offered, readRelease, releaseNumber, RELEASE_FILE, RELEASE_SIG, type Channel } from "./core/release.ts";
import { foldersAboveSafe, onlyMine, SELF, type Owner } from "./kit/owner.ts";
import { NOTICES, releaseFile, signedProgram, type ProgramOptions, type ReleaseFetch } from "./kit/pack-program.ts";
import { replaceKitFile, withRecordClaim } from "./kit/record.ts";
import { noticesBeside, toolLine } from "./leave-tool.ts";
import { newerThan } from "./newer.ts";
import { VERSION } from "./core/version.ts";

export const RENEWS = false;
export type Mode = "off" | Channel;
export const NOTICE = "RightNow updates itself after at least 24 hours. To turn it off, run rightnow upgrade --auto off.";
export const NOTES = "Automatic updates check the release signature and start the new copy before switching. You can restore the previous copy with rightnow upgrade --back.";
const PRIVATE = "The program or a folder above it could not be confirmed private. Automatic updates are off.";
const HELD = "Updates are paused until the run ends and its kit is here or RightNow confirms there is no kit.";
const WINDOWS = "This copy is renewed by rightnow upgrade.";
const POSIX = process.platform === "linux" || process.platform === "darwin";
const BAD_SIGNATURE = "RightNow could not verify the signed release. This copy has not changed.";
const busy = () => new CliError("refused", "The installed copy is changing. Check rightnow doctor.", "refused");
type Pause = { kind: "start" | "run" | "kit" | "loan"; until_utc: string | null; reason: string };
export type UpdateNews = { version: string; previous: string } | { error: "signature" };
const UNMANAGED = "This copy is managed separately. Automatic updates are off.";
const SHA = /^[0-9a-f]{64}$/;
const isHash = (s: unknown): s is string => typeof s === "string" && SHA.test(s);
const isFolder = (s: unknown): s is string => typeof s === "string" && /^change-[0-9a-f-]{36}$/.test(s);
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const isMode = (value: unknown): value is Mode => value === "latest" || value === "stable" || value === "off";
type Env = Record<string, string | undefined>;
const EXE = process.platform === "win32" ? "rightnow.exe" : "rightnow";
const INSTALLED = ".rightnow-install.json";
const STATE = ".rightnow-renew";

interface Saved { version: string; hash: string; notices: string; folder: string }
interface Copy { version: string; hash: string; target: string; id: string; original: string; back?: Saved }
interface Here { copy: Copy; notices: string; root: string }
type Step = "locked" | "accepted" | "downloaded" | "staged" | "started" | "preserved" | "recorded" | "notices" | "swapped";
interface Options {
  enabled?: boolean; file?: string; env?: Env; owner?: Owner; version?: string; now?: () => number;
  tick?: () => number; lent?: () => boolean;
  request?: ReleaseFetch; key?: string; start?: typeof startsVersion; step?: (step: Step) => void;
}

// Only a missing name is absent. A broken link or a failed lookup on a mounted home
// must never turn a saved "off" or an outstanding hold into permission to update.
const present = (file: string) => !!lstatSync(file, { throwIfNoEntry: false });

function regular(file: string, limit: number): Buffer {
  const s = lstatSync(file);
  if (!s.isFile() || !onlyMine(s, SELF) || s.size === 0 || s.size > limit) throw new Error("Unreadable file.");
  return readFileSync(file);
}

function local(file: string): string | null {
  try { return regular(file, 2048).toString("utf8"); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; }
}

function timestamp(text: string): number {
  const at = Number(text);
  if (!Number.isSafeInteger(at) || String(at) !== text || !Number.isFinite(new Date(at).getTime())) throw new Error(PRIVATE);
  return at;
}

function identity(file: string): string {
  const s = lstatSync(file, { bigint: true });
  if (!s.isFile() || !s.ino) throw new Error("Unknown copy.");
  return hash([s.dev, s.ino, s.birthtimeNs, s.size].join("/"));
}

// Some mounted homes have atomic renames but no hard links. Keep and verify
// the same bytes there before replacing anything beside the running program.
function preserve(file: string, kept: string, digest: string): void {
  try { linkSync(file, kept); }
  catch (e) {
    if (!["ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EPERM", "EXDEV", "EMLINK"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
    copyFileSync(file, kept, constants.COPYFILE_EXCL);
    if (hash(regular(kept, 400_000_000)) !== digest) throw new Error(PRIVATE);
  }
}

/** The signed installer's existing --version start. It is never a person's first start. */
export function installedCopy(file: string, source: string, enabled: boolean = RENEWS, version: string = VERSION): void {
  if (!enabled || !POSIX || !releaseNumber(version)) return;
  const [target, digest, ...other] = source.split(":");
  if (!target || !Object.hasOwn(TARGETS, target) || !isHash(digest) || other.length) return;
  if (basename(file) !== EXE || !/^\.rightnow\.download\.[a-zA-Z0-9]{6}$/.test(basename(dirname(file)))) return;
  try {
    const id = identity(file);
    if (hash(regular(file, 400_000_000)) !== digest) return;
    const copy: Copy = { version, hash: digest, target, id, original: id };
    writeFileSync(file + ".install", JSON.stringify(copy), { mode: 0o600, flag: "wx" });
  } catch { /* The installer still has a working manual copy. */ }
}

function readCopy(path: string): Copy | null {
  const text = local(path);
  if (!text) return null;
  const c: Copy = JSON.parse(text);
  if (!c || !releaseNumber(c.version) || typeof c.target !== "string" || !Object.hasOwn(TARGETS, c.target) ||
      ![c.hash, c.id, c.original].every(isHash) || Object.keys(c).length !== (c.back ? 6 : 5) ||
      JSON.stringify(c) !== text) return null;
  if (c.back && (!releaseNumber(c.back.version) || !isHash(c.back.hash) || !isHash(c.back.notices) ||
      !isFolder(c.back.folder) || Object.keys(c.back).length !== 4)) return null;
  return c;
}

/** Private all the way to the disk root, including the program file itself. */
export function privateWay(file: string, owner = SELF): boolean {
  try {
    if (!isAbsolute(file) || owner.uid === null) return false;
    const entry = owner.lstat(file), parent = dirname(file);
    return !entry.isSymbolicLink() && (entry.isFile() || entry.isDirectory()) && onlyMine(entry, owner) &&
      (owner.lstat(parent).mode & 0o022) === 0 && foldersAboveSafe(parent, owner, () => false);
  } catch { return false; }
}

function managed(file: string, env: Env): boolean {
  if (basename(file) !== EXE || env.npm_command !== undefined || realpathSync.native(file) !== file ||
      /(?:^|[\\/])(?:node_modules|\.venv|\.pnpm|Cellar|scoop|pipx|site-packages|dist-packages)(?:[\\/]|$)/i.test(file)) return false;
  for (let at = dirname(file); dirname(at) !== at; at = dirname(at)) {
    if ([".git", "pyvenv.cfg", "package.json", "pyproject.toml"].some(name => present(join(at, name)))) return false;
  }
  return upgradeExample(process.platform, env, file).by === "installer";
}

export function environmentPause(env: Env, uid: number | null): string | null {
  if (env.RIGHTNOW_NO_AUTO_UPDATE === "1") return "RIGHTNOW_NO_AUTO_UPDATE is set.";
  if (inCi(env)) return "Automatic updates are off in CI.";
  if (agentMarks(env)) return "Automatic updates are off inside an editor or a coding agent.";
  if (uid === 0 || uid === null)
    return "Automatic updates need a regular user account.";
  if (env.RIGHTNOW_INSTALL_BASE_URL || env.RIGHTNOW_API_URL) return "Automatic updates are off with a custom address.";
  if (env.RIGHTNOW_VERSION || env.RIGHTNOW_TARGET || env.RIGHTNOW_ALLOW_UNSIGNED || env.RIGHTNOW_ALLOW_OLD) return "This installation has a fixed selection.";
  if (env.npm_command !== undefined) return UNMANAGED;
  return null;
}

function privateState(at: string, owner: Owner): boolean {
  const st = lstatSync(at);
  return st.isDirectory() && privateWay(at, owner) && (st.mode & 0o777) === 0o700;
}

function directory(at: string, owner: Owner): void {
  if (!present(at)) {
    try { mkdirSync(at, { mode: 0o700 }); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  }
  if (!privateState(at, owner)) throw new Error(PRIVATE);
}

function cleanEnv(env: Env): Env {
  return Object.fromEntries(["HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "UV_TOOL_DIR", "PIPX_HOME"]
    .flatMap(name => env[name] ? [[name, env[name]]] : []));
}

export function startsVersion(file: string, version: string): boolean {
  const r = spawnSync(file, ["--version"], { cwd: dirname(file), windowsHide: true, timeout: 30_000, maxBuffer: 1024,
    stdio: ["ignore", "pipe", "pipe"], env: cleanEnv(process.env) });
  return !r.error && !r.signal && r.status === 0 && !r.stderr.length && r.stdout.toString().replace(/\r?\n$/, "") === "rightnow " + version;
}

export function eligibleHint(said: unknown, current: string = VERSION): string | null {
  return releaseNumber(said) && releaseNumber(current) ? newerThan(said, current) : null;
}

interface Stamp { wall: number; tick: number }
/** Only the first local notice and frequency of checks use the machine clock. */
export function waitedDay(then: Stamp, now: Stamp): boolean {
  if (!Number.isSafeInteger(then?.wall) || !Number.isSafeInteger(then?.tick) || then.tick < 0) return false;
  const wall = now.wall - then.wall, elapsed = now.tick - then.tick;
  // Uptime continues across CLI starts. A clock correction cannot grant an early check or block one for a year.
  if (wall < 0 || Math.abs(wall - elapsed) > 180 * DAY) return (elapsed < 0 ? now.tick : elapsed) >= DAY;
  // On a normal reboot the old uptime is no longer an origin, even if today's uptime is already greater.
  return (Math.abs(wall - elapsed) < 1000 ? elapsed : wall) >= DAY;
}

/** The worker receives a version alone. Its release requests carry no local settings. */
function launchWorker(version: string): void {
  const child = spawn(process.execPath, ["--renew-rightnow", version], {
    detached: true, windowsHide: true, stdio: "ignore", cwd: dirname(process.execPath), env: cleanEnv(process.env),
  });
  child.once("error", () => {});
  child.unref();
}

export function beginRenewal(hint: unknown, copy = renewal, launch = launchWorker, say?: (line: string) => void): void {
  try {
    if (!copy.enabled) return;
    const version = eligibleHint(hint, copy.version);
    if (version && copy.mayLaunch(say)) launch(version);
  } catch { /* No part of a command's result depends on starting the worker. */ }
}

/** Command hooks only record local facts. They never wait for a lock, a worker or a download. */
export function besideRenewal(note: (copy: Renewal) => unknown, copy = renewal): void {
  try {
    if (!copy.enabled || !POSIX) return;
    const result = note(copy);
    if (result instanceof Promise) void result.catch(() => {});
  } catch { /* Keep the command's answer. */ }
}

export class Renewal {
  readonly enabled: boolean;
  readonly file: string;
  readonly root: string;
  readonly owner: Owner;
  readonly env: Env;
  readonly version: string;
  readonly now: () => number;

  constructor(private readonly o: Options = {}) {
    this.enabled = o.enabled ?? RENEWS;
    this.file = o.file ?? process.execPath;
    this.root = join(dirname(this.file), STATE);
    this.owner = o.owner ?? SELF;
    this.env = o.env ?? process.env;
    this.version = o.version ?? VERSION;
    this.now = o.now ?? Date.now;
  }

  inspect(): Here | string {
    if (!this.enabled) return UNMANAGED;
    if (!POSIX) return WINDOWS;
    try {
      const dir = dirname(this.file), marker = join(dir, INSTALLED);
      if (basename(this.file) !== EXE || !present(marker)) return UNMANAGED;
      if (!privateWay(this.file, this.owner) || !privateWay(marker, this.owner)) return PRIVATE;
      const origin = readCopy(marker);
      if (!origin || origin.back || origin.original !== origin.id) return UNMANAGED;
      for (const name of [NOTICES, "rightnow-" + NOTICES]) {
        const path = join(dir, name);
        if (present(path) && (!privateWay(path, this.owner) || lstatSync(path).size > 8_000_000)) return UNMANAGED;
      }
      if (!managed(this.file, this.env)) return UNMANAGED;
      if (present(this.root) && !privateState(this.root, this.owner)) return PRIVATE;
      const id = identity(this.file);
      const copy = origin.id === id ? origin : readCopy(join(this.root, id + ".json"));
      if (!copy || copy.id !== id || copy.original !== origin.id || copy.version !== this.version || copy.target !== origin.target) return UNMANAGED;
      const notices = noticesBeside(this.file);
      if (notices.length !== 1 || !privateWay(notices[0]!, this.owner)) return PRIVATE;
      return { copy, notices: notices[0]!, root: this.root };
    } catch { return PRIVATE; }
  }

  private mode(): Mode {
    const mode = local(join(this.root, "mode")) ?? "latest";
    return isMode(mode) ? mode : "off";
  }

  private stamp() {
    return { wall: this.now(), tick: this.o.tick?.() ?? Math.floor(uptime() * 1000) };
  }

  private dayPassed(file: string, missing: boolean): boolean {
    const raw = local(join(this.root, file));
    return raw ? waitedDay(JSON.parse(raw), this.stamp()) : missing;
  }

  private ready(copy: Copy, checking = false): string | null {
    if (!this.dayPassed(copy.original + ".first", false)) return "Waiting 24 hours from the first notice in your terminal.";
    return checking || this.dayPassed("checked", true) ? null : "Already checked for updates in the last 24 hours.";
  }

  /** Most starts have nothing to say. Do not probe tools, terminal parents or access lists for those. */
  needsNotice(): boolean {
    if (!this.enabled || !POSIX || basename(this.file) !== EXE) return false;
    try {
      const marker = join(dirname(this.file), INSTALLED);
      if (!present(marker)) return false;
      if (!privateWay(marker, this.owner) || (present(this.root) && !privateState(this.root, this.owner))) return true;
      const origin = readCopy(marker);
      if (!origin) return false;
      const id = identity(this.file);
      return present(join(this.root, id + ".failure")) ||
        (this.mode() !== "off" && !present(join(this.root, origin.id + ".first"))) ||
        (id !== origin.id && !present(join(this.root, id + ".seen")));
    } catch { return true; }
  }

  /** No download, lock or package inspection on the command's way out. The worker checks again in full. */
  mayLaunch(say?: (line: string) => void): boolean {
    if (!this.enabled || !POSIX || basename(this.file) !== EXE || environmentPause(this.env, this.owner.uid)) return false;
    const marker = join(dirname(this.file), INSTALLED);
    if (!present(marker)) return false;
    if (!privateWay(this.file, this.owner) || !privateWay(marker, this.owner) || (present(this.root) && !privateState(this.root, this.owner))) {
      say?.(PRIVATE);
      return false;
    }
    const origin = readCopy(marker);
    if (!origin || this.mode() === "off" || this.ready(origin)) return false;
    const id = identity(this.file);
    const copy = id === origin.id ? origin : readCopy(join(this.root, id + ".json"));
    if (!copy || copy.id !== id || copy.original !== origin.id || copy.version !== this.version) return false;
    return !this.held();
  }

  /** Windows and npm can show their manual instructions even in a build with automatic renewal off. */
  get showsMode(): boolean {
    return this.enabled || (process.platform === "win32" && basename(this.file).toLowerCase() === EXE) || npmPackage(this.file) !== null;
  }

  /** A package always belongs to its own manager, including on Windows. */
  manualLine(): string | null {
    try {
      if (npmPackage(this.file) || this.env.npm_command !== undefined) return "This copy is renewed by npm.";
      const by = toolLine(this.file, process.platform, this.env)?.tool;
      if (by) return "This copy is renewed by " + by + ".";
      if (!POSIX) return WINDOWS;
      if (!present(join(dirname(this.file), INSTALLED))) return "Use the tool that installed this copy to renew it.";
    } catch { return UNMANAGED; }
    return null;
  }

  status() {
    try {
      const manual = this.showsMode ? this.manualLine() : UNMANAGED;
      const here = manual ?? this.inspect();
      const mode = typeof here === "string" ? "off" : this.mode();
      const hold = typeof here === "string" ? null : this.pause();
      const why = typeof here === "string" ? here : environmentPause(this.env, this.owner.uid) ??
        (mode === "off" ? "You turned automatic updates off." : hold?.reason ?? this.ready(here.copy));
      return { mode, active: !why, reason: why ?? "Ready when a signed release reaches this copy.", ...(hold && { hold }) };
    } catch { return { mode: "off" as const, active: false, reason: PRIVATE }; }
  }

  /** One claim across all shells and MCP sessions. No free text goes into an agent answer. */
  news(): UpdateNews | null {
    try {
      if (!this.needsNotice()) return null;
      const here = this.inspect();
      if (typeof here === "string") return null;
      const { copy } = here;
      if (copy.back && !present(join(this.root, copy.id + ".seen"))) {
        writeFileSync(join(this.root, copy.id + ".seen"), "1", { flag: "wx", mode: 0o600 });
        return { version: copy.version, previous: copy.back.version };
      }
      const failure = join(this.root, copy.id + ".failure");
      if (local(failure) === "signature") {
        rmSync(failure);
        return { error: "signature" };
      }
    } catch { /* Another start may already have picked it up. */ }
    return null;
  }

  announce(io: Io, watch: boolean, person: () => boolean): void {
    try {
      if (watch || !this.needsNotice()) return;
      if (io.json) io.cliUpdate = () => this.news();
      else this.welcome(person(), io.err);
    } catch { /* A command can still answer without the notice. */ }
  }

  /** Only a terminal start can deliver the initial notice and begin the local waiting period. */
  welcome(person: boolean, say: (line: string) => void): void {
    try {
      if (!this.enabled || !POSIX || !person) return;
      const news = this.news();
      if (news) {
        say("error" in news ? BAD_SIGNATURE : "rightnow is now " + news.version + ". What is new: rightnow upgrade --notes");
        return;
      }
      if (environmentPause(this.env, this.owner.uid)) return;
      const here = this.inspect();
      if (here === PRIVATE) say(PRIVATE);
      if (typeof here === "string") return;
      directory(this.root, this.owner);
      const first = join(this.root, here.copy.original + ".first");
      if (this.mode() !== "off" && !present(first)) withRecordClaim(first, () => {
        if (present(first)) return;
        say(NOTICE);
        replaceKitFile(first, JSON.stringify(this.stamp()));
      });
    } catch { /* An undelivered notice cannot begin the wait. */ }
  }

  setMode(mode: Mode): void {
    const here = this.inspect();
    if (typeof here === "string" || !isMode(mode)) throw new CliError("refused", typeof here === "string" ? here : UNMANAGED, "refused");
    try {
      directory(this.root, this.owner);
      replaceKitFile(join(this.root, "mode"), mode);
    } catch { throw new CliError("local_write", "The automatic update setting could not be saved.", "machine"); }
  }

  /** The order path checks just the private installation marker, never a package or the contents of the program. */
  private records(): boolean {
    if (!this.enabled || !POSIX || basename(this.file) !== EXE) return false;
    const marker = join(dirname(this.file), INSTALLED);
    if (!present(marker) || !privateWay(marker, this.owner) || !privateWay(this.file, this.owner)) return false;
    const origin = readCopy(marker);
    if (!origin || origin.back || origin.original !== origin.id) return false;
    const id = identity(this.file);
    if (id !== origin.id && (!present(this.root) || !privateState(this.root, this.owner))) return false;
    const copy = origin.id === id ? origin : readCopy(join(this.root, id + ".json"));
    if (!copy || copy.original !== origin.id || copy.id !== id || copy.version !== this.version || copy.target !== origin.target) return false;
    directory(this.root, this.owner);
    return true;
  }

  /** Re-reading a Start can shorten its original day but can never buy another day. */
  hold(kind: "run" | "start", id: string, active = true, until?: number): boolean {
    try {
      if (!id || !this.records()) return false;
      const name = hash(id), file = join(this.root, kind + "-" + name);
      if (!active) {
        rmSync(file, { force: true });
      } else if (kind === "start") {
        const was = local(file), limit = this.now() + DAY;
        const end = Math.min(was ? timestamp(was) : limit, Number.isSafeInteger(until) ? until! : limit, limit);
        if (String(end) !== was) replaceKitFile(file, String(end), 0o600, () => local(file) === was);
      } else if (!present(file) && !this.finished(name)) {
        replaceKitFile(file, "1");
      }
      return true;
    } catch { return false; }
  }

  private finished(name: string, end = local(join(this.root, "complete-" + name))): boolean {
    return end === "none" || (end !== null && (local(join(this.root, "pulled-" + name)) === "1" ||
      (end !== "unknown" && this.now() >= timestamp(end) + 30 * DAY)));
  }

  /** Status and a verified pull can arrive in either order. Never move the end on a repeat read. */
  observed(id: string, fact: "complete" | "pulled" | "none", ended?: number): void {
    try {
      if (!id || !this.records()) return;
      const name = hash(id), file = join(this.root, "run-" + name);
      const end = join(this.root, "complete-" + name), old = local(end);
      if (fact === "none") {
        if (old !== "none") replaceKitFile(end, "none");
      } else if (fact === "pulled") {
        replaceKitFile(join(this.root, "pulled-" + name), "1");
      } else if (old !== "none") {
        // A summary may say "complete" without a time. It can release a pulled
        // kit, but only the run itself supplies the origin of the thirty days.
        if (!present(file) && !this.finished(name, old)) replaceKitFile(file, "1");
        const known = old && old !== "unknown" ? timestamp(old) : Infinity;
        const at = Number.isSafeInteger(ended) ? Math.min(known, ended!) : known;
        const next = at === Infinity ? "unknown" : String(at);
        if (old !== next) replaceKitFile(end, next, 0o600, () => local(end) === old);
      }
      if (this.finished(name)) rmSync(file, { force: true });
    } catch { /* Keep a hold when the evidence could not be recorded. */ }
  }

  /** A child can outlive the CLI and run in any folder. No folder or kit identifier is saved. */
  kit(pid: number, start: string | null): void {
    try {
      if (Number.isSafeInteger(pid) && pid > 0 && this.records())
        replaceKitFile(join(this.root, "kit-" + pid), start || "-");
    } catch { /* The kit has already started. */ }
  }

  private pause(): Pause | null {
    if (!this.enabled || !POSIX) return null;
    if (this.o.lent ? this.o.lent() : (require("./own/road.ts") as typeof import("./own/road.ts")).lentHere(this.env))
      return { kind: "loan", until_utc: null, reason: "Updates are paused until this computer is no longer lent." };
    if (!present(this.root) || !present(join(dirname(this.file), INSTALLED))) return null;
    if (!this.records()) throw new Error(PRIVATE);
    let held: Pause | null = null;
    for (const entry of readdirSync(this.root)) {
      const file = join(this.root, entry);
      if (/^kit-\d+$/.test(entry)) {
        const { liveAs } = require("./kit/local.ts") as typeof import("./kit/local.ts");
        if (!liveAs(Number(entry.slice(4)), local(file) ?? "-")) rmSync(file, { force: true });
        else held = { kind: "kit", until_utc: null, reason: "Updates are paused until the kit stops." };
        continue;
      }
      if (!/^(run|start)-/.test(entry)) continue;
      // replaceKitFile may have been interrupted before publishing the marker.
      if (/^(run|start)-[a-f0-9]{64}\.[a-f0-9]{24}\.tmp$/.test(entry)) continue;
      const start = entry.startsWith("start-"), name = entry.slice(start ? 6 : 4);
      if (!isHash(name)) throw new Error(PRIVATE);
      const end = local(start ? file : join(this.root, "complete-" + name));
      if (!start && this.finished(name, end)) {
        rmSync(file, { force: true });
        continue;
      }
      const until = end && (start || end !== "unknown") ? timestamp(end) + (start ? 0 : 30 * DAY) : null;
      // Keep the first cap until Start is resolved, even if an old pending reply arrives after it.
      if (start && (until === null || until <= this.now())) continue;
      const until_utc = until === null ? null : new Date(until).toISOString();
      const reason = start ? "Waiting for Start confirmation until " + until_utc + "." :
        until_utc ? "Waiting for the kit to be pulled until " + until_utc + "." : HELD;
      if (!held || (held.until_utc && (!until_utc || until_utc > held.until_utc)))
        held = { kind: start ? "start" : "run", until_utc, reason };
    }
    return held;
  }

  held(): boolean {
    try { return !!this.pause(); } catch { return true; }
  }

  checkHold(): void {
    if (this.held()) throw new CliError("refused", this.status().hold?.reason ?? PRIVATE, "refused");
  }

  // The installation identity is stable across swaps. Use the same shared-volume
  // claim as a pull so a local PID cannot evict a worker on another computer.
  private async exclusive(here: Here, work: () => Promise<boolean>): Promise<boolean> {
    const { withRunPullLock } = await import("./kit/local.ts");
    try { directory(this.root, this.owner); }
    catch { throw new CliError("refused", PRIVATE, "refused"); }
    try {
      return await withRunPullLock(this.root, here.copy.original, work, AbortSignal.timeout(500));
    } catch (e) {
      if (e instanceof CliError && (e.code === "kit_busy" || e.code === "kit_pull_stopped")) throw busy();
      throw e;
    }
  }

  /** Check again after the installer question. Changes to this copy share the worker's lock. */
  async manual(run: () => Promise<boolean>): Promise<boolean> {
    if (!this.enabled) return run();
    this.checkHold();
    const here = this.inspect();
    if (typeof here === "string") return run();
    return this.exclusive(here, async () => {
      this.checkHold();
      if (!this.current(here, false)) throw busy();
      return run();
    });
  }

  private current(before: Here, automatic: boolean): boolean {
    const after = this.inspect();
    if (typeof after === "string" || after.copy.id !== before.copy.id || after.notices !== before.notices || this.held()) return false;
    return !automatic || (this.mode() !== "off" && !this.ready(after.copy, true) && !environmentPause(this.env, this.owner.uid));
  }

  private async download(here: Here, version: string) {
    const file = join(this.root, "last-offer");
    const failure = () => replaceKitFile(join(this.root, here.copy.id + ".failure"), "signature");
    const numberFile = join(this.root, "number");
    if (!present(numberFile)) writeFileSync(numberFile, String(randomInt(100)), { mode: 0o600, flag: "wx" });
    const value = local(numberFile);
    if (!value || !/^(?:0|[1-9]\d?)$/.test(value)) return null;
    const number = Number(value);
    const accept = async (sums: Buffer, key: KeyObject, stop: AbortSignal) => {
      const bytes = await releaseFile(RELEASE_FILE, 1024, options, stop);
      const signature = await releaseFile(RELEASE_SIG, 64, options, stop);
      if (stop.aborted || !this.current(here, true)) return false;
      const r = readRelease(bytes, signature, sums, key, version, "");
      if (!r) { failure(); return false; }
      const policy = advanceOffer(r, JSON.parse(local(file) ?? "null"));
      if (!policy) return false;
      replaceKitFile(file, JSON.stringify(policy));
      const mode = this.mode();
      return mode !== "off" && offered(policy, mode, number);
    };
    const approval: { again?: () => Promise<boolean> } = {};
    const options: ProgramOptions = { version, withinMs: 120_000, request: this.o.request, key: this.o.key,
      accept: async (sums, key, stop) => {
        if (!await accept(sums, key, stop)) return false;
        approval.again = () => accept(sums, key, stop);
        this.o.step?.("accepted");
        return true;
      } };
    const program = await signedProgram(here.copy.target, options);
    if (program === "not_as_signed" && this.current(here, true)) failure();
    if (typeof program === "string" || !approval.again) return null;
    this.o.step?.("downloaded");
    return { version, bytes: program.bytes, notices: program.notices, again: approval.again };
  }

  private previous(copy: Copy) {
    const back = copy.back;
    if (!back) return null;
    const minimum = JSON.parse(local(join(this.root, "last-offer")) ?? "{}").minimum;
    if (minimum !== undefined && (!releaseNumber(minimum) || newerThan(minimum, back.version))) return null;
    const folder = join(this.root, back.folder);
    if (!lstatSync(folder).isDirectory() || !privateWay(folder, this.owner)) return null;
    const bytes = regular(join(folder, "before"), 400_000_000), notices = regular(join(folder, "notices"), 8_000_000);
    if (hash(bytes) !== back.hash || hash(notices) !== back.notices) return null;
    return { version: back.version, bytes, notices, again: async () => true };
  }

  /** An interrupted notices rename is recoverable while the old identity is still live. */
  private recover(here: Here, pending: string): void {
    const text = local(pending);
    if (!text) return;
    const { folder, notices }: Saved = JSON.parse(text);
    if (!isFolder(folder) || !isHash(notices)) throw new Error(PRIVATE);
    const old = join(this.root, folder, "notices");
    if (!privateWay(old, this.owner) || hash(regular(old, 8_000_000)) !== notices) throw new Error(PRIVATE);
    if (hash(regular(here.notices, 8_000_000)) !== notices) {
      const tmp = join(this.root, randomUUID());
      copyFileSync(old, tmp);
      renameSync(tmp, here.notices);
    }
    rmSync(pending);
  }

  /** The sole executable rename is the commit. Both identities have their own saved records before it. */
  async change(hint: unknown, back = false): Promise<boolean> {
    if (!this.enabled || !POSIX || environmentPause(this.env, this.owner.uid) || (!back && !this.status().active)) return false;
    const version = eligibleHint(hint, this.version);
    if (!back && !version) return false;
    const here = this.inspect();
    if (typeof here === "string" || this.held()) return false;
    try {
      return await this.exclusive(here, async () => {
        this.o.step?.("locked");
        if (!this.current(here, !back)) return false;
        const mode = this.mode();
        const pending = join(this.root, here.copy.id + ".pending");
        this.recover(here, pending);
        if (!back) {
          if (this.ready(here.copy)) return false;
          replaceKitFile(join(this.root, "checked"), JSON.stringify(this.stamp()));
        }
        const next = back ? this.previous(here.copy) : await this.download(here, version!);
        if (!next || !this.current(here, !back)) return false;
        const folder = join(this.root, "change-" + randomUUID());
        const program = join(folder, EXE), notices = join(folder, NOTICES);
        const kept = join(folder, "before"), oldText = join(folder, "notices");
        mkdirSync(folder, { mode: 0o700 });
        let committed = false, attributed = false;
        try {
          const digest = hash(next.bytes), noticeHash = hash(next.notices);
          writeFileSync(program, next.bytes, { mode: 0o700, flag: "wx" });
          writeFileSync(notices, next.notices, { mode: 0o644, flag: "wx" });
          this.o.step?.("staged");
          if (!privateWay(program, this.owner) || !privateWay(notices, this.owner) ||
              hash(regular(program, 400_000_000)) !== digest || !noticesBeside(program).includes(notices)) return false;
          if (!(this.o.start ?? startsVersion)(program, next.version)) return false;
          this.o.step?.("started");
          if (!await next.again() || !this.current(here, !back)) return false;
          if (hash(regular(program, 400_000_000)) !== digest || hash(regular(notices, 8_000_000)) !== noticeHash ||
              hash(regular(this.file, 400_000_000)) !== here.copy.hash) return false;
          preserve(this.file, kept, here.copy.hash);
          copyFileSync(here.notices, oldText);
          this.o.step?.("preserved");
          const saved: Saved = { version: this.version, hash: here.copy.hash, notices: hash(regular(oldText, 8_000_000)), folder: basename(folder) };
          const record: Copy = { ...here.copy, version: next.version, id: identity(program), hash: digest, back: saved };
          replaceKitFile(join(this.root, record.id + ".json"), JSON.stringify(record));
          replaceKitFile(pending, JSON.stringify(saved));
          this.o.step?.("recorded");
          if (!this.current(here, !back)) return false;
          if (back) this.setMode("off");
          renameSync(notices, here.notices);
          attributed = true;
          this.o.step?.("notices");
          if (!this.current(here, !back) || !privateWay(program, this.owner) || identity(program) !== record.id ||
              hash(regular(program, 400_000_000)) !== digest || (!back && mode !== this.mode()) || this.held()) return false;
          renameSync(program, this.file);
          committed = true;
          this.o.step?.("swapped");
          return true;
        } finally {
          if (!committed && attributed) this.recover(here, pending);
          else {
            try { rmSync(pending, { force: true }); } catch { /* The record applies to the old identity alone. */ }
          }
          if (!committed) {
            for (const f of [program, notices, oldText, kept]) rmSync(f, { force: true });
            rmdirSync(folder);
          }
        }
      });
    } catch { return false; }
  }
}

export const renewal = new Renewal();
