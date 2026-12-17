import { createHash } from "node:crypto";
import { accessSync, closeSync, constants, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, posix, resolve, win32 } from "node:path";
import { bool, only, parse, str, type Parsed } from "../core/args.ts";
import { agentHost, agentShell } from "../core/agent.ts";
import { CliError, describeUnexpected, EXIT, usage } from "../core/errors.ts";
import { homeFolder, pathArg } from "../core/files.ts";
import { humanLines, lineShell, nextLine, nextStep, personHint, selfBin, shellQuote, unsetLine, type Io, type Next, type Result } from "../core/output.ts";
import { colourOn, marks, paintLines, rows, type Marks } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import { NEVER } from "../agent/text.ts";
import type { Command } from "../commands.ts";

/**
 * `rightnow setup agent`: it installs what a coding agent reads in later
 * sessions, signs this machine in when it is not, and says so in a few short lines: a marked line, aligned rows, Next.
 *
 * - Only Claude Code today: the one --target names, or the agent it runs in by that agent's own variable (CLAUDECODE=1),
 *   or Claude Code found on the machine. An editor's terminal (VS Code, Cursor) names no agent: typed there, Claude Code
 *   on the machine is the target. Other agents it finds are only named in a row. A host is added as a target only after its own docs say
 *   where it loads skills. With no target it says nothing was installed and names the line with --target claude.
 * - Only the skill: SKILL.md in skills/rightnow under Claude Code's folder (CLAUDE_CONFIG_DIR when it is a full path,
 *   else ~/.claude), or under a project's .claude with --project. It is stamped with this CLI's version, written through
 *   a name beside it, flushed to disk and renamed into place. Only that one file is ever written or deleted (and the
 *   temp files of setups that were killed): anything the person keeps beside it stays. No MCP entry and no permission
 *   rule is written anywhere: the agent drives the CLI through its own shell, whose wait outlasts a tool call, and the
 *   hosted MCP server will be the one entry named rightnow.
 * - The skill carries the pasted prompt's Never lines word for word, from the same constant (agent/never.md), so this
 *   way into a session never says less than the prompt.
 * - A skill folder or file that is a link, or a file the person wrote, is left as it is: the person gets the path. So is
 *   our own skill they edited since it was written (its stamp's hash no longer matches what it holds) or one a newer
 *   rightnow wrote, unless --force. An empty, zero-filled or cut copy of ours is ours to write again.
 * - The home folder is read when it runs, never at load: an empty or relative USERPROFILE or HOME is refused with a code.
 * - The skill is reported first and always: a sign-in that cannot be read or does not finish is a line of its own.
 * - --dry-run changes nothing, --remove takes away only what it wrote, and running it twice changes nothing.
 * - It runs only from the person's own shell, never as a tool call, and writes no token anywhere. It adds, updates or
 *   removes the skill only with a terminal on stdin: a coding agent's shell tool and a pipe have none.
 */

export const TARGETS = ["claude"] as const;
export type Target = (typeof TARGETS)[number];

/** What happened to the skill, as a closed word. */
export const SKILL_STATES = ["added", "updated", "already", "removed", "absent", "kept_theirs", "kept_changed", "planned"] as const;
export type SkillState = (typeof SKILL_STATES)[number];

/** Everything setup touches on the machine, so a test runs it against a folder of its own. */
export interface SetupSystem {
  /**
   * This user's home folder, read when setup runs (setupHome): never at load, where an empty USERPROFILE would end every
   * command, --version too.
   */
  home: string;
  env: Record<string, string | undefined>;
  /** This CLI's own binary as a line names it (output.ts selfBin): its full path when the installer put it in place. */
  bin: string;
  which(cmd: string): string | null;
  exists(path: string): boolean;
  /**
   * What stands at path, a link followed (a ~/.claude or a project linked to another folder is a folder): a file, a
   * folder, or nothing (null). The skill's own folder and file are checked for a link first (isLink).
   */
  kind(path: string): "file" | "folder" | null;
  isLink(path: string): boolean;
  /** The file's text, or null when it is not there. Any other refusal (a folder in its place, no right to read) throws. */
  read(path: string): string | null;
  /** Whether this user may put a file at path by a rename: the file's own read-only mark on Windows, else its folder's. */
  writable(path: string): boolean;
  /** Writes the file through a name beside it, flushes it, then renames it into place: a reader never sees half of it. */
  placeFile(path: string, body: string): void;
  /** Deletes the one file, then its folder only when that folder is then empty. */
  removeFile(path: string): void;
  /** Deletes the temp files a setup left when it was killed between its write and its rename: their pid is gone. */
  sweep(dir: string): void;
  /** Whether stdin is a terminal: a person's own shell. A coding agent's shell tool and a pipe are not one. */
  stdinTty(): boolean;
  /** process.platform: on Windows, Git Bash's own window gives a native program a pipe on stdin, never a terminal. */
  platform: string;
  /** The folder this runs in: the project --project names when it names none. */
  cwd(): string;
}

/** A setup's temp file beside the skill, by the pid of the setup that wrote it. */
const TEMP = /^\.SKILL\.md\.(\d{1,10})\.tmp$/;

