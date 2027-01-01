import { CliError } from "./core/errors.ts";
import type { KitWaits } from "./one-face.ts";
import { atLoad, requestLoad } from "./core/load.ts";
import { NO_KIT_LINES } from "./core/money.ts";
import { timesFast, timesOnTop } from "./core/times.ts";
import { chargedFor, onBalance, readWithheld, usableUntil, type Withheld } from "./money-back.ts";
import { rows } from "./core/style.ts";
import { usd, utcWords } from "./one-job.ts";
import { settingsSay } from "./better-settings.ts";
import { asideSays, examSays } from "./original-settings.ts";
import { reachedRows, type Reached } from "./focus.ts";
import { kitInputsSaid, type KitInput } from "./kit-inputs.ts";
import { triesSaid } from "./run-tries.ts";
import { assessment, agentGainRows, agentLasts, agentNow, agentRows, endOnPage, nothingTried, readAgentWork, SAME, UNTRIED, versionRows, withoutExam, withoutOriginal, type AgentGain, type AgentWork, type EndWords } from "./run-agent.ts";
import { readUsual, type UsualMinutes } from "./run-usual.ts";
import { lineSays, readLine, type RunLine } from "./run-line.ts";
import { answersHeldRows, type AnswersHeld } from "./answers.ts";
import { readTried, triedLines, type RunTried } from "./run-tried.ts";
import { readOurEnd, type OurEnd } from "./run-look.ts";
import { beyondNow, checksUsed, timeWords, triedRows, whyPairs, whyRows, whySay, type AgentWhy } from "./run-why.ts";
import { realClock, shortTime } from "./core/clock.ts";
import { fitHint } from "./core/output.ts";
import { quietLines, quietOf, quietSays, readLastSign, readSign, thinksSays, workingSays, type RunSaid, type RunSign } from "./run-said.ts";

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
    usable_until?: string;
  } & Withheld | null;
  /**
   * keeps_most: a stop now would keep most of the amount. charge_about_cents: about what a stop now would charge.
   * RightNow says both to the payer alone, while Stop can be pressed. The figure grows as the run works, so it stands
   * only in the read that is shown now: a wait drops it (remote.ts waitForRun).
   */
  stop: { can: boolean; requested_at: string | null; keeps_most?: true; charge_about_cents?: number; /** RightNow's own word that a stop now charges nothing. Absent is no news: something is charged, or nobody knows. */ charges?: "nothing_yet"; /** What becomes of the payment if our own side fails, said to the payer alone. */ if_ours_fails?: OursFails };
  /** How the run ended, once its money is final. */
  result: LiveResult | null;
  no_gain_why: (typeof LIVE_NO_GAIN_WHY)[number] | null;
  /** Our own side ended it, and that is on record. Absent wherever nobody knows. Beside a cancel: we ended it before it began (run-look.ts). */
  end_why?: "our_fault" | OurEnd;
  /** RightNow named no special cause, and the tries say it: each was judged and none was kept. */
  no_faster_version?: true;
  kit: (typeof LIVE_KIT)[number] | null;
  /** Reserved for the run's second button: read when RightNow sends it, and nothing is printed for it. */
  add_budget?: { can: boolean };
  /** Present only on a run in which RightNow's agent writes the new versions: where that work stands (run-agent.ts). */
  agent_work?: AgentWork;
  /** How long a step usually takes, in minutes: the middle of RightNow's own finished runs. Only steps it has a figure for. */
  usual_minutes?: UsualMinutes;
  /** Only while it waits for RightNow's own machines: its place in the line and how long the last runs took to begin. */
  wait?: RunLine;
  /** Only beside a result: what was tried, the best first. */
  tried?: RunTried;
  /** Only while it runs: the last sign of life of what works on it, and whether RightNow has not heard from it for too long (run-said.ts). */
  sign?: RunSign;
  last_sign_at?: string;
}

/** What becomes of the payment if our own side fails, in the run page's sentences. */
const IF_OURS_FAILS = { back: "If our side fails, your payment comes back to your balance.", back_by_itself: "If our side fails, your payment comes back to your balance by itself." } as const;
export type OursFails = keyof typeof IF_OURS_FAILS;

const MS_MAX = 1e6;
const LOAD_MAX = 4096;
const CENTS_MAX = 1e10;
const TRIES_MAX = 200;
/** The most tries a person reads one per line: the last ones, with a count of the earlier ones above them. */
const TRIES_SHOWN = 20;
/** Of a run whose attempt broke on our side: what it costs the buyer, and that nobody has to do anything. */
export const ATTEMPT_LOST = "The last attempt stopped on our side. The lost time is not charged.";
export const IN_LINE_AGAIN = "The run is in line again and starts by itself.";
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
function readMoney(v: unknown, ended: boolean): RunLive["money"] {
  const m = obj(v);
  const atMost = intIn(m?.at_most_cents, 0, CENTS_MAX);
  const held = intIn(m?.held_cents, 0, CENTS_MAX);
  if (m === null || atMost === null || held === null) return null;
  const charged = intIn(m.charged_cents, 0, CENTS_MAX);
  const returned = intIn(m.returned_cents, 0, CENTS_MAX);
  const settled = charged !== null && returned !== null && charged + returned === held;
  const day = m.usable_until;
  const took = readWithheld(m.balance_withheld_cents, settled ? returned : null), rest = took.balance_withheld_cents;
  const dated = ended && settled && returned > 0 && rest !== null && rest !== returned && typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
  return { ...(dated && { usable_until: day }), at_most_cents: atMost, held_cents: held, charged_cents: settled ? charged : null, returned_cents: settled ? returned : null,
    ...took, return_reason: settled ? oneOf(m.return_reason, LIVE_RETURN_REASONS) : null };
}

