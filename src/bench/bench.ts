import { resolve } from "node:path";
import { bool, num, only, req, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { event, fitHint, fmt, humanWaitLine, nextLine, nextStep, table, terminalWidth, typedAgain, type Io, type Result } from "../core/output.ts";
import { colourOn, marks, paintLines, type Marks } from "../core/style.ts";
import { STILL_ASKING_MS } from "../core/slow.ts";
import { VERSION } from "../core/version.ts";
import { clean } from "../auth/session.ts";
import { nowUtc } from "../trace/trace.ts";
import { upstreamBase } from "../trace/record.ts";
import { freshOut, pathArg, writeOutFile } from "../core/files.ts";
import { comparisonLoads } from "../one-job.ts";
import { ownLine } from "../own/road.ts";
import { COMPARE_PARAMS, COMPARES, compareSaved } from "./compare.ts";
import { startEcho } from "./echo.ts";
import { afterFirst, ASKER_SHARE, leastFor, NTH, Reckoner, slowEnd, short, tenth, untimed, type BenchRow, type Figures } from "./figures.ts";
import { benchTraffic } from "./play.ts";
import { openSave, summaryOf, type Quality, type Saver } from "./save.ts";
import { completionReader, type Told } from "./stream.ts";
import { ANSWER_LIMIT, approveCall, callOutput, inTerminal, oneCall, readCall, REPLAY_WARNING, type Call, type CallAnswer } from "./request.ts";
import type { Command, Param } from "../commands.ts";

/**
 * `rightnow bench`: measure the serving speed the person's engine delivers as it runs now (the baseline a run is
 * measured against). With --request it times whole answers to the person's call. Otherwise it sends synthetic requests to an OpenAI-compatible completions engine from this machine, at
 * several loads of concurrency, and prints numbers only: first-token and end-to-end times, tokens a second per user,
 * and total throughput. The prompt is synthetic and random at its head, no prompt or answer text is ever kept, printed
 * or written, and the engine's address itself is not printed either: the result names it only as loopback, private or
 * public.
 *
 * Three things make a number wrong without a sign of it, so each load is held to them: an engine that is not warm yet
 * (warm), an asker that is slower than the engine (askerLimit), and too few or too many failed requests (runLoad).
 */

/** What a load is held to. A test shortens these. Nothing else changes them. */
export const BENCH_RULES = {
  /** Warming ends when the last 2 x open requests took what the ones before took, within this share, or after this long. */
  warm_ms: 120_000, within: 0.2,
  /** An answer that stood still for longer than this, and five times longer than it usually does, is no steady one. */
  still_ms: 1_000,
  /** Counted at each load: this many requests, 4 for each one open when that is more, and this long. */
  least_requests: 60, least_ms: 20_000,
  /** With --save, so that the slowest one in a hundred can be told. */
  least_saved: 100,
  /** Over this share failed, a load is a failed one and has no speed. */
  failed: 0.05,
  /** Without --seconds the loads share this much each. One may take what the later ones leave over. */
  load_ms: 140_000, later_ms: 100_000,
  /** How long the asker is asked for its own limit at each load, and the share of it from which a load says so. */
  asker_ms: 1_000, asker_share: ASKER_SHARE,
};

/** Bun, which this CLI runs on, keeps at most so many requests open at once: more would wait here, and not in the engine. */
export const OPEN_MAX = 256;
/** The runtime's own fetch, for our echo alone. */
const ownFetch = globalThis.fetch;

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
  if (v === undefined || v === "") throw usage(p.flags.has("request") ? "The variable named by --api-key-env is not set." : `The environment variable --api-key-env names is not set: ${keyEnv}.`);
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
  description: "Name of the engine key variable. Never use a RIGHTNOW_ variable. Its value goes only to --url as a bearer token and is never printed. Terminal only.",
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
  throughput_tok_s: number | null;
  /** Requests that only warmed the engine at this load, and whether it was steady when counting began. */
  warm_requests: number;
  steady: boolean;
  /** At least 60 requests and 20 seconds were counted. */
  enough: boolean;
  /** Over 5 in 100 requests failed: every speed here is null. */
  failed: boolean;
  /** This load's requests a second as a share of what this CLI itself can ask here. Null when that was not measured. */
  asker_percent: number | null;
  /** Over half: the engine may be faster than these numbers. */
  asker_near_limit: boolean;
  /** The words of most answers came in a few large pieces, so the time between two of them is not the engine's: none is told. */
  held_back: boolean;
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
  /** What to know before one relies on a load, in this CLI's own sentences. Empty when nothing stands against them. */
  notes: string[];
}

/**
 * One request's end, as closed words only. A request stopped from outside is dropped: it is never a number.
 * `last_ms` is the time to the last part with text, `e2e_ms` to the end of the stream.
 */
export type Attempt =
  | { kind: "ok"; ttft_ms: number; last_ms: number; e2e_ms: number; out_tokens: number; tok_s: number | null; stood_still: boolean; /** heldBack */ held?: boolean; /** Only where it was asked for. */ detail?: Detail }
  | { kind: "error"; word: string }
  | { kind: "dropped" };

type Detail = Pick<BenchRow, "pieces_ms" | "piece_tokens" | "input_tokens" | "cached_tokens" | "untimed">;
/** The pieces of one answer: when each came and how many tokens there were by then. Parts that came with one read are one piece. */
class Pieces {
  private readonly at: number[] = [];
  private readonly parts: number[] = [];
  private readonly counts: (number | null)[] = [];
  private input: number | null = null;
  private cached: number | null = null;
  constructor(private readonly sent: number) {}
  text(received: number): void {
    if (this.at.at(-1) !== received) { this.at.push(received); this.parts.push(0); this.counts.push(null); }
    this.parts[this.parts.length - 1]!++;
  }
  told(t: Told): void {
    if (this.counts.length) this.counts[this.counts.length - 1] = t.output;
    this.input = t.input ?? this.input;
    this.cached = t.cached ?? this.cached;
  }
  detail(total: number, untimed: BenchRow["untimed"]): Detail {
    // The engine counts while it writes, or each part is one token. Anything else can't be told from outside.
    let sum = 0;
    const summed = this.parts.map(n => sum += n), counts = this.counts.every((n): n is number => n !== null) && this.counts.length > 1 ? this.counts : sum === total ? summed : undefined;
    return { pieces_ms: this.at.map(at => tenth(at - this.sent)), ...(counts && { piece_tokens: counts }),
      ...(this.input !== null && { input_tokens: this.input }), ...(this.cached !== null && { cached_tokens: this.cached }), ...(untimed && { untimed }) };
  }
}

/**
 * One streamed completions request, timed before the fetch, at the first and last visible text, and at
 * the stream's end. Only numbers leave this function: times, a token count, or one closed error word. A response body
 * is never kept or echoed: its text is read only to know whether a chunk carried any, and dropped at once.
 */
