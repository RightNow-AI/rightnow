import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { closeSync, constants, fchmodSync, fstatSync, ftruncateSync, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { createServer } from "node:net";
import { endianness } from "node:os";
import { dirname, join, resolve } from "node:path";
import { besideRenewal } from "../renew.ts";
import type { ErrorCode } from "../core/codes.ts";
import { containerFacts } from "../core/container.ts";
import { CliError, localWriteReason, runPage, usage } from "../core/errors.ts";
import { nextLine, nextStep, type Human, type Io, type Next, type Result } from "../core/output.ts";
import { servesKits } from "../core/agent.ts";
import { INTERACTIVE } from "../interactive.ts";
import { editorTerminal, personHere } from "../profiles/profiles.ts";
import { nowUtc } from "../trace/trace.ts";
import { dropBytecode, ensurePrivateCaches, gpuEnv, gpuGuard, selectionChanged, openKit, stepEnv } from "./local.ts";
import { gpusNamed, type Report } from "../machine/doctor.ts";
import { answers, kitOnText, logEnd, readLog, type KitOn } from "./on.ts";
import type { KitOp } from "./uk.ts";
import { PROGRAM_FILES } from "./uk.ts";
import { privateFolderBinding } from "./binding.ts";
import { BACK } from "./way-back.ts";

/**
 * `rightnow deploy RUN --start --yes` and `--stop`: start a verified kit BESIDE the person's running server, and stop
 * only what deploy itself started. The conditions, each checked here in this order:
 *
 *  1. A command the person's own shell ran (io.entry "shell", set by src/main.ts in code). The MCP server sets "mcp",
 *     and its deploy tool has no start or yes argument at all. --start needs --yes typed with it.
 *  2. Linux. Not root on a host: there nothing starts and the line is given instead. Root inside a container (read from
 *     the machine's own facts, never a flag) starts, once the kit folder and every folder above it are root's and no
 *     group or other user may write them, and it says so.
 *  3. Right before the start, the kit folder is checked again (signature and every file's sha256), and the kept verify
 *     must be verified for this very kit on this machine's GPU.
 *  4. The process is spawned from an argv array (never a shell string), bound to 127.0.0.1, on an integer port from 1024
 *     to 65535 that is free. Nothing new is fetched when the folder already opens to this run's kit, and the start line
 *     deploy prints always names such a folder (deploy.ts).
 *  5. Its log is written 0600 in the kit folder. A serve line that turns request logging on is refused: no prompt or
 *     answer is ever written.
 *  6. The pid, its start time and its command line are recorded (0600) in the folder deploy was given (a kit home, or
 *     the kit folder itself), in a file of this run's own, where --stop reads it. Two runs that share a folder never
 *     share a record. The record is made before the spawn, only where none is, so a second start for the same record
 *     is refused while the kit it names still runs. The child waits for the completed record before it runs the kit.
 *     --stop ends the process only when all three still match, and reads only a record that is this user's own file:
 *     it never touches a process deploy did not start, and never the person's server.
 */

export const SERVE_LOG = ".rightnow-serve.log";
export const LOCAL_ONLY = "Only clients or a proxy on this machine can reach 127.0.0.1.";
/** The record of the kit deploy started for one run, in the folder deploy was given. */
export const deployRecord = (run: string): string => `.rightnow-deploy-${run}.json`;
/** The one record an older CLI kept per folder. --stop still reads it, only when it names the same run. */
export const DEPLOY_RECORD = ".rightnow-deploy.json";

/**
 * What --stop matches on: the pid, its start time (stat field 22, which an exec does not change), the machine's boot id
 * (a pid and a start time repeat across boots) and its session (the spawn makes the kit a session leader, so session ==
 * pid). The command line is kept for the person to read only: serve.sh execs the engine, so it changes after the spawn.
 */
interface Recorded { selection?: string; launch?: string; pid_space?: string; pid: number; start: string; boot_id: string; session: number; cmdline: string; port: number; started_utc: string; run: string }

/**
 * The record as it stands from its reservation until the spawned pid is written over it: the CLI process that made it,
 * so a later start can tell a start still under way from one whose CLI ended before it wrote the pid.
 */
interface Starting { state: "starting"; run: string; pid_space?: string; cli_pid: number; cli_start: string | null; boot_id: string | null; started_utc: string }

interface PendingStart { pid: number; release(start: boolean): void }

/** The few calls that touch this machine, so tests stand in for them. */
export interface StartSystem {
  platform: string;
  isRoot(): boolean;
  portFree(port: number): Promise<boolean>;
  readText(path: string): string | null;
  /**
   * A deploy record as this user wrote it: its text when it is a regular file of this user that no group or other user
   * may write, read without following a link. { foreign: true } when something else is there, null when nothing is.
   */
  readRecord(path: string, maxBytes?: number): { text: string } | { foreign: true } | null;
  /** Make the record file with `text` (0600), only where nothing is, never through a link. false: something is there. */
  reserve(path: string, text: string): boolean;
  /** The engine's environment, exactly as kit serve gives it (stepEnv over the opened kit). */
  serveEnv(kitDir: string, model: string): Promise<Record<string, string>>;
  spawnDetached(argv: string[], o: { cwd: string; env: Record<string, string>; log: string; logOpened?: (fd: number) => void; logCloseFailed?: () => void }): PendingStart | number;
  proc(pid: number): { start: string; session: number; cmdline?: string } | null;
  bootId(): string | null;
  pidSpace?(): string | null;
  members?(leader: number, start: string): number[] | null;
  /** The folder that a process works in. null: it cannot be read. */
  cwd?(pid: number): string | null;
  /** The launch's listening socket, false for another owner, null when unknown. */
  listener?(port: number, leader: number, start: string): string | false | null;
  stopGroup(pid: number): void;
  /**
   * Write `text` (0600) over the record only while it still holds `over`, this start's own reservation, read and written
   * through one open file and never through a link. Throws { code: "ENOTRESERVED" } when the record is gone or holds
   * anything else: another start took it, and it is left as it is.
   */
  writePrivate(path: string, text: string, over: string): void;
  remove(path: string): void;
  /** Whether a person types here themselves (profiles.ts personHere). Absent reads as yes (a stand-in system that does not say). */
  person?(io: Io): boolean;
  /** A driver device or a GPU read here. A stand-in that says nothing leaves the check to the kit. */
  gpuPresent?: () => boolean | Promise<boolean>;
  /**
   * Whether this process runs inside a container, read from the machine's own facts: /.dockerenv, /run/.containerenv, the
   * first process's cgroup, or an overlay root in the mount table. Never a flag or a variable. Absent reads as no.
   */
  inContainer?: () => boolean;
  /** The first folder from `dir` up to / that is not root's, or that its group or other users may write; null when none. */
  unsafeAbove?: (dir: string) => string | null;
  /** Does `url` answer 200 now (asked of this machine, never through a proxy)? Absent: nothing is asked. */
  answers?: typeof answers;
  /** Local snapshot only. Tests can supply a synthetic folder reader. */
  folderBinding?: typeof privateFolderBinding;
  sleep?: (ms: number) => Promise<void>;
  /** Return the inventory used by the last guard so the engine counts the same GPUs. */
  guardGpus?: (need: number, again: Next, allowUnread: boolean, vendor?: string) => void | Promise<void | Pick<Report, "gpu" | "gpus">>;
}

/** Never through a link, where the system has the flag (Linux, macOS). Windows has none. */
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
/** Never wait on a pipe put where a record goes. It changes nothing for a regular file. Windows has none. */
const NO_WAIT = constants.O_NONBLOCK ?? 0;
/** What writePrivate throws when the record no longer holds this start's reservation. */
const NOT_RESERVED = "ENOTRESERVED";
const notReserved = (): Error => Object.assign(new Error("The record no longer holds this start's reservation."), { code: NOT_RESERVED });

/** Check the log and set its permissions on the same descriptor the child will inherit. */
export function openServeLog(path: string): number {
  let fd: number | undefined;
  try {
    fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | NO_FOLLOW | NO_WAIT, 0o600);
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1 || (typeof process.getuid === "function" && st.uid !== process.getuid())) {
      throw new Error("unsafe log");
    }
    fchmodSync(fd, 0o600);
    return fd;
  } catch (e) {
    if (fd !== undefined) closeSync(fd);
    const reason = localWriteReason(e);
    if (reason === "disk_full") throw e;
    const hint = "Nothing was started. Check that you own the kit folder and its log. " +
      "If another user owns them, pull the kit with --dir into a new private folder you own and verify it there.";
    if (reason === "not_writable") {
      throw new CliError("local_write", `This user cannot write the kit log (${SERVE_LOG}).`, "machine", hint, { data: { reason } });
    }
    throw new CliError("kit_folder_unsafe", `The kit log (${SERVE_LOG}) could not be opened as a private file.`, "refused", hint);
  }
}

