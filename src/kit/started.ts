import { dlopen, FFIType } from "bun:ffi";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

/**
 * Every process that one kit step started, on Linux: its own program, what that program started, and so on, also those in
 * a session of their own. A kit's check starts its engine in one, so a signal to the step's process group never reaches it.
 *
 * A process is ours by what the system says about it, never by its name, its port or what it does: its parent is ours, or
 * it shares a session with one of ours that still runs, or it carries this start's own random mark in its environment.
 * Each is kept with the time it started, so a number that the system gave to another program since is never touched.
 */
interface Row { parent: number; session: number; start: string; over: boolean }

export const STEP_MARK = "RIGHTNOW_STEP_ID";
export const stepMark = (): string => randomBytes(16).toString("hex");

function rows(): Map<number, Row> {
  const all = new Map<number, Row>();
  for (const name of readdirSync("/proc")) {
    if (!/^[0-9]+$/.test(name)) continue;
    try {
      const f = readFileSync(`/proc/${name}/stat`, "utf8"), v = f.slice(f.lastIndexOf(")") + 2).split(" ");
      // Over: it ended and only waits for its parent to read how. With a second thread alive, in a driver for one, it is not.
      const over = v[0] === "X" || (v[0] === "Z" && readdirSync(`/proc/${name}/task`).length <= 1);
      all.set(Number(name), { parent: Number(v[1]), session: Number(v[3]), start: v[19]!, over });
    } catch { /* gone since the list was read */ }
  }
  return all;
}

/**
 * Where the step runs as a user of its own (kit/plain.ts), every program of that user is ours, and the system says whose a
 * program is to everybody. Its environment it would not show, in a container not even to root.
 */
const marked = (pid: number, mark: string, user: number | null): boolean => {
  try {
    if (user !== null) return Number(/^Uid:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, "latin1"))?.[1] ?? NaN) === user;
    return readFileSync(`/proc/${pid}/environ`, "latin1").split("\0").includes(`${STEP_MARK}=${mark}`);
  } catch {
    return false; // another user's process, or gone
  }
};

/** The users whose rights a process has (real, effective, saved, of its files), as the system says to anybody. Null where it is gone. */
export function rightsOf(pid: number): number[] | null {
  try {
    const ids = /^Uid:\s+(.+)$/m.exec(readFileSync(`/proc/${pid}/status`, "latin1"))?.[1]?.trim().split(/\s+/).map(Number) ?? [];
    return ids.length > 0 && ids.every(Number.isInteger) ? ids : null;
  } catch {
    return null;
  }
}

/** When a running process started, as the system counts it, or null where it is gone or over: the same number with another start is another program. */
export function startOf(pid: number): string | null {
  try {
    const f = readFileSync(`/proc/${pid}/stat`, "utf8"), v = f.slice(f.lastIndexOf(")") + 2).split(" ");
    return v[0] === "Z" || v[0] === "X" ? null : v[19] ?? null;
  } catch {
    return null;
  }
}

/**
 * Linux lets a program ask that what its own programs leave behind, when a parent of theirs ends, comes to it and to no program
 * above it (PR_SET_CHILD_SUBREAPER). While a kit's server runs, this CLI asks for that: then whatever the server leaves under
 * another parent has this CLI as its parent, and a program that the person or their coding agent starts meanwhile, beside this
 * CLI, never does. Counted, as two servers of one process may run at once. False where the system does not allow it.
 */
const SUBREAPER = 36;
const libcOf = () => {
  for (const name of ["libc.so.6", "libc.musl-x86_64.so.1", "libc.musl-aarch64.so.1"]) {
    try { return dlopen(name, { prctl: { args: [FFIType.i32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64], returns: FFIType.i32 } }); } catch { /* the next one */ }
  }
  return null;
};
let libc: ReturnType<typeof libcOf> | undefined, adopting = 0;
const subreaper = (on: boolean): boolean => {
  if (process.platform !== "linux") return false;
  try {
    if (libc === undefined) libc = libcOf();
    return libc !== null && libc.symbols.prctl(SUBREAPER, on ? 1 : 0, 0, 0, 0) === 0;
  } catch {
    return false;
  }
};
/** Take in what the programs of this CLI leave from now on, until `unadopt`. False where the system refused it: nothing is taken in then. */
export function adopt(): boolean {
  if (adopting === 0 && !subreaper(true)) return false;
  adopting++;
  return true;
}
export function unadopt(): void {
  if (adopting > 0 && --adopting === 0) subreaper(false);
}

