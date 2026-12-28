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

/** Windows ends one program and leaves what it started. This ends the whole tree below it, while the program at its top still stands. False: it could not. */
export async function endTreeOnWindows(pid: number): Promise<boolean> {
  return (await runChild([join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), "/PID", String(pid), "/T", "/F"], { timeoutMs: 20_000 })).code === 0;
}
