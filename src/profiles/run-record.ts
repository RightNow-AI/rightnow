import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { apiBase } from "../api/client.ts";
import { ownerOnlyProfilePath, SAVE_HELD_MS, store, withProfilePathChecks } from "../auth/store.ts";
import type { Env, Session } from "../auth/session.ts";
import { RUN_PLACEHOLDER } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { whileHeld } from "../core/held.ts";
import { checkedRunSettings } from "../core/run-settings.ts";
import { checkedRunModelHash, checkedRunPageHash, checkedWorkspaceId, resolvedRevision, SLUG, type RunScope } from "../core/read-workspace.ts";
import { ID } from "../kit/manifest.ts";
import { activeProfile } from "./context.ts";
import { privateCollection } from "./store.ts";

const SCHEMA = "rightnow-run-reference.v1";
const MAX = 20;
const LIFE = 30 * 24 * 60 * 60 * 1000;
const digest = (...parts: string[]) => createHash("sha256").update(JSON.stringify([SCHEMA, ...parts])).digest("hex");

export const unavailable = (message = "This saved run is unavailable in the current profile.") =>
  new CliError("resume_unavailable", message, "refused", undefined, { retry: false });

export function checkResumeName(name: string): void {
  if (!/^[a-z0-9-]{1,32}$/.test(name)) throw usage("Use one to 32 lowercase letters, digits or dashes for the saved run.");
}

export type RunReference = { id: string; scope: RunScope };
type Entry = RunReference & { slot: string; saved: number };
type Partition = { file: string; key: string };

// Bind to the checked API base (including its path) and selected profile.
// Neither URLs, local names, file paths nor authentication material are stored.
function partition(base: string, env: Env, create: boolean): Partition | undefined {
  const root = privateCollection(env, create, "resumes");
  if (!root) return;
  // Windows can address the same collection by a short path or a different case.
  // The final name must be no longer than the checked staging name. Otherwise
  // Windows can accept a write and be unable to read its owner after rename.
  // The full partition still has to match the contents on every read.
  const normalized = process.platform === "win32" ? realpathSync.native(root).toLowerCase() : root;
  const key = digest("partition", base, activeProfile()?.storeNamespace ?? "", normalized);
  return { file: join(root, "run-" + key.slice(0, 32)), key };
}

function canonical(e: Entry): Entry {
  const s = e?.scope;
  if (!s || !checkedRunPageHash(e.slot) || !Number.isSafeInteger(e.saved) || e.saved < 0 ||
      typeof e.id !== "string" || !ID.test(e.id) || e.id === RUN_PLACEHOLDER ||
      !checkedWorkspaceId(s["workspace-id"]) || typeof s.workspace !== "string" || !SLUG.test(s.workspace) ||
      !checkedRunSettings(s["run-settings"]) ||
      (s["run-page-sha256"] !== undefined && !checkedRunPageHash(s["run-page-sha256"])) ||
      (s.revision !== undefined && !resolvedRevision(s.revision)) ||
      (s["run-model-sha256"] !== undefined && (!s.revision || !checkedRunModelHash(s["run-model-sha256"])))) {
    throw unavailable();
  }
  return { slot: e.slot, saved: e.saved, id: e.id, scope: {
    workspace: s.workspace, "workspace-id": s["workspace-id"],
    "run-page-sha256": s["run-page-sha256"], revision: s.revision,
    "run-model-sha256": s["run-model-sha256"], "run-settings": s["run-settings"],
  } };
}

const encode = (key: string, entries: Entry[]) => JSON.stringify({ schema: SCHEMA, key, entries }) + "\n";

