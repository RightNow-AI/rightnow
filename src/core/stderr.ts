/**
 * Losing a progress reader or a redirected log must not orphan a supervised engine. Bun can
 * signal the failed write later, including after the last chunk. Listen once per process and
 * stop queueing bytes on the broken stream. stdout and the MCP transport keep their own rules.
 */
let listening = false;
let lost = false;

function failed(e: unknown): void {
  const code = (e as NodeJS.ErrnoException | null)?.code;
  if (code !== "EPIPE" && code !== "EIO" && code !== "ENOSPC" && code !== "EDQUOT"
      && code !== "EBADF" && code !== "ECONNRESET" && code !== "ERR_STREAM_DESTROYED") throw e;
  lost = true;
}

let told: (() => void) | null = null;
/** A command with work of its own to end first hears that nobody reads stdout any more. Until null is given, this program does not leave under it. */
export const onReaderGone = (then: (() => void) | null): void => { told = then; };
/** For the program's own watch on stdout: whether such a command is at work. It was told. */
export const readerGone = (): boolean => { told?.(); return told !== null; };

/** Whether all that was written so far got out. A question whose words reach nobody has no answer. */
export const reached = (): Promise<boolean> => new Promise(done => writeProgress("", e => done(!e && !lost)));

export function writeProgress(data: string | Buffer, done?: (e?: Error | null) => void): void {
  if (lost) return done?.();
  if (!listening) {
    process.stderr.on("error", failed);
    listening = true;
  }
  try {
    if (done) process.stderr.write(data, done);
    else process.stderr.write(data);
  } catch (e) {
    failed(e);
    done?.(e as Error);
  }
}
