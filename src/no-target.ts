import { ERRORS } from "./core/codes.ts";
import { CliError } from "./core/errors.ts";
import { fitHint, type Next, type Result } from "./core/output.ts";

/**
 * A model that writes no text has no tokens, so no run of it takes a time per token as its target. Which model that is,
 * RightNow alone says, beside its answer about that very model. Nothing here goes by a model's name or by a kind of it.
 * A target that was typed all the same is refused before it leaves, where an earlier answer said it, else RightNow does it.
 */

/** Absent, and anything but a plain true, says nothing: then a target is asked for and sent as ever. */
export const readNoTarget = (v: unknown): v is true => v === true;

/** RightNow's own word that this model writes no text, in a check or in the answer for anybody. Neither word said: it is taken as a text model, as ever. */
export const writesNoText = (v: { no_token_target?: unknown; answers_with?: unknown }): boolean =>
  readNoTarget(v.no_token_target) || (typeof v.answers_with === "string" && v.answers_with !== "text");
/** Whether rightnow bench can measure this model: it asks a server for text. Beside a kind that no run takes, only RightNow's own word for text says so. */
export const benchFits = (v: { no_token_target?: unknown; answers_with?: unknown }, kindShut: boolean): boolean => v.answers_with === "text" || !kindShut && !writesNoText(v);
/**
 * What such a run is measured with, and what its kit is fast for, is how many go in one call. So an agent asks for it once
 * before Start, and for nothing else: a run does not measure every other number of a request. `most`: RightNow takes sizes,
 * and the number goes as one. `later`: the check that comes after a sign-in is meant.
 */
export const callQuestion = (most: number | undefined, later = false): string => {
  const as = (flag: string): string => later ? `add it there as ${flag}` : `run this same check again with it as ${flag} and every other setting kept`;
  return `${later ? "Before that check" : "Before the Start page"} ask the person one thing: "How many inputs go into one call? One, if you do not know." ` +
    `More than one: ${as(most ? "sizes rows:N" : "usual-load")}. One, or they do not know: add nothing and go on.${most ? "" : " If they name a size too, say that a run does not take it, and that it does not matter where their model resizes every input to one size first."}`;
};

/** The finished kit is the first that says how it is used, and then the run is paid. So the program is asked about before Start: with a no the person would pay for a kit that they cannot call. It is their choice, and the check goes on. */
export const IN_PYTHON = 'If you do not know it yet, ask too: "Is the program that calls this model in Python?" A kit without a server is loaded from a Python program. With a no, say that the kit cannot be called from theirs, and advise to stop here, unless they would run a Python program beside it.';
export const PYTHON_ASK = `${IN_PYTHON} With a yes, ask: "Does it pass the model more than its plain input, such as a mask or an option?" A run is measured with the plain input. The kit answers a call with more as the original does, or refuses it: say that before they order.`;

/** On the person's own GPUs a run is measured with one in a call, whatever their code sends, until RightNow takes sizes there. */
export const oneOnOwn = (kit = true): string => `A run on your own GPUs is measured with one in a call today${kit ? ", so the kit is fast for one in a call and any other number runs as before" : ""}.`;
/** That, for an agent to say before Start. `typed`: the number that they named all the same. */
export const oneOnOwnStep = (typed: number | undefined, later = false): string =>
  `Before ${later ? "that check" : "the Start page"} tell the person: "${oneOnOwn()}"${(typed ?? 1) > 1 ? ` Their ${typed}, at the same time or in one call, ${later ? "are no part of that check: leave usual-load out." : "do not go to that page."}` : ""}`;

/**
 * What an agent does before Start where RightNow has the record of a real call: that call says how many go in it and what is passed
 * besides the plain input, so neither is asked for, and nobody hears that the run is measured with one or without a mask.
 */
export const CALL_MEASURED = "This run is measured with the call that you had recorded, with as many inputs as your program put into it, unless you allow the model's standard call on the Start page.";
export const recordedStep = `Before the Start page tell the person: "${CALL_MEASURED}" ${IN_PYTHON}`;

/** The kinds of model without a target, from RightNow's list of what can be ordered. None named, or a list that is no list, is no word of it. */
export function readNoTargetKinds(v: unknown): string[] | undefined {
  const kinds = (Array.isArray(v) ? v.slice(0, 64) : []).filter((k): k is string => typeof k === "string" && /^[a-z][a-z0-9_]{0,31}$/.test(k));
  return kinds.length ? [...new Set(kinds)].slice(0, 16) : undefined;
}

// What this very process was told, as long as a list of what can be ordered holds (known-words.ts). A sign-in and a sign-out end it.
const FRESH_MS = 15 * 60_000, MOST = 64;
const told = new Map<string, { at: number; says: "none" | "text" }>();
const key = (model: string, revision: string | undefined): string => JSON.stringify([process.env.RIGHTNOW_API_URL ?? "", model.toLowerCase(), revision ?? ""]);
/** The last answer counts, so one that says it no more takes it back. `text`: RightNow's plain word that this model answers with text. */
export function rememberNoTarget(model: string, revision: string | undefined, none: boolean, now = Date.now(), text = false): void {
  const at = key(model, revision);
  told.delete(at);
  if (none || text) told.set(at, { at: now, says: none ? "none" : "text" });
  if (told.size > MOST) told.delete(told.keys().next().value!);
}
export const forgetNoTarget = (): void => told.clear();
const known = (says: "none" | "text") => (model: string, revision: string | undefined, now = Date.now()): boolean => {
  const last = told.get(key(model, revision));
  return last?.says === says && now - last.at >= 0 && now - last.at < FRESH_MS;
};
export const knownNoTarget = known("none");
/** Said by RightNow in this very process, never taken from its silence. */
export const knownText = known("text");

/** RightNow's own sentence, with the same check without the target as what comes next. `line`: that check as a person types it. */
export const targetNotTaken = (step: Next, line: string, sent: boolean): CliError =>
  Object.assign(new CliError("target_not_taken", ERRORS.target_not_taken.meaning, ERRORS.target_not_taken.exit, ERRORS.target_not_taken.next, { next: [step], ...(!sent && { data: { sent } }) }),
    { person: `${sent ? "Nothing was ordered." : "Nothing was sent."}\nNext: ${line}` });

/**
 * The same in an answer for anybody, which never carries a target to RightNow: fit and cost stand, and a target that was typed
 * (`line`: the check without it) is named as what goes. Where nothing starts at all, no word of it stands before the reason.
 */
export function noTargetLooked(r: Result, line: string | null): Result {
  const data: Record<string, unknown> = { ...(r.data as Record<string, unknown>), no_token_target: true }, lines = (r.text ?? "").split("\n"), fact = ERRORS.target_not_taken.meaning;
  if (line === null || data.places === undefined || r.exit !== undefined) return { ...r, data };
  return { ...r, data: { ...data, next_step: `${fact} Tell the person. ${String(data.next_step)} Run that check without target-ms and at-load.` },
    text: [...lines.slice(0, -1), fitHint(fact, 78), lines.at(-1), `Then check again: ${line}`].join("\n") };
}
