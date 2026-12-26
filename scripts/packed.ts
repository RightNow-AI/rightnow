/**
 * The packed twin of a release's program: `<file>.gz`, gzip of exactly the program, listed in SHA256SUMS beside it from the
 * first release after 2.6.31. install.sh and install.ps1 take it from an official release when its signature holds, so less
 * than half has to arrive, and hold what comes out to the program's own line. The programs themselves stay on the host:
 * every installer of an earlier release, a mirror and a machine without gzip read those.
 *
 * gzip, because every machine we build for already opens it: gzip on Linux and on a Mac, .NET on Windows. Nothing here
 * packs a program that opens itself in memory: the file that runs is the file that was built and signed.
 */
import { gunzipSync, gzipSync } from "node:zlib";

/** The most a pack may open to: install.sh and install.ps1 stop at the same size. */
export const MOST_OPENED = 512 * 1024 * 1024;

export const pack = (program: Uint8Array): Buffer => gzipSync(program, { level: 9 });

/** Why `packed` is not the packed form of exactly `program`; null when it is. */
export function packHit(file: string, packed: Uint8Array, program: Uint8Array): string | null {
  let opened: Buffer;
  try {
    opened = gunzipSync(packed, { maxOutputLength: MOST_OPENED });
  } catch {
    return `${file}: does not open`;
  }
  return opened.equals(program) ? null : `${file}: does not open to exactly the program it stands for`;
}
