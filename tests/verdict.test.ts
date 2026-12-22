import { describe, expect, test } from "bun:test";
import type { VerifyBody } from "../src/verify/report.ts";
import { gainReached, judge, reachedWords, type Delivered } from "../src/verify/verdict.ts";

/**
 * The server's verdict on a posted verify: the kit's own verify program's rules (verify/verify.py), in its
 * order, from the posted numbers and closed words and from what we delivered.
 */

const D: Delivered = { kit_sha256: "a".repeat(64), kit_manifest_sha256: "b".repeat(64), gpu_type: "sm_100", engine_version: "0.11.0", optimized: true, grade: "exact", share: 0.5, measured: { 1: 1.0857, 32: 1.075 } };

function body(over: Partial<VerifyBody> = {}): VerifyBody {
  const reading = (t: number) => ({ tok_s_per_user: t, requests: 100, errors: 0 });
  return {
    schema: "rightnow-verify.v1",
    run_id: "run_judge01",
    kit: { sha256: "a".repeat(64), manifest_sha256: "c".repeat(64), kit_manifest_sha256: "b".repeat(64) },
    machine: { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, gpu_memory_gb: 180, driver: "580.65.06", runtime: "13.0", gpu_type: "sm_100" },
    engine: { name: "vllm", version: "0.11.0" },
    verify_program_sha256: "d".repeat(64),
    started_utc: "2026-12-03T23:00:00Z",
    seconds: 1200,
    verdict: "verified",
    kit_files_differ: 0,
    weights: { state: "same", files: 3, differ: 0 },
    stock: { up: true, parity: { grade: "exact", prompts: 8, same: 8 } },
    ours: { up: true, parity: { grade: "exact", prompts: 8, same: 8 } },
    engaged: { state: "on", ops: 2, ops_called: 2, fit_holds: true },
    sold_grade: "exact",
    loads: [
      { in_flight: 1, stock: reading(210), ours: reading(227), gain: 1.081, measured: { stock: 210, ours: 228, gain: 1.0857 } },
      { in_flight: 32, stock: reading(80), ours: reading(86), gain: 1.075, measured: { stock: 80, ours: 86, gain: 1.075 } },
    ],
    cli_version: "0.1.0",
    ...over,
  };
}

describe("how much of our gain a machine reached", () => {
  const ours = [{ in_flight: 1, gain: 1.3 }, { in_flight: 8, gain: 1.5 }, { in_flight: 16, gain: 1 }, { in_flight: 32, gain: null }];
  const here = (...loads: [number, number | null, boolean?][]) => loads.map(([in_flight, gain, confirmed]) => ({ in_flight, gain, ...(confirmed === undefined ? {} : { confirmed }) }));

  test("the least share of the loads we measured, in whole percent rounded down, with its load", () => {
    expect(gainReached(ours, here([1, 1.3], [8, 1.394]))).toEqual({ percent: 78, in_flight: 8 });
    expect(gainReached(ours, here([1, 1.29], [8, 1.5]))).toEqual({ percent: 96, in_flight: 1 });
    // 0.24 of 0.3 is 80%, though the quotient of the two floating point numbers ends under it.
    expect(gainReached(ours, here([1, 1.24]))).toEqual({ percent: 80, in_flight: 1 });
  });

  test("never above all of it, and a load that is not ours, has no gain of ours or was not confirmed counts for nothing", () => {
    expect(gainReached(ours, here([1, 1.6], [8, 1.51]))).toEqual({ percent: 100, in_flight: 8 });
    expect(gainReached(ours, here([1, 1.3], [4, 1.01], [16, 0.9], [32, 1.02], [8, 1.1, false]))).toEqual({ percent: 100, in_flight: 1 });
    for (const none of [here(), here([4, 1.2]), here([1, null]), here([16, 1.2], [32, 1.2])]) expect(gainReached(ours, none)).toBeNull();
    expect(gainReached(ours, here([1, 0.9]))).toEqual({ percent: 0, in_flight: 1 });
  });

  test("the words name the load, and all of it is all of it", () => {
    expect(reachedWords({ percent: 78, in_flight: 8 })).toBe("It reached 78% of the gain we measured (at 8 requests at once).");
    expect(reachedWords({ percent: 96, in_flight: 1 })).toBe("It reached 96% of the gain we measured (one request at a time).");
    expect(reachedWords({ percent: 100, in_flight: 8 })).toBe("It reached all of the gain we measured.");
  });
});

