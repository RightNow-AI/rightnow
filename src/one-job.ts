import { readFileSync, statSync } from "node:fs";
import { num, str, type Parsed } from "./core/args.ts";
import { ERRORS } from "./core/codes.ts";
import { CliError, usage } from "./core/errors.ts";
import { pathArg } from "./core/files.ts";
import { atLoad } from "./core/load.ts";
import { clauseOf } from "./why-exact.ts";

/**
 * The one job (RightNow's one-job order contract, v1): "reach this latency, on one of these GPUs, tell me the best fit".
 * An order may carry a target (ms a token at a load), up to four candidate GPU kinds, and the person's own numbers as
 * "Yours today" (a rightnow-bench.v1 record, never called stock, never used for a price). The answer gives each
 * candidate a level (its own word, kept in data) and a free fit verdict, and the quote, read as one figure: At most.
 *
 * Every member here is RightNow's closed words, ids and numbers, read as such: anything else is dropped or "unknown".
 * A refusal applies to this request alone. Never replace it with a request that drops a target or a GPU choice.
 */

const GPU_KIND = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const MAX_REQUEST_CHOICES = 4;
// A saved order can name its original GPU and up to four alternatives.
// The check and request commands have a separate input limit.
export const MAX_ORDER_CHOICES = 5;
const MAX_GPUS = 64;
const MAX_LOADS = 8;
/** A bench file holds numbers for at most six loads: a few kilobytes. Anything past a megabyte is not one. */
const MAX_BENCH_BYTES = 1024 * 1024;

export interface Candidate {
  gpu_kind: string;
  gpu_count: number;
}

export interface Target {
  metric: "ms_per_token";
  value: number;
  at_load: number;
}

/** The N of kind:N, read as --count is read: whole digits only, so 0x10, 1e1, 0b11, +2 and 2.0 are no count. */
const COUNT_DIGITS = /^[0-9]{1,9}$/;

/**
 * --gpu as one kind or several: "b200", "b200,h200" (each with --count), or "b200:1,h200:2". Each kind once, at most
 * four. One kind with no target and no Yours today is today's order, sent as gpu_kind and gpu_count. A count is given
 * one way: --count, or kind:N, never both, so no count typed is ever dropped.
 */
export function candidatesOf(gpuArg: string, count: number | undefined): Candidate[] {
  // PowerShell hands an unquoted comma list to an npm launcher as one word with spaces. Only pairs with their own
  // counts are read back: a name with a space in it is a device name, never two GPU types.
  const spaced = gpuArg.trim().split(/\s+/);
  const parts = (spaced.length > 1 && spaced.every((x) => /^[^\s,:]+:[0-9]+$/.test(x)) ? spaced : gpuArg.split(",")).map((x) => x.trim().toLowerCase());
  if (parts.includes("")) throw usage("Empty GPU choice.", "Fill in the missing GPU type or remove the extra comma.");
  if (parts.length > MAX_REQUEST_CHOICES) throw usage(`--gpu takes one to ${MAX_REQUEST_CHOICES} GPU types, comma separated, such as b200,h200.`);
  if (count !== undefined && parts.some((x) => x.includes(":"))) {
    throw usage("Give each count as --count or as kind:N in --gpu, not both.", "Such as --gpu b200,h200 --count 1, or --gpu b200:1,h200:2.");
  }
  const out: Candidate[] = [];
  for (const part of parts) {
    const fields = part.split(":");
    if (fields.length > 2) throw usage("--gpu takes each GPU type as kind or kind:N, such as b200 or b200:2.");
    const [kind, c] = fields;
    if (!kind || !GPU_KIND.test(kind)) throw usage("--gpu takes GPU types as RightNow names them, such as b200, or b200:2 with its count.",
      "Use a short name without spaces. With a sign-in, rightnow catalog lists each one. In PowerShell, quote a comma list.");
    const n = c === undefined ? count : COUNT_DIGITS.test(c) ? Number(c) : undefined;
    if (c === undefined && count === undefined) throw usage("Each GPU type needs a count: --count N, or kind:N in --gpu.", "Such as --gpu b200,h200 --count 1, or --gpu b200:1,h200:2.");
    if (n === undefined || !Number.isInteger(n) || n < 1 || n > MAX_GPUS) {
      throw usage(`The GPU count in ${c === undefined ? "--count" : "kind:N"} must be a whole number from 1 to ${MAX_GPUS}.`, RANGE_ONLY);
    }
    if (out.some((x) => x.gpu_kind === kind)) throw usage(`--gpu names ${kind} twice.`);
    out.push({ gpu_kind: kind, gpu_count: n });
  }
  return out;
}

/** Beside a refused count or load: what this command can write is no word about what RightNow takes. */
export const RANGE_ONLY = "That is only the range this command can write, never what a run takes today.";

/**
 * The most ms a token a target names: the bound Start and the run's lease hold too, so an ask never names a target the
 * run would then drop.
 */
export const TARGET_MS_MAX = 1_000;

/**
 * --target-ms with --at-load: the target is ms a token at a load, an input and a stop rule, never a promise. RightNow
 * takes one decimal at most, so a finer target is refused here before anything is sent, and the value goes out as it
 * was given: the line that asks for it again (check's next) carries the very same number. A load RightNow does not run
 * is its own refusal (high_load), said as it answers it.
 */
export function targetOf(p: Parsed): Target | null {
  const value = num(p, "target-ms", 0.1, TARGET_MS_MAX);
  const load = num(p, "at-load", 1, 256, RANGE_ONLY);
  if (value === undefined && load === undefined) return null;
  if (load !== undefined && !Number.isInteger(load)) throw usage("--at-load takes a whole number of requests in flight.", RANGE_ONLY);
  if (value !== undefined && Math.round(value * 10) / 10 !== value) throw usage("--target-ms takes one decimal at most.");
  if (value === undefined || load === undefined) {
    throw usage("--target-ms and --at-load go together.", load === undefined
      ? "Keep --target-ms. How many requests should be in flight at once? Use that count for --at-load. Keep requests per second separate."
      : "Keep --at-load. How many ms per output token after the first should --target-ms allow?");
  }
  return { metric: "ms_per_token", value, at_load: load };
}

const numOrNull = (v: unknown, max = 1e9): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
const pct = (v: unknown): { p50: number | null; p90: number | null; p99: number | null } => {
  const o = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  return { p50: numOrNull(o.p50), p90: numOrNull(o.p90), p99: numOrNull(o.p99) };
};

