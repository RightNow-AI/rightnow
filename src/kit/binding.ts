import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readlinkSync, type BigIntStats } from "node:fs";
import { posix } from "node:path";

/** Shared with the preflight that names invalid entries without opening model files. */
export const WALK_ENTRIES = 20_000;
export const WALK_DEPTH = 30;
const ALLOWED_DOT_FILES: ReadonlySet<string> = new Set([".gitignore", ".gitattributes"]);

/** Check a single component before joining it to any parent path. */
export const bindingName = (name: string): boolean =>
  name !== "" && name !== "." && name !== ".." && !/[^\x20-\x7e]|["\\/]/.test(name);

/** Directory streams can report DT_UNKNOWN. Both walks classify the name by lstat instead. */
export function bindingEntryProblem(name: string, st: BigIntStats) {
  if (st.isSymbolicLink()) return "link";
  if (st.isDirectory()) return name.startsWith(".") ? "hidden" : null;
  if (!st.isFile()) return "not_a_file";
  if (name.startsWith(".") && !ALLOWED_DOT_FILES.has(name.toLowerCase())) return "hidden";
  return st.nlink === 1n ? null : "hard_link";
}

type Facts = Pick<BigIntStats, "size" | "ino" | "mtimeNs" | "ctimeNs">;
type WalkFacts = Facts & Pick<BigIntStats, "dev">;
type Row = [string, string, string, string, string];

/** The device must agree during this walk. A later mount can assign a new number. */
export const sameWalkEntry = (a: WalkFacts, b: WalkFacts): boolean =>
  typeof a.dev === "bigint" && a.dev === b.dev && a.ino === b.ino && a.size === b.size &&
  a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;

/** Kept on this machine only. No integer passes through a floating-point conversion. */
export function bindingRow(path: string, s: Facts): Row {
  const fields = [s.size, s.ino, s.mtimeNs, s.ctimeNs];
  if (!fields.every(n => typeof n === "bigint")) throw new Error("Missing file information.");
  return [path, String(s.size), String(s.ino), String(s.mtimeNs), String(s.ctimeNs)];
}

/** The private checker uses exactly these ASCII bytes, including the root as ".". */
export function bindingDigest(rows: Row[]): string {
  rows.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const hash = createHash("sha256").update("[");
  let previous: string | undefined;
  for (const row of rows) {
    if (previous === row[0]) throw new Error("Duplicate folder entry.");
    if (previous !== undefined) hash.update(",");
    hash.update(JSON.stringify(row));
    previous = row[0];
  }
  return hash.update("]").digest("hex");
}

const descriptor = (fd: number) => "/proc/self/fd/" + fd;
const openDir = (path: string) => openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);

/** Each name is relative to an open parent, including the folders above the model. */
function openRoot(folder: string): number {
  let fd = openDir("/");
  try {
    for (const part of folder.slice(1).split("/")) {
      const parent = fd;
      fd = openDir(descriptor(parent) + "/" + part);
      closeSync(parent);
    }
    return fd;
  } catch (e) {
    closeSync(fd);
    throw e;
  }
}

/**
 * Compare the verifier's local observation with this reading before starting a private kit.
 * The checker verifies the file contents. This walk only reads metadata from open handles.
 * A missing Linux facility, incomplete walk or changed directory never gives a partial result.
 * Recheck before use. A matching observation cannot make a writable directory immutable.
 */
export function privateFolderBinding(folder: string): string | null {
  if (process.platform !== "linux" || folder === "/" || !posix.isAbsolute(folder) || posix.resolve(folder) !== folder ||
      !constants.O_NOFOLLOW || !constants.O_DIRECTORY || !constants.O_NONBLOCK) return null;
  const rows: Row[] = [];
  let seen = 0;
  const visit = (fd: number, rel: string, depth: number, named?: BigIntStats): boolean => {
    if (depth > WALK_DEPTH) return false;
    const start = fstatSync(fd, { bigint: true });
    if (!start.isDirectory() || (named && !sameWalkEntry(named, start))) return false;
    const dir = opendirSync(descriptor(fd));
    const before = rows.length;
    try {
      for (let entry = dir.readSync(); entry !== null; entry = dir.readSync()) {
        const name = entry.name;
        if (++seen > WALK_ENTRIES || !bindingName(name)) return false;
        const child = descriptor(fd) + "/" + name;
        const stat = lstatSync(child, { bigint: true });
        if (bindingEntryProblem(name, stat)) return false;
        const path = rel ? rel + "/" + name : name;
        if (stat.isDirectory()) {
          const sub = openDir(child);
          try {
            if (!visit(sub, path, depth + 1, stat)) return false;
          } finally {
            closeSync(sub);
          }
        } else {
          const file = openSync(child, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
          try {
            const s = fstatSync(file, { bigint: true });
            if (!s.isFile() || s.nlink !== 1n || !sameWalkEntry(stat, s)) return false;
            rows.push(bindingRow(path, s));
          } finally {
            closeSync(file);
          }
        }
      }
    } finally {
      dir.closeSync();
    }
    if (rows.length === before) return false;
    const end = fstatSync(fd, { bigint: true });
    if (!sameWalkEntry(start, end)) return false;
    rows.push(bindingRow(rel || ".", end));
    return true;
  };
  try {
    const root = openRoot(folder);
    try {
      if (!visit(root, "", 0) || readlinkSync(descriptor(root)) !== folder) return null;
      return bindingDigest(rows);
    } finally {
      closeSync(root);
    }
  } catch {
    return null;
  }
}
