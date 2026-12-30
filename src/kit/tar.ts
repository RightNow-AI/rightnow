import { chmodSync, closeSync, constants, copyFileSync, mkdirSync, openSync, readSync, symlinkSync, writeSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { CliError, localWriteReason, writeLast } from "../core/errors.ts";
import { RELPATH, type AnyManifest } from "./manifest.ts";
import type { KitModes } from "./pull.ts";

/**
 * Unpack a kit archive into an empty folder, trusting nothing in it. Only plain files at relative paths inside the kit,
 * and the folders they sit in, are written; a link, a device, an absolute path, `..`, a name the signed list does not
 * hold (a folder no listed file sits in too), a size or sha256 that differs, a name given twice, or a file of the list
 * that is missing stops the unpack. File modes come
 * from the signed list, never from the archive: `modes` (kit/pull.ts kitModes) says which, this user's alone unless the
 * pull was asked to share the kit. Reads ustar with pax (`x`, `g`) and GNU long names (`L`).
 *
 * The kit packer writes the one archive a customer downloads with manifest.json first
 * and every file under one folder `kit/`; the signed list names the files without it. An archive whose first file is
 * `kit/manifest.json` is read that way: every member must then sit under `kit/`, which is taken off its name. Any
 * other archive holds its files at the top, as the signed list names them.
 */

const BLOCK = 512;
const CHUNK = 1 << 20;

function bad(why: string, data?: Record<string, unknown>): CliError {
  return new CliError("kit_archive_invalid", `The kit archive is not valid: ${why}.`, "refused", writeLast("Nothing was installed. Run the same kit pull again."), { data });
}

/**
 * Is `e` this machine refusing a write (a full disk, a folder this user cannot write)? The one rule local_write reads
 * (core/errors.ts localWriteReason). Such an error is never a fault of the kit or a dropped download: running the same
 * command again cannot help until a person frees space or names another folder.
 */
export function diskError(e: unknown): boolean {
  return localWriteReason(e) !== null;
}

/** One write's refusal when it takes no byte: the disk is full, as the machine's own ENOSPC says it (local_write). */
const noProgress = () => Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC", syscall: "write" });

/**
 * All of `buf`, written at the file's place: a write that takes only part of it (a disk that fills) is made again with
 * what is left, and one that takes nothing is the disk full. `write` is one write, returning the bytes it took.
 */
export function writeAll(fd: number, buf: Uint8Array, write: (fd: number, part: Uint8Array) => number = (f, b) => writeSync(f, b)): void {
  for (let done = 0; done < buf.length; ) {
    const n = write(fd, done === 0 ? buf : buf.subarray(done));
    if (!(n > 0)) throw noProgress();
    done += n;
  }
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

/** This user's alone (kit/pull.ts kitModes, without --shared): what `unpack` writes when it is given no modes. */
const PRIVATE: KitModes = { folder: 0o700, file: 0o600, program: 0o700 };

/** One entry of an archive: its name with every header's word on it, and its bytes, which are read before the next one or passed over. */
interface Member { offset: number; type: string; name: string; link: string; runs(): boolean; size: number; bytes(chunk: Buffer, each: (part: Buffer) => void): void }

/** The entries of a tar, in their order: ustar, with pax (`x`, `g`) and GNU long names (`L`, `K`). Nothing is judged here but the headers themselves. */
function* members(fd: number): Generator<Member> {
  const header = Buffer.alloc(BLOCK);
  let pos = 0, paxPath: string | null = null, paxLink: string | null = null, paxSize: number | null = null, longName: string | null = null, longLink: string | null = null;
  const read = (buf: Buffer, len: number) => {
    const n = readSync(fd, buf, 0, len, pos);
    if (n !== len) throw bad("it ends early");
    pos += len;
  };
  for (;;) {
    read(header, BLOCK);
    if (header.every((b) => b === 0)) return;
    if (!checksumOk(header)) throw bad("a header checksum is wrong");
    const type = header[156] === 0 ? "0" : String.fromCharCode(header[156]!);
    const own = octal(header, 124, 12, "size");
    if (type === "x" || type === "g" || type === "L" || type === "K") {
      if (own > CHUNK) throw bad("a header record is too large");
      const body = Buffer.alloc(own);
      read(body, own);
      pos += pad(own) - own;
      if (type === "x") {
        const kv = parsePax(body);
        paxPath = kv.get("path") ?? null;
        paxLink = kv.get("linkpath") ?? null;
        const s = kv.get("size");
        if (s !== undefined && !/^[0-9]{1,15}$/.test(s)) throw bad("a pax size is not a number");
        paxSize = s === undefined ? null : Number(s);
      } else if (type === "L") {
        longName = text(body, 0, body.length);
      } else if (type === "K") {
        longLink = text(body, 0, body.length);
      }
      continue;
    }
    const magic = header.subarray(257, 262).toString("latin1");
    const ustarName = magic === "ustar" && header[345] !== 0 ? `${text(header, 345, 155)}/${text(header, 0, 100)}` : text(header, 0, 100);
    const size = paxSize ?? own, name = (paxPath ?? longName ?? ustarName).replace(/^(\.\/)+/, ""), start = pos;
    let left = size;
    yield { offset: start - BLOCK, type, name: type === "5" ? name.replace(/\/+$/, "") : name, link: paxLink ?? longLink ?? text(header, 157, 100), runs: () => (octal(header, 100, 8, "mode") & 0o100) !== 0, size, bytes(chunk, each) {
      while (left > 0) {
        const n = Math.min(left, chunk.length);
        read(chunk, n);
        each(chunk.subarray(0, n));
        left -= n;
      }
    } };
    paxPath = paxLink = paxSize = longName = longLink = null;
    pos = start + pad(size);
  }
}

/** `write` is for tests only: one write of a file's bytes, returning those it took (writeAll). */
export function unpack(archive: string, dest: string, m: Pick<AnyManifest, "files">, modes: KitModes = PRIVATE, write?: (fd: number, part: Uint8Array) => number): Unpacked {
  const want = new Map(m.files.map((f) => [f.path, f]));
  // The folders the listed files sit in: the only folder entries an archive may hold. Their files make them.
  const folders = new Set<string>();
  for (const f of m.files) for (let i = f.path.indexOf("/"); i !== -1; i = f.path.indexOf("/", i + 1)) folders.add(f.path.slice(0, i));
  const done = new Set<string>();
  const fd = openSync(archive, "r");
  const chunk = Buffer.alloc(CHUNK);
  let bytes = 0;
  /** null until the first member: whether every name sits under the kit's one folder `kit/`. */
  let top: boolean | null = null;
  try {
    for (const m of members(fd)) {
      const { type, size } = m;
      let name = m.name;
      if (top === null && type !== "5") top = name === "kit/manifest.json";
      if (top) {
        if (type === "5" && name === "kit") name = "";
        else if (name.startsWith("kit/")) name = name.slice(4);
        else throw bad("it holds a file outside its kit/ folder");
      }
      if (type === "5" && (name === "" || name === ".")) continue;
      if (!RELPATH.test(name)) throw bad("it holds a path outside the kit");
      if (type === "5") {
        if (size !== 0) throw bad("a folder entry has a size");
        // Before the first file, the packer's own kit/ folder may come first. Any other folder holds a listed file, or
        // the kit would keep a folder its list never names (one in the place of the kit's lock among them).
        const packer = top === null && (name === "kit" || folders.has(name.replace(/^kit\//, "")));
        if (!folders.has(name) && !packer) throw bad("it holds a folder the signed list does not name");
        continue;
      }
      if (type !== "0") throw bad("it holds a link or a special file; only plain files are allowed");
      const f = want.get(name);
      if (!f) throw bad("it holds a file the signed list does not name");
      if (done.has(name)) throw bad("it holds a file twice");
      if (size !== f.bytes) throw bad("a file's size differs from the signed list");
      const target = join(dest, name);
      mkdirSync(dirname(target), { recursive: true, mode: modes.folder });
      // "wx": never follow or reuse something already at that name.
      const out = openSync(target, "wx", 0o600);
      const hash = new Bun.CryptoHasher("sha256");
      try {
        m.bytes(chunk, (part) => {
          hash.update(part);
          // The bytes hashed are the bytes written, every one of them, or the machine's own refusal.
          writeAll(out, part, write);
        });
      } finally {
        closeSync(out);
      }
      if (hash.digest("hex") !== f.sha256) throw bad("a file's sha256 differs from the signed list");
      chmodSync(target, f.executable ? modes.program : modes.file);
      done.add(name);
      bytes += size;
    }
  } catch (e) {
    if (e instanceof CliError) throw e;
    // A full disk or a folder this user cannot write: the errno error as it is, so it reads as this machine's, and it
    // stays out of the kit report.
    if (diskError(e)) throw e;
    // A name already there (EEXIST) or one the file system cannot hold as written (EINVAL), in a folder this pull made
    // and only it writes: a name of the signed list that cannot be written back as the list names it. The kit is at
    // fault, so it is reported.
    const code = (e as { code?: unknown } | null)?.code;
    if (code === "EEXIST" || code === "EINVAL") throw bad("a file could not be written as the signed list names it");
    // Any other refusal (a file another program holds, a path too long for this machine): the archive's sha256 already
    // matched the signed list, so it is not the kit's fault, and `local_write` keeps it out of the kit report.
    throw bad("a file could not be written", { local_write: true });
  } finally {
    closeSync(fd);
  }
  if (done.size !== want.size) throw bad("a file of the signed list is missing");
  return { files: done.size, bytes };
}

/** A name inside of a folder, on every system: no root, no way up, no letter of a drive, nothing that ends a line. */
const INSIDE = /^(?!\/)[^\x00-\x1f\x7f\\:*?"<>|]{1,400}$/;
const inside = (name: string): boolean => INSIDE.test(name) && name.split("/").every((p) => p !== "" && p !== "." && p !== ".." && !/[. ]$/.test(p));

/**
 * Unpack an archive whose own sha256 was just held to a list of ours, into an empty folder: files, folders, and links that
 * lead to a place inside of it. A device, an absolute path, `..`, a link out of the folder, a name given twice, or more than
 * `most` bytes stops it. Two names that differ only in small and capital letters are two files, as in every Linux archive of
 * a Python, and one name on a disk that takes them for the same. Every link is made last, so no file is ever written through
 * one. It says how much it wrote. `write` is for tests only, as in unpack.
 */
export function unpackTree(archive: string, dest: string, most: number, write?: (fd: number, part: Uint8Array) => number): number {
  const entries = checkedTree(archive, dest, most, write);
  let step = entries.next();
  while (!step.done) step = entries.next();
  return step.value;
}

/** Give the other downloads and the progress line time between batches. A stop also closes the archive. */
export async function unpackBeside(archive: string, dest: string, most: number, checkpoint: (offset: number) => void, write?: (fd: number, part: Uint8Array) => number): Promise<number> {
  const entries = checkedTree(archive, dest, most, write);
  try {
    for (;;) {
      const step = entries.next();
      if (step.done) return step.value;
      await new Promise<void>(resolve => setImmediate(resolve));
      checkpoint(step.value);
    }
  } finally { entries.return(0); }
}

function* checkedTree(archive: string, dest: string, most: number, write?: (fd: number, part: Uint8Array) => number): Generator<number, number> {
  try { return yield* tree(archive, dest, most, write); } catch (e) {
    // This machine's own refusal stays as it is.
    if (e instanceof CliError || diskError(e)) throw e;
    throw bad((e as { code?: unknown } | null)?.code === "EEXIST" ? "it holds a name twice" : "a file of it could not be written");
  }
}
function* tree(archive: string, dest: string, most: number, write?: (fd: number, part: Uint8Array) => number): Generator<number, number> {
  const fd = openSync(archive, "r"), chunk = Buffer.alloc(CHUNK), done = new Set<string>(), links: { name: string; to: string }[] = [];
  let bytes = 0, batch = 0;
  try {
    for (const m of members(fd)) {
      if (++batch % 64 === 0) yield m.offset;
      if (m.type === "5" && (m.name === "" || m.name === ".")) continue;
      if (!inside(m.name)) throw bad("it holds a path outside of its folder");
      const at = join(dest, m.name);
      if (m.type === "5") { mkdirSync(at, { recursive: true, mode: 0o755 }); continue; }
      if (done.has(m.name)) throw bad("it holds a name twice");
      done.add(m.name);
      // A second name for a file counts from the archive's own top, and a link from the folder that it lies in.
      if (m.type === "1" || m.type === "2") {
        const to = m.type === "1" ? m.link.replace(/^(\.\/)+/, "") : posix.normalize(posix.join(posix.dirname(m.name), m.link));
        if (m.link.startsWith("/") || !inside(to)) throw bad("it holds a link out of its folder");
        links.push({ name: m.name, to });
        continue;
      }
      if (m.type !== "0") throw bad("it holds something that is no file, no folder and no link");
      if ((bytes += m.size) > most) throw bad("it is larger than its list says");
      mkdirSync(dirname(at), { recursive: true, mode: 0o755 });
      // "wx": never through something that lies there already.
      const runs = m.runs(), out = openSync(at, "wx", 0o600);
      try { m.bytes(chunk, (part) => writeAll(out, part, write)); } finally { closeSync(out); }
      chmodSync(at, runs ? 0o755 : 0o644);
    }
  } finally { closeSync(fd); }
  // A link below another link would be made at that one's end, with a way that was counted from its own name: `d/e/l -> x` and
  // `d/e/l/y -> z` would lead from x three folders up, out of here.
  const linked = new Set(links.map((l) => l.name.toLowerCase()));
  for (const { name } of links) for (let i = name.indexOf("/"); i !== -1; i = name.indexOf("/", i + 1)) if (linked.has(name.slice(0, i).toLowerCase())) throw bad("it holds a link below a link");
  for (const { name, to } of links) {
    const at = join(dest, name);
    mkdirSync(dirname(at), { recursive: true, mode: 0o755 });
    // A system that lets this user make no link gets the file itself.
    try { symlinkSync(posix.relative(posix.dirname(name), to), at); } catch (e) {
      if ((e as { code?: string }).code === "EEXIST") throw bad("it holds a name twice");
      try { copyFileSync(join(dest, to), at, constants.COPYFILE_EXCL); } catch (x) { if (localWriteReason(x) === "disk_full") throw x; throw bad("it holds a link that leads nowhere"); }
    }
  }
  return bytes;
}
