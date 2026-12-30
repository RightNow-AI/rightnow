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
import { checkedRunModelHash, checkedRunPageHash, checkedWorkspaceId, readWorkspaceId, resolvedRevision, SLUG, type RunScope } from "../core/read-workspace.ts";
import { ID } from "../kit/manifest.ts";
import { activeProfile } from "./context.ts";
import { privateCollection } from "./store.ts";

const SCHEMA = "rightnow-run-reference.v1";
const MAX = 20;
const LIFE = 30 * 24 * 60 * 60 * 1000;
const digest = (...parts: string[]) => createHash("sha256").update(JSON.stringify([SCHEMA, ...parts])).digest("hex");

export const unavailable = (message = "This name is unavailable here, so check the original profile and sign-in with rightnow whoami.") =>
  Object.assign(new CliError("resume_unavailable", message, "refused", undefined, { retry: false }), { title: message, person: "" });

export function checkResumeName(name: string): void {
  if (!/^[a-z0-9-]{1,32}$/.test(name)) throw usage("Use one to 32 lowercase letters, digits or dashes for the saved run.");
}

export type RunReference = { id: string; scope: RunScope };
type Entry = RunReference & { slot: string; saved: number };
type Partition = { file: string; key: string };

// Bind to the checked API base (including its path) and selected profile.
// Neither URLs, local names, file paths nor authentication material are stored.
function partition(base: string, env: Env, create: boolean, kind = "run"): Partition | undefined {
  const root = privateCollection(env, create, "resumes");
  if (!root) return;
  // Windows can address the same collection by a short path or a different case.
  // The final name must be no longer than the checked staging name. Otherwise
  // Windows can accept a write and be unable to read its owner after rename.
  // The full partition still has to match the contents on every read.
  const normalized = process.platform === "win32" ? realpathSync.native(root).toLowerCase() : root;
  const key = digest("partition", base, activeProfile()?.storeNamespace ?? "", normalized);
  return { file: join(root, kind + "-" + key.slice(0, 32)), key };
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

function privateText(file: string): string | undefined {
  const st = lstatSync(file, { throwIfNoEntry: false });
  if (!st) return;
  if (!st.isFile() || st.nlink !== 1 || st.size > 32 * 1024 || !ownerOnlyProfilePath(file, false)) throw unavailable();
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== st.dev || opened.ino !== st.ino || opened.size !== st.size || opened.nlink !== 1) throw unavailable();
    const buf = Buffer.alloc(st.size + 1);
    if (readSync(fd, buf, 0, buf.length, 0) !== st.size) throw unavailable();
    return buf.toString("utf8", 0, st.size);
  } finally {
    closeSync(fd);
  }
}

function read({ file, key }: Partition, now: number): Entry[] {
  const raw = privateText(file);
  if (raw === undefined) return [];
  const v = JSON.parse(raw);
  if (!Array.isArray(v?.entries) || v.entries.length > MAX) throw unavailable();
  const entries: Entry[] = v.entries.map(canonical);
  // Repeated names, extra fields and an index copied across partitions are not references.
  if (new Set(entries.map(e => e.slot)).size !== entries.length || encode(key, entries) !== raw ||
      entries.some(e => e.saved > now)) throw unavailable();
  return entries;
}

function replace(file: string, text: string): void {
  const stage = join(dirname(file), ".new-" + randomBytes(16).toString("hex"));
  const fd = openSync(stage, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, text);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (!ownerOnlyProfilePath(stage, false)) {
      throw unavailable("Could not check the saved run folder. Use a short, private path and try the same read again.");
    }
    whileHeld(() => renameSync(stage, file), SAVE_HELD_MS);
  } catch (e) {
    try { unlinkSync(stage); } catch {}
    throw e;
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
    if (now - found.saved >= LIFE) throw unavailable("This name expired after 30 days, so use rightnow run with the original ID.");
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
      const items = read(group, now).filter(e => now - e.saved < LIFE);
      if (items.some(e => e.slot === entry.slot)) throw unavailable("That name already holds a saved run. Choose another name.");
      if (items.length >= MAX) throw unavailable("This profile has 20 saved runs. Each expires after 30 days.");
      replace(group.file, encode(group.key, [...items, entry]));
    }, "Could not save this run name. Check that your CLI folder is private and writable.");
  } finally {
    unlock();
  }
}

