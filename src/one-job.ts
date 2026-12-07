import { readFileSync } from "node:fs";
import { num, str, type Parsed } from "./core/args.ts";
import { CliError, usage } from "./core/errors.ts";
import { pathArg } from "./core/files.ts";

/**
 * The one job (RightNow's one-job order contract, v1): "reach this latency, on one of these GPUs, tell me the best fit".
 * An order may carry a target (ms a token at a load), up to four candidate GPU kinds, and the person's own numbers as
 * "Yours today" (a rightnow-bench.v1 record, never called stock, never used for a price). The answer gives each
 * candidate a level (instant, assisted, not_yet) and a free fit verdict, and the quote as breakdown lines.
 *
 * Every member here is RightNow's closed words, ids and numbers, read as such: anything else is dropped or "unknown".
 * The new request members open behind one switch on RightNow's side; until then it refuses them, and the CLI says so
 * with the one-GPU line that works today (one_job_closed).
 */

const GPU_KIND = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const MAX_CANDIDATES = 4;
const MAX_GPUS = 64;
const MAX_LOADS = 8;

export interface Candidate {
  gpu_kind: string;
  gpu_count: number;
}

export interface Target {
  metric: "ms_per_token";
  value: number;
  at_load: number;
}

/**
 * --gpu as one kind or several: "b200", "b200,h200" (each with --count), or "b200:1,h200:2". Each kind once, at most
 * four. One kind with no target and no Yours today is today's order, sent as gpu_kind and gpu_count.
 */
export function candidatesOf(gpuArg: string, count: number | undefined): Candidate[] {
  const parts = gpuArg.split(",").map((x) => x.trim().toLowerCase()).filter((x) => x !== "");
  if (parts.length === 0 || parts.length > MAX_CANDIDATES) throw usage(`--gpu takes one to ${MAX_CANDIDATES} GPU types, comma separated, such as b200,h200.`);
  const out: Candidate[] = [];
  for (const part of parts) {
    const [kind, c] = part.split(":");
    if (!kind || !GPU_KIND.test(kind)) throw usage("--gpu takes GPU types as RightNow names them, such as b200, or b200:2 with its count.");
    const n = c !== undefined ? Number(c) : count;
    if (n === undefined || !Number.isInteger(n) || n < 1 || n > MAX_GPUS) throw usage("Each GPU type needs a count: --count N, or kind:N in --gpu.", "Such as --gpu b200,h200 --count 1, or --gpu b200:1,h200:2.");
    if (out.some((x) => x.gpu_kind === kind)) throw usage(`--gpu names ${kind} twice.`);
    out.push({ gpu_kind: kind, gpu_count: n });
  }
  return out;
}

/**
 * --target-ms with --at-load: the target is ms a token at a load, an input and a stop rule, never a promise. It is read
 * to a thousandth of a ms, so the line that asks for it again (check's next) is one an MCP host passes as it is.
 */
export function targetOf(p: Parsed): Target | null {
  const value = num(p, "target-ms", 0.1, 10_000);
  const load = num(p, "at-load", 1, 256);
  if (value === undefined && load === undefined) return null;
  if (value === undefined || load === undefined || !Number.isInteger(load)) {
    throw usage("--target-ms and --at-load go together: the ms a token to reach, at how many requests at once.", "Such as --target-ms 12 --at-load 8.");
  }
  return { metric: "ms_per_token", value: Math.round(value * 1000) / 1000, at_load: load };
}

const numOrNull = (v: unknown, max = 1e9): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
const pct = (v: unknown): { p50: number | null; p90: number | null; p99: number | null } => {
  const o = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  return { p50: numOrNull(o.p50), p90: numOrNull(o.p90), p99: numOrNull(o.p99) };
};

/**
 * Yours today: the bench file the person measured with their yes, as the order's yours_today record. Numbers and closed
 * words only, at most eight loads. The GPUs it ran on are the ones serving today (--today-gpu, else the first candidate).
 */
