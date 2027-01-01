import { span } from "./core/clock.ts";

/**
 * How long the step that runs now usually takes: `live.usual_minutes`, the middle of RightNow's own finished runs, beside
 * how long this step has run so far by the run's own events. Said for the steps that RightNow sends a figure for, and for
 * no other. It is a usual time, never a promise, a limit or a countdown.
 */
export const USUAL_STEPS = ["gpu", "preparing", "measuring"] as const;
export type UsualStep = (typeof USUAL_STEPS)[number];
export type UsualMinutes = Partial<Record<UsualStep, number>>;

/** The step under way: how long it usually takes and how long it has run, each only where it is known. */
export interface StepTime {
  step: UsualStep;
  /** One or two sentences for a person. Absent where RightNow sent no figure for this step. */
  says?: string;
  usual_minutes?: number;
  so_far_minutes?: number;
  longer_than_usual?: boolean;
}

const MINUTES_MAX = 100_000;
export const usualCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= MINUTES_MAX;
export const usualStep = (v: unknown): v is UsualStep => (USUAL_STEPS as readonly unknown[]).includes(v);

/** Each step's figure on its own: one that does not read, or a step not named here, is dropped. */
export function readUsual(v: unknown): UsualMinutes | undefined {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return;
  const o = v as Record<string, unknown>;
  const kept = USUAL_STEPS.filter(step => usualCount(o[step])).map(step => [step, o[step] as number] as const);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

// ---- which step runs, and since when.

/** What the events so far say. `upto` is the newest event's time: of two readings the later one counts. */
export interface StepSeen {
  step: UsualStep | null;
  at: number | null;
  upto: number;
}
export const NO_STEP: StepSeen = { step: null, at: null, upto: -Infinity };

interface StepEvent {
  source: string | null;
  stage: string | null;
  step: string | null;
  status: string | null;
}

/** The steps of the run host that belong to none of the three. */
const HOST_OTHER: readonly (string | null)[] = ["leased", "fetching_weights", "finishing", "host_ended"];
const LATER: readonly (string | null)[] = ["queued", "kernel_work", "serving_setup", "confirming", "packaging", "done"];

/** The step an event starts, one that it shows without its start, null for none of the three, undefined where it says nothing. */
function moved(e: StepEvent): { step: UsualStep; starts: boolean } | null | undefined {
  const host = e.source === "host";
  // A fact about the target stands in whatever stage it was found.
  if (e.step === "target_beyond") return undefined;
  if (host && e.step === "gpu_starting") return { step: "gpu", starts: true };
  if (host && e.step === "gpu_running") return { step: "preparing", starts: true };
  if (host && HOST_OTHER.includes(e.step)) return null;
  if (LATER.includes(e.stage)) return null;
  // The original is measured from the finished plan on, or from the word of the agent that does it.
  if (!host && e.step === "run_planned" && e.status === "done") return { step: "measuring", starts: true };
  if (!host && e.step === "stock_answers_recorded" && (e.status === "done" || e.status === "skipped")) return null;
  if (e.stage === "measuring_stock") return { step: "measuring", starts: host };
  // The agent's own "starting" covers the wait for a GPU and the preparing alike, so it moves nothing.
  return !host && e.stage === "preparing" ? { step: "preparing", starts: false } : undefined;
}

/** The next event, oldest first. `at` is its time in milliseconds, null where it did not read. */
export function nextStepSeen(seen: StepSeen, e: StepEvent, at: number | null): StepSeen {
  const upto = at !== null && at > seen.upto ? at : seen.upto, to = moved(e);
  // Without its start an event names a step only where none before it was read: a late one never brings back a step that is over.
  if (to === undefined || (to !== null && !to.starts && seen.upto !== -Infinity && (seen.step === null || USUAL_STEPS.indexOf(to.step) < USUAL_STEPS.indexOf(seen.step)))) return { ...seen, upto };
  if (to === null) return { ...NO_STEP, upto };
  return to.step === seen.step && (seen.at !== null || !to.starts) ? { ...seen, upto } : { step: to.step, at: to.starts ? at : null, upto };
}

/** Of two readings of one attempt the later one, with the start that only the other one knows. */
export function laterSeen(a: StepSeen, b: StepSeen | undefined): StepSeen {
  if (!b) return a;
  const [old, late] = b.upto > a.upto ? [a, b] : [b, a];
  return late.step !== null && late.step === old.step && late.at === null ? { ...late, at: old.at } : late;
}

/** The step that the run's page names, with what the events know of its start. The page's "starting" is told apart by the events alone. */
export function stepOfPage(now: string | null, seen: StepSeen | undefined): { step: UsualStep; at: number | null } | null {
  const step = now === "waiting_for_gpu" ? "gpu" : now === "preparing" ? "preparing" : now === "measuring_stock" ? "measuring"
    : now === "starting" && seen && seen.step !== "measuring" ? seen.step : null;
  return step === null ? null : { step, at: seen?.step === step ? seen.at : null };
}

// ---- the words.

const PHRASE: Readonly<Record<UsualStep, string>> = { gpu: "Waiting for a GPU", preparing: "Preparing", measuring: "Measuring the original" };
export const usualPhrase = (step: UsualStep): string => PHRASE[step];
const HOURS_FROM = 120;
export const minutesWords = (n: number): string => (n >= HOURS_FROM ? span(n * 60) : `${n} ${n === 1 ? "minute" : "minutes"}`);
const about = (usual: number): string => `sually about ${minutesWords(usual)}`;
export const LONGER = "onger than usual, nothing for you to do";
/** So many minutes may a step bring nothing new: 30, or twice the time that it usually takes, where that is longer. */
export const quietAfter = (usual = 0): number => Math.max(30, 2 * usual);
/** After that nobody here knows any more that there is nothing to do. */
const longer = (usual: number, ran: number | undefined): string => ran !== undefined && ran > quietAfter(usual) ? "onger than usual" : LONGER;

/** What a person reads of it, one sentence a line, each within 78 columns. */
export function stepSays(t: Pick<StepTime, "step" | "usual_minutes" | "so_far_minutes" | "longer_than_usual">): string[] {
  const { usual_minutes: usual, so_far_minutes: ran } = t;
  if (usual === undefined) return [];
  const so = !ran ? "" : `, ${usual < HOURS_FROM && ran < HOURS_FROM ? ran : span(ran * 60)} so far`;
  return [`${PHRASE[t.step]}. U${about(usual)}${so}.`, ...(t.longer_than_usual ? [`L${longer(usual, ran)}.`] : [])];
}

/** The time of a step that runs, or null where there is nothing to say of it. A start in the future is no start. */
export function stepTimeOf(at: { step: UsualStep; at: number | null } | null, usual: UsualMinutes | undefined, now: number): StepTime | null {
  if (at === null) return null;
  const ran = at.at === null || now < at.at ? undefined : Math.floor((now - at.at) / 60_000), most = usual?.[at.step];
  if (ran === undefined && most === undefined) return null;
  const time = { step: at.step, ...(most !== undefined && { usual_minutes: most }), ...(ran !== undefined && { so_far_minutes: ran }),
    ...(most !== undefined && ran !== undefined && { longer_than_usual: ran > most }) };
  const says = stepSays(time).join(" ");
  return { ...time, ...(says && { says }) };
}

/** The same out of an event of this CLI, for MCP: its closed members alone, and its words made again here. */
export function readStepTime(v: unknown): StepTime | null {
  if (typeof v !== "object" || v === null) return null;
  const { step, usual_minutes: usual, so_far_minutes: ran, longer_than_usual: longer } = v as Record<string, unknown>;
  if (!usualStep(step) || !usualCount(usual)) return null;
  return { step, usual_minutes: usual, ...((ran === 0 || usualCount(ran)) && { so_far_minutes: ran }), ...(longer === true && { longer_than_usual: true }) };
}

/** The end of the one line that moves while somebody waits: how long the step has run, then how long it usually takes. */
export function stepLive(at: { step: UsualStep; at: number | null }, time: StepTime, now: number): string[] {
  const { usual_minutes: usual, so_far_minutes: ran } = time;
  if (usual === undefined) return [];
  if (ran === undefined) return [`u${about(usual)}`];
  return time.longer_than_usual ? [span(ran * 60), `l${longer(usual, ran)}`] : [span(Math.round((now - at.at!) / 1_000)), `u${about(usual)}`];
}

/** What an agent does with it: its person hears it once a step, and once more when it takes longer than usual. */
export const stepAdvice = (time: StepTime): string | null => time.says === undefined ? null
  : `Tell the person once, in this step: ${time.says} Say nothing more until ` +
    (time.longer_than_usual ? "the step changes or the run needs them." : "the step changes, takes longer than usual or the run needs them.");
