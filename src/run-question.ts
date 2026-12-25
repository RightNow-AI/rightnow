import { utcWords } from "./one-job.ts";
import { timesFast, timesOnTop } from "./core/times.ts";
import { pctOf } from "./run-agent.ts";

/**
 * A question of RightNow's engine during a run: the member `question` of the order while one is open, and `last_question`
 * once it closed. It is a code and numbers, never a sentence, so what a person or an agent reads here is the run page's own
 * words, kept in this CLI. It is answered on the run's page: this CLI has no way to answer, and says so by giving the link
 * alone. What silence does is said with each question.
 */
export const QUESTIONS = ["open_usual", "shared_card", "what_counts", "most_at_once", "longest_prompt", "longest_answer", "same_beginning", "memory_share", "start_minutes",
  "others_on_card", "more_time", "faster_as_accurate", "answers_not_repeatable"] as const;
type Code = (typeof QUESTIONS)[number];
export interface RunQuestion {
  id: string;
  /** "unknown": a code of a newer RightNow. The page shows that question; nothing of it is repeated here. */
  code: Code | "unknown";
  asked_utc: string | null;
  /** When silence decides. */
  until_utc: string | null;
  /** `assumed`: how many requests at once the run is measured with, since nobody said a number. `planned`: what it is made for until somebody says another
   *  number. `pays_from`: how many tokens alike at the start help. `gain_pct`: of a version, as the judge is sure of it. */
  values?: { assumed?: number; planned?: number; pays_from?: number; gain_pct?: number; times_at_least?: number };
}
const BY = ["agent", "person", "silence", "run_ended"] as const;
/** `number`: the answer to a question that asks for one, in place of an option. */
export interface LastQuestion { id: string; code: Code | "unknown"; option?: string; number?: number; by: (typeof BY)[number] }

const ID = /^q_[A-Za-z0-9_-]{8,40}$/, TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?Z$/;
export const isQuestionId = (v: string): boolean => ID.test(v);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const codeOf = (v: unknown): Code | "unknown" => (QUESTIONS as readonly unknown[]).includes(v) ? (v as Code) : "unknown";
const timeOf = (v: unknown): string | null => (typeof v === "string" && TIME.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const within = (v: unknown, least: number, most: number): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= least && v <= most ? v : undefined);
const whole = (v: unknown, [least, most]: Range): number | undefined => (Number.isInteger(v) ? within(v, least, most) : undefined);
type Range = readonly [least: number, most: number];
const TOKENS: Range = [1, 10_000_000];
/** The whole number that a question brings, and the one that answers it, each in RightNow's own range. A code that is not here has neither. */
const NUMBERS: Readonly<Partial<Record<Code, { brings: "assumed" | "planned" | "pays_from"; range: Range; answer?: Range }>>> = {
  open_usual: { brings: "assumed", range: [1, 1_024] },
  most_at_once: { brings: "planned", range: [1, 100_000] },
  longest_prompt: { brings: "planned", range: TOKENS },
  longest_answer: { brings: "planned", range: TOKENS },
  same_beginning: { brings: "pays_from", range: TOKENS, answer: [0, TOKENS[1]] },
  memory_share: { brings: "planned", range: [1, 100] },
  start_minutes: { brings: "planned", range: [1, 1_440] },
};
const numbersOf = (code: Code | "unknown") => (code === "unknown" ? undefined : NUMBERS[code]);

export function readQuestion(v: unknown): RunQuestion | null {
  const o = obj(v);
  if (o === null || typeof o.id !== "string" || !ID.test(o.id)) return null;
  const code = codeOf(o.code), n = obj(o.values), of = numbersOf(code), brought = of && whole(n?.[of.brings], of.range), gain = within(n?.gain, 0.001, 1e4);
  const values = code === "faster_as_accurate" && gain !== undefined ? { gain_pct: pctOf(gain), times_at_least: timesOnTop(gain) } : of && brought !== undefined ? { [of.brings]: brought } : null;
  return { id: o.id, code, asked_utc: timeOf(o.asked_utc), until_utc: timeOf(o.until_utc), ...(values && { values }) };
}

/** The short form of it on a run's row in a list: that this run asks something, and by when, where the row says that much. */
export interface Asked { code: Code | "unknown"; until_utc: string | null }
export function readAsked(b: Record<string, unknown>): { asks: true; question?: Asked } | null {
  const q = obj(b.question);
  return b.asks !== true ? null : { asks: true, ...(q && { question: { code: codeOf(q.code), until_utc: timeOf(q.until_utc) } }) };
}

const AS_STOCK = ["as_stock"] as const;
const OPTIONS: Readonly<Record<Code, readonly string[]>> = { open_usual: ["unknown"], shared_card: ["yes", "no", "unknown"], others_on_card: ["yes", "no"],
  what_counts: ["first_word", "whole_answer", "both"], most_at_once: AS_STOCK, longest_prompt: AS_STOCK, longest_answer: AS_STOCK, same_beginning: AS_STOCK, memory_share: AS_STOCK, start_minutes: AS_STOCK, more_time: ["extend", "end"],
  faster_as_accurate: ["take", "keep_identical"], answers_not_repeatable: ["as_accurate", "stop"] };
