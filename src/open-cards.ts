/**
 * What does start today, beside a no. Two facts of RightNow that are never mixed: the GPUs of the person's own on which this
 * very ask would start now, and what starts today at all, which says nothing of the model that was asked about. Both are read
 * as closed words. No GPU, no model and no maker decides anything here.
 */
import { GPU_KIND, gpuName } from "./one-job.ts";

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
/** The very same run would start there. It says nothing of a gain. */
export const ownCardsSay = (kinds: readonly string[]): string => `If you have ${kinds.length === 1 ? "this GPU" : "one of these GPUs"} yourself, the same run would start on it today: ${some(kinds.map(gpuName))}.`;
/** Each check in next is one of those GPUs, the first two. */
export const OWN_CARDS_STEP = "Ask whether they have one of these GPUs, and only then run its check in next. It orders nothing.";
/** How many of them get a check of their own in next. */
export const OWN_CARDS_CHECKED = 2;
