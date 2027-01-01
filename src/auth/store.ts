import { AsyncLocalStorage } from "node:async_hooks";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, constants, existsSync, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync, type Stats } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { childEnv } from "../core/child.ts";
import { agentShell } from "../core/agent.ts";
import { blockedHere, CliError, isBlockedHere, localWriteReason, pastSandbox, windowsNameTooLong } from "../core/errors.ts";
import { heldAnswer, whileHeld } from "../core/held.ts";
import { writeProgress } from "../core/stderr.ts";
import { activeProfile } from "../profiles/context.ts";
import { ownerSid, processStarted } from "./winsec.ts";

/**
 * Where the CLI keeps its sign-in (the security rules):
 * - the tokens go to the OS keychain (macOS Keychain, Windows Credential Manager, libsecret on Linux) through Bun's
 *   built-in `Bun.secrets`;
 * - where there is no keychain (a headless GPU box), or RIGHTNOW_KEYCHAIN=off, they go to one file readable by this user
 *   only (0600 in a 0700 folder this user owns; on Windows a folder whose protected DACL lets in this user alone),
 *   written atomically;
 * - the file always holds the rest: the API address, the expiry and the workspace.
 * Tokens never go to stdout, a log or a command-line argument.
 */

export interface Credentials {
  api: string;
  access_token: string;
  refresh_token: string;
  expires_utc: string;
  /** `role` only where the sign-in's own answer said that it is an admin's: login tells its person, and nothing is decided by it. */
  workspace: { id: string; name: string; role?: "admin" };
}

export interface DevicePending {
  api: string;
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string | null;
  interval: number;
  /** When this code was made (2.6.50). A record of an older CLI has none. */
  started_utc?: string;
  expires_utc: string;
  /** The scope the code asks for (2.1.1); a code saved by an older CLI asks for the plain `optimizations`. */
  scope?: string;
  /**
   * Why this machine took the device flow: `--device` (device_flag), no browser here (no_browser), or the browser
   * flow could not start (fallback). On a machine with a browser no record, whatever its why (none: 2.2.x), holds the
   * browser back: the browser's own record replaces it, and it is shown again only when the browser cannot start.
   */
  why?: "device_flag" | "no_browser" | "fallback";
  /**
   * The workspace this code's sign-in must land in, by its slug (login --workspace); none: any. A later login waits on
   * this code only when it names the same one, else it starts its own.
   */
  workspace?: string;
  /**
   * A poll of this code sent here lost its answer, and its repeat got none either (2.6.16): RightNow may have redeemed
   * the code with it. A later wait that reads the code as used starts a new code at once, never a refusal.
   */
  lost?: true;
  /** What hung on the saved sign-in when this code was asked for (session.ts Stands). Left out: nothing. */
  stood?: { what: "run" | "offer" | "unread"; run: string | null };
}

/** A sign-in waiting in the browser (RFC 8252 loopback with PKCE): the page's link, never the verifier. */
export interface BrowserPending {
  api: string;
  method: "browser";
  scope: string;
  link: string;
  /** The loopback port the listener holds (and its pid, so a watcher can tell a dead keeper). */
  port: number;
  pid: number;
  started_utc: string;
  expires_utc: string;
  /**
   * A keeper's last word after the wait: what ended it. Cleared once the sign-in finishes or the record is stale.
   * owner_only: whoever opened the page may not approve it.
   * other_workspace and workspace_unverified: the Allow came from another workspace than --workspace names, or RightNow
   * did not say which one, so that sign-in was ended and never saved. The last three: a run began on this computer
   * since, or this computer was offered, and the new sign-in would have ended it, so it was never saved either.
   */
  outcome?: "access_denied" | "owner_only" | "expired" | "failed" | "other_workspace" | "workspace_unverified" | "run_stands_here" | "offer_stands_here" | "offer_unread";
  /**
   * The workspace the keeper's pair must be in, by its slug (login --workspace); none: any. A later login watches this
   * page only when it names the same one, else it starts a keeper of its own.
   */
  workspace?: string;
}

export type Pending = DevicePending | BrowserPending;

type Env = Record<string, string | undefined>;

/** The keychain, as three calls. Tests pass their own; nothing else can. */
export interface Vault {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<unknown>;
}

const SERVICE = "rightnow-cli";

/**
 * Each saved sign-in has a keychain entry of its own (O4): named by the API address and an id its file keeps
 * (`keychain_id`), so two config folders of one OS user (RIGHTNOW_CONFIG_DIR, XDG_CONFIG_HOME) never share an entry.
 * The id is random and kept in the file, not taken from the folder's path, so a record that moves (the Windows move
 * below) still finds its entry.
 */
const ENTRY_ID = /^[0-9a-f]{16}$/;
function entryName(api: string, id: string): string {
  const profile = activeProfile();
  if (!profile) return `${api}#${id}`;
  // A copied keychain pointer must not select any other profile's entry,
  // even for two local profiles of the same API workspace.
  return "profile#" + createHash("sha256").update(JSON.stringify([profile.storeNamespace, api, id])).digest("hex");
}

/** What a person reads while the keychain waits for them. A Mac asks after each update whose program another key signed. */
const KEYCHAIN_WAITS = process.platform === "darwin"
  ? "Your Mac asks on its screen whether rightnow may open your saved sign-in.\nChoose Always Allow there. This command waits one minute for it.\n"
  : "This computer's keychain has not answered yet. If a window asks for it, unlock\nit there. This command waits one minute for it.\n";

/**
 * A read of the keychain, which can stand behind a question on the screen that nobody sees: a coding agent's command hung
 * there without a word. So after `sayMs` it says what it waits for, and after `waitMs` the read ends as refused. Only a read
 * ends so: a write or a removal that is given up could still happen later.
 */
export async function keychainAnswer<T>(read: Promise<T>, sayMs = 3_000, waitMs = 60_000, say: (text: string) => void = writeProgress): Promise<T> {
  let end: ReturnType<typeof setTimeout> | undefined;
  const words = setTimeout(() => say(KEYCHAIN_WAITS), sayMs);
  try {
    return await Promise.race([read, new Promise<never>((_, refuse) => { end = setTimeout(() => refuse(new Error("the keychain gave no answer")), waitMs); })]);
  } finally {
    clearTimeout(words);
    clearTimeout(end);
  }
}

export function osVault(env: Env): Vault | null {
  if (env.RIGHTNOW_KEYCHAIN === "off" || typeof Bun === "undefined" || !Bun.secrets) return null;
  return {
    get: (name) => keychainAnswer(Bun.secrets.get({ service: SERVICE, name })),
    set: (name, value) => Bun.secrets.set({ service: SERVICE, name, value }),
    delete: (name) => Bun.secrets.delete({ service: SERVICE, name }),
  };
}

/**
 * A full path: from a drive or a network share on Windows, from / elsewhere. A value a shell or a .env file left as typed
 * (%LOCALAPPDATA%\rightnow, ~/.rightnow) is not one: it would put the sign-in in the folder the command runs in.
 */
function fullPath(v: string): boolean {
  if (/%[^%\\/]+%/.test(v)) return false;
  return process.platform === "win32" ? /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(v) : v.startsWith("/");
}

/** A folder of this Windows user's profile (AppData\Local or AppData\Roaming): its variable when that is a full path. */
function profileFolder(v: string | undefined, leaf: "Local" | "Roaming"): string {
  return v && fullPath(v) ? v : join(homedir(), "AppData", leaf);
}

/** Where older versions kept the sign-in on Windows. The old RightNow editor keeps its own files there. */
const olderDir = (env: Env): string => join(profileFolder(env.APPDATA, "Roaming"), "rightnow");

/** Whether RIGHTNOW_CONFIG_DIR names the sign-in's folder: then the CLI never picks or moves one itself. */
const named = (env: Env): boolean => Boolean(activeProfile() || env.RIGHTNOW_CONFIG_DIR);

/** The folder named for the sign-in, whatever it holds and wherever a link there leads. What is found by its name goes by this. */
export function baseDir(env: Env): string {
  const profile = activeProfile();
  if (profile) return profile.configDir;
  const dir = env.RIGHTNOW_CONFIG_DIR;
  if (dir) {
    // Never relative: the folder the command runs in is often a git repo, where the sign-in could be committed.
    if (!fullPath(dir)) throw notSaved("RIGHTNOW_CONFIG_DIR is not a full path, so the CLI did not use it.");
    if (windowsNameTooLong(dir)) throw notSaved("The sign-in folder name is too long.");
    return dir;
  }
  // On Windows a folder only the CLI uses: the older default, %APPDATA%\rightnow, is also where the old RightNow editor
  // keeps its user data (Windows names ignore case), and the CLI never changes that folder's access list.
  if (process.platform === "win32") return join(profileFolder(env.LOCALAPPDATA, "Local"), "rightnow-cli");
  // An empty or relative XDG path must never put a sign-in in the working directory.
  const xdg = env.XDG_CONFIG_HOME;
  return join(xdg && fullPath(xdg) ? xdg : join(homedir(), ".config"), "rightnow");
}

/** Folders whose access list this process read and found right, each with what Windows changes when that list changes. */
const readRight = new Map<string, string>();

/**
 * Whether another user may change what stands at `path`, or its access list does not read. On Windows a list costs a
 * program of its own, and a sign-in that waits asks ten times a second: it is read again only once the item changed.
 */
function othersChange(path: string, st: Stats): boolean {
  if (process.platform !== "win32") return st.uid !== process.getuid?.() || (st.mode & 0o022) !== 0;
  const at = `${st.ino} ${st.ctimeMs} ${st.birthtimeMs}`;
  if (readRight.get(path) === at) return false;
  if (otherParentWriters(path)?.length !== 0) return true;
  readRight.set(path, at);
  return false;
}

/** Set while a sign-out runs. */
const leaving = new AsyncLocalStorage<true>();

/**
 * The folder a link in the sign-in's place leads to: a rented machine keeps its settings on the disk that lasts. Only a link
 * of this user, to a folder of this user that nobody else can write to. Its real path is used from here on, and all that
 * goes for a plain folder goes for it. A sign-out asks only whose link it is: a sign-in must always be able to end.
 */
function behindLink(at: string): string {
  let link: Stats | undefined;
  try {
    link = lstatSync(at, { throwIfNoEntry: false });
  } catch {
    // The step that needs the folder says what is wrong with it.
  }
  if (!link?.isSymbolicLink()) return at;
  const again = "then run the same command again.";
  let real: string, target: Stats;
  try {
    real = realpathSync.native(at);
    target = lstatSync(real);
  } catch (e) {
    if (leaving.getStore()) return at;
    if (["ENOENT", "ENOTDIR", "ELOOP"].includes(String((e as NodeJS.ErrnoException).code))) {
      throw folderRefused("The sign-in's folder is a link, and the folder behind it is not there.", `Connect the disk it lies on or make that folder again, or remove the link ${at}, ${again}`);
    }
    throw refusedWrite(e);
  }
  if (!linkOfThisUser(at, link)) {
    throw folderRefused("The sign-in's folder is a link that another user of this computer made, so the CLI did not use it.", `Set RIGHTNOW_CONFIG_DIR to the full path of the folder behind it, ${again}`);
  }
  if (leaving.getStore()) return real;
  if (!target.isDirectory()) throw folderRefused("The sign-in's folder is a link to something that is not a folder.", `Remove the link ${at}, ${again}`);
  if (process.platform !== "win32" && target.uid !== process.getuid?.()) {
    throw folderRefused("The folder behind the sign-in's link belongs to another user, so the CLI did not use it.", privateFolderHint());
  }
  if (othersChange(real, target)) throw othersCanChange(real);
  return real;
}

/** Whether this user made the link itself, or the system did: a container's build and a set-up script lay it as root. Windows names the owner of a link, not of what it leads to. */
function linkOfThisUser(at: string, link: Stats): boolean {
  if (process.platform !== "win32") return link.uid === process.getuid?.() || link.uid === 0;
  const seen = `link ${link.ino} ${link.ctimeMs} ${link.birthtimeMs}`;
  if (readRight.get(at) === seen) return true;
  const sid = currentUserSid(), owner = folderOwner(at);
  if (sid === null || owner === null || (!userNames(sid).has(owner) && !MACHINE_OWNERS.has(owner))) return false;
  readRight.set(at, seen);
  return true;
}

const othersCanChange = (dir: string): CliError =>
  folderRefused("Other users of this computer can change the sign-in's folder, so the CLI did not use it.",
    // Who signs out or takes rightnow away needs no new folder and no new sign-in.
    process.platform === "win32" ? (leaving.getStore() ? `In the Properties of ${dir}, under Security, leave the right to change it to yourself. Then run the same command again.` : privateFolderHint())
      : `Run chmod go-w '${dir.replaceAll("'", "'\\''")}', then run the same command again.`);

export const configDir = (env: Env = process.env): string => folders(env).dir;

/**
 * Where the records lie (`dir`), and the folder an earlier version kept them in (`base`): the same one, unless that folder
 * also holds another program's files. The parent can be readable, but another user must never be able to replace our private folder.
 */
function folders(env: Env): { base: string; dir: string } {
  const at = baseDir(env);
  if (activeProfile()) return { base: at, dir: at };
  const base = behindLink(at);
  return { base, dir: named(env) ? base : ownDir(base) };
}

function ownDir(base: string): string {
  try {
    const parent = lstatSync(base, { throwIfNoEntry: false });
    // For a sign-out, a link that is still one here leads nowhere: no sign-in lies there.
    if (!parent || (leaving.getStore() && parent.isSymbolicLink())) return base;
    if (leaving.getStore() && !parent.isDirectory()) throw folderRefused("Something that is not a folder stands in the place of the sign-in's folder, so the CLI did not use it.", `Look at ${base} yourself, then run the same command again.`);
    if (!parent.isDirectory() || parent.isSymbolicLink()) throw notSaved("The sign-in's folder is not a plain directory, so the sign-in was not saved.");
    if (process.platform !== "win32" && parent.uid !== process.getuid?.() && !leaving.getStore()) throw notSaved("The sign-in's folder belongs to another user, so the sign-in was not saved.");
    if (onlyRecords(base, true)) return base;
    if (othersChange(base, parent)) throw othersCanChange(base);
    // Its presence keeps the choice stable even after the other program removes all its files.
    const dir = join(base, "cli-sign-in");
    const child = lstatSync(dir, { throwIfNoEntry: false });
    if (child && (!child.isDirectory() || child.isSymbolicLink() || !onlyRecords(dir, true) || othersChange(dir, child))) {
      throw folderRefused("Something else stands where the CLI keeps its own private sign-in folder, so the CLI did not use it.",
        `Move ${dir} out of the way, then run the same command again.`);
    }
    return dir;
  } catch (e) {
    if (e instanceof CliError) throw e;
    throw refusedWrite(e);
  }
}

