/**
 * A run in which RightNow's agent writes the new versions: the member `agent_work` of the live view while it works, the
 * closed word `agent_end` on the order once it ended, and `agent_gain` beside a version that was kept. A run without them
 * is not such a run, and reads as it always did.
 *
 * Closed words and numbers alone, with the run page's own sentences: nothing of what the agent hopes, spends, writes or
 * says has a place here. No gain is said before the order ended with a kept version. An end's word does not decide what
 * was charged and what came back, so no line here says either: that is for the order's own amounts.
 */
import { readBetterSettings, type BetterSettings } from "./better-settings.ts";
import { measuredLoad } from "./core/load.ts";
import { usd } from "./core/money.ts";
import { cutTimes, gainSentence, HOLDS_ON, HOLDS_ON_SAYS, timesAt, timesFast, timesOnTop } from "./core/times.ts";
import { kitInputsSaid, type KitInput } from "./kit-inputs.ts";
import { stopPressed } from "./kit/delivery.ts";
import { runPage } from "./core/errors.ts";
import { noKit, type KitWaits } from "./one-face.ts";
import { readCallShare, type CallShare } from "./call-share.ts";
import { asideFits, asideSays, proofSays, readConsidered, readSetAside, readSettingsJudged, readSettingsProof, type Considered, type SetAside, type SettingsJudged, type SettingsProof } from "./original-settings.ts";
import { readAhead, readLeftOut, readParts, readWhy, timeWords, type AgentWhy, type EngineAhead, type GainParts, type LeftOut } from "./run-why.ts";
import { GATED } from "./signature.ts";
export const AGENT_STATES = ["starting", "measuring", "working", "judging", "packing", "done"] as const;
export const AGENT_ENDS = ["kept", "settings_only", "no_gain", "different_answers", "cannot_ship", "out_of_money", "out_of_time",
  "stock_not_repeatable", "answers_too_alike", "brain_refused", "machine_full", "our_fault", "cannot_start", "gain_no_kit", "no_room", "access_narrowed"] as const;
export type AgentEnd = (typeof AGENT_ENDS)[number];
/** Why the work never began, beside cannot_start alone: what the model, the GPU or the run's limit is, never a figure. */
export const CANNOT_START = ["not_public", "unsafe_weights", "own_code", "bad_files", "chip_not_here", "many_chips", "does_not_fit", "too_short", "too_slow", "no_money",
  "makers_form", "no_such_length", "not_understood", "one_size", "first_look", "fastest_settings", "line_too_slow", "inputs_not_offered"] as const;
type KnownStart = (typeof CANNOT_START)[number];
/** `unknown`: RightNow gave a reason that came after this version. The word itself is never kept. */
export type CannotStart = KnownStart | "unknown";
/** `as_it_comes`: the model without any setting. A setting was faster, so nothing is said of settings or of how much is our own work. */
const BESIDE = ["library", "engine", "as_it_comes"] as const;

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
  /** How many requests were open at once when it was measured. Absent where RightNow did not say. */
  original_load?: number;
  /** What became of each version that was handed in, oldest first. Absent where RightNow sent no list that holds together. */
  versions?: AgentVersion[];
  /** Why it stopped, what was tried and how close it came. What no test asked. An engine ahead of the one that was judged. */
  why?: AgentWhy;
  left_out?: LeftOut;
  ahead?: EngineAhead[];
  /** The settings that made it faster, once it ended, or RightNow's word that they cannot be handed over whole. */
  settings?: BetterSettings;
  settings_withheld?: true;
  /** What the original's own settings did, once it ended (original-settings.ts), and what a person reads of the ones that did not count. */
  set_aside?: SetAside[];
  set_aside_says?: string;
  considered?: Considered;
  /** While it works and beside a version that was kept: what of a whole call with a photo is the model's own part. */
  call_share?: CallShare;
  /** Of a run that kept no version: what its final exam made of them, and what the test at the end made of the fastest. */
  settings_judged?: SettingsJudged;
  settings_proof?: SettingsProof;
  settings_proof_says?: string;
  /** The build of our engine that works here proves a gain and makes no kit. */
  no_kit?: true;
  /** The kit is made and waits for its last start. `look_until`: that happens on the customer's own machine, which has to be there until then. */
  kit?: "last_start";
  look_until?: string;
  /** Stop was pressed while the result is being packed, which is no longer stopped. */
  stopping?: "packing_kit";
  /** The least At most this run needs, in cents, where its limit was too low. Sent to whoever pays alone. */
  needs_cents?: number;
}
export const VERSION_OUTCOMES = ["kept", "not_faster", "different_answers", "cannot_ship", "stopped", "not_checked", "checking"] as const;
/** Requests asked and answers outside the order's rule are the judge's own counts, null where it never asked. */
export interface AgentVersion { n: number; outcome: (typeof VERSION_OUTCOMES)[number] | null; asked: number | null; outside: number | null; no_kit?: NonNullable<ReturnType<typeof noKit>>;
  /** Beside the original, at that load. "proven" passed the whole exam, "measured" was only seen in it. Not there: nothing is known of its speed. */
  speed?: { times: number; load: number; word: (typeof SPEED_WORDS)[number] };
  /** RightNow's own word for the best one. It stands on one that was kept, and on one row at the most. */
  best?: true }
