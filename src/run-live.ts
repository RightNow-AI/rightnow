import { CliError } from "./core/errors.ts";
import { atLoad, requestLoad } from "./core/load.ts";
import { rows } from "./core/style.ts";
import { usd, utcWords } from "./one-job.ts";
import { agentGainRows, agentLasts, agentNow, agentRows, readAgentWork, versionRows, type AgentGain, type AgentWork, type EndWords } from "./run-agent.ts";

/**
 * A run as its buyer watches it (optimization-run-live.v1, the `live` member of GET /optimizations/{id}/detail): what the
 * run does now, each try kept or dropped, the best result beside stock and the target, and the money as At most, then
 * what was charged and what came back. RightNow builds it at the server from closed words and numbers alone, and this
 * reader keeps only those: a member not named here is dropped, and a word outside its list reads null. The lines say what
 * the console's run page says, in a terminal: never a step code, a kernel's name or anything of how the run works inside.
 */

export const RUN_LIVE_SCHEMA = "optimization-run-live.v1";
export const LIVE_PHASES = ["waiting", "running", "ended"] as const;
/** The run's stages, in the order a run goes through them: RightNow's own closed words. */
export const LIVE_STAGES = ["queued", "preparing", "measuring_stock", "kernel_work", "serving_setup", "confirming", "packaging", "done"] as const;
/** What the run does now, as RightNow names it. A word the run page has no phrase for reads as its stage's phrase. */
export const LIVE_NOW = ["in_line", "waiting_for_gpu", "starting", "fetching_model", "preparing", "measuring_stock", "profiling", "writing_kernel", "compiling",
  "measuring_try", "checking_answers", "repeating_result", "checking_result", "packing_result"] as const;
export const LIVE_RESULTS = ["gain_confirmed", "no_gain", "ended_ours", "stopped", "cancelled", "could_not_run"] as const;
/** Why a try was dropped, as a buyer reads it. Any other reason is no reason: the try reads dropped. */
export const LIVE_TRY_WHY = ["not_faster", "answers_changed", "refused"] as const;
export const LIVE_RETURN_REASONS = ["our_fault", "engine_refused", "unused", "nothing_tested", "not_confirmed"] as const;
export const LIVE_KIT = ["for_sale", "clearing", "ready", "locked", "not_for_sale"] as const;
/** Only the order or its own live view can explain a no-gain end. */
export const LIVE_NO_GAIN_WHY = ["kernel_work_cut", "nothing_judged", "answers_changed", "identity_unprovable", "budget_reached"] as const;
export const FAILED_END_REASONS = ["gpu_unavailable", "hf_access_lost"] as const;
const OUTPUTS = ["identical", "near_identical"] as const;
const TARGET_VERDICTS = ["met", "missed", "unknown"] as const;

type LiveStage = (typeof LIVE_STAGES)[number];
type LiveNow = (typeof LIVE_NOW)[number];
type LiveResult = (typeof LIVE_RESULTS)[number];

export interface RunLiveTry {
  n: number;
  kept: boolean;
  why: (typeof LIVE_TRY_WHY)[number] | null;
  /** Of a kept try: how much faster than stock the model was with it and every kept try before it, in percent. */
  gain_pct: number | null;
}

/**
 * Stock at the judged load and beside it the best kept so far, confirmed once the final measurement repeated it: the live
 * view's `best`, and the run read's `result.best` (the same members, its rates on the gain's own basis).
 */
export interface LiveBest {
  stock_ms_per_token: number;
  best_ms_per_token: number | null;
  gain_pct: number | null;
  at_load: number;
  outputs: (typeof OUTPUTS)[number] | null;
  confirmed: boolean;
}

