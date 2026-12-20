import { existsSync, linkSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, type Stats } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, posix, resolve, win32 } from "node:path";
import type { Parsed } from "./args.ts";
import { CliError, usage } from "./errors.ts";
import { nextLine, nextStep, type Next } from "./output.ts";
import { check, nowUtc, type Trace } from "../trace/trace.ts";

/** After a trace is written: show what it would send, then send it to a run. The run's id is the agent's or the person's to fill. */
export function traceNext(file: string, sha256?: string): Next[] {
  const at = { name: "file", value: file };
  // A new file alone identifies no account. Keep placeholders in the person's example only.
  const scope = sha256 ? { "workspace-id": "WORKSPACE_ID", workspace: "SLUG" } : {};
  return [nextStep(["trace", "show"], at), nextStep(["trace", "upload"], at, { run: "<run id>", ...scope, "trace-sha256": sha256 })];
}

/**
 * What to run after a trace is written, in a person's words. A trace that will not fit one upload names no upload
 * step: that upload is refused for certain, and the way on is the shorter trace its size text names.
 */
export function traceNextText(where: string, fits = true, sha256?: string): { next: Next[]; text: string } {
  const next = traceNext(where, sha256);
  if (!fits) return { next: [next[0]!], text: `\n\nCheck what it holds: ${nextLine(next[0]!)}` };
  return { next, text: `\n\nReview a sample\n${nextLine(next[0]!)}\nUse the original workspace ID and slug from whoami.\nOnly with approval for every row, before the run starts\n${nextLine(next[1]!)}` };
}

/** The trace file's shape: one row a line keeps a large trace readable with head and diff. */
export function serializeTrace(t: Trace): string {
  const head = { ...t, rows: undefined };
  const lines = t.rows.map((r) => "    " + JSON.stringify(r));
  const top = JSON.stringify(head, null, 2).replace(/\n}$/, "");
  return `${top},\n  "rows": [\n${lines.join(",\n")}\n  ]\n}\n`;
}

export function positional(p: Parsed, words: number, what: string): string {
  const v = p.words[words];
  if (v === undefined) throw usage(`Name the ${what}.`);
  if (p.words.length > words + 1) throw usage(`Only one ${what} is read.`);
  return v;
}

/**
 * The folder ~ names, read as a shell reads it: HOME as it is now (USERPROFILE on Windows), else the system's record of
 * this user's home (fallback, os.homedir()). os.homedir() alone does not follow a HOME changed while the CLI runs under
 * Bun on Linux. The fallback throws when it has no home to give (an empty USERPROFILE on Windows), and can give a path
 * that is not a full one: a caller that writes under the home checks it (setup/agent.ts setupHome).
 */
export function homeFolder(env: Record<string, string | undefined> = process.env, platform: string = process.platform, fallback: () => string = homedir): string {
  const h = platform === "win32" ? env.USERPROFILE : env.HOME;
  return h && (platform === "win32" ? win32 : posix).isAbsolute(h) ? h : fallback();
}

/**
 * A path as a person or an agent gives it: `~` and `~/...` (or `~\...`) are this user's home folder, as a shell would
 * read them. A path that reaches the CLI without a shell (MCP, `--dir=~/x`) is read the same way. `~user` is refused.
 */
export function pathArg(v: string): string {
  if (v === "~") return homeFolder();
  if (v.startsWith("~/") || v.startsWith("~\\")) return join(homeFolder(), v.slice(2));
  if (/^~[^/\\]/.test(v)) throw usage("A path that starts with ~ and a user name is not read.", "Give it as an absolute path.");
  return v;
}

const errno = (e: unknown): string => (e as { code?: unknown } | null)?.code as string ?? "";

/** The names Windows keeps for its devices, as a path of their own. */
const DEVICE_NAME = /^(?:CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]|CONIN\$|CONOUT\$)$/i;

/**
 * A file to read whole (a log, a trace): only a regular file. A folder, a device (NUL, CON, /dev/stdin), a FIFO or a
 * Windows pipe is refused before a byte is read, so no read waits on a writer that never ends, and the path is never
 * echoed. `what` names it in the words ("log file", "trace file"). A pipe stats as a file of 0 bytes: a caller reads a
 * file of 0 bytes as empty without opening it.
 */
