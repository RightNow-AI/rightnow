/**
 * What happened last in a run in which RightNow's agent writes the versions, as closed words: `agent_events` of the order
 * and of its events read, at most five, the oldest first, each with the number that it is told by. And how long that run has
 * been quiet: `sign` of the live view, the last sign of life of what works on it.
 *
 * The sentences are the run page's own, word for word. A word that this version does not know is dropped, and never a
 * figure is said: what a version is worth is the judge's to say, at the end.
 */
import { realClock, shortTime } from "./core/clock.ts";
import { utcWords } from "./one-job.ts";
import { quietAfter, type UsualMinutes } from "./run-usual.ts";

const SAID = {
  original_measured: "The original was measured.",
  version_faster: "A new version beat every earlier one, and its answers hold. Not yet judged.",
  version_slower: "A version was not faster and was put aside.",
  version_differs: "A version gave answers outside your rule and was dropped.",
  version_broke: "A version did not run and was dropped.",
  found_early: "An early check found a fault in a version. It goes back to be mended.",
  measures_again: "Measuring again, in case your computer was busy.",
  found_slow: "Faster at first, not when measured again. Its answers were right.",
  packed: "The kit is packed.",
} as const;
export type SaidWord = keyof typeof SAID;
/** One of them. `n` grows with each: whoever was told that one has heard every one up to it. `says` is our own sentence, never RightNow's text. */
export interface RunSaid { n: number; at: string; word: SaidWord; says: string }
/**
 * When RightNow's side last moved a run that works. `still`: it stands since then, by RightNow's own rows, and somebody looks at
 * it. `free`: nothing is charged for that time.
 */
export interface RunSign { last_at: string; still?: true; free?: true }

/** The most of them that one answer brings. */
export const SAID_MOST = 5;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?Z$/;
const timeOf = (v: unknown): string | null => (typeof v === "string" && TIME.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** The list, or undefined where the answer has none. A row without a number, an hour or a word of ours is dropped, and so is one that does not stand after the row before it. */
export function readSaid(v: unknown): RunSaid[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: RunSaid[] = [];
  for (const row of v.slice(-SAID_MOST)) {
    const o = obj(row), n = o?.n, at = timeOf(o?.at), word = o?.word;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= (out.at(-1)?.n ?? 0) || at === null || typeof word !== "string" || !Object.hasOwn(SAID, word)) continue;
    out.push({ n, at, word: word as SaidWord, says: SAID[word as SaidWord] });
  }
  return out;
}

/** The ones that came after the last one told. */
export const saidSince = (list: readonly RunSaid[] | undefined, heard: number): RunSaid[] => (list ?? []).filter(e => e.n > heard);

/** Its sign, or null. A form that is not the one we know says nothing: nobody is told that a run is silent on a guess. */
export function readSign(v: unknown): RunSign | null {
  const o = obj(v), last_at = timeOf(o?.last_at);
  if (o === null || last_at === null || (o.still !== undefined && o.still !== true)) return null;
  // That a time costs nothing is taken from the plain word alone, beside the word that the run stands.
  return { last_at, ...(o.still === true && { still: true as const, ...(o.free === true && { free: true as const }) }) };
}

/** A timestamp alone never says that a run has fallen silent. Reject dates that Date.parse rolls into another day. */
export function readLastSign(v: unknown): string | undefined {
  const at = timeOf(v);
  if (!at) return;
  const ms = Date.parse(at);
  return ms <= realClock.now() && new Date(ms).toISOString().startsWith(at.slice(0, 16)) ? at : undefined;
}

/** What does not come from a try: the original's own time, and the kit. */
const NO_TRY: readonly SaidWord[] = ["original_measured", "packed"];
const MINUTE = 60_000;
/** From when on a try is some minutes old, and how fresh the sign of life has to be for the agent to be at work. The run page's own two. */
const TRY_IS_OLD = 5 * MINUTE, HEARD_LATELY = 10 * MINUTE;

const ago = (ms: number): string => {
  const minutes = Math.floor(ms / MINUTE), hours = Math.floor(minutes / 60);
  if (minutes < 1) return "less than a minute ago";
  if (minutes === 1) return "1 minute ago";
  return hours > 0 ? `${hours} ${hours === 1 ? "hour" : "hours"} ago` : `${minutes} minutes ago`;
};

/** What a run's answer says of the last time that something moved in it (run-live.ts RunLive). */
export interface QuietView {
  phase: string | null;
  now: string | null;
  started_at: string | null;
  updated_at: string | null;
  stop: { requested_at: string | null };
  sign?: RunSign;
  last_sign_at?: string;
  usual_minutes?: UsualMinutes;
  agent_work?: { state: string | null; kit?: unknown };
}
/** Since when nothing moved. `ours`: RightNow's own word that its side stands. `free`: nothing is charged for that time. */
export interface Quiet { since: string; ours?: true; free?: true }

