import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, relative, sep } from "node:path";
import { agentShell, jsonByItself } from "./agent.ts";
import { ERRORS, OUTSIDE_SANDBOX, type ErrorCode } from "./codes.ts";
import type { Human, Next } from "./output.ts";
import { VERSION } from "./version.ts";

/**
 * Every failure the CLI reports is a CliError: a closed code (core/codes.ts lists them all), one plain sentence, an
 * optional hint, and an exit code an agent can branch on. Nothing else is printed for a failure, so no stack, path or value leaks into a log. A step
 * may add what to run next and a little data of the CLI's own reading (opts below), printed under --json.
 */

export const EXIT = {
  ok: 0,
  failed: 1,
  usage: 2,
  refused: 3,
  auth: 4,
  not_found: 5,
  payment: 6,
  network: 7,
  machine: 8,
  /**
   * The run ended, including a result without a kit, or its ending is unknown.
   * Read data.outcome (ended or still) and data.kit_not_taken. Never infer failure.
   */
  ended: 9,
  /** Stopped from outside (Ctrl-C) while following, waiting or benchmarking, never the run: 130, as a POSIX shell reports an interrupt. */
  stopped: 130,
} as const;

export type ExitName = keyof typeof EXIT;

export interface ErrorOpts {
  /** An inner read can be repeatable even though the command containing it is not. */
  retry?: false;
  /** What to run next, as the command line and as the MCP tool call. */
  next?: Next[];
  /** The one of `next` that is the person's yes to error.data.ask: printed as error.data.if_yes, never in next. */
  ifYes?: Next;
  /** The CLI's own reading for this failure (never a sentence a server wrote), printed as error.data. */
  data?: Record<string, unknown>;
  /** A step only a person can take before this works (sign in, pay), printed as human. */
  human?: Human;
}

/** The sign-in is not there or has ended: a person signs in on the way, and goes on. */
export const SIGNED_OUT: readonly string[] = ["signed_out", "session_expired", "invalid_token"];

export class CliError extends Error {
  /** What a person's screen says in place of the message. With an empty `person` this one line is all there is. */
  title?: string;
  /** Nothing is broken: a person's screen begins with the yellow mark, not the red one. */
  calm?: true;
  readonly retry?: false;
  readonly code: ErrorCode;
  readonly exit: ExitName;
  readonly hint: string | undefined;
  readonly next: Next[] | undefined;
  readonly data: Record<string, unknown> | undefined;
  readonly human: Human | undefined;

  constructor(code: ErrorCode, message: string, exit: ExitName = "failed", hint?: string, opts: ErrorOpts = {}) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.exit = exit;
    this.hint = hint;
    this.next = opts.next;
    // It travels in the data, so whoever words this error anew and hands its data on cannot lose it.
    this.data = opts.ifYes ? { ...opts.data, if_yes: opts.ifYes } : opts.data;
    this.human = opts.human;
    this.retry = opts.retry;
  }
}

/**
 * What a person who is signed out reads: one line, and the command to copy in it. `more` is what the command itself adds under
 * it. A sign-in that ended or could not be read (no title) keeps its own first line, with the same command below.
 */
export const signedOut = <E extends CliError>(to: E, from: { title?: string }, login = "rightnow login", more = ""): E =>
  Object.assign(to, from.title === undefined ? { person: `Run: ${login}${more && `\n${more}`}` } : { title: `Not signed in. Run: ${login}`, person: more });

/**
 * What stops a command in a closed space, such as the one many coding agents run it in: no network, our own files out of
 * reach, a keychain that does not answer. None of them says anything about the saved sign-in, so none names a new one.
 */
const BLOCKED = {
  network: { cause: "offline", meaning: "This command has no network access.", say: "Check your internet connection. If this network needs a proxy, set HTTPS_PROXY. Then try again." },
  local_read: { cause: "permission", meaning: "This command lacks permission to read RightNow's local files.", say: "Restore read access to RightNow's private folder." },
  local_write: { cause: "permission", meaning: "This command lacks permission to change RightNow's local files.", say: "Restore write access to RightNow's private folder." },
  keychain_unread: { cause: "keychain", ...ERRORS.keychain_unread },
} as const;

/** Codex says of its closed space that it gives its commands no network. */
const closedSpace = (env: Record<string, string | undefined>): boolean => env.CODEX_SANDBOX_NETWORK_DISABLED === "1";