/** Whether a process holds this pid: one this user may not signal still runs. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/**
 * Renames tmp onto path, the way the skill goes into place. On Windows a rename that meets a file another program holds
 * open for a moment (a virus scan, an editor, a second setup) is refused with EPERM, EBUSY or EACCES: it is tried again
 * a few times, about 0.75 s in all. When the file meanwhile holds exactly body (a second setup put the same skill), it
 * is done. Any other error is not waited on.
 */
export function renameInto(tmp: string, path: string, body: string, o: { rename?: (from: string, to: string) => void; read?: (path: string) => string | null; sleep?: (ms: number) => void } = {}): void {
  const rename = o.rename ?? renameSync;
  const read = o.read ?? readOrNull;
  const sleep = o.sleep ?? ((ms: number) => Bun.sleepSync(ms));
  for (let i = 0; ; i++) {
    try {
      rename(tmp, path);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") throw e;
      if (read(path) === body) return;
      if (i >= 4) throw e;
      sleep(50 * 2 ** i);
    }
  }
}

/**
 * This user's home folder as setup writes under it: HOME as it is now (USERPROFILE on Windows), else the system's record
 * (core/files.ts homeFolder). One that is empty, cannot be read or is not a full path is refused with home_unread: a
 * relative one would put the skill under the folder the person stands in, such as a repository. The value is never
 * echoed.
 */
export function setupHome(env: Record<string, string | undefined>, platform: string, fallback: () => string = homedir): string {
  let h: string | null;
  try {
    h = homeFolder(env, platform, fallback);
  } catch {
    h = null;
  }
  if (!h || !(platform === "win32" ? win32 : posix).isAbsolute(h)) {
    const name = platform === "win32" ? "USERPROFILE" : "HOME";
    throw new CliError("home_unread", "This user's home folder could not be read, so nothing was changed.", "machine", `Set ${name} to the full path of your home folder, then run the same command again.`);
  }
  return h;
}

export const REAL_SETUP: SetupSystem = {
  get home() {
    return setupHome(process.env, process.platform);
  },
  env: process.env,
  bin: selfBin(),
  which: (cmd) => Bun.which(cmd),
  exists: (path) => existsSync(path),
  kind: (path) => {
    try {
      return statSync(path).isDirectory() ? "folder" : "file";
    } catch {
      return null;
    }
  },
  isLink: (path) => {
    try {
      return lstatSync(path).isSymbolicLink();
    } catch {
      return false;
    }
  },
  read: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch (e) {
      // Not there: null. A folder in its place, or a file this user cannot read, is never "not there".
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  },
  writable: (path) => {
    let at = path;
    while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
    try {
      // A rename replaces the file: on Windows a read-only file refuses it, elsewhere only its folder's write bit counts.
      const file = statSync(at).isFile();
      accessSync(file && process.platform !== "win32" ? dirname(at) : at, constants.W_OK);
      return true;
    } catch {
      return false;
    }
  },
  placeFile: (path, body) => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o755 });
    const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
    try {
      const fd = openSync(tmp, "w", 0o644);
      try {
        writeFileSync(fd, body);
        // On disk before the rename: an unclean reboot leaves the old skill or the new one, never a zero-filled file.
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameInto(tmp, path, body);
    } finally {
      rmSync(tmp, { force: true });
    }
  },
  removeFile: (path) => {
    rmSync(path, { force: true });
    try {
      if (readdirSync(dirname(path)).length === 0) rmdirSync(dirname(path));
    } catch {
      // A folder that holds anything else, or is gone already, is left as it is.
    }
  },
  sweep: (dir) => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const pid = Number(TEMP.exec(name)?.[1]);
      // This process's own name, and a live setup's, may be mid-write: only a dead pid's file goes.
      if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid || alive(pid)) continue;
      try {
        rmSync(join(dir, name), { force: true });
      } catch {
        // A leftover held for now (a virus scan reading it) stays for a later sweep, and never blocks the skill.
      }
    }
  },
  stdinTty: () => process.stdin.isTTY === true,
  platform: process.platform,
  cwd: () => process.cwd(),
};

/** The first line of the skill's body: whose file it is and which CLI wrote it. */
const MARK = "<!-- written by rightnow setup agent";

/** A version as a CLI stamps it: three short numbers and an optional short tag. Anything else is no version. */
const VERSION_SHAPE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-[0-9A-Za-z.]{1,24})?$/;

/**
 * The stamp line as a CLI wrote it: the version, then the hash of the skill without this line. A CLI before the hash
 * wrote the version alone. A stamp whose version is not a version's shape (control codes, a huge number) reads as no
 * stamp, so it is never printed.
 */
const STAMP = /^<!-- written by rightnow setup agent (\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.]{1,24})?)(?: sha256:([0-9a-f]{64}))? -->\r?$/;

/** Whether version a is newer than b, by major, minor and patch. A tag is not weighed. */
function newerThan(a: string, b: string): boolean {
  const x = VERSION_SHAPE.exec(a);
  const y = VERSION_SHAPE.exec(b);
  if (!x || !y) return false;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d !== 0) return d > 0;
  }
  return false;
}

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** A skill's text without its stamp line: what the stamp's hash is taken over. */
function unstamped(text: string): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.startsWith(MARK));
  return at === -1 ? text : [...lines.slice(0, at), ...lines.slice(at + 1)].join("\n");
}

