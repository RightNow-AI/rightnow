import { createHash } from "node:crypto";
import { CliError } from "../core/errors.ts";

/**
 * rightnow-trace.v1 (contracts/rightnow-trace.v1.schema.json): when each request arrived and how many tokens it
 * carried, as numbers only. This module is the CLI's own check of that contract, kept in step with the schema by
 * tests/trace.test.ts. A trace that fails it is never written.
 */

export const COLUMNS = ["t_ms", "input_tokens", "cached_tokens", "output_tokens", "stream", "session", "prefix_group", "prefix_tokens"] as const;
export type Row = [number, number, number, number, number, number, number, number];

export const SOURCES = ["import", "metrics", "record"] as const;
export const ARRIVALS = ["measured", "synthetic"] as const;
export const COUNTS = ["engine", "estimated"] as const;
export const ENGINES = ["vllm", "sglang", "other", "unknown"] as const;

export interface Trace {
  schema: "rightnow-trace.v1";
  source: (typeof SOURCES)[number];
  arrivals: (typeof ARRIVALS)[number];
  counts: (typeof COUNTS)[number];
  engine: (typeof ENGINES)[number];
  created_utc: string;
  cli_version: string;
  duration_s: number;
  columns: typeof COLUMNS;
  rows: Row[];
}

export const MAX_ROWS = 1_000_000;

/** Metadata from the saved trace. Rows are returned only on an explicit preview. */
export function traceFields(t: Trace) {
  return { schema: t.schema, source: t.source, arrivals: t.arrivals, counts: t.counts,
    engine: t.engine, created_utc: t.created_utc, cli_version: t.cli_version, duration_s: t.duration_s };
}

/** The digest that names one trace: over the whole trace as compact JSON, so how its file is laid out does not change it. */
export function traceSha256(t: Trace): string {
  return createHash("sha256").update(JSON.stringify(t), "utf8").digest("hex");
}

/** Import and metrics require a complete read. The recorder has its own rule for finishing pending replies. */
export function requireActiveTrace(signal?: AbortSignal): void {
  if (signal?.aborted) throw new CliError("trace_stopped", "Stopped before the trace was complete.", "failed",
    "Nothing was written. Ask before starting a new trace.");
}

const MAXES: readonly number[] = [2_678_400_000, 10_000_000, 10_000_000, 1_000_000, 1, 100_000_000, 100_000_000, 10_000_000];
const KEYS = ["schema", "source", "arrivals", "counts", "engine", "created_utc", "cli_version", "duration_s", "columns", "rows"];
const UTC = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/;
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]{1,20})?$/;

function refuse(message: string): CliError {
  return new CliError("trace_invalid", message, "refused", "A trace holds numbers and a few fixed words (timings, token counts, the kind of serving engine), never a prompt or an output: see contracts/rightnow-trace.v1.schema.json.");
}

