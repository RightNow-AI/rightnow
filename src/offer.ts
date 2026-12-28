import { answersFor, answersName, answersWith, askRule, rulesOf, type AnswerRule, type AnswersOffer } from "./answers.ts";
import { loadWords, requestLoad } from "./core/load.ts";
import { focusLoad, type Goal } from "./focus.ts";
import { kindsWith, type AnswersWith } from "./goal-words.ts";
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
  /** What a run can aim for, by its own words. Absent where RightNow says nothing of it. */
  goals?: readonly string[];
}
export function offerOf({ gpus, outputs, focus }: Catalog): Offer {
  // A catalog with places lists every type that has a total. Only open_counts says what starts today. An empty list says nothing.
  const said = gpus.some(g => g.open_counts) || (gpus.length > 0 && !gpus.some(g => g.places));
  return { kinds: gpus.map(g => g.kind), outputs, ...(focus && { goals: focus.map(g => g.goal) }),
    gpus: said ? gpus.map(({ kind, name, places, counts, open_counts }) => ({ kind, name, counts: open_counts ?? (places ? [] : counts) })).filter(g => g.counts.length) : null };
}
/**
 * That list for the very model of a check. RightNow has some rules for some kinds of model alone (`kinds`), and the check's
 * own word comes first: a rule that it offers counts, and one that it does not offer has no such row. `named`: the rules of
 * the check, null where it says nothing of them. An open check names them for every model that has a choice, so its silence
 * says that this one has none. A refused check names them for nobody: there such a row stays while the model can be of a kind on it.
 */
export function offerFor(offer: Offer | null, { named, open, answersWith }: { named: readonly unknown[] | null; open: boolean; answersWith?: AnswersWith | undefined }): Offer | null {
  if (!offer?.outputs) return offer;
  const rows = offer.outputs, can = kindsWith(answersWith);
  return { ...offer, outputs: rows.flatMap(row => {
    if (!named) return !row.kinds || !open && row.kinds.some(k => can.includes(k)) ? [row] : [];
    const { kinds: some, ...sure } = row, own = rulesOf(row.outputs).filter(r => named.includes(r));
    // The load of the ask can be what shut a rule out, so a row for every model stays where the check offers nothing of it.
    if (!own.length) return some ? [] : [row];
    return own.length === rulesOf(row.outputs).length ? [sure] : own.filter(r => !rows.some(o => o.outputs === r)).map(outputs => ({ ...sure, outputs }));
  }) };
}
export interface Stop {
  fact: string;
  step: string;
  /** What the next check changes. null: nothing else can be ordered, so no line asks again. Absent: the ordinary line. */
  again?: Record<string, string | number | undefined> | null;
}
/** What was asked, as far as a reason can be about it. */
export interface Asked { gpu: string | null; count: number | null; /** RightNow said that a run on this very setup starts. */ open?: boolean | undefined; engine?: unknown; version?: unknown; load?: number | undefined; preference?: unknown; /** The goals of the ask, as they were typed. */ focus?: unknown }

/** The reasons that name the GPU type alone. Of a name in no list they are no reason at all: nobody knows the card. */
export const BY_KIND: readonly string[] = ["gpu_kind_not_offered", "engine_card", "gpus_unproven"];
const BY_COUNT: readonly string[] = ["gpu_count_not_offered", "heads_do_not_split", "gpu_count_off_road", "gpus_do_not_split", "count_not_offered", "multi_gpu"];
/** over_size alone has more causes than the weights, so its own words stand. */
const BY_SIZE = "weights_do_not_fit";
/** The reasons that the catalog can answer. For any other one it is not read. */
export const offerAnswers = (word: string | null | undefined): boolean => word != null && [...BY_KIND, ...BY_COUNT, BY_SIZE, "high_load", "first_token"].includes(word);

/** RightNow's word for the goal that the first word comes sooner. */
const FIRST_WORD = "first_word";