/** One folder where records of this computer's sign-in can lie. */
export interface SignInPlace {
  dir: string;
  /** Other files are kept there too, or the person named it: a file is ours by its name and by what stands in it (recordIn). */
  shared: boolean;
  /** The person made this folder, or the link that leads to it. It stays when it is empty. */
  keep: boolean;
}
export interface SignInPlaces {
  /** The folder as it is named, whatever stands there. Null: RIGHTNOW_CONFIG_DIR names none. */
  at: string | null;
  named: boolean;
  /** A link stands in the usual place. */
  link: boolean;
  /** The one that the CLI uses now is the first. None where it does not use its folder as it is. */
  places: SignInPlace[];
  refused: CliError | null;
  /** With `refused`: whether a record of a sign-in can lie there all the same. */
  holds: boolean;
}

/**
 * Every place of the sign-in, for `rightnow uninstall`: the folder that the CLI uses, the usual one around it where another
 * program keeps files too, and on Windows the default of older versions. It only looks: nothing is made, moved, closed to
 * others or taken away, and no keychain is asked. A folder that the CLI does not use as it is ends nothing here: it comes
 * back as `refused`, and all the rest can still go.
 */
export function signInPlaces(env: Env = process.env): SignInPlaces {
  return leaving.run(true, () => {
    const found: SignInPlaces = { at: null, named: named(env), link: false, places: [], refused: null, holds: false };
    try {
      found.at = baseDir(env);
      const { base, dir } = folders(env);
      found.link = !found.named && lstatSync(found.at, { throwIfNoEntry: false })?.isSymbolicLink() === true;
      if (dir !== base) found.places.push({ dir, shared: false, keep: false });
      found.places.push({ dir: base, shared: found.named || dir !== base, keep: found.named || found.link });
    } catch (e) {
      found.refused = e instanceof CliError ? e : folderRefused("This user cannot read the sign-in's folder.", `Look at ${found.at} yourself, then run the same command again.`);
      found.places = [];
      found.holds = found.at === null || !nothingHere(env);
      return found;
    }
    const older = process.platform === "win32" && !found.named ? olderDir(env) : null;
    try {
      if (older !== null && lstatSync(older, { throwIfNoEntry: false })?.isDirectory() && readdirSync(older).some(name => recordIn(older, name, true) !== "other")) found.places.push({ dir: older, shared: true, keep: false });
    } catch {
      // A sign-out asks there itself, and says what is wrong with it.
    }
    return found;
  });
}

/** The default folder will not do. Every command that needs a sign-in says so, with the one step that ends it. */
const folderRefused = (message: string, hint: string): CliError => new CliError("local_write", message, "machine", hint, { data: { reason: "not_writable" } });

/**
 * Whether the CLI may not use its folder and no record of a sign-in stands in any place it reads. A command that
 * only looks then goes on signed out, as it did in such a folder before, and the first save says what to do.
 */
function nothingHere(env: Env): boolean {
  if (activeProfile()) return false;
  // A name that is no full path is said as that, never read as signed out.
  const base = baseDir(env);
  try {
    configDir(env);
    return false;
  } catch {
    const places = [base, join(base, "cli-sign-in"), ...(process.platform === "win32" && !named(env) ? [olderDir(env)] : [])];
    try {
      return !places.some(place => [...RECORDS].some(name => lstatSync(join(place, name), { throwIfNoEntry: false }) !== undefined));
    } catch {
      return false;
    }
  }
}

/**
 * Where a sign-in this machine could not save goes instead: a new folder in the person's own profile that only rightnow
 * uses, which the CLI makes this user's alone. Never another disk: a removable or shared disk may keep no owner or access
 * list at all. The example is a full path as typed, so it works in any shell (a shell may leave %VAR% or ~ unexpanded).
 */
function privateFolderHint(): string {
  return process.platform === "win32"
    ? "Set RIGHTNOW_CONFIG_DIR to the full path of a new folder in your profile that only rightnow uses, such as C:\\Users\\<you>\\AppData\\Local\\rightnow-signin, then run rightnow login again."
    : "Set RIGHTNOW_CONFIG_DIR to the full path of a new folder in your home folder that only rightnow uses, such as /home/<you>/.rightnow, then run rightnow login again.";
}

/** A sign-in not saved because its folder will not do (not this user's, or not private): local_write not_writable. */
const notSaved = (message: string): CliError => new CliError("local_write", message, "machine", privateFolderHint(), { data: { reason: "not_writable" } });

/**
 * Whether the system refused this command a file for its rights alone: an access list, another user's folder, a disk that
 * is read-only here, or the closed space a coding agent put it in. Such a refusal says nothing of the sign-in.
 */
const denied = (e: unknown): boolean => ["EACCES", "EPERM", "EROFS"].includes(String((e as NodeJS.ErrnoException | null)?.code));

/** A strict hold whose lock file this machine refused: local_write, never a hold without the lock. */
function lockRefused(e: unknown): CliError {
  if (isBlockedHere(e)) return e as CliError;
  if (denied(e)) return blockedHere("local_write");
  if (activeProfile()) return profileUnavailable();
  const code = (e as NodeJS.ErrnoException | null)?.code;
  if (code === "ENOSPC" || code === "EDQUOT") return new CliError("local_write", "The disk is full, so the sign-in could not be changed.", "machine", "Free disk space, then run the same command again.", { data: { reason: "disk_full" } });
  return notSaved("This user cannot write to the sign-in's folder, so the sign-in was not changed.");
}

/** The longest a read of a sign-in record waits while another program holds it open (Windows), before it says so. */
const READ_HELD_MS = 3_000;
/**
 * The longest a save or a removal of a sign-in record waits while another program holds it open (Windows). Past one
 * refresh's own answer the new pair is held only in memory, so a save waits for a scan or a backup to let go well past
 * the few seconds one takes.
 */
export const SAVE_HELD_MS = 10_000;

/** A sign-in record another program holds open (a backup, sync or scan tool) past the wait: file_in_use, nothing changed. */
function recordInUse(path: string, what: "read" | "saved" | "deleted", step = "Nothing was deleted."): CliError {
  if (activeProfile()) path = "the selected profile's sign-in record";
  return new CliError("file_in_use", `Another program on this machine holds the sign-in's record open, so it could not be ${what}.`, "machine",
    `${step} Run the same command again in a few seconds. If it repeats, close the program that holds ${path} (a backup, sync or scan tool), or let it finish first.`);
}

/**
 * A sign-in record Windows refused to open for reading past the wait with EPERM or EACCES, never EBUSY: a holder that
 * shares nothing answers EBUSY, while this answer is a deny for this user, or a record another program deleted and
 * still holds open. Both are said, as the CLI cannot tell them apart. file_in_use, nothing deleted. A coding agent's
 * closed space answers the same, so an agent goes out of it first.
 */
function recordUnread(path: string): CliError {
  if (activeProfile()) path = "the selected profile's sign-in record";
  return new CliError("file_in_use", "The sign-in's record could not be read: this user may not read it, or another program on this machine holds it open.", "machine", agentShell()
    ? `Nothing was deleted. ${pastSandbox("Give your user back the right to read RightNow's sign-in record, or close the program that holds it (a backup, sync or scan tool).")}`
    : `Nothing was deleted. Run the same command again in a few seconds. If it repeats, give this user back the right to read ${path}, or close the program that holds it (a backup, sync or scan tool).`);
}

/** A sign-in record Windows keeps read-only: it cannot be replaced, so the sign-in could not be renewed or saved. */
function readOnlyRecord(path: string, step = "Nothing was sent or deleted."): CliError {
  if (activeProfile()) return profileUnavailable();
  return new CliError("local_write", "The sign-in's record is read-only, so the sign-in could not be saved.", "machine",
    `${step} Make it writable with attrib -R "${path}", then run the same command again.`, { data: { reason: "not_writable" } });
}

/** A folder, or anything but a file, where a sign-in record or its lock goes: the CLI leaves it as it is. */
function notAFile(path: string, step = "Nothing was sent or deleted."): CliError {
  if (activeProfile()) return profileUnavailable();
  return new CliError("local_write", "A folder or another item that is not a file stands where the sign-in keeps a file, so the CLI left it as it is.", "machine",
    `${step} Move ${path} out of the way, then run the same command again.`, { data: { reason: "not_writable" } });
}

/** Whether `path` names something that is there and is not a plain file (a folder, a link). */
function notPlainFile(path: string): boolean {
  try {
    return !lstatSync(path).isFile();
  } catch {
    return false;
  }
}

/** Whether `path` is a file Windows keeps read-only (its write bits are off): a rename over it is refused. */
function readOnlyHere(path: string): boolean {
  if (process.platform !== "win32") return false;
  try {
    return (statSync(path).mode & 0o200) === 0;
  } catch {
    return false;
  }
}

/** A write this machine refused (a full disk, a folder this user cannot write) as local_write; any other error as it is. */
function refusedWrite(e: unknown): unknown {
  const reason = localWriteReason(e);
  if (reason === null) return e;
  // A full disk asks for space: a folder elsewhere would take the sign-in off this user's own profile.
  if (reason === "disk_full") return new CliError("local_write", "The disk is full, so the sign-in could not be saved.", "machine", "Free disk space, then run rightnow login again.", { data: { reason } });
  if (denied(e)) return blockedHere("local_write");
  return notSaved("This user cannot write to the sign-in's folder, so it could not be saved.");
}

const system32 = (): string => join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32");

const askWhoami = (program: string): string | null => {
  const r = spawnSync(program, ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true, timeout: 15_000, env: childEnv() });
  const m = r.status === 0 && typeof r.stdout === "string" ? /"(S-1-[0-9]+(?:-[0-9]+)+)"/.exec(r.stdout) : null;
  return m ? m[1]! : null;
};
const oneUser = new AsyncLocalStorage<{ sid?: string }>();
/** One piece of work that looks at several folders, such as a kit pull, asks Windows once who runs it. The user of a running
 * program never changes. Owners and access lists are read anew each time, and where whoami did not answer it is asked again. */
export const withOneUser = <T>(work: () => T): T => (oneUser.getStore() ? work() : oneUser.run({}, work));
/** This user's SID, from whoami (null when it cannot be read: nothing is then saved). */
export function currentUserSid(ask: (program: string) => string | null = askWhoami): string | null {
  const held = oneUser.getStore();
  if (held?.sid) return held.sid;
  const sid = ask(join(system32(), "whoami.exe"));
  if (held && sid !== null) held.sid = sid;
  return sid;
}

/** One icacls call on the folder; true when it ended with exit 0. */
function icacls(args: string[]): boolean {
  const r = spawnSync(join(system32(), "icacls.exe"), [...args, "/q"], { stdio: "ignore", windowsHide: true, timeout: 15_000, env: childEnv() });
  return r.status === 0;
}

interface Ace {
  type: string;
  flags: string;
  rights: string;
  sid: string;
}

/**
 * The folder's DACL as icacls saves it (SDDL, never a localized name): protected or not, and its entries. Null when it
 * cannot be read, or holds an entry this reader does not know (a conditional or resource entry): never taken as private.
 */
function readDacl(dir: string): { protected: boolean; aces: Ace[] } | null {
  let scratch: string | null = null;
  // The saved list goes to this user's own temp folder, never into the folder it describes before that is private. A
  // temp folder this user cannot write (TEMP naming a folder that is gone) is its own cause, named as it is: the folder
  // being made private is not at fault.
  const temp = tmpdir();
  try {
    scratch = mkdtempSync(join(temp, "rightnow-dacl-"));
  } catch (e) {
    if (localWriteReason(e) === "disk_full") throw new CliError("local_write", "The disk is full, so a folder's access list could not be read.", "machine", "Free disk space, then run the same command again.", { data: { reason: "disk_full" } });
    throw new CliError("local_write", "This user cannot write to its temp folder, so a folder's access list could not be read, and nothing was changed.", "machine",
      `Set TEMP and TMP to a folder this user can write (the temp folder now is ${temp}), then run the same command again.`, { data: { reason: "not_writable" } });
  }
  try {
    const file = join(scratch, "dacl");
    if (!icacls([dir, "/save", file])) return null;
    const sddl = readFileSync(file).toString("utf16le");
    const m = /D:([A-Z]*)((?:\([^()]*\))*)(?=S:|[\r\n]|$)/.exec(sddl);
    if (m === null) return null;
    const aces: Ace[] = [];
    for (const body of m[2]!.slice(1, -1).split(")(")) {
      if (body === "") continue;
      const f = body.split(";");
      if (f.length !== 6) return null;
      aces.push({ type: f[0]!, flags: f[1]!, rights: f[2]!, sid: f[5]! });
    }
    return { protected: m[1]!.includes("P"), aces };
  } catch {
    return null;
  } finally {
    if (scratch !== null) {
      try {
        rmSync(scratch, { recursive: true, force: true });
      } catch {
        // a scratch list holds no secret
      }
    }
  }
}

/** The accounts a process may run as that SDDL names by an alias, never by their SID. */
const ACCOUNT_ALIASES: Record<string, string> = { "S-1-5-18": "SY", "S-1-5-19": "LS", "S-1-5-20": "NS" };

/**
 * How SDDL may name this user: the SID, or its alias (the service accounts, the built-in administrator and guest). An
 * entry named so is this user's own, never one to remove.
 */
function userNames(sid: string): Set<string> {
  const alias = ACCOUNT_ALIASES[sid] ?? (sid.endsWith("-500") ? "LA" : sid.endsWith("-501") ? "LG" : null);
  return new Set(alias === null ? [sid] : [sid, alias]);
}

/** Private: protected from inheritance, every entry allows this user, and one gives this user full control here. */
function ownerOnly(d: { protected: boolean; aces: Ace[] }, me: Set<string>): boolean {
  // SDDL flags are two letters each (OI, CI, IO, ID...): IO marks an entry that applies to what the folder holds only.
  return d.protected && d.aces.every((a) => a.type === "A" && me.has(a.sid)) && d.aces.some((a) => a.rights === "FA" && !(a.flags.match(/../g) ?? ([] as string[])).includes("IO"));
}

