import { utcWords } from "./one-job.ts";
import { pctWords, pctOf } from "./run-agent.ts";

/**
 * A question of RightNow's engine during a run: the member `question` of the order while one is open, and `last_question`
 * once it closed. It is a code and numbers, never a sentence, so what a person or an agent reads here is this CLI's own.
 * Only the person answers, on the run's page: this CLI has no way to answer, and says so by giving the link alone. Silence
 * is always the choice that spends nothing, loosens nothing and moves nothing.
 */
export const QUESTIONS = ["answers_not_repeatable", "faster_as_accurate", "more_time"] as const;
type Code = (typeof QUESTIONS)[number];
export interface RunQuestion {
  id: string;
  /** "unknown": a code of a newer RightNow. The page shows that question; nothing of it is repeated here. */
  code: Code | "unknown";
  asked_utc: string | null;
  /** When silence decides. */
  until_utc: string | null;
  /** The numbers of the question, absent for a reader who may not see the order's money. */
  values?: { gain_pct?: number; minutes?: number; cents?: number };
}
export interface LastQuestion { id: string; code: Code | "unknown"; option: string; by: "person" | "silence" | "run_ended" }

const ID = /^q_[A-Za-z0-9_-]{8,40}$/, TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?Z$/;
export const isQuestionId = (v: string): boolean => ID.test(v);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const codeOf = (v: unknown): Code | "unknown" => (QUESTIONS as readonly unknown[]).includes(v) ? (v as Code) : "unknown";
const timeOf = (v: unknown): string | null => (typeof v === "string" && TIME.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const within = (v: unknown, least: number, most: number): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= least && v <= most ? v : undefined);

export function readQuestion(v: unknown): RunQuestion | null {
  const o = obj(v);
  if (o === null || typeof o.id !== "string" || !ID.test(o.id)) return null;
  const code = codeOf(o.code), n = obj(o.values), minutes = within(n?.minutes, 1, 1440), cents = within(n?.cents, 1, 1e10), gain = within(n?.gain, 0.001, 1e4);
  const values = code === "faster_as_accurate" && gain !== undefined ? { gain_pct: pctOf(gain) }
    : code === "more_time" && Number.isInteger(minutes) && Number.isInteger(cents) ? { minutes: minutes!, cents: cents! } : null;
  return { id: o.id, code, asked_utc: timeOf(o.asked_utc), until_utc: timeOf(o.until_utc), ...(values && { values }) };
}

const OPTIONS: Readonly<Record<Code, readonly string[]>> = { answers_not_repeatable: ["as_accurate", "stop"], faster_as_accurate: ["take", "keep_identical"], more_time: ["extend", "end"] };
export function readLastQuestion(v: unknown): LastQuestion | null {
  const o = obj(v), by = (["person", "silence", "run_ended"] as const).find(x => x === o?.by);
  if (o === null || by === undefined || typeof o.id !== "string" || !ID.test(o.id)) return null;
  const code = codeOf(o.code), option = code === "unknown" ? undefined : OPTIONS[code].find(x => x === o.option);
  return option === undefined && by !== "run_ended" ? null : { id: o.id, code, option: option ?? "none", by };
}

const usd = (cents: number): string => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** What it asks, in one or two sentences. */
export function questionWords(q: RunQuestion): string {
  const v = q.values;
  if (q.code === "answers_not_repeatable") return "The original does not give the same answer twice, so identical answers cannot be checked. Go on with answers as accurate as the original's, or stop?";
  if (q.code === "faster_as_accurate") return `A version is ${v?.gain_pct !== undefined ? `at least ${pctWords(v.gain_pct)}` : "faster"}. Its answers are as accurate as the original's, and not identical. Take it, or stay with identical answers?`;
  if (q.code === "more_time") return `The gain still grows, and the run's limit comes. Go on${v?.minutes !== undefined ? ` for up to ${v.minutes.toLocaleString("en-US")} more minutes, for at most ${usd(v.cents!)} more` : " longer"}, or end as planned?`;
  return "This run asks a question. Its page shows it.";
}
/** What silence does. */
const SILENCE: Readonly<Record<Code, string>> = { answers_not_repeatable: "the run stops", faster_as_accurate: "it stays with identical answers", more_time: "it ends as planned" };
export function questionSay(q: RunQuestion, link: string): string {
  const until = q.until_utc !== null && q.code !== "unknown" ? ` Without an answer by ${utcWords(q.until_utc)}, ${SILENCE[q.code]}, and nothing more is charged for that.` : "";
  return `RightNow's engine asks you something about this run. ${questionWords(q)} Only you can answer, on the run's page: ${link}.${until}`;
}
