/**
 * What a measurement says beyond its first numbers, and the rows it is reckoned from. One row is one request as numbers:
 * when it was sent, when each piece of its answer came and how many tokens were asked for and told. Nothing of its text is
 * in it. Every figure is reckoned from the rows as they are written, so anybody who has the rows can reckon it again.
 */

/** Times in ms with one decimal, counted from when the request was sent. `sent_ms` counts from the start of its load. */
export interface BenchRow {
  /** Requests open at once as asked for. Null where the times of the traffic decide. */
  load: number | null;
  n: number;
  /** When the traffic wanted it sent. */
  planned_ms?: number;
  sent_ms: number;
  end_ms: number;
  /** Why it has no answer, as one fixed word. */
  error?: string;
  input_words?: number;
  asked_tokens?: number;
  /** As the engine tells them. Left out where it does not. */
  input_tokens?: number;
  cached_tokens?: number;
  output_tokens?: number;
  /** When each piece with text arrived. */
  pieces_ms?: number[];
  /** Tokens written by the time of each piece. Left out where it can't be known. */
  piece_tokens?: number[];
  /** Why the time of each token is not known: a proxy held the words back, tokens without text, or one piece for all. */
  untimed?: "held_back" | "hidden_tokens" | "one_piece";
  /** With a saved request: when the first byte came, and the size of the answer. Its text is never read, so no token is counted. */
  first_byte_ms?: number;
  bytes?: number;
}

export const tenth = (ms: number): number => Math.round(ms * 10) / 10;

export const PERCENTS = [50, 90, 95, 99] as const;
/** A percentile is said only where at least one measured value lies beyond it: 2 for p50, 10 for p90, 20 for p95, 100 for p99. */
export const leastFor = (p: number): number => Math.ceil(100 / (100 - p));
export interface Times { count: number; p50: number | null; p90: number | null; p95: number | null; p99: number | null }

/** Values counted by what they are, so millions of gaps take no more room than the different ones among them. */
export class Tally {
  private readonly seen = new Map<number, number>();
  count = 0;
  constructor(private readonly parts: 10 | 100 = 10) {}
  add(value: number): void {
    const key = Math.round(value * this.parts);
    this.seen.set(key, (this.seen.get(key) ?? 0) + 1);
    this.count++;
  }
  /** Nearest rank. */
  times(): Times {
    const keys = [...this.seen.keys()].sort((a, b) => a - b), out: Times = { count: this.count, p50: null, p90: null, p95: null, p99: null };
    for (const p of PERCENTS) {
      if (this.count < leastFor(p)) continue;
      let left = Math.ceil(p * this.count / 100);
      for (const key of keys) {
        left -= this.seen.get(key)!;
        if (left <= 0) { out[`p${p}`] = key / this.parts; break; }
      }
    }
    return out;
  }
}

/** A time that somebody who listens waits for: the first words of an answer, not its first token alone. */
export const NTH = 20;
/** A request is late when it went out more than this after its planned time. */
export const LATE_MS = 50;
/** Above this part of what this computer can ask, it may be what slows the load. */
export const ASKER_SHARE = 0.5;

export const UNKNOWN = ["needs_gpus", "engine_does_not_tell", "pieces_hold_several_tokens", "answers_too_short", "came_in_one_piece", "held_back", "hidden_tokens"] as const;
type Unknown = (typeof UNKNOWN)[number];

export interface Slice { range: string; requests: number; first_token_ms: Times; token_ms: Times; request_ms: Times }
export interface Figures {
  load: number | null;
  requests: number;
  ok: number;
  errors: Record<string, number>;
  /** Still under way when the time was over, so they are in no other number. */
  unfinished: number;
  /** Answers with another number of tokens than asked for. */
  length_mismatches: number | null;
  seconds: number;
  requests_s: number | null;
  output_tokens_s: number | null;
  output_tokens_s_gpu: number | null;
  /** The same three from the first start to the last one. Left out where that is shorter than the middle answer. */
  full_load?: { seconds: number; requests_s: number; output_tokens_s: number | null; output_tokens_s_gpu: number | null };
  first_token_ms?: Times;
  token_ms?: Times;
  gap_ms?: Times;
  nth_token_ms?: Times & { nth: number };
  first_byte_ms?: Times;
  request_ms: Times;
  /** From the requests whose engine told both numbers. */
  prefix_cache?: { count: number; input_tokens: number; cached_tokens: number; share: number };
  late_sends?: { count: number; over_ms: number; most_ms: number };
  /** Why a figure is missing, by its name. */
  not_measured: Record<string, Unknown>;
  by_others_under_way: Slice[];
  by_output_tokens: Slice[];
}

