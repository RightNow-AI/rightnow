/**
 * Windows refuses a rename over a file, its removal and, when it shares nothing, its read, while another program holds
 * it open: a backup, sync or scan tool that opened it a moment before. The answer is EPERM, EBUSY or EACCES, and it
 * passes once that program lets go. Elsewhere these answers do not pass by themselves (a folder this user may not
 * write), so nothing is tried again there.
 */

const HELD = new Set(["EPERM", "EBUSY", "EACCES"]);

/** Whether `e` is Windows' answer for a file another program holds open (a refusal that passes by itself). */
export function heldAnswer(e: unknown, platform: string = process.platform): boolean {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  return platform === "win32" && typeof code === "string" && HELD.has(code);
}

/**
 * `work` once, and again while Windows answers that another program holds the file, for up to `boundMs` in all, with
 * pauses that grow from 20 ms to half a second. Any other answer, or the last held one, is thrown as it is.
 */
export function whileHeld<T>(work: () => T, boundMs: number, platform: string = process.platform): T {
  const until = Date.now() + boundMs;
  for (let pause = 20; ; pause = Math.min(500, pause * 2)) {
    try {
      return work();
    } catch (e) {
      if (!heldAnswer(e, platform) || Date.now() + pause > until) throw e;
      Bun.sleepSync(pause);
    }
  }
}