const SPEED_WORDS = ["proven", "measured"] as const;
/**
 * How fast a kept version is beside the original, as the judge is sure of it: cut and never rounded up. The same figure
 * stands in percent and as so many times as fast, and people read the second (core/times.ts).
 */
const MEASURED_CALL = {
  recorded: "Measured on the recorded call.",
  example: "Measured on an example call.",
  standard: "Measured on RightNow's standard call.",
} as const;
export function measuredCall(v: unknown): keyof typeof MEASURED_CALL | undefined {
  return typeof v === "string" && Object.hasOwn(MEASURED_CALL, v) ? v as keyof typeof MEASURED_CALL : undefined;
}
export function measuredCallSays(g: Pick<AgentGain, "measured_call">, lead = ""): string | null {
  const call = g.measured_call && MEASURED_CALL[g.measured_call];
  return call && !lead.includes(call) ? call : null;
}
export interface AgentGain { measured_call?: keyof typeof MEASURED_CALL; gain_pct_at_least: number; times_at_least: number; gain_pct_middle: number | null; times_middle: number | null; /** Absent for a word of RightNow's that this version does not know: then its page says it, and no other thing is named in its place. */ beside?: (typeof BESIDE)[number];
  /** The measured load. Without a known comparison, keep the number and leave its unit unknown. */
  load?: number;
  /** Of a run on the person's own GPU, beside the model's own library: the computers that the figure holds on. */
  holds_on?: typeof HOLDS_ON;
  /** The judge's own two parts of it, so many times as fast each: the settings, and our work on top of them. `kernels`: all of our work is kernel work. */
  parts?: GainParts }

const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const oneOf = <T extends string>(v: unknown, of: readonly T[]): T | null => ((of as readonly unknown[]).includes(v) ? (v as T) : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1e6 ? v : null);
/** The most requests that can be open at once in RightNow's own form. */
const LOAD_MAX = 4_096;
const minutesOf = (v: unknown): number | null => (typeof v === "number" && v >= 0 && v <= 1e6 ? Math.floor(v) : null);
/** A limit stands beside its count only where the two agree. */
const most = (limit: number | null, n: number | null): number | null => (limit === null || limit === 0 || (n ?? 0) > limit ? null : limit);

/** What is won on top of the original, as a share with three digits: 1.544 is 154.4 percent. */
export const pctOf = (share: number): number => Math.floor(Number((share * 1000).toFixed(6))) / 10;

/** One that proves its speed was kept. A form that does not fit says nothing of the speed, and the row stands without it. */
function versionSpeed(v: unknown, outcome: AgentVersion["outcome"]): AgentVersion["speed"] {
  const o = obj(v), word = oneOf(o?.word, SPEED_WORDS), load = count(o?.load), times = o?.times;
  return word && load && load <= LOAD_MAX && typeof times === "number" && times >= 0.01 && times <= 1e4 && (word === "measured" || outcome === "kept") ? { times: cutTimes(times), load, word } : undefined;
}
function readVersions(v: unknown): AgentVersion[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 100) return null;
  const only = v.filter(row => obj(row)?.best === true).length === 1;
  const out: AgentVersion[] = [];
  for (const row of v) {
    const o = obj(row), n = count(o?.n), asked = count(o?.asked), outside = count(o?.outside);
    // Numbered from 1 without a gap, or the count of versions would say another thing than the list.
    if (n !== out.length + 1) return null;
    const outcome = oneOf(o?.outcome, VERSION_OUTCOMES), reason = outcome === "cannot_ship" && noKit(o?.no_kit), speed = versionSpeed(o?.speed, outcome);
    out.push({ n, outcome, asked, outside: asked !== null && outside !== null && outside <= asked ? outside : null, ...(reason && { no_kit: reason }), ...(speed && { speed }), ...(only && o?.best === true && outcome === "kept" && { best: true as const }) });
  }
  return out;
}

/** An hour that is still to come and near enough to be one. Any other says nothing. */
const LOOK_DAYS_MOST = 60;
export const lookUntil = (v: unknown, now: number): string | null => {
  const at = typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(v) ? Date.parse(v) : NaN;
  // A day that the calendar does not have is moved to the next one that it has.
  return at > now && at <= now + LOOK_DAYS_MOST * 86_400_000 && new Date(at).toISOString().startsWith((v as string).slice(0, 19)) ? v as string : null;
};