/** The command name can contain spaces and parentheses. Fields 5, 6 and 22 follow the state. */
function processRow(pid: number) {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  const rest = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const start = rest[19], group = Number(rest[2]), session = Number(rest[3]);
  if (!start || !/^\d+$/.test(start) || !Number.isInteger(group) || !Number.isInteger(session)) throw new Error("Unreadable process");
  if (/^(Z|X|x)$/.test(rest[0]!) && readdirSync(`/proc/${pid}/task`).length <= 1) return null;
  return { start, group, session };
}

/** A detached group can outlive its leader. A missing table is not an empty group. */
function groupMembers(leader: number, start: string): number[] | null {
  const members: number[] = [];
  try {
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      const pid = Number(name);
      let row;
      try { row = processRow(pid); } catch (e) {
        // A computer can hide other users' processes. What this start left behind belongs to this user and stays readable.
        if (["ENOENT", "ESRCH", "EACCES", "EPERM"].includes((e as NodeJS.ErrnoException).code ?? "")) continue;
        return null;
      }
      // Linux keeps the group number reserved while any member lives.
      if (pid === leader && row && (row.start !== start || row.session !== leader)) return [];
      if (row && row.session === leader && row.group === leader &&
          (pid === leader ? row.start === start : BigInt(row.start) >= BigInt(start))) members.push(pid);
    }
    return members;
  } catch { return null; }
}

/** A successful HTTP request says nothing about who owns the port. Match the
 * loopback listener's inode to an open descriptor in the recorded group. */
function launchListener(port: number, leader: number, start: string): string | false | null {
  const local = endianness() === "LE" ? "0100007F" : "7F000001";
  const mapped = "0000000000000000" + (endianness() === "LE" ? "FFFF0000" : "0000FFFF") + local;
  const sockets = new Set<string>();
  try {
    for (const path of ["/proc/net/tcp", "/proc/net/tcp6"]) {
      let table: string;
      try { table = readFileSync(path, "utf8"); } catch (e) {
        if (path.endsWith("6") && (e as NodeJS.ErrnoException).code === "ENOENT") continue;
        return null;
      }
      for (const line of table.split("\n")) {
        const fields = line.trim().split(/\s+/);
        if (fields[3] !== "0A") continue;
        const [address, number] = fields[1]!.split(":");
        if (parseInt(number!, 16) !== port || (address !== local && address !== mapped && !/^0+$/.test(address!))) continue;
        if (!fields[9] || !/^[1-9]\d*$/.test(fields[9])) return null;
        sockets.add(`socket:[${fields[9]}]`);
      }
    }
    // More than one socket can share a port. The response does not name one.
    if (sockets.size !== 1) return null;
    const members = groupMembers(leader, start);
    if (!members?.includes(leader)) return null;
    for (const pid of members) {
      const dir = `/proc/${pid}/fd`;
      for (const fd of readdirSync(dir)) {
        let target: string;
        try { target = readlinkSync(join(dir, fd)); } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
          return null;
        }
        if (!sockets.has(target)) continue;
        const row = processRow(pid);
        return row?.session === leader && row.group === leader && BigInt(row.start) >= BigInt(start) ? target : null;
      }
    }
    return false;
  } catch { return null; }
}

export const REAL_SYSTEM: StartSystem = {
  platform: process.platform,
  person: io => personHere(io, process.env),
  gpuPresent: async () => servesKits() || (await gpusNamed()).gpu !== null,
  isRoot: () => typeof process.getuid === "function" && process.getuid() === 0,
  portFree: (port) =>
    new Promise((done) => {
      const s = createServer();
      s.once("error", () => done(false));
      s.listen(port, "127.0.0.1", () => s.close(() => done(true)));
    }),
  readText: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return null;
    }
  },
  readRecord: (path, maxBytes) => {
    let fd: number;
    try {
      fd = openSync(path, constants.O_RDONLY | NO_FOLLOW | NO_WAIT);
    } catch (e) {
      // A link (ELOOP), or a file this user may not read: there, and not this user's own.
      return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : { foreign: true };
    }
    try {
      const st = fstatSync(fd);
      const uid = typeof process.getuid === "function" ? process.getuid() : null;
      // Windows keeps no group or other write bits: a file there is read as its owner wrote it.
      const shared = process.platform !== "win32" && (st.mode & 0o022) !== 0;
      if (!st.isFile() || (uid !== null && st.uid !== uid) || shared ||
          (maxBytes !== undefined && (st.nlink !== 1 || st.size > maxBytes))) return { foreign: true };
      if (maxBytes !== undefined) {
        const bytes = Buffer.alloc(st.size + 1);
        if (readSync(fd, bytes, 0, bytes.length, 0) !== st.size) return { foreign: true };
        return { text: bytes.toString("utf8", 0, st.size) };
      }
      return { text: readFileSync(fd, "utf8") };
    } catch {
      return { foreign: true };
    } finally {
      closeSync(fd);
    }
  },
  reserve: (path, text) => {
    let fd: number;
    try {
      // O_EXCL fails on anything there, a link included, and never follows one.
      fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw e;
    }
    try {
      writeFileSync(fd, text);
    } catch (e) {
      closeSync(fd);
      rmSync(path, { force: true });
      throw e;
    }
    closeSync(fd);
    return true;
  },
  serveEnv: async (kitDir, model) => {
    const kit = await openKit(kitDir);
    // A private kit's caches (stepEnv's) are made private to this user before the engine starts, as kit serve makes them.
    const cache = ensurePrivateCaches(kit, "serve");
    dropBytecode(kit);
    return stepEnv(process.env, kit, "serve", model, undefined, cache);
  },
  spawnDetached: (argv, o) => {
    const fd = openServeLog(o.log);
    try {
      o.logOpened?.(fd);
      // With no input sh exits on EOF, including when the CLI dies during the record write.
      // The fixed exec preserves the recorded PID. Every argument stays in argv.
      const child = spawn("/bin/sh", ["-s", "--", ...argv], { cwd: o.cwd, env: o.env, detached: true, windowsHide: true, stdio: ["pipe", fd, fd] });
      const input = child.stdin!;
      input.on("error", () => {}); // Stop may already have closed the pipe.
      child.unref();
      if (!child.pid) throw new CliError("start_failed", "The kit's engine did not start.", "machine", `Its log: ${o.log}`);
      return { pid: child.pid, release: start => { input.end(start ? 'exec "$@" </dev/null\n' : ""); } };
    } finally {
      // The child owns its output descriptors. Keep its PID or the original spawn failure.
      try {
        closeSync(fd);
      } catch {
        o.logCloseFailed?.();
      }
    }
  },
  proc: (pid) => {
    try {
      return processRow(pid);
    } catch {
      return null;
    }
  },
  bootId: () => {
    try {
      return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() || null;
    } catch {
      return null;
    }
  },
  pidSpace: () => {
    try {
      const space = readlinkSync("/proc/self/ns/pid");
      return /^pid:\[\d+\]$/.test(space) && readlinkSync("/proc/self") === String(process.pid) ? space : null;
    } catch { return null; }
  },
  members: groupMembers,
  cwd: pid => { try { return readlinkSync(`/proc/${pid}/cwd`); } catch { return null; } },
  listener: launchListener,
  stopGroup: (pid) => process.kill(-pid, "SIGTERM"),
  inContainer: () => containerFacts(),
  unsafeAbove: (dir) => {
    for (let p = resolve(dir); ; p = dirname(p)) {
      try {
        const st = lstatSync(p);
        if (st.uid !== 0 || (st.mode & 0o022) !== 0 || st.isSymbolicLink()) return p;
      } catch {
        return p;
      }
      if (dirname(p) === p) return null;
    }
  },
  answers,
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  guardGpus: async (need, again, allowUnread, vendor) => {
    const all = await gpusNamed(), host = all.other_gpus?.gpu.vendor === vendor && all.other_gpus ? all.other_gpus : all;
    gpuGuard(host, need, process.env, again, allowUnread);
    return host;
  },
  writePrivate: (path, text, over) => {
    // Over the record this start reserved, never through a link put in its place, and never made anew: one that is gone,
    // or that holds another start's reservation, is not this start's to write.
    let fd: number;
    try {
      fd = openSync(path, constants.O_RDWR | NO_FOLLOW | NO_WAIT);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ELOOP") throw notReserved();
      throw e;
    }
    try {
      if (!fstatSync(fd).isFile() || readFileSync(fd, "utf8") !== over) throw notReserved();
      fchmodSync(fd, 0o600);
      ftruncateSync(fd, 0);
      const bytes = Buffer.from(text, "utf8");
      for (let at = 0; at < bytes.length; ) at += writeSync(fd, bytes, at, bytes.length - at, at);
    } finally {
      closeSync(fd);
    }
  },
  remove: (path) => rmSync(path, { force: true }),
};

