import { lstatSync, readlinkSync, type Stats } from "node:fs";
import { dirname } from "node:path";
import { containerFacts } from "../core/container.ts";
import { CliError } from "../core/errors.ts";
import { hasAccessList, othersInGroup } from "./own-group.ts";

/**
 * Who may change what the CLI runs or reads. On Linux and macOS a kit folder, the files and folders in it, a kit home's
 * rightnow-kit.json, the verify program's work folder and the result it writes are trusted only when this user owns
 * them and neither the group nor other users can write them. Another account that can change one of them between the
 * CLI's check and the program's start could swap a program, plant an engine cache the program loads, or forge the
 * result that gets posted, so the CLI refuses and runs nothing. The folders above the kit folder and above the cache
 * folder are checked too (foldersAboveSafe): one another account can write lets it rename the whole folder away and
 * put its own in its place.
 *
 * Windows has no owner or mode bits the CLI can read here (and runs no kit program), so only the kind of entry (a real
 * folder or file, never a link) is checked there.
 */

export type Entry = Pick<Stats, "uid" | "gid" | "mode" | "size" | "isFile" | "isDirectory" | "isSymbolicLink">;

export interface Owner {
  /** This process's effective user id (a new file's owner); null where there is none (Windows), and then owner and mode are not checked. */
  uid: number | null;
  /** This process's effective group id: a folder its group can write is still this user's when that group is the user's own private group (privateGroup). */
  gid: number | null;
  lstat: (path: string) => Entry;
  /** Is another account in this group, and does the folder have an access list (own-group.ts)? Left out: this machine cannot say. */
  othersInGroup?: (gid: number) => boolean | null;
  hasAccessList?: (path: string) => boolean | null;
  /** Does this process run inside a container? Left out: nobody looked. */
  inContainer?: () => boolean;
}

const posix = process.platform !== "win32";

const uid = posix && typeof process.geteuid === "function" ? process.geteuid() : null;

/** This process. `Owner` is a parameter for tests only, where a real chown is not possible. */
export const SELF: Owner = {
  uid,
  gid: posix && typeof process.getegid === "function" ? process.getegid() : null,
  lstat: (path) => lstatSync(path),
  othersInGroup: (gid) => (uid === null ? null : othersInGroup(gid, uid)),
  hasAccessList,
  inContainer: () => containerFacts(),
};

/**
 * Can only this user write the folder at `path` through its group `gid`? The group has to be this user's own primary
 * group. A known other member, or an access list on the folder, always says no. Then the group counts when the machine
 * says for sure that it has no other member and the folder no list, or, where it cannot say, when the group is numbered
 * as the user is: the private group useradd gives each user where that is the default. Many machines give a new user a
 * private group with another number (a second user of a cloud image is 1001 with the group 1002), so the number alone
 * never refuses. A group other users share (a `users` group, or a directory's `domain users`) never counts.
 * Root's number stands for the whole computer and for no group of one user, so for root only a list that was read counts.
 */
export function privateGroup(path: string, gid: number, owner: Owner): boolean {
  if (owner.gid === null || gid !== owner.gid) return false;
  const others = owner.othersInGroup?.(gid) ?? null;
  const list = owner.hasAccessList?.(path) ?? null;
  if (others === true || list === true) return false;
  return (owner.uid !== 0 && owner.gid === owner.uid) || (others === false && list === false);
}
/** On root's way any group counts where it was read that nobody else is in it: some systems give their own folders to one without members. */
const nobodyElse: typeof privateGroup = (path, gid, owner) => owner.othersInGroup?.(gid) === false && owner.hasAccessList?.(path) === false;

/**
 * Can no other account rename `from` (a real path, no link on the way) or a folder above it? Each folder from `from` up
 * to the top must be this user's or root's, and unless it is sticky (like /tmp, where only an entry's owner may rename
 * it), other users may not write it, nor a group unless it is this user's private group (privateGroup). That group rule
 * keeps a folder made under umask 002 working where each user has a private group, and refuses a group-writable
 * /data/kits of a group other users share, even when it is this user's primary group.
 */