const NAMED = 4;
const or = (xs: readonly (string | number)[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}` : xs.join(""));
/** Counts as a person reads them: "1", "1 or 2", "1, 2, 4 or 8", and "1 to 64" for a whole row of them. */
export const countWords = (counts: readonly number[]): string =>
  (counts.length > 3 && counts.at(-1)! - counts[0]! === counts.length - 1 ? `${counts[0]} to ${counts.at(-1)}` : or(counts));
/** What RightNow says of a card: with how many of them a run on a customer's own computer starts today. Whole numbers from 1 to 64, each larger than the one before. Whatever else stands there is no word. */
export const ownCounts = (v: unknown): readonly number[] | undefined =>
  Array.isArray(v) && v.length > 0 && v.every((n, i) => Number.isInteger(n) && n > (i === 0 ? 0 : v[i - 1]) && n <= 64) ? v as number[] : undefined;
/** The default for both the check and the lend. A busy GPU still counts. */
export const ownCountHere = (counts: readonly number[], here: number): number | undefined => counts.findLast(n => n <= here);

export const gpusOf = (n: number): string => `${n} GPU${n === 1 ? "" : "s"}`;
/** "1 GPU", "1 or 2 GPUs". */
export const startsOn = (counts: readonly number[]): string => counts.length === 1 ? gpusOf(counts[0]!) : `${countWords(counts)} GPUs`;
/** The number here is a reading, never a count that somebody typed. Only the catalog can offer a choice. */
export function ownCountWords(counts: readonly number[] | undefined, of: { here?: number; ofKind?: boolean; lendOne?: boolean; count?: number } = {}): string {
  if (!counts?.length) return "";
  const { here, count } = of;
  const fact = `A run starts on ${startsOn(counts)} today.${here === undefined ? "" : ` This computer has ${here}${of.ofKind ? " of this kind" : ""}.`}`;
  if (!of.lendOne || count === undefined || !counts.includes(count) || (here !== undefined && here <= count)) return fact;
  const how = count === 1 ? "the number of a free GPU from rightnow doctor" : `the numbers of the ${count} to lend, with a comma between them`;
  return `${fact} ${here === undefined ? `If that computer has more than ${gpusOf(count)}, add` : "When you lend it, add"} --gpus and ${how}.`;
}

/** The GPU types by name, a few at most. The only one there is comes with its counts. */
const kinds = (gpus: NonNullable<Offer["gpus"]>): string => (gpus.length === 1 ? setup(gpus[0]!.name, gpus[0]!.counts) : gpus.length > NAMED ? `${gpus.slice(0, NAMED).map(g => g.name).join(", ")} and ${gpus.length - NAMED} more in rightnow catalog` : or(gpus.map(g => g.name)));
const setup = (name: string, counts: readonly number[]): string => `${name} with ${countWords(counts)} ${counts.length === 1 && counts[0] === 1 ? "GPU" : "GPUs"}`;
/** What a run can start with today on GPUs that RightNow rents, in one sentence. Nothing where the catalog did not say, and nothing where it names none: a run on the person's own GPUs may start all the same. */
export const orderToday = (offer: Offer | null): string => (offer?.gpus?.length ? `Today you can order ${kinds(offer.gpus)}.` : "");
/** What RightNow itself names for this very ask in place of one that no run takes: it passed all that a Start asks. Absent: nothing else can be ordered for it. */
export interface Instead { gpu_kind: string; count: number; /** Absent for a model that no serving engine serves: its run is measured beside the model's own library. */ engine?: string }
export function readInstead(v: unknown): Instead | null {
  const o = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  return o && typeof o.gpu_kind === "string" && /^[a-z0-9][a-z0-9_-]{0,31}$/.test(o.gpu_kind) && Number.isInteger(o.count) && (o.count as number) >= 1 && (o.count as number) <= 64 &&
    ((o.engine ?? undefined) === undefined || (typeof o.engine === "string" && /^[a-z0-9][a-z0-9_.-]{0,31}$/.test(o.engine))) ? { gpu_kind: o.gpu_kind, count: o.count as number, ...((o.engine ?? undefined) !== undefined && { engine: o.engine as string }) } : null;
}
/** A run on a person's own computer takes another number of the very GPU that was asked about. No other setup stands in for it. */
export const insteadFor = (i: Instead | null | undefined, asked: { personal: boolean; gpu_kind?: unknown; gpu_count?: unknown }): Instead | null =>
  i && (!asked.personal || (i.gpu_kind === asked.gpu_kind && i.count !== asked.gpu_count)) ? i : null;
const OURS = " on our GPUs", THEIRS = ", for your own GPUs";
/** `noEngine`: the ask named an engine or a version that no run takes, so none is named in the answer either: Start would refuse that one too. `theirs`: the ask was about the person's own GPUs. Whoever wants the model on their own computer has to read whose GPUs these are. */
export const insteadWords = (i: Instead, name: (kind: string) => string, { noEngine = false, theirs = false }: { noEngine?: boolean; theirs?: boolean } = {}): string => `Today you can order ${i.count}x ${name(i.gpu_kind)}${theirs ? "" : OURS} for this very model${theirs ? THEIRS : ""}${noEngine || i.engine === undefined ? "" : `, with the engine ${i.engine}`}.`;
/** The same of a setup that is open by the answer itself, with no engine named. */
export const openWords = (gpu: string, count: number, theirs: boolean, name: (kind: string) => string): string => `Today you can order ${count}x ${name(gpu)}${theirs ? "" : OURS} for this very model${theirs ? THEIRS : ""}.`;
/** What an agent does with it: its own check is next, and the person is asked first. */
export const INSTEAD_STEP = "RightNow names that one for this model. Ask whether the person wants it, and only then run next.";
/** The next check for it. An engine that somebody asked for and no run takes is not asked for again. */
export const insteadAgain = (i: Instead): Record<string, string | number | undefined> => ({ gpu: i.gpu_kind, count: i.count, engine: undefined, "engine-version": undefined });

/** The count for the next check: the one asked where it is offered, else the first that is. Always a number: a line with a gap in it leads nowhere. */
const countOf = (counts: readonly number[], asked: number | null): number => (asked !== null && counts.includes(asked) ? asked : counts[0]!);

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

/** The catalog's row for a rule. RightNow's older word covers both rules that are not identical. */
const rowOf = (offer: Offer | null, rule: AnswerRule) =>
  offer?.outputs?.find(o => o.outputs === rule) ?? offer?.outputs?.find(o => rulesOf(o.outputs).includes(rule));
/** That row for the rule that the answers of this very check are held to, where that rule takes several requests at once. */
const ownRow = (offer: Offer | null, rule: AnswerRule | undefined) => {
  if (rule === undefined || rule === "identical") return undefined;
  const row = rowOf(offer, rule);
  return row && row.max_load !== 1 ? row : undefined;
};
/** The most requests at once a run is offered for: by the rule that its answers are held to, else by any rule. null is no limit, undefined is not known. */
export function loadToday(offer: Offer | null, rule?: AnswerRule): number | null | undefined {
  const own = ownRow(offer, rule);
  if (own) return own.max_load;
  const limits = offer?.outputs?.map(o => o.max_load) ?? [];
  return !limits.length ? undefined : limits.reduce((most, limit) => (most === null || limit === null ? null : Math.max(most, limit)));
}
/** The same for identical answers alone. */
const loadIdentical = (offer: Offer | null): number | null | undefined => offer?.outputs?.find(o => o.outputs === "identical")?.max_load;

/** Which rule holds the answers at a load that identical ones are not offered for. Nothing where the rule of this check takes that load itself. */
export function ruleToday(offer: Offer | null, rule?: AnswerRule): string {
  const same = loadIdentical(offer), most = loadToday(offer);
  if (most === undefined || same === most || ownRow(offer, rule)) return "";
  const wider = (limit: number | null) => same === undefined || limit === null || (same !== null && limit > same);
  const names = [...new Set((offer?.outputs ?? []).flatMap(o => (o.outputs !== "identical" && wider(o.max_load) ? rulesOf(o.outputs).map(answersName) : [])))].map(name => name[0]!.toLowerCase() + name.slice(1));
  return ` ${same == null ? "The" : `Above ${requestLoad(same)}, the`} answers are ${or(names)}, not identical.`;
}

const upTo = (n: number, calls?: boolean): string => `${n === 1 ? "" : "up to "}${loadWords(n, calls)}`;
const mostWith = (rule: AnswerRule, most: number, calls?: boolean): string => `${answersWith(rule)}, a run takes ${upTo(most, calls)}.`;
/** Why no run holds its answers to this rule at so many requests at once, by RightNow's own list. null: it takes them, or the list says nothing of it. */
export function tooMany(offer: Offer | null, rule: AnswerRule, load: number, calls?: boolean): string | null {
  const most = rowOf(offer, rule)?.max_load;
  return most == null || most >= load ? null : mostWith(rule, most, calls);
}
/** Said where a check offers no identical answers, and no target's load is what shuts them out. */
const NOT_CHECKED = "Identical answers cannot be checked for this model today.";
/** A usual load beside identical answers: that run starts, and is measured at one. With any other rule it is measured at their number. */
const oneByOne = (calls?: boolean): string => `${answersWith("identical")} the run is measured ${loadWords(1, calls)}.`;
/** How many requests at once an ask names, and what RightNow makes of that number. */
export interface AskedLoad { load: number | undefined; /** The check answered for it. */ heard: boolean; /** The model answers with text. */ text: boolean; /** RightNow said that it writes none, so the number is how many go in one call. */ calls?: true }
/**
 * The target's own number, else the one inside the goals: the check hears both, and the run is measured at it. A usual load is
 * the Start page's alone. The check and the step to that page read it here, so the two never name two rules.
 */
export const askedLoad = (target: { at_load: number } | null, goals: readonly Goal[] | null | undefined, usual: number | undefined, answersWith?: string | null, calls = false): AskedLoad => {
  const heard = target?.at_load ?? focusLoad(goals);
  return { load: heard ?? usual, heard: heard !== null, text: answersWith === "text", ...(calls && { calls: true as const }) };
};
/**
 * The rules of a check for this very ask, with `why` where the load, or a check without identical answers, has a say in it.
 * `heard`: the load is the target's or a goal's, which the check answered for. A usual load goes to the Start page alone, and
 * there it moves the rule only for a model that answers with text, or to the rule that RightNow recommends. `own`: the rule
 * that the person named. It is never changed for them: `why` then says what it means at their load, with the rule that takes it.
 */
export function answersAt(said: AnswersOffer, offer: Offer | null, { load = 1, heard, text, calls }: AskedLoad, own?: AnswerRule): AnswersOffer {
  if (own && own !== "identical") return said;
  if (!said.offered.includes("identical")) {
    // A load that the check heard shuts them out too, and the list alone tells which of the two it was.
    const why = heard && load > 1 ? tooMany(offer, "identical", load, calls) ?? (loadIdentical(offer) === undefined ? null : NOT_CHECKED) : NOT_CHECKED;
    return why ? { ...said, why } : said;
  }
  // What is recommended goes with everything that is prepared here. One that does not take this load is no advice for it.
  if (said.recommended && said.recommended !== said.stands && tooMany(offer, said.recommended, load, calls)) {
    const { recommended, next_step, ...rest } = said;
    said = { ...rest, ...askRule(said.offered, said.stands) };
  }
  const rule = own ?? said.stands, few = tooMany(offer, rule, load, calls);
  const why = load < 2 ? null : heard ? few : rule === "identical" && (few || !rowOf(offer, rule)) ? oneByOne(calls) : null;
  if (!why) return said;
  // RightNow's own recommendation first, then the strictest one that its list names for this load.
  const left = said.offered.filter(r => !tooMany(offer, r, load)), recommended = left.find(r => r === said.recommended);
  const stands = recommended ?? left.find(r => rowOf(offer, r)) ?? left[0];
  if (!stands) return said;
  if (heard || !own && stands !== "identical" && (text || recommended)) {
    const offered = heard ? left : said.offered;
    return { ...askRule(offered, stands, recommended, true), stands, ...(recommended && { recommended }), offered, why };
  }
  const { next_step, ...rest } = said, other = [stands, ...left].find(r => r !== "identical");
  return { ...rest, ...(!own && next_step && { next_step }), stands: rule, why: other ? `${why} To measure ${loadWords(load, calls)}: --answers ${other}.` : why };
}
/** Why no run starts here with the rule that the person named, with the one that stands in its place, or null. A usual load is no such reason, a target's or a goal's is. */
export function answersStop(said: AnswersOffer, offer: Offer | null, asked: AskedLoad, own: AnswerRule): { fact: string; stands: AnswerRule } | null {
  const { load, heard, calls } = asked, rule = answersFor(said, own), today = answersAt(said, offer, asked), stands = answersFor(today) ?? today.stands, { why } = today;
  if (rule === null) return { fact: why ?? `Answers: ${answersName(own)} is not offered for this setup.`, stands };
  const few = heard && load !== undefined ? tooMany(offer, rule, load, calls) : null;
  return few && stands !== rule ? { fact: few, stands } : null;
}

/**
 * For an ask with no target, line by line: what to say when several people use the model at once, and how the next check
 * takes it. A no stands only where no rule takes more than one request at a time. Nothing where it is not known.
 * `asked`: the step beside it asks for the target already, with its flags.
 */
export function severalToday(offer: Offer | null, rule?: AnswerRule, asked = false): string[] {
  const most = loadToday(offer, rule), held = ruleToday(offer, rule).trim();
  if (most === undefined) return [];
  if (most === 1) return ["This setup takes one request at a time today."];
  return ["Several people at once? Say how many, and how soon an answer should be there.",
    ...(asked ? [] : ["The next check takes both: --target-ms MS --at-load LOAD.",
      `MS is milliseconds per token. LOAD is the requests at once${most === null ? "" : `, at most ${most}`}.`]), ...(held ? [held] : [])];
}

/** A name of no list says nothing about the card: whoever has it hears that the name is unknown, never that they need another GPU. */
export const unknownGpu = (kind: string): Stop => ({ fact: `RightNow does not know a GPU named ${kind.toUpperCase()}.`,
  step: "The names it knows are in rightnow catalog. On the computer with that GPU, --gpu here reads the card itself." });

/** What was measured at the refused load compares nothing at another one. */
const UNMEASURED = { "yours-today": undefined, "today-gpu": undefined, "today-engine": undefined, "today-engine-version": undefined };

/** A reason as RightNow named it, with what can be ordered in its place. null: the reason's own words stand. */
export function stopToday(word: string | null | undefined, offer: Offer | null, asked: Asked): Stop | null {
  if (word == null) return null;
  const today = offer?.gpus ?? null, listed = today?.find(g => g.kind === asked.gpu);
  const others = { engine: undefined, "engine-version": undefined }, version = asked.version != null ? ", or this version of it" : "";
  if (word === "engine_not_offered" || word === "engine_other") return { fact: `This run does not take this engine${version}.`, step: exactStep("engine_not_offered"), again: others };
  // The first word as a preference is not run today. As a goal it is, where the list says so: then the wish itself stays.
  if (word === "first_token") {
    if (asked.preference !== word) return null;
    const fact = "Today's run measures the time per token, not the first word.", about = "This is about the goal, not the model.", goals = typeof asked.focus === "string" ? asked.focus.split(",") : [];
    const kept = goals.some(g => g.split(":")[0] === FIRST_WORD);
    if (kept) return { fact, step: `${about} --focus already asks for the first word, so --preference is left out.`, again: { preference: undefined } };
    if (offer?.goals?.includes(FIRST_WORD)) return { fact, step: `${about} Ask for the first word with --focus ${FIRST_WORD} in its place. A limit in ms can follow it after a colon.`,
      again: { preference: undefined, focus: [...goals, FIRST_WORD].join(",") } };
    return { fact, step: `${about} If speed per user is fine as the goal, check again without --preference.`, again: { preference: undefined } };
  }
  if (BY_KIND.includes(word)) {
    // An older RightNow has one word for a GPU type and an engine it does not take. Its own list says which: a type that can be ordered is not the reason.
    if (asked.engine != null && (!today || listed || asked.open)) {
      const sure = listed || asked.open;
      return { fact: `This run does not take this engine${version}${sure ? "" : ", or this GPU type"}.`,
        step: exactStep("engine_not_offered") + (sure ? "" : " If the answer is the same, choose another GPU type."), again: others };
    }
    if (!offer || listed || asked.open) return null;
    const near = asked.gpu === null || offer.kinds.includes(asked.gpu) ? null : nearKind(offer, asked.gpu);
    const unknown = asked.gpu !== null && !offer.kinds.includes(asked.gpu) ? unknownGpu(asked.gpu) : null;
    if (!near && (!today || (unknown && !today.length))) return unknown;
    const one = today?.find(g => g.kind === near) ?? (today?.length === 1 ? today[0] : undefined);
    return { fact: unknown?.fact ?? "This GPU type cannot start a run today.", step: [near && `Did you mean ${near}?`, orderToday(offer)].filter(Boolean).join(" "),
      ...(one ? { again: { gpu: one.kind, count: countOf(one.counts, asked.count) } } : near ? { again: { gpu: near, count: asked.count ?? 1 } }
        : today?.length ? { again: { gpu: today[0]!.kind, count: countOf(today[0]!.counts, asked.count) } } : { again: null }) };
  }
  if (!today || !listed) return null;
  if (BY_COUNT.includes(word)) {
    const split = ["heads_do_not_split", "gpus_do_not_split", "multi_gpu"].includes(word), counts = listed.counts.filter(n => n !== asked.count);
    // A list that holds the refused count cannot say why it was refused.
    if (!split && counts.length < listed.counts.length) return null;
    const fact = split ? "This model does not split across this many GPUs." : "This number of GPUs cannot be ordered today.";
    return counts.length ? { fact, step: `Today you can order ${setup(listed.name, counts)}.`, again: { count: countOf(counts, null) } }
      : { fact, step: `No other number of ${listed.name} can start a run today. Run rightnow catalog to see other GPUs.`, again: null };
  }
  if (word === BY_SIZE) {
    const more = listed.counts.filter(n => n > (asked.count ?? 0)), rest = today.filter(g => g !== listed), fact = "This model's weights do not fit on these GPUs.";
    if (!more.length && !rest.length) return { fact, step: `Choose a smaller model. ${asked.count}x ${listed.name} is the largest setup that can be ordered today.`, again: null };
    return { fact, step: `Choose more GPU memory or a smaller model. Today you can order ${or([...(more.length ? [setup(listed.name, more)] : []), ...(rest.length ? [kinds(rest)] : [])])}.`,
      again: more.length ? { count: countOf(more, null) } : { gpu: rest[0]!.kind, count: countOf(rest[0]!.counts, asked.count) } };
  }
  if (word !== "high_load") return null;
  // A rule that only some kinds of model have sets no most for one whose kind nobody told.
  const most = offer?.outputs?.some(o => o.kinds) ? null : loadToday(offer), same = loadIdentical(offer), load = asked.load ?? Infinity;
  const only = (n: number) => (n === 1 ? "Only --at-load 1" : `--at-load 1 to ${n}`);
  if (most != null && load > most) return { fact: `Today a run takes ${upTo(most)}.`, step: `${only(most)} can be ordered today.${ruleToday(offer)}`, again: { "at-load": most, ...UNMEASURED } };
  // Another rule takes this load, and RightNow refused it here: this setup is offered with identical answers alone.
  return same == null || load <= same ? null : { fact: mostWith("identical", same), step: `${only(same)} can be ordered for this setup today.`, again: { "at-load": same, ...UNMEASURED } };
}
