import { timesFast, timesOnTop } from "../core/times.ts";
import { number } from "./step-papers.ts";
import { bad, CHIP, gainOf, machineOf, obj, text, whole, type MeasuredOn, type StepManifest } from "./step.ts";

/**
 * A kit that a machine of ours judged is looked at once more beside another kind of processor. Where that machine saw less,
 * the smaller figure is the kit's: it stands in `judged` in place of the first one, so no line and no answer can tell the
 * larger one by mistake. Where no machine with another kind was to be had, the kit says that it was measured beside one alone.
 */
export interface Elsewhere {
  machine: MeasuredOn;
  /** The card there as its driver calls it. Not there: it goes by the name of the kit's own. */
  chip_name?: string;
  /** What was proven on the machine that judged the kit. */
  first: { machine: MeasuredOn; gain_at_least: number; gain_middle: number };
}
export interface OneKind { /** How often a machine with another kind was asked for. */ tried: number; processor: string }
export const ELSEWHERE = ["elsewhere", "one_kind"] as const;

/** Takes what the kit's manifest says of a second machine into its judged figures. Never both, and only of a kit that ours judged, on a machine that said which one it is. */
export function takeElsewhere(out: StepManifest, m: Record<string, unknown>): void {
  const has = ELSEWHERE.filter(k => Object.hasOwn(m, k)), j = out.judged, first = out.machine;
  if (has.length === 0) return;
  if (has.length > 1 || j.measured !== "here" || first === null) throw bad(has[0]!);
  if (has[0] === "one_kind") { j.one_kind = { tried: whole(obj(m.one_kind, "one_kind", ["tried"]).tried, "one_kind", 1, 64), processor: first.processor }; return; }
  const x = obj(m.elsewhere, "elsewhere", ["gain_at_least", "gain_seen", "machine"], ["chip_name"]), machine = machineOf(x.machine);
  const least = number(x.gain_at_least, "elsewhere", 0, 1e6), seen = number(x.gain_seen, "elsewhere", 0.02, 1e6);
  // It stands there because it is the smaller one. A larger one would hide what the first machine proved.
  if (machine === null || least >= j.gain_at_least || seen < least) throw bad("elsewhere");
  j.elsewhere = { machine, ...(x.chip_name !== undefined && { chip_name: text(x.chip_name, "elsewhere", CHIP) }), first: { machine: first, gain_at_least: j.gain_at_least, gain_middle: j.gain_middle } };
  j.gain_at_least = least;
  j.gain_middle = seen;
}

/** The machine that the shown figures are from. */
export const shownMachine = (s: StepManifest): MeasuredOn | null => s.judged.elsewhere?.machine ?? s.machine;
/** Whether the second machine was sure of no gain: that is said in words, and never as so many times as fast. */
export const noGainThere = (j: StepManifest["judged"]): boolean => j.elsewhere !== undefined && timesOnTop(j.gain_at_least) <= 1;
export const NO_GAIN_THERE = "no gain was sure on a second machine of ours";
const CAN_DIFFER = "Beside another processor it can differ.";
/** Which processors it was measured beside, and what the first machine proved. It names both and says nothing of a third. Null for a kit that says nothing of it. */
export function elsewhereSays(j: StepManifest["judged"]): string | null {
  const e = j.elsewhere;
  if (!e) return j.one_kind ? `It was measured beside one kind of processor alone, \`${j.one_kind.processor}\`. ${CAN_DIFFER}` : null;
  const there = `the processor \`${e.machine.processor}\`${e.chip_name === undefined ? "" : ` and the GPU ${e.chip_name}`}`;
  return `${noGainThere(j) ? `The second machine has ${there}.` : `This gain is the smaller of two figures. It is from a second machine of ours, with ${there}.`} On the first one, with the processor \`${e.first.machine.processor}\`, it was at least ${timesFast(timesOnTop(e.first.gain_at_least))}. ${CAN_DIFFER}`;
}
/** For a program: the figures beside these members are the second machine's, and here stand the first one's. */
export const elsewhereData = (j: StepManifest["judged"]) => ({
  ...(j.elsewhere && { elsewhere: { machine: j.elsewhere.machine, ...(j.elsewhere.chip_name !== undefined && { chip_name: j.elsewhere.chip_name }),
    first: { machine: j.elsewhere.first.machine, ...gainOf("at_least", j.elsewhere.first.gain_at_least), ...gainOf("middle", j.elsewhere.first.gain_middle), ...gainOf("with_settings_alone", j.settings_gain) }, says: elsewhereSays(j)! } }),
  ...(j.one_kind && { one_kind: { tried: j.one_kind.tried, says: elsewhereSays(j)! } }),
});
