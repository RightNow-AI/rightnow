import { randomBytes } from "node:crypto";
import { closeSync, openSync, renameSync, rmSync, writeFileSync } from "node:fs";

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