export function readAgentWork(v: unknown, now = Date.now()): AgentWork | null {
  const o = obj(v);
  if (o === null) return null;
  const minutes = minutesOf(o.minutes), submissions = count(o.submissions), asked = count(o.asked), ms = o.original_ms, versions = readVersions(o.versions);
  const timed = typeof ms === "number" && ms > 0 && ms <= 1e9, load = count(o.original_load);
  const why = readWhy(o.why), left_out = readLeftOut(o.left_out), ahead = readAhead(o.ahead), settings = o.settings_withheld === true ? null : readBetterSettings(o.settings);
  const aside = readSetAside(o.set_aside, true), considered = readConsidered(o.considered, aside), share = readCallShare(o.call_share), judged = readSettingsJudged(o.settings_judged, 1, "run"), proof = readSettingsProof(o.settings_proof);
  const kit = oneOf(o.kit, ["last_start"] as const), look_until = kit && lookUntil(o.look_until, now);
  const end = obj(o.end), least = end?.needs_cents, needs = end?.word === "cannot_start" && end.why === "no_money" && typeof least === "number" && Number.isSafeInteger(least) && least > 0 ? least : null;
  return { state: oneOf(o.state, AGENT_STATES), tries: count(o.tries), minutes, minutes_most: most(minutesOf(o.minutes_most), minutes),
    submissions, submissions_most: most(count(o.submissions_most), submissions), asked, ask_most: most(count(o.ask_most), asked),
    check_minutes: count(o.check_minutes) || null, original_ms: timed ? ms : null, ...(timed && load !== null && load >= 1 && load <= LOAD_MAX && { original_load: load }), ...(versions && { versions }), ...(why && { why }), ...(left_out && { left_out }), ...(ahead && { ahead }),
    ...(settings && { settings }), ...(o.settings_withheld === true && { settings_withheld: true as const }), ...(aside && { set_aside: aside, set_aside_says: asideSays(aside, "run").join(" ") }), ...(considered && { considered }), ...(share && { call_share: share }), ...(judged && asideFits(judged, aside) && { settings_judged: judged }), ...(proof && { settings_proof: proof, settings_proof_says: proofSays(proof) }), ...(o.no_kit === true && { no_kit: true as const }), ...(kit && { kit }), ...(look_until && { look_until }), ...(o.stopping === "packing_kit" && { stopping: "packing_kit" as const }), ...(needs !== null && { needs_cents: needs }) };
}

/** While a result is held for a look, nothing says how fast a version was. */
export function withoutWhy({ why: _, ahead: __, ...rest }: AgentWork): AgentWork { withoutOriginal(rest); return rest; }
/** Nothing of the original's own settings is said before there is a result. */
export function withoutOriginal(work: AgentWork): void { delete work.set_aside; delete work.set_aside_says; delete work.considered; withoutExam(work); }
/** Beside a version that was kept its own papers say what the exam made of them. */
export function withoutExam(work: AgentWork): void { delete work.settings_judged; delete work.settings_proof; delete work.settings_proof_says; }

/** The states an order stands at with each kind of end. The order's state wins: a word it does not bear is no word. */
const END_KIND = {
  kept: "gain", settings_only: "settings", no_gain: "compared", different_answers: "compared", cannot_ship: "compared",
  out_of_money: "limit", out_of_time: "limit", stock_not_repeatable: "other", answers_too_alike: "failed",
  brain_refused: "failed", machine_full: "full", our_fault: "failed", cannot_start: "failed", gain_no_kit: "gain_no_kit",
  no_room: "other", access_narrowed: "other",
} as const satisfies Record<AgentEnd, string>;
const standsAt = (w: AgentEnd): readonly string[] => END_KIND[w] === "gain" ? ["result_confirmed", "kit_paid", "kit_delivered", "verified"] : END_KIND[w] === "failed" ? ["run_failed"] : ["no_gain"];
/** The order's state where a list gives a run's state alone. */
const READ_AS: Readonly<Record<string, string>> = { no_gain: "no_gain", failed: "run_failed", confirmed: "result_confirmed", verified: "verified" };
export function readAgentEnd(b: Record<string, unknown>): AgentEnd | null {
  const word = oneOf(b.agent_end, AGENT_ENDS);
  // Whoever ended the run reads that, and nothing of what our agent would have said.
  if (word === null || (word !== "kept" && (stopPressed(b) || b.end_name === "stopped" || b.end_name === "cancelled"))) return null;
  const at = b.order_state === undefined ? READ_AS[String(b.state)] : b.order_state;
  return typeof at === "string" && standsAt(word).includes(at) ? word : null;
}

/** Without a reason the general words stand. One that this CLI does not know is no word about the model or the GPU, so those would be a guess. */
export const readCannotStart = (v: unknown, end: AgentEnd | null): CannotStart | null =>
  end !== "cannot_start" || typeof v !== "string" || v === "" ? null : oneOf(v, CANNOT_START) ?? "unknown";
/** The end of a run whose reason came after this version: its page has the words for it. */
export const endOnPage = (run?: string): string => `This run ended. Its page says why${run ? `: ${runPage(run)}` : "."}`;