export interface RunLive {
  phase: (typeof LIVE_PHASES)[number];
  stage: LiveStage | null;
  now: LiveNow | null;
  /** The run started again because of a fault on RightNow's side, at its cost: the tries are this start's. */
  started_again: boolean;
  started_at: string | null;
  ended_at: string | null;
  /** The latest the run ends, while it runs. */
  ends_by: string | null;
  updated_at: string | null;
  /** The person's target as the ask named it, in whole tenths of a millisecond. */
  target: { metric: "ms_per_token"; value_tenths_ms: number; at_load: number } | null;
  target_verdict: (typeof TARGET_VERDICTS)[number] | null;
  tries: RunLiveTry[];
  /**
   * Stock at the judged load, and beside it the best kept so far: confirmed once the final measurement repeated it. Its
   * two rates are not said as a pair unless the run read's result.best names them on the gain's basis (runLiveLines).
   */
  best: LiveBest | null;
  /** At most (what is held), then what was charged and what came back, said together once the hold is settled. */
  money: {
    at_most_cents: number;
    held_cents: number;
    charged_cents: number | null;
    returned_cents: number | null;
    return_reason: (typeof LIVE_RETURN_REASONS)[number] | null;
  } | null;
  /** keeps_most: a stop now would keep most of the amount. RightNow says it to the payer alone. */
  stop: { can: boolean; requested_at: string | null; keeps_most?: true };
  /** How the run ended, once its money is final. */
  result: LiveResult | null;
  no_gain_why: (typeof LIVE_NO_GAIN_WHY)[number] | null;
  /** Our own side ended it, and that is on record. Absent wherever nobody knows. */
  end_why?: "our_fault";
  /** RightNow named no special cause, and the tries say it: each was judged and none was kept. */
  no_faster_version?: true;
  kit: (typeof LIVE_KIT)[number] | null;
  /** Reserved for the run's second button: read when RightNow sends it, and nothing is printed for it. */
  add_budget?: { can: boolean };
  /** Present only on a run in which RightNow's agent writes the new versions: where that work stands (run-agent.ts). */
  agent_work?: AgentWork;
}

const MS_MAX = 1e6;
const LOAD_MAX = 4096;
const CENTS_MAX = 1e10;
const TRIES_MAX = 200;
/** The most tries a person reads one per line: the last ones, with a count of the earlier ones above them. */
const TRIES_SHOWN = 20;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null);
const timeOf = (v: unknown): string | null => (typeof v === "string" && TIME.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const intIn = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);
const numIn = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
const gainOf = (v: unknown): number | null => numIn(v, -100, 100_000);

function readTarget(v: unknown): RunLive["target"] {
  const t = obj(v);
  const tenths = intIn(t?.value_tenths_ms, 1, MS_MAX * 10);
  const load = intIn(t?.at_load, 1, LOAD_MAX);
  return t?.metric === "ms_per_token" && tenths !== null && load !== null ? { metric: "ms_per_token", value_tenths_ms: tenths, at_load: load } : null;
}

function readTries(v: unknown): RunLiveTry[] {
  return (Array.isArray(v) ? v : []).slice(0, TRIES_MAX).flatMap((row) => {
    const r = obj(row);
    const n = intIn(r?.n, 1, 1e6);
    if (r === null || n === null || typeof r.kept !== "boolean") return [];
    return [{ n, kept: r.kept, why: r.kept ? null : oneOf(r.why, LIVE_TRY_WHY), gain_pct: r.kept ? gainOf(r.gain_pct) : null }];
  });
}

/** A best (the live view's, or the run read's result.best), or null when it names no stock and load. */
export function readBest(v: unknown): LiveBest | null {
  const b = obj(v);
  const stock = numIn(b?.stock_ms_per_token, 0, MS_MAX);
  const load = intIn(b?.at_load, 1, LOAD_MAX);
  if (b === null || stock === null || stock <= 0 || load === null) return null;
  return { stock_ms_per_token: stock, best_ms_per_token: numIn(b.best_ms_per_token, 0, MS_MAX), gain_pct: gainOf(b.gain_pct), at_load: load,
    outputs: oneOf(b.outputs, OUTPUTS), confirmed: b.confirmed === true };
}

/**
 * The money: At most and what is held, then what was charged and what came back. Those two are read only together and
 * only when they make what was held: figures that do not add up are never shown as settled.
 */
