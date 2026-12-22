/**
 * A run in which RightNow's agent writes the new versions: the member `agent_work` of the live view while it works, the
 * closed word `agent_end` on the order once it ended, and `agent_gain` beside a version that was kept. A run without them
 * is not such a run, and reads as it always did.
 *
 * Closed words and numbers alone, with the run page's own sentences: nothing of what the agent hopes, spends, writes or
 * says has a place here. No gain is said before the order ended with a kept version. Every other end gave everything back,
 * so no line here hints that something was charged.
 */
import { stopPressed } from "./kit/delivery.ts";
export const AGENT_STATES = ["starting", "measuring", "working", "judging", "packing", "done"] as const;
export const AGENT_ENDS = ["kept", "settings_only", "no_gain", "different_answers", "cannot_ship", "out_of_money", "out_of_time",
  "stock_not_repeatable", "answers_too_alike", "brain_refused", "machine_full", "our_fault", "cannot_start"] as const;
export type AgentEnd = (typeof AGENT_ENDS)[number];
/** Why the work never began, beside cannot_start alone: what the model, the GPU or the run's limit is, never a figure. */
export const CANNOT_START = ["not_public", "unsafe_weights", "own_code", "bad_files", "chip_not_here", "many_chips", "does_not_fit", "too_short", "too_slow", "no_money"] as const;
export type CannotStart = (typeof CANNOT_START)[number];
const BESIDE = ["library", "engine"] as const;

export interface AgentWork {
  /** Null for a state that this CLI does not know: the run works. */
  state: (typeof AGENT_STATES)[number] | null;
  tries: number | null;
  /** Whole minutes the agent has worked, and the most it may. */
  minutes: number | null;
  minutes_most: number | null;
  /** Versions handed in to the check, the one being checked among them, and the most a run hands in. */
  submissions: number | null;
  submissions_most: number | null;
  /** Requests asked in the check that runs now, of how many. */
  asked: number | null;
  ask_most: number | null;
  /** The most minutes this check can take. Never an average. */
  check_minutes: number | null;
  /** The original's own time for one whole answer, in milliseconds. Never one side of a comparison. */
  original_ms: number | null;
  /** What became of each version that was handed in, oldest first. Absent where RightNow sent no list that holds together. */
  versions?: AgentVersion[];
}
export const VERSION_OUTCOMES = ["kept", "not_faster", "different_answers", "cannot_ship", "stopped", "not_checked", "checking"] as const;
/** Requests asked and answers outside the order's rule are the judge's own counts, null where it never asked. */
export interface AgentVersion { n: number; outcome: (typeof VERSION_OUTCOMES)[number] | null; asked: number | null; outside: number | null }
/** How much faster a kept version is than the original, in percent, as the judge is sure of it: cut and never rounded up. */
export interface AgentGain { gain_pct_at_least: number; gain_pct_middle: number | null; beside: (typeof BESIDE)[number] }

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const oneOf = <T extends string>(v: unknown, of: readonly T[]): T | null => ((of as readonly unknown[]).includes(v) ? (v as T) : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1e6 ? v : null);
const minutesOf = (v: unknown): number | null => (typeof v === "number" && v >= 0 && v <= 1e6 ? Math.floor(v) : null);
/** A limit stands beside its count only where the two agree. */
const most = (limit: number | null, n: number | null): number | null => (limit === null || limit === 0 || (n ?? 0) > limit ? null : limit);

/** What is won on top of the original, as a share with three digits: 1.544 is 154.4 percent faster. */
export const pctOf = (share: number): number => Math.floor(Number((share * 1000).toFixed(6))) / 10;
export const pctWords = (pct: number): string => `${pct.toLocaleString("en-US", { maximumFractionDigits: 1 })}% faster`;

function readVersions(v: unknown): AgentVersion[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 100) return null;
  const out: AgentVersion[] = [];
  for (const row of v) {
    const o = obj(row), n = count(o?.n), asked = count(o?.asked), outside = count(o?.outside);
    // Numbered from 1 without a gap, or the count of versions would say another thing than the list.
    if (n !== out.length + 1) return null;
    out.push({ n, outcome: oneOf(o?.outcome, VERSION_OUTCOMES), asked, outside: asked !== null && outside !== null && outside <= asked ? outside : null });
  }
  return out;
}

export function readAgentWork(v: unknown): AgentWork | null {
  const o = obj(v);
  if (o === null) return null;
  const minutes = minutesOf(o.minutes), submissions = count(o.submissions), asked = count(o.asked), ms = o.original_ms, versions = readVersions(o.versions);
  return { state: oneOf(o.state, AGENT_STATES), tries: count(o.tries), minutes, minutes_most: most(minutesOf(o.minutes_most), minutes),
    submissions, submissions_most: most(count(o.submissions_most), submissions), asked, ask_most: most(count(o.ask_most), asked),
    check_minutes: count(o.check_minutes) || null, original_ms: typeof ms === "number" && ms > 0 && ms <= 1e9 ? ms : null, ...(versions && { versions }) };
}

