import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { bool, req, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { event, fitHint, fmt, table, terminalWidth, typedAgain, type Io, type Result } from "../core/output.ts";
import { pathArg, readTraceFile } from "../core/files.ts";
import { personHere } from "../profiles/profiles.ts";
import { nowUtc, traceSha256 } from "../trace/trace.ts";
import { askerLimit, BENCH_RULES, COMMON_WORDS, counted, counts, endpointWord, engineKey, intArg, missing, oneRequest, OPEN_MAX, rowOf, SAVED, unended, warm, type BeforeAsking } from "./bench.ts";
import { LATE_MS, leastFor, NTH, Reckoner, tenth, untimed, type Figures, type Slice, type Times } from "./figures.ts";
import { approve, inTerminal, savesIn } from "./request.ts";
import { openSave, summaryOf, type Work } from "./save.ts";
import { middle, planOf, play, textOf, TRAFFIC_REQUESTS, TRAFFIC_SECONDS } from "./traffic.ts";

/** How the engine is warmed before the traffic begins, and when a failing one is left alone. */
const WARM_OPEN = 4, FAILED_IN_A_ROW = 20;
/** After the last request was sent, the answers under way get this long. */
const LAST_ANSWERS_MS = 600_000;
/** How many words one short request has, to learn how many of its tokens a made-up word takes. */
const PROBE_WORDS = 200;

/** One measurement as three small tables. */
export function figuresText(f: Figures): string {
  const times = (label: string, t: Times | undefined) => t?.count ? [[label, t.p50, t.p90, t.p95, t.p99, t.count]] : [];
  const slices = (head: string, some: readonly Slice[]) => some.length ? ["", table([head, "requests", "first token p50", "p90", "whole p50", "p90"],
    some.map(s => [s.range, s.requests, s.first_token_ms.p50, s.first_token_ms.p90, s.request_ms.p50, s.request_ms.p90]))] : [];
  return [
    table(["ms", "p50", "p90", "p95", "p99", "values"], [
      ...times("first token", f.first_token_ms), ...times("each token after it", f.token_ms), ...times("gap between pieces", f.gap_ms),
      ...times(`token ${NTH}`, f.nth_token_ms), ...times("whole answer", f.request_ms),
    ]),
    ...slices("others under way", f.by_others_under_way), ...slices("tokens in the answer", f.by_output_tokens),
  ].join("\n");
}

export async function benchTraffic(p: Parsed, io: Io, to: { base: string; model: string; shown: string; gpus?: number }, before?: BeforeAsking): Promise<Result> {
  if (["loads", "input-tokens", "output-tokens"].some(name => p.flags.has(name))) throw usage("Use --traffic without --loads, --input-tokens or --output-tokens.", "The traffic decides them.");
  if (p.flags.has("out")) throw usage("--out keeps set loads only. Use --save with --traffic.");
  const { base, model, gpus } = to, { seconds = TRAFFIC_SECONDS, requestsN: most = TRAFFIC_REQUESTS } = counts(p), more = p.flags.has("more-load") ? intArg(p, "more-load", 1, 100, 25) : 0;
  const trace = readTraceFile(req(p, "traffic", "the trace file")), plan = planOf(trace, { seconds, most, more });
  const { apiKey, keyEnv } = engineKey(p), force = bool(p, "force"), folder = str(p, "save") === undefined ? undefined : resolve(pathArg(str(p, "save")!));
  const work: Work = { of: "traffic", trace_sha256: traceSha256(trace), from_ms: plan.from_ms, requests: plan.requests.length, seconds: plan.seconds, more_load_percent: more };
  const warmS = Math.round(BENCH_RULES.warm_ms / 1000);
  const ask = `May I measure ${personHere(io, process.env) ? `your engine at ${new URL(base).origin}` : "the server you named"}? It sends ${counted(plan.requests.length, "made-up request")} within ${counted(plan.seconds, "second")}, at the times and with the lengths of your traffic, at most ${fmt(plan.busiest_second)} in one second. A slow engine can take up to ${LAST_ANSWERS_MS / 60_000} minutes longer.${more ? ` That is ${more} percent more requests a second than your traffic.` : ""} First it warms the engine for up to ${warmS} seconds, ${WARM_OPEN} requests at a time. It loads the GPU, so anyone else who uses this engine then waits longer.${savesIn(folder, force)}`;
  const question = await approve(io, str(p, "agreed"), ask, { of: "traffic", base, model, work, gpus, keyEnv, folder, force }, agreed => inTerminal(typedAgain(p, { agreed })));
  if (question) return question;
  const saver = folder === undefined ? undefined : openSave(folder, force);
  try {
    const started_utc = nowUtc(), endpoint = endpointWord(base);
    const input = middle(plan.requests.map(r => r.input)), output = middle(plan.requests.map(r => r.output));
    if (!io.json) io.err(`Measuring with your traffic: ${counted(plan.requests.length, "request")} within ${counted(plan.seconds, "second")}, after a warmup.`);
    const limit = await askerLimit({ input, output, concurrency: 32, signal: io.signal });
    await before?.(base, { apiKey, signal: io.signal });
    const one = { base, model, apiKey };
    // An engine can send signs of life and never an answer, so each of both has an end of its own.
    const within = (ms: number) => { const end = AbortSignal.timeout(ms); return io.signal ? AbortSignal.any([io.signal, end]) : end; };
    const probe = (plain: boolean) => oneRequest({ ...one, plain, detail: true, output: 8, signal: within(BENCH_RULES.load_ms),
      prompt: textOf({ at: 0, input: PROBE_WORDS, output: 8, session: 0, group: 0, shared: 0 }, 0, randomBytes(8).toString("hex"), 1, COMMON_WORDS).prompt });
    let first = await probe(false);
    const plain = first.kind === "error" && (first.word === "http_400" || first.word === "http_422");
    if (plain) first = await probe(true);
    if (!io.signal?.aborted && first.kind === "dropped") throw new CliError("bench_failed", `Your engine did not finish one short answer in ${Math.round(BENCH_RULES.load_ms / 1000)} s.`, "refused", "Check that the engine runs and has loaded its model. Then run the same line again.");
    if (first.kind === "error") throw new CliError("bench_failed", "Your engine did not answer one short request.", "refused", `It failed with ${first.word}. Check --url and --model before measuring again.`);
    const told = first.kind === "ok" ? first.detail?.input_tokens : undefined, perToken = told ? Math.min(4, Math.max(0.05, PROBE_WORDS / told)) : 1;
    const warmed = await warm({ ...one, plain, input: Math.max(1, Math.round(input * perToken)), output, concurrency: WARM_OPEN, signal: BENCH_RULES.warm_ms > 0 ? within(2 * BENCH_RULES.warm_ms) : io.signal }, BENCH_RULES.warm_ms);
    if (BENCH_RULES.warm_ms > 0) event(io, { event: "bench_warm", concurrency: WARM_OPEN, ...warmed });
    const salt = randomBytes(8).toString("hex"), reckoner = new Reckoner(null), over = new AbortController();
    const signal = io.signal ? AbortSignal.any([io.signal, over.signal]) : over.signal;
    const timer = setTimeout(() => over.abort(), plan.seconds * 1000 + LAST_ANSWERS_MS);
    let ended = 0, failures = 0, streak = 0, heldBack = 0, planned = 0, answered = 0;
    let began = 0;
    const playing = await play({ requests: plan.requests, open: OPEN_MAX, signal, more: () => streak < FAILED_IN_A_ROW, started: at => { began = at; }, prepare: i => {
      const r = plan.requests[i]!, { prompt, words } = textOf(r, i, salt, perToken, COMMON_WORDS);
      return async () => {
        const start = performance.now(), a = await oneRequest({ ...one, plain, prompt, output: r.output, signal, detail: true });
        if (a.kind === "dropped") return;
        ended++;
        if (a.kind === "error") { failures++; streak++; } else { streak = 0; heldBack += Number(a.held === true); if (a.detail?.input_tokens) { planned += r.input; answered += a.detail.input_tokens; } }
        const row = rowOf({ load: null, n: i + 1, planned_ms: tenth(r.at), sent_ms: tenth(start - began) }, a, performance.now() - start, words, r.output);
        reckoner.add(row);
        saver?.row(row);
      };
    } }).finally(() => clearTimeout(timer));
    if (io.signal?.aborted) throw new CliError("bench_failed", "The benchmark stopped before it finished.", "refused", "No file was written. Run the benchmark again only with permission.");
    const whole = reckoner.result({ gpus, unfinished: playing.sent - ended }), failed = ended === 0 || failures > BENCH_RULES.failed * ended, figures = failed ? untimed(whole) : whole;
    const share = limit && figures.requests_s !== null ? figures.requests_s / limit.requests_s : null, left = plan.requests.length - playing.sent;
    const quality = { steady: warmed.steady, enough: whole.ok >= BENCH_RULES.least_requests && whole.seconds * 1000 >= BENCH_RULES.least_ms, failed,
      asker_percent: share === null ? null : Math.min(100, Math.round(share * 100)), held_back: heldBack * 2 > whole.ok, warm_requests: warmed.requests };
    const late = whole.late_sends, off = planned ? Math.round(answered / planned * 100) : null;
    const notes = [
      ...(left ? [`${counted(left, "request")} of the traffic ${left === 1 ? "was" : "were"} not sent, since ${streak >= FAILED_IN_A_ROW ? `${FAILED_IN_A_ROW} in a row failed` : "the time was over"}.`] : []),
      ...(failed ? [`Over ${BENCH_RULES.failed * 100} in 100 requests ended in an error, so there is no speed.`] : []),
      ...unended([whole]),
      ...(!warmed.steady ? ["The engine did not settle while warming up. The numbers can still move."] : []),
      ...(late?.count ? [`${counted(late.count, "request")} went out more than ${LATE_MS} ms late, at most ${fmt(late.most_ms)} ms. The engine met less than your traffic then.`] : []),
      ...(quality.held_back ? ["The words came in a few large pieces. Something in front of the engine, such as a proxy, holds them back, so no time per token is told. Measure at the engine's own address."] : []),
      ...(share !== null && share > BENCH_RULES.asker_share ? ["This computer was near its own limit. Your server may be faster than this."] : []),
      ...(plan.left_out ? [`${counted(plan.left_out, "request")} of your traffic had no input, no output or too long an input and ${plan.left_out === 1 ? "was" : "were"} left out.`] : []),
      ...(off !== null && Math.abs(off - 100) > 10 ? [`The engine counted ${off} percent of the input tokens in your traffic. Made-up words can't match them exactly.`] : []),
      ...(trace.arrivals === "synthetic" ? ["The times in this trace were made from totals, not read from single requests."] : []),
      ...(whole.ok > 0 && !failed && whole.ok < leastFor(99) ? [`A p99 needs ${leastFor(99)} answers. Use a longer stretch with --seconds.`] : []),
      ...missing([figures]),
      ...(figures.not_measured.prefix_cache ? ["Your engine doesn't tell how much of a prompt it still had from before, so there is no cache number."] : []),
    ];
    const files = whole.ok && !failed ? saver?.done(summaryOf({ model: to.shown, endpoint, started_utc, gpus: gpus ?? null, exact_length: !plain && whole.length_mismatches === 0, work, loads: [{ ...figures, ...quality }], notes })) : undefined;
    const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined, cache = figures.prefix_cache;
    const facts = [
      `${counted(whole.requests, "request")}, ${counted(whole.requests - whole.ok, "error")}, ${fmt(whole.length_mismatches ?? 0)} of another length, ${fmt(late?.count ?? 0)} late.`,
      ...(figures.output_tokens_s === null ? [] : [`${fmt(figures.output_tokens_s)} output tokens per second${figures.output_tokens_s_gpu === null ? "" : `, ${fmt(figures.output_tokens_s_gpu)} for each GPU`}.`]),
      ...(cache ? [`${fmt(Math.round(cache.share * 1000) / 10)} percent of the input came from the engine's prefix cache, as it told for ${counted(cache.count, "request")}.`] : []),
    ];
    const tail = [...facts, ...notes, ...(files ? [SAVED, "rightnow bench --before FOLDER --after FOLDER sets two of them side by side."] : saver ? ["No file was written."] : [])].join("\n");
    return { command: "bench", data: { schema: "rightnow-bench-traffic.v1", model: to.shown, endpoint, started_utc, gpus: gpus ?? null, traffic: work, ...quality, figures, ...(files && { files }), notes },
      text: `${figuresText(figures)}\n\n${width ? fitHint(tail, width) : tail}`,
      ...(failed && { exit: "refused" as const, exitMeans: "Too many requests failed to report a speed." }) };
  } finally { saver?.drop(); }
}