function readMoney(v: unknown): RunLive["money"] {
  const m = obj(v);
  const atMost = intIn(m?.at_most_cents, 0, CENTS_MAX);
  const held = intIn(m?.held_cents, 0, CENTS_MAX);
  if (m === null || atMost === null || held === null) return null;
  const charged = intIn(m.charged_cents, 0, CENTS_MAX);
  const returned = intIn(m.returned_cents, 0, CENTS_MAX);
  const settled = charged !== null && returned !== null && charged + returned === held;
  return { at_most_cents: atMost, held_cents: held, charged_cents: settled ? charged : null, returned_cents: settled ? returned : null,
    return_reason: settled ? oneOf(m.return_reason, LIVE_RETURN_REASONS) : null };
}

/** The run's live view, member by member, or null when it is not optimization-run-live.v1 or names no phase this CLI reads. */
export function readRunLive(v: unknown, runId?: string): RunLive | null {
  const o = obj(v);
  if (o === null || o.schema !== RUN_LIVE_SCHEMA) return null;
  // Older views omit the nested ID. A supplied ID must identify the same run.
  if (runId !== undefined && o.id !== undefined && o.id !== runId) {
    throw new CliError("run_identity_mismatch", "The live view did not match this run.", "failed",
      "Check the original run in the console before continuing.");
  }
  const phase = oneOf(o.phase, LIVE_PHASES);
  if (phase === null) return null;
  const stop = obj(o.stop);
  const budget = obj(o.add_budget);
  const result = phase === "ended" ? oneOf(o.result, LIVE_RESULTS) : null;
  const noGain = result === "no_gain" ? oneOf(o.no_gain_why, LIVE_NO_GAIN_WHY) : null;
  const money = readMoney(o.money);
  // A return label cannot establish the result or the amount. Keep the
  // supplied totals even when their explanation disagrees with the run.
  if (money?.return_reason === "not_confirmed" && (noGain !== "kernel_work_cut" ||
      money.held_cents === 0 || money.charged_cents !== 0 || money.returned_cents !== money.held_cents)) money.return_reason = null;
  if (money?.return_reason === "our_fault" && noGain === "kernel_work_cut") money.return_reason = null;
  const queued = phase === "waiting" && o.started_again === true;
  const stopped = result === "stopped";
  const target = readTarget(o.target);
  const verdict = oneOf(o.target_verdict, TARGET_VERDICTS);
  const best = queued || result === "cancelled" ? null : readBest(o.best);
  // The stock and the candidate share one measured load. A kept try alone
  // cannot supply that load. A stopped attempt never confirms a comparison.
  const stockOnly = (phase === "ended" && !stopped && result !== "gain_confirmed") ||
    (stopped && best?.best_ms_per_token != null &&
    (best.best_ms_per_token <= 0 || best.best_ms_per_token >= best.stock_ms_per_token));
  const tries = queued || result === "cancelled" ? [] : readTries(o.tries);
  const work = readAgentWork(o.agent_work);
  return {
    phase,
    stage: oneOf(o.stage, LIVE_STAGES),
    now: oneOf(o.now, LIVE_NOW),
    started_again: o.started_again === true,
    started_at: timeOf(o.started_at),
    ended_at: timeOf(o.ended_at),
    ends_by: timeOf(o.ends_by),
    updated_at: timeOf(o.updated_at),
    target,
    target_verdict: queued || stopped || stockOnly || !best || (!target && verdict !== "unknown") ? null : verdict,
    tries: !best || stopped || stockOnly ? tries.map(t => ({ ...t, gain_pct: null })) : tries,
    best: best === null ? null : stockOnly
      ? { ...best, best_ms_per_token: null, gain_pct: null, confirmed: false, outputs: null }
      : stopped ? { ...best, gain_pct: null, confirmed: false, outputs: null }
      : o.started_again === true && phase === "running"
        ? { ...best, confirmed: false, outputs: null } : best,
    money,
    stop: { can: stop?.can === true, requested_at: timeOf(stop?.requested_at), ...(stop?.can === true && stop.keeps_most === true ? { keeps_most: true as const } : {}) },
    result,
    no_gain_why: noGain,
    ...(noGain === "kernel_work_cut" && o.end_why === "our_fault" ? { end_why: "our_fault" as const } : {}),
    // Only RightNow's own null says it, never an absent field or a word this CLI does not know.
    ...(result === "no_gain" && o.no_gain_why === null && tries.length > 0 && tries.every(t => !t.kept) ? { no_faster_version: true as const } : {}),
    kit: oneOf(o.kit, LIVE_KIT),
    ...(budget !== null && typeof budget.can === "boolean" ? { add_budget: { can: budget.can } } : {}),
    ...(work ? { agent_work: work } : {}),
  };
}

