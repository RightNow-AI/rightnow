import { dlopen, FFIType, ptr } from "bun:ffi";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Whether another account can write what this user's own group can write. Each answer is true (another one can), false
 * (none can) or null (this machine cannot say for sure). A true always closes. Two plain falses open, and with a null the
 * group counts only where it is numbered as the user is (owner.ts privateGroup).
 */

/** Where a systemd machine keeps accounts and groups outside /etc/passwd and /etc/group. */
const USERDB = ["etc/userdb", "run/userdb", "run/host/userdb", "usr/lib/userdb", "usr/local/lib/userdb"];
/** The systemd services that add nobody to a group of /etc/group. Any other one may. */
const USERDB_SERVICES = new Set(["io.systemd.DynamicUser", "io.systemd.Machine", "io.systemd.NameServiceSwitch", "io.systemd.DropIn", "io.systemd.Multiplexer"]);

function entries(path: string): string[] | null {
  try {
    return readdirSync(path);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? [] : null;
  }
}

/** The fields of a database such as /etc/passwd, or null when a line is not one of its own (a + line asks a directory). */
function records(text: string, fields: number): string[][] | null {
  const all = text.split("\n").filter((l) => l !== "" && !l.startsWith("#")).map((l) => l.split(":"));
  return all.every((r) => r.length === fields && /^[^+\-\s]/.test(r[0]!)) ? all : null;
}

/** Do /etc/passwd and /etc/group hold every account and group of this machine? A directory service (LDAP, a cloud's own) says no. */
function filesAreAll(root: string): boolean {
  const rows = readFileSync(join(root, "etc/nsswitch.conf"), "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim());
  for (const name of ["passwd", "group", "initgroups"]) {
    const named = rows.filter((l) => l.startsWith(`${name}:`));
    if (named.length === 0 && name === "initgroups") continue;
    if (named.length !== 1) return false;
    const sources = named[0]!.slice(name.length + 1).replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter(Boolean);
    if (!sources.includes("files") || !sources.every((s) => s === "files" || s === "systemd")) return false;
  }
  return USERDB.every((folder) => entries(join(root, folder))?.length === 0) &&
    entries(join(root, "run/systemd/userdb"))?.every((s) => USERDB_SERVICES.has(s)) === true;
}

/**
 * Is an account beside `uid` (and root) in the group `gid`, by its own primary group or by the group's list? False only
 * when the group is `uid`'s own primary group, or `uid` is root, and every place that could name another member was read.
 */
export function othersInGroup(gid: number, uid: number, root = "/"): boolean | null {
  try {
    const accounts = records(readFileSync(join(root, "etc/passwd"), "utf8"), 7);
    const groups = records(readFileSync(join(root, "etc/group"), "utf8"), 4)?.filter((g) => g[2] === String(gid));
    if (!accounts || !groups) return null;
    const mine = new Set([String(uid), "0"]);
    if (accounts.some((a) => a[3] === String(gid) && !mine.has(a[2]!))) return true;
    const members = groups.flatMap((g) => g[3]!.split(",")).map((m) => m.trim()).filter(Boolean);
    if (members.some((m) => !accounts.some((a) => a[0] === m && mine.has(a[2]!)))) return true;
    const own = uid === 0 || accounts.some((a) => a[2] === String(uid) && a[3] === String(gid));
    return own && groups.length > 0 && filesAreAll(root) ? false : null;
  } catch {
    return null;
  }
}

/** libc's own call: a Linux file system keeps an access list in an attribute, and node has no way to read those. */
const load = () => dlopen("libc.so.6", { listxattr: { args: [FFIType.ptr, FFIType.ptr, FFIType.u64], returns: FFIType.i64 } });
let libc: ReturnType<typeof load> | null | undefined;

/**
 * What a folder's attributes say of an access list. The two of POSIX are there only where somebody made a list. Any other
 * `system.` name says nothing for sure: NFSv4 gives `system.nfs4_acl` to every folder of a server that keeps lists.
 */
export const listAmong = (names: readonly string[]): boolean | null =>
  names.some(n => n === "system.posix_acl_access" || n === "system.posix_acl_default") ? true : names.some(n => n.startsWith("system.")) ? null : false;

/**
 * Does the folder at `path` have an access list, which can name another account? With one, the mode's group bits are the
 * most that anybody in the list may do.
 */
export function hasAccessList(path: string): boolean | null {
  if (process.platform !== "linux") return null;
  try {
    libc ??= load();
    const names = Buffer.alloc(64 * 1024);
    const n = Number(libc.symbols.listxattr(ptr(Buffer.from(`${path}\0`)), ptr(names), names.length));
    return n < 0 ? null : listAmong(names.subarray(0, n).toString("latin1").split("\0"));
  } catch {
    libc ??= null;
    return null;
  }
}
