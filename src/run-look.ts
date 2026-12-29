import { utcWords } from "./one-job.ts";
import { ownLine } from "./own/road.ts";
import { OTHER, SAME, type EndWords } from "./run-agent.ts";

/**
 * What RightNow says of an end beside its name. Of a run on the customer's own GPUs: while it looks why the run ended, the
 * end has no name yet, and the money has a time by which it is back. A run that found out nothing says which of two
 * reasons it was, beside the name of its end. A word that is not known here, and either one in the wrong company, is dropped.
 */
export interface OurLook { back_by: string }
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
/** `back_by` in the CLI's one form of a time, to the whole second. Never beside a name of the end, whatever that name is. */
export function readOurLook(b: Record<string, unknown>, state: string): OurLook | null {
  const look = b.our_look, at = typeof look === "object" && look !== null && !Array.isArray(look) ? (look as Record<string, unknown>).back_by : null;
  if (state !== "failed" || b.end_name != null || typeof at !== "string" || !TIME.test(at)) return null;
  const t = Date.parse(at), second = Number.isNaN(t) ? "" : `${new Date(t).toISOString().slice(0, 19)}Z`;
  // A day that no month has is read as another day. That is no time that RightNow named.
  return second.slice(0, 19) === at.slice(0, 19) ? { back_by: second } : null;
}
export const LOOKING = "We are checking why this run ended.";
export const LOOK_HEAD = "being checked";
export const lookLines = (look: OurLook): string[] => [LOOKING, `What is due comes back to your balance by ${utcWords(look.back_by)}.`];

export const OWN_NO_RESULT = ["answers_alike", "nothing_measured", "inputs_not_offered"] as const;
export type OwnNoResult = (typeof OWN_NO_RESULT)[number];
/** Only of a run that ended without a gain, and beside that name of its end. */
export const readOwnNoResult = (b: Record<string, unknown>, state: string): OwnNoResult | null =>
  (state === "no_gain" && b.end_name === "no_gain" ? OWN_NO_RESULT.find(why => why === b.own_end_why) ?? null : null);
export const OWN_NO_RESULT_SAID: Readonly<Record<OwnNoResult, { line: string; next: string | null }>> = {
  answers_alike: { line: "Your model gave nearly the same answer to every test, so no version could be proven.", next: OTHER },
  nothing_measured: { line: "Your machine gave us nothing that could be measured.", next: OTHER },
  inputs_not_offered: { line: "This model needs an input that this order did not cover.", next: "Try another model." },
};

/**
 * RightNow ended a paid run before it began, and nobody cancelled it. Its state still reads as a cancel, so this word
 * beside it is asked first.
 */
export const OUR_END = ["waited_too_long", "machine_gone"] as const;
export type OurEnd = (typeof OUR_END)[number];
export const readOurEnd = (v: unknown): OurEnd | null => OUR_END.find(why => why === v) ?? null;

const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
/** The same relative file names in the order's list and the run's report, on every system. */
export function plainPath(path: unknown): path is string {
  return typeof path === "string" && path.length <= 255 &&
    path.split("/").every(part => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(part) && !part.endsWith(".") && !DEVICE_NAME.test(part));
}

/** A stop on the lent computer needs a match in the order's list. A run read has no list and only displays the path. */
export interface EndMissing { file: string; count: number }
export function readEndMissing(why: unknown, v: unknown, files?: readonly { path: string }[]): EndMissing | undefined {
  if (why !== "check_too_long" && why !== "model_never_came") return;
  return readMissing(v, files);
}

export function readMissing(v: unknown, files?: readonly { path: string }[]): EndMissing | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return;
  const { file, count } = v as Record<string, unknown>;
  // An order may hold a name with two dots inside. The end's word never shows one (contracts/cli-api.md).
  if (!plainPath(file) || file.includes("..") || typeof count !== "number" || !Number.isSafeInteger(count) || count < 1) return;
  if (files) {
    const first = files.findIndex(f => f.path === file);
    if (first < 0 || count > files.length - first) return;
  }
  return { file, count };
}
export const missingLine = (missing?: EndMissing, where: "here" | "to the lent computer" = "to the lent computer", /** The name was chosen by whoever published the model, so a text that an agent reads says the number alone. */ named = true): string =>
  `The model's files did not all come ${where}.` + (!missing ? "" : named ? ` Missing: \`${missing.file}\`${missing.count > 1 ? ` and ${missing.count - 1} more` : ""}.` : ` Missing: ${missing.count} ${missing.count === 1 ? "file" : "files"}.`);

/** The order's own name of each one, in its answer, and the word of it in a block, a list and a wait: never "cancelled", which reads as the buyer's own act. */
export const OUR_END_NAME: Readonly<Record<OurEnd, "ours" | "before_end">> = { waited_too_long: "ours", machine_gone: "before_end" };
export const OUR_END_HEAD: Readonly<Record<OurEnd, string>> = { waited_too_long: "stopped on our side", machine_gone: "stopped before the end" };
/** No number stands in the first one: how long a run may wait is RightNow's to say. */
const OUR_END_WHY: Readonly<Record<OurEnd, string>> = {
  waited_too_long: "This run did not start in time, so it left the line.",
  machine_gone: "The run did not begin: your machine did not start it.",
};
/** `began`: why nothing began there, where the run's own machine named the model as the reason (run-own.ts ownNeverBegan). It stands in place of the sentence about the machine. */
type NeverBegan = Pick<EndWords, "line" | "next"> | null;
export const ourEndLines = (why: OurEnd, began: NeverBegan = null): string[] => [(why === "machine_gone" ? began?.line : undefined) ?? OUR_END_WHY[why]];
/** Where the answer has no final amounts: the return can still be on its way, and all of it comes. */
export const OUR_END_BACK = ["It never started, so there is no kit.", "The whole amount goes back to your balance."];
/** The same where two readings of the amounts differ. */
export const OUR_END_PAGE = [OUR_END_BACK[0]!, "Its run page says what went back to your balance."];
/** The command stands only where the CLI has that road. Until then the run's page shows it. */
export const lendAgain = (): string[] => ["To try again, lend the computer again before you start a new run.",
  ownLine() ? `On that machine: ${ownLine()}` : "The run's page shows the command for that machine."];
/** What comes after it, beside our own fresh check where nobody has to lend anything. */
export const ourEndNext = (why: OurEnd, began: NeverBegan = null): string[] | null => (why !== "machine_gone" ? null : began?.next ? [began.next] : lendAgain());
export const ourEndWords = (why: OurEnd, began: NeverBegan = null): EndWords => ({ head: OUR_END_HEAD[why][0]!.toUpperCase() + OUR_END_HEAD[why].slice(1), line: ourEndLines(why, began).join(" "), next: ourEndNext(why, began)?.join(" ") ?? SAME });
