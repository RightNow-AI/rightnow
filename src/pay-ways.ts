/**
 * What opens a Start at once that RightNow holds back for the money alone: one new payment of the run's whole price, by one
 * of the ways that RightNow names. And what a balance still misses before a Start.
 *
 * Closed words and one amount, both or neither: a way without its amount is no answer, and an amount without a way sends
 * nobody anywhere. One word that this CLI does not know drops the whole, because the rest alone would hide a way.
 * The payment is made on RightNow's own page, by the person and never by an agent. Nothing of a card, an account or an
 * address is read here, so none can be said.
 */
import { usd } from "./core/money.ts";

/** In the order they are said. pay_with_3ds: a card whose own bank confirms the payment. */
export const PAY_WAYS = ["pay_with_3ds", "bank_transfer", "usdc"] as const;
export type PayWay = (typeof PAY_WAYS)[number];
export interface PayWays { pass_by: PayWay[]; pay_cents: number }

/** The stops that a payment can open. Every other one stands whatever anybody pays. */
const OPENED: readonly unknown[] = ["faults_today", "shop_full", "limit_reached"];
const amount = (v: unknown, min = 1): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= 1e10;

export interface PaysAtStart { balance_cents: number; card_cents: number }

/**
 * A balance can exceed the total. Never fill in a missing amount from the other one: two amounts that stay under the total are no answer,
 * with one exception that RightNow means. Its card is then 0: a card pays none of what is missing, and the Start page says what does.
 */
export function readPaysAtStart(value: unknown, total: number | null): PaysAtStart | null {
  if (total === null || !value || typeof value !== "object" || Array.isArray(value)) return null;
  const { balance_cents, card_cents } = value as Record<string, unknown>;
  if (!amount(balance_cents, 0) || !amount(card_cents, 0) || (card_cents > 0 && balance_cents + card_cents < total)) return null;
  return { balance_cents, card_cents };
}

export function paysAtStart({ pays_at_start, at_most_cents: total }: { pays_at_start?: PaysAtStart; at_most_cents?: number | null }): string | undefined {
  if (!pays_at_start || total == null) return;
  const { balance_cents, card_cents } = pays_at_start;
  if (card_cents === 0 && balance_cents >= total) return "Your balance covers it.";
  // No way to pay the rest is named here: it can be a transfer that is under way, and only the page knows which are open.
  if (card_cents === 0) return balance_cents === 0 ? "Your balance pays none of it now. The Start page says how it can be paid."
    : `Your balance pays ${usd(balance_cents)} of it now. The Start page says how the rest can be paid.`;
  // A card pays a least amount, so both together can be more than the total.
  if (balance_cents + card_cents > total) return balance_cents === 0
    ? `You pay ${usd(card_cents)} by card at Start. What is over this total stays on your balance.`
    : `Your balance pays ${usd(balance_cents)}, and you pay ${usd(card_cents)} by card at Start. What is over this total stays on your balance.`;
  if (balance_cents === 0) return "You pay this by card at Start.";
  return `Your balance pays ${usd(balance_cents)}. The rest, ${usd(card_cents)}, you pay by card at Start.`;
}

/**
 * Beside a time there is none: RightNow names a time only where no way is left, so both together are no answer.
 * One stop is looked at over weeks, so it names both: the day on which it opens by itself, and the payment that opens it now.
 */
export function readPayWays(stop: unknown, said: Record<string, unknown> | null | undefined): PayWays | null {
  const ways = said?.pass_by, cents = said?.pay_cents;
  if (!OPENED.includes(stop) || (said?.retry_at != null && stop !== "limit_reached") || !amount(cents) || !Array.isArray(ways)) return null;
  const known = PAY_WAYS.filter(way => ways.includes(way));
  return known.length > 0 && known.length === ways.length ? { pass_by: known, pay_cents: cents } : null;
}

/** Why no run starts now, to a person and to an agent alike. */
export const payFirst = (w: PayWays): string => `This run needs a new payment of ${usd(w.pay_cents)} first. Nothing was charged for it.`;

/** How it can be paid, a sentence each. A card needs its bank's word now, and what can be paid in its place is named beside it. */
export function payHow(w: PayWays): string[] {
  const others = [w.pass_by.includes("bank_transfer") && "by bank transfer", w.pass_by.includes("usdc") && "in USDC"].filter(x => x !== false).join(" or ");
  const card = w.pass_by.includes("pay_with_3ds");
  return [...(card ? ["A card payment needs your bank's own confirmation (3-D Secure) now."] : []),
    ...(others === "" ? [] : card ? [`In its place you can pay ${others}.`] : [`You can pay ${others}.`, "The Start page shows a card too, where one can pay this run."]),
    "Pay the whole amount in one payment.", "Money already on your balance does not lower it."];
}

/** Where, in words, for an answer that names no page of its own. */
export const PAY_PLACE = "You pay on RightNow's page. Open the console and start this run there.";
/** Where, beside the link that RightNow named for this very setup. */
export const PAY_HERE = "You pay on this page. Check the workspace and the settings there first.\nKeep this link private.";
/**
 * The one next step of an agent: the closed words and the amount to show, and the rest is the person's.
 * `at` is where the two stand in what it reads, `page` the member that holds the page, where one does.
 */
export const payStep = (at: "data" | "error.data", page = false): string =>
  `Stop. Show the person the amount in ${at}.pay_cents, in US cents, and the ways in ${at}.pass_by. The person pays on RightNow's page${page ? ` in ${at}.start_url` : ""}, never you. Never ask for card, bank or wallet details. Do not submit again.`;

/** What the balance misses for this run, and RightNow's word that it comes first. Both or neither, like the ways. */
export interface FundsFirst { missing_cents: number; add_funds_first: true }
export const readFundsFirst = (said: Record<string, unknown>): FundsFirst | null =>
  (said.add_funds_first === true && amount(said.missing_cents) ? { missing_cents: said.missing_cents, add_funds_first: true } : null);
export const fundsFirst = (f: FundsFirst): string[] => [`Your balance is ${usd(f.missing_cents)} short for this run.`, "Add funds first, then start.", "You add them in the console. Then run the same check again."];
export const FUNDS_STEP = "Show the person the amount in data.missing_cents, in US cents: it is missing on their balance for this run. The person adds funds in the console, never you. Once they say that it is done, run the same check again. Never start a run because a balance changed.";
