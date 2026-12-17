import type { Verdict, VerifyBody } from "./report.ts";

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
}

export type Reason =
  | "other_kit" | "kit_files_changed" | "model_files_differ" | "other_gpu" | "stock_did_not_serve" | "other_engine"
  | "stock_answers_differ" | "stock_kit" | "loader_says_no_fit" | "kit_did_not_serve" | "ops_unused" | "answers_changed"
  | "driver_cache_differs" | "below_speed" | "verified";

export interface Judged {
  verdict: Verdict;
  reason: Reason;
  words: string;
  /** The first load whose gain read under the bar, when the reason is below_speed. */
  load: number | null;
}

export const WORDS: Record<string, string> = {
  verified: "Verified on your GPUs: the answers are as sold, and every load reached at least half of the measured gain in a short check.",
  below_speed: "Below what we measured on the same GPU and engine build. We will reproduce it and fix it.",
  answers_changed: "With the kit the answers were not at the grade it was sold at. We will reproduce it and fix it.",
  ops_unused: "The engine with the kit did not use the kit's ops. We will reproduce it and fix it.",
  kit_did_not_serve: "The engine with the kit did not serve on your GPUs. We will reproduce it and fix it.",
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
};

/** The share of our measured gain a load must reach, in words: "half" at the usual 0.5, else a whole percent. */
export function shareWords(share: number): string {
  return share === 0.5 ? "half" : `${Math.round(share * 100)}%`;
}

/** Verified words name the kit's own bar, so they stay true whatever share a kit carries. */
export function verifiedWords(share: number): string {
  return `Verified on your GPUs: the answers are as sold, and every load reached at least ${shareWords(share)} of the measured gain in a short check.`;
}

const out = (verdict: Verdict, reason: Reason, load: number | null = null, share = 0.5): Judged =>
  ({ verdict, reason, words: reason === "verified" ? verifiedWords(share) : WORDS[reason]!, load });

export function judge(d: Delivered, v: VerifyBody): Judged {
  if (v.kit.sha256 !== d.kit_sha256 || v.kit.kit_manifest_sha256 !== d.kit_manifest_sha256) return out("not_comparable", "other_kit");
  // The program broke before it read anything: there is nothing to judge, and we look at every one.
  if (v.started_utc === null) return out("failed", "stock_did_not_serve");
  if (v.kit_files_differ > 0) return out("failed", "kit_files_changed");
  if (v.weights?.state !== "same") return out("not_comparable", "model_files_differ");
  if (!v.machine || v.machine.gpu_type !== d.gpu_type) return out("not_comparable", "other_gpu");
  if (!v.stock?.up || v.stock.parity.grade === null) return out("failed", "stock_did_not_serve");
  if (v.engine.version !== d.engine_version) return out("not_comparable", "other_engine");
  if (v.stock.parity.grade !== "exact") return out("not_comparable", "stock_answers_differ");
  if (!d.optimized) return out("verified", "stock_kit");
  const e = v.engaged;
  if (e && e.state !== "on" && !e.fit_holds) return out("not_comparable", "loader_says_no_fit");
  if (!v.ours?.up || v.ours.parity.grade === null) return out("failed", "kit_did_not_serve");
  if (!e || e.state !== "on" || e.ops === 0 || e.ops_called < e.ops) return out("failed", "ops_unused");
  const got = v.ours.parity.grade;
  if (got === "differs" || (d.grade === "exact" && got !== "exact")) return out("failed", "answers_changed");
  // The two runs must start from one driver cache state, as they were measured; a body from a
  // program made before it carries no driver_cache and is judged as before.
  if (v.driver_cache?.state === "differs") return out("not_comparable", "driver_cache_differs");
  for (const l of v.loads) {
    const want = d.measured[l.in_flight];
    if (want === undefined) continue; // a load we did not measure is shown, never judged
    if (l.gain === null || (want > 0 && l.gain - 1 < d.share * (want - 1))) return out("below_our_measure", "below_speed", l.in_flight);
  }
  return out("verified", "verified", null, d.share);
}
