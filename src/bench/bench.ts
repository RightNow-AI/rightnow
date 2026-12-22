import { bool, num, only, req, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { event, fitHint, fmt, humanWaitLine, nextLine, nextStep, table, terminalWidth } from "../core/output.ts";
import { colourOn, marks, paintLines, type Marks } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import { nowUtc } from "../trace/trace.ts";
import { upstreamBase } from "../trace/record.ts";
import { freshOut, pathArg, writeOutFile } from "../core/files.ts";
import { comparisonLoads } from "../one-job.ts";
import { completionReader } from "./stream.ts";
import type { Command, Param } from "../commands.ts";

/**
 * `rightnow bench`: measure the serving speed the person's engine delivers as it runs now (the baseline a run is
 * measured against). It sends synthetic requests to an OpenAI-compatible completions engine from this machine, at
 * several loads of concurrency, and prints numbers only: first-token and end-to-end times, tokens a second per user,
 * and total throughput. The prompt is synthetic and random at its head, no prompt or answer text is ever kept, printed
 * or written, and the engine's address itself is not printed either: the result names it only as loopback, private or
 * public.
 */

/** A stream that sends no new byte for this long is timed out: the request is counted, never hung on. */
const READ_IDLE_MS = 60_000;

/** Words the synthetic prompt's random head is drawn from: distinctive, so a leak of prompt text is noticeable. */
export const RANDOM_WORDS = [
  "harbor", "quartz", "velvet", "orbit", "maple", "cipher", "lantern", "fjord", "bramble", "cobalt",
  "driftwood", "ember", "flint", "gable", "hollow", "ivory", "jasper", "kelp", "lichen", "marble",
  "nickel", "opal", "pumice", "quill", "ripple", "slate", "thistle", "umber", "vessel", "willow",
  "yarrow", "zephyr", "anvil", "basalt", "cinder", "dapple", "easel", "fathom", "garnet", "hazel",
  "ingot", "juniper", "kestrel", "loom", "mica", "nectar", "onyx", "petal",
];

/** The fixed common words the prompt's tail repeats (the classic common-word list), so every request shares its tail. */
export const COMMON_WORDS = [
  "the", "of", "and", "to", "in", "is", "it", "you", "that", "he", "was", "for", "on", "are", "as", "with", "his", "they", "at", "be",
  "this", "have", "from", "or", "one", "had", "by", "word", "but", "not", "what", "all", "were", "we", "when", "your", "can", "said", "there", "use",
  "an", "each", "which", "she", "do", "how", "their", "if", "will", "up", "other", "about", "out", "many", "then", "them", "these", "so", "some", "her",
  "would", "make", "like", "him", "into", "time", "has", "look", "two", "more", "write", "go", "see", "number", "no", "way", "could", "people", "my", "than",
  "first", "water", "been", "call", "who", "oil", "its", "now", "find", "long", "down", "day", "did", "get", "come", "made", "may", "part", "over", "new",
];

/** The prompt: 8 random words first (so no two requests share a prefix in the engine's cache), then the fixed list repeated. */
function makePrompt(inputTokens: number): string {
  const words: string[] = [];
  for (let i = 0; i < 8; i++) words.push(RANDOM_WORDS[Math.floor(Math.random() * RANDOM_WORDS.length)]!);
  for (let i = 0; words.length < inputTokens; i++) words.push(COMMON_WORDS[i % COMMON_WORDS.length]!);
  return words.join(" ");
}

/** Nearest-rank percentile of an already sorted list: rank = ceil(p/100 * N), 1-based. An empty list has none. */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.min(Math.max(Math.ceil((p / 100) * sorted.length), 1), sorted.length);
  return sorted[rank - 1]!;
}

/**
 * Where the engine sits, as one word (never the address itself): loopback (the 127/8 block, ::1, localhost), private
 * (the 10/8, 172.16/12 and 192.168/16 blocks, fc00::/7), else public.
 */