/**
 * Yours today has no error counts. Project only complete loads, preserving sparse legacy
 * measurements without counters. The printed suggestion and the later file read use this same rule.
 */
export function comparisonLoads(rows: readonly unknown[]) {
  if (!rows.length || rows.length > MAX_LOADS) return null;
  const loads = [];
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const o = row as Record<string, unknown>;
    const concurrency = numOrNull(o.concurrency, 4096);
    if (concurrency === null || !Number.isInteger(concurrency) || concurrency < 1) return null;
    if (o.ok !== undefined || o.requests !== undefined) {
      if (typeof o.ok !== "number" || !Number.isSafeInteger(o.ok) || o.ok !== o.requests || o.ok < concurrency) return null;
    }
    const errors = o.errors;
    if (errors !== undefined && (!errors || typeof errors !== "object" || Array.isArray(errors) || Object.values(errors).some(n => n !== 0))) return null;
    const tok = pct(o.tok_s_per_user).p50;
    const gap = pct(o.ms_per_token);
    const first = pct(o.ttft_ms);
    const total = numOrNull(o.throughput_tok_s);
    if (first.p50 === null && gap.p50 === null && (tok ?? 0) === 0 && (total ?? 0) === 0) return null;
    loads.push({ concurrency, tok_s_per_user: tok, ms_per_token: gap, ttft_ms: first, throughput_tok_s: total });
  }
  return loads;
}

/**
 * Yours today: the bench file the person measured with their yes, as the order's yours_today record. Numbers and closed
 * words only, at most eight loads. The GPUs it ran on are the ones serving today (--today-gpu, else the first candidate).
 */
/** The engines RightNow names in Yours today; any other engine is "other". */
const BENCH_ENGINES = ["vllm", "sglang", "tensorrt_llm"] as const;
const ENGINE_VERSION = /^[0-9A-Za-z._+-]{1,40}$/;

export function yoursTodayOf(file: string, today: Candidate, engine: string | undefined, engineVersion: string | undefined): Record<string, unknown> {
  // RightNow keeps Yours today with the engine and its version it was measured on (both required): what detect reads.
  // They are flags of their own, never the order's engine: the kit's engine is only the one the person names.
  if (engine === undefined || engineVersion === undefined || !ENGINE_VERSION.test(engineVersion)) {
    throw usage("--yours-today needs the engine it was measured on: --today-engine and --today-engine-version, as rightnow detect reads them.",
      "Read both with rightnow detect --url ENGINE --json: data.engine and data.engine_version.");
  }
  const notBench = () => usage("--yours-today takes the file rightnow bench wrote with --out.", "Measure first, with the person's yes: rightnow bench --url ENGINE --model SERVED_NAME --out yours-today.json");
  const path = pathArg(file);
  // A plain file of a bench file's size only: a console (CON), a pipe or a device is never read, as a read of one could
  // wait for ever, and a file far larger than bench writes is never read whole.
  let st: ReturnType<typeof statSync> | null;
  try {
    st = statSync(path);
  } catch {
    st = null;
  }
  if (!st?.isFile()) throw notBench();
  if (st.size > MAX_BENCH_BYTES) throw usage("That file is larger than any file rightnow bench writes.", "Measure again with the person's yes: rightnow bench --url ENGINE --model SERVED_NAME --out yours-today.json");
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    throw notBench();
  }
  if (!doc || doc.schema !== "rightnow-bench.v1" || !Array.isArray(doc.loads)) throw notBench();
  const loads = comparisonLoads(doc.loads);
  if (!loads) throw usage("This benchmark has an incomplete or unusable load.",
    "Review requests, successes and errors in the saved file. To continue without a comparison, omit --yours-today and its --today-* flags, or measure again with permission.");
  const measured = typeof doc.started_utc === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(doc.started_utc) ? doc.started_utc : null;
  return {
    schema: "rightnow-bench.v1",
    gpu_kind: today.gpu_kind,
    gpu_count: today.gpu_count,
    engine: (BENCH_ENGINES as readonly string[]).includes(engine!) ? engine : "other",
    engine_version: engineVersion,
    measured_at: measured,
    loads,
  };
}

/** The one-job members of an order ask, from its flags; null members are left out, so today's ask is unchanged. */
export function oneJobAsk(p: Parsed, gpuArg: string, count: number | undefined, engine: string | undefined, engineVersion: string | undefined): {
  candidates: Candidate[];
  target: Target | null;
  yoursToday: Record<string, unknown> | null;
  /** The GPUs --today-gpu names, when it was given with Yours today (else Yours today takes the first candidate's). */
  todayGpu: Candidate | null;
  /** True when the ask carries anything today's order does not: RightNow opens those behind its switch. */
  oneJob: boolean;
} {
  const candidates = candidatesOf(gpuArg, count);
  const target = targetOf(p);
  const todayArg = str(p, "today-gpu");
  // --count is --gpu's: --today-gpu takes it for a bare kind, and its own kind:N beside it.
  if (todayArg?.includes(",")) throw usage("--today-gpu takes one measured GPU type and count, such as kind:2.");
  const today = todayArg !== undefined ? candidatesOf(todayArg, todayArg.includes(":") ? undefined : count)[0]! : candidates[0]!;
  const file = str(p, "yours-today");
  const yoursToday = file !== undefined ? yoursTodayOf(file, today, engine, engineVersion) : null;
  const todayGpu = todayArg !== undefined && yoursToday !== null ? today : null;
  return { candidates, target, yoursToday, todayGpu, oneJob: candidates.length > 1 || target !== null || yoursToday !== null };
}

/**
 * The same ask as flags, as the order's next line carries it (check's next): every GPU type with its count, the target,
 * Yours today by its full path and the GPUs it ran on, so the order sends the very body the check sent, from any folder
 * and over MCP. The CLI's own reading of each flag, never the text as typed: kinds in lower case, one --count when every
 * candidate has the same.
 */
export function askFlags(a: ReturnType<typeof oneJobAsk>, yoursTodayPath: string | undefined) {
  const count = a.candidates[0]!.gpu_count;
  const one = a.candidates.every((c) => c.gpu_count === count);
  return {
    gpu: one ? a.candidates.map((c) => c.gpu_kind).join(",") : a.candidates.map((c) => `${c.gpu_kind}:${c.gpu_count}`).join(","),
    count: one ? count : undefined,
    "target-ms": a.target?.value,
    "at-load": a.target?.at_load,
    "yours-today": a.yoursToday !== null ? yoursTodayPath : undefined,
    "today-gpu": a.todayGpu ? `${a.todayGpu.gpu_kind}:${a.todayGpu.gpu_count}` : undefined,
  };
}

