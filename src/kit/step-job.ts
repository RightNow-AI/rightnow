import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { isatty } from "node:tty";
import { dlopen, FFIType, ptr } from "bun:ffi";
import { programs } from "../core/own-console.ts";
import { BUN_RUNTIME_ENV } from "../core/packages.ts";

/**
 * The programs of one server on Windows, held together by the system itself: a job. Whatever one of them starts is in it
 * too, also where the program between them has ended (Windows keeps no parent for that one), and no program of it may
 * leave it. When the last handle to it closes, the system ends every program in it, however this CLI ends.
 */
const load = () => dlopen("kernel32.dll", {
  CreateJobObjectW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.u64 },
  OpenJobObjectW: { args: [FFIType.u32, FFIType.i32, FFIType.ptr], returns: FFIType.u64 },
  SetInformationJobObject: { args: [FFIType.u64, FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
  OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.u64 },
  AssignProcessToJobObject: { args: [FFIType.u64, FFIType.u64], returns: FFIType.i32 },
  QueryInformationJobObject: { args: [FFIType.u64, FFIType.i32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
  TerminateJobObject: { args: [FFIType.u64, FFIType.u32], returns: FFIType.i32 },
  IsProcessInJob: { args: [FFIType.u64, FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
  GetExitCodeProcess: { args: [FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
  GetProcessTimes: { args: [FFIType.u64, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  TerminateProcess: { args: [FFIType.u64, FFIType.u32], returns: FFIType.i32 },
  CloseHandle: { args: [FFIType.u64], returns: FFIType.i32 },
}).symbols;
let kernel: ReturnType<typeof load> | null | undefined;
const kernelOf = (): ReturnType<typeof load> | null => {
  if (kernel === undefined) try { kernel = load(); } catch { kernel = null; }
  return kernel;
};

/** JOBOBJECT_EXTENDED_LIMIT_INFORMATION, as a 64-bit Windows lays it out: 144 bytes, the flags at 16. No flag lets a program out. */
const LIMITS = 9, LIMITS_BYTES = 144, KILL_ON_JOB_CLOSE = 0x2000;
/** JOBOBJECT_BASIC_PROCESS_ID_LIST: how many are in it, how many are written, then one number of 8 bytes each. */
const IDS = 3;
const PROCESS_TERMINATE = 0x0001, PROCESS_SET_QUOTA = 0x0100, PROCESS_QUERY_LIMITED_INFORMATION = 0x1000, STILL_ACTIVE = 259, JOB_OBJECT_QUERY = 0x0004;
/** The name of one job: fresh at each start, and known only to the CLI that made it and to the starter that it tells (startHeld). */
const JOB_NAME = /^Local\\rightnow-[0-9a-f]{32}$/;
const wide = (text: string): Buffer => Buffer.from(`${text}\0`, "utf16le");
/** A program that one of the job started outside it, open by its handle where the system says so of it for sure (else 0). */
interface Stray { pid: number; handle: bigint }

export class StepJob {
  private constructor(private handle: bigint, private readonly k: ReturnType<typeof load>, readonly name: string) {}

  /**
   * The job of one program that was started a moment ago and has started nothing yet (startHeld): from here on all it starts
   * is in it. Null off Windows and where the system refuses it; then nobody can say which programs are the server's.
   */
  static hold(pid: number): StepJob | null {
    const job = StepJob.made();
    if (job?.add(pid)) return job;
    job?.close();
    return null;
  }

  /** A new job of a fresh name, which ends every program in it when the last handle to it closes. */
  private static made(): StepJob | null {
    const k = process.platform === "win32" ? kernelOf() : null;
    if (!k) return null;
    try {
      const name = `Local\\rightnow-${randomBytes(16).toString("hex")}`, named = wide(name), job = k.CreateJobObjectW(null, ptr(named));
      if (!job) return null;
      const limits = Buffer.alloc(LIMITS_BYTES);
      limits.writeUInt32LE(KILL_ON_JOB_CLOSE, 16);
      if (k.SetInformationJobObject(job, LIMITS, ptr(limits), LIMITS_BYTES) !== 0) return new StepJob(job, k, name);
      k.CloseHandle(job);
    } catch { /* no job here */ }
    return null;
  }

  /** Puts one more program in it. False where the system refuses it. */
  add(pid: number): boolean {
    if (!this.handle) return false;
    const one = this.open(pid, PROCESS_TERMINATE | PROCESS_SET_QUOTA);
    try { return !!one && this.k.AssignProcessToJobObject(this.handle, one) !== 0; } catch { return false; } finally { this.shut(one); }
  }

  /**
   * Whether this program runs in the job of this name, and alone in it: so the CLI that made that job, and that alone knows
   * its name, holds this program before anything of it runs. What a caller says, and who it is, proves nothing of that.
   */
  static holds(name: string): boolean {
    const k = process.platform === "win32" && JOB_NAME.test(name) ? kernelOf() : null;
    if (!k) return false;
    let job = 0n;
    const named = wide(name);
    try { job = k.OpenJobObjectW(JOB_OBJECT_QUERY, 0, ptr(named)); } catch { /* none */ }
    if (!job) return false;
    const it = new StepJob(job, k, name);
    try { return it.pids()?.join() === String(process.pid); } finally { it.close(); }
  }

  /** The numbers of the programs in it that run now. Null where the system does not say. */
  pids(): number[] | null {
    if (!this.handle) return null;
    try {
      for (let room = 64; room <= 1 << 16; room *= 4) {
        const list = Buffer.alloc(8 + 8 * room), read = this.k.QueryInformationJobObject(this.handle, IDS, ptr(list), list.length, null) !== 0;
        const all = list.readUInt32LE(0), written = list.readUInt32LE(4);
        if (read && written >= all) return Array.from({ length: written }, (_, i) => Number(list.readBigUInt64LE(8 + 8 * i)));
        if (all <= room) return null;
      }
    } catch { /* not read */ }
    return null;
  }

  /**
   * The programs in it (`held`), and those that a program of it started outside it (`away`): none where it held its first
   * program before that one ran, and where one is, nobody can say what that one started. Null where the system does not say.
   */
  look(): { held: number[]; away: number[] } | null {
    const held = this.pids(), away = held && this.strays(held, 0);
    if (!held || !away) return null;
    for (const one of away) this.shut(one.handle);
    return { held, away: away.map(one => one.pid) };
  }

  /** Ends every program in it at once, and each that a program of it started outside it. False where the job could not be ended. */
  end(): boolean {
    let away: Stray[] = [], ended = false;
    try { const held = this.pids(); away = (held && this.strays(held, PROCESS_TERMINATE)) ?? []; } catch { /* none known */ }
    try { ended = !!this.handle && this.k.TerminateJobObject(this.handle, 1) !== 0; } catch { /* not ended */ }
    // By the handle that was looked at, never by its number: that one may be another program's by now.
    for (const one of away) { if (one.handle) try { this.k.TerminateProcess(one.handle, 1); } catch { /* gone */ } this.shut(one.handle); }
    return ended;
  }

  /** Lets go of it. What still runs in it is ended by the system then. */
  close(): void {
    if (!this.handle) return;
    try { this.k.CloseHandle(this.handle); } catch { /* gone with this process */ }
    this.handle = 0n;
  }

  /**
   * The programs of the system's list that a program of it started and that are not in it. A program that started before
   * the one whose number its parent has is no child of that one (the system gave the number again), and one that ended holds
   * nothing. One that cannot be looked at counts, without its handle: nothing is ended that is not surely one of them (this
   * CLI, which started before all of them, never is). Null where the system's list was not read.
   */
  private strays(held: readonly number[], rights: number): Stray[] | null {
    const all = programs(), ids = new Set(held), found: Stray[] = [];
    if (all.size === 0) return null;
    for (const [pid, { parent }] of all) {
      if (pid === 0 || ids.has(pid) || !ids.has(parent)) continue;
      const one = this.open(pid, rights);
      if (!one) {
        // Gone since the list was read, or one that this CLI may not open: only the second is one of them.
        const again = programs();
        if (again.size === 0 || again.get(pid)?.parent === parent) found.push({ pid, handle: 0n });
        continue;
      }
      const child = this.within(one) || !this.running(one) ? false : this.childOf(one, parent);
      if (child !== true) this.shut(one);
      if (child !== false) found.push({ pid, handle: child ? one : 0n });
    }
    return found;
  }

  private open(pid: number, rights: number): bigint {
    try { return this.k.OpenProcess(rights | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid); } catch { return 0n; }
  }

  private shut(handle: bigint): void {
    if (handle) try { this.k.CloseHandle(handle); } catch { /* gone */ }
  }

  /** Whether the program of this handle is in it now (a program that one of it started since its numbers were read is). */
  private within(one: bigint): boolean {
    const is = new Int32Array(1);
    try { return this.k.IsProcessInJob(one, this.handle, ptr(is)) !== 0 && is[0] !== 0; } catch { return false; }
  }

  /** Whether the program of this handle still runs. Where the system does not say, it does. */
  private running(one: bigint): boolean {
    const code = new Uint32Array(1);
    try { return this.k.GetExitCodeProcess(one, ptr(code)) === 0 || code[0] === STILL_ACTIVE; } catch { return true; }
  }

  /** Whether the program of this handle started after the one that has the number `parent` now: else that one is not its parent. Null where either cannot be read. */
  private childOf(one: bigint, parent: number): boolean | null {
    const up = this.open(parent, 0);
    if (!up) return null;
    try {
      const a = this.started(one), b = this.started(up);
      return a === null || b === null ? null : a >= b;
    } finally { this.shut(up); }
  }

  private started(one: bigint): bigint | null {
    const at = new BigUint64Array(1), [ended, kernelTime, userTime] = [new BigUint64Array(1), new BigUint64Array(1), new BigUint64Array(1)];
    try { return this.k.GetProcessTimes(one, ptr(at), ptr(ended), ptr(kernelTime), ptr(userTime)) !== 0 ? at[0]! : null; } catch { return null; }
  }
}

type Env = Record<string, string | undefined>;
/** The word with which this CLI starts itself as the starter of a server's words on Windows. Nobody types it. */
export const HELD_START = "rightnow-held-start";
/** What the starter says by its end where it started nothing: the words never ran. */
export const NOT_STARTED = 125;
/** The most that the starter reads before the words: the words and their environment, as one line. */
const LINE_MAX = 4 * 1024 * 1024;

/** This same CLI as the starter: the built program itself, or this runtime with the CLI's own first file. */
const starter = (): string[] => {
  const main = Bun.main, built = main.startsWith("/$bunfs/") || main.includes("~BUN");
  return [process.execPath, ...(built ? [] : [join(import.meta.dir, "..", "main.ts")]), HELD_START];
};

/**
 * A server's words on Windows, started so that its job holds them before they run at all: this CLI starts itself as their
 * starter, which waits, puts that one in a job, and only then gives it the words, with the environment that they get.
 * The starter starts them with its own output and errors, and ends as they end. So whatever a program between starts at
 * once (the launcher of a Python, or of a command that Python installed) is in the job from its first moment. Nothing that
 * Bun reads before a program's own code runs reaches the starter. No job: no words are given, and the starter ends. The line
 * names the job, and the starter starts them only where that job holds it alone (StepJob.holds).
 * `hold` makes the job; the test makes it late.
 */
export function startHeld(words: readonly string[], o: { cwd: string; env: Env; tied: boolean }, hold: (pid: number) => StepJob | null = StepJob.hold): { child: ChildProcess; job: StepJob | null } {
  const own = Object.fromEntries(Object.entries(o.env).filter(([name]) => !(BUN_RUNTIME_ENV as readonly string[]).includes(name.toUpperCase()))), [first, ...rest] = starter();
  const child = spawn(first!, rest, { cwd: o.cwd, env: own, stdio: ["pipe", "pipe", "pipe"], detached: true, windowsHide: true });
  child.stdin!.on("error", () => { /* it ended */ });
  const job = child.pid ? hold(child.pid) : null;
  // Kept open after the line: the starter gives it on to the words where they are tied to it (alone.py --tied).
  if (job) child.stdin!.write(`${JSON.stringify({ words, env: o.env, tied: o.tied, job: job.name })}\n`);
  else child.stdin!.end();
  return { child, job };
}

/** Whether this program was started as the starter of startHeld. */
export const startsHeld = (argv: readonly string[]): boolean => process.platform === "win32" && argv.length === 3 && argv[2] === HELD_START && !isatty(0);

/**
 * The starter itself: one line, then the words, then their end as its own. Anything else ends it before they run, and so
 * does a line from anybody but the CLI whose job holds it alone: only that one runs a kit's sealed words.
 */
export async function startWords(): Promise<void> {
  const line = await new Promise<string | null>(done => {
    let got = Buffer.alloc(0);
    const take = (b: Buffer) => {
      got = Buffer.concat([got, b]);
      const at = got.indexOf(10);
      if (at < 0 && got.length <= LINE_MAX) return;
      process.stdin.off("data", take);
      process.stdin.pause();
      done(at < 0 ? null : got.subarray(0, at).toString("utf8"));
    };
    process.stdin.on("data", take).once("end", () => done(null)).once("error", () => done(null));
  });
  let asked: { words: string[]; env: Record<string, string>; tied: boolean; job: string } | null = null;
  try {
    const said = JSON.parse(line ?? "null") as { words?: unknown; env?: unknown; tied?: unknown; job?: unknown } | null;
    const env = said?.env, words = said?.words;
    if (Array.isArray(words) && words.length > 0 && words.every(w => typeof w === "string") && typeof said!.tied === "boolean" && typeof said!.job === "string" && env && typeof env === "object" && !Array.isArray(env) && Object.values(env).every(v => typeof v === "string"))
      asked = { words: words as string[], env: env as Record<string, string>, tied: said!.tied, job: said!.job };
  } catch { /* not a line of this CLI */ }
  if (!asked || !StepJob.holds(asked.job)) process.exit(NOT_STARTED);
  const words = spawn(asked.words[0]!, asked.words.slice(1), { env: asked.env, stdio: [asked.tied ? "inherit" : "ignore", "inherit", "inherit"], detached: true, windowsHide: true });
  words.once("error", () => { process.stderr.write("rightnow: the kit's server could not be started.\n"); process.exit(NOT_STARTED); });
  words.once("exit", code => process.exit(code ?? 1));
}
