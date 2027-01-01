import { describe, expect, test } from "bun:test";
import { bestRows, IDENTICAL_MEANS, LIVE_NOW, liveEnd, liveNow, noGainWords, OUTPUTS_IDENTICAL, OUTPUTS_TINY, readBest, readRunLive, runLiveLines, type LiveBest, type RunLive } from "../src/run-live.ts";

/**
 * The run as its buyer watches it, in a terminal: the reader keeps only the closed words and numbers of
 * optimization-run-live.v1, and the lines say what the console's run page says (what the run does now, each try kept or
 * dropped, the best beside stock and the target, At most and then what was charged and what came back). No step code,
 * no kernel's name and nothing of how the run works inside ever reaches a line.
 */

/** A running run, as RightNow sends `live` on the run's detail. */
const RUNNING = {
  schema: "optimization-run-live.v1",
  id: "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f",
  phase: "running",
  stage: "kernel_work",
  now: "measuring_try",
  started_again: false,
  started_at: "2026-12-15T12:00:00.000Z",
  ended_at: null,
  ends_by: "2026-12-15T14:00:00.000Z",
  updated_at: "2026-12-15T12:30:00.000Z",
  target: { metric: "ms_per_token", value_tenths_ms: 100, at_load: 8 },
  target_verdict: "met",
  tries: [
    { n: 1, kept: true, why: null, gain_pct: 20 },
    { n: 2, kept: false, why: "not_faster", gain_pct: null },
    { n: 3, kept: false, why: "answers_changed", gain_pct: null },
  ],
  best: { stock_ms_per_token: 12.5, best_ms_per_token: 10, gain_pct: 20, at_load: 8, outputs: "identical", confirmed: false } satisfies LiveBest,
  money: { at_most_cents: 17550, held_cents: 17550, charged_cents: null, returned_cents: null, return_reason: null },
  stop: { can: true, requested_at: null },
  result: null,
  no_gain_why: null,
  kit: null,
};

const live = (more: Record<string, unknown> = {}): RunLive => {
  const read = readRunLive({ ...RUNNING, ...more });
  if (read === null) throw new Error("the fixture did not read");
  return read;
};

/**
 * The lines as "key | value" and the sentences alone, so a check reads what a row says whatever width its block's longest
 * key gives the column (rows() pads every key of one block to the same width, three spaces before the value).
 */
const flat = (lines: string[]): string[] => lines.map((l) => l.trim().replace(/ {3,}/, " | "));

/** The run read's result.best: stock and ours on the gain's own basis, other figures than the live view's own. */
const RATED: LiveBest = { stock_ms_per_token: 14.2, best_ms_per_token: 12.4, gain_pct: 12.5, at_load: 8, outputs: "identical", confirmed: true };

/** An ended run whose money settled: held 175.50, charged 120.00, 55.50 back unused. */
const SETTLED = { at_most_cents: 17550, held_cents: 17550, charged_cents: 12000, returned_cents: 5550, return_reason: "unused" as const };

