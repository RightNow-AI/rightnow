/**
 * Whether RightNow takes a run on somebody's own GPUs right now, by its own word beside the list of GPUs. That list says which
 * GPUs a run can use. It never says that a place is free: only this word says it, or the check of a model.
 */
import { FULL, startStop, type StartStop } from "./api/client.ts";
import { whenHere } from "./core/clock.ts";
import { ERRORS } from "./core/codes.ts";

/** How long the word counts once it was read. The next second can take the last place, so an older one says nothing. */
export const COUNTS_MS = 60_000;

/** `at`: when it was read. It is never kept on a disk, and a list that was kept there has none. */
export interface ShopNow { readonly open: boolean; readonly stop?: StartStop; readonly at: number }

/** The word of a list, or nothing where it has none or says two things at once. */
export function readShopNow(b: Record<string, unknown>, at = Date.now()): ShopNow | undefined {
  if (b.start_open === true) return b.start_stop == null ? { open: true, at } : undefined;
  if (b.start_open !== false) return undefined;
  const stop = startStop(b.start_stop, b);
  return { open: false, ...(stop && { stop }), at };
}

const counts = (shop: ShopNow | undefined, now: number): shop is ShopNow => shop !== undefined && now >= shop.at && now - shop.at < COUNTS_MS;
/** RightNow said just now that runs start. */
export const opensNow = (shop: ShopNow | undefined, now = Date.now()): boolean => counts(shop, now) && shop.open;

export const TAKEN = { full: "Every place is taken.", day_full: "Today's number of runs is used up." } as const;
/** Why no run starts right now, and from when one can, where that hour is named and still to come. Null where RightNow did not just say so. */
export function shutNow(shop: ShopNow | undefined, now = Date.now()): { fact: string; hour?: string; closed?: true } | null {
  if (!counts(shop, now) || shop.open) return null;
  const { stop } = shop, hour = stop?.retry_at && Date.parse(stop.retry_at) > now ? { hour: stop.retry_at } : {};
  if (stop?.start_stop === "shop_closed") return { fact: ERRORS.shop_closed.meaning, closed: true };
  if (!stop || !FULL.has(stop.start_stop)) return { fact: "New runs are paused right now.", ...hour };
  return { fact: stop.start_stop_why === "new_today" ? "Today's runs are taken." : stop.start_stop === "engine_full_today" ? TAKEN.day_full : TAKEN.full, ...hour };
}
/** The same as one text. */
export function shutSays(shop: ShopNow | undefined, now = Date.now()): string | null {
  const shut = shutNow(shop, now);
  return shut && [shut.fact, shut.hour && `Try again from ${whenHere(shut.hour, now)}.`].filter(Boolean).join(" ");
}
