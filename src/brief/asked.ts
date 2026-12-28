import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { endpointWord } from "../bench/bench.ts";
import { replaceKitFile } from "../kit/record.ts";
import { cacheRoot } from "../kit/uk.ts";
import { evidenceOf, fresh } from "./form.ts";
import { readTraffic, type Before } from "./server.ts";

/**
 * What this computer's own measurements ask of a server stands in that server's counts for as long as it runs. So before
 * one begins, the traffic that was read until then is noted here, and a later brief takes that, never the counts with our
 * own requests in them. Numbers alone, under a digest of the address, in this user's cache folder. None of it is ever sent.
 */
interface Note { /** When the server began, by its own page, in seconds. */ since: number | null; before: Before;
  /** When `bench --request` last asked this address, in seconds, and what a brief has counted there since. */ replays?: { at: number; counted: number | null } }
/** `repeats`: nobody read this server before our requests came into its counts, so they say nothing of the customer's. */
export type Ours = Before & { repeats?: true };
const NOTHING: Before = { open_usual: null, prompt: null, answer: null, longest: null, days: null, requests: null, up_s: null };
type Env = Record<string, string | undefined>;

const MOST = 100, MAX_BYTES = 100_000;
const fileOf = (env: Env): string => join(cacheRoot(env), "rightnow-brief", "asked.json");
/** One server under one name, whichever name of this computer it was called by. */
function keyOf(base: string): string {
  const u = new URL(base), host = endpointWord(base) === "loopback" ? "here" : u.host;
  return createHash("sha256").update(JSON.stringify([u.protocol, host, u.port, u.pathname.replace(/\/$/, "")])).digest("hex");
}
const whole = (v: unknown): number | null => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
const pair = (v: unknown): [number, number] | null => { const [a, b] = Array.isArray(v) && v.length === 2 ? v.map(whole) : []; return a == null || b == null ? null : [a, b]; };

function notes(env: Env): Record<string, Note> {
  try {
    if (statSync(fileOf(env)).size > MAX_BYTES) return {};
    const all = JSON.parse(readFileSync(fileOf(env), "utf8")) as Record<string, { since?: unknown; before?: Record<string, unknown>; replays?: { at?: unknown; counted?: unknown } }>;
    return Object.fromEntries(Object.entries(all).filter(([key]) => /^[0-9a-f]{64}$/.test(key)).map(([key, { since, before: b = {}, replays }]) => {
      const saved = b.snapshot as Before["snapshot"], evidence = evidenceOf(saved?.evidence), at = whole(replays?.at);
      return [key, { since: whole(since), before: {
        open_usual: whole(b.open_usual), prompt: pair(b.prompt), answer: pair(b.answer), longest: whole(b.longest), days: whole(b.days), requests: whole(b.requests), up_s: whole(b.up_s),
        ...(saved && fresh(saved.at) && evidence && { snapshot: { at: saved.at, evidence } }),
      }, ...(at !== null && { replays: { at, counted: whole(replays?.counted) } }) }];
    }));
  } catch { return {}; }
}
const begun = (t: { up_s?: number | null }): number | null => t.up_s == null ? null : Math.round(Date.now() / 1000 - t.up_s);
/** Whether it is still the same start of the server. Its page says when it began. Else a count that fell says that it began anew. */
const holds = (note: Note, now: { up_s?: number | null; requests?: number | null }): boolean => { const at = begun(now); return (note.since !== null || note.before.requests !== null) && (at !== null && note.since !== null ? Math.abs(at - note.since) <= 5 : !(now.requests != null && note.before.requests !== null && now.requests < note.before.requests)); };
/** Whether its counts still hold the repeats of `bench --request`. One that does not say when it began has them until its count falls. */
const repeated = ({ replays }: Note, now: { up_s?: number | null; requests?: number | null }): boolean => { const at = begun(now); return replays !== undefined && (at !== null ? at <= replays.at + 5 : !(now.requests != null && replays.counted !== null && now.requests < replays.counted)); };

/** The traffic of this server from before the first measurement of ours that its counts still hold. Null: they hold none. */
export function beforeOurs(base: string, now: { up_s?: number | null; requests?: number | null }, env: Env = process.env): Ours | null {
  const key = keyOf(base), all = notes(env), note = all[key];
  if (!note || holds(note, now)) return note?.before ?? null;
  if (!repeated(note, now)) return null;
  if (begun(now) === null && now.requests != null) keep({ ...all, [key]: { ...note, replays: { at: note.replays!.at, counted: now.requests } } }, env);
  return { ...NOTHING, up_s: now.up_s ?? null, repeats: true };
}

function keep(all: Record<string, Note>, env: Env): boolean {
  try {
    mkdirSync(dirname(fileOf(env)), { recursive: true, mode: 0o700 });
    const notes = Object.fromEntries(Object.entries(all).slice(-MOST));
    // Preserve restart detection for every server even if the extra histograms
    // no longer fit. Older notes can still exclude our requests without them.
    let text = JSON.stringify(notes);
    for (const note of Object.values(notes)) {
      if (text.length <= MAX_BYTES) break;
      if (note.before.snapshot) {
        delete note.before.snapshot;
        text = JSON.stringify(notes);
      }
    }
    replaceKitFile(fileOf(env), text);
    return true;
  } catch { return false; }
}
/** Note what was read, right before the first request of a measurement. False: it could not be kept. */
export function noteBefore(base: string, before: Before, env: Env = process.env): boolean {
  const key = keyOf(base), { [key]: old, ...others } = notes(env);
  return (old !== undefined && (holds(old, before) || repeated(old, before))) || keep({ ...others, [key]: { since: begun(before), before } }, env);
}
/** Take the note back: the measurement asked nothing. */
export function forgetBefore(base: string, env: Env = process.env): void {
  const { [keyOf(base)]: _, ...others } = notes(env);
  keep(others, env);
}

/** The same for `rightnow bench`, which reads nothing of the traffic for itself. */
export async function noteBench(base: string, o: { apiKey?: string; signal?: AbortSignal }): Promise<void> {
  const before = await readTraffic(base, o);
  if (before && (before.requests !== null || before.up_s !== null)) noteBefore(base, before);
}

/**
 * For `rightnow bench --request`, which sends nothing but the calls that the person said yes to, so it reads no page first.
 * It marks every address above the call: each can be the one that a brief names the server by. It gives what takes the marks back, null where none could be kept.
 */
export function noteReplays(url: string, env: Env = process.env): (() => void) | null {
  const { origin, pathname } = new URL(url), parts = pathname.split("/").slice(0, 16), at = Math.floor(Date.now() / 1000), all = notes(env), had = new Map<string, Note | undefined>();
  for (let i = 1; i < parts.length; i++) {
    const key = keyOf(origin + parts.slice(0, i).join("/")), { since, before } = all[key] ?? { since: null, before: NOTHING };
    had.set(key, all[key]);
    delete all[key]; // The newest stand last, and the oldest are let go first.
    all[key] = { since, before, replays: { at, counted: null } };
  }
  if (!keep(all, env)) return null;
  return () => {
    const now = notes(env);
    for (const [key, note] of had) { delete now[key]; if (note) now[key] = note; }
    keep(now, env);
  };
}
