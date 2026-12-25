import { CliError } from "../core/errors.ts";
import { VERSION } from "../core/version.ts";
import { COLUMNS, MAX_ROWS, check, nowUtc, requireActiveTrace, type Row, type Trace } from "./trace.ts";

/**
 * `rightnow trace metrics`: a trace with no change to the customer's serving at all. The engine's own Prometheus page
 * (vLLM's /metrics) is read twice, at the start and the end of a window; the counters' differences give how many
 * requests finished and how their prompt and answer lengths were spread. The rows are then drawn to match: that many
 * requests, synthetic arrival times inside the requested window and lengths from a histogram or a mean. The two
 * snapshots cannot recover individual requests, correlation, traffic offered to the server or actual arrival times.
 */

export type Samples = Map<string, number>;

// Pair counters before combining series. Local label sets never enter a trace or a diagnostic.
type Counter = { source: string; value: number };
type Series = Map<string, Map<string, Counter>>;
const series = new WeakMap<Samples, Series>();

/** Prometheus text format, summed over every label set but `le`. */
export function parseProm(text: string): Samples {
  const out: Samples = new Map();
  const groups: Series = new Map();
  series.set(out, groups);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const m = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{((?:[^"}]|"(?:\\.|[^"\\])*")*)\})?\s+([^\s]+)/.exec(line);
    if (!m) continue;
    const value = Number(m[3]);
    if (!Number.isFinite(value) && !tracked.has(m[1]!)) continue;
    const labels = [...(m[2] ?? "").matchAll(/([a-zA-Z_]\w*)\s*=\s*("(?:\\.|[^"\\])*")/g)].map(l => l[1] + "=" + l[2]);
    const le = labels.find(l => l.startsWith('le="'));
    const key = le ? `${m[1]}{${le}}` : m[1]!;
    out.set(key, (out.get(key) ?? 0) + value);
    if (!tracked.has(m[1]!)) continue;
    const dimensions = labels.filter(l => l !== le).sort();
    const id = dimensions.join(",");
    const source = key === NAMES.vllm.finished
      ? dimensions.filter(l => !/^(?:finish_reason|finished_reason|reason)=/.test(l)).join(",") : id;
    const counters = groups.get(key) ?? new Map<string, Counter>();
    counters.set(id, { source, value: counters.has(id) ? NaN : value });
    groups.set(key, counters);
  }
  return out;
}

type Gap = "missing" | "reset" | "changed" | "new" | "invalid";
type Step = { start: number; count: number; added: number };
type Change = { total: number; by: Map<string, Step>; partial: boolean };

function counters(s: Samples, key: string): Map<string, Counter> {
  return series.get(s)?.get(key) ?? new Map([["", { source: "", value: s.get(key)! }]]);
}

function delta(a: Samples, b: Samples, key: string, other = key): Change | Gap {
  const start = a.get(key), end = b.get(other);
  if (end === undefined) return "missing";
  const valid = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (!valid(end) || (start !== undefined && !valid(start))) return "invalid";
  const left = start === undefined ? new Map<string, Counter>() : counters(a, key);
  const right = counters(b, other);
  for (const id of left.keys()) if (!right.has(id)) return "changed";
  const partial = right.size > left.size;
  if (partial && key !== NAMES.vllm.finished) return "new";
  const by = new Map<string, Step>();
  let total = 0;
  for (const [id, { source, value }] of right) {
    const old = left.get(id)?.value;
    if (!valid(value) || (old !== undefined && !valid(old))) return "invalid";
    const step = by.get(source) ?? { start: 0, count: 0, added: 0 };
    if (old === undefined) {
      // A new reason has no initial reading. Only its upper bound is known.
      step.added += value;
    } else {
      if (value < old) return "reset";
      step.start += old;
      step.count += value - old;
      total += value - old;
    }
    by.set(source, step);
  }
  return { total, by, partial };
}

function match(a: Change, b: Change, test = (_x: Step, _y: Step) => true): boolean {
  if (a.by.size !== b.by.size) return false;
  for (const [id, x] of a.by) {
    const y = b.by.get(id);
    if (!y || !test(x, y)) return false;
  }
  return true;
}

export interface Bucket {
  le: number;
  count: number;
}

/** Match numeric bounds even when the two pages spell a bound differently. */
function bounds(s: Samples, name: string): Map<number, string> {
  const result = new Map<number, string>();
  const prefix = `${name}_bucket{le="`;
  for (const key of s.keys()) {
    if (!key.startsWith(prefix)) continue;
    const raw = key.slice(prefix.length, -2);
    const le = raw === "+Inf" ? Infinity : Number(raw);
    if (!raw || (raw !== "+Inf" && (!Number.isFinite(le) || le < 0)) || result.has(le)) result.set(NaN, key);
    result.set(le, key);
  }
  return result;
}

/** Discard the whole distribution if its shape changed. The mean has separate counters. */
export function histogramDelta(a: Samples, b: Samples, name: string): Bucket[] {
  const first = bounds(a, name), last = bounds(b, name);
  if (first.size !== last.size || !first.has(Infinity) || first.has(NaN) || last.has(NaN)) return [];
  const counts = delta(a, b, name + "_count"), sums = delta(a, b, name + "_sum");
  if (typeof counts === "string" || typeof sums === "string" || !match(counts, sums)) return [];
  const buckets: Bucket[] = [];
  const range = new Map<string, { low: number; high: number }>();
  let previous: Change | undefined, lo = 0;
  for (const le of [...first.keys()].sort((x, y) => x - y)) {
    const other = last.get(le);
    if (!other) return [];
    const current = delta(a, b, first.get(le)!, other);
    if (typeof current === "string" || !match(counts, current)) return [];
    // A complete bound for each source, with a possible integer token sum for that source.
    for (const [id, step] of current.by) {
      const prev = previous?.by.get(id);
      const n = step.count - (prev?.count ?? 0);
      if (step.start < (prev?.start ?? 0) || n < 0 || (n && lo > Math.floor(le))) return [];
      const r = range.get(id) ?? { low: 0, high: 0 };
      if (n) {
        r.low += lo * n;
        r.high += Math.floor(le) * n;
      }
      range.set(id, r);
      if (le === Infinity) {
        const count = counts.by.get(id)!, sum = sums.by.get(id)!.count;
        if (step.start !== count.start || step.count !== count.count || sum < r.low || sum > r.high) return [];
      }
    }
    buckets.push({ le, count: current.total - (previous?.total ?? 0) });
    previous = current;
    lo = Math.floor(le) + 1;
  }
  return buckets;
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

const tracked = new Set(Object.values(NAMES).flatMap(({ finished, hits, queries, prompt, gen }) => [
  finished, hits, queries, ...[prompt, gen].flatMap(k => [k + "_sum", k + "_count", k + "_bucket"]),
]));

function unavailable(reason: Gap | "totals" | "sources"): never {
  const messages = {
    missing: "A counter needed for the request count or token lengths is missing.",
    new: "A counter needed for this trace appeared after the first reading.",
    changed: "A counter series disappeared during the measurement.",
    reset: "An engine counter decreased during the measurement.",
    invalid: "The engine reported an invalid request or token counter.",
    totals: "The request, input and output counts disagree.",
    sources: "The counters disagree for one or more sources.",
  };
  throw new CliError("metrics_unknown", messages[reason], "refused",
    "Measure a fresh window with the same engine and complete input and output counters. You can also import a request log with rightnow trace import.",
    { data: { reason } });
}

export function synthesize(w: Window, rand: () => number = Math.random): Trace {
  return synthesizeWindow(w, rand).trace;
}

/** The local explanation stays outside the v1 trace and its digest. */
export function synthesizeWindow(w: Window, rand: () => number = Math.random) {
  const { before, after } = w;
  const n = NAMES.vllm;
  const change = (key: string) => delta(before, after, key);
  const required = (key: string) => {
    const d = change(key);
    return typeof d === "string" ? unavailable(d) : d;
  };
  const present = (k: string) => before.has(k) || after.has(k);
  if (!present(n.finished) && !present(n.prompt + "_count")) {
    throw notMetrics();
  }
  const done = present(n.finished) ? required(n.finished) : undefined;
  const paired = !done || done.partial;
  const requests = paired ? required(n.prompt + "_count").total : done.total;
  if (requests > MAX_ROWS) {
    throw new CliError("trace_too_many", "More requests finished than one trace can hold.", "refused",
      "Watch a shorter window with fewer --seconds, or import a shorter request log.", { data: { requests, max_rows: MAX_ROWS } });
  }
  if (requests === 0) {
    if (done?.total) unavailable("totals");
    for (const name of [n.prompt, n.gen]) {
      if ((paired || present(name + "_count")) && required(name + "_count").total !== 0) unavailable("totals");
      if (present(name + "_sum") && required(name + "_sum").total !== 0) unavailable("totals");
    }
    throw new CliError("metrics_idle", "No request finished during the window.", "refused", "Read a busier window, or a longer one with --seconds.");
  }
  const counts = required(n.prompt + "_count"), outputs = required(n.gen + "_count");
  if (counts.total !== requests || outputs.total !== requests) unavailable("totals");
  if (!match(counts, outputs, (x, y) => x.count === y.count)) unavailable("sources");
  if (done) {
    // An unlabelled total can confirm the whole window, never individual sources.
    const aggregate = (d: Change) => d.by.size === 1 && d.by.has("");
    if (aggregate(done) || aggregate(counts)) {
      const upper = after.get(n.finished)! - (before.get(n.finished) ?? 0);
      if (done.total > requests || upper < requests) unavailable("totals");
    } else if (!match(counts, done, (c, d) => d.count <= c.count && c.count <= d.count + d.added)) {
      unavailable("sources");
    }
  }
  function lengths(name: string) {
    const sums = required(name + "_sum");
    if (!match(counts, sums, (c, s) => c.count > 0 || s.count === 0)) unavailable("sources");
    const mean = sums.total / requests;
    const buckets = histogramDelta(before, after, name);
    const matched = buckets.length > 1;
    const supplied = [before, after].some(s => [...s.keys()].some(k => k.startsWith(name + "_bucket")));
    const method = matched ? "histogram" : supplied ? "mean_without_matching_buckets" : "mean";
    return { method, sample: () => mean === 0 ? 0 : matched ? draw(buckets, mean, rand) : Math.round(mean) };
  }
  const input = lengths(n.prompt), output = lengths(n.gen);
  const hits = change(n.hits), queries = change(n.queries);
  const share = typeof hits !== "string" && typeof queries !== "string" && queries.total > 0 && match(counts, hits) &&
    match(hits, queries, (h, q) => h.count <= q.count && h.start <= q.start) ? hits.total / queries.total : null;

  const metrics = {
    requests_from: paired ? "paired_token_counts" : "finished",
    input_lengths: input.method, output_lengths: output.method, cache_hit_share: share,
  };
  const durMs = Math.round(w.seconds * 1000);
  const times = Array.from({ length: requests }, () => Math.floor(rand() * durMs)).sort((a, b) => a - b);
  const rows: Row[] = times.map((t) => {
    const tokens = input.sample();
    return [t, tokens, Math.round(tokens * (share ?? 0)), output.sample(), 1, 0, 0, 0];
  });
  const trace = check({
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
  return { trace, metrics };
}

/** A length drawn from the window's histogram, uniform inside its bucket; the open tail is approximate. */
function draw(h: Bucket[], mean: number, rand: () => number): number {
  const total = h.reduce((a, b) => a + b.count, 0);
  let x = rand() * total;
  for (let i = 0; i < h.length; i++) {
    const b = h[i]!;
    if (x < b.count) {
      const lo = i > 0 ? Math.floor(h[i - 1]!.le) + 1 : b.le >= 1 && mean >= 1 ? 1 : 0;
      const hi = b.le === Infinity ? Math.max(lo * 2, mean, lo + 1) : b.le;
      return Math.floor(lo + rand() * (Math.floor(hi) - lo + 1));
    }
    x -= b.count;
  }
  return Math.round(mean);
}

/** The page answered, and it is no page of vLLM's figures. */
const notMetrics = (): CliError => new CliError("metrics_unknown", "This page does not look like vLLM's /metrics.", "refused", "Point --url at the engine's own metrics page.");
/** One of vLLM's own names at the start of a line: a figure, or its HELP or TYPE line, which stands there before the first request. */
const VLLM_LINE = /^[ \t]*(?:#[ \t]*(?:HELP|TYPE)[ \t]+)?vllm:/m;

/**
 * Two reads of the engine's metrics page, `seconds` apart. Read only; the page is the engine's own. A stop from outside
 * (the MCP client cancelling the call) ends the watch at once, and nothing is written: a shorter window is not the one
 * asked for. A first page without any of vLLM's names is refused before the wait: the second read could not mend it.
 */
export async function readWindow(url: string, seconds: number, onWait?: (s: number) => void, signal?: AbortSignal): Promise<Window> {
  const target = metricsUrl(url);
  const page = await get(target, signal);
  requireActiveTrace(signal);
  if (!VLLM_LINE.test(page)) throw notMetrics();
  const before = parseProm(page);
  onWait?.(seconds);
  await pause(seconds * 1000, signal);
  const after = parseProm(await get(target, signal));
  requireActiveTrace(signal);
  return { seconds, before, after };
}

async function pause(ms: number, signal?: AbortSignal): Promise<void> {
  requireActiveTrace(signal);
  await new Promise<void>((done) => {
    const onAbort = () => {
      clearTimeout(timer);
      done();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      done();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
  requireActiveTrace(signal);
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

async function get(url: string, stop?: AbortSignal): Promise<string> {
  requireActiveTrace(stop);
  const timeout = AbortSignal.timeout(15_000);
  const signal = stop ? AbortSignal.any([stop, timeout]) : timeout;
  try {
    // Never in Bun's request log (verbose false, as every request rightnow sends: api/client.ts).
    const res = await fetch(url, { signal, redirect: "error", verbose: false });
    if (!res.ok || signal.aborted) {
      void res.body?.cancel().catch(() => {});
      signal.throwIfAborted();
      if (res.status === 401 || res.status === 403) {
        throw new CliError("metrics_unreachable", `The engine's metrics page wants a key (${res.status}).`, "machine",
          "This command sends no key. Read the page where it needs none, or use trace record or trace import instead.");
      }
      throw new CliError("metrics_unreachable", `The engine's metrics page answered ${res.status}.`, "machine");
    }
    if (!res.body) return "";
    // Stop a pending body read even after the headers arrived. Count bytes as they arrive,
    // including decompressed responses whose transfer size can be much smaller.
    const reader = res.body.getReader();
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener("abort", cancel, { once: true });
    const decoder = new TextDecoder();
    let size = 0, text = "";
    try {
      for (;;) {
        const chunk = await reader.read();
        signal.throwIfAborted();
        if (chunk.done) return text + decoder.decode();
        size += chunk.value.byteLength;
        if (size > 50_000_000) {
          cancel();
          throw new CliError("metrics_too_big", "The metrics page is larger than 50 MB.", "refused");
        }
        text += decoder.decode(chunk.value, { stream: true });
      }
    } finally {
      signal.removeEventListener("abort", cancel);
      reader.releaseLock();
    }
  } catch (e) {
    requireActiveTrace(stop);
    if (e instanceof CliError) throw e;
    throw new CliError("metrics_unreachable", "Could not read the complete metrics page.", "machine",
      "Check the engine is running and the address and port are right.");
  }
}
