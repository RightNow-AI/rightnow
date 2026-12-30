import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { actionAdvice, upgradeAdvice, utcTime } from "../api/client.ts";
import { authed, clean, current, type Session } from "../auth/session.ts";
import type { Command } from "../commands.ts";
import { bool, only, str } from "../core/args.ts";
import { ERRORS, isErrorCode } from "../core/codes.ts";
import { CliError, runPage, usage } from "../core/errors.ts";
import { pathArg, positional } from "../core/files.ts";
import { carriesYes, commandLine, nextLine, nextStep, selfBin, shellQuote, type Io, type Next, type Result } from "../core/output.ts";
import type { Report } from "../machine/doctor.ts";
import { ownVerify, unverifiedSwitch, updateWarmRef } from "./run.ts";
import { orderEnd } from "../run-live.ts";
import { readVerifySnapshot } from "../verify/report.ts";
import { reachedWords, type GainReached } from "../verify/verdict.ts";
import { installSteps } from "./engine.ts";
import { HOME_FILE, homeKit, locate, readHome, writeHome, type ModelRef } from "./home.ts";
import { KIT_KEYS } from "./keys.ts";
import { ALLOW_UNREAD_FLAG, claimDetach, DETACH_OUT, detachedAlive, detachedEnd, detachedPhase, failedProgram, gpuEnv, gpuGuard, hasVerifyOut, kitDevices, kitOpensOnce, kitPrint, modelFolder, modelInput, openAnyKit, openKit, openStep, partialVerifyCache, peekKit, readDetached, readVerifyDispatch, readVerifyModel, readVerifyReply, requireLinux, runStep, selectedWorker, verifyClaimed, verifyOrigin, verifyOutTime, verifyRunning, verifyUnfinished, withHomeLock, writeDetached, type Detached, type DetachPhase, type LocalKit } from "./local.ts";
import { ID } from "./manifest.ts";
import { ownModel } from "./step-model.ts";
import { includedShut, NO_OLD_COPY, NOT_ASKED, separateKitSale, TAKEN_BACK } from "./delivery.ts";
import { checkExpectedKit, downloadEvents, pullKit, shareLines, SHARED_PARAM } from "./pull.ts";
import { ALLOW_UNREAD_PARAM, privateBinding, requirePrivateBinding, RECEIPT_LOST, reportingChoice, checkNewVerification, countsVerified, engineLines, environmentChange, fits, type Fits, kitMachine, lastVerifyNext, loadWords, homeModelStatus, modelAdvice, modelWarning, newerFailure, otherHomeModel, uncertainFolder, requireRevision, requireVerifyReader, restoredModelRef, verifiedModelRef, type ModelNotice, verifyCommand, verifyKit, type KitDeps, type Verified } from "./run.ts";
import { verifyWork } from "./uk.ts";
import { detachedPostUnknown, outstandingWait, readRun, reportUnavailable, uncertainPost, unconfirmedReport } from "./verification-post.ts";
import { requireModelFiles, requirePrivateFolder } from "./weights.ts";

/**
 * `rightnow update`: one command takes the newest kit of the run being served. It downloads it beside the kit in use,
 * checks it against its signed list and this machine, warms it, runs its verify on this machine, and only then switches
 * the kit home (kit/home.ts) to it, keeping the kit before it for `--back`. Anything short of a verified kit switches
 * nothing. The engine itself is never stopped or started here: the switch takes effect at its next start, which the
 * person's own process manager does.
 */

const KIT_STATES = ["locked", "payment_pending", "ready", "none"] as const;
const REASONS = ["first", "model_revision", "engine_version", "gpu", "kernels"] as const;
type Reason = (typeof REASONS)[number] | "unknown";

export const REASON_WORDS: Record<Reason, string> = {
  first: "the run's first kit",
  model_revision: "made for a new revision of the model",
  engine_version: "made for a new engine version",
  gpu: "made for another GPU type",
  kernels: "new kernels, same model and engine, its gain here measured by its verify",
  unknown: "reason unknown",
};

export interface NewestKit {
  kit_id: string;
  state: (typeof KIT_STATES)[number] | "unknown";
  reason: Reason;
  created_utc: string | null;
  /** The new kit's measured gain at its headline load, as a ratio (1.12 = 12% faster), when the server gives it. */
  gain: number | null;
}

/**
 * The model folder for `kit` (--model, else RIGHTNOW_MODEL_DIR, else MODEL, else the local snapshot of the revision it pins), as the kit's own
 * commands resolve it: a private kit names no model or revision, and its hint asks for the files its order selected.
 */
const folderOf = (given: string | undefined, env: Parameters<typeof modelFolder>[1], kit: LocalKit): string =>
  modelFolder(given, env, kit.uk.model, !!kit.uk.private_model);

/** The run's newest kit as the server lists it (contracts/cli-api.md, GET /optimizations/{id} `kit`), or null. */
export function newestKit(v: unknown): NewestKit | null {
  if (!v || typeof v !== "object") return null;
  const k = v as Record<string, unknown>;
  if (typeof k.kit_id !== "string" || !ID.test(k.kit_id)) return null;
  const state = KIT_STATES.includes(k.state as never) ? (k.state as NewestKit["state"]) : "unknown";
  const reason = REASONS.includes(k.reason as never) ? (k.reason as Reason) : "unknown";
  const gain = typeof k.gain === "number" && Number.isFinite(k.gain) && k.gain > 0 && k.gain < 100 ? k.gain : null;
  return { kit_id: k.kit_id, state, reason, created_utc: typeof k.created_utc === "string" ? clean(k.created_utc, 24) : null, gain };
}

export type UpdateState = "up_to_date" | "available" | "verifying" | "switched" | "switched_back";

export interface Updated extends Partial<ModelNotice> {
  /** Only after --back, which works from the two folders here alone. */
  not_asked?: string;
  /** RightNow took the kit in use back. Then nothing here starts it: serve is empty. */
  kit_note?: string;
  state: UpdateState;
  run_id: string;
  home: string;
  /** With --check, the inspected kit. Pass the home to inspect its selection. */
  current: { kit_id: string; dir: string };
  previous: { kit_id: string; dir: string } | null;
  /** When --check names a different child, distinguish its contents from the two home slots. */
  home_selection?: { current: Updated["current"]; previous: Updated["previous"] };
  newest: NewestKit | null;
  /**
   * A saved update can finish checking the current kit. Read verify on up_to_date too.
   * A background upload can fail (post_failed) or lose its reply (post_unconfirmed).
   * In the latter case posted is false until confirmed. Only offer a read of the run.
   */
  verify: { verdict: Verified["program"]["verdict"]; posted: boolean; server: Verified["verdict"]; post_failed?: true; post_unconfirmed?: true; retry_after_s?: number; sha256?: string; receipt_saved?: false; gain_reached?: GainReached } | null;
  /**
   * verifying only: the new kit being checked in the background. Poll that exact
   * folder locally. Another update asks for the newest kit at the time of the call.
   */
  new_kit?: { kit_id: string; dir: string };
  /** A reviewed download on this machine. Always a separate decision from a read. */
  take?: Next;
  /** A previous update already started a check. Only its local read belongs in next. */
  prior_check?: { kit_id: string; dir: string } & PriorCheck;
  /** A separate, explicit choice to measure the same installed kit again. */
  retry_check?: Next;
  /** Explicit decision after a successful check. Never a progress action. */
  finish?: Next;
  /**
   * verifying only: where the new kit's verify is, as kit verify --last reads it. phase is checking (before its program
   * starts), warming, measuring or finishing (its result is read). seconds is how long it has run, and limit_s its time limit
   * (null when the kit names none). All three are left out when that verify's record does not read.
   */
  phase?: DetachPhase;
  seconds?: number;
  limit_s?: number | null;
  /**
   * switched only: the new kit's warm step. "warmed", "no_warm_step", or "skipped_gpu_busy" (under --no-verify a GPU it
   * would run on was in use, so no engine was started beside the one serving).
   */
  warm?: "warmed" | "no_warm_step" | "skipped_gpu_busy";
  /**
   * The line for the person's process manager: it serves whatever the kit home names once there is a home file, else
   * the kit in use. It carries --model when the model's folder is known.
   */
  serve: string[];
  /** Local compatibility when Serve is withheld. Never describes an unpulled kit. */
  fits?: Fits;
  /**
   * switched only: other users of this machine read the kit before and cannot read the new one, so an engine that runs as
   * another user would not start on it. The exact lines that let them, for the person to run.
   */
  share_lines?: string[];
  /** When the serve line lacks --model, suggest only the preferred CLI setting. MODEL remains a fallback. */
  serve_env?: string[];
  /** available only: whether this read permits trying the download. */
  ready_to_take?: boolean;
  /** A listing can match a named child without being an update for the selected home. */
  update_blocked?: "previous_kit" | "older_kit" | "invalid_date" | "already_selected";
  /** When access is unconfirmed, the original run's page for checking status. */
  run_page?: string;
  /**
   * --check off Linux only: this machine serves no kit, so serve is empty and nothing runs here next. The update runs on
   * the Linux machine with the GPUs.
   */
  runs_here?: false;
}

/** What --check says off Linux, in place of a serve line or an update line this machine cannot run. */
export const UPDATE_ON_LINUX = "rightnow update runs on the Linux machine with the GPUs, in its kit folder.";
export const SKIP_VERIFY_HELP = "Skip only the fresh check. An optimized kit must already have passed its own check on the same unchanged model folder.";
const SERVE_MODEL_ENV = "RIGHTNOW_MODEL_DIR";

// A local restore never needs to ask the service for an update. The previous
// kit's model may be different from the one selected today.
export function rollbackHint(noSend: boolean): string {
  return "Check both kit IDs. Use the original --back command with the exact current kit folder, --expect-previous and the previous kit's verified model folder." +
    (noSend ? " Keep --no-send." : "");
}

export interface UpdateOptions {
  model?: string;
  check: boolean;
  back: boolean;
  /** Only roll back this current kit to the selected previous kit. */
  expectPrevious?: string;
  /** Download only the offered ID, from the exact current kit folder. */
  expectKit?: string;
  /** Local comparison from --check. Never sent with a run or link request. */
  fromSelection?: string;
  /** The reviewed listing and any signed copy already on this machine. */
  fromOffer?: string;
  /** Start a new check after the reviewed failure or interruption, never a poll. */
  retryCheck?: boolean;
  /** Complete only the original background attempt, without launching another. */
  finishUpdate?: string;
  verify: boolean;
  /** Send the verification's numbers and a refused kit's error code. Without it nothing is sent. */
  post: boolean;
  /** The default said aloud (runUpdate): older lines carry it, and it changes nothing. */
  noSend?: boolean;
  /** Warm and verify start even when the GPUs' use could not be read (--allow-unread-gpus). */
  allowUnread?: boolean;
  /** The new kit's verify starts in the background in a shell too, as over MCP (--detach). */
  detach?: boolean;
  /** Include a public kit's warm step in the reviewed local background verification. */
  backgroundWarm?: boolean;
  /** Other users of this machine may read the new kit (--shared, kit/pull.ts PullOptions). */
  shared?: boolean;
}

const q = shellQuote;
/** The serve line, as argv: this CLI's own binary, the folder, and the model's folder when it is known. */
const serveLine = (dir: string, model: string | undefined) => [selfBin(), "kit", "serve", dir, ...(model ? ["--model", model] : [])];
const ref = (k: LocalKit) => ({ kit_id: k.manifest.kit_id, dir: k.dir });
const serveModel = (u: Updated) => u.serve[4] === "--model" ? u.serve[5] : undefined;

/**
 * A folder's home file belongs to one run. The kit of another run in that folder (two runs pulled into one folder, as kit
 * pull does with no --dir) is refused before RightNow is asked or a file is written: switching that file would make the
 * first run's process manager serve this run's kit at its next restart. The way on is this run's kit in its own folder.
 */
export function homeFor(loc: { home: string; homeRun: string | null }, run: string): void {
  if (loc.homeRun === null || loc.homeRun === run) return;
  const mine = resolve(pathArg(`~/rightnow/${run}`));
  const pull = nextStep(["kit", "pull"], { name: "id", value: run }, {
    dir: mine === loc.home ? join(loc.home, run) : mine, refresh: true, "no-send": true,
  });
  throw new CliError("kit_home_invalid", `The kit home file in ${loc.home} belongs to run ${loc.homeRun}, not to run ${run}. Nothing was changed.`, "refused",
    `Give run ${run} a folder of its own: ${nextLine(pull)}. That downloads the run's newest kit there. Check, warm and verify it there as kit pull's next lines say, then serve that folder.`, { next: [pull] });
}

const sameUpdate = (now: Detached | null, r: Detached) => now?.by === "update" && now.pid === r.pid &&
  now.start === r.start && now.started_ms === r.started_ms && now.kit_dir === r.kit_dir &&
  now.post === r.post && now.post_unrecorded === r.post_unrecorded && now.warm_ref === r.warm_ref;

export function offerChanged(check: Next): CliError {
  return new CliError("kit_not_newest", "This update no longer matches the reviewed kits or settings.", "network",
    "Nothing was switched. Check the original selection again before approving an update.\n" + nextLine(check, true),
    { data: { reason: "offer_changed" }, next: [check], retry: false });
}

// A human can request just an ID. A generated command also remembers which
// local selection and model were reviewed, including an absent first home.
function selectionReference(loc: ReturnType<typeof locate>, cur: LocalKit, candidate: string, model: string,
  session: Session, detach: boolean, offer: string, backgroundWarm?: boolean): string | undefined {
  const workspace = session.creds.workspace.id;
  if (!workspace || loc.otherHome || basename(cur.dir) !== "kit-" + cur.manifest.kit_id) return;
  const print = kitPrint(cur, model);
  if (!print) return;
  return createHash("sha256").update(JSON.stringify([
    "selection.v2", session.base, workspace, cur.manifest.run_id, cur.dir, cur.manifest_sha256,
    loc.file, candidate, model, print, detach, offer, ...(backgroundWarm ? ["background-warm"] : []),
  ])).digest("hex");
}

// The run listing does not attest unseen bytes. Its displayed fields and
// any copy whose signed list we did inspect must still be the ones approved.
function offerReference(kit: NewestKit, installed?: string, retry?: string): string {
  return createHash("sha256").update(JSON.stringify([
    "listing.v1", kit.kit_id, kit.state, kit.reason, kit.gain, kit.created_utc, installed ?? null, ...(retry ? [retry] : []),
  ])).digest("hex");
}

type PriorState = "starting" | "running" | "ended" | "failed" | "interrupted" | "unconfirmed";
type PriorCode = "kit_step_failed" | "kit_step_timeout" | "kit_step_stopped" | "call_cancelled";
type PriorCheck = { state: PriorState; phase?: "warming"; code?: PriorCode; signal?: NodeJS.Signals };