/** Only of a version that passed, with a kit or without one, and only with what it was measured beside. */
export function readAgentGain(v: unknown, end: AgentEnd | null, call?: unknown): AgentGain | null {
  const o = obj(v), share = (x: unknown): number | null => (typeof x === "number" && x >= 0.001 && x <= 1e4 ? x : null);
  const least = share(o?.at_least), middle = share(o?.middle), beside = oneOf(o?.beside, BESIDE), later = beside === null && typeof o?.beside === "string" && /^[a-z_]{1,40}$/.test(o.beside);
  if ((end !== "kept" && end !== "gain_no_kit") || least === null || (beside === null && !later)) return null;
  // The figure as the run's page says it, cut already. Where it did not come, it is cut here by the same rule.
  const said = typeof o?.times === "number" && o.times > 1 && o.times <= 1e4 + 1 && Math.round(o.times * 100) / 100 === o.times ? o.times : timesOnTop(least);
  // Settings of which none was faster are a word of the model's own library alone: beside a serving engine it says nothing.
  const told = beside === "as_it_comes" ? null : readParts(o?.parts), parts = told?.settings === 1 && o?.beside !== "library" ? null : told, at = count(o?.load), load = at !== null && at >= 1 && at <= LOAD_MAX ? at : undefined, mid = middle !== null && middle >= least ? middle : null;
  const measured = measuredCall(call ?? o?.measured_call);
  return { ...(measured && { measured_call: measured }), gain_pct_at_least: pctOf(least), times_at_least: said, gain_pct_middle: mid === null ? null : pctOf(mid), times_middle: mid === null ? null : timesOnTop(mid),
    ...(beside !== null && { beside }), ...(load !== undefined && { load }), ...(parts && { parts }) };
}

// ---- the lines, in the run page's words.

const n = (x: number): string => x.toLocaleString("en-US");
/** A version was handed in, or a try was made: a new machine then goes on from that work. */
const begun = (w: AgentWork): boolean => (w.submissions ?? 0) > 0 || (w.tries ?? 0) > 0;

/** The two steps of that work that the run's events name too (logs/logs.ts RUN_STEPS), as it says them itself. */
const WORK_STEPS = { working: "Our agent writes new versions and tries each one.", judging: "A new version is being checked." } as const;
export type WorkStep = keyof typeof WORK_STEPS;
/** Which of the two an event began. Every other event is none, and reads by its stage. */
export const workStep = (e: { stage: unknown; step?: unknown; status: unknown }): WorkStep | null =>
  e.stage === "kernel_work" && e.status === "started" && (e.step === "working" || e.step === "judging") ? e.step : null;
export const workSays = (step: WorkStep): string => WORK_STEPS[step];

/** What such a run does now, in one sentence. */
export function agentNow(w: AgentWork, wait?: KitWaits): string {
  if (wait) return wait.line;
  // Where it happens on the customer's own machine, the answer says so beside it (run-own.ts).
  if (w.kit) return w.look_until ? "The kit waits for its last start." : "Your kit is made. It waits for its last start on a fresh GPU.";
  const handed = w.submissions ?? 0;
  if (w.state === "starting") return begun(w) ? "A new machine is starting. The work so far is kept." : "A machine is starting and loading the model.";
  if (w.state === "measuring") return begun(w) ? "The original is being measured again on the new machine." : "The original's own time is being measured.";
  if (w.state === "working") return handed > 0 ? "Our agent works on the next version." : WORK_STEPS.working;
  if (w.state === "judging") return handed > 0 ? `Version ${n(handed)}${w.submissions_most !== null ? ` of ${n(w.submissions_most)}` : ""} is being checked.` : WORK_STEPS.judging;
  if (w.state === "packing") return "The kit is being made and checked.";
  return w.state === "done" ? "Writing up the result" : "Working";
}

/** Measured step times come from run-usual.ts. A check's limit is no estimate. */
export function agentLasts(w: AgentWork): string | null {
  return !w.kit && w.state === "judging" ? "We measure it beside yours, on a machine of its own." : null;
}

/**
 * The original's own time for one whole answer, with the load it was measured at (`load`), as RightNow says it. An older
 * answer does not say it: then the load of the order's own target (`open`) stands. A load that is not known is not said.
 */
export function originalSays(ms: number | null, open: number | null, load?: number, beside?: AgentGain["beside"]): string | null {
  const count = load ?? open;
  return ms === null ? null : `${timeWords(ms)} for one whole answer${count === null ? "" : `, ${measuredLoad(count, beside)}`}`;
}

/** The figures while it works. The order gives a fallback count, never the unit. */
export function agentRows(w: AgentWork, open: number | null, beside?: AgentGain["beside"]): [string, string | null][] {
  return [
    ["tries", w.tries === null ? null : n(w.tries)],
    ["work", w.minutes === null ? null : `${n(w.minutes)} min${w.minutes_most !== null ? ` of at most ${n(w.minutes_most)}` : ""}`],
    // The count belongs to the check that runs now, never to an earlier one.
    ["asked", w.kit || w.state !== "judging" || w.asked === null ? null : `${n(w.asked)}${w.ask_most !== null ? ` of ${n(w.ask_most)}` : ""} requests`],
    ["original", originalSays(w.original_ms, open, w.original_load, beside)],
  ];
}