export function endpointWord(raw: string): "loopback" | "private" | "public" {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "public";
  }
  let h = u.hostname.toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  if (h === "localhost" || h.endsWith(".localhost")) return "loopback";
  // A URL canonicalizes an IPv4-mapped IPv6 address to two hexadecimal words.
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(h);
  if (mapped) {
    const hi = parseInt(mapped[1]!, 16), lo = parseInt(mapped[2]!, 16);
    h = [hi >>> 8, hi & 255, lo >>> 8, lo & 255].join(".");
  }
  if (h.includes(":")) {
    const m = /^([0-9a-f]{1,4})/i.exec(h);
    const n = m === null ? -1 : parseInt(m[1]!, 16);
    if (h === "::1") return "loopback";
    if (n >= 0xfc00 && n <= 0xfdff) return "private";
    return "public";
  }
  const parts = h.split(".");
  if (parts.length === 4 && parts.every((q) => /^[0-9]+$/.test(q) && Number(q) <= 255)) {
    const a = Number(parts[0]!);
    const b = Number(parts[1]!);
    if (a === 127) return "loopback";
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return "private";
    return "public";
  }
  return "public";
}

/**
 * The engine's key for --api-key-env: the value of the environment variable it names, sent only to the engine at --url
 * as its bearer and never printed. A RIGHTNOW_ variable holds RightNow's own sign-in, never an engine's key, so it is
 * refused before anything is read or sent.
 */
export function engineKey(p: Parsed): { keyEnv: string | undefined; apiKey: string | undefined } {
  const keyEnv = str(p, "api-key-env");
  if (keyEnv === undefined) return { keyEnv, apiKey: undefined };
  if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(keyEnv)) throw usage("--api-key-env takes the NAME of an environment variable, like ENGINE_API_KEY.");
  if (keyEnv.startsWith("RIGHTNOW_")) throw usage("--api-key-env names the engine's own key, never a RIGHTNOW_ variable.", "Name the variable that holds the key your engine takes, like ENGINE_API_KEY.");
  const v = process.env[keyEnv];
  if (v === undefined || v === "") throw usage(`The environment variable --api-key-env names is not set: ${keyEnv}.`);
  return { keyEnv, apiKey: v };
}

/**
 * --api-key-env as detect and bench take it: a terminal flag only (mcp false). A tool call could otherwise name any
 * variable of the person's shell and send its value to any address it names.
 */
export const API_KEY_ENV_PARAM: Param = {
  name: "api-key-env",
  type: "string",
  mcp: false,
  description: "The NAME of an environment variable that holds the engine's key, never a RIGHTNOW_ one. Its value is sent as the bearer token to --url only, and is never printed. A terminal flag: no tool call takes it.",
};

interface LoadResult {
  concurrency: number;
  requests: number;
  ok: number;
  errors: Record<string, number>;
  ttft_ms: { p50: number | null; p90: number | null; p99: number | null };
  e2e_ms: { p50: number | null; p90: number | null };
  tok_s_per_user: { p50: number | null; p10: number | null };
  /** The time between two tokens a user sees, per request, in ms: the unit an order's target is given in. */
  ms_per_token: { p50: number | null; p90: number | null; p99: number | null };
  throughput_tok_s: number;
}

interface BenchData {
  schema: "rightnow-bench.v1";
  version: string;
  model: string;
  endpoint: string;
  input_tokens: number;
  output_tokens: number;
  /** All measured requests completed with the requested fixed length. */
  exact_length: boolean;
  started_utc: string;
  loads: LoadResult[];
}

/** One request's end, as closed words only. A request stopped from outside is dropped: it is never a number. */
type Attempt =
  | { kind: "ok"; ttft_ms: number; e2e_ms: number; out_tokens: number; tok_s: number | null }
  | { kind: "error"; word: string }
  | { kind: "dropped" };

