import { createHash } from "node:crypto";
import { chmodSync, createReadStream, fstatSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync, type BigIntStats } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { CliError } from "../core/errors.ts";

/**
 * Folders with a model's own files and nothing else. A library takes what it finds in a folder, and a file more can be
 * other weights, so a program of a kit gets the files that the kit names and never the person's folder as it is.
 */
export interface Piece { path: string; sha256: string; bytes: number; /** Where it lies on this machine, when that is not `path` in the folder. */ from?: string }

/** Up to this size a file is copied: some engines take a model's settings only from a file that really lies in its folder. */
const COPIED_MAX = 1 << 20;
const shaOf = (b: Buffer | string): string => createHash("sha256").update(b).digest("hex");

/** Whether anything lies in the folder beside these files. */
export function moreThan(pieces: readonly Piece[], folder: string): boolean {
  const own = new Set(pieces.map(f => f.path)), dirs = new Set([...own].flatMap(p => p.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"))));
  const more = (at: string, name: string): boolean => readdirSync(at, { withFileTypes: true }).some(e => {
    const path = name + e.name;
    return !own.has(path) && !(e.isDirectory() && dirs.has(path) && !more(join(at, e.name), path + "/"));
  });
  try { return more(folder, ""); } catch { return true; }
}

/** The files laid out at `place`: the large ones as links, the small ones as copies that are held to their digest once more. `texts` are written as they stand. */
export function layOut(pieces: readonly Piece[], folder: string, place: string, texts: Readonly<Record<string, string>> = {}): void {
  rmSync(place, { recursive: true, force: true });
  const dir = (at: string) => { mkdirSync(at, { recursive: true }); for (let p = at; p.length >= place.length; p = dirname(p)) chmodSync(p, 0o755); };
  const put = (to: string, bytes: Buffer | string) => { writeFileSync(to, bytes, { mode: 0o644 }); chmodSync(to, 0o644); };
  dir(place);
  for (const f of pieces) {
    const from = f.from ?? resolve(folder, f.path), to = join(place, f.path);
    dir(dirname(to));
    if (f.bytes <= COPIED_MAX) {
      const bytes = readFileSync(from);
      if (shaOf(bytes) !== f.sha256) throw new CliError("model_revision_differs", "A file of the model changed while it was made ready.", "usage", "Nothing was started. Leave the model's folder as it is, then start again.");
      put(to, bytes);
      continue;
    }
    if (![symlinkSync, linkSync].some(way => { try { way(from, to); return true; } catch { return false; } })) {
      throw new CliError("kit_step_failed", "The model's folder holds other files too, and this system lets this user make no link to the model's own.", "machine", "Nothing was started. Give --model a folder with this model's files and nothing else.", { retry: false });
    }
  }
  for (const [name, text] of Object.entries(texts)) put(join(place, name), text);
}

/** What is looked at in a person's folder before it is said that a file is not there. */
const FILES_MAX = 20_000, DEEP_MAX = 8;
const identity = (s: BigIntStats) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
function sameFile(path: string, was: string | undefined): boolean {
  try {
    const now = statSync(path, { bigint: true });
    return now.isFile() && identity(now) === was;
  } catch { return false; }
}
/** Compare the open file with its path again after the last file has been read. `theirs`: a kit for a person's own program, so these are the files of its copy. */
export function confirmFiles(files: ReadonlyMap<string, string>, theirs?: string): void {
  for (const [path, was] of files) {
    if (!sameFile(path, was)) throw theirs === undefined ? new CliError("model_revision_differs", "A file of the model changed while it was being checked.", "usage", "Keep the folder unchanged and run the check again.")
      : new CliError("model_revision_differs", "A file of your program changed while it was being checked.", "usage", "Leave the copy of your program as it is and run the check again.");
  }
}
/** Under the home lock, reuse the earlier comparison only while the file still has that identity. */
export async function recheckFiles(pieces: readonly Piece[], folder: string, files: ReadonlyMap<string, string>, signal?: AbortSignal): Promise<Map<string, string>> {
  // The search by digest may also have read unrelated files of a matching size.
  const checked = new Map<string, string>();
  for (const piece of pieces) {
    const path = join(folder, piece.path), was = files.get(path);
    if (was && sameFile(path, was)) {
      checked.set(path, was);
      continue;
    }
    try {
      const now = statSync(path);
      if (now.isFile() && now.size === piece.bytes && await digest(path, checked, signal) === piece.sha256) continue;
    } catch { /* A missing or unreadable file no longer matches. */ }
    if (signal?.aborted) throw new CliError("call_cancelled", "Stopped the update before switching kits.", "stopped", "Nothing was switched.", { retry: false });
    throw new CliError("model_revision_differs", "A file of the model changed during the update.", "usage", "Nothing was switched. Check the model folder and try again.");
  }
  return checked;
}
export const digest = async (path: string, files: Map<string, string>, signal?: AbortSignal): Promise<string> => {
  const h = createHash("sha256");
  const input = createReadStream(path, { highWaterMark: 4 << 20, ...(signal && { signal }) });
  input.once("open", fd => {
    try { files.set(path, identity(fstatSync(fd, { bigint: true }))); }
    catch { input.destroy(new Error("Could not identify the model file")); }
  });
  for await (const piece of input) h.update(piece as Buffer);
  if (!files.has(path)) throw new Error("Could not identify the model file");
  return h.digest("hex");
};
/** Every file of a wanted size in a folder. A folder in the folder is looked into, a link to a folder is not. */
function* ofSize(wanted: readonly Piece[], folder: string): Generator<{ path: string; bytes: number }> {
  const sizes = new Set(wanted.map(w => w.bytes));
  let left = FILES_MAX;
  const look = function* (dir: string, deep: number): Generator<{ path: string; bytes: number }> {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (--left < 0) return;
      const path = join(dir, e.name);
      if (e.isDirectory()) { if (deep < DEEP_MAX) yield* look(path, deep + 1); continue; }
      const s = (() => { try { return statSync(path); } catch { return null; } })();
      if (s?.isFile() && sizes.has(s.size)) yield { path, bytes: s.size };
    }
  };
  yield* look(folder, 0);
}
/** What lies in a folder by its digest, under every name it has there. Only a file of a wanted size is read, and the size alone decides nothing. */
async function byDigest(wanted: readonly Piece[], folder: string, signal?: AbortSignal, files = new Map<string, string>()): Promise<Map<string, string[]>> {
  const at = new Map<string, string[]>();
  for (const f of ofSize(wanted, folder)) {
    if (signal?.aborted) break;
    const sha = await digest(f.path, files, signal).catch(() => null);
    if (sha !== null) at.set(sha, [...at.get(sha) ?? [], f.path]);
  }
  if (signal?.aborted) throw new CliError("call_cancelled", "Stopped before every file was read.", "stopped", "Nothing was started.", { retry: false });
  confirmFiles(files);
  return at;
}
/** Where each of these files lies in a folder, by what is in it and not by its name. */
export async function findByDigest(wanted: readonly Piece[], folder: string, signal?: AbortSignal): Promise<{ found: Piece[]; missing: number }> {
  const at = await byDigest(wanted, folder, signal), found = wanted.flatMap(w => { const from = at.get(w.sha256)?.[0]; return from === undefined ? [] : [{ ...w, from }]; });
  return { found, missing: wanted.length - found.length };
}
/**
 * The same files by the names that they have in this folder. One that lies there twice counts twice: which of its names a
 * program asks for, nobody but that program knows. `sizes` reads none of them and goes by the size alone.
 */
export async function namesHere(wanted: readonly Piece[], folder: string, signal?: AbortSignal, sizes = false, files?: Map<string, string>): Promise<{ found: Piece[]; missing: number }> {
  const name = (path: string) => relative(folder, path).split(sep).join("/");
  if (sizes) {
    const there = [...ofSize(wanted, folder)], has = new Set(there.map(f => f.bytes));
    return { found: there.map(f => ({ path: name(f.path), bytes: f.bytes, sha256: "" })), missing: wanted.filter(w => !has.has(w.bytes)).length };
  }
  const at = await byDigest(wanted, folder, signal, files);
  return { found: wanted.flatMap(w => (at.get(w.sha256) ?? []).map(path => ({ ...w, path: name(path) }))), missing: wanted.filter(w => !at.has(w.sha256)).length };
}
