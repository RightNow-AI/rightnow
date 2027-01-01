import { CliError } from "./core/errors.ts";
import { ERRORS } from "./core/codes.ts";
import { wishIn, wishOf, wishSays, type Offered, type Wish } from "./wishes.ts";

/**
 * What the buyer wants a run to work on: up to five goals, the most important first, each with one number or none. A closed
 * form on purpose. The person says it in words to their own coding agent, which turns the words into goals. No sentence of
 * theirs goes to RightNow, so this CLI has no place for one. Which goals a run can aim for is RightNow's to say
 * (`focus_offered` in GET /catalog): a goal opens there without a release of this CLI, and nothing is offered that a run
 * could not measure.
 */
export interface Goal { goal: string; value: number | null }
export interface GoalOffer { goal: string; says: string; unit: string | null; least: number | null; most: number | null }
const CODE = /^[a-z][a-z_]{2,23}$/, MOST_GOALS = 5, MOST_NEW = 4;
const num = (v: number): string => v.toLocaleString("en-US", { maximumFractionDigits: 3 });

/** The words of a goal, the same as on the Start page: without a number, with one, and its unit. A goal that this CLI does not know yet is named by its code. */
const WORDS: Readonly<Record<string, { none: string | null; with: (n: string, one: boolean) => string; unit: string }>> = {
  whole_answer: { none: "answers finish sooner", with: n => `each answer is done within ${n} ms`, unit: "ms" },
  first_word: { none: "the first word comes sooner", with: n => `the first word comes within ${n} ms`, unit: "ms" },
  words_after: { none: "the words after it come faster", with: n => `at most ${n} ms for each word piece after the first`, unit: "ms a word piece" },
  at_once: { none: null, with: (n, one) => `${n} ${one ? "request" : "requests"} at the same time`, unit: "requests" },
  all_together: { none: "more requests a second", with: (n, one) => `${n} ${one ? "request" : "requests"} a second, all together`, unit: "requests a second" },
  cost: { none: "each request costs less", with: n => `each request costs ${n}% less on these GPUs`, unit: "percent less" },
  longest_text: { none: "texts as long as today", with: n => `texts of up to ${n} word pieces`, unit: "word pieces" },
  less_memory: { none: "it needs less GPU memory", with: n => `at most ${n} GB of GPU memory`, unit: "GB" },
  ready_sooner: { none: "the server is ready sooner after a start", with: n => `the server is ready within ${n} s of a start`, unit: "seconds" },
};
/** The goals that this version has words for. RightNow may take others: its catalog says which stand today. */
export const GOALS: readonly string[] = Object.keys(WORDS);
/** The usual names of the same measure. Each says one goal and no other, so it is taken as that goal. */
const SAME: Readonly<Record<string, readonly string[]>> = {
  first_word: ["ttft", "first_token", "time_to_first_token", "first_output"],
  words_after: ["tpot", "itl", "inter_token_latency", "time_per_output_token"],
  at_once: ["concurrency", "concurrent_users", "concurrent_requests"],
  all_together: ["rps", "qps", "requests_per_second", "requests_per_sec"],
};
/** What people call these goals. A word that is not in SAME may mean another thing: it only names the goal in a refusal, and nothing is ever set by it. */
const CALLED: Readonly<Record<string, readonly string[]>> = {
  whole_answer: ["latency", "answer_time", "response_time"],
  first_word: SAME.first_word!,
  words_after: SAME.words_after!,
  at_once: [...SAME.at_once!, "users"],
  all_together: ["throughput", ...SAME.all_together!],
  cost: ["price", "lower_cost", "cheaper"],
  longest_text: ["context", "context_length", "long_context"],
  less_memory: ["memory", "vram", "gpu_memory"],
  ready_sooner: ["cold_start", "startup"],
};
/** Seconds as ms, with no dust of the multiplication behind the point. */
export const inMs = (s: string): number => Math.round(Number(s) * 1e6) / 1e3;
/** The goal that such a word stands for, with or without its unit behind it. */
export const goalMeant = (word: string): string | undefined => {
  const w = word.trim().toLowerCase().replaceAll("-", "_").replace(/^target_|_(?:ms|s|gb)$/g, "");
  return Object.keys(CALLED).find(goal => goal === w || CALLED[goal]!.includes(w));
};
/**
 * The goal that such an item means, written as --focus takes it: ttft:300 is first_word:300. In a sentence it is the goal
 * whose name stands there, with the number before ms or s. It only goes into a refusal, like the word above.
 */
