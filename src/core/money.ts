/** Money as a person reads it, one format everywhere, the same as on RightNow's pages and invoices: USD 363.00. */
export const usd = (cents: number): string => `USD ${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** The spaces where a line may break. The one inside an amount is none of them, so a figure never stands without its currency. */
export const BREAKS = /(?<!\bUSD(?= \d)) /;

/**
 * What At most means for a person's money, in the sentences of the dashboard's Start page and run page. They stand under the
 * figure, because "this amount" is the figure.
 */
export const AT_MOST_MEANS = [
  "Start holds this amount. You pay for the work the run does, and the rest returns to your balance. A fixed part is charged once GPU work starts.",
  "If you stop before its GPU work starts, the whole amount goes back to your balance. After that, a fixed part and what the run uses can be charged, and the rest goes back.",
  "The run ends if it reaches this amount. You pay for the work it did, even without a result. You can change it on the Start page.",
] as const;
/**
 * The same where a run can start on the person's own GPUs alone. Nothing is charged there for GPU work that began: the whole amount
 * comes back until a compiled version of ours was made available to their machine. The second sentence is the one of the dashboard's Stop, word for word.
 */
export const AT_MOST_MEANS_THEIRS = [
  "Start holds this amount. You pay for the work the run does, and the rest returns to your balance.",
  "If you stop before a compiled version of ours is made available to your machine, the whole amount goes back to your balance. After that, what our agent used and the fixed part, if this run has one, can be charged, and the rest goes back.",
  AT_MOST_MEANS[2],
] as const;
/** For a run on the person's own computer alone, before the link to Start. The order's page says the same sentence in a row of its own. */
export const OWN_RESTART = "If your computer restarts after our first version was made available to it, you pay for what the run used, and for its fixed part, if it has one.";
/** `none`: RightNow's own word that this order has no fixed part. */
export const ownRestart = (none: unknown): string => none === true ? OWN_RESTART.replace(", and for its fixed part, if it has one", "") : OWN_RESTART;
/** What a Stop costs on a person's own GPUs, in one sentence wherever it is said: purchase terms 5.5. */
export const STOP_COSTS = "Until RightNow has made a compiled version available to your machine, a Stop charges nothing. From then on you pay for what the run used, and for its fixed part, if it has one.";
/** The same sentences without the words that speak of a fixed part, and nothing else changed. */
const noFixedPart = (say: string): string => say.replace(" A fixed part is charged once GPU work starts.", "").replace("a fixed part and ", "").replace(" and the fixed part, if this run has one,", "");
/** Whether a higher At most raises the fixed part, where RightNow says so of this very setup. Another word says nothing. */
const SHARE = new Map<unknown, string>([
  ["typed", "The fixed part holds up to about a tenth of this amount, so a higher At most raises it."],
  ["suggested", "A higher At most does not raise the fixed part."],
  ["suggested_or_used", "A higher At most raises the fixed part only by what the run really uses."],
]);
/** What At most means for this setup. Whether it raises the fixed part stands right under the sentence that says when that part is charged. `theirs`: a run can start on the person's own GPUs, and on no other. `none`: RightNow's word that this order has no fixed part. Only a plain true is that word, and who runs it where never is. */
export const atMostMeans = (share: unknown, theirs = false, none: unknown = undefined): string[] => {
  if (none === true) return (theirs ? AT_MOST_MEANS_THEIRS : AT_MOST_MEANS).map(noFixedPart);
  const [held, stop, reached] = theirs ? AT_MOST_MEANS_THEIRS : AT_MOST_MEANS, more = SHARE.has(share) ? [SHARE.get(share)!] : [];
  return theirs ? [held, stop, ...more, reached] : [held, ...more, stop, reached];
};
/** Whether a run has a fixed part, by the same two words of RightNow. Null: neither came, or not in a form that this release reads. */
export const fixedPart = (share: unknown, none: unknown): boolean | null => none === true ? false : SHARE.has(share) ? true : null;
/** What one kit is made for, in the words of the Start page. The person reads it before they pay. */
export const kitMadeFor = (gpu: string | null): string => `For this version of the model on ${gpu ?? "one GPU type"}. Another one is a new order.`;
/** A gain that comes from settings alone makes no kit, so a kit is never said to follow from a gain. */
export const KIT_IN_PRICE = "If the run makes a kit, the price includes it.";
/**
 * What becomes of the money, the same for every buyer and before anybody signs in: the public terms and the price page say it
 * (optimization-terms, pricing.md). The words of one very run stand in its own check. No amount stands here.
 */
export const MONEY_RULE = "Start holds one amount, the At most. What the run does not use goes back to your balance. If a run on RightNow's GPUs finds no gain, the amount for each GPU goes back too. The work it did and the rest of the fixed part can still be charged. On your own GPUs the whole payment comes back to your balance as long as our first compiled version was not made available to your machine. After that you pay for everything the run used, with a fixed part, also without a gain, unless the fault was ours. " + KIT_IN_PRICE + " All the rules: https://www.rightnowai.co/optimization-terms";
/** How a kit of a run is paid for: in the run's price, by a second payment after the result, or not at all, because this build of our engine makes none. */
export const KIT_PAYMENTS = ["included", "second_payment", "none"] as const;
export type KitPayment = (typeof KIT_PAYMENTS)[number];
/** RightNow's own words of it in an answer. That no kit comes is the one thing nobody may miss, so it wins. Without a word nothing is known, so nothing is said: only a plain false is a second payment. */
export const kitPayment = (b: { no_kit?: unknown; compiled_kit_included?: unknown } | null | undefined): KitPayment | undefined =>
  b?.no_kit === true ? "none" : b?.compiled_kit_included === true ? "included" : b?.compiled_kit_included === false ? "second_payment" : undefined;
/** What Start says of a build that makes no kit, one short line each for a terminal, and as one text. */
export const NO_KIT_LINES = ["No kit from this build.", "A new version proven faster: all your money back.", "Faster by settings alone: charged only if you get the settings."] as const;
export const NO_KIT_BUILD = NO_KIT_LINES.join(" ");