/** A serve program that turns per-request logging on would write prompts or answers into the log. */
const LOGS_REQUESTS = /--enable-log-requests\b|--log-requests\b|--enable-log-outputs\b|VLLM_DEBUG_LOG_API_SERVER_RESPONSE/;

/** The line that stops the kit: --dir names the folder its record is in, when deploy was given one. */
export const stopLine = (id: string, dir: string | null, instance: string) =>
  nextStep(["deploy"], { name: "id", value: id }, { ...(dir !== null ? { dir } : {}), stop: true, "stop-instance": instance });

// A local selector, never a grant. Keep boot identity and process details out of printed commands.
// Older records lack launch and can still be selected by their original process identity.
function instanceOf(rec: Partial<Recorded>): string {
  return createHash("sha256").update(JSON.stringify([
    "deploy-stop-v1", rec.run, rec.pid, rec.start, rec.boot_id, rec.session, rec.started_utc, rec.launch ?? null,
  ])).digest("hex").slice(0, 32);
}

/**
 * gpu_busy with fewer free GPUs than the kit needs (data.free_gpus shorter than data.needs): no wait and no other GPU
 * list frees one, since what holds the rest is most often the person's own server. It reads as needs_free_gpu, with the
 * person's step as its human block: they stop what serves there themselves, then `line` runs again (the same deploy
 * line, or the start line they typed). `next` is that deploy line for an agent, whose person never typed it: their say
 * leaves the line to the agent. A start typed in the person's own shell has no next, and its say names their own line.
 * Any other error, a gpu_busy with enough free GPUs or with no count of them included, is returned as it is.
 */
export function needsFreeGpu(e: unknown, o: { id: string; line: string; next?: Next }): unknown {
  if (!(e instanceof CliError) || e.code !== "gpu_busy") return e;
  const free = e.data?.free_gpus;
  const needs = e.data?.needs;
  if (!Array.isArray(free) || typeof needs !== "number" || free.length >= needs) return e;
  const n = free.length;
  const message = `The kit needs ${needs} free GPU${needs === 1 ? "" : "s"} here, and ${n === 0 ? "none is" : `only ${n} ${n === 1 ? "is" : "are"}`} free.`;
  const human: Human = {
    action: "free_gpus", run: o.id, link: `${runPage(o.id)}?tab=kit#run-deploy`,
    say: `${message} If people use what serves on this machine's GPUs, leave it on. Choose another time or another computer with the same GPUs. Otherwise stop it yourself${o.next ? ". Your agent runs the deploy again once you say it is stopped." : ", then run the same deploy line again."}`,
    wait_command: o.line,
  };
  return new CliError("needs_free_gpu", message, "machine",
    `Nothing was started. What serves on this machine's GPUs is the person's: show them the human block, and never stop it yourself. Once they say it is stopped, run the same line again: ${o.line}`,
    { data: { ...e.data, run: o.id }, human, ...(o.next ? { next: [o.next] } : {}) });
}

/** Refuse to start, and give the person the line to run themselves. */
function refuse(code: ErrorCode, message: string, line: string | null): CliError {
  return new CliError(code, message, "refused", line ? `Nothing was started. To start it yourself, in your own shell: ${line}` : "Nothing was started.");
}

/** The computer was restarted since, so nothing of that start still runs. A boot id that cannot be read says nothing. */
function otherBoot(rec: Partial<Recorded>, sys: Pick<DeployReader, "bootId">): boolean {
  const boot = sys.bootId();
  return !!boot && !!rec.boot_id && boot !== rec.boot_id;
}

/** A namespace number belongs to one boot. Older records have no namespace. */
function sameSpace(rec: Partial<Recorded>, sys: Pick<DeployReader, "pidSpace" | "bootId">): boolean {
  return rec.pid_space === undefined || (typeof rec.pid_space === "string" && rec.pid_space !== "" &&
    sys.pidSpace?.() === rec.pid_space && !!rec.boot_id && rec.boot_id === sys.bootId());
}

/** Match the session leader and its start time. An exec can change the command line. */
function sameProcess(rec: Partial<Recorded>, sys: Pick<DeployReader, "proc" | "bootId" | "pidSpace">): boolean {
  if (!sameSpace(rec, sys) || typeof rec.pid !== "number" || !Number.isSafeInteger(rec.pid) || rec.pid <= 1 ||
      (rec.session !== undefined && rec.session !== rec.pid)) return false;
  const now = sys.proc(rec.pid);
  return now !== null && typeof rec.start === "string" && rec.start !== "" && now.start === rec.start
    && typeof rec.boot_id === "string" && sys.bootId() === rec.boot_id && now.session === rec.pid;
}

/** The processes of that start that still run, null when this cannot be read. Read again on every poll. */
function groupNow(rec: Partial<Recorded>, sys: StartSystem): number[] | null {
  if (!sys.members) return [];
  if (!rec.pid || (rec.session !== undefined && rec.session !== rec.pid) || !rec.start || !rec.boot_id || !sys.bootId()) return null;
  // Asked before the process space: a restart gives every space a new number.
  if (otherBoot(rec, sys)) return [];
  if (!sameSpace(rec, sys)) return null;
  return sys.members(rec.pid, rec.start);
}

