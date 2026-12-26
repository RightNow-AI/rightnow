import { coresHere } from "../core/cores.ts";
import { LONGER } from "../run-usual.ts";
import type { StepManifest } from "./step.ts";

/**
 * How long a kit's check takes on this machine. The kit says how long it took our judge. A part of that are starts, and
 * a start waits for the processor: with half the cores it can take twice as long. So where fewer cores can be used here
 * than the judge had, the length has a second end. It is a usual length, never a promise and never the limit.
 */
export interface CheckTime {
  /** What the kit says, in seconds. */
  s: number;
  /** The second end, whole minutes in seconds. Null: it can take much longer, and no figure is told. Absent: as the kit says. */
  most_s?: number | null;
  /** It is what the same check took on this very machine the last time, and no figure of the kit's. */
  here?: true;
}
/** Past this many times the kit's own length a figure says nothing any more. */
const TIMES_MOST = 4;

/** By the kit's own signed data: the first look or the whole test. */
export const checkS = (s: StepManifest["check"], look: boolean): number => look || s.full_s === null ? s.quick_s : s.full_s;
/** How many times as many cores the judge had. 1: not more than here, or one of the two is not known. */
const timesFewer = (step: StepManifest, cores: number | undefined): number => step.machine && cores ? Math.max(1, step.machine.cores / cores) : 1;

export const checkTime = (step: StepManifest, look: boolean, cores = coresHere()): CheckTime => timeOf(step, checkS(step.check, look), cores);
/** The same for a length of so many seconds. */
export function timeOf(step: StepManifest, s: number, cores = coresHere()): CheckTime {
  const times = timesFewer(step, cores);
  return times === 1 ? { s } : { s, most_s: times > TIMES_MOST ? null : Math.ceil(Math.round(s * times) / 60) * 60 };
}
/**
 * The longest the check may take: four times what it took our judge, twice what fewer cores make of it, and never under
 * two hours, or one for a first look. It only ends one that hangs.
 */
export const checkLimitS = (step: StepManifest, look = false, cores = coresHere()): number =>
  Math.min(86_400, Math.max(look ? 3600 : 7200, Math.round(checkS(step.check, look) * Math.max(4, 2 * timesFewer(step, cores)))));

/** The same for a check with examples of the person's own, of which there can be many: never under an hour, and at the most 20 days. */
export const ownLimitS = (step: StepManifest, s: number, cores = coresHere()): number =>
  Math.min(20 * 86_400, Math.max(3600, Math.round(s * Math.max(4, 2 * timesFewer(step, cores)))));

const inMinutes = (s: number): number => Math.max(1, Math.round(s / 60));
/** "19 min", "19 to 38 min" or "19 min or much longer". */
export function timeWords(t: CheckTime, unit: "min" | "minutes" | "s" | "" = "min"): string {
  const as = unit === "s" ? (s: number) => s : inMinutes, from = as(t.s), to = Math.max(from, as(t.most_s ?? t.s));
  const name = unit === "" ? "" : ` ${unit === "minutes" && to === 1 ? "minute" : unit}`;
  return `${to > from ? `${from} to ${to}` : from}${name}${t.most_s === null ? " or much longer" : ""}`;
}
/** Whether it runs longer than was told, in the unit in which it is told. */
export const longerThanTold = (seconds: number, t: CheckTime, unit: "min" | "s" = "s"): boolean =>
  unit === "s" ? seconds > (t.most_s ?? t.s) : inMinutes(seconds) > inMinutes(t.most_s ?? t.s);
/** Minutes and seconds, as they stand in a line that moves. */
export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds) % 60).padStart(2, "0")}`;
/** Said past the told length, in the words that a run's own page has for it. */
export const PAST = `L${LONGER}.`;
const differs = (t: CheckTime): boolean => timeWords(t) !== timeWords({ s: t.s });
/** The same at the end of a sentence, with the reason for a second end. */
export const timeSays = (step: StepManifest, t: CheckTime): string =>
  `${timeWords(t)}${t.here ? ", as the last time here" : differs(t) ? `: this computer has fewer processor cores than ${step.judged.measured === "theirs" ? "the one it was measured on" : "ours"}` : ""}`;
/** That reason with both numbers, a line of its own. Null where the lengths are told as the kit says them. */
export const timeWhy = (step: StepManifest, told: readonly CheckTime[], cores = coresHere()): string | null =>
  told.some(differs) ? `Measured with ${step.machine!.cores} processor cores, and ${cores} can be used here` : null;
/** Both ends for a program. */
export const timeData = (name: "about" | "verify" | "verify_whole", t: CheckTime): Record<string, number | null> => ({ [`${name}_s`]: t.s, ...(t.most_s !== undefined && { [`${name}_most_s`]: t.most_s }) });