export function foldersAboveSafe(from: string, owner: Owner, group = privateGroup): boolean {
  if (owner.uid === null) return true;
  for (let d = from; ; d = dirname(d)) {
    let st: Entry;
    try {
      st = owner.lstat(d);
    } catch {
      return false;
    }
    if (!st.isDirectory() || st.isSymbolicLink()) return false;
    if (st.uid !== owner.uid && st.uid !== 0) return false;
    const sticky = (st.mode & 0o1000) !== 0;
    if (!sticky && ((st.mode & 0o002) !== 0 || ((st.mode & 0o020) !== 0 && !group(d, st.gid, owner)))) return false;
    if (dirname(d) === d) return true;
  }
}

/** More links than this on one way lead in a circle. */
const LINKS_MOST = 40;
/**
 * The folder, or the link, on the way to `path` by which another account could put something of its own there, or null where
 * there is none. The way is walked as the system walks it: at each link the folder that it lies in counts, and then the one that
 * it leads to. What is not there yet is made by this user in the last folder that is, so that one counts. Paths of Linux and macOS.
 * `program`: the way ends at a file that is started, or at a folder that programs come from. Then nobody else may change that file,
 * nor add one beside it: the sign by which only an owner may rename (/tmp) keeps nobody from putting a new one there.
 */