// ---- the lines: the console's run page in a terminal.

/** What the run does now, as the run page says it. A word with no phrase here reads as its stage's phrase. */
const NOW_WORDS: Readonly<Record<LiveNow, string>> = {
  // Paid, and no machine has taken it yet.
  in_line: "Queued. It starts in turn.",
  waiting_for_gpu: "Waiting for a GPU",
  starting: "Starting",
  fetching_model: "Fetching the model",
  preparing: "Preparing",
  measuring_stock: "Measuring stock",
  profiling: "Profiling",
  writing_kernel: "Preparing an optimization",
  compiling: "Compiling the optimization",
  measuring_try: "Measuring a try",
  checking_answers: "Checking the answers",
  repeating_result: "Repeating the result",
  // The last check, with a kit and without one: it never says that a kit is made.
  checking_result: "Checking the result on the GPU",
  // Every run ends so, with a gain or without: it never promises a kit.
  packing_result: "Writing up the result",
};

/** Each stage's phrase, said while nothing names what the run does now, and on each line of a run's log. */
const STAGE_WORDS: Readonly<Record<LiveStage, string>> = {
  queued: "Waiting for a GPU",
  preparing: "Preparing",
  measuring_stock: "Measuring stock",
  kernel_work: "Optimizing",
  serving_setup: "Optimizing",
  confirming: "Repeating the result",
  packaging: "Finishing",
  done: "Finishing",
};

/** A stage's phrase, or null for a word that is not one of the run's stages. */
export function stagePhrase(stage: string): string | null {
  return Object.hasOwn(STAGE_WORDS, stage) ? STAGE_WORDS[stage as LiveStage] : null;
}

/** The short result shown beside the run details. */
const RESULT_HEAD: Readonly<Record<LiveResult, string>> = {
  gain_confirmed: "Gain confirmed",
  // This also covers a run where no optimization was tested.
  no_gain: "No gain confirmed",
  ended_ours: "Ended",
  stopped: "Stopped",
  cancelled: "Cancelled",
  could_not_run: "Could not run",
};

/**
 * The one name of an end, said alike on the page, in the mail and here: the order's own word `end_name`, worked out by
 * RightNow. A word this CLI does not list says only that the run is over, and nothing about whose side it was.
 */
export const END_NAMES = {
  gain: "Gain confirmed", settings: "Gain from settings", no_gain: "No gain confirmed", nothing_tested: "Nothing tested", stopped: "Stopped", cancelled: "Cancelled",
  ours: "Stopped on our side", before_end: "Stopped before the end", could_not_run: "Could not run", no_kit: "No kit this time",
} as const;
export type EndName = keyof typeof END_NAMES;
/** undefined when the order says none: an older RightNow, or a run that goes on. */
export const readEndName = (v: unknown): EndName | undefined =>
  v === undefined || v === null ? undefined : typeof v === "string" && Object.hasOwn(END_NAMES, v) ? (v as EndName) : "before_end";

/** The sentence an end says beside its words (a run with no gain says why: noGainWords). */
const RESULT_SAY: Readonly<Record<Exclude<LiveResult, "gain_confirmed" | "no_gain">, string>> = {
  ended_ours: "This run stopped on our side.",
  stopped: "This run was stopped.",
  cancelled: "Cancelled before it started.",
  could_not_run: "We could not run this model.",
};

const RETURN_WORDS: Readonly<Record<(typeof LIVE_RETURN_REASONS)[number], string>> = {
  our_fault: "our fault",
  engine_refused: "we could not run it",
  unused: "unused",
  not_confirmed: "gain not confirmed",
  nothing_tested: "no optimization was tested",
};
/** The outputs row of a run's result once RightNow says its tested outputs were identical (result.identical_on_tested). */
export const OUTPUTS_IDENTICAL = "identical outputs on the tested requests";
/** The outputs row of a run's result graded tiny. */
export const OUTPUTS_TINY = "a tiny difference on the tested requests";
/** What identical covers, said under an outputs row that says identical and under no other row. */
export const IDENTICAL_MEANS = "Identical means each tested answer had the same tokens as stock and ended at the same point.";

