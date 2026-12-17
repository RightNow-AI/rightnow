import { describe, expect, test } from "bun:test";
import type { VerifyBody } from "../src/verify/report.ts";
import { judge, type Delivered } from "../src/verify/verdict.ts";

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

describe("judge: the kit's verify rules, read again on the server", () => {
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
