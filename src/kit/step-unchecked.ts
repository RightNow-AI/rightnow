import { randomBytes, randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CODE, codeOf } from "../core/asking.ts";
import { usage } from "../core/errors.ts";
import type { Gpu } from "../machine/doctor.ts";
import type { StepKit } from "./local.ts";
import { passedHere, type StepAnswer } from "./step-check.ts";
import { fillsCard } from "./step-room.ts";
import { checkTime, timeWords } from "./step-time.ts";

/**
 * A kit's server that starts without the kit's own check on this machine, by the person's own yes. It is for a card that
 * has no room or no time for the check, and it says at every start that nothing was compared here. A yes stands in for the
 * comparison alone: the kit's files, the card and its memory are held as ever (kit/step-room.ts). A kit that its own check
 * refused here never starts so. The question is asked of the person, at their own terminal, and their typed answer is the one
 * yes there is. A coding agent gets the question and the line that asks it, and no code: a code is drawn only after the yes.
 */
/** The ends of a check that say nothing about the kit. After any other end that is no pass, no yes counts, and none after one of these where the kit did not run to its end before. */
const SILENT: readonly string[] = ["stock_failed", "no_runtime", "no_memory", "stopped", "unsteady", "check_failed", "no_network", "needs_sounds", "needs_rows"];
const SINCE = { gpu_changed: " since its GPUs changed", driver_changed: " since its GPU driver changed" } as const;
type Changed = keyof typeof SINCE | null;

/** What stands in place of a check, said each time, or null where the person's yes cannot stand in for one. */
export function notCompared(kit: Pick<StepKit, "step">, last: StepAnswer | null, changed: Changed): string | null {
  const passed = passedHere(last?.verdict);
  if (last !== null && !passed && (last.fell !== undefined || !SILENT.includes(last.word))) return null;
  return `Not compared on this machine${passed && changed ? SINCE[changed] : ""}. The proof was made on ${kit.step.judged.measured === "theirs" ? "a machine of yours" : "ours"}.`;
}

/** What the person says yes to, a sentence a line. `other`: the name of their card, where the kit was made on one of another name. */
export function uncheckedAsk(kit: StepKit, says: string, gpu: Gpu, other: boolean): string {
  const { check } = kit.step, n = kit.manifest.order.gpu_count;
  return [
    `Start ${kit.manifest.kit_id} without its own check on this machine?`, says,
    "Only its check shows that it is faster here and that its answers hold here.",
    ...(check.full_s === null ? ["This version of rightnow cannot check it: the kit cannot start the original."]
      : fillsCard(kit, { gpu }) ?? [`The check takes about ${timeWords(checkTime(kit.step, true), "minutes")} on ${n === 1 ? "a free GPU" : `${n} free GPUs`}.`]),
    ...(other ? [`It was made on ${kit.manifest.order.gpu_name}.`, `This GPU is ${gpu.name}, of the same architecture.`] : []),
    "Its files, the card and the card's memory are checked all the same.",
  ].join("\n");
}

/**
 * What the person types, and the line that asks for it. The number is new each time: a yes that was written before the
 * question, as one that goes into a terminal on another machine with the command, answers nothing.
 */
export function yesWords(): { answer: string; question: string } {
  const answer = `start ${randomInt(100_000, 1_000_000)}`;
  return { answer, question: `Enter ${answer} to start it without its check. Any other entry cancels: ` };
}

const YES = "step-unchecked-yes", MOST = 200;
const kept = (work: string): string[] => { try { return readFileSync(join(work, YES), "utf8").split("\n").filter(l => CODE.test(l)); } catch { return []; } };
/** What stands on this computer for one yes: of its code, this kit and these cards. The code itself is kept nowhere. */
const markOf = (kit: Pick<StepKit, "manifest">, gpu: Gpu, code: string): string => codeOf(code, `${kit.manifest.kit_id}\n${gpu.vendor}\n${gpu.name}\n${gpu.count}`);
/** Called after the person's yes at their own terminal and nowhere else: a new code for the line of a service. */
export function keepYes(kit: Pick<StepKit, "manifest">, gpu: Gpu, work: string): string {
  const code = randomBytes(32).toString("hex");
  writeFileSync(join(work, YES), [...kept(work), markOf(kit, gpu, code)].slice(-MOST).join("\n"), { mode: 0o600 });
  return code;
}
/** Whether a person's yes stands behind this code, to this kit on these cards. It counts at every start, as a service starts by the same line again. */
export const saidYes = (kit: Pick<StepKit, "manifest">, gpu: Gpu, work: string, code: string): boolean => kept(work).includes(markOf(kit, gpu, code));

const OWN = "The yes to a start without a check is a person's, in their own terminal.";
/** No program gives this yes. With --json nothing starts, and in the shell of a coding agent a code that it read somewhere stands for nobody. */
export function agreedForm(v: string | undefined, json: boolean, agent: () => boolean): void {
  if (v === undefined) return;
  if (json) throw usage(OWN, "Nothing was started. Leave --agreed out. Show the person data.ask of this command, and give them data.line for their own terminal.");
  if (agent()) throw usage(OWN, "Nothing was started. Run this line as a service, or in your own terminal outside an editor or agent.");
  if (!CODE.test(v)) throw usage("--agreed holds the code of the line that kit serve gave you.", "Nothing was started. Take that line as it stands.");
}

export const AGREED_PARAM = { name: "agreed", type: "string" as const, mcp: false as const, description: "Only in the line that this command gives a person after their yes, typed in their own terminal: a service then starts the kit's server without its own check on this machine, and says so each time. No coding agent gives it, and with --json it is refused." };
export const notForThis = () => usage("--agreed is not for this kit: it starts only after its own check passed here.", "Nothing was started. Leave it out.");
export const UNCHECKED_NEXT = "Better is the kit's own check. Where the person wants to start without it, show them data.ask word for word and give them data.line for their own terminal. It asks them there, and only their own answer starts it. Never run it for them.";
/** For whoever starts it with nobody at the terminal and no yes in the line. */
export const UNCHECKED_HINT = "Without its check it starts only with your own yes. Run kit serve in your own terminal outside an editor or agent: it asks there and gives the line for a service.";
