import { createHash } from "node:crypto";
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readdirSync, readSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { baseDir, otherParentWriters, ownerOnlyFolder, ownerOnlyProfilePath, withProfilePathChecks } from "../auth/store.ts";
import { accountName } from "../auth/winsec.ts";
import { CliError, usage } from "../core/errors.ts";
import { checkedWorkspaceId, SLUG } from "../core/read-workspace.ts";
import { activeProfile, withProfile, type ProfileContext } from "./context.ts";

/** A local selection is never an authentication result. No host, token or kit
 * path is configurable here. Only this module reads the profile's local name. */
export interface Profile {
  name: string;
  workspace: string;
  workspace_id: string;
  environment: string | null;
}

type Env = Record<string, string | undefined>;
const SCHEMA = "rightnow-profile.v1";
const FILE = "profile.json";
const LABEL = /^[a-z][a-z0-9_-]{0,31}$/;
const directoryName = (name: string) => createHash("sha256").update(SCHEMA + "\0" + name).digest("hex");
const unavailable = () => new CliError("profile_unavailable", "The local profile could not be read safely.", "machine",
  "Check the profile folder and its permissions. Keep the original profile selected.");
/** An account's name as Windows gives it, in letters, digits and a few plain signs, cut at 64: text from this machine. */
const plainName = (name: string): string =>
  [...name.normalize("NFC").replace(/[^\p{L}\p{M}\p{N} ._$@-]/gu, "?")].slice(0, 64).join("").trim();

/**
 * Another account or group can write to the folder above, so it could put its own profiles in place of these. No path is
 * printed. `others`: who, as Windows' list names them. Their names stand in error.data.can_write (core/untrusted.ts) and in
 * the person's own terminal line, never in the message or the hint.
 */
export function parentShared(others: readonly string[] = []): CliError {
  const names = [...new Set(others.map((sid) => plainName(accountName(sid) ?? "")).filter(Boolean))].slice(0, 3);
  // The person who already chose another settings folder knows which one it is.
  const where = process.platform === "win32" && !process.env.RIGHTNOW_CONFIG_DIR ? "That folder is your AppData\\Local. " : "";
  const todo = "Make a new folder that only you can write to. Set RIGHTNOW_CONFIG_DIR to a folder inside it, then save the profile again. That folder keeps its own sign-in.";
  const e = new CliError("profile_unavailable", "Another account or group on this computer can write to the folder that holds RightNow's settings.", "machine",
    where + (names.length ? "error.data.can_write names who. " : "") + todo, names.length ? { data: { can_write: names } } : {});
  return names.length ? Object.assign(e, { person: `${where}Who else can write there: ${names.map((n) => `"${n}"`).join(", ")}. ${todo}` }) : e;
}
const missing = () => new CliError("profile_not_found", "No local profile has that name.", "not_found",
  "Check the spelling with rightnow profile list in your terminal.");
const exists = () => new CliError("profile_exists", "That profile already exists.", "refused",
  "Check it with rightnow profile show or save a separate profile under a new name.");

function checkName(name: string): void {
  if (!LABEL.test(name)) throw usage("Start a profile name with a lowercase letter. Use up to 32 lowercase letters, digits, underscores or dashes.");
}

function valid(p: Profile): boolean {
  return typeof p.name === "string" && LABEL.test(p.name) && typeof p.workspace === "string" && SLUG.test(p.workspace) &&
    !!checkedWorkspaceId(p.workspace_id) && (p.environment === null || (typeof p.environment === "string" && LABEL.test(p.environment)));
}

function encode(p: Profile): string {
  return JSON.stringify({ schema: SCHEMA, name: p.name, workspace: p.workspace, workspace_id: p.workspace_id, environment: p.environment }) + "\n";
}

function local<T>(work: () => T): T {
  try {
    // A nested invocation must resolve names from the original collection,
    // never create a collection inside the prior profile's sign-in folder.
    return withProfile(undefined, () => withProfilePathChecks(work));
  } catch (e) {
    if (e instanceof CliError && ["profile_unavailable", "profile_not_found", "profile_exists"].includes(e.code)) throw e;
    // Filesystem errors include paths. Never relay one to a user or agent.
    throw unavailable();
  }
}

function folder(path: string, kind: "parent" | "root" | "child" = "root"): boolean {
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (!st) return false;
  if (!st.isDirectory() || st.isSymbolicLink()) throw unavailable();
  if (process.platform === "win32" && kind === "parent") {
    const others = otherParentWriters(path);
    if (others === null || others.length > 0) throw parentShared(others ?? []);
    return true;
  }
  if (process.platform === "win32" ? !ownerOnlyProfilePath(path, true, kind === "root")
    : st.uid !== process.getuid!() || (st.mode & (kind === "parent" ? 0o022 : 0o077)) !== 0) {
    throw kind === "parent" ? parentShared() : unavailable();
  }
  return true;
}

