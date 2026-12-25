import { fitHint } from "./core/output.ts";

/**
 * How strictly a run holds the answers to the original's: the three rules of the Start page, in its own words. RightNow says
 * with each check which of them a setup takes, and which one stands where nobody chooses. Where it says nothing, nothing is
 * said here. A rule is called recommended only where RightNow says so.
 */
export const ANSWER_RULES = ["identical", "as_accurate", "written"] as const;
export type AnswerRule = (typeof ANSWER_RULES)[number];
export interface AnswersOffer { /** For a coding agent alone, where there is a choice. */ next_step?: string;
  stands: AnswerRule; recommended?: AnswerRule; offered: AnswerRule[];
  /** What the load that was asked, or a check without identical answers, means for the rule (offer.ts answersAt). */ why?: string }

const WORDS: Readonly<Record<AnswerRule, { name: string; answers: string; help: string }>> = {
  identical: { name: "Identical", answers: "identical answers", help: "Bit for bit the same in our tests. It leaves less room for speed." },
  as_accurate: { name: "As accurate as the original", answers: "answers as accurate as the original", help: "Last digits may differ. Together the answers are as close to exact as the original's own." },
  written: { name: "As accurate as your own server today", answers: "answers as accurate as your own server today", help: "No engine repeats texts under load, so every word is checked in exact arithmetic." },
};
export const answersName = (r: AnswerRule): string => WORDS[r].name;
/** The rule inside a sentence: "With identical answers". */
export const answersWith = (r: AnswerRule): string => `With ${WORDS[r].answers}`;
/** What a coding agent does with a choice. Nothing where there is one rule alone. `carried`: the next command holds --answers already, with that rule where it is known. An order without --answers opens its Start page as answersFor says. */
export const askRule = (offered: readonly AnswerRule[], stands: AnswerRule, recommended?: AnswerRule, carried: AnswerRule | boolean = false): { next_step?: string } => (offered.length < 2 ? {} : {
  next_step: `Ask the person which rule they want for the answers${recommended ? `, and recommend ${recommended}, also for "I don't know"` : ""}. Then ${carried ? "put their word behind --answers in" : "add --answers with their word to"} the next command${typeof carried === "string" ? `, which carries ${carried}` : ""}. Without it the Start page opens with ${recommended ?? stands}.` });
/** The rules that a word of the catalog stands for. Its older word covers both that are not identical. */
export const rulesOf = (word: AnswerRule | "near_identical"): readonly AnswerRule[] => (word === "near_identical" ? ["as_accurate", "written"] : [word]);
/** The same word in whole sentences, for whoever reads the catalog's answer. */
export function ruleSays(word: AnswerRule | "near_identical"): string {
  const rules = rulesOf(word);
  return `${rules.length > 1 ? "One of these rules, and the check says which. " : ""}${rules.map(r => `${WORDS[r].name}: ${WORDS[r].help}`).join(" ")}`;
}

/** What a check says of it, or null: nothing to choose, or a rule that stands and is not among the offered ones. */
export function readAnswers(b: Record<string, unknown>): AnswersOffer | null {
  if (!Array.isArray(b.answers_offered)) return null;
  const offered = ANSWER_RULES.filter(r => (b.answers_offered as unknown[]).includes(r)), named = (word: unknown) => offered.find(r => r === word);
  // A press that names no rule is held to identical answers, and refused where they are not offered: so an offered one stands there, whatever else was sent.
  const stands = !offered.includes("identical") ? named(b.answers_recommended) ?? named(b.answers_default) ?? offered[0] : b.answers_default == null ? offered[0] : named(b.answers_default);
  // A default other than identical is the page's recommendation too. The two words never come together.
  const recommended = named(b.answers_recommended) ?? (stands !== "identical" ? stands : undefined);
  return stands && offered.some(r => r !== "identical") ? { stands, ...(recommended && { recommended }), offered, ...askRule(offered, stands, recommended) } : null;
}