/** The states an order stands at with each kind of end. The order's state wins: a word it does not bear is no word. */
const OURS: readonly AgentEnd[] = ["answers_too_alike", "brain_refused", "our_fault", "cannot_start"];
const standsAt = (w: AgentEnd): readonly string[] => w === "kept" ? ["result_confirmed", "kit_paid", "kit_delivered", "verified"] : OURS.includes(w) ? ["run_failed"] : ["no_gain"];
/** The order's state where a list gives a run's state alone. */
const READ_AS: Readonly<Record<string, string>> = { no_gain: "no_gain", failed: "run_failed", confirmed: "result_confirmed", verified: "verified" };
export function readAgentEnd(b: Record<string, unknown>): AgentEnd | null {
  const word = oneOf(b.agent_end, AGENT_ENDS);
  if (word === null || (word !== "kept" && stopPressed(b))) return null;
  const at = b.order_state === undefined ? READ_AS[String(b.state)] : b.order_state;
  return typeof at === "string" && standsAt(word).includes(at) ? word : null;
}

/** A reason this CLI does not know is left out: the plain words cover it. */
export const readCannotStart = (v: unknown, end: AgentEnd | null): CannotStart | null => (end === "cannot_start" ? oneOf(v, CANNOT_START) : null);

/** Only of a kept version, and only with what it was measured beside. */
export function readAgentGain(v: unknown, end: AgentEnd | null): AgentGain | null {
  const o = obj(v), share = (x: unknown): number | null => (typeof x === "number" && x >= 0.001 && x <= 1e4 ? x : null);
  const least = share(o?.at_least), middle = share(o?.middle), beside = oneOf(o?.beside, BESIDE);
  if (end !== "kept" || least === null || beside === null) return null;
  return { gain_pct_at_least: pctOf(least), gain_pct_middle: middle !== null && middle >= least ? pctOf(middle) : null, beside };
}

// ---- the lines, in the run page's words.

const n = (x: number): string => x.toLocaleString("en-US");
/** A version was handed in, or a try was made: a new machine then goes on from that work. */
const begun = (w: AgentWork): boolean => (w.submissions ?? 0) > 0 || (w.tries ?? 0) > 0;

/** What such a run does now, in one sentence. */
export function agentNow(w: AgentWork): string {
  const handed = w.submissions ?? 0;
  if (w.state === "starting") return begun(w) ? "A new machine is starting. The work so far is kept." : "A machine is starting and loading the model.";
  if (w.state === "measuring") return begun(w) ? "The original is being measured again on the new machine." : "The original's own time is being measured.";
  if (w.state === "working") return handed > 0 ? "Our agent works on the next version." : "Our agent writes new versions and tries each one.";
  if (w.state === "judging") return handed > 0 ? `Version ${n(handed)}${w.submissions_most !== null ? ` of ${n(w.submissions_most)}` : ""} is being checked.` : "A new version is being checked.";
  if (w.state === "packing") return "The kit is being made and checked.";
  return w.state === "done" ? "Writing up the result" : "Working";
}

/** How long that lasts, as our own runs measured it. */
export function agentLasts(w: AgentWork): string | null {
  if (w.state === "starting") return "This takes a few minutes. A large model can take 20.";
  if (w.state === "measuring") return "This takes a few minutes.";
  if (w.state === "working") return "A new try comes every few minutes.";
  if (w.state === "judging") return "We measure it beside yours, on a machine of its own." + (w.check_minutes !== null ? ` This takes up to ${n(w.check_minutes)} ${w.check_minutes === 1 ? "minute" : "minutes"}.` : "");
  return w.state === "packing" ? "This takes a few seconds." : null;
}

/** The figures while it works. `open`: how many requests the order keeps open at once, when it is known. */
export function agentRows(w: AgentWork, open: number | null): [string, string | null][] {
  const time = w.original_ms === null ? null : w.original_ms >= 10_000 ? `${n(Math.round(w.original_ms / 10) / 100)} s` : `${n(Math.round(w.original_ms * 10) / 10)} ms`;
  return [
    ["tries", w.tries === null ? null : n(w.tries)],
    ["work", w.minutes === null ? null : `${n(w.minutes)} min${w.minutes_most !== null ? ` of at most ${n(w.minutes_most)}` : ""}`],
    // The count belongs to the check that runs now, never to an earlier one.
    ["asked", w.state !== "judging" || w.asked === null ? null : `${n(w.asked)}${w.ask_most !== null ? ` of ${n(w.ask_most)}` : ""} requests`],
    ["original", time === null ? null : `${time} for one whole answer${open !== null && open > 1 ? `, with ${n(open)} requests open` : ""}`],
  ];
}