const OUTCOME_WORDS: Readonly<Record<AgentVersion["outcome"] & string, string>> = {
  kept: "passed the checks", not_faster: "not faster", different_answers: "answers did not pass", cannot_ship: "gave no kit", stopped: "did not run on a fresh machine", not_checked: "could not be checked", checking: "being checked now",
};
/** The kit's last start checks no new version. Only one open version can be identified with it. */
export const versionRows = (w: AgentWork, ended: boolean): [string, string | null][] => {
  // A figure never stands without its word, so nobody takes one that was only seen for one that is proven.
  const fast = ({ speed: s, best }: AgentVersion): string => (s ? `, ${timesFast(s.times)}, ${s.word}` : "") + (best ? ". The best one" : "");
  const versions = w.versions ?? [], made = !ended && w.kit && versions.filter(v => v.outcome === "checking").length === 1;
  return versions
    .filter(v => v.outcome === "checking" ? !ended && (!w.kit || made) : v.outcome !== null || !w.kit).map(v => [`version ${v.n}`,
      made && v.outcome === "checking" ? "made, its last start runs" : `${v.no_kit?.line ?? (v.outcome === null ? "checked" : OUTCOME_WORDS[v.outcome])}${v.asked ? `${v.no_kit ? " " : ", "}${n(v.asked)} requests asked${v.outside ? `, ${n(v.outside)} outside the rule` : ""}` : ""}${fast(v)}`]);
};

const BESIDE_WORDS: Readonly<Record<NonNullable<AgentGain["beside"]>, string>> = { library: "Checked on a fresh machine, against your model in its own library, with the best settings that we found for it.", engine: "Checked on a fresh machine, against a tuned serving engine.", as_it_comes: "Checked on a fresh machine. Compared with your model as it comes." };
const besideSays = (beside: AgentGain["beside"]): string => (beside === undefined ? "Checked on a fresh machine. The run's page says what it was measured against." : BESIDE_WORDS[beside]);
/** The same gain of a run on the person's own GPU: where it stands beside the library, it says which computers it holds on. */
export const gainOnTheirs = (g: AgentGain): AgentGain => (g.beside === "library" || g.beside === "as_it_comes" ? { ...g, holds_on: HOLDS_ON } : g);
/** The gain in words for an agent to say, with its load and what it was measured beside. */
export const agentGainSays = (g: AgentGain): string => `${gainSentence(g.times_at_least, g.load, true, g.beside)}. ${g.holds_on ? `${HOLDS_ON_SAYS} ` : ""}${besideSays(g.beside)}${g.measured_call ? ` ${measuredCallSays(g)}` : ""}`;
/** A gain never stands without what it was measured beside. A row without a name goes on with the one above it. `counted`: the check's own count of the answers stands beside it, and says it alone. */
export const agentGainRows = (g: AgentGain, inputs?: readonly KitInput[], counted = false, lead = ""): [string, string | null][] => [
  ["gain", `at least ${timesAt(g.times_at_least, g.load, g.beside)}`],
  ["", measuredCallSays(g, lead)],
  ["", g.holds_on ? HOLDS_ON_SAYS : null],
  // Two rows for one sentence, so that it stays inside a narrow terminal.
  ...besideSays(g.beside).split(/(?<=library,) /).map((part): [string, string] => ["", part]),
  ["", inputs?.length ? kitInputsSaid(inputs) : null],
  ["", counted ? null : "Answers passed the check."],
  ["middle", g.times_middle === null ? null : `${timesFast(g.times_middle)}, the middle measurement`],
];

