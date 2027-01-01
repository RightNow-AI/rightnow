/**
 * Whether the very setup that a check was asked about can be ordered now, and if not, the ONE reason. Every sentence,
 * every member of --json and every next step of a check comes from this decision, so none of them can say another thing.
 *
 * It reads RightNow's own closed words alone: no model, no kind of model, no GPU and no company decides anything here.
 */
import type { Place, Way } from "./one-job.ts";
import { ownCountWords } from "./offer.ts";
import { gatedWay } from "./why-exact.ts";

export const CHECK_REASONS = ["model", "kind", "gpu", "count", "load", "size", "engine", "goal", "own_gpus", "access", "open_order", "open_start", "shop", "funds", "choice", "sign_in", "unknown"] as const;
export type CheckReason = (typeof CHECK_REASONS)[number];

/** RightNow's words for a run that does not start, by what they are about. A read that failed passes by itself: unknown. */
const ABOUT: Readonly<Partial<Record<CheckReason, readonly string[]>>> = {
  gpu: ["engine_card", "gpu_kind_not_offered", "gpus_unproven", "compare", "weights_do_not_fit", "over_size", "trillion", "size_over_limit", "not_rented", "awaits_first_run", "in_development"],
  count: ["multi_gpu", "gpu_count_off_road", "count_not_offered", "gpus_do_not_split", "gpu_count_not_offered", "heads_do_not_split"],
  load: ["high_load"],
  size: ["request_size_too_large"],
  engine: ["engine_other", "engine_not_offered"],
  goal: ["first_token"],
  access: ["gated", "gated_model", "internal", "private_model", "private_or_missing"],
  kind: ["not_text", "speech", "not_a_text_model", "kind_not_run", "kind_in_development", "no_chat_template", "dated_template"],
  model: ["architecture", "quantized", "remote_code", "pickle_weights", "custom_code", "second_model", "config_path", "listing_paths", "listing_files", "listing_extras",
    "weights_format", "weights_gguf_only", "weights_pickle_only", "size_unknown", "sizes_differ", "part_elsewhere", "no_root_config", "config_not_parsed", "model_not_found",
    "revision_not_found", "params_over_limit"],
  shop: ["runs_paused", "paused"],
  choice: ["outputs_not_offered", "extras_not_offered"],
};
/** What one of RightNow's words is about. null where it named none. */
export const reasonOf = (word: string | null | undefined): CheckReason | null =>
  word == null ? null : CHECK_REASONS.find(reason => ABOUT[reason]?.includes(word)) ?? "unknown";

/** What the ask itself chose beside the model and its GPUs. A no about one of these says nothing of the model, so nothing in such an answer says that it cannot run. */
export const BY_ASK: ReadonlySet<CheckReason | null> = new Set<CheckReason | null>(["load", "size", "engine", "goal", "choice"]);

/** The two members of a no. Every answer of a check holds the first one. */
export const refused = (why: CheckReason) => ({ startable: false as const, not_startable: why });

/** A no of which nothing can come is a refusal for a script too: a model, a kind or an access that no run takes, and `nothing`
 * where the answer itself says so. A no with a way on, or one that waiting or another choice ends, stays an answer like any other. */
const FINAL: ReadonlySet<CheckReason> = new Set(["model", "kind", "access"]);
export const exitOf = (why: CheckReason | null, leadsOn: boolean, nothing = false): { exit?: "refused" } =>
  why !== null && !leadsOn && (nothing || FINAL.has(why)) ? { exit: "refused" } : {};

/** A place that takes this very setup: it is named open, or it is paused, which is how RightNow sends it while a full shop or a limit holds new runs. No hour opens a place that is shut for another reason. */
export const takesSetup = (places: readonly Place[] | null | undefined): boolean => places?.some(p => p.open || p.why === "paused") === true;
/** Whether a stop of new runs is what holds this setup, whichever stop it is. Where each of its places is shut for a reason of its own (its kind of model, its GPU), that reason is the answer. A GPU that is too small has other ways where RightNow names some, and the stop holds those too. A way that RightNow names as shut (`open: false`) waits for no free place. */
export const heldByStop = (places: readonly Place[] | null | undefined): boolean => !places?.length || takesSetup(places) || places.some(p => p.fact?.ways?.some(w => w.open !== false) || p.disk);

