import { GATED } from "./signature.ts";

/**
 * The exact reason a run cannot start (RightNow's closed `why_exact`), each with one fact and one step: the same words as
 * the dashboard and the mails (kernel-words.v2, why_exact_1222). The JSON keeps the word. Where it is missing or not known
 * here, the older word's sentence stands, and nothing is guessed.
 */
export const MISSING_MODEL = "Model not found on Hugging Face, or private.";
export const COMPARE_MODEL = "Compare the name with its Hugging Face page. To open a private page, sign in to Hugging Face.";
let ifPrivate = (): string => "", whenPrivate = (): string => "", whenGated = (): string => "";
/** Who says it: their-files.ts, which reads today's list. This file stands below that one, so it is told here and imports nothing of it. */
export const privateSaidBy = (says: () => string, sure: () => string, gated: () => string): void => { [ifPrivate, whenPrivate, whenGated] = [says, sure, gated]; };
/** The same way in place of the shared table's next sentence, which has no line to run: for a model that is private or asks for an approval, and for a name that was not found. Null where that way is shut, and for every other reason. */
export const ownersWay = (face: string): string | null =>
  (face === "because.private" || face === "because.private_plain" ? whenPrivate() : face === "because.gated" || face === "because.gated_plain" ? whenGated() : face === "because.not_found" && ifPrivate() ? `Check the spelling. ${ifPrivate()}` : "") || null;
/** The way for a model whose owner wants an approval, or nothing. */
export const gatedWay = (): string => whenGated();
/** These words, and behind them the way of a private model where a run takes one from its folder today. */
export const orPrivate = (words: string): string => [words, ifPrivate()].filter(Boolean).join(" ");
export const modelStep = (): string => orPrivate(`${MISSING_MODEL} ${COMPARE_MODEL}`);

const WORDS = {
  gpu_kind_not_offered: { fact: "This run needs another GPU type.", step: "Choose another GPU type." },
  // An engine's own word and three of Hugging Face, each said once RightNow sends it.
  engine_not_offered: { fact: "This run does not take this engine.", step: "Check again without naming an engine. RightNow picks one, and the run's page names it." },
  model_not_found: { fact: MISSING_MODEL, step: COMPARE_MODEL },
  revision_not_found: { fact: "Hugging Face has no such revision of this model.", step: "Check the revision." },
  hub_unanswered: { fact: "Hugging Face did not answer.", step: "Try again in a minute." },
  gpu_count_not_offered: { fact: "This run needs another number of GPUs.", step: "Choose another count." },
  heads_do_not_split: { fact: "This model does not split across this many GPUs.", step: "Choose another count." },
  weights_do_not_fit: { fact: "This model's weights do not fit on these GPUs.", step: "Choose more GPU memory or a smaller model." },
  size_over_limit: { fact: "This model is too large for this setup.", step: "Try a smaller model." },
  gated_model: GATED.exact,
  private_or_missing: { fact: MISSING_MODEL, step: COMPARE_MODEL },
  no_root_config: { fact: "This repository has no config.json file at its top level.", step: "Choose the repository with the whole model if there is one, or another model." },
  kind_not_run: { fact: "No run of this model can start today.", step: "Choose another model." },
  custom_code: { fact: "This model needs its own Python code, and a run loads no code from a repository.", step: "Choose another model." },
  second_model: { fact: "The configuration refers to another model or folder.", step: "Choose another revision or model." },
  config_path: { fact: "The configuration points outside the model repository.", step: "Choose another revision or model." },
  listing_paths: { fact: "The file paths did not pass the check.", step: "Choose another revision or model." },
  weights_pickle_only: { fact: "We found files such as .bin or .pt here, and a run opens only .safetensors weights.", step: "Choose a copy with .safetensors files if the maker has one, or another model." },
  weights_gguf_only: { fact: "We found GGUF files here, and a run opens only .safetensors weights.", step: "Choose the model they were made from if you know it, or another model." },
  weights_format: { fact: "We found no .safetensors weights here that a run can open.", step: "Choose another revision or model." },
  listing_unread: { fact: "We could not verify the file list.", step: "Try again, or check the model and revision on Hugging Face." },
  configs_not_read_now: { fact: "We could not read this model's config files just now.", step: "Try again." },
  config_not_parsed: { fact: "A run needs config files that it can read whole.", step: "Choose another revision or model." },
  quantized: { fact: "The weights here are saved in fewer bits (quantized), and a run needs the full ones.", step: "Choose the model they were made from if you know it, or another model." },
  size_unknown: { fact: "We could not read the model size.", step: "Check the files on Hugging Face." },
  sizes_differ: { fact: "The files of this model say two different sizes, so we cannot tell which GPUs hold it.", step: "Choose another version of the model." },
  part_elsewhere: { fact: "This model needs a part from another repository, and we cannot read it from here.", step: "Choose a model that has all its parts in one repository." },
  listing_extras: { fact: "This repository includes files the run does not load.", step: "Choose another revision or model." },
  // A size that the buyer's own code sends. Never a word about another model.
  request_size_too_large: { fact: "This request size is too large here.", step: "Name a smaller size or larger GPUs." },
  runs_paused: { fact: "We paused new runs on our side.", step: "Nothing was charged. Try again later." },
  dated_template: { fact: "This model writes today's date into every prompt, and a run needs prompts that stay the same from day to day.", step: "Choose another model." },
  no_chat_template: { fact: "Today a run needs a chat template, and we found none here.", step: "Choose a model that has one. Instruct versions usually do." },
} as const;

export type WhyExact = keyof typeof WORDS;
export const WHY_EXACT = Object.keys(WORDS) as WhyExact[];
export const whyExact = (v: unknown): WhyExact | null => (typeof v === "string" && Object.hasOwn(WORDS, v) ? (v as WhyExact) : null);
export const exactFact = (w: WhyExact): string => WORDS[w].fact;
export const exactStep = (w: WhyExact): string => WORDS[w].step === COMPARE_MODEL ? orPrivate(COMPARE_MODEL) : w === "gated_model" ? whenGated() || WORDS[w].step : WORDS[w].step;
/** The fact inside another sentence: its own words, with no full stop. */
export const clauseOf = (fact: string): string => {
  const f = fact.slice(0, -1);
  return f.startsWith("RightNow ") ? f : f[0]!.toLowerCase() + f.slice(1);
};
/** Nobody is told to check a revision that they did not name. */
export const asNamed = (words: string, revision?: string): string => (revision ? words : words.replace(/ and revision\b/g, ""));