/** How an end without a kept version reads: its short word, why, and what comes next, or null where the reason says that itself. `nextFirst`: next stands before why, as on the run page. */
export interface EndWords { head: string; line: string; next: string | null; nextFirst?: true; face?: true; unpacked?: true; untried?: true; /** Every version was checked and simply not enough: a figure above 1 beside it takes the judge's own rule with it. */ counts?: true }
/** After a finished comparison that found nothing faster. The same run again would find the same, so it names what can change the answer. */
export const TRY_ANOTHER = "To go further: another goal, more requests at once, or another GPU type.";
/** On the person's own GPUs, where the answers were held to Identical: the other rule is what can change the result. */
export const OTHER_RULE = "This run held the answers to Identical. As accurate as the original leaves more room for speed.";
export const OTHER = "To go further, start a run with another model or other GPUs.";
/** Whether it can start right now is the order page's to say: some ends hold the next start for a while. */
export const SAME = "Open the same setup again on the order page. It says when it can start.";
/** After a time limit the same run ends in the same way, and a higher At most makes no run longer. */
const SAME_LIMIT = "The same run would reach the same limit. A smaller model takes less time.";
const SAME_LIMIT_SHARED = "The same run would reach the same limit. Fewer requests at once or a smaller model take less time.";
/** The head of an end where nobody looked to the end: it never says what a search would have found. */
const ENDED = "Ended", OUR_SIDE = "Stopped on our side";
export const NOTHING_PASSED = "No faster version passed the checks.";
/** The exam did not pass the last version. How near to exact its answers were, or how fast it was, this read does not know, and no word may say it. */
export const CHECK_NOT_PASSED: EndWords = { head: "No version passed", line: "The last version we checked did not pass our accuracy check.", next: TRY_ANOTHER, nextFirst: true };
const NONE: EndWords = { head: "No faster version found", line: NOTHING_PASSED, next: TRY_ANOTHER, nextFirst: true };
/** The same end where nothing was tried: it says nothing of the model, so no other model is offered. */
export const UNTRIED: EndWords = { untried: true, head: ENDED, line: "RightNow's engine ended before it tried a faster version. This says nothing about your model.", next: SAME };
/** A version was faster in the checks, and only its kit could not be made: never read as "nothing was faster". */
export const UNPACKED_LINE = "A version was faster in our checks, but no kit of it passed";
export const UNPACKED: EndWords = { unpacked: true, head: "No kit this time", line: `${UNPACKED_LINE} our last check.`, next: TRY_ANOTHER, nextFirst: true };
/** Only the run's own count of zero says it, with nothing beside it that names a version. A count that was not sent says nothing. */
export const nothingTried = (live: { tries?: readonly unknown[]; tried?: unknown; agent_work?: AgentWork | null } | null | undefined, tries?: number): boolean => {
  const w = live?.agent_work, why = w?.why;
  return (w?.tries ?? tries) === 0 && (tries === undefined || tries === 0) && !w?.submissions && !w?.versions?.length && !why?.tried?.length && !why?.kinds?.length && !why?.best && !live?.tries?.length && !live?.tried;
};
const END_WORDS: Readonly<Record<Exclude<AgentEnd, "kept">, EndWords>> = {
  settings_only: { head: "Gain from settings", line: "The gain comes from settings alone, so there is no kit. New versions added nothing to it.", next: OTHER, counts: true },
  no_gain: { ...NONE, counts: true },
  different_answers: CHECK_NOT_PASSED,
  cannot_ship: NONE,
  out_of_money: { head: "At most reached", line: "This run reached its At most before it could confirm a gain.", next: "To go further, start a new run with a higher At most." },
  out_of_time: { head: "Limit reached", line: "This run reached its time limit before it could confirm a gain.", next: SAME_LIMIT },
  stock_not_repeatable: { head: ENDED, line: "The original does not give the same answer twice, so identical answers cannot be checked.", next: "On a new run you can choose answers as accurate as the original instead." },
  answers_too_alike: { head: OUR_SIDE, line: "Our test requests could not tell a wrong answer from a right one. The fault is ours.", next: OTHER },
  brain_refused: { head: OUR_SIDE, line: "Our agent could not do this work. The fault is ours.", next: OTHER },
  machine_full: { head: "Machine full", line: "Your agent filled its machine before a version passed the checks.", next: "On a new run, let your agent keep less on its machine." },
  our_fault: { head: OUR_SIDE, line: "The fault is ours. Nothing you chose caused it.", next: SAME },
  // A gain was found. It is never a fault and never "no gain": the sentence under the head says how much it is.
  gain_no_kit: { head: "No kit this time", line: "This run brings no kit.", next: TRY_ANOTHER, nextFirst: true },
  no_room: { head: ENDED, line: "This model already runs close to the most this GPU can do.", next: OTHER },
  // The owner of a private model took back part of what a run may see, while it worked. What that cost stands in the amounts alone.
  access_narrowed: { head: ENDED, line: "We may see less of this model now than the run needs, so it ended.", next: "On a new run, choose again what we may see of this model." },
  // The work never began, so nothing may say that it did not finish.
  cannot_start: { head: "Could not run", line: "This model could not run on this GPU.", next: OTHER },
};
/** Every heading of an end, for a list that is asked for one of them. */
export const AGENT_HEADS: readonly string[] = [NONE, UNPACKED, ...Object.values(END_WORDS)].map((end) => end.head);
/** The run page's own sentences for each reason. The limit's says no figure either. */
const CANNOT_START_WORDS: Readonly<Record<KnownStart, Pick<EndWords, "line" | "next">>> = {
  not_public: GATED.unread,
  unsafe_weights: { line: "We found no .safetensors weights in this model that a run can open.", next: "Try a copy that has them if the maker has one, or another model." },
  own_code: { line: "This model needs code from its own repository, and we do not run such code.", next: "Try a model that loads without it." },
  bad_files: { line: "The files of this model are not complete, or do not belong together.", next: "Try another revision or another model." },
  chip_not_here: { line: "We have no machine with this GPU.", next: "Choose another GPU for a new run." },
  many_chips: { line: "A run works on one GPU today.", next: "Choose one GPU for a new run." },
  does_not_fit: { line: "This GPU cannot hold this model with all its requests at once.", next: "Choose a larger GPU, fewer requests at once, or a smaller model." },
  too_short: { line: "The prompts and answers of this run are longer than this model can take.", next: "Try a model that takes longer texts." },
  too_slow: { line: "One request takes too long for a fair test on this GPU.", next: "Try fewer requests at once, or a smaller model." },
  no_money: { line: "Your limit was too low for this model on this GPU.", next: "To go further, start a new run with a higher At most." },
  makers_form: { line: "This model's files are in their maker's own format, which the standard library cannot read.", next: "Choose the version in the standard Hugging Face format if its maker has one." },
  no_such_length: { line: "We have no test texts as long as your shortest request.", next: "Lower the shortest length, or leave it open." },
  not_understood: { line: "The standard library does not know every part of this model, so a run could not measure it.", next: "Choose another version of the model, or one without its own code." },
  one_size: { line: "This model takes inputs of many sizes, and a kit holds one size.", next: "Try a model that brings every input to one size." },
  first_look: { line: "Our first look at this model took too long. Nothing ran on your GPU.", next: "Try a smaller model." },
  // That nobody was charged stands beside the money, from this run's own figures.
  fastest_settings: { line: "We could not measure this one. The original's fastest settings take too long to start for our test, so we could not have told you what our kernels add.", next: "Try another model." },
  line_too_slow: { line: "Your connection was too slow for the test files.", next: "Use a cable or a faster connection for a new run." },
  inputs_not_offered: { line: "This model needs an input that this order did not cover.", next: "Try another model." },
};
/** Whether a check of the same model on the same GPUs is the way on after each reason. Where the model or the GPU was the reason, that check would end where this run did. */
const SAME_CHECK: Readonly<Record<KnownStart, boolean>> = {
  not_public: false, unsafe_weights: false, own_code: false, bad_files: false, chip_not_here: false, many_chips: false, does_not_fit: false,
  too_short: false, too_slow: true, no_money: true, makers_form: false, no_such_length: true, not_understood: false, one_size: false, first_look: false, fastest_settings: false,
  line_too_slow: true, inputs_not_offered: false,
};
/** An end after which only another model, another version of it or another GPU goes on. */
export const needsAnother = (d: { agent_end?: AgentEnd; agent_end_why?: CannotStart }): boolean =>
  d.agent_end === "cannot_start" && !(d.agent_end_why && d.agent_end_why !== "unknown" && SAME_CHECK[d.agent_end_why]);
