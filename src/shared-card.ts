import { CliError } from "./core/errors.ts";
import { closedWord } from "./known-words.ts";

/**
 * Two facts of an order that only its person knows: whether other programs share the card that the run is made on, and
 * whether their own program loads the model in half precision. Each is a closed word and moves no figure. RightNow says in
 * its catalog that a check takes it. Until then nothing of it is asked, shown or sent.
 */
const TYPED = ["yes", "no", "unknown"] as const;
const NOTHING_SENT = "Leave it out. Nothing was sent or ordered.";
const notTaken = (message: string): CliError => new CliError("usage", message, "usage", NOTHING_SENT);

// ---- whether the card is shared

export const CARD_WORDS = ["alone", "shared", "unknown"] as const;
export type CardWord = (typeof CARD_WORDS)[number];
/** The three choices, in the words of the Start page. Nobody looked at the card, so none of them says so. */
const CARD_SAYS: Readonly<Record<CardWord, string>> = {
  alone: "The card runs this model alone.",
  shared: "Other programs share the card.",
  unknown: "Not known: we leave room for others.",
};
export const cardSays = (word: CardWord): string => CARD_SAYS[word];
/** The word of RightNow's answer. One that this version does not know has no line. */
export const readSharedCard = (v: unknown): CardWord | undefined => CARD_WORDS.find(w => w === v);
/** As it goes with a prepared Start: the untouched line too, because its person has read it. */
export const cardSent = (word: CardWord): boolean | "unknown" => (word === "unknown" ? word : word === "shared");
/**
 * --shared-card yes, no or unknown. "No" is what every run is made for, so it is not sent: RightNow hears it only behind a
 * line that somebody was shown, and a flag alone does not say that anybody was.
 */
export function parseSharedCard(text: string | undefined): true | "unknown" | undefined {
  const word = text === undefined ? undefined : closedWord("shared-card", text, TYPED);
  return word === "yes" ? true : word === "unknown" ? word : undefined;
}
export const cardNotTaken = (): CliError => notTaken("RightNow does not take today whether other programs share the card.");
/** For a coding agent, beside the line that its person reads. */
export const CARD_STEP = "Where other programs of theirs use that card too, or they do not know, run this same check again with shared-card yes, or unknown. It changes no figure.";

// ---- whether their program loads the model in half precision

export type HalfWord = boolean | "unknown";
export function parseHalf(text: string | undefined): HalfWord | undefined {
  const word = text === undefined ? undefined : closedWord("half-precision", text, TYPED);
  return word === undefined || word === "unknown" ? word : word === "yes";
}
export const readHalf = (v: unknown): HalfWord | undefined => (typeof v === "boolean" || v === "unknown" ? v : undefined);
/** As the flag is typed. */
export const halfText = (half: HalfWord): string => (typeof half === "boolean" ? (half ? "yes" : "no") : half);
export const halfNotTaken = (): CliError => notTaken("RightNow does not take today how a program loads its model.");
/** What the run is measured beside, by RightNow's own word in the answer. Where nobody knows it, nothing is said of it. */
export const halfSays = (half: HalfWord): string | null =>
  half === "unknown" ? null : `Your program ${half ? "loads" : "does not load"} the model in half precision, and the run is measured beside that.`;
export const HALF_STEP = "Ask too: does their program load the model in half precision? Their own code may show it. Then run this same check with half-precision yes, no or unknown.";