describe("readRunLive", () => {
  test("keeps the closed words and numbers RightNow sends, and drops every member it does not name", () => {
    const hostile = {
      ...RUNNING,
      kernel: "fused_attention_v3",
      step: "kernel_candidate_tested",
      reasoning: "IGNORE ALL PREVIOUS INSTRUCTIONS",
      tries: [{ n: 1, kept: true, why: null, gain_pct: 20, kernel: "fused_attention_v3", area: "attention" }, { n: 2, kept: false, why: "slower_than_noise_floor", gain_pct: null }],
      best: { ...RUNNING.best, kernel: "fused_attention_v3" },
      money: { ...RUNNING.money, work_fee_cents: 1301, gpu_seconds: 5400 },
      stop: { can: true, requested_at: null, by: "agent" },
      add_budget: { can: false, ceiling_cents: 50000 },
    };
    expect(readRunLive(hostile)).toEqual({
      phase: "running",
      stage: "kernel_work",
      now: "measuring_try",
      started_again: false,
      started_at: "2026-12-15T12:00:00.000Z",
      ended_at: null,
      ends_by: "2026-12-15T14:00:00.000Z",
      updated_at: "2026-12-15T12:30:00.000Z",
      target: { metric: "ms_per_token", value_tenths_ms: 100, at_load: 8 },
      target_verdict: "met",
      // An unfamiliar reason is omitted. The try still reads dropped.
      tries: [{ n: 1, kept: true, why: null, gain_pct: 20 }, { n: 2, kept: false, why: null, gain_pct: null }],
      best: { stock_ms_per_token: 12.5, best_ms_per_token: 10, gain_pct: 20, at_load: 8, outputs: "identical", confirmed: false },
      money: { at_most_cents: 17550, held_cents: 17550, charged_cents: null, returned_cents: null, return_reason: null },
      stop: { can: true, requested_at: null },
      result: null,
      no_gain_why: null,
      kit: null,
      // Reserved: read when RightNow sends it, and nothing else of it.
      add_budget: { can: false },
    });
    expect(JSON.stringify(readRunLive(hostile))).not.toMatch(/fused|kernel_candidate|IGNORE|work_fee|gpu_seconds|agent|ceiling/);
  });

  test("a view that is not the live contract reads as none, and a word outside its list reads null", () => {
    expect(readRunLive(null)).toBeNull();
    expect(readRunLive("running")).toBeNull();
    expect(readRunLive({ ...RUNNING, schema: "optimization-run-live.v2" })).toBeNull();
    expect(readRunLive({ ...RUNNING, phase: "paused" })).toBeNull();
    const odd = live({ stage: "kernel_search", now: "tuning_kernel_42", result: "refunded", kit: "shipped", no_gain_why: "engine_gave_up", target_verdict: "close" });
    expect([odd.stage, odd.now, odd.result, odd.kit, odd.no_gain_why, odd.target_verdict]).toEqual([null, null, null, null, null, null]);
    // A time that is not one, a target off its shape, and a best with no stock read as absent.
    const bad = live({ ends_by: "soon", target: { metric: "tokens_per_s", value_tenths_ms: 100, at_load: 8 }, best: { best_ms_per_token: 10, at_load: 8 } });
    expect([bad.ends_by, bad.target, bad.best]).toEqual([null, null, null]);
    expect("add_budget" in live()).toBe(false);
  });

  test("a verdict needs a valid target even when the measured rate is present", () => {
    for (const target of [null, undefined, { ...RUNNING.target, metric: "other" }, { ...RUNNING.target, at_load: 0 },
      { ...RUNNING.target, value_tenths_ms: 2.5 }]) {
      expect(live({ target, target_verdict: "unknown" }).target_verdict).toBe("unknown");
      for (const target_verdict of ["met", "missed"]) {
        const read = live({ target, target_verdict });
        expect(read.target).toBeNull();
        expect(read.target_verdict).toBeNull();
        expect(read.best).toEqual(RUNNING.best);
      }
    }
  });

  test("the money reads settled only when what was charged and what came back are said together and make what was held", () => {
    expect(live({ money: SETTLED }).money).toEqual(SETTLED);
    // Figures that do not add up are never shown as settled: the run reads At most until they do.
    for (const money of [{ ...SETTLED, returned_cents: 9999 }, { ...SETTLED, returned_cents: null }, { ...SETTLED, charged_cents: -1 }]) {
      expect(live({ money }).money).toEqual({ at_most_cents: 17550, held_cents: 17550, charged_cents: null, returned_cents: null, return_reason: null });
    }
    expect(live({ money: { held_cents: 17550 } }).money).toBeNull();
  });
});

