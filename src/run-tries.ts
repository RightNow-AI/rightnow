import type { AgentEnd } from "./run-agent.ts";

/**
 * How many tries a run without a gain had, as its page counts them. RightNow names it for such an end alone: a gain says
 * itself what was tried, and a run that never began tried nothing on this model.
 */
const MOST = 1_000_000;
const NO_COUNT: ReadonlySet<string> = new Set(["kept", "gain_no_kit", "cannot_start"]);

/** Undefined where nothing is known: no count, one of a wrong form, or an end that has none. */
export function readTries(v: unknown, end: AgentEnd | null | undefined): number | undefined {
  return end && !NO_COUNT.has(end) && typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MOST ? v : undefined;
}

/** In a few words, behind the end itself. */
export const triesSaid = (n: number): string => (n === 0 ? "nothing tried" : n === 1 ? "1 try" : `${n} tries`);
