import { createHash, randomBytes } from "node:crypto";
import { utcTime, type Answer } from "./api/client.ts";
import { resolvedRevision } from "./core/read-workspace.ts";
import type { Result } from "./core/output.ts";
import type { Candidate, Target } from "./one-job.ts";

const ATTEMPT = /^[0-9a-f]{32}$/;
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
// The service rounds a new expiry up to the next UTC second. Allow a bounded
// clock difference at the upper end only. Never extend an expired response.
const CLOCK_SKEW_MS = 10 * 60 * 1000;
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

// Keep both the link and the attempt private. Anyone with the attempt can derive
// the reference. Only the registering session in its original workspace can read it.
export const newStartAttempt = (): string => randomBytes(16).toString("hex");
export const validStartAttempt = (value: string): boolean => ATTEMPT.test(value);
export function startRef(attempt: string): string {
  if (!validStartAttempt(attempt)) throw new Error("Invalid Start attempt.");
  return sha("rightnow.cli.start.v1\0" + attempt).slice(0, 32);
}

/** The review was never displayed. A registration cannot submit an order. */
export function stoppedBeforeStart(): Result {
  return { command: "optimize", exit: "stopped", data: { stopped: true, asked: false },
    text: "Stopped. No Start page was shown and no order was placed." };
}

interface PublicSelection {
  model: string;
  body: Record<string, unknown>;
  ask: { candidates: readonly Candidate[]; target: Target | null; yoursToday: unknown };
}
// The current Start form describes a hosted production run only. Earlier
// requests omit these fields. An explicit different choice cannot default to it.
type StartLocation = { kind?: unknown; runs_on?: unknown };
export function hostedStart(value: StartLocation): boolean {
  return (value.kind === undefined || value.kind === "production") &&
    (value.runs_on === undefined || value.runs_on === "ours");
}
interface PublicCheck extends StartLocation {
  model: string | null; model_public?: boolean;
  gpu: string | null; count: number | null;
}

// The public page represents exactly one GPU choice and at most one target. An ask with no target has no
// target member at all, never null: the backend hashes the pressed ask the same way. Never sign up for a
// weaker association when it leaves out a setting. The person's own measurements are no setting: the
// pressed ask never holds them, so they change no digest (startPageAsk leaves them out). Hash the *pressed* ask in canonical key order,
// not the CLI's request, an inferred revision or a reconstruction made from a later run list.
export function startAskDigest(o: PublicSelection, check: PublicCheck | null): string | undefined {
  const { target, candidates } = o.ask;
  const only = candidates[0];
  const revision = resolvedRevision(o.body.hf_revision);
  if (o.body.hf_revision !== undefined && !revision) return;
  if (!check || !hostedStart(o.body) || !hostedStart(check) ||
      !only || candidates.length !== 1 ||
      o.body.preference !== "speed_per_user" || o.body.engine != null || o.body.engine_version != null ||
      check.model_public !== true || !check.model ||
      o.model.toLowerCase() !== check.model.toLowerCase() ||
      check.gpu !== only.gpu_kind || check.count !== only.gpu_count) return;
  const tenths = target ? Math.round(target.value * 10) : 0;
  if (target && (target.metric !== "ms_per_token" || tenths / 10 !== target.value || !Number.isSafeInteger(tenths) ||
      tenths < 1 || tenths > 10_000 || !Number.isSafeInteger(target.at_load) ||
      target.at_load < 1 || target.at_load > 256)) return;
  return sha(JSON.stringify({
    hardware: { gpu_count: only.gpu_count, gpu_kind: only.gpu_kind },
    hf_repo: check.model,
    ...(revision && { hf_revision: revision }),
    kind: "production",
    runs_on: "ours",
    ...(target && { target: { at_load: target.at_load, metric: target.metric, value_tenths_ms: tenths } }),
  }));
}

function fields(body: unknown, keys: string[]): body is Record<string, unknown> {
  return typeof body === "object" && body !== null && !Array.isArray(body) &&
    Object.keys(body).length === keys.length && keys.every(k => Object.hasOwn(body, k));
}

function currentExpiry(value: unknown, now: number): boolean {
  if (typeof value !== "string" || value.length !== 20 || !utcTime(value)) return false;
  const ms = Date.parse(value) - now;
  return ms > 0 && ms <= DAY_MS + CLOCK_SKEW_MS;
}

export function registeredStart({ status, body }: Answer<unknown>, ref: string, now = Date.now()): boolean {
  return (status === 201 || status === 200) && fields(body, ["ref", "expires_utc"]) &&
    body.ref === ref && currentExpiry(body.expires_utc, now);
}

// A repeat check can describe the original review. It cannot reconstruct its
// private reference or issue a replacement wait. Keep only the known fields.
// waiting_for: Start was pressed and its card payment is open. RightNow says so only to a CLI that reads it.
export function pendingStart(body: unknown, now = Date.now()) {
  const paying = fields(body, ["state", "expires_utc", "waiting_for"]) && body.waiting_for === "payment";
  if (!(paying || fields(body, ["state", "expires_utc"])) || body.state !== "pending" ||
      typeof body.expires_utc !== "string" || !currentExpiry(body.expires_utc, now)) return null;
  return { state: "pending" as const, expires_utc: body.expires_utc, ...(paying && { waiting_for: "payment" as const }) };
}

export type StartRead = { state: "started"; id: string } | { state: "pending"; /** Until then the same read answers. */ until: string; paying?: true } | { state: "ended" | "unknown" };
export function readRegisteredStart({ status, body }: Answer<unknown>, now = Date.now()): StartRead {
  if (status === 200) {
    const pending = pendingStart(body, now);
    if (pending) return { state: "pending", until: pending.expires_utc as string, ...(pending.waiting_for && { paying: true }) };
    if (fields(body, ["state", "order_id"]) && body.state === "started" &&
        typeof body.order_id === "string" && ORDER_ID.test(body.order_id)) return { state: "started", id: body.order_id };
    if (fields(body, ["state"]) && body.state === "ended") return { state: "ended" };
  }
  return { state: "unknown" };
}