/**
 * The skill Claude Code reads: when to use RightNow, the three moves, and the prompt's Never lines word for word. Its
 * stamp names the CLI version that writes it (version, this CLI's own unless a test names another) and the hash of the
 * rest, so a later run can tell a skill edited by hand from its own.
 *
 * bin is the binary that writes it (selfBin). The agent that reads the skill never saw the installer's output, so the
 * skill names that full path itself: by PATH, an older rightnow that comes first there would run instead. Run as npm's
 * `rightnow` command there is no path of its own to name, and the skill keeps the installer's sentence; so does a path
 * that a code span in the skill cannot hold (a backtick or a line break in it).
 */
export function skillBody(version: string = VERSION, bin: string = selfBin()): string {
  const byPath =
    bin !== "rightnow" && /^[^`\r\n]+$/.test(bin)
      ? `Call rightnow by its full path, \`${shellQuote(bin)}\`, for every command, even when rightnow is found on PATH: an older rightnow may come first there.`
      : "Call rightnow by the full path its installer printed, for every command, even when rightnow is found on PATH: an older rightnow may come first there.";
  const head = [
    "---",
    "name: rightnow",
    "description: Optimize a Hugging Face model with RightNow and serve the measured kit on the person's own GPUs. Use when the person asks to optimize a model they serve, make it faster or cheaper, or names RightNow.",
    "---",
    "",
  ];
  const rest = [
    "",
    "# RightNow",
    "",
    `Use the rightnow CLI with --json on every command. ${byPath}`,
    "",
    "1. Run `rightnow guide --json` and follow data.guide: find the model and the GPUs, ask the person ONE yes or no, then run rightnow optimize.",
    "2. After the run is asked, run `rightnow run RUN --wait --until done --json` as a background task. When ok is false, read error.code and its hint first: an exit code names an outcome only when data.outcome is set. Its exit code says what happened: 0 the kit is ready, 3 no gain confirmed, 1 the run failed, 9 the run ended before a result (it was not paid in time, or it was withdrawn, declined, stopped or cancelled), 6 the run waits on the person or on a payment, 7 run it again. On 6, show the person the human block's say sentence and link when there is one: they pay or press Start on that page themselves. With no human block (data.step.code kit_clearing), the payment is clearing and nothing is theirs to do. Either way, run the same wait again. On 7, wait error.data.retry_after_s seconds first when it is set, else sleep 60 first if it ended in under 60 seconds. Exit 4 means this machine is not signed in, and 5 that the run is not in this workspace: follow the error's hint. With no background task, wait at most 10 minutes in all: run `rightnow run RUN --wait --until done --timeout 300 --json` at most twice, then end your turn with the run page link.",
    "3. Tell the person the outcome in one line, and the run page link.",
    "",
    NEVER,
    "",
  ];
  return [...head, `${MARK} ${version} sha256:${sha256([...head, ...rest].join("\n"))} -->`, ...rest].join("\n");
}

/**
 * Claude Code's own folder: CLAUDE_CONFIG_DIR when it is a full path (Claude Code then reads its skills there), else
 * ~/.claude. A relative one names no folder Claude Code would read, so it is not followed.
 */
function claudeDir(sys: SetupSystem): string {
  const moved = sys.env.CLAUDE_CONFIG_DIR;
  return moved && (sys.platform === "win32" ? win32 : posix).isAbsolute(moved) ? moved : join(sys.home, ".claude");
}

/** Which agent hosts are on this machine, for the also found row: their command on PATH, or their folder. */
function hostsFound(sys: SetupSystem): string[] {
  const found: string[] = [];
  if (sys.which("claude") !== null || sys.exists(claudeDir(sys))) found.push("Claude Code");
  if (sys.which("cursor") !== null || sys.exists(join(sys.home, ".cursor"))) found.push("Cursor");
  if (sys.which("code") !== null) found.push("VS Code");
  if (sys.which("codex") !== null || sys.exists(join(sys.home, ".codex"))) found.push("Codex");
  return found;
}

const skillDir = (sys: SetupSystem): string => join(claudeDir(sys), "skills", "rightnow");

/**
 * The skill in Claude Code's own folder, as doctor and a finished login read it after an update: null when no file is
 * there, else from, the version on our stamp (null when the file is not ours, is a link, or its stamp does not read). It
 * reads that one file, changes nothing and never throws: a home folder that cannot be read reads as no file.
 */
export function skillInPlace(sys: SetupSystem = REAL_SETUP): { from: string | null } | null {
  try {
    const dir = skillDir(sys);
    const file = join(dir, "SKILL.md");
    if (sys.isLink(dir) || sys.isLink(file)) return { from: null };
    const have = sys.read(file);
    if (have === null) return null;
    const stamp = have.split("\n").map((l) => STAMP.exec(l)).find((m) => m !== null);
    return { from: stamp?.[1] ?? null };
  } catch {
    return null;
  }
}

/** Whether a skill stamped by version from is older than this CLI: setup agent then brings it to this version. */
export const skillOlder = (from: string, version: string = VERSION): boolean => newerThan(version, from);

/**
 * The target: --target, else the agent this runs in by its own variable, else Claude Code when it is on the machine,
 * else none. An editor's terminal names no agent. finds (--remove, --dry-run): a skill at Claude Code's path is found
 * there, wherever this runs.
 */
function targetOf(p: Parsed, sys: SetupSystem, finds: boolean): Target | null {
  const t = str(p, "target");
  if (t !== undefined) {
    if (!(TARGETS as readonly string[]).includes(t)) throw usage(`--target takes ${TARGETS.join(", ")} today.`, "Leave it out to set up the agent this runs in.");
    return t as Target;
  }
  const here = agentHost(sys.env);
  if (here === "Claude Code") return "claude";
  if (finds && (sys.isLink(skillDir(sys)) || sys.kind(join(skillDir(sys), "SKILL.md")) !== null)) return "claude";
  if (here !== null) return null;
  return hostsFound(sys).includes("Claude Code") ? "claude" : null;
}

export interface SkillReport {
  state: SkillState;
  path: string;
  /** The CLI version that wrote the file before, when it was ours. */
  from: string | null;
}

export interface PlaceOptions {
  /** The skill's folder: Claude Code's own (skillDir) unless --project names a project's. */
  dir?: string;
  /** The binary the skill names (skillBody): this CLI's own path, or rightnow alone for a project's shared copy. */
  bin?: string;
  /** --force: our own skill, edited by hand or written by a newer rightnow, is replaced (or removed) too. */
  force?: boolean;
}

type Blocked = "not_a_folder" | "not_a_file" | "not_writable";

/** What stands in the skill's way, in setup's own words with the path (ours, as every setup line prints it). */
function blocked(reason: Blocked, path: string): CliError {
  const message = reason === "not_a_folder" ? `${path} is a file, not a folder.` : reason === "not_a_file" ? `${path} is a folder, not a file.` : `This user cannot write to ${path}.`;
  const hint =
    reason === "not_writable"
      ? "Nothing was changed. Close a program that holds the file open, or give this user write access there, then run rightnow setup again."
      : `Nothing was changed. Move or delete that ${reason === "not_a_folder" ? "file" : "folder"}, then run rightnow setup again.`;
  return new CliError("skill_blocked", message, "machine", hint, { data: { reason } });
}

/**
 * A step on the skill's file, its refusals in setup's own words with the path. A full disk goes on as it is (main.ts
 * maps it to local_write, disk_full), and so does anything unexpected.
 */
function onDisk<T>(step: () => T, path: string): T {
  try {
    return step();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException | null)?.code;
    if (code === "EISDIR") throw blocked("not_a_file", path);
    if (code === "ENOTDIR" || code === "EEXIST") throw blocked("not_a_folder", dirname(path));
    if (code === "EACCES" || code === "EPERM" || code === "EBUSY" || code === "EROFS") throw blocked("not_writable", path);
    throw e;
  }
}