/** Only the confirmed comparison can scope an answer claim. A requested
 * target or the latest progress reading is not that measurement. */
export function withIdenticalMeans(lines: readonly string[], rated: LiveBest | null): string[] {
  return lines.flatMap((line) => {
    if (!/^  outputs +/.test(line)) return [line];
    if (line.endsWith(`   ${OUTPUTS_IDENTICAL}`)) {
      return rated?.confirmed && rated.outputs === "identical"
        ? [`${line}, ${requestLoad(rated.at_load)}`, `  ${IDENTICAL_MEANS}`] : [];
    }
    if (!line.endsWith(`   ${OUTPUTS_TINY}`)) return [line];
    const load = rated?.confirmed && rated.outputs === "near_identical" ? requestLoad(rated.at_load) : "load unconfirmed";
    return [`${line}, ${load}`];
  });
}

/** No gain alone establishes neither what was tested nor why the run ended. */
export function noGainWords(why: string | null, tested = false, ours = false): string {
  if (why === "kernel_work_cut" && ours) return "This run stopped on our side before it could confirm a gain.";
  if (why === "budget_reached") return "This run reached your At most before it could confirm a gain.";
  if (why === "kernel_work_cut") return "This run ended without a confirmed gain.";
  if (why === "answers_changed") return "The optimized version did not keep its outputs identical to stock.";
  if (why === "identity_unprovable") return "Your model's stock outputs changed between repeated checks, so identical outputs could not be verified.";
  if (why === "nothing_judged") return "Our engine could not test any change to your model in this run.";
  if (why === null && tested) return "No faster version passed the checks.";
  // None was sent, or one that this version does not know.
  return "The reason could not be read here. The run page may say more.";
}

/** What the run does now, as one phrase, while it waits or runs; null once it ended. */
export function liveNow(live: RunLive): string | null {
  if (live.phase === "ended") return null;
  if (live.stop.requested_at !== null) return "Stopping";
  if (live.agent_work && live.phase === "running") return agentNow(live.agent_work);
  // Setup can still be underway once the run has left the queue.
  if (live.phase === "running" && (live.now === "waiting_for_gpu" || (live.now === null && live.stage === "queued"))) return "Getting a GPU ready";
  const now = live.now !== null ? NOW_WORDS[live.now] : undefined;
  return now ?? (live.stage !== null ? STAGE_WORDS[live.stage] : live.phase === "waiting" ? STAGE_WORDS.queued : "Running");
}

/** A run that ended before a result by a person's act or a cancel: "cancelled" or "stopped", else null. */
export function liveEnd(live: RunLive | null): "cancelled" | "stopped" | null {
  return live?.result === "cancelled" || live?.result === "stopped" ? live.result : null;
}

/** Read the order's explicit end consistently in status, lists and kit updates.
 * A cancelled attempt alone cannot establish that the buyer cancelled the run. */
export function orderEnd(b: Record<string, unknown>): { buyer_stopped?: true; run_cancelled?: true; kit_not_taken?: true } {
  return {
    ...(obj(b.stop_settle)?.reason === "stopped" || b.end === "stopped" ? { buyer_stopped: true as const } : {}),
    ...(b.run_cancelled === true || b.end === "run_cancelled" ? { run_cancelled: true as const } : {}),
    ...(b.end === "kit_not_taken" ? { kit_not_taken: true as const } : {}),
  };
}

const msWords = (ms: number): string => ms.toFixed(2);
/** A gain as a person reads it beside stock: faster, or slower when the figure is below zero. */
const gainWords = (pct: number): string => (pct >= 0 ? `${pct.toFixed(2)}% faster than stock` : `${(-pct).toFixed(2)}% slower than stock`);
/** A difference in ms with at most two decimals and no trailing zero: 0.5, not 0.50. */
const diffWords = (ms: number): string => String(Math.round(ms * 100) / 100);

