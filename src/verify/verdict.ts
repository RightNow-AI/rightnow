import type { LoadRow, Verdict, VerifyBody } from "./report.ts";

/**
 * The verdict on a verify posted back from a customer's GPUs . Pure: the API runs the same
 * rules on the posted body (the API may import this file or port it with these tests). They are the kit's own verify
 * program's rules (verify/verify.py), in the same order, read again on the
 * server from the numbers and closed words posted and from what we delivered, so a body edited on the way cannot buy a
 * better verdict. Their figures are shown as reported whatever the verdict; a verdict never changes a price or our rows.
 */

export type { Verdict };

/** What we delivered for this run: from the kit we built and signed, never from the posted body. */
export interface Delivered {
  kit_sha256: string;
  /** sha256 of the kit's manifest.json. */
  kit_manifest_sha256: string;
  /** The kit's fit: the GPU type (sm_NN) and the engine build it was made on. */
  gpu_type: string;
  engine_version: string;
  optimized: boolean;
  /** The parity grade it was sold at. */
  grade: "exact" | "envelope";
  /** The kit's verify/loads.json `share`: a load passes at this share of the gain we measured. */
  share: number;
  /** Our measured gain (ours / stock, tokens per second per user) at each load, from the kit's figures. */
  measured: Record<number, number>;
  /** A private kit: it names no revision, only the files the order selected. Absent: a public kit, read as before. */
  private_model?: boolean;
}

export type Reason =
  | "other_kit" | "kit_files_changed" | "model_files_differ" | "other_gpu" | "stock_did_not_serve" | "other_engine"
  | "stock_answers_differ" | "stock_kit" | "loader_says_no_fit" | "kit_did_not_serve" | "ops_unused" | "answers_changed" | "requests_failed"
  | "driver_cache_differs" | "not_measured" | "below_speed" | "verified" | "check_incomplete" | "not_confirmed" | "update_cli";

export interface Judged {
  verdict: Verdict;
  reason: Reason;
  words: string;
  /** The first load whose gain read under the bar, when the reason is below_speed. */
  load: number | null;
}

export const WORDS: Record<string, string> = {
  verified: "Verified on your GPUs: the answers are as sold, and every load reached at least half of the measured gain in a short check.",
  below_speed: "Below what we measured on the same GPU and engine build. Keep stock serving. The run page shows the next step.",
  answers_changed: "With the kit the answers were not at the grade it was sold at. Keep stock serving. The run page shows the next step.",
  requests_failed: "Some requests failed with the kit, and none failed without it at the same load. Keep stock serving. The run page shows the next step.",
  ops_unused: "The engine with the kit did not use the kit's ops. Keep stock serving. The run page shows the next step.",
  kit_did_not_serve: "The engine with the kit did not serve on your GPUs. Keep stock serving. The run page shows the next step.",
  stock_kit: "Verified: the engine answers as measured, and this kit holds no optimized op.",
  other_kit: "Measured with another kit than the one delivered, so this is shown as reported.",
  kit_files_changed: "The kit's files on your machine differ from what was shipped, so this is shown as reported. Pull the kit again.",
  model_files_differ: "The model's files are not the pinned revision's, so this is shown as reported.",
  other_gpu: "Measured on another GPU type than the kit was made for, so this is shown as reported.",
  other_engine: "Measured on another engine build than the kit was made for, so this is shown as reported.",
  stock_did_not_serve: "The engine without the kit did not serve on your machine, so nothing could be compared.",
  stock_answers_differ: "The engine without the kit does not answer as stock did where we measured, so this is shown as reported.",
  loader_says_no_fit: "The kit's loader says this machine is not the one it was made for, so this is shown as reported.",
  driver_cache_differs: "The engine without the kit and with it did not start from the same driver cache, so their speeds are not compared and this is shown as reported.",
  check_incomplete: "The check stopped before it had compared everything, so it has no result. Run it again.",
  not_confirmed: "Not confirmed yet: run the check again, with nothing else on this GPU.",
};