export function goalAs(item: string): string | undefined {
  const m = /^\s*([\w-]{2,40})(?:\s*[:=]\s*(\d{1,9}(?:\.\d{1,3})?)\s*(ms|s)?)?\s*$/i.exec(item), said = `_${item.slice(0, 200).toLowerCase().replace(/[^a-z0-9.]+/g, "_")}_`;
  const goal = goalMeant(m?.[1] ?? item) ?? (m ? undefined : Object.keys(CALLED).find(g => [g, ...CALLED[g]!].some(w => w.includes("_") && said.includes(`_${w}_`))));
  const [, n, unit] = m ? [m[0], m[2], m[3] ?? /[_-](m?s)$/i.exec(m[1]!)?.[1]] : /_(\d{1,9}(?:\.\d{1,3})?)_?(ms|s)_/.exec(said) ?? [];
  return goal && goal + (n === undefined ? "" : `:${unit?.toLowerCase() === "s" && goal !== "ready_sooner" ? inMs(n) : n}`);
}
/**
 * The goal that an item says by the usual name of the same measure, or by its own name with a unit, written as --focus takes
 * it: ttft:300 and time-to-first-token:0.3s are first_word:300. Undefined: it is written so already, or may mean another thing.
 */
export function usualGoal(item: string, offered?: Offered): string | undefined {
  const m = /^\s*([a-z][a-z_-]{1,39}?)(?:\s*[:=]\s*\d{1,9}(?:\.\d{1,3})?\s*(ms|s)?)?\s*$/i.exec(item), word = m?.[1]!.toLowerCase().replaceAll("-", "_");
  if (!word || offered?.some(o => o.goal === word)) return undefined;
  const plain = word.replace(/^target_|_(?:ms|s)$/g, ""), timed = m![2] !== undefined || /_(?:ms|s)$/.test(word), goal = GOALS.find(g => g === plain || SAME[g]?.includes(plain));
  if (!goal || timed && !WORDS[goal]!.unit.startsWith("ms")) return undefined;
  // Its own name in other letters is no usual name: the goal is written as the Start link writes it.
  if (goal === plain && /[A-Z]/.test(m![1]!)) return undefined;
  const as = goalAs(item);
  return as === item.trim() ? undefined : as;
}
/** Which goals stand today is the catalog's to say. */
export const GOALS_LISTED = "rightnow catalog --json names in data.focus_offered the goals that a run takes today, and none where that line is missing.";
/** Behind the list of goals. One that nothing here has a word for is told as it is. */
export const GOALS_TODAY = `What none of these says, no option sets: tell the person. ${GOALS_LISTED}`;
const plain = (goal: string): string => goal.replaceAll("_", " ");
export function goalWords(g: Goal): string {
  const w = Object.hasOwn(WORDS, g.goal) ? WORDS[g.goal]! : null;
  return g.value === null ? w?.none ?? plain(g.goal) : w?.with(num(g.value), g.value === 1) ?? `${plain(g.goal)} ${num(g.value)}`;
}

/**
 * What became of each goal, from the first minute of the run on: RightNow works it out in one place, so no page, mail or
 * command comes to another figure. `start` is the original at its BEST settings, never as somebody runs it today. A goal
 * without a number is never `reached`, it is better or it is not.
 */
export interface Reached extends Goal { start: number | null; ours: number | null; word: (typeof REACHED)[number] }
const REACHED = ["reached", "nearer", "not_nearer", "not_measured"] as const;
const figureOf = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12 ? v : null);
export function readReached(v: unknown): Reached[] | null {
  if (!Array.isArray(v)) return null;
  const all: Reached[] = [];
  for (const r of v.slice(0, MOST_GOALS)) {
    const { goal, value, start, ours, word } = (typeof r === "object" && r !== null ? r : {}) as Record<string, unknown>;
    if (typeof goal !== "string" || !CODE.test(goal) || all.some(a => a.goal === goal) || !(REACHED as readonly unknown[]).includes(word)) continue;
    all.push({ goal, value: bound(value), start: figureOf(start), ours: figureOf(ours), word: word as Reached["word"] });
  }
  return all.length ? all : null;
}
/** A figure of a goal with its unit. One without a word of ours is its plain number. */
function figure(goal: string, v: number): string {
  if (goal === "cost") return `${num(Math.abs(v))}% ${v < 0 ? "more" : "less"} for each request`;
  const unit = Object.hasOwn(WORDS, goal) ? WORDS[goal]!.unit : null;
  return unit === null ? num(v) : `${num(v)} ${unit === "seconds" ? "s" : unit}`;
}
const cameOf = (g: Reached, ended: boolean): string => g.word === "reached" ? "reached" : g.word === "not_measured" ? (ended ? "not measured" : "not measured yet")
  : g.value === null ? (g.word === "nearer" ? "better" : "no better") : g.word === "nearer" ? "nearer, not reached" : "not nearer";