/** The person ends what stays without its first process: a later command never signals a group by its number alone. */
const endThem = (pids: number[], then: string): string =>
  `If ${pids.length === 1 ? "it does not end by itself, end it" : "they do not end by themselves, end them"} in your own shell: kill ${pids.join(" ")}. If ${pids.length === 1 ? "it still runs" : "they still run"} after that: kill -9 ${pids.join(" ")}. Then run ${then} again.`;
const stillRun = (pids: number[]): string => pids.length === 1 ? "A process of the kit still runs" : "Processes of the kit still run";

const elsewhere = (action: "start" | "stop", record: string) => new CliError(action === "stop" ? "stop_refused" : "start_refused",
  "This kit's process cannot be seen from here.", "refused",
  "Run the Stop line on the computer and in the same container where you started the kit. " +
  `If that container was restarted or is gone, its kit has ended. Then remove the file ${record} and ${action === "stop" ? "start the kit again when you want it" : "run the same line again"}.`);

/** A record read as this run's: the parsed object when it names this run, null when it does not or does not parse. */
function recordOf(text: string, run: string): (Partial<Recorded> & Partial<Starting>) | null {
  try {
    const r = JSON.parse(text) as unknown;
    return r !== null && typeof r === "object" && (r as { run?: unknown }).run === run ? (r as Partial<Recorded> & Partial<Starting>) : null;
  } catch {
    return null;
  }
}

/** The refusal of a record that is not this user's own file. Nothing in it is read or acted on. */
const notOwn = (act: "started" | "stopped"): CliError =>
  new CliError("kit_folder_unsafe", `The kit's record in that folder is not this user's alone, so deploy ${act === "started" ? "starts" : "stops"} nothing.`, "refused",
    `Nothing was ${act}. deploy reads only a record that is this user's own file, never a link, and that no group or other user may write.`);

/** The refusal of a start while another start of the same run's kit from the same folder holds its record. */
const underWay = (run: string, message: string, hint = "Nothing was started. Wait for that start to end, then read what it printed.", processes?: number[]): CliError =>
  new CliError("already_started", message, "refused", hint, { data: { run, pid: null, port: null, ...(processes ? { processes } : {}) } });

// A local comparison for status only. The comparison adds neither plain path to the record.
export const selectionOf = (kitDir: string, model: string): string =>
  createHash("sha256").update(JSON.stringify([resolve(kitDir), resolve(model)])).digest("hex");

/** The optional status read needs no process controls, live command line, environment or network access. */
export interface DeployReader extends Pick<StartSystem, "platform" | "bootId" | "readRecord" | "pidSpace"> {
  proc(pid: number): { start: string; session: number } | null;
}

function statusProcess(pid: number) {
  if (!process.getuid || lstatSync(`/proc/${pid}`).uid !== process.getuid()) return null;
  return processRow(pid);
}

type Slot = "current" | "previous";
export type DeployObservation = { state: "unsupported" | "not_recorded" | "unconfirmed"; folders: null }
  | { state: "matched"; folders: Slot | null };

/** Match one local deploy record to a process and, separately, its recorded
 * folder pair. A match never identifies a listening service or the contents
 * loaded by it. More than one record is deliberately ambiguous. */
export function observeDeploy(run: string, dirs: string[], pairs: ReadonlyMap<string, Slot>,
  sys: DeployReader = { platform: REAL_SYSTEM.platform, readRecord: REAL_SYSTEM.readRecord, bootId: REAL_SYSTEM.bootId, pidSpace: REAL_SYSTEM.pidSpace, proc: statusProcess }): DeployObservation {
  if (sys.platform !== "linux") return { state: "unsupported", folders: null };
  const uncertain = { state: "unconfirmed", folders: null } as const;
  const scan = () => {
    let only: { path: string; text: string } | null = null;
    for (const dir of dirs) for (const name of [deployRecord(run), DEPLOY_RECORD]) {
      const path = join(dir, name);
      const file = sys.readRecord(path, 64 * 1024);
      if (!file) continue;
      if (!("text" in file) || only) return false;
      only = { path, text: file.text };
    }
    return only;
  };
  try {
    const held = scan();
    if (held === null) return { state: "not_recorded", folders: null };
    if (!held) return uncertain;
    const rec = recordOf(held.text, run);
    // The finished writer never includes a state. A reservation or an
    // unfamiliar record must not become a match just because it also has a pid.
    if (!rec || "state" in rec || rec.session !== rec.pid || !Number.isSafeInteger(rec.pid) ||
        !rec.boot_id || !sameProcess(rec, sys)) return uncertain;
    const again = scan();
    if (!again || again.path !== held.path || again.text !== held.text || !sameProcess(rec, sys)) return uncertain;
    return { state: "matched", folders: typeof rec.selection === "string" ? pairs.get(rec.selection) ?? null : null };
  } catch {
    return uncertain;
  }
}

// Earlier records can be incomplete. Keep the process stoppable even when its port is unknown.
const managedPort = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 1024 && value <= 65535 ? value : null;

/** A kit `deploy` started for a run that still runs on this machine: its pid, and the port it was started on. */
export interface Started {
  selection?: string;
  instance: string;
  pid: number;
  port: number | null;
}

/**
 * The kit deploy started for `run` from `dir`, while it still runs; null when none does. Reading only, and only a record
 * that is this user's own file (a record of another user, or a link, could name any process: it reads as none).
 */
export function startedHere(dir: string, run: string, sys: StartSystem = REAL_SYSTEM): Started | null {
  for (const name of [deployRecord(run), DEPLOY_RECORD]) {
    const held = sys.readRecord(join(dir, name));
    const rec = held !== null && "text" in held ? recordOf(held.text, run) : null;
    if (rec !== null && sameProcess(rec, sys)) return { selection: rec.selection, instance: instanceOf(rec), pid: rec.pid!, port: managedPort(rec.port) };
  }
  return null;
}

/** A home start records in the home, a printed start in the checked child. Never scan siblings. */
export function relatedStart(dir: string, kitDir: string, model: string, run: string, sys: StartSystem): { dir: string; process: Started } | null {
  const atHome = resolve(dir) !== resolve(kitDir);
  const other = atHome ? resolve(kitDir) : dirname(kitDir);
  const process = startedHere(other, run, sys);
  // A parent may have been started for a different child. A legacy record has no selection.
  if (!process || (!atHome && process.selection !== selectionOf(kitDir, model))) return null;
  return { dir: other, process };
}

/**
 * Why the kit folder `kitDir` stays where it is: a server that deploy started for this run runs from it, or may. null: none does.
 * Its record lies in that folder or in the one above it, where its Stop line finds it. Reading only.
 */
