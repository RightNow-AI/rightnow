import { requestLoad } from "./core/load.ts";
import type { Catalog } from "./remote.ts";
import { exactStep } from "./why-exact.ts";

/**
 * What can be ordered today, in words, out of the catalog RightNow answers. No GPU type, count or load is named here of
 * its own: the words change when the catalog does, and with no catalog read nothing is promised.
 */
export interface Offer {
  /** Every type RightNow names, for a mistyped one. */
  kinds: readonly string[];
  /** The types and counts a run can start with today. null: the catalog names types with a total, and not which of them start. */
  gpus: readonly { kind: string; name: string; counts: readonly number[] }[] | null;
  outputs?: Catalog["outputs"];
}
export function offerOf({ gpus, outputs }: Catalog): Offer {
  // A catalog with places lists every type that has a total. Only open_counts says what starts today. An empty list says nothing.
  const said = gpus.some(g => g.open_counts) || (gpus.length > 0 && !gpus.some(g => g.places));
  return { kinds: gpus.map(g => g.kind), outputs,
    gpus: said ? gpus.map(({ kind, name, places, counts, open_counts }) => ({ kind, name, counts: open_counts ?? (places ? [] : counts) })).filter(g => g.counts.length) : null };
}
export interface Stop {
  fact: string;
  step: string;
  /** What the next check changes. null: nothing else can be ordered, so no line asks again. Absent: the ordinary line. */
  again?: Record<string, string | number | undefined> | null;
}
/** What was asked, as far as a reason can be about it. */
export interface Asked { gpu: string | null; count: number | null; /** RightNow said that a run on this very setup starts. */ open?: boolean | undefined; engine?: unknown; version?: unknown; load?: number | undefined }

const BY_KIND: readonly string[] = ["gpu_kind_not_offered", "engine_card", "gpus_unproven"];
const BY_COUNT: readonly string[] = ["gpu_count_not_offered", "heads_do_not_split", "gpu_count_off_road", "gpus_do_not_split", "count_not_offered", "multi_gpu"];
/** over_size alone has more causes than the weights, so its own words stand. */
const BY_SIZE = "weights_do_not_fit";
/** The reasons that the catalog can answer. For any other one it is not read. */
export const offerAnswers = (word: string | null | undefined): boolean => word != null && [...BY_KIND, ...BY_COUNT, BY_SIZE, "high_load"].includes(word);