/** The steps that end by themselves within minutes. A version that is written takes as long as it takes, so there RightNow's own sign alone is asked. */
const SHORT_STEPS: readonly (string | null)[] = ["starting", "waiting_for_gpu", "preparing", "measuring", "measuring_stock"];

/**
 * THE ONE RULE for a run that stands: whoever says what a run does now asks here first. While it holds, no line says that the
 * run goes on, what it does just then, or that nobody has to do anything. `heard`: the hours of what else came of it. That a
 * time costs nothing is RightNow's own word alone (`free`): what of that run was still under way then, only it can see.
 */
export function quietOf(live: QuietView | null | undefined, heard: readonly (string | number | null | undefined)[], now: number): Quiet | null {
  if (live?.phase !== "running" || live.stop.requested_at !== null) return null;
  const sign = live.sign, work = live.agent_work;
  if (sign?.still) return { since: sign.last_at, ours: true, ...(sign.free && { free: true as const }) };
  const step = work ? work.state : live.now;
  if (work?.kit || (!sign && !SHORT_STEPS.includes(step))) return null;
  const at = Math.max(...[live.started_at, live.updated_at, sign?.last_at, live.last_sign_at, ...heard].map(x => (typeof x === "string" ? Date.parse(x) : x ?? NaN)).filter(Number.isFinite));
  const usual = live.usual_minutes, takes = !SHORT_STEPS.includes(step) ? 0 : (step === "measuring" || step === "measuring_stock" ? usual?.measuring : Math.max(usual?.gpu ?? 0, usual?.preparing ?? 0)) ?? 0;
  return Number.isFinite(at) && now - at > quietAfter(takes) * MINUTE ? { since: new Date(at).toISOString() } : null;
}

/** It in words, one entry a line, in the reader's own time or, for an agent's data, in UTC. None while the run moves. */
export function quietLines(quiet: Quiet | null, now: number, hour: "here" | "utc" = "here"): string[] {
  if (!quiet || !Number.isFinite(Date.parse(quiet.since))) return [];
  const since = hour === "utc" ? utcWords(quiet.since) : shortTime(Date.parse(quiet.since), now);
  return quiet.ours ? [`Nothing has moved since ${since}.`, `We look at it${quiet.free ? "; you pay nothing for this time" : ""}.`] : [`No news from this run since ${since}.`];
}
/** The same as one text, or null. */
export const quietSays = (quiet: Quiet | null, now: number, hour: "here" | "utc" = "here"): string | null => quietLines(quiet, now, hour).join(" ") || null;

/** A paid run whose computer is ready, while every place at RightNow is taken. The run's read and the lending window say the same. */
export const PLACE_SAYS = "Your computer is ready. The run starts by itself when a place comes free.";
/** Whether RightNow's own read of a run says so. For the window that lends the computer, which knows nothing else of the order. */
export function waitsForPlace(b: { runs_on?: unknown; own_run?: unknown }): boolean {
  const own = b.own_run as { state?: unknown; waits_for_place?: unknown } | null | undefined;
  return b.runs_on === "theirs" && typeof own === "object" && (own?.state === "idle" || own?.state === "waiting") && own.waits_for_place === true;
}

/** A fresh sign counts only while the last event is a try that has stood for five minutes. */
export function workingSays(lastSign: string | undefined, last: RunSaid | undefined, now: number): string | null {
  if (!lastSign || !last || NO_TRY.includes(last.word) || last.word === "measures_again") return null;
  const since = now - Date.parse(lastSign);
  return now - Date.parse(last.at) >= TRY_IS_OLD && since >= 0 && since < HEARD_LATELY
    ? `The agent is working on its next version. Last sign ${ago(since)}.` : null;
}

/** Older replies with only sign keep the age of the try. */
export function thinksSays(sign: RunSign | undefined, said: readonly RunSaid[] | undefined, now: number): string | null {
  const last = said?.findLast(e => !NO_TRY.includes(e.word));
  // While it measures once more it does not think, and that is no try of its own.
  if (said?.at(-1)?.word === "measures_again") return null;
  if (!sign || sign.still || !last || now - Date.parse(sign.last_at) > HEARD_LATELY) return null;
  const age = now - Date.parse(last.at);
  return age > TRY_IS_OLD ? `Our agent is thinking about its next version. Last try ${ago(age)}.` : null;
}
