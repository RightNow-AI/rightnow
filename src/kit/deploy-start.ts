import { spawn } from "node:child_process";
import { chmodSync, closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import type { ErrorCode } from "../core/codes.ts";
import { CliError, usage } from "../core/errors.ts";
import { nextLine, nextStep, type Io, type Result } from "../core/output.ts";
import { servesKits } from "../core/agent.ts";
import { nowUtc } from "../trace/trace.ts";
import { openKit, stepEnv } from "./local.ts";
import { PROGRAM_FILES } from "./uk.ts";

/**
 * `rightnow deploy RUN --start --yes` and `--stop`: start a verified kit BESIDE the person's running server, and stop
 * only what deploy itself started. The conditions, each checked here in this order:
 *
 *  1. A command the person's own shell ran (io.entry "shell", set by src/main.ts in code). The MCP server sets "mcp",
 *     and its deploy tool has no start or yes argument at all. --start needs --yes typed with it.
 *  2. Linux, and not root: under root nothing starts and the line is given instead.
 *  3. Right before the start, the kit folder is checked again (signature and every file's sha256), and the kept verify
 *     must be verified for this very kit on this machine's GPU.
 *  4. The process is spawned from an argv array (never a shell string), bound to 127.0.0.1, on an integer port from 1024
 *     to 65535 that is free. Nothing new is fetched when the folder already opens to this run's kit, and the start line
 *     deploy prints always names such a folder (deploy.ts).
 *  5. Its log is written 0600 in the kit folder. A serve line that turns request logging on is refused: no prompt or
 *     answer is ever written.
 *  6. The pid, its start time and its command line are recorded (0600) in the folder deploy was given (a kit home, or
 *     the kit folder itself), in a file of this run's own, where --stop reads it. Two runs that share a folder never
 *     share a record. --stop ends the process only when all three still match: it never touches a process deploy did
 *     not start, and never the person's server.
 */

export const SERVE_LOG = ".rightnow-serve.log";
/** The record of the kit deploy started for one run, in the folder deploy was given. */
export const deployRecord = (run: string): string => `.rightnow-deploy-${run}.json`;
/** The one record an older CLI kept per folder. --stop still reads it, only when it names the same run. */
export const DEPLOY_RECORD = ".rightnow-deploy.json";

/**
 * What --stop matches on: the pid, its start time (stat field 22, which an exec does not change), the machine's boot id
 * (a pid and a start time repeat across boots) and its session (the spawn makes the kit a session leader, so session ==
 * pid). The command line is kept for the person to read only: serve.sh execs the engine, so it changes after the spawn.
 */
interface Recorded { pid: number; start: string; boot_id: string; session: number; cmdline: string; port: number; started_utc: string; run: string }

/** The few calls that touch this machine, so tests stand in for them. */
export interface StartSystem {
  platform: string;
  isRoot(): boolean;
  portFree(port: number): Promise<boolean>;
  readText(path: string): string | null;
  /** The engine's environment, exactly as kit serve gives it (stepEnv over the opened kit). */
  serveEnv(kitDir: string, model: string): Promise<Record<string, string>>;
  spawnDetached(argv: string[], o: { cwd: string; env: Record<string, string>; log: string }): number;
  proc(pid: number): { start: string; session: number; cmdline: string } | null;
  bootId(): string | null;
  stopGroup(pid: number): void;
  writePrivate(path: string, text: string): void;
  remove(path: string): void;
  /** Whether stdin is a terminal: a person typing. Absent reads as yes (a stand-in system that does not say). */
  stdinTty?(): boolean;
  /**
   * Whether a GPU driver's device file is on this machine (Linux: /dev/nvidiactl, /dev/kfd or /dev/dxg). A machine that
   * names itself Linux without one never pulls a kit: deploy refuses before anything is downloaded. Absent reads as yes
   * (a stand-in system that does not say), so tests that stand in the machine keep working.
   */
  gpuPresent?: () => boolean;
}

export const REAL_SYSTEM: StartSystem = {
  platform: process.platform,
  stdinTty: () => process.stdin.isTTY === true,
  gpuPresent: () => servesKits(),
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
  serveEnv: async (kitDir, model) => stepEnv(process.env, await openKit(kitDir), "serve", model),
  spawnDetached: (argv, o) => {
    const fd = openSync(o.log, "a", 0o600);
    try {
      chmodSync(o.log, 0o600);
      const child = spawn(argv[0]!, argv.slice(1), { cwd: o.cwd, env: o.env, detached: true, stdio: ["ignore", fd, fd] });
      child.unref();
      if (!child.pid) throw new CliError("start_failed", "The kit's engine did not start.", "machine", `Its log: ${o.log}`);
      return child.pid;
    } finally {
      closeSync(fd);
    }
  },
  proc: (pid) => {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      // The fields after the command name, which sits in parentheses and may hold spaces: the session is field 6 and
      // starttime field 22.
      const rest = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const start = rest[19];
      const session = Number(rest[3]);
      const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
      return start && Number.isInteger(session) ? { start, session, cmdline } : null;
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
  stopGroup: (pid) => process.kill(-pid, "SIGTERM"),
  writePrivate: (path, text) => {
    writeFileSync(path, text, { mode: 0o600 });
    chmodSync(path, 0o600);
  },
  remove: (path) => rmSync(path, { force: true }),
};

/** A serve program that turns per-request logging on would write prompts or answers into the log. */
const LOGS_REQUESTS = /--enable-log-requests\b|--log-requests\b|--enable-log-outputs\b|VLLM_DEBUG_LOG_API_SERVER_RESPONSE/;

/** The line that stops the kit: --dir names the folder its record is in, when deploy was given one. */
const stopLine = (id: string, dir: string | null) => nextStep(["deploy"], { name: "id", value: id }, { ...(dir !== null ? { dir } : {}), stop: true });

/** Refuse to start, and give the person the line to run themselves. */
function refuse(code: ErrorCode, message: string, line: string | null): CliError {
  return new CliError(code, message, "refused", line ? `Nothing was started. To start it yourself, in your own shell: ${line}` : "Nothing was started.");
}

/**
 * `kitDir` is the kit folder itself (serve.sh, the log, the engine's folder). `recordDir` is the folder deploy was given,
 * where the record goes and --stop reads it, and `stopDir` the --dir its stop line names (null: deploy's own default).
 * `startLine` is deploy's own start line, as the person types it.
 */
export async function startKit(o: {
  id: string; kitDir: string; recordDir: string; stopDir: string | null; model: string; port: number | null; io: Io; serveLine: string | null;
  kitPort: number | null; startLine: string;
  recheck: () => Promise<{ runId: string | null; gpuFits: boolean; verified: boolean; verifiedRunId: string | null }>;
}, sys: StartSystem = REAL_SYSTEM): Promise<Result> {
  if (o.io.entry !== "shell") throw refuse("start_refused", "Starting a kit is a command in the person's own shell, never a tool call.", o.serveLine);
  // A person types --start --yes at a terminal. A shell whose stdin is not a terminal (an agent's command tool, a
  // script) gets the exact line to hand to the person instead: the agent never starts their server itself.
  if (sys.stdinTty !== undefined && !sys.stdinTty()) {
    const line = o.startLine;
    throw new CliError("start_refused", "Starting a kit needs the person at a terminal: this shell has none.", "refused", `Nothing was started. Show the person this line to run in their own terminal: ${line}`, { data: { line } });
  }
  if (sys.platform !== "linux") throw refuse("start_refused", "deploy starts a kit on Linux only.", o.serveLine);
  if (sys.isRoot()) throw refuse("start_refused", "This runs as root, so deploy starts nothing.", o.serveLine);
  const port = o.port ?? o.kitPort;
  if (port === null || !Number.isInteger(port) || port < 1024 || port > 65535) throw usage("--port takes a whole number from 1024 to 65535.");

  // Again, right before the start: every file as signed, and the kept verify for this very kit on this GPU.
  const now = await o.recheck();
  if (!now.verified || now.runId !== o.id || now.verifiedRunId !== now.runId) throw refuse("start_refused", "The kept verify is not a verified verify of this kit.", o.serveLine);
  if (!now.gpuFits) throw refuse("start_refused", "This machine's GPU is not the one the kit was verified on.", o.serveLine);
  if (!(await sys.portFree(port))) throw refuse("port_taken", `Port ${port} is taken here. deploy never stops a server: pick a free port with --port.`, null);

  const serve = sys.readText(join(o.kitDir, PROGRAM_FILES.serve));
  if (serve === null) throw refuse("start_refused", "The kit's serve program is not in the kit folder.", null);
  if (LOGS_REQUESTS.test(serve)) throw refuse("start_refused", "The kit's serve program turns request logging on, so deploy starts nothing.", o.serveLine);

  const argv = ["sh", PROGRAM_FILES.serve, "--host", "127.0.0.1", "--port", String(port)];
  const log = join(o.kitDir, SERVE_LOG);
  const pid = sys.spawnDetached(argv, { cwd: o.kitDir, env: await sys.serveEnv(o.kitDir, o.model), log });
  const seen = sys.proc(pid);
  const boot = sys.bootId();
  // Gone at once, or not readable: it did not start, whatever the spawn said.
  if (seen === null || boot === null) throw new CliError("start_failed", "The kit's engine did not start.", "machine", `Its log says why: ${log}`);
  const record: Recorded = { pid, start: seen.start, boot_id: boot, session: seen.session, cmdline: seen.cmdline, port, started_utc: nowUtc(), run: o.id };
  sys.writePrivate(join(o.recordDir, deployRecord(o.id)), JSON.stringify(record, null, 2));
  const health = `http://127.0.0.1:${port}/health`;
  const stop = stopLine(o.id, o.stopDir);
  return {
    command: "deploy",
    data: { state: "started", run: o.id, kit_dir: o.kitDir, pid, port, health_url: health, log, stop_line: nextLine(stop) },
    text: [
      `✓ Started the kit beside your server, on 127.0.0.1:${port} (pid ${pid}). Your server was not touched.`,
      `When it answers at ${health}, move your traffic to port ${port}.`,
      `Its log: ${log}`,
      `To stop only this kit: ${nextLine(stop)}`,
    ].join("\n"),
    next: [stop],
  };
}

export async function stopKit(o: { id: string; kitDir: string; io: Io }, sys: StartSystem = REAL_SYSTEM): Promise<Result> {
  if (o.io.entry !== "shell") throw new CliError("start_refused", "Stopping a kit is a command in the person's own shell, never a tool call.", "refused", "Nothing was stopped.");
  // This run's own record, else the one an older CLI kept for the whole folder. Either counts only when it names this
  // run: a record of another run that shares the folder is never read as this one's.
  const read = (path: string): Recorded | null => {
    const raw = existsSync(path) ? sys.readText(path) : null;
    try {
      const r = raw === null ? null : (JSON.parse(raw) as Recorded | null);
      return r !== null && typeof r === "object" && r.run === o.id ? r : null;
    } catch {
      return null;
    }
  };
  let path = join(o.kitDir, deployRecord(o.id));
  let rec = read(path);
  if (rec === null) {
    path = join(o.kitDir, DEPLOY_RECORD);
    rec = read(path);
  }
  if (rec === null || !Number.isInteger(rec.pid) || rec.pid <= 1) {
    throw new CliError("not_found", "deploy started nothing for this run in this folder that is still recorded.", "not_found", "Nothing was stopped.");
  }
  const now = sys.proc(rec.pid);
  if (now === null) {
    sys.remove(path);
    return { command: "deploy", data: { state: "already_ended", run: o.id, pid: rec.pid }, text: `The kit's process (pid ${rec.pid}) had already ended. Nothing was stopped.` };
  }
  // The pid alone could be a new process that took the number: its start time and command line must match too.
  if (rec.start === "" || now.start !== rec.start || typeof rec.boot_id !== "string" || sys.bootId() !== rec.boot_id || now.session !== rec.pid) {
    throw new CliError("stop_refused", "The process with that pid is not the one deploy started.", "refused", "Nothing was stopped. deploy never stops a process it did not start.");
  }
  sys.stopGroup(rec.pid);
  sys.remove(path);
  return { command: "deploy", data: { state: "stopped", run: o.id, pid: rec.pid, port: rec.port }, text: `✓ Stopped the kit deploy started (pid ${rec.pid}, port ${rec.port}). Your server was not touched.` };
}
