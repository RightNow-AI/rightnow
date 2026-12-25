import { number } from "./step-papers.ts";
import { atItsBest, bad, obj, whole, type StepManifest } from "./step.ts";

/**
 * How late the last answers of the judge's own starts came: of the original on the side that the gain is counted against, and
 * of the kit. Both are told as they are, the kit's too where it is the longer one, and nothing is made of the two: the gain is
 * the one factor that was proved. A kit without the member says nothing of it, and neither does this CLI.
 */
type Pair = { original: number; kit: number };
type Late = { /** Within so many milliseconds 99 of 100 came. Null: one of the two gave fewer than 100. */ of_100: Pair | null; most: Pair };
export interface Slowest extends Late { answers: Pair; /** The same for the first part of an answer, where answers come in parts. */ first: Late | null }

const MOST_MS = 1e9, AT = "judged.slowest";
function late(v: unknown, enough: boolean, more: readonly string[] = []): Late {
  const x = obj(v, AT, ["of_100", "most", ...more]), pair = (p: unknown): Pair => { const y = obj(p, AT, ["original", "kit"]); return { original: number(y.original, AT, 0, MOST_MS), kit: number(y.kit, AT, 0, MOST_MS) }; };
  const out = { of_100: x.of_100 === null ? null : pair(x.of_100), most: pair(x.most) };
  if ((out.of_100 !== null) !== enough || (out.of_100 && (out.of_100.original > out.most.original || out.of_100.kit > out.most.kit))) throw bad(AT);
  return out;
}
export function slowestOf(v: unknown): Slowest {
  const x = obj(v, AT, ["answers", "of_100", "most", "first"]), a = obj(x.answers, AT, ["original", "kit"]);
  const answers = { original: whole(a.original, AT, 1, 1e9), kit: whole(a.kit, AT, 1, 1e9) }, enough = answers.original >= 100 && answers.kit >= 100;
  return { answers, ...late(x, enough, ["answers", "first"]), first: x.first === null ? null : late(x.first, enough) };
}

/** Never rounded: the kit's stand rounded up in the kit, and the original's down. */
const ms = (n: number): string => `${n.toLocaleString("en-US", { maximumFractionDigits: 3 })} ms`;
export function slowestSays(s: Pick<StepManifest, "kind" | "judged">): string[] {
  const j = s.judged, x = j.slowest, count = (n: number): string => n.toLocaleString("en-US");
  if (!x) return [];
  const original = atItsBest(j) ? "the original at its best" : "the original", took = (l: Late): string => `The slowest took ${ms(l.most.original)} and ${ms(l.most.kit)}.`;
  const two = (p: Pair, how: string): string => `${how} ${ms(p.original)} with ${original}, and ${how.endsWith("within") ? "within " : ""}${ms(p.kit)} with this kit.`;
  return [
    ...(x.of_100 ? [two(x.of_100, "99 of 100 answers came within"), took(x)] : [two(x.most, "The slowest answer took")]),
    // Beside a second machine's figures these are still those of the one that judged the kit.
    `We counted ${count(x.answers.original)} and ${count(x.answers.kit)} answers, ${j.elsewhere ? "on the machine that judged the kit" : "where the gain was measured"}.`,
    ...(x.first === null ? [] : x.first.of_100 ? [two(x.first.of_100, "The first part of an answer: 99 of 100 came within"), took(x.first)] : [two(x.first.most, "The slowest first part of an answer took")]),
    ...(j.measured === "here" && s.kind === "call" ? ["Those times are of the model's step alone, without what a call of this kit adds in your program."] : []),
  ];
}