/** A private kit names no revision: the words it reads where a public kit's name the pinned revision. */
export const PRIVATE_WORDS: Readonly<Partial<Record<Reason, string>>> = Object.freeze({
  model_files_differ: "The model's files are not the files the order selected, so this is shown as reported.",
});

/**
 * Why RightNow judged the posted numbers as it did, as `kit verify` says it on the machine: what was read, and what a person
 * can do about it here. What happens next stands in the verdict's own line (kit/run.ts VERDICT_WORDS), so it is never said
 * twice. A reason this CLI does not know adds nothing. `verified` and `below_speed` say no more than their verdict.
 */
const SAID: Readonly<Partial<Record<string, string>>> = Object.freeze({
  answers_changed: "With the kit the answers were not as close to the stock engine's as this kit promises.",
  requests_failed: "Some requests failed with the kit, and none failed without it at the same load.",
  ops_unused: "The engine did not run the kit's kernels.",
  kit_did_not_serve: "The engine with the kit did not serve on this machine.",
  stock_kit: "This kit holds no new kernel: the engine answers as measured.",
  other_kit: "These numbers were measured with another kit than the one delivered for this run. Pull the run's kit, then verify that one.",
  kit_files_changed: "The kit's files here differ from what was shipped. Pull the kit again, then verify it.",
  model_files_differ: "The model's files here are not those of the revision the kit pins. Verify with a folder of that revision.",
  other_gpu: "This machine's GPU is another type than the kit was made for. Verify on the GPU type the run's page names.",
  other_engine: "This machine's engine is another build than the kit was made for. kit check gives the lines that get the right one.",
  stock_did_not_serve: "The engine did not start here even without the kit, so nothing could be compared. Get it serving without the kit first, then verify.",
  stock_answers_differ: "Without the kit, this engine does not answer here as it did where we measured, so the kit cannot be judged on this machine.",
  loader_says_no_fit: "The kit says this machine is not the one it was made for. rightnow kit check names the GPU and the engine it reads here.",
  driver_cache_differs: "The engine without the kit and with it did not start from the same driver cache, so their speeds were not compared. Verify once more.",
  not_measured: "This kit carries no speed we measured, so there is nothing to compare with. That is our fault, not yours.",
  check_incomplete: "The check stopped before it had compared everything, so it has no result. Run it again.",
  not_confirmed: "Not confirmed yet: run the check again, with nothing else on this GPU.",
  update_cli: "This kit's check needs a newer rightnow CLI. Update it, then run the check again.",
});
/** What a private kit says where a public kit's words name the pinned revision. */
const PRIVATE_SAID: Readonly<Partial<Record<string, string>>> = Object.freeze({
  model_files_differ: "The model's files here are not the files your order selected. Verify with a folder that holds exactly those files.",
});
export const REASON_WORD = /^[a-z][a-z0-9_]{0,39}$/;
export const reasonLine = (reason: string | null, privateKit = false): string | null =>
  reason === null ? null
    : privateKit && Object.hasOwn(PRIVATE_SAID, reason) ? PRIVATE_SAID[reason]!
    : Object.hasOwn(SAID, reason) ? SAID[reason]! : null;

/** The share of our measured gain a load must reach, in words: "half" at the usual 0.5, else a whole percent. */
export function shareWords(share: number): string {
  return share === 0.5 ? "half" : `${Math.round(share * 100)}%`;
}

/** The least of our measured gain that any load reached on this machine: a whole percent, rounded down, at most 100. */
export interface GainReached {
  percent: number;
  in_flight: number;
}

/**
 * How much of the gain we measured this machine reached, at the load that reached least. Only loads with a gain of ours and
 * a confirmed one here are compared: a load we did not measure, or where we measured no gain, counts for nothing. null:
 * there is nothing to compare.
 */