/** The GPU types of an ask as a person reads them: 1x B200, or 1x B200, 2x H200 or 4x H100. */
export function candidateWords(cs: readonly Candidate[]): string {
  const each = cs.map((c) => `${c.gpu_count}x ${gpuName(c.gpu_kind)}`);
  return each.length > 1 ? `${each.slice(0, -1).join(", ")} or ${each.at(-1)}` : (each[0] ?? "?");
}

/** A target as a person reads it, in the run's own words (runOneJobLines). */
export const targetWords = (t: Target): string => `${t.value} ms a token ${atLoad(t.at_load)}`;

/** The order ask's body: today's shape for one GPU and nothing new, else the one-job members. */
export function orderBody(base: Record<string, unknown>, a: ReturnType<typeof oneJobAsk>): Record<string, unknown> {
  if (!a.oneJob) return { ...base, gpu_kind: a.candidates[0]!.gpu_kind, gpu_count: a.candidates[0]!.gpu_count };
  return { ...base, candidates: a.candidates, ...(a.target ? { target: a.target } : {}), ...(a.yoursToday ? { yours_today: a.yoursToday } : {}) };
}

/** An explicit one_job_not_open gives no permission to retry or submit a different request. */
export function oneJobClosed(): CliError {
  const { meaning, exit, next } = ERRORS.one_job_closed;
  return new CliError("one_job_closed", meaning, exit, next);
}

/** A Check refusal names counts for the first GPU type only. Never repair a partial or contradictory list. */
export function gpuCountNotRun(value: unknown, request?: unknown): CliError {
  const { meaning, exit, say } = ERRORS.gpu_count_not_run;
  const unconfirmed = () => Object.assign(new CliError("gpu_count_not_run", meaning, exit,
    say + " Stop. Do not submit."), { person: say });
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) return unconfirmed();
  const { candidates, gpu_count } = o(request);
  const requested = Array.isArray(candidates) ? o(candidates[0]).gpu_count : gpu_count;
  const counts: number[] = [];
  for (const entry of value) {
    const n = count(entry);
    if (n === null || n === requested || n <= (counts.at(-1) ?? 0)) return unconfirmed();
    counts.push(n);
  }
  const person = counts.length === 1
    ? `Choose whether to check again with ${counts[0]} ${counts[0] === 1 ? "GPU" : "GPUs"}.`
    : `Choose from ${counts.join(", ")} GPUs before checking again.`;
  return Object.assign(new CliError("gpu_count_not_run", meaning, exit,
    "Show error.data.counts for the first GPU type only. Ask the person to choose before checking again. Keep all other settings. Do not submit.",
    { data: { counts } }), { person });
}

// ---- the answer: each candidate's free fit verdict with any reason RightNow names, and the one figure, At most.

/** RightNow's own level words, kept in data as it sends them. No person reads a level: every model starts. */
export const LEVELS = ["instant", "assisted", "not_yet"] as const;
export const FIT_VERDICTS = ["fits", "tight", "does_not_fit", "unknown"] as const;
export const FIT_WHY = ["weights_fit", "kv_room_low", "weights_too_large", "size_unknown", "gpu_memory_unknown"] as const;
const WORD = /^[a-z][a-z0-9_]{0,40}$/;

const pick = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" => (list.includes(v as T) ? (v as T) : "unknown");

export interface CandidateAnswer {
  gpu_kind: string | null;
  gpu_count: number | null;
  level: (typeof LEVELS)[number] | "unknown";
  fit: { verdict: (typeof FIT_VERDICTS)[number] | "unknown"; why: (typeof FIT_WHY)[number] | "unknown" | null };
  /** How much of what was asked has room, once RightNow says it: beside the verdict, never in its place. */
  room?: Room;
  /** The total for each place, once RightNow says it for more than one GPU type. */
  places?: Place[];
  /** For a not_yet candidate: RightNow's closed reason, as a word. */
  not_yet: string | null;
}

/**
 * The room for the requests asked. fits_smaller: the model fits, and not every request at once does. may_fit: not as it
 * is, and our engine tries after Start. cannot: too large. at_once: the most requests at once that fit, absent where not
 * even one of this length does. tokens: the length each was reckoned with, prompt and answer together.
 */
export const ROOM_WORDS = ["fits", "fits_smaller", "may_fit", "cannot", "not_known"] as const;
export interface Room { word: (typeof ROOM_WORDS)[number]; at_once?: number; tokens?: number }
/** The verdicts beside which each word can stand. A pair that says two things is not handed on. */
const ROOM_BESIDE: Readonly<Record<Room["word"], readonly string[]>> = {
  fits: ["fits", "tight"], fits_smaller: ["tight"], may_fit: ["does_not_fit"], cannot: ["does_not_fit"], not_known: FIT_VERDICTS,
};
function readRoom(v: unknown, verdict: string): Room | null {
  const o = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  const known = ROOM_WORDS.find(w => w === o?.word);
  if (!o || !known || !ROOM_BESIDE[known].includes(verdict)) return null;
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= 1e9;
  if (known !== "fits" && known !== "fits_smaller") return { word: known };
  return { word: known, ...(whole(o.at_once) ? { at_once: o.at_once } : {}), ...(whole(o.tokens) ? { tokens: o.tokens } : {}) };
}

/** A candidate's fit in a person's words: the verdict alone, or how much of what was asked fits. */
export function fitWords(c: Pick<CandidateAnswer, "fit" | "room">): string {
  const r = c.room, n = (x: number) => x.toLocaleString("en-US");
  if (r?.word === "may_fit") return "does not fit as it is. After Start, our engine first tries to make it fit";
  if (r?.word !== "fits_smaller") return FIT_WORDS[c.fit.verdict];
  const size = r.at_once !== undefined ? `fits with up to ${n(r.at_once)} request${r.at_once === 1 ? "" : "s"} at once${r.tokens !== undefined ? `, ${n(r.tokens)} tokens each` : ""}`
    : r.tokens !== undefined ? `fits only with texts under ${n(r.tokens)} tokens` : null;
  return size === null ? FIT_WORDS[c.fit.verdict] : `${size}. Use that size, or choose more GPUs`;
}