type Cost = { charged_cents?: number | null } | null;
interface Ended { id?: string; state?: string; end_reason?: string; own_end_why?: string; own_run?: { end_why?: string }; answers_held?: { asked: number }; agent_end?: AgentEnd; /** Beside `our_fault` alone: our test files did not reach the person's own computer in time, so nobody is at fault. */ slow_line?: true; agent_gain?: AgentGain | null; agent_end_why?: CannotStart; end_name?: string; one_job?: { cost?: Cost } | null; tries?: number;
  live?: { no_gain_why?: string | null; no_faster_version?: true; tries?: readonly unknown[]; agent_work?: AgentWork | null; money?: Cost; target?: { at_load: number } | null } | null }
/** RightNow names it, or its own list of the versions does: one that was kept, or one that a check asked requests and no kit could be made of. The name stands before the agent's own end, whatever that was: a proven version whose finished kit fell can have any. A gain without a kit has words of its own. */
export const fasterUnpacked = (d: Ended): boolean => (d.end_name === "no_kit" && d.agent_end !== undefined && d.agent_end !== "gain_no_kit" && d.agent_end !== "kept") || (d.agent_end === "cannot_ship" || d.agent_end === "out_of_time") &&
  (d.end_name === "no_kit" || d.live?.agent_work?.versions?.some(v => v.outcome === "kept" || (v.outcome === "cannot_ship" && v.asked !== null)) === true);
/** This run's own figures say that nothing was charged. Without any, nothing is known. */
const chargedNothing = (d: Ended): boolean => {
  const said = [d.live?.money?.charged_cents, d.one_job?.cost?.charged_cents].filter(x => x != null);
  return said.length > 0 && said.every(x => x === 0);
};
/** The page's own words for it. That everything came back stands beside the money. */
const SLOW_LINE: EndWords = { head: "Stopped before the end", line: "Your connection was too slow for the test files, so this run could not be finished.", next: "You can start the same run again on a faster connection." };
/** That word is read only beside the end that it explains. */
export const readSlowLine = (b: Record<string, unknown>, end: AgentEnd | null | undefined): true | undefined => (end === "our_fault" && b.slow_line === true ? true : undefined);
/** The first sentence under the head of a gain that has no kit. Without a figure it names none. */
function gainMeasured(g: AgentGain | null | undefined, call?: AgentGain["measured_call"]): string {
  const speed = g ? `We measured your model at least ${timesFast(g.times_at_least)}${g.load === undefined ? "" : `, ${measuredLoad(g.load, g.beside)}`}.` : "This run confirmed a gain.";
  return [speed, measuredCallSays(g ?? { measured_call: call }), g?.holds_on && HOLDS_ON_SAYS].filter(Boolean).join(" ");
}
const needsCents = (d: Pick<Ended, "agent_end_why" | "live">): number | undefined => d.agent_end_why === "no_money" ? d.live?.agent_work?.needs_cents : undefined;
/** The least that such a run needs, where a shared sentence says only that the limit was too low. */
export const leastSays = (d: Pick<Ended, "agent_end_why" | "live">): string | null => { const needs = needsCents(d); return needs === undefined ? null : `For this model on this GPU, At most has to be at least ${usd(needs)}.`; };
/** The order decides the outcome. A buyer's limit is a completed search up to that limit.
 * Neither wording nor the presence of a shared sentence changes a result. */