/** Throws trace_invalid naming the first problem; never echoes a value it refused (it may be text). */
export function check(value: unknown): Trace {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw refuse("The trace is not a JSON object.");
  const o = value as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!KEYS.includes(k)) throw refuse(`The trace has a field the contract does not allow (${safeName(k)}).`);
  for (const k of KEYS) if (!(k in o)) throw refuse(`The trace has no "${k}".`);
  if (o.schema !== "rightnow-trace.v1") throw refuse('"schema" must be "rightnow-trace.v1".');
  if (!SOURCES.includes(o.source as never)) throw refuse('"source" must be import, metrics or record.');
  if (!ARRIVALS.includes(o.arrivals as never)) throw refuse('"arrivals" must be measured or synthetic.');
  if (!COUNTS.includes(o.counts as never)) throw refuse('"counts" must be engine or estimated.');
  if (!ENGINES.includes(o.engine as never)) throw refuse('"engine" must be vllm, sglang, other or unknown.');
  if (typeof o.created_utc !== "string" || !UTC.test(o.created_utc)) throw refuse('"created_utc" must be a UTC time like 2026-12-03T21:00:00Z.');
  if (typeof o.cli_version !== "string" || !SEMVER.test(o.cli_version)) throw refuse('"cli_version" must be a version like 0.1.0.');
  if (typeof o.duration_s !== "number" || !Number.isFinite(o.duration_s) || o.duration_s < 0 || o.duration_s > 2_678_400) {
    throw refuse('"duration_s" must be a number of seconds between 0 and 31 days.');
  }
  if (!Array.isArray(o.columns) || o.columns.length !== COLUMNS.length || o.columns.some((c, i) => c !== COLUMNS[i])) {
    throw refuse(`"columns" must be exactly ${JSON.stringify(COLUMNS)}.`);
  }
  if (!Array.isArray(o.rows) || o.rows.length === 0) throw refuse('"rows" must hold at least one request.');
  if (o.rows.length > MAX_ROWS) throw refuse(`"rows" holds more than ${MAX_ROWS.toLocaleString("en-US")} requests.`);
  let last = -1;
  for (let i = 0; i < o.rows.length; i++) {
    const r = o.rows[i];
    if (!Array.isArray(r) || r.length !== COLUMNS.length) throw refuse(`Row ${i + 1} must hold exactly ${COLUMNS.length} numbers.`);
    for (let c = 0; c < COLUMNS.length; c++) {
      const v = r[c];
      if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > MAXES[c]!) {
        throw refuse(`Row ${i + 1}, ${COLUMNS[c]}: must be a whole number from 0 to ${MAXES[c]!.toLocaleString("en-US")}.`);
      }
    }
    if (r[2] > r[1]) throw refuse(`Row ${i + 1}: cached_tokens is more than input_tokens.`);
    if (r[7] > r[1]) throw refuse(`Row ${i + 1}: prefix_tokens is more than input_tokens.`);
    if ((r[6] === 0) !== (r[7] === 0)) throw refuse(`Row ${i + 1}: prefix_group and prefix_tokens must both be 0 or both be set.`);
    if (r[0] < last) throw refuse(`Row ${i + 1} arrives before the row above it: rows must be sorted by t_ms.`);
    last = r[0];
  }
  return o as unknown as Trace;
}

/** A field name may itself be text a person typed: print only a safe, short form of it. */
function safeName(k: string): string {
  return /^[A-Za-z0-9_]{1,40}$/.test(k) ? `"${k}"` : "a field with an unusual name";
}

export interface Summary {
  requests: number;
  duration_s: number;
  /** Last retained arrival minus the first. This need not equal the trace duration. */
  arrival_span_ms: number;
  /** Rows per second across the trace duration only. Zero is a placeholder when unavailable. */
  rate_per_s: number;
  rate_available: boolean;
  input_tokens: Pcts;
  output_tokens: Pcts;
  /** Fraction of stored input tokens marked cached. Zero when there is no denominator. */
  cached_share: number;
  /** Rows where a cache count was unavailable and v1 stores zero. Unknown on a later read. */
  cache_defaulted: number | null;
  /** Share of stored stream bits set to 1, including defaults. */
  stream_share: number;
  /** Number of inserted stream flags (1 for import or metrics, 0 for record). A saved v1 trace does not carry this count. */
  stream_defaulted: number | null;
  sessions: number;
  prefix_groups: number;
}

export interface Pcts {
  p50: number;
  p90: number;
  p99: number;
  max: number;
}

export function pcts(values: number[]): Pcts {
  const s = [...values].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
  return { p50: at(0.5), p90: at(0.9), p99: at(0.99), max: s[s.length - 1] ?? 0 };
}

export function summarize(t: Trace, streamDefaulted: number | null = null, cacheDefaulted: number | null = null): Summary {
  const rate = t.duration_s > 0 ? t.rows.length / t.duration_s : 0;
  const input = t.rows.map((r) => r[1]);
  const inSum = input.reduce((a, b) => a + b, 0);
  const cached = t.rows.reduce((a, r) => a + r[2], 0);
  return {
    requests: t.rows.length,
    duration_s: t.duration_s,
    arrival_span_ms: t.rows[t.rows.length - 1]![0] - t.rows[0]![0],
    rate_per_s: Number.isFinite(rate) ? rate : 0,
    rate_available: Number.isFinite(rate) && rate > 0,
    input_tokens: pcts(input),
    output_tokens: pcts(t.rows.map((r) => r[3])),
    cached_share: inSum > 0 ? cached / inSum : 0,
    cache_defaulted: cacheDefaulted,
    stream_share: t.rows.reduce((sum, row) => sum + row[4], 0) / t.rows.length,
    stream_defaulted: streamDefaulted,
    sessions: new Set(t.rows.map((r) => r[5]).filter((s) => s !== 0)).size,
    prefix_groups: new Set(t.rows.map((r) => r[6]).filter((g) => g !== 0)).size,
  };
}

export function nowUtc(d = new Date()): string {
  return d.toISOString().replace(/\.[0-9]{3}Z$/, "Z");
}
