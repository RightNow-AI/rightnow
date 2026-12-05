/**
 * Writes an npm package tarball (.tgz) with the file modes we give it. `npm pack` on Windows packs every file 0644, so
 * a binary published from there arrives without its executable bit; this writer sets each mode itself and runs the
 * same on every machine. Plain ustar: regular files under `package/`, uid and gid 0, npm's own fixed date, gzip.
 */
import { gunzipSync, gzipSync } from "node:zlib";

export type TarEntry = { path: string; bytes: Uint8Array; mode: number };

/** 1985-10-26T08:15:00Z, the date npm writes into every tarball so the bytes depend on the content only. */
const MTIME = 499162500;

const octal = (n: number, width: number): string => `${n.toString(8).padStart(width - 1, "0")}\0`;

export function tgz(entries: TarEntry[]): Buffer {
  const parts: Buffer[] = [];
  for (const e of entries) {
    const name = `package/${e.path}`;
    if (Buffer.byteLength(name) > 100 || !/^[\w./-]+$/.test(name) || name.includes("..")) throw new Error(`not a plain tar name: ${name}`);
    const h = Buffer.alloc(512);
    h.write(name, 0, 100, "utf8");
    h.write(octal(e.mode, 8), 100, "ascii");
    h.write(octal(0, 8), 108, "ascii");
    h.write(octal(0, 8), 116, "ascii");
    h.write(octal(e.bytes.length, 12), 124, "ascii");
    h.write(octal(MTIME, 12), 136, "ascii");
    h.write("        ", 148, "ascii");
    h.write("0", 156, "ascii");
    h.write("ustar\0", 257, "ascii");
    h.write("00", 263, "ascii");
    let sum = 0;
    for (const b of h) sum += b;
    h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");
    parts.push(h, Buffer.from(e.bytes), Buffer.alloc((512 - (e.bytes.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts), { level: 9 });
}

/** The entries of a tarball tgz() wrote (or any plain ustar of regular files): for tests and the read-back. */
export function untgz(gz: Uint8Array): Array<{ path: string; mode: number; bytes: Buffer }> {
  const tar = gunzipSync(gz);
  const out: Array<{ path: string; mode: number; bytes: Buffer }> = [];
  for (let at = 0; at + 512 <= tar.length; ) {
    const h = tar.subarray(at, at + 512);
    if (h.every((b) => b === 0)) break;
    const text = (o: number, l: number) => h.subarray(o, o + l).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(text(124, 12), 8);
    out.push({ path: text(0, 100), mode: parseInt(text(100, 8), 8), bytes: Buffer.from(tar.subarray(at + 512, at + 512 + size)) });
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