export function privateCollection(env: Env, create: boolean, kind: "profiles" | "resumes", existingOnly = false): string | undefined {
  // By the folder's name, never by the place its records are in now: that one changes once another program's file lies there.
  const config = baseDir(env);
  if (!isAbsolute(config) || (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(config))) throw unavailable();
  // Keep the sign-in folder free of unrelated files. Distinct config folders,
  // even siblings, get independent profiles. No name is part of a path.
  const normalized = resolve(config);
  const parent = dirname(normalized);
  if (normalized === parent) throw unavailable();
  // A selected profile already owns a protected directory. Keep the run
  // index beside its auth directory, never inside the sign-in store.
  if (kind === "resumes" && activeProfile()) {
    if (!folder(parent) || !folder(normalized, "child")) throw unavailable();
    return parent;
  }
  if (!create && !lstatSync(parent, { throwIfNoEntry: false })) return undefined;
  if (create && !folder(parent, "parent")) {
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    if (!folder(parent, "parent")) throw parentShared();
  }
  // Expand Windows short names before choosing the collection. Its sign-in
  // folder may not exist yet. A link there goes by its own name, as elsewhere: what it leads to can change.
  let namespace = normalized;
  if (process.platform === "win32") {
    const info = lstatSync(normalized, { throwIfNoEntry: false });
    namespace = (info && !info.isSymbolicLink() ? realpathSync.native(normalized) : join(realpathSync.native(parent), basename(normalized))).toLowerCase();
  }
  const path = join(parent, "rightnow-" + kind + "-" + directoryName(namespace).slice(0, 32));
  if (!create && (kind === "resumes" || existingOnly) && !lstatSync(path, { throwIfNoEntry: false })) return undefined;
  if (!create && !folder(parent, "parent")) return undefined;
  if (!folder(path)) {
    if (!create) return undefined;
    // Only the new profile folder belongs to us. Never change the permissions
    // of the existing config folder or a folder supplied by someone else.
    const made = mkdirSync(path, { recursive: true, mode: 0o700 });
    if (made && !ownerOnlyFolder(path)) throw unavailable();
    if (!folder(path)) throw unavailable();
  }
  return path;
}

const root = (env: Env, create: boolean) => privateCollection(env, create, "profiles");

function paths(dir: string) {
  return { configDir: join(dir, "auth"), cacheDir: join(dir, "cache"), kitDir: join(dir, "kits") };
}

function read(base: string, key: string): Profile {
  const dir = join(base, key);
  if (!folder(dir)) throw missing();
  for (const path of Object.values(paths(dir))) if (!folder(path, "child")) throw unavailable();
  const file = join(dir, FILE);
  const info = lstatSync(file);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > 1024 ||
      (process.platform === "win32" ? !ownerOnlyProfilePath(file, false)
        : info.uid !== process.getuid!() || (info.mode & 0o077) !== 0)) throw unavailable();
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino || opened.size !== info.size) throw unavailable();
    const buffer = Buffer.alloc(info.size + 1);
    if (readSync(fd, buffer, 0, buffer.length, 0) !== info.size) throw unavailable();
    const body = buffer.toString("utf8", 0, info.size);
    const p = JSON.parse(body);
    // Reject extra and repeated fields, including any caller-supplied paths.
    if (!p || !valid(p) || encode(p) !== body || directoryName(p.name) !== key) throw unavailable();
    return { name: p.name, workspace: p.workspace, workspace_id: p.workspace_id, environment: p.environment };
  } finally {
    closeSync(fd);
  }
}

/** Publish a complete private folder once. Never replace an existing sign-in,
 * even if another terminal wins the same name during a concurrent save. */
export function saveProfile(profile: Profile, env: Env = process.env): void {
  checkName(profile.name);
  if (!valid(profile)) throw usage("Check the workspace slug, API workspace ID and optional environment label.");
  local(() => {
    const base = root(env, true)!;
    const target = join(base, directoryName(profile.name));
    if (folder(target)) throw exists();
    const stage = mkdtempSync(join(base, ".new-"));
    const file = join(stage, FILE);
    const children = Object.values(paths(stage));
    try {
      if (!ownerOnlyFolder(stage) || !folder(stage)) throw unavailable();
      for (const child of children) mkdirSync(child, { mode: 0o700 });
      const fd = openSync(file, "wx", 0o600);
      try {
        writeFileSync(fd, encode(profile));
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      try {
        renameSync(stage, target);
      } catch (e) {
        if (folder(target)) throw exists();
        throw e;
      }
    } catch (e) {
      // Remove only the entries this invocation staged. Never walk a tree.
      try { unlinkSync(file); } catch {}
      for (const child of children) { try { rmdirSync(child); } catch {} }
      try { rmdirSync(stage); } catch {}
      throw e;
    }
  });
}

/** `skip`: one that does not read is left out, so `rightnow uninstall` still ends the sign-in of each other one. */
export function listProfiles(env: Env = process.env, skip = false, existingOnly = false): Profile[] {
  return local(() => {
    const base = privateCollection(env, false, "profiles", existingOnly);
    if (!base) return [];
    return readdirSync(base).filter(s => /^[0-9a-f]{64}$/.test(s)).flatMap(key => { try { return [read(base, key)]; } catch (e) { if (skip) return []; throw e; } })
      .sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1);
  });
}

export function loadProfile(name: string, env: Env = process.env): { profile: Profile; context: ProfileContext } {
  checkName(name);
  return local(() => {
    const base = root(env, false);
    if (!base) throw missing();
    const key = directoryName(name);
    const profile = read(base, key);
    if (profile.name !== name) throw unavailable();
    const context = Object.freeze({ ...paths(join(base, key)), storeNamespace: basename(base) + "/" + key,
      workspace: profile.workspace, workspaceId: profile.workspace_id,
      tokenOverride: !!env.RIGHTNOW_TOKEN });
    return { profile, context };
  });
}