// An interrupted check, a saved failure and a successful worker all leave a
// record. Only the first two can offer a new measurement. Never consume the
// old result, infer a pass, or replace an unresolved report while inspecting.
function earlierCheck(kit: LocalKit, folder: string, backgroundWarm?: boolean): PriorCheck & { retry?: string } {
  const r = selectedWorker(kit);
  const unknown = { state: "unconfirmed" } as const;
  if (r && r.kit_dir !== kit.dir) return unknown;
  if ((r && detachedAlive(r)) || verifyRunning(kit)) {
    return r?.warm_ref && detachedPhase(kit) === "warming" ? { state: "running", phase: "warming" } : { state: "running" };
  }
  if (r?.by !== "update") return unknown;
  if (!Number.isSafeInteger(r.started_ms) || r.started_ms <= 0 || (process.platform === "linux" && !r.start)) return unknown;
  const end = detachedEnd(kit);
  // The worker records the model for measurement only after warming. A warm
  // failure must never borrow the previous measurement or its reporting choice.
  if (r.warm_ref?.startsWith("update.") && detachedPhase(kit) === "warming") {
    if (r.post || r.post_unrecorded || end?.posted || end?.delivery_unknown || readVerifyDispatch(kit) || readVerifyReply(kit) ||
        end?.ok || !sameUpdate(readDetached(kit), r) || verifyRunning(kit)) return unknown;
    const code = end?.code ?? "kit_step_stopped";
    if (code !== "kit_step_failed" && code !== "kit_step_stopped" && code !== "kit_step_timeout" && code !== "call_cancelled") return unknown;
    const prior: PriorCheck = { state: code === "kit_step_failed" ? "failed" : "interrupted", phase: "warming", code,
      ...(end?.signal && { signal: end.signal }) };
    if (!backgroundWarm || kit.uk.private_model || !kit.uk.warm || updateWarmRef(kit, folder) !== r.warm_ref) return prior;
    const retry = createHash("sha256").update(JSON.stringify(["warm.v1", verifyWork(kit), r, code, end?.signal])).digest("hex");
    return { ...prior, retry };
  }
  const kept = readVerifyModel(kit);
  if (!kept || kept.started_ms < r.started_ms ||
      kept.kit_origin !== verifyOrigin(kit) || kept.folder !== folder || !kept.print ||
      kitPrint(kit, folder) !== kept.print) return unknown;
  if (r.post || r.post_unrecorded || end?.posted || end?.delivery_unknown || readVerifyDispatch(kit) || readVerifyReply(kit)) {
    return { state: "ended" };
  }
  let state: PriorState, code: PriorCode | undefined, result: string | null = null;
  if (hasVerifyOut(kit)) {
    if (failedProgram(end) || verifyUnfinished(kit) || (verifyOutTime(kit) ?? 0) < kept.started_ms) return unknown;
    const saved = readVerifySnapshot(kit);
    if (!saved.matches || !saved.unchanged()) return unknown;
    if (saved.measured.verdict === "verified") return { state: "ended" };
    state = "failed";
    result = saved.resultSha;
  } else {
    // A verifier can exit with its own error before writing any measurements.
    // A stopped process can leave only the attempt marker. An unexplained
    // success without a result or an unrelated error permits neither retry.
    if (end) {
      if (end.ok || (end.code !== "kit_step_failed" && end.code !== "kit_step_timeout" &&
          end.code !== "kit_step_stopped" && end.code !== "call_cancelled")) return unknown;
      code = end.code;
    } else if (!verifyUnfinished(kit)) return unknown;
    state = code === "kit_step_failed" ? "failed" : "interrupted";
  }
  if (!sameUpdate(readDetached(kit), r) || verifyRunning(kit)) return unknown;
  const signal = code === "kit_step_failed" ? end?.signal : undefined;
  const retry = createHash("sha256").update(JSON.stringify([
    "retry.v1", kit.manifest_sha256, verifyWork(kit), r, kept, state, result, code ?? null, ...(signal ? [signal] : []),
  ])).digest("hex");
  return { state, retry, ...(code && { code }), ...(signal && { signal }) };
}

function finishTarget(dir: string, o: UpdateOptions): string | undefined {
  if (o.finishUpdate === undefined) return;
  const [id, digest, extra] = typeof o.finishUpdate === "string" ? o.finishUpdate.split(".") : [];
  if (!id || !ID.test(id) || !digest || !/^[a-f0-9]{64}$/.test(digest) || extra !== undefined ||
      !isAbsolute(dir) || resolve(dir) !== dir || !o.model || !isAbsolute(o.model) || resolve(o.model) !== o.model ||
      o.back || o.check || o.post || !o.verify || o.shared || o.allowUnread || o.expectPrevious !== undefined) {
    throw usage("Use the exact --finish-update command from the original update.",
      "Keep the original folders and --detach choice. A finish cannot start another verification or send a report.");
  }
  return id;
}

function changedUpdate(read?: Next): CliError {
  return new CliError("verify_not_run", "This command cannot confirm the original update.", "not_found",
    "Nothing was switched. Check the original kit and model folders. A different update needs a new approval." +
      (read ? " Review the saved check with " + nextLine(read) : ""),
    { data: { reason: "update_changed" }, retry: false, ...(read && { next: [read] }) });
}

// This local comparison is never sent to the service. Authorization and the
// signed list are checked again on a finish, after the local attempt matches.
function finishReference(dir: string, loc: ReturnType<typeof locate>, cur: LocalKit, candidate: LocalKit,
  model: string, worker: Detached | null, session: Session, o: UpdateOptions): string | undefined {
  const workspace = session.creds.workspace.id;
  if (!workspace || worker?.by !== "update" || worker.kit_dir !== candidate.dir || worker.post_unrecorded ||
      !Number.isSafeInteger(worker.started_ms) || worker.started_ms <= 0 ||
      candidate.manifest.run_id !== cur.manifest.run_id || candidate.manifest.kit_id === cur.manifest.kit_id ||
      candidate.dir !== join(dirname(cur.dir), "kit-" + candidate.manifest.kit_id)) return;
  const print = kitPrint(candidate, model);
  if (!print) return;
  const digest = createHash("sha256").update(JSON.stringify([
    "update.v1", session.base, workspace, cur.manifest.run_id, dir, cur.dir, cur.manifest_sha256,
    loc.home, loc.file ?? loc.otherHome ?? null, candidate.manifest.kit_id, candidate.dir, candidate.manifest_sha256,
    model, print, !worker.post, o.detach === true, verifyWork(candidate),
    worker.pid, worker.start, worker.started_ms, worker.post, worker.by, ...(worker.warm_ref ? [worker.warm_ref] : []),
  ])).digest("hex");
  return candidate.manifest.kit_id + "." + digest;
}

// Hold the launch claim only for the final comparison and local selection. A failed
// switch leaves a completed result available to the next poll.
async function unmark(kit: LocalKit, r: Detached, completed = false, select?: () => Promise<void>): Promise<void> {
  let selected = false;
  try {
    await claimDetach(kit.manifest.kit_id, () => new CliError("kit_busy", "A verify of this kit is starting.", "refused"), async () => {
      const now = readDetached(kit);
      if (!now || !sameUpdate(now, r)) {
        if (select) throw new CliError("verify_not_run", "The verification changed during this update. Nothing was switched.", "not_found");
        return;
      }
      if (select) await select();
      selected = true;
      writeDetached(verifyWork(kit), { ...now, by: undefined, consumed_by: completed ? "update" : undefined });
    });
  } catch (e) {
    // A failed marker write cannot undo a completed selection.
    if (select && !selected) throw e;
  }
}

// A completed download or a previous worker's reporting choice cannot be undone.
function checkUpdateActive(io: Io): void {
  if (io.signal?.aborted) throw new CliError("call_cancelled", "The update was cancelled before switching kits.", "stopped",
    "Check the original kit and model folders. A running verification keeps its original reporting choice. Review the saved result before deciding whether to continue.");
}

type Unconfirmed = { retry_after_s?: number };
type SelectionCheck = {
  current?: () => boolean;
  // Retain a known delivery outcome across the final machine and home checks.
  // It belongs to this call alone, never to a later update or another folder.
  delivery?: { posted: true; receipt_saved?: false } | { run: string; uncertain: ReturnType<typeof uncertainPost> };
};

function keepDelivery(selection: SelectionCheck, run: string, v: Verified) {
  if (v.posted) selection.delivery = { posted: true, ...(v.receipt_saved === false && { receipt_saved: false }) };
  else if (v.post_unconfirmed) {
    const prior = selection.delivery;
    const wait = prior && "uncertain" in prior ? prior.uncertain.retry_after_s : undefined;
    selection.delivery = { run, uncertain: uncertainPost(v.retry_after_s ?? wait) };
  }
}

/**
 * Over MCP: the verify this update started of the new kit (its record says by update). "running" while it, or a verify
 * of the kit started any other way, runs: no second one starts beside it. Once it ended, how it ended is read once: its
 * result only when it wrote that result after it started (never one kept from an earlier verify), else the error that
 * ended it, the update's next call starting a new verify. null: none of its own to read (none started, one read already,
 * or one run another way), so the call warms the kit and starts one. Keep an unresolved upload marked until
 * the home switches or an explicit new foreground check replaces it. Repeated polls cannot repeat the send.
 */
async function readVerify(kit: LocalKit, o: UpdateOptions, io: Io, d: KitDeps, again: (post: boolean) => Next, selected: ReturnType<typeof ref>, sameHome: () => boolean, selection: SelectionCheck): Promise<"running" | { v: Verified; record: Detached; postFailed: boolean; unconfirmed?: Unconfirmed; model: string } | null> {
  const inUse = selected.kit_id;
  const id = kit.manifest.kit_id;
  const r = selectedWorker(kit);
  checkUpdateActive(io);
  if (r?.by === "update" && r.kit_dir !== kit.dir) {
    throw new CliError("verify_not_run", "The verification record does not confirm this kit folder.", "not_found",
      "Nothing was switched or sent by this update. Check the original kit folder.");
  }
  if (r && detachedAlive(r)) {
    if (r.kit_dir !== kit.dir) throw new CliError("kit_busy", "The running verification does not confirm this kit folder.", "refused",
      "Check status on the original kit and model folders. Nothing was switched.");
    return "running";
  }
  if (r?.by !== "update") return null;
  const end = detachedEnd(kit);
  if (r.warm_ref && detachedPhase(kit) === "warming") {
    const folder = o.model && folderOf(o.model, d.env ?? process.env, kit);
    const review = folder && sameHome() && earlierCheck(kit, folder, true).retry
      ? nextStep(["update"], { name: "dir", value: selected.dir },
        { check: true, model: folder, "background-warm": true, "no-send": true }) : undefined;
    const code = end?.code === "kit_step_failed" || end?.code === "kit_step_timeout" ? end.code : "kit_step_stopped";
    throw new CliError(code, "Warm-up ended before verification. Nothing was switched.", ERRORS[code].exit,
      `Review the warm-up log at ${join(kit.dir, ".rightnow-warm.log")}\n` +
        (review ? "Review a new attempt before approving it\n  " + nextLine(review) : "Confirm the original kit and model folders before retrying."),
      { data: { phase: "warming" }, ...(review && { next: [review] }), retry: false });
  }
  const kept = verifyOutTime(kit);
  const current = kept !== null && r.started_ms > 0 && kept >= r.started_ms && !failedProgram(end) && !verifyUnfinished(kit);
  // No end and no completed local result is an interrupted measurement. A lost
  // upload reply, on the other hand, remains uncertain even if its file is gone.
  const dispatch = readVerifyDispatch(kit);
  const lost = !!dispatch || ((current || !!end) && detachedPostUnknown(end, r.post));
  const wait = dispatch ? outstandingWait(dispatch) : end?.retry_after_s;
  if (lost) selection.delivery = { run: kit.manifest.run_id, uncertain: uncertainPost(wait) };
  const unavailable = () => reportUnavailable(kit.manifest.run_id, wait);
  // A result left beside a verify that never said it finished (its CLI was killed hard) counts for nothing: read as a
  // verify that was stopped, once, so the same update starts a new one.
  if (current) {
    // This read can send numbers and switch the home. Bind it to the intended folder even when it
    // came from MODEL or the local cache. An unqualified --last is only a history read.
    const model = folderOf(o.model, d.env ?? process.env, kit);
    let v: Awaited<ReturnType<typeof verifyCommand>>;
    try {
      // If the child was already asked to post, another --post can just be
      // the same poll. A confirmed failure has its own reviewed resend command.
      const currentAttempt = () => sameUpdate(readDetached(kit), r) && sameHome();
      v = await verifyCommand(kit.dir, { model, post: o.post && !r.post && !lost, last: true, currentAttempt, selection }, io, d, kit);
    } catch (e) {
      // A result this CLI cannot read is read once too. Anything else (a step of the kit running, this call's own send)
      // leaves it to be read again.
      if (e instanceof CliError && (e.code === "verify_output_invalid" || e.code === "verify_output_missing")) {
        if (lost) throw unavailable();
        await unmark(kit, r);
      }
      throw e;
    }
    keepDelivery(selection, kit.manifest.run_id, v);
    // A delivered report for a check that changed must keep its own refusal.
    if (v.report_changed && io.signal?.aborted) return { v, model, record: r, postFailed: false };
    checkUpdateActive(io);
    if (!v.posted && (v.post_unconfirmed || lost)) {
      const remaining = v.retry_after_s ?? wait;
      return { v, model, record: r, postFailed: false, unconfirmed: remaining ? { retry_after_s: remaining } : {} };
    }
    if (v.report_changed || !countsVerified(v).ok) await unmark(kit, r, true);
    return { v, model, record: r, postFailed: r.post && !v.posted && !v.verification_issue && v.shareable };
  }
  if (lost) throw unavailable();
  await unmark(kit, r);
  // It ended before it wrote a result: by its own code, else as stopped (it gave no answer).
  const code = end && !end.ok && end.code && isErrorCode(end.code) ? end.code : "kit_step_stopped";
  const e = ERRORS[code];
  if (!sameHome()) {
    throw new CliError(code, `The background verification ended. ${e.meaning}`, e.exit,
      "The kit selection changed during this update. Check the kit home before retrying.");
  }
  // This is a new verify. An earlier attempt's post choice is not consent for the next one.
  const restart = again(o.post);
  const argv = restart.argv.at(-1) === "--json" ? restart.argv.slice(0, -1) : restart.argv;
  const anyway = code === "gpu_unread" ? ` If no engine serves on these GPUs, start it anyway: ${nextLine({ ...restart, argv: [...argv, ALLOW_UNREAD_FLAG] })}` : "";
  const unchanged = id === inUse ? `The home still selects kit ${id}. This check did not inspect running services.` : `Nothing was switched: kit ${inUse} stays in use.`;
  const reason = end?.signal ? `The background verification program ended on signal ${end.signal}.`
    : `${id === inUse ? "The current kit's" : "The new kit's"} verify that ran in the background ended: ${e.meaning}`;
  throw new CliError(code, reason, e.exit,
    `${unchanged} Its output: ${join(verifyWork(kit), DETACH_OUT)}. Its program's log: ${join(kit.dir, ".rightnow-verify.log")}. The same update starts a new verify: ${nextLine(restart)}.${anyway}`,
    { next: [restart], ...(end?.signal && { data: { signal: end.signal } }) });
}

