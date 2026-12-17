import { CliError } from "../core/errors.ts";
import { VERSION } from "../core/version.ts";
import { COLUMNS, check, nowUtc, type Row, type Trace } from "./trace.ts";

/**
 * `rightnow trace metrics`: a trace with no change to the customer's serving at all. The engine's own Prometheus page
 * (vLLM's /metrics) is read twice, at the start and the end of a window; the counters' differences give how many
 * requests finished and how their prompt and answer lengths were spread. The rows are then drawn to match: that many
 * requests, arrivals spread at the measured rate (synthetic, and the trace says so), lengths drawn from the measured
 * histograms, cached tokens from the engine's prefix cache hit share. No request is touched and nothing is sent.
 */

export type Samples = Map<string, number>;

/** Prometheus text format, summed over every label set but `le`: `name{le="x"}` keys for buckets, `name` otherwise. */
export function parseProm(text: string): Samples {
  const out: Samples = new Map();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{([^}]*)\})?\s+([^\s]+)/.exec(line);
    if (!m) continue;
    const value = Number(m[4]);
    if (!Number.isFinite(value)) continue;
    const le = m[3] ? /(?:^|,)\s*le="([^"]*)"/.exec(m[3])?.[1] : undefined;
    const k = le === undefined ? m[1]! : `${m[1]}{le="${le}"}`;
    out.set(k, (out.get(k) ?? 0) + value);
  }
  return out;
}

export interface Bucket {
  le: number;
  count: number;
}

/** The window's histogram: per-bucket counts (not cumulative) from two cumulative scrapes. */
export function histogramDelta(a: Samples, b: Samples, name: string): Bucket[] {
  const bounds: number[] = [];
  for (const k of b.keys()) {
    const m = new RegExp(`^${name.replace(/[:]/g, "[:]")}_bucket\\{le="([^"]+)"\\}$`).exec(k);
    if (m) bounds.push(m[1] === "+Inf" ? Infinity : Number(m[1]));
  }
  bounds.sort((x, y) => x - y);
  const cum = bounds.map((le) => {
    const key = `${name}_bucket{le="${le === Infinity ? "+Inf" : fmtLe(le, b, name)}"}`;
    return Math.max(0, (b.get(key) ?? 0) - (a.get(key) ?? 0));
  });
  return bounds.map((le, i) => ({ le, count: Math.max(0, cum[i]! - (i > 0 ? cum[i - 1]! : 0)) }));
}

/** Bucket labels keep the engine's own spelling (1.0 vs 1), so find the key that parses to the bound. */
function fmtLe(le: number, s: Samples, name: string): string {
  for (const k of s.keys()) {
    const m = new RegExp(`^${name.replace(/[:]/g, "[:]")}_bucket\\{le="([^"]+)"\\}$`).exec(k);
    if (m && Number(m[1]) === le) return m[1]!;
  }
  return String(le);
}

export interface Window {
  seconds: number;
  before: Samples;
  after: Samples;
}

const NAMES = {
  vllm: {
    finished: "vllm:request_success_total",
    prompt: "vllm:request_prompt_tokens",
    gen: "vllm:request_generation_tokens",
    hits: "vllm:prefix_cache_hits_total",
    queries: "vllm:prefix_cache_queries_total",
  },
};

