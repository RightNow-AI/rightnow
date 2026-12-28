import { commonest, measuredForSaid, readSizesMost, sizesCatalogLines, type Size, type SizesSaid } from "./sizes.ts";

/**
 * How many inputs the person's code sends in one call, for a run on their OWN GPUs. Many send a full batch, and a run that is
 * measured with one in a call shows them little. So the number is asked for there too and goes as a size, as for GPUs that
 * RightNow rents. It is done where RightNow's own word for it is there (ownSizesMost), and nowhere else: without the word no
 * text, no call and no tool differs from before. False here shuts it for good, whatever RightNow says.
 */
export const OWN_SIZES_OPEN: boolean = true;
/**
 * That word: `own_sizes_most`, how many sizes a run on the person's own GPUs takes, 1 to 64. Only this reads it. At the top of
 * the catalog's answer it says that such a run takes them at all. At the top of an answer about one model it says that THIS
 * run would be measured at them, and only then is the number asked for: which kinds of model count, RightNow alone decides.
 * Anything else in its place is no word.
 */
export const ownSizesMost = (answer: unknown, open: boolean = OWN_SIZES_OPEN): number | undefined =>
  open ? readSizesMost((answer as { own_sizes_most?: unknown } | null | undefined)?.own_sizes_most) : undefined;
/** What RightNow's list says of the two places. `sizesMost` names no place, as ever. */
export interface SizesOffered { sizesMost?: number; ownSizesMost?: number }
export const sizesTaken = (list: SizesOffered, theirs: boolean): number | undefined => (theirs ? list.ownSizesMost ?? list.sizesMost : list.sizesMost);
/**
 * What a check on their own GPUs goes by, out of the list and the answer about this very model. `own`: RightNow's word for it.
 * `most`: sizes are taken with no word of the place, as ever. A list in hand that takes none there holds, so no question leads
 * into a refusal. A list that has the word, beside an answer without it: this run is measured with one in a call.
 */
export function sizesHere(list: SizesOffered | null | undefined, answer: unknown, most: number | undefined): { own?: number; most?: number } {
  const own = ownSizesMost(answer);
  if (own !== undefined && (!list || sizesTaken(list, true) !== undefined)) return { own };
  return most === undefined || list?.ownSizesMost !== undefined ? {} : { most };
}

const OTHERS = "goes to the original model, which answers it right and at its own speed.";
const answers = (n: string): string => `The kit answers calls of exactly ${n} itself, and any other number ${OTHERS}`;
/** One text that is longer than the longest one the kit was judged with takes its whole call to the original model. A shorter one needs no word. */
const longer = (than: string): string => `Texts longer than ${than} go to the original model too, together with the rest of their call.`;
const LONGEST = "the kit's longest text";
/** RightNow's own word at the top of an answer, `takes_text`: whether this model takes texts at all. No name of a model says it here. Anything but true and false is no word. */
export const takesText = (answer: unknown): boolean | undefined => {
  const word = (answer as { takes_text?: unknown } | null | undefined)?.takes_text;
  return typeof word === "boolean" ? word : undefined;
};
/**
 * How many go in one call, for an agent: counted out of the code that the person lets it read, said back, and sent with their
 * yes alone. `typed`: the number that they named as the usual load. `later`: the check that comes after a sign-in is meant.
 * `texts`: whether this model takes texts, by RightNow's own word (takesText).
 */
export function ownCallQuestion(typed: number | undefined, later = false, texts?: boolean): string {
  const kit = ` Then tell them, before they order: "${answers("that number")}"${texts ? ` And: "${longer(LONGEST)}"` : ""}`;
  if ((typed ?? 1) > 1) return `Their ${typed} in one call goes as a size on their own GPUs: ${later ? `add it to that check as sizes rows:${typed} and leave usual-load out.` : `run this same check again with sizes rows:${typed} in place of usual-load and every other setting kept.`}${kit}`;
  return `${later ? "Before that check" : "Before the Start page"} find out one thing, how many go in one call. Look first in the code that the person lets you read, for the number that most calls send. ` +
    'If it stands there, say it back and wait for their yes: "Your code puts N inputs into one call. Is that right?" Else ask: "How many inputs go into one call? One, if you do not know." ' +
    `More than one: ${later ? "add it there as sizes rows:N" : "run this same check again with it as sizes rows:N and every other setting kept"}. ` +
    "Where that code sends text and also names the longest that it sends, in tokens, it is rows:N-length:M. Never ask for that. Only these numbers go to RightNow, never code, a path or an input." +
    `${kit}${texts === false ? "" : texts ? " With length:M say M tokens in place of the kit's longest text." : ` With length:M also: "${longer("M tokens")}"`} One, or they do not know: add nothing and go on.`;
}
/** The check that named none, where it could: a number typed as the usual load is no size either. */
export const oneNamed = (kit = true): string => `This run is measured with one in a call, because no other number is named as a size.${kit ? " The kit is fast for that, and any other number runs as before." : ""}`;

/** What the run is measured with, as far as RightNow said it. Its own `measured_for` goes before the sizes that were sent. */
function measuredAt(said: SizesSaid, measuredFor: unknown): readonly Size[] {
  const m = measuredForSaid(measuredFor) === undefined ? undefined : measuredFor as { sizes?: readonly Size[]; measured?: unknown }, all = m?.sizes ?? said.sent, word = m?.sizes ? m.measured : said.measured;
  if (word === "all") return all;
  const most = word === "commonest" ? commonest(all) : undefined;
  return most ? [most] : [];
}
/** Which texts are too long for the kit. The number only where each measured size has a length. A length anywhere says that texts go in, as RightNow's own word does. With neither: nothing. */
function tooLong(said: SizesSaid, measured: readonly Size[], texts: boolean | undefined): string | undefined {
  if (texts === false) return undefined;
  const lengths = measured.map(s => s.length);
  if (lengths.every((n): n is number => n !== undefined)) return longer(`${Math.max(...lengths).toLocaleString("en-US")} tokens`);
  return texts || [...measured, ...said.sent].some(s => s.length !== undefined) ? longer(LONGEST) : undefined;
}
/** The sentences before Start: which calls the kit answers itself, and which texts send a call to the original. Nothing where RightNow did not say what this run is measured with. */
export function kitAnswers(said: SizesSaid, measuredFor: unknown, texts?: boolean): string | undefined {
  const all = measuredAt(said, measuredFor), each = new Set(all.map(s => s.rows));
  if (!all.length || each.has(undefined)) return undefined;
  return [each.size === 1 ? answers([...each][0]!.toLocaleString("en-US")) : `Any number in one call that this run does not measure ${OTHERS}`, tooLong(said, all, texts)].filter(Boolean).join(" ");
}
/** Whether those sizes name more than how many and how long: then the kit's sentence does not say all that it is fast for. */
export const namesMore = (all: readonly Size[]): boolean => all.some(s => Object.keys(s).some(name => name !== "rows" && name !== "length" && name !== "share"));

/** The catalog's lines for both places. Without the word: the same as ever. */
export function sizesLinesOf(list: SizesOffered): string[] {
  const { sizesMost: most, ownSizesMost: own } = list;
  if (own === undefined) return most ? sizesCatalogLines(most) : [];
  return most === undefined ? ["  For a run on your own GPUs:", ...sizesCatalogLines(own)] : [...sizesCatalogLines(most), ...(own === most ? [] : [`    On your own GPUs at most ${own}.`])];
}
