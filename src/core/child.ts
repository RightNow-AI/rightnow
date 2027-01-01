import { closeSync, fstatSync, mkdtempSync, openSync, readSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { firstOnPath, outsideProject, systemProgram } from "./programs.ts";
/**
 * A program this CLI runs to read this machine (the GPU vendor's tool, an engine's --version, Windows' access list
 * tools), and what it printed.
 */
export interface ChildOut {
  /** Its exit code. null: it did not start, it was stopped by a signal, or it ran out of time. */
  code: number | null;
  /** What it printed on stdout. Empty when it ran out of time. */
  out: string;
  /** It was still running at the time limit, and was stopped. */
  timedOut: boolean;
}

/**
 * The environment for a program that is not this CLI: this one's own, without the token a person or a deploy system gave it.
 * A browser keeps the environment it was started with for as long as it runs, and hands it to everything it starts.
 * (The kit's programs and the machine's readers get a closed list of names instead: kit/local.ts STEP_ENV, doctor.ts.)
 */
export const childEnv = (env: Record<string, string | undefined> = process.env): Record<string, string | undefined> =>
  Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== "RIGHTNOW_TOKEN"));

/**
 * What is started for a program that is named and not placed: its whole path, or null. A system may look for a bare name in the
 * folder that somebody works in, before or without PATH, so none is ever handed on. The system's own comes first, then the
 * one of PATH that lies outside the project.
 */
export function placed(name: string): string | null {
  if (/[\\/]/.test(name)) return name;
  const own = systemProgram(name);
  if (own !== null) return own;
  const found = firstOnPath(name.replace(/\.exe$/i, ""));
  return found !== null && (process.platform !== "win32" || /\.exe$/i.test(found.file)) && outsideProject(dirname(found.file)) ? found.file : null;
}

/**
 * Run one program and read what it prints, for at most `timeoutMs`, without holding this process: the MCP server answers
 * a ping, a cancel or another call meanwhile, and a recording keeps forwarding the person's traffic. At the time limit
 * the program is stopped and its output is no longer read, so a program it left running that still holds that output
 * never keeps the CLI waiting. Never throws: a program that cannot start answers code null.
 */
export async function runChild(argv: readonly string[], o: { timeoutMs: number; env?: Record<string, string | undefined>; /** The folder it starts in. */ cwd?: string; /** Ends it as the time limit does. */ signal?: AbortSignal }): Promise<ChildOut> {
  let p: Bun.Subprocess<"ignore", "pipe", "ignore">;
  const first = placed(argv[0] ?? "");
  if (!first) return { code: null, out: "", timedOut: false };
  try {
    p = Bun.spawn([first, ...argv.slice(1)], { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true, env: o.env ?? childEnv(), ...(o.cwd !== undefined && { cwd: o.cwd }) });
  } catch {
    return { code: null, out: "", timedOut: false };
  }
  const reader = p.stdout.getReader();
  const chunks: Uint8Array[] = [];
  const read = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      chunks.push(value);
    }
  })();
  const stop = () => {
    try {
      p.kill();
    } catch {
      // already ended
    }
    p.unref();
    reader.cancel().catch(() => {});
    read.catch(() => {});
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let halt = () => {};
  const late = new Promise<"late">((done) => {
    halt = () => done("late");
    timer = setTimeout(halt, o.signal?.aborted ? 0 : o.timeoutMs);
    o.signal?.addEventListener("abort", halt, { once: true });
  });
  try {
    if ((await Promise.race([Promise.all([read, p.exited]), late])) === "late") {
      stop();
      return { code: null, out: "", timedOut: true };
    }
    return { code: p.exitCode, out: Buffer.concat(chunks).toString("utf8"), timedOut: false };
  } catch {
    stop();
    return { code: null, out: "", timedOut: false };
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", halt);
  }
}

