import { createHash } from "node:crypto";
import { accessSync, closeSync, constants, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, posix, resolve, win32 } from "node:path";
import { bool, only, parse, str, type Parsed } from "../core/args.ts";
import { agentHost, agentShell, jsonByItself } from "../core/agent.ts";
import { CliError, describeUnexpected, EXIT, isWorkspaceMismatch, usage } from "../core/errors.ts";
import { homeFolder, pathArg } from "../core/files.ts";
import { checkedWorkspaceId, SLUG } from "../core/read-workspace.ts";
import { CLAUDE_PLAN_PREVIEW, commandLine, humanLines, humanWaitLine, isStarter, lineShell, isNpmProgram, mcpEntry, named, nextLine, nextStep, personHint, selfBin, shellQuote, type Io, type Next, type Result } from "../core/output.ts";
import { heldToNpm } from "../core/npm-program.ts";
import { colourOn, marks, paintLines, rows, type Marks } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import { ACCESS_RECOVERY, CHECK_ACCESS, CHECK_CONSENT, CLI_PATH, forReader, KIT_CONSENT, LOCAL_GUIDE, MEASURE_CONSENT, NEVER, NEXT_LINES, READ_CONSENT, READ_SCOPE, RUN_CONSENT, RUN_STATUS, SERVICE_CONSENT, START_REVIEW, START_STEPS } from "../agent/text.ts";
import type { Command } from "../commands.ts";
import { typedSlug } from "../core/workspace-words.ts";