interface Kept { sent: number; end: number; ok: boolean; out?: number; first?: number; token?: number }
/** Each table's parts: the least value of a part, and how the part is named. */
const OTHERS: readonly [number, string][] = [[0, "none"], [Number.MIN_VALUE, "under 1"], [1, "1 to 2"], [2, "2 to 4"], [4, "4 to 8"], [8, "8 to 16"], [16, "16 to 32"], [32, "32 to 64"], [64, "64 to 128"], [128, "128 or more"]];
const LENGTHS: readonly [number, string][] = [[1, "1 to 31"], [32, "32 to 127"], [128, "128 to 511"], [512, "512 to 2047"], [2_048, "2048 to 8191"], [8_192, "8192 or more"]];

/** How many tokens came after the first piece. An engine often puts several into it, and those waited for nothing. Where it doesn't count as it goes, one is taken, as every such tool does, and the answer says that the time can read too short (bench.ts missing). */
export const afterFirst = (tokens: number, counts?: readonly number[]): number => tokens - Math.max(1, counts?.[0] ?? 1);
/** The time of each token after the first piece, from a row alone. Null where the row can't tell. */
export function tokenMs(r: BenchRow): number | null {
  const p = r.pieces_ms, n = r.output_tokens ? afterFirst(r.output_tokens, r.piece_tokens) : 0;
  return r.untimed || !p || p.length < 2 || n < 1 ? null : (p.at(-1)! - p[0]!) / n;
}

/** For each request, how many others were under way during it on average. */
export function othersUnderWay(all: readonly { sent: number; end: number }[]): number[] {
  const marks = all.flatMap((r, i) => [{ at: r.sent, up: 1, i }, { at: r.sent + r.end, up: -1, i }]).sort((a, b) => a.at - b.at || a.up - b.up);
  // The sum over time of how many were open, up to each mark.
  const start = new Float64Array(all.length), out = new Array<number>(all.length).fill(0);
  let open = 0, sum = 0, last = marks[0]?.at ?? 0;
  for (const m of marks) {
    sum += open * (m.at - last);
    last = m.at;
    open += m.up;
    if (m.up > 0) start[m.i] = sum;
    else if (all[m.i]!.end > 0) out[m.i] = Math.max(0, (sum - start[m.i]!) / all[m.i]!.end - 1);
  }
  // Two tenths of a millisecond at an edge are rounding and no company.
  return out.map((v, i) => v * all[i]!.end < 0.5 ? 0 : v);
}

/** One load. Rows come as they end, and only what the tables need stays of each. */
export class Reckoner {
  private readonly kept: Kept[] = [];
  private readonly errors = new Map<string, number>();
  private readonly first = new Tally();
  private readonly token = new Tally(100);
  private readonly gap = new Tally();
  private readonly nth = new Tally();
  private readonly byte = new Tally();
  private readonly whole = new Tally();
  private readonly cache = { count: 0, input_tokens: 0, cached_tokens: 0 };
  private readonly late = { count: 0, most: 0, planned: false };
  private readonly why = new Map<NonNullable<BenchRow["untimed"]>, number>();
  private tokens = 0; private ok = 0; private wrongLength = 0; private short = 0; private bundled = 0; private streams = 0;

  constructor(private readonly load: number | null) {}