/** Of several ways out, the one that surely holds the model, in the fewest machines and for the least total, comes first: 21 small GPUs hold a model too, and nobody has them. A total that is not shown says nothing. */
export const byBest = (a: Way, b: Way): number => Number(!!a.may_fit) - Number(!!b.may_fit) || (a.machines ?? 1) - (b.machines ?? 1) || (a.at_most_cents ?? Infinity) - (b.at_most_cents ?? Infinity) || a.count - b.count;

/** Why no place takes the setup, where each of them is closed. `word`: what RightNow's own reason is about, if it named one.
 * `own`: a GPU of the person's own, by its own name, that RightNow has none of. */
export function placesReason(places: readonly Place[], asked: { gpu: string | null; count: number | null; word: CheckReason | null; own?: boolean; /** The answer is about the person's own GPUs alone, and this release can use them. */ theirs?: boolean; instead?: { gpu_kind: string; count: number } | null }): CheckReason {
  if (places.some(p => p.why === "paused")) return "shop";
  if (asked.word !== null && FINAL.has(asked.word)) return asked.word;
  const ours = places.find(p => p.where === "ours");
  // Said of the model and of no GPU, also where only the person's own GPUs were asked about.
  if (!ours && places[0]?.why === "kind_in_development") return "kind";
  if (!ours && asked.theirs && (places[0]?.fact || asked.word !== null)) {
    if (!places[0]?.fact && asked.word !== null && !["gpu", "count", "goal"].includes(asked.word)) return asked.word;
    if (!places[0]?.fact) return "own_gpus";
  } else if (!ours || asked.own && ours.why === "not_rented") return "own_gpus";
  // Another goal opens no GPU that is closed.
  if (asked.word !== null && !["gpu", "count", "goal"].includes(asked.word)) return asked.word;
  if (places.some(p => p.fact)) {
    // The same GPU in another number holds the model: the count is what stops it.
    return places.some(p => p.fact?.ways?.some(w => w.gpu === asked.gpu && w.count !== asked.count)) ? "count" : "gpu";
  }
  if (ours?.why === "kind_in_development") return "kind";
  return asked.word === "count" || asked.instead != null && asked.instead.gpu_kind === asked.gpu ? "count" : "gpu";
}

export type WithOne = "starts" | "too_small";
/** `own_several` of a check: RightNow's word that the number of the GPUs in one computer stops the run. An odd word beside a good number is left out alone. */
export interface OwnSeveral { takes: number; computer_with_one?: WithOne }
export function readOwnSeveral(v: unknown): OwnSeveral | null {
  const { takes, computer_with_one: one } = typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {};
  return typeof takes === "number" && Number.isSafeInteger(takes) && takes >= 1 ? { takes, ...((one === "starts" || one === "too_small") && { computer_with_one: one }) } : null;
}
/** For a company one run is enough for many computers. The kit of a person's own use has another licence. */
export const oneForAll = (personal: boolean): string => personal ? "" : " For many such computers ask for one run: its kit covers every GPU of that type that you own or rent.";

/** Beside the number that starts, where every place for a run is taken: the number is right, and it waits as well. */
export const FULL_BESIDE = "Every place for a run is taken right now, and the check of that number says when to try again.";

interface ShutSetup {
  personal: boolean; tooLarge: boolean; bench: boolean; count?: number | null; on?: string;
  counts?: readonly number[]; here?: number; takes?: number; withOne?: WithOne; places?: readonly Place[];
}