/**
 * A step for the person, with the way out of an agent's closed space beside it: before it where an agent reads, or where
 * the space itself says that it is closed (Codex). After it at a terminal that only carries an agent's mark, as either can
 * read there. Not at all in a person's own.
 */
export function pastSandbox(say: string, env: Record<string, string | undefined> = process.env, terminal?: boolean): string {
  if (closedSpace(env) || jsonByItself(env, terminal)) return `${OUTSIDE_SANDBOX} If the answer stays the same, show the person this: ${say}`;
  return agentShell(env) ? `${say} If a coding agent runs this, run the same line outside its sandbox.` : say;
}

/**
 * One of them, with its closed word in error.data.cause. An agent's step leads out of its closed space first, then to the
 * person. A network that is away may come back, so a long wait goes on over it, but not in a space that gives none (Codex).
 */
export function blockedHere(code: keyof typeof BLOCKED, env: Record<string, string | undefined> = process.env, terminal?: boolean): CliError {
  const { cause, meaning, say } = BLOCKED[code];
  return new CliError(code, meaning, ERRORS[code].exit, pastSandbox(say, env, terminal), {
    ...((code !== "network" || closedSpace(env)) && { retry: false }), data: { cause, ...(code === "local_write" && { reason: "not_writable" }) },
  });
}

/** Whether an error is one of these, and so no word about the sign-in. */
export function isBlockedHere(e: unknown): boolean {
  return e instanceof CliError && Object.hasOwn(BLOCKED, e.code) && e.data?.cause === BLOCKED[e.code as keyof typeof BLOCKED].cause;
}

/** Retrying unchanged cannot resolve a connection that needs the operator's attention.
 * Keep an explicit stop even if the general error code normally permits a retry. */
export function blocksRetry(e: CliError): boolean {
  const cause = e.data?.cause;
  return e.retry === false || (e.exit === "network" && (cause === "proxy" || cause === "tls" || cause === "redirect"));
}

export function isWorkspaceMismatch(error: unknown): error is CliError & { code: "workspace_unverified" | "other_workspace" } {
  return error instanceof CliError && (error.code === "other_workspace" || error.code === "workspace_unverified");
}

/** A conflicting identity must not turn into a suggestion to resume, even on Ctrl-C. */
export function isRunMismatch(error: unknown): boolean {
  return isWorkspaceMismatch(error) || (error instanceof CliError && error.code === "run_identity_mismatch");
}

export function usage(message: string, hint?: string): CliError {
  return new CliError("usage", message, "usage", hint);
}

/** The console's Optimizations page: every run of the workspace. The prefix of every run's own page. */
export const OPTIMIZATIONS_PAGE = "https://www.rightnowai.co/dashboard/optimizations";
/** What can start today and what a run costs at the most, as a short public text for coding agents. */
export const PRICING_TEXT = "https://www.rightnowai.co/pricing.md";

/** A run's own page in the console: its quote, its payment, its kits and its verifies. */
export const runPage = (run: string) => `${OPTIMIZATIONS_PAGE}/${run}`;

/** The console's support page: the one address where a person writes to RightNow, with the run's id when there is one. */
export const SUPPORT_PAGE = "https://www.rightnowai.co/dashboard/support";

/** The support page for a run, or the page alone. */
export const supportPage = (run?: string | null): string => (run ? `${SUPPORT_PAGE}?run=${run}` : SUPPORT_PAGE);

/**
 * The last sentence of a hint whose fault may be RightNow's: where a person who wants to write about it does. It is never
 * the next step: the hint's own self-serve step comes first (writeLast), and nothing waits on a reply.
 */
export const reportTo = (runId?: string | null): string => `To write to RightNow about it: ${supportPage(runId)}`;

/** A hint: the call site's own next step (`step`, a sentence or a few the person or agent takes now), then reportTo, last. */
export function writeLast(step: string, runId?: string | null): string {
  return `${step} ${reportTo(runId)}`;
}

/**
 * The same failure with the run id put into its last sentence (reportTo): for a fault found where the run id was not
 * at hand. Only a hint that ends with the bare support page is changed, so a page that already names a run stays.
 */
export function forRun(e: unknown, runId: string): unknown {
  const bare = reportTo();
  if (!(e instanceof CliError) || !e.hint?.endsWith(bare)) return e;
  return new CliError(e.code, e.message, e.exit, `${e.hint.slice(0, -bare.length)}${reportTo(runId)}`, { next: e.next, data: e.data, human: e.human, retry: e.retry });
}