/** An unconfirmed try does not establish that the comparison was repeated. */
function tryWord(t: RunLiveTry, live: RunLive, review: boolean): string {
  // A result under review says no gain: a kept try reads kept, with no figure.
  if (t.kept && review) return "kept";
  if (t.kept && live.result === "stopped") return "kept, not confirmed";
  if (t.kept && live.result === "no_gain") return live.no_gain_why === "answers_changed" || live.no_gain_why === "identity_unprovable" ? "not kept" : "not confirmed";
  if (t.kept) return t.gain_pct !== null ? `kept, ${gainWords(t.gain_pct)}` : "kept";
  if (t.why === "refused") return "not proven";
  return t.why === "not_faster" ? "not faster" : t.why === "answers_changed" ? "answers changed" : "dropped";
}

/** The tries, as the run page counts them: "3 tries, 1 kept", "shown" when the read holds only part of them. */
function triesWords(live: RunLive, review: boolean): string {
  const n = live.tries.length;
  const partial = n >= TRIES_MAX || live.tries.some((t, i) => t.n !== i + 1);
  const kept = live.tries.filter((t) => tryWord(t, live, review).startsWith("kept")).length;
  return `${n} ${n === 1 ? "try" : "tries"}${partial ? " shown" : ""}, ${kept} kept`;
}

/**
 * The target and how the best stands against it, as RightNow judged it: met, how many ms from it, or missed. How far
 * from it is said only from `rated`, a best whose rates are on the gain's own basis (result.best): never worked out from
 * rates RightNow did not put on that basis, and only when that best was measured at the target's own load: a best at 32
 * set beside a target at 8 is two different measures, so the verdict stands as RightNow gave it, with no distance. A
 * result under review says the target alone.
 */
function targetRow(live: RunLive, rated: LiveBest | null, review: boolean): string | null {
  const t = live.target;
  if (t === null) return null;
  const ms = t.value_tenths_ms / 10;
  const said = `${ms} ms a token ${atLoad(t.at_load)}`;
  if (review) return said;
  const best = rated !== null && rated.at_load === t.at_load ? (rated.best_ms_per_token ?? null) : null;
  // A summary and its later detail can report different measurements. Never
  // use one snapshot to explain the distance or verdict of the other.
  const current = live.best?.best_ms_per_token;
  if (live.result === "gain_confirmed" && live.best?.confirmed && live.best.at_load === t.at_load &&
      current != null && rated && (best === null || best !== current) &&
      (live.target_verdict === "met" || live.target_verdict === "missed")) {
    return `${said}, ${live.target_verdict} in the live reading (${msWords(current)} ms)`;
  }
  if (live.target_verdict === "met") return `${said}, met`;
  if (live.target_verdict === "missed") {
    // Use the displayed rate for the gap. A rounded tie keeps the supplied verdict.
    const shown = best === null ? null : Number(msWords(best));
    return shown !== null && shown > ms ? `${said}, ${diffWords(shown - ms)} ms from target` : `${said}, missed`;
  }
  return said;
}

/**
 * Stock and the best at the judged load, as rows. A pair of rates comes only from a best whose rates RightNow puts on the
 * gain's own basis (`rated`: the run read's result.best). Any other best says its gain as RightNow gives it, beside its
 * load, with no rate, or stock alone while nothing beats it: a rate pair from another basis can disagree with the gain.
 */
export function bestRows(b: LiveBest | null, rated: boolean, ended: boolean): [string, string | null][] {
  if (b === null) return [];
  const at = ` ms a token ${atLoad(b.at_load)}`;
  const stock: [string, string] = ["stock", `${msWords(b.stock_ms_per_token)}${at}`];
  const key = b.confirmed ? "yours" : "yours so far";
  const unconfirmed = ended && !b.confirmed ? ", not confirmed" : "";
  const gain = b.gain_pct !== null ? gainWords(b.gain_pct) : null;
  const gainAt = gain !== null ? `${gain} ${atLoad(b.at_load)}${unconfirmed}` : null;
  if (rated) return [stock, [key, b.best_ms_per_token !== null ? `${msWords(b.best_ms_per_token)}${at}${gain !== null ? `, ${gain}` : ""}${unconfirmed}` : gainAt]];
  if (gainAt !== null) return [[key, gainAt]];
  return b.best_ms_per_token === null ? [stock] : [];
}

