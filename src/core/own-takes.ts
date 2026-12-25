import { ownNeeds } from "../own/able.ts";

/**
 * Where a new version starts first. Said only where RightNow's own answer shows that it rents this kind of GPU: on any other
 * the first start is on their computer, and the question there says so.
 */
export const FIRST_THERE = "Each new version starts on a GPU of the same kind that we rent first.";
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
export const ownTakes = (h: CardHours | null | undefined): string[] => ["While the run works, nothing else can use the GPUs you lend, and a model served on them is offline.",
  h ? `${h.usual === undefined || h.usual === h.longest ? `At most ${hours(h.longest)}` : `Usually about ${hours(h.usual)}, at most ${h.longest}`}. Fetching the model and your pauses come on top.` : "That can take some hours."];
/** What their computer has to be, by the rows of this very release. Said before Start: a person on another system learned it from rightnow connect alone. Nothing where a release carries no such row. */
export const lentNeeds = (): string[] => { const says = ownNeeds(); return says === null ? [] : [says]; };