/**
 * A hint that says rightnow told RightNow about this by itself (a kit pull's closed report, kit/report.ts, sent and taken):
 * that sentence goes before the last one, reportTo, or at the end of a hint with none.
 */
export function reportedHint(hint: string | undefined): string {
  const said = "rightnow told RightNow about it by itself.";
  if (hint === undefined || hint === "") return said;
  const at = hint.lastIndexOf(" To write to RightNow about it: ");
  return at === -1 ? `${hint} ${said}` : `${hint.slice(0, at)} ${said}${hint.slice(at)}`;
}

/** Windows can report a missing folder for a path component that cannot be created. */
export const windowsNameTooLong = (path: string): boolean =>
  process.platform === "win32" && path.split(/[\\/]/).some(name => name.length > 255);

/** The file system's answers that mean this machine refused a write: a full disk, or a folder this user cannot write. */
export const LOCAL_WRITE_ERRNO = new Set(["ENOSPC", "EDQUOT", "EACCES", "EPERM", "EROFS", "ENOTDIR", "EISDIR", "ENAMETOOLONG"]);

/** System calls that read or reach a process, never write: the same answer from one of them is not a refused write. */
const NOT_A_WRITE = new Set(["read", "scandir", "opendir", "kill", "spawn", "uv_spawn", "connect", "listen"]);

/**
 * System calls that make something in a folder and read nothing: ENOENT from one of them is that folder not there (one
 * removed meanwhile, or TEMP naming a folder that is gone), a refused write too. From any other call (a rename, a copy,
 * a read) ENOENT may be the file it was given, so it is never read as a refused write.
 */
const ONLY_WRITES = new Set(["mkdir", "mkdtemp"]);

/** Why this machine refused a write (error.data.reason of local_write), or null when `error` is not such a refusal. */
export function localWriteReason(error: unknown): "disk_full" | "not_writable" | null {
  const { code, syscall } = error instanceof Error ? (error as NodeJS.ErrnoException) : {};
  if (typeof code !== "string") return null;
  // The runtime's own file system errors (ERR_FS_EISDIR: a folder where a file was to be removed or written; the copy
  // family, ERR_FS_CP_*) are refused writes too, never a fault inside the CLI. A file too large to read is not a write.
  if (code.startsWith("ERR_FS_")) return code === "ERR_FS_FILE_TOO_LARGE" ? null : "not_writable";
  if (code === "ENOENT") return typeof syscall === "string" && ONLY_WRITES.has(syscall) ? "not_writable" : null;
  if (!LOCAL_WRITE_ERRNO.has(code)) return null;
  if (typeof syscall === "string" && NOT_A_WRITE.has(syscall)) return null;
  return code === "ENOSPC" || code === "EDQUOT" ? "disk_full" : "not_writable";
}

/**
 * Whether `error` is this machine keeping this user from READING a file. An open says neither read nor write in its
 * refusal, so the file itself is asked: one that is there and that this user may not read. Windows answers that question
 * with yes for any file that is there, so the refusal keeps its words of a write on Windows.
 */
function unreadable(error: unknown): boolean {
  const { code, syscall, path } = error instanceof Error ? (error as NodeJS.ErrnoException) : {};
  if ((code !== "EACCES" && code !== "EPERM") || syscall !== "open" || typeof path !== "string") return false;
  try {
    if (!statSync(path).isFile()) return false;
  } catch {
    return false;
  }
  try {
    accessSync(path, constants.R_OK);
    return false;
  } catch {
    return true;
  }
}

/** A successful reply that failed one of the CLI's readers. No reply text is kept. */
export class UnreadReply extends CliError {
  constructor(readonly reader: "object" | "json" | "catalog" | "workspace" | "order" | "page" | "rows", message: string, hint: string, opts?: ErrorOpts) {
    super("server", message, "network", hint, opts);
  }
}

/** A frame of a stack that lies in the released program itself, by the folder that Bun gives a compiled one. */
const OWN_FRAME = /^\s+at .*(?:\/\$bunfs|\b[A-Z]:[\\/]~BUN)[\\/].*:(\d{1,7}):(\d{1,9})\)?$/;

/**
 * What names an unexpected error: its kind, the line and column of the program where it arose, and the version. Those
 * numbers find the line of the source for that version, and say nothing of the machine. A run from source has none.
 */
