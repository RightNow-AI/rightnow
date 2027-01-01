/** Money that comes back. RightNow keeps the rules. The CLI only says them, each where RightNow's own answer does. */
import { usd } from "./core/money.ts";

/**
 * What comes back of the fixed part, by RightNow's own word: `true` for all of it, `per_gpu` for the fixed amount for each GPU
 * alone, where a share of At most is taken at the start too. Any other word says nothing.
 */
const BACK = new Map<unknown, string>([[true, "The fixed part"], ["per_gpu", "The fixed amount for each GPU"]]);
/** The same part by its name alone, or null where RightNow names none. */
export const backWord = (word: unknown): string | null => BACK.get(word) ?? null;
/** Of a check: what this very run would do. */
export function noGainReturns(word: unknown): string[] {
  const part = BACK.get(word);
  return part ? [`A run that finds no gain is charged for the work it did. ${part} returns to your balance.`] : [];
}

/** Beside a charge that is mostly the fixed amount for each GPU, by RightNow's own word (charged_most). No figure comes with it. */
export const MOST_FIXED = "Most of the charge is the fixed amount for your GPU, which is charged once GPU work has started.";

/** The same for a company's run on its own GPUs, in the run page's own words. */
export const MOST_FIXED_THEIRS = "Most of this is the fixed amount per GPU. It applied when our first version was made available to your machine. The rest is for the work done.";

/** What was charged for. It names the run and no part of it: the fixed amount is most of some charges. `stopped`: its buyer pressed Stop run. */
export const chargedFor = (stopped: boolean): string => (stopped ? "for this run up to the stop" : "for this run");

/**
 * What a run without a gain says of its money, to whoever pays, the same for every such end: how much is back, then what was
 * charged and for what. `money`: both amounts, once both are final. `whole`: the sentence of a whole return, which names no
 * sum. `end`: whether RightNow confirmed no gain, or the buyer stopped it. A figure of the fixed part is never sent, and one
 * that comes is not read: it stands in the returned amount.
 */
export function moneyBack(body: Record<string, unknown>, money: { charged: number; returned: number; withheld?: number | null | undefined } | null, whole: string | null, end: "no_gain" | "stopped" | "other" = "no_gain"): { back: string[]; charged: string | null } {
  if (whole !== null) return { back: [whole], charged: null };
  if (money === null) return { back: [], charged: null };
  // Which part of the return the older amount took is not said, so no part is named as back beside it.
  const part = end === "no_gain" && money.withheld === undefined && money.charged > 0 && body.no_fixed_part !== true ? BACK.get(body.fixed_part_returned) : undefined;
  return {
    back: money.returned <= 0 ? [] : [...onBalance(money.returned, money.withheld), ...(part ? [`${part} is back on your balance for your next run. It is included in this amount.`] : [])],
    charged: money.charged <= 0 ? null : `${usd(money.charged)} was charged ${chargedFor(end === "stopped")}.`,
  };
}

/**
 * What of a return paid an older amount before the rest reached the balance, by RightNow's own word to the payer alone. Left out: it
 * said nothing of one, or zero. Null: what it said is no part of this return, and then no figure of the balance is said at all.
 */
export interface Withheld { balance_withheld_cents?: number | null }
export function readWithheld(said: unknown, returned: number | null): Withheld {
  if (said === undefined || said === 0 || returned === null) return {};
  return { balance_withheld_cents: typeof said === "number" && Number.isSafeInteger(said) && said > 0 && said <= returned ? said : null };
}
/** The amounts of a run while they are not final. */
export const notFinal = <T extends object>(money: T) => ({ ...money, charged_cents: null, returned_cents: null, balance_withheld_cents: undefined });
/** How much of a return is on the balance. Only what an older amount took of it changes the one sentence. */
export function onBalance(returned: number, withheld?: number | null): string[] {
  if (withheld === undefined) return [`${usd(returned)} is back on your balance.`];
  if (withheld === null) return ["Its run page says what went back to your balance."];
  if (withheld === returned) return [`${usd(returned)} was returned, and all of it settled an older amount that was open.`];
  return [`${usd(returned - withheld)} is back on your balance.`, `${usd(withheld)} of the return settled an older amount that was open.`];
}

export const usableUntil = (day: string): string => `Usable until ${day}.`;

/** Keep the date on its own line, after the approved money sentences. */
export function moneyNote(said: ReturnType<typeof moneyBack>, day?: string): string {
  const note = [...said.back, said.charged].filter(x => x !== null).join(" ");
  return day && said.back.length ? `${note}\n${usableUntil(day)}` : note;
}

/** The part of that note that says what is back. A terminal has the charge on a row of its own. */
export const backOnly = (note: string | undefined): string | undefined => note?.split("\n")[0]?.replace(/ ?(?:USD |\$)[\d,.]+ was charged for this run(?: up to the stop)?\.$/, "") || undefined;