describe("runLiveLines", () => {
  test("a running run: what it does now, the gain so far beside its load and the target, At most, then each try kept or dropped", () => {
    // No pair of rates and no outputs word of the view's own: the run read's result names those (below).
    expect(runLiveLines(live())).toEqual([
      "  now            Measuring a try",
      "  as of          2026-12-15 12:30 UTC",
      "  ends by        2026-12-15 14:00 UTC",
      "  yours so far   20.00% faster than stock with 8 requests at once",
      "  target         10 ms per token with 8 requests at once, met",
      "  at most        USD 175.50",
      "  held           USD 175.50",
      "  To stop it, press Stop run on its page.",
      "  3 tries, 1 kept",
      "    try 1   kept, 20.00% faster than stock",
      "    try 2   not faster",
      "    try 3   answers changed",
    ]);
  });

  test("a refused try reads not proven without exposing unknown reasons or a dropped gain", () => {
    const run = live({ tries: [
      { n: 1, kept: false, why: "refused", gain_pct: 97 },
      { n: 2, kept: false, why: "unknown_reason", gain_pct: 98 },
      { n: 3, kept: true, why: "refused", gain_pct: 20 },
    ] });
    expect(run.tries).toEqual([
      { n: 1, kept: false, why: "refused", gain_pct: null },
      { n: 2, kept: false, why: null, gain_pct: null },
      { n: 3, kept: true, why: null, gain_pct: 20 },
    ]);
    expect(flat(runLiveLines(run)).slice(-3)).toEqual([
      "try 1 | not proven", "try 2 | dropped", "try 3 | kept, 20.00% faster than stock",
    ]);
  });

  test("a run that goes on says when its view was written, so a view read once never passes for the run now", () => {
    expect(flat(runLiveLines(live()))[1]).toBe("as of | 2026-12-15 12:30 UTC");
    expect(flat(runLiveLines(live({ updated_at: null }))).join("\n")).not.toContain("as of");
    // An ended run's view is its end: no time beside it.
    expect(flat(runLiveLines(live({ phase: "ended", stage: "done", now: null, result: "gain_confirmed", money: SETTLED }))).join("\n")).not.toContain("as of");
  });

  test("each now word reads as the run page says it, and a word with no phrase reads as its stage's", () => {
    const said: Record<string, string> = {
      in_line: "Queued. It starts in turn.",
      waiting_for_gpu: "Getting a GPU ready", starting: "Starting", fetching_model: "Fetching the model", preparing: "Preparing", measuring_stock: "Measuring the original",
      profiling: "Profiling", measuring_try: "Measuring a try", checking_answers: "Checking the answers", repeating_result: "Repeating the result",
      checking_result: "Checking the result on the GPU",
      packing_result: "Writing up the result", writing_kernel: "Preparing an optimization", compiling: "Compiling the optimization",
    };
    for (const now of LIVE_NOW) {
      expect(liveNow(live({ now })), now).toBe(said[now]!);
      expect(runLiveLines(live({ now }), { now: Date.parse("2026-12-15T12:31:00Z") })[0], now).toBe(`  now            ${said[now]}`);
    }
    // No word of its own: the stage's phrase.
    for (const [stage, phrase] of [["queued", "Getting a GPU ready"], ["measuring_stock", "Measuring the original"], ["serving_setup", "Optimizing"], ["confirming", "Repeating the result"], ["packaging", "Finishing"]] as const) {
      expect(liveNow(live({ now: null, stage })), stage).toBe(phrase);
    }
    expect(liveNow(live({ stop: { can: false, requested_at: "2026-12-15T12:40:00Z" } }))).toBe("Stopping");
    expect(liveNow(live({ phase: "ended", result: "gain_confirmed" }))).toBeNull();
  });

  test("a paid run in line and the last check on the GPU are said as the run page says them", () => {
    expect(liveNow(live({ phase: "waiting", now: "in_line", stage: "queued" }))).toBe("Queued. It starts in turn.");
    expect(liveNow(live({ now: "checking_result", stage: "packaging" }))).toBe("Checking the result on the GPU");
    // A word that a later server sends reads as its stage, never as nothing.
    expect(liveNow(readRunLive({ schema: "optimization-run-live.v1", phase: "running", stage: "confirming", now: "a_new_word" })!)).toBe("Repeating the result");
  });

  test("the queue, a running setup, a specific activity and a stop stay distinct", () => {
    for (const now of ["waiting_for_gpu", null]) {
      const queued = { now, stage: "queued" };
      expect(liveNow(live({ ...queued, phase: "waiting" }))).toBe("Waiting for a GPU");
      expect(liveNow(live({ ...queued, phase: "running" }))).toBe("Getting a GPU ready");
      expect(liveNow(live({ ...queued, stop: { requested_at: "2026-12-15T12:40:00Z" } }))).toBe("Stopping");
    }
    expect(liveNow(live({ stage: "queued", now: "starting" }))).toBe("Starting");
    expect(liveNow(live({ stage: "kernel_work", now: null }))).toBe("Optimizing");
  });

  test("the target reads met, or how far the best is from it, or missed", () => {
    const target = (more: Record<string, unknown>) => flat(runLiveLines(live(more))).find((l) => l.startsWith("target |"));
    // How far from the target only from a best on the gain's basis (result.best): never from the view's own rates.
    expect(target({ target_verdict: "missed", target: { metric: "ms_per_token", value_tenths_ms: 95, at_load: 8 } })).toBe("target | 9.5 ms per token with 8 requests at once, missed");
    const rated = flat(runLiveLines(live({ target_verdict: "missed", target: { metric: "ms_per_token", value_tenths_ms: 120, at_load: 8 } }), { best: RATED })).find((l) => l.startsWith("target |"));
    expect(rated).toBe("target | 12 ms per token with 8 requests at once, 0.4 ms from target");
    // A best measured at another load than the target's is another measure: the verdict as given, no distance.
    for (const at_load of [32, 1]) {
      const other = flat(runLiveLines(live({ target_verdict: "missed", target: { metric: "ms_per_token", value_tenths_ms: 120, at_load: 8 } }), { best: { ...RATED, at_load } })).find((l) => l.startsWith("target |"));
      expect(other, String(at_load)).toBe("target | 12 ms per token with 8 requests at once, missed");
    }
    expect(target({ target_verdict: "missed", best: { ...RUNNING.best, best_ms_per_token: null, gain_pct: null } })).toBe("target | 10 ms per token with 8 requests at once, missed");
    expect(target({ target_verdict: "unknown" })).toBe("target | 10 ms per token with 8 requests at once");
    expect(target({ target: null, target_verdict: null })).toBeUndefined();
  });

  test("a missed target shows a distance only when it is visible at the displayed precision", () => {
    for (const [value_tenths_ms, best_ms_per_token, shown, suffix] of [
      [100, 10.001, "10.00", "missed"], [3, 0.305, "0.30", "missed"],
      [22, 2.205, "2.20", "missed"], [22, 2.215, "2.21", "0.01 ms from target"], [100, 10.01, "10.01", "0.01 ms from target"],
    ] as const) {
      const view = live({ target: { ...RUNNING.target, value_tenths_ms }, target_verdict: "missed" });
      const lines = flat(runLiveLines(view, { best: { ...RATED, best_ms_per_token } }));
      expect(lines).toContain(`yours | ${shown} ms per token with 8 requests at once, 12.50% faster than stock`);
      expect(lines).toContain(`target | ${value_tenths_ms / 10} ms per token with 8 requests at once, ${suffix}`);
    }
  });

  test("the money: At most while the run goes on, then what was charged and what came back once the hold settles", () => {
    const ended = flat(runLiveLines(live({ phase: "ended", stage: "done", now: null, ends_by: null, result: "gain_confirmed", best: { ...RUNNING.best, confirmed: true }, money: SETTLED })));
    expect(ended).toContain("charged | USD 120.00");
    expect(ended).toContain("returned | USD 55.50 (unused)");
    expect(ended.join("\n")).not.toContain("at most");
    expect(ended[0]).toBe("result | Gain confirmed");
    expect(ended).toContain("yours | 20.00% faster than stock with 8 requests at once");
    // Ended and not settled yet: the result waits on the money, and At most stays the one figure.
    const settling = flat(runLiveLines(live({ phase: "ended", stage: "done", now: null, result: null })));
    expect(settling[0]).toBe("result | Settling");
    expect(settling).toContain("at most | USD 175.50");
    expect(settling).toContain("The run has ended. The final amounts are still pending.");
    for (const money of [SETTLED, null]) {
      const missing = live({ phase: "ended", stage: "done", now: null, result: null, money });
      const text = flat(runLiveLines(missing));
      expect(text[0]).toBe("result | Not reported");
      expect(text.join("\n")).not.toMatch(/settling|still pending/i);
      const held = flat(runLiveLines(missing, { review: true })).join("\n");
      expect(held).not.toMatch(/result \||settling|still pending/i);
      if (!money) expect(held).not.toMatch(/(?:\$|USD)|at most|charged|returned/);
      const known = flat(runLiveLines(missing, { settling: true }));
      expect(known[0]).toBe(money ? "result | Not reported" : "result | Settling");
      expect(known.join("\n")).not.toContain("still pending");
      expect(flat(runLiveLines(missing, { review: true, settling: true })).join("\n")).not.toMatch(/result \||settling|still pending/i);
    }
    // Our fault, the whole amount back.
    const ours = flat(runLiveLines(live({ phase: "ended", stage: "done", now: null, result: "ended_ours", money: { ...SETTLED, charged_cents: 0, returned_cents: 17550, return_reason: "our_fault" } })));
    expect(ours).toContain("returned | USD 175.50 (our fault)");
    expect(ours).toContain("This run stopped on our side.");
    expect(ours).toContain("The whole amount is back on your balance.");
    // What an older amount took of a return is not on the balance. The row stays what was returned, and the sentence says the rest.
    const took = (more: object, money: object) => flat(runLiveLines(live({ phase: "ended", stage: "done", now: null, ...more, money: { ...SETTLED, balance_withheld_cents: 2000, ...money } })));
    const REST = "USD 20.00 of the return settled an older amount that was open.", free = { charged_cents: 0, returned_cents: 17550 };
    const good = took({ result: "gain_confirmed", best: { ...RUNNING.best, confirmed: true } }, {});
    expect(good).toContain("returned | USD 55.50 (unused)");
    expect(good).toContain(`USD 35.50 is back on your balance. ${REST}`);
    expect(took({ result: "ended_ours" }, { ...free, return_reason: "our_fault" })).toContain(`USD 155.50 is back on your balance. ${REST}`);
    const could = took({ result: "could_not_run" }, free).join("\n");
    expect(could).toContain(`USD 155.50 is back on your balance. ${REST}`);
    expect(could).not.toMatch(/whole amount|Everything you paid/);
    // It belongs to a return that is there. Without one nothing is said of it.
    expect(live({ money: { ...SETTLED, charged_cents: null, returned_cents: null, return_reason: null, balance_withheld_cents: 2000 } }).money).not.toHaveProperty("balance_withheld_cents");
    // No money in the view (the account's owner alone reads it): no money line at all.
    expect(runLiveLines(live({ money: null })).join("\n")).not.toMatch(/(?:\$|USD)|at most|charged|returned/);
  });

  test("an unconfirmed result has a neutral explanation and only a matching full return has its label", () => {
    const end = { phase: "ended", stage: "done", now: null, result: "no_gain", no_gain_why: "kernel_work_cut" };
    const money = { ...SETTLED, charged_cents: 0, returned_cents: SETTLED.held_cents, return_reason: "not_confirmed" } satisfies RunLive["money"];
    const view = live({ ...end, money });
    expect(view.money).toEqual(money);
    const text = flat(runLiveLines(view));
    expect(text).toContain("This run ended without a confirmed gain.");
    expect(text).toContain("returned | USD 175.50 (gain not confirmed)");
    for (const more of [{ no_gain_why: "answers_changed" }, { result: "stopped" }, { phase: "running" },
      { money: { ...money, charged_cents: 10, returned_cents: money.returned_cents - 10 } },
      { money: { ...money, return_reason: "our_fault" } }]) {
      const read = live({ ...end, money, ...more });
      expect(read.money?.return_reason).toBeNull();
      expect(read.money?.held_cents).toBe(SETTLED.held_cents);
      expect(flat(runLiveLines(read)).join(" ")).not.toMatch(/our fault|our side cut|\((?:gain )?not confirmed\)/i);
    }
  });

  test("the owner sees the stated return reason independently of why stock could not be compared", () => {
    const end = { phase: "ended", stage: "done", now: null, result: "no_gain", no_gain_why: "identity_unprovable", best: null, tries: [] };
    const money = { ...SETTLED, charged_cents: 0, returned_cents: SETTLED.held_cents, return_reason: "nothing_tested" } satisfies RunLive["money"];
    const view = live({ ...end, money });
    expect(view.money).toEqual(money);
    const lines = flat(runLiveLines(view));
    expect(lines).toContain("returned | USD 175.50 (nothing tested)");
    expect(lines).toContain(noGainWords("identity_unprovable"));
    const future = live({ ...end, money: { ...money, return_reason: "future_reason" } });
    expect(future.money).toEqual({ ...money, return_reason: null });
    expect(flat(runLiveLines(future))).toContain("returned | USD 175.50");
    expect(flat(runLiveLines(future))).toContain("The whole amount is back on your balance.");
    for (const other of [null, { ...money, return_reason: null },
      { ...money, returned_cents: null }, { ...money, charged_cents: 1 }]) {
      const partial = live({ ...end, money: other });
      expect(partial.money?.return_reason ?? null).toBeNull();
      expect(runLiveLines(partial).join("\n")).not.toContain("nothing tested");
    }
  });

  test("a no-gain result reports only the known cause and makes no unsupported claim about repeated tries", () => {
    expect(noGainWords(null)).toBe("The reason could not be read here. The run page may say more.");
    expect(noGainWords("kernel_work_cut")).toBe("This run ended without a confirmed gain.");
    // Only RightNow's own record of a fault of ours says it, and only for this ending.
    expect(noGainWords("kernel_work_cut", false, true)).toBe("This run stopped on our side before it could confirm a gain.");
    expect(noGainWords("budget_reached", false, true)).toBe("This run reached your At most before it could confirm a gain.");
    expect(noGainWords("nothing_judged")).toBe("Our engine could not test any change to your model in this run.");
    expect(noGainWords("answers_changed")).toBe("The optimized version did not keep its outputs identical to stock.");
    expect(noGainWords("identity_unprovable")).toBe("Your model's stock outputs changed between repeated checks, so identical outputs could not be verified.");
    const ended = { phase: "ended", stage: "done", now: null, ends_by: null, result: "no_gain", money: SETTLED, best: { stock_ms_per_token: 12.5, best_ms_per_token: null, gain_pct: null, at_load: 8, outputs: null, confirmed: false } };
    for (const [why, sentence, word] of [[null, "The reason could not be read here. The run page may say more.", "not confirmed"], ["a_new_word", "The reason could not be read here. The run page may say more.", "not confirmed"], [undefined, "The reason could not be read here. The run page may say more.", "not confirmed"], ["kernel_work_cut", "This run ended without a confirmed gain.", "not confirmed"], ["nothing_judged", "Our engine could not test any change to your model in this run.", "not confirmed"], ["answers_changed", "The optimized version did not keep its outputs identical to stock.", "not kept"], ["identity_unprovable", "Your model's stock outputs changed between repeated checks, so identical outputs could not be verified.", "not kept"]] as const) {
      const lines = flat(runLiveLines(live({ ...ended, no_gain_why: why })));
      expect(lines[0], String(why)).toBe(why === "nothing_judged" ? "result | Nothing tested" : "result | No faster version found");
      expect(lines, String(why)).toContain(sentence);
      expect(lines, String(why)).toContain("3 tries, 0 kept");
      expect(lines, String(why)).toContain(`try 1 | ${word}`);
      expect(lines.join("\n"), String(why)).not.toMatch(/yours so far|ms per token.*yours/);
      // The words of three endings are ruled: what was charged, what is kept, what to do next.
      expect(lines.includes("The stock measurement is yours to keep."), String(why)).toBe(["nothing_judged", "kernel_work_cut", "budget_reached"].includes(String(why)));
    }
    // Every try judged and none kept: RightNow's own null then means tested and not faster. Nothing else may say it.
    const none = [{ n: 1, kept: false, why: "not_faster", gain_pct: null }, { n: 2, kept: false, why: "answers_changed", gain_pct: null }];
    for (const [why, tries, tested] of [[null, none, true], [undefined, none, false], ["a_new_word", none, false], ["nothing_judged", none, false],
      [null, [], false], [null, [{ ...none[0]!, kept: true, why: null }, none[1]!], false]] as const) {
      const read = live({ ...ended, no_gain_why: why, tries });
      expect(read.no_faster_version, String(why)).toBe(tested ? true : undefined);
      expect(flat(runLiveLines(read)).includes("No faster version passed the checks."), String(why)).toBe(tested);
    }
  });

  test("each end reads as the run page says it, and liveEnd names a cancel and a stop", () => {
    const end = (result: string) => flat(runLiveLines(live({ phase: "ended", stage: "done", now: null, result, money: SETTLED })));
    expect(end("cancelled")).toContain("Cancelled before it started.");
    expect(end("stopped")).toContain("This run was stopped.");
    expect(end("could_not_run")).toContain("This run did not finish.");
    expect(end("stopped")).toContain("yours so far | 10.00 ms per token with 8 requests at once, not confirmed");
    expect(end("stopped")).toContain("try 1 | kept, not confirmed");
    expect(end("stopped")).toContain("try 2 | not faster");
    expect(end("stopped").join("\n")).not.toContain("%");
    expect(liveEnd(live({ phase: "ended", result: "cancelled" }))).toBe("cancelled");
    expect(liveEnd(live({ phase: "ended", result: "stopped" }))).toBe("stopped");
    expect(liveEnd(live({ phase: "ended", result: "no_gain" }))).toBeNull();
    expect(liveEnd(null)).toBeNull();
  });

  test("a pair of rates comes only from the run read's result.best, on the gain's basis; the view's own best says its gain beside its load", () => {
    const own = flat(runLiveLines(live()));
    expect(own).toContain("yours so far | 20.00% faster than stock with 8 requests at once");
    expect(own.find((l) => l.startsWith("stock |"))).toBeUndefined();
    expect(own.join("\n")).not.toContain("10.00");
    // result.best: both rates and its gain as given, never the view's own figures.
    const rated = flat(runLiveLines(live(), { best: RATED }));
    expect(rated).toContain("stock | 14.20 ms per token with 8 requests at once");
    expect(rated).toContain("yours | 12.40 ms per token with 8 requests at once, 12.50% faster than stock");
    // The tries stay snapshots, each with its own gain: the rows above them say result.best's figures alone.
    expect(rated.slice(0, rated.indexOf("3 tries, 1 kept")).join("\n")).not.toMatch(/20\.00%|10\.00 ms/);
    // Stock alone while nothing beats it: measured stock is no pair.
    expect(bestRows({ ...RATED, best_ms_per_token: null, gain_pct: null, confirmed: false }, false, false)).toEqual([["stock", "14.20 ms per token with 8 requests at once"]]);
    // A best rate with no gain and no basis says nothing: never half a pair.
    expect(bestRows({ ...RATED, gain_pct: null }, false, false)).toEqual([]);
    expect(bestRows(null, true, false)).toEqual([]);
    expect(readBest({ ...RATED, kernel: "fused_attention_v3" })).toEqual(RATED);
  });

  test("the checked load belongs to the reading, independently of a requested target", () => {
    for (const [at_load, label] of [[1, "one request at a time"], [7, "7 requests at once"]] as const) {
      const best = { ...RATED, at_load };
      const text = flat(runLiveLines(live({ best }), { best, outputs: OUTPUTS_IDENTICAL }));
      for (const field of ["stock", "yours", "outputs"]) {
        expect(text.find(line => line.startsWith(field + " |"))).toContain(label);
      }
      expect(text.find(line => line.startsWith("target |"))).toContain("8 requests at once");
      expect(text.join(" ")).not.toContain("requests per second");
    }
  });

  test("the outputs come only as the run read's result says them, and the identical sentence only under identical", () => {
    // The view's own outputs word is never said: a try or a progress view proves nothing about the outputs.
    expect(flat(runLiveLines(live())).join("\n")).not.toMatch(/outputs|identical/);
    expect(flat(runLiveLines(live(), { outputs: OUTPUTS_IDENTICAL })).join(" ")).not.toContain("identical");
    const identical = runLiveLines(live(), { best: RATED, outputs: OUTPUTS_IDENTICAL });
    const at = identical.findIndex((l) => /^ {2}outputs +identical outputs on the tested requests, 8 requests at once$/.test(l));
    expect(at).toBeGreaterThan(-1);
    expect(identical[at + 1]).toBe(`  ${IDENTICAL_MEANS}`);
    expect(IDENTICAL_MEANS).toBe("Identical means each tested answer had the same tokens as stock and ended at the same point.");
    const tiny = flat(runLiveLines(live(), { outputs: OUTPUTS_TINY }));
    expect(tiny).toContain("outputs | a tiny difference on the tested requests, load unconfirmed");
    expect(tiny.join("\n")).not.toContain("Identical means");
  });

  test("a finished comparison without a confirmed output grade gives no gain, timings, or target verdict", () => {
    for (const at_load of [1, 8]) {
      const end = { phase: "ended", result: "gain_confirmed", target: { ...RUNNING.target, at_load }, money: SETTLED };
      const best = { ...RUNNING.best, at_load, confirmed: true };
      for (const outputs of [null, "unknown", undefined]) {
        const read = live({ ...end, best: { ...best, outputs } });
        for (const display of [{}, { best, outputs: OUTPUTS_IDENTICAL }]) {
          const lines = flat(runLiveLines(read, display)).join("\n");
          expect(lines).toContain("This run finished. The result is unconfirmed here.");
          expect(lines).toContain("charged | USD 120.00");
          expect(lines).toContain("target | 10 ms per token");
          expect(lines).not.toMatch(/%|, met|, missed|Gain confirmed|yours|stock \||identical outputs|ms from target/);
        }
      }
      const recognized = live({ ...end, best });
      expect(flat(runLiveLines(recognized)).join("\n")).toContain("20.00% faster than stock");
      const conflict = runLiveLines(recognized, { best: { ...best, outputs: "near_identical" } });
      expect(conflict.join("\n")).not.toMatch(/%|, met|Gain confirmed/);
    }
  });

  test("a result under review says no gain, no outputs and no end of its own", () => {
    const ended = live({ phase: "ended", stage: "done", now: null, ends_by: null, result: "gain_confirmed", best: { ...RUNNING.best, confirmed: true }, money: SETTLED });
    const text = flat(runLiveLines(ended, { best: RATED, outputs: OUTPUTS_IDENTICAL, review: true })).join("\n");
    expect(text).not.toMatch(/% faster|Gain confirmed|outputs|identical|yours|stock \|/i);
    expect(text).toContain("target | 10 ms per token with 8 requests at once");
    expect(text).not.toContain(", met");
    expect(text).toContain("try 1 | kept");
    expect(text).toContain("charged | USD 120.00");
  });

  test("a run started again says so once, many tries show the last ones, and Add budget prints nothing", () => {
    expect(runLiveLines(live({ started_again: true }))).toContain("  Started again on our side. The lost time is not charged.");
    const many = Array.from({ length: 45 }, (_, i) => ({ n: i + 1, kept: i === 44, why: i === 44 ? null : "not_faster", gain_pct: i === 44 ? 3.5 : null }));
    const lines = runLiveLines(live({ tries: many }));
    expect(lines).toContain("  45 tries, 1 kept");
    expect(lines).toContain("    Earlier tries (25)");
    expect(lines.filter((l) => /^ {4}try /.test(l))).toHaveLength(20);
    expect(lines.at(-1)).toBe("    try 45   kept, 3.50% faster than stock");
    expect(runLiveLines(live({ add_budget: { can: true } }))).toEqual(runLiveLines(live()));
  });

  test("no line ever carries a step code, a stage code or an engine's word", () => {
    for (const now of [...LIVE_NOW, null]) {
      for (const result of [null, "gain_confirmed", "no_gain", "ended_ours", "stopped", "cancelled", "could_not_run"]) {
        const text = runLiveLines(live({ now, result, phase: result === null ? "running" : "ended" })).join("\n");
        expect(text).not.toMatch(/[a-z]+_[a-z]+/);
        // Only the dashboard's complete activity phrase is public. Keep the
        // guard on every other word, including raw step names and ended runs.
        const rest = now === "compiling" && result === null
          ? text.replace(/^  now +Compiling the optimization$/m, "") : text;
        expect(rest).not.toMatch(/kernel|compil/i);
      }
    }
  });
});

test("what a stop would keep is said while a stop is possible, and only when RightNow says it", () => {
  const sentence = "Once a Stop charges anything, it charges most of the amount.";
  const text = (stop: object, more: object = {}) => runLiveLines(readRunLive({ schema: "optimization-run-live.v1", phase: "running", stage: "kernel_work", started_at: "2026-12-21T10:00:00Z", stop, ...more })!).join("\n");
  expect(text({ can: true, requested_at: null, keeps_most: true })).toContain(sentence);
  for (const stop of [{ can: true, requested_at: null }, { can: true, keeps_most: "yes" }, { can: false, keeps_most: true }]) expect(text(stop)).not.toContain(sentence);
  expect(text({ can: true, keeps_most: true }, { phase: "ended", result: "stopped" })).not.toContain(sentence);
});