let ownerByPowerShell = false;

/**
 * Test seam: "powershell" reads a folder's owner by Windows PowerShell alone, so a test can stand in for that program's
 * answer; none given: Windows' own record in this process first again.
 */
export function setOwnerRead(how?: "powershell"): void {
  ownerByPowerShell = how === "powershell";
}

/**
 * Who owns the folder, as SDDL names it (a SID, or an alias such as BA): read in this process from Windows' own record
 * (winsec.ts ownerSid), which takes a fraction of a millisecond. Only where that read fails, by Windows PowerShell's
 * Get-Acl (icacls never shows an owner), which starts a program and takes about a second. The path goes in an
 * environment variable, never into the command. Null when it cannot be read.
 */
function folderOwner(dir: string): string | null {
  const sid = ownerByPowerShell ? null : ownerSid(dir);
  if (sid !== null) return sid;
  // A parent PowerShell 7 may supply a module path that cannot load the Windows PowerShell Get-Acl.
  const host = join(system32(), "WindowsPowerShell", "v1.0");
  const env = childEnv();
  for (const key of Object.keys(env)) if (key.toUpperCase() === "PSMODULEPATH") delete env[key];
  const r = spawnSync(join(host, "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", "(Get-Acl -LiteralPath $env:RIGHTNOW_OWNER_OF).Sddl"], {
    encoding: "utf8",
    env: { ...env, PSModulePath: join(host, "Modules"), RIGHTNOW_OWNER_OF: dir },
    windowsHide: true,
    timeout: 30_000,
  });
  const m = r.status === 0 && typeof r.stdout === "string" ? /^O:([A-Z]{2}|S-1-[0-9]+(?:-[0-9]+)+)/.exec(r.stdout.trim()) : null;
  return m ? m[1]! : null;
}

/** The owners besides this user a folder may already have: the administrators and the system, who can take any folder. */
const MACHINE_OWNERS = new Set(["BA", "S-1-5-32-544", "SY", "S-1-5-18"]);

/**
 * Change inheritance and grant this user full control in the same call. A pull can die between two calls and a
 * late inheritance-only change can otherwise lock its replacement out of a newly created folder.
 * Never strip denials on sign-in. Only a kit's inherited entries may go with the old inheritance.
 */
function makePrivateWindows(dir: string, sid: string, kind: "sign-in" | "kit"): boolean {
  const me = userNames(sid);
  const before = readDacl(dir);
  if (before === null) return false;
  if (!ownerOnly(before, me)) {
    if (before.aces.some((a) => a.type !== "A" &&
      !(kind === "kit" && a.type === "D" && a.flags.match(/../g)?.includes("ID")))) return false;
    if (!icacls([dir, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`])) return false;
    const now = readDacl(dir);
    if (now === null || now.aces.some((a) => a.type !== "A")) return false;
    if (!ownerOnly(now, me)) {
      const others = [...new Set(now.aces.filter((a) => !me.has(a.sid)).map((a) => `*${a.sid}`))];
      if (others.length > 0 && !icacls([dir, "/remove", ...others])) return false;
      const after = readDacl(dir);
      if (after === null || !ownerOnly(after, me)) return false;
    }
  }
  // The access list does not name the owner, and an owner can always change that list: this user takes the folder as
  // its own too, also when the list was private already. The full control above lets this user do so.
  return icacls([dir, "/setowner", `*${sid}`]);
}

/**
 * Make a folder this Windows user's alone, as the sign-in's folder is (makePrivateWindows): a protected DACL that lets in
 * this user only, with full control that what the folder holds inherits, and this user as its owner. True once that is
 * read back; false when this user's SID cannot be read or the list did not take. Anywhere else it changes nothing and
 * answers true: there the caller sets the modes. kit pull calls it for the folders it makes.
 */
export function ownerOnlyFolder(dir: string): boolean {
  if (process.platform !== "win32") return true;
  const sid = currentUserSid();
  return sid !== null && makePrivateWindows(resolve(dir), sid, "kit");
}

// Look up the Windows identity once per profile operation. Do not cache
// permissions, owners or access lists. Each read checks the actual path.
const profileIdentity = new AsyncLocalStorage<string | null>();
export function withProfilePathChecks<T>(work: () => T): T {
  return process.platform === "win32" ? profileIdentity.run(currentUserSid(), work) : work();
}

/** Other users may read a shared parent, but must not be able to replace
 * the collection inside it. Never modify permissions on a supplied parent.
 * Who else owns it or may write in it, as Windows' list names them (a SID or
 * its two letters). [] when nobody may. null when that could not be read. */
export function otherParentWriters(path: string): string[] | null {
  if (process.platform !== "win32") return null;
  const identity = profileIdentity.getStore();
  const sid = identity === undefined ? currentUserSid() : identity;
  if (!sid) return null;
  const trusted = new Set([...userNames(sid), ...MACHINE_OWNERS]);
  const owner = folderOwner(path);
  if (!owner) return null;
  if (!trusted.has(owner)) return [owner];
  // OWNER RIGHTS is an entry for whoever owns the folder, and that is one of these.
  for (const name of ["OW", "S-1-3-4"]) trusted.add(name);
  const permissions = readDacl(path);
  if (!permissions?.aces.length) return null;
  const others = new Set<string>();
  for (const a of permissions.aces) {
    if (a.type === "D" || a.flags.match(/../g)?.includes("IO") || trusted.has(a.sid)) continue;
    if (a.type !== "A") return null;
    // Read, execute, synchronize and read control only. Unknown forms fail closed. CC, SW, WP and LO are, for a folder, the list,
    // read extended attributes, traverse and read attributes: 0x1, 0x8, 0x20 and 0x80 of the same mask.
    const reads = /^0x[0-9a-f]{1,8}$/i.test(a.rights) ? (Number(a.rights) & ~0xa01200a9) === 0 : /^(?:GR|GX|FR|FX|RC|CC|SW|WP|LO)+$/.test(a.rights);
    if (!reads) others.add(a.sid);
  }
  return [...others];
}

/** Read an existing profile path without changing it. Only the two roots
 * need protected ACLs. Their direct children may inherit owner-only access. */
export function ownerOnlyProfilePath(path: string, directory: boolean, protectedRoot = false): boolean {
  try {
    const at = resolve(path);
    const st = lstatSync(at);
    if (st.isSymbolicLink() || (directory ? !st.isDirectory() : !st.isFile() || st.nlink !== 1)) return false;
    if (process.platform !== "win32") return st.uid === process.getuid?.() && (st.mode & 0o777) === (directory ? 0o700 : 0o600);
    const identity = profileIdentity.getStore();
    const sid = identity === undefined ? currentUserSid() : identity;
    if (sid === null) return false;
    const me = userNames(sid);
    const owner = folderOwner(at);
    if (owner === null || !me.has(owner)) return false;
    const dacl = readDacl(at);
    if (!dacl || (protectedRoot && !dacl.protected)) return false;
    if (!ownerOnly({ protected: true, aces: dacl.aces }, me)) return false;
    return !directory || dacl.aces.some(a => a.rights === "FA" && a.flags.includes("OI") && a.flags.includes("CI") && !a.flags.includes("NP"));
  } catch { return false; }
}

function profileUnavailable(): CliError {
  return new CliError("profile_unavailable", "The selected profile's sign-in could not be used safely.", "machine",
    "Check the profile and its folder permissions. Keep the original profile selected.");
}

/** Whether a process with this pid still runs (EPERM: it runs as another user). */
function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** When the process `pid` started, as this system counts it, or null where that cannot be read. */
function startOf(pid: number): string | null {
  if (process.platform === "win32") return processStarted(pid);
  if (process.platform !== "linux") return null;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
}

/**
 * Whether `pid` still runs as the process that started at `start`: a pid the system has given to a new process since
 * (Windows reuses them soon) is not the one that wrote it. With no start written (an older CLI's lock), or one this
 * machine cannot read now, a process that runs is enough.
 */
function aliveAs(pid: number, start: unknown): boolean {
  if (!pidAlive(pid)) return false;
  if (typeof start !== "string" || start === "") return true;
  const now = startOf(pid);
  return now === null || now === start;
}

/**
 * The sign-in's two records, and a write's temporary file of one: `<record>.<pid>.tmp`. Beside them, only the lock a
 * move of an older CLI's sign-in holds while it runs (SETTLE_LOCK). Nothing else is the CLI's.
 */
const RECORDS = new Set(["credentials.json", "pending-sign-in.json", "start-page.json", "start-pages.json", "approved-files.json"]);
const SETTLE_LOCK = "settle.lock";
const OWN_FILES = new Set([...RECORDS, SETTLE_LOCK]);
/**
 * A settle lock whose holder is gone is taken over at once. One whose holder still runs is taken over only when its
 * time has not been renewed for this long: a holder renews it every LOCK_BEAT_MS while it holds it, so a hold that
 * runs long (a keychain prompt, a slow save) is never taken from a live holder. A call waits this long at most for one
 * that is held.
 */
const SETTLE_LOCK_STALE_MS = 120_000;
const SETTLE_LOCK_WAIT_MS = 90_000;
/** How often a holder renews its lock's time. */
let lockBeatMs = 10_000;

/** Test seam: how often a holder renews its lock's time (none given: every 10 s again). */
export function setLockBeat(ms?: number): void {
  lockBeatMs = ms ?? 10_000;
}

/** A lock file this user cannot remove, and that no wait will change: a folder it may not write, a read-only disk. */
const NO_REMOVE_HERE = new Set(["EACCES", "EROFS", ...(process.platform === "win32" ? [] : ["EPERM"])]);
/**
 * How long a strict hold of the settle lock (a refresh, a sign-in's save) waits for one another command holds. A refresh
 * holds it for its two sends at most (26 s) and the save after it, so this is past any such hold, and short of the
 * stale bound: a hold still under way is never taken over by a waiter that ran out of patience.
 */
const STRICT_LOCK_WAIT_MS = 60_000;
/** Refusals to make the lock file that no wait changes: a strict hold ends the call as local_write. */
const NO_LOCK_HERE = new Set(["ENOENT", "ENOTDIR", "ENAMETOOLONG", "EACCES", "EROFS", "ENOSPC", "EDQUOT", ...(process.platform === "win32" ? [] : ["EPERM"])]);
/**
 * How long Windows' EPERM may refuse a new lock file while none is there, before the folder is called one that refuses
 * new files (a deny on making files in it). EPERM also answers while a lock file another call removed is still being
 * deleted, which passes in a moment, so it is not one of NO_LOCK_HERE outright.
 */
const NO_FILE_REFUSAL_MS = 2_000;

/** A strict hold of the settle lock that did not come in time: the call ends, and the sign-in stays as it is. */
const lockBusy = (): CliError =>
  new CliError("network", "The sign-in's lock file is held, and it was not let go in time.", "network",
    "Nothing was sent or deleted. Another rightnow command on this machine may still be saving the sign-in: run the same command again in a minute.");
const PAGE = /^start-page-([0-9a-f]{32})\.json$/;
const TMP = /^(?:credentials|pending-sign-in|start-page(?:-[0-9a-f]{32})?|approved-files)\.json\.([0-9]+)\.tmp$/;

/**
 * A poll of a device code in flight on this machine (login.ts poll): `poll-<16 hex of the code's hash>.<pid>.<8 hex>.mark`,
 * an empty file made before the poll is sent and removed once its save ends. Never the code: its hash's head only.
 */
const POLL_MARK = /^poll-([0-9a-f]{16})\.([0-9]+)\.([0-9a-f]{8})\.mark$/;
/** The folder of what `rightnow prepare` keeps between its calls. It never lies in the sign-in's own: an older rightnow saves no sign-in beside a folder. */
const PREPARATIONS = "prepare";

/**
 * A folder that only this user can open, made at `dir` or standing there already. False: something else stands there, and it
 * is left as it is.
 */
export function privatePlace(dir: string, legacy?: (name: string) => boolean): boolean {
  const made = mkdirSync(dir, { recursive: true, mode: 0o700 }) !== undefined;
  const st = lstatSync(dir);
  if (!st.isDirectory()) return false;
  if (process.platform !== "win32") return st.uid === process.getuid?.() && (st.mode & 0o077) === 0;
  if (!made) {
    if (ownerOnlyProfilePath(dir, true, !activeProfile())) return true;
    // Only an empty folder or one holding just our old note may have its permissions changed.
    const sid = currentUserSid(), owner = folderOwner(dir);
    if (sid === null || owner === null || (!userNames(sid).has(owner) && !MACHINE_OWNERS.has(owner)) || readdirSync(dir).some(name => !legacy?.(name))) return false;
  }
  return ownerOnlyFolder(dir);
}

/**
 * What a test version kept in the sign-in's folder goes on from its new place. It stays while a command works with it, and
 * where it cannot be moved: the sign-in is saved beside it all the same (onlyRecords).
 */
function movePreparations(from: string, to: string): void {
  try {
    if (!lstatSync(from, { throwIfNoEntry: false })?.isDirectory()) return;
    const lock = readLock(join(from, SETTLE_LOCK));
    if (typeof lock?.pid === "number" && aliveAs(lock.pid, lock.start)) return;
    for (const name of readdirSync(from)) {
      if (name === SETTLE_LOCK || existsSync(join(to, name))) rmSync(join(from, name));
      else renameSync(join(from, name), join(to, name));
    }
    rmdirSync(from);
  } catch {
    // the next call tries again
  }
}

/**
 * Remove the temporary files a write of the sign-in left when its process died half way (a kill, a crash, a power cut):
 * each `<record>.<pid>.tmp` whose process is gone. This process's own are leftovers too: its writes run start to end at
 * once. A poll's mark goes only when its process is gone: one of this process's own may be a poll in flight. Any other
 * file stays, whatever its name.
 */
function sweepStale(dir: string): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const mark = POLL_MARK.exec(name);
    const m = mark ?? TMP.exec(name);
    if (m === null) continue;
    const pid = Number(mark ? mark[2] : m[1]);
    if (mark ? pidAlive(pid) : pid !== process.pid && pidAlive(pid)) continue;
    try {
      rmSync(join(dir, name), { force: true });
    } catch {
      // the next sweep tries again
    }
  }
}

/** Whether this is the name of a file that the sign-in keeps in its folder. */
const ownRecord = (name: string): boolean => OWN_FILES.has(name) || PAGE.test(name) || TMP.test(name) || POLL_MARK.test(name);
/** The list of Start pages, half written. */
const PAGES_TMP = /^start-pages\.json\.\d+\.tmp$/;

/**
 * Whose the file of this name is, for `rightnow uninstall`. In a folder of the CLI's own its name says so, as everywhere here.
 * In one that holds other files too (`shared`), what stands in it must say so as well. "unread": it has the name of a saved
 * sign-in there, and nothing in it can be read that says whose it is. It is only read, never changed.
 */
export function recordIn(dir: string, name: string, shared: boolean): "ours" | "unread" | "other" {
  if (!ownRecord(name) && !PAGES_TMP.test(name)) return "other";
  const path = join(dir, name), kind = name.replace(/\.\d+\.tmp$/, "");
  try {
    const st = lstatSync(path);
    if (!st.isFile()) return "other";
    if (!shared) return notOurs(path, name, st.size) ? "other" : "ours";
    if (POLL_MARK.test(name)) return st.size === 0 ? "ours" : "other";
    if (st.nlink !== 1 || st.size > RECORD_MAX_BYTES) return "other";
    if (name === SETTLE_LOCK) {
      const lock = readLock(path);
      return typeof lock?.pid === "number" && typeof lock.id === "string" && /^[0-9a-f]{16}$/.test(lock.id) ? "ours" : "other";
    }
    const body = readFileSync(path);
    if (defaultRecord(kind, body)) return "ours";
    JSON.parse(body.toString());
    return "other";
  } catch (e) {
    const gone = (e as NodeJS.ErrnoException).code === "ENOENT";
    return !gone && (kind === "credentials.json" || kind === "pending-sign-in.json") ? "unread" : "other";
  }
}

/**
 * Whether the folder holds nothing but the sign-in's own records and lock (files, never a folder or a link): the only folder,
 * besides one the CLI just made, whose access list it may change. On Windows a new list spreads to all a folder holds.
 */
function onlyRecords(dir: string, defaults = false): boolean {
  try {
    return readdirSync(dir).every(name => {
      // A test version kept its started preparations here (movePreparations). Nothing else in here is a folder.
      if (name === PREPARATIONS) {
        const kept = lstatSync(join(dir, name), { throwIfNoEntry: false });
        return !kept || kept.isDirectory();
      }
      // The list of GPU types, which list-words.ts keeps beside the sign-in in every folder that one can have.
      if (!ownRecord(name) && !/^list-words\.json(?:\.\d+\.tmp)?$/.test(name) &&
          !(defaults && PAGES_TMP.test(name))) return false;
      // A concurrent rename or unlock can remove an entry after readdir.
      const st = lstatSync(join(dir, name), { throwIfNoEntry: false });
      if (defaults && st?.isFile() && notOurs(join(dir, name), name, st.size)) return false;
      return !st || (st.isFile() && st.nlink === 1 && (process.platform === "win32" || st.uid === process.getuid?.()));
    });
  } catch {
    return false;
  }
}

/**
 * The sign-in's folder, made and made private before anything is saved in it: 0700 and this user's own on POSIX, a
 * protected DACL with this user alone, and this user as owner, on Windows. A folder that cannot be made so refuses the
 * save (local_write). On Windows a folder the CLI did not make, holding anything but the sign-in's own records, is left
 * as it is and refuses the save too: its new list would reach every file and folder in it. So does a folder named by
 * RIGHTNOW_CONFIG_DIR that another user owns (`named`), as on POSIX: its owner could keep a handle that changes the list
 * after the CLI took it. The default folder sits in this user's own profile, where no other user makes one.
 */
function ensureDir(dir: string, named: boolean): void {
  if (activeProfile()) {
    // Profile creation is the only operation that can make these folders.
    // Never recreate a removed selection or repair shared permissions here.
    if (dir !== activeProfile()!.configDir || !ownerOnlyProfilePath(dir, true) || !onlyRecords(dir)) throw profileUnavailable();
    return;
  }
  let made = false;
  try {
    if (!existsSync(dir)) {
      made = mkdirSync(dir, { recursive: true, mode: 0o700 }) !== undefined;
    }
  } catch (e) {
    throw refusedWrite(e);
  }
  if (process.platform === "win32") {
    if (!lstatSync(dir).isDirectory()) throw notSaved("The sign-in's folder is not a plain directory, so the sign-in was not saved.");
    if (!made && !onlyRecords(dir, !named)) throw notSaved("The sign-in's folder holds other files, so the CLI left it as it is and did not save the sign-in.");
    const sid = currentUserSid();
    if (sid === null) throw notSaved("The sign-in's folder could not be made private to this user, so the sign-in was not saved.");
    if (!made || named) {
      const owner = folderOwner(resolve(dir));
      if (owner === null) throw notSaved("The CLI could not read who owns the sign-in's folder, so the sign-in was not saved.");
      if (!userNames(sid).has(owner) && !MACHINE_OWNERS.has(owner)) throw notSaved("The sign-in's folder belongs to another user, so the sign-in was not saved.");
    }
    if (!makePrivateWindows(resolve(dir), sid, "sign-in")) throw notSaved("The sign-in's folder could not be made private to this user, so the sign-in was not saved.");
  } else {
    // Do not close a shared project folder to its other users. A private folder already in use needs no chmod.
    let fd: number | undefined;
    try {
      const st = lstatSync(dir);
      if (!st.isDirectory()) throw notSaved("The sign-in's folder is not a plain directory, so the sign-in was not saved.");
      if (st.uid !== process.getuid?.()) throw notSaved("The sign-in's folder belongs to another user, so the sign-in was not saved.");
      if ((st.mode & 0o777) !== 0o700) {
        if (!made && !onlyRecords(dir, !named)) throw notSaved("The sign-in's folder holds other files, so the CLI left it as it is and did not save the sign-in.");
        // Bind the change to the directory we checked, even if a different entry takes its place.
        fd = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        const opened = fstatSync(fd);
        if (opened.uid !== st.uid || opened.dev !== st.dev || opened.ino !== st.ino || !opened.isDirectory()) {
          throw notSaved("The sign-in's folder changed, so the sign-in was not saved.");
        }
        fchmodSync(fd, 0o700);
        if ((fstatSync(fd).mode & 0o777) !== 0o700) throw notSaved("The sign-in's folder could not be made private to this user, so the sign-in was not saved.");
      }
    } catch (e) {
      if (e instanceof CliError) throw e;
      throw refusedWrite(e);
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }
  sweepStale(dir);
}

/** The folder's own entry on disk after a rename (POSIX): some file systems cannot sync a folder, and the rename stands. */
function syncDir(dir: string): void {
  let fd: number | null = null;
  try {
    fd = openSync(dir, "r");
    fsyncSync(fd);
  } catch {
    // nothing more to do: the record is in place
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // already closed
      }
    }
  }
}

function writePrivate(path: string, value: unknown, env: Env): void {
  savePrivate(path, JSON.stringify(value, null, 2) + "\n", named(env), false);
}

/**
 * Save `body` as the record at `path`, in its private folder (ensureDir). With `onlyNew`, only when no record has that
 * name yet, looked at right before the record takes it: false, and nothing saved, when one has.
 */
function savePrivate(path: string, body: string | Buffer, named: boolean, onlyNew: boolean): boolean {
  const dir = dirname(path);
  // A folder store.prepareSave made ready less than a minute ago is not checked again: after a refresh or a code is
  // answered, only the write, its sync and the rename remain.
  if (activeProfile() || prepared === null || prepared.dir !== dir || Date.now() >= prepared.until) ensureDir(dir, named);
  if (notPlainFile(path)) throw notAFile(path, "The sign-in was not saved.");
  const tmp = `${path}.${process.pid}.tmp`;
  let fd: number | null = null;
  /** Whether the step under way is the rename over the record: Windows refuses that one while another program holds the record. */
  let renaming = false;
  try {
    // A leftover under this name (a process with the same pid that died half way) goes first. wx then makes a new
    // file only: never one already there, never a link put in its place.
    rmSync(tmp, { force: true });
    fd = openSync(tmp, "wx", 0o600);
    writeFileSync(fd, body);
    // On disk before it takes the record's name, so a power cut leaves the old record or the new one, never an empty one.
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    if (process.platform !== "win32") chmodSync(tmp, 0o600);
    if (onlyNew && existsSync(path)) {
      rmSync(tmp, { force: true });
      return false;
    }
    // A read-only record is never waited on: no wait changes it.
    if (readOnlyHere(path)) throw readOnlyRecord(path, "The sign-in was not saved.");
    renaming = true;
    // Another program that holds the record open (a scan, a backup) lets go in a moment: the rename waits for it.
    whileHeld(() => renameSync(tmp, path), SAVE_HELD_MS);
  } catch (e) {
    // A half-written file never stays behind.
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // already closed
      }
    }
    try {
      rmSync(tmp, { force: true });
    } catch {
      // the folder refuses that too: the next sweep clears it
    }
    if (e instanceof CliError) throw e;
    if (renaming && heldAnswer(e)) throw recordInUse(path, "saved", "The sign-in was not saved.");
    throw refusedWrite(e);
  }
  if (process.platform !== "win32") syncDir(dir);
  return true;
}