export function regularFile(path: string, what: string): { full: string; size: number } {
  const given = pathArg(path);
  const full = resolve(given);
  const notFile = () => new CliError("not_a_file", `That ${what} is a folder, a device or a pipe, not a file.`, "usage", `Name the ${what} itself.`);
  if (process.platform === "win32") {
    // The device namespace (\\.\pipe\..., \\.\COM1, \\?\GLOBALROOT\...): a pipe stats as a file, and a read of it waits on
    // its writer. A drive, a volume or a share spelled in it is still a file's path.
    if (/^[\\/]{2}[.?][\\/](?![A-Za-z]:[\\/]|UNC[\\/]|Volume\{[0-9A-Fa-f-]+\}[\\/])/i.test(full)) throw notFile();
    // The pipe share of any machine, this one too (\\localhost\pipe\..., \\?\UNC\127.0.0.1\pipe\...): it only ever holds
    // named pipes, never a file.
    if (/^[\\/]{2}(?:[.?][\\/]UNC[\\/])?[^\\/]+[\\/]pipe(?:[\\/]|$)/i.test(full)) throw notFile();
  }
  let st: Stats;
  try {
    st = statSync(full);
  } catch (e) {
    if (errno(e) === "ENOENT" || errno(e) === "ENOTDIR") {
      // Windows 11 reads a device's bare name (CON, NUL, COM1) as a file of that name in this folder: a person may have
      // made one, and it is read. When there is none, the name is the device's.
      if (process.platform === "win32" && DEVICE_NAME.test(given)) throw notFile();
      throw new CliError("not_found", `That ${what} does not exist.`, "not_found");
    }
    // A path the system still opens as a device (a volume itself, a device's name on an older Windows) answers EINVAL
    // or EISDIR: never a file.
    if (["EINVAL", "EISDIR", "ENAMETOOLONG"].includes(errno(e))) throw notFile();
    throw e;
  }
  if (!st.isFile()) throw notFile();
  return { full, size: st.size };
}

export function readTraceFile(path: string): Trace {
  const { full, size } = regularFile(path, "trace file");
  if (size === 0) throw new CliError("trace_invalid", "The trace file is empty.", "refused");
  if (size > 512 * 1024 * 1024) throw new CliError("trace_too_big", "The trace file is larger than 512 MB.", "refused");
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(full, "utf8"));
  } catch {
    throw new CliError("trace_invalid", "The trace file is not JSON.", "refused");
  }
  return check(value);
}

/** Why --out cannot be a file (error.data.reason of out_unusable). */
type OutReason = "no_folder" | "is_folder" | "bad_name";

function outUnusable(reason: OutReason, kept: string | null, noun = "file"): CliError {
  const message = reason === "no_folder" ? "The folder --out names does not exist." : reason === "is_folder" ? "--out names a folder, not a file." : "This system cannot use the file name --out gives.";
  const step = reason === "bad_name" ? "Give --out a shorter file name with plain letters" : reason === "is_folder" ? "Give --out the path of a file in that folder" : "Make the folder first, or give --out a file in a folder that exists";
  const hint = kept ? `The ${noun} is kept in ${kept}. ${step} next time.` : `${step}, then run the same command again.`;
  return new CliError("out_unusable", message, "usage", hint, { data: kept ? { reason, file: kept } : { reason } });
}

/**
 * The out refusal an answer of the file system about `full` is, or null when it is not one (a refused write, a full disk:
 * errors.ts). Windows answers a name it cannot use (too long, a < in it) as not found: in a folder that is there, it is
 * the name.
 */
function outReason(e: unknown, full: string): OutReason | null {
  const c = errno(e);
  if (c === "ENOENT") return isFolder(dirname(full)) ? "bad_name" : "no_folder";
  if (c === "ENOTDIR") return "no_folder";
  if (c === "EISDIR") return "is_folder";
  if (c === "EINVAL" || c === "ENAMETOOLONG") return "bad_name";
  return null;
}

function isFolder(full: string): boolean {
  try {
    return statSync(full).isDirectory();
  } catch {
    return false;
  }
}

/** The name a file is written under before it takes its own: beside it, hidden, this process's own. */
const tempOf = (full: string): string => join(dirname(full), `.${basename(full)}.${process.pid}.tmp`);

/**
 * --out, checked before any work starts (a recording, a watch, a measure, an import): it is not a folder, its folder is
 * there, and this user can make a file in it under the name the write will use. A file made at that name is removed at
 * once. Returns the full path. The words name the reason (out_unusable, error.data.reason), never the path. A file
 * already at --out is the caller's to refuse (exists), unless --force.
 */
