/**
 * AN OPTION THAT WAS MISTYPED (core/args.ts finds the one that is meant). An agent gets the right one instead of the whole
 * list, and for a command that only reads its own line again, mended, as the step to run. What orders, lends, serves, ends
 * or sends gets the name alone: whoever typed it types it again and sees what it does.
 */
import { isModelId } from "../machine/hf.ts";
import { SlippedFlag, wordShown, type Parsed } from "./args.ts";
import { CliError } from "./errors.ts";
import { carriesYes, helpExample, nextStep, type Next } from "./output.ts";

interface Slips { words: readonly string[]; readOnly: boolean; ends?: boolean; booleans?: readonly string[]; params: readonly { name: string; positional?: boolean }[] }

/** What a line may say back: a model's name, a revision, or a short plain word. A key pasted in the wrong place is longer or begins like one. */
const sayable = (v: string): boolean => !/^(?:hf_|sk-|ghp_|github_pat_|xox[abp]-|AKIA|eyJ)/i.test(v) &&
  (isModelId(v) || /^[0-9a-f]{40}$/.test(v) || wordShown(v) !== null || /^[A-Za-z0-9][A-Za-z0-9.:,@_-]{0,35}$/.test(v));

/** The typed line with the option that was meant in its place. Null: it is no line to run unasked, or a part of it is not said back. */
function mended(e: SlippedFlag, cmd: Slips, typed: Parsed): Next | null {
  const name = cmd.words.join(" ");
  // A check orders nothing. Its yes, where one was typed, is never carried on (carriesYes).
  // Whoever asks for the end of a run gets no line to run, also where this command only reads.
  if (cmd.ends || !(cmd.readOnly || name === "check") || typed.rest.length || typed.flags.has(e.meant)) return null;
  const words = typed.words.slice(cmd.words.length), flags: Record<string, string | true> = {}, place = cmd.params.find(p => p.positional);
  for (const [flag, value] of typed.flags) {
    if (flag !== e.typed) { flags[flag] = value; continue; }
    const alone = cmd.booleans?.includes(e.meant) === true;
    // Nobody knew that this one takes no value, so the word behind it was read as one: it is the line's own word.
    if (alone && typeof value === "string") { if (words.length) return null; words.push(value); }
    if (!alone && value === true) return null;
    flags[e.meant] = alone ? true : value;
  }
  if (words.length > (place ? 1 : 0) || ![...words, ...Object.values(flags)].every(v => v === true || sayable(v))) return null;
  // One slip at a time: a second one would stop the mended line again.
  if (Object.keys(flags).some(flag => !cmd.params.some(p => p.name === flag))) return null;
  const line = nextStep(cmd.words, words.length ? { name: place!.name, value: words[0]! } : null, flags);
  return carriesYes(line) ? null : line;
}

/** The refusal with the command's name in it, and the mended line where there is one. */
export function withSlip(e: SlippedFlag, cmd: Slips, typed: Parsed | undefined): CliError {
  const step = typed ? mended(e, cmd, typed) : null, says = `Did you mean --${e.meant}?`;
  const err = new CliError("usage", `${cmd.words.join(" ")} has no option --${e.typed}. ${says}`, "usage", step ? "next is your own line with it." : `Type your line again with --${e.meant}.`,
    { data: e.data, ...(step && { next: [step] }) });
  return Object.assign(err, step
    ? { title: `Unknown option --${e.typed}. Did you mean:`, person: helpExample(["rightnow", ...step.argv.slice(1, -1)].join(" "), process.stderr.isTTY === true) }
    : { title: `Unknown option --${e.typed}. ${says}`, person: "" });
}