export function gainReached(measured: readonly Pick<LoadRow, "in_flight" | "gain">[], here: readonly Pick<LoadRow, "in_flight" | "gain" | "confirmed">[]): GainReached | null {
  let least: { share: number; in_flight: number } | null = null;
  for (const l of here) {
    const ours = measured.find((x) => x.in_flight === l.in_flight)?.gain ?? null;
    if (ours === null || ours <= 1 || l.gain === null || l.confirmed === false) continue;
    const share = (l.gain - 1) / (ours - 1);
    if (least === null || share < least.share) least = { share, in_flight: l.in_flight };
  }
  if (least === null) return null;
  // 1.24 of 1.3 is 80%, though its floating point quotient ends a hair under it.
  return { percent: Math.min(100, Math.max(0, Math.floor(least.share * 100 + 1e-6))), in_flight: least.in_flight };
}

/** The same in words, beside "verified", never above all of it. */
export function reachedWords(r: GainReached): string {
  return r.percent >= 100 ? "It reached all of the gain we measured."
    : `It reached ${r.percent}% of the gain we measured (${r.in_flight === 1 ? "one request at a time" : `at ${r.in_flight} requests at once`}).`;
}

/** Requests failed with the kit at a load where stock ran and none failed. Where stock lost some too, nothing is said of the kit. */
export const lostWithKit = (l: LoadRow): boolean => l.stock !== null && l.stock.requests > 0 && l.stock.errors === 0 && l.ours !== null && l.ours.errors > 0;

/** Verified words name the kit's own bar, so they stay true whatever share a kit carries. */
export function verifiedWords(share: number): string {
  return `Verified on your GPUs: the answers are as sold, and every load reached at least ${shareWords(share)} of the measured gain in a short check.`;
}

const out = (verdict: Verdict, reason: Reason, load: number | null = null, share = 0.5): Judged =>
  ({ verdict, reason, words: reason === "verified" ? verifiedWords(share) : WORDS[reason]!, load });

export function judge(d: Delivered, v: VerifyBody): Judged {
  const judged = facts(d, v);
  // v2: numbers that would verify beside a program that did not say so. It knew something else, and that is not the kit's speed.
  if (v.stopped === undefined || judged.verdict !== "verified" || v.verdict === "verified") return judged;
  return v.verdict === "not_comparable" ? out("not_comparable", "check_incomplete") : out("below_our_measure", "below_speed");
}