/** Puts the skill in place, or says what it would do, or takes it away: only ever its own file. */
export function placeSkill(sys: SetupSystem, mode: "add" | "plan" | "remove", o: PlaceOptions = {}): SkillReport {
  const dir = o.dir ?? skillDir(sys);
  const file = join(dir, "SKILL.md");
  // A link is never followed and never replaced: the move would turn it into a plain folder.
  if (sys.isLink(dir) || sys.isLink(file)) return { state: "kept_theirs", path: file, from: null };
  // A file where a folder goes, or a folder where the skill's file goes: no skill of ours is there to take away, and a
  // write, a dry run's too, is refused with that path before anything changes.
  const notFolder = [dir, dirname(dir), dirname(dirname(dir))].find((at) => sys.kind(at) === "file");
  if (notFolder !== undefined || sys.kind(file) === "folder") {
    if (mode === "remove") return { state: "absent", path: file, from: null };
    throw notFolder !== undefined ? blocked("not_a_folder", notFolder) : blocked("not_a_file", file);
  }
  if (mode !== "plan") onDisk(() => sys.sweep(dir), dir);
  // Line ends as git may leave them on Windows (a project's copy checked out with CRLF) are the same skill.
  const have = onDisk(() => sys.read(file), file)?.replace(/\r\n/g, "\n") ?? null;
  const want = skillBody(VERSION, o.bin ?? sys.bin);
  // An empty, zero-filled or cut copy of our skill (an unclean reboot, a write killed halfway) is ours to write again. A
  // cut copy is ours only once it reaches our mark: a start of a skill named rightnow without it is the person's.
  const damaged = have !== null && (/^[\0\s]*$/.test(have) || (have.length < want.length && want.startsWith(have) && have.includes(MARK)));
  const ours = have !== null && (damaged || have.includes(MARK));
  const stamp = ours && !damaged ? (have!.split("\n").map((l) => STAMP.exec(l)).find((m) => m !== null) ?? null) : null;
  const from = stamp?.[1] ?? null;
  // Our own skill, edited by hand since it was written: what it holds no longer matches its stamp's hash. A stamp with no
  // hash (an older CLI's) cannot tell, so that file is ours as before.
  const edited = stamp?.[2] !== undefined && sha256(unstamped(have!)) !== stamp[2];
  // A newer rightnow wrote it (one that comes first on PATH, or was updated since): this older one never moves it back.
  const newer = from !== null && newerThan(from, VERSION);
  if (have !== null && !ours) return { state: "kept_theirs", path: file, from: null };
  if (have === null && mode === "remove") return { state: "absent", path: file, from: null };
  // Edited by hand, or written by a newer rightnow: kept in every mode, removal too, unless --force says otherwise.
  if ((edited || newer) && !o.force) return { state: "kept_changed", path: file, from };
  if (mode === "remove") {
    onDisk(() => sys.removeFile(file), file);
    return { state: "removed", path: file, from };
  }
  if (have === want) return { state: "already", path: file, from };
  if (!sys.writable(file)) throw blocked("not_writable", file);
  if (mode === "plan") return { state: "planned", path: file, from };
  onDisk(() => sys.placeFile(file, want), file);
  return { state: have === null ? "added" : "updated", path: file, from };
}

