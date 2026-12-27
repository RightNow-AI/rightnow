/**
 * Whether the very setup that a check was asked about can be ordered now, and if not, the ONE reason. Every sentence,
 * every member of --json and every next step of a check comes from this decision, so none of them can say another thing.
 *
 * It reads RightNow's own closed words alone: no model, no kind of model, no GPU and no company decides anything here.
 */
import type { Place, Way } from "./one-job.ts";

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
  if (!ours && asked.theirs && (places[0]?.fact || asked.word !== null || places[0]?.why === "kind_in_development")) {
    if (places[0]?.why === "kind_in_development") return "kind";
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

const ONE_GPU = "Today a run there needs a computer with one GPU.";
/** What the very same ask does on a computer with one such GPU. It says nothing of one GPU of a computer that has several, so nobody is told to lend one of theirs. */
const WITH_ONE = {
  starts: "A computer with one such GPU would start this run today.",
  too_small: "One such GPU does not hold this model, so another number of them starts nothing today.",
} as const;
export type WithOne = keyof typeof WITH_ONE;
/** `own_several` of a check: RightNow's word that the number of the GPUs in one computer stops the run. An odd word beside a good number is left out alone. */
export interface OwnSeveral { takes: number; computer_with_one?: WithOne }
export function readOwnSeveral(v: unknown): OwnSeveral | null {
  const { takes, computer_with_one: one } = typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {};
  return typeof takes === "number" && Number.isSafeInteger(takes) && takes >= 1 ? { takes, ...(typeof one === "string" && Object.hasOwn(WITH_ONE, one) && { computer_with_one: one as WithOne }) } : null;
}
/** What the number stands for, and for a company that one run is enough for many computers. The kit of a person's own use has another licence. */
const countIs = (personal: boolean): string => `--count is the number of GPUs in one computer.${personal ? "" : " For many such computers ask for one run: its kit covers every GPU of that type that you own or rent."}`;
/** A smaller number of the very GPUs that were asked about starts on the person's own. `lendsOne`: this release can lend some of several. */
export const fewerThere = (fewer: number, asked: number, of: { personal: boolean; lendsOne: boolean; /** Only where `fewer` is one. */ withOne?: WithOne }): string => of.lendsOne && !of.withOne
  ? `A run on your own GPUs starts with ${fewer} of these today, not with ${asked}. A computer that has more lends only ${fewer}. ${countIs(of.personal)}`
  : `${fewer === 1 ? ONE_GPU : `Today a run there needs a computer with ${fewer} of these GPUs, not with ${asked}.`}${of.withOne ? ` ${WITH_ONE[of.withOne]}` : ""} ${countIs(of.personal)}`;

/** Beside the number that starts, where every place for a run is taken: the number is right, and it waits as well. */
export const FULL_BESIDE = "Every place for a run is taken right now, and the check of that number says when to try again.";

/** Nothing leads on today: that, why in one sentence, and what somebody can do instead. Never a GPU, never a date. */
export function nothingToday(why: CheckReason, of: { personal: boolean; tooLarge: boolean; bench: boolean; count?: number | null; /** The GPUs that were asked about, by name. */ on?: string; /** This release can lend some of several GPUs. */ lendsOne?: boolean; /** RightNow's word about a computer with one of these GPUs. */ withOne?: WithOne }): string {
  if (why === "own_gpus") {
    return nothingOnTheirs(why, { personal: of.personal, tooLarge: of.tooLarge, bench: of.bench, count: of.count, on: of.on, lendsOne: of.lendsOne, withOne: of.withOne });
  }
  if (why === "shop") return "No run can be ordered here now. Check again later.";
  if (why === "kind") return "No run of this model starts today, so nothing can be ordered for it. Check another model.";
  if (of.tooLarge) return "Nothing can be ordered for this model today, because none of the GPUs that hold it is open. A smaller model may fit.";
  // The GPU is what stops it, so the model may start on another one, and nothing is said of the model alone.
  if (why === "gpu" || why === "count") return `Nothing can be ordered for this model on ${of.on ?? "these GPUs"} today. Check other GPUs, another model, or this one again later.`;
  return "Nothing can be ordered for this model today. Check another model, or this one again later.";
}

/** The same for the person's own GPUs, in a release that can use them. */
export function nothingOnTheirs(why: CheckReason, of: { personal: boolean; tooLarge: boolean; /** It is closed for the disk alone, and the row says so with both numbers. */ disk?: boolean; /** The model writes text: rightnow bench measures a server of text and no other. */ bench: boolean; /** How many GPUs in one computer were asked about. */ count?: number | null; /** Those GPUs by name: another of their own may take this very model. */ on?: string; /** This release can lend some of several GPUs. */ lendsOne?: boolean; /** RightNow's word about a computer with one of these GPUs. */ withOne?: WithOne }): string {
  if (why === "shop") return "No run can be ordered there now. Check again later.";
  if (of.disk) return `${of.personal ? "No personal run" : "No run"} of this model can start there until more of that disk is free. Free some of it, then check again.`;
  const what = of.tooLarge ? "This model is too large for these GPUs. A smaller one may fit."
    // The number alone can be what stops it, so nothing is said of the model. A company with many computers of one GPU asks for one of them.
    // Where one such GPU does not hold the model, no run for many computers of one is a way on either.
    : why === "own_gpus" && (of.count ?? 1) > 1 ? `${of.withOne ? `${ONE_GPU} ${WITH_ONE[of.withOne]}` : of.lendsOne ? "No run there starts with so many of these GPUs today." : ONE_GPU} ${countIs(of.personal || of.withOne === "too_small")}`
    : `${of.personal ? "No personal run" : "No run"} of this model can start on your own ${of.on ?? "GPUs"} today.`;
  // A no never ends without a way on. Where no measure of today can be named, another check is one.
  const ways = of.bench ? ["rightnow bench measures what your engine does today."] : [];
  return [what, ...(ways.length || of.tooLarge || (of.count ?? 1) > 1 ? ways : ["Check another model, or this one again later."])].join(" ");
}

/** What the exit of a no says here. A script sees a number and no error, so one sentence says which no it is. */
const NO_MEANS: Readonly<Partial<Record<CheckReason, string>>> = {
  model: "no run of this model starts today", kind: "no run of this model starts today", access: "RightNow may not read this model, so no run of it starts today",
  gpu: "no run of this model starts on these GPUs today", count: "no run starts on this number of these GPUs today", own_gpus: "no run of this model starts on your own GPUs today",
  load: "no run takes this many requests at once today", size: "no run takes requests of this size today", engine: "no run takes this engine today", goal: "no run can aim for this goal today",
};
export const noMeans = (why: CheckReason): string => `${NO_MEANS[why] ? `The answer is no: ${NO_MEANS[why]}.` : "The answer is no."} This command did not fail.`;
/** A no that says what does start today: about the model, its GPUs or what was asked beside them. Not one that a payment, a choice, a sign-in or a run that is open already ends. */
export const SAYS_WHAT_STARTS: ReadonlySet<unknown> = new Set<CheckReason>(["model", "kind", "gpu", "count", "load", "size", "engine", "goal", "own_gpus", "access", "shop", "unknown"]);

/** What the step beside one of RightNow's reasons leaves out: what somebody can do, and what does not help today. */
export const MORE: Readonly<Record<string, string>> = {
  gated_model: "No run of a gated model starts today, so access at Hugging Face does not change this.",
  private_or_missing: "If it is your own private model, it cannot be ordered today.",
  size_unknown: "Hugging Face states no size for its weights. Check another repository of the model that states it, or another model.",
};