function facts(d: Delivered, v: VerifyBody): Judged {
  if (v.kit.sha256 !== d.kit_sha256 || v.kit.kit_manifest_sha256 !== d.kit_manifest_sha256) return out("not_comparable", "other_kit");
  // The program broke before it read anything: there is nothing to judge, and we look at every one.
  // v2: that shows nothing of stock either.
  if (v.started_utc === null) return v.stopped === undefined ? out("failed", "stock_did_not_serve") : out("not_comparable", "check_incomplete");
  if (v.kit_files_differ > 0) return out("failed", "kit_files_changed");
  if (v.weights?.state !== "same") {
    const judged = out("not_comparable", "model_files_differ");
    return d.private_model ? { ...judged, words: PRIVATE_WORDS.model_files_differ! } : judged;
  }
  if (!v.machine || v.machine.gpu_type !== d.gpu_type) return out("not_comparable", "other_gpu");
  // v2: what the program knew and the numbers alone do not say. First the answers: a stock side that
  // does not hold is no yardstick, and an answer the kit changed beside one that does is a failure, whatever stopped the
  // rest. Then why the check ended: a side it never came to is no engine that did not serve.
  if (v.stopped !== undefined) {
    const read = v.stock?.up === true && v.stock.parity.grade !== null;
    if (read && v.engine.version !== d.engine_version) return out("not_comparable", "other_engine");
    if (read && (v.stock!.parity.grade !== "exact" || v.stock!.under_load === "changed")) return out("not_comparable", "stock_answers_differ");
    const theirs = v.ours?.parity.grade ?? null;
    // The kit's own loader says this machine is not the one: its kernels never ran, so nothing after it is the kit's.
    if (read && v.engaged && v.engaged.state !== "on" && !v.engaged.fit_holds) return out("not_comparable", "loader_says_no_fit");
    // An answer that changed one at a time needs stock's own one at a time, and one that changed with several at once needs those too.
    const alone = theirs === "differs" || (theirs !== null && d.grade === "exact" && theirs !== "exact");
    if (read && (alone || (v.stock!.under_load === "same" && v.ours?.under_load === "changed"))) return out("failed", "answers_changed");
    const lost = read && v.ours?.up ? v.loads.find((l) => d.measured[l.in_flight] !== undefined && lostWithKit(l)) : undefined;
    if (lost) return out("failed", "requests_failed", lost.in_flight);
    if (v.stopped === "time" || v.stopped === "cache") return out("not_comparable", "check_incomplete");
    // Without stock confirmed in this very check, nothing is said against the kit. A side that is null was never begun; one
    // that is there and not up was begun and did not come up: an engine that does not start here even without the kit.
    if (v.stock && !v.stock.up) return out("not_comparable", "stock_did_not_serve");
    if (!read) return out("not_comparable", "check_incomplete");
  }
  if (!v.stock?.up || v.stock.parity.grade === null) return out("failed", "stock_did_not_serve");
  if (v.engine.version !== d.engine_version) return out("not_comparable", "other_engine");
  if (v.stock.parity.grade !== "exact") return out("not_comparable", "stock_answers_differ");
  if (!d.optimized) return out("verified", "stock_kit");
  const e = v.engaged;
  if (e && e.state !== "on" && !e.fit_holds) return out("not_comparable", "loader_says_no_fit");
  // v2: a kit's side that was never begun, or that came up and has no reading, did not fail to start. For "it starts without the
  // kit and not with it", stock's start and its exact answers are all that is needed.
  if (v.stopped !== undefined && (v.ours === null || (v.ours.up && v.ours.parity.grade === null))) return out("not_comparable", "check_incomplete");
  if (!v.ours?.up || v.ours.parity.grade === null) return out("failed", "kit_did_not_serve");
  // Both came up and were read, and an engine did not start later: the rest was not compared.
  if (v.stopped != null) return out("not_comparable", "check_incomplete");
  if (!e || e.state !== "on" || e.ops === 0 || e.ops_called < e.ops) return out("failed", "ops_unused");
  if (v.stopped === null && (v.stock.under_load == null || v.ours.under_load == null)) return out("not_comparable", "check_incomplete");
  const got = v.ours.parity.grade;
  if (got === "differs" || (d.grade === "exact" && got !== "exact")) return out("failed", "answers_changed");
  // The two runs must start from one driver cache state, as they were measured; a body from a
  // program made before it carries no driver_cache and is judged as before.
  if (v.driver_cache?.state === "differs") return out("not_comparable", "driver_cache_differs");
  // Of the loads we measured: any other is shown and never judged, for this word as for the speeds.
  if (v.loads.some((l) => l.confirmed === false && d.measured[l.in_flight] !== undefined)) return out("not_comparable", "not_confirmed");
  // A whole v2 check read every load we measured: one it leaves out, or left with no gain, was not read.
  if (v.stopped === null && Object.keys(d.measured).some((n) => v.loads.every((l) => l.in_flight !== Number(n) || l.gain === null))) return out("not_comparable", "check_incomplete");
  for (const l of v.loads) {
    const want = d.measured[l.in_flight];
    if (want === undefined) continue; // a load we did not measure is shown, never judged
    if (l.gain === null || (want > 0 && l.gain - 1 < d.share * (want - 1))) return out("below_our_measure", "below_speed", l.in_flight);
  }
  return out("verified", "verified", null, d.share);
}
