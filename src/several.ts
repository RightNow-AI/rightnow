import { CliError } from "./core/errors.ts";
import { nextLine, nextStep, type Io } from "./core/output.ts";
import type { Parsed } from "./core/args.ts";
import type { Command } from "./commands.ts";
import { isModelId, modelOfLink } from "./machine/hf.ts";

/** The models that were named where one is read, each once: several words, or one word with commas. One name alone is none of this. */
export function severalNames(words: readonly string[]): string[] {
  const names = [...new Set(words.flatMap(word => word.split(",")).map(one => one.trim()).filter(Boolean).map(one => modelOfLink(one)?.model ?? one))];
  return names.length > 1 && names.every(isModelId) ? names : [];
}

const NONE_TODAY = "RightNow does not take several models as one order today.";
/** What the list says of an order of several. No list: nobody knows it here, so nothing is said of it. */
type List = { modelsMost?: number | undefined } | null | undefined;
type Kept = Readonly<Record<string, string | true | undefined>>;
/**
 * The answer to several names, before anything is sent: each of them by itself, as a line that works. `joint` is how one
 * recording holds them all, and it is named only where RightNow's list takes such an order, so nobody makes a recording for nothing.
 */
export function severalRefused(names: readonly string[], list: List, kept: Kept, joint: string, data: Record<string, unknown> = { sent: false }): CliError {
  const open = list?.modelsMost !== undefined && joint !== "", steps = names.slice(0, 4).map(value => nextStep(["check"], { name: "model", value }, { ...kept, gpu: kept.gpu ?? "here", "dry-run": true }));
  const lead = `${open ? `${joint} Or check` : "Check"} each of them by itself`;
  return Object.assign(new CliError("usage", list && !open ? NONE_TODAY : "One check reads one model.", "usage", `${lead}. Nothing was sent.`, { next: steps, data }),
    { person: [`${lead}:`, ...steps.map(step => `  ${nextLine(step)}`)].join("\n") });
}

/** A recording of several models is made for one order of them all. Where RightNow's list takes none, that is said before it is made. `list`: reads what it says today. */
export const severalFirst = (c: Command, list: (io: Io) => Promise<List>): Command => ({ ...c, run: async (p: Parsed, io: Io) => {
  const names = p.flags.has("new") ? severalNames(p.words.slice(1).flatMap(word => word.split(",")).map(one => one.split("@")[0]!)) : [], today = names.length ? await list(io) : null;
  if (today && today.modelsMost === undefined) throw severalRefused(names, today, {}, "", { written: false, sent: false, word: "several_today" });
  return c.run(p, io);
} });
