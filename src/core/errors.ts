import type { ErrorCode } from "./codes.ts";
import type { Human, Next } from "./output.ts";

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
  /** Stopped from outside (Ctrl-C) while it followed or waited, never the run: 130, as a POSIX shell reports an interrupt. */
  stopped: 130,
} as const;

export type ExitName = keyof typeof EXIT;

export interface ErrorOpts {
  /** What to run next, as the command line and as the MCP tool call. */
  next?: Next[];
  /** The CLI's own reading for this failure (never a sentence a server wrote), printed as error.data. */
  data?: Record<string, unknown>;
  /** A step only a person can take before this works (sign in, pay), printed as human. */
  human?: Human;
}

export class CliError extends Error {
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
    this.data = opts.data;
    this.human = opts.human;
  }
}

export function usage(message: string, hint?: string): CliError {
  return new CliError("usage", message, "usage", hint);
}

/** The console's Optimizations page: every run of the workspace. A fault with no run at hand is reported there. */
export const OPTIMIZATIONS_PAGE = "https://www.rightnowai.co/dashboard/optimizations";

/** A run's own page in the console: its order, its payment, its kits and its verifies. */
export const runPage = (run: string) => `${OPTIMIZATIONS_PAGE}/${run}`;

/** Where a person reports what is RightNow's to fix: the run's own page, else the Optimizations page. */
const reportTo = (runId?: string | null) => (runId ? `report run ${runId} to RightNow (${runPage(runId)}).` : `report it to RightNow (${OPTIMIZATIONS_PAGE}).`);

/**
 * The hint for a fault that is not the person's or the agent's to fix: stop, and have the person report it. `when`
 * leads it, as in "If it repeats, stop and tell the person: ...".
 */
export function tellPerson(runId?: string | null, when?: string): string {
  return `${when ? `${when}, s` : "S"}top and tell the person: ${reportTo(runId)}`;
}

/** The same failure with the run id put into its tellPerson hint: for a fault found where the run id was not at hand. */
export function forRun(e: unknown, runId: string): unknown {
  const bare = reportTo();
  if (!(e instanceof CliError) || !e.hint?.includes(bare)) return e;
  return new CliError(e.code, e.message, e.exit, e.hint.replace(bare, reportTo(runId)), { next: e.next, data: e.data, human: e.human });
}

/** The file system's answers that mean this machine refused a write: a full disk, or a folder this user cannot write. */
export const LOCAL_WRITE_ERRNO = new Set(["ENOSPC", "EDQUOT", "EACCES", "EPERM", "EROFS", "ENOTDIR", "EISDIR"]);

/** System calls that read or reach a process, never write: the same answer from one of them is not a refused write. */
const NOT_A_WRITE = new Set(["read", "scandir", "opendir", "kill", "spawn", "uv_spawn", "connect", "listen"]);

/** Why this machine refused a write (error.data.reason of local_write), or null when `error` is not such a refusal. */
export function localWriteReason(error: unknown): "disk_full" | "not_writable" | null {
  const { code, syscall } = error instanceof Error ? (error as NodeJS.ErrnoException) : {};
  if (typeof code !== "string" || !LOCAL_WRITE_ERRNO.has(code)) return null;
  if (typeof syscall === "string" && NOT_A_WRITE.has(syscall)) return null;
  return code === "ENOSPC" || code === "EDQUOT" ? "disk_full" : "not_writable";
}

/** An unexpected error is reported by its type only: its message may carry a path or a value. */
export function describeUnexpected(error: unknown): CliError {
  if (error instanceof CliError) return error;
  // A write this machine refused is the person's to fix, never RightNow's: no path goes into the words or the data.
  const reason = localWriteReason(error);
  if (reason !== null) {
    const message = reason === "disk_full" ? "The disk is full, so the file could not be written." : "This user cannot write to the folder it needs.";
    // The sign-in's folder in the same words as the store's own refusals (auth/store.ts privateFolderHint).
    const home = process.platform === "win32" ? "your profile" : "your home folder";
    const hint = `Free disk space, or name a folder this user can write (--dir for a kit, --out for a file). For the sign-in, set RIGHTNOW_CONFIG_DIR to the full path of a new folder in ${home} that only rightnow uses. Then run the same command again.`;
    return new CliError("local_write", message, "machine", hint, { data: { reason } });
  }
  const kind = error instanceof Error ? error.name : typeof error;
  return new CliError("internal", `Something unexpected failed (${kind}).`, "failed", `Run the command again. ${tellPerson(null, "If it fails again")}`);
}