/** The signed-in workspace as whoami reads it, or null when this machine is not signed in. */
interface Me {
  workspace: string;
  /** The workspace's slug, or null when RightNow does not say (whoami checks its shape). */
  slug: string | null;
  can_request: boolean;
  /** The sign-in is RIGHTNOW_TOKEN, which login refuses to replace: a move to another workspace starts by unsetting it. */
  fixed?: boolean;
}

/** A workspace's slug, the one shape login's --workspace takes: anything else is refused here as login refuses it. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

export interface SetupDeps {
  sys?: SetupSystem;
  /** Reads the sign-in with one real call (whoami). Null when this machine is not signed in. */
  me?: () => Promise<Me | null>;
  /**
   * Signs this machine in, in the person's own terminal: the browser Allow, or a code over SSH. stopped: the person
   * pressed Ctrl-C while it waited, and the code is still pending for the next login.
   */
  signIn?: (io: Io, workspace: string | null) => Promise<{ stopped?: boolean } | void>;
  /** The most a sign-in read may take (SIGN_IN_READ_MS): a test names a shorter one. */
  readCapMs?: number;
  /** When a person's terminal is told the read still waits (STILL_READING_MS): a test names a shorter one. */
  noteAfterMs?: number;
}

/** One short try at the sign-in read: the skill is in place, and its lines never wait a minute on RightNow. */
export const SIGN_IN_READ_MS = 10_000;
/** After this long without an answer, a person's terminal reads that the skill is in place and the sign-in still waits. */
export const STILL_READING_MS = 3_000;

async function realMe(): Promise<Me | null> {
  const { find } = await import("../commands.ts");
  try {
    const r = await find(["whoami"])!.cmd.run(parse([]), { out: () => {}, err: () => {}, json: true });
    const d = r.data as { workspace?: { name?: string; slug?: string | null }; can_request?: boolean };
    const fixed = process.env.RIGHTNOW_TOKEN !== undefined && process.env.RIGHTNOW_TOKEN !== "";
    return { workspace: d.workspace?.name ?? "", slug: typeof d.workspace?.slug === "string" ? d.workspace.slug : null, can_request: d.can_request === true, fixed };
  } catch (e) {
    // Not signed in: setup signs in. A keychain sign-in this session cannot read is never signed over (keychain_unread).
    if (e instanceof CliError && e.exit === "auth" && e.code !== "keychain_unread") return null;
    throw e;
  }
}

/**
 * The sign-in read with one bound: past capMs it ends as a read that did not finish (network), whatever the call still
 * waits on. RightNow may have answered by then (a 429 the call waits out), so it never says RightNow was silent. note,
 * when there is one, runs once after noteMs without an answer.
 */
async function shortRead<T>(read: () => Promise<T>, capMs: number, noteMs: number, note: (() => void) | null): Promise<T> {
  let cap: ReturnType<typeof setTimeout> | undefined;
  let later: ReturnType<typeof setTimeout> | undefined;
  try {
    if (note !== null) later = setTimeout(note, noteMs);
    return await Promise.race([
      read(),
      new Promise<never>((_, no) => {
        cap = setTimeout(() => no(new CliError("network", `The read did not finish within ${Math.max(1, Math.round(capMs / 1000))} s.`, "network", "Run the same command again in a minute.", { data: { cause: "timeout" } })), capMs);
      }),
    ]);
  } finally {
    clearTimeout(cap);
    clearTimeout(later);
  }
}

/**
 * A login that did not finish, as login itself shows it to a person (emit, core/output.ts): its text, its human block
 * and its tail. With no wait (stdin is not a terminal) that is the only place the page and the code show, or the page
 * already open. A finished sign-in shows nothing here: setup's own rows say where this machine is signed in.
 */
export function signInLines(r: Result): string[] {
  if ((r.data as { state?: unknown } | null)?.state === "signed_in") return [];
  return [...(r.text ? [r.text] : []), ...(r.human ? humanLines(r.human) : []), ...(r.tail ?? [])];
}

/** Where a Ctrl-C comes from while the sign-in waits, and how the CLI ends at once: the process, or a test's stand-in. */
export interface Presses {
  on(signal: "SIGINT", press: () => void): unknown;
  off(signal: "SIGINT", press: () => void): unknown;
  exit(code: number): void;
}

const PROCESS_PRESSES: Presses = {
  on: (signal, press) => process.on(signal, press),
  off: (signal, press) => process.off(signal, press),
  exit: (code) => process.exit(code),
};

/**
 * Signs this machine in from setup, in the person's own terminal, with login's own wait. Ctrl-C while it waits works as
 * it does for run --wait: the first press ends the wait (the code stays pending for the next login) and setup still
 * prints its lines, the skill's first; a second press ends the CLI at once with 130.
 */