export function readCandidates(v: unknown): CandidateAnswer[] | null {
  if (!Array.isArray(v)) return null;
  return v.slice(0, MAX_ORDER_CHOICES).map((c) => {
    const o = typeof c === "object" && c !== null ? (c as Record<string, unknown>) : {};
    const f = typeof o.fit === "object" && o.fit !== null ? (o.fit as Record<string, unknown>) : {};
    const kind = typeof o.gpu_kind === "string" && GPU_KIND.test(o.gpu_kind) ? o.gpu_kind : null;
    const count = typeof o.gpu_count === "number" && Number.isInteger(o.gpu_count) && o.gpu_count > 0 && o.gpu_count <= MAX_GPUS ? o.gpu_count : null;
    const notYet = typeof o.not_yet === "string" && WORD.test(o.not_yet) ? o.not_yet : null;
    const verdict = pick(f.verdict, FIT_VERDICTS), room = readRoom(o.room, verdict), places = readPlaces(o.places);
    return { gpu_kind: kind, gpu_count: count, level: pick(o.level, LEVELS), fit: { verdict, why: f.why === undefined || f.why === null ? null : pick(f.why, FIT_WHY) }, ...(room ? { room } : {}), ...(places ? { places } : {}), not_yet: notYet };
  });
}

/** A time RightNow writes (ISO 8601, with or without its milliseconds, in UTC or with an offset), kept as it came. */
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

/** Why a quote carries no price, as RightNow names it (a closed word), or null. */
const UNPRICED = /^[a-z][a-z0-9_]{0,40}$/;

/** What an ask's quote says beside its lines: the figure Start holds, why no figure is set, and when the run ends by. */
export interface Quote {
  hold_cents: number | null;
  unpriced: string | null;
  ends_by: string | null;
}

/**
 * quote v2 (optimization-quote.v2, the check's quote_v2) as three members: what Start holds, RightNow's closed reason when no
 * price is set, and the time the run ends by. The lines the figure is made of are never read: no one sees them, a person in
 * a terminal or an agent in --json. null when it says none of the three.
 */
export function readQuote(v: unknown): Quote | null {
  const q = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  const hold = numOrNull(q.hold_cents, 1e10);
  const quote: Quote = {
    hold_cents: hold !== null && Number.isInteger(hold) ? hold : null,
    unpriced: typeof q.unpriced === "string" && UNPRICED.test(q.unpriced) ? q.unpriced : null,
    ends_by: typeof q.ends_by === "string" && TIME.test(q.ends_by) ? q.ends_by : null,
  };
  return quote.hold_cents === null && quote.unpriced === null && quote.ends_by === null ? null : quote;
}

