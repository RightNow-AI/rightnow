import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, posix, resolve, win32 } from "node:path";
import type { Parsed } from "./args.ts";
import { CliError, usage } from "./errors.ts";
import { nextStep, type Next } from "./output.ts";
import { check, type Trace } from "../trace/trace.ts";

/** After a trace is written: show what it would send, then send it to a run. The run's id is the agent's or the person's to fill. */
export function traceNext(file: string): Next[] {
  const at = { name: "file", value: file };
  return [nextStep(["trace", "show"], at), nextStep(["trace", "upload"], at, { run: "<run id>" })];
}

export function positional(p: Parsed, words: number, what: string): string {
  const v = p.words[words];
  if (v === undefined) throw usage(`Name the ${what}.`);
  if (p.words.length > words + 1) throw usage(`Only one ${what} is read.`);
  return v;
}

/**
 * The folder ~ names, read as a shell reads it: HOME as it is now (USERPROFILE on Windows), else the system's record of
 * this user's home. os.homedir() alone does not follow a HOME changed while the CLI runs under Bun on Linux.
 */
export function homeFolder(env: Record<string, string | undefined> = process.env, platform: string = process.platform): string {
  const h = platform === "win32" ? env.USERPROFILE : env.HOME;
  return h && (platform === "win32" ? win32 : posix).isAbsolute(h) ? h : homedir();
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

export function readTraceFile(path: string): Trace {
  const full = resolve(pathArg(path));
  if (!existsSync(full)) throw new CliError("not_found", "That trace file does not exist.", "not_found");
  if (statSync(full).size > 512 * 1024 * 1024) throw new CliError("trace_too_big", "The trace file is larger than 512 MB.", "refused");
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(full, "utf8"));
  } catch {
    throw new CliError("trace_invalid", "The trace file is not JSON.", "refused");
  }
  return check(value);
}