export function unsafeOn(path: string, owner: Owner, link: (path: string) => string = readlinkSync, program = false): string | null {
  if (owner.uid === null) return null;
  // Whoever chooses the folder that the command is started in chooses where such a path leads.
  if (!path.startsWith("/")) return path;
  const group = owner.uid === 0 ? nobodyElse : privateGroup;
  const open = (at: string): string | null => {
    // The highest one that is not safe: everything below it is as open as it is.
    const down = at.split("/").filter(Boolean).map((_, i, all) => `/${all.slice(0, i + 1).join("/")}`);
    return ["/", ...down].find(d => !foldersAboveSafe(d, owner, group)) ?? null;
  };
  const shared = (at: string): boolean => {
    try { const { mode, gid } = owner.lstat(at); return (mode & 0o002) !== 0 || ((mode & 0o020) !== 0 && !group(at, gid, owner)); } catch { return true; }
  };
  let here = "/", rest = path.split("/").filter(Boolean), links = 0;
  while (rest.length > 0) {
    const name = rest.shift()!;
    if (name === ".") continue;
    if (name === "..") {
      // It leaves the folder by what that folder is at that moment.
      const above = open(here);
      if (above !== null) return above;
      here = dirname(here);
      continue;
    }
    const next = here === "/" ? `/${name}` : `${here}/${name}`;
    let st: Entry;
    try { st = owner.lstat(next); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT" && !rest.includes("..")) break; return next; }
    if (!st.isSymbolicLink()) { here = next; continue; }
    const above = open(here);
    if (above !== null) return above;
    if ((st.uid !== owner.uid && st.uid !== 0) || ++links > LINKS_MOST) return next;
    // Python looks for its own settings beside the link that it was started by.
    if (program && rest.length === 0 && shared(here)) return here;
    let to: string;
    try { to = link(next); } catch { return next; }
    if (to.startsWith("/")) here = "/";
    rest = [...to.split("/").filter(Boolean), ...rest];
  }
  let st: Entry | null = null;
  if (program) try { st = owner.lstat(here); } catch { return here; }
  const file = st?.isFile() ? st : null, last = file ? dirname(here) : here, above = open(last);
  if (above !== null || !program) return above;
  return shared(last) ? last : file && ((file.uid !== owner.uid && file.uid !== 0) || shared(here)) ? here : null;
}

/** Owned by this user, and neither its group nor other users may write it. */
export function onlyMine(st: Entry, owner: Owner): boolean {
  return owner.uid === null || (st.uid === owner.uid && (st.mode & 0o022) === 0);
}

/** A real folder (not a link) that only this user can change. */
export function privateFolder(path: string, owner: Owner): boolean {
  let st: Entry;
  try {
    st = owner.lstat(path);
  } catch {
    return false;
  }
  return st.isDirectory() && !st.isSymbolicLink() && onlyMine(st, owner);
}

/** The verify work folder is the CLI's own; the path is the one it computed, never one read from a file. */
export function workUnsafe(work: string): CliError {
  return new CliError(
    "kit_work_unsafe",
    "The verify program's work folder could not be made private to you, so nothing was run.",
    "refused",
    `It is ${work}. If it is there, remove it; on a shared machine, set XDG_CACHE_HOME to a folder only you can write to. Then run this again.`,
  );
}

/** Root inside a container, on a folder that another user alone owns: that user's folder was mounted, and a container that runs as its owner may read and check it. */
export const asOwner = (top: Entry, owner: Owner): string | null => owner.uid === 0 && top.uid !== 0 && (top.mode & 0o022) === 0 && owner.inContainer?.() === true
  ? `This container runs as root, and the folder is another user's. Start the container as that user, with Docker by adding --user ${top.uid}:${top.gid} to docker run. Then run this again.` : null;

/** `what` is the one thing in the kit folder that is not this user's alone, by its name, and `file` its place there. Without them, it is the folder itself, and `way` may say how its owner opens it. */
export function kitFolderUnsafe(what?: string, file?: string, way?: string | null): CliError {
  return new CliError(
    "kit_folder_unsafe",
    what ? `In the kit folder, ${what} belongs to another user or other users can change it, so nothing was run.`
      : "The kit folder belongs to another user or other users can change it, so nothing was run.",
    "refused",
    way ?? "Pull the kit again with `rightnow kit pull RUN_ID --dir KIT_HOME --no-send` into a folder only you can write to.",
    file === undefined ? undefined : { data: { reason: "files_differ", differ: [{ file, what: "not_yours_alone" }] } },
  );
}

const PRIVATE_KIT_HOME = "Use a persistent private folder such as ~/rightnow/RUN_ID. The account that serves the kit should own it and be its only writer. " +
  "With approval, repeat the original kit pull and change only --dir. Keep the same run ID and any --workspace, --workspace-id, --gpu and --no-send options.";

export function kitAboveUnsafe(): CliError {
  return new CliError(
    "kit_folder_unsafe",
    "A folder that holds the kit folder belongs to another user, or other users can change it, so nothing was run.",
    "refused",
    PRIVATE_KIT_HOME,
  );
}

/** `kit pull --dir`: a kit pulled there could never run (openKit checks the same folders), so nothing is downloaded. */
export function pullFolderUnsafe(): CliError {
  return new CliError(
    "kit_folder_unsafe",
    "The folder to pull the kit into, or a folder above it, belongs to another user, or other users can change it, so nothing was downloaded.",
    "refused",
    PRIVATE_KIT_HOME,
  );
}

export function homeFileUnsafe(): CliError {
  return new CliError(
    "kit_folder_unsafe",
    "The kit home file rightnow-kit.json belongs to another user or other users can change it, so nothing was run.",
    "refused",
    "Give the kit folder you serve (kit-<id>) instead; `rightnow update KIT_DIR` writes the file again.",
  );
}

/** The no for such a folder, and the step. It stands here since a kit's own road says it too. `waits`: the way out for a run that stands on this computer. */
export function rootWay(folder: string, home: string, again: string, waits = ""): CliError {
  // Where such a HOME leads is decided by the folder that the command is started in, so no folder of it can be put right.
  if (!folder.startsWith("/")) return new CliError("start_refused", "Another user of this computer could change what root would start here, by a HOME that is no full path.", "machine",
    `Nothing was started. Start it with HOME=/root.${waits}`, { data: { reason: "root_folder", folder }, retry: false });
  const mend = `Let nobody but root write in ${folder} and in the folders above it, then run ${again} again.`;
  return new CliError("start_refused", `Another user of this computer could change what root would start here, by ${folder}.`, "machine",
    `Nothing was started. ${waits ? mend + waits : /^\/+root\/*$/.test(home) ? mend : "Start it with HOME=/root."}`, { data: { reason: "root_folder", folder }, retry: false });
}