export function synthesize(w: Window, rand: () => number = Math.random): Trace {
  const n = NAMES.vllm;
  const delta = (k: string) => Math.max(0, (w.after.get(k) ?? 0) - (w.before.get(k) ?? 0));
  let requests = Math.round(delta(n.finished));
  if (requests === 0) requests = Math.round(delta(`${n.prompt}_count`));
  if (!w.after.has(`${n.prompt}_count`) && !w.after.has(n.finished)) {
    throw new CliError("metrics_unknown", "This page does not look like vLLM's /metrics.", "refused", "Point --url at the engine's own metrics page, for example http://127.0.0.1:8000/metrics. SGLang comes later; use `rightnow trace import` meanwhile.");
  }
  if (requests === 0) {
    throw new CliError("metrics_idle", "No request finished during the window.", "refused", "Read a busier window, or a longer one with --seconds.");
  }
  if (requests > 1_000_000) requests = 1_000_000;
  const promptH = histogramDelta(w.before, w.after, n.prompt);
  const genH = histogramDelta(w.before, w.after, n.gen);
  const promptMean = delta(`${n.prompt}_sum`) / Math.max(1, delta(`${n.prompt}_count`));
  const genMean = delta(`${n.gen}_sum`) / Math.max(1, delta(`${n.gen}_count`));
  const queries = delta(n.queries);
  const hitShare = queries > 0 ? Math.min(1, delta(n.hits) / queries) : 0;
  const durMs = Math.round(w.seconds * 1000);
  const times = Array.from({ length: requests }, () => Math.floor(rand() * durMs)).sort((a, b) => a - b);
  const rows: Row[] = times.map((t) => {
    const input = Math.max(1, draw(promptH, promptMean, rand));
    const output = Math.max(1, draw(genH, genMean, rand));
    return [t, input, Math.min(input, Math.round(input * hitShare)), output, 1, 0, 0, 0];
  });
  return check({
    schema: "rightnow-trace.v1",
    source: "metrics",
    arrivals: "synthetic",
    counts: "engine",
    engine: "vllm",
    created_utc: nowUtc(),
    cli_version: VERSION,
    duration_s: w.seconds,
    columns: [...COLUMNS],
    rows,
  });
}

/** A length drawn from the window's histogram, uniform inside its bucket; the mean when the page had no buckets. */
function draw(h: Bucket[], mean: number, rand: () => number): number {
  const total = h.reduce((a, b) => a + b.count, 0);
  if (total === 0) return Math.round(Number.isFinite(mean) ? mean : 1);
  let x = rand() * total;
  for (let i = 0; i < h.length; i++) {
    const b = h[i]!;
    if (x < b.count) {
      const lo = i > 0 ? h[i - 1]!.le : 0;
      const hi = b.le === Infinity ? Math.max(lo * 2, mean, lo + 1) : b.le;
      return Math.round(lo + rand() * (hi - lo));
    }
    x -= b.count;
  }
  return Math.round(mean);
}

/**
 * Two reads of the engine's metrics page, `seconds` apart. Read only; the page is the engine's own. A stop from outside
 * (the MCP client cancelling the call) ends the watch at once, and nothing is written: a shorter window is not the one
 * asked for.
 */
export async function readWindow(url: string, seconds: number, onWait?: (s: number) => void, signal?: AbortSignal): Promise<Window> {
  const target = metricsUrl(url);
  const before = parseProm(await get(target));
  onWait?.(seconds);
  await pause(seconds * 1000, signal);
  const after = parseProm(await get(target));
  return { seconds, before, after };
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  const stopped = () => new CliError("trace_stopped", "The watch of the engine's metrics was stopped before it ended.", "failed", "Nothing was written. Run it again to watch the whole window.");
  return new Promise((done, fail) => {
    if (signal?.aborted) return fail(stopped());
    const onAbort = () => {
      clearTimeout(timer);
      fail(stopped());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      done();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function metricsUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new CliError("usage", "--url is not an address.", "usage", "For example http://127.0.0.1:8000/metrics");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new CliError("usage", "--url must start with http:// or https://.", "usage");
  if (u.username || u.password) throw new CliError("usage", "--url must not carry a user name or password.", "usage");
  return u.toString();
}

async function get(url: string): Promise<string> {
  let res: Response;
  try {
    // Never in Bun's request log (verbose false, as every request rightnow sends: api/client.ts).
    res = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "error", verbose: false });
  } catch {
    throw new CliError("metrics_unreachable", "The engine's metrics page did not answer.", "machine", "Check the engine is running and the address and port are right.");
  }
  if (!res.ok) throw new CliError("metrics_unreachable", `The engine's metrics page answered ${res.status}.`, "machine");
  const text = await res.text();
  if (text.length > 50_000_000) throw new CliError("metrics_too_big", "The metrics page is larger than 50 MB.", "refused");
  return text;
}