export async function signInHere(io: Io, workspace: string | null, sig: Presses = PROCESS_PRESSES): Promise<{ stopped: boolean }> {
  const { find } = await import("../commands.ts");
  const login = find(["login"])!.cmd;
  const stop = new AbortController();
  const press = (): void => {
    if (stop.signal.aborted) sig.exit(EXIT.stopped);
    else stop.abort();
  };
  sig.on("SIGINT", press);
  try {
    const signal = io.signal ? AbortSignal.any([io.signal, stop.signal]) : stop.signal;
    const r = await login.run(parse(["--request", ...(workspace !== null ? ["--workspace", workspace] : [])], new Set(login.booleans ?? [])), { ...io, signal });
    // On stderr, as login's own wait lines: stdout stays setup's lines.
    const lines = signInLines(r);
    if (lines.length) io.err(paintLines(lines.join("\n"), colourOn(io.tty?.err === true)));
    return { stopped: stop.signal.aborted };
  } finally {
    sig.off("SIGINT", press);
  }
}

/**
 * The person's lines ("✓ Installed RightNow skill to <dir>"): one marked line for the skill, with its
 * path, then aligned rows, then a line of its own for the sign-in and one for the next command. paintLines colours a
 * whole line by its mark, so each fact gets the line its colour means: done green, the person's step yellow, Next dim.
 */
const SKILL_LINE: Readonly<Record<Exclude<SkillState, "kept_theirs" | "kept_changed" | "planned">, (path: string) => string>> = {
  added: (path) => `Installed RightNow skill to ${path}`,
  updated: (path) => `Updated RightNow skill in ${path}`,
  already: (path) => `RightNow skill already in ${path}`,
  removed: (path) => `Removed RightNow skill from ${path}`,
  absent: (path) => `No RightNow skill at ${path}`,
};
const KEPT_LINE = "A skill named rightnow is already there and was left as it is";
const EDITED_LINE = "The RightNow skill was edited here and was left as it is";
const DRY_RUN_LINE = "Dry run: nothing was changed";

type Row = readonly [string, string | null];

/**
 * The skill's marked lines, and its rows when those lines do not carry the path (a dry run, a skill kept as it is). Our
 * own skill kept as it is names the line that replaces it (force). Row keys stay within 11 letters, so the also found
 * row with every other agent found still fits 80 columns.
 */
function skillLines(skill: SkillReport, plan: boolean, m: Marks, force: Next): { head: string[]; rows: Row[] } {
  const forceKey = force.argv.includes("--remove") ? "to remove" : "to replace";
  const dry = plan ? [`${m.going} ${DRY_RUN_LINE}`] : [];
  if (skill.state === "kept_theirs") return { head: [...dry, `${m.wait} ${KEPT_LINE}`], rows: [["path", skill.path]] };
  if (skill.state === "kept_changed") {
    // The version comes from a stamp of a version's shape only (STAMP), so it is safe to print.
    const newer = skill.from !== null && newerThan(skill.from, VERSION);
    const line = newer ? `A newer rightnow (${skill.from}) wrote this skill and it was left as it is` : EDITED_LINE;
    return { head: [...dry, `${m.wait} ${line}`], rows: [["path", skill.path], [forceKey, nextLine(force)]] };
  }
  if (plan || skill.state === "planned") {
    return { head: [`${m.going} ${DRY_RUN_LINE}`], rows: [[skill.state === "already" ? "already in" : skill.from !== null ? "would write" : "would add", skill.path]] };
  }
  return { head: [`${skill.state === "absent" ? m.going : m.done} ${SKILL_LINE[skill.state](skill.path)}`], rows: [] };
}

/** The call's own sentence that nothing happened, at the start of its hint. */
const NOTHING_HAPPENED = /^Nothing (?:was done|was sent|was changed)\.\s*/;

/**
 * A failed sign-in read or sign-in, as its hint shows under the skill's line. The call's own "Nothing was done." is
 * dropped there: setup did put the skill in place, so that sentence would read as if it had not. The step after it
 * stays, and so does every other field personHint reads.
 */
function besideSkill(e: CliError): CliError {
  const person = (e as { person?: unknown }).person;
  const hint = e.hint?.replace(NOTHING_HAPPENED, "");
  const own = typeof person === "string" ? person.replace(NOTHING_HAPPENED, "") : person;
  if (hint === e.hint && own === person) return e;
  const shown = new CliError(e.code, e.message, e.exit, hint || undefined, { next: e.next, data: e.data, human: e.human });
  return typeof own === "string" && own !== "" ? Object.assign(shown, { person: own }) : shown;
}

/**
 * --project [DIR]: the project's own folder (DIR, or the folder this runs in), where Claude Code reads a project's
 * skills under .claude. null without it. A folder that is not there is refused, and the path typed is never echoed.
 */
function projectOf(p: Parsed, sys: SetupSystem): string | null {
  const v = p.flags.get("project");
  if (v === undefined) return null;
  const at = resolve(sys.cwd(), v === true ? "." : pathArg(v));
  if (sys.kind(at) !== "folder") throw new CliError("not_found", "That project folder does not exist.", "not_found", "Give --project the project's folder, or run rightnow setup --project inside it.");
  return at;
}

