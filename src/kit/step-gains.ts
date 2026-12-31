import { HOLDS_ON_SAYS, timesAt, timesOnTop } from "../core/times.ts";
import { namesSettings } from "./beside.ts";
import { SPEED_WARNING, type StepKit } from "./local.ts";
import type { StepAnswer } from "./step-check.ts";
import { noGainThere } from "./step-elsewhere.ts";
import { asItComes, besideShort, gainSays, gainWords, hadItsBest, judgeWords, type StepManifest } from "./step.ts";

/**
 * The gains of one kit, told apart. Three figures of one kit are three questions: what holds for sure (our judge's least),
 * what this machine's own check found, and what the original's best settings give without the kit. Each is said with what
 * it stands beside, in this order, and only where it is known. Two of them are never multiplied into a figure of our own:
 * where one comes on top of the other, that is said in words.
 */
type Row = readonly [string, string | null];
type Judged = StepManifest["judged"];
/** A check's answer whose gain may be told, and whether it ended just now or is read again. */
export interface Here { answer: StepAnswer; now: boolean; earlier?: string; past?: boolean }

export const NOT_SURE = "from few requests, so it is not certain";
const under = (lines: readonly string[]): Row[] => lines.map((l): Row => ["", l]);
const whenHere = (h: Here): string => h.past ? "in the saved check" : h.now ? "on this machine, just now" : h.earlier ? `on this machine, by the check that started at ${h.earlier}` : "on this machine, by your last check";
const ownServer = (a: StepAnswer): string | undefined => a.beside ? `your server on port ${a.beside.port}` : undefined;

/**
 * What settings alone gave the original where this answer was measured. A first look stands the kit beside the original as
 * it comes and with the best settings that the kit names, and tells the lower gain of the two. It gives no figure for the
 * settings alone, so the kit's own paper says that they ran.
 */
export const settingsHere = (kit: Pick<StepKit, "dir">, a: StepAnswer): number | null => a.quick && !a.beside && a.settings_gain === null && namesSettings(kit) ? 0 : a.settings_gain;

/** Where our judge's numbers came from: a machine of ours, or one of the owner's. */
const judgedOn = ({ step: { judged: j }, manifest }: StepKit): string => j.measured === "theirs" ? "from what the run measured on a computer of yours" : `on our ${j.elsewhere?.chip_name ?? manifest.order.gpu_name}`;
/** Our judge's least. A kit whose second machine was sure of no gain has none, and is told in its own words. */
const sureOf = (kit: StepKit, j = kit.step.judged): string | null => noGainThere(j) ? null : `${gainSays(j, j.gain_at_least)}, by our judge ${judgedOn(kit)}.${j.beside === "library" && j.measured === "theirs" ? ` ${HOLDS_ON_SAYS}` : ""}`;
/** The gain of a check here, as it is counted: the least of the whole test, or what a first look saw. */
const seenHere = (a: StepAnswer): { gain: number; sure: boolean } | null => a.gain_at_least !== null ? { gain: a.gain_at_least, sure: true } : a.gain_middle !== null ? { gain: a.gain_middle, sure: false } : null;
/**
 * What the best settings alone gave. The whole test measures it on this machine, else it is our judge's. Of a gain in one
 * part of an answer, of a second machine's and beside the buyer's own settings there is no such figure.
 */
function settingsAlone(j: Judged, h: Here | null): { gain: number; here: boolean } | null {
  if (j.elsewhere || j.by || j.theirs) return null;
  const a = h?.answer, own = a && !a.quick && !a.beside ? a.settings_gain : null, more = (g: number | null): g is number => g !== null && timesOnTop(g) > 1;
  return more(own) ? { gain: own, here: true } : more(j.settings_gain) ? { gain: j.settings_gain, here: false } : null;
}
/** Which of the gains above were measured beside the original at its best, so that they come on top of what settings give. */
function onTop(kit: StepKit, h: Here | null): string | null {
  const j = kit.step.judged, sure = !noGainThere(j) && hadItsBest(j, j.settings_gain), here = h !== null && !h.answer.beside && seenHere(h.answer) !== null && hadItsBest(j, settingsHere(kit, h.answer));
  return sure && here ? "The two gains above come on top of it" : sure ? "The sure gain comes on top of it" : here ? "The gain here comes on top of it" : null;
}

/** Our judge's gain as kit verify shows it. kit check has its own rows for it, with everything else that the judge measured. */
export const sureRows = (kit: StepKit, j = kit.step.judged): Row[] => [...judgeWords(j).map((l, at): Row => [at > 0 ? "" : noGainThere(j) ? "our judge" : "sure gain", l]), ...under([`beside ${besideShort(j, j.settings_gain)}`, `by our judge, ${judgedOn(kit)}`])];
/** What the check of this machine found. `also`: what is true of both gains, once under them. */
export function hereRows(kit: StepKit, h: Here, also: readonly string[] = []): Row[] {
  const j = kit.step.judged, seen = seenHere(h.answer);
  const unread = h.answer.measured?.speed_warning === "gpu_unread";
  return seen === null ? [] : [[h.past ? "saved gain" : "gain here", gainWords(j, seen.gain, seen.sure && !unread)],
    ...under([...(unread ? [SPEED_WARNING] : seen.sure ? [] : [NOT_SURE]), `beside ${ownServer(h.answer) ?? besideShort(j, settingsHere(kit, h.answer))}`, whenHere(h), ...also])];
}
/** What the original's best settings give without the kit, so that nobody takes it for the kit's gain. */
export function settingsRows(kit: StepKit, h: Here | null): Row[] {
  const j = kit.step.judged, alone = settingsAlone(j, h);
  if (alone === null) return [];
  const top = onTop(kit, h);
  return [["settings", timesAt(timesOnTop(alone.gain), j.load, j.beside)], ...under([`the best settings alone, beside ${asItComes(j)}`, `${alone.here ? h?.past ? "in the saved check" : "on this machine" : "by our judge"}${top === null ? "" : `. ${top}`}`])];
}

/** The same for a program, in the same order: each a whole sentence that can be said word for word. */
export function gainsData(kit: StepKit, h: Here | null): { speed_warning?: "gpu_unread"; gains?: { which: "sure" | "here" | "settings_alone"; times: number; says: string }[] } {
  const j = kit.step.judged, sure = sureOf(kit), seen = h && seenHere(h.answer), alone = settingsAlone(j, h), top = onTop(kit, h);
  const unread = h?.answer.measured?.speed_warning === "gpu_unread";
  const gains = [
    ...(sure === null ? [] : [{ which: "sure" as const, times: timesOnTop(j.gain_at_least), says: sure }]),
    ...(h && seen ? [{ which: "here" as const, times: timesOnTop(seen.gain), says: `${gainSays(j, seen.gain, seen.sure && !unread, ownServer(h.answer), settingsHere(kit, h.answer))}, ${seen.sure || unread ? "" : `${NOT_SURE}, `}${whenHere(h)}.${unread ? " " + SPEED_WARNING : ""}` }] : []),
    ...(alone ? [{ which: "settings_alone" as const, times: timesOnTop(alone.gain), says: `The best settings alone, without the kit: ${timesAt(timesOnTop(alone.gain), j.load, j.beside)}, beside ${asItComes(j)}, ${alone.here ? h?.past ? "in the saved check" : "on this machine" : "by our judge"}.${top === null ? "" : ` ${top}.`}` }] : []),
  ];
  return gains.length ? { gains, ...(unread && { speed_warning: "gpu_unread" }) } : {};
}