/** What the run read adds to its live view's lines. */
export interface LiveSay {
  /** An agreed order failure has a more precise explanation than this feed. */
  specificFailure?: boolean;
  /** A followed log reads this view once, then streams only the events. */
  snapshot?: boolean;
  /** The matching order explicitly says it is settling, even when financial details are hidden. */
  settling?: boolean;
  /** Two views disagree on this order's amounts. Neither can establish a return. */
  costConflict?: boolean;
  /** An agreeing order view already has the Held line. */
  heldOnOrder?: boolean;
  /** The run read's result.best: its two rates on the gain's own basis, the one source of a pair of rates. */
  best?: LiveBest | null;
  /** The outputs row, as the run read's result says it (remote.ts outputsWords): this view's own outputs word is never said. */
  outputs?: string | null;
  /** The run's result is under review: no gain, no outputs and no end of its own is said. */
  review?: boolean;
  /** How a run of our agent ended, by its order: a list of runs carries no live view, so the word is the order's alone. */
  agentEnd?: EndWords | null;
  /** The order's own name of its end, where it says one. */
  endName?: EndName;
  agentGain?: AgentGain | null;
}

/**
 * The run as a person reads it in a terminal: aligned rows (what it does now or how it ended, when the view was written
 * while the run goes on, the time it ends by, stock and the best so far at the judged load, the outputs the run read
 * names, the target, then the money), the sentences the run page says, and the tries, one a line, the last TRIES_SHOWN
 * of them.
 */
