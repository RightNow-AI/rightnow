import { bool, num, only, req, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { event, fmt, shellQuote, table } from "../core/output.ts";
import { colourOn, marks, paintLines, type Marks } from "../core/style.ts";
import { isModelId } from "../machine/hf.ts";
import { VERSION } from "../core/version.ts";
import { nowUtc } from "../trace/trace.ts";
import { upstreamBase } from "../trace/record.ts";
import { freshOut, pathArg, writeOutFile } from "../core/files.ts";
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
  if (h.includes(":")) {
    const m = /^([0-9a-f]{1,4})/i.exec(h);
    const n = m === null ? -1 : parseInt(m[1]!, 16);
    if (h === "::1" || n === 0x7f) return "loopback";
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
  /** Whether each answer was held to output_tokens (false: the engine refused the exact-length fields). */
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
 * One streamed completions request, timed at three points: before the fetch, the first chunk that carries text, and
 * the stream's end. Only numbers leave this function: times, a token count, or one closed error word. A response body
 * is never kept or echoed: its text is read only to know whether a chunk carried any, and dropped at once.
 */
async function oneRequest(o: { base: string; model: string; prompt: string; output: number; apiKey?: string; plain?: boolean; signal: AbortSignal }): Promise<Attempt> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (o.apiKey !== undefined) headers.authorization = `Bearer ${o.apiKey}`;
  const ac = new AbortController();
  const onStop = () => ac.abort();
  o.signal.addEventListener("abort", onStop, { once: true });
  const t0 = performance.now();
  let res: Response;
  try {
    // A redirect is never followed: the key and the request go to the engine at --url and nowhere else, and never to
    // Bun's request log (verbose false, as every request rightnow sends: api/client.ts).
    res = await fetch(`${o.base}/v1/completions`, {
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
  } catch {
    return o.signal.aborted ? { kind: "dropped" } : { kind: "error", word: "network" };
  }
  if (!res.ok) {
    try {
      await res.body?.cancel();
    } catch {}
    return { kind: "error", word: `http_${res.status}` };
  }
  const reader = res.body?.getReader();
  if (reader === undefined) return { kind: "error", word: "stream_cut" };
  const dec = new TextDecoder();
  let buf = "";
  let tFirst = 0;
  let tEnd = 0;
  let sawText = false;
  let ended = false;
  let textChunks = 0;
  let usage: number | null = null;
  try {
    for (;;) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = new Promise<"timeout">((done2) => {
        timer = setTimeout(() => done2("timeout"), READ_IDLE_MS);
      });
      let chunk: Awaited<ReturnType<typeof reader.read>> | "timeout";
      try {
        chunk = (await Promise.race([reader.read(), tick])) as Awaited<ReturnType<typeof reader.read>> | "timeout";
      } finally {
        clearTimeout(timer);
      }
      if (chunk === "timeout") {
        ac.abort();
        return { kind: "error", word: "timeout" };
      }
      if (chunk.done) {
        tEnd = performance.now();
        ended = true;
        break;
      }
      buf += dec.decode(chunk.value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, "");
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") {
          tEnd = performance.now();
          ended = true;
          break;
        }
        let j: unknown;
        try {
          j = JSON.parse(payload);
        } catch {
          continue;
        }
        if (typeof j !== "object" || j === null) continue;
        const obj = j as Record<string, unknown>;
        const choices = obj.choices;
        const first = Array.isArray(choices) ? choices[0] : undefined;
        const text = first !== null && typeof first === "object" && typeof (first as Record<string, unknown>).text === "string" ? ((first as Record<string, unknown>).text as string) : "";
        if (text.length > 0) {
          if (!sawText) {
            sawText = true;
            tFirst = performance.now();
          }
          textChunks++;
        }
        const u = obj.usage;
        if (u !== null && typeof u === "object" && typeof (u as Record<string, unknown>).completion_tokens === "number") {
          usage = (u as Record<string, unknown>).completion_tokens as number;
        }
      }
      if (ended) break;
    }
  } catch {
    return o.signal.aborted ? { kind: "dropped" } : { kind: "error", word: "network" };
  }
  if (!sawText) {
    // The stream ended (or was stopped) before any text: a cut when it ended by itself, nothing when we stopped it.
    if (!ended) return o.signal.aborted ? { kind: "dropped" } : { kind: "error", word: "network" };
    return { kind: "error", word: "stream_cut" };
  }
  const outTokens = usage !== null && Number.isFinite(usage) && usage >= 0 ? Math.round(usage) : textChunks;
  const tokS = outTokens > 1 && tEnd > tFirst ? (outTokens - 1) / ((tEnd - tFirst) / 1000) : null;
  return { kind: "ok", ttft_ms: tFirst - t0, e2e_ms: tEnd - t0, out_tokens: outTokens, tok_s: tokS };
}

/**
 * One load: concurrency workers in parallel, each starting a request while the count started is under the load's
 * requests and the seconds cap has not run out. Wall time runs from the first start to the last end; the cap stops
 * new requests only, and the load ends after the ones in flight.
 */
async function runLoad(o: { base: string; model: string; input: number; output: number; apiKey?: string; plain: boolean; concurrency: number; requests: number; seconds: number; signal?: AbortSignal }): Promise<LoadResult> {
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
  o.signal?.addEventListener("abort", onStop, { once: true });
  try {
    await Promise.all(Array.from({ length: o.concurrency }, () => worker()));
  } finally {
    o.signal?.removeEventListener("abort", onStop);
  }

  const ttfts = ok.map((r) => r.ttft).sort((a, b) => a - b);
  const e2es = ok.map((r) => r.e2e).sort((a, b) => a - b);
  const toks = ok.map((r) => r.tok).filter((v): v is number => v !== null).sort((a, b) => a - b);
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
    requests: started,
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
  return `${l.ok > 0 ? m.done : m.failed} load ${l.concurrency}  ${counted(l.requests, "request")}, ${counted(errorCount(l.errors), "error")}${ms}`;
}

