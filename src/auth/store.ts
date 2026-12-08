import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CliError, localWriteReason } from "../core/errors.ts";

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
  workspace: { id: string; name: string };
}

export interface DevicePending {
  api: string;
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string | null;
  interval: number;
  expires_utc: string;
  /** The scope the code asks for (2.1.1); a code saved by an older CLI asks for the plain `optimizations`. */
  scope?: string;
  /**
   * Why this machine took the device flow: `--device` (device_flag), no browser here (no_browser), or the browser
   * flow could not start (fallback). On a machine with a browser no record, whatever its why (none: 2.2.x), holds the
   * browser back: the browser's own record replaces it, and it is shown again only when the browser cannot start.
   */
  why?: "device_flag" | "no_browser" | "fallback";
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
  /** A keeper's last word after the wait: what ended it. Cleared once the sign-in finishes or the record is stale. */
  outcome?: "access_denied" | "expired" | "failed";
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

export function osVault(env: Env): Vault | null {
  if (env.RIGHTNOW_KEYCHAIN === "off" || typeof Bun === "undefined" || !Bun.secrets) return null;
  return {
    get: (name) => Bun.secrets.get({ service: SERVICE, name }),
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

/** Whether RIGHTNOW_CONFIG_DIR names the sign-in's folder: then the CLI never picks or moves one itself. */
const named = (env: Env): boolean => Boolean(env.RIGHTNOW_CONFIG_DIR);

export function configDir(env: Env = process.env): string {
  const dir = env.RIGHTNOW_CONFIG_DIR;
  if (dir) {
    // Never relative: the folder the command runs in is often a git repo, where the sign-in could be committed.
    if (!fullPath(dir)) throw notSaved("RIGHTNOW_CONFIG_DIR is not a full path, so the CLI did not use it.");
    return dir;
  }
  // On Windows a folder only the CLI uses: the older default, %APPDATA%\rightnow, is also where the old RightNow editor
  // keeps its user data (Windows names ignore case), and the CLI never changes that folder's access list.
  if (process.platform === "win32") return join(profileFolder(env.LOCALAPPDATA, "Local"), "rightnow-cli");
  return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "rightnow");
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

/** A write this machine refused (a full disk, a folder this user cannot write) as local_write; any other error as it is. */
function refusedWrite(e: unknown): unknown {
  const reason = localWriteReason(e);
  if (reason === null) return e;
  // A full disk asks for space: a folder elsewhere would take the sign-in off this user's own profile.
  if (reason === "disk_full") return new CliError("local_write", "The disk is full, so the sign-in could not be saved.", "machine", "Free disk space, then run rightnow login again.", { data: { reason } });
  return notSaved("This user cannot write to the sign-in's folder, so it could not be saved.");
}

const system32 = (): string => join(process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows", "System32");

/** This user's SID, from whoami (null when it cannot be read: nothing is then saved). */
function currentUserSid(): string | null {
  const r = spawnSync(join(system32(), "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true, timeout: 15_000 });
  const m = r.status === 0 && typeof r.stdout === "string" ? /"(S-1-[0-9]+(?:-[0-9]+)+)"/.exec(r.stdout) : null;
  return m ? m[1]! : null;
}

/** One icacls call on the folder; true when it ended with exit 0. */
function icacls(args: string[]): boolean {
  const r = spawnSync(join(system32(), "icacls.exe"), [...args, "/q"], { stdio: "ignore", windowsHide: true, timeout: 15_000 });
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
  try {
    // The saved list goes to this user's own temp folder, never into the folder it describes before that is private.
    scratch = mkdtempSync(join(tmpdir(), "rightnow-dacl-"));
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

/**
 * Who owns the folder, as SDDL names it (a SID, or an alias such as BA), read by Windows PowerShell's Get-Acl (icacls
 * never shows an owner). The path goes in an environment variable, never into the command. Null when it cannot be read.
 */
function folderOwner(dir: string): string | null {
  const r = spawnSync(join(system32(), "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", "(Get-Acl -LiteralPath $env:RIGHTNOW_OWNER_OF).Sddl"], {
    encoding: "utf8",
    env: { ...process.env, RIGHTNOW_OWNER_OF: dir },
    windowsHide: true,
    timeout: 30_000,
  });
  const m = r.status === 0 && typeof r.stdout === "string" ? /^O:([A-Z]{2}|S-1-[0-9]+(?:-[0-9]+)+)/.exec(r.stdout.trim()) : null;
  return m ? m[1]! : null;
}

/** The owners besides this user a folder may already have: the administrators and the system, who can take any folder. */
const MACHINE_OWNERS = new Set(["BA", "S-1-5-32-544", "SY", "S-1-5-18"]);

/**
 * Make the folder this Windows user's alone: grant this user full control first (so no step after it can lock them
 * out), then remove the inherited entries, then any entry left for someone else, then make this user its owner. True
 * once a read back shows the DACL protected with only this user in it and the owner is set.
 */
function makePrivateWindows(dir: string, sid: string): boolean {
  const me = userNames(sid);
  const before = readDacl(dir);
  if (before === null || !ownerOnly(before, me)) {
    if (!icacls([dir, "/grant:r", `*${sid}:(OI)(CI)F`])) return false;
    if (!icacls([dir, "/inheritance:r"])) return false;
    const now = readDacl(dir);
    if (now === null) return false;
    if (!ownerOnly(now, me)) {
      const others = [...new Set(now.aces.filter((a) => !me.has(a.sid)).map((a) => `*${a.sid}`))];
      if (others.length > 0 && !icacls([dir, "/remove", ...others])) return false;
      // A deny entry for this user would lock them out of their own sign-in.
      if (now.aces.some((a) => me.has(a.sid) && a.type !== "A") && !icacls([dir, "/remove:d", `*${sid}`])) return false;
      const after = readDacl(dir);
      if (after === null || !ownerOnly(after, me)) return false;
    }
  }
  // The access list does not name the owner, and an owner can always change that list: this user takes the folder as
  // its own too, also when the list was private already. The full control above lets this user do so.
  return icacls([dir, "/setowner", `*${sid}`]);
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

/** The sign-in's two records, and a write's temporary file of one: `<record>.<pid>.tmp`. Nothing else is the CLI's. */
const RECORDS = new Set(["credentials.json", "pending-sign-in.json"]);
const TMP = /^(?:credentials|pending-sign-in)\.json\.([0-9]+)\.tmp$/;

/**
 * Remove the temporary files a write of the sign-in left when its process died half way (a kill, a crash, a power cut):
 * each `<record>.<pid>.tmp` whose process is gone. This process's own are leftovers too: its writes run start to end at
 * once. Any other file stays, whatever its name.
 */
function sweepStale(dir: string): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const m = TMP.exec(name);
    if (m === null) continue;
    const pid = Number(m[1]);
    if (pid !== process.pid && pidAlive(pid)) continue;
    try {
      rmSync(join(dir, name), { force: true });
    } catch {
      // the next sweep tries again
    }
  }
}

/**
 * Whether the folder holds nothing but the sign-in's own records (files, never a folder or a link): the only folder,
 * besides one the CLI just made, whose access list it may change. On Windows a new list spreads to all a folder holds.
 */
function onlyRecords(dir: string): boolean {
  try {
    return readdirSync(dir).every((name) => (RECORDS.has(name) || TMP.test(name)) && lstatSync(join(dir, name)).isFile());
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
  let made = false;
  try {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      made = true;
    }
    if (process.platform !== "win32") chmodSync(dir, 0o700);
  } catch (e) {
    throw refusedWrite(e);
  }
  if (process.platform === "win32") {
    if (!made && !onlyRecords(dir)) throw notSaved("The sign-in's folder holds other files, so the CLI left it as it is and did not save the sign-in.");
    const sid = currentUserSid();
    if (sid === null) throw notSaved("The sign-in's folder could not be made private to this user, so the sign-in was not saved.");
    if (named) {
      const owner = folderOwner(resolve(dir));
      if (owner === null) throw notSaved("The CLI could not read who owns the sign-in's folder, so the sign-in was not saved.");
      if (!userNames(sid).has(owner) && !MACHINE_OWNERS.has(owner)) throw notSaved("The sign-in's folder belongs to another user, so the sign-in was not saved.");
    }
    if (!makePrivateWindows(resolve(dir), sid)) throw notSaved("The sign-in's folder could not be made private to this user, so the sign-in was not saved.");
  } else if (typeof process.getuid === "function") {
    let owner: number;
    try {
      owner = statSync(dir).uid;
    } catch (e) {
      throw refusedWrite(e);
    }
    if (owner !== process.getuid()) throw notSaved("The sign-in's folder belongs to another user, so the sign-in was not saved.");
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
  ensureDir(dir, named);
  const tmp = `${path}.${process.pid}.tmp`;
  let fd: number | null = null;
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
    renameSync(tmp, path);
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
    throw refusedWrite(e);
  }
  if (process.platform !== "win32") syncDir(dir);
  return true;
}

/** A record no bigger than this is one: anything larger under a record's name is left where it is. */
const RECORD_MAX_BYTES = 64 * 1024;

/**
 * On Windows, the sign-in's two records an older version saved in its default folder, %APPDATA%\rightnow, move to the
 * folder the CLI uses now, once: only while the new folder holds neither record, and never when RIGHTNOW_CONFIG_DIR names
 * the folder. Each is saved in the new folder as any record is (private, a new file), then removed from the old folder;
 * when it cannot be removed there, the new copy goes again, so a record is never held in both. Only those two plain
 * files are read or removed there: anything else in that folder, and its access list, stay as they are. A keychain entry
 * is named by the API address, never by the folder, so a record that points to one finds it after the move. Any failure
 * leaves the old record in place, and the next read or save tries again.
 */
function moveOldRecords(env: Env): void {
  if (process.platform !== "win32" || named(env)) return;
  const dir = configDir(env);
  const old = join(profileFolder(env.APPDATA, "Roaming"), "rightnow");
  if ([...RECORDS].some((name) => existsSync(join(dir, name)))) return;
  for (const name of RECORDS) {
    const from = join(old, name);
    const to = join(dir, name);
    let body: Buffer;
    try {
      const st = lstatSync(from);
      if (!st.isFile() || st.size > RECORD_MAX_BYTES) continue;
      body = readFileSync(from);
    } catch {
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

function readPrivate<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  if (process.platform !== "win32" && (statSync(path).mode & 0o077) !== 0) chmodSync(path, 0o600); // close it before use
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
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
  access_token?: string;
  refresh_token?: string;
}

/** A device code or a request id as the saved sign-in names it: its SHA-256, never the value. */
const handleHash = (handle: string): string => createHash("sha256").update(handle).digest("hex");

/**
 * A record's path. Every read and save of a record asks for it first, so the records an older version left in its
 * Windows default folder have moved by then (moveOldRecords).
 */
function recordPath(env: Env, name: string): string {
  moveOldRecords(env);
  return join(configDir(env), name);
}

const credentialsPath = (env: Env) => recordPath(env, "credentials.json");
const pendingPath = (env: Env) => recordPath(env, "pending-sign-in.json");

/**
 * The saved sign-in with the file it was read from (one read of the file, so its members belong together) and, in the
 * keychain, the hash its entry names.
 */
async function load(env: Env, vault: Vault | null): Promise<{ saved: Saved; creds: Credentials; entry: Redeemed | null } | null> {
  const s = readPrivate<Saved>(credentialsPath(env));
  if (!s || typeof s.api !== "string") return null;
  let tokens: { access_token?: unknown; refresh_token?: unknown } & Redeemed = s;
  if (s.keychain) {
    if (!vault) return null;
    try {
      tokens = JSON.parse((await vault.get(s.api)) ?? "null") ?? {};
    } catch {
      return null;
    }
  }
  if (typeof tokens.access_token !== "string" || typeof tokens.refresh_token !== "string") return null;
  return {
    saved: s,
    creds: { api: s.api, access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_utc: s.expires_utc, workspace: s.workspace },
    entry: s.keychain ? { redeemed_sha256: tokens.redeemed_sha256 } : null,
  };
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

export const store = {
  credentialsPath,
  pendingPath,
  /** Where the tokens of the current sign-in live: "keychain", "file" or null. */
  where(env: Env = process.env): "keychain" | "file" | null {
    const s = readPrivate<Saved>(credentialsPath(env));
    return s ? (s.keychain ? "keychain" : "file") : null;
  },
  async read(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<Credentials | null> {
    return (await load(env, vault))?.creds ?? null;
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
    return r.saved.redeemed_sha256 === h && (r.entry === null || r.entry.redeemed_sha256 === h) ? r.creds : null;
  },
  /**
   * Save a sign-in. `handle` is what it was just redeemed with (a device code, or a browser page's request id): only
   * its hash is written, beside the rest. A save that fails leaves the saved sign-in as it was, or none: never the new
   * tokens under the file of the one before.
   */
  async write(c: Credentials, env: Env = process.env, vault: Vault | null = osVault(env), handle?: string): Promise<"keychain" | "file"> {
    const redeemed: Redeemed = handle !== undefined ? { redeemed_sha256: handleHash(handle) } : {};
    const meta = { api: c.api, expires_utc: c.expires_utc, workspace: c.workspace, ...redeemed };
    if (vault) {
      /** What the keychain held for this address before, put back if the file cannot follow (undefined: no keychain). */
      let prior: string | null | undefined;
      try {
        prior = await vault.get(c.api);
        await vault.set(c.api, JSON.stringify({ access_token: c.access_token, refresh_token: c.refresh_token, ...redeemed }));
      } catch {
        // no keychain here (a headless box): the private file below
        prior = undefined;
      }
      if (prior !== undefined) {
        try {
          // The record that points to the keychain: when it cannot be saved, the tokens never stay there with nothing
          // that names them, and never go to the file as well.
          writePrivate(credentialsPath(env), { ...meta, keychain: true }, env);
          return "keychain";
        } catch (e) {
          await putBack(vault, c.api, prior, env);
          throw e;
        }
      }
    }
    writePrivate(credentialsPath(env), { ...meta, keychain: false, access_token: c.access_token, refresh_token: c.refresh_token }, env);
    return "file";
  },
  /** Sign out here: the saved sign-in and any sign-in still waiting. */
  async clear(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<void> {
    await store.clearCredentials(env, vault);
    rmSync(pendingPath(env), { force: true });
    sweepStale(configDir(env));
  },
  /** The saved sign-in only (its keychain entry and its file). A sign-in waiting in a browser or on a code stays. */
  async clearCredentials(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<void> {
    const s = readPrivate<Saved>(credentialsPath(env));
    if (s?.keychain && vault && typeof s.api === "string") {
      try {
        await vault.delete(s.api);
      } catch {
        // nothing saved there
      }
    }
    rmSync(credentialsPath(env), { force: true });
  },
  readPending(env: Env = process.env): Pending | null {
    return readPrivate<Pending>(pendingPath(env));
  },
  writePending(p: Pending, env: Env = process.env): void {
    writePrivate(pendingPath(env), p, env);
  },
  clearPending(env: Env = process.env): void {
    rmSync(pendingPath(env), { force: true });
  },
};