export function assessment(d: Ended) {
  const kind = d.agent_end && END_KIND[d.agent_end], why = d.end_reason ?? d.live?.no_gain_why;
  const zero = nothingTried(d.live, d.tries), machine = d.own_run?.end_why;
  const untested = !!d.own_end_why || (!!machine && ["answers_alike", "nothing_measured", "inputs_not_offered"].includes(machine)) ||
    d.end_reason === "nothing_judged" || d.live?.no_gain_why === "nothing_judged" || d.end_name === "nothing_tested" || zero;
  // A machine can be returned after the order has reached its own verdict.
  const finished = kind === "compared" || (!kind && (why === "answers_changed" || (!why && (d.live?.no_faster_version || d.answers_held))));
  const namedNoGain = d.state === "no_gain" && d.end_name === "no_gain" && !!machine && machine !== "unknown" && machine !== "finished";
  const own = (namedNoGain || (machine === "stopped" && finished && !untested)) ? undefined : machine;
  // Older orders can name the interruption on the machine alone.
  const interrupted = own && own !== "unknown" && !["finished", "answers_alike", "nothing_measured", "inputs_not_offered", "gain_too_large", "call_not_shown"].includes(own);
  const cut = d.state === "no_gain" && (kind === "gain_no_kit" || (kind !== "limit" &&
    (["stopped", "cancelled", "ours", "before_end", "could_not_run"].includes(d.end_name ?? "") || !!interrupted)));
  const unpacked = fasterUnpacked(d);
  const compared = !untested && !cut && !unpacked && d.end_name !== "no_kit" && (!own || own === "finished") &&
    (kind === "compared" || (!kind && d.state === "no_gain" && (finished || (!why && d.end_name === "no_gain"))));
  return { cut, zero, untested, compared: !!compared, unpacked, kind, namedNoGain };
}
export const endWords = (d: Ended, call?: AgentGain["measured_call"]): EndWords | null => {
  if (!d.agent_end && d.own_run && d.live && !d.end_reason && !d.live.no_gain_why) {
    const result = assessment(d);
    if (result.namedNoGain && result.compared) return END_WORDS.no_gain;
  }
  if (d.agent_end === undefined) return d.state === "no_gain" && d.end_name === "settings" && !assessment(d).untested ? END_WORDS.settings_only : null;
  if (d.agent_end === "kept") return null;
  if (d.slow_line) return SLOW_LINE;
  // Fewer requests at once are advice only where RightNow says that there was more than one.
  const shared = d.agent_end === "out_of_time" && (d.live?.agent_work?.original_load ?? d.live?.target?.at_load ?? 1) > 1;
  // Whose side it was on stands only where nobody paid for it, and never where the run's own time was over.
  const result = assessment(d);
  if (result.unpacked) {
    const work = d.live?.agent_work;
    const failed = work?.versions?.some(v => v.outcome === "stopped");
    const line = failed ? `${UNPACKED_LINE} its last start.` : UNPACKED.line;
    return d.agent_end === "out_of_time" ? { ...UNPACKED, line, next: shared ? SAME_LIMIT_SHARED : SAME_LIMIT }
      : { ...UNPACKED, line: chargedNothing(d) ? `${line} That is on our side.` : line };
  }
  if (d.agent_end === "gain_no_kit") return { ...END_WORDS.gain_no_kit, line: `${gainMeasured(d.agent_gain, call)} ${END_WORDS.gain_no_kit.line}` };
  if (result.kind === "settings" && result.untested) return { ...END_WORDS.settings_only, line: "The gain comes from settings alone, so there is no kit." };
  if (result.kind === "compared" && !result.compared) {
    if (d.own_run?.end_why === "unknown") return { head: ENDED, line: endOnPage(d.id), next: null };
    if (result.cut) return { head: SLOW_LINE.head, line: "This run ended before the comparison was complete.", next: SAME };
    return result.zero ? UNTRIED : { head: ENDED, line: endOnPage(d.id), next: null };
  }
  if (d.agent_end_why === "unknown") return { head: END_WORDS[d.agent_end].head, line: endOnPage(d.id), next: null };
  const needs = needsCents(d);
  return { ...END_WORDS[d.agent_end], ...(shared && { next: SAME_LIMIT_SHARED }), ...(d.agent_end_why && CANNOT_START_WORDS[d.agent_end_why]),
    ...(needs !== undefined && { line: `Your limit is too low for this model on this GPU. It has to be at least ${usd(needs)}.` }) };
};