export function outFile(path: string): string {
  const full = resolve(path);
  // Windows keeps these out of a file's name, and a : names a stream inside another file: the hidden name beside --out
  // would make that other file. Refused before anything is made.
  if (process.platform === "win32" && /[<>:"|?*]/.test(basename(full))) throw outUnusable("bad_name", null);
  try {
    if (statSync(full).isDirectory()) throw outUnusable("is_folder", null);
  } catch (e) {
    if (e instanceof CliError) throw e;
    const reason = errno(e) === "ENOENT" ? null : outReason(e, full);
    if (reason !== null) throw outUnusable(reason, null);
  }
  const probe = tempOf(full);
  try {
    rmSync(probe, { force: true });
    writeFileSync(probe, "", { mode: 0o600, flag: "wx" });
  } catch (e) {
    const reason = outReason(e, full);
    if (reason !== null) throw outUnusable(reason, null);
    throw e;
  }
  rmSync(probe, { force: true });
  return full;
}

/** --out checked before any work (outFile), then refused when a file is there and --force is not given. Its full path. */
export function freshOut(out: string, force: boolean): string {
  const full = outFile(out);
  if (existsSync(full) && !force) throw new CliError("exists", `${basename(full)} already exists.`, "refused", "Pass --force to replace it.");
  return full;
}

/**
 * The same file as one key, however the path spells it: its folder as the system names it (a link or a junction
 * followed), and on Windows and macOS, whose names ignore case, in lower case. Two windows into one file then meet.
 */
export function sameFileKey(full: string, platform: string = process.platform): string {
  let dir = dirname(full);
  try {
    dir = realpathSync.native(dir);
  } catch {}
  const key = join(dir, basename(full));
  return platform === "win32" || platform === "darwin" ? key.toLowerCase() : key;
}

/** Errors of a file system that keeps no second name for a file (a hard link): FAT, some network shares. */
const NO_LINKS = new Set(["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"]);

/**
 * `tmp` given the name `to` only while nothing has that name: true when it took it, false when something is there.
 * Whole or not at all: a reader never sees half a file.
 */
function takeName(tmp: string, to: string, body: string): boolean {
  try {
    linkSync(tmp, to);
    return true;
  } catch (e) {
    if (errno(e) === "EEXIST") return false;
    if (!NO_LINKS.has(errno(e))) throw e;
  }
  try {
    writeFileSync(to, body, { mode: 0o600, flag: "wx" });
    return true;
  } catch (e) {
    if (errno(e) === "EEXIST") return false;
    throw e;
  }
}

/** A file that took work to make, kept beside `full` under a stamped name of its own; the hidden name itself when none is free. */
function keepBeside(tmp: string, full: string, body: string): string | null {
  const ext = extname(full);
  const stem = full.slice(0, full.length - ext.length);
  const stamp = nowUtc().replace(/[-:]/g, "");
  try {
    for (let i = 1; i <= 9; i++) {
      const beside = `${stem}.${stamp}${i === 1 ? "" : `-${i}`}${ext}`;
      if (takeName(tmp, beside, body)) {
        rmSync(tmp, { force: true });
        return beside;
      }
    }
  } catch {}
  return existsSync(tmp) ? tmp : null;
}

/** How to write an out file: replace what is there (--force), and whether it took a window of work to make. */
export interface OutWrite {
  force: boolean;
  /**
   * Set for a file that took a window to make (a recording, a watch, a measure): when it cannot take --out, it is kept
   * beside it under a name of its own, and the refusal names it (error.data.file) with these steps for it.
   */
  keep?: { noun: string; next?: (file: string) => Next[] };
}

/**
 * Written next to its final name, then put in place: a reader never sees half a file. With force it replaces what is
 * there. Without it, the file takes the name only while nothing has it: a file made there meanwhile (by another window,
 * or anything else) is never replaced. A file that took a window to make (o.keep) is then kept beside it, and the command
 * refuses with exists, naming where it is. Nothing hidden is left behind: a refusal names any file it kept.
 */
export function writeOutFile(full: string, body: string, o: OutWrite): string {
  const tmp = tempOf(full);
  try {
    // Made new by this process alone: whatever stands at that name goes first (a link itself, never what it names).
    rmSync(tmp, { force: true });
    writeFileSync(tmp, body, { mode: 0o600, flag: "wx" });
  } catch (e) {
    try {
      rmSync(tmp, { force: true });
    } catch {}
    const reason = outReason(e, full);
    if (reason !== null) throw outUnusable(reason, null);
    throw e;
  }
  const kept = (): string | null => (o.keep ? keepBeside(tmp, full, body) : (rmSync(tmp, { force: true }), null));
  const data = (file: string | null) => (file ? { data: { file }, next: o.keep?.next?.(file) } : {});
  let placed: boolean;
  try {
    if (o.force) {
      renameSync(tmp, full);
      return full;
    }
    placed = takeName(tmp, full, body);
  } catch (e) {
    // A folder made at --out meanwhile reads on Windows as a refused rename: it is named as the folder it is.
    const reason = outReason(e, full) ?? (isFolder(full) ? "is_folder" : null);
    // Else a name held open by another program (Windows), or a file marked read-only: never a fault of the folder, which
    // took the hidden file a moment ago.
    if (reason === null && !["EPERM", "EBUSY", "EACCES"].includes(errno(e))) {
      kept();
      throw e;
    }
    const file = kept();
    if (reason !== null) throw outUnusable(reason, file, o.keep?.noun);
    const step = file ? `The ${o.keep!.noun} is kept in ${file}. Close the program that holds --out, or give another --out next time.` : "Close the program that holds it, or give another --out, then run the same command again.";
    throw new CliError("out_in_use", "The file --out names could not be replaced: another program holds it open, or it is read-only.", "machine", step, data(file));
  }
  if (placed) {
    rmSync(tmp, { force: true });
    return full;
  }
  const file = kept();
  if (file === null) throw new CliError("exists", `${basename(full)} already exists.`, "refused", "Pass --force to replace it.");
  throw new CliError("exists", "The file --out names was made by something else while this ran, so it was not replaced.", "refused",
    `The ${o.keep!.noun} is kept in ${file}. Pass --force to replace --out next time.`, data(file));
}
