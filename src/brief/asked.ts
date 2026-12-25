import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { endpointWord } from "../bench/bench.ts";
import { replaceKitFile } from "../kit/record.ts";
import { cacheRoot } from "../kit/uk.ts";
import { readTraffic, type Traffic } from "./server.ts";

/**
 * What this computer's own measurements ask of a server stands in that server's counts for as long as it runs. So before
 * one begins, the traffic that was read until then is noted here, and a later brief takes that, never the counts with our
 * own requests in them. Numbers alone, under a digest of the address, in this user's cache folder. None of it is ever sent.
 */
interface Note { /** When the server began, by its own page, in seconds. */ since: number | null; before: Traffic }
type Env = Record<string, string | undefined>;

const MOST = 100;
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
    if (statSync(fileOf(env)).size > 100_000) return {};
    const all = JSON.parse(readFileSync(fileOf(env), "utf8")) as Record<string, { since?: unknown; before?: Record<string, unknown> }>;
    return Object.fromEntries(Object.entries(all).filter(([key]) => /^[0-9a-f]{64}$/.test(key)).map(([key, { since, before: b = {} }]) => [key, { since: whole(since),
      before: { open_usual: whole(b.open_usual), prompt: pair(b.prompt), answer: pair(b.answer), longest: whole(b.longest), days: whole(b.days), requests: whole(b.requests), up_s: whole(b.up_s) } }]));
  } catch { return {}; }
}
const begun = (t: { up_s?: number | null }): number | null => t.up_s == null ? null : Math.round(Date.now() / 1000 - t.up_s);
/** Whether it is still the same start of the server. Its page says when it began. Else a count that fell says that it began anew. */
const holds = (note: Note, now: { up_s?: number | null; requests?: number | null }): boolean => { const at = begun(now); return at !== null && note.since !== null ? Math.abs(at - note.since) <= 5 : !(now.requests != null && note.before.requests !== null && now.requests < note.before.requests); };

/** The traffic of this server from before the first measurement of ours that its counts still hold. Null: they hold none. */
export function beforeOurs(base: string, now: { up_s?: number | null; requests?: number | null }, env: Env = process.env): Traffic | null {
  const note = notes(env)[keyOf(base)];
  return note && holds(note, now) ? note.before : null;
}

function keep(all: Record<string, Note>, env: Env): boolean {
  try {
    mkdirSync(dirname(fileOf(env)), { recursive: true, mode: 0o700 });
    replaceKitFile(fileOf(env), JSON.stringify(Object.fromEntries(Object.entries(all).slice(-MOST))));
    return true;
  } catch { return false; }
}
/** Note what was read, right before the first request of a measurement. False: it could not be kept. */
export function noteBefore(base: string, before: Traffic, env: Env = process.env): boolean {
  const key = keyOf(base), { [key]: old, ...others } = notes(env);
  return (old !== undefined && holds(old, before)) || keep({ ...others, [key]: { since: begun(before), before } }, env);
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
