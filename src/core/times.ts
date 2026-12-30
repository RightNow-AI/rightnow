import { measuredLoad } from "./load.ts";

/**
 * How fast one thing is beside another, as the kit's own page and the run's page say it: so many times as fast, two
 * digits behind the point at the most, cut and never rounded up. One rule and one wording for every gain, so that one kit is never
 * told in two figures that a buyer takes for two results.
 */
export const cutTimes = (times: number): number => Math.floor(Number((times * 100).toFixed(6))) / 100;
/** From what is won on top of the original's speed, the form that a kit and an order give a gain in. */
export const timesOnTop = (share: number): number => cutTimes(1 + share);
/** Of a number that is cut already: "2.54 times as fast", and "2.5" where the last digit is a nought. */
export const timesFast = (cut: number): string => `${cut.toLocaleString("en-US", { maximumFractionDigits: 2 })} times as fast`;
/** A gain never stands without the load it was measured at, where that is known. */
export const timesAt = (cut: number, load?: number, beside?: string): string => timesFast(cut) + (load === undefined ? "" : `, measured ${measuredLoad(load, beside)}`);
/**
 * What a gain beside a model's own library holds on, where it was measured on a computer of the person's own. It stands
 * behind the figure, as on the run's page and in its mail.
 */
export const HOLDS_ON = { arch: "x86_64", least_cores: 3 } as const;
export const HOLDS_ON_SAYS = "On an x86 computer with three processor cores or more.";
/** A gain as a sentence of its own, for an agent to say word for word. */
export const gainSentence = (cut: number, load?: number, sure = true, beside?: string): string => `${sure ? "At least" : "About"} ${timesAt(cut, load, beside)}`;