/**
 * The processes that these may have started and left, whatever they carry, as the kit's check looks for them: neither the
 * mark nor a parent or a session of ours is needed. Each started when the first of these already ran, has one of their users'
 * rights (any, where one of them has root's, who may become anybody), and comes, up its parents through processes as new,
 * from these themselves or from where the system put it when its parent ended. Where this CLI takes in what its programs leave
 * (`adopt`, then `adopted`), that is this CLI alone: a program that comes from anywhere else, as one that the person or their
 * coding agent started beside this CLI, is not the server's. Where the system refused that, it is any place that takes in what
 * a parent leaves (its first process, one whose parent is not here, one that this CLI came from), and one that came from there
 * can still be the person's own, started in the same moments. Not one that came from a program that ran before them and is
 * none of those: what another program starts is its own. Only what anybody may read is read (/proc/PID/stat and status), also
 * of a process that hides. They are asked, and never ended.
 */
export function strays(pids: readonly number[], adopted = false): number[] {
  let all: Map<number, Row>;
  try { all = rows(); } catch { return []; }
  const ours = new Set(pids), starts = pids.flatMap(pid => (all.has(pid) ? [Number(all.get(pid)!.start)] : []));
  if (starts.length === 0) return [];
  const since = Math.min(...starts), users = pids.map(rightsOf).filter((u): u is number[] => u !== null), anybody = users.length === 0 || users.some(u => u.includes(0));
  const up = new Set<number>();
  if (!adopted) for (let one = all.get(process.pid)?.parent; one !== undefined && all.has(one) && !up.has(one); one = all.get(one)!.parent) up.add(one);
  const out: number[] = [];
  for (const [pid, r] of all) {
    if (ours.has(pid) || pid === process.pid || r.over || Number(r.start) < since) continue;
    const them = anybody ? null : rightsOf(pid);
    if (them !== null && !users.some(u => u.some(id => them.includes(id)))) continue;
    let one = pid;
    for (const seen = new Set<number>(); all.has(one) && Number(all.get(one)!.start) >= since && !ours.has(one) && !seen.has(one); one = all.get(one)!.parent) seen.add(one);
    if (ours.has(one) || (adopted ? one === process.pid : !all.has(one) || one === 1 || up.has(one))) out.push(pid);
  }
  return out;
}

export class StepProcesses {
  private readonly ours = new Map<number, string>();

  private constructor(root: number, private readonly mark: string, all: ReadonlyMap<number, Row>, private readonly user: number | null) {
    const row = all.get(root);
    if (row) this.ours.set(root, row.start);
  }

  /** Null where the system does not list its processes: the step's group is then all that a stop can reach. */
  static of(root: number, mark: string, user: number | null = null): StepProcesses | null {
    try {
      return new StepProcesses(root, mark, rows(), user);
    } catch {
      return null;
    }
  }

  /** Look again. With `marks`, every process of this user is asked for the mark too: once, when the step ends. */
  look(marks = false): number[] {
    let all: Map<number, Row>;
    try {
      all = rows();
    } catch {
      return [];
    }
    if (marks) for (const [pid, r] of all) if (pid !== process.pid && !this.ours.has(pid) && marked(pid, this.mark, this.user)) this.ours.set(pid, r.start);
    const alive = (pid: number): boolean => this.ours.has(pid) && all.get(pid)?.start === this.ours.get(pid);
    for (let more = true; more;) {
      more = false;
      const sessions = new Set([...this.ours.keys()].filter(alive).map((pid) => all.get(pid)!.session));
      const mine = all.get(process.pid)?.session;
      if (mine !== undefined) sessions.delete(mine);
      for (const [pid, r] of all) {
        if (pid <= 1 || pid === process.pid || alive(pid) || !(alive(r.parent) || sessions.has(r.session))) continue;
        this.ours.set(pid, r.start);
        more = true;
      }
    }
    return [...this.ours.keys()].filter((pid) => alive(pid) && !all.get(pid)!.over);
  }

  /**
   * End what is left of them once the step's own program is gone, and wait until it is. Each gets `gentleMs` to end by
   * itself, then a termination, then a kill. Answers the numbers that still run after that.
   */
  async end(gentleMs: number, termMs: number): Promise<number[]> {
    const gone = async (ms: number, again?: () => void): Promise<number[]> => {
      for (const until = performance.now() + ms; ; await Bun.sleep(100)) {
        // Before it is believed that none is left, every process is asked for the mark once more.
        const seen = this.look(), left = seen.length > 0 ? seen : this.look(true);
        if (left.length === 0 || performance.now() > until) return left;
        again?.();
      }
    };
    const send = (pids: readonly number[], signal: NodeJS.Signals): void => {
      for (const pid of pids) try { process.kill(pid, signal); } catch { /* gone */ }
    };
    this.look(true);
    let left = await gone(gentleMs);
    if (left.length === 0) return left;
    send(left, "SIGTERM");
    left = await gone(termMs);
    if (left.length === 0) return left;
    return gone(10_000, () => send(this.look(), "SIGKILL"));
  }
}