const OUTCOME_WORDS: Readonly<Record<AgentVersion["outcome"] & string, string>> = {
  kept: "passed the checks", not_faster: "not faster", different_answers: "answers did not pass", cannot_ship: "could not be packed", stopped: "did not run on a fresh machine", not_checked: "could not be checked", checking: "being checked now",
};
/** One row for each version: what became of it, and how many requests its check asked. */
export const versionRows = (w: AgentWork): [string, string | null][] => (w.versions ?? []).map(v => [`version ${v.n}`,
  `${v.outcome === null ? "checked" : OUTCOME_WORDS[v.outcome]}${v.asked ? `, ${n(v.asked)} requests asked${v.outside ? `, ${n(v.outside)} outside the limit` : ""}` : ""}`]);

const BESIDE_WORDS: Readonly<Record<AgentGain["beside"], string>> = { library: "your model in its own library", engine: "your model on a tuned serving engine" };
export const besideWords = (b: AgentGain["beside"]): string => BESIDE_WORDS[b];
export const agentGainRows = (g: AgentGain): [string, string | null][] => [
  ["gain", `at least ${pctWords(g.gain_pct_at_least)} than ${BESIDE_WORDS[g.beside]}`],
  ["middle", g.gain_pct_middle === null ? null : `${pctWords(g.gain_pct_middle)}, the middle measurement`],
];

/** How an end without a kept version reads: its short word, why, and what comes next. */
export interface EndWords { head: string; line: string; next: string }
const OTHER = "To go further, start a run with another model or other GPUs.", SAME = "You can start the same run again.";
const NONE: EndWords = { head: "No gain confirmed", line: "No faster version passed the checks.", next: OTHER };
const END_WORDS: Readonly<Record<Exclude<AgentEnd, "kept">, EndWords>> = {
  settings_only: { head: "Gain from settings", line: "The gain comes from settings alone, so there is no kit. New versions added nothing to it.", next: OTHER },
  no_gain: NONE,
  different_answers: NONE,
  cannot_ship: NONE,
  // The run's own limit, never the buyer's At most as reached: that reads as money spent, and everything went back.
  out_of_money: { head: "Limit reached", line: "This run reached its limit before it could confirm a gain.", next: "To go further, start a new run with a higher At most." },
  out_of_time: { head: "Limit reached", line: "This run reached its time limit before it could confirm a gain.", next: SAME },
  stock_not_repeatable: { head: "No gain confirmed", line: "The original does not give the same answer twice, so identical answers cannot be checked.", next: "On a new run you can choose answers as accurate as the original instead." },
  answers_too_alike: { head: "Ended", line: "Our test requests could not tell a wrong answer from a right one. The fault is ours.", next: OTHER },
  brain_refused: { head: "Ended", line: "Our agent could not do this work. The fault is ours.", next: OTHER },
  machine_full: { head: "Machine full", line: "Your agent filled its machine before a version passed the checks.", next: "On a new run, let your agent keep less on its machine." },
  our_fault: { head: "Ended", line: "This run stopped on our side.", next: SAME },
  // The work never began, so nothing may say that it did not finish.
  cannot_start: { head: "Could not start", line: "This model could not run on this GPU.", next: OTHER },
};
/** The run page's own sentences for each reason. The limit's says no figure either. */
const CANNOT_START_WORDS: Readonly<Record<CannotStart, Pick<EndWords, "line" | "next">>> = {
  not_public: { line: "We could not open this model. It is private or gated, or this revision does not exist.", next: "Try a public model." },
  unsafe_weights: { line: "This model has no .safetensors files, and we read no other format.", next: "Try a copy of it that has them." },
  own_code: { line: "This model needs code from its own repository, and we do not run such code.", next: "Try a model that loads without it." },
  bad_files: { line: "The files of this model are not complete, or do not belong together.", next: "Try another revision, or another copy of it." },
  chip_not_here: { line: "We have no machine with this GPU.", next: "Choose another GPU for a new run." },
  many_chips: { line: "A run works on one GPU today.", next: "Choose one GPU for a new run." },
  does_not_fit: { line: "This model does not fit in the memory of this GPU.", next: "Choose a larger GPU, or a smaller model." },
  too_short: { line: "The prompts and answers of this run are longer than this model can take.", next: "Try a model that takes longer texts." },
  too_slow: { line: "One request takes too long for a fair test on this GPU.", next: "Try fewer requests at once, or a smaller model." },
  no_money: { line: "Your limit was too low for this model on this GPU.", next: "To go further, start a new run with a higher At most." },
};
export const endWords = (d: { agent_end?: AgentEnd; agent_end_why?: CannotStart }): EndWords | null =>
  d.agent_end === undefined || d.agent_end === "kept" ? null : { ...END_WORDS[d.agent_end], ...(d.agent_end_why && CANNOT_START_WORDS[d.agent_end_why]) };