/**
 * What a Stop would charge now, or null: only while Stop can be pressed and was not, and only a whole figure that the
 * run's own amounts can carry. Any other form reads as absent, never as nothing to pay.
 */
function stopCharge(stop: Record<string, unknown> | null, phase: RunLive["phase"], money: RunLive["money"]): number | null {
  if (stop?.can !== true || stop.requested_at != null || phase === "ended") return null;
  return intIn(stop.charge_about_cents, 0, money ? Math.max(money.at_most_cents, money.held_cents) : CENTS_MAX);
}

const NOTHING_YET = "Nothing is charged yet.";
/** That figure in a sentence, or null where RightNow named none. That nothing is charged is said by RightNow's own word alone, never out of a figure that is missing. */
export function stopSays(live: RunLive | null | undefined): string | null {
  const cents = live?.stop.charge_about_cents;
  // Beside a figure above 0 that word is not so, and the figure stands.
  if (live?.stop.charges === "nothing_yet" && !((cents ?? 0) > 0) && !((live.money?.charged_cents ?? 0) > 0)) return NOTHING_YET;
  return cents === undefined ? null : cents === 0 ? "A Stop now would charge about nothing so far." : `A Stop now would charge about ${usd(cents)}.`;
}

/** What a later Stop keeps, while RightNow says so. It stands beside the figure of this minute too. */
const MOST_KEPT = "Once a Stop charges anything, it charges most of the amount.";
const mostKept = (live: RunLive | null | undefined): string[] => (live && live.phase !== "ended" && live.stop.can && live.stop.keeps_most ? [MOST_KEPT] : []);
const oursFails = (live: RunLive | null | undefined): string[] => (live && live.phase !== "ended" && live.stop.can && live.stop.if_ours_fails ? [IF_OURS_FAILS[live.stop.if_ours_fails]] : []);
/** Our own side is silent and nothing was charged: a person who stops now pays nothing, and that is all there is to say. */
const OURS_SILENT = "Our side stopped answering. If the run ends now, you pay nothing.";
/** Whether the run's page shows Stop run now, as its live view says. */
export const stopHere = (live: RunLive | null | undefined): boolean => !!live && live.phase !== "ended" && live.stop.can;
/** Where a run is stopped: on its page, by its person alone. The page's link stands above these lines. */
const STOP_THERE = "To stop it, press Stop run on its page.";
/** All of it for an agent to say word for word before the person presses Stop. Null where RightNow said nothing of it. */
export function stopNote(live: RunLive | null | undefined): string | null {
  const says = stopSays(live);
  if (live?.sign?.still && live.stop.charges === "nothing_yet" && says === NOTHING_YET) return OURS_SILENT;
  return [...(says ? [says, ...mostKept(live)] : []), ...oursFails(live)].join(" ") || null;
}

/** The run's live view, member by member, or null when it is not optimization-run-live.v1 or names no phase this CLI reads. */
export function readRunLive(v: unknown, runId?: string, runSign?: string): RunLive | null {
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
  const ourEnd = result === "cancelled" && stop?.requested_at == null ? readOurEnd(o.end_why) : null;
  const money = readMoney(o.money, result !== null);
  // A return label cannot establish the result or the amount. Keep the
  // supplied totals even when their explanation disagrees with the run.
  if (money?.return_reason === "not_confirmed" && (noGain !== "kernel_work_cut" ||
      money.held_cents === 0 || money.charged_cents !== 0 || money.returned_cents !== money.held_cents)) money.return_reason = null;
  if (money?.return_reason === "our_fault" && noGain === "kernel_work_cut") money.return_reason = null;
  const queued = phase === "waiting" && o.started_again === true;
  const charge = stopCharge(stop, phase, money);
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
  const work = readAgentWork(o.agent_work), usual = phase === "ended" ? undefined : readUsual(o.usual_minutes);
  const line = phase === "waiting" ? readLine(o.wait) : undefined, tried = result === null ? undefined : readTried(o.tried, result === "gain_confirmed");
  const sign = phase === "running" ? readSign(o.sign) : null, stops = stop?.can === true && stop.requested_at == null && phase !== "ended";
  const last_sign_at = phase === "running" && work?.state === "working" && !work.kit && stop?.requested_at == null
    ? readLastSign(o.last_sign_at === undefined ? runSign : o.last_sign_at) : undefined;
  const fails = stops && typeof stop.if_ours_fails === "string" && Object.hasOwn(IF_OURS_FAILS, stop.if_ours_fails) ? (stop.if_ours_fails as OursFails) : null;
  // Settings that made it faster are a result, so nothing says them before there is one.
  if (work && (phase !== "ended" || result === null)) delete work.settings, delete work.settings_withheld, withoutOriginal(work);
  if (work && result === "gain_confirmed") withoutExam(work);
  // A kit's own speed beside them belongs to a kit alone.
  if (work?.set_aside?.some(s => s.times_kit !== undefined) && result !== "gain_confirmed") delete work.set_aside, delete work.set_aside_says;
  // It says what a run makes faster, so it goes with one that did not.
  if (work && phase === "ended" && result !== "gain_confirmed") delete work.call_share;
  if (work && phase === "ended") delete work.kit, delete work.look_until;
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
    stop: { can: stop?.can === true, requested_at: timeOf(stop?.requested_at), ...(stop?.can === true && stop.keeps_most === true ? { keeps_most: true as const } : {}), ...(charge !== null ? { charge_about_cents: charge } : {}), ...(stops && stop.charges === "nothing_yet" && { charges: "nothing_yet" as const }), ...(fails && { if_ours_fails: fails }) },
    result,
    no_gain_why: noGain,
    ...(noGain === "kernel_work_cut" && o.end_why === "our_fault" ? { end_why: "our_fault" as const } : ourEnd ? { end_why: ourEnd } : {}),
    // Only RightNow's own null says it, never an absent field or a word this CLI does not know.
    ...(result === "no_gain" && o.no_gain_why === null && tries.length > 0 && tries.every(t => !t.kept) ? { no_faster_version: true as const } : {}),
    kit: oneOf(o.kit, LIVE_KIT),
    ...(budget !== null && typeof budget.can === "boolean" ? { add_budget: { can: budget.can } } : {}),
    ...(work ? { agent_work: work } : {}),
    ...(usual ? { usual_minutes: usual } : {}),
    ...(line ? { wait: line } : {}),
    ...(tried ? { tried } : {}),
    ...(sign ? { sign } : {}),
    ...(last_sign_at && { last_sign_at }),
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
  measuring_stock: "Measuring the original",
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
  measuring_stock: "Measuring the original",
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
  // A run with no tests has its own heading above this fallback.
  no_gain: "No faster version found",
  ended_ours: "Stopped on our side",
  stopped: "Stopped",
  cancelled: "Cancelled",
  could_not_run: "Could not run",
};