export function servedFrom(kitDir: string, run: string, sys: StartSystem = REAL_SYSTEM): CliError | null {
  const as = (message: string, hint: string, data: Record<string, unknown> = {}) =>
    new CliError("already_started", message, "refused", `The kit folder is unchanged. ${hint}`, { data: { run, pid: null, port: null, ...data } });
  const again = "Then run the same line again.", above = dirname(kitDir);
  for (const dir of [kitDir, above]) for (const name of [deployRecord(run), DEPLOY_RECORD]) {
    const path = join(dir, name), held = sys.readRecord(path);
    if (held === null) continue;
    if ("foreign" in held) {
      // The older name is one record for the whole folder, so an unread one need not be of this run.
      if (name === DEPLOY_RECORD) continue;
      return as("A server may still run from this kit folder.", `Its record ${path} is not this user's alone, so it is not read. Once no server of this kit runs, remove that file. ${again}`);
    }
    const rec = recordOf(held.text, run);
    if (rec === null || otherBoot(rec, sys)) continue;
    const reserved = rec.state === "starting", cli = reserved && typeof rec.cli_pid === "number" ? sys.proc(rec.cli_pid) : null;
    if (!sameSpace(rec, sys)) return as("A server may still run from this kit folder, and it cannot be seen from here.", `Stop it on the computer and in the same container where it was started. If that container was restarted or is gone, its server has ended, and the file ${path} can be removed. ${again}`);
    if (reserved) {
      if (cli === null || rec.cli_start === null || cli.start !== rec.cli_start || rec.boot_id !== sys.bootId()) continue;
      return as("A start of this kit is under way in this folder.", `Wait for it to end. ${again}`);
    }
    // One whose record is above the kit's folder can serve another kit of this run, which its working folder says.
    const elsewhere = (pid: number): boolean => {
      const at = dir === above ? sys.cwd?.(pid) ?? null : null;
      return at !== null && dirname(at) === realOf(above) && at !== realOf(kitDir);
    };
    if (sameProcess(rec, sys)) {
      if (elsewhere(rec.pid!)) continue;
      const port = managedPort(rec.port);
      return as("A server that deploy started runs from this kit folder.", `It has pid ${rec.pid}${port === null ? "" : ` and port ${port}`}. To stop it, in your own shell: ${nextLine(stopLine(run, dir, instanceOf(rec)))}\n${again}`, { pid: rec.pid, port });
    }
    if (typeof rec.pid !== "number" || !Number.isSafeInteger(rec.pid) || rec.pid <= 1 || sys.proc(rec.pid) !== null) continue;
    const workers = groupNow(rec, sys);
    if (workers === null) return as("The kit's server may still be stopping.", `Wait until it has ended. ${again}`);
    if (workers.length && !elsewhere(workers[0]!)) return as(`${stillRun(workers)} here: ${workers.join(", ")}.`, endThem(workers, "the same line"), { processes: workers });
  }
  return null;
}
const realOf = (path: string): string => { try { return realpathSync(path); } catch { return resolve(path); } };

/**
 * Refuse a start, reading only, while a kit deploy started for this run from this folder still runs (this run's record,
 * or the one record an older CLI kept for the whole folder when it names this run), or while another start of it is
 * under way. Run before the port is read, so the same start typed twice is told its kit runs, never that its port is
 * taken. Return the exact stale record that reserveRecord can clear.
 */
function refuseIfHeld(dir: string, run: string, stopDir: string | null, sys: StartSystem): string | null {
  const path = join(dir, deployRecord(run)), olderPath = join(dir, DEPLOY_RECORD);
  const held = sys.readRecord(path);
  if (held !== null && "foreign" in held) throw notOwn("started");
  const older = sys.readRecord(olderPath);
  for (const [r, at] of [[held, path], [older, olderPath]] as const) {
    const rec = r !== null && "text" in r ? recordOf(r.text, run) : null;
    if (rec && !otherBoot(rec, sys) && !sameSpace(rec, sys)) throw elsewhere("start", at);
    if (rec !== null && sameProcess(rec, sys)) {
      const port = managedPort(rec.port);
      throw new CliError("already_started", "A process started by deploy is still running for this run and folder.", "refused",
        `Nothing was started. The process has pid ${rec.pid}${port !== null ? ` and recorded port ${port}` : ""}. To stop it first, in your own shell: ${nextLine(stopLine(run, stopDir, instanceOf(rec)))}`,
        { data: { run, pid: rec.pid ?? null, port } });
    }
    if (rec && typeof rec.pid === "number" && Number.isSafeInteger(rec.pid) && rec.pid > 1 &&
        rec.boot_id === sys.bootId() && sys.proc(rec.pid) === null) {
      const workers = groupNow(rec, sys);
      if (workers === null) throw underWay(run, "The kit's workers may still be running.", "Wait for the kit to finish stopping before starting it again.");
      if (workers.length) throw underWay(run, `${stillRun(workers)} here: ${workers.join(", ")}.`, `Nothing was started. ${endThem(workers, "the same line")}`, workers);
    }
  }
  if (held === null) return null;
  const rec = recordOf(held.text, run);
  if (rec !== null && rec.state === "starting" && typeof rec.cli_pid === "number") {
    const cli = sys.proc(rec.cli_pid);
    if (cli !== null && rec.cli_start !== null && cli.start === rec.cli_start && sys.bootId() === rec.boot_id) {
      throw underWay(run, "Another start of this run's kit from this folder is under way, so nothing new was started.");
    }
  }
  return held.text;
}

/**
 * Take the run's record before anything is spawned, after refuseIfHeld read it again: a second start never takes over a
 * record whose kit serves. One whose process ended, or of another boot, is cleared first. The record is then made only
 * where nothing is. The reservation's text is returned: the pid is written only over it (writePrivate), so of two starts
 * that cleared one stale record at once, the one whose reservation was taken stops its own engine.
 */
function reserveRecord(dir: string, run: string, stopDir: string | null, sys: StartSystem, space?: string): string {
  const path = join(dir, deployRecord(run));
  const stale = refuseIfHeld(dir, run, stopDir, sys);
  if (stale !== null && !dropOwn(path, stale, sys)) throw underWay(run, "The kit's start record changed. Nothing was started.");
  const starting: Starting = { state: "starting", run, pid_space: space, cli_pid: process.pid, cli_start: sys.proc(process.pid)?.start ?? null, boot_id: sys.bootId(), started_utc: nowUtc() };
  const text = JSON.stringify(starting, null, 2);
  if (!sys.reserve(path, text)) throw underWay(run, "Another start of this run's kit from this folder took its record first, so nothing new was started.");
  return text;
}

/**
 * Remove the record at `path` only while it still holds `text`, this start's own reservation or record: a record another
 * start wrote there since is that start's, and stays.
 */
function dropOwn(path: string, text: string, sys: StartSystem): boolean {
  const held = sys.readRecord(path);
  if (held === null || !("text" in held) || held.text !== text) return false;
  sys.remove(path);
  return true;
}

/** Stop a child this start spawned and cannot keep track of. One already gone has nothing to stop. */
function halt(pid: number, sys: StartSystem): void {
  try {
    sys.stopGroup(pid);
  } catch {
    // already gone
  }
}

/**
 * `kitDir` is the kit folder itself (serve.sh, the log, the engine's folder). `recordDir` is the folder deploy was given,
 * where the record goes and --stop reads it, and `stopDir` the --dir its stop line names (null: deploy's own default).
 * `startLine` is deploy's own start line, as the person types it.
 */