/** Under the result, in the buyer's order. The number of requests at once is what all is measured with, and no result of its own. */
export const reachedRows = (all: readonly Reached[], ended: boolean): [string, string | null][] => all.flatMap((g, i): [string, string | null][] => [
  [all.length > 1 ? `goal ${i + 1}` : "goal", g.goal === "at_once" && g.word !== "not_measured" ? goalWords(g) : `${goalWords(g)}: ${cameOf(g, ended)}`],
  ...(g.goal !== "at_once" && g.ours !== null ? [["", `${figure(g.goal, g.ours)}${g.goal !== "cost" && g.start !== null ? `, the original at its best settings ${figure(g.goal, g.start)}` : ""}`] as [string, string]] : []),
]);

const notTaken = (which: string, message: string, offered?: readonly GoalOffer[], hint: string = ERRORS.focus_not_taken.next): CliError => new CliError("focus_not_taken", message, ERRORS.focus_not_taken.exit, hint,
  { data: { which, ...(offered && { focus_offered: offered }) }, retry: false });
/** A wish in a line that orders or records: it is never left out in silence, so the line is refused with what the wish means. */
export const wishRefused = (wish: Wish, offered: Offered): CliError => new CliError("usage", wish.says, "usage",
  [wishSays([wish], offered).slice(wish.says.length).trim(), "Run the same line without that word in --focus. Nothing was sent."].filter(Boolean).join(" "), { data: { flag: "focus", sent: false } });
/** The same for a wish that the list took and the answer to this very order does not. */
export const wishGone = (wish: Wish): CliError => new CliError("wishes_not_taken", wish.says, ERRORS.wishes_not_taken.exit, ERRORS.wishes_not_taken.next, { data: { about: wish.sent?.about }, retry: false });
/** `whole_answer,at_once:32`, the same writing as in the Start link. Anything else is refused before a request. `offered`: RightNow's list, where it was read, so a word that it takes is a goal. */
export function parseFocus(text: string | undefined, offered?: Offered): Goal[] | null {
  if (text === undefined) return null;
  const goals = text.split(",").map(given => {
    const item = usualGoal(given, offered) ?? given;
    const m = /^\s*([a-z][a-z_]{2,23})(?::(\d{1,9}(?:\.\d{1,3})?))?\s*$/.exec(item);
    const wish = m ? offered?.some(o => o.goal === m[1]) ? undefined : wishOf(item) : wishIn(item);
    if (wish) throw wishRefused(wish, offered);
    if (!m) {
      const meant = goalAs(item), goals = `It takes no sentence. The goals are ${GOALS.join(", ")}.`;
      throw Object.assign(new CliError("usage", "--focus takes goals with a number or none, the most important first: whole_answer,at_once:32.", "usage", `${meant ? `Did you mean ${meant.split(":")[0]}? ` : ""}${goals} ${GOALS_TODAY}`),
        { person: meant ? `Did you mean --focus ${meant}? It takes no sentence.` : goals });
    }
    return { goal: m[1]!, value: m[2] === undefined ? null : Number(m[2]) };
  });
  if (goals.length > MOST_GOALS) throw notTaken("too_many", `A run takes at most ${MOST_GOALS} goals.`);
  if (new Set(goals.map(g => g.goal)).size !== goals.length) throw notTaken("twice", "Each goal stands once.");
  return goals;
}
export const focusText = (goals: readonly Goal[]): string => goals.map(g => g.goal + (g.value === null ? "" : `:${g.value}`)).join(",");