/** The engines RightNow names in Yours today; any other engine is "other". */
const BENCH_ENGINES = ["vllm", "sglang", "tensorrt_llm"] as const;
const ENGINE_VERSION = /^[0-9A-Za-z._+-]{1,40}$/;

export function yoursTodayOf(file: string, today: Candidate, engine: string | undefined, engineVersion: string | undefined): Record<string, unknown> {
  // RightNow keeps Yours today with the engine and its version it was measured on (both required): what detect reads.
  if (engine === undefined || engineVersion === undefined || !ENGINE_VERSION.test(engineVersion)) {
    throw usage("--yours-today needs the engine it was measured on: --engine and --engine-version, as rightnow detect reads them.", "Such as --engine vllm --engine-version 0.11.0.");
  }
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(readFileSync(pathArg(file), "utf8")) as Record<string, unknown>;
  } catch {
    throw usage("--yours-today takes the file rightnow bench wrote with --out.", "Measure first, with the person's yes: rightnow bench --url ENGINE --model SERVED_NAME --out yours-today.json");
  }
  if (doc.schema !== "rightnow-bench.v1" || !Array.isArray(doc.loads)) throw usage("--yours-today takes a rightnow-bench.v1 file, as rightnow bench --out writes it.");
  const loads = (doc.loads as unknown[]).slice(0, MAX_LOADS).flatMap((l) => {
    const o = typeof l === "object" && l !== null ? (l as Record<string, unknown>) : {};
    const concurrency = numOrNull(o.concurrency, 4096);
    if (concurrency === null || !Number.isInteger(concurrency) || concurrency < 1) return [];
    const tok = typeof o.tok_s_per_user === "object" && o.tok_s_per_user !== null ? numOrNull((o.tok_s_per_user as Record<string, unknown>).p50) : null;
    return [{ concurrency, tok_s_per_user: tok, ms_per_token: pct(o.ms_per_token), ttft_ms: pct(o.ttft_ms), throughput_tok_s: numOrNull(o.throughput_tok_s) }];
  });
  if (loads.length === 0) throw usage("That bench file holds no load that ran.", "Measure again with the person's yes: rightnow bench --url ENGINE --model SERVED_NAME --out yours-today.json");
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
  const today = todayArg !== undefined ? candidatesOf(todayArg, count)[0]! : candidates[0]!;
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
export function askFlags(a: ReturnType<typeof oneJobAsk>, yoursTodayPath: string | undefined): Record<string, string | undefined> {
  const count = a.candidates[0]!.gpu_count;
  const one = a.candidates.every((c) => c.gpu_count === count);
  return {
    gpu: one ? a.candidates.map((c) => c.gpu_kind).join(",") : a.candidates.map((c) => `${c.gpu_kind}:${c.gpu_count}`).join(","),
    count: one ? String(count) : undefined,
    "target-ms": a.target ? String(a.target.value) : undefined,
    "at-load": a.target ? String(a.target.at_load) : undefined,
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
export const targetWords = (t: Target): string => `${t.value} ms a token at ${t.at_load} at once`;

/** The order ask's body: today's shape for one GPU and nothing new, else the one-job members. */
export function orderBody(base: Record<string, unknown>, a: ReturnType<typeof oneJobAsk>): Record<string, unknown> {
  if (!a.oneJob) return { ...base, gpu_kind: a.candidates[0]!.gpu_kind, gpu_count: a.candidates[0]!.gpu_count };
  return { ...base, candidates: a.candidates, ...(a.target ? { target: a.target } : {}), ...(a.yoursToday ? { yours_today: a.yoursToday } : {}) };
}

/**
 * RightNow's refusal of the one-job members while its switch is off (a 400 on the order routes), said as what to do today:
 * the same ask with one GPU type and no target.
 */
export function oneJobClosed(e: unknown, oneJob: boolean, todayLine: string): unknown {
  if (!oneJob || !(e instanceof CliError) || (e.code !== "order_invalid" && e.code !== "one_job_closed")) return e;
  return new CliError("one_job_closed", "RightNow does not take a target or several GPU types in one order yet.", "refused", `Nothing was asked. Ask for one GPU type with no target: ${todayLine}`);
}

// ---- the answer: each candidate's level, its free fit verdict, and the quote's lines.

export const LEVELS = ["instant", "assisted", "not_yet"] as const;
export const FIT_VERDICTS = ["fits", "tight", "does_not_fit", "unknown"] as const;
export const FIT_WHY = ["weights_fit", "kv_room_low", "weights_too_large", "size_unknown", "gpu_memory_unknown"] as const;
const LINE_KINDS = ["work_fee", "scout", "gpu_time", "test_endpoint", "kit"] as const;
const WORD = /^[a-z][a-z0-9_]{0,40}$/;

const pick = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" => (list.includes(v as T) ? (v as T) : "unknown");

export interface CandidateAnswer {
  gpu_kind: string | null;
  gpu_count: number | null;
  level: (typeof LEVELS)[number] | "unknown";
  fit: { verdict: (typeof FIT_VERDICTS)[number] | "unknown"; why: (typeof FIT_WHY)[number] | "unknown" | null };
  /** For a not_yet candidate: RightNow's closed reason, as a word. */
  not_yet: string | null;
}

export function readCandidates(v: unknown): CandidateAnswer[] | null {
  if (!Array.isArray(v)) return null;
  return v.slice(0, MAX_CANDIDATES).map((c) => {
    const o = typeof c === "object" && c !== null ? (c as Record<string, unknown>) : {};
    const f = typeof o.fit === "object" && o.fit !== null ? (o.fit as Record<string, unknown>) : {};
    const kind = typeof o.gpu_kind === "string" && GPU_KIND.test(o.gpu_kind) ? o.gpu_kind : null;
    const count = typeof o.gpu_count === "number" && Number.isInteger(o.gpu_count) && o.gpu_count > 0 && o.gpu_count <= MAX_GPUS ? o.gpu_count : null;
    const notYet = typeof o.not_yet === "string" && WORD.test(o.not_yet) ? o.not_yet : null;
    return { gpu_kind: kind, gpu_count: count, level: pick(o.level, LEVELS), fit: { verdict: pick(f.verdict, FIT_VERDICTS), why: f.why === undefined || f.why === null ? null : pick(f.why, FIT_WHY) }, not_yet: notYet };
  });
}

export interface QuoteLine {
  kind: (typeof LINE_KINDS)[number] | "unknown";
  gpu_kind: string | null;
  cents: number | null;
  optional: boolean;
  /** A kit line priced in bands by the confirmed gain: its lowest band's cents is cents, and this says more follow. */
  banded: boolean;
}

/** A time RightNow writes (ISO 8601, with or without its milliseconds, in UTC or with an offset), kept as it came. */
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

/** Why a quote carries no price, as RightNow names it (a closed word), or null. */
const UNPRICED = /^[a-z][a-z0-9_]{0,40}$/;

/**
 * quote v2 (optimization-quote.v2, the check's quote_v2): its lines as kind, the GPU a line is for and its cents. A work
 * fee carries cents, a scout, GPU time or test endpoint line its cap in cents_cap, a kit line its bands (the lowest
 * band's cents is shown, with "from"). A quote with no price row published carries unpriced and no lines: it says so.
 */
export function readQuoteLines(v: unknown): { lines: QuoteLine[]; hold_cents: number | null; unpriced: string | null; ends_by: string | null } | null {
  const q = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
  if (q === null) return null;
  const unpriced = typeof q.unpriced === "string" && UNPRICED.test(q.unpriced) ? q.unpriced : null;
  if (!Array.isArray(q.lines) && unpriced === null) return null;
  const lines = (Array.isArray(q.lines) ? q.lines : []).slice(0, 40).map((l) => {
    const o = typeof l === "object" && l !== null ? (l as Record<string, unknown>) : {};
    const bands = Array.isArray(o.bands) ? o.bands.map((b) => numOrNull((b as Record<string, unknown> | null)?.cents, 1e10)).filter((c): c is number => c !== null && Number.isInteger(c)) : [];
    const own = numOrNull(o.cents ?? o.cents_cap, 1e10);
    const cents = bands.length ? Math.min(...bands) : own !== null && Number.isInteger(own) ? own : null;
    return {
      kind: pick(o.kind, LINE_KINDS),
      gpu_kind: typeof o.gpu_kind === "string" && GPU_KIND.test(o.gpu_kind) ? o.gpu_kind : null,
      cents,
      optional: o.optional === true,
      banded: bands.length > 1,
    };
  });
  const hold = numOrNull(q.hold_cents, 1e10);
  const endsBy = typeof q.ends_by === "string" && TIME.test(q.ends_by) ? q.ends_by : null;
  return { lines, hold_cents: hold !== null && Number.isInteger(hold) ? hold : null, unpriced, ends_by: endsBy };
}

/** A time as a person reads it: its date and minute in UTC. */
const utcWords = (t: string): string => {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? t : `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
};

const LEVEL_WORDS: Readonly<Record<CandidateAnswer["level"], string>> = {
  instant: "Instant",
  assisted: "Assisted (our agents run it)",
  not_yet: "Not yet",
  unknown: "unknown",
};

const LINE_WORDS: Readonly<Record<QuoteLine["kind"], string>> = {
  work_fee: "work fee (not refundable)",
  scout: "scout, up to",
  gpu_time: "GPU time, up to",
  test_endpoint: "test endpoint, up to",
  kit: "kit, second payment",
  unknown: "other",
};

/** A GPU type as a person reads it: its kind in capitals (b200 is B200). The JSON keeps RightNow's own kind. */
const gpuName = (kind: string | null): string => (kind === null ? "?" : kind.toUpperCase());

const usd = (cents: number | null): string => (cents === null ? "price not set yet" : `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/**
 * A not_yet reason as a person reads it. The JSON keeps RightNow's word, and a word not named here reads as itself.
 * unreadable: the Hub did not answer for this name. listing_unread: the Hub's file list did not read whole. size_unknown:
 * the Hub states no parameter count.
 */
const NOT_YET_WORDS: Readonly<Record<string, string>> = {
  unreadable: "the model did not read on Hugging Face",
  listing_unread: "the Hub's file list did not read whole, check again",
  size_unknown: "the Hub states no parameter count",
};

/** The candidates and the quote's lines as aligned rows a person reads: one GPU type a row, one price a row. */
export function oneJobRows(cands: CandidateAnswer[] | null, quote: ReturnType<typeof readQuoteLines>): [string, string][] {
  const rows: [string, string][] = [];
  for (const c of cands ?? []) {
    // The verdict as a person says it: "fits", "a tight fit", "does not fit".
    const fit = c.fit.verdict === "unknown" ? "" : `, ${c.fit.verdict === "tight" ? "a tight fit" : c.fit.verdict.replace(/_/g, " ")}`;
    const why = c.level === "not_yet" && c.not_yet ? ` (${NOT_YET_WORDS[c.not_yet] ?? c.not_yet.replace(/_/g, " ")})` : "";
    rows.push([`${c.gpu_count ?? "?"}x ${gpuName(c.gpu_kind)}`, `${LEVEL_WORDS[c.level]}${why}${fit}`]);
  }
  if (quote?.unpriced) rows.push(["price", `not set yet (${quote.unpriced.replace(/_/g, " ")})`]);
  for (const l of quote?.lines ?? []) {
    rows.push([`${LINE_WORDS[l.kind]}${l.gpu_kind ? ` ${gpuName(l.gpu_kind)}` : ""}`, `${l.banded ? "from " : ""}${usd(l.cents)}${l.banded ? ", by the measured gain" : ""}${l.optional ? " (only if you open it)" : ""}`]);
  }
  if (quote && quote.hold_cents !== null) rows.push(["held at Pay", `${usd(quote.hold_cents)} (the unused part returns)`]);
  if (quote?.ends_by) rows.push(["ends by", utcWords(quote.ends_by)]);
  return rows;
}

// ---- the run read's one-job members (optimization-run-detail.v2): present only once RightNow's switch is on.

const VERDICTS = ["meets", "within_reach", "out_of_reach", "not_measured"] as const;
const FIT_REASONS = ["lowest_cost_meeting_target", "best_measured_no_target"] as const;
const KIT_STATES = ["locked", "payment_pending", "ready"] as const;
const KIT_ID = /^[A-Za-z0-9_-]{1,64}$/;
const UTC = TIME;

export interface FitRow {
  gpu_kind: string | null;
  gpu_count: number | null;
  stock_ms: number | null;
  ours_ms: number | null;
  verdict: (typeof VERDICTS)[number] | "unknown";
  gpus_needed: number | null;
  cents_per_hour: number | null;
  source: "their" | "default" | "unknown";
}

/** A GPU line's stage, the bill's own words. */
export const COST_STAGES = ["scout", "optimize", "confirm", "test_endpoint"] as const;

/**
 * The run's cost from its hold (2.6.2): the work fee, the whole hold (the fee and the GPU time's cap), the GPU time used
 * so far or in all, and what went back (null until the hold is settled). Each GPU line is a stage's own time, never a rate.
 */
export interface RunCost {
  work_fee_cents: number | null;
  held_cents: number | null;
  used_cents: number | null;
  returned_cents: number | null;
  gpu: { stage: (typeof COST_STAGES)[number] | "unknown"; gpu_kind: string; count: number; seconds: number; cents: number }[];
}

export interface RunOneJob {
  target: Target | null;
  best_fit: { gpu_kind: string; gpu_count: number; reason: (typeof FIT_REASONS)[number] | "unknown" } | null;
  fit_table: FitRow[];
  cost: RunCost | null;
  ends_by: string | null;
  kits: { gpu_kind: string; kit_id: string | null; state: (typeof KIT_STATES)[number] | "unknown"; gain_pct: number | null; cents: number | null }[];
}

const o = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const kind = (v: unknown): string | null => (typeof v === "string" && GPU_KIND.test(v) ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 && v <= MAX_GPUS ? v : null);
const cents = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1e10 ? v : null);
const p50 = (v: unknown): number | null => numOrNull(o(o(v).ms_per_token).p50, 1e6);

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
  const fit_table = (Array.isArray(b.fit_table) ? b.fit_table : []).slice(0, MAX_CANDIDATES).map((r) => {
    const x = o(r);
    const src = x.cents_per_hour_source === "their" || x.cents_per_hour_source === "default" ? x.cents_per_hour_source : "unknown";
    // The detail sends its readings flat (stock_ms_per_token, ours_ms_per_token); a nested reading is read too.
    const stock = numOrNull(x.stock_ms_per_token, 1e6) ?? p50(x.stock);
    const ours = numOrNull(x.ours_ms_per_token, 1e6) ?? p50(x.ours);
    return { gpu_kind: kind(x.gpu_kind), gpu_count: count(x.gpu_count), stock_ms: stock, ours_ms: ours, verdict: pick(x.verdict, VERDICTS), gpus_needed: count(x.gpus_needed), cents_per_hour: cents(x.cents_per_hour), source: src } as FitRow;
  });
  const c = b.cost === undefined || b.cost === null ? null : o(b.cost);
  const kits = (Array.isArray(b.kits) ? b.kits : []).slice(0, MAX_CANDIDATES).flatMap((k) => {
    const x = o(k);
    const gk = kind(x.gpu_kind);
    // A kit not made yet has no id: its row still says its state.
    const id = typeof x.kit_id === "string" && KIT_ID.test(x.kit_id) ? x.kit_id : null;
    if (gk === null) return [];
    const band = o(x.band);
    return [{ gpu_kind: gk, kit_id: id, state: pick(x.state, KIT_STATES), gain_pct: numOrNull(band.gain_pct, 1000), cents: cents(band.cents) }];
  });
  return {
    target,
    best_fit: bk !== null && bc !== null ? { gpu_kind: bk, gpu_count: bc, reason: pick(bf.reason, FIT_REASONS) } : null,
    fit_table,
    cost: c === null ? null : {
      work_fee_cents: cents(c.work_fee_cents), held_cents: cents(c.held_cents), used_cents: cents(c.used_cents), returned_cents: cents(c.returned_cents),
      gpu: (Array.isArray(c.gpu) ? c.gpu : []).slice(0, 64).flatMap((g) => {
        const x = o(g);
        const gk = kind(x.gpu_kind);
        const n = count(x.count);
        const s = typeof x.seconds === "number" && Number.isInteger(x.seconds) && x.seconds >= 0 && x.seconds <= 1e9 ? x.seconds : null;
        const at = cents(x.cents);
        return gk !== null && n !== null && s !== null && at !== null ? [{ stage: pick(x.stage, COST_STAGES), gpu_kind: gk, count: n, seconds: s, cents: at }] : [];
      }),
    },
    ends_by: typeof b.ends_by === "string" && UTC.test(b.ends_by) ? b.ends_by : null,
    kits,
  };
}

const VERDICT_WORDS: Readonly<Record<FitRow["verdict"], string>> = {
  meets: "meets the target",
  within_reach: "within reach",
  out_of_reach: "out of reach",
  not_measured: "not measured",
  unknown: "unknown",
};

/**
 * The cost as a person reads it: the work fee on its own line, then the GPU time against its own cap (the hold less the
 * fee), never against the whole hold, which holds the fee too. What went back shows once the hold is settled.
 */
function costRows(c: RunCost | null): [string, string | null][] {
  if (c === null) return [];
  const fee = c.work_fee_cents;
  const cap = c.held_cents !== null && fee !== null && c.held_cents >= fee ? c.held_cents - fee : null;
  const gpu = c.used_cents === null ? null
    : `${usd(c.used_cents)} used${cap !== null ? ` of ${usd(cap)} held` : ""}${c.returned_cents !== null ? `, ${usd(c.returned_cents)} returned` : ""}`;
  return [["work fee", fee !== null ? usd(fee) : null], ["GPU time", gpu]];
}

/** The run's one-job part as a person reads it: rows, then the fit table, one GPU type a line. */
export function runOneJobLines(j: RunOneJob): { rows: [string, string | null][]; table: { head: string[]; rows: (string | number | null)[][] } | null } {
  const rowsOut: [string, string | null][] = [
    ["target", j.target ? targetWords(j.target) : null],
    ["best fit", j.best_fit ? `${j.best_fit.gpu_count}x ${gpuName(j.best_fit.gpu_kind)}${j.best_fit.reason === "lowest_cost_meeting_target" ? " (the lowest cost that meets the target)" : j.best_fit.reason === "best_measured_no_target" ? " (the best measured)" : ""}` : null],
    ["ends by", j.ends_by ? utcWords(j.ends_by) : null],
    ...costRows(j.cost),
    ...j.kits.map((k): [string, string | null] => [`kit ${gpuName(k.gpu_kind)}`, `${k.state.replace(/_/g, " ")}${k.gain_pct !== null ? `, gain ${k.gain_pct}%` : ""}${k.cents !== null ? `, ${usd(k.cents)}` : ""}`]),
  ];
  const table = j.fit_table.length
    ? {
        head: ["GPU", "stock ms a token", "ours", "verdict", "GPUs needed", "$ an hour"],
        rows: j.fit_table.map((r) => [`${r.gpu_count ?? "?"}x ${gpuName(r.gpu_kind)}`, r.stock_ms, r.ours_ms, VERDICT_WORDS[r.verdict], r.gpus_needed, r.cents_per_hour === null ? null : `${(r.cents_per_hour / 100).toFixed(2)}${r.source === "their" ? " (yours)" : ""}`]),
      }
    : null;
  return { rows: rowsOut, table };
}