/** A folder store.prepareSave made ready, and until when a save in it skips ensureDir. */
let prepared: { dir: string; until: number } | null = null;
/** How long a folder store.prepareSave made ready stays so: past it, the next save or preparation checks it again. */
const PREPARED_MS = 60_000;

/**
 * Remove a sign-in record, waiting a moment while another program holds it open (Windows). Gone already is removed. A
 * folder in its place is left as it is (notAFile); a record still held after the wait is file_in_use.
 */
function removeRecord(path: string, step?: string): void {
  if (notPlainFile(path)) throw notAFile(path, step);
  try {
    whileHeld(() => rmSync(path, { force: true }), SAVE_HELD_MS);
  } catch (e) {
    if (heldAnswer(e)) throw recordInUse(path, "deleted", step);
    throw refusedWrite(e);
  }
}

/** A record no bigger than this is one: anything larger under a record's name is left where it is. */
const RECORD_MAX_BYTES = 64 * 1024;

/**
 * Whether another program's file has the name of a sign-in record: it reads as JSON and names no RightNow address. One
 * that does not read may be ours after a power cut, so it stays with the CLI.
 */
function notOurs(path: string, name: string, size: number): boolean {
  if (name !== "credentials.json" && name !== "pending-sign-in.json") return false;
  if (size > RECORD_MAX_BYTES) return true;
  try {
    return typeof (JSON.parse(readFileSync(path, "utf8")) as { api?: unknown } | null)?.api !== "string";
  } catch {
    return false;
  }
}

/** A name alone does not identify our records in another program's folder. */
function defaultRecord(name: string, body: Buffer): boolean {
  let record;
  try { record = JSON.parse(body.toString()); } catch { return false; }
  if (name === "start-page.json") return typeof record?.key === "string" && Array.isArray(record.wait?.argv);
  if (PAGE.test(name)) return name === `start-page-${record?.attempt}.json` && typeof record.link === "string" && typeof record.until_ms === "number";
  if (name === "start-pages.json") return Array.isArray(record) && record.length > 0 &&
    record.every(r => typeof r?.attempt === "string" && typeof r.link === "string");
  if (name === "approved-files.json") return Array.isArray(record) && record.length > 0 &&
    record.every(r => typeof r?.key === "string" && typeof r.files_sha256 === "string" && typeof r.shape_sha256 === "string" && typeof r.until_ms === "number");
  if (typeof record?.api !== "string" || typeof record.expires_utc !== "string") return false;
  if (name === "credentials.json") return (typeof record.workspace?.id === "string" || record.workspace?.id === null) &&
    (record.keychain === true || (typeof record.access_token === "string" && typeof record.refresh_token === "string"));
  return name === "pending-sign-in.json" && (record.method === "browser"
    ? typeof record.link === "string" && typeof record.pid === "number"
    : typeof record.device_code === "string" && typeof record.user_code === "string" && typeof record.verification_uri === "string");
}

/**
 * On Windows, the sign-in's two records an older version saved in its default folder, %APPDATA%\rightnow, move to the
 * folder the CLI uses now, once: only while the new folder holds neither record, and never when RIGHTNOW_CONFIG_DIR names
 * the folder. Each is saved in the new folder as any record is (private, a new file), then removed from the old folder;
 * when it cannot be removed there, the new copy goes again, so a record is never held in both. Only those two plain
 * files are read or removed there: anything else in that folder, and its access list, stay as they are. A keychain entry
 * is named by the API address and the id the record keeps, never by the folder, so a record that points to one finds it
 * after the move. Any failure
 * leaves the old record in place, and the next read or save tries again.
 */
function moveOldRecords(env: Env, dir: string, logout = false): void {
  if (process.platform !== "win32" || named(env)) return;
  const old = olderDir(env);
  if (!logout && [...RECORDS].some(name => existsSync(join(dir, name)))) return;
  try {
    const parent = lstatSync(old, { throwIfNoEntry: false });
    if (!parent?.isDirectory() || parent.isSymbolicLink()) return;
  } catch (e) {
    if (logout) throw refusedWrite(e);
    return;
  }
  for (const name of RECORDS) {
    const from = join(old, name);
    const to = join(dir, name);
    let body: Buffer;
    try {
      const st = lstatSync(from, { throwIfNoEntry: false });
      if (!st?.isFile() || st.nlink !== 1 || st.size > RECORD_MAX_BYTES) continue;
      body = readFileSync(from);
      if (!defaultRecord(name, body)) continue;
    } catch (e) {
      if (logout) throw refusedWrite(e);
      continue;
    }
    if (logout) {
      // A dormant roaming record must not be picked up after clearing the local one.
      if (otherParentWriters(old)?.length !== 0 || otherParentWriters(from)?.length !== 0) throw notAFile(from);
      removeRecord(from);
      continue;
    }
    try {
      if (!savePrivate(to, body, false, true)) return;
    } catch {
      return;
    }
    try {
      // Already gone is moved: another rightnow process moved the same record a moment before.
      rmSync(from, { force: true });
    } catch {
      try {
        rmSync(to, { force: true });
      } catch {
        // the next save replaces it
      }
      return;
    }
  }
}