/** What is heard of a program of the person's: what it printed, and its exit code. */
export interface Heard { text: string; code: number | null }
/**
 * What a program that was started elsewhere prints, to its end. It can leave another one running that holds its output open for as long
 * as it likes, as a start file of a Python can. So once the program itself has ended, what it had printed has `graceMs` to arrive, and
 * nobody waits longer. `signal` ends the wait at once, with its reason. `part`: each piece as it comes.
 */
export async function heardOut(p: Pick<Bun.Subprocess<"ignore", "pipe", "ignore">, "stdout" | "exited" | "unref">, o: { signal?: AbortSignal | undefined; part?: (piece: Uint8Array) => void; graceMs?: number } = {}): Promise<Heard> {
  const reader = p.stdout.getReader(), pieces: Uint8Array[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined, over = false, halt = () => {};
  const read = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || over) return;
      if (o.part) o.part(value); else pieces.push(value);
    }
  })();
  const enough = new Promise<void>((done, fail) => {
    halt = () => fail(o.signal!.reason);
    if (o.signal?.aborted) halt(); else o.signal?.addEventListener("abort", halt, { once: true });
    void p.exited.then(() => { if (!over) timer = setTimeout(done, o.graceMs ?? 2_000); });
  });
  try {
    await Promise.race([Promise.all([read, p.exited]), enough]);
    return { text: Buffer.concat(pieces).toString("utf8"), code: await p.exited };
  } finally {
    over = true;
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", halt);
    read.catch(() => {});
    reader.cancel().catch(() => {});
    p.unref();
  }
}

/** Enough for every short answer, and nothing for a disk that has room. */
const ROOM = 1 << 18;
/**
 * A file for one short answer. No other user of this computer can read it or put another in its place: where the system allows it, it has
 * no name any more before anything writes into it. null: this computer has no folder for it, or no room in it. A full disk takes a new
 * file and then none of its bytes, so the room is tried first.
 */
function passing(): { fd: number; away(): void } | null {
  let dir: string | undefined, fd: number | undefined;
  const rid = () => { if (dir !== undefined) try { rmSync(dir, { recursive: true, force: true }); } catch { /* On Windows one that stayed can hold it. The system clears its own folder. */ } };
  const away = () => { if (fd !== undefined) try { closeSync(fd); } catch { /* shut already */ } rid(); };
  try {
    dir = mkdtempSync(join(tmpdir(), "rightnow-heard-"));
    const room = join(dir, "room");
    writeFileSync(room, Buffer.alloc(ROOM, 1), { flag: "wx", mode: 0o600 });
    rmSync(room);
    fd = openSync(join(dir, "said"), "wx+", 0o600);
    if (process.platform !== "win32") rid();
    return { fd, away };
  } catch { away(); return null; }
}

/**
 * The same for a short question that holds up this whole program. Nothing could end such a wait, so the answer goes into a file and not
 * through a pipe: then the end of the program that was asked is the end of it, whatever it left running. Where this computer has no place
 * for a file, the pipe is the way that is left.
 */
export function heardNow(argv: string[], o: { env: Record<string, string>; timeoutMs: number; cwd?: string }): Heard {
  const how = { env: o.env, ...(o.cwd !== undefined && { cwd: o.cwd }), stdin: "ignore", stderr: "ignore", timeout: o.timeoutMs } as const, place = passing();
  if (!place) {
    const p = Bun.spawnSync(argv, { ...how, stdout: "pipe", windowsHide: true });
    return { text: p.stdout.toString(), code: p.exitCode };
  }
  try {
    const { exitCode: code } = Bun.spawnSync(argv, { ...how, stdout: place.fd, windowsHide: true }), said = Buffer.alloc(fstatSync(place.fd).size);
    return { text: said.toString("utf8", 0, said.length && readSync(place.fd, said, 0, said.length, 0)), code };
  } finally { place.away(); }
}

/** Windows ends one program and leaves what it started. This ends the whole tree below it, while the program at its top still stands. False: it could not. */
export async function endTreeOnWindows(pid: number): Promise<boolean> {
  return (await runChild([join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), "/PID", String(pid), "/T", "/F"], { timeoutMs: 20_000 })).code === 0;
}