/**
 * One streamed completions request, timed before the fetch, at the first and last visible text, and at
 * the stream's end. Only numbers leave this function: times, a token count, or one closed error word. A response body
 * is never kept or echoed: its text is read only to know whether a chunk carried any, and dropped at once.
 */
async function oneRequest(o: { base: string; model: string; prompt: string; output: number; apiKey?: string; plain?: boolean; signal: AbortSignal }): Promise<Attempt> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (o.apiKey !== undefined) headers.authorization = `Bearer ${o.apiKey}`;
  const ac = new AbortController();
  if (o.signal.aborted) return { kind: "dropped" };
  let reader: Pick<ReadableStreamDefaultReader<Uint8Array>, "read" | "cancel" | "releaseLock"> | undefined;
  const onStop = () => {
    ac.abort();
    void reader?.cancel().catch(() => {});
  };
  const interrupted = (): Attempt => o.signal.aborted ? { kind: "dropped" } : { kind: "error", word: "timeout" };
  let timer = setTimeout(onStop, READ_IDLE_MS);
  o.signal.addEventListener("abort", onStop, { once: true });
  const t0 = performance.now();
  try {
    // A redirect is never followed: the key and the request go to the engine at --url and nowhere else, and never to
    // Bun's request log (verbose false, as every request rightnow sends: api/client.ts).
    const res = await fetch(`${o.base}/v1/completions`, {
      method: "POST",
      redirect: "error",
      verbose: false,
      headers,
      body: JSON.stringify({
        model: o.model,
        prompt: o.prompt,
        max_tokens: o.output,
        // vLLM and SGLang hold the answer to exactly this length; an engine that refuses the two (TGI) is asked plainly.
        ...(o.plain ? {} : { min_tokens: o.output, ignore_eos: true }),
        temperature: 0,
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal: ac.signal,
    });
    reader = res.body?.getReader();
    if (ac.signal.aborted) return interrupted();
    if (!res.ok) return { kind: "error", word: `http_${res.status}` };
    if (!reader) return { kind: "error", word: "stream_cut" };
    const stream = completionReader(o.output);
    while (true) {
      clearTimeout(timer);
      timer = setTimeout(onStop, READ_IDLE_MS);
      const chunk = await reader.read();
      if (ac.signal.aborted) return interrupted();
      if (chunk.done) break;
      const state = stream.push(chunk.value);
      if (state === "cut") return { kind: "error", word: "stream_cut" };
      if (state === "content_filter") return { kind: "error", word: state };
      if (state === "done") break;
    }
    const end = performance.now();
    const result = stream.result();
    if (!result) return { kind: "error", word: "stream_cut" };
    // A completed transfer may lack an authoritative count. Never fabricate a numeric benchmark from it.
    const { first, last, count } = result;
    if (count === null) return { kind: "error", word: "token_count_unknown" };
    // A usage trailer can arrive long after the last text. Only the full transfer includes that wait.
    const rate = !result.mixedUsage && count > 1 && last > first ? (count - 1) * 1000 / (last - first) : null;
    return { kind: "ok", ttft_ms: first - t0, e2e_ms: end - t0, out_tokens: count, tok_s: rate };
  } catch {
    return ac.signal.aborted ? interrupted() : { kind: "error", word: "network" };
  } finally {
    clearTimeout(timer);
    o.signal.removeEventListener("abort", onStop);
    void reader?.cancel().catch(() => {});
    reader?.releaseLock();
  }
}

/**
 * One load: concurrency workers in parallel, each starting a request while the count started is under the load's
 * requests and the seconds cap has not run out. Wall time runs from the first start to the last end; the cap stops
 * new requests only, and the load ends after the ones in flight.
 */
async function runLoad(o: { base: string; model: string; input: number; output: number; apiKey?: string; plain: boolean; concurrency: number; requests: number; seconds: number; signal?: AbortSignal }): Promise<LoadResult & { exact: boolean; shorter: number; timed: number }> {
  const stop = new AbortController();
  const active = new Set<AbortController>();
  const ok: { ttft: number; e2e: number; out: number; tok: number | null }[] = [];
  const errWords = new Map<string, number>();
  let started = 0;
  let firstStart = Infinity;
  let lastEnd = 0;
  const deadline = performance.now() + o.seconds * 1000;

  async function worker(): Promise<void> {
    for (;;) {
      if (stop.signal.aborted || started >= o.requests || performance.now() >= deadline) return;
      started++;
      const ac = new AbortController();
      active.add(ac);
      try {
        const s = performance.now();
        const a = await oneRequest({ base: o.base, model: o.model, prompt: makePrompt(o.input), output: o.output, apiKey: o.apiKey, plain: o.plain, signal: ac.signal });
        if (a.kind === "dropped") return;
        const e = performance.now();
        firstStart = Math.min(firstStart, s);
        lastEnd = Math.max(lastEnd, e);
        if (a.kind === "ok") ok.push({ ttft: a.ttft_ms, e2e: a.e2e_ms, out: a.out_tokens, tok: a.tok_s });
        else if (a.kind === "error") errWords.set(a.word, (errWords.get(a.word) ?? 0) + 1);
      } finally {
        active.delete(ac);
      }
    }
  }

  const onStop = () => {
    stop.abort();
    for (const ac of active) ac.abort();
  };
  if (o.signal?.aborted) onStop();
  else o.signal?.addEventListener("abort", onStop, { once: true });
  try {
    await Promise.all(Array.from({ length: o.concurrency }, () => worker()));
  } finally {
    o.signal?.removeEventListener("abort", onStop);
  }

  const ttfts = ok.map((r) => r.ttft).sort((a, b) => a - b);
  const e2es = ok.map((r) => r.e2e).sort((a, b) => a - b);
  // A load has no separate denominator for timing. Never present a subset as all replies,
  // including in saved files, progress events or a later comparison.
  const observed = ok.map((r) => r.tok).filter((v): v is number => v !== null);
  const toks = observed.length === ok.length ? observed.sort((a, b) => a - b) : [];
  const mpts = toks.filter((t) => t > 0).map((t) => 1000 / t).sort((a, b) => a - b);
  const totalOut = ok.reduce((n, r) => n + r.out, 0);
  const wall = Number.isFinite(firstStart) && lastEnd > firstStart ? lastEnd - firstStart : 0;
  const rInt = (n: number | null): number | null => (n === null ? null : Math.round(n));
  const r1 = (n: number | null): number | null => (n === null ? null : Math.round(n * 10) / 10);
  const r2 = (n: number | null): number | null => (n === null ? null : Math.round(n * 100) / 100);
  const errors: Record<string, number> = {};
  for (const [w, n] of [...errWords].sort(([w1], [w2]) => (w1 < w2 ? -1 : 1))) errors[w] = n;
  return {
    concurrency: o.concurrency,
    timed: observed.length,
    exact: ok.length > 0 && errWords.size === 0 && ok.every((r) => r.out === o.output),
    shorter: ok.reduce((n, r) => n + Number(r.out < o.output), 0),
    requests: ok.length + errorCount(errors),
    ok: ok.length,
    errors,
    ttft_ms: { p50: rInt(percentile(ttfts, 50)), p90: rInt(percentile(ttfts, 90)), p99: rInt(percentile(ttfts, 99)) },
    e2e_ms: { p50: rInt(percentile(e2es, 50)), p90: rInt(percentile(e2es, 90)) },
    tok_s_per_user: { p50: r1(percentile(toks, 50)), p10: r1(percentile(toks, 10)) },
    ms_per_token: { p50: r2(percentile(mpts, 50)), p90: r2(percentile(mpts, 90)), p99: r2(percentile(mpts, 99)) },
    throughput_tok_s: wall > 0 ? r1(totalOut / (wall / 1000)) ?? 0 : 0,
  };
}

/** Every request of a load that ended in an error, whatever its word. */
const errorCount = (errors: Record<string, number>): number => Object.values(errors).reduce((n, v) => n + v, 0);

/** "8 requests", "1 error": a count and its word. */
const counted = (n: number, word: string): string => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;

/** One line per load once it ended, as a person reads it while the loads run: failed when no request was answered. */
function humanLoad(l: LoadResult, m: Marks = marks()): string {
  const ms = l.ms_per_token.p50 === null ? "" : `, ${fmt(l.ms_per_token.p50)} ms a token`;
  const status = l.ok === 0 ? m.failed : l.ok < l.requests || l.ok < l.concurrency ? m.wait : m.done;
  return `${status} load ${l.concurrency}  ${counted(l.requests, "request")}, ${counted(errorCount(l.errors), "error")}${ms}`;
}

/** The line a load shows while it runs, on a terminal only: the done line takes its place. */
function runningLoad(concurrency: number, requests: number, seconds: number, m: Marks = marks()): string {
  return `${m.going} load ${concurrency}  ${counted(requests, "request")}, up to ${fmt(seconds)} s`;
}

/** Up one line and clear it: the running line a terminal shows is replaced by the load's done line. */
const REDRAW = "\u001b[1A\u001b[2K";

/** Wrap a served name by display cells without losing part of a long name. */
function modelLine(label: string, model: string, note: string, width?: number): string {
  const title = `${label} ${model}`;
  const whole = `${title} ${note}`;
  if (!width || Bun.stringWidth(whole) <= width) return whole;
  if (Bun.stringWidth(title) <= width) return title + "\n" + fitHint(note, width);
  const lines = [label, ""];
  for (const { segment } of new Intl.Segmenter("en", { granularity: "grapheme" }).segment(model)) {
    if (Bun.stringWidth(lines.at(-1)! + segment) > width) lines.push("");
    lines[lines.length - 1] += segment;
  }
  return [...lines, fitHint(note, width)].join("\n");
}

/** A wrap must keep the load and request count distinct. fitHint normalizes repeated spaces. */
function progressLine(line: string, width?: number): string {
  if (!width || Bun.stringWidth(line) <= width) return line;
  return fitHint(line.replace("  ", ", "), width - 2).replaceAll("\n", "\n  ");
}

/** Keep each load with its own measurements. Repeat labels and balance groups on a narrow screen. */
function loadTable(loads: LoadResult[], rows: [string, ...(number | null)[]][], width?: number): string {
  const heads = loads.map(l => `load ${l.concurrency}`);
  const block = (left: number, right: number) => table(["", ...heads.slice(left, right)],
    rows.map(([label, ...values]) => [label, ...values.slice(left, right)]));
  if (!width) return block(0, heads.length);
  for (let count = 1; count < heads.length; count++) {
    const cut = (i: number) => Math.ceil(i * heads.length / count);
    const text = Array.from({ length: count }, (_, i) => block(cut(i), cut(i + 1))).join("\n\n");
    if (text.split("\n").every(line => line.length <= width)) return text;
  }
  return heads.map((_, i) => block(i, i + 1)).join("\n\n");
}

function mostCommon(errors: Record<string, number>): string | null {
  let best: string | null = null;
  let n = 0;
  for (const [w, c] of Object.entries(errors)) {
    if (c > n) {
      best = w;
      n = c;
    }
  }
  return best;
}

function parseLoads(v: string): number[] {
  // PowerShell hands an unquoted comma list to an npm launcher as one word with spaces.
  const parts = v.trim().split(/\s*,\s*|\s+/);
  if (parts.length > 6) throw usage("--loads takes at most 6 concurrencies.");
  const out: number[] = [];
  for (const part of parts) {
    const s = part.trim();
    if (!/^[0-9]+$/.test(s)) throw usage("--loads takes a comma list of whole numbers, like 1,8,32.");
    const n = Number(s);
    if (n < 1 || n > 512) throw usage("--loads takes a concurrency from 1 to 512.");
    out.push(n);
  }
  return out.sort((a, b) => a - b);
}

function intArg(p: Parsed, name: string, min: number, max: number, dflt: number): number {
  const n = num(p, name, min, max) ?? dflt;
  if (!Number.isInteger(n)) throw usage(`--${name} must be a whole number.`);
  return n;
}

export const BENCH_REQUESTS = "Limit per load, 1 to 10000 requests. The default is 4 times the load, at least 16. The CLI sends one extra probe before the first load.";
export const BENCH_SECONDS = "Start requests for 10 to 3600 seconds per load (default 120). Requests in progress can finish later.";
const BENCH_FAILED = "No request produced a usable measurement.";

export const BENCH_COMMAND: Command = {
  words: ["bench"],
  summary: "Measure the serving speed your engine delivers as it runs now, shown as Yours today: several loads of concurrent requests, numbers only, no text kept. It loads your engine, so ask the person first. Never called stock and never used for a price.",
  params: [
    { name: "url", type: "string", required: true, description: "The engine to measure, e.g. http://127.0.0.1:8000 (an OpenAI-compatible completions engine, such as vLLM, SGLang or TGI)." },
    { name: "model", type: "string", required: true, description: "The name the engine serves the model under (sent in the request only)." },
    { name: "loads", type: "string", description: "Comma list of concurrencies to measure, 1 to 512 each, at most 6 (default 1,8,32)." },
    { name: "input-tokens", type: "number", numeric: { integer: true, minimum: 16, maximum: 32_768, default: 512 }, description: "Words of synthetic input per request, 16 to 32768 (default 512)." },
    { name: "output-tokens", type: "number", numeric: { integer: true, minimum: 8, maximum: 8_192, default: 256 }, description: "Requested output tokens per reply, 8 to 8192 (default 256). A fixed length is unconfirmed when data.exact_length is false." },
    { name: "requests", type: "number", numeric: { integer: true, minimum: 1, maximum: 10_000 }, description: BENCH_REQUESTS },
    { name: "seconds", type: "number", numeric: { integer: true, minimum: 10, maximum: 3_600, default: 120 }, description: BENCH_SECONDS },
    API_KEY_ENV_PARAM,
    { name: "out", type: "string", description: "Where to write the numbers (rightnow-bench.v1 JSON)." },
    { name: "force", type: "boolean", description: "Replace --out if it exists." },
  ],
  booleans: ["force"],
  readOnly: false,
  changesMachine: false,
  // It reaches the address its call names, beyond this machine (an MCP host reads it as openWorldHint).
  sendsOut: true,
  async run(p, io) {
    only(p, ["url", "model", "loads", "input-tokens", "output-tokens", "requests", "seconds", "api-key-env", "out", "force"]);
    const url = req(p, "url", "the engine to measure, e.g. http://127.0.0.1:8000");
    // An address given with its /v1 (as an OpenAI client takes it) is the same engine.
    const base = upstreamBase(url, "--url").replace(/\/v1\/?$/u, "");
    const model = req(p, "model", "the name the engine serves the model under");
    if (model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)) throw usage("--model takes 1 to 200 characters with no control characters.");
    const loads = parseLoads(str(p, "loads") ?? "1,8,32");
    const input = intArg(p, "input-tokens", 16, 32_768, 512);
    const output = intArg(p, "output-tokens", 8, 8_192, 256);
    const seconds = intArg(p, "seconds", 10, 3_600, 120);
    const requestsN = num(p, "requests", 1, 10_000);
    if (requestsN !== undefined && !Number.isInteger(requestsN)) throw usage("--requests must be a whole number.");
    const perLoad = (c: number) => requestsN ?? Math.max(16, 4 * c);
    const { apiKey } = engineKey(p);
    const out = str(p, "out");
    // Checked before the first request: minutes of measuring are never lost to an --out that cannot be written.
    const where = out === undefined ? null : freshOut(pathArg(out), bool(p, "force"));
    // On a terminal each load shows while it runs (up to --seconds), then its done line is drawn in its place.
    const live = !io.json && colourOn(io.tty?.err === true);
    const progressWidth = () => !io.json && io.tty?.err ? terminalWidth(io.tty.errColumns) : undefined;
    if (!io.json) io.err(modelLine(`${marks().going} Measuring`, model,
      `at load${loads.length === 1 ? "" : "s"} ${loads.join(", ")}`, progressWidth()));
    const data: BenchData = {
      schema: "rightnow-bench.v1",
      version: VERSION,
      model,
      endpoint: endpointWord(base),
      input_tokens: input,
      output_tokens: output,
      exact_length: true,
      started_utc: nowUtc(),
      loads: [],
    };
    // One probe first: an engine that refuses the exact-length fields (400 or 422) is measured with a plain body, and
    // reported counts below tell us if the engine actually delivered the requested length.
    const probe = await oneRequest({ base, model, prompt: makePrompt(16), output: 8, apiKey, signal: io.signal ?? new AbortController().signal });
    const plain = probe.kind === "error" && (probe.word === "http_400" || probe.word === "http_422");
    data.exact_length = !plain;
    const shorter: number[] = [];
    // Keep the human sample count out of the saved document and all agent events.
    const timedReplies: number[] = [];
    for (const c of loads) {
      if (io.signal?.aborted && !io.onEvent) break;
      const columns = progressWidth();
      let redraw = "";
      if (live && columns) {
        // Leave one cell free so a terminal never adds another row while the load runs.
        const status = progressLine(runningLoad(c, perLoad(c), seconds), columns - 1);
        io.err(status);
        redraw = REDRAW.repeat(status.split("\n").length);
      }
      const { exact, shorter: below, timed, ...result } = await runLoad({ base, model, input, output, apiKey, plain, concurrency: c, requests: perLoad(c), seconds, signal: io.signal });
      shorter.push(below);
      timedReplies.push(timed);
      data.exact_length &&= exact;
      data.loads.push(result);
      // A shell sees completed loads only. Embedded progress readers retain their partial counts.
      if (!io.signal?.aborted || io.onEvent) event(io, { event: "bench_load", ...result });
      if (io.signal?.aborted) break;
      if (!io.json) {
        const current = progressWidth();
        const done = humanLoad(result);
        io.err((current === columns ? redraw : "") + paintLines(progressLine(done, current), live));
      }
      if (data.loads.length === 1 && result.ok === 0) {
        const word = mostCommon(result.errors);
        if (Object.keys(result.errors).length > 1) {
          const reasons = Object.entries(result.errors).map(([name, count]) => `${name} (${count})`).join(", ");
          throw new CliError("bench_failed", BENCH_FAILED, "refused", `Errors included ${reasons}. Check --url and --model, then run the command again.`);
        }
        if (word === "token_count_unknown") {
          throw new CliError("bench_failed", "No usable completion token count was reported.", "refused",
            "Check that your engine reports usage.completion_tokens for streamed completions.");
        }
        throw new CliError(
          "bench_failed",
          BENCH_FAILED,
          "refused",
          word === null
            ? "It stopped before a request finished. Check --url and --model, then run the command again."
            : `Every request failed with ${word}. Check --url and --model before measuring again.`,
        );
      }
    }
    // A cancelled call can already have completed a few requests. Those progress events still stand,
    // but a partial run must not replace a complete file or offer its measurements for comparison.
    if (io.signal?.aborted) throw new CliError("bench_failed", "The benchmark stopped before it finished.", "refused",
      "No file was written. Run the benchmark again only with permission.");
    if (where !== null) writeOutFile(where, JSON.stringify(data, null, 2), { force: bool(p, "force"), keep: { noun: "result" } });
    // One column a load and one row a number, each named in full. The ms a token,
    // the tok/s per user and unmarked times are medians. Show p90 for first text and completion.
    const at = (f: (l: LoadResult) => number | null) => data.loads.map(f);
    const rowsOf: [string, ...(number | null)[]][] = [
      ["requests", ...at((l) => l.requests)],
      ["errors", ...at((l) => errorCount(l.errors))],
      ["ms a token", ...at((l) => l.ms_per_token.p50)],
      ["tok/s per user", ...at((l) => l.tok_s_per_user.p50)],
      ["first token ms", ...at((l) => l.ttft_ms.p50)],
      ["first token p90 ms", ...at((l) => l.ttft_ms.p90)],
      ["tok/s total", ...at((l) => l.throughput_tok_s)],
      ["completion ms", ...at((l) => l.e2e_ms.p50)],
      ["completion p90 ms", ...at((l) => l.e2e_ms.p90)],
    ];
    // A partial load still has useful measurements. Name the stream errors separately.
    for (const [word, label] of [["stream_cut", "cut streams"], ["token_count_unknown", "unknown counts"]] as const) {
      if (data.loads.some(l => l.errors[word])) rowsOf.push([label, ...at(l => l.errors[word] ?? 0)]);
    }
    const hasShorter = shorter.some(Boolean);
    if (hasShorter) rowsOf.splice(2, 0, ["shorter replies", ...shorter]);
    const partialTiming = data.loads.some((l, i) => l.ok !== timedReplies[i]);
    if (partialTiming) rowsOf.splice(2, 0, ["user rate samples", ...timedReplies]);
    // Only suggest a file the same CLI can share. A partial benchmark stays useful locally.
    const share = out !== undefined && comparisonLoads(data.loads) !== null;
    // A served name can look like a repository ID without identifying the model.
    // This is a template for a person, never an instruction for a tool to run.
    const check = nextStep(["check"], { name: "model", value: "ORG/NAME" }, {
      gpu: "KIND", count: "N", "target-ms": "MS", "at-load": "LOAD", ...(share ? {
        "yours-today": out, "today-gpu": "MEASURED_KIND:MEASURED_COUNT",
        "today-engine": "ENGINE", "today-engine-version": "VERSION",
      } : {}),
    });
    const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
    const notes = [
      ...(hasShorter ? [`Shorter replies ended before ${fmt(output)} tokens. Rates use reported counts.`] : []),
      ...(!data.exact_length && !hasShorter ? [`Requested ${fmt(output)} tokens per reply. Fixed length unconfirmed.`] : []),
      "First token uses the first text received. Completion includes the stream end.",
      `Load limits concurrent requests. Each input has ${fmt(input)} synthetic words.`,
      ...(partialTiming ? [
        "Per-user rates need separate text deliveries and a usable token count for every completed reply.",
        "Total throughput uses all reported completion tokens, including any hidden work.",
      ] : []),
      // An engine on this machine can be a developer's own GPU, which no run takes yet. The docs say it in these words.
      ...(data.endpoint === "loopback" ? ["This check is for data center GPUs.", "Optimization for personal computers is in development."] : []),
      "Use the Hugging Face ID for ORG/NAME. The served name can be an alias.",
      "MS is the ms a token you want. LOAD is the requests at once to reach it at.",
      ...(out === undefined ? [] : [share
        ? "This check shares your measurements, GPU and engine details with RightNow."
        : "Saved locally. The next check skips this file because a load was incomplete."]),
    ].join("\n");
    const command = humanWaitLine(nextLine(check, true), io);
    const text = [
      modelLine("Yours today:", model, "(numbers only, no prompt or answer text was kept)", width),
      "",
      loadTable(data.loads, rowsOf, width),
      width ? fitHint(notes, width) : notes,
      width && Bun.stringWidth(`Next: ${command}`) > width ? `Next:\n${command}` : `Next: ${command}`,
    ].join("\n");
    return { command: "bench", data, text };
  },
};
