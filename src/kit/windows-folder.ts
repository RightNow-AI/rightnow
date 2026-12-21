import { dlopen, FFIType, ptr } from "bun:ffi";
import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, rmdirSync } from "node:fs";
import { dirname, join, toNamespacedPath } from "node:path";
import { ownerOnlyProfilePath } from "../auth/store.ts";
import { ERRORS } from "../core/codes.ts";
import { CliError } from "../core/errors.ts";
import { pullFolderUnsafe } from "./owner.ts";

// MoveFileW, unlike a replacing rename, cannot overwrite an entry that appeared after our check.
// lstat alone does not identify every kind of Windows reparse point.
function load() {
  return dlopen("kernel32.dll", {
    GetFileAttributesW: { args: [FFIType.ptr], returns: FFIType.u32 },
    CreateFileW: { args: [FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.ptr], returns: FFIType.ptr },
    GetFileInformationByHandleEx: { args: [FFIType.ptr, FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
    CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
    MoveFileW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  });
}
let library: ReturnType<typeof load> | undefined;
function win() {
  try {
    return (library ??= load()).symbols;
  } catch {
    throw pullFolderUnsafe();
  }
}

const wide = (path: string) => Buffer.from(toNamespacedPath(path) + "\0", "utf16le");
const DIRECTORY = 0x10, REPARSE = 0x400;

// Read only the entry's metadata. Open the reparse point itself, with no data access or recall.
function folderTag(path: string): number | null {
  const name = wide(path), k = win();
  const attributes = k.GetFileAttributesW(ptr(name));
  if (attributes === 0xffffffff || (attributes & (DIRECTORY | REPARSE)) !== (DIRECTORY | REPARSE)) return null;
  // SHARE_READ | WRITE | DELETE, OPEN_EXISTING, BACKUP_SEMANTICS | OPEN_REPARSE_POINT | OPEN_NO_RECALL.
  const h = k.CreateFileW(ptr(name), 0, 7, null, 3, 0x02000000 | 0x00200000 | 0x00100000, null);
  if (h === null || Number(h) === -1) throw pullFolderUnsafe();
  try {
    const info = Buffer.alloc(8); // FileAttributeTagInfo: two DWORDs, attributes followed by tag.
    if (!k.GetFileInformationByHandleEx(h, 9, ptr(info), info.length)) throw pullFolderUnsafe();
    return info.readUInt32LE(4);
  } finally {
    k.CloseHandle(h);
  }
}

/** A child may not exist yet. Check the parents first, including for --shared, which only allows local readers.
 * No guesses from names. IO_REPARSE_TAG_CLOUD has sixteen variants, plus the older OneDrive and placeholder tags. */
export function checkWindowsPullLocation(dir: string, readTag = folderTag): void {
  const chain: string[] = [];
  for (let at = dir; ; at = dirname(at)) {
    chain.push(at);
    if (dirname(at) === at) break;
  }
  for (const path of chain.reverse()) {
    const tag = readTag(path);
    if (tag !== null && (((tag & ~0xf000) >>> 0) === 0x9000001a || tag === 0x80000021 || tag === 0x80000015)) {
      const e = ERRORS.kit_folder_synced;
      throw new CliError("kit_folder_synced", e.meaning, e.exit, e.next);
    }
  }
}

function plain(path: string) {
  const st = lstatSync(path, { bigint: true });
  if (st.isFile()) throw Object.assign(new Error("Not a directory"), { code: "ENOTDIR" });
  const name = wide(path);
  const attributes = win().GetFileAttributesW(ptr(name));
  if (st.isSymbolicLink() || (attributes & (DIRECTORY | REPARSE)) !== DIRECTORY) throw pullFolderUnsafe();
  return st;
}

/** Publish an empty private Windows folder. A second pull must never see the folder while
 * its parent's access list can still propagate into that pull's private partial download. */
function publish(dir: string, protect: (path: string) => void): void {
  const stage = join(dirname(dir), "." + randomBytes(9).toString("base64url"));
  mkdirSync(stage); // Exclusive. Never use a name that was already present.
  const made = plain(stage);
  const same = (at: string) => {
    const st = plain(at);
    if (st.dev !== made.dev || st.ino !== made.ino) throw pullFolderUnsafe();
  };
  let moved = false;
  try {
    if (readdirSync(stage).length) throw pullFolderUnsafe();
    protect(stage);
    same(stage);
    if (readdirSync(stage).length) throw pullFolderUnsafe();
    const from = wide(stage), to = wide(dir);
    moved = win().MoveFileW(ptr(from), ptr(to)) !== 0;
    // A concurrent creator may have won. Never adjust its permissions, even if they are too broad.
    if (moved) same(dir);
    else plain(dir);
    if (!ownerOnlyProfilePath(dir, true, true)) throw pullFolderUnsafe();
  } finally {
    if (!moved) {
      same(stage);
      if (!readdirSync(stage).length) rmdirSync(stage); // Never its contents or the winner.
    }
  }
}

/** Keep an existing parent as supplied. Each new component is private before it becomes visible. */
export function prepareWindowsPullFolder(dir: string, protect: (path: string) => void): void {
  const missing: string[] = [];
  for (let at = dir; ; at = dirname(at)) {
    try {
      plain(at);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT" || dirname(at) === at) throw e;
      missing.push(at);
    }
  }
  for (const path of missing.reverse()) publish(path, protect);
}
