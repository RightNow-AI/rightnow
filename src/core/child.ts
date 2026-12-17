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
 * Run one program and read what it prints, for at most `timeoutMs`, without holding this process: the MCP server answers
 * a ping, a cancel or another call meanwhile, and a recording keeps forwarding the person's traffic. At the time limit
 * the program is stopped and its output is no longer read, so a program it left running that still holds that output
 * never keeps the CLI waiting. Never throws: a program that cannot start answers code null.
 */
export async function runChild(argv: readonly string[], o: { timeoutMs: number; env?: Record<string, string | undefined> }): Promise<ChildOut> {
  let p: Bun.Subprocess<"ignore", "pipe", "ignore">;
  try {
    p = Bun.spawn([...argv], { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true, ...(o.env ? { env: o.env } : {}) });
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
  const late = new Promise<"late">((done) => {
    timer = setTimeout(() => done("late"), o.timeoutMs);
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
  }
}