export async function setupAgent(p: Parsed, io: Io, deps: SetupDeps = {}): Promise<Result> {
  only(p, ["target", "dry-run", "remove", "workspace", "force", "project"]);
  // What a coding agent reads changes only by the person's own hand: never from a tool call.
  if (io.entry !== "shell") {
    throw new CliError("usage", "setup agent changes what your coding agent reads, so it runs only in your own shell.", "usage", "Ask the person to run rightnow setup agent in their terminal.");
  }
  const sys = deps.sys ?? REAL_SETUP;
  const plan = bool(p, "dry-run");
  const remove = bool(p, "remove");
  const force = bool(p, "force");
  if (plan && remove) throw usage("--dry-run and --remove go one at a time.");
  const workspace = str(p, "workspace") ?? null;
  // Before anything changes: a name or a capitalized slug would only reach a login that refuses it.
  if (workspace !== null && !SLUG.test(workspace)) throw usage("--workspace takes the workspace's slug, as the console's prompt gives it.");
  const project = projectOf(p, sys);
  const target = project !== null ? (targetOf(p, sys, true) ?? "claude") : targetOf(p, sys, plan || remove);
  const others = hostsFound(sys).filter((h) => h !== "Claude Code");
  const m = marks();

  if (target === null) {
    // Nothing installed, on a plain line, then the person's own step on a line of its own (yellow), then the line that
    // sets up Claude Code anyway (Claude Code installed later, or its folder not made yet).
    const here = agentHost(sys.env);
    const lines = [
      `${m.going} Nothing was installed: ${here !== null ? `${here} reads its skills elsewhere` : "no Claude Code on this machine"}`,
      `${m.wait} Paste the prompt from rightnow guide into ${here ?? "your coding agent"} instead`,
      `Next: ${nextLine(nextStep(["setup", "agent"], null, { target: "claude" }))}`,
    ];
    return { command: "setup agent", data: { target: null, skill: null, signed_in: null, found: hostsFound(sys) }, text: lines.join("\n") };
  }

  // What the person's coding agent reads in every later session changes only at their own terminal: a coding agent's
  // shell tool and a pipe give this process no terminal on stdin, and a coding agent's shell that has one (a pty
  // wrapper, a tmux it started) still carries that agent's variables. A dry run changes nothing, so it answers anywhere.
  if (!plan && (!sys.stdinTty() || agentShell(sys.env))) {
    const e = new CliError("setup_needs_terminal", "setup agent changes what your coding agent reads, so it runs only in your own terminal.", "refused", "Nothing was changed. Ask the person to run rightnow setup in their own terminal. --dry-run shows what it would change.");
    // A person in Git Bash's own window on Windows is in their own terminal, yet this CLI gets a pipe there: they are
    // told where it runs instead. A coding agent's shell keeps the code's own sentence.
    if (sys.platform === "win32" && !agentShell(sys.env)) {
      throw Object.assign(e, { person: "Nothing was changed. Git Bash's own window gives rightnow no terminal: run rightnow setup in PowerShell or Windows Terminal." });
    }
    throw e;
  }
  // A project's copy is shared with teammates, so it names no path of this machine.
  const place: PlaceOptions = project !== null ? { dir: join(project, ".claude", "skills", "rightnow"), bin: "rightnow", force } : { force };
  const skill = placeSkill(sys, remove ? "remove" : plan ? "plan" : "add", place);
  // The line that replaces our own skill kept as it is: the same flags, with --force.
  const projectFlag = p.flags.get("project");
  const forceNext = nextStep(["setup", "agent"], null, {
    target: str(p, "target"),
    ...(projectFlag !== undefined ? { project: projectFlag } : {}),
    workspace: workspace ?? undefined,
    ...(remove ? { remove: true } : {}),
    force: true,
  });
  if (remove) {
    const { head, rows: skillRows } = skillLines(skill, false, m, forceNext);
    return { command: "setup agent", data: { target, skill }, text: [...head, ...rows(skillRows)].join("\n") };
  }

  // The sign-in: read with one short try, and when there is none, signed in here (the browser Allow) in a terminal. The
  // skill is in place already, so a read or a sign-in that fails is reported beside it, never in its place.
  const placed = skill.state === "added" || skill.state === "updated" || skill.state === "already";
  const still = `${m.going} ${placed && !plan ? "Skill in place. " : ""}Still reading this machine's sign-in from RightNow...`;
  const note = !io.json && io.tty?.err === true ? () => io.err(still) : null;
  const read = () => shortRead(deps.me ?? realMe, deps.readCapMs ?? SIGN_IN_READ_MS, deps.noteAfterMs ?? STILL_READING_MS, note);
  const cliOf = (e: unknown): CliError => (e instanceof CliError ? e : describeUnexpected(e));
  let who: Me | null = null;
  /** A sign-in read (read) or a sign-in (not read) that failed. */
  let failed: { e: CliError; read: boolean } | null = null;
  let stopped = false;
  try {
    who = await read();
  } catch (e) {
    failed = { e: cliOf(e), read: true };
  }
  if (failed === null && who === null && !plan && !io.json && io.tty?.out === true) {
    try {
      stopped = (await (deps.signIn ?? signInHere)(io, workspace))?.stopped === true;
    } catch (e) {
      failed = { e: cliOf(e), read: false };
    }
    if (failed === null && !stopped) {
      try {
        who = await read();
      } catch (e) {
        failed = { e: cliOf(e), read: true };
      }
    }
  }

  const { head, rows: skillRows } = skillLines(skill, plan, m, forceNext);
  // The version a real run moves our own older skill from, in a dry run too. Our own skill at this same version, edited
  // by hand, has no move to show.
  const moved = skill.from !== null && skill.from !== VERSION && (skill.state === "updated" || skill.state === "planned") ? `${skill.from} to ${VERSION}` : null;
  // --workspace reaches only a sign-in setup starts. Signed in to another workspace already: that fact, and the login
  // that moves this machine to the one named, in place of the order's next step. A sign-in with no slug read adds nothing.
  // Signed in by RIGHTNOW_TOKEN, login refuses while it is set: the step is unsetting it first, and no next for an agent.
  const other = workspace !== null && who !== null && who.slug !== null && who.slug !== workspace;
  const fixed = who?.fixed === true;
  // The person's line and the agent's next are one step, so --workspace is never dropped from either.
  const moveNext = nextStep(["login"], null, { new: true, request: true, workspace: workspace ?? "" });
  const loginNext = nextStep(["login"], null, { request: true, workspace: workspace ?? undefined });
  const signLines =
    failed !== null
      ? [`${m.wait} ${failed.read ? "Sign-in not read" : "Not signed in"}: ${failed.e.message.replace(/`/g, "")}`, ...personHint(besideSkill(failed.e), "setup agent").split("\n").map((l) => `  ${l}`)]
      : who === null
        ? [`${m.wait} Not signed in${stopped ? ": the sign-in was stopped" : ""}`]
        : other
          ? [`${m.wait} Signed in to ${who.workspace || "?"}, not ${workspace}`]
          : [];
  const lines = [
    ...head,
    // A sign-in whose workspace has no name still shows, as whoami shows it: "?".
    ...rows([...skillRows, ["version", moved], ["workspace", who === null ? null : who.workspace || "?"], ["also found", others.length ? `${others.join(", ")} (rightnow guide prints their prompt)` : null]]),
    ...signLines,
    // A failed read or sign-in names its own step in its hint lines above.
    ...(failed !== null
      ? []
      : other
        ? [fixed ? `Next: ${unsetLine("RIGHTNOW_TOKEN", lineShell(sys.platform, sys.env))}, then ${nextLine(moveNext)}` : `Next: ${nextLine(moveNext)}`]
        : placed && who !== null
          ? ["Next: rightnow check <org/name> --gpu <kind> --count <n>"]
          : who === null && !plan
            ? [`Next: ${nextLine(loginNext)}`]
            : []),
  ];
  // The same step for an agent under --json: signIn() starts a sign-in only in a person's terminal.
  const next = failed !== null ? (failed.e.next ?? []) : other ? (fixed ? [] : [moveNext]) : who === null && !plan ? [loginNext] : [];
  return {
    command: "setup agent",
    data: {
      target,
      skill,
      // null: the sign-in could not be read, or the sign-in setup started did not finish (sign_in_error says why).
      signed_in: failed !== null ? null : who !== null,
      workspace: who?.workspace ?? null,
      other_workspace: other,
      can_request: who?.can_request ?? false,
      found: hostsFound(sys),
      dry_run: plan,
      sign_in_error: failed?.e.code ?? null,
    },
    text: lines.join("\n"),
    ...(next.length ? { next } : {}),
    // The skill is reported either way. The exit says the sign-in did not finish: its own code, or 130 for Ctrl-C.
    ...(failed !== null ? { exit: failed.e.exit } : stopped ? { exit: "stopped" as const } : {}),
  };
}

export const SETUP_AGENT_COMMAND: Command = {
  words: ["setup", "agent"],
  summary: "Set up the coding agent this runs in: it puts the RightNow skill where Claude Code reads it (CLAUDE_CONFIG_DIR when it is set), stamped with this CLI's version, signs this machine in when it is not, and says what it did in a few lines, the skill first. It writes no MCP entry and no token, keeps a skill the person wrote or edited and one a newer rightnow wrote (--force replaces our own), and running it again changes nothing. Your own terminal only: never a tool call, a coding agent's shell or a pipe (--dry-run answers anywhere).",
  params: [
    { name: "target", type: "string", enum: [...TARGETS], description: "The agent to set up: claude (Claude Code). Default: the one this runs in, else Claude Code when it is on this machine." },
    { name: "workspace", type: "string", description: "The workspace the sign-in must be in, by its slug, when it signs in." },
    { name: "project", type: "string", description: "Put the skill in a project's .claude folder instead, for everyone who works in it: the folder named, or the one this runs in when none is named. Its copy names no path of this machine." },
    { name: "dry-run", type: "boolean", description: "Say what it would change, and change nothing." },
    { name: "remove", type: "boolean", description: "Take away the skill it wrote, and nothing else." },
    { name: "force", type: "boolean", description: "Replace or remove our own skill even when it was edited by hand or a newer rightnow wrote it. A file the person wrote, or a link, is never touched." },
  ],
  booleans: ["dry-run", "remove", "force"],
  readOnly: false,
  changesMachine: true,
  shellOnly: true,
  run: (p, io) => setupAgent(p, io),
};
