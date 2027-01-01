import { ownNeeds } from "../own/able.ts";
import { ownLine } from "../own/road.ts";
import { shortTime, span, whenHere } from "./clock.ts";
import { CliError } from "./errors.ts";

/**
 * Where a new version starts first. Said only where RightNow's own answer shows that it rents this kind of GPU: on any other
 * the first start is on their computer, and the question there says so.
 */
export const FIRST_THERE = "Each new version starts on a GPU of the same kind that we rent first.";
/** Before the first grant a paid run can end in minutes. */
/** Set by a release that carries no run on own GPUs (own/road.ts): it says nothing of that road. */
declare const OWN_ROAD_LEFT_OUT: true | undefined;
export const AGAIN_SOON = typeof OWN_ROAD_LEFT_OUT === "undefined" ? "Run rightnow connect right away with the same GPUs and the same Python." : "";
/** Why an unused offer goes back where the program itself ends it, as after a day without a Start. Without it, whoever ends one counts as the person. */
export const NOBODY_STOPPED = "nobody_stopped";
/** A saved offer alone tells neither window whether the run is still there. */
export class RunEndUnknown extends CliError {}
/** For how many hours a run needs their GPUs whole, by RightNow's own word for this very model: at the longest, and as a rule where that is known. */
export interface CardHours { usual?: number; longest: number }
const half = (v: unknown): v is number => typeof v === "number" && v >= 0.5 && v <= 1000 && Number.isInteger(v * 2);
/** Read whole or not at all. Not there, or in another form: the hours are not known, and nobody guesses them. */
export function readCardHours(v: unknown): CardHours | null {
  const { usual, longest } = (typeof v === "object" && v !== null && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  return !half(longest) ? null : usual === undefined ? { longest } : half(usual) && longest >= usual ? { usual, longest } : null;
}
const hours = (n: number): string => `${n} ${n === 1 ? "hour" : "hours"}`;
/** The same in a row of a card. */
export const hoursRow = (h: CardHours): string => h.usual === undefined || h.usual === h.longest ? `at most ${hours(h.longest)}` : `usually about ${hours(h.usual)}, at most ${h.longest}`;
/** What a run on their own GPUs takes from them, a sentence a line. Said before Start, not only once their computer is lent. */
export const ownTakes = (h: CardHours | null | undefined, by?: string): string[] => ["While the run works, nothing else can use the GPUs you lend, and a model served on them is offline.",
  h ? `${h.usual === undefined || h.usual === h.longest ? `At most ${hours(h.longest)}` : `Usually about ${hours(h.usual)}, at most ${h.longest}`}. Fetching the model and your pauses come on top.` : "That can take some hours.", ...(by ? [lentPressSay(by)] : [])];
export const lentPressSay = (by: string): string => `Press Start by ${whenHere(by)} to use the lent computer.`;
/** What the model takes in, where it writes no text itself: RightNow names it for a run on the person's own GPUs alone. */
export type Reads = "text" | "pictures";
/** Read whole or not at all: one or two of the words, each once. */
export const readReads = (v: unknown): Reads[] | null => Array.isArray(v) && v.length > 0 && new Set(v).size === v.length && v.every(one => one === "text" || one === "pictures") ? v as Reads[] : null;
/** A kit is fast for the lengths it was made for. Said in the open before Pay, with the run's other facts. */
export const KIT_LENGTHS = "Your kit names the text lengths it makes faster. Any other length, and a call that mixes lengths, is answered by your original model: right, but not faster.";
export const kitLengths = (reads: readonly Reads[] | null | undefined, hasKit: boolean): string[] =>
  hasKit && reads?.includes("text") ? [KIT_LENGTHS] : [];
/**
 * Their computer is lent already, and for less time than this run can take. Start would refuse it, so it is said before. It closes nothing.
 * `left_s`: what the lend leaves for the run. Without it no free time of its hours holds the longest piece. `lend_until_utc`: the earliest end that is enough, where an end alone mends it.
 */
export interface LentShort { needs_s: number; left_s?: number; lent_until_utc: string; lend_until_utc?: string }
const seconds = (v: unknown, least: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= least && v <= 3_600_000;
/** A moment in the one form that RightNow writes, or null. A day that no month has is none. */
const second = (v: unknown): number | null => {
  const at = typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v) ? Date.parse(v) : NaN;
  return Number.isFinite(at) && new Date(at).toISOString().replace(".000Z", "Z") === v ? at : null;
};
/** Read whole or not at all. RightNow's own sentence beside it is never read: ours is made from these four alone. */
export function readLentShort(v: unknown): LentShort | null {
  const { needs_s, left_s, lent_until_utc, lend_until_utc } = (typeof v === "object" && v !== null && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const lent = second(lent_until_utc), lend = lend_until_utc === undefined ? undefined : second(lend_until_utc);
  if (!seconds(needs_s, 1) || (left_s !== undefined && (!seconds(left_s, 0) || left_s >= needs_s)) || lent === null || lend === null || (lend !== undefined && (left_s === undefined || lend <= lent))) return null;
  return { needs_s, ...(left_s !== undefined && { left_s: left_s as number }), lent_until_utc: lent_until_utc as string, ...(lend !== undefined && { lend_until_utc: lend_until_utc as string }) };
}
/** The times are the reader's own. The need is rounded up and what is left is rounded down, so nobody lends too short by our words. */
export function lentShortSay(s: LentShort, count = 1, now = Date.now()): string {
  const at = (utc: string): string => shortTime(Date.parse(utc), now), until = at(s.lent_until_utc), minutes = Math.ceil(s.needs_s / 60);
  if (s.left_s === undefined) return `One piece of this run needs ${span(minutes * 60)} in one go. The hours in which your computer is lent leave less than that until ${until}. Lend it for longer hours.`;
  const run = `This run can take up to ${minutes < 60 ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}` : hours(Math.ceil(minutes / 30) / 2)} on your ${count > 1 ? "GPUs" : "GPU"}.`;
  return s.lend_until_utc !== undefined ? `${run} Lend your computer until ${at(s.lend_until_utc)} or later. It is lent until ${until} now.`
    : `${run} Your computer is lent until ${until} now, and that leaves ${s.left_s < 60 ? "no time" : span(Math.floor(s.left_s / 60) * 60)} for it. It has to be lent for longer, or for more hours of the day.`;
}
/** Said with it: whoever only runs connect once more keeps the end that stands. Its command comes from road.ts, so a release that keeps that road shut carries no word of it. */
export const lendLonger = (): string[] => { const line = ownLine(); return line === null ? [] : [`What is lent now never ends later than that. To lend for longer, stop it with ${line} --stop, then run ${line} again.`]; };
/** What their computer has to be, by the rows of this very release. Said before Start: a person on another system learned it from rightnow connect alone. Nothing where a release carries no such row. */
export const lentNeeds = (): string[] => { const says = ownNeeds(); return says === null ? [] : [says]; };
