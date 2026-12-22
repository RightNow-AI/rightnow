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