export function runLiveLines(live: RunLive, said: LiveSay = {}): string[] {
  const ended = live.phase === "ended";
  const rated = said.best ?? null;
  // A completed feed can reach this display without the paired run read.
  // Keep the request and settlement, never a rate or target verdict without its grade.
  // A version that our judge kept has its gain on the order, and never a pair of rates.
  const ungraded = ended && live.result === "gain_confirmed" && !said.agentGain && (!live.best?.confirmed || !live.best.outputs ||
    (rated !== null && (!rated.confirmed || rated.outputs !== live.best.outputs)));
  const review = said.review === true || ungraded;
  const m = live.money;
  const settled = m !== null && m.charged_cents !== null && m.returned_cents !== null;
  const fullReturn = !said.costConflict && ended && settled && m.held_cents > 0 &&
    m.charged_cents === 0 && m.returned_cents === m.held_cents;
  const refused = !review && fullReturn && live.result === "could_not_run" && m.return_reason === "engine_refused";
  // A hold can hide the result after settlement. A restricted view can
  // also omit money altogether. Neither establishes a pending charge.
  const pending = ended && live.result === null && m !== null && !settled;
  const settling = pending || (said.settling === true && m === null);
  // Only the stopped attempt's own provisional time survives, never a percentage.
  const time = live.result === "stopped" && !rated && live.best?.best_ms_per_token != null && live.best.gain_pct === null
    ? msWords(live.best.best_ms_per_token) + " ms a token " + atLoad(live.best.at_load) + ", not confirmed" : null;
  const untested = !review && ended && live.result === "no_gain" && live.no_gain_why === "nothing_judged";
  // A gain is named by the graded result alone, never by this word beside another result.
  const name = said.endName !== undefined && (said.endName !== "gain" || live.result === "gain_confirmed") ? END_NAMES[said.endName] : null;
  const pairs: [string, string | null][] = [
    said.review ? ["result", null] : ungraded ? ["result", "This run finished. The result is unconfirmed here."]
      : ended ? ["result", live.result !== null ? name ?? said.agentEnd?.head ?? (untested ? END_NAMES.nothing_tested : RESULT_HEAD[live.result])
      : settling ? "Settling" : "Not reported"] : [said.snapshot ? "snapshot" : "now", liveNow(live)],
    // When RightNow wrote this view, while the run goes on: a view read once (logs reads it before the log, and a follow
    // does not read it again) never passes for what the run does later.
    ["as of", !ended && !review && live.updated_at !== null ? utcWords(live.updated_at) : null],
    ["ends by", !ended && !review && live.ends_by !== null ? utcWords(live.ends_by) : null],
    ...(!ended && !review && live.agent_work ? agentRows(live.agent_work, live.target?.at_load ?? null) : []),
    // The list stays after the end: it says what each version came to.
    ...(!review && live.agent_work ? versionRows(live.agent_work) : []),
    ...(ended && !review && said.agentGain ? agentGainRows(said.agentGain) : []),
    ...(review ? [] : bestRows(rated ?? live.best, rated !== null, ended)),
    ["yours so far", review ? null : time],
    ["outputs", review ? null : said.outputs ?? null],
    ["target", targetRow(live, rated, review)],
    ["at most", m !== null && !settled ? usd(m.at_most_cents) : null],
    [said.costConflict ? "live held" : "was held", m && (said.costConflict ||
      (ended && settled && !said.heldOnOrder && live.result !== null && live.result !== "gain_confirmed")) ? usd(m.held_cents) : null],
    [said.costConflict ? "live charged" : "charged", settled ? usd(m.charged_cents!) : null],
    [said.costConflict ? "live returned" : "returned", settled ? `${usd(m.returned_cents!)}${m.return_reason !== null ? ` (${RETURN_WORDS[m.return_reason]})` : ""}` : null],
  ];
  // The words of three endings are ruled for the page, the mail and the CLI alike (kernel-words.v2, result.end).
  const cut = !review && ended && live.result === "no_gain" && live.no_gain_why === "kernel_work_cut";
  const spent = !review && ended && live.result === "no_gain" && live.no_gain_why === "budget_reached";
  const say: string[] = [
    ...(!ended && live.started_again ? [live.phase === "waiting" || live.started_at === null
      ? "The last attempt stopped on our side. The lost time is not charged."
      : "Started again on our side. The lost time is not charged."] : []),
    ...(!ended && live.phase === "running" && live.agent_work && live.stop.requested_at === null ? [agentLasts(live.agent_work)].filter(x => x !== null) : []),
    ...(!ended && live.stop.can && live.stop.keeps_most ? ["If you stop after its GPU work starts, most of the amount is charged."] : []),
    ...(pending ? ["The run has ended. The final amounts are still pending."] : []),
    ...(said.specificFailure ? [] : refused ? ["Our engine could not run this model, so nothing was charged. Everything you paid for this run is back on your balance."]
      : review ? [] : said.agentEnd && (live.result === "no_gain" || live.result === "ended_ours") ? [said.agentEnd.line] : live.result === "no_gain" ? [noGainWords(live.no_gain_why, live.no_faster_version, live.end_why === "our_fault")] : live.result !== null && live.result !== "gain_confirmed" ? (said.endName === "before_end" ? [] : [RESULT_SAY[live.result]]) : []),
    ...(fullReturn && (!refused || said.specificFailure) ? [untested || cut ? "Nothing was charged. Everything you paid for this run is back on your balance." : "The whole amount is back on your balance."] : []),
    // Our agent's own ends: a charge is said where the amounts show one, and never hinted at where there is none.
    ...(!review && ended && said.agentEnd && settled && !said.costConflict && m.charged_cents! > 0 ? ["Charged for the work done, with or without a gain."] : []),
    ...(spent && settled && !said.costConflict && m.charged_cents! > 0
      ? [m.returned_cents! > 0 ? "It was charged for the work done, and the unused amount went back to your balance." : "It was charged for the work done."] : []),
    // Said only beside a stock figure the read holds: a run can end before stock was measured.
    ...((untested || cut || spent) && (rated ?? live.best)?.stock_ms_per_token ? ["The stock measurement is yours to keep."] : []),
    ...(untested ? ["To go further, start a run with another model or other GPUs."] : cut ? ["You can start the same run again."] : []),
  ];
  const shown = live.tries.slice(-TRIES_SHOWN);
  const earlier = live.tries.length - shown.length;
  const tries = live.tries.length === 0 ? [] : [
    `  ${triesWords(live, review)}`,
    ...(earlier > 0 ? [`    Earlier ${earlier === 1 ? "try" : "tries"} (${earlier})`] : []),
    ...rows(shown.map((t) => [`try ${t.n}`, tryWord(t, live, review)] as const), "    "),
  ];
  return withIdenticalMeans([...rows(pairs), ...say.map((s) => `  ${s}`), ...tries], rated);
}