export function readLastQuestion(v: unknown): LastQuestion | null {
  const o = obj(v), by = BY.find(x => x === o?.by);
  if (o === null || by === undefined || typeof o.id !== "string" || !ID.test(o.id)) return null;
  const code = codeOf(o.code), option = code === "unknown" ? undefined : OPTIONS[code].find(x => x === o.option), of = numbersOf(code), number = of && whole(o.number, of.answer ?? of.range);
  if (number !== undefined) return { id: o.id, code, number, by };
  return option === undefined && by !== "run_ended" ? null : { id: o.id, code, option: option ?? "none", by };
}

const num = (v: number): string => v.toLocaleString("en-US");
const tokens = (v: number): string => `${num(v)} ${v === 1 ? "token" : "tokens"}`;
const atOnce = (v: number): string => (v === 1 ? "one request at a time" : `${num(v)} requests at once`);
const STAYS = "This run stays as you ordered it.";
/** What is so, what is asked, and what silence does: the run page's sentences. `agents`: a question that not the owner alone may answer. */
const WORDS: Readonly<Record<Code, { fact: (v: NonNullable<RunQuestion["values"]>) => string; ask: string; silence: string; agents?: true }>> = {
  open_usual: { fact: v => `You gave no number of requests at once${v.assumed === undefined ? "" : `, so we measure with ${atOnce(v.assumed)}`}.`,
    ask: "How many does one of your servers usually have open at once?", silence: `${STAYS} The number helps your next one.`, agents: true },
  shared_card: { fact: () => "We measure with the GPU to itself.", ask: "Do other programs use that GPU while your model runs?", silence: STAYS, agents: true },
  others_on_card: { fact: () => "We do not count on memory that other programs may need.", ask: "Do other programs use that GPU while your model runs?", silence: STAYS, agents: true },
  what_counts: { fact: () => "We weigh the first word and the whole answer alike.", ask: "Which of the two counts more for you?", silence: STAYS, agents: true },
  most_at_once: { fact: v => (v.planned === undefined ? "You gave no highest number of requests at once." : `We plan for ${atOnce(v.planned)}, at the most.`),
    ask: "How many does one of your servers have open at once, at the most?", silence: STAYS, agents: true },
  longest_prompt: { fact: v => (v.planned === undefined ? "You gave no length for your longest prompt." : `We plan for prompts of up to ${tokens(v.planned)}.`),
    ask: "How many tokens has your longest prompt?", silence: STAYS, agents: true },
  longest_answer: { fact: v => (v.planned === undefined ? "You gave no length for your longest answer." : `We plan for answers of up to ${tokens(v.planned)}.`),
    ask: "How many tokens has your longest answer?", silence: STAYS, agents: true },
  same_beginning: { fact: v => `Prompts that begin alike can be read faster${v.pays_from === undefined ? "" : `, from ${tokens(v.pays_from)} on`}.`,
    ask: "How many tokens at the start are the same in every prompt?", silence: STAYS, agents: true },
  memory_share: { fact: v => (v.planned === undefined ? "You gave no limit for the GPU's memory." : `We plan to use up to ${v.planned}% of the GPU's memory.`),
    ask: "How much of the GPU's memory may your model take?", silence: STAYS, agents: true },
  start_minutes: { fact: v => (v.planned === undefined ? "You gave no limit for how long a start may take." : `We plan for a start of up to ${num(v.planned)} ${v.planned === 1 ? "minute" : "minutes"}.`),
    ask: "How many minutes may your server take to start?", silence: STAYS, agents: true },
  more_time: { fact: () => "A check found a version that is faster than the original, and the run ends when its budget is used.", ask: "Go on for longer?", silence: "Without an answer the run ends as planned." },
  faster_as_accurate: { fact: v => `A version is ${v.times_at_least === undefined ? "faster" : `at least ${timesFast(v.times_at_least)}`}. Its answers are as accurate as the original's, and not letter for letter the same.`,
    ask: "Take it?", silence: "Without an answer we go on looking for the same answers." },
  answers_not_repeatable: { fact: () => "The original does not repeat its own answers, so no version can be held to the same ones.", ask: "Hold them to as accurate as the original?", silence: "Without an answer the run stops." },
};
/** What is so and what it asks. */
export function questionWords(q: Pick<RunQuestion, "code" | "values">): string {
  if (q.code === "unknown") return "This run asks a question. Its page shows it.";
  const { fact, ask } = WORDS[q.code];
  return `${fact(q.values ?? {})} ${ask}`;
}
/** A code that this CLI does not know is the owner's: nobody here can say that an agent may answer it. */
export function questionSay(q: RunQuestion, link: string): string {
  const words = q.code === "unknown" ? null : WORDS[q.code], until = q.until_utc === null ? "" : ` You can answer until ${utcWords(q.until_utc)}.`;
  return `RightNow's engine asks you something about this run. ${questionWords(q)}${words ? ` ${words.silence}` : ""}${until} ${words?.agents ? "You can answer on" : "Only you can answer, on"} the run's page: ${link}.`;
}
