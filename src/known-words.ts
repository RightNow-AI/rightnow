import { near } from "./core/args.ts";
import { ERRORS } from "./core/codes.ts";
import { usage, CliError } from "./core/errors.ts";
import { requestLoad } from "./core/load.ts";
import { focusText, GOALS, goalMeant, GOALS_TODAY, holdFocus, holdShape, wishRefused, type Goal, type GoalOffer } from "./focus.ts";
import { PREFERENCES } from "./job/job.ts";
import { dropListWords, keepListWords, type GpuNames } from "./list-words.ts";
import { countWords, loadToday, offerOf } from "./offer.ts";
import { gpuName, utcWords, type Candidate } from "./one-job.ts";
import type { Catalog } from "./remote.ts";
import { wishOf } from "./wishes.ts";

/**
 * The words of a check that RightNow takes from a list: one preference, and the goals of --focus. Which of them a run
 * takes today is the catalog's to say, and a word can open there without a release of this CLI. So a word of neither
 * list is unknown to this version and never called impossible. It is said before anybody is asked for a yes, because a
 * slip that comes back as fine costs a person one question for nothing.
 */
type Flag = "preference" | "focus";
const OURS: Readonly<Record<Flag, readonly string[]>> = { preference: PREFERENCES, focus: GOALS };
/** The words that RightNow's own list holds, where it was read. A list that names none says nothing. */
const listed = (flag: Flag, list: Catalog | null | undefined): readonly string[] =>
  (flag === "preference" ? list?.preferences : list?.focus?.map(g => g.goal)) ?? [];