/** The line a load shows while it runs, on a terminal only: the done line takes its place. */
function runningLoad(concurrency: number, requests: number, seconds: number, m: Marks = marks()): string {
  return `${m.going} load ${concurrency}  ${counted(requests, "request")}, up to ${fmt(seconds)} s`;
}

/** Up one line and clear it: the running line a terminal shows is replaced by the load's done line. */
const REDRAW = "\u001b[1A\u001b[2K";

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
  const parts = v.split(",");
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

const BENCH_FAILED = "No request to the engine was answered.";

export const BENCH_COMMAND: Command = {
  words: ["bench"],
  summary: "Measure the serving speed your engine delivers as it runs now, shown as Yours today: several loads of concurrent requests, numbers only, no text kept. It loads your engine, so ask the person first. Never called stock and never used for a price.",
  params: [
    { name: "url", type: "string", required: true, description: "The engine to measure, e.g. http://127.0.0.1:8000 (an OpenAI-compatible completions engine, such as vLLM, SGLang or TGI)." },
    { name: "model", type: "string", required: true, description: "The name the engine serves the model under (sent in the request only)." },
    { name: "loads", type: "string", description: "Comma list of concurrencies to measure, 1 to 512 each, at most 6 (default 1,8,32)." },
    { name: "input-tokens", type: "number", description: "Words of synthetic input per request, 16 to 32768 (default 512)." },
    { name: "output-tokens", type: "number", description: "Output tokens to ask per request, 8 to 8192 (default 256)." },
    { name: "requests", type: "number", description: "Requests per load, 1 to 10000 (default: 4 a unit of concurrency, at least 16)." },
    { name: "seconds", type: "number", description: "A cap per load in seconds, 10 to 3600 (default 120): when it runs out, no new request starts." },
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
    const requestsN = num(p, "requests", 0, 10_000) ?? 0;
    if (!Number.isInteger(requestsN)) throw usage("--requests must be a whole number.");
    const perLoad = (c: number) => (requestsN > 0 ? requestsN : Math.max(16, 4 * c));
    const { apiKey } = engineKey(p);
    const out = str(p, "out");
    // Checked before the first request: minutes of measuring are never lost to an --out that cannot be written.
    const where = out === undefined ? null : freshOut(pathArg(out), bool(p, "force"));
    // On a terminal each load shows while it runs (up to --seconds), then its done line is drawn in its place.
    const live = !io.json && colourOn(io.tty?.err === true);
    if (!io.json) io.err(`${marks().going} Measuring ${model} at load${loads.length === 1 ? "" : "s"} ${loads.join(", ")}`);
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
    // data.exact_length says which one the numbers stand on.
    const probe = await oneRequest({ base, model, prompt: makePrompt(16), output: 8, apiKey, signal: io.signal ?? new AbortController().signal });
    const plain = probe.kind === "error" && (probe.word === "http_400" || probe.word === "http_422");
    data.exact_length = !plain;
    for (const c of loads) {
      if (live) io.err(runningLoad(c, perLoad(c), seconds));
      const result = await runLoad({ base, model, input, output, apiKey, plain, concurrency: c, requests: perLoad(c), seconds, signal: io.signal });
      data.loads.push(result);
      event(io, { event: "bench_load", ...result });
      if (!io.json) io.err(`${live ? REDRAW : ""}${paintLines(humanLoad(result), live)}`);
      if (data.loads.length === 1 && result.ok === 0) {
        const word = mostCommon(result.errors);
        throw new CliError(
          "bench_failed",
          BENCH_FAILED,
          "refused",
          word === null
            ? "It stopped before a request finished. Check --url and --model, then run the command again."
            : `The engine answered ${word} every time. Check --url and --model, then run the command again.`,
        );
      }
      if (io.signal?.aborted) break;
    }
    if (where !== null) writeOutFile(where, JSON.stringify(data, null, 2), { force: bool(p, "force"), keep: { noun: "result" } });
    // One column a load and one row a number, each named in full, so six loads still fit 80 columns. The ms a token,
    // the tok/s per user and the first token ms are each load's median, the p90 row is the first token's.
    const at = (f: (l: LoadResult) => number | null) => data.loads.map(f);
    const rowsOf: [string, ...(number | null)[]][] = [
      ["requests", ...at((l) => l.requests)],
      ["errors", ...at((l) => errorCount(l.errors))],
      ["ms a token", ...at((l) => l.ms_per_token.p50)],
      ["tok/s per user", ...at((l) => l.tok_s_per_user.p50)],
      ["first token ms", ...at((l) => l.ttft_ms.p50)],
      ["first token p90 ms", ...at((l) => l.ttft_ms.p90)],
      ["tok/s total", ...at((l) => l.throughput_tok_s)],
    ];
    // With the numbers written to a file, the check line carries them as Yours today, with the engine detect read.
    const today = out === undefined ? "" : ` --yours-today ${shellQuote(out)} --engine <engine> --engine-version <version>`;
    const text = [
      `Yours today: ${model} (numbers only, no prompt or answer text was kept)`,
      "",
      table(["", ...data.loads.map((l) => `load ${l.concurrency}`)], rowsOf),
      `Next: rightnow check ${isModelId(model) ? model : "<org/name>"} --gpu <kind> --count <n>${today}`,
    ].join("\n");
    return { command: "bench", data, text };
  },
};
