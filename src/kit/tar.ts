import { chmodSync, closeSync, mkdirSync, openSync, readSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { CliError, tellPerson } from "../core/errors.ts";
import { RELPATH, type Manifest } from "./manifest.ts";

/**
 * Unpack a kit archive into an empty folder, trusting nothing in it. Only plain files and folders at relative paths
 * inside the kit are written; a link, a device, an absolute path, `..`, a name the signed list does not hold, a size
 * or sha256 that differs, a name given twice, or a file of the list that is missing stops the unpack. File modes come
 * from the signed list, never from the archive. Reads ustar with pax (`x`, `g`) and GNU long names (`L`).
 *
 * The kit packer writes the one archive a customer downloads with manifest.json first
 * and every file under one folder `kit/`; the signed list names the files without it. An archive whose first file is
 * `kit/manifest.json` is read that way: every member must then sit under `kit/`, which is taken off its name. Any
 * other archive holds its files at the top, as the signed list names them.
 */

const BLOCK = 512;
const CHUNK = 1 << 20;

function bad(why: string, data?: Record<string, unknown>): CliError {
  return new CliError("kit_archive_invalid", `The kit archive is not valid: ${why}.`, "refused", `Nothing was installed. ${tellPerson()}`, { data });
}

/** The error codes of a write this machine refused: a full disk or quota, a folder this user cannot write, a path that is not a folder. */
const DISK_CODES: ReadonlySet<string> = new Set(["ENOSPC", "EDQUOT", "EACCES", "EPERM", "EROFS", "ENOTDIR", "EISDIR"]);

/**
 * Is `e` this machine refusing a write (a full disk, a folder this user cannot write)? Such an error is thrown as it
 * is, never as a fault of the kit or a dropped download: running the same command again cannot help until a person
 * frees space or names another folder.
 */
export function diskError(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" && DISK_CODES.has(code);
}

function text(b: Buffer, start: number, len: number): string {
  const s = b.subarray(start, start + len);
  const end = s.indexOf(0);
  return s.subarray(0, end === -1 ? s.length : end).toString("utf8");
}

function octal(b: Buffer, start: number, len: number, field: string): number {
  const f = b.subarray(start, start + len);
  if (f[0]! & 0x80) {
    // GNU base-256 for large sizes
    let n = 0;
    for (let i = 1; i < f.length; i++) n = n * 256 + f[i]!;
    if ((f[0]! & 0x7f) !== 0 || !Number.isSafeInteger(n)) throw bad(`a ${field} is out of range`);
    return n;
  }
  const s = f.toString("latin1").replace(/[\0 ]+$/, "").replace(/^ +/, "");
  if (s === "") return 0;
  if (!/^[0-7]{1,12}$/.test(s)) throw bad(`a ${field} is not a number`);
  return parseInt(s, 8);
}

function checksumOk(h: Buffer): boolean {
  const want = octal(h, 148, 8, "checksum");
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : h[i]!;
  return sum === want;
}

function parsePax(body: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let i = 0;
  while (i < body.length) {
    if (body[i] === 0) break;
    const sp = body.indexOf(0x20, i);
    if (sp === -1 || sp - i > 10) throw bad("a pax record is malformed");
    const len = Number(body.subarray(i, sp).toString("latin1"));
    if (!Number.isInteger(len) || len < 5 || i + len > body.length || body[i + len - 1] !== 0x0a) throw bad("a pax record is malformed");
    const rec = body.subarray(sp + 1, i + len - 1).toString("utf8");
    const eq = rec.indexOf("=");
    if (eq <= 0) throw bad("a pax record is malformed");
    out.set(rec.slice(0, eq), rec.slice(eq + 1));
    i += len;
  }
  return out;
}

const pad = (n: number) => Math.ceil(n / BLOCK) * BLOCK;

export interface Unpacked {
  files: number;
  bytes: number;
}

export function unpack(archive: string, dest: string, m: Manifest): Unpacked {
  const want = new Map(m.files.map((f) => [f.path, f]));
  const done = new Set<string>();
  const fd = openSync(archive, "r");
  const header = Buffer.alloc(BLOCK);
  const chunk = Buffer.alloc(CHUNK);
  let pos = 0;
  let paxPath: string | null = null;
  let paxSize: number | null = null;
  let longName: string | null = null;
  let bytes = 0;
  /** null until the first member: whether every name sits under the kit's one folder `kit/`. */
  let top: boolean | null = null;
  const read = (buf: Buffer, len: number) => {
    const n = readSync(fd, buf, 0, len, pos);
    if (n !== len) throw bad("it ends early");
    pos += len;
  };
  try {
    for (;;) {
      read(header, BLOCK);
      if (header.every((b) => b === 0)) break;
      if (!checksumOk(header)) throw bad("a header checksum is wrong");
      const type = header[156] === 0 ? "0" : String.fromCharCode(header[156]!);
      const own = octal(header, 124, 12, "size");
      if (type === "x" || type === "g" || type === "L") {
        if (own > CHUNK) throw bad("a header record is too large");
        const body = Buffer.alloc(own);
        read(body, own);
        pos += pad(own) - own;
        if (type === "x") {
          const kv = parsePax(body);
          paxPath = kv.get("path") ?? null;
          const s = kv.get("size");
          if (s !== undefined && !/^[0-9]{1,15}$/.test(s)) throw bad("a pax size is not a number");
          paxSize = s === undefined ? null : Number(s);
        } else if (type === "L") {
          longName = text(body, 0, body.length);
        }
        continue;
      }
      const magic = header.subarray(257, 262).toString("latin1");
      const ustarName = magic === "ustar" && header[345] !== 0 ? `${text(header, 345, 155)}/${text(header, 0, 100)}` : text(header, 0, 100);
      const size = paxSize ?? own;
      let name = paxPath ?? longName ?? ustarName;
      paxPath = paxSize = longName = null;
      name = name.replace(/^(\.\/)+/, "");
      if (type === "5") name = name.replace(/\/+$/, "");
      if (top === null && type !== "5") top = name === "kit/manifest.json";
      if (top) {
        if (type === "5" && name === "kit") name = "";
        else if (name.startsWith("kit/")) name = name.slice(4);
        else throw bad("it holds a file outside its kit/ folder");
      }
      if (type === "5" && (name === "" || name === ".")) {
        pos += pad(size);
        continue;
      }
      if (!RELPATH.test(name)) throw bad("it holds a path outside the kit");
      if (type === "5") {
        if (size !== 0) throw bad("a folder entry has a size");
        mkdirSync(join(dest, name), { recursive: true, mode: 0o755 });
        continue;
      }
      if (type !== "0") throw bad("it holds a link or a special file; only plain files are allowed");
      const f = want.get(name);
      if (!f) throw bad("it holds a file the signed list does not name");
      if (done.has(name)) throw bad("it holds a file twice");
      if (size !== f.bytes) throw bad("a file's size differs from the signed list");
      const target = join(dest, name);
      mkdirSync(dirname(target), { recursive: true, mode: 0o755 });
      // "wx": never follow or reuse something already at that name.
      const out = openSync(target, "wx", 0o600);
      const hash = new Bun.CryptoHasher("sha256");
      try {
        let left = size;
        while (left > 0) {
          const n = Math.min(left, CHUNK);
          read(chunk, n);
          hash.update(chunk.subarray(0, n));
          writeSync(out, chunk, 0, n);
          left -= n;
        }
      } finally {
        closeSync(out);
      }
      pos += pad(size) - size;
      if (hash.digest("hex") !== f.sha256) throw bad("a file's sha256 differs from the signed list");
      chmodSync(target, f.executable ? 0o755 : 0o644);
      done.add(name);
      bytes += size;
    }
  } catch (e) {
    if (e instanceof CliError) throw e;
    // A full disk or a folder this user cannot write: the errno error as it is, so it reads as this machine's.
    if (diskError(e)) throw e;
    // Any other refusal of a write or a read: the archive's sha256 already matched the signed list, so it is not the
    // kit's fault, and `local_write` keeps it out of the kit report.
    throw bad("a file could not be written", { local_write: true });
  } finally {
    closeSync(fd);
  }
  if (done.size !== want.size) throw bad("a file of the signed list is missing");
  return { files: done.size, bytes };
}
