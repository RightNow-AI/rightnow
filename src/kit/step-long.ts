import { bad, whole } from "./step.ts";

/**
 * How long a text a kit's server takes, as RightNow's judge tried it: everything about it stands in this file, the members,
 * their form and the lines for a person. Each member may be missing, for a kit from before it was said.
 */
export const LONG = ["longest", "longest_at_once", "longest_first"] as const;
export interface StepLong {
  /** How many tokens a question and its answer may be together. Null: the kit does not say, and then neither do the other two. */
  longest: number | null;
  /** How many texts of that length were open together, among usual requests. More were not tried. */
  longest_at_once: number | null;
  /** How many times as long as from the original the first word of one took that was asked by itself. No gain is told for such texts. */
  longest_first: number | null;
}

/** `serve`: the member of the kit's own manifest.json. */
export function longOf(serve: Record<string, unknown>): StepLong {
  const [longest, at_once] = ([["longest", 2 ** 30], ["longest_at_once", 4096]] as const).map(([k, most]) => serve[k] == null ? null : whole(serve[k], `serve.${k}`, 1, most)) as [number | null, number | null];
  const first = serve.longest_first ?? null;
  if (first !== null && (typeof first !== "number" || !Number.isFinite(first) || first < 0 || first > 1000)) throw bad("serve.longest_first");
  if (longest === null && (at_once !== null || first !== null)) throw bad("serve.longest");
  return { longest, longest_at_once: at_once, longest_first: first as number | null };
}

/** As the judge rounds it, up: a wait is never said shorter than it was seen. */
const times = (n: number): string => (Math.ceil(Number((n * 100).toFixed(6))) / 100).toFixed(2);
/** One plain line for each that the kit says. */
export const longWords = (s: StepLong): string[] => [
  ...(s.longest === null ? [] : [`a question and its answer together: up to ${s.longest.toLocaleString("en-US")} tokens, as our judge tried it`]),
  ...(s.longest_at_once === null ? [] : [`texts of that length at once, as many as were tried: ${s.longest_at_once.toLocaleString("en-US")}`]),
  ...(s.longest_first === null ? [] : [`the first word to one of them took ${times(s.longest_first)} times the original's time`]),
];
/** The same for a program, under names that say what each counts. What the kit does not say is absent. */
export const longData = (s: StepLong) => ({ ...(s.longest !== null && { longest_tokens: s.longest }), ...(s.longest_at_once !== null && { longest_at_once: s.longest_at_once }), ...(s.longest_first !== null && { longest_first_times: s.longest_first }) });