/** Never merge an earlier pending approval into a newer sign-in. If both places have a
 * record, the private one wins. Retire the old one before any clear can expose it again. */
function moveDefaultRecords(base: string, dir: string): void {
  const already = existsSync(join(dir, "credentials.json"));
  for (const name of [...RECORDS, ...pageNames(base)]) {
    const from = join(base, name), to = join(dir, name);
    try {
      const st = lstatSync(from, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isSymbolicLink()) throw notAFile(from);
      if (!st.isFile() || st.size > RECORD_MAX_BYTES) continue;
      // A coincidentally named file of the other application is not ours to change, whatever its rights are.
      const body = readFileSync(from);
      if (!defaultRecord(name, body)) continue;
      if (st.nlink !== 1 || othersChange(from, st)) {
        throw folderRefused("Other users of this computer can change the sign-in saved here, so the CLI did not use it.", `Delete ${from}, then run rightnow login again.`);
      }
      if (!existsSync(to) && !(already && name === "pending-sign-in.json")) {
        if (process.platform !== "win32") {
          ensureDir(dir, false);
          if ((st.mode & 0o777) !== 0o600) chmodSync(from, 0o600);
          renameSync(from, to);
          syncDir(dir);
          syncDir(base);
          continue;
        }
        // A rename on Windows would retain the parent's access list.
        savePrivate(to, body, false, true);
      }
      removeRecord(from);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT" && !existsSync(from)) continue;
      const why = refusedWrite(e);
      throw why instanceof CliError ? why : notSaved("The CLI could not move the old sign-in into its private folder.");
    }
  }
}

/** Whether a record stands at `path`. A place this command may not look into is said as that, never as nothing there. */
function standsAt(path: string): boolean {
  try {
    return whileHeld(() => statSync(path, { throwIfNoEntry: false }), READ_HELD_MS) !== undefined;
  } catch (e) {
    if (heldAnswer(e)) throw recordUnread(path);
    if (denied(e)) throw blockedHere("local_read");
    return false;
  }
}

/** A record other users may read is closed to them before it is used. Where this command may not do that, it says so. */
function closeToOthers(path: string): void {
  if (process.platform === "win32" || !lstatSync(path).isFile() || (statSync(path).mode & 0o077) === 0) return;
  try {
    chmodSync(path, 0o600);
  } catch (e) {
    throw denied(e) ? blockedHere("local_write") : e;
  }
}

/**
 * A sign-in record: null when there is none, or when what is there does not read as JSON (zero-filled, cut short, a
 * folder in its place). A record another program holds open (Windows) is read again for a moment, then said as it is
 * (file_in_use): it is never read as no sign-in, so a held record never sends anyone to sign in again over it. Only
 * EBUSY is said as a holder for sure; EPERM or EACCES names this user's right to read it too (recordUnread). One that
 * this command may not read is said as that (local_read), for the same reason.
 */
function readPrivate<T>(path: string): T | null {
  const profile = activeProfile();
  if (profile) {
    if (dirname(path) !== profile.configDir || !ownerOnlyProfilePath(profile.configDir, true)) throw profileUnavailable();
    let present: boolean;
    try { present = !!lstatSync(path, { throwIfNoEntry: false }); } catch { throw profileUnavailable(); }
    if (!present) return null;
    if (!ownerOnlyProfilePath(path, false)) throw profileUnavailable();
  } else if (!standsAt(path)) return null;
  let text: string;
  try {
    if (!profile) closeToOthers(path);
    text = whileHeld(() => readFileSync(path, "utf8"), READ_HELD_MS);
  } catch (e) {
    if (heldAnswer(e)) throw (e as NodeJS.ErrnoException).code === "EBUSY" ? recordInUse(path, "read") : recordUnread(path);
    if (e instanceof CliError) throw e;
    if (denied(e)) throw blockedHere("local_read");
    return null;
  }
  let value: T;
  try { value = JSON.parse(text) as T; } catch { return null; }
  if (profile && path === join(profile.configDir, "credentials.json")) {
    const saved = value as Saved;
    if (saved?.workspace?.id !== profile.workspaceId || saved.migrated_from_legacy !== undefined ||
        (saved.keychain && (typeof saved.keychain_id !== "string" || !ENTRY_ID.test(saved.keychain_id)))) throw profileUnavailable();
  }
  return value;
}

/** The settle lock's body, or null: never an error, as a lock read decides only whose it is. */
function readLock(path: string): { pid?: unknown; id?: unknown; start?: unknown } | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as { pid?: unknown; id?: unknown; start?: unknown };
  } catch {
    return null;
  }
}

/**
 * The SHA-256 (hex) of what a sign-in was redeemed with, on the save of that redeem only (a refresh saves none): the
 * device code, or the browser page's pushed request id. A second call waiting on that same code or page takes this
 * sign-in, and no other. Optional, so an older CLI reads the sign-in as before. It stays on disk, in the file and in
 * the keychain entry beside the tokens: never printed, logged or sent.
 */
interface Redeemed {
  redeemed_sha256?: string;
}

interface Saved extends Omit<Credentials, "access_token" | "refresh_token">, Redeemed {
  keychain: boolean;
  /** The id that names this sign-in's own keychain entry (entryName). A record an older CLI saved has none. */
  keychain_id?: string;
  /**
   * This sign-in was moved here from the entry an older CLI keeps under the address alone (settleLegacy). That entry
   * stays, kept in step with every pair this sign-in rotates to while it holds this sign-in, so an older CLI still
   * running (an MCP server, run --watch, logs --follow started before the upgrade) reads the newest pair, never a spent
   * one. It goes only on a logout or a new sign-in here. An older CLI that writes this record drops the mark (and the
   * id): the next command proves and moves its sign-in again, under a new id (lastOwn: the entry the old id named).
   */
  migrated_from_legacy?: boolean;
  /**
   * Names this sign-in through all its refreshes: what its first save was redeemed with. A run on this computer belongs to one
   * sign-in at RightNow, so it has to know a later one apart. In this record alone, not in the keychain, never printed or sent.
   * An older CLI that writes this record drops it, and then the sign-in has no name.
   */
  sign_in?: string;
  access_token?: string;
  refresh_token?: string;
}

/**
 * What a keychain entry holds: the tokens, the workspace they belong to, and the redeemed hash when there is one. The
 * entry an older CLI reads by the address alone also names the pair's end (expires_utc) once this CLI keeps it in step.
 */
interface Entry extends Redeemed {
  access_token?: unknown;
  refresh_token?: unknown;
  workspace_id?: unknown;
  expires_utc?: unknown;
}

/** An entry's JSON, or null when there is none or it does not read. */
async function entryAt(vault: Vault, name: string): Promise<Entry | null> {
  try {
    const v = JSON.parse((await vault.get(name)) ?? "null") as unknown;
    return typeof v === "object" && v !== null ? (v as Entry) : null;
  } catch {
    return null;
  }
}

/**
 * The refresh tokens this process saw each record's sign-in hold, by the record's path: read from its own entry, taken
 * from the entry named by the address alone (load), or saved (write). Beside lastOwn, which it leaves as it is: that map
 * names one entry to clean up, this one says which pairs were this folder's.
 */
const heldHere = new Map<string, string[]>();
/** How many pairs heldHere keeps for one record: a long-lived MCP server rotates one an hour. */
const HELD_KEPT = 64;

function noteHeld(path: string, token: string): void {
  const list = heldHere.get(path) ?? [];
  if (!list.includes(token)) list.push(token);
  if (list.length > HELD_KEPT) list.splice(0, list.length - HELD_KEPT);
  heldHere.set(path, list);
}

/**
 * Whether the entry an older CLI reads by the address alone (`held`) holds this folder's sign-in (the record at `path`):
 * the pair it was moved from (`from`), the pair this folder's own entry holds (`own`), or a pair this process saw this
 * folder hold (heldHere). A pair that only names the same workspace is not enough: another folder may have moved a
 * sign-in of that workspace too, and its pair there is never written over or removed by this folder. An older CLI never
 * names a workspace there either, so a pair it wrote is never taken as one unless this folder held it.
 */
function holdsOurs(held: Entry | null, path: string, own: Entry | null, from?: Credentials): boolean {
  if (held === null || typeof held.refresh_token !== "string") return false;
  if (from !== undefined && held.refresh_token === from.refresh_token) return true;
  if (own !== null && held.refresh_token === own.refresh_token) return true;
  return heldHere.get(path)?.includes(held.refresh_token) === true;
}

/**
 * The pairs one sign-in call issued (store.tracking): a code or a page redeemed and saved by it, or the sign-in another
 * terminal saved for that same code or page and read back by it (readRedeemed). A check that runs after the call (the
 * workspace pin) ends only one of these, never a sign-in another call saved meanwhile. Kept per call, so two calls at
 * once over MCP never read each other's.
 */
const issuedHere = new AsyncLocalStorage<Credentials[]>();

/** The address-only entry a migrated sign-in keeps in step: the tokens, the workspace and the pair's end. */
const sharedBody = (c: Credentials): string =>
  JSON.stringify({ access_token: c.access_token, refresh_token: c.refresh_token, workspace_id: c.workspace.id, expires_utc: c.expires_utc });

/**
 * The keychain entry a record names: its own (address and id), or, for a record an older CLI saved, the entry named by
 * the address alone, which any config folder of this OS user may have written last. Null when the record names none.
 */
function entryOf(s: Saved): { name: string; own: boolean } | null {
  if (typeof s.api !== "string") return null;
  if (s.keychain_id === undefined) return { name: s.api, own: false };
  return typeof s.keychain_id === "string" && ENTRY_ID.test(s.keychain_id) ? { name: entryName(s.api, s.keychain_id), own: true } : null;
}

/**
 * The own keychain entry this process last read or saved each record's sign-in under, by the record's path, with the
 * refresh token that entry held then. An older CLI that saves the record drops the entry's id from it, so the next move
 * of its sign-in (settleLegacy) takes a new id, and the entry the id named stays behind with the pair that CLI rotated
 * away from: a spent refresh token, and an access token that may still work. No record names that entry any more, so
 * only a process that saw it can take it (store.write).
 */
const lastOwn = new Map<string, { name: string; refresh_token: string }>();

/** A device code or a request id as the saved sign-in names it: its SHA-256, never the value. */
const handleHash = (handle: string): string => createHash("sha256").update(handle).digest("hex");
const shortName = (hash: string): string => hash.slice(0, 16);

/**
 * A record's path. Every read and save of a record asks for it first, so the records an older version left in its
 * Windows default folder have moved by then (moveOldRecords).
 */
function recordPath(env: Env, name: string): string {
  const { base, dir } = folders(env);
  if (dir !== base) moveDefaultRecords(base, dir);
  moveOldRecords(env, dir);
  return join(dir, name);
}

const credentialsPath = (env: Env) => recordPath(env, "credentials.json");
const pendingPath = (env: Env) => recordPath(env, "pending-sign-in.json");
/** The Start page that this sign-in prepared last and nobody pressed yet (person-order.ts). It goes with the sign-in. */
const startPath = (env: Env) => recordPath(env, "start-page.json");
/** The Start pages that this sign-in prepared for a coding agent (open-pages.ts). They go with the sign-in too. */
const pagesPath = (env: Env) => recordPath(env, "start-pages.json");
function pageNames(dir: string): string[] {
  try { return readdirSync(dir).filter(name => PAGE.test(name)); } catch { return []; }
}
const approvedPath = (env: Env) => recordPath(env, "approved-files.json");

/**
 * The saved sign-in with the file it was read from (one read of the file, so its members belong together) and, in the
 * keychain, the hash its entry names. A keychain entry is this file's only when it names the file's own workspace: an
 * entry another config folder wrote, or one an older CLI saved under the address alone (it names no workspace), reads
 * as no sign-in, so a file never pairs its workspace with another sign-in's tokens (O4).
 *
 * A sign-in moved from an older CLI's entry (migrated_from_legacy) reads that entry too: when it names this same
 * workspace (only this CLI writes a workspace there, from a pair RightNow named it for) and holds a pair that ends
 * later than this folder's own, that pair is the sign-in here. Another config folder that moved the same sign-in may
 * have rotated it there, and this folder's own pair is then spent: it is never sent again.
 */
/** Why a read found no sign-in: no file, a file or keychain entry that does not read, or a keychain this session cannot read. */
export type Miss = "none" | "unreadable" | "keychain_unread";
type Loaded = { saved: Saved; creds: Credentials; entry: Redeemed | null };

/**
 * The tokens of a sign-in the OS keychain holds, which this session could not read (locked, or none here, such as over
 * SSH): nothing is sent, saved or deleted over them. A separate sign-in must use its own folder.
 */
export const keychainUnread = (env: Env = process.env, system = `${process.platform}-${process.arch}`): CliError => {
  const e = blockedHere("keychain_unread", env);
  // Up to 2.6.31 the keychain of a Mac with an Intel processor took a sign-in and never gave it back. Only the person's own hand ends that.
  return system !== "darwin-x64" ? e : new CliError(e.code, e.message, e.exit,
    `${e.hint} If the keychain is open and this stays, an older rightnow saved the sign-in where this Mac does not give it back. Then the person deletes the file credentials.json in the folder where rightnow keeps its sign-in, runs rightnow login, and ends the old sign-in on that page.`,
    { retry: e.retry, data: e.data });
};

async function load(env: Env, vault: Vault | null): Promise<Loaded | null> {
  const r = await loadOr(env, vault);
  return "miss" in r ? null : r;
}