/**
 * `rightnow setup agent --target NAME`: one agent alone. Without a target it is every agent on this computer (all.ts).
 * It installs what a coding agent reads in later
 * sessions, signs this machine in when it is not, and says so in a few short lines: a marked line, aligned rows, Next.
 *
 * - An explicit Codex target only previews a local MCP entry. Only Claude Code installs a skill:
 *   the one --target names, or the agent it runs in by that agent's own variable (CLAUDECODE=1),
 *   or Claude Code found on the machine. An editor's terminal (VS Code, Cursor) names no agent: typed there, Claude Code
 *   on the machine is the target. Other agents it finds are only named in a row. A host is added as a target only after its own docs say
 *   where it loads skills. With no install target it offers the guide and, for Codex, the preview.
 * - Only the skill: SKILL.md in skills/rightnow under Claude Code's folder (CLAUDE_CONFIG_DIR when it is a full path,
 *   else ~/.claude), or under a project's .claude with --project. It is stamped with this CLI's version, written through
 *   a name beside it, flushed to disk and renamed into place. Only that one file is ever written or deleted (and the
 *   temp files of setups that were killed): anything the person keeps beside it stays. No permission rule is written
 *   anywhere, and Claude Code gets no MCP entry: it drives the CLI through its own shell, whose wait outlasts a tool call.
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
const SETUP_TARGETS = [...TARGETS, "codex"] as const;
export const SETUP_TARGET_HINT = "Correct only the value of --target. Another agent needs no setup: rightnow guide prints the steps it follows in a shell, and rightnow mcp --config prints an entry for any MCP host.";
export const CLAUDE_PLAN_HINT = "Preview Claude Code planning settings locally. No sign-in or settings change. Keep the CLI path private.\n" + CLAUDE_PLAN_PREVIEW;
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
  /** The program itself, whatever a line names. */
  program?: string;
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
export function alive(pid: number): boolean {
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
  program: process.execPath,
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
export function newerThan(a: string, b: string): boolean {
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
export const displayablePath = (bin: string): boolean => !/[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(bin);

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
 * Name the selected CLI so an older one on PATH cannot take its place. An npm launcher or a shared
 * project skill has no local binary to name. Use the guide's selection rule there and for any path
 * that a code span cannot hold.
 */
export function skillBody(version: string = VERSION, bin: string = selfBin()): string {
  let byPath = CLI_PATH;
  if (bin && !isStarter(bin) && !bin.includes("`") && displayablePath(bin)) {
    // An installed skill can be read from a different shell than the one that wrote it.
    const windows = win32.isAbsolute(bin) && !posix.isAbsolute(bin);
    const bash = windows ? commandLine([bin], "git-bash") : shellQuote(bin);
    const powershell = windows ? commandLine([bin], "windows") : bash;
    const use = powershell === bash ? `\`${bash}\`` : `\`${bash}\` in Bash or \`${powershell}\` in PowerShell`;
    byPath = `Call rightnow by its full path, ${use}, for every command, even when rightnow is found on PATH: an older rightnow may come first there. ${NEXT_LINES}`;
  }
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
    `Use the rightnow CLI with --json on every command. ${byPath} For a sign-in request alone, skip the optimization questions. Check \`rightnow whoami --json\` and use the sign-in rule below.`,
    "",
    "1. " + LOCAL_GUIDE + "\n\nFor a separate check, measurement or older reviewed command only. " + READ_CONSENT + " For what needs a sign-in, run `rightnow whoami --json` first. Check the workspace and reuse a matching sign-in silently. " + CHECK_ACCESS + " Ask for extra access only for a direct submission the person approved, never for browser review. " + MEASURE_CONSENT + " " + CHECK_CONSENT + " " + RUN_CONSENT + " " + forReader(START_STEPS + " " + START_REVIEW, false),
    "2. " + READ_SCOPE + " Once the run ID and workspace are confirmed, run `rightnow run RUN --workspace-id WORKSPACE_ID --wait --until done --news-exit 0 --json` as a background task. When ok is false, read error.code and its hint first: an exit code names an outcome only when data.outcome is set. Match data.outcome to this wait, gpu_started or first_faster (0 too: the run goes on, so say data.say word for word and run next), 0 kit_ready or verified, 3 no_gain, 1 failed, 9 ended or still (report the result without a kit for data.kit_not_taken and show the run page for still, then stop), 6 payment (show the human block once per step. Only the person presses Start or pays. For payment_pending or kit_clearing, wait without requesting a second payment), 130 stopped means the wait stopped. The run can continue, 7 timeout or network trouble. Resume only the same confirmed run. Wait error.data.retry_after_s seconds first when it is set, else sleep 60 first if it ended in under 60 seconds. " + ACCESS_RECOVERY + " With no background task, wait at most 10 minutes in all: run `rightnow run RUN --workspace-id WORKSPACE_ID --wait --until done --timeout 240 --news-exit 0 --json` at most twice, then end your turn with the run page link.",
    RUN_STATUS,
    "3. Tell the person the outcome in one line, and the run page link. Only when the kit is ready, follow the guide from step 7. " + KIT_CONSENT + " " + SERVICE_CONSENT,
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
export function hostsFound(sys: SetupSystem): string[] {
  const found: string[] = [];
  if (sys.which("claude") !== null || sys.exists(claudeDir(sys))) found.push("Claude Code");
  if (sys.which("cursor") !== null || sys.exists(join(sys.home, ".cursor"))) found.push("Cursor");
  if (sys.which("code") !== null) found.push("VS Code");
  if (sys.which("codex") !== null || sys.exists(join(sys.home, ".codex"))) found.push("Codex");
  return found;
}

export const skillDir = (sys: SetupSystem): string => join(claudeDir(sys), "skills", "rightnow");

export type InstalledSkill = { from: string | null; differentSetup?: true };
export const SKILL_DIFF = "Instructions differ. Check which CLI to use.";

/**
 * The skill in Claude Code's own folder, as doctor and a finished login read it after an update: null when no file is
 * there, else from, the version on our stamp (null when the file is not ours, is a link, or its stamp does not read). It
 * reads that one file, changes nothing and never throws: a home folder that cannot be read reads as no file.
 */
export function skillInPlace(sys: SetupSystem = REAL_SETUP): InstalledSkill | null {
  try {
    const dir = skillDir(sys);
    const file = join(dir, "SKILL.md");
    if (sys.isLink(dir) || sys.isLink(file)) return { from: null };
    const have = sys.read(file)?.replace(/\r\n/g, "\n") ?? null;
    if (have === null) return null;
    const stamp = have.split("\n").map((l) => STAMP.exec(l)).find((m) => m !== null);
    // Two installations can have the same version but name different executables. Compare intact instructions
    // only. Never interpret the old path, open it or assume that a previous installation has gone away.
    if (stamp?.[1] === VERSION && stamp[2] && sha256(unstamped(have)) === stamp[2] && have !== skillBody(VERSION, sys.bin)) {
      return { from: VERSION, differentSetup: true };
    }
    return { from: stamp?.[1] ?? null };
  } catch {
    return null;
  }
}

/** Whether a skill stamped by version from is older than this CLI: setup agent then brings it to this version. */
export const skillOlder = (from: string, version: string = VERSION): boolean => newerThan(version, from);
export const skillNewer = (from: string): boolean => newerThan(from, VERSION);

/**
 * The target: --target, else the agent this runs in by its own variable, else Claude Code when it is on the machine,
 * else none. An editor's terminal names no agent. finds (--remove, --dry-run): a skill at Claude Code's path is found
 * there, wherever this runs.
 */
function targetOf(p: Parsed, sys: SetupSystem, finds: boolean): Target | null {
  const t = str(p, "target");
  if (t !== undefined) {
    if (!(TARGETS as readonly string[]).includes(t)) throw usage(`--target takes ${SETUP_TARGETS.join(", ")} today.`, SETUP_TARGET_HINT);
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
      ? "Nothing was changed. Check write access or close the program using that file. Repeat the original command with all its options from the same folder."
      : "Nothing was changed. Resolve the file and folder conflict. Repeat the original command with all its options from the same folder.";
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
  const newer = from !== null && skillNewer(from);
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
  /** The API identity from whoami, distinct from the browser workspace. */
  id?: string;
  /** The workspace's slug, or null when RightNow does not say (whoami checks its shape). */
  slug: string | null;
  can_request: boolean;
  /** A deployment identity cannot check a model or request a run. */
  kitOnly?: boolean;
  /** The sign-in is RIGHTNOW_TOKEN, which login refuses to replace: a move to another workspace starts by unsetting it. */
  fixed?: boolean;
}

export interface SetupDeps {
  sys?: SetupSystem;
  /** Reads the sign-in with one real call (whoami). Null when this machine is not signed in. */
  me?: () => Promise<Me | null>;
  /**
   * Signs this machine in, in the person's own terminal: the browser Allow, or a code over SSH. stopped: the person
   * pressed Ctrl-C while it waited, and the code is still pending for the next login.
   */
  signIn?: (io: Io, workspace: string | null) => Promise<{ stopped?: boolean; pending?: Next } | void>;
  /** The most a sign-in read may take (SIGN_IN_READ_MS): a test names a shorter one. */
  readCapMs?: number;
  /** Asks npm's starter about the program that an entry names (core/npm-program.ts). */
  held?: typeof heldToNpm;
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
    const d = r.data as { workspace?: { id?: string | null; name?: string; slug?: string | null }; can_request?: boolean; kit_key?: unknown };
    const fixed = process.env.RIGHTNOW_TOKEN !== undefined && process.env.RIGHTNOW_TOKEN !== "";
    const kitOnly = d.kit_key != null;
    return {
      workspace: d.workspace?.name ?? "", id: checkedWorkspaceId(d.workspace?.id), slug: typeof d.workspace?.slug === "string" ? d.workspace.slug : null,
      can_request: !kitOnly && d.can_request === true, fixed, kitOnly,
    };
  } catch (e) {
    // A failed identity read can mean the wrong workspace or a fixed credential.
    // Only an explicit sign-in handoff from whoami permits setup to start login.
    if (e instanceof CliError && e.exit === "auth" && e.code === "signed_out" && e.human?.action === "sign_in") return null;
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
export async function signInHere(io: Io, workspace: string | null, sig: Presses = PROCESS_PRESSES): Promise<{ stopped: boolean; pending?: Next }> {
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
    // Installing a skill is not a request for a run. A new login uses ordinary
    // access. Do not downgrade or widen a sign-in that already exists.
    const r = await login.run(parse(workspace !== null ? ["--workspace", workspace] : [], new Set(login.booleans ?? [])), { ...io, signal });
    // On stderr, as login's own wait lines: stdout stays setup's lines.
    const lines = signInLines(r);
    if (lines.length) io.err(paintLines(lines.join("\n"), colourOn(io.tty?.err === true)));
    const pending = (r.data as { state?: unknown } | null)?.state === "pending" ? r.next?.[0] : undefined;
    return { stopped: stop.signal.aborted, ...(pending && { pending }) };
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
    const newer = skill.from !== null && skillNewer(skill.from);
    const line = newer ? `A newer rightnow (${skill.from}) wrote this skill and it was left as it is` : EDITED_LINE;
    const check = newer && !force.argv.includes("--remove")
      ? [`  This CLI is ${VERSION}. Run the newer CLI by its full path with --version.`] : [];
    return { head: [...dry, `${m.wait} ${line}`, ...check], rows: [["path", skill.path], [forceKey, nextLine(force)]] };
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
  if (sys.kind(at) !== "folder") {
    const keep = bool(p, "remove") ? " Keep --remove." : bool(p, "dry-run") ? " Keep --dry-run." : "";
    throw new CliError("not_found", "That project folder does not exist.", "not_found", `Correct the folder named by --project and keep the original options.${keep}`);
  }
  return at;
}

export function signInGuidance(error: CliError, plan: boolean): string[] {
  // A whoami error can carry its own login or workspace replacement instructions.
  // Keep the cause and exit code, but do not turn a preview into an access change.
  if (plan && error.exit === "auth" && error.code !== "keychain_unread") {
    return ["  Preview only. Confirm the original workspace before changing access."];
  }
  return personHint(besideSkill(error), "setup agent").split("\n").map(line => "  " + line);
}

function resumeLines(bin: string, shell: ReturnType<typeof lineShell>, human: boolean): string[] {
  return [
    "Resume with the original run ID, workspace ID and slug.",
    "  " + commandLine([bin, "run", "--help", ...(human ? ["--human"] : [])], shell),
    "Confirm the workspace with RightNow. The ID in a browser link can differ.",
    "  " + commandLine([bin, "whoami", "--json"], shell),
  ];
}

/** A reviewable Codex fragment. Do not discover the host, read settings, sign in or invoke a tool here. */
export const entryBin = (sys: SetupSystem): string => sys.platform === "win32" && sys.program !== undefined && isNpmProgram(sys.program) ? sys.program : sys.bin;
function codexPreview(sys: SetupSystem, planning: boolean): Result {
  const mode = planning ? "plan-only" : "version-only";
  const tools = planning ? ["rightnow_version", "rightnow_check_preview"] : ["rightnow_version"];
  // After npm on Windows the entry names the program and not npm's command, as rightnow mcp --config does.
  const server = mcpEntry(entryBin(sys), sys.platform, mode).mcpServers.rightnow;
  // Keep control and bidirectional text out of a terminal. JSON strings are TOML basic strings for these paths.
  if (!displayablePath(server.command)) {
    throw usage("This CLI path cannot be shown safely.", "Use a path without control characters.");
  }
  const toml = [
    "[mcp_servers.rightnow]",
    `command = ${JSON.stringify(server.command)}`,
    `args = ${JSON.stringify(server.args)}`,
    ...(server.env?.NoDefaultCurrentDirectoryInExePath === "1" ? ['env = { NoDefaultCurrentDirectoryInExePath = "1" }'] : []),
    `enabled_tools = ${JSON.stringify(tools)}`,
  ].join("\n");
  return {
    command: "setup agent",
    data: { target: "codex", dry_run: true, skill: null, signed_in: null, preview: { toml } },
    text: [
      "# Preview for Codex config.toml. Nothing changed.",
      "# If RightNow is listed, compare the existing entry. Do not add it twice.",
      `# Keep --${mode} and enabled_tools together as shown.`,
      "# Review the command and local path before using this entry.",
      ...(server.command === "rightnow" || server.command === "cmd"
        ? ["# Codex looks up rightnow on PATH. Confirm which copy it will use."] : []),
      ...(planning ? ["# Preview only the settings you type. The agent host may retain them.",
        "# This entry cannot read a run, start one or buy a kit."]
        : ["# Only rightnow_version is enabled in this entry."]),
      "# If you save this entry, check it in your terminal.",
      "#   codex mcp get rightnow",
      "# Keep the output private. Check command, args and enabled_tools.",
      `# In a new Codex session, check that RightNow lists only ${tools.join(" and ")}.`,
      "# For an existing run, use the CLI in your terminal.",
      // A copied comment can land in a different shell. It always names a human read.
      ...resumeLines(selfBin(sys.bin), lineShell(sys.platform), true).map(line => "# " + line),
      toml,
    ].join("\n"),
  };
}

/** Use the selected CLI for the check as well as the skill. Keep the example out of executable next steps. */
export function checkExample(sys: SetupSystem, who: Me, existing: boolean): string {
  if (!displayablePath(sys.bin)) return "Use a path without control characters before checking a model.";
  const reminder = isStarter(sys.bin) ? "Check that your shell uses the RightNow copy you chose.\n" : "";
  const shell = lineShell(sys.platform, sys.env);
  const id = checkedWorkspaceId(who.id);
  if (!id || !who.slug || !SLUG.test(who.slug)) {
    return reminder + "Confirm the workspace ID and slug before checking a model.\nNext: " + commandLine([sys.bin, "whoami", "--json"], shell);
  }
  const args = [sys.bin, "check", "ORG/NAME", "--gpu", "KIND", "--workspace-id", id];
  const human = jsonByItself(sys.env);
  if (human) args.push("--human");
  if (existing) return reminder + [...resumeLines(sys.bin, shell, human), "Check a new model. This sends its ID and settings to RightNow.", "  " + commandLine(args, shell)].join("\n");
  return reminder + "Next: " + commandLine(args, shell);
}

export interface SignedIn {
  who: Me | null;
  /** It stood already: nobody signed in here now. */
  reused: boolean;
  /** A sign-in read (read) or a sign-in (not read) that failed. */
  failed: { e: CliError; read: boolean } | null;
  stopped: boolean;
  pending?: Next;
}
/** The sign-in: read with one short try, and when there is none and `may`, signed in here in the person's own terminal. */
export async function signedIn(io: Io, deps: SetupDeps, still: string, workspace: string | null, may: boolean): Promise<SignedIn> {
  const note = !io.json && io.tty?.err === true ? () => io.err(still) : null;
  const read = () => shortRead(deps.me ?? realMe, deps.readCapMs ?? SIGN_IN_READ_MS, deps.noteAfterMs ?? STILL_READING_MS, note);
  const cliOf = (e: unknown): CliError => (e instanceof CliError ? e : describeUnexpected(e));
  let who: Me | null = null;
  let failed: SignedIn["failed"] = null;
  let stopped = false;
  let pending: Next | undefined;
  try {
    who = await read();
  } catch (e) {
    failed = { e: cliOf(e), read: true };
  }
  const reused = who !== null;
  if (failed === null && who === null && may && !io.json && io.tty?.out === true) {
    try {
      const result = await (deps.signIn ?? signInHere)(io, workspace);
      stopped = result?.stopped === true;
      pending = result?.pending;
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
  return { who, reused, failed, stopped, ...(pending && { pending }) };
}
/** What the sign-in may do, on its row. */
export function accessOf(who: Me | null, reused: boolean, resume = false): string | null {
  const fixed = who?.fixed === true;
  return !who ? null : who.kitOnly ? "Key for a server. Downloads only."
    // Ordinary access is all an agent needs: Start is a person's press, so it is no lack of this sign-in.
    : `Signed in${fixed ? " with RIGHTNOW_TOKEN" : ""}. You use the Start page.${reused && resume ? "" : " --request is for withdrawal."}`;
}

/** Never run a program found on PATH to identify it or change the user's environment. */
export function pathNotice(sys: SetupSystem): string[] {
  const bin = sys.bin;
  if (isStarter(bin) || !displayablePath(bin)) return [];
  const first = sys.which("rightnow");
  if (!first || first === bin || named(bin, first)) return [];
  const windows = sys.platform === "win32", paths = windows ? win32 : posix, dir = paths.dirname(bin);
  const lines = [`Another rightnow comes first on your PATH${displayablePath(first) ? " at " + first : ""}.`, `This copy is ${bin}`];
  if (!paths.isAbsolute(dir) || dir.includes(windows ? ";" : ":") ||
      !(windows ? /^rightnow\.exe$/i : /^rightnow$/).test(paths.basename(bin))) return lines;
  const command = windows ? `$env:Path = '${dir.replace(/['\u2018-\u201b]/g, "$&$&")};' + $env:Path`
    : sys.env.SHELL?.endsWith("/fish") ? `set -gx PATH '${dir.replace(/[\\']/g, "\\$&")}' $PATH`
    : `export PATH=${shellQuote(dir)}:"$PATH"`;
  return [...lines, `To put this copy first in ${windows ? "PowerShell" : "this shell"}, run`, command];
}

export function reportCopy(sys: SetupSystem, result: Result): Result {
  const notice = pathNotice(sys);
  if (!notice.length) return result;
  const comment = (result.data as { target?: string })?.target === "codex";
  return { ...result, data: { ...result.data as object, path_notice: notice },
    text: [...notice.map(line => comment ? "# " + line : line), "", result.text].join("\n") };
}

export async function setupAgent(p: Parsed, io: Io, deps: SetupDeps = {}): Promise<Result> {
  return reportCopy(deps.sys ?? REAL_SETUP, await setupTarget(p, io, deps));
}

async function setupTarget(p: Parsed, io: Io, deps: SetupDeps): Promise<Result> {
  only(p, ["target", "dry-run", "plan-only", "remove", "workspace", "force", "project"]);
  // What a coding agent reads changes only by the person's own hand: never from a tool call.
  if (io.entry !== "shell") {
    throw new CliError("usage", "setup agent changes what your coding agent reads, so it runs only in your own shell.", "usage", "Ask the person to run rightnow setup agent in their terminal.");
  }
  const sys = deps.sys ?? REAL_SETUP;
  const plan = bool(p, "dry-run");
  const requested = str(p, "target");
  const codexTarget = requested === "codex";
  // A mistyped local preview must never fall through to a skill install or account lookup.
  if (p.flags.has("plan-only") && (!codexTarget || !bool(p, "plan-only"))) {
    if (requested === "claude") throw usage("Claude Code setup does not accept --plan-only.", CLAUDE_PLAN_HINT);
    throw usage("Use --target codex --plan-only to preview local planning.");
  }
  if (codexTarget) {
    only(p, ["target", "dry-run", "plan-only"]);
    if (p.flags.has("dry-run") && !plan) throw usage("Codex setup is a preview only.");
    await (deps.held ?? heldToNpm)(entryBin(sys), sys.platform);
    return codexPreview(sys, p.flags.has("plan-only"));
  }
  const remove = bool(p, "remove");
  const force = bool(p, "force");
  if (plan && remove) throw usage("--dry-run and --remove go one at a time.", "--dry-run previews installation only. Check the target and folder before using --remove.");
  const workspace = str(p, "workspace") ?? null;
  // Before anything changes: a name or a capitalized slug would only reach a login that refuses it.
  if (workspace !== null && !SLUG.test(workspace)) throw usage("--workspace takes the workspace's slug: rightnow whoami --json shows it (data.workspace.slug).");
  const project = projectOf(p, sys);
  const target = project !== null ? (targetOf(p, sys, true) ?? "claude") : targetOf(p, sys, plan || remove);
  const others = hostsFound(sys).filter((h) => h !== "Claude Code");
  const m = marks();

  if (target === null) {
    const data = { target: null, skill: null, signed_in: null, found: hostsFound(sys) };
    if (remove) return { command: "setup agent", data, text: `${m.going} No RightNow skill to remove.` };
    // Nothing installed, on a plain line, then the person's own step on a line of its own (yellow), then the line that
    // sets up Claude Code anyway (Claude Code installed later, or its folder not made yet).
    const here = agentHost(sys.env);
    const codex = here === "Codex" || others.includes("Codex");
    // A fallback to Claude Code can install a skill and start sign-in. Preserve both choices.
    const claude = nextStep(["setup", "agent"], null, { target: "claude", workspace: workspace ?? undefined, "dry-run": plan || undefined });
    const lines = [
      `${m.going} Nothing was installed: ${here !== null ? `${here} reads its skills elsewhere` : "no Claude Code on this machine"}`,
      `${m.wait} Paste the prompt from rightnow guide into ${here ?? "your coding agent"} instead`,
      `For Claude Code: ${nextLine(claude)}`,
      `Next: ${nextLine(codex ? nextStep(["setup", "agent"], null, { target: "codex" }) : nextStep(["guide"], null))}`,
    ];
    return { command: "setup agent", data, text: lines.join("\n") };
  }

  // What the person's coding agent reads in every later session changes only at their own terminal: a coding agent's
  // shell tool and a pipe give this process no terminal on stdin, and a coding agent's shell that has one (a pty
  // wrapper, a tmux it started) still carries that agent's variables. A dry run changes nothing, so it answers anywhere.
  // Taking the skill away again asks the two oldest marks alone: a Codex shell with a terminal of its own may do that.
  const marked = agentShell(remove ? { CLAUDECODE: sys.env.CLAUDECODE, AI_AGENT: sys.env.AI_AGENT } : sys.env);
  if (!plan && (!sys.stdinTty() || marked)) {
    const scoped = project !== null || workspace !== null || p.flags.has("target") || force;
    const review = "Review the original command in the same folder. Keep the target, project, workspace and other options.";
    const hint = remove
      ? "Nothing was changed. Ask the person to repeat the same command with --remove from the same folder in their own terminal."
      : scoped
        ? `Nothing was changed. Ask the person to use their own terminal. ${review}`
        : "Nothing was changed. Ask the person to run rightnow setup in their own terminal. --dry-run shows what it would change.";
    const e = new CliError("setup_needs_terminal", "setup agent changes what your coding agent reads, so it runs only in your own terminal.", "refused", hint);
    // A person in Git Bash's own window on Windows is in their own terminal, yet this CLI gets a pipe there: they are
    // told where it runs instead. A coding agent's shell keeps the code's own sentence.
    const windows = sys.platform === "win32" && !agentShell(sys.env);
    if (remove) {
      const where = windows ? "Windows Terminal" : "your own terminal";
      throw Object.assign(e, { person: `Nothing was changed. In ${where}, repeat the same command with --remove from the same folder.` });
    }
    if (scoped) {
      const where = windows ? "Windows Terminal" : "your own terminal";
      throw Object.assign(e, { person: `Nothing was changed. Use ${where}. ${review}` });
    }
    if (windows) {
      throw Object.assign(e, { person: "Nothing was changed. Git Bash's own window gives rightnow no terminal: run rightnow setup in Windows Terminal." });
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
  const { who, reused, failed, stopped, pending }: SignedIn = plan
    ? { who: null, reused: false, failed: null, stopped: false }
    : await signedIn(io, deps, still, workspace, true);

  const { head, rows: skillRows } = skillLines(skill, plan, m, forceNext);
  // The version a real run moves our own older skill from, in a dry run too. Our own skill at this same version, edited
  // by hand, has no move to show.
  const moved = skill.from !== null && skill.from !== VERSION && (skill.state === "updated" || skill.state === "planned") ? `${skill.from} to ${VERSION}` : null;
  // A different or unconfirmed workspace is a reason to pause, never a
  // request to replace the current sign-in. Only a person may choose to switch.
  const other = workspace !== null && who !== null && who.slug !== null && who.slug !== workspace;
  const unverified = workspace !== null && who !== null && who.slug === null;
  const fixed = who?.fixed === true;
  // Returning to the named workspace requires no new access.
  const access = accessOf(who, reused, skill.state === "already" && workspace !== null && workspace === who?.slug);
  // A code issued over SSH must stay on that code even if the next shell has a browser.
  // A later successful or failed identity read takes precedence over this pending hint.
  const loginNext = pending ?? nextStep(["login"], null, { workspace: workspace ?? undefined });
  const signLines =
    plan ? ["Sign-in was not checked."] : failed !== null
      ? [`${m.wait} ${failed.read ? "Sign-in not read" : "Not signed in"}: ${failed.e.message.replace(/`/g, "")}`, ...signInGuidance(failed.e, plan)]
      : who === null
        ? [`${m.wait} Not signed in${stopped ? ": the sign-in was stopped" : ""}`]
        : other
          ? [`${m.wait} Signed in to ${who.workspace || "?"}, not ${typedSlug(workspace) ?? "the workspace you named"}`]
          : [];
  const lines = [
    ...head,
    // A sign-in whose workspace has no name still shows, as whoami shows it: "?".
    ...rows([...skillRows, ["version", moved], ["workspace", who === null ? null : who.workspace || "?"], ["sign-in", access],
      ["also found", others.length ? `${others.join(", ")} (rightnow guide prints their prompt)` : null]]),
    ...signLines,
    ...(unverified ? [`${m.wait} Could not confirm ${typedSlug(workspace) ? `workspace ${workspace}` : "the workspace"}. Check rightnow whoami --json.`] : []),
    // A failed read or sign-in names its own step in its hint lines above.
    ...(failed !== null || unverified || who?.kitOnly
      ? []
      : other
        ? ["Keep your current sign-in. Confirm the workspace before continuing.",
            ...(fixed ? ["To switch later, use a separate terminal without RIGHTNOW_TOKEN."] : []),
            "Run this only if you choose to replace the saved sign-in.",
            nextLine(nextStep(["login"], null, { new: true, workspace: workspace! }))]
        : placed && who !== null
          ? [checkExample(sys, who, skill.state === "already")]
          : who === null && !plan
            ? [`Next: ${humanWaitLine(nextLine(loginNext, true), io)}`]
            : []),
  ];
  // Do not turn a workspace mismatch into a runnable access change, including
  // a mismatch reported by the identity read during the setup.
  const next = plan || other || unverified || who?.kitOnly || isWorkspaceMismatch(failed?.e)
    ? [] : failed !== null ? (failed.e.next ?? []) : who === null ? [loginNext] : [];
  return {
    command: "setup agent",
    data: {
      target,
      skill,
      // null: the sign-in could not be read, or the sign-in setup started did not finish (sign_in_error says why).
      signed_in: plan || failed !== null ? null : who !== null,
      ...(who ? { sign_in_reused: reused, kit_only: who.kitOnly === true } : {}),
      workspace: who?.workspace ?? null,
      other_workspace: other,
      ...(unverified ? { workspace_unverified: true } : {}),
      can_request: who?.can_request ?? false,
      found: hostsFound(sys),
      dry_run: plan,
      sign_in_error: failed?.e.code ?? null,
    },
    text: lines.join("\n"),
    ...(next.length ? { next } : {}),
    // The skill is reported either way. The exit says the sign-in did not finish: its own code, or 130 for Ctrl-C.
    ...(failed !== null ? { exit: failed.e.exit, exitMeans: "The sign-in did not finish. data.skill says what became of the skill." } : stopped ? { exit: "stopped" as const } : {}),
  };
}

export const SETUP_AGENT_COMMAND: Command = {
  words: ["setup", "agent"],
  summary: "Set up coding agents on this computer. Without --target, review detected agents and files. Only approval in your own terminal installs the Claude Code skill and MCP entries. Codex, Cursor and VS Code each get one entry. From an agent, over a pipe and with --json that shows the plan and exits 3 without writing. --remove lists what remains. Edits stay. Setup stores no key or sign-in in these files. --target codex previews rightnow_version or local planning with --plan-only. It can show the CLI path. It reads no Codex settings, changes nothing and never signs in. --target claude uses CLAUDE_CONFIG_DIR when set. Previews stay local and skip sign-in. Existing access stays. New sign-ins need owner approval and use ordinary access. Custom, edited and newer skills stay unless --force replaces a RightNow skill. Preview from any shell with --dry-run.",
  params: [
    { name: "target", type: "string", enum: [...SETUP_TARGETS], description: "Default to all detected agents. Use claude for the skill or codex for a local preview. The Codex preview changes nothing and never signs in." },
    { name: "workspace", type: "string", description: "The workspace the sign-in must be in, by its slug, when it signs in." },
    { name: "project", type: "string", description: "Share the skill in the project's .claude folder. Use the named folder or the current one. The skill contains no local path." },
    { name: "dry-run", type: "boolean", description: "Say what it would change, and change nothing." },
    { name: "plan-only", type: "boolean", description: "With --target codex, preview TOML for rightnow_version and rightnow_check_preview only. No settings change. The agent host may retain typed settings." },
    { name: "remove", type: "boolean", description: "Take away what it wrote, and nothing else." },
    { name: "force", type: "boolean", description: "Replace or remove even edited or newer RightNow skills. Never touches links or your own files." },
    { name: "show", type: "boolean", description: "List guide and tool versions and what setup would change. No writes or sign-in." },
  ],
  booleans: ["dry-run", "plan-only", "remove", "force", "show"],
  readOnly: false,
  changesMachine: true,
  shellOnly: true,
  // One agent named, one project, one workspace or --force: the skill alone, or Codex's preview. Without them: every agent on this computer.
  run: async (p, io) => ["target", "project", "workspace", "plan-only", "force"].some(f => p.flags.has(f)) || (p.flags.has("dry-run") && p.flags.has("remove"))
    ? setupAgent(p, io) : (await import("./all.ts")).setupAll(p, io),
};
