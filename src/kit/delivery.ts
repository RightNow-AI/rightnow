/**
 * Only orders sold under the original terms may use the separate Buy and
 * paid-kit steps. A delivery record on its own cannot prove those terms.
 * Do not infer a purchase, an entitlement or a reason from an unknown value.
 */
export function separateKitSale(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return true;
  const b = value as Record<string, unknown>;
  return (b.compiled_kit_included === undefined || b.compiled_kit_included === false) && b.kit_delivery == null;
}

/** Whether somebody pressed Stop on this run: RightNow says when, in every state. An older answer had the other name. */
export const stopPressed = (b: Record<string, unknown>): boolean => b.stop_requested_utc != null || b.stop_requested_at != null;

/**
 * What a run says of its kit where the run's price includes it. Stop ends the search and never takes back a version that had
 * already won: RightNow's own answer says whether its kit is ready, and a pressed Stop decides nothing about it here.
 */
const STOPPED_AND_WON = "This run was stopped. A version had already won, and its included kit is ready.";
type KitRead = { compiled_kit_included?: true; live?: { stop: { requested_at: string | null } } | null };
/** Only of a run whose included kit is ready although somebody pressed Stop. */
export const wonBeforeStop = (d: KitRead): string | undefined => (d.compiled_kit_included && d.live?.stop.requested_at != null ? STOPPED_AND_WON : undefined);
export const includedSay = (d: KitRead): string => wonBeforeStop(d) ?? "The compiled kit is included in this run.";

/** A ready label never overrides a simultaneous lock or a separate sale. A pressed Stop is neither. */
export function noIncludedConflict(b: Record<string, unknown>, id: string, revision: string | undefined): boolean {
  return b.kit_lock == null && b.kit_lock_next == null && b.lock == null &&
    b.kit_offer == null && b.kit_offered == null && b.not_offered_why == null && b.pay_url == null &&
    (b.kit_id === undefined || b.kit_id === id) &&
    (b.model_revision == null || b.model_revision === revision) &&
    (b.per_gpu_cents == null || b.per_gpu_cents === 0) &&
    (b.kit_charge_cents == null || b.kit_charge_cents === 0) &&
    (b.kit_state === undefined || b.kit_state === "ready");
}

/** This marker alone cannot authorize a download. A matching step,
 * named kit and second view of the same run are still required. */
export function includedReady(b: Record<string, unknown>, id: string, revision: string | undefined): boolean {
  const delivery = b.kit_delivery;
  if (b.compiled_kit_included !== true || !delivery || typeof delivery !== "object" || Array.isArray(delivery)) return false;
  const row = delivery as Record<string, unknown>;
  return Object.keys(row).length === 2 && row.state === "ready" && row.reason === null &&
    noIncludedConflict(b, id, revision) &&
    (b.waiting_on == null || b.waiting_on === "none") &&
    b.held_at == null && b.end == null &&
    !b.under_review && !b.review_required && !b.run_cancelled && !b.kit_not_taken;
}

/**
 * The run's price includes its kit, and RightNow says in this read that nobody gets it yet: it is being made. This opens
 * nothing and asks for nothing. Any other word about the kit beside it, a lock or a kit that is ready, and it does not hold.
 */
export function includedMaking(b: Record<string, unknown>): boolean {
  const of = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
  const row = of(b.kit_delivery), here = of(b.live).kit;
  return b.compiled_kit_included === true && Object.keys(row).length === 2 && row.state === "pending" && row.reason === null &&
    b.kit_lock == null && b.kit_lock_next == null && b.lock == null && b.held_at == null &&
    (b.kit_state === undefined || b.kit_state === "locked") && (of(b.kit).state === undefined || of(b.kit).state === "locked") &&
    (here == null || here === "for_sale");
}

/** RightNow called an included kit back: the run's page says the same words. */
export const TAKEN_BACK = "Kit taken back. We took this kit back. It can no longer be pulled.";
/** Only where somebody pulled it before. */
export const NO_OLD_COPY = "Do not start a copy of it that you already have.";
/** What works from the kit's folder alone, with no word to RightNow. */
export const NOT_ASKED = "RightNow was not asked, so a kit that was taken back is not known here.";

/**
 * The run's price includes its kit, and RightNow says in this read that nobody may pull it: it was called back, or it is
 * shut for another reason. This opens nothing. Beside a kit that is ready it does not hold.
 */
export function includedShut(b: Record<string, unknown>): "called_back" | "locked" | null {
  const row = b.kit_delivery;
  if (b.compiled_kit_included !== true || !row || typeof row !== "object" || Array.isArray(row) || (b.kit_state !== undefined && b.kit_state !== "locked")) return null;
  const { state, reason } = row as Record<string, unknown>;
  return state !== "locked" && state !== "none" ? null : reason === "called_back" || b.kit_lock === "called_back" ? "called_back" : "locked";
}