/**
 * What a finished run's own check of the answers came to: the rule they were held to, how many requests were asked, and how
 * many answers lay outside it. Counts alone: a run without a gain can have some outside, so nothing here says that they passed.
 */
export interface AnswersHeld { rule?: AnswerRule; asked: number; outside: number }
/** Read in its closed form alone. A rule that this CLI does not know is another form, and then nothing is said of it. */
export function readAnswersHeld(v: unknown): AnswersHeld | null {
  const o = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}, rule = ANSWER_RULES.find(r => r === o.rule);
  const asked = Number.isSafeInteger(o.asked) ? (o.asked as number) : 0, outside = Number.isSafeInteger(o.outside) ? (o.outside as number) : -1;
  return asked < 1 || outside < 0 || outside > asked || (o.rule != null && !rule) ? null : { ...(rule && { rule }), asked, outside };
}
const count = (n: number): string => n.toLocaleString("en-US");
/**
 * For whoever reads the answer, and in the rows of a terminal. It says what the check counted and never more: under a rule of
 * accuracy one answer may lie a little further off than the original's own, so nothing here says that each one is as accurate.
 */
export function answersHeldSay({ rule, asked, outside }: AnswersHeld): string {
  if (!rule) return `${count(asked)} ${asked === 1 ? "request" : "requests"} asked, ${count(outside)} ${outside === 1 ? "answer" : "answers"} outside the rule.`;
  const same = rule === "identical", most = asked === 1 ? "The one answer that we checked was " : outside > 0 ? `${count(outside)} of the ${count(asked)} answers that we checked ${outside === 1 ? "was" : "were"} ` : "";
  if (outside > 0) return `${most}${same ? "not the same as the original's" : "outside the accuracy rule"}.`;
  if (same) return `${most || `All ${count(asked)} answers that we checked were `}the same as the original's, bit for bit.`;
  return most ? `${most}not outside the accuracy rule.` : `None of the ${count(asked)} answers that we checked was outside the accuracy rule.`;
}
export const answersHeldRows = (h: AnswersHeld): [string, string][] => fitHint(answersHeldSay(h), 56).split("\n").map((line, i) => [i === 0 ? "answers" : "", line]);

/**
 * The rule that everything prepared here carries: the ready line, the Start page's link and the card. It is the person's own
 * word where this setup takes it. Where they named none it is the one that RightNow recommends, else the one that stands. The
 * two that are not identical are one choice to a person, and which of them a setup takes is RightNow's to say. Null: the wish
 * is not offered here.
 */
export function answersFor(offer: AnswersOffer, wish?: AnswerRule): AnswerRule | null {
  if (wish === undefined || offer.offered.includes(wish)) return wish ?? offer.recommended ?? offer.stands;
  return wish === "identical" ? null : offer.offered.find(r => r !== "identical") ?? null;
}

/** Said before anybody opens the page: which rule the ready line and its link carry, what it means, why that one, and that the page changes it. */
export function answersSay(offer: AnswersOffer, stands: AnswerRule): string {
  const other = offer.offered.find(r => (stands === "identical") !== (r === "identical"));
  const mark = (r: AnswerRule) => (r === offer.recommended && offer.offered.includes("identical") ? ", recommended" : "");
  return `Answers: ${WORDS[stands].name}${mark(stands)}. ${WORDS[stands].help}${offer.why ? ` ${offer.why}` : ""}${other ? ` The Start page also offers ${WORDS[other].name}${mark(other)}: ${WORDS[other].help}` : ""}`;
}

/** The Start page with that rule. It stands before the reference behind the #, and the page takes it out before it compares anything. */
export const withAnswers = (link: string, rule: AnswerRule | null | undefined): string => (rule ? `${link}${link.includes("?") ? "&" : "?"}answers=${rule}` : link);
/** The rule that such a link opens the page with. Null: it names none that this CLI knows. */
export const answersIn = (link: string): AnswerRule | null => {
  const said = URL.canParse(link) ? new URL(link).searchParams.get("answers") : null;
  return ANSWER_RULES.find(r => r === said) ?? null;
};