async function loadOr(env: Env, vault: Vault | null): Promise<Loaded | { miss: Miss }> {
  if (nothingHere(env)) return { miss: "none" };
  const path = credentialsPath(env);
  const s = readPrivate<Saved>(path);
  if (!s || typeof s.api !== "string") return { miss: existsSync(path) ? "unreadable" : "none" };
  let tokens: Entry = s;
  const at = s.keychain ? entryOf(s) : null;
  if (s.keychain) {
    if (at === null) return { miss: "unreadable" };
    if (!vault) return { miss: "keychain_unread" };
    let raw: string | null;
    try {
      raw = await vault.get(at.name);
    } catch {
      // The keychain refused this read (locked, or none in this session): this read's own reason, never one read again.
      return { miss: "keychain_unread" };
    }
    try {
      tokens = JSON.parse(raw ?? "null") ?? {};
    } catch {
      return { miss: "unreadable" };
    }
    if (typeof tokens.workspace_id !== "string" || tokens.workspace_id !== s.workspace?.id) return { miss: "unreadable" };
  }
  if (typeof tokens.access_token !== "string" || typeof tokens.refresh_token !== "string") return { miss: "unreadable" };
  if (typeof s.workspace?.id !== "string" || typeof s.expires_utc !== "string" || Number.isNaN(Date.parse(s.expires_utc))) return { miss: "unreadable" };
  if (at?.own) lastOwn.set(path, { name: at.name, refresh_token: tokens.refresh_token });
  noteHeld(path, tokens.refresh_token);
  const own: Credentials = { api: s.api, access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_utc: s.expires_utc, workspace: s.workspace };
  const shared = s.keychain && s.migrated_from_legacy === true && vault ? await entryAt(vault, s.api) : null;
  if (shared !== null && shared.workspace_id === s.workspace?.id && typeof shared.access_token === "string" && typeof shared.refresh_token === "string"
    && typeof shared.expires_utc === "string" && Date.parse(shared.expires_utc) > Date.parse(s.expires_utc)) {
    // Read as this folder's sign-in from here on: the pair a refresh of it rotates to is kept in step there (holdsOurs).
    noteHeld(path, shared.refresh_token);
    return { saved: s, creds: { ...own, access_token: shared.access_token, refresh_token: shared.refresh_token, expires_utc: shared.expires_utc }, entry: {} };
  }
  return { saved: s, creds: own, entry: s.keychain ? { redeemed_sha256: tokens.redeemed_sha256 } : null };
}

/**
 * A keychain entry the file could not follow goes back to what it held (none: deleted), so the two never pair the new
 * tokens with the sign-in the file still names. Where it cannot, the saved sign-in goes (the entry and the file), so it
 * reads as none.
 */
async function putBack(vault: Vault, name: string, prior: string | null, env: Env): Promise<void> {
  try {
    if (prior === null) await vault.delete(name);
    else await vault.set(name, prior);
    return;
  } catch {
    // the keychain still holds the new tokens: the sign-in goes below
  }
  try {
    await vault.delete(name);
  } catch {
    // nothing more to do in the keychain
  }
  try {
    rmSync(credentialsPath(env), { force: true });
  } catch {
    // a file that cannot go names tokens the keychain no longer pairs with it
  }
}

/**
 * The keychain entry that names this config folder's own entry: `folder#` and the head of the SHA-256 of the folder's
 * full path. It holds the address and the id (`keychain_id`), never a token. It is written when the record takes an
 * entry it did not name before, never on a refresh, so a record damaged in a save (a power cut zero-fills a file being
 * written) still leaves the name of its entry: a sign-out ends and deletes that entry, and a new sign-in takes its
 * place, never a second entry beside it. It is kept in the keychain, never as a file beside the record: a CLI of 2.6.14
 * or before refuses to save in a sign-in folder that holds any file it does not know.
 */
const folderEntry = (env: Env): string => {
  const profile = activeProfile();
  // Keep the same keychain note when the default records move into cli-sign-in.
  const namespace = profile ? profile.storeNamespace : resolve(baseDir(env));
  return `folder#${createHash("sha256").update(namespace).digest("hex").slice(0, 32)}`;
};

/** The entry folderEntry names: its address, id and name, or null (none, no keychain, one that does not read). Never an error. */
async function noted(env: Env, vault: Vault | null): Promise<{ api: string; id: string; name: string } | null> {
  if (!vault) return null;
  try {
    const n = JSON.parse((await vault.get(folderEntry(env))) ?? "null") as { api?: unknown; keychain_id?: unknown } | null;
    if (n === null || typeof n !== "object" || typeof n.api !== "string" || typeof n.keychain_id !== "string" || !ENTRY_ID.test(n.keychain_id)) return null;
    return { api: n.api, id: n.keychain_id, name: entryName(n.api, n.keychain_id) };
  } catch {
    return null;
  }
}

