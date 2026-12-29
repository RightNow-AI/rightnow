/**
 * What does start today, beside a no. Two facts of RightNow that are never mixed: the GPUs of the person's own on which this
 * very ask would start now, and what starts today at all, which says nothing of the model that was asked about. Both are read
 * as closed words. No GPU, no model and no maker decides anything here.
 */
import { GPU_KIND, gpuName } from "./one-job.ts";

declare const OWN_ROAD_LEFT_OUT: true | undefined;

/** Far above every GPU type there is: a longer list would be read as none. */
const MOST = 4096, SHOWN = 6;
/** A list in its own form, or null: half a list would be another answer. */
const listOf = (v: unknown, most: number, form: RegExp): string[] | null =>
  Array.isArray(v) && v.length <= most && new Set(v).size === v.length && v.every(k => typeof k === "string" && form.test(k)) ? [...v] as string[] : null;

/** `own_cards_open` of a check: the person's own GPUs on which this very ask would start now, in RightNow's order. */
export const ownCardsOpen = (v: unknown): string[] | null => { const kinds = listOf(v, MOST, GPU_KIND); return kinds?.length ? kinds : null; };

/** The GPUs of each place on which runs start today, by RightNow's own list. No kind of model stands beside them: whether one starts, its own check says. */
export interface StartsNow { readonly starts_today_gpus?: { readonly ours: readonly string[]; readonly theirs: readonly string[] } }
export function readStartsNow(b: Record<string, unknown>): StartsNow {
  const v = b.starts_today_gpus, o = typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {}, ours = listOf(o.ours, MOST, GPU_KIND), theirs = listOf(o.theirs, MOST, GPU_KIND);
  return ours && theirs ? { starts_today_gpus: { ours, theirs } } : {};
}

const some = (names: readonly string[]): string => names.slice(0, SHOWN).join(", ") + (names.length > SHOWN ? ` and ${names.length - SHOWN} more` : "");

/**
 * What starts today, in words, each place by itself. Never a promise for the model that was asked about, so no check of that
 * model stands beside it. `theirs`: this release can use the person's own GPUs, and nothing nearer was said of them. Null
 * where RightNow says nothing of it, or where nothing starts.
 */
export function startsNowSay(now: StartsNow, theirs: boolean): string | null {
  const gpus = now.starts_today_gpus, own = theirs ? gpus?.theirs ?? [] : [], ours = gpus?.ours ?? [];
  if (!own.length && !ours.length) return null;
  return ["Runs start today.", own.length ? `On your own GPUs: ${some(own.map(gpuName))}.` : "", ours.length ? `On GPUs that RightNow rents: ${some(ours.map(gpuName))}.` : "",
    own.length ? "On the computer with the GPU, check your model with --gpu here." : "Repeat the check with --gpu and a listed type."].filter(Boolean).join(" ");
}

/** For a person whose own GPU takes no run today: the ones that do, and where to go with one. "" where RightNow names none. */
export const otherCardsSay = (kinds: readonly string[]): string => kinds.length === 0 ? "" : `On your own computers a run starts today on ${some(kinds.map(gpuName))}. If another computer of yours has one, run rightnow connect there.`;
/** A type is sold as several boards. By the names of RightNow's list: the ones of the type that was asked about, beside an answer that can start there. */
const oneOf = (boards: readonly string[]): string => boards.length === 1 ? boards[0]! : `one of these: ${some(boards)}`;
export const boardsSay = (boards: readonly string[]): string => `On your own GPU this starts on ${oneOf(boards)}.`;
/** Which board is in this computer, and which ones a run for the typed type starts on today. It is said before the model was asked about, so it says nothing of that model. */
export const otherBoardSays = (here: string, type: string, boards: readonly string[]): string =>
  `This computer has ${here}. ${boards.length ? `On your own GPU, a run for ${type} starts today on ${oneOf(boards)}.` : "No run starts on this GPU today."}`;
const BOARD_HERE = "For the GPU in this computer, use --gpu here.";
const BOARD_HERE_PLAIN = "For the GPU in this computer, check without the recording and with --gpu here.";
/** What to do about it. `boards`: of the typed type. `all`: every board that starts, where that type has none. `ours`: RightNow's GPUs of that type take this run today. `named`: the check has a recording, which goes only with a type that the list has. */
export const otherBoardStep = (boards: readonly string[], all: readonly string[], ours: boolean, named: boolean): string => ["Nothing was sent.",
  boards.length ? `If another computer of yours has ${boards.length === 1 ? "that GPU" : "one of them"}, run the same line there.` : all.length ? `On your own GPU, runs start today on ${some(all)}. If another computer of yours has one, ${named ? "name its GPU type" : "check there with --gpu here"}.` : "",
  named ? BOARD_HERE_PLAIN : BOARD_HERE, ours ? "To run it on RightNow's GPUs, leave out --own." : ""].filter(Boolean).join(" ");
/** The typed type is of another computer: the check goes on, and the lend is for that one. A release that keeps the road shut names no command of it. */
export const boardElsewhere = (boards: readonly string[], named: boolean): string =>
  [typeof OWN_ROAD_LEFT_OUT === "undefined" ? `Run rightnow connect on the computer that has ${boards.length === 1 ? "it" : "one"}.` : "", named ? "" : BOARD_HERE].filter(Boolean).join(" ");
/** The very same run would start there. It says nothing of a gain. */
export const ownCardsSay = (kinds: readonly string[]): string => `If you have ${kinds.length === 1 ? "this GPU" : "one of these GPUs"} yourself, the same run would start on it today: ${some(kinds.map(gpuName))}.`;
/** Each check in next is one of those GPUs, the first two. */
export const OWN_CARDS_STEP = "Ask whether they have one of these GPUs, and only then run its check in next. It orders nothing.";
/** How many of them get a check of their own in next. */
export const OWN_CARDS_CHECKED = 2;