// The last list that this very process read. The MCP server lives for days, a single command never has one. It holds for
// minutes, for one sign-in and for the address that gave it, because another workspace or another RightNow can have more.
const FRESH_MS = 15 * 60_000;
const address = (): string => process.env.RIGHTNOW_API_URL ?? "";
interface Seen { list: Catalog; at: number; /** Whose list it is, where a sign-in read it and its name can stand in a line. The public one is nobody's. */ workspace?: string }
let last: Seen & { from: string } | null = null;
/** A name in quotes: one that could end them, or that moves the cursor, is not said. */
const NAME = /^[^"\p{C}\p{Zl}\p{Zp}]{1,60}$/u;
/** How a list calls its GPUs, in the members of RightNow's own answer, for a later command that asks nobody. A maker's word that says nothing stays such a word. */
function namesIn({ gpus, suppliedVendors, ownCards, ownBoards, boardKinds, ownStarts, anyOwnCard, startsNow, lendOne }: Catalog): GpuNames {
  const rows = gpus.map(({ kind, vendor, counts, places, memory_gb }) => ({ kind, ...(vendor !== null && { vendor }), counts, ...(places && { places }), ...(memory_gb !== undefined && { memory_gb }) }));
  const mapped = new Map<string, { maker: string; kind: string } | null>();
  for (const { card, maker, kind } of boardKinds ?? []) {
    const was = mapped.get(card);
    mapped.set(card, was === undefined || (was !== null && was.maker === maker && was.kind === kind) ? { maker, kind } : null);
  }
  const chip = (card: string) => {
    const exact = mapped.get(card);
    return { chip: ownBoards?.get(card) ?? card, ...(exact && { gpu_kind: exact.kind, ...(exact.maker && { maker: exact.maker }) }) };
  };
  const cards = ownStarts?.map(({ card, counts }) => ({ ...chip(card), ...(counts && { own_counts: counts }) })) ?? (ownCards && [...ownCards].map(chip));
  return { gpus: [...rows, ...(suppliedVendors ?? []).filter(claim => !rows.some(row => row.kind === claim.kind && row.vendor === claim.vendor)).map(({ kind, vendor }) => ({ kind, vendor: vendor ?? "?" }))], ...(cards && { own_cards: cards }), ...(anyOwnCard && { any_own_card: anyOwnCard }), ...startsNow, ...(lendOne && { lend_one: lendOne }) };
}
export const rememberList = (list: Catalog, at = Date.now(), workspace?: string): Catalog => (
  (last = { list, at, from: address(), ...(workspace !== undefined && NAME.test(workspace) && { workspace }) }), keepListWords(list.gpus.filter(g => !g.places || g.places.includes("theirs")).map(({ kind }) => ({ kind })), at, namesIn(list)), list);
export const forgetList = (): void => { last = null; dropListWords(); };
export const seenList = (now = Date.now(), most = FRESH_MS): Seen | null => (last && last.from === address() && now - last.at >= 0 && now - last.at < most ? last : null);

/** The goals that a list read a short while ago offers: none where it names none, undefined where no list was read. */
export const goalsOffered = (list: Catalog | null | undefined = seenList()?.list): readonly GoalOffer[] | undefined => list ? list.focus ?? [] : undefined;

export interface Words { preference: string; focus?: readonly Goal[] | undefined }
/** The first word of a check that neither this version nor RightNow's list has. */
export function unknownWord(words: Words, list?: Catalog | null): { flag: Flag; given: string } | null {
  for (const [flag, given] of [["preference", words.preference], ...(words.focus ?? []).map(g => ["focus", g.goal])] as [Flag, string][]) {
    if (!OURS[flag].includes(given) && !listed(flag, list).includes(given)) return { flag, given };
  }
  return null;
}

const NOUN: Readonly<Record<Flag, string>> = { preference: "preference", focus: "goal" };
/** The word that was meant, where one is clearly like it: by its letters, or as the only one that begins with it. */
function meant(given: string, words: readonly string[]): string | undefined {
  const begins = given.length > 2 ? words.filter(w => w.startsWith(given)) : [];
  return near(given, words, true) ?? (begins.length === 1 ? begins[0] : undefined);
}
const didYouMean = (word: string | undefined): string => (word ? `Did you mean ${word}? ` : "");

const asTyped = (words: Words, given: string): string => focusText((words.focus ?? []).filter(g => g.goal === given).slice(0, 1));

/** Said by this version alone, where RightNow cannot be asked: in a preview, and with nobody signed in. */
export function refuseUnknown(words: Words, list: Catalog | null | undefined = seenList()?.list): void {
  const word = unknownWord(words, list);
  if (!word) return void (words.focus && holdShape(words.focus));
  const wish = word.flag === "focus" ? wishOf(asTyped(words, word.given)) : undefined;
  if (wish) throw wishRefused(wish, goalsOffered(list));
  const { flag, given } = word, known = [...new Set([...OURS[flag], ...listed(flag, list)])], close = meant(given, known) ?? (flag === "focus" ? goalMeant(given) : undefined);
  const error = new CliError("usage", `This version of rightnow knows no ${NOUN[flag]} named ${given}.`, "usage",
    `${didYouMean(close)}It knows ${known.join(", ")}. ${flag === "focus" ? GOALS_TODAY : "RightNow may take a newer one: rightnow catalog lists today's."} Nothing was sent.`,
    { data: { flag, given, known, ...(close && { nearest: close }), sent: false } });
  // The words above about the list are for a coding agent. A person reads the goal that was meant, with their number.
  if (flag === "focus") Object.assign(error, { person: `${close ? `Did you mean --focus ${asTyped(words, given).replace(given, close)}?` : `It knows ${known.join(", ")}.`} Nothing was sent.` });
  throw error;
}

/** With RightNow's own list read for such a word. One that it holds goes on, and a list that names none leaves it to the check. */
export function refuseUnlisted(words: Words, list: Catalog): void {
  const word = unknownWord(words, list);
  if (word?.flag === "focus") return holdFocus(words.focus!, list.focus);
  if (!word || !list.preferences.length) return;
  const known = list.preferences, close = meant(word.given, known);
  throw new CliError("preference_not_offered", `RightNow takes no preference named ${word.given} today.`, ERRORS.preference_not_offered.exit,
    `${didYouMean(close)}It takes ${known.join(", ")}. The model was not sent.`, { retry: false, data: { flag: word.flag, given: word.given, known, ...(close && { nearest: close }), sent: false } });
}

/** A closed word of this CLI alone, such as the rule for the answers. */
export function closedWord<T extends string>(flag: string, given: string, words: readonly T[]): T {
  const word = words.find(w => w === given);
  if (word) return word;
  const close = meant(given, words);
  throw usage(`--${flag} takes one of ${words.join(", ")}.`, didYouMean(close).trim() || undefined);
}

export interface Previewed extends Words { candidates: readonly Candidate[]; load?: number | undefined; /** On GPUs of their own, a person's or a company's, where the list of the GPUs that RightNow rents refuses nothing. */ theirs?: boolean }
/** What this check asks for and RightNow's list does not offer. */
function notOffered(ask: Previewed, list: Catalog): string[] {
  const offer = offerOf(list), most = loadToday(offer), goals = listed("focus", list);
  return [
    ...(ask.theirs ? [] : ask.candidates).flatMap(c => {
      const row = list.gpus.find(g => g.kind === c.gpu_kind), today = row?.open_counts;
      if (!row) return [`a GPU named ${c.gpu_kind}`];
      // A type of which the list does not say what starts today is not refused by it.
      return today === undefined || today.includes(c.gpu_count) ? [] : [`${c.gpu_count}x ${gpuName(c.gpu_kind)}${today.length ? ` (${countWords(today)} can be ordered)` : ""}`];
    }),
    ...(list.preferences.length && !list.preferences.includes(ask.preference) ? [`the preference ${ask.preference}`] : []),
    ...(ask.load !== undefined && typeof most === "number" && ask.load > most ? [`${requestLoad(ask.load)} (at most ${most})`] : []),
    ...(ask.focus ?? []).filter(g => !goals.includes(g.goal)).map(g => `the goal ${g.goal}`),
  ];
}

/** The last words of a preview that read no list. A view that has no such tool leaves them out. */
export const CATALOG_LISTS = "rightnow catalog lists what can be ordered today.";

/**
 * What stands in a preview in place of a mark at each row: what is known to be refused, by which list and from when, and
 * what only the check can say. This CLI holds no list of cards or loads, because one inside a program is wrong on the
 * day RightNow opens the next. `leftOut` is what this version itself knows of Start, with its own date.
 */
export function beforeCheck(ask: Previewed, leftOut: string | null, seen = seenList()): string[] {
  const refused = seen ? notOffered(ask, seen.list) : [];
  // A preview reads no sign-in, so it cannot tell whether another one was made since. It says whose list this was.
  const when = seen && `${seen.workspace === undefined ? "" : `for the workspace "${seen.workspace}" `}of ${utcWords(new Date(seen.at).toISOString())}`;
  return [
    ...(seen ? [refused.length ? `Refused today by RightNow's list ${when}: ${refused.join(", ")}.` : `RightNow's list ${when} refuses nothing here.`] : []),
    ...(leftOut ? [leftOut] : []),
    seen ? "Only the check says if it fits and what it costs." : "Only the check says if it fits, what it costs and what RightNow takes today.",
    ...(seen ? [] : [CATALOG_LISTS]),
  ];
}
