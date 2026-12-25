/**
 * What does start today, beside a no. Two facts of RightNow that are never mixed: the GPUs of the person's own on which this
 * very ask would start now, and what starts today at all, which says nothing of the model that was asked about. Both are read
 * as closed words. No GPU, no model and no maker decides anything here.
 */
import { GPU_KIND, gpuName } from "./one-job.ts";

/** Far above every GPU type and kind of model there is: a longer list would be read as none. */
const MOST = 4096, SHOWN = 6;
const TASK = /^[a-z0-9-]{3,40}$/;
/** A list in its own form, or null: half a list would be another answer. */
const listOf = (v: unknown, most: number, form: RegExp): string[] | null =>
  Array.isArray(v) && v.length <= most && new Set(v).size === v.length && v.every(k => typeof k === "string" && form.test(k)) ? [...v] as string[] : null;

/** `own_cards_open` of a check: the person's own GPUs on which this very ask would start now, in RightNow's order. */
export const ownCardsOpen = (v: unknown): string[] | null => { const kinds = listOf(v, MOST, GPU_KIND); return kinds?.length ? kinds : null; };

/** What starts today, by RightNow's own list: tasks as Hugging Face names them, and the GPUs of each place. */
export interface StartsNow { readonly starts_today?: readonly string[]; /** Those of them that start on the person's own GPUs, where RightNow says it place by place. */ readonly own_tasks?: readonly string[]; readonly starts_today_gpus?: { readonly ours: readonly string[]; readonly theirs: readonly string[] } }
export function readStartsNow(b: Record<string, unknown>): StartsNow {
  // The catalog says both place by place, an answer about one model gives the tasks as one list.
  const places = (v: unknown, most: number, form: RegExp) => { const o = typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {}, ours = listOf(o.ours, most, form), theirs = listOf(o.theirs, most, form); return ours && theirs ? { ours, theirs } : null; };
  const by = places(b.starts_today, MOST, TASK), tasks = by ? [...new Set([...by.theirs, ...by.ours])] : listOf(b.starts_today, MOST, TASK), gpus = places(b.starts_today_gpus, MOST, GPU_KIND);
  return { ...(tasks && { starts_today: tasks }), ...(by?.theirs.length && { own_tasks: by.theirs }), ...(gpus && { starts_today_gpus: gpus }) };
}

/** Tasks whose name says less than plain words do. Any other name is read as its own words, and one of a later day stands as it is. */
const TASKS: Readonly<Record<string, string>> = {
  "text-generation": "text generation", "image-classification": "image classification", "object-detection": "object detection", "image-segmentation": "image segmentation", "depth-estimation": "depth estimation",
  "text-classification": "text classification", "token-classification": "token classification", "question-answering": "question answering", "video-classification": "video classification", "audio-classification": "audio classification",
  "feature-extraction": "embeddings", "sentence-similarity": "sentence embeddings", "image-feature-extraction": "image feature extraction", "automatic-speech-recognition": "speech to text", "text-to-speech": "text to speech",
  "text-to-image": "text to image", "image-to-image": "image to image", "image-to-text": "image to text", "image-text-to-text": "text from images and text", "text-to-video": "text to video", "text-to-audio": "text to audio",
};
export const taskName = (task: string): string => (Object.hasOwn(TASKS, task) ? TASKS[task]! : task);
const some = (names: readonly string[]): string => names.slice(0, SHOWN).join(", ") + (names.length > SHOWN ? ` and ${names.length - SHOWN} more` : "");

/**
 * What starts today, in words, each place by itself. Never a promise for the model that was asked about, so no check of that
 * model stands beside it. `theirs`: this release can use the person's own GPUs, and nothing nearer was said of them. Null
 * where RightNow says nothing of it, or where nothing starts.
 */
export function startsNowSay(now: StartsNow, theirs: boolean): string | null {
  const tasks = now.starts_today ?? [], gpus = now.starts_today_gpus, own = theirs ? gpus?.theirs ?? [] : [], ours = gpus?.ours ?? [];
  if (gpus && !gpus.ours.length && !gpus.theirs.length || !tasks.length && !own.length && !ours.length) return null;
  return [tasks.length ? `What starts today: models for ${some(tasks.map(taskName))}.` : "Runs start today.", own.length ? `On your own GPUs: ${some(own.map(gpuName))}.` : "", ours.length ? `On GPUs that RightNow rents: ${some(ours.map(gpuName))}.` : "",
    "Whether one model starts, only its own check says."].filter(Boolean).join(" ");
}

/** The very same run would start there. It says nothing of a gain. */
export const ownCardsSay = (kinds: readonly string[]): string => `If you have ${kinds.length === 1 ? "this GPU" : "one of these GPUs"} yourself, the same run would start on it today: ${some(kinds.map(gpuName))}.`;
/** Each check in next is one of those GPUs, the first two. */
export const OWN_CARDS_STEP = "Ask whether they have one of these GPUs, and only then run its check in next. It orders nothing.";
/** How many of them get a check of their own in next. */
export const OWN_CARDS_CHECKED = 2;