function read({ file, key }: Partition, now: number): Entry[] {
  const st = lstatSync(file, { throwIfNoEntry: false });
  if (!st) return [];
  if (!st.isFile() || st.nlink !== 1 || st.size > 32 * 1024 || !ownerOnlyProfilePath(file, false)) throw unavailable();
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== st.dev || opened.ino !== st.ino || opened.size !== st.size || opened.nlink !== 1) throw unavailable();
    const buf = Buffer.alloc(st.size + 1);
    if (readSync(fd, buf, 0, buf.length, 0) !== st.size) throw unavailable();
    const raw = buf.toString("utf8", 0, st.size);
    const v = JSON.parse(raw);
    if (!Array.isArray(v?.entries) || v.entries.length > MAX) throw unavailable();
    const entries: Entry[] = v.entries.map(canonical);
    // Repeated names, extra fields and an index copied across partitions are not references.
    if (new Set(entries.map(e => e.slot)).size !== entries.length || encode(key, entries) !== raw ||
        entries.some(e => e.saved > now)) throw unavailable();
    return entries.filter(e => now - e.saved < LIFE);
  } finally {
    closeSync(fd);
  }
}

function local<T>(use: () => T, failure?: string): T {
  try {
    return withProfilePathChecks(use);
  } catch (e) {
    if (e instanceof CliError && e.code === "resume_unavailable") throw e;
    throw unavailable(failure);
  }
}

export function loadRunReference(name: string, base: string, env: Env, now = Date.now()): RunReference {
  checkResumeName(name);
  return local(() => {
    const scope = partition(base, env, false);
    const found = scope && read(scope, now).find(e => e.slot === digest("name", name));
    if (!found) throw unavailable();
    return { id: found.id, scope: found.scope };
  });
}

// Serialize writes to the index with sign-out and sign-in replacement. A
// sign-out that won during a slow run read must not be undone by that read.
export async function saveRunReference(name: string, value: RunReference, session: Session, now = Date.now(), signal?: AbortSignal): Promise<void> {
  checkResumeName(name);
  const entry = canonical({ ...value, saved: now, slot: digest("name", name) });
  const { env, base } = session;
  const aborted = () => signal?.aborted === true;
  const cancelled = () => unavailable("Stopped reading. No run name was saved.");
  if (aborted()) throw cancelled();
  const unlock = await store.lockSettle(env, { strict: true, giveUp: aborted });
  try {
    if (aborted()) throw cancelled();
    if (!session.fixed) {
      const current = await store.read(env, session.vault);
      if (aborted()) throw cancelled();
      if (!current || current.api !== base || current.workspace.id !== entry.scope["workspace-id"] ||
          current.access_token !== session.creds.access_token) throw unavailable("The sign-in changed. No run was saved.");
    }
    local(() => {
      const group = partition(base, env, true)!;
      const items = read(group, now);
      if (items.some(e => e.slot === entry.slot)) throw unavailable("That name already holds a saved run. Choose another name.");
      if (items.length >= MAX) throw unavailable("This profile has 20 saved runs. Each expires after 30 days.");
      const stage = join(dirname(group.file), ".new-" + randomBytes(16).toString("hex"));
      const fd = openSync(stage, "wx", 0o600);
      try {
        try {
          writeFileSync(fd, encode(group.key, [...items, entry]));
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        if (!ownerOnlyProfilePath(stage, false)) {
          throw unavailable("Could not check the saved run folder. Use a short, private path and try the same read again.");
        }
        renameSync(stage, group.file);
      } catch (e) {
        try { unlinkSync(stage); } catch {}
        throw e;
      }
    }, "Could not save this run name. Check that your CLI folder is private and writable.");
  } finally {
    unlock();
  }
}

/** Only this API and profile. The caller holds the sign-in lock. Never follow a link. */
export function forgetRunReferences(base: string | undefined, env: Env): void {
  try {
    // Resolve a fallback only when there was no saved sign-in. An empty
    // logout must remain usable even when the API setting is invalid.
    const group = partition(base ?? apiBase(env), env, false);
    if (!group) return;
    // As with the sign-in, allow a short-lived Windows file hold to pass.
    // Check the file anew before each removal attempt.
    whileHeld(() => {
      const info = lstatSync(group.file, { throwIfNoEntry: false });
      if (!info) return;
      if (!info.isFile() || info.nlink !== 1 || !ownerOnlyProfilePath(group.file, false)) throw unavailable();
      unlinkSync(group.file);
    }, SAVE_HELD_MS);
  } catch (e) {
    if (base === undefined && e instanceof CliError && e.code === "config") return;
    throw unavailable("Saved run names could not be removed from this machine.");
  }
}