export async function startKit(o: {
  id: string; kitDir: string; recordDir: string; stopDir: string | null; model: string; port: number | null; io: Io; serveLine: string | null;
  /** The kit's own health path (its manifest.json serve.health), asked on the port the kit starts on; null: the kit names none. */
  kitPort: number | null; healthPath?: string | null; startLine: string;
  /** The kit needs every GPU of this machine: it starts in place of what served there, which the person stopped, never beside it. */
  inPlace?: boolean;
  /** How long the kit gives its engine to answer its health address (its manifest.json serve.ready_s). */
  readyS?: number | null;
  /**
   * The kit's ops as its signed manifest names them (uk.ts ops), to read its loader's ON or OFF lines in the engine's log
   * once it answers; null when they do not read. Absent: the kit could not be opened, and the log is read the same way.
   */
  ops?: readonly KitOp[] | null;
  /** The engine build an optimized kit runs on ("vllm 0.11.0"): said once it is on, before an upgrade turns it off. */
  build?: string;
  /** The GPUs the kit needs, the line a refusal names, and --allow-unread-gpus: nothing starts on a GPU in use. */
  gpus?: { need: number; again: Next; allowUnread: boolean; vendor?: string };
  /** Local Check and saved verification only. Private starts repeat these on the first health answer. */
  recheck: () => Promise<void>;
  /** A private kit (kit check's data.private_model): its serve.sh takes only --port, and listens on 127.0.0.1 itself. */
  privateKit?: boolean;
  /**
   * A private kit's warm, once, after its verify passed: run here, once the start is sure to go on (a person's terminal,
   * free GPUs and a free port), right before the final check and the start. A refusal there starts nothing.
   */
  warm?: () => Promise<void>;
}, sys: StartSystem = REAL_SYSTEM): Promise<Result> {
  if (o.io.entry !== "shell") throw refuse("start_refused", "Starting a kit is a command in the person's own shell, never a tool call.", o.serveLine);
  // A person types --start --yes at a terminal of their own. A script, a coding agent and a terminal that an agent opened
  // get the exact line to hand to the person instead: the agent never starts their server itself.
  if (sys.person !== undefined && !sys.person(o.io)) {
    const line = o.startLine;
    if (editorTerminal(o.io, process.env)) throw new CliError("start_refused", INTERACTIVE.yes, "refused", line, { data: { line } });
    throw new CliError("start_refused", "Starting a kit needs the person at a terminal of their own, outside an editor or a coding agent.", "refused", `Nothing was started. Show the person this line to run in their own terminal: ${line}`, { data: { line } });
  }
  if (sys.platform !== "linux") throw refuse("start_refused", "deploy starts a kit on Linux only.", o.serveLine);
  // Root on a host starts nothing. Root inside a container (the stock engine images run so) starts, with the kit folder
  // and every folder above it root's and closed to other writers, and says so.
  const root = sys.isRoot();
  const inContainer = root && (sys.inContainer?.() ?? false);
  if (root && !inContainer) throw refuse("start_refused", "This runs as root on this machine, not inside a container, so deploy starts nothing.", o.serveLine);
  if (inContainer) {
    const open = sys.unsafeAbove?.(o.kitDir) ?? null;
    if (open !== null) {
      throw new CliError("kit_folder_unsafe", `${open} is not root's alone, so deploy starts nothing as root.`, "refused",
        "Nothing was started. As root inside a container, the kit folder and every folder above it must be root's, and no group or other user may write them.");
    }
  }
  const port = managedPort(o.port ?? o.kitPort);
  if (port === null) throw usage("--port takes a whole number from 1024 to 65535.");

  // A kit deploy started for this run that still serves holds its own port and GPUs: the same start typed again is told
  // so, before the GPU guard would read those GPUs as busy.
  refuseIfHeld(o.recordDir, o.id, o.stopDir, sys);
  const other = relatedStart(o.recordDir, o.kitDir, o.model, o.id, sys);
  // A separate explicit port and record can intentionally run another copy of the same kit.
  if (other && (other.process.port === port || other.process.port === null || o.port === null)) {
    const stop = nextLine(stopLine(o.id, other.dir, other.process.instance));
    throw new CliError("already_started", "This kit is already running.", "refused",
      `Nothing was started. To stop that kit in your own shell: ${stop}`,
      { data: { run: o.id, pid: other.process.pid, port: other.process.port } });
  }
  // Nothing starts on a GPU in use: the same guard warm and verify run. Fewer free GPUs than the kit needs is the
  // person's step (needs_free_gpu): they stop what serves there, then run the start they typed again. The guard may
  // answer later (it reads the GPUs first): it is awaited inside the try, so its refusal never gets past it.
  let checked: Pick<Report, "gpu" | "gpus"> | undefined;
  const guard = async (selection: Record<string, string | undefined> = process.env) => {
    if (o.gpus) {
      try {
        const now = await sys.guardGpus?.(o.gpus.need, o.gpus.again, o.gpus.allowUnread, o.gpus.vendor) || undefined;
        if (checked && now && selectionChanged(checked, now, selection)) throw refuse("start_refused", "The selected GPUs changed during preparation.", null);
        checked = now;
      } catch (e) {
        throw needsFreeGpu(e, { id: o.id, line: o.startLine });
      }
    }
  };
  const machineFree = async () => {
    await guard();
    if (!(await sys.portFree(port))) throw refuse("port_taken", `Port ${port} is taken here. deploy never stops a server: pick a free port with --port.`, null);
  };
  await machineFree();

  const serve = sys.readText(join(o.kitDir, PROGRAM_FILES.serve));
  if (serve === null) throw refuse("start_refused", "The kit's serve program is not in the kit folder.", null);
  if (LOGS_REQUESTS.test(serve)) throw refuse("start_refused", "The kit's serve program turns request logging on, so deploy starts nothing.", o.serveLine);

  // A warm can run up to an hour: a GPU or the port taken meanwhile is read again after it, right before the start.
  if (o.warm) {
    await o.warm();
    await machineFree();
  }
  const argv = o.privateKit ? ["sh", PROGRAM_FILES.serve, "--port", String(port)] : ["sh", PROGRAM_FILES.serve, "--host", "127.0.0.1", "--port", String(port)];
  const log = join(o.kitDir, SERVE_LOG);
  const base = await sys.serveEnv(o.kitDir, o.model);
  const env = checked ? gpuEnv(checked, base) : base;
  // Again, right before the start: every file as signed, and the kept verify for this very kit on this GPU.
  if (!o.privateKit) await o.recheck();
  const recordPath = join(o.recordDir, deployRecord(o.id));
  // The record is this start's before anything runs: no child is ever left that --stop could not find.
  const launch = randomBytes(16).toString("hex");
  // Where the system doesn't say which space of processes this is, the record leaves it out, as an older one does.
  const space = sys.pidSpace?.() ?? undefined;
  const reserved = reserveRecord(o.recordDir, o.id, o.stopDir, sys, space);
  let child: PendingStart | number;
  let logFrom: ReturnType<typeof logEnd> = null;
  let logCloseFailed = false;
  const folderBinding = sys.folderBinding ?? privateFolderBinding;
  let beforeLoad: string | null = null;
  try {
    // A private model can change while the launch is being reserved. Check the exact
    // kit and folder with the reservation held. A refusal releases only this start.
    if (o.privateKit) {
      beforeLoad = folderBinding(o.model);
      if (!beforeLoad) throw new CliError("start_refused", "The private model folder could not be confirmed.",
        "refused", "Nothing was started. Check the original folder and verify this kit again.");
      await o.recheck();
    }
    if (checked) await guard(env);
    child = sys.spawnDetached(argv, { cwd: o.kitDir, env, log,
      logOpened: (fd) => { logFrom = logEnd(log, fd); },
      logCloseFailed: () => { logCloseFailed = true; },
    });
  } catch (e) {
    dropOwn(recordPath, reserved, sys);
    throw e;
  }
  const pid = typeof child === "number" ? child : child.pid;
  const seen = sys.proc(pid);
  const boot = sys.bootId();
  // Gone at once, or not readable: it did not start, whatever the spawn said. A child still there is stopped, since its
  // record could not name it.
  if (seen === null || seen.session !== pid || boot === null) {
    if (typeof child !== "number") child.release(false);
    else if (seen?.session === pid) halt(pid, sys);
    dropOwn(recordPath, reserved, sys);
    throw new CliError("start_failed", boot !== null ? "The kit's engine did not start." : "The kit's engine was stopped: this machine's boot id could not be read, so --stop could not find it.",
      "machine", `Nothing keeps running. Its log${seen === null ? " says why" : ""}: ${log}`);
  }
  const record: Recorded = { selection: selectionOf(o.kitDir, o.model), launch, pid_space: space, pid, start: seen.start, boot_id: boot, session: seen.session, cmdline: argv.join(" "), port, started_utc: nowUtc(), run: o.id };
  const stop = stopLine(o.id, o.stopDir, instanceOf(record));
  const recordText = JSON.stringify(record, null, 2);
  try {
    sys.writePrivate(recordPath, recordText, reserved);
    if (typeof child !== "number") {
      const held = sys.readRecord(recordPath);
      if (!held || !("text" in held) || held.text !== recordText) throw notReserved();
      child.release(true);
    }
  } catch (e) {
    if (typeof child !== "number") child.release(false);
    else if (sameProcess(record, sys)) halt(pid, sys);
    // Another start took the record after this one reserved it: it is that start's, and stays.
    if ((e as { code?: unknown }).code === NOT_RESERVED) {
      throw underWay(o.id, "Another start of this run's kit from this folder took its record, so this start's engine was stopped.",
        "Nothing keeps running from this start. Wait for that start to end, then read what it printed.");
    }
    try {
      dropOwn(recordPath, reserved, sys);
    } catch {
      // the same refusal; the stop above is what matters
    }
    const reason = localWriteReason(e);
    if (reason === null) throw e;
    throw new CliError("local_write", "The kit's record could not be written, so its engine was stopped.", "machine",
      `Nothing keeps running. ${reason === "disk_full" ? "Free disk space" : "Make that folder writable by this user"}, then run the same line again: ${o.startLine}`, { data: { reason } });
  }
  besideRenewal(copy => copy.kit(pid, seen.start));
  // The kit's own health path on the port it starts on, never a path the CLI guesses: a kit that names none has no
  // address to ask, so when it serves is not known here. The process started; whether the engine serves is not read
  // here (it loads the model first): data.healthy stays null until its health address answers.
  const health = o.healthPath ? `http://127.0.0.1:${port}${o.healthPath}` : null;
  // The process may start well before serving. Ask its health address until the kit's own ready
  // time. An answer counts only while the child this start spawned still runs: once it ended, another server that took
  // the port meanwhile would answer too. One that ends is a failed start, never a check mark. A child that still runs
  // does not prove the answer is its own: a process that took the port before the engine bound it answers as well, and
  // the engine's log then says it could not bind.
  let healthy: boolean | null = null, unconfirmed = false;
  if (health !== null && sys.answers && sys.sleep) {
    const until = (o.readyS ?? 600) * 1000;
    if (!o.io.json) o.io.err(`Waiting for ${health} to answer (up to ${Math.round(until / 1000)} s)...`);
    // Both the HTTP look and the wait between looks count against the kit's ready time.
    const deadline = performance.now() + until;
    for (;;) {
      // Even after the last sleep, confirm that this child is still running. No late request.
      const answered = performance.now() < deadline && await sys.answers(health, { deadline });
      const now = sys.proc(pid);
      if (now === null || now.start !== seen.start) {
        // This start saw its first process alive one look ago, and Linux keeps the group's number while a member lives. So
        // what is left here is this start's own. Where another process has the number, or none is seen, nothing is signalled.
        if (now === null && groupNow(record, sys)?.length) halt(pid, sys);
        if (groupNow(record, sys)?.length === 0) dropOwn(recordPath, recordText, sys);
        throw new CliError("start_failed", "The kit's engine started, then ended before it answered.", "machine", `Its log says why: ${log}`, { data: { log, pid } });
      }
      const left = deadline - performance.now();
      if (left <= 0) break;
      if (answered) {
        if (o.privateKit) {
          // A first answer can arrive long after the original file check. A fresh
          // local read must still name that verified selection. Nothing is sent.
          let confirmed = false;
          try {
            await o.recheck();
            confirmed = beforeLoad !== null && folderBinding(o.model) === beforeLoad;
          } catch {
            // A pre-launch refusal can contain local names and say nothing started.
            // Neither belongs in a refusal after a child has actually started.
          }
          // Reading the selection yields. Reconfirm our own launch and process
          // before reporting it ready or attempting to clean up a failed launch.
          const held = sys.readRecord(recordPath);
          if (!held || !("text" in held) || held.text !== recordText || !sameProcess(record, sys)) {
            throw new CliError("start_failed", "The original launch could not be confirmed after loading.",
              "machine", "Keep traffic unchanged. Check the current process and launch record before continuing.");
          }
          if (!confirmed) {
            let ended = false;
            try {
              const result = await stopKit({ id: o.id, kitDir: o.recordDir, io: o.io, instance: instanceOf(record) }, sys);
              ended = !result.exit;
            } catch {
              // Do not retry against a new launch. A denied stop is not proof of an exit.
            }
            throw new CliError("start_failed", "The verified kit and model folder could not be confirmed after loading.",
              "machine", ended
                ? "The new process ended. Keep traffic unchanged. Check the original model folder and verify the kit again."
                : "Keep traffic unchanged. Check whether the new process is still running before verifying this kit again.");
          }
        }
        const after = sys.listener?.(port, pid, seen.start);
        // Only a listener that is seen to belong to somebody else speaks against the answer. One that this system doesn't show is no fact.
        if (after === false) {
          unconfirmed = true;
          healthy = false;
        } else healthy = true;
        break;
      }
      await sys.sleep(Math.min(2_000, Math.ceil(left)));
    }
    if (!unconfirmed && healthy === null) healthy = false;
  }
  // Once the engine answers, the kit's loader has said in its log whether the kit is on (on.ts): an engine build, a GPU or a
  // model the kit was not made for turns it off, and stock serves. "It answers" alone never reads as the kit's speed.
  // The two copies share one append log. In that case its messages cannot identify this launch.
  const seenOn = healthy === true ? readLog(log, o.ops ?? null, other ? null : logFrom) : null;
  const on: KitOn | null = logCloseFailed && seenOn?.on === true ? { on: null, why: null } : seenOn;
  const rootLine = inContainer ? ["Running as root inside a container."] : [];
  const where = o.inPlace === true ? "" : " beside your server,";
  const back = o.inPlace === true ? BACK.server : BACK.beside;
  const head = unconfirmed ? `Started the kit's process (pid ${pid}). Your server was not touched.` : healthy === true
    ? `✓ Started the kit's engine${where} on 127.0.0.1:${port} (pid ${pid}), and it answers. Your server was not touched.`
    : `Started the kit's engine${where} on 127.0.0.1:${port} (pid ${pid}). Your server was not touched.`;
  const routing = on?.part ? "Check which parts are active before moving traffic." : `Move your traffic to port ${port} when you are ready.`;
  const how = healthy === true
    ? on?.on === true ? `${kitOnText(on)} ${routing}${o.build ? ` ${upgradeDay(o.build)}` : ""}`
      : on?.on === false ? `${kitOnText(on)} Moving your traffic now gives you stock's speed, not the kit's: its log says why.`
      : `Whether the kit is on could not be read from its log yet. For an optimized kit, confirm it is on before moving traffic to port ${port}.`
    : unconfirmed ? `A server answered ${health}. Another process holds that port. Keep traffic unchanged.`
    : healthy === false ? `It is not answering ${health} yet. Check readiness. For an optimized kit, confirm it is on before moving traffic.`
    : health !== null ? `Wait for ${health} to answer. For an optimized kit, confirm it is on before moving traffic to port ${port}.`
    : "This kit names no health address, so when it serves is not known here. Check readiness. For an optimized kit, confirm it is on before moving traffic.";
  // The stop line is said, never a next step to run: once traffic is on the kit, stopping it stops the person's serving.
  return {
    command: "deploy",
    data: {
      state: "started", run: o.id, kit_dir: o.kitDir, pid, port, process: "started", healthy, health_url: health, log, stop_line: nextLine(stop), root_in_container: inContainer,
      ...(unconfirmed && { health_answered: true }),
      // Whether the kit is on in the engine that answers (on.ts): true, false (stock serves) or null (its log does not say).
      kit_on: on?.on ?? null, ...(on?.on === false ? { kit_off_why: on.why } : {}), ...(on?.part ? { kit_on_part: true } : {}), ...(o.build ? { engine_build: o.build } : {}), way_back: back,
    },
    text: [...rootLine, head, LOCAL_ONLY, how, `Its log: ${log}`, `To stop only this kit: ${nextLine(stop)}`, back].join("\n"),
  };
}