const CATALOG_STEP = "Run rightnow catalog to see which GPUs can start a run.";
/** Nothing leads on today: why, and what somebody can do instead. */
export function nothingToday(why: CheckReason, of: ShutSetup): string {
  if (why === "own_gpus") return nothingOnTheirs(why, of);
  if (why === "shop") return "No run can be ordered here now. Run the same check again: it costs nothing.";
  if (why === "kind") return "No run of this model, or of one like it, can start today. Another GPU does not change that: check another model.";
  if (of.tooLarge) return "No GPU that can start a run today holds this model. Check a smaller one.";
  // The GPU is what stops it, so the model may start on another one, and nothing is said of the model alone.
  if (why === "gpu" || why === "count") {
    const both = of.places?.length === 2 && of.places.every(p => !p.open && p.why === "in_development" && !p.fact && !p.disk);
    return `This model cannot start on ${of.on ?? "these GPUs"} today. ${both ? "Check another model." : CATALOG_STEP}`;
  }
  return "This model cannot start a run today. Check another model.";
}

/** The same for the person's own GPUs, in a release that can use them. */
export function nothingOnTheirs(why: CheckReason, of: ShutSetup & { disk?: boolean; rented?: boolean }): string {
  if (why === "shop") return "No run can be ordered there now. Run the same check again: it costs nothing.";
  if (of.disk) return `${of.personal ? "No personal run" : "No run"} of this model can start there until more of that disk is free. Free some of it, then check again.`;
  const fact = ownCountWords(of.counts, { here: of.here }), countStops = why === "own_gpus" && (of.count ?? 1) > 1;
  if (countStops && of.takes === 1 && of.withOne === "too_small")
    return "A run on your own GPUs takes one GPU today. One such GPU does not hold this model. Check a smaller model.";
  const what = of.tooLarge ? "This model is too large for these GPUs. Check a smaller one."
    : countStops ? fact
      ? fact + (of.withOne === "too_small" ? " One such GPU does not hold this model. Check a smaller one." : " Check with --count and one of these numbers." + oneForAll(of.personal))
      : `No run there starts with so many of these GPUs today. Run rightnow catalog to see the numbers that can start.${oneForAll(of.personal)}`
    : `${of.personal ? "No personal run" : "No run"} of this model can start on your own ${of.on ?? "GPUs"} today.`;
  // A no never ends without a way on. Where no measure of today can be named, another check is one.
  if (of.bench) return what + " rightnow bench measures what your engine does today.";
  if (of.rented || of.tooLarge || countStops) return what;
  return `${what} ${why === "own_gpus" ? CATALOG_STEP : "Check another model."}`;
}

/** What the exit of a no says here. A script sees a number and no error, so one sentence says which no it is. */
const NO_MEANS: Readonly<Partial<Record<CheckReason, string>>> = {
  model: "no run of this model starts today", kind: "no run of this model starts today", access: "RightNow may not read this model, so no run of it starts today",
  gpu: "no run of this model starts on these GPUs today", count: "no run starts on this number of these GPUs today", own_gpus: "no run of this model starts on your own GPUs today",
  load: "no run takes this many requests at once today", size: "no run takes requests of this size today", engine: "no run takes this engine today", goal: "no run can aim for this goal today",
};
export const noMeans = (why: CheckReason): string => `${NO_MEANS[why] ? `The answer is no: ${NO_MEANS[why]}.` : "The answer is no."} This command did not fail.`;
/** A no that says what does start today: about the model, its GPUs or what was asked beside them. Not one that a payment, a choice, a sign-in or a run that is open already ends, and none where the model itself is shut: no GPU starts it, and an agent would go through the list card by card. */
export const SAYS_WHAT_STARTS: ReadonlySet<unknown> = new Set<CheckReason>(["model", "gpu", "count", "load", "size", "engine", "goal", "own_gpus", "access", "shop", "unknown"]);

/** What the step beside one of RightNow's reasons leaves out: what somebody can do, and what does not help today. */
export const MORE: Readonly<Record<string, string>> = {
  /** Said where the step beside it names no way for such a model. */
  get gated_model() { return gatedWay() ? "" : "No run of a gated model starts today, also with access at Hugging Face. Check one that is open to everybody."; },
  size_unknown: "Hugging Face states no size for its weights. Check another repository of the model that states it, or another model.",
};