  add(r: BenchRow): void {
    const kept: Kept = { sent: r.sent_ms, end: r.end_ms, ok: r.error === undefined };
    this.kept.push(kept);
    if (r.planned_ms !== undefined) {
      const by = tenth(r.sent_ms - r.planned_ms);
      this.late.planned = true;
      this.late.most = Math.max(this.late.most, by);
      if (by > LATE_MS) this.late.count++;
    }
    if (r.error !== undefined) { this.errors.set(r.error, (this.errors.get(r.error) ?? 0) + 1); return; }
    this.ok++;
    this.whole.add(r.end_ms);
    if (r.first_byte_ms !== undefined) this.byte.add(r.first_byte_ms);
    if (r.input_tokens !== undefined && r.cached_tokens !== undefined && r.cached_tokens <= r.input_tokens) {
      this.cache.count++;
      this.cache.input_tokens += r.input_tokens;
      this.cache.cached_tokens += r.cached_tokens;
    }
    const p = r.pieces_ms;
    if (!p?.length) return;
    // Words that something held back came when it let them go: their gaps are its own, and no more the engine's than the time of a token.
    if (r.untimed) this.why.set(r.untimed, (this.why.get(r.untimed) ?? 0) + 1);
    else for (let i = 1; i < p.length; i++) this.gap.add(p[i]! - p[i - 1]!);
    if (r.output_tokens === undefined) return;
    this.streams++;
    this.tokens += r.output_tokens;
    if (r.asked_tokens !== undefined && r.output_tokens !== r.asked_tokens) this.wrongLength++;
    kept.out = r.output_tokens;
    this.first.add(kept.first = p[0]!);
    const token = tokenMs(r);
    if (token !== null) this.token.add(kept.token = token);
    if (r.output_tokens < NTH) this.short++;
    else if (!r.piece_tokens) this.bundled++;
    else {
      const at = r.piece_tokens.findIndex(n => n >= NTH);
      if (at >= 0) this.nth.add(p[at]!);
    }
  }

  /**
   * The rates while new requests still went out. Every place is busy until the last of them starts. After it they empty one by one, and
   * with few requests that end is a large part of the whole time. What was written by then counts, and an answer that still waits for its
   * first token has written nothing: an engine serves fewer at once than it is asked for, and the others stand in its queue.
   */
  private fullLoad(from: number, ms: number, stream: boolean, gpus?: number): Figures["full_load"] {
    const last = this.kept.reduce((v, r) => Math.max(v, r.sent), 0), span = last - from, ends = this.kept.filter(r => r.ok).map(r => r.end).sort((a, b) => a - b);
    // Less than one answer long it says nothing of a steady load: all were sent at once.
    // The times of somebody's traffic know no places that could be busy.
    if (this.load === null || !ends.length || ms <= 0 || span <= 0 || span < ends[Math.ceil(ends.length / 2) - 1]!) return undefined;
    let answers = 0, tokens = 0;
    for (const r of this.kept) {
      if (!r.ok || r.end <= 0) continue;
      const done = r.sent + r.end <= last, first = r.first ?? r.end;
      answers += Number(done);
      tokens += (r.out ?? 0) * (done ? 1 : r.end > first ? Math.max(0, last - r.sent - first) / (r.end - first) : 0);
    }
    const rate = (n: number, digits: number) => Math.round(n * 1000 / span * digits) / digits, tokensS = stream ? rate(tokens, 10) : null;
    return { seconds: Math.round(span) / 1000, requests_s: rate(answers, 1000), output_tokens_s: tokensS, output_tokens_s_gpu: tokensS === null || gpus === undefined ? null : Math.round(tokensS / gpus * 10) / 10 };
  }