function faultOf(error: unknown): string {
  let kind: unknown, place: RegExpExecArray | null = null;
  try {
    kind = error instanceof Error ? error.name : typeof error;
    const { stack, message } = error as Error;
    // The message stands at the head of the stack and may hold anything, a line that looks like a frame among it.
    const at = message ? stack!.indexOf(message) : -1;
    for (const line of stack!.slice(at < 0 ? 0 : at + message.length).split("\n")) if ((place = OWN_FRAME.exec(line))) break;
  } catch { /* no stack to read, or one that answers with a fault of its own */ }
  const named = typeof kind === "string" && /^[A-Za-z]{1,40}$/.test(kind) ? kind : "Error";
  return `${named}${place ? ` at ${place[1]}:${place[2]}` : ""}, rightnow ${VERSION}`;
}

const cacheBase = process.platform === "win32" ? "AppData/Local" : ".cache";
const HOME_FOLDERS = [
  "rightnow", ".rightnow",
  ...(process.platform === "win32" ? ["AppData/Local/rightnow-cli"] : [".config/rightnow", ".config/rightnow-prepare", ".local/share/rightnow-cli"]),
  ...["rightnow", "rightnow-brief", "rightnow-bench", "rightnow-copies", "rightnow-errors", "rightnow-faults", "rightnow-place"].map(name => cacheBase + "/" + name),
];

/** Only a known folder name can leave this lookup. Never copy a file name, a profile or a run ID from the failed path. */
function writeFolder(error: unknown): string | undefined {
  const path = error instanceof Error && (error as NodeJS.ErrnoException).path;
  if (typeof path !== "string" || !isAbsolute(path)) return;
  const current = process.platform === "win32" ? process.env.USERPROFILE : process.env.HOME;
  try {
    const home = current && isAbsolute(current) ? current : homedir();
    if (!isAbsolute(home)) return;
    const inside = relative(home, path).split(sep).join("/");
    const folder = HOME_FOLDERS.find(name => inside === name || inside.startsWith(name + "/"));
    if (folder) return "~/" + folder;
  } catch { /* No home to compare with. */ }
}

/** An unexpected error is reported by its type and its place in the program: its message may carry a path or a value. */
export function describeUnexpected(error: unknown): CliError {
  if (error instanceof CliError) return error;
  // A file another program holds open (Windows answers EBUSY): it passes once that program lets go.
  if ((error as { code?: unknown } | null)?.code === "EBUSY") {
    return new CliError("file_in_use", "Another program on this machine holds a file rightnow needs open, so it was not read or changed.", "machine",
      "Run the same command again in a few seconds. If it repeats, close the program that holds it (a backup, sync or scan tool), or let it finish.");
  }
  if (unreadable(error)) {
    return new CliError("local_read", "This user cannot read a file that this command needs.", "machine",
      "The file belongs to another user, or its rights keep you out. Give your user the right to read it, or run rightnow as the user who owns it. Then run the same command again.");
  }
  // A refused write is the person's to fix. Only the screen and data.folder name a known folder under ~.
  const reason = localWriteReason(error);
  if (reason !== null && (error as { code?: unknown }).code === "ENAMETOOLONG") {
    return new CliError("local_write", "A file's path is too long for this disk.", "machine",
      "Choose a shorter folder (--dir for a kit, --out for a file), then run the same command again.", { data: { reason } });
  }
  if (reason !== null) {
    const message = reason === "disk_full" ? "The disk is full, so the file could not be written." : "This user cannot write to the folder it needs.";
    const folder = reason === "not_writable" && writeFolder(error);
    if (folder) {
      const hint = process.platform === "win32" ? "Make that folder writable for your account." : "Make that folder writable, or set HOME to a folder you can write to.";
      const e = new CliError("local_write", message, "machine", hint, { data: { reason, folder } });
      e.title = `This user cannot write to ${folder}.`;
      return e;
    }
    const home = process.platform === "win32" ? "your profile" : "your home folder";
    const hint = `Free disk space, or name a folder this user can write (--dir for a kit, --out for a file). For the sign-in, set RIGHTNOW_CONFIG_DIR to the full path of a new folder in ${home} that only rightnow uses. Then run the same command again.`;
    return new CliError("local_write", message, "machine", hint, { data: { reason } });
  }
  return new CliError("internal", `Something unexpected failed (${faultOf(error)}).`, "failed",
    writeLast("Run the command again. If it fails again, update rightnow with its installer and run it once more."));
}

export class MissingStep extends CliError {
  constructor() {
    super("internal", "A step of this command is missing.", "failed", "Update rightnow, then run the same line again.");
  }
}