/**
 * The one name of an end, said alike on the page, in the mail and here: the order's own word `end_name`, worked out by
 * RightNow. A word this CLI does not list says only that the run is over, and nothing about whose side it was.
 */
export const END_NAMES = {
  gain: "Gain confirmed", settings: "Gain from settings", no_gain: "No faster version found", nothing_tested: "Nothing tested", stopped: "Stopped", cancelled: "Cancelled",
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
  // No cause: it is said of a run that our engine refused, and of a paid one that ended before it started.
  could_not_run: "This run did not finish.",
};

const RETURN_WORDS: Readonly<Record<(typeof LIVE_RETURN_REASONS)[number], string>> = {
  our_fault: "our fault",
  engine_refused: "we could not run it",
  unused: "unused",
  not_confirmed: "gain not confirmed",
  nothing_tested: "nothing tested",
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

/** After the press of Stop, while the result is being packed: it is too late to stop, and no more money goes. */
export const PACKS_NOW = "Your result is being packed. It can no longer be stopped. Nothing more is charged.";

/** What the run does now, as one phrase, while it waits or runs; null once it ended. */
export function liveNow(live: RunLive, wait?: KitWaits): string | null {
  if (live.phase === "ended") return null;
  if (wait && wait.for !== "packing") return wait.line;
  if (live.stop.requested_at !== null) return live.agent_work?.stopping ? "Packing your result" : "Stopping";
  if (live.agent_work && (live.phase === "running" || live.agent_work.kit)) return agentNow(live.agent_work, wait);
  if (wait) return wait.line;
  if (live.wait?.why === "shop_closed") return "Queued.";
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
  // The run list sends no end, only the order's own name for it. An end that is there is read first.
  const named = b.state === "failed" && b.end == null ? b.end_name : null;
  return {
    ...(obj(b.stop_settle)?.reason === "stopped" || b.end === "stopped" || b.state === "stopped" || named === "stopped" ? { buyer_stopped: true as const } : {}),
    ...(b.run_cancelled === true || b.end === "run_cancelled" || b.state === "cancelled" || named === "cancelled" ? { run_cancelled: true as const } : {}),
    ...(b.end === "kit_not_taken" ? { kit_not_taken: true as const } : {}),
  };
}

/** Two decimals of a gain or a time, cut and never rounded up, as the run's page and the mail write them. */
export const cutWords = (x: number): string => (Math.floor(Number((x * 100).toFixed(6))) / 100).toFixed(2);
const msWords = cutWords;
/**
 * A gain as a person reads it beside stock: faster, or slower when the figure is below zero. Of a run in which our agent works
 * it is said in times, as its end and its page say it. Any other run keeps its percent.
 */
const gainWords = (pct: number, agent: boolean): string => (agent && timesOnTop(pct / 100) > 1 ? `${timesFast(timesOnTop(pct / 100))} as stock` : pct >= 0 ? `${cutWords(pct)}% faster than stock` : `${(-pct).toFixed(2)}% slower than stock`);
/** A difference in ms with at most two decimals and no trailing zero: 0.5, not 0.50. */
const diffWords = (ms: number): string => String(Math.round(ms * 100) / 100);

/** An unconfirmed try does not establish that the comparison was repeated. */
function tryWord(t: RunLiveTry, live: RunLive, review: boolean): string {
  // A result under review says no gain: a kept try reads kept, with no figure.
  if (t.kept && review) return "kept";
  if (t.kept && live.result === "stopped") return "kept, not confirmed";
  if (t.kept && live.result === "no_gain") return live.no_gain_why === "answers_changed" || live.no_gain_why === "identity_unprovable" ? "not kept" : "not confirmed";
  if (t.kept) return t.gain_pct !== null ? `kept, ${gainWords(t.gain_pct, live.agent_work !== undefined)}` : "kept";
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
  const said = `${ms} ms per token ${atLoad(t.at_load)}`;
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
export function bestRows(b: LiveBest | null, rated: boolean, ended: boolean, agent = false): [string, string | null][] {
  if (b === null) return [];
  const at = ` ms per token ${atLoad(b.at_load)}`;
  const stock: [string, string] = ["stock", `${msWords(b.stock_ms_per_token)}${at}`];
  const key = b.confirmed ? "yours" : "yours so far";
  const unconfirmed = ended && !b.confirmed ? ", not confirmed" : "";
  const gain = b.gain_pct !== null ? gainWords(b.gain_pct, agent) : null;
  const gainAt = gain !== null ? `${gain} ${atLoad(b.at_load)}${unconfirmed}` : null;
  if (rated) return [stock, [key, b.best_ms_per_token !== null ? `${msWords(b.best_ms_per_token)}${at}${gain !== null ? `, ${gain}` : ""}${unconfirmed}` : gainAt]];
  if (gainAt !== null) return [[key, gainAt]];
  return b.best_ms_per_token === null ? [stock] : [];
}

/**
 * What the page of a run at work knows, in the few words that fit behind the line that moves while a person waits: the
 * tries, then the best one so far beside the original, or the original's own time where our agent writes the versions. A
 * figure of a version is the judge's to say there, so none stands here.
 */
export function atWorkFigures(live: RunLive | undefined): string[] {
  if (live?.phase !== "running") return [];
  const work = live.agent_work, tries = work ? work.tries ?? 0 : live.tries.length, gain = work ? null : live.best?.gain_pct ?? null, own = work?.original_ms ?? null;
  return [...(tries > 0 ? [triesSaid(tries)] : []), ...(gain !== null && gain > 0 ? [`best so far ${gainWords(gain, false)}`] : []), ...(own !== null ? [`the original takes ${timeWords(own)}`] : [])];
}

/** What the run read adds to its live view's lines. */
export interface LiveSay {
  kitWaits?: KitWaits;
  packedStop?: string;
  headingShown?: boolean;
  /** An agreed order failure has a more precise explanation than this feed. */
  specificFailure?: boolean;
  ownPaused?: boolean;
  /** A followed log reads this view once, then streams only the events. */
  snapshot?: boolean;
  /** A Stop was asked for already, or the run is over by its own word, whatever this view still says. */
  pastStop?: boolean;
  /** The run's word while no work goes on: it is on hold, or its machine is awaited, rests, is away or is told to stop. */
  still?: string | null;
  /** The matching order explicitly says it is settling, even when financial details are hidden. */
  settling?: boolean;
  /** The load of the order's own target. This view can come without it. */
  load?: number | null;
  /** How long the step that runs now usually takes (run-usual.ts), one sentence a line. */
  stepTime?: readonly string[];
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
  /** How many tries an end without a gain had. Its own sentence about a run that tried nothing stands alone. */
  tries?: number | undefined;
  /** The order's own name of its end, where it says one. */
  endName?: EndName;
  /** The one title of the end, where the order's read has one (remote.ts endTitle). It stands before every other word for it. */
  title?: string;
  agentGain?: AgentGain | null;
  /** What the run's own check of the answers came to (answers.ts). */
  answersHeld?: AnswersHeld | null;
  /** The gain stands, and its figure could not be read here (gain-figure.ts). */
  /** The words for a gain whose size is not said, where it is not. */
  figureUnread?: string | undefined;
  /** What most of a final charge is, where RightNow says it. */
  chargeNote?: string | null;
  /** What the kept version was measured with (kit-inputs.ts). */
  kitInputs?: readonly KitInput[];
  /** What became of the buyer's own goals. */
  reached?: readonly Reached[] | null;
  /** What came back of a run without a gain, the payer's alone (money-back.ts). It stands first, and its sum nowhere else. */
  moneyNote?: string | undefined;
  /** What can be done after a finished comparison. It stands before the reason, as on the run page. */
  nextFirst?: string | null;
  /** What the settings that made it faster are: the result itself, or a fact beside a kit or beside another end. */
  settings?: "result" | "kit" | "other";
  /** The run was on the customer's own machine: no judge of ours held a clock there. */
  theirClock?: boolean;
  /** When the newest event of the run came, where whoever asks has read them. */
  heardAt?: number;
  /** What happened last in the run (run-said.ts), the oldest first. Only the newest is said here. */
  events?: readonly RunSaid[] | undefined;
  /** The log has its own event lines. Only the age of the last try is needed above them. */
  lastEvent?: RunSaid;
  /** This computer's clock, for how long ago something was. */
  now?: number;
}

/**
 * What happened last in a run that works, and how long ago, each fact on a line of its own. A run that RightNow has not
 * heard from says that alone. `over`: then no sentence says how long a step or a try usually takes. `now`: what stands in place
 * of what the run does just then, null where nothing does. Nothing of it stands beside a run that rests, waits, is held or was
 * told to stop.
 */
function heardLines(live: RunLive, said: LiveSay): { says: string[]; over: boolean; now?: string | null } {
  if (live.phase !== "running" || said.still || said.review === true || live.stop.requested_at !== null) return { says: [], over: false };
  const now = said.now ?? realClock.now(), last = said.events?.at(-1), quiet = quietOf(live, [last?.at, said.lastEvent?.at, said.heardAt], now);
  if (quiet) return quiet.ours ? { says: quietLines(quiet, now), over: true, now: null } : { says: [], over: true, now: quietSays(quiet, now) };
  const says = last ? fitHint(`  ${shortTime(Date.parse(last.at), now)}: ${last.says}`, 80).split("\n").map(l => l.slice(2)) : [];
  if (live.agent_work?.state !== "working") return { says, over: false };
  const fresh = workingSays(live.last_sign_at, last ?? said.lastEvent, now);
  if (fresh) return { says, over: true, now: fresh };
  const thinks = said.snapshot ? null : thinksSays(live.sign, said.events, now);
  if (thinks) says.push(thinks);
  return { says, over: thinks !== null };
}
/** The same for an agent's data: that nothing moves in the run, with the hour in UTC, or that our agent thinks. */
export function quietNote(live: RunLive | null | undefined, events: readonly RunSaid[] | undefined, now: number, heardAt?: number): string | null {
  if (live?.phase !== "running" || live.stop.requested_at !== null) return null;
  return quietSays(quietOf(live, [events?.at(-1)?.at, heardAt], now), now, "utc") ?? (live.agent_work?.state === "working"
    ? workingSays(live.last_sign_at, events?.at(-1), now) ?? thinksSays(live.sign, events, now) : null);
}

/** Behind the end's own word. A list of single tries counts itself. A zero is said only where the whole record agrees, and "Nothing tested" says it already. */
const triesBeside = (live: RunLive, said: LiveSay, heading: string | null): string =>
  said.tries === undefined || live.tries.length > 0 || said.agentEnd?.untried || (said.tries === 0 && (heading === END_NAMES.nothing_tested || !nothingTried(live))) ? "" : `, ${triesSaid(said.tries)}`;

/** Everything that was held is back. Where nothing could be charged for, it says that too. */
export function wholeBack(live: RunLive): string | null {
  const m = live.money;
  if (live.phase !== "ended" || m === null || m.held_cents <= 0 || m.charged_cents !== 0 || m.returned_cents !== m.held_cents) return null;
  const free = live.result === "no_gain" && (live.no_gain_why === "nothing_judged" || live.no_gain_why === "kernel_work_cut");
  if (m.balance_withheld_cents !== undefined) return [...(free ? ["Nothing was charged."] : []), ...onBalance(m.held_cents, m.balance_withheld_cents)].join(" ");
  return free ? "Nothing was charged. Everything you paid for this run is back on your balance." : "The whole amount is back on your balance.";
}

/** The gain came from settings that cannot be handed over, and nothing was charged for it. */
export const freeSettings = (live: RunLive | null | undefined, charged = live?.money?.charged_cents): boolean => live?.phase === "ended" && live.agent_work?.settings_withheld === true && charged === 0;

/** A run without a gain whose record names no reason and counts no try. A reason that RightNow names is said as it is. */
export const untriedEnd = (live: RunLive | null | undefined, why: string | null | undefined): boolean => live?.result === "no_gain" && (why == null || why === "unknown") && nothingTried(live);
/** A try that was faster and got no check, while the run still had one. */
const leftFaster = (live: RunLive, work: AgentWork): boolean => !checksUsed(work) &&
  (work.why?.tried?.some(x => x.result === "faster") === true || live.tried?.rows.some(x => x.why === "out_of_time") === true);
/** Work that was never tried, or that left a faster try unchecked, cannot have run out of what promised more. Where a faster version got no kit, that is the reason. */
const workSaid = (live: RunLive, work: AgentWork, end?: EndWords | null): AgentWork => (live.result === "no_gain" && work.why?.stopped === "done" && (nothingTried(live) || leftFaster(live, work) || end?.unpacked) ? { ...work, why: { ...work.why, stopped: undefined } } : work);
/** The reason of a run without a gain. */
const whyNone = (live: RunLive, said: LiveSay): string => {
  if (said.agentEnd) return said.agentEnd.line;
  const result = assessment({ state: "no_gain", live, end_name: said.endName, tries: said.tries });
  if (result.untested && !live.no_gain_why) return result.zero ? UNTRIED.line : endOnPage();
  return noGainWords(live.no_gain_why, result.compared && live.no_faster_version, live.end_why === "our_fault");
};
/** Where a run's own speeds were measured, said once beside them. A gain says it already, with what it was measured beside. */
const whereMeasured = (why: AgentWhy | undefined, said: LiveSay): string[] => said.theirClock && !said.agentGain && why && (why.original || why.best || why.settings_times !== undefined || why.tried?.some(x => x.times !== undefined)) ? ["Measured on your machine."] : [];
const settingsOf = ({ agent_work: work, result }: RunLive, said: LiveSay): string[] => {
  if (!work) return [];
  const unsaid = said.settings === "result" && work.settings && work.settings.times === undefined && work.why?.settings_times === undefined;
  return [...(!unsaid ? [] : said.theirClock ? ["Your machine measured these settings with its own clock, so we give no figure for them.", "Measure them yourself: once with, once without."]
    : work.why?.original?.by === "bench" ? ["Our bench measured the settings with its own clock, so we give no figure."] : []),
    ...settingsSay(work, said.settings ?? (result === "gain_confirmed" ? "kit" : "other"))];
};

/** What the original's own settings did, each fact a sentence of its own. */
const originalSettings = (work: AgentWork | undefined, end: LiveSay["settings"]): string[] => !work ? [] : [
  // The word and the end tell one story: a setting that holds is handed over, and after another word none is named.
  ...(work.settings_proof_says && (work.settings_proof === "proven") === (end === "result") ? [work.settings_proof_says] : []),
  ...(work.settings_judged ? examSays(work.settings_judged, "run") : []), ...(work.set_aside ? asideSays(work.set_aside, "run") : []), ...(work.considered?.says ? [work.considered.says] : [])];

/**
 * What a terminal says of the end, of why the run stopped and of how close it came, as one text for an agent to hand on
 * word for word, after money_note. `kept`: the order bears a gain. Without it a confirmed result says none. `end`: of a run
 * without a gain, with `last`, what a terminal says after everything else.
 */
export function whyNote(live: RunLive | null | undefined, kept: boolean, end?: LiveSay & { last?: string | null }): string | null {
  const work = live?.agent_work, gain = live?.result === "gain_confirmed";
  if (!live || (!work && !end && !live.tried) || (gain && !kept)) return null;
  // The last of them is there to be copied: on a line of its own, no sentence runs into its value.
  const settings = (live.phase === "ended" && live.result !== null ? settingsOf(live, end ?? {}) : []).map((s, i, all) => (all.length > 1 && i === all.length - 1 ? `\n${s}\n` : s)), first = end?.settings === "result";
  const said = live.phase === "ended" ? (live.result === null ? [] : [...(end && live.result === "no_gain" ? [end.nextFirst, whyNone(live, end), ...(end.agentGain ? agentGainRows({ ...end.agentGain, holds_on: undefined }, undefined, !!end.answersHeld, end.agentEnd?.line).slice(1) : []).flatMap(([k, v]) => (v === null ? [] : [k === "" ? v : `The ${k}: ${v}.`]))] : []), ...(first ? settings : []),
    ...(work || end?.agentGain?.parts ? whyPairs(work?.why, end?.agentGain?.parts, end?.agentGain?.times_at_least, end?.agentGain?.beside).map(([k, v]) => `${k}: ${v}.`) : []), ...whereMeasured(work?.why, end ?? {}), ...whyAtEnd(live, end, triedSaid(live)), ...originalSettings(work ?? undefined, end?.settings), ...(first ? [] : settings), end?.last])
    : live.phase === "running" && live.stop.requested_at === null ? beyondNow(work?.why, live.stop.can) : [];
  // No blank is laid beside a new line, and the lines of a block keep the blanks that they begin with.
  const text = said.filter(s => typeof s === "string" && s !== "").reduce<string>((all, s) => (all === "" || all.endsWith("\n") || s!.startsWith("\n") ? all + s : `${all} ${s}`), "").trim();
  return text === "" ? null : text;
}

/** A run can bring two lists of what was tried. The one that says more is said, and never both. */
export const triedSaid = (live: RunLive): RunTried | undefined => {
  const t = live.tried, w = live.agent_work;
  return t && live.result !== null && t.rows.length >= Math.max(w?.why?.tried?.length ?? 0, w?.versions?.length ?? 0, live.tries.length ? 1 : 0) ? t : undefined;
};

/** The list of tries can stand on its own, without the summary of the work. */
function whyAtEnd(live: RunLive, said: LiveSay | undefined, tried: RunTried | undefined): string[] {
  const end = said?.agentEnd;
  const counts = end ? !!end.counts : live.result === "no_gain" && live.no_gain_why === null;
  return whySay(live.agent_work ? workSaid(live, live.agent_work, end) : {}, live.result === "gain_confirmed" && (said?.agentGain ?? true), counts, tried?.rows.map(x => x.times), end?.face);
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
  const ungraded = ended && live.result === "gain_confirmed" && !said.agentGain && !said.figureUnread && (!live.best?.confirmed || !live.best.outputs ||
    (rated !== null && (!rated.confirmed || rated.outputs !== live.best.outputs)));
  const review = said.review === true || ungraded;
  const m = live.money, work = live.agent_work;
  // Why it ended is said once its result is.
  const why = ended && !review && live.result !== null ? work : undefined, tried = review ? undefined : triedSaid(live);
  const settled = m !== null && m.charged_cents !== null && m.returned_cents !== null;
  const whole = said.costConflict ? null : wholeBack(live), fullReturn = whole !== null;
  // A paid run that was held and never started ends with the same result and the same amounts. The order's name tells the two apart.
  const refused = !review && fullReturn && live.result === "could_not_run" && m?.return_reason === "engine_refused" &&
    (said.endName === undefined || said.endName === "could_not_run");
  // A hold can hide the result after settlement. A restricted view can
  // also omit money altogether. Neither establishes a pending charge.
  const pending = ended && live.result === null && m !== null && !settled;
  const settling = pending || (said.settling === true && m === null);
  // Only the stopped attempt's own provisional time survives, never a percentage.
  const time = live.result === "stopped" && !rated && live.best?.best_ms_per_token != null && live.best.gain_pct === null
    ? msWords(live.best.best_ms_per_token) + " ms per token " + atLoad(live.best.at_load) + ", not confirmed" : null;
  const untested = !review && ended && live.result === "no_gain" && assessment({ state: "no_gain", live, tries: said.tries, end_name: said.endName }).untested;
  // A gain is named by the graded result alone, never by this word beside another result.
  const name = said.endName !== undefined && (said.endName !== "gain" || live.result === "gain_confirmed") ? END_NAMES[said.endName] : null;
  const heading = live.result === null ? null : (live.result === "gain_confirmed" ? null : said.title ?? said.agentEnd?.head) ?? (untested ? END_NAMES.nothing_tested : name ?? RESULT_HEAD[live.result]);
  // What a charge without a gain was for stands on its own row, the same for every such end.
  const chargeSaid = !review && ended && settled && !said.costConflict && m.charged_cents! > 0 && live.result !== null && live.result !== "gain_confirmed";
  const heard = heardLines(live, said);
  const pairs: [string, string | null][] = [
    said.review ? ["result", null] : ungraded ? ["result", "This run finished. The result is unconfirmed here."]
      : ended && said.headingShown && live.result !== null ? ["result", triesBeside(live, said, heading).slice(2) || null]
      : ended ? ["result", heading !== null ? heading + triesBeside(live, said, heading)
      : settling ? "Settling" : "Not reported"] : [said.snapshot ? "snapshot" : "now", said.packedStop ? null : said.kitWaits ? liveNow(live, said.kitWaits) : said.still ?? (heard.now === undefined ? liveNow(live) : heard.now)],
    // When RightNow wrote this view, while the run goes on: a view read once (logs reads it before the log, and a follow
    // does not read it again) never passes for what the run does later.
    ["as of", !ended && !review && live.updated_at !== null ? utcWords(live.updated_at) : null],
    ["ends by", !ended && !review && !live.agent_work?.kit && live.ends_by !== null ? utcWords(live.ends_by) : null],
    ...(!ended && !review && live.agent_work ? agentRows(live.agent_work, live.target?.at_load ?? said.load ?? null, said.agentGain?.beside) : []),
    // The list stays after the end: it says what each version came to. The longer one of all that was tried takes its place, unless this one has their speeds.
    ...(!review && work && ((!tried && !why?.why?.tried?.length) || work.versions?.some(v => v.speed)) ? versionRows(work, ended) : []),
    ...(ended && !review && said.agentGain ? agentGainRows(said.agentGain, said.kitInputs, !!said.answersHeld, said.agentEnd?.line) : ended && !review && said.kitInputs?.length ? [["inputs", kitInputsSaid(said.kitInputs)] as [string, string]] : []),
    ...(ended && !review && said.answersHeld ? answersHeldRows(said.answersHeld) : []),
    ...(!review && said.reached ? reachedRows(said.reached, ended) : []),
    ...(review ? [] : bestRows(rated ?? live.best, rated !== null, ended, live.agent_work !== undefined)),
    ["yours so far", review ? null : time],
    ["outputs", review ? null : said.outputs ?? null],
    ["target", targetRow(live, rated, review)],
    ["at most", m !== null && !settled ? usd(m.at_most_cents) : null],
    // The money stays held through a new start of ours. The order's own cost says so too, where it is sent.
    ["held", m && !ended && !settled && !said.heldOnOrder && !said.costConflict && m.held_cents > 0 ? usd(m.held_cents) : null],
    [said.costConflict ? "live held" : "was held", m && (said.costConflict ||
      (ended && settled && !said.heldOnOrder && live.result !== null && live.result !== "gain_confirmed")) ? usd(m.held_cents) : null],
    // Settings that we keep back cost nothing, and then no line speaks of a charge.
    [said.costConflict ? "live charged" : "charged", settled && !freeSettings(live) ? usd(m.charged_cents!) + (chargeSaid ? " " + chargedFor(live.result === "stopped") : "") : null],
    // Where a sentence says the sum that is back, no row repeats it.
    [said.costConflict ? "live returned" : "returned", settled && !(said.moneyNote && !fullReturn) ? `${usd(m.returned_cents!)}${m.return_reason !== null ? ` (${RETURN_WORDS[m.return_reason]})` : ""}` : null],
  ];
  // The words of three endings are ruled for the page, the mail and the CLI alike (kernel-words.v2, result.end).
  const cut = !review && ended && live.result === "no_gain" && live.no_gain_why === "kernel_work_cut";
  const spent = !review && ended && live.result === "no_gain" && live.no_gain_why === "budget_reached";
  // A run without a gain says first what is back, then what can be done next, then why.
  const none = ended && !review && live.result === "no_gain" && !said.specificFailure;
  const settings = ended && !review && live.result !== null ? settingsOf(live, said) : [], block = live.agent_work?.settings?.paste;
  // A block stands at the first column, so that a person copies it as it is. An empty line parts a program from the words around it.
  const shownSettings = settings.flatMap((s, i) => (settings.length === 1 || i < settings.length - 1 ? [`  ${s}`] : block ? [...(block.language === "python" ? ["", ...s.split("\n"), ""] : [s])] : [`    ${s}`]));
  // Every other end without a gain says what is back in the same place and the same words.
  const day = !review && !said.costConflict && !said.settling && m?.usable_until ? usableUntil(m.usable_until) : null;
  const lead = (none ? [said.moneyNote ?? whole, day, said.nextFirst, said.agentEnd?.face ? null : whyNone(live, said)] : ended && !review && !fullReturn ? [said.moneyNote, day] : []).filter(x => typeof x === "string").flatMap(s => (s === UNTRIED.line || s === said.nextFirst || (said.agentGain && s === said.agentEnd?.line) ? s.split(/(?<=\.) /) : [s])).map(s => `  ${s}`);
  // A followed log goes on below this view, so a figure in it would grow old on the screen.
  const stopNow = said.snapshot ? null : stopSays(live);
  const say: string[] = [
    ...(!ended && live.stop.requested_at !== null && live.agent_work?.stopping && (!said.kitWaits || said.packedStop) ? [said.packedStop ?? PACKS_NOW] : []),
    ...(settled && !review && !said.costConflict && m!.charged_cents! > 0 && said.chargeNote ? [said.chargeNote] : []),
    ...(ended && !review && said.figureUnread ? [said.figureUnread] : []),
    // A kit that waits for its last start lost nothing and stands in no line.
    ...(!ended && live.started_again && !live.agent_work?.kit ? live.phase === "waiting" ? [ATTEMPT_LOST, ...(live.wait?.why === "shop_closed" ? [] : [IN_LINE_AGAIN])]
      : [live.started_at === null ? ATTEMPT_LOST : "Started again on our side. The lost time is not charged."] : []),
    ...(live.wait && !review ? lineSays(live.wait, live.started_again) : []),
    ...heard.says,
    // The time that RightNow's own runs took stands in for the general word on how long the agent's step lasts.
    ...(!ended && !said.still && !heard.over ? said.stepTime ?? [] : []),
    ...(!ended && live.phase === "running" && live.agent_work && live.stop.requested_at === null ? [said.still || said.stepTime?.length || heard.over ? null : agentLasts(live.agent_work), ...beyondNow(live.agent_work.why, live.stop.can)].filter(x => x !== null) : []),
    ...(!review && live.agent_work?.call_share ? [live.agent_work.call_share.says] : []),
    ...(!ended && live.agent_work?.no_kit ? NO_KIT_LINES : []),
    ...(stopNow !== null ? [stopNow] : []),
    ...mostKept(live),
    ...oursFails(live),
    ...(stopHere(live) && !said.snapshot && !said.pastStop ? [STOP_THERE] : []),
    ...(pending ? ["The run has ended. The final amounts are still pending."] : []),
    ...(said.specificFailure ? [] : refused ? [`Our engine could not run this model, so nothing was charged. ${m!.balance_withheld_cents === undefined ? "Everything you paid for this run is back on your balance." : whole}`]
      : said.agentEnd?.face ? []
      : review || none ? [] : said.agentEnd && live.result === "ended_ours" ? [said.agentEnd.line] : live.result !== null && live.result !== "gain_confirmed" && live.result !== "no_gain" ? (said.endName === "before_end" && live.result === "ended_ours" ? [] : [RESULT_SAY[live.result]]) : []),
    ...(ended && !review && live.result !== null ? whyAtEnd(live, said, tried) : []),
    ...(ended && !review && live.result !== null ? originalSettings(live.agent_work ?? undefined, said.settings) : []),
    ...(whole !== null && !none && (!refused || said.specificFailure) ? [whole] : []),
    // Beside the row of a return, where no sentence above says what of it is on the balance.
    ...(ended && settled && !review && !said.costConflict && !fullReturn && said.moneyNote === undefined && m.balance_withheld_cents !== undefined ? [onBalance(m.returned_cents!, m.balance_withheld_cents).join(" ")] : []),
    ...(fullReturn && !none && day ? [day] : []),
    // Said only beside a stock figure the read holds: a run can end before stock was measured.
    ...((untested || cut || spent) && (rated ?? live.best)?.stock_ms_per_token ? ["The stock measurement is yours to keep."] : []),
    ...(said.ownPaused || said.agentEnd?.face ? [] : cut ? [SAME] : []),
  ];
  const shown = live.tries.slice(-TRIES_SHOWN);
  const earlier = live.tries.length - shown.length;
  const tries = live.tries.length === 0 ? [] : [
    `  ${triesWords(live, review)}`,
    ...(earlier > 0 ? [`    Earlier ${earlier === 1 ? "try" : "tries"} (${earlier})`] : []),
    ...rows(shown.map((t) => [`try ${t.n}`, tryWord(t, live, review)] as const), "    "),
  ];
  // How close it came stands right under the result, ahead of the gain that the check is sure of.
  const [first, ...rest] = rows(pairs);
  const head = heard.now && first ? fitHint(first, 80) : first;
  const result = said.settings === "result";
  return withIdenticalMeans([...(head === undefined ? [] : [head]), ...lead, ...(result ? shownSettings : []), ...(ended && !review && live.result !== null ? [...whyRows(why?.why, said.agentGain ?? undefined), ...whereMeasured(why?.why, said).map(s => `    ${s}`)] : []), ...rest, ...say.map((s) => `  ${s}`), ...(result ? [] : shownSettings), 
    // A lone count is on the result's row already, where the order says one.
    ...(tried ? tried.rows.length || said.tries === undefined ? triedLines(tried) : [] : [...triedRows(why?.why), ...tries])], rated);
}