  result(o: { gpus?: number; unfinished?: number; stream?: boolean } = {}): Figures {
    const { kept } = this, stream = o.stream ?? true, not: Record<string, Unknown> = {};
    const from = kept.reduce((v, r) => Math.min(v, r.sent), Infinity), to = kept.reduce((v, r) => Math.max(v, r.sent + r.end), 0);
    const ms = kept.length ? to - from : 0, rate = (n: number, digits: 10 | 1000) => ms > 0 && this.ok ? Math.round(n * 1000 / ms * digits) / digits : null;
    const tokensS = stream ? rate(this.tokens, 10) : null;
    if (stream && o.gpus === undefined) not.output_tokens_s_gpu = "needs_gpus";
    if (stream && !this.cache.count) not.prefix_cache = "engine_does_not_tell";
    // The reason that most of the answers have.
    const most = [...this.why].sort((a, b) => b[1] - a[1])[0]?.[0], untold = most === undefined || most === "one_piece" ? "came_in_one_piece" : most;
    if (this.streams && !this.token.count) not.token_ms = untold;
    if (this.streams && !this.gap.count) not.gap_ms = untold;
    if (this.streams && !this.nth.count) not.nth_token_ms = this.bundled ? "pieces_hold_several_tokens" : "answers_too_short";
    const slices = (parts: typeof OTHERS, of: (r: Kept, i: number) => number | undefined): Slice[] => parts.flatMap(([low, range], i) => {
      const some = kept.filter((r, at) => { const v = of(r, at); return v !== undefined && v >= low && (i + 1 === parts.length || v < parts[i + 1]![0]); });
      if (!some.length) return [];
      const tally = (parts: 10 | 100, pick: (r: Kept) => number | undefined) => { const t = new Tally(parts); for (const r of some) { const v = r.ok ? pick(r) : undefined; if (v !== undefined) t.add(v); } return t.times(); };
      return [{ range, requests: some.length,
        first_token_ms: tally(10, r => r.first), token_ms: tally(100, r => r.token), request_ms: tally(10, r => r.end) }];
    });
    const others = othersUnderWay(kept), full = this.fullLoad(from, ms, stream, o.gpus);
    return {
      load: this.load, requests: kept.length, ok: this.ok,
      errors: Object.fromEntries([...this.errors].sort(([a], [b]) => a < b ? -1 : 1)),
      unfinished: o.unfinished ?? 0,
      length_mismatches: this.streams ? this.wrongLength : null,
      seconds: Math.round(ms) / 1000, requests_s: rate(this.ok, 1000), output_tokens_s: tokensS,
      output_tokens_s_gpu: tokensS === null || o.gpus === undefined ? null : Math.round(tokensS / o.gpus * 10) / 10,
      ...(full && { full_load: full }),
      ...(stream ? { first_token_ms: this.first.times(), token_ms: this.token.times(), gap_ms: this.gap.times(), nth_token_ms: { nth: NTH, ...this.nth.times() } } : { first_byte_ms: this.byte.times(), ...(this.gap.count && { gap_ms: this.gap.times() }) }),
      request_ms: this.whole.times(),
      ...(this.cache.count && { prefix_cache: { ...this.cache, share: this.cache.input_tokens ? Math.round(this.cache.cached_tokens / this.cache.input_tokens * 1000) / 1000 : 0 } }),
      ...(this.late.planned && { late_sends: { count: this.late.count, over_ms: LATE_MS, most_ms: Math.max(0, this.late.most) } }),
      not_measured: not,
      by_others_under_way: slices(OTHERS, (_, i) => others[i]),
      by_output_tokens: slices(LENGTHS, r => r.out),
    };
  }
}

/**
 * Where the last answers ran on with places standing empty, the rate over the whole time reads lower than what the engine does
 * under that load. Said from a tenth on.
 */
export function slowEnd(figures: readonly Figures[]): string[] {
  return figures.flatMap(({ load, requests_s, output_tokens_s, full_load: full }) => {
    const [whole, busy, what] = full?.output_tokens_s && output_tokens_s ? [output_tokens_s, full.output_tokens_s, "output tokens"] : [requests_s, full?.requests_s, "answers"];
    return !whole || !busy || busy < whole * 1.1 ? [] : [`At load ${load} the last answers ran on with places standing empty. While all were busy it was ${Math.round(busy * 10) / 10} ${what} per second.`];
  });
}

/** Of a load in which too many requests failed: the times of the others are no speed of an engine that fails. */
export function untimed(f: Figures): Figures {
  const none = (t: Times): Times => ({ ...t, p50: null, p90: null, p95: null, p99: null });
  const slices = (s: Slice[]) => s.map(x => ({ ...x, first_token_ms: none(x.first_token_ms), token_ms: none(x.token_ms), request_ms: none(x.request_ms) }));
  const { full_load: _, ...rest } = f;
  return { ...rest, requests_s: null, output_tokens_s: null, output_tokens_s_gpu: null,
    ...(f.first_token_ms && { first_token_ms: none(f.first_token_ms) }), ...(f.token_ms && { token_ms: none(f.token_ms) }), ...(f.gap_ms && { gap_ms: none(f.gap_ms) }),
    ...(f.nth_token_ms && { nth_token_ms: { nth: f.nth_token_ms.nth, ...none(f.nth_token_ms) } }), ...(f.first_byte_ms && { first_byte_ms: none(f.first_byte_ms) }),
    request_ms: none(f.request_ms), by_others_under_way: slices(f.by_others_under_way), by_output_tokens: slices(f.by_output_tokens) };
}

/** The figures without their two tables: what an agent reads at once. The tables are in the saved summary. */
export function short(f: Figures) {
  const { by_others_under_way: _, by_output_tokens: __, ...rest } = f;
  return rest;
}
