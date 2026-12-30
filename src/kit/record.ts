import { randomBytes } from "node:crypto";
import { closeSync, lstatSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

/** Serialize a short local edit in an already private folder. Never wait for a
 * PID on a shared home. A writer killed mid-edit leaves a claim that expires. */
export function withRecordClaim<T>(path: string, work: () => T, waitMs = 0): T {
  const lock = path + ".lock", claim = randomBytes(16).toString("hex"), until = performance.now() + waitMs;
  let reclaimed = false;
  for (;;) {
    try { writeFileSync(lock, claim, { mode: 0o600, flag: "wx" }); break; }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const st = lstatSync(lock, { throwIfNoEntry: false });
      if (st && (!st.isFile() || st.nlink !== 1 || (process.platform !== "win32" &&
          (st.uid !== process.geteuid?.() || (st.mode & 0o777) !== 0o600)))) throw e;
      if (!reclaimed && st && Date.now() - st.mtimeMs > 30_000) {
        reclaimed = true;
        const current = lstatSync(lock, { throwIfNoEntry: false });
        if (current?.ino === st.ino && current.mtimeMs === st.mtimeMs) rmSync(lock, { force: true });
      } else {
        if (performance.now() >= until) throw e;
        if (st) Bun.sleepSync(2);
      }
    }
  }
  try { return work(); }
  finally {
    const st = lstatSync(lock, { throwIfNoEntry: false });
    if (st?.isFile() && st.size === claim.length && readFileSync(lock, "utf8") === claim) rmSync(lock);
  }
}

/** Publish one complete record. Concurrent callers never write or clean up each other's staging file. */
export function replaceKitFile(path: string, text: string, mode = 0o600, current?: () => boolean): boolean {
  const own = `${path}.${randomBytes(12).toString("hex")}.tmp`;
  // A failed exclusive open owns nothing, including a file already at the same name.
  const fd = openSync(own, "wx", mode);
  let closeAttempted = false;
  try {
    writeFileSync(fd, text);
    closeAttempted = true;
    closeSync(fd);
    // A reply can arrive while a different check replaces the one that was sent.
    if (current && !current()) {
      rmSync(own, { force: true });
      return false;
    }
    renameSync(own, path);
    return true;
  } catch (e) {
    // Preserve the write error. Never retry a failed close on a possibly reused descriptor.
    if (!closeAttempted) try { closeSync(fd); } catch {}
    try { rmSync(own, { force: true }); } catch {}
    throw e;
  }
}