export const LOG_CURSOR = /^[A-Za-z0-9._-]{1,200}$/;
export type LogPlace = { after: string | null; prefix: string | null };
type LogEntry = LogPlace & { slot: string };
const logText = (key: string, entries: LogEntry[]) => JSON.stringify({ key, entries }) + "\n";

function positions({ file, key }: Partition): LogEntry[] {
  const raw = privateText(file);
  if (raw === undefined) return [];
  const v = JSON.parse(raw);
  if (!Array.isArray(v?.entries) || v.entries.length > MAX) throw unavailable();
  const entries: LogEntry[] = v.entries.map(({ slot, after, prefix }: LogEntry) => {
    if (!checkedRunPageHash(slot) || (after !== null && (typeof after !== "string" || !LOG_CURSOR.test(after))) ||
        (prefix !== null && !checkedRunPageHash(prefix)) || (!after && !prefix)) throw unavailable();
    return { slot, after, prefix };
  });
  if (logText(key, entries) !== raw || new Set(entries.map(e => e.slot)).size !== entries.length) throw unavailable();
  return entries;
}

/** A partial page is identified by its delivered event IDs alone. A changed prefix must be shown again. */
export const logPrefix = (before: string | null, attempt: number | null, source: string, seq: number): string =>
  digest("events", before ?? "", String(attempt), source, String(seq));

/** The sign-in name survives refresh. A new login in the same workspace must never inherit an old cursor. */
export async function logPosition(session: Session, id: string, signal?: AbortSignal, filters: readonly string[] = []) {
  const { base, env, creds } = session;
  const workspace = checkedWorkspaceId(creds?.workspace?.id);
  if (session.fixed || !workspace || creds.api !== base || !ID.test(id) || signal?.aborted) return;
  const name = store.signInName(env);
  if (!name) return;
  // Older positions didn't record the filter, even for a search. They can't prove a match for an unfiltered read either.
  const slot = digest("log-v2", name, workspace, id, ...filters);
  const check = () => {
    if (session.creds.api !== base || session.creds.workspace.id !== workspace || (readWorkspaceId() ?? workspace) !== workspace ||
        local(() => store.signInName(env)) !== name) {
      throw unavailable("The sign-in changed. Check the original account and workspace before reading again.");
    }
  };
  const current = await store.read(env, session.vault);
  if (current?.api !== base || current.workspace.id !== workspace || current.access_token !== creds.access_token) return;
  check();
  const saved = local(() => {
    const group = partition(base, env, false, "log");
    return group && positions(group).find(e => e.slot === slot);
  });
  let last = saved;
  const save = async ({ after, prefix }: LogPlace) => {
    if (signal?.aborted || (last?.after === after && last?.prefix === prefix)) return;
    const unlock = await store.lockSettle(env, { strict: true, giveUp: () => !!signal?.aborted });
    try {
      if (signal?.aborted) return;
      check();
      local(() => {
        const group = partition(base, env, true, "log")!;
        const entries = positions(group), prior = entries.find(e => e.slot === slot);
        // An opaque cursor cannot be ordered. Never replace progress made by another terminal since our read.
        if (prior?.after !== last?.after || prior?.prefix !== last?.prefix) throw unavailable();
        const entry = { slot, after, prefix };
        replace(group.file, logText(group.key, [...entries.filter(e => e.slot !== slot), entry].slice(-MAX)));
        last = entry;
      });
    } finally { unlock(); }
  };
  return { saved, check, save };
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
    for (const file of [group.file, join(dirname(group.file), "log-" + group.key.slice(0, 32))]) whileHeld(() => {
      const info = lstatSync(file, { throwIfNoEntry: false });
      if (!info) return;
      if (!info.isFile() || info.nlink !== 1 || !ownerOnlyProfilePath(file, false)) throw unavailable();
      unlinkSync(file);
    }, SAVE_HELD_MS);
  } catch (e) {
    if (base === undefined && e instanceof CliError && e.code === "config") return;
    throw unavailable("Saved run names could not be removed from this machine.");
  }
}