describe("judge: the kit's verify rules, read again on the server", () => {
  // The bodies a program leaves, and the order the two judges share.
  const held = (under_load: "same" | "changed" | null = "same", grade: "exact" | "differs" = "exact") => ({ up: true, parity: { grade, prompts: 8, same: grade === "exact" ? 8 : 7 }, under_load });
  /** Begun, and it did not come up. (A side never begun is null.) */
  const down = { up: false, parity: { grade: null, prompts: null, same: null }, under_load: null };
  const v2 = (over: Partial<VerifyBody> = {}) => {
    const b = body({ schema: "rightnow-verify.v2", stopped: null, closeness: null, stock: held(), ours: held(), ...over });
    return { ...b, loads: b.loads.map((l) => ({ confirmed: true, ...l })) };
  };
  const rows: [string, Partial<VerifyBody>, string, string][] = [
    ["whole, as sold", {}, "verified", "verified"],
    ["an answer changed with several at once", { ours: held("changed") }, "failed", "answers_changed"],
    ["a check prompt changed", { ours: held("same", "differs") }, "failed", "answers_changed"],
    ["it changed, and then the time ran out", { ours: held("changed"), stopped: "time", loads: [], engaged: null }, "failed", "answers_changed"],
    ["out of time in the kit's side", { ours: null, engaged: null, stopped: "time", loads: [] }, "not_comparable", "check_incomplete"],
    ["out of time in stock's side", { stock: null, ours: null, engaged: null, stopped: "time", loads: [] }, "not_comparable", "check_incomplete"],
    ["out of time with both up", { stock: held(null), ours: held(null), stopped: "time", loads: [] }, "not_comparable", "check_incomplete"],
    ["the kit's answer changed beside a stock side that is not whole", { stock: held(null), ours: held("changed"), stopped: "time", loads: [] }, "not_comparable", "check_incomplete"],
    ["the cache was not confirmed", { ours: null, engaged: null, stopped: "cache", loads: [] }, "not_comparable", "check_incomplete"],
    ["stock itself changed with several at once", { stock: held("changed"), ours: held("changed") }, "not_comparable", "stock_answers_differ"],
    ["the engine does not start here even without the kit", { stock: down, ours: null, engaged: null, stopped: "start", loads: [] }, "not_comparable", "stock_did_not_serve"],
    ["the kit changed an answer, and then stock did not start", { stock: down, ours: held("changed"), stopped: "start", loads: [] }, "not_comparable", "stock_did_not_serve"],
    ["the engine with the kit went first and did not start", { stock: null, ours: down, engaged: null, stopped: "start", loads: [] }, "not_comparable", "check_incomplete"],
    ["it did not start, beside a stock that came up and answered exactly, its waves not whole", { stock: held(null), ours: down, engaged: null, stopped: "start", loads: [] }, "failed", "kit_did_not_serve"],
    ["a load we did not measure, not confirmed", { loads: [...v2().loads, { ...v2().loads[0]!, in_flight: 4096, confirmed: false }] }, "verified", "verified"],
    ["the kit's side was never begun, and an engine did not start", { ours: null, engaged: null, stopped: "start", loads: [] }, "not_comparable", "check_incomplete"],
    ["the kit's side was never begun in a check that says it ran whole", { ours: null, engaged: null, stopped: null, loads: [] }, "not_comparable", "check_incomplete"],
    ["it did not start, beside a stock whose answers do not hold", { stock: held("same", "differs"), ours: down, engaged: null, stopped: "start", loads: [] }, "not_comparable", "stock_answers_differ"],
    ["it starts without the kit and not with it", { ours: down, engaged: null, stopped: "start", loads: [] }, "failed", "kit_did_not_serve"],
    ["a whole check that did not read several at once", { ours: held(null) }, "not_comparable", "check_incomplete"],
    ["another GPU is said before why it ended", { stopped: "time", machine: null }, "not_comparable", "other_gpu"],
    ["another engine build is said before why it ended", { stopped: "time", engine: { name: "vllm", version: "0.12.0" } }, "not_comparable", "other_engine"],
  ];
  for (const [name, over, verdict, reason] of rows) test(`v2, ${name}: ${reason}`, () => expect(judge(D, v2(over))).toMatchObject({ verdict, reason }));
  test("v2, a load the program did not confirm on both sides: not_confirmed, before any speed is asked", () => {
    const b = v2();
    b.loads[1] = { ...b.loads[1]!, confirmed: false, gain: 0.5 };
    expect(judge(D, b)).toMatchObject({ verdict: "not_comparable", reason: "not_confirmed" });
  });
  test("v1 is judged by its numbers, as it was", () => {
    expect(judge(D, body())).toMatchObject({ verdict: "verified" });
    expect(judge(D, body({ ours: null }))).toMatchObject({ verdict: "failed", reason: "kit_did_not_serve" });
  });

  test("two engine runs that did not start from one driver cache state are not compared", () => {
    const j = judge(D, body({ driver_cache: { state: "differs", gain_comparable: false } }));
    expect([j.verdict, j.reason]).toEqual(["not_comparable", "driver_cache_differs"]);
    // A failure of the kit itself still reads first: the cache rule sits where verify.py puts it, after the answers.
    expect(judge(D, body({ driver_cache: { state: "differs", gain_comparable: false }, ours: { up: false, parity: { grade: null, prompts: null, same: null } } })).reason).toBe("kit_did_not_serve");
    // One shared state, warm or only partly warm, is judged on its speed; so is a body with no driver_cache (an older CLI).
    expect(judge(D, body({ driver_cache: { state: "same", gain_comparable: true } })).verdict).toBe("verified");
    expect(judge(D, body({ driver_cache: { state: "same", gain_comparable: false } })).verdict).toBe("verified");
    expect(judge(D, body({ driver_cache: null })).verdict).toBe("verified");
    expect(judge(D, body()).verdict).toBe("verified");
  });

  test("a clean result is verified", () => {
    expect(judge(D, body())).toMatchObject({
      verdict: "verified",
      reason: "verified",
      words: "Verified on your GPUs: the answers are as sold, and every load reached at least half of the measured gain in a short check.",
    });
  });

  test("the verified words name the kit's own share, never a fixed half", () => {
    expect(judge({ ...D, share: 0.6 }, body()).words).toContain("at least 60% of the measured gain");
    expect(judge({ ...D, share: 0.6 }, body()).words).not.toContain("half");
  });

  test("a gain at the share of ours passes; under it is below our measure, naming the load", () => {
    // 32 at once: we measured +7.5%, share 0.5, so the bar is +3.75%.
    const at = (g: number) => judge(D, body({ loads: [{ ...body().loads[1]!, gain: g }] }));
    expect(at(1.0375).verdict).toBe("verified");
    expect(at(1.03)).toMatchObject({ verdict: "below_our_measure", reason: "below_speed", load: 32 });
    expect(at(0.99).verdict).toBe("below_our_measure");
    expect(judge(D, body({ loads: [{ ...body().loads[1]!, gain: null }] })).verdict).toBe("below_our_measure");
  });

  test("a load we never measured is shown, not judged", () => {
    expect(judge(D, body({ loads: [{ ...body().loads[0]!, in_flight: 7, gain: 0.5 }] })).verdict).toBe("verified");
  });

  test("not comparable: another kit, other model files, another GPU type, another engine build, a stock that answers otherwise, the loader's no", () => {
    expect(judge(D, body({ kit: { ...body().kit, sha256: "e".repeat(64) } })).reason).toBe("other_kit");
    expect(judge(D, body({ kit: { ...body().kit, kit_manifest_sha256: "e".repeat(64) } })).reason).toBe("other_kit");
    expect(judge(D, body({ weights: { state: "differs", files: 3, differ: 1 } })).reason).toBe("model_files_differ");
    expect(judge(D, body({ weights: { state: "not_read", files: 3, differ: 0 } })).reason).toBe("model_files_differ");
    expect(judge(D, body({ machine: { ...body().machine!, gpu_type: "sm_90" } })).reason).toBe("other_gpu");
    expect(judge(D, body({ machine: null })).reason).toBe("other_gpu");
    expect(judge(D, body({ engine: { name: "vllm", version: "0.11.1" } })).reason).toBe("other_engine");
    expect(judge(D, body({ stock: { up: true, parity: { grade: "envelope", prompts: 8, same: 6 } } })).reason).toBe("stock_answers_differ");
    expect(judge(D, body({ engaged: { state: "off", ops: 2, ops_called: 0, fit_holds: false } })).reason).toBe("loader_says_no_fit");
  });

  test("failed: kit files changed, stock or the kit did not serve, ops unused, answers worse than sold, a program that broke", () => {
    expect(judge(D, body({ kit_files_differ: 2 })).reason).toBe("kit_files_changed");
    expect(judge(D, body({ stock: { up: false, parity: { grade: null, prompts: null, same: null } } })).reason).toBe("stock_did_not_serve");
    expect(judge(D, body({ ours: { up: false, parity: { grade: null, prompts: null, same: null } } })).reason).toBe("kit_did_not_serve");
    expect(judge(D, body({ engaged: { state: "off", ops: 2, ops_called: 0, fit_holds: true } })).reason).toBe("ops_unused");
    expect(judge(D, body({ engaged: { state: "on", ops: 2, ops_called: 1, fit_holds: true } })).reason).toBe("ops_unused");
    expect(judge(D, body({ ours: { up: true, parity: { grade: "envelope", prompts: 8, same: 7 } } })).reason).toBe("answers_changed");
    expect(judge(D, body({ ours: { up: true, parity: { grade: "differs", prompts: 8, same: 2 } } })).reason).toBe("answers_changed");
    expect(judge({ ...D, grade: "envelope" }, body({ ours: { up: true, parity: { grade: "envelope", prompts: 8, same: 7 } } })).verdict).toBe("verified");
    expect(judge(D, body({ started_utc: null, stock: null, ours: null, engaged: null, weights: null, loads: [] })).verdict).toBe("failed");
  });

  test("a stock kit is verified once stock answers as measured; the posted verdict word is never trusted", () => {
    expect(judge({ ...D, optimized: false }, body({ ours: null, engaged: null }))).toMatchObject({ verdict: "verified", reason: "stock_kit" });
    expect(judge(D, body({ verdict: "verified", loads: [{ ...body().loads[1]!, gain: 0.9 }] })).verdict).toBe("below_our_measure");
  });
});