const NAMED = 4;
const or = (xs: readonly (string | number)[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}` : xs.join(""));
/** Counts as a person reads them: "1", "1 or 2", "1, 2, 4 or 8", and "1 to 64" for a whole row of them. */
export const countWords = (counts: readonly number[]): string =>
  (counts.length > 3 && counts.at(-1)! - counts[0]! === counts.length - 1 ? `${counts[0]} to ${counts.at(-1)}` : or(counts));
/** The GPU types by name, a few at most. The only one there is comes with its counts. */
const kinds = (gpus: NonNullable<Offer["gpus"]>): string => (gpus.length === 1 ? setup(gpus[0]!.name, gpus[0]!.counts) : gpus.length > NAMED ? `${gpus.slice(0, NAMED).map(g => g.name).join(", ")} and ${gpus.length - NAMED} more in rightnow catalog` : or(gpus.map(g => g.name)));
const setup = (name: string, counts: readonly number[]): string => `${name} with ${countWords(counts)} ${counts.length === 1 && counts[0] === 1 ? "GPU" : "GPUs"}`;
/** What a run can start with today, in one sentence. Nothing where the catalog did not say. */
export const orderToday = (offer: Offer | null): string => (!offer?.gpus ? "" : offer.gpus.length ? `Today you can order ${kinds(offer.gpus)}.` : "No GPU type can be ordered today.");
/** The count for the next check: the one asked where it is offered, else the only one there is, else the person's to choose. */
const countOf = (counts: readonly number[], asked: number | null): number | string => (asked !== null && counts.includes(asked) ? asked : counts.length === 1 ? counts[0]! : "N");

/**
 * The one listed type that a mistyped one can mean: up to two characters missing or too many, or two changed places. A
 * changed character is no slip, because it names another card (one letter parts two real ones). Two near ones: no guess.
 */
export function nearKind(offer: Offer, asked: string): string | null {
  const plain = (x: string) => x.replace(/[-_]/g, "");
  const inside = (short: string, long: string) => { let i = 0; for (const c of long) if (c === short[i]) i++; return i === short.length; };
  const a = plain(asked);
  const near = offer.kinds.filter(kind => {
    const b = plain(kind), [short, long] = a.length < b.length ? [a, b] : [b, a], gap = long.length - short.length;
    return a === b || (gap > 0 ? gap <= 2 && gap * 2 < long.length && inside(short, long) : [...a].some((c, i) => i > 0 && a.slice(0, i - 1) + c + a[i - 1] + a.slice(i + 1) === b));
  });
  return near.length === 1 ? near[0]! : null;
}

/** The most requests at once a run is offered for, with outputs unchanged: null is no limit, undefined is not known. */
export const loadToday = (offer: Offer | null): number | null | undefined => offer?.outputs?.find(o => o.outputs === "identical")?.max_load;

/** For an ask with no target: whether several at once can be asked at all. Nothing where it is not known. */
export function severalToday(offer: Offer | null): string {
  const most = loadToday(offer);
  if (most === undefined) return "";
  return most === 1 ? " Several at once cannot be ordered today." : ` To measure several at once, set a target${most === null ? "" : ` of up to ${most} requests`}.`;
}

/** A reason as RightNow named it, with what can be ordered in its place. null: the reason's own words stand. */
export function stopToday(word: string | null | undefined, offer: Offer | null, asked: Asked): Stop | null {
  if (word == null) return null;
  const today = offer?.gpus ?? null, listed = today?.find(g => g.kind === asked.gpu);
  const others = { engine: undefined, "engine-version": undefined }, version = asked.version != null ? ", or this version of it" : "";
  if (word === "engine_not_offered" || word === "engine_other") return { fact: `This run does not take this engine${version}.`, step: exactStep("engine_not_offered"), again: others };
  if (BY_KIND.includes(word)) {
    // An older RightNow has one word for a GPU type and an engine it does not take. Its own list says which: a type that can be ordered is not the reason.
    if (asked.engine != null && (!today || listed || asked.open)) {
      const sure = listed || asked.open;
      return { fact: `This run does not take this engine${version}${sure ? "" : ", or this GPU type"}.`,
        step: exactStep("engine_not_offered") + (sure ? "" : " If the answer is the same, choose another GPU type."), again: others };
    }
    if (!offer || listed || asked.open) return null;
    const near = asked.gpu === null || offer.kinds.includes(asked.gpu) ? null : nearKind(offer, asked.gpu);
    if (!today && !near) return null;
    const one = today?.find(g => g.kind === near) ?? (today?.length === 1 ? today[0] : undefined);
    return { fact: "This GPU type cannot be ordered today.", step: [near && `Did you mean ${near}?`, orderToday(offer)].filter(Boolean).join(" "),
      ...(one ? { again: { gpu: one.kind, count: countOf(one.counts, asked.count) } } : near ? { again: { gpu: near, count: asked.count ?? "N" } } : today?.length ? {} : { again: null }) };
  }
  if (!today || !listed) return null;
  if (BY_COUNT.includes(word)) {
    const split = ["heads_do_not_split", "gpus_do_not_split", "multi_gpu"].includes(word), counts = listed.counts.filter(n => n !== asked.count);
    // A list that holds the refused count cannot say why it was refused.
    if (!split && counts.length < listed.counts.length) return null;
    const fact = split ? "This model does not split across this many GPUs." : "This number of GPUs cannot be ordered today.";
    return counts.length ? { fact, step: `Today you can order ${setup(listed.name, counts)}.`, again: { count: countOf(counts, null) } }
      : { fact, step: `No other number of ${listed.name} can be ordered today.`, again: null };
  }
  if (word === BY_SIZE) {
    const more = listed.counts.filter(n => n > (asked.count ?? 0)), rest = today.filter(g => g !== listed), fact = "This model's weights do not fit on these GPUs.";
    if (!more.length && !rest.length) return { fact, step: `Choose a smaller model. ${asked.count}x ${listed.name} is the largest setup that can be ordered today.`, again: null };
    return { fact, step: `Choose more GPU memory or a smaller model. Today you can order ${or([...(more.length ? [setup(listed.name, more)] : []), ...(rest.length ? [kinds(rest)] : [])])}.`,
      again: more.length ? { count: countOf(more, null) } : { gpu: "KIND", count: "N" } };
  }
  const most = loadToday(offer);
  if (word !== "high_load" || most == null || (asked.load ?? Infinity) <= most) return null;
  return { fact: `Today a run takes ${most === 1 ? "" : "up to "}${requestLoad(most)}.`, step: `${most === 1 ? "Only --at-load 1" : `--at-load 1 to ${most}`} can be ordered today.` };
}