/** Where the folder of `rightnow prepare` can be, the first choice first. `inside`: the one in the sign-in's own folder. */
function preparationPlaces(inside: string, env: Env): string[] {
  const profile = activeProfile(), base = resolve(baseDir(env));
  return profile ? [join(dirname(profile.configDir), PREPARATIONS)] : [
    join(dirname(base), `${basename(base)}-${PREPARATIONS}`),
    process.platform === "win32"
      ? join(profileFolder(env.LOCALAPPDATA, "Local"), `rightnow-${PREPARATIONS}-${createHash("sha256").update(base.toLowerCase()).digest("hex").slice(0, 32)}`)
      : inside,
  ];
}
/** All of these places, for `rightnow uninstall`: beside the sign-in's folder and inside each of its places. Nothing is made here. */
export function preparationFolders(at: SignInPlaces, env: Env = process.env): Omit<SignInPlace, "keep">[] {
  const inside = at.places.map(p => ({ dir: join(p.dir, PREPARATIONS), shared: p.shared }));
  // Without a folder of the sign-in's own the last of these places is none.
  const beside = at.at === null ? [] : preparationPlaces("", env).filter(dir => dir !== "" && !inside.some(p => p.dir === dir));
  return [...beside.map(dir => ({ dir, shared: false })), ...inside];
}
/** Whether a preparation keeps this file there: its record, the number of its question, one half written, the lock. In a shared folder the lock's own content says so. */
export const preparationIn = (dir: string, name: string, shared: boolean): boolean => name === SETTLE_LOCK ? recordIn(dir, name, shared) === "ours"
  : /^[0-9a-f]{64}(?:\.ask|\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?$/.test(name);

export const store = {
  /** Only a local question and its lifetime live here. Keep them in the same private folder as the selected workspace. */
  askingDir(env: Env = process.env): string {
    const dir = configDir(env);
    ensureDir(dir, named(env));
    return dir;
  },
  /**
   * Where `rightnow prepare` keeps its place: a private folder beside the sign-in's, named after it. With a named profile it is
   * that profile's own, as its sign-in is. Where no folder can be made beside it, Windows takes the user's own Local folder.
   * Elsewhere the sign-in's folder does: it is 0700 by now, and there any version saves beside whatever it holds.
   */
  preparationsDir(env: Env = process.env): string {
    const inside = join(store.askingDir(env), PREPARATIONS);
    const profile = activeProfile();
    let why: unknown;
    for (const dir of preparationPlaces(inside, env)) {
      try {
        if (!privatePlace(dir)) continue;
        if (dir !== inside) movePreparations(inside, dir);
        return dir;
      } catch (e) {
        why ??= e;
      }
    }
    if (why instanceof CliError) throw why;
    throw why !== undefined ? refusedWrite(why) : profile ? profileUnavailable() : notSaved("No private folder could be made for what rightnow prepare keeps.");
  },
  /** A sign-out, for as long as `work` runs: it goes through a link that a save would refuse (behindLink). */
  leaving: <T>(work: () => T): T => leaving.run(true, work),
  /** Match a later sign-in to this particular Authorize step without copying a page or device code into the question. */
  pendingName(human: { link?: string; code?: string }, env: Env = process.env): string | null {
    if (!human.code) {
      const page = human.link?.split("#")[1];
      return page ? shortName(handleHash(page)) : null;
    }
    const p = store.readPending(env);
    return p && "device_code" in p && p.user_code === human.code && p.verification_uri === human.link ? shortName(handleHash(p.device_code)) : null;
  },
  /** A short name of the sign-in that is saved here, the same through all its refreshes. Null: nothing is saved, or an older CLI saved it. */
  signInName(env: Env = process.env): string | null {
    const s = readPrivate<Saved>(credentialsPath(env)), name = s?.sign_in ?? s?.redeemed_sha256;
    return typeof name === "string" && /^[0-9a-f]{64}$/.test(name) ? shortName(name) : null;
  },
  /**
   * The workspace of the sign-in that is saved here, read from its file alone: no keychain is asked and nothing is sent. It is
   * what stands in the file. Whether RightNow still takes that sign-in is not known by it. Null: none is saved.
   */
  savedWorkspace(env: Env = process.env): { api: string; id: string; name: string } | null {
    const s = readPrivate<Saved>(credentialsPath(env)), w = s?.workspace;
    return typeof s?.api === "string" && typeof w?.id === "string" && typeof w.name === "string" ? { api: s.api, id: w.id, name: w.name } : null;
  },
  credentialsPath,
  pendingPath,
  /** Where the tokens of the current sign-in live: "keychain", "file" or null. */
  where(env: Env = process.env): "keychain" | "file" | null {
    const s = readPrivate<Saved>(credentialsPath(env));
    return s ? (s.keychain ? "keychain" : "file") : null;
  },
  /** The saved sign-in, or null. A keychain that refused the read is thrown as that: it is no sign-in that is gone. */
  async read(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<Credentials | null> {
    const r = await loadOr(env, vault);
    if ("miss" in r && r.miss === "keychain_unread") throw keychainUnread(env);
    return "miss" in r ? null : r.creds;
  },
  /** The saved sign-in, or why there is none, from one read: a keychain that refused it is told by that same read. */
  async readOr(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<{ creds: Credentials } | { miss: Miss }> {
    const r = await loadOr(env, vault);
    return "miss" in r ? r : { creds: r.creds };
  },

  /**
   * The saved sign-in when it was redeemed with `handle` (a device code, or a browser page's request id), else null.
   * In the keychain the tokens and the file are written one after the other, so both must name it: the tokens of a
   * sign-in whose entry landed before its file are never read under another sign-in's file.
   */
  async readRedeemed(handle: string, env: Env = process.env, vault: Vault | null = osVault(env)): Promise<Credentials | null> {
    const r = await load(env, vault);
    if (r === null) return null;
    const h = handleHash(handle);
    if (r.saved.redeemed_sha256 !== h || (r.entry !== null && r.entry.redeemed_sha256 !== h)) return null;
    // Read back by the code or page it was redeemed with: the pair the calling sign-in issued.
    store.noteIssued(r.creds);
    return r.creds;
  },
  /**
   * Run one sign-in call (`work`) and hand back, beside its answer, the pairs it issued (issuedHere): the pin check after
   * a login ends only one of these.
   */
  async tracking<T>(work: () => Promise<T>): Promise<{ value: T; issued: readonly Credentials[] }> {
    const issued: Credentials[] = [];
    const value = await issuedHere.run(issued, work);
    return { value, issued };
  },
  /** A pair the sign-in call under way issued (store.tracking): its own code or page, redeemed or read back. */
  noteIssued(c: Credentials): void {
    issuedHere.getStore()?.push(c);
  },
  /**
   * Save a sign-in. `handle` is what it was just redeemed with (a device code, or a browser page's request id): only
   * its hash is written, beside the rest. A save that fails leaves the saved sign-in as it was, or none: never the new
   * tokens under the file of the one before.
   *
   * `from`: this pair is an older CLI's keychain sign-in (`from`, as readLegacy read it) moved to this folder's own
   * entry (settleLegacy), or the pair an older CLI rotated a moved sign-in to there (adoptUnnamed). The record is
   * marked (migrated_from_legacy) and the entry named by the address alone stays, with this pair in it while it still
   * holds `from`. A refresh of a marked sign-in (no handle, same workspace) keeps
   * the mark and writes the rotated pair to that entry too while it holds this sign-in (holdsOurs). A new sign-in drops
   * the mark, and that entry goes while it holds the sign-in replaced. An entry that holds anything else (an older
   * CLI's sign-in of another config folder) is never written or removed here. A move that takes a new id (an older CLI
   * saved the record since, without its id) takes the own entry this process last knew the record by, while it still
   * holds the pair this process saw there (lastOwn).
   */
  async write(c: Credentials, env: Env = process.env, vault: Vault | null = osVault(env), handle?: string, from?: Credentials): Promise<"keychain" | "file"> {
    const profile = activeProfile();
    if (profile && (from !== undefined || c.workspace.id !== profile.workspaceId)) throw profileUnavailable();
    const redeemed: Redeemed = handle !== undefined ? { redeemed_sha256: handleHash(handle) } : {};
    const path = credentialsPath(env);
    const was = readPrivate<Saved>(path);
    const kept = handle === undefined && was?.api === c.api && was.workspace?.id === c.workspace.id ? was.sign_in ?? was.redeemed_sha256 : undefined;
    const meta = { api: c.api, expires_utc: c.expires_utc, workspace: c.workspace, ...redeemed, ...(typeof kept === "string" && { sign_in: kept }) };
    if (vault) {
      // This folder's own entry: the id its record already keeps, else the one folderEntry names when the record is there
      // and does not read (a save cut short): that entry is written over, never left beside a second one. Else a new one.
      const note = was === null && existsSync(path) ? await noted(env, vault) : null;
      const id = was?.keychain === true && typeof was.keychain_id === "string" && ENTRY_ID.test(was.keychain_id) ? was.keychain_id
        : note !== null && note.api === c.api ? note.id : randomBytes(8).toString("hex");
      const name = entryName(c.api, id);
      /** What the keychain held under this name before, put back if the file cannot follow (undefined: no keychain). */
      let prior: string | null | undefined;
      let made = false;
      try {
        prior = await vault.get(name);
        const body = JSON.stringify({ access_token: c.access_token, refresh_token: c.refresh_token, workspace_id: c.workspace.id, ...redeemed });
        await vault.set(name, body);
        // A Mac takes an entry from a program whose signature does not hold and never gives it back, not even to that
        // program: every later command would find the sign-in shut away. So a new entry is read once.
        made = prior === null;
        if (made && (await vault.get(name)) !== body) throw new Error("the keychain does not give back what it took");
      } catch {
        // no keychain here (a headless box), or none that this program can read: the private file below
        if (made) {
          try {
            await vault.delete(name);
          } catch {
            // it stays there, and neither this program nor a record can open it
          }
        }
        prior = undefined;
      }
      if (prior !== undefined) {
        const wasMarked = was?.keychain === true && was.migrated_from_legacy === true && typeof was.api === "string";
        const marked = from !== undefined || (handle === undefined && wasMarked && was.api === c.api && was.workspace?.id === c.workspace.id);
        try {
          // The record that points to the keychain: when it cannot be saved, the tokens never stay there with nothing
          // that names them, and never go to the file as well.
          writePrivate(path, { ...meta, keychain: true, keychain_id: id, ...(marked ? { migrated_from_legacy: true } : {}) }, env);
        } catch (e) {
          await putBack(vault, name, prior, env);
          throw e;
        }
        if (was?.keychain_id !== id) {
          try {
            await vault.set(folderEntry(env), JSON.stringify({ api: c.api, keychain_id: id }));
          } catch {
            // the record names the entry; only a record damaged later loses it
          }
        }
        const left = lastOwn.get(path);
        lastOwn.set(path, { name, refresh_token: c.refresh_token });
        noteHeld(path, c.refresh_token);
        if (from !== undefined && left !== undefined && left.name !== name) {
          // A move that took a new id: an older CLI saved the record since this process saw its entry. That entry goes
          // while it still holds the pair seen there, the one this move replaced; one that holds any other pair is
          // another folder's or another sign-in's, and stays.
          try {
            if ((await entryAt(vault, left.name))?.refresh_token === left.refresh_token) await vault.delete(left.name);
          } catch {
            // the keychain refused: no record names that entry, so nothing reads it
          }
        }
        if (marked || wasMarked) {
          let own: Entry | null = null;
          try {
            own = JSON.parse(prior ?? "null") as Entry | null;
          } catch {
            own = null;
          }
          try {
            if (marked) {
              if (holdsOurs(await entryAt(vault, c.api), path, own, from)) await vault.set(c.api, sharedBody(c));
            } else if (holdsOurs(await entryAt(vault, was!.api), path, own)) {
              await vault.delete(was!.api);
            }
          } catch {
            // the keychain refused: the sign-in here is saved, and an older CLI reads what that entry held
          }
        }
        return "keychain";
      }
    }
    // The file never goes over a record that names a keychain entry this session could not write: that entry's tokens
    // would stay live with nothing that names them.
    if (was?.keychain === true) throw keychainUnread(env);
    writePrivate(path, { ...meta, keychain: false, access_token: c.access_token, refresh_token: c.refresh_token }, env);
    return "file";
  },
  /**
   * Sign out here: the saved sign-in and any sign-in still waiting. `logout`: the person signed out (rightnow logout),
   * so the entry an older CLI reads by the address alone goes too while it holds this sign-in (clearCredentials).
   */
  async clear(env: Env = process.env, vault: Vault | null = osVault(env), logout = false): Promise<void> {
    const had = existsSync(credentialsPath(env));
    if (logout && process.platform === "win32" && !named(env)) moveOldRecords(env, configDir(env), true);
    await store.clearCredentials(env, vault, logout);
    // Another program can keep files of these names in a folder that the person named. There what stands in one has to say that it is ours.
    // A folder in the place of one is no file of theirs, and stops the sign-out as ever.
    const shared = named(env) && !activeProfile(), whose = (path: string) => recordIn(dirname(path), basename(path), shared), file = (path: string) => lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
    if (!shared || !file(pendingPath(env)) || whose(pendingPath(env)) !== "other") removeRecord(pendingPath(env), had ? "The saved sign-in was deleted." : "Nothing was deleted.");
    const dir = configDir(env);
    for (const page of [startPath(env), pagesPath(env), approvedPath(env), ...pageNames(dir).map(name => join(dir, name))]) if (existsSync(page) && (!shared || !file(page) || whose(page) === "ours")) removeRecord(page, "The saved sign-in was deleted.");
    sweepStale(configDir(env));
  },
  /**
   * The saved sign-in only (its keychain entry and its file). A sign-in waiting in a browser or on a code stays. Only
   * the entry this file names as its own goes: one an older CLI saved under the address alone may be another config
   * folder's sign-in, and it stays. On a logout (`logout`) of a sign-in moved from that entry (migrated_from_legacy),
   * the entry goes too while it holds this sign-in (holdsOurs), so a sign-out never leaves its tokens on this machine.
   * So does the entry folderEntry names: it is this folder's own, also when the record no longer reads. The record goes
   * first: one another program holds, or a folder in its place, ends the call with nothing deleted, so a record never
   * stays behind naming an entry that is gone.
   */
  async clearCredentials(env: Env = process.env, vault: Vault | null = osVault(env), logout = false): Promise<void> {
    const path = credentialsPath(env);
    const s = readPrivate<Saved>(path);
    const at = s?.keychain ? entryOf(s) : null;
    // The entry folderEntry names is this record's own only while the record is there and does not read: with none
    // here, it may name a sign-in moved to another folder since, and it stays.
    const damaged = (s === null || typeof s.api !== "string") && existsSync(path);
    const note = await noted(env, vault);
    removeRecord(path);
    if (note !== null && vault) {
      try {
        if (damaged && note.name !== at?.name) await vault.delete(note.name);
        await vault.delete(folderEntry(env));
      } catch {
        // nothing saved there: a later sign-in writes it again
      }
    }
    if (at?.own && vault) {
      if (logout && s?.migrated_from_legacy === true) {
        try {
          if (holdsOurs(await entryAt(vault, s.api), path, await entryAt(vault, at.name))) await vault.delete(s.api);
        } catch {
          // nothing saved there
        }
      }
      try {
        await vault.delete(at.name);
      } catch {
        // nothing saved there
      }
    }
  },
  /**
   * The sign-in a record that no longer reads left in the keychain: the tokens of the entry folderEntry names, with that
   * address and workspace, so a sign-out or a new sign-in here ends it on RightNow instead of leaving it live with
   * nothing that names it. Null for any other state: a record that reads, none named, no keychain.
   */
  async orphan(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<Credentials | null> {
    if (!vault || !existsSync(credentialsPath(env))) return null;
    const s = readPrivate<Saved>(credentialsPath(env));
    if (s !== null && typeof s === "object" && typeof s.api === "string") return null;
    const note = await noted(env, vault);
    if (note === null) return null;
    const e = await entryAt(vault, note.name);
    if (e === null || typeof e.access_token !== "string" || typeof e.refresh_token !== "string") return null;
    const ws = typeof e.workspace_id === "string" ? e.workspace_id : "";
    return { api: note.api, access_token: e.access_token, refresh_token: e.refresh_token, expires_utc: "1970-01-01T00:00:00Z", workspace: { id: ws, name: "" } };
  },
  /** The keychain entry name the saved record names as its own, or null (a file sign-in, a record an older CLI saved, none). */
  entryName(env: Env = process.env): string | null {
    const s = readPrivate<Saved>(credentialsPath(env));
    const at = s?.keychain ? entryOf(s) : null;
    return at?.own ? at.name : null;
  },
  /**
   * A sign-in an older CLI saved in the keychain (2.6.10 and before): its file names no entry of its own, and its tokens
   * sit in the entry named by the address alone, which any config folder of this OS user may have written last. Read
   * only to be proved (session.ts settleLegacy), never as a sign-in: null for any other record (O4).
   */
  async readLegacy(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<Credentials | null> {
    if (activeProfile()) return null;
    const s = readPrivate<Saved>(credentialsPath(env));
    if (!s || typeof s.api !== "string" || s.keychain !== true || s.keychain_id !== undefined || !vault) return null;
    if (typeof s.workspace?.id !== "string" || typeof s.expires_utc !== "string") return null;
    let tokens: Entry;
    try {
      tokens = JSON.parse((await vault.get(s.api)) ?? "null") ?? {};
    } catch {
      return null;
    }
    if (typeof tokens.access_token !== "string" || typeof tokens.refresh_token !== "string") return null;
    return { api: s.api, access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_utc: s.expires_utc, workspace: s.workspace };
  },
  /**
   * An older CLI's keychain sign-in (`read`, from readLegacy), once RightNow named the workspace of its tokens. `mine`:
   * they are this folder's (the workspace its file names): the pair is saved as this folder's own entry, marked as
   * moved, and the entry named by the address alone stays, with `mine` in it (store.write with `from`): an older CLI
   * still running reads only that entry, and a pair deleted or left spent there would end its session. Null: they are
   * another folder's sign-in, so only this folder's record goes and that entry stays, with `back` (the pair a refresh
   * rotated while proving it) put there for the folder it belongs to.
   *
   * A record or an entry that changed since `read` (another call settled it, an older CLI wrote it, a logout or a new
   * sign-in here) is left as it is: false, and the caller reads again (a rotated pair is then held nowhere, so the
   * caller revokes it). One change is not: a record gone while the entry still holds `read`. Only another settle of
   * this same sign-in does that (a logout here, by this CLI or an older one, takes the entry too, and a new sign-in
   * writes a record), so the pair proved here is saved as a new record, never revoked.
   */
  async settleLegacy(read: Credentials, mine: Credentials | null, back: Credentials | null, env: Env = process.env, vault: Vault | null = osVault(env)): Promise<boolean> {
    if (activeProfile() || !vault) return false;
    const s = readPrivate<Saved>(credentialsPath(env));
    const held = await entryAt(vault, read.api);
    // The entry still holds the pair that was proved: nothing wrote it meanwhile.
    const same = held !== null && held.refresh_token === read.refresh_token;
    const asRead = s !== null && s.api === read.api && s.keychain === true && s.keychain_id === undefined && s.workspace?.id === read.workspace.id;
    if (!asRead && !(s === null && same)) return false;
    if (mine !== null) {
      // A pair proved as it was read (not rotated here) may be spent once something else wrote the entry: read again.
      if (!same && mine.refresh_token === read.refresh_token) return false;
      await store.write(mine, env, vault, undefined, read);
      return true;
    }
    if (!same) return false;
    // An entry that names a workspace is a moved sign-in this CLI keeps in step there (sharedBody): the pair put back
    // names its workspace too, so the folder that moved it reads it (load) and never sends the spent one. An entry an
    // older CLI wrote names none, and the pair put back names none either.
    if (back !== null) {
      await vault.set(read.api, typeof held?.workspace_id === "string" ? sharedBody(back) : JSON.stringify({ access_token: back.access_token, refresh_token: back.refresh_token }));
    }
    if (s !== null) rmSync(credentialsPath(env), { force: true });
    return true;
  },
  /**
   * The workspace the entry named by the address alone names beside the pair `read` holds (from readLegacy), or null:
   * it names none (an older CLI wrote it), or it holds another pair now. Only this CLI writes a workspace there, from a
   * pair RightNow named it for (a moved sign-in kept in step, sharedBody).
   */
  async entryWorkspace(read: Credentials, env: Env = process.env, vault: Vault | null = osVault(env)): Promise<string | null> {
    if (activeProfile() || !vault) return null;
    const held = await entryAt(vault, read.api);
    return held !== null && held.refresh_token === read.refresh_token && typeof held.workspace_id === "string" ? held.workspace_id : null;
  },
  /**
   * A moved sign-in's (migrated_from_legacy) entry named by the address alone, when it holds another pair than this
   * folder's own entry and names no workspace: an older CLI wrote it there since. That pair may be this sign-in, rotated
   * by an older CLI that read it there (this folder's own refresh token is then spent), or another folder's sign-in.
   * Returned with this record's workspace and end, beside the refresh token this folder's own entry holds, only to be
   * proved (session.ts proveUnnamed), never as a sign-in. Null for anything else.
   */
  async readUnnamed(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<{ pair: Credentials; own: string; ownAccess: string | null } | null> {
    if (!vault) return null;
    const s = readPrivate<Saved>(credentialsPath(env));
    if (!s || s.keychain !== true || s.migrated_from_legacy !== true || typeof s.api !== "string" || typeof s.workspace?.id !== "string" || typeof s.expires_utc !== "string") return null;
    const at = entryOf(s);
    if (at === null || !at.own) return null;
    const own = await entryAt(vault, at.name);
    if (own === null || own.workspace_id !== s.workspace.id || typeof own.refresh_token !== "string") return null;
    const held = await entryAt(vault, s.api);
    if (held === null || typeof held.workspace_id === "string" || typeof held.access_token !== "string" || typeof held.refresh_token !== "string") return null;
    if (held.refresh_token === own.refresh_token) return null;
    return {
      pair: { api: s.api, access_token: held.access_token, refresh_token: held.refresh_token, expires_utc: s.expires_utc, workspace: s.workspace },
      own: own.refresh_token,
      // This folder's own access token: whether RightNow still takes it says whether its own refresh token is current.
      ownAccess: typeof own.access_token === "string" ? own.access_token : null,
    };
  },
  /**
   * The pair this folder's own entry holds, for a moved sign-in (migrated_from_legacy) only: such a sign-in may read,
   * and so refresh, the newer pair the entry named by the address alone holds (load), and the save of that refresh
   * writes over this one. Null for any other record.
   */
  async ownEntryPair(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<{ access_token: string; refresh_token: string } | null> {
    if (!vault) return null;
    const s = readPrivate<Saved>(credentialsPath(env));
    if (!s || s.keychain !== true || s.migrated_from_legacy !== true || typeof s.workspace?.id !== "string") return null;
    const at = entryOf(s);
    if (at === null || !at.own) return null;
    const own = await entryAt(vault, at.name);
    if (own === null || own.workspace_id !== s.workspace.id || typeof own.access_token !== "string" || typeof own.refresh_token !== "string") return null;
    return { access_token: own.access_token, refresh_token: own.refresh_token };
  },
  /**
   * Take the pair readUnnamed returned as this folder's own, once RightNow named this record's workspace for it: only
   * while the record, its own entry (`own`) and the entry named by the address alone are still as they were read. That
   * entry then names the workspace beside the pair (store.write with `from`), as it does for any moved sign-in. False
   * when anything changed: the caller reads again.
   */
  async adoptUnnamed(pair: Credentials, own: string, env: Env = process.env, vault: Vault | null = osVault(env)): Promise<boolean> {
    const now = await store.readUnnamed(env, vault);
    if (now === null || now.own !== own || now.pair.api !== pair.api || now.pair.workspace.id !== pair.workspace.id || now.pair.refresh_token !== pair.refresh_token) return false;
    await store.write(now.pair, env, vault, undefined, now.pair);
    return true;
  },
  /**
   * Sign out here (logout) of an older CLI's keychain sign-in that could not be proved this folder's (`read`, from
   * readLegacy): its record and any sign-in still waiting go, as clear() does, and so does the entry named by the
   * address alone while it holds the pair `read` names, so a sign-out never leaves those tokens on this machine. A pair
   * written there since is not the one read, and stays.
   */
  async clearLegacy(read: Credentials, env: Env = process.env, vault: Vault | null = osVault(env)): Promise<void> {
    if (activeProfile()) return;
    if (vault) {
      try {
        const held = await entryAt(vault, read.api);
        if (held !== null && held.refresh_token === read.refresh_token) await vault.delete(read.api);
      } catch {
        // nothing saved there, or nothing this machine can read
      }
    }
    await store.clear(env, vault, true);
  },
  /**
   * Hold the config folder's settle lock while an older CLI's keychain sign-in is proved and moved, or signed out
   * (session.ts settleLegacy, signOut), so two commands never move the same sign-in at once: the second one waits, and
   * then reads what the first one saved. Returns the release. While held, the lock's time is renewed every LOCK_BEAT_MS.
   * A lock whose process is gone is taken over; one whose process runs is taken over only once its time has not been
   * renewed for SETTLE_LOCK_STALE_MS, never for how long it has been held. One still held after SETTLE_LOCK_WAIT_MS,
   * or a folder that takes no lock, lets the caller go on without it: every step of a settle still reads the record and
   * the entry again before it writes. A stale lock this user cannot remove is waited on like a held one, never tried
   * again at once: a strict hold ends as local_write once the wait is over, or at once where no wait changes it.
   *
   * `strict`: the same lock, for a step that must never run beside another (a refresh spends a refresh token; a sign-in
   * saves only while its own pending record names it; a pending record is written or rewritten). One still held after
   * STRICT_LOCK_WAIT_MS ends the call (lockBusy), never the sign-in. A folder that is not there holds no sign-in to keep
   * apart, so there is nothing to hold; any other refusal is waited out the same way (Windows refuses a lock file
   * another call is removing). `giveUp`: asked before each wait, and true ends the wait at once (lockBusy), as the CLI's
   * end does for a refresh not sent yet.
   */
  async lockSettle(env: Env = process.env, o: { strict?: boolean; giveUp?: () => boolean; dir?: string } = {}): Promise<() => void> {
    const path = join(o.dir ?? configDir(env), SETTLE_LOCK);
    const mine = randomBytes(8).toString("hex");
    const until = Date.now() + (o.strict ? STRICT_LOCK_WAIT_MS : SETTLE_LOCK_WAIT_MS);
    const late = (): boolean => Date.now() >= until || o.giveUp?.() === true;
    let madeDir = false;
    /** The last refusal to remove a lock judged stale: the end of a strict wait names it. */
    let unremoved: unknown = null;
    /** Since when Windows has refused a new lock file while none was there (EPERM), or null. */
    let refusedSince: number | null = null;
    // Written with the lock: a waiter tells this process from a new one Windows gave the same pid (aliveAs).
    const start = startOf(process.pid);
    for (;;) {
      try {
        const fd = openSync(path, "wx", 0o600);
        try {
          writeFileSync(fd, JSON.stringify({ pid: process.pid, id: mine, ...(start !== null ? { start } : {}) }));
        } finally {
          closeSync(fd);
        }
        let held = true;
        // The lock's time, renewed while it is held: a waiter takes a live holder's lock only once this stops.
        const beat = setInterval(() => {
          try {
            if (readLock(path)?.id !== mine) return;
            const now = new Date();
            utimesSync(path, now, now);
          } catch {
            // the next beat tries again
          }
        }, lockBeatMs);
        beat.unref?.();
        return () => {
          if (!held) return;
          held = false;
          clearInterval(beat);
          // Only this call's own lock goes: one taken over as stale since is another call's now.
          if (readLock(path)?.id === mine) rmSync(path, { force: true });
        };
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === "EEXIST" && notPlainFile(path)) {
          // A folder (or a link) named settle.lock: no wait and no removal changes it, and it is not this CLI's to delete.
          if (!o.strict) return () => {};
          throw notAFile(path);
        }
        if (code !== "EEXIST") {
          if (!o.strict) return () => {};
          // A strict hold never goes on without the lock: a lock file this user cannot make (another user's settle.lock,
          // a full disk) can leave the records themselves writable, and two refreshes would then race. A folder not made
          // yet (a first sign-in) is made as a save makes it, once; any refusal no wait changes ends the call as
          // local_write at once. Only a passing refusal (Windows' EPERM or EBUSY while a file is deleted) is tried again.
          if (code === "ENOENT" && !madeDir) {
            madeDir = true;
            try {
              ensureDir(dirname(path), named(env));
            } catch (made) {
              throw lockRefused(made);
            }
            continue;
          }
          if (NO_LOCK_HERE.has(code ?? "")) throw lockRefused(e);
          // Windows' EPERM while no lock file is there: a removal still under way passes in a moment, a folder that
          // refuses new files does not. Past a short wait it is the folder, said as such, never another command.
          if (code === "EPERM" && !existsSync(path)) {
            refusedSince ??= Date.now();
            if (Date.now() - refusedSince >= NO_FILE_REFUSAL_MS) throw lockRefused(e);
          } else {
            refusedSince = null;
          }
          if (late()) throw refusedSince !== null ? lockRefused(e) : lockBusy();
          await new Promise((done) => setTimeout(done, 100));
          continue;
        }
      }
      refusedSince = null;
      let stale: unknown = undefined;
      try {
        // How long since its holder last renewed it (its time is renewed while held, so this is never how long it is held).
        const quiet = Date.now() - statSync(path).mtimeMs;
        const at = readLock(path);
        // A lock with no pid yet is being written: stale only once it has stayed so for a few seconds. One whose pid
        // now names a process that started at another time is a holder gone, its pid given to a new process.
        if (quiet > SETTLE_LOCK_STALE_MS || (typeof at?.pid === "number" ? !aliveAs(at.pid, at.start) : quiet > 5_000)) stale = at?.id ?? null;
      } catch {
        // gone meanwhile: the next try takes it
      }
      // A lock held by a live holder: the wait below is for that holder, not for a lock this user could not remove.
      if (stale === undefined) unremoved = null;
      if (stale !== undefined) {
        try {
          // Only the lock judged stale goes, never one another call took over a moment ago.
          if ((readLock(path)?.id ?? null) === stale) rmSync(path, { force: true });
          continue;
        } catch (e) {
          // Not removed. A refusal no wait changes ends a strict hold at once; anything else (Windows refuses a file
          // another call is removing) is waited on like a held lock, never tried again at once.
          unremoved = e;
          const code = (e as NodeJS.ErrnoException).code ?? "";
          if (NO_REMOVE_HERE.has(code)) {
            if (o.strict) throw lockRefused(e);
            return () => {};
          }
        }
      }
      if (late()) {
        if (o.strict) throw unremoved !== null ? lockRefused(unremoved) : lockBusy();
        return () => {};
      }
      await new Promise((done) => setTimeout(done, 100));
    }
  },
  /**
   * Whether another rightnow process may still be renewing the sign-in saved here. Asked right BEFORE its pair is read.
   * Every rightnow since 2.6.12 holds this folder's settle lock from before it spends the refresh token until the new
   * pair is saved. So where no lock stands no renewal is under way, and the pair read after this look is the last one.
   * Always true where the lock does not tell: a sign-in without a name was saved by an older rightnow, which holds no
   * lock, and one moved from an older one's keychain entry (migrated_from_legacy) is renewed from other folders too. Only
   * a lock file that is surely not there counts as none. Nothing is written, and nothing is locked.
   */
  renewalMayRun(env: Env = process.env): boolean {
    try {
      if (store.signInName(env) === null || readPrivate<Saved>(credentialsPath(env))?.migrated_from_legacy === true) return true;
      lstatSync(join(configDir(env), SETTLE_LOCK));
      return true;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code !== "ENOENT";
    }
  },
  readPending(env: Env = process.env): Pending | null {
    return nothingHere(env) ? null : readPrivate<Pending>(pendingPath(env));
  },
  /**
   * Mark a poll of the code `handle` as in flight here, before it is sent: another terminal the server answers second
   * for that code then knows this one may still save its sign-in (pollsElsewhere). Returns what removes the mark, called
   * once the poll's save ends. Only in the sign-in's folder as it stands (its pending record is there): a folder that
   * is not there, or takes no file, gets no mark, and nothing fails for it.
   */
  markPoll(handle: string, env: Env = process.env): () => void {
    let path: string;
    try {
      path = join(dirname(pendingPath(env)), `poll-${handleHash(handle).slice(0, 16)}.${process.pid}.${randomBytes(4).toString("hex")}.mark`);
      closeSync(openSync(path, "wx", 0o600));
    } catch {
      return () => {};
    }
    return () => {
      try {
        rmSync(path, { force: true });
      } catch {
        // the next sweep takes it once this process is gone
      }
    };
  },
  /**
   * Whether a poll of the code `handle` was sent here by a process that ended before its save did (a hard kill): its
   * mark stayed behind, until the next save's sweep. RightNow may have redeemed the code with that poll's answer.
   */
  pollDied(handle: string, env: Env = process.env): boolean {
    const head = handleHash(handle).slice(0, 16);
    let names: string[];
    try {
      names = readdirSync(dirname(pendingPath(env)));
    } catch {
      return false;
    }
    return names.some((name) => {
      const m = POLL_MARK.exec(name);
      return m !== null && m[1] === head && !pidAlive(Number(m[2]));
    });
  },
  /**
   * Whether a poll of the code `handle` is in flight on this machine: a mark of it whose process still runs. A poll that
   * already ended removed its mark after its save, so none left means no sign-in for this code is still to come here.
   */
  pollsElsewhere(handle: string, env: Env = process.env): boolean {
    const head = handleHash(handle).slice(0, 16);
    let names: string[];
    try {
      names = readdirSync(dirname(pendingPath(env)));
    } catch {
      // No folder to read: no poll of this code holds a mark here.
      return false;
    }
    return names.some((name) => {
      const m = POLL_MARK.exec(name);
      return m !== null && m[1] === head && pidAlive(Number(m[2]));
    });
  },
  writePending(p: Pending, env: Env = process.env): void {
    writePrivate(pendingPath(env), p, env);
  },
  clearPending(env: Env = process.env): void {
    removeRecord(pendingPath(env));
  },
  /** One immutable record per Start attempt, with the same private writes as the old list. */
  pageFiles(env: Env) {
    const old = pagesPath(env), dir = dirname(old);
    const path = (attempt?: string) => {
      if (attempt === undefined) return old;
      const name = `start-page-${attempt}.json`;
      if (!PAGE.test(name)) throw new Error("Invalid Start attempt.");
      return join(dir, name);
    };
    return {
      attempts: () => pageNames(dir).map(name => PAGE.exec(name)![1]!),
      read(attempt?: string): unknown {
        const file = path(attempt), st = lstatSync(file, { throwIfNoEntry: false });
        return st?.isFile() && st.nlink === 1 && st.size <= RECORD_MAX_BYTES ? readPrivate<unknown>(file) : null;
      },
      save(page: { attempt: string }) {
        return savePrivate(path(page.attempt), JSON.stringify(page), named(env), true);
      },
      drop(attempt?: string) {
        const file = path(attempt);
        if (recordIn(dir, basename(file), true) === "ours") rmSync(file);
      },
    };
  },
  readApproved(env: Env): unknown {
    const path = approvedPath(env);
    if (!existsSync(path) || !ownerOnlyProfilePath(dirname(path), true) || !ownerOnlyProfilePath(path, false) || statSync(path).size > 16_384) return null;
    return readPrivate<unknown>(path);
  },
  writeApproved: (files: readonly object[], env: Env): void => writePrivate(approvedPath(env), files, env),
  readStart: (env: Env = process.env): unknown => nothingHere(env) ? null : readPrivate<unknown>(startPath(env)),
  writeStart(page: object | null, env: Env = process.env): void {
    if (page !== null) writePrivate(startPath(env), page, env);
    else if (existsSync(startPath(env))) removeRecord(startPath(env));
  },
  /**
   * Make the sign-in's folder ready for a save that follows an answer from RightNow (a refresh, a code redeemed), before
   * that request is sent: the folder made and checked private (ensureDir, which on Windows runs programs that take up to
   * a second or more), and the record checked replaceable (a read-only record, or a folder in its place, refuses the
   * save, so the request is never sent). After the answer only the write, its sync and the rename remain, so a CLI
   * killed in that moment rarely leaves the spent token saved. A folder made ready less than PREPARED_MS ago is not
   * made ready again (a device code is polled every few seconds), and a save in it skips the check. endPrepared ends
   * that at once.
   */
  prepareSave(env: Env = process.env): void {
    const path = credentialsPath(env);
    const dir = dirname(path);
    if (prepared === null || prepared.dir !== dir || Date.now() >= prepared.until) {
      prepared = null;
      ensureDir(dir, named(env));
      prepared = { dir, until: Date.now() + PREPARED_MS };
    }
    if (notPlainFile(path)) throw notAFile(path);
    if (readOnlyHere(path)) throw readOnlyRecord(path);
  },
  /** The folder prepareSave made ready is checked again at the next save. */
  endPrepared(): void {
    prepared = null;
  },
  /**
   * Write a pending record under the settle lock, held strictly: it never lands between a sign-in's look at its own
   * record and the save and clear after it (session.ts saveIfOurs), nor beside a `login --new`'s clear or a sign-out.
   * `ours`, for a rewrite of a record already there (a code's longer interval after slow_down, the why it is kept with):
   * the record is written only while `ours` still holds once the lock is in, so a rewrite never brings back a record a
   * newer sign-in replaced or a sign-out cleared. A new record takes none: it replaces whatever is there. True once
   * written. A lock that does not come in time throws (lockBusy), and nothing is written.
   */
  async putPending(p: Pending, env: Env = process.env, ours?: () => boolean): Promise<boolean> {
    const unlock = await store.lockSettle(env, { strict: true });
    try {
      if (ours !== undefined && !ours()) return false;
      store.writePending(p, env);
      return true;
    } finally {
      unlock();
    }
  },
  /** Clear the pending record only while `ours` still holds, under the same lock as putPending. True once cleared. */
  async dropPending(ours: () => boolean, env: Env = process.env): Promise<boolean> {
    const unlock = await store.lockSettle(env, { strict: true });
    try {
      if (!ours()) return false;
      store.clearPending(env);
      return true;
    } finally {
      unlock();
    }
  },
};