const bound = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
/** What RightNow's catalog says a run can aim for. Undefined: it says nothing of it, as every server before this one. */
export function readFocusOffer(v: unknown): GoalOffer[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const all: GoalOffer[] = [];
  for (const r of v.slice(0, 32)) {
    if (typeof r !== "object" || r === null) continue;
    const { goal, least, most } = r as Record<string, unknown>;
    if (typeof goal !== "string" || !CODE.test(goal) || all.some(o => o.goal === goal)) continue;
    const w = Object.hasOwn(WORDS, goal) ? WORDS[goal]! : null;
    // A goal newer than this CLI is shown by its own letters: a few of them, never a page of a server's words.
    if (!w && all.filter(o => o.unit === null).length >= MOST_NEW) continue;
    all.push({ goal, says: w?.none ?? (w ? "more requests at the same time" : plain(goal)), unit: w?.unit ?? null, least: bound(least), most: bound(most) });
  }
  return all;
}

/** What a goal needs by its own meaning, whatever RightNow offers. */
export function holdShape(goals: readonly Goal[], offered?: readonly GoalOffer[]): void {
  for (const g of goals) {
    if (g.value === null && Object.hasOwn(WORDS, g.goal) && WORDS[g.goal]!.none === null) throw notTaken("out_of_bounds", `${g.goal} needs a number, as ${g.goal}:32.`, offered);
    // So many requests a second say nothing without how many are open.
    if (g.goal === "all_together" && !goals.some(x => x.goal === "at_once")) throw notTaken("not_measured_here", "all_together goes with at_once, as at_once:32,all_together.", offered);
  }
}

/** Holds the goals to what is offered, before anything is sent. RightNow holds them again. */
export function holdFocus(goals: readonly Goal[], offered: readonly GoalOffer[] | undefined): void {
  if (!offered?.length) throw notTaken("not_measured_here", `A run cannot aim for a goal of your own today: ${goals.map(goalWords).join(", ")}.`, undefined, "Nothing was asked or charged. Run the same check without --focus: it costs nothing.");
  for (const g of goals) {
    const o = offered.find(x => x.goal === g.goal);
    if (!o) throw notTaken("unknown_goal", `A run cannot aim for ${g.goal} today.`, offered);
    if (g.value !== null && (g.value < (o.least ?? 0) || g.value > (o.most ?? Infinity))) {
      throw notTaken("out_of_bounds", `${g.goal} takes ${o.most === null ? `${num(o.least ?? 0)} or more` : `${num(o.least ?? 0)} to ${num(o.most)}`}${o.unit ? ` ${o.unit}` : ""}.`, offered);
    }
  }
  holdShape(goals, offered);
}

/** No run takes an engine that somebody chose, with or without a sign-in, so nobody is sent to a sign-in to hear it. */
export const NO_OWN_ENGINE = "Start takes no engine of your choice today. RightNow picks it, and the run's page names it.";
/** Beside every goal that a run takes, wherever one is said. */
export const NOT_A_PROMISE = "A goal, not a promise.";
/** Said word for word before anybody opens the Start page. Pressing Start confirms it. */
export const focusSay = (goals: readonly Goal[]): string =>
  `This is what we will aim for: ${goals.length === 1 ? goalWords(goals[0]!) : goals.map((g, i) => `${i + 1}. ${goalWords(g)}`).join(", ")}. ${NOT_A_PROMISE} How exact the answers are stays as you chose.`;
export const FOCUS_ASK = "What has to be fast? Say it in your own words.";
/** For a coding agent, beside the goals in the catalog. */
export const FOCUS_STEP = `Ask the person, unless they have said it already: ${FOCUS_ASK} Turn the answer into the goals in data.focus_offered, the most important first, and add them to rightnow check as --focus GOAL:NUMBER,GOAL. ` +
  "Never send their words. Say plainly which wish has no goal here. If they don't know, leave --focus out.";
/** How many requests at once the goals name. That is what the run is measured at, as it is for a target. A goal without a number says nothing of it. */
export const focusLoad = (goals: readonly Goal[] | null | undefined): number | null => goals?.find(g => g.goal === "at_once")?.value ?? null;
/** Before the reference behind the #, like the rule for the answers. */
export const withFocus = (link: string, goals: readonly Goal[] | null): string => (goals ? `${link}${link.includes("?") ? "&" : "?"}focus=${focusText(goals)}` : link);
