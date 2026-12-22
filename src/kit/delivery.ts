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

/** A ready label never overrides a simultaneous lock or a separate sale. */
export function noIncludedConflict(b: Record<string, unknown>, id: string, revision: string | undefined): boolean {
  return b.kit_lock == null && b.kit_lock_next == null && b.lock == null &&
    b.kit_offer == null && b.kit_offered == null && b.not_offered_why == null && b.pay_url == null &&
    !stopPressed(b) &&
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
