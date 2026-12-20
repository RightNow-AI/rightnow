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

export function writeProgress(data: string | Buffer): void {
  if (lost) return;
  if (!listening) {
    process.stderr.on("error", failed);
    listening = true;
  }
  try {
    process.stderr.write(data);
  } catch (e) {
    failed(e);
  }
}