/** A time as a person reads it: its date and minute in UTC. */
export const utcWords = (t: string): string => {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? t : `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
};

/** A fit verdict as a person reads it. */
const FIT_WORDS: Readonly<Record<CandidateAnswer["fit"]["verdict"], string>> = {
  fits: "fits",
  tight: "a tight fit",
  does_not_fit: "does not fit",
  unknown: "fit not read",
};

/**
 * At most: the most a run can cost, in cents, and the one money figure a person reads before it. It is the figure RightNow
 * sent: what Start holds (quote v2's hold_cents), else the run's own price (`runCents`). Null when it named none.
 */
export function atMostCents(quote: Quote | null, runCents: number | null = null): number | null {
  return quote?.hold_cents ?? runCents;
}

/**
 * An ask's money as --json hands it on: At most alone, or why it is not set, with the time the run ends by. Each member only
 * when there is one, as a person reads the same rows (oneJobRows).
 */
export function atMostData(quote: Quote | null, runCents: number | null = null): { at_most_cents?: number; unpriced?: string; ends_by?: string } {
  const most = atMostCents(quote, runCents);
  return { ...(most !== null ? { at_most_cents: most } : quote?.unpriced ? { unpriced: quote.unpriced } : {}), ...(quote?.ends_by ? { ends_by: quote.ends_by } : {}) };
}

/** A candidate as kitFitWords reads it: its GPU type, and any reason RightNow named for it. */
export type KitFitCandidate = { gpu_kind: string | null; level?: string; not_yet?: string | null };

/**
 * Where the kit runs, said before anything is paid: Linux, with the GPU type the run is asked on (several types: the one
 * the run picks), and on a computer that is not Linux, that it is not this one. A type RightNow named a reason for is no
 * type the run picks, so only the others count. Every word comes from the ask and this machine: no GPU type and no
 * engine is named here of its own. The engine build is said once RightNow sends it.
 */
export function kitFitWords(cands: readonly KitFitCandidate[] | null, platform: string = process.platform): string {
  const runs = (cands ?? []).filter((c) => c.level !== "not_yet" && (c.not_yet ?? null) === null);
  const kinds = [...new Set(runs.map((c) => c.gpu_kind).filter((k): k is string => k !== null))];
  const gpus = kinds.length === 1 ? `${gpuName(kinds[0]!)} GPUs` : kinds.length > 1 ? "the GPU type this run picks" : "the GPU type of this run";
  return `it runs on Linux with ${gpus}${platform === "darwin" || platform === "win32" ? " (not on this computer)" : ""}`;
}

/**
 * At most as rows: the figure, and how the kit is paid for, with where it runs (kitFitWords). The answer says whether this
 * run's price includes its kit (compiled_kit_included). Without that word the kit is a second payment. No line of what
 * the figure is made of. With no figure, why none is set, but for a run held back or not taken (engine_cannot_run), whose
 * own reason is said already.
 */
export function atMostRows(quote: Quote | null, runCents: number | null = null, cands: readonly KitFitCandidate[] | null = null,
  platform: string = process.platform, kitIncluded = false): [string, string][] {
  const most = atMostCents(quote, runCents);
  if (most === null) return quote?.unpriced && quote.unpriced !== "engine_cannot_run" ? [["at most", `not set (${quote.unpriced.replace(/_/g, " ")})`]] : [];
  return [["at most", `${usd(most)}${quote !== null && quote.hold_cents !== null ? " (what the run does not use returns to your balance)" : ""}`],
    ["kit", `${kitIncluded ? "included in this run's price if the run produces one" : "a second payment, after the result"}; ${kitFitWords(cands, platform)}`]];
}

/** A GPU type as a person reads it: its kind in capitals (b200 is B200). The JSON keeps RightNow's own kind. */
const gpuName = (kind: string | null): string => (kind === null ? "?" : kind.toUpperCase());

export const usd = (cents: number): string => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ---- the total for each place a run can happen: GPUs that RightNow rents, or the buyer's own. Every GPU and every size
// gets a total, or the one physical fact that stops it with the setups that would start.

export const PLACES = ["ours", "theirs"] as const;
/** Why no run starts in a place today. Its total still stands. */
export const PLACE_CLOSED = ["not_rented", "in_development", "paused"] as const;
/** A setup that would start, with its own total. */
/** may_fit: so many GPUs may hold the model, and do not surely. Our engine tries, and its total stands. */
/** A total of null is one that this reader is not shown: only somebody who may pay in the workspace is. */
export interface Way { gpu: string; count: number; at_most_cents: number | null; runs_on: (typeof PLACES)[number]; may_fit?: true }
/** too_large: no count of these GPUs holds the model. Its ways are other GPUs, where RightNow names some. */
export type PlaceFact = { word: "needs_gpus"; ways: Way[] } | { word: "too_large"; ways?: Way[] };
export interface Place { where: (typeof PLACES)[number]; open: boolean; at_most_cents?: number | null; may_fit?: true; why?: (typeof PLACE_CLOSED)[number] | "unknown"; fact?: PlaceFact }

const isTotal = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1e10;
const isShown = (v: unknown): v is number | null => v === null || isTotal(v);
const members = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
function readFact(v: unknown): PlaceFact | null {
  const f = members(v);
  if (f.word === "too_large" && f.ways === undefined) return { word: "too_large" };
  if ((f.word !== "needs_gpus" && f.word !== "too_large") || !Array.isArray(f.ways) || f.ways.length > 3 || (f.ways.length === 0 && f.word === "needs_gpus")) return null;
  const ways = f.ways.map(members).map(w => typeof w.gpu === "string" && GPU_KIND.test(w.gpu) && Number.isInteger(w.count) && (w.count as number) >= 1 && (w.count as number) <= MAX_GPUS &&
    isShown(w.at_most_cents) && PLACES.includes(w.runs_on as Way["runs_on"]) ? { gpu: w.gpu, count: w.count as number, at_most_cents: w.at_most_cents, runs_on: w.runs_on as Way["runs_on"], ...(w.may_fit === true && { may_fit: true as const }) } : null);
  if (!ways.every(w => w !== null)) return null;
  return f.word === "needs_gpus" || ways.length ? { word: f.word, ways: ways as Way[] } : { word: "too_large" };
}

/** null when RightNow sent none, or one that does not hold together: a total is never shown from half an answer. */
export function readPlaces(v: unknown): Place[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > PLACES.length) return null;
  const out: Place[] = [];
  for (const row of v.map(members)) {
    const where = PLACES.find(p => p === row.where), fact = row.fact === undefined ? null : readFact(row.fact);
    if (!where || out.some(p => p.where === where) || typeof row.open !== "boolean") return null;
    // A closed place may stand without a total: no such GPU is rented, or its price is not set. An open one never.
    if (row.fact !== undefined ? !fact || row.open || row.at_most_cents != null : row.at_most_cents !== undefined ? !isShown(row.at_most_cents) : row.open || row.why == null) return null;
    out.push({ where, open: row.open, ...(!fact && isShown(row.at_most_cents) && { at_most_cents: row.at_most_cents, ...(row.may_fit === true && { may_fit: true as const }) }), ...(row.open || row.why == null ? {} : { why: pick(row.why, PLACE_CLOSED) }), ...(fact && { fact }) });
  }
  return out;
}

const PLACE_NAME: Readonly<Record<Place["where"], string>> = { ours: "RightNow's GPUs", theirs: "your own GPUs" };
const CLOSED_WORDS: Readonly<Record<NonNullable<Place["why"]>, string>> = {
  not_rented: "RightNow has no GPU of this type to rent",
  in_development: "This way is in development, so no run starts there yet",
  paused: "New runs there are paused",
  unknown: "No run starts there now",
};
/** One way out, as a person reads it: 2x MI300X on your own GPUs, at most $382.00. */
export const wayWords = (w: Way, hidden = NOT_SHOWN): string => `${w.count}x ${gpuName(w.gpu)} on ${PLACE_NAME[w.runs_on]}, ${w.at_most_cents === null ? hidden : `at most ${usd(w.at_most_cents)}`}${w.may_fit ? ` (${MAY_FIT})` : ""}`;
const MAY_FIT = "the model may fit there, and does not surely", NOT_SHOWN = "its total is shown only to someone who may pay in this workspace";
/** What a place costs and whether a run starts there, in one sentence or two. */
export function placeWords(p: Place, hidden = NOT_SHOWN): string {
  if (p.fact?.word === "too_large") return `This model is too large for ${MAX_GPUS} of these GPUs`;
  if (p.fact) {
    const { count, gpu, at_most_cents: most } = p.fact.ways[0]!;
    return `This model needs ${count}x ${gpuName(gpu)}${most === null ? "" : `: at most ${usd(most)}`}`;
  }
  const total = p.at_most_cents === undefined ? null : p.at_most_cents === null ? hidden : `at most ${usd(p.at_most_cents)}, the kit included${p.where === "theirs" ? " and no GPU charge" : ""}`;
  return [total, p.may_fit ? "The model may fit these GPUs, and does not surely. More of them hold it for certain" : null, p.open ? null : CLOSED_WORDS[p.why ?? "unknown"]].filter(x => x !== null).join(". ");
}
export const placeRows = (places: readonly Place[] | null, hidden = NOT_SHOWN): [string, string][] => (places ?? []).map(p => [PLACE_NAME[p.where], placeWords(p, hidden)]);

/**
 * The reasons RightNow names for an ask it does not start, as its closed words: a not_yet candidate's reason, a check's
 * data.not_yet and an order's 422 not_yet (error.data.not_yet). RightNow's own list (its reach rules), in its order.
 */
export const NOT_YET = ["over_size", "gpus_unproven", "multi_gpu", "compare", "not_text", "speech", "architecture", "quantized", "remote_code", "pickle_weights", "gated",
  "internal", "unreadable", "trillion", "listing_unread", "size_unknown", "high_load", "first_token", "outputs_not_offered", "extras_not_offered", "listing_extras", "quote_unavailable", "weights_gguf_only", "weights_pickle_only",
  "second_model", "config_path", "gpu_count_off_road", "listing_paths", "weights_format",
  "count_not_offered", "runs_paused", "dated_template", "engine_not_offered"] as const;

/**
 * A not_yet reason as a person reads it: the reason alone, said as what stops this run, with no promise of when that
 * changes and no rule about every model or GPU type (any Hugging Face model starts). The step that follows is the Next
 * line's to say (remote.ts notYetStep), so no step is said twice. The JSON keeps RightNow's word.
 * over_size: RightNow names it for weights that do not fit these GPUs, and also for a size above its limit or above its
 * price line on weights that fit, so its words are true of every cause: too large for this run on these GPUs, never "the
 * weights do not fit". They say that fact once RightNow names over_size for the weights alone.
 * unreadable: the Hub did not answer for this name. listing_unread: the Hub's file list could not be verified. size_unknown:
 * the Hub states no parameter count. listing_extras: the run's download refuses some files of the model's repository.
 */
const NOT_YET_WORDS: Readonly<Record<(typeof NOT_YET)[number], string>> = {
  over_size: "the model is too large for this run on these GPUs",
  gpus_unproven: "this run needs another GPU type",
  multi_gpu: "this run does not split the model across these GPUs",
  compare: "this run does not compare GPU types",
  // One fact true of every cause RightNow names not_text or speech for (words, 21 Dec), with no kind named.
  not_text: "its config.json at the repository's root is missing, or it describes a model that does not generate its output one token at a time",
  speech: "its config.json at the repository's root is missing, or it describes a model that does not generate its output one token at a time",
  architecture: "this run could not use this model's configuration",
  quantized: "a run needs unquantized weights",
  // Either category can describe more than one failure in the model files.
  remote_code: "these model files did not pass the check",
  pickle_weights: "these model files did not pass the check",
  gated: "the model is gated on Hugging Face",
  internal: "model not found or private. Check the model ID and revision",
  unreadable: "the model did not read on Hugging Face",
  trillion: "the model is in the trillion range",
  listing_unread: "Hugging Face did not give this model's file list, or it could not be read",
  size_unknown: "the Hub states no parameter count",
  high_load: "too many requests in flight for the requested outputs",
  first_token: "this run measures time per token",
  outputs_not_offered: "this run does not offer those outputs for this model",
  extras_not_offered: "this run does not offer those extras for this model",
  listing_extras: "this repository includes files the run does not load",
  quote_unavailable: "its price could not be set",
  // The engine's two model-door reasons: the fact here, the step on the Next line (NOT_YET_REPOSITORY).
  weights_gguf_only: "the repository's weights are GGUF files",
  weights_pickle_only: "the repository's weights are .bin or .pt files",
  // Two facts of the model's own configs (words, 21 Dec): the step is the Next line's (NOT_YET_REPOSITORY).
  second_model: "a config of this model names another model or folder, which a run never loads",
  config_path: "a config of this model names a place outside its repository",
  // Three causes that had a wider word before: each says its own.
  gpu_count_off_road: "this run needs another number of GPUs",
  count_not_offered: "this run needs another number of GPUs",
  runs_paused: "new runs are paused on our side",
  dated_template: "this model writes today's date into every prompt, and a run needs prompts that stay the same from day to day",
  engine_not_offered: "this run does not take this engine",
  listing_paths: "the file paths did not pass the check",
  weights_format: "a run needs .safetensors weights, and we found none here",
};

/** A replacement repository for a model, file or access refusal. No choice carries into the next check automatically. */
export const NOT_YET_REPOSITORY: Readonly<Record<string, string>> = {
  quantized: "the repository with the model's original unquantized weights",
  gated: "a model that is not gated",
  weights_gguf_only: "the repository with the model's original .safetensors weights",
  weights_pickle_only: "the repository with the model's .safetensors weights",
  second_model: "a model whose files are all in one repository",
  config_path: "another revision or model",
  dated_template: "another model",
  listing_paths: "another revision or model",
  weights_format: "the repository with the model's .safetensors weights",
  size_unknown: "a revision or repository of the model that states its size, or another model",
  // An export may lack the original root config. A known kind can share this refusal with an unread one.
  not_text: "the repository with the model's original files, or another model",
  speech: "the repository with the model's original files, or another model",
  // The shared file words keep their own vague fact (several causes), so the step names no file kind either.
  remote_code: "another revision or model",
  pickle_weights: "another revision or model",
  listing_extras: "another revision or model",
  architecture: "another revision or model",
  unreadable: "another revision or model, or this one again later",
  listing_unread: "the model's files on Hugging Face, then this model again",
};

/**
 * A concurrency limit concerns the requested outputs, not the type or number of GPUs.
 * Neither a Check nor a refused order states the current limit.
 */
export function outputAdvice(word: string | null, agent = false): string | null {
  if (word !== "high_load" && word !== "outputs_not_offered") return null;
  return agent
    ? "Keep the settings. With permission, read rightnow catalog --json for the available output options and load limits. Ask before checking a change."
    : "Your settings are unchanged. Run rightnow catalog to see the available output options and load limits.";
}

const NOT_YET_GPU: readonly string[] = ["gpus_unproven", "compare"];
/** The number of GPUs is what does not work, never their type. */
const NOT_YET_COUNT: readonly string[] = ["multi_gpu", "gpu_count_off_road", "count_not_offered"];
const NOT_YET_SIZE: readonly string[] = ["over_size"];
export function notYetNext(word: string): "gpu" | "count" | "size" | "repository" | "page" {
  return NOT_YET_GPU.includes(word) ? "gpu" : NOT_YET_COUNT.includes(word) ? "count" : NOT_YET_SIZE.includes(word) ? "size"
    : Object.hasOwn(NOT_YET_REPOSITORY, word) ? "repository" : "page";
}

/** A not_yet word as a person reads it: its own words, or a word not listed as itself with spaces. */
export function notYetWords(word: string): string {
  return Object.hasOwn(NOT_YET_WORDS, word) ? NOT_YET_WORDS[word as (typeof NOT_YET)[number]] : word.replace(/_/g, " ");
}

/**
 * The candidates and At most as aligned rows a person reads: one GPU type a row, with its fit and any reason RightNow
 * named for it, then the one figure. No level, and no line of what the figure is made of.
 */
export function oneJobRows(cands: CandidateAnswer[] | null, quote: Quote | null, runCents: number | null = null,
  requestedCount = cands?.length, kitIncluded = false, reason: (c: CandidateAnswer) => string | null = () => null): [string, string][] {
  const rows: [string, string][] = [];
  for (const c of cands ?? []) {
    const fact = reason(c), why = c.level === "not_yet" && c.not_yet ? fact ? clauseOf(fact) : notYetWords(c.not_yet) : null;
    // A fit that did not read beside a reason says nothing the reason does not.
    const said = why === null ? fitWords(c) : c.fit.verdict === "unknown" ? why : `${FIT_WORDS[c.fit.verdict]} (${why})`;
    rows.push([`${c.gpu_count ?? "?"}x ${gpuName(c.gpu_kind)}`, said], ...placeRows(c.places ?? null));
  }
  // A partial answer or an unknown available choice cannot identify the kit's GPU.
  // A type that cannot fit is never the type to name in the kit instructions.
  const possible = cands?.filter(c => c.level !== "not_yet" && !c.not_yet && c.fit.verdict !== "does_not_fit");
  const confirmed = cands?.length === requestedCount && possible?.every(c => c.fit.verdict !== "unknown");
  rows.push(...atMostRows(quote, runCents, confirmed ? possible : null, process.platform, kitIncluded));
  if (quote?.ends_by) rows.push(["ends by", utcWords(quote.ends_by)]);
  return rows;
}

// ---- the run read's one-job members (optimization-run-detail.v2): present only once RightNow's switch is on.

const VERDICTS = ["meets", "within_reach", "out_of_reach", "not_measured"] as const;
const FIT_REASONS = ["lowest_cost_meeting_target", "best_measured_no_target"] as const;
/**
 * A kit's state per GPU type. not_offered: the run confirmed a result and no kit is sold for it, so no buy and no pull
 * comes; its not_offered_why says which (KIT_NOT_OFFERED_WHY). A read that loops on a wait reads it as an end, never as
 * a kit still to come.
 */
export const KIT_STATES = ["locked", "payment_pending", "ready", "not_offered"] as const;
/** Why a kit is not offered, as RightNow names it: a grade read and not taken, or no grade read. */
export const KIT_NOT_OFFERED_WHY = ["kit_not_taken", "result_not_read"] as const;
const KIT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const UTC = TIME;

export interface FitRow {
  gpu_kind: string | null;
  gpu_count: number | null;
  stock_ms: number | null;
  ours_ms: number | null;
  verdict: (typeof VERDICTS)[number] | "unknown";
  gpus_needed: number | null;
  /** What an hour of that GPU costs the person, as they said it (source their). A rate that is not theirs is never handed on. */
  cents_per_hour: number | null;
  source: "their" | "default" | "unknown";
}

/**
 * The run's money, three figures and nothing they are made of, in --json as in a terminal: what Start held, what was
 * charged (null while the run goes on, unless RightNow sends the figure so far), and what went back once the hold is settled.
 */
export interface RunCost {
  held_cents: number | null;
  charged_cents: number | null;
  returned_cents: number | null;
}

/**
 * A kit's offer by the GPU, as RightNow sends it on the kit's row: the GPUs it is for, the least and the most one buy
 * names, until when new kits of the model come with it, and whether its price grows with the GPUs (never the figure). Each
 * member only when the row carries it, handed on in --json alone: a person reads no words of it before the terms say them.
 */
export interface KitOffer {
  gpu_count?: number | null;
  min_gpus?: number | null;
  max_gpus?: number | null;
  updates_until?: string | null;
  per_gpu?: boolean | null;
}

export interface RunOneJob {
  target: Target | null;
  best_fit: { gpu_kind: string; gpu_count: number; reason: (typeof FIT_REASONS)[number] | "unknown" } | null;
  fit_table: FitRow[];
  cost: RunCost | null;
  ends_by: string | null;
  kits: ({
    gpu_kind: string; kit_id: string | null; state: (typeof KIT_STATES)[number] | "unknown";
    /** The gain the run confirmed for this kit, in percent, as RightNow sends it (confirmed_gain_pct). Never worked out here. */
    gain_pct: number | null;
    /** Only with state not_offered: why, as a closed word ("unknown" for a word this CLI does not know). */
    not_offered_why?: (typeof KIT_NOT_OFFERED_WHY)[number] | "unknown";
  } & KitOffer)[];
}

const o = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const kind = (v: unknown): string | null => (typeof v === "string" && GPU_KIND.test(v) ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 && v <= MAX_GPUS ? v : null);
const cents = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1e10 ? v : null);
const p50 = (v: unknown): number | null => numOrNull(o(o(v).ms_per_token).p50, 1e6);
/** The most GPUs a kit's offer names: wider than a run's own count, since one kit may serve many machines. */
const KIT_GPUS_MAX = 4096;
const kitGpus = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 && v <= KIT_GPUS_MAX ? v : null);

/** The offer's members a kit row carries, each read to its shape; a member the row does not carry stays out. */
function readKitOffer(x: Record<string, unknown>): KitOffer {
  return {
    ...(x.gpu_count !== undefined ? { gpu_count: kitGpus(x.gpu_count) } : {}),
    ...(x.min_gpus !== undefined ? { min_gpus: kitGpus(x.min_gpus) } : {}),
    ...(x.max_gpus !== undefined ? { max_gpus: kitGpus(x.max_gpus) } : {}),
    ...(x.updates_until !== undefined ? { updates_until: typeof x.updates_until === "string" && UTC.test(x.updates_until) ? x.updates_until : null } : {}),
    // Whether one more GPU adds to the price, as a yes or a no: the figure itself is never kept.
    ...(x.per_gpu_cents !== undefined ? { per_gpu: cents(x.per_gpu_cents) === null ? null : (x.per_gpu_cents as number) > 0 } : {}),
  };
}

/**
 * The three figures from what RightNow sends, and from nothing else it may still send beside them. Once the hold is settled,
 * what was charged is what was held less what went back, so a run given back whole reads nothing charged. A charged_cents
 * RightNow sends itself is the figure.
 */
function readCost(v: unknown): RunCost | null {
  const c = o(v);
  const held = cents(c.held_cents);
  const returned = cents(c.returned_cents);
  const charged = cents(c.charged_cents) ?? (held !== null && returned !== null && held >= returned ? held - returned : null);
  return held === null && charged === null && returned === null ? null : { held_cents: held, charged_cents: charged, returned_cents: returned };
}

/** The run's target, best fit, fit table, cost, end time and kits per GPU type, as closed words and numbers; null when absent. */
export function readRunOneJob(b: Record<string, unknown>): RunOneJob | null {
  if (b.target === undefined && b.best_fit === undefined && b.fit_table === undefined && b.kits === undefined && b.cost === undefined) return null;
  const t = o(b.target);
  const value = numOrNull(t.value, 10_000);
  const atLoad = count(t.at_load) ?? (typeof t.at_load === "number" && Number.isInteger(t.at_load) && t.at_load > 0 && t.at_load <= 256 ? t.at_load : null);
  const target: Target | null = t.metric === "ms_per_token" && value !== null && atLoad !== null ? { metric: "ms_per_token", value, at_load: atLoad } : null;
  const bf = o(b.best_fit);
  const bk = kind(bf.gpu_kind);
  const bc = count(bf.gpu_count);
  const fit_table = (Array.isArray(b.fit_table) ? b.fit_table : []).slice(0, MAX_ORDER_CHOICES).map((r) => {
    const x = o(r);
    const src = x.cents_per_hour_source === "their" || x.cents_per_hour_source === "default" ? x.cents_per_hour_source : "unknown";
    // The detail sends its readings flat (stock_ms_per_token, ours_ms_per_token); a nested reading is read too.
    const stock = numOrNull(x.stock_ms_per_token, 1e6) ?? p50(x.stock);
    const ours = numOrNull(x.ours_ms_per_token, 1e6) ?? p50(x.ours);
    return { gpu_kind: kind(x.gpu_kind), gpu_count: count(x.gpu_count), stock_ms: stock, ours_ms: ours, verdict: pick(x.verdict, VERDICTS), gpus_needed: count(x.gpus_needed), cents_per_hour: src === "their" ? cents(x.cents_per_hour) : null, source: src } as FitRow;
  });
  const kits = (Array.isArray(b.kits) ? b.kits : []).slice(0, MAX_ORDER_CHOICES).flatMap((k) => {
    const x = o(k);
    const gk = kind(x.gpu_kind);
    // A kit not made yet has no id: its row still says its state.
    const id = typeof x.kit_id === "string" && KIT_ID.test(x.kit_id) ? x.kit_id : null;
    if (gk === null) return [];
    const state = pick(x.state, KIT_STATES);
    // An added member, only with not_offered: a row of any other state reads exactly as before.
    const why = state === "not_offered" ? { not_offered_why: pick(x.not_offered_why, KIT_NOT_OFFERED_WHY) } : {};
    return [{ gpu_kind: gk, kit_id: id, state, gain_pct: numOrNull(x.confirmed_gain_pct, 100_000), ...why, ...readKitOffer(x) }];
  });
  return {
    target,
    best_fit: bk !== null && bc !== null ? { gpu_kind: bk, gpu_count: bc, reason: pick(bf.reason, FIT_REASONS) } : null,
    fit_table,
    cost: readCost(b.cost),
    ends_by: typeof b.ends_by === "string" && UTC.test(b.ends_by) ? b.ends_by : null,
    kits,
  };
}

/** Why a kit is not offered, as a person reads it. No price and no promise: RightNow acts next. */
const NOT_OFFERED_WORDS: Readonly<Record<(typeof KIT_NOT_OFFERED_WHY)[number], string>> = {
  kit_not_taken: "the result was read and no kit is sold for it",
  result_not_read: "the result could not be read for a kit",
};

const VERDICT_WORDS: Readonly<Record<FitRow["verdict"], string>> = {
  meets: "meets the target",
  within_reach: "within reach",
  out_of_reach: "out of reach",
  not_measured: "not measured",
  unknown: "unknown",
};

/** The run's money as a person reads it: Held, Charged (so far, while it runs) and Returned, each when it is known. */
function costRows(c: RunCost | null): [string, string | null][] {
  if (c === null) return [];
  return [["held", c.held_cents !== null ? usd(c.held_cents) : null],
    ["charged", c.charged_cents !== null ? `${usd(c.charged_cents)}${c.returned_cents === null ? " so far" : ""}` : null],
    ["returned", c.returned_cents !== null ? usd(c.returned_cents) : null]];
}

/** The run's one-job part as a person reads it: rows, then the fit table, one GPU type a line. */
export function runOneJobLines(j: RunOneJob, canPull = false, measured?: { at_load: number; gain_pct: number | null }, finished = false): {
  rows: [string, string | null][];
  table: { head: string[]; rows: (string | number | null)[][]; note?: string } | null;
} {
  // A listing can predate the comparison. Never borrow the requested load
  // or attribute a run-level measurement to multiple GPU choices.
  const gain = (pct: number | null) => pct === null ? ""
    : j.kits.length === 1 && measured?.gain_pct === pct ? `, gain ${pct}% ${atLoad(measured.at_load)}`
    : ", gain unconfirmed at this load";
  const rowsOut: [string, string | null][] = [
    ["target", j.target ? targetWords(j.target) : null],
    ["best fit", j.best_fit ? `${j.best_fit.gpu_count}x ${gpuName(j.best_fit.gpu_kind)}${j.best_fit.reason === "lowest_cost_meeting_target" ? " (the lowest cost that meets the target)" : j.best_fit.reason === "best_measured_no_target" ? " (the best measured)" : ""}` : null],
    [finished ? "deadline" : "ends by", j.ends_by ? utcWords(j.ends_by) : null],
    ...costRows(j.cost),
    ...j.kits.map((k): [string, string | null] => [`kit ${gpuName(k.gpu_kind)}`, k.state === "not_offered"
      ? `not offered${k.not_offered_why && k.not_offered_why !== "unknown" ? `, ${NOT_OFFERED_WORDS[k.not_offered_why]}` : ""}`
      : `${canPull && k.state === "locked" ? "ready to pull" : k.state.replace(/_/g, " ")}${gain(k.gain_pct)}`]),
  ];
  if (!j.fit_table.length) return { rows: rowsOut, table: null };
  // An unavailable rate is one fact for the whole table. A supplied zero is still a rate.
  const rates = j.fit_table.map(r => r.source === "their" && r.cents_per_hour !== null
    ? `${(r.cents_per_hour / 100).toFixed(2)} (yours)` : null);
  const showRates = rates.some(rate => rate !== null);
  const head = ["GPU", "stock ms a token", "ours", "verdict", "GPUs needed"];
  if (showRates) head.push("$ an hour");
  const rows = j.fit_table.map((r, i) => {
    const cells = [`${r.gpu_count ?? "?"}x ${gpuName(r.gpu_kind)}`, r.stock_ms, r.ours_ms, VERDICT_WORDS[r.verdict], r.gpus_needed];
    if (showRates) cells.push(rates[i] ?? null);
    return cells;
  });
  return { rows: rowsOut, table: { head, rows, ...(!showRates && { note: "Your hourly GPU cost is unavailable." }) } };
}