/**
 * Said before upgrade day, once the kit is on: the one engine build it runs on, what an upgrade does, and the way back.
 * The person's own serve line keeps their server up as stock on another build (kit/run.ts), and says so then too.
 */
export function upgradeDay(build: string): string {
  const engine = build.split(" ")[0]!;
  return `It runs only on ${build}: if ${engine} is upgraded on this machine the kit turns off and stock serves, at stock's speed, until ${build} is back.`;
}

/** How long --stop waits for the kit's engine to end after the signal. */
const STOP_WAIT_MS = 30_000;
/** How long it looks where the first process had already ended and nothing was signalled: workers may be about to end. */
const WORKERS_WAIT_MS = 5_000;

export async function stopKit(o: { id: string; kitDir: string; io: Io; instance?: string }, sys: StartSystem = REAL_SYSTEM): Promise<Result> {
  if (o.io.entry !== "shell") throw new CliError("start_refused", "Stopping a kit is a command in the person's own shell, never a tool call.", "refused", "Nothing was stopped.");
  // This run's own record, else the one an older CLI kept for the whole folder. Either counts only when it names this
  // run: a record of another run that shares the folder is never read as this one's. Only a record that is this user's
  // own file is read at all: one another user wrote, or a link, could name any process.
  let snapshot = "";
  const read = (path: string): (Partial<Recorded> & Partial<Starting>) | "foreign" | null => {
    const held = sys.readRecord(path);
    if (held === null) return null;
    if ("foreign" in held) return "foreign";
    snapshot = held.text;
    return recordOf(snapshot, o.id);
  };
  let path = join(o.kitDir, deployRecord(o.id));
  let rec = read(path);
  if (rec === null) {
    path = join(o.kitDir, DEPLOY_RECORD);
    rec = read(path);
  }
  // Status can find an older live record behind an ended per-run one. Only a bound Stop
  // may name it, and only by exact match. Manual Stop retains the original precedence.
  if (o.instance !== undefined && rec !== null && rec !== "foreign" && instanceOf(rec) !== o.instance) {
    const legacyPath = join(o.kitDir, DEPLOY_RECORD);
    const legacy = read(legacyPath);
    if (legacy !== null && legacy !== "foreign" && instanceOf(legacy) === o.instance) {
      path = legacyPath;
      rec = legacy;
    }
  }
  if (rec === "foreign") throw notOwn("stopped");
  if (rec && (sys.platform !== "linux" || (!otherBoot(rec, sys) && !sameSpace(rec, sys)))) throw elsewhere("stop", path);
  if (rec?.state === "starting") {
    throw new CliError("stop_refused", "The kit's start has no recorded engine yet.", "refused",
      "Nothing was stopped. Check the terminal where you started the kit before trying again.");
  }
  if (rec === null || typeof rec.pid !== "number" || !Number.isSafeInteger(rec.pid) || rec.pid <= 1) {
    throw new CliError("not_found", "deploy started nothing for this run in this folder that is still recorded.", "not_found", "Nothing was stopped.");
  }
  const changed = () => new CliError("stop_refused", "The saved Stop line no longer matches this start.", "refused",
    "Nothing was stopped. Check the current process and use the Stop line for the start you intend to end.");
  if (o.instance !== undefined && o.instance !== instanceOf(rec)) throw changed();
  const port = managedPort(rec.port);
  // The printed switch uses "Stop && stock". A successful signal alone must not run stock.
  // Keep the original process outcome even when another launch took its place during the wait.
  const finish = (state: "already_ended" | "stopped", text: string): Result => {
    const data = { state, run: o.id, pid: rec.pid, ...(state === "stopped" && { port }) };
    const removed = dropOwn(path, snapshot, sys);
    const live = removed && startedHere(o.kitDir, o.id, sys);
    if (!removed || (live && live.instance !== instanceOf(rec))) {
      return { command: "deploy", data: { ...data, record_changed: true }, exit: "refused",
        text: `The original process (pid ${rec.pid}) ended, but the local launch record changed. Check the current process before starting stock.` };
    }
    return { command: "deploy", data: { ...data, way_back: BACK.stopped }, text: `${text}\n${BACK.stopped}` };
  };
  const leader = sys.proc(rec.pid) !== null;
  if (!leader && groupNow(rec, sys)?.length === 0) {
    return finish("already_ended", `The kit's process (pid ${rec.pid}) had already ended. Nothing was stopped.`);
  }
  // The pid alone could be a new process that took the number: its start time, boot and session must match too.
  if (leader && !sameProcess(rec, sys)) {
    throw new CliError("stop_refused", "The process with that pid is not the one deploy started.", "refused", "Nothing was stopped. deploy never stops a process it did not start.");
  }
  // A concurrent restart must keep its own record, including during the wait below.
  const held = sys.readRecord(path);
  if (!held || !("text" in held) || held.text !== snapshot) throw changed();
  if (leader) {
    if (!sameProcess(rec, sys)) throw changed();
    try { sys.stopGroup(rec.pid); } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
    }
  }
  const ended = () => !sameProcess(rec, sys) && groupNow(rec, sys)?.length === 0;
  for (let waited = 0; sys.sleep && waited < (leader ? STOP_WAIT_MS : WORKERS_WAIT_MS) && !ended(); waited += 1000) await sys.sleep(1000);
  const running = sameProcess(rec, sys), workers = running ? [] : groupNow(rec, sys);
  if ((sys.sleep || sys.members) && (running || workers === null || workers.length)) {
    return { command: "deploy", data: { state: "stopping", run: o.id, pid: rec.pid, port, ...(workers?.length ? { processes: workers } : {}) }, exit: "network",
      text: workers === null ? "This computer could not confirm that all the kit's processes ended. Wait before starting stock. Confirm the original process has ended and the port is free."
        : running ? `The kit's engine (pid ${rec.pid}) is still running after ${STOP_WAIT_MS / 1000} s. Wait before starting stock. Confirm the original process has ended and the port is free.`
        : `The kit's first process (pid ${rec.pid}) has ended. ${stillRun(workers)}: ${workers.join(", ")}. Wait before starting stock. ${endThem(workers, "the same Stop line")}` };
  }
  return finish("stopped", `✓ Stopped the kit deploy started (pid ${rec.pid}${port === null ? "" : `, port ${port}`}). Your server was not touched.`);
}