/** A runnable retry must stay inside the operation the caller selected. */
function allowedNext(o: UpdateOptions, n: Next): boolean {
  if (o.finishUpdate !== undefined || o.expectKit !== undefined || o.check) return n.tool === "rightnow_run" ||
    (n.tool === "rightnow_kit_verify" && n.arguments.last === true && !n.arguments.post) ||
    (n.tool === "rightnow_update" && n.arguments.check === true);
  if (o.back) return false;
  return o.post || n.arguments.post !== true;
}

/** `rightnow update`: each kit it reads is hashed once for every step it takes (kitOpensOnce). */
export async function updateKit(dir: string, o: UpdateOptions, io: Io, d: KitDeps = {}): Promise<Updated> {
  return (await runUpdate(dir, o, io, d)).data;
}

// Keep the selection from the same read, including when a check cannot offer Serve.
function runUpdate(dir: string, given: UpdateOptions, io: Io, d: KitDeps) {
  const selection: SelectionCheck = {};
  // Nothing is sent without --post, a refused download's error code included.
  const o = { ...given, noSend: !given.post };
  return kitOpensOnce(async () => {
    if (given.noSend && given.post) throw usage("--no-send and --post do not go together.");
    if (o.backgroundWarm && (o.back || !o.verify || o.finishUpdate || (!o.check && (!o.fromSelection || !o.detach)))) {
      throw usage("Use --background-warm with update --check, then review the proposed local update before starting it.");
    }
    if (o.retryCheck && (!o.fromSelection || !o.fromOffer || !o.detach)) {
      throw usage("Use the exact retry from --check after reviewing the previous verification.");
    }
    if (o.expectPrevious !== undefined && (!o.back || typeof o.expectPrevious !== "string" || !ID.test(o.expectPrevious))) {
      throw usage("--expect-previous needs --back and the previous kit ID.");
    }
    checkExpectedKit(o.expectKit);
    if (o.expectKit !== undefined && (o.back || o.check || o.finishUpdate !== undefined)) {
      throw usage("Use --expect-kit with the reviewed kit ID and the exact current kit folder.");
    }
    if ((o.fromSelection !== undefined || o.fromOffer !== undefined) &&
        (typeof o.fromSelection !== "string" || !/^[a-f0-9]{64}$/.test(o.fromSelection) ||
        typeof o.fromOffer !== "string" || !/^[a-f0-9]{64}$/.test(o.fromOffer) ||
        !o.expectKit || !o.model || !isAbsolute(o.model) || !isAbsolute(dir) || !o.verify || o.post || o.shared || o.allowUnread)) {
      throw usage("Use the exact update command from --check.", "Check the original kit and model folders again before approving a different update.");
    }
    const target = finishTarget(dir, o);
    const loc = locate(dir);
    if (o.expectPrevious !== undefined) {
      if (resolve(pathArg(dir)) !== loc.current) {
        throw usage("With --expect-previous, name the exact current kit folder.",
          rollbackHint(o.noSend === true));
      }
      // The existing write lock checks this entire selection again before the swap.
      if (loc.file?.previous !== "kit-" + o.expectPrevious) {
        throw new CliError("no_previous_kit", "The selected kits no longer match this rollback.", "refused",
          "Nothing was switched. Check the current and previous kits before choosing what to restore.");
      }
    }
    // Keep the launch choice and local explanation for the terminal only.
    const { reportChoice, environmentNotice, ...data } = await updateOnce(dir, o, io, d, loc, selection, target);
    const home = o.check ? loc.file ?? loc.otherHome : undefined;
    return { data, reportChoice, environmentNotice, selected: home?.current.slice(4), prior: home?.previous?.slice(4) };
  }).catch((e: unknown) => {
    if (!(e instanceof CliError)) throw e;
    // Only a foreground step supplies its log here. Keep an earlier worker's
    // failure or an uncertain send.
    const stoppedHere = e.code === "kit_step_stopped" && typeof e.data?.log === "string";
    if (io.entry === "shell" && io.signal?.aborted && !e.data?.post_unconfirmed &&
        (e.code === "call_cancelled" || e.code === "kit_pull_stopped" || stoppedHere)) {
      const message = o.check ? "Stopped checking for a kit update."
        : o.back ? "Stopped the rollback before switching kits."
        : "Stopped the update before switching kits.";
      const choice = o.noSend ? " Keep --no-send." : "";
      const delivery = selection.delivery;
      if (delivery && "uncertain" in delivery) {
        const read = readRun(delivery.run);
        throw new CliError("call_cancelled", message, "stopped",
          "Confirm the original workspace. " + unconfirmedReport(read, delivery.uncertain.retry_after_s) + choice,
          { data: delivery.uncertain, next: [read], retry: false });
      }
      const hint = delivery ? (delivery.receipt_saved === false ? RECEIPT_LOST : "RightNow received the report. Do not send it again.") +
        " Check the kit home before continuing."
        : o.check ? "This check did not change the kit selection." : o.back
        ? "Check both kit IDs and the verified model folder before deciding whether to restore a kit."
        : (o.detach || io.waitCapS !== undefined ? "A background verification may still be running." : "This update sent no verification report.") +
          " Check the kit home and the original model folder. Review any report before sending it.";
      throw new CliError("call_cancelled", message, "stopped", hint + choice, { data: delivery, retry: false });
    }
    // A repair offered by openKit or a mismatched home can itself be another download.
    // Keep the typed repair and its command line together, including a quoted folder.
    let hint = e.hint;
    const next = e.next?.map((n) => {
      if (!o.noSend || n.tool !== "rightnow_kit_pull" || n.arguments["no-send"] === true) return n;
      const retry = { ...n, argv: [...n.argv.slice(0, -1), "--no-send", "--json"], arguments: { ...n.arguments, "no-send": true } };
      hint = e.code === "kit_home_invalid"
        ? `Give this run its own folder. After approval, download it with ${nextLine(retry)}. Check, warm and verify it before serving.`
        : `After approval, pull the kit again with ${nextLine(retry)}. A changed kit folder is moved aside.`;
      return retry;
    }).filter(n => allowedNext(o, n));
    // An ordinary retry can fetch another kit or start a new measurement.
    // Preserve read-only actions, stop rather than forwarding a different operation.
    if ((o.finishUpdate !== undefined || o.expectKit !== undefined) && (next?.length !== e.next?.length ||
        (!next?.length && ["kit_home_invalid", "kit_changed", "kit_not_found", "kit_does_not_fit",
          "no_gpu", "gpu_unread", "kit_step_stopped", "kit_manifest_invalid"].includes(e.code)))) {
      hint = "Nothing was switched. Check the original kit and model folders. A new update requires approval.";
    }
    // homeFor's own line already keeps the report here, also where this call may not offer it as a next step.
    const homeRepair = e.code === "kit_home_invalid" && e.next?.some(n => n.tool === "rightnow_kit_pull");
    if (o.noSend && hint === e.hint && !homeRepair) {
      // A generic repair can lack a trusted run ID. Never invent one or copy a run from a path. A pull line that already
      // keeps the report here stays as it is.
      if (hint && /rightnow kit pull (?![^`\n]*--no-send)/.test(hint)) {
        hint = "Confirm the run ID and folder before downloading again. Use --refresh to get the current kit. Keep --no-send on the kit pull and on every update.";
      } else if (hint && e.data?.kit_lock !== "sale_not_open" && ["kit_home_invalid", "kit_not_ready", "kit_not_bought"].includes(e.code)) {
        hint += " Keep --no-send on every retry.";
      }
    }
    // Only --check is safe to repeat. A new update can select a different kit or reverse a swap.
    const retry = o.check ? e.retry : false;
    if (retry === e.retry && hint === e.hint && next?.length === e.next?.length && !next?.some((n, i) => n !== e.next?.[i])) throw e;
    const local = new CliError(e.code, e.message, e.exit, hint, { data: e.data, human: e.human, next: next?.length ? next : undefined, retry });
    throw "person" in e ? Object.assign(local, { person: e.person }) : local;
  });
}

function unconfirmedSelection(kit: LocalKit, folder?: string): CliError {
  return new CliError("update_not_verified", "The saved check did not verify this selection.", "failed",
    "Nothing was switched. " + modelWarning(modelAdvice(kit, folder ?? null, "unconfirmed")));
}

/** Read the saved result on this machine without measuring or sending anything. */
async function savedSelection(kit: LocalKit, folder: string, matching: boolean, io: Io, d: KitDeps): Promise<Verified> {
  const last = await verifyCommand(kit.dir, { model: matching ? folder : undefined, last: true, post: false }, io, d, kit);
  if (!countsVerified(last).ok || last.fits.engine === "false") throw unconfirmedSelection(kit, folder);
  return last;
}

/** Only a matching completed verification can change the selection. This reads the existing
 * result locally, never starts a measurement or sends a report. A different folder must
 * be selected explicitly, never via a changed service environment. */
async function reselect(kit: LocalKit, folder: string, prior: ModelRef, o: UpdateOptions, io: Io, d: KitDeps): Promise<ModelRef> {
  requireRevision(kit, folder);
  const status = homeModelStatus(kit, folder, prior);
  if (status === "same" && !o.back) return prior;
  const kept = readVerifyModel(kit);
  if (!kept && (partialVerifyCache(kit) || hasVerifyOut(kit))) throw unconfirmedSelection(kit, folder);
  const here = kept?.folder === folder;
  const matching = here && kept.print !== null && kept.print === kitPrint(kit, folder);
  // Never rebind an earlier pass using a later marker, even at the same path.
  const fresh = matching && kept.started_ms > 0 && (verifyOutTime(kit) ?? 0) >= kept.started_ms;
  if (status === "different" && (!o.model || !fresh)) throw otherHomeModel(kit, folder);
  if (here) {
    // A newer failure still counts after a restore. When the print moved, read only the
    // verdict here. It cannot prove the current files match. The signed list must do so.
    const last = await savedSelection(kit, folder, matching, io, d);
    if (fresh || (matching && status === "same")) return verifiedModelRef(kit, folder, last);
  }
  if (status === "same" && homeModelStatus(kit, folder, prior) === "same") return prior;
  // A complete signed restore at the original path can be confirmed without a private
  // cache or a new measurement. Save the new metadata so future restarts are cheap.
  const restored = await restoredModelRef(kit, folder, prior, io);
  if (!restored) throw otherHomeModel(kit, folder);
  return restored;
}

/** A model reference can outlive its local report. Neither describes today's machine. */
function selectionProblem(kit: LocalKit, here: Report): Fits | null {
  if (!kit.uk.optimized) return null;
  const f = fits(kit.manifest.order, here, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  return f.gpu === "true" && f.engine === "true" ? null : f;
}

function unreadable(f: Fits): string | null {
  if (f.gpu === "unknown" && f.engine !== "false") return "RightNow could not identify this machine's GPU.";
  if (f.gpu === "true" && f.engine === "unknown") return "RightNow could not read the installed engine version.";
  return null;
}

function cannotSwitch(kit: LocalKit, f: Fits, model?: string): CliError {
  const unknown = unreadable(f);
  const what = f.gpu === "false" ? "GPU" : "engine build";
  const message = unknown ?? `This machine's ${what} does not match the selected kit.`;
  const check = unknown ? "Run rightnow doctor on the machine that will serve the kit."
    : `Compare the kit with this machine using ${commandLine([selfBin(), "kit", "check", kit.dir, ...(model ? ["--model", model] : [])])}`;
  // Keep --json before the action and in the human hint. Without it, rollback can start a server.
  const preview = commandLine([selfBin(), "--json", "kit", "rollback", kit.dir, ...(model ? ["--model", model] : [])]);
  const hint = `Nothing was switched. ${check}\nPreview stock without starting it\n${preview}\nStop the existing server before reusing its port.`;
  return Object.assign(new CliError(unknown && f.gpu === "unknown" ? "no_gpu" : "kit_does_not_fit", message, "machine", hint,
    { data: { fits: f, made_for: kit.uk.fit } }), { person: hint });
}

type UpdateView = Updated & { reportChoice?: boolean; environmentNotice?: string };

async function updateOnce(dir: string, o: UpdateOptions, io: Io, d: KitDeps, loc: ReturnType<typeof locate>, selection: SelectionCheck, target?: string): Promise<UpdateView> {
  const local = o.noSend ? " --no-send" : "";
  const keys = d.keys ?? KIT_KEYS;
  let env = d.env ?? process.env;
  checkUpdateActive(io);
  const cur = await openKit(loc.current, keys);
  const root = dirname(cur.dir);
  // A different terminal may have selected another kit or model during a long verification.
  const sameHome = () => {
    try {
      // Recheck the original entry, including a link to the home or to a child.
      // Matching slot names alone can describe a different copy of this run.
      const current = locate(dir);
      return realpathSync(current.home) === root && realpathSync(current.current) === cur.dir &&
        (o.expectKit === undefined || JSON.stringify(readHome(root)) === JSON.stringify(loc.file ?? loc.otherHome ?? null)) &&
        JSON.stringify(current.file ?? current.otherHome) === JSON.stringify(loc.file ?? loc.otherHome);
    } catch (e) {
      // An unreadable selection cannot authorize a write or supply a retry.
      // Keep the original failure when the lookup is only for recovery advice.
      if (e instanceof CliError || (e as NodeJS.ErrnoException)?.code) return false;
      throw e;
    }
  };
  const requireOriginalHome = () => {
    checkUpdateActive(io);
    if (!sameHome()) {
      throw new CliError("kit_home_invalid", "The kit selection changed during this update.", "refused",
        "This update switched nothing. Check the kit in use before deciding whether to update again.");
    }
  };
  // A switch makes another kit the one this home serves at its next start: only a kit whose own verify passed on this
  // model folder, the folder unchanged since (kit/run.ts ownVerify), forward or back, with or without --no-verify. A
  // verify of another kit, the kit in use too, never stands in for it. The folder is the one this update names (or
  // resolved for its warm or verify), else the one the kit this home serves now can serve on: the folder its own verify
  // measured, the only one it starts on. A folder the new kit's verify measured alone never decides, so a switch never
  // leaves a restart on the served folder refused. With neither, nothing is switched until a folder is named.
  const requireSwitchable = (kit: LocalKit, home: { current: string }) => {
    // The kit this home serves now, by its slot (kit-<kit id>): its verify is kept under that ID.
    const serving = home.current === basename(cur.dir) ? cur : home.current.slice(4);
    const folder = model !== undefined ? folderOf(model, env, kit) : readVerifyModel(serving)?.folder ?? null;
    const why = ownVerify(kit, folder);
    if (why !== "bound") throw unverifiedSwitch(kit, folder, why, o.back);
  };
  const selectHome = (next: Parameters<typeof writeHome>[1], check?: SelectionCheck, beforeSwitch?: () => void) => withHomeLock(root, async () => {
    requireOriginalHome();
    if (check && !check.current?.()) {
      throw new CliError("verify_not_run", "The saved verification changed during this update.", "not_found",
        "Nothing was switched. Review the current check in the original kit and model folders.");
    }
    // Polling an older child can finish a check of the already selected kit. It is
    // not a switch. Keep the original switch time and leave both slots untouched.
    const prior = loc.file ?? loc.otherHome;
    // Read again here, inside the home lock, right before the write. The first home of a kit folder, and a refresh of
    // the kit already selected, switch no kit. A write that makes a kit other than the one in use current IS a switch,
    // even when no earlier home was read (a home this user may not trust or read, entered through the kit in use).
    if (prior ? prior.current !== next.current : next.current !== basename(cur.dir)) {
      requireSwitchable(next.current === basename(cur.dir) ? cur : await openKit(homeKit(root, next.current, next.run_id), keys),
        prior ?? { current: basename(cur.dir) });
    }
    const sameRef = (a?: ModelRef, b?: ModelRef) =>
      a?.selection === b?.selection && a?.layout === b?.layout && a?.print === b?.print;
    if (prior && prior.run_id === next.run_id && prior.current === next.current && prior.previous === next.previous &&
        sameRef(prior.current_model_ref, next.current_model_ref) && sameRef(prior.previous_model_ref, next.previous_model_ref)) return;
    // The GPU read or the wait for this lock can outlast the earlier folder check.
    beforeSwitch?.();
    checkUpdateActive(io);
    writeHome(root, next);
  });
  const input = modelInput(o.model, env);
  let model = input ? folderOf(o.model, env, cur) : undefined;
  // A separately pulled kit may have a local check but no selection recorded in the home.
  // Naming another directory does not turn the first check into evidence for that directory.
  const unbound = async (kit: LocalKit): Promise<{ notice?: ModelNotice; selected?: ModelRef }> => {
    const kept = readVerifyModel(kit);
    const failed = kept ? newerFailure(kit) : partialVerifyCache(kit) || hasVerifyOut(kit);
    if (!kept && !failed && !kit.uk.model?.revision) return {};
    const folder = input ? folderOf(o.model, env, kit) : kept?.folder;
    requireRevision(kit, folder);
    if (failed) {
      if (o.check) return { notice: modelAdvice(kit, folder ?? null, "unconfirmed") };
      throw unconfirmedSelection(kit, folder);
    }
    if (!kept || !folder) return {};
    if (kept.folder !== folder || kept.print === null || kept.print !== kitPrint(kit, folder)) {
      if (o.check) return { notice: modelAdvice(kit, folder, "different") };
      throw otherHomeModel(kit, folder);
    }
    // When inspection used a saved folder, keep it on the preview. Otherwise a
    // different MODEL in the shell that copies the line could change the selection.
    if (o.check) {
      model = folder;
      return {};
    }
    if (!o.verify) return {};
    // Confirm on this machine before writing a first selection, including on --back.
    model = folder;
    const last = await savedSelection(kit, folder, true, io, d);
    return { selected: verifiedModelRef(kit, folder, last) };
  };
  // A private kit starts only on a folder its own kept verify binds (privateBinding), so a serve line kit serve would
  // refuse is never offered for one: the verify that binds the folder is. The home's reference never stands in for that
  // verify, also when it names the folder.
  const unboundPrivate = (kit: LocalKit) => !!kit.uk.private_model && (!model || privateBinding(kit, model) !== "bound");
  // A serve line names the kit home only once a home file is there to read; until then, the kit in use.
  const serve = (named: string, inspected?: LocalKit) =>
    inspected && (uncertainFolder(inspected, model) || unboundPrivate(inspected))
      ? { serve: [], ...modelAdvice(inspected, model ?? null, "unconfirmed") }
      : { serve: serveLine(named, model), ...(model ? {} : { serve_env: [SERVE_MODEL_ENV] }) };
  // Start a fresh update only with the choices made on this call. An earlier background
  // verify may have been started with --post and can finish independently.
  const again = (post: boolean) => nextStep(["update"], { name: "dir", value: resolve(pathArg(dir)) }, {
    model, "expect-kit": o.expectKit, "from-selection": o.fromSelection, "from-offer": o.fromOffer,
    "background-warm": o.backgroundWarm || undefined,
    "retry-check": o.retryCheck || undefined,
    "no-verify": o.verify ? undefined : true, post: post && !o.noSend ? true : undefined,
    detach: o.detach || undefined, shared: o.shared || undefined, "no-send": o.noSend || undefined,
  });
  const retry = nextLine(again(o.post));
  const run = cur.manifest.run_id;
  homeFor(loc, run);
  // Off Linux only --check runs. A kit is switched, warmed, verified and served on the Linux machine with the GPUs, so a
  // home file, a switch or a serve line written here would name a kit this machine cannot run. Refused before RightNow is
  // asked or a file is written, as the other kit steps refuse.
  // Look up the runtime of the opened kit, including after a long download or verification.
  const inspect = async (kit: LocalKit) => {
    const host = await kitMachine(kit, d);
    checkUpdateActive(io);
    if (!o.check && !o.back) env = gpuEnv(host, d.env ?? process.env);
    return kitDevices(host, env);
  };
  const entry = o.check ? null : await inspect(cur);
  // Never offer a changed operation on recovery. An explicit --back model refers to the previous kit.
  const check = nextStep(["update"], { name: "dir", value: resolve(pathArg(dir)) }, {
    check: true, model: o.model && !o.back ? model : undefined, "no-send": o.noSend || undefined,
    "background-warm": o.backgroundWarm || undefined,
  });
  // An explicitly named, already downloaded kit may itself be the reviewed
  // target. An older child cannot stand in for the source of a new download.
  if (o.expectKit && ((loc.otherHome && (o.fromSelection || o.expectKit !== cur.manifest.kit_id)) || resolve(pathArg(dir)) !== cur.dir ||
      basename(cur.dir) !== "kit-" + cur.manifest.kit_id || !sameHome())) throw offerChanged(check);
  if (entry) {
    const guidance = o.expectPrevious
      ? `Nothing was changed. On Linux, confirm kit ${cur.manifest.kit_id} is still current and kit ${o.expectPrevious} is still previous. Use the exact current folder and the previous kit's verified model folder with rightnow update CURRENT_KIT_DIR --back --expect-previous ${o.expectPrevious} --model MODEL_DIR${local} --json.`
      : o.back ? "Nothing was changed. Return to the Linux machine that serves the kit. " + rollbackHint(o.noSend === true)
      : `Nothing was changed. On the Linux machine that serves the kit, run rightnow update KIT_DIR${o.post ? " --post" : local} --json. From this machine, --check only says whether a newer kit exists: ${nextLine(check, true)}`;
    requireLinux(cur.manifest, entry.os, "A kit is updated only on the Linux machine that serves it.", guidance);
  }

  if (o.back) {
    if (loc.otherHome) throw new CliError("no_previous_kit", "That kit is not the current home selection.", "refused",
      "Nothing was switched. Check the kit home before choosing what to restore.");
    if (!loc.file?.previous) throw new CliError("no_previous_kit", "There is no kit from before the last update to go back to.", "refused", "Nothing was switched. The kit home has no previous selection to restore.");
    const prev = await openKit(homeKit(loc.home, loc.file.previous, loc.file.run_id), keys);
    if (prev.manifest.run_id !== run) throw new CliError("kit_home_invalid", "The previous kit belongs to another run.", "refused");
    let selected = loc.file.previous_model_ref;
    const previousMachine = await inspect(prev);
    const issue = selectionProblem(prev, previousMachine);
    if (issue) {
      // A temporarily unreadable GPU can only restore the exact prior selection. Never
      // create a reference, accept a changed folder or infer hardware from a saved pass.
      if (!selected || issue.gpu !== "unknown" || issue.engine === "false") throw cannotSwitch(prev, issue, model);
      model = folderOf(o.model, env, prev);
      requireRevision(prev, model);
      const kept = readVerifyModel(prev);
      if (!kept && (partialVerifyCache(prev) || hasVerifyOut(prev) || verifyRunning(prev))) {
        throw cannotSwitch(prev, issue, model);
      }
      if (kept && newerFailure(prev)) throw cannotSwitch(prev, issue, model);
      if (kept?.folder === model) {
        // Keep the normal checks for changed files, unfinished work and a changed runtime.
        await verifyCommand(prev.dir, { model, last: true, post: false }, io, { ...d, machine: () => previousMachine }, prev);
      }
      if (homeModelStatus(prev, model, selected) !== "same") throw cannotSwitch(prev, issue, model);
    } else if (selected) {
      model = folderOf(o.model, env, prev);
      selected = await reselect(prev, model, selected, o, io, d);
    } else selected = (await unbound(prev)).selected;
    // A private kit is switched back to only on a folder its own verify that passed bound, every file as it is now, as
    // any switch to it is: a verify of the kit in use never stands in for it. Otherwise nothing switches, and the kit
    // in use keeps serving. Stock (kit rollback) stays open whatever this says.
    const backBound = () => {
      if (!prev.uk.private_model) return;
      const folder = model ?? readVerifyModel(prev)?.folder ?? folderOf(o.model, env, prev);
      model = folder;
      requirePrivateFolder(prev, folder);
      requirePrivateBinding(prev, folder, selected, { back: true });
    };
    backBound();
    await selectHome({
      run_id: run, current: basename(prev.dir), previous: basename(cur.dir),
      current_model_ref: selected, previous_model_ref: loc.modelRef,
    }, undefined, backBound);
    return { state: "switched_back", run_id: run, home: loc.home, current: ref(prev), previous: ref(cur), newest: null, verify: null, not_asked: NOT_ASKED,
      ...(issue ? { serve: [], fits: issue } : serve(loc.home, prev)) };
  }

  const failedRead = (e: unknown): never => {
    // A cancelled request carries no network cause. Keep real transport and
    // service errors, especially Retry-After and any conflicting identity.
    if (e instanceof CliError && e.code === "network" && !e.data) checkUpdateActive(io);
    if (!(e instanceof CliError) || o.check || e.code === "kit_not_newest") throw e;
    const remedy = actionAdvice(e);
    if (!remedy && e.exit !== "network" && e.code !== "kit_pull_stopped") throw e;
    const wait = e.data?.retry_after_s;
    const pause = typeof wait === "number" ? `Wait ${wait} s.` : e.code === "rate_limited" ? "Wait a minute." : undefined;
    throw new CliError(e.code, e.message, e.exit, [
      "Nothing was switched.", remedy, pause,
      e.data?.resume === false ? "The next download will start from the beginning." : undefined,
      "Check the selection before deciding whether to update.", nextLine(check, true),
    ].filter(Boolean).join("\n"), { data: e.data, next: [check], retry: false });
  };
  const session: Session = await (d.session ?? current)().catch(failedRead);
  checkUpdateActive(io);
  const confirmOffer = () => {
    if (!o.expectKit) return;
    if (!sameHome()) throw offerChanged(check);
    if (o.fromSelection && o.fromOffer) {
      const folder = folderOf(o.model, env, cur);
      if (folder !== o.model || selectionReference(loc, cur, o.expectKit, folder, session, !!o.detach, o.fromOffer, o.backgroundWarm) !== o.fromSelection) {
        throw offerChanged(check);
      }
    }
  };
  confirmOffer();
  // Taking a reviewed offer is never a poll or an instruction to consume an
  // earlier check. Catch a replay before requesting another download link.
  const priorCheck = (folder: string, worker: Detached | null) => {
    if (!o.fromSelection || worker?.by !== "update") return;
    if (worker.kit_dir !== folder) throw offerChanged(check);
    const status = lastVerifyNext(folder, model);
    throw new CliError("kit_busy", "An earlier update already started a check of this kit.", "refused",
      "Nothing was switched. Review the original check before deciding whether to finish the update.\n" + nextLine(status),
      { next: [status], retry: false });
  };
  const installedCandidate = async (id: string) => {
    const candidate = join(root, "kit-" + id);
    if (!existsSync(candidate)) return;
    const local = await peekKit(homeKit(root, basename(candidate)), keys);
    if (local.dir !== candidate || local.manifest.run_id !== run || local.manifest.kit_id !== id) throw offerChanged(check);
    checkUpdateActive(io);
    return local;
  };
  const installed = o.fromSelection && o.expectKit ? await installedCandidate(o.expectKit) : undefined;
  const retrying = o.retryCheck && installed ? await openKit(installed.dir, keys) : undefined;
  if (o.retryCheck && !retrying) throw offerChanged(check);
  if (installed && !retrying) {
    if (verifyClaimed(installed.manifest.kit_id)) throw offerChanged(check);
    const worker = readDetached(installed);
    priorCheck(installed.dir, worker);
    if (verifyRunning(installed) || (worker && detachedAlive(worker))) throw offerChanged(check);
  }
  const approval = retrying ? earlierCheck(retrying, o.model!, o.backgroundWarm).retry : undefined;
  if (retrying && (!approval || verifyClaimed(retrying.manifest.kit_id))) throw offerChanged(check);
  const requireSameAttempt = (kit: LocalKit, folder: string) => {
    confirmOffer();
    if (!retrying) {
      priorCheck(kit.dir, readDetached(kit));
      return;
    }
    if (kit.dir !== retrying.dir || kit.manifest_sha256 !== retrying.manifest_sha256 ||
        folder !== o.model || earlierCheck(kit, folder, o.backgroundWarm).retry !== approval) throw offerChanged(check);
  };
  // Check the original machine, home and worker before asking for a run or
  // another download link. Losing a worker is never permission to start one.
  const finishing = target ? await (async () => {
    const kit = await openKit(homeKit(loc.home, "kit-" + target), keys);
    const worker = selectedWorker(kit);
    const folder = folderOf(o.model, env, kit);
    if (!worker || folder !== o.model || finishReference(dir, loc, cur, kit, folder, worker, session, o) !== o.finishUpdate) {
      throw changedUpdate();
    }
    requireOriginalHome();
    const status = lastVerifyNext(kit.dir, folder);
    if (detachedAlive(worker) || verifyRunning(kit)) {
      throw new CliError("kit_busy", "The original check is still running.", "refused",
        "Nothing was switched. Check progress with " + nextLine(status), { next: [status], retry: false });
    }
    const kept = readVerifyModel(kit);
    if (!kept || kept.started_ms < worker.started_ms || kept.folder !== folder ||
        verifyUnfinished(kit) || (verifyOutTime(kit) ?? 0) < worker.started_ms) throw changedUpdate(status);
    const saved = readVerifySnapshot(kit);
    const active = () => sameHome() && sameUpdate(readDetached(kit), worker) && saved.unchanged() &&
      JSON.stringify(kept) === JSON.stringify(readVerifyModel(kit));
    if (!active()) throw changedUpdate(status);
    if (!saved.matches || saved.measured.verdict !== "verified") {
      throw new CliError("update_not_verified", "The original check did not verify this kit.", "failed",
        "Nothing was switched. Review the result with " + nextLine(status), { next: [status], retry: false });
    }
    return { kit, worker, status, active };
  })() : undefined;
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${run}`, signal: io.signal }).catch(failedRead);
  const status = r.body;
  if (!status || status.id !== run) {
    throw new CliError("run_identity_mismatch", "The reply did not identify the requested run.", "failed",
      "Nothing was downloaded or switched. Confirm the original workspace and run ID.");
  }
  checkUpdateActive(io);
  const newest = newestKit(status.kit);
  if (o.expectKit && newest?.kit_id !== o.expectKit) throw offerChanged(check);
  if (finishing && (newest?.kit_id !== target || !finishing.active())) throw changedUpdate(finishing.status);
  if (!newest) {
    // A returned kit can be absent on purpose. Never replay a mutating update
    // to find out why. Preserve a legacy read-only check when no step is given.
    const inspect = o.check && status.step === undefined && status.order_state === undefined ? check : readRun(run);
    throw new CliError("server", "The run did not identify a kit to update.", "network",
      `Nothing was switched. Check the original run with ${nextLine(inspect, true)}`, { next: [inspect] });
  }
  // The listing can point backwards. Only --back may select the other slot, including
  // immediately after a rollback. Checking the selection must still work in this case.
  const home = loc.file ?? loc.otherHome;
  const priorListed = home?.previous === "kit-" + newest.kit_id;
  const listedSelection = o.check && loc.otherHome?.current === "kit-" + newest.kit_id;
  let blocked: Updated["update_blocked"] = priorListed ? "previous_kit" : undefined;
  // A named child may be older than the home selection. Compare against the signed
  // selection, never against the date in the listing or the time of the last switch.
  const compareWithSelection = async () => {
    const active = loc.otherHome ? await openKit(homeKit(loc.home, loc.otherHome.current, loc.otherHome.run_id), keys) : cur;
    requireOriginalHome();
    if (active.manifest.run_id !== run || (home && "kit-" + active.manifest.kit_id !== home.current)) {
      throw new CliError("kit_home_invalid", "The selected kit does not match this kit home.", "refused",
        "Nothing was switched. Check the kit home and the selected folder.");
    }
    let expected: string | undefined;
    return (kit: Pick<LocalKit["manifest"], "kit_id" | "run_id" | "created_utc">, digest: string) => {
      if (o.expectKit && (kit.kit_id !== o.expectKit || kit.run_id !== run || (expected !== undefined && digest !== expected))) {
        throw offerChanged(check);
      }
      if (o.expectKit && !sameHome()) throw offerChanged(check);
      // The listing is dated at registration. The signed list is dated at
      // upload start. Compare signed content only with signed content.
      if (installed && installed.manifest_sha256 !== digest) throw offerChanged(check);
      if (retrying) requireSameAttempt(retrying, o.model!);
      if (finishing && (digest !== finishing.kit.manifest_sha256 || !finishing.active())) throw changedUpdate(finishing.status);
      if (kit.run_id !== run || kit.kit_id !== newest.kit_id) {
        throw new CliError("kit_not_newest", "The server sent another kit than the newest one it listed.", "network",
          `Nothing was switched. Check the selection before updating.\n${nextLine(check, true)}`, { retry: false });
      }
      if ((kit.kit_id === active.manifest.kit_id && digest !== active.manifest_sha256) ||
          (expected !== undefined && digest !== expected)) {
        throw new CliError("kit_not_newest", "The signed contents changed under the same kit ID.", "network",
          "Nothing was switched. Keep the selected kit and review the original run before updating.", { retry: false });
      }
      expected = digest;
      if (kit.kit_id === active.manifest.kit_id) return;
      const from = utcTime(active.manifest.created_utc);
      const to = utcTime(kit.created_utc);
      if (from === null || to === null || to < from) {
        if (o.check) {
          blocked = from && to ? "older_kit" : "invalid_date";
          return;
        }
        const why = from && to ? "The listed kit is older than the selected kit." : "The signed kit dates could not be compared.";
        throw new CliError("kit_not_newest", why, "network",
          "Nothing was switched. Keep the selected kit and review the original run before updating.", { retry: false });
      }
    };
  };
  // Only inspect the current selection after the status lookup if it can supply Serve.
  const machine = o.check && !d.machine && (d.platform ?? process.platform) !== "linux" ? null
    : o.check || newest.kit_id === cur.manifest.kit_id ? await inspect(cur) : entry;
  const linux = machine?.os === "linux";
  // A cache hit can resolve the model only after the new kit is opened. Build the line with that final folder.
  const base = (folder = loc.file ? loc.home : cur.dir, inspected = !o.check && newest.kit_id === cur.manifest.kit_id ? cur : undefined) => ({
    run_id: run, home: loc.home, newest, verify: null,
    ...(linux ? serve(folder, inspected) : { serve: [], runs_here: false as const }),
  });
  // A separately pulled child can already be newest and skip the download path.
  // A different, unpulled kit gets its own check after download.
  const issue = linux && (o.check || newest.kit_id === cur.manifest.kit_id)
    ? selectionProblem(cur, machine!) : null;
  // An explicit child can also be the first selection, with no home to replace.
  if (issue && !o.check && !loc.file) throw cannotSwitch(cur, issue, model);
  // When selecting a separately pulled child, keep the active slot and model for the return trip.
  const previous = loc.file?.previous ?? loc.otherHome?.current ?? null;
  const recorded = (name: string | null) => name ? { kit_id: name.slice(4), dir: join(loc.home, name) } : null;
  const before = recorded(previous);

  let notice: ModelNotice | undefined;
  let selected = loc.modelRef;
  if (!selected && (o.check || newest.kit_id === cur.manifest.kit_id)) {
    ({ notice, selected } = await unbound(cur));
  }
  if (o.check && loc.modelRef) {
    // --check never refreshes a home or turns a mismatch into a failed lookup.
    try {
      model = folderOf(o.model, env, cur);
      const status = homeModelStatus(cur, model, loc.modelRef);
      if (status === "different" || status === "unconfirmed") notice = modelAdvice(cur, model, status);
    } catch (e) {
      if (!(e instanceof CliError) || e.code !== "model_folder_missing") throw e;
      notice = modelAdvice(cur, null, "unconfirmed");
    }
  }
  const checked = (kit = cur, serveFrom?: string, observed = machine) => {
    let environmentNotice: string | undefined;
    // --check and a retry that keeps the same selection must agree before offering Serve.
    // Compare the resolved model folder, including on a retry without --check.
    if (!notice) {
      const kept = readVerifyModel(kit);
      const incomplete = kept ? uncertainFolder(kit, model, kept)
        : partialVerifyCache(kit) || hasVerifyOut(kit);
      // Use the same comparison as kit verify --last for this exact saved pair.
      // A kit that does not fit already has separate hardware or engine advice.
      if (!incomplete && !issue && observed?.os === "linux" && kept && kept.folder === model) {
        environmentNotice = environmentChange(kept, observed)?.message;
      }
      if (incomplete || environmentNotice || unboundPrivate(kit)) notice = modelAdvice(kit, model ?? null, "unconfirmed");
    }
    // The remote lookup can outlast a change to either home slot.
    requireOriginalHome();
    const inspected = loc.otherHome && o.check ? { ...base(), home_selection: {
      current: recorded(loc.otherHome.current)!, previous: recorded(loc.otherHome.previous),
    } } : base(serveFrom);
    const result = blocked ? { ...inspected, update_blocked: blocked } : inspected;
    // Even a held or first listing cannot turn an old child into the Serve target.
    return notice || issue || listedSelection || (loc.otherHome && blocked)
      ? { ...result, serve: [], serve_env: undefined, ...(issue && { fits: issue }), ...notice, environmentNotice } : result;
  };
  if (newest.kit_id === cur.manifest.kit_id) {
    if (loc.otherHome && !priorListed) {
      const compare = await compareWithSelection();
      compare(cur.manifest, cur.manifest_sha256);
    }
    if (!o.check && loc.modelRef) {
      model = folderOf(o.model, env, cur);
      selected = await reselect(cur, model, loc.modelRef, loc.otherHome ? { ...o, back: true } : o, io, d);
    }
  }
  // Preserve the hardware and local check diagnostics for an explicitly named kit.
  // Never promote a previous selection, even if those checks passed.
  if (!o.check && priorListed) {
    throw new CliError("kit_not_newest", "The run lists the previous kit as an update.", "network",
      "Nothing was switched. Review the current and previous kits. Use --back only if you intend to restore the previous kit.",
      { retry: false });
  }
  // As for a kit with its own check (kit/step-update.ts): one that was taken back is told as that, and no line starts it.
  if (newest.kit_id === cur.manifest.kit_id && includedShut(status) === "called_back") {
    return { state: "up_to_date", run_id: run, home: loc.home, current: ref(cur), previous: before, newest, verify: null, serve: [], kit_note: `${TAKEN_BACK} ${NO_OLD_COPY}` };
  }
  if (newest.kit_id === cur.manifest.kit_id) {
    // Preserve the previous kit and its selection when a new pass refreshes the current one.
    if (!o.check && (!loc.file || selected !== loc.modelRef)) {
      if (issue) throw cannotSwitch(cur, issue, model);
      // A private kit becomes a home's selection only on a folder its own verify that passed bound, every file as it is
      // now, as any switch to it is (backBound, the newer kit's requireBound): a kit pulled beside the kit in use and
      // named directly is no exception. Read again under the home lock. Otherwise nothing switches, and the kit in use
      // keeps serving. A folder with no home file is the one case left: naming the kit there writes the home kit pull
      // writes, and nothing serves from that home until the kit's own verify.
      const ownBound = cur.uk.private_model && existsSync(join(root, HOME_FILE)) ? () => {
        const folder = model ?? readVerifyModel(cur)?.folder ?? folderOf(o.model, env, cur);
        model = folder;
        requirePrivateFolder(cur, folder);
        requirePrivateBinding(cur, folder, selected, { update: true });
      } : undefined;
      ownBound?.();
      await selectHome({
        run_id: run, current: basename(cur.dir), previous,
        current_model_ref: selected, previous_model_ref: loc.file?.previous_model_ref ?? loc.otherHome?.current_model_ref,
      }, undefined, ownBound);
      return { ...base(loc.home), state: "up_to_date", current: ref(cur), previous: before };
    }
    return { ...checked(), state: "up_to_date", current: ref(cur), previous: before };
  }
  // A different ID is not an offer. The current route returns only the first
  // kit, and a returned kit can still have a nested state of ready. Never
  // let that override the run's lock or create a payment from update.
  const step = typeof status.step === "object" && status.step !== null
    ? status.step as Record<string, unknown> : { code: status.step, who: undefined };
  const pull = step.code === "pull_kit" && (step.who === undefined || step.who === "customer");
  const authorized = status.order_state === undefined ? status.step === undefined || pull
    : status.order_state === "kit_paid" && status.state === "confirmed" && pull;
  const end = orderEnd(status);
  const ready = !priorListed && newest.state === "ready" && newest.reason !== "first" && newest.reason !== "unknown" &&
    status.kit_state === "ready" && (status.state === "confirmed" || status.state === "verified") &&
    !end.buyer_stopped && !end.run_cancelled && !end.kit_not_taken &&
    authorized && separateKitSale(status) && status.kit_not_taken !== true && status.waiting_on !== "review" &&
    status.held_at == null && !status.under_review;
  if (o.fromOffer && newest.state === "ready" &&
      offerReference(newest, installed?.manifest_sha256, approval) !== o.fromOffer) throw offerChanged(check);
  if (o.check) {
    if (ready && listedSelection) blocked = "already_selected";
    const view: UpdateView = { ...checked(), state: "available", current: ref(cur), previous: before,
      ready_to_take: ready && !blocked, ...(!ready && !blocked && { run_page: runPage(run) }) };
    if (view.ready_to_take && linux && machine?.gpu && !notice && !issue && !loc.otherHome && model) {
      // A read can still describe an offer when the local selection cannot
      // be confirmed. Never fill in a placeholder or suggest an unbound take.
      try {
        const folder = folderOf(model, env, cur);
        const existing = await installedCandidate(newest.kit_id);
        const worker = existing && readDetached(existing);
        let retry: string | undefined;
        if (existing && (worker?.by === "update" || verifyClaimed(newest.kit_id) || verifyRunning(existing) || (worker && detachedAlive(worker)))) {
          const candidate = await openKit(existing.dir, keys);
          if (candidate.manifest_sha256 !== existing.manifest_sha256 || candidate.dir !== existing.dir) throw offerChanged(check);
          const prior: ReturnType<typeof earlierCheck> = verifyClaimed(newest.kit_id)
            ? { state: "starting" } : earlierCheck(candidate, folder, o.backgroundWarm);
          view.ready_to_take = false;
          view.prior_check = { ...ref(candidate), state: prior.state, ...(prior.phase && { phase: prior.phase }),
            ...(prior.code && { code: prior.code }), ...(prior.signal && { signal: prior.signal }) };
          retry = prior.retry;
        }
        requireOriginalHome();
        if ((view.prior_check && !retry) || verifyClaimed(newest.kit_id)) return view;
        const detach = !!retry || io.json || io.waitCapS !== undefined || !!o.detach || !!o.backgroundWarm;
        const offer = offerReference(newest, existing?.manifest_sha256, retry);
        const selection = selectionReference(loc, cur, newest.kit_id, folder, session, detach, offer, o.backgroundWarm);
        if (selection && JSON.stringify(readHome(root)) === JSON.stringify(loc.file)) {
          const approved = nextStep(["update"], { name: "dir", value: cur.dir }, {
            model: folder, "expect-kit": newest.kit_id, "from-selection": selection, "from-offer": offer,
            "retry-check": retry ? true : undefined, detach: detach || undefined, "no-send": true,
            "background-warm": o.backgroundWarm || undefined,
          });
          if (retry) view.retry_check = approved;
          else view.take = approved;
        }
      } catch (e) {
        if (!(e instanceof CliError) || !["model_folder_missing", "kit_home_invalid"].includes(e.code)) throw e;
      }
    }
    return view;
  }
  if (!ready) {
    throw new CliError("kit_not_paid", "Access to the listed kit is unconfirmed.", "payment",
      `Nothing was downloaded or switched. Check the original run with ${nextLine(readRun(run), true)}`,
      { data: { run_page: runPage(run) }, next: [readRun(run)] });
  }
  if (retrying) requireSameAttempt(retrying, o.model!);

  // The new kit is warmed and verified here, and served here after: this machine was read as Linux above.
  // A kit is switched to only on the GPU it was made for, read here, as deploy --start starts one: --no-verify too. A GPU
  // that was not read cannot be matched, so nothing is downloaded for it.
  if (!machine?.gpu) {
    if (!sameHome()) throw new CliError("no_gpu", "No GPU was read on this machine.", "machine",
      "The kit selection changed during this update. Check the kit home and GPU before retrying.");
    const unchanged = loc.otherHome ? `The home still selects kit ${loc.otherHome.current.slice(4)}.`
      : `Nothing was downloaded or switched: kit ${cur.manifest.kit_id} stays in use.`;
    throw new CliError("no_gpu", "No GPU was read on this machine, so the newer kit cannot be matched to its GPU.", "machine",
      `${unchanged} Run rightnow doctor --json here: nvidia-smi, amd-smi or rocm-smi must answer. Then run ${retry} again.`);
  }

  checkUpdateActive(io);
  const checkUpdate = await compareWithSelection();
  checkUpdateActive(io);
  confirmOffer();
  if (finishing && !finishing.active()) throw changedUpdate(finishing.status);
  const pulled = await pullKit({ session, id: run, dir: root, keys, checkUpdate, post: o.post, existingOnly: !!finishing || !!installed, signal: io.signal, progress: downloadEvents(io), ...(o.shared ? { shared: true } : {}) }).catch((e: unknown) => {
    if (!(e instanceof CliError) || (e.code !== "kit_not_bought" && e.code !== "payment_not_cleared") || e.data?.owner_only) return failedRead(e);
    if (e.code === "payment_not_cleared" && !e.data?.opens_utc && (e.data?.kit_lock || e.next?.length)) {
      // Preserve the single status read after an elapsed opening, never a watch.
      const read = e.next?.length ? [readRun(run)] : undefined;
      throw new CliError(e.code, e.message, e.exit, `Nothing was switched. ${e.hint}`, { data: e.data, next: read, retry: false });
    }
    // Access can change after the read. Never turn a refused update into a purchase.
    throw new CliError(e.code, "The listed kit is not open for download.", e.exit,
      `Nothing was switched. Check the original run with ${nextLine(readRun(run), true)}`, { data: e.data, next: [readRun(run)] });
  });
  checkUpdateActive(io);
  const next = await openKit(pulled.kit_dir, keys);
  checkUpdate(next.manifest, next.manifest_sha256);
  if (o.expectKit && next.dir !== join(root, "kit-" + o.expectKit)) throw offerChanged(check);
  // The named child can be older than both home slots. Never treat it as the
  // selected kit or use it to replace the return path on a repeated check.
  const refreshing = loc.otherHome?.current === basename(next.dir) ? loc.otherHome : null;
  const inUse = loc.otherHome ? before! : ref(cur);
  const prior = refreshing ? recorded(refreshing.previous) : inUse;
  requireVerifyReader(next);
  if (!o.verify) await unbound(next);
  const o2 = next.manifest.order;
  const background = o.verify && (io.waitCapS !== undefined || o.detach === true || !!finishing);
  const attempt = background ? readDetached(next) : null;
  if (o.fromSelection) requireSameAttempt(next, o.model!);
  const here = await inspect(next);
  if (background) {
    const currentAttempt = readDetached(next);
    if (attempt?.by === "update" ? !sameUpdate(currentAttempt, attempt) : currentAttempt?.by === "update") {
      throw new CliError("verify_not_run", "The verification changed during this update. Nothing was switched.", "not_found");
    }
  }
  const f = fits(o2, here, next.uk.fit.gpu, next.uk.fit.gpu_memory_gb);
  if (next.uk.optimized && f.gpu === "true" && f.engine === "unknown") throw cannotSwitch(next, f, model);
  if (f.gpu !== "true" || f.engine === "false") {
    const what = f.gpu !== "true" ? "GPU" : "engine";
    const install = engineLines(next, f, here);
    const steps = installSteps(install);
    throw new CliError("kit_does_not_fit", `The new kit is made for ${o2.gpu_count}x ${o2.gpu_name} with ${o2.engine} ${o2.engine_version}. This machine's ${what} differs.`, "machine",
      `Nothing was switched. The new kit is in ${next.dir}. ${install ? `Get its engine with ${install.engine_install.join(" or ")} then` : `Make this machine's ${what} match, then`} run ${retry} again${install ? " where that engine runs" : ""}.`, install ? { data: { ...install }, ...(steps.length > 0 ? { next: steps } : {}) } : {});
  }

  // An old child can recheck the selected kit, but even an explicit --model
  // on that old command cannot change a newer model selection.
  if (refreshing?.current_model_ref) {
    model = folderOf(o.model, env, next);
    const status = homeModelStatus(next, model, refreshing.current_model_ref);
    if (status === "different") {
      const mismatch = otherHomeModel(next, model);
      throw new CliError(mismatch.code, mismatch.message, mismatch.exit,
        `The home already selects kit ${next.manifest.kit_id}. Nothing was switched. Use its verified folder. To change folders, verify the intended model with the selected kit on an idle GPU. Then name ${q(next.dir)} and that model folder explicitly in the update.${o.noSend ? " Keep --no-send on the update." : ""}`,
        { data: mismatch.data, next: mismatch.next });
    }
    if (!o.verify && status !== "same") throw unconfirmedSelection(next, model);
  }
  if (refreshing && !o.verify) {
    // The old child was only the entry point. Check the already selected kit's saved result.
    return { ...checked(next, loc.home, here), state: "up_to_date", current: ref(next), previous: prior };
  }

  // Over MCP one tool call cannot wait for a verify (it can take hours), so it starts in the background as kit verify's
  // does (kit/run.ts verifyKit), marked as this update's, and the update answers verifying, to be called again. Each call
  // reads that verify first (readVerify): one running is never started twice, the warm runs only with its start (a
  // private kit's only after it passed, right before the switch), how it ended is read once, and the home switches only
  // once it reads verified. A shell waits for its verify here, unless --detach starts it the same way (an agent's shell
  // cuts a command off long before a verify ends).
  // With where that verify is, read from its own record, as kit verify --last says it: an agent sees it move between calls.
  const verifying = (launched?: unknown): UpdateView => {
    if (loc.file || loc.otherHome) requireOriginalHome();
    const r = selectedWorker(next);
    // A record with no start time (an older one, or one cut before its stamp) names no seconds rather than about 1.8e9.
    const seconds = r !== null && r.started_ms > 0 ? { seconds: Math.max(0, Math.round((Date.now() - r.started_ms) / 1000)) } : {};
    const at = r === null ? {} : { phase: detachedPhase(next), ...seconds, limit_s: r.limit_s };
    // Poll a refresh by the original child. A poll by home alone ends early as up to date.
    const poll = loc.otherHome && !refreshing ? loc.home : undefined;
    // Only the call that started the check may offer an explicit completion.
    // Seeing another worker later cannot authorize a switch from a new home.
    const start = launched as { pid?: number; started_utc?: string; post?: boolean } | undefined;
    const entry = resolve(pathArg(dir));
    const reference = r && model && start?.pid === r.pid && start.post === r.post &&
      typeof start.started_utc === "string" && Date.parse(start.started_utc) === r.started_ms && sameHome()
      ? finishReference(entry, loc, cur, next, model, r, session, o) : undefined;
    const finish = reference ? nextStep(["update"], { name: "dir", value: entry }, {
      model, "finish-update": reference, detach: o.detach || undefined, "no-send": o.noSend || undefined,
    }) : undefined;
    return { ...base(poll), state: "verifying", current: inUse, reportChoice: r?.kit_dir === next.dir && !r.post_unrecorded ? r.post : undefined,
      previous: loc.otherHome ? recorded(loc.otherHome.previous) : before, new_kit: ref(next), ...(finish && { finish }), ...at };
  };
  let v: Verified | null = null;
  let postFailed = false;
  let unconfirmed: Unconfirmed | undefined;
  let record: Detached | undefined;
  if (background && !o.fromSelection) {
    if (finishing && (next.dir !== finishing.kit.dir || !finishing.active())) throw changedUpdate(finishing.status);
    const read = await readVerify(next, o, io, d, again, inUse, finishing?.active ?? sameHome, selection);
    if (finishing && (!read || read === "running" || !sameUpdate(read.record, finishing.worker))) throw changedUpdate(finishing.status);
    if (read === "running") return verifying();
    if (read) ({ v, postFailed, unconfirmed, model, record } = read);
  }

  // Warm and verify start an engine beside the one serving: only on GPUs that are not in use. The new kit is already
  // downloaded here (the guard needs its GPU count), and a run again finds it in place. Under --no-verify, GPUs in use
  // skip the warm and the kit is still taken: serving is never stopped for it, and no engine starts beside it. GPUs whose
  // use could not be read may be serving unseen: refused (gpu_unread) with or without --no-verify, unless the person
  // passed --allow-unread-gpus.
  // A private kit runs nothing before its own verify passed on the folder: with a verify in this update, the new kit is
  // verified first and warmed only after that verify passed, right before the switch (verifyFirst). A public kit's
  // original update finished its warm step before starting this worker; a private kit's warm comes after its verify, so
  // a retry still owes it.
  const verifyFirst = !!next.uk.private_model && o.verify;
  let warm: NonNullable<Updated["warm"]> = next.uk.warm && (!retrying || verifyFirst || o.backgroundWarm) ? "warmed" : "no_warm_step";
  let warmRef: string | undefined;
  if (v === null) {
    if (finishing) throw changedUpdate(finishing.status);
    requireOriginalHome();
    if (next.uk.warm) confirmOffer();
    if (o.verify) checkNewVerification(next);
    if (next.uk.warm || o.verify) {
      try {
        gpuGuard(here, o2.gpu_count, env, again(o.post), o.allowUnread);
      } catch (e) {
        if (o.verify || !(e instanceof CliError) || e.code !== "gpu_busy") throw e;
        warm = "skipped_gpu_busy";
      }
    }
    // Before the warm starts an engine: a model folder that lacks files of the new kit's list could not be verified.
    if (o.verify || warm === "warmed") {
      model = folderOf(o.model, env, next);
      requireRevision(next, model);
      if (o.verify) await requireModelFiles(next, model, env);
      // A private kit's folder its selection cannot match: never warmed or verified (the warm starts the engine on it).
      requirePrivateFolder(next, model);
      if (warm === "warmed" && !verifyFirst && o.backgroundWarm) {
        warmRef = updateWarmRef(next, model);
      } else if (warm === "warmed" && !verifyFirst) {
        // Under --no-verify the warm starts a private kit's engine only on files the new kit's own verify that passed
        // bound, every one of them as it was then. A verify of the kit in use never stands in for it.
        const folder = model;
        const beforeUse = () => requirePrivateBinding(next, folder, refreshing?.current_model_ref, { update: true });
        beforeUse();
        if (!io.json) io.err("Warming the new kit (once, before traffic)...");
        await runStep(next, "warm", { io, model: folder, env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, beforeUse });
      }
    }
    if (background) {
      requireOriginalHome();
      confirmOffer();
      const started = await verifyKit(next.dir, { model, post: o.post, last: false, detach: true, allowUnread: o.allowUnread, by: "update", warmRef,
        beforeLaunch: o.fromSelection ? requireSameAttempt : undefined }, io, d);
      return verifying(started.data);
    }
    if (o.verify) {
      requireOriginalHome();
      confirmOffer();
      if (!io.json) io.err("Verifying the new kit on this machine (stock, then the kit)...");
      v = await verifyCommand(next.dir, { model, post: o.post, last: false, allowUnread: o.allowUnread, preserveReport: true, selection }, io, d);
      keepDelivery(selection, run, v);
    }
  }
  // Switched only on a verify that counts here (kit/run.ts countsVerified): the kit's program said verified, it measured
  // every load the kit was priced on, and RightNow's verdict on the numbers sent, when there is one, says the same.
  if (v?.report_changed) {
    const review = lastVerifyNext(next.dir, model);
    throw new CliError("update_not_verified", "RightNow received the original report. This reply cannot confirm the current saved check. Nothing was switched.",
      "failed", "Review the current check with " + nextLine(review), { next: [review], data: { posted: true, receipt_saved: false, report_changed: true } });
  }
  const counts = v ? countsVerified(v) : null;
  const uncertain = unconfirmed ? uncertainPost(unconfirmed.retry_after_s) : {};
  if (v && counts && !counts.ok) {
    if (v.verification_issue) {
      const why = v.verification_issue === "copy_unconfirmed" ? "The saved result does not identify this kit copy." : "The result does not match the new kit.";
      throw new CliError("update_not_verified", why + " Nothing was switched.", "failed",
        "Run verify again on an idle GPU before updating.", { data: { posted: v.posted, verification_issue: v.verification_issue } });
    }
    const retry = postFailed && !o.noSend ? lastVerifyNext(next.dir, model, v.sha256) : null;
    const unsent = retry ? " " + failedSend(retry) : v.receipt_saved === false ? " " + RECEIPT_LOST : "";
    const why = counts.why === "engine_differs"
      ? v.fits.engine === "unknown" ? "the installed engine version could not be read" : "the installed engine version did not match the kit"
      : counts.why === "priced_load_missing"
      ? `it did not ${v.priced?.unconfirmed?.length ? "confirm" : "measure"} ${loadWords(v.priced?.missing ?? [])} requests at once, a load the kit was priced on`
      : counts.why === "server_differs" ? `RightNow read its numbers as ${String(v.verdict).replace(/_/g, " ")}`
      : counts.why === "gpu_differs" ? "this machine's GPU is not read as the one it was made for" : v.program.verdict.replace(/_/g, " ");
    const advice = unconfirmed ? ". " + unconfirmedReport(readRun(run), unconfirmed.retry_after_s, true) : unsent;
    const message = refreshing ? `The selected kit did not pass verification on this machine (${why}). This update did not change the kit home.`
      : `The new kit did not pass its verify on this machine (${why}). This update did not change the kit home.`;
    throw new CliError("update_not_verified", message, "failed", `Its numbers: ${nextLine(lastVerifyNext(next.dir, model))}${advice}`,
      unconfirmed ? { next: [readRun(run)], data: uncertain } : retry ? { next: [retry] } : v.receipt_saved === false ? { data: { posted: true, receipt_saved: false } } : {});
  }
  // A private kit is warmed and switched to only on a folder its own verify that passed bound, every file as it is now:
  // read again right before its warm (after the GPU read, which waits on the machine) and right before the switch. With
  // no such verify (under --no-verify, none kept of the new kit) nothing switches, and the kit in use keeps serving. A
  // verify of the kit in use never stands in for it.
  let requireBound = (): void => {};
  if (next.uk.private_model) {
    const folder = model ?? folderOf(o.model, env, next);
    model = folder;
    requirePrivateFolder(next, folder);
    requireBound = () => requirePrivateBinding(next, folder, refreshing?.current_model_ref, { update: true });
    requireBound();
    if (verifyFirst && warm === "warmed") {
      // The verify that passed has ended: the warm starts an engine, so only on GPUs that are not in use. GPUs in use
      // skip it, and the kit is still taken (the result says so, with the warm's own line), as under --no-verify.
      try {
        gpuGuard(await inspect(next), o2.gpu_count, env, again(o.post), o.allowUnread);
      } catch (e) {
        if (!(e instanceof CliError) || e.code !== "gpu_busy") throw e;
        warm = "skipped_gpu_busy";
      }
      if (warm === "warmed") {
        requireBound();
        if (!io.json) io.err("Warming the new kit (once, before traffic)...");
        await runStep(next, "warm", { io, model: folder, env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, beforeUse: requireBound });
      }
    }
  }
  // The machine can change while the kit runs. Recheck before taking the home lock.
  if (next.uk.optimized && (v || warm === "warmed")) {
    const latest = await inspect(next);
    const changed = selectionProblem(next, latest);
    if (changed) throw cannotSwitch(next, changed, model);
    const moved = v && environmentChange(readVerifyModel(next), latest);
    if (moved) throw new CliError("verify_not_run", moved.message, "not_found",
      "Nothing was switched. Verify on idle GPUs before updating again.", { data: { reason: moved.reason } });
  }
  confirmOffer();
  const select = () => (requireBound(), selectHome({
    run_id: run, current: basename(next.dir), previous: prior ? basename(prior.dir) : null,
    current_model_ref: v ? verifiedModelRef(next, model!, v) : undefined,
    previous_model_ref: refreshing ? refreshing.previous_model_ref : loc.otherHome ? loc.otherHome.current_model_ref : loc.modelRef,
  }, v ? selection : undefined, requireBound));
  if (record) await unmark(next, record, true, select);
  else await select();
  // A kit pulled before kits were private was readable by every user, and this one is not unless --shared.
  const share = shareLines(cur.dir).length === 0 ? shareLines(next.dir) : [];
  return {
    ...base(loc.home),
    ...(linux && share.length > 0 ? { share_lines: share } : {}),
    state: refreshing ? "up_to_date" : "switched",
    current: ref(next),
    previous: prior,
    verify: v ? { verdict: v.program.verdict, posted: v.posted, server: v.verdict, ...(v.gain_reached ? { gain_reached: v.gain_reached } : {}), ...(v.receipt_saved === false ? { receipt_saved: false as const } : {}), ...uncertain, ...(postFailed ? { post_failed: true as const, sha256: v.sha256 } : {}) } : null,
    warm,
  };
}

function gainWords(g: number | null): string {
  // The listing has no load. A previous verification or an order target
  // cannot establish how this replacement was measured.
  return g === null ? "" : ", tested load not listed";
}

/**
 * How the update was called: `detach` when it had --detach, `json` under --json (an agent's shell, where a verify in the
 * foreground is cut off long before it ends).
 */
export interface UpdateCall {
  detach: boolean;
  json: boolean;
  noSend?: boolean;
}

/** An older folder can have an update even when its home already selects that kit. */
function inspectCurrent(u: Updated, noSend?: boolean): Next | undefined {
  const current = u.home_selection?.current;
  if (u.runs_here === false || u.update_blocked !== "already_selected" || !current) return;
  return nextStep(["update"], { name: "dir", value: current.dir }, { check: true, "no-send": noSend || undefined });
}

export function updateNext(u: Updated, call: UpdateCall = { detach: false, json: false }): Next[] {
  if (u.update_blocked) {
    const inspect = inspectCurrent(u, call.noSend);
    return inspect ? [inspect] : [];
  }
  // A repeat update asks for another download link and can switch the home.
  // Offer only the local read. Never turn a missing folder into an unscoped
  // update or look up a different model on resume.
  if (u.state === "verifying") {
    const model = serveModel(u);
    return u.new_kit?.dir && model ? [lastVerifyNext(u.new_kit.dir, model)] : [];
  }
  if ((u.state === "switched" || u.state === "up_to_date") && u.verify?.post_unconfirmed) return [readRun(u.run_id)];
  // A completed background check can report a failed send, even when the kit was already current.
  if ((u.state === "switched" || u.state === "up_to_date") && u.verify?.post_failed && !call.noSend) return [lastVerifyNext(u.current.dir, serveModel(u), u.verify.sha256)];
  if (u.state !== "available" || u.runs_here === false || u.model_status) return [];
  if (u.prior_check) {
    const model = serveModel(u);
    // During launch, --last can still describe an older result.
    if (u.prior_check.state === "starting") return model ? [nextStep(["update"], { name: "dir", value: u.current.dir },
      { check: true, model, "no-send": true })] : [];
    return model ? [lastVerifyNext(u.prior_check.dir, model)] : [];
  }
  if (!u.ready_to_take || u.newest?.state !== "ready") return [readRun(u.run_id)];
  // A check is a read. A confirmed download lives in data.take only.
  if (u.home_selection) return [nextStep(["update"], { name: "dir", value: u.home_selection.current.dir },
    { check: true, "no-send": call.noSend || undefined })];
  return [];
}

/** The new kit's warm step, as a person types it, with the model's folder when known. */
const warmLine = (u: Updated) => nextLine(nextStep(["kit", "warm"], { name: "dir", value: u.current.dir }, { model: serveModel(u) ?? "<model folder>" }));

function failedSend(step: Next): string {
  return step.arguments.post
    ? "Sending the numbers failed. To try again without measuring again, run " + nextLine(step)
    : "Sending the numbers failed. Review the saved report and confirm the model folder before sharing.";
}

export function updateText(u: UpdateView, verified: boolean, detach = false, noSend = false, target?: { dir: string; model?: string }): string {
  if (u.kit_note) return `Run ${u.run_id} lists no newer kit than ${u.current.kit_id}.\n${TAKEN_BACK}\n${NO_OLD_COPY} Nothing was changed.`;
  const local = noSend ? " --no-send" : "";
  const where = UPDATE_ON_LINUX + (noSend ? " Keep --no-send on that machine." : "");
  // A generated command must still name the same pair when it is pasted later.
  // A locked kit can still be the last one that the run lists. Newest alone would sound as if it could be had.
  const locked = u.newest?.state === "locked" ? `Kit ${u.current.kit_id} is the one in use, and run ${u.run_id} lists no newer one. It is locked there now, so it cannot be pulled again.` : null;
  const currentRun = locked ?? `Kit ${u.current.kit_id} is the newest kit of run ${u.run_id}.`;
  const back = () => `rightnow update ${q(u.current.dir)} --back --expect-previous ${u.previous!.kit_id}${local}`;
  const fitAdvice = (f: Fits) => {
    const why = unreadable(f) ?? "This kit does not fit this machine.";
    return `${why}\n  Before starting the server, run ${commandLine([selfBin(), "kit", "check", u.current.dir, ...(target?.model ? ["--model", target.model] : [])])}`;
  };
  if (u.update_blocked) {
    const inspect = inspectCurrent(u, noSend);
    const why = u.update_blocked === "previous_kit" ? `Run ${u.run_id} lists the previous kit.`
      : u.update_blocked === "already_selected" ? `You checked kit ${u.current.kit_id}. ${locked === null ? "The home already selects the newest kit." : "The home already selects the last kit that the run lists. It is locked there now, so it cannot be pulled again."}`
      : u.update_blocked === "older_kit" ? "The checked kit is older than the selected kit."
      : "The signed kit dates could not be compared.";
    return [
      why + (u.update_blocked === "already_selected" ? "" : " A normal update leaves the current kit in place."),
      ...(u.update_blocked === "previous_kit" ? ["Use --back only if you intend to restore the previous kit."]
        : u.update_blocked === "already_selected" ? [] : ["Keep the selected kit and review the original run before updating."]),
      ...(u.fits ? [fitAdvice(u.fits)] : []),
      ...(u.model_status && u.verify_line ? [modelWarning({ model_status: u.model_status, verify_line: u.verify_line }, u.environmentNotice)] : []),
      ...(inspect ? ["Check the selected kit. If the environment selects another folder or none, add --model with the model folder verified for that kit.",
        "  " + nextLine(inspect)] : []),
      ...(u.runs_here === false ? [where] : []),
    ].join("\n");
  }
  if (u.model_status && u.verify_line) {
    if (u.state === "switched_back") return [
      `Switched back to kit ${u.current.kit_id}. Nothing was started.`, NOT_ASKED,
      modelWarning({ model_status: u.model_status, verify_line: u.verify_line }),
      `To take kit ${u.previous!.kit_id} again, use its verified model folder. Add --model if needed.`,
      `  ${back()}`,
    ].join("\n");
    const found = u.state === "available" ? `Run ${u.run_id} lists kit ${u.newest!.kit_id}. ${u.ready_to_take ? "It is ready." : "Access is unconfirmed."}`
      : currentRun;
    return [found, modelWarning({ model_status: u.model_status, verify_line: u.verify_line }, u.environmentNotice),
      ...(u.runs_here === false ? [where] : [])].join("\n");
  }
  if (u.fits && (u.state === "switched_back" || u.state === "up_to_date")) {
    const result = u.state === "switched_back" ? `Switched back to kit ${u.current.kit_id}. Nothing was started. ${NOT_ASKED}`
      : currentRun;
    return `${result} ${fitAdvice(u.fits)}`;
  }
  const serve = u.serve.map(q).join(" ") + (u.serve_env ? `\n  Add --model MODEL_DIR or set ${SERVE_MODEL_ENV} in the process manager. MODEL is used only when both are omitted.` : "");
  const resultLines = () => [
    verified ? `  It passed its verify on this machine${u.verify?.posted ? " and the numbers were sent" : ""}. Its numbers: ${nextLine(lastVerifyNext(u.current.dir, serveModel(u)))}` : "  No new verification ran (--no-verify).",
    ...(verified && u.verify?.gain_reached ? ["  " + reachedWords(u.verify.gain_reached)] : []),
    ...(u.verify?.receipt_saved === false ? ["  " + RECEIPT_LOST] : []),
    ...(u.verify?.post_unconfirmed ? ["  " + unconfirmedReport(readRun(u.run_id), u.verify.retry_after_s)] : []),
    ...(u.verify?.post_failed ? [noSend ? "  An earlier attempt to send the numbers failed. This update did not retry it." : "  " + failedSend(lastVerifyNext(u.current.dir, serveModel(u), u.verify.sha256))] : []),
  ];
  const restart = "A service that names a kit folder stays on that kit. To use the selected kit, restart with the kit home";
  const otherRun = "For a kit you own from another run, pull and verify it separately.";
  // --check off Linux: what it found, then where the update runs. No serve line or update line this machine cannot run.
  if (u.runs_here === false && u.state === "up_to_date") return `${locked ?? "You have the newest kit of this run."}\n  ${where}`;
  if (u.runs_here === false && u.state === "available") {
    return `Run ${u.run_id} lists a ${u.ready_to_take ? "ready" : "different"} kit: ${u.newest!.kit_id} (${REASON_WORDS[u.newest!.reason]}${gainWords(u.newest!.gain)}).${u.ready_to_take ? "" : ` Access is unconfirmed. Check the original run at ${u.run_page ?? runPage(u.run_id)}`}\n  ${where}`;
  }
  switch (u.state) {
    case "up_to_date":
      if (u.verify) return [
        `The home already selects kit ${u.current.kit_id}. This check did not inspect running services.`,
        ...resultLines(),
      ].join("\n");
      if (u.serve[3] === u.current.dir) {
        const change = nextLine(nextStep(["update"], { name: "dir", value: u.current.dir }, {
          model: serveModel(u), "expect-kit": u.current.kit_id, "no-send": true,
        }));
        if (u.previous) {
          const preview = commandLine([selfBin(), "--json", ...u.serve.slice(1)]);
          return `${locked ?? `Checked kit ${u.current.kit_id} is the newest.`} Nothing was switched.\n  Preview this kit without starting it\n  ${preview}\n  To switch the kit home, run ${change}`;
        }
        return `${currentRun} No new verification ran. This check does not inspect running services.\n  ${otherRun}\n  Serve it with:\n  ${serve}\n  Run \`${change}\` once without --check to set up its kit home.`;
      }
      return `${currentRun} No new verification ran. This check does not inspect running services.\n  ${otherRun}\n  Serve the selected kit from its home\n  ${serve}`;
    case "available": {
      const listed = `Run ${u.run_id} lists a ${u.ready_to_take ? "ready" : "different"} kit: ${u.newest!.kit_id} (${REASON_WORDS[u.newest!.reason]}${gainWords(u.newest!.gain)}).`;
      if (u.prior_check) {
        const [read] = updateNext(u);
        const state: Record<PriorState, string> = {
          starting: "Verification is starting. Wait before checking again. An older saved result may still be visible.",
          running: "Verification is already running.",
          ended: "The previous verification ended. If it passed, use its original finish command only after approving the switch.",
          interrupted: u.prior_check.code === "kit_step_timeout" ? "The previous verification reached its time limit."
            : u.prior_check.code ? "The previous verification was stopped." : "The previous verification stopped without a result.",
          failed: u.prior_check.signal ? `The verification program ended on signal ${u.prior_check.signal}. Check its local log before retrying.`
            : u.prior_check.code === "kit_step_failed" ? "The verification program failed. Check its local log before retrying."
            : "The previous verification did not pass.",
          unconfirmed: "The previous verification could not be confirmed. Check the original kit and model folders.",
        };
        if (u.prior_check.phase === "warming") {
          state.running = "Warm-up is running. Verification has not started.";
          state.failed = (u.prior_check.signal ? `Warm-up ended on signal ${u.prior_check.signal}.` : "Warm-up failed.") +
            " Verification did not start. Check the warm-up log before retrying.";
          state.interrupted = (u.prior_check.code === "kit_step_timeout" ? "Warm-up reached its time limit." : "Warm-up stopped.") +
            " Verification did not start.";
        }
        return [listed, state[u.prior_check.state],
          ...(read ? [u.prior_check.state === "starting" ? "  Check the update again" :
            "  Read that check without sending a report or switching kits", "  " + nextLine(read)] : []),
          ...(u.retry_check ? [u.retry_check.arguments["background-warm"]
            ? "  After approval, verify on idle GPUs in the background. A public kit can warm up first."
            : "  After review and approval, start a new local verification on idle GPUs", "  " + nextLine(u.retry_check)] : []),
        ].join("\n");
      }
      if (!u.ready_to_take) return listed + ` Access is unconfirmed. Check the original run at ${u.run_page ?? runPage(u.run_id)}`;
      if (u.take) return listed +
        "\n  Review the kit ID and listing. The CLI checks the signed files here before switching." +
        (u.take.arguments["background-warm"]
          ? "\n  After approval, download it and verify in the background on idle GPUs. A public kit can warm up first"
          : "\n  After approval, download and verify it on an idle GPU") +
        (u.take.arguments.detach ? ". Review the result before switching." : " and switch only if it passes.") +
        "\n  " + nextLine(u.take);
      const [read] = updateNext(u, { detach, json: false, noSend });
      return listed + "\n  " + (read ? "Check the selected kit and its model folder first.\n  " + nextLine(read)
        : u.fits ? fitAdvice(u.fits)
        : "Check the current kit and model folders on the Linux machine with the GPUs. Use --check with --model before approving the update." +
          (noSend ? " Keep --no-send." : ""));
    }
    case "verifying": {
      const refreshing = u.current.kit_id === u.new_kit?.kit_id;
      const [status] = updateNext(u, { detach, json: false, noSend });
      if (!status || !u.new_kit) return [
        "Verification is running. Nothing was switched.",
        reportingChoice(u.reportChoice),
        "Confirm the original kit and model folders before reading progress. Do not repeat the update to check status.",
      ].join("\n");
      return [
        u.phase === "warming"
          ? `Warming kit ${u.new_kit.kit_id} in the background before verification. The selected kit has not changed.`
          : refreshing
          ? `The home still selects kit ${u.current.kit_id}. Verification is running. This check did not inspect running services.`
          : `The new kit ${u.new_kit.kit_id} of run ${u.run_id} is being verified on this machine, in the background. Nothing was switched: kit ${u.current.kit_id} stays in use.`,
        `  ${reportingChoice(u.reportChoice)}${noSend ? " --no-send cannot change that choice." : ""}`,
        `  Check progress without switching kits with ${nextLine(status)}${u.seconds !== undefined ? ` (it has run ${u.seconds} s)` : ""}`,
        ...(u.finish ? [
          "  After the check, review the result. Only if it passed and you approve this switch, run",
          "  " + nextLine(u.finish),
        ] : ["  After the check, review the result and confirm the kit before switching. Another update can download a different kit." + (noSend ? " Keep --no-send on updates." : "")]),
      ].join("\n");
    }
    case "switched_back":
      return `Switched back to kit ${u.current.kit_id}. ${NOT_ASKED}\n  ${restart}:\n  ${serve}\n  To take kit ${u.previous!.kit_id} again, use its verified model folder. Add --model if needed.\n  ${back()}`;
    case "switched":
      return [
        `Updated run ${u.run_id}: kit ${u.previous!.kit_id} -> ${u.current.kit_id} (${REASON_WORDS[u.newest!.reason]}${gainWords(u.newest!.gain)}).`,
        ...resultLines(),
        ...(u.warm === "skipped_gpu_busy" ? [`  It was not warmed: a GPU it would run on is in use (it may be serving). Warm it once, on a GPU that is not in use: ${warmLine(u)}`] : []),
        ...(u.share_lines ? [`  Other users of this machine could read the kit before, and cannot read this one. If your engine runs as another user, run this before its restart:`, ...u.share_lines.map((l) => `    ${l}`)] : []),
        `  ${restart}:`,
        `  ${serve}`,
        `  Use the previous kit's verified model folder. Add --model if needed.`,
        `  One step back: ${back()}`,
        `  Nothing was deleted: kit ${u.previous!.kit_id} stays in ${q(u.previous!.dir)}.`,
      ].join("\n");
  }
}

const NEW_MODEL = "The model has a newer version. This kit is for the one it was made for.";

/** The selected kit can change during update. Use the signed copy named by the result, never the listing or --model. */
async function modelUpdate(result: Result, io: Io, d: KitDeps): Promise<Result> {
  const data = result.data as Pick<Updated, "run_id" | "current" | "kit_note">;
  if (data.kit_note || io.signal?.aborted || /^(1|on|yes|true)$/i.test((d.env ?? process.env).HF_HUB_OFFLINE ?? "")) return result;
  try {
    const opened = await openAnyKit(data.current.dir, d.keys ?? KIT_KEYS);
    const { manifest } = opened.step ?? opened.kit;
    if (manifest.kit_id !== data.current.kit_id || manifest.run_id !== data.run_id) return result;
    const model = opened.step ? opened.step.step.model : opened.kit.uk.private_model ? null : opened.kit.uk.model;
    if (!model?.revision || ownModel(model) || /^0+$/.test(model.revision)) return result;
    // A single anonymous request for the default branch. Never follow a redirect or use the CLI's authenticated client.
    const timeout = AbortSignal.timeout(2500), signal = io.signal ? AbortSignal.any([io.signal, timeout]) : timeout;
    const response = await (d.modelFetch ?? fetch)(`https://huggingface.co/api/models/${model.repo}?expand=sha&expand=private`,
      { signal, credentials: "omit", redirect: "error" });
    if (!response.ok || !response.body || Number(response.headers.get("content-length")) > 8192) {
      await response.body?.cancel();
      return result;
    }
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 8192) { await reader.cancel(); return result; }
      chunks.push(value);
    }
    const head = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { sha?: unknown; private?: unknown };
    if (head.private !== false || typeof head.sha !== "string" || !/^[0-9a-f]{40}$/.test(head.sha) || /^0+$/.test(head.sha) || head.sha === model.revision) return result;
    // The kit names the card as the driver does. That name need not be a catalog type.
    const check = nextStep(["check"], { name: "model", value: model.repo }, { revision: head.sha, gpu: "here" });
    check.argv[0] = "rightnow";
    // This is a separate choice. Leave next, the kit selection and every approval for the kit update alone.
    return { ...result, data: { ...data, model_update: NEW_MODEL, model_check: check }, text: `${result.text}\n${NEW_MODEL}\n  ${nextLine(check)}` };
  } catch { return result; } // The model lookup is optional even after a successful switch.
}

/**
 * `rightnow update`. The CLI's own takes no deps: the pinned keys, the signed-in session and this machine. Tests make the
 * same command with their own key, session and machine, as kitPullCommand does (there is no setting that adds a key).
 */
export function updateCommand(d: KitDeps = {}): Command {
  return {
    words: ["update"],
    summary: "Download the newest kit beside the current one, check it and switch after verification. Use --check first. It changes no kit and runs no verification. Use idle GPUs. Warm before verification, except private kits verify first and step kits skip warmup. Even with --no-verify, require a pass on the same model folder. Measurements and error codes stay here unless you add --post. While data.state is verifying, read data.new_kit.dir with kit verify --last --json. Keep the same model. Continuing update can switch kits. --detach runs verification in the background. A selected kit can return up_to_date with data.verify. A recorded previous kit remains available for --back. For data.kit_kind step, the terminal runs the kit's check before switching. With --json, --detach or --no-verify, data.state needs_check gives that check in next. Use data.finish only after verified.",
    params: [
      { name: "dir", type: "string", positional: true, required: true, description: "The kit folder you serve (kit-<id>), or the folder that holds it (its kit home)." },
      { name: "model", type: "string", description: "Local weights folder for warm and verify. Defaults to RIGHTNOW_MODEL_DIR, then MODEL. Never sent." },
      { name: "check", type: "boolean", description: "Look for updates without downloading or changing anything. For an older kit folder, data.current is the kit inspected and data.home_selection the selected pair. Stop on data.update_blocked. Check the selected kit if prompted. On Linux check hardware before suggesting Serve. Elsewhere data.serve is empty and data.runs_here is false." },
      { name: "offline", type: "boolean", mcp: false, description: "Read the local kit only. Skip both the run and the public model lookup on Hugging Face." },
      { name: "back", type: "boolean", description: "Restore the previous selection locally. Give --expect-previous and the exact current folder to avoid repeating the swap. Use --model with the previous kit's verified folder. Running processes and ports stay unchanged. If the GPU is unknown, optimized kits require the exact verified selection. Check GPUs before serving. Private kits need their own pass on that model folder." },
      { name: "expect-previous", type: "string", description: "With --back, restore only this previous kit ID. Give the exact current kit folder as dir. If either selection changed, nothing is switched." },
      { name: "expect-kit", type: "string", description: "Take only this kit ID from the exact current kit folder. After --check, show the person the offer. Use data.take unchanged only with approval. Never repeat an update to check progress." },
      { name: "from-selection", type: "string", description: "Local reference from data.take. Keep it with --expect-kit and the original folders and choices. A changed selection needs a fresh check." },
      { name: "from-offer", type: "string", description: "Keep this local reference with --from-selection. It checks the listed offer and any signed kit already in the folder. New files are checked before use." },
      { name: "retry-check", type: "boolean", description: "After a failed or interrupted update, review the original result. Only with fresh approval for GPU use, run data.retry_check unchanged. It starts a new local check of the same installed kit. It never sends a report or switches kits." },
      { name: "finish-update", type: "string", description: "After verification passes and you approve the switch, use data.finish unchanged. It checks access and selects only the original kit and model. It cannot start another check or send a report. For progress use kit verify --last." },
      { name: "no-verify", type: "boolean", description: SKIP_VERIFY_HELP + " The warm step can still run. Busy GPUs skip it. Unread GPU use blocks startup with gpu_unread unless you use --allow-unread-gpus. A private kit must pass before warming." },
      { name: "no-send", type: "boolean", description: "The default: error reports and verification numbers stay here. The requested check or download still runs. Not with --post. An earlier verification can still finish sending." },
      { name: "post", type: "boolean", description: "Send new measurements (rightnow-verify.v1) to the run. For a refused kit or crashed check, send the error code." },
      { name: "detach", type: "boolean", description: "Linux only. Warm if needed, then verify in the background. Returns data.state verifying. Private kits warm after a pass and before switching. Read progress and reporting choice with kit verify --last on the new folder. Continuing update can switch kits. MCP always verifies in the background." },
      { name: "background-warm", type: "boolean", description: "With --check, prepare warming and verification in the background, also after a disconnect. Review the returned command first. Public kits warm then verify. Private kits verify before warming and switching." },
      ALLOW_UNREAD_PARAM,
      SHARED_PARAM,
    ],
    booleans: ["check", "offline", "back", "no-verify", "no-send", "post", "detach", "background-warm", "retry-check", ALLOW_UNREAD_PARAM.name, SHARED_PARAM.name],
    readOnly: false,
    changesMachine: true,
    async run(p, io) {
      only(p, ["model", "check", "offline", "back", "expect-previous", "expect-kit", "from-selection", "from-offer", "finish-update", "retry-check", "no-verify", "no-send", "post", "detach", "background-warm", ALLOW_UNREAD_PARAM.name, SHARED_PARAM.name]);
      // Someone looking to update the CLI itself also needs to know how that differs from a kit update.
      if (p.words[1] === undefined) {
        if (str(p, "expect-previous") !== undefined || bool(p, "back")) {
          throw usage(p.flags.has("expect-previous") ? "With --expect-previous, name the exact current kit folder." : "Name the current kit folder to restore the previous kit.",
            rollbackHint(bool(p, "no-send")));
        }
        throw usage("Name the kit folder you serve.", `Like this: rightnow update --check${bool(p, "no-send") ? " --no-send" : ""} --model MODEL_DIR KIT_DIR\n${upgradeAdvice()}`);
      }
      const o: UpdateOptions = { model: str(p, "model"), check: bool(p, "check"), back: bool(p, "back"),
        expectPrevious: str(p, "expect-previous"), expectKit: str(p, "expect-kit"), fromSelection: str(p, "from-selection"), fromOffer: str(p, "from-offer"),
        finishUpdate: str(p, "finish-update"), retryCheck: bool(p, "retry-check"), verify: !bool(p, "no-verify"), post: bool(p, "post"), noSend: bool(p, "no-send"),
        allowUnread: bool(p, ALLOW_UNREAD_PARAM.name), detach: bool(p, "detach"), backgroundWarm: bool(p, "background-warm"), shared: bool(p, SHARED_PARAM.name) };
      if (o.check && o.back) throw usage("--check and --back do not go together.");
      if (o.post && !o.verify) throw usage("--post sends the verify's numbers, so it needs the verify (drop --no-verify).");
      if (o.detach && !o.verify) throw usage("--detach runs the new kit's verify in the background, so it needs the verify (drop --no-verify).");
      const dir = positional(p, 1, "kit folder");
      if (bool(p, "offline") && !o.back) {
        only(p, ["check", "offline", "model", "no-send", "no-verify"]);
        const local = await openAnyKit(locate(dir).current, d.keys ?? KIT_KEYS), kit = local.step ?? local.kit;
        return { command: "update", data: { state: "offline", run_id: kit.manifest.run_id, current: { kit_id: kit.manifest.kit_id, dir: kit.dir }, serve: [] },
          text: `Kit ${kit.manifest.kit_id} is here. Offline, no updates were checked.` };
      }
      return kitOpensOnce(async () => {
        const finish = (r: Result) => o.back ? r : modelUpdate(r, io, d);
        // A step kit has a short road of its own. Loaded here: it reads this file's names, so a static import would be a cycle.
        if (await openStep(dir, d.keys ?? KIT_KEYS)) return finish(await (await import("./step-update.ts")).updateStep(dir, { ...o, noSend: !o.post }, io, d));
        const { data: u, selected, prior, reportChoice, environmentNotice } = await runUpdate(dir, o, io, d);
        // The local kit can lack a serve line. Keep the person's target for a newer kit.
        const model = modelInput(o.model, d.env ?? process.env)?.value;
        const target = o.check && u.fits ? { dir: resolve(pathArg(dir)), model: model ? resolve(pathArg(model)) : undefined } : undefined;
        const next = updateNext(u, { detach: o.detach === true, json: io.json, noSend: !o.post }).filter(n => allowedNext(o, n));
        const description = updateText({ ...u, reportChoice, environmentNotice }, o.verify, o.detach === true, !o.post, target);
        const previous = prior ? ` It records kit ${prior} as the previous selection.` : "";
        const text = selected ? `The home still names kit ${selected}.${previous}\n${description}` : description;
        // The pending model belongs to the new kit. The home still selects the old one.
        // Keep the polling target in next without offering that pair to a process manager.
        const data = u.state === "verifying" ? { ...u, serve: [], serve_env: undefined } : u;
        // Numbers that did not arrive are sent again only by a person's yes, as kit verify offers it.
        const send = next.find(carriesYes);
        return finish({ command: "update", data, text, ...(next.length ? { next } : {}), ...(send && { ifYes: send }) });
      });
    },
  };
}

export const UPDATE_COMMAND: Command = updateCommand();