export async function oneRequest(o: { base: string; model: string; prompt: string; output: number; apiKey?: string; plain?: boolean; signal: AbortSignal; onText?: () => void; send?: typeof fetch; idleMs?: number; detail?: boolean }): Promise<Attempt> {
  const idle = Math.min(READ_IDLE_MS, o.idleMs ?? READ_IDLE_MS);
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
  let timer = setTimeout(onStop, idle);
  o.signal.addEventListener("abort", onStop, { once: true });
  const t0 = performance.now();
  try {
    // A redirect is never followed: the key and the request go to the engine at --url and nowhere else, and never to
    // Bun's request log (verbose false, as every request rightnow sends: api/client.ts).
    const res = await (o.send ?? fetch)(`${o.base}/v1/completions`, {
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
    const gaps: number[] = [], parts = o.detail ? new Pieces(t0) : undefined;
    let before: number | null = null;
    const stream = completionReader(o.output, at => {
      if (before !== null) gaps.push(at - before);
      before = at;
      parts?.text(at);
      o.onText?.();
    }, parts && (told => parts.told(told)));
    while (true) {
      clearTimeout(timer);
      timer = setTimeout(onStop, idle);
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
    const held = heldBack(gaps, end - t0);
    // The same sum as figures.ts tokenMs: the tokens of the first piece waited for nothing.
    const later = afterFirst(count, parts?.detail(count, undefined).piece_tokens), rate = !held && !result.mixedUsage && later > 0 && last > first ? later * 1000 / (last - first) : null;
    return { kind: "ok", ttft_ms: first - t0, last_ms: last - t0, e2e_ms: end - t0, out_tokens: count, tok_s: rate, stood_still: stoodStill(gaps), ...(held && { held }),
      ...(parts && { detail: parts.detail(count, held ? "held_back" : rate !== null || count < 2 ? undefined : result.mixedUsage ? "hidden_tokens" : "one_piece") }) };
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
 * Whether something between the engine and this computer, such as a proxy that buffers, held the answer's words back and let them go in
 * a few pieces: parts that came with one read have the same time. An answer that took no time to speak of cannot tell.
 */
function heldBack(gaps: readonly number[], tookMs: number): boolean {
  const parts = gaps.length + 1, pieces = 1 + gaps.filter(g => g > 0).length;
  return parts >= 8 && tookMs >= 200 && pieces * 10 <= parts;
}

/** One long wait between two parts of an answer whose other parts came at another pace. */
function stoodStill(gaps: readonly number[]): boolean {
  const usual = percentile([...gaps].sort((a, b) => a - b), 50) ?? 0;
  return gaps.some(g => g > BENCH_RULES.still_ms && g > 5 * usual);
}

export interface Asked { base: string; model: string; input: number; output: number; apiKey?: string; plain: boolean; concurrency: number; signal?: AbortSignal;
  /** How long a request may stay without a new byte here, never over READ_IDLE_MS. */
  idleMs?: number;
  /** Each answer also brings its pieces (figures.ts). */
  detail?: boolean;
  /** What the next request asks. Without it each has the synthetic prompt of `input` words and asks for `output` tokens. */
  request?: () => AskedNext }
/** `at` is the asker's own number for it, and comes back with its end. */
export interface AskedNext { prompt: string; output: number; at?: number }

/**
 * `concurrency` requests open at once, each followed by another while `more` says so. Ends after the ones in flight, or
 * at once when it is stopped: a request stopped from outside is never a number, so `ended` does not hear of it.
 */
export async function keepOpen(o: Asked & { more: () => boolean; ended: (a: Exclude<Attempt, { kind: "dropped" }>, start: number, end: number, asked: AskedNext) => void; onText?: () => void; send?: typeof fetch }): Promise<void> {
  const stop = new AbortController();
  const active = new Set<AbortController>();
  async function worker(): Promise<void> {
    while (!stop.signal.aborted && o.more()) {
      const ac = new AbortController();
      active.add(ac);
      try {
        const asked = o.request?.() ?? { prompt: makePrompt(o.input), output: o.output };
        const start = performance.now();
        const a = await oneRequest({ base: o.base, model: o.model, prompt: asked.prompt, output: asked.output, apiKey: o.apiKey, plain: o.plain, signal: ac.signal, onText: o.onText, send: o.send, idleMs: o.idleMs, detail: o.detail });
        if (a.kind === "dropped") return;
        o.ended(a, start, performance.now(), asked);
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
}

/**
 * How many requests a second this CLI itself can ask and read at a load: the same made-up prompt and the same number of
 * parts, answered by our own echo on this machine, for about a second. Counted by the parts that were read, since at many
 * requests open none may end in that time. Null when it could not be measured.
 */
export async function askerLimit(o: { input: number; output: number; concurrency: number; signal?: AbortSignal }, ms = BENCH_RULES.asker_ms): Promise<{ requests_s: number; parts_s: number } | null> {
  if (ms <= 0 || o.signal?.aborted) return null;
  const echo = await startEcho();
  if (!echo) return null;
  const end = new AbortController(), stop = () => end.abort();
  o.signal?.addEventListener("abort", stop, { once: true });
  // A stop while the echo was starting has come and gone: the listener never hears it.
  if (o.signal?.aborted) stop();
  let parts = 0;
  const began = performance.now(), timer = setTimeout(stop, ms);
  try {
    await keepOpen({ ...o, base: echo.base, model: "echo", plain: false, signal: end.signal, send: ownFetch, more: () => performance.now() - began < ms, ended: () => {}, onText: () => { parts++; echo.read(); } });
    const parts_s = parts * 1000 / (performance.now() - began);
    return o.signal?.aborted || parts === 0 ? null : { requests_s: parts_s / o.output, parts_s };
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", stop);
    echo.stop();
  }
}

/**
 * Ask at the load's own number open until the engine is steady. Some engines stand still for seconds in their first
 * requests, so a fixed number of them is no measure: the last 2 x open requests have to take what the ones before took,
 * and none of them stood still. None of these is counted.
 */
export async function warm(o: Asked, maxMs: number, heard?: (a: Exclude<Attempt, { kind: "dropped" }>) => void): Promise<{ steady: boolean; requests: number; seconds: number }> {
  // Only a test leaves the warming out.
  if (BENCH_RULES.warm_ms <= 0) return { steady: true, requests: 0, seconds: 0 };
  const n = 2 * o.concurrency, took: { ms: number; still: boolean }[] = [], began = performance.now();
  const mean = (some: typeof took) => some.reduce((sum, t) => sum + t.ms, 0) / some.length;
  let requests = 0, failed = 0, steady = false, silent = false;
  await keepOpen({ ...o,
    // An engine that refuses every request is not asked for two minutes, and a silent one not twice.
    more: () => !steady && !silent && performance.now() - began < maxMs && !(took.length === 0 && failed >= Math.max(4, o.concurrency)),
    ended: a => {
      requests++;
      heard?.(a);
      if (a.kind === "error") { failed++; silent ||= a.word === "timeout" && took.length === 0; return; }
      took.push({ ms: a.e2e_ms, still: a.stood_still });
      if (steady || took.length < 2 * n) return;
      const late = mean(took.slice(-n)), early = mean(took.slice(-2 * n, -n));
      steady = Math.abs(late - early) <= BENCH_RULES.within * early && !took.slice(-2 * n).some(t => t.still);
    } });
  return { steady, requests, seconds: Math.round((performance.now() - began) / 100) / 10 };
}

/** One request as the numbers that are kept of it. */
export function rowOf(head: Pick<BenchRow, "load" | "n" | "planned_ms" | "sent_ms">, a: Exclude<Attempt, { kind: "dropped" }>, took: number, words: number, asked: number): BenchRow {
  return a.kind === "error" ? { ...head, end_ms: tenth(took), error: a.word, input_words: words, asked_tokens: asked }
    : { ...head, end_ms: tenth(a.e2e_ms), input_words: words, asked_tokens: asked, output_tokens: a.out_tokens, ...a.detail };
}

/**
 * One load, inside `windowMs`: first the engine is warmed, then requests are counted. With `requests` it counts that
 * many. Without, it goes on until there are enough of them and they took long enough. Wall time runs from the first
 * counted start to the last end: the window stops new requests, and the ones in flight get as long as the longest
 * answer here took. Where none has come by then, or a request got no answer at all, the load ends there.
 */
async function runLoad(o: Asked & { requests?: number; windowMs: number; limit: number | null; onWarm: (w: { steady: boolean; requests: number; seconds: number }) => void; gpus?: number; save?: Saver }): Promise<LoadResult & { exact: boolean; shorter: number; timed: number; figures: Figures }> {
  const R = BENCH_RULES, opened = performance.now();
  const over = new AbortController(), stopped = o.signal;
  let longest = 0, silent = false;
  // The load's own end, moved on once counting begins. A person's stop ends the same requests at once.
  const endAt = (at: number, what: AbortController): (() => void) => {
    let timer = setTimeout(() => {
      if (longest > 0) timer = setTimeout(() => what.abort(), longest);
      else if (what === over) what.abort();
    }, Math.max(0, at - performance.now()));
    return () => clearTimeout(timer);
  };
  let forget = endAt(opened + o.windowMs, over);
  o = { ...o, idleMs: o.windowMs, signal: stopped ? AbortSignal.any([stopped, over.signal]) : over.signal };
  // One answer that hangs while the engine is warmed does not take the time of the ones that count.
  const warmFor = Math.min(R.warm_ms, Math.max(o.windowMs - R.least_ms, o.windowMs / 2)), hung = new AbortController();
  const forgetWarm = endAt(opened + warmFor, hung);
  const warmed = await warm({ ...o, signal: AbortSignal.any([o.signal!, hung.signal]) }, warmFor, a => {
    if (a.kind === "ok") longest = Math.max(longest, a.e2e_ms);
    else silent ||= a.word === "timeout" && longest === 0;
  });
  forgetWarm();
  if (!o.signal!.aborted) o.onWarm(warmed);
  const ok: { ttft: number; e2e: number; out: number; tok: number | null }[] = [];
  const errWords = new Map<string, number>();
  let started = 0, ended = 0, failures = 0, held = 0;
  let firstStart = Infinity;
  let lastEnd = 0;
  const began = performance.now(), least = Math.max(o.save ? R.least_saved : R.least_requests, 4 * o.concurrency);
  const reckoner = new Reckoner(o.concurrency);
  // Warming never takes the whole window, and what is in flight at its end can still run on.
  const deadline = Math.max(opened + o.windowMs, began + Math.min(R.least_ms, o.windowMs / 2));
  forget();
  if (!over.signal.aborted) forget = endAt(deadline, over);
  const more = (): boolean => {
    const now = performance.now();
    if (silent || now >= deadline || (o.requests !== undefined && started >= o.requests)) return false;
    // Too many failed for any speed: no reason to load the engine for longer.
    // The time that counts is the one the result is judged by, from the first start to the last end, never this moment.
    if (o.requests === undefined && (failures > R.failed * Math.max(least, ended) || (started >= least && lastEnd - firstStart >= R.least_ms))) return false;
    started++;
    return true;
  };
  await keepOpen({ ...o, detail: true, more, ended: (a, start, end) => {
    ended++;
    const row = rowOf({ load: o.concurrency, n: ended, sent_ms: tenth(start - began) }, a, end - start, o.input, o.output);
    reckoner.add(row);
    o.save?.row(row);
    firstStart = Math.min(firstStart, start);
    lastEnd = Math.max(lastEnd, end);
    if (a.kind === "ok") { longest = Math.max(longest, a.e2e_ms); ok.push({ ttft: a.ttft_ms, e2e: a.e2e_ms, out: a.out_tokens, tok: a.tok_s }); held += Number(a.held === true); }
    else { failures++; silent ||= a.word === "timeout" && ok.length === 0; errWords.set(a.word, (errWords.get(a.word) ?? 0) + 1); }
  } });
  forget();
  const unfinished = started - ended;
  // The load's own end cut every request: none had its answer in time, which is an error and no load of nothing at speed 0.
  if (ended === 0 && !stopped?.aborted) {
    ended = failures = Math.max(started, o.concurrency);
    errWords.set("timeout", failures);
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
  const failed = failures > R.failed * ended;
  const asked = o.limit === null || wall <= 0 ? null : ok.length / (wall / 1000) / o.limit;
  const result = {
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
    warm_requests: warmed.requests,
    steady: warmed.steady,
    enough: ok.length >= R.least_requests && wall >= R.least_ms,
    failed,
    asker_percent: asked === null ? null : Math.min(100, Math.round(asked * 100)),
    asker_near_limit: asked !== null && asked > R.asker_share,
    held_back: held * 2 > ok.length,
    figures: failed ? untimed(reckoner.result({ gpus: o.gpus, unfinished })) : reckoner.result({ gpus: o.gpus, unfinished }),
  };
  // The times of the ones that did not fail are no speed of an engine that fails.
  return !failed ? result : { ...result, throughput_tok_s: null, ttft_ms: { p50: null, p90: null, p99: null }, e2e_ms: { p50: null, p90: null },
    tok_s_per_user: { p50: null, p10: null }, ms_per_token: { p50: null, p90: null, p99: null } };
}

/** Every request of a load that ended in an error, whatever its word. */
const errorCount = (errors: Record<string, number>): number => Object.values(errors).reduce((n, v) => n + v, 0);

/** "8 requests", "1 error": a count and its word. */
export const counted = (n: number, word: string): string => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;

/** One line per load once it ended, as a person reads it while the loads run: failed when no request was answered. */
function humanLoad(l: LoadResult, m: Marks = marks()): string {
  const ms = l.ms_per_token.p50 === null ? "" : `, ${fmt(l.ms_per_token.p50)} ms per token`;
  const status = l.ok === 0 || l.failed ? m.failed : l.ok < l.requests || l.ok < l.concurrency || !l.steady ? m.wait : m.done;
  return `${status} load ${l.concurrency}  ${counted(l.requests, "request")}, ${counted(errorCount(l.errors), "error")}${l.failed && l.ok > 0 ? ", failed" : ms}${l.steady ? "" : ", not steady"}`;
}

/** The line a load shows while it runs, on a terminal only: the done line takes its place. */
function runningLoad(concurrency: number, what: string, seconds: number, m: Marks = marks()): string {
  return `${m.going} load ${concurrency}  ${what}, up to ${fmt(seconds)} s`;
}

/** The most time the loads take together, as the first line says it: "7 min", or "20 s" under a minute. */
const inAll = (loads: number, seconds: number | undefined): string => {
  const s = loads * (seconds ?? BENCH_RULES.load_ms / 1000);
  return s < 60 ? `${fmt(s)} s` : `${fmt(Math.ceil(s / 60))} min`;
};

/** What stands against a load, each as the lines a terminal shows. In the result each is one text (data.notes). */
type Settled = Pick<LoadResult, "concurrency" | "failed" | "steady" | "asker_near_limit" | "enough"> & { held_back?: boolean };
function doubts(loads: readonly Settled[]): string[][] {
  const at = (which: (l: Settled) => boolean): string | null => {
    const some = loads.filter(which).map(l => l.concurrency);
    return some.length ? `${some.length === 1 ? "load" : "loads"} ${some.join(", ")}` : null;
  };
  const say = (where: string | null, ...lines: string[]): string[][] => where === null ? [] : [lines.map(l => l.replace("AT", where).replace(/^l/, "L"))];
  return [
    ...say(at(l => l.failed), "AT failed.", `Over ${BENCH_RULES.failed * 100} in 100 requests ended in an error, so there is no speed.`),
    ...say(at(l => !l.steady), "AT did not settle while warming up.", "The numbers there can still move."),
    ...say(at(l => l.held_back === true && !l.failed), "At AT the words came in a few large pieces.", "Something in front of the engine, such as a proxy, holds them back, so no time per token is told. Measure at the engine's own address."),
    ...say(at(l => l.asker_near_limit), "At AT this computer was near its own limit.", "Your server may be faster than this."),
    ...say(at(l => !l.enough && !l.failed), "AT counted too little for a sure number.", `Sure means ${BENCH_RULES.least_requests} requests and ${BENCH_RULES.least_ms / 1000} seconds. A longer measurement can help.`),
  ];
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
function loadTable(loads: { concurrency: number }[], rows: [string, ...(number | null)[]][], width?: number): string {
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
    if (n < 1 || n > OPEN_MAX) throw usage(`--loads takes a concurrency from 1 to ${OPEN_MAX}.`, n > OPEN_MAX ? `This CLI keeps at most ${OPEN_MAX} requests open. More would wait here and not in your engine.` : undefined);
    out.push(n);
  }
  return out.sort((a, b) => a - b);
}

export function intArg(p: Parsed, name: string, min: number, max: number, dflt: number): number {
  const n = num(p, name, min, max) ?? dflt;
  if (!Number.isInteger(n)) throw usage(`--${name} must be a whole number.`);
  return n;
}

export function counts(p: Parsed) {
  const seconds = num(p, "seconds", 10, 3_600);
  if (seconds !== undefined && !Number.isInteger(seconds)) throw usage("--seconds must be a whole number.");
  const requestsN = num(p, "requests", 1, 10_000);
  if (requestsN !== undefined && !Number.isInteger(requestsN)) throw usage("--requests must be a whole number.");
  return { seconds, requestsN };
}

function loadProgress(io: Io, loads: number[], seconds: number | undefined, requestsN: number | undefined, opened: number, i: number, c: number) {
  const live = !io.json && colourOn(io.tty?.err === true);
  const progressWidth = () => !io.json && io.tty?.err ? terminalWidth(io.tty.errColumns) : undefined;
  const left = loads.length * BENCH_RULES.load_ms - (performance.now() - opened) - (loads.length - 1 - i) * BENCH_RULES.later_ms;
  const windowMs = seconds !== undefined ? seconds * 1000 : Math.max(2 * BENCH_RULES.least_ms, left);
  const columns = progressWidth();
  let redraw = "";
  const show = (what: string): void => {
    if (!live || !columns) return;
    // Leave one cell free so a terminal never adds another row while the load runs.
    const status = progressLine(runningLoad(c, what, Math.round(windowMs / 1000)), columns - 1);
    io.err((progressWidth() === columns ? redraw : "") + status);
    redraw = REDRAW.repeat(status.split("\n").length);
  };
  const counting = requestsN !== undefined ? counted(requestsN, "request") : `at least ${counted(Math.max(BENCH_RULES.least_requests, 4 * c), "request")}`;
  show(BENCH_RULES.warm_ms > 0 ? "warming up" : counting);
  const window: LoadWindow = { concurrency: c, requests: requestsN, windowMs, signal: io.signal,
    onWarm: w => {
      if (BENCH_RULES.warm_ms <= 0) return;
      event(io, { event: "bench_warm", concurrency: c, ...w });
      show(counting);
    } };
  return { window, finish(done: string) {
    if (!io.json) {
      const current = progressWidth();
      io.err((current === columns ? redraw : "") + paintLines(progressLine(done, current), live));
    }
  } };
}

interface LoadWindow {
  concurrency: number;
  signal?: AbortSignal;
  requests?: number;
  windowMs: number;
  onWarm(w: { steady: boolean; requests: number; seconds: number }): void;
}

type CallResult = Exclude<Awaited<ReturnType<typeof oneCall>>, { kind: "dropped" }>;

/** Claim a place before sending. A stopped call still used its place. */
async function calls(call: Call, concurrency: number, signal: AbortSignal, more: () => boolean,
  ended: (a: CallResult, end: number, start: number) => void, send = fetch, idleMs = READ_IDLE_MS): Promise<void> {
  async function worker() {
    while (!signal.aborted && more()) {
      const start = performance.now(), a = await oneCall(call, signal, idleMs, send);
      if (a.kind === "dropped") return;
      ended(a, performance.now(), start);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
}

/** Only zeros go to the local echo, in both directions. */
async function callLimit(o: { bodyBytes: number; answerBytes: number; concurrency: number; signal?: AbortSignal }) {
  const ms = BENCH_RULES.asker_ms;
  if (ms <= 0 || o.signal?.aborted) return null;
  const echo = await startEcho(o.answerBytes);
  if (!echo) return null;
  try {
    const call: Call = { url: echo.base, method: "POST", headers: {}, body: new Uint8Array(o.bodyBytes) };
    const timeout = AbortSignal.timeout(ms), signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
    let parts = 0;
    const began = performance.now();
    await calls(call, o.concurrency, signal, () => performance.now() - began < ms,
      a => { if (a.kind === "ok" && a.bytes === o.answerBytes) parts++; }, ownFetch);
    return o.signal?.aborted || !parts ? null : { requests_s: parts * 1000 / (performance.now() - began) };
  } finally { echo.stop(); }
}

/**
 * Each load gets a share of the remaining calls. Both phases spend it at dispatch, even on cancellation. No call starts
 * after the deadline, and the ones in flight then get as long as the longest answer here took: a slow model is no failed one.
 */
async function measure(o: LoadWindow, call: Call, budget: number, deadline: number, collect: (a: CallAnswer) => void, save?: Saver) {
  const R = BENCH_RULES, opened = performance.now();
  const over = new AbortController(), signal = o.signal ? AbortSignal.any([o.signal, over.signal]) : over.signal;
  let tooLarge = false, silent = false, longest = 0;
  const endAt = (at: number, what: AbortController): (() => void) => {
    let timer = setTimeout(() => {
      if (longest > 0) timer = setTimeout(() => what.abort(), longest);
      else if (what === over) what.abort();
    }, Math.max(0, at - performance.now()));
    return () => clearTimeout(timer);
  };
  const forget = endAt(deadline, over);
  let streak = 0, stopped = false, timedOut = false, turnedAway = 0;
  const failedCalls = (count: number) => {
    streak += count;
    if (streak >= 8) stopped = true;
    if (tooLarge || stopped) over.abort();
  };
  const heard = (a: CallResult) => {
    if (a.kind === "ok") { streak = 0; return; }
    if (a.word === "too_large") tooLarge = true;
    if (a.word === "http_3xx" || a.word === "http_4xx") turnedAway++;
    failedCalls(1);
  };
  const warmEnd = Math.min(deadline, opened + Math.min(R.warm_ms, Math.max(o.windowMs - R.least_ms, o.windowMs / 2)));
  const n = 2 * o.concurrency, took: number[] = [];
  const mean = (values: number[]) => values.reduce((sum, ms) => sum + ms, 0) / values.length;
  let warm = 0, refused = 0, steady = R.warm_ms <= 0;
  const errWords = new Map<string, number>();
  let started = 0, ended = 0, failures = 0, peak = 0, firstStart = Infinity, lastEnd = 0;
  const least = Math.max(save ? R.least_saved : R.least_requests, 4 * o.concurrency), reckoner = new Reckoner(o.concurrency);
  let unfinished = 0;
  try {
    const hung = new AbortController();
    const forgetWarm = endAt(warmEnd, hung);
    try {
      await calls(call, o.concurrency, AbortSignal.any([signal, hung.signal]), () => {
        if (steady || silent || warm >= Math.floor(budget / 2) || performance.now() >= warmEnd) return false;
        warm++;
        return true;
      }, a => {
        heard(a);
        if (a.kind === "error") {
          refused++;
          silent ||= a.word === "timeout" && !took.length;
          return;
        }
        longest = Math.max(longest, a.e2e_ms);
        took.push(a.e2e_ms);
        if (steady || took.length < 2 * n) return;
        const early = mean(took.slice(-2 * n, -n));
        steady = Math.abs(mean(took.slice(-n)) - early) <= R.within * early;
      }, fetch, o.windowMs);
    } finally { forgetWarm(); }
    // A warmup cut short by its timer also spent its calls. Count those separately from measured failures.
    if (!tooLarge && !stopped && !o.signal?.aborted) {
      const expired = warm - took.length - refused;
      refused += expired;
      failedCalls(expired);
    }
    const warmed = { steady, requests: warm, failures: refused, seconds: Math.round((performance.now() - opened) / 100) / 10 };
    if (!o.signal?.aborted) o.onWarm(warmed);
    await calls(call, o.concurrency, signal, () => {
      const now = performance.now();
      if (silent || warm + started >= budget) return false;
      if (o.requests === undefined) {
        if (ended > failures && failures > R.failed * Math.max(least, ended)) return false;
        if (started >= least && lastEnd - firstStart >= R.least_ms) return false;
      }
      if (now >= deadline) { timedOut = true; return false; }
      if (!started) firstStart = now;
      started++;
      peak = Math.max(peak, started - ended);
      return true;
    }, (a, end, start) => {
      heard(a);
      ended++;
      const row: BenchRow = { load: o.concurrency, n: ended, sent_ms: tenth(start - firstStart), end_ms: tenth(a.kind === "ok" ? a.e2e_ms : end - start),
        ...(a.kind === "ok" ? { first_byte_ms: tenth(a.ttfb_ms), bytes: a.bytes, ...(a.pieces && { pieces_ms: a.pieces.map(tenth) }) } : { error: a.word }) };
      reckoner.add(row);
      save?.row(row);
      lastEnd = Math.max(lastEnd, end);
      if (a.kind === "ok") { longest = Math.max(longest, a.e2e_ms); collect(a); return; }
      failures++;
      silent ||= a.word === "timeout" && ended === failures;
      errWords.set(a.word, (errWords.get(a.word) ?? 0) + 1);
    }, fetch, o.windowMs);
    unfinished = started - ended;
    if (!o.signal?.aborted && !tooLarge && !stopped && started > ended) {
      timedOut = true;
      errWords.set("timeout", (errWords.get("timeout") ?? 0) + started - ended);
      failures += started - ended;
      ended = started;
      lastEnd = performance.now();
    }
    return { warmed, errWords, failures, ended, wall: Math.max(0, lastEnd - firstStart), tooLarge, stopped, timedOut, peak, longest, taken: warm + started > turnedAway, figures: reckoner.result({ unfinished, stream: false }) };
  } finally { forget(); }
}

/** `more` names the option for a load whose longest answer took this long, or 0 where none came. `taken`: not every call was turned away. */
async function callLoad(call: Call, window: LoadWindow, budget: number, deadline: number, more: (longest: number) => string, saver?: Saver) {
  const whole: number[] = [], first: number[] = [];
  let min = Infinity, max = 0, total = 0;
  const measured = await measure(window, call, budget, deadline, a => {
    whole.push(a.e2e_ms);
    first.push(a.ttfb_ms);
    min = Math.min(min, a.bytes);
    max = Math.max(max, a.bytes);
    total += a.bytes;
  }, saver);
  const { warmed, errWords, failures, ended, wall, tooLarge, stopped, timedOut, peak, longest, taken } = measured;
  const inSeconds = counted(Math.max(1, Math.round(window.windowMs / 1000)), "second");
  if (tooLarge || (!ended && !stopped)) return { error: new CliError("bench_failed",
    tooLarge ? ANSWER_LIMIT : longest > 0
      ? `The server answers, but not fast enough to be counted in ${inSeconds}.${more(longest)}`
      : `The server gave no whole answer in ${inSeconds}.${more(0)}`, "refused",
    tooLarge ? undefined : "No requests were counted. Ask before measuring again.",
    { data: { requests: ended, failures, warm_requests: warmed.requests, warm_failures: warmed.failures } }) };
  const incomplete = peak < window.concurrency;
  const ok = whole.length, failed = !ok || failures > BENCH_RULES.failed * ended;
  const rate = failed || !wall ? null : ok * 1000 / wall;
  const limit = failed || incomplete ? null : await callLimit({ bodyBytes: call.body?.byteLength ?? 0, answerBytes: Math.round(total / ok),
    concurrency: window.concurrency, signal: window.signal });
  const share = limit && rate !== null ? rate / limit.requests_s : null;
  const round = (v: number | null) => v === null ? null : Math.round(v * 1000) / 1000;
  const times = (values: number[]) => {
    values.sort((a, b) => a - b);
    const at = (p: number) => failed ? null : round(percentile(values, p));
    return { p50: at(50), p95: at(95), max: at(100) };
  };
  const row = {
    concurrency: window.concurrency, requests: ended, ok, failures, errors: Object.fromEntries(errWords),
    requests_s: round(rate), ttfb_ms: times(first), e2e_ms: times(whole),
    answer_bytes: { min: ok ? min : null, max: ok ? max : null }, same_size: ok ? min === max : null,
    warm_requests: warmed.requests, warm_failures: warmed.failures, steady: warmed.steady, failed, incomplete,
    enough: !incomplete && ok >= BENCH_RULES.least_requests && wall >= BENCH_RULES.least_ms,
    asker_percent: share === null ? null : Math.min(100, Math.round(share * 100)),
    asker_near_limit: share !== null && share > BENCH_RULES.asker_share,
  };
  return { row, stopped, timedOut, taken, figures: failed ? untimed(measured.figures) : measured.figures };
}

/** What the first table leaves out, each row only where a number of it can be said. */
function moreRows(figures: readonly Figures[]): [string, ...(number | null)[]][] {
  const row = (label: string, of: (f: Figures) => number | null | undefined): [string, ...(number | null)[]][] => {
    const values = figures.map(f => of(f) ?? null);
    return values.some(v => v !== null) ? [[label, ...values]] : [];
  };
  return [
    ...row("first token p99 ms", f => f.first_token_ms?.p99), ...row("first byte p99 ms", f => f.first_byte_ms?.p99),
    ...row("ms per token p99", f => f.token_ms?.p99),
    ...row("piece gap ms", f => f.gap_ms?.p50), ...row("piece gap p99 ms", f => f.gap_ms?.p99),
    ...row(`token ${NTH} ms`, f => f.nth_token_ms?.p50), ...row(`token ${NTH} p99 ms`, f => f.nth_token_ms?.p99),
    ...row("completion p99 ms", f => f.first_byte_ms ? null : f.request_ms.p99), ...row("whole p99 ms", f => f.first_byte_ms ? f.request_ms.p99 : null),
    ...row("tokens/s per GPU", f => f.output_tokens_s_gpu),
  ];
}
/** Why a number is not there, with what brings it. */
export function missing(figures: readonly Figures[]): string[] {
  const has = (name: string, why?: string) => figures.some(f => name in f.not_measured && (why === undefined || f.not_measured[name] === why));
  const few = figures.filter(f => f.load !== null && f.ok > 0 && f.requests_s !== null && f.request_ms.p99 === null);
  return [
    ...(few.length ? [`A p99 needs ${leastFor(99)} answers${figures.length > 1 && few.length < figures.length ? ` and is left out at load ${few.map(f => f.load).join(", ")}` : ""}. Add --requests ${leastFor(99)}.`] : []),
    ...(has("nth_token_ms", "pieces_hold_several_tokens") ? [`Token ${NTH} can't be timed: your engine sends several tokens in a piece and doesn't count them as it goes. For the same reason the time of each token can read too short.`] : []),
    ...slowEnd(figures),
  ];
}
/** Requests that the end of a load cut. They are the slowest ones, so a percentile without them reads better than the engine is. */
export const unended = (figures: readonly Figures[]): string[] => figures.flatMap(f => f.unfinished <= 0 ? [] : [`${f.load === null ? "" : `At load ${f.load}, `}${counted(f.unfinished, "request")} had not ended when the time was over. ${f.unfinished === 1 ? "It is" : "They are"} in no other number.`]);
export const SAVED = "Saved summary.json and results.jsonl on this computer. They hold no text of a request or an answer.";

async function benchCall(p: Parsed, io: Io, base: string, asks?: AsksAgain): Promise<Result> {
  if (["model", "input-tokens", "output-tokens"].some(name => p.flags.has(name))) {
    throw usage("Use --request without --model, --input-tokens or --output-tokens.");
  }
  const loads = parseLoads(str(p, "loads") ?? "1,8,32");
  const { seconds, requestsN } = counts(p);
  const request = readCall(req(p, "request", "the request file"), base);
  const { call, inputs } = request;
  const { apiKey, keyEnv } = engineKey(p);
  if (apiKey !== undefined) call.headers.authorization = `Bearer ${apiKey}`;
  const output = str(p, "out"), force = bool(p, "force");
  const out = output === undefined ? undefined : resolve(pathArg(output));
  const folder = str(p, "save") === undefined ? undefined : resolve(pathArg(str(p, "save")!));
  const maxCalls = requestsN ?? 10_000, perLoadMs = seconds === undefined ? BENCH_RULES.load_ms : seconds * 1000;
  const question = await approveCall(io, str(p, "agreed"), request, agreed => { const again = typedAgain(p, { agreed }); return folder === undefined ? again : inTerminal(again); }, { base, loads, maxCalls, perLoadMs, automatic: requestsN === undefined, keyEnv, out, save: folder, force });
  if (question) return question;
  const save = callOutput(out, force, inputs), saver = folder === undefined ? undefined : openSave(folder, force);
  try {
  event(io, { event: "bench_replay", message: REPLAY_WARNING });
  if (!io.json) io.err(progressLine(`${REPLAY_WARNING} No request starts after ${inAll(loads.length, seconds)}.`, io.tty?.err ? terminalWidth(io.tty.errColumns) : undefined));
  // The warmup, the loads before that ended late, and time for some answers that count.
  const more = (longest: number) => perLoadMs >= 3_600_000 ? "" : !longest ? " If it needs longer, give each load more time with --seconds."
    : ` Give each load more time with --seconds ${Math.min(3600, 10 * Math.ceil(Math.max(BENCH_RULES.warm_ms + (loads.length + 2) * longest, perLoadMs + longest) / 10_000))}.`;
  // No probe or traffic lookup. Every real request, including warmup, uses just the approved call. So nobody knows what
  // the server had counted before, and a later brief only hears that these requests are in its counts.
  const takeBack = asks?.(call.url);
  let noted = takeBack !== null, none = true;
  type Load = NonNullable<Awaited<ReturnType<typeof callLoad>>["row"]>;
  const results: Load[] = [], figures: (Figures & Quality)[] = [], started_utc = nowUtc(), opened = performance.now();
  const end = opened + perLoadMs * loads.length;
  let remaining = maxCalls, partialReason = "";
  for (const [i, c] of loads.entries()) {
    const now = performance.now();
    if (io.signal?.aborted || !remaining || now >= end) break;
    const budget = Math.ceil(remaining / (loads.length - i)), deadline = Math.min(end, now + perLoadMs);
    const { row, error, stopped, timedOut, taken, figures: told } = await callLoad(call, { concurrency: c, signal: io.signal, requests: requestsN, windowMs: deadline - now,
      onWarm: w => { if (BENCH_RULES.warm_ms > 0) event(io, { event: "bench_warm", replay: true, concurrency: c, ...w }); } }, budget, deadline, more, saver);
    // Again after each load, for a server that started anew while it was asked.
    if (taken !== false) { none = false; noted = asks?.(call.url) !== null; }
    if (io.signal?.aborted) break;
    if (!row) {
      if (!results.length) throw error;
      partialReason = error.message;
      break;
    }
    remaining -= row.warm_requests + row.requests;
    results.push(row);
    figures.push({ ...told, steady: row.steady, enough: row.enough, failed: row.failed, asker_percent: row.asker_percent, warm_requests: row.warm_requests });
    event(io, { event: "bench_load", ...row });
    const mark = row.failed ? marks().failed : row.failures || row.incomplete || !row.steady ? marks().wait : marks().done;
    if (!io.json) io.err(`${mark} load ${c}  ${counted(row.requests, "request")}, ${fmt(row.failures)} failed`);
    if (stopped) { partialReason = "Eight requests in a row failed."; break; }
    if (timedOut) partialReason = "The time limit cut a load short.";
    if (!row.ok) break;
  }
  // A wrong path or a missing key: the server turned every call away, so none came to the model or into its counts.
  if (none) takeBack?.();
  if (io.signal?.aborted) throw new CliError("bench_failed", "The benchmark stopped before it finished.", "refused",
    "No file was written. Run the benchmark again only with permission.");
  const sizes = new Set(results.flatMap(l => l.ok ? [l.answer_bytes.min, l.answer_bytes.max] : []));
  const partial = !!partialReason || results.length < loads.length || results.some(l => l.incomplete);
  const data = { schema: "rightnow-bench-call.v1", answers_checked: false, partial, same_size: sizes.size ? sizes.size === 1 : null, loads: results };
  const noSpeed = results.every(l => l.failed);
  if (!noSpeed) save({ ...data, figures: figures.map(short) });
  const notes = doubts(results.filter(l => l.requests)).map(lines => lines.join(" "));
  if (partial) notes.push("The result is partial.");
  if (partialReason) notes.push(partialReason);
  else if (results.length < loads.length && results.at(-1)?.ok) notes.push("The request or time limit left some loads unmeasured.");
  for (const l of results) {
    if (l.incomplete) notes.push(`Load ${l.concurrency} was incomplete. Fewer requests ran at once.`);
  }
  notes.push("The answers were not checked.");
  if (data.same_size === false) notes.push("Answer sizes varied.");
  if (results.some(l => l.errors.timeout)) notes.push("Some requests timed out. If the server needs longer, give each load more time with --seconds.");
  if (results.some(l => !l.failed && !l.incomplete && l.asker_percent === null)) notes.push("This computer's request limit could not be measured.");
  if (!noted) notes.push("This computer could not keep a note of these requests. Until the server starts again, do not read its sizes with rightnow brief.");
  notes.push("Keep these numbers here for comparison after the run.");
  notes.push(...unended(figures));
  if (noSpeed && (out !== undefined || saver)) notes.push("No file was written.");
  const files = noSpeed ? undefined : saver?.done(summaryOf({ model: null, endpoint: endpointWord(call.url), started_utc, gpus: null, exact_length: null,
    work: { of: "request", body_bytes: call.body?.byteLength ?? 0, loads }, loads: figures, notes: [...notes] }));
  if (files) notes.push(SAVED);
  const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
  const at = (f: (l: Load) => number | null) => results.map(f);
  const text = loadTable(results, [
    ["warmup failures", ...at(l => l.warm_failures)],
    ["requests", ...at(l => l.requests)], ["failed", ...at(l => l.failures)],
    ["requests/s", ...at(l => l.requests_s)], ["first byte ms", ...at(l => l.ttfb_ms.p50)],
    ["whole median ms", ...at(l => l.e2e_ms.p50)], ["whole p95 ms", ...at(l => l.e2e_ms.p95)],
    ["slowest ms", ...at(l => l.e2e_ms.max)],
    ...moreRows(figures),
  ], width) + "\n" + (width ? fitHint(notes.join("\n"), width) : notes.join("\n"));
  return { command: "bench", data: { ...data, figures: figures.map(short), ...(files && { files }), notes: [REPLAY_WARNING, ...notes] }, text,
    ...(noSpeed && { exit: "refused" as const, exitMeans: "Too many requests failed to report a speed." }) };
  } finally { saver?.drop(); }
}

export const BENCH_REQUEST = "Use JSON up to 64 KB with schema set to rightnow-request.v1, method POST or GET and a path starting with one slash, without a query. Optional fields are content_type, accept and a relative body_file for POST (up to 32 MB, no links). No keys or extra headers. Omit both token flags. Answers over 256 MB stop the load.";
export const BENCH_OUT = "Save numbers as rightnow-bench.v1 or, with --request, local rightnow-bench-call.v1 JSON.";
export const BENCH_REQUESTS = "Use 1 to 10000. With --request this caps all loads together, including warmup (default 10000). With --model it counts replies per load after one extra probe and the warmup. By default aim for 20 seconds and at least 60 requests or four times the load, whichever is higher.";
export const BENCH_SECONDS = "Allow 10 to 3600 seconds per load including warmup. Default 140 seconds each, 7 minutes for three. With --model the loads share that time. With --request no call starts after the limit. Requests in progress get as long as the longest answer took.";
const BENCH_FAILED = "No request produced a usable measurement.";

/** Called right before the first request: what is asked from then on stands in the engine's own counts. */
export type BeforeAsking = (base: string, o: { apiKey?: string; signal?: AbortSignal }) => Promise<void>;
/** The same for a request that is repeated as it stands: this takes its address alone and asks nothing. It gives what takes the note back, null where none could be kept. */
export type AsksAgain = (url: string) => (() => void) | null;
export const BENCH_COMMAND: Omit<Command, "run"> & { run(p: Parsed, io: Io, before?: BeforeAsking, asks?: AsksAgain): Promise<Result> } = {
  words: ["bench"],
  summary: "Use --model for /v1/completions and --request for all other servers. Ask first. With --request, show data.ask and wait for yes. " + REPLAY_WARNING + " By default no replay starts after 7 minutes. Show data.notes. Never use these numbers for pricing.",
  params: [
    { name: "url", type: "string", required: true, description: "Server base URL, such as http://127.0.0.1:8000." },
    { name: "model", type: "string", description: "Served name for synthetic requests to /v1/completions. Omit with --request." },
    { name: "request", type: "string", description: BENCH_REQUEST },
    { name: "agreed", type: "string", description: "Only after yes to data.ask, repeat the same --request call with data.agreed." },
    { name: "loads", type: "string", description: "Up to six comma-separated loads of 1 to 256 concurrent requests (default 1,8,32)." },
    { name: "input-tokens", type: "number", numeric: { integer: true, minimum: 16, maximum: 32_768 }, description: "Words of synthetic input per request, 16 to 32768 (default 512)." },
    { name: "output-tokens", type: "number", numeric: { integer: true, minimum: 8, maximum: 8_192 }, description: "Requested output tokens per reply, 8 to 8192 (default 256). A fixed length is unconfirmed when data.exact_length is false." },
    { name: "requests", type: "number", numeric: { integer: true, minimum: 1, maximum: 10_000 }, description: BENCH_REQUESTS },
    { name: "seconds", type: "number", numeric: { integer: true, minimum: 10, maximum: 3_600 }, description: BENCH_SECONDS },
    API_KEY_ENV_PARAM,
    { name: "out", type: "string", description: BENCH_OUT },
    { name: "save", type: "string", mcp: false, description: "Save summary.json and results.jsonl in this folder, for your engineers. Numbers only, no text of a request or an answer. Nothing is sent." },
    { name: "gpus", type: "number", mcp: false, numeric: { integer: true, minimum: 1, maximum: 1_024 }, description: "How many GPUs serve this address, for the tokens per second of each. It can't be seen from outside." },
    { name: "traffic", type: "string", mcp: false, description: "A trace from rightnow trace import. Plays its busiest stretch again with --model: the same times and lengths, made-up words. Asks first." },
    { name: "more-load", type: "number", mcp: false, numeric: { integer: true, minimum: 1, maximum: 100 }, description: "With --traffic, this many percent more requests a second, such as 25. It asks for a yes of its own." },
    ...COMPARE_PARAMS,
    { name: "force", type: "boolean", description: "Replace --out if it exists." },
  ],
  booleans: ["force"],
  readOnly: false,
  changesMachine: false,
  // It reaches the address its call names, beyond this machine (an MCP host reads it as openWorldHint).
  sendsOut: true,
  async run(p, io, before, asks) {
    if (COMPARES.some(name => p.flags.has(name))) return compareSaved(p);
    only(p, ["url", "model", "request", "agreed", "loads", "input-tokens", "output-tokens", "requests", "seconds", "api-key-env", "out", "save", "gpus", "traffic", "more-load", "force"]);
    const url = req(p, "url", "the engine to measure, e.g. http://127.0.0.1:8000");
    if (p.flags.has("request")) {
      if (url.includes("?")) throw usage("Leave the query out of --url and use --api-key-env for the key.");
      if (["gpus", "traffic", "more-load"].some(name => p.flags.has(name))) throw usage("Use --gpus, --traffic and --more-load with --model.");
      return benchCall(p, io, upstreamBase(url, "--url"), asks);
    }
    const played = p.flags.has("traffic");
    if (p.flags.has("agreed") && !played) throw usage("Use --agreed only with --request or --traffic.");
    if (p.flags.has("more-load") && !played) throw usage("--more-load needs your traffic.", "Make a trace with rightnow trace import and give it to --traffic.");
    // An address given with its /v1 (as an OpenAI client takes it) is the same engine.
    const base = upstreamBase(url, "--url").replace(/\/v1\/?$/u, "");
    const model = req(p, "model", "the name the engine serves the model under");
    if (model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)) throw usage("--model takes 1 to 200 characters with no control characters.");
    // The request carries the name byte for byte, for the engine knows no other. Whatever is read of it holds no hidden sign.
    const shown = clean(model, 200);
    const gpus = p.flags.has("gpus") ? intArg(p, "gpus", 1, 1_024, 1) : undefined;
    if (played) return benchTraffic(p, io, { base, model, shown, gpus }, before);
    const loads = parseLoads(str(p, "loads") ?? "1,8,32");
    const input = intArg(p, "input-tokens", 16, 32_768, 512);
    const output = intArg(p, "output-tokens", 8, 8_192, 256);
    const { seconds, requestsN } = counts(p);
    const { apiKey } = engineKey(p);
    const out = str(p, "out");
    // Checked before the first request: minutes of measuring are never lost to an --out that cannot be written.
    const where = out === undefined ? null : freshOut(pathArg(out), bool(p, "force"));
    const saver = p.flags.has("save") ? openSave(str(p, "save")!, bool(p, "force")) : undefined;
    const figures: (Figures & Quality)[] = [];
    try {
    // On a terminal each load shows while it runs (up to --seconds), then its done line is drawn in its place.
    const progressWidth = () => !io.json && io.tty?.err ? terminalWidth(io.tty.errColumns) : undefined;
    if (!io.json) io.err(modelLine(`${marks().going} Measuring`, shown,
      `at load${loads.length === 1 ? "" : "s"} ${loads.join(", ")}, up to ${inAll(loads.length, seconds)}`, progressWidth()));
    const data: BenchData = {
      schema: "rightnow-bench.v1",
      version: VERSION,
      model: shown,
      endpoint: endpointWord(base),
      input_tokens: input,
      output_tokens: output,
      exact_length: true,
      started_utc: nowUtc(),
      loads: [],
      notes: [],
    };
    // First what this CLI itself can do at each load, before the engine hears of it: it then has the machine to itself.
    const opened = performance.now();
    const limits: (number | null)[] = [];
    for (const c of loads) limits.push((await askerLimit({ input, output, concurrency: c, signal: io.signal }))?.requests_s ?? null);
    await before?.(base, { apiKey, signal: io.signal });
    // One probe first: an engine that refuses the exact-length fields (400 or 422) is measured with a plain body, and
    // reported counts below tell us if the engine actually delivered the requested length.
    // One that answers nothing in the time of a load ends the command here: every load would only wait as long again.
    const first = (seconds ?? BENCH_RULES.load_ms / 1000) * 1000, silentS = Math.round(Math.min(READ_IDLE_MS, first) / 1000);
    const quiet = setTimeout(() => {
      if (io.json || io.onEvent) event(io, { event: "still_asking", of: "engine", ends_after_s: silentS });
      if (!io.json) io.err(progressLine(`${marks().wait} Your engine has not answered yet. This ends by itself after ${silentS} s.`, progressWidth()));
    }, STILL_ASKING_MS);
    const over = AbortSignal.timeout(first);
    const probe = await oneRequest({ base, model, prompt: makePrompt(16), output: 8, apiKey, signal: io.signal ? AbortSignal.any([io.signal, over]) : over, idleMs: first,
      onText: () => clearTimeout(quiet) })
      .finally(() => clearTimeout(quiet));
    if (!io.signal?.aborted && (probe.kind === "dropped" || (probe.kind === "error" && probe.word === "timeout"))) {
      throw new CliError("bench_failed", `Your engine did not finish one short answer in ${probe.kind === "dropped" ? Math.round(first / 1000) : silentS} s.`, "refused",
        "Check that the engine runs and has loaded its model. If its first answer takes longer, give it more time with --seconds.");
    }
    const plain = probe.kind === "error" && (probe.word === "http_400" || probe.word === "http_422");
    data.exact_length = !plain;
    const shorter: number[] = [];
    // Keep the human sample count out of the saved document and all agent events.
    const timedReplies: number[] = [];
    for (const [i, c] of loads.entries()) {
      if (io.signal?.aborted && !io.onEvent) break;
      const progress = loadProgress(io, loads, seconds, requestsN, opened, i, c);
      const { exact, shorter: below, timed, figures: told, ...result } = await runLoad({ base, model, input, output, apiKey, plain, limit: limits[i]!, gpus, save: saver, ...progress.window });
      figures.push({ ...told, steady: result.steady, enough: result.enough, failed: result.failed, asker_percent: result.asker_percent, held_back: result.held_back, warm_requests: result.warm_requests });
      shorter.push(below);
      timedReplies.push(timed);
      data.exact_length &&= exact;
      data.loads.push(result);
      // A shell sees completed loads only. Embedded progress readers retain their partial counts.
      if (!io.signal?.aborted || io.onEvent) event(io, { event: "bench_load", ...result });
      if (io.signal?.aborted) break;
      if (!io.json) progress.finish(humanLoad(result));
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
          word === null || word === "timeout"
            ? "No request finished in the time of the load. Give each load more time with --seconds, or ask for less with --output-tokens."
            : `Every request failed with ${word}. Check --url and --model before measuring again.`,
        );
      }
    }
    // A cancelled call can already have completed a few requests. Those progress events still stand,
    // but a partial run must not replace a complete file or offer its measurements for comparison.
    if (io.signal?.aborted) throw new CliError("bench_failed", "The benchmark stopped before it finished.", "refused",
      "No file was written. Run the benchmark again only with permission.");
    const against = doubts(data.loads);
    data.notes = against.map(lines => lines.join(" "));
    // A file of loads without one speed would only stand in the way of a later good one.
    const noSpeed = data.loads.every(l => l.failed);
    if (where !== null && !noSpeed) writeOutFile(where, JSON.stringify({ ...data, figures: figures.map(short) }, null, 2), { force: bool(p, "force"), keep: { noun: "result" } });
    const files = noSpeed ? undefined : saver?.done(summaryOf({ model: shown, endpoint: data.endpoint, started_utc: data.started_utc, gpus: gpus ?? null, exact_length: data.exact_length,
      work: { of: "loads", input_words: input, output_tokens: output, loads }, loads: figures, notes: data.notes }));
    // One column a load and one row a number, each named in full. The ms per token,
    // the tokens per second for each request and unmarked times are medians. Show p90 for first text and completion.
    // The row of one request stands under the row of all of them, so its name stays short enough for a narrow terminal.
    const at = (f: (l: LoadResult) => number | null) => data.loads.map(f);
    const rowsOf: [string, ...(number | null)[]][] = [
      ["requests", ...at((l) => l.requests)],
      ["errors", ...at((l) => errorCount(l.errors))],
      ["ms per token", ...at((l) => l.ms_per_token.p50)],
      ["tokens per second", ...at((l) => l.throughput_tok_s)],
      ["  for each request", ...at((l) => l.tok_s_per_user.p50)],
      ["first token ms", ...at((l) => l.ttft_ms.p50)],
      ["first token p90 ms", ...at((l) => l.ttft_ms.p90)],
      ["completion ms", ...at((l) => l.e2e_ms.p50)],
      ["completion p90 ms", ...at((l) => l.e2e_ms.p90)],
      ...moreRows(figures),
    ];
    // A partial load still has useful measurements. Name the stream errors separately.
    for (const [word, label] of [["stream_cut", "cut streams"], ["token_count_unknown", "unknown counts"]] as const) {
      if (data.loads.some(l => l.errors[word])) rowsOf.push([label, ...at(l => l.errors[word] ?? 0)]);
    }
    const hasShorter = shorter.some(Boolean);
    if (hasShorter) rowsOf.splice(2, 0, ["shorter replies", ...shorter]);
    const partialTiming = data.loads.some((l, i) => l.ok !== timedReplies[i]);
    if (partialTiming) rowsOf.splice(2, 0, ["timed replies", ...timedReplies]);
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
      ...against.flat(),
      ...(hasShorter ? [`Shorter replies ended before ${fmt(output)} tokens. Rates use reported counts.`] : []),
      ...(!data.exact_length && !hasShorter ? [`Requested ${fmt(output)} tokens per reply. Fixed length unconfirmed.`] : []),
      "First token uses the first text received. Completion includes the stream end.",
      ...unended(figures),
      ...missing(figures),
      `Load limits concurrent requests. Each input has ${fmt(input)} synthetic words.`,
      ...(partialTiming ? [
        "The rate for each request needs separate text deliveries and a usable token count for every completed reply.",
        "Tokens per second count all reported completion tokens, including any hidden work.",
      ] : []),
      // An engine on this machine can be a developer's own GPU, which no run takes while that road is closed. The docs say it in these words.
      ...(data.endpoint === "loopback" && ownLine() === null ? ["This check is for data center GPUs.", "Optimization for personal computers is in development."] : []),
      "Use the Hugging Face ID for ORG/NAME. The served name can be an alias.",
      "MS is the ms per token you want. LOAD is the requests at once to reach it at.",
      "rightnow catalog shows how many can be ordered today.",
      ...(out === undefined ? [] : [noSpeed ? "Nothing was saved: no load gave a speed." : share
        ? "This check shares your measurements, GPU and engine details with RightNow."
        : "Saved locally. The next check skips this file because a load was incomplete."]),
      ...(files ? [SAVED] : []),
    ].join("\n");
    const command = humanWaitLine(nextLine(check, true), io);
    const text = [
      modelLine("Yours today:", shown, "(numbers only, no prompt or answer text was kept)", width),
      "",
      loadTable(data.loads, rowsOf, width),
      width ? fitHint(notes, width) : notes,
      width && Bun.stringWidth(`Next: ${command}`) > width ? `Next:\n${command}` : `Next: ${command}`,
    ].join("\n");
    return { command: "bench", data: { ...data, figures: figures.map(short), ...(files && { files }) }, text, ...(noSpeed ? { exit: "refused" as const, exitMeans: `No load gave a speed: too many requests failed.${out === undefined && !saver ? "" : " No file was written."}` } : {}) };
    } finally { saver?.drop(); }
  },
};
