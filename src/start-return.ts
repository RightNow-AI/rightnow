import { createHash, randomBytes } from "node:crypto";
import { ownUpdate, utcTime, type Answer, type OwnUpdate } from "./api/client.ts";
import { refusalFace, type No } from "./one-face.ts";
import { whenHere } from "./core/clock.ts";
import { resolvedRevision } from "./core/read-workspace.ts";
import type { Result } from "./core/output.ts";
import type { Candidate, Target } from "./one-job.ts";
import { OURS, saysSpot, type Spot } from "./place.ts";
import { RECORD } from "./models/road.ts";
import { ownLine } from "./own/road.ts";
import { levelOf } from "./level.ts";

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
// An ask that names no place is a production run on our GPUs, as every earlier request. An explicit different
// choice cannot default to it.
type StartLocation = { kind?: unknown; runs_on?: unknown };
export const hostedStart = (value: StartLocation): boolean => saysSpot(value, OURS);
interface PublicCheck extends StartLocation {
  model: string | null; model_public?: boolean;
  gpu: string | null; count: number | null;
}

// The public page represents exactly one GPU choice and at most one target. An ask with no target has no
// target member at all, never null: the backend hashes the pressed ask the same way. Never sign up for a
// weaker association when it leaves out a setting. The person's own measurements are no setting: the
// pressed ask never holds them, so they change no digest (startPageAsk leaves them out). The buyer's goals,
// the sizes of their requests and the usual number of requests at once are no setting either: the person may correct them on the page, and the
// agent that prepared it still hears of that press.
// Hash the *pressed* ask in canonical key order, not the CLI's request, an inferred revision or a reconstruction
// made from a later run list. `spot`: the place that the link names, which the pressed ask names in the same two words.
export function startAskDigest(o: PublicSelection, check: PublicCheck | null, spot: Spot = OURS): string | undefined {
  const { target, candidates } = o.ask;
  const only = candidates[0];
  const revision = resolvedRevision(o.body.hf_revision);
  if (o.body.hf_revision !== undefined && !revision) return;
  if (!check || !saysSpot(o.body, spot) || !saysSpot(check, spot) ||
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
    ...RECORD.approved(o.body),
    hardware: { gpu_count: only.gpu_count, gpu_kind: only.gpu_kind },
    hf_repo: check.model,
    ...(revision && { hf_revision: revision }),
    kind: spot.kind,
    // A press at another level is not the run that was approved. The default has no member, here as in the ask.
    ...((level => level && { level })(levelOf(o.body.level))),
    ...RECORD.asked(o.body),
    runs_on: spot.runs_on,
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

/** When the page was opened: a moment that has been. Who opened it is not said, and nothing here asks. */
export const PAGE_OPENED = "The page was opened. No Start has reached RightNow yet.";
function openedAt(value: unknown, now: number): string | null {
  return typeof value === "string" && value.length === 20 && utcTime(value) && Date.parse(value) <= now + CLOCK_SKEW_MS ? value : null;
}

export function registeredStart({ status, body }: Answer<unknown>, ref: string, now = Date.now()): boolean {
  return (status === 201 || status === 200) && fields(body, ["ref", "expires_utc"]) &&
    body.ref === ref && currentExpiry(body.expires_utc, now);
}

export interface Opening { waiting_for: "opening"; tries_until_utc: string; last_try_utc: string }
export function readOpening(body: Record<string, unknown>, now = Date.now()): Opening | null {
  const until = utcTime(body.tries_until_utc), last = utcTime(body.last_try_utc);
  if (body.waiting_for !== "opening" || until?.length !== 20 || last?.length !== 20 ||
      Date.parse(last) > now || Date.parse(until) <= now) return null;
  return { waiting_for: "opening", tries_until_utc: until, last_try_utc: last };
}
export const openingSay = (until: string): string =>
  `Your payment arrived. RightNow is opening your run. It will keep trying until ${whenHere(until)}.`;
export const OPENING_PAGE = "Your payment arrived. Check the Start page for the result.";
type Pending = { state: "pending"; expires_utc: string; opened_at?: string; poll_after_s?: number } &
  ({ waiting_for?: "payment" } | Opening);

// A repeat check can describe the original review. It cannot reconstruct its
// private reference or issue a replacement wait. Keep only the known fields.
// A payment still open and a payment received are distinct, closed answers.
// poll_after_s: how long to wait before the next read, so RightNow can slow all waits down at once. Only a whole number of 5 to
// 60 seconds counts. Anything else in it is left out, and the answer stands as it would without it.
export function pendingStart(value: unknown, now = Date.now(), opens = false): Pending | null {
  // Only the read of a reference says when its page was opened. One that cannot be so makes the whole answer unknown.
  const { opened_at, poll_after_s, ...rest } = (opens && typeof value === "object" && value !== null && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const opened = opened_at === undefined ? undefined : openedAt(opened_at, now), body: unknown = opened_at === undefined && poll_after_s === undefined ? value : rest;
  const base = ["state", "expires_utc"], pressed = [...base, "waiting_for"];
  if (opened === null || !(fields(body, base) || fields(body, pressed) || fields(body, [...pressed, "tries_until_utc", "last_try_utc"])) ||
      body.state !== "pending" || typeof body.expires_utc !== "string" || !currentExpiry(body.expires_utc, now)) return null;
  const pending = { state: "pending" as const, expires_utc: body.expires_utc, ...(opened !== undefined && { opened_at: opened }),
    ...(typeof poll_after_s === "number" && Number.isInteger(poll_after_s) && poll_after_s >= 5 && poll_after_s <= 60 && { poll_after_s }) };
  if (!Object.hasOwn(body, "waiting_for")) return pending;
  if (body.waiting_for === "payment") return fields(body, pressed) ? { ...pending, waiting_for: "payment" } : null;
  const opening = readOpening(body, now);
  return opening && { ...pending, ...opening };
}

export type StartRead = { state: "started"; id: string }
  | { state: "pending"; until: string; paying?: true; opening?: Opening; opened?: string; poll_after_s?: number }
  | { state: "ended"; why?: EndedWhy; works_for?: string; update?: OwnUpdate; no?: No }
  | { state: "unknown" };
/** Only a read of the private reference can add an opening time to a repeat Check. */
export function pendingPage(read: Extract<StartRead, { state: "pending" }>): Pending {
  return { state: "pending", expires_utc: read.until, ...(read.opened && { opened_at: read.opened }),
    ...(read.opening ?? (read.paying ? { waiting_for: "payment" as const } : {})) };
}

/** Their own computer is there and works for another run of this workspace. That it is not connected would be untrue. */
export const WORKS_SAY = "Your computer is working on another run.";
/** Why a press ended without a run, in the closed words of RightNow. Another word makes the answer unknown. */
export const ENDED_WHY = ["not_paid", "shop", "price", "model", "run_open", "our_stop", "machine", "refused", "another_press"] as const;
export type EndedWhy = typeof ENDED_WHY[number];
export const endedWhy = (value: unknown): EndedWhy | undefined => ENDED_WHY.find(word => word === value);

/** The reason for a press says nothing about a card hold or a credit. Only the page knows that. */
export const PAYMENT_PAGE = "The Start page shows what happened to your payment.";
export function endedSay(why: EndedWhy): string {
  switch (why) {
    case "not_paid": return "This Start was not paid, so there is no order. Press Start again whenever you like.";
    case "shop": return `RightNow was taking no more runs when you pressed Start, so repeat the check to see when you can start. ${PAYMENT_PAGE}`;
    case "price": return `The price changed, so check again to see the new total on the Start page. ${PAYMENT_PAGE}`;
    case "model": return `Check the model again before you start. ${PAYMENT_PAGE}`;
    case "run_open": return `Another run is open in this workspace, so check it with rightnow runs. ${PAYMENT_PAGE}`;
    case "our_stop": return `RightNow stopped this Start. The Start page says why. ${PAYMENT_PAGE}`;
    case "machine": return `Your computer was unavailable or changed, so run ${ownLine() ?? "the lending command on the Start page"} again there, wait for its code, then press Start again on the page. ${PAYMENT_PAGE}`;
    case "refused": return `The Start page says why it refused this press and what to do next. ${PAYMENT_PAGE}`;
    case "another_press": return `A newer press of Start counts, so check it with rightnow runs. ${PAYMENT_PAGE}`;
  }
}
export function readRegisteredStart({ status, body }: Answer<unknown>, now = Date.now()): StartRead {
  if (status === 200) {
    const pending = pendingStart(body, now, true);
    if (pending) return { state: "pending", until: pending.expires_utc, ...(pending.waiting_for === "payment" && { paying: true }),
      ...(pending.waiting_for === "opening" && { opening: { waiting_for: pending.waiting_for, tries_until_utc: pending.tries_until_utc, last_try_utc: pending.last_try_utc } }),
      ...(pending.opened_at !== undefined && { opened: pending.opened_at }), ...(pending.poll_after_s !== undefined && { poll_after_s: pending.poll_after_s }) };
    if (fields(body, ["state", "order_id"]) && body.state === "started" &&
        typeof body.order_id === "string" && ORDER_ID.test(body.order_id)) return { state: "started", id: body.order_id };
    // Which run their computer works on is said beside the word for that computer alone. Anything but a run's ID is left out, and the word stands.
    const { works_for, ...rest } = (typeof body === "object" && body !== null && !Array.isArray(body) ? body : {}) as Record<string, unknown>, end: unknown = works_for === undefined ? body : rest;
    if (fields(end, ["state"]) && end.state === "ended") return { state: "ended" };
    // A plain "shop" keeps its remedy. A release ends the wait, even without a usable time.
    const { reopens_utc, places, because, ...press } = rest;
    const no = refusalFace(rest);
    if (no && rest.state === "ended" && Object.keys(rest).every(k => ["state", "ended_why", "because", "also", "refusal", "reopens_utc", "places"].includes(k))) {
      const why = endedWhy(rest.ended_why);
      if (why === "shop" || rest.ended_why === undefined) {
        const update = ownUpdate((rest.refusal ?? rest) as Record<string, unknown>, true, now);
        if (update) return { state: "ended", why: "shop", update };
      }
      if (why || rest.ended_why === undefined) return { state: "ended", why: why ?? "refused", no,
        ...(why === "machine" && typeof works_for === "string" && ORDER_ID.test(works_for) && { works_for }) };
    }
    if (press.state === "ended" && (press.ended_why === undefined || press.ended_why === "shop") && Object.keys(press).every(key => key === "state" || key === "ended_why")) {
      const update = ownUpdate({ reopens_utc, places, because }, true, now);
      if (update) return { state: "ended", why: "shop", update };
    }
    if (fields(end, ["state", "ended_why"]) && end.state === "ended") {
      const why = endedWhy(end.ended_why);
      if (why) return { state: "ended", why, ...(why === "machine" && typeof works_for === "string" && ORDER_ID.test(works_for) && { works_for }) };
    }
  }
  return { state: "unknown" };
}
