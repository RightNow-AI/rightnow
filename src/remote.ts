import { linkNotice, linkReview, runNotice, runReview } from "./start-review.ts";
import { hostedStart, newStartAttempt, pendingStart, readRegisteredStart, registeredStart, startAskDigest, startRef, stoppedBeforeStart, validStartAttempt, type StartRead } from "./start-return.ts";
import { activeProfile } from "./profiles/context.ts";
import { RESUME_PARAMS, resumableRead, saveConfirmedRun } from "./profiles/run-resume.ts";
import { spawn } from "node:child_process";
import { LOGIN_DETAILS } from "./agent/text.ts";
import { createHash } from "node:crypto";
import { atLoad, requestLoad } from "./core/load.ts";
import { existsSync, statfsSync } from "node:fs";
import { freemem, homedir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { actionAdvice, apiBase, call, mayHaveReached, repeatKey, requestClosed, startStop, startStopError, startStopHint, startStopMeaning, startUrlOf, unreadable4xx, upgradeAdvice, utcTime, type StartStop } from "./api/client.ts";
import { BrowserEnded, ParRefused, REQUEST_ID, REQUEST_WINDOW_S, browserLines, browserHere, openBrowser, openRunPage, requestWindow, startBrowser, type BrowserOutcome, type BrowserWait } from "./auth/browser.ts";
import { END_SESSION_URL, ERRORS, retrySafe, START_CLOSED } from "./core/codes.ts";
import { signIn } from "./core/human.ts";
import type { Env } from "./auth/session.ts";
import type { BrowserPending } from "./auth/store.ts";
import { defaultLabel, holdsOrderScope, LABEL, loginRetry, pendingHere, PLAIN_SCOPE, poll, signInEnded, spentHere, start, type LoginChoice, type Polled, type SignInScope } from "./auth/login.ts";
import { authed, clean, current, endedSignIn, endOnServer, isKitKey, kitKeyOnly, kitKeySet, refusedPair, REQUEST_SCOPE, revokeResult, settleLegacy, signOut, type Admit, type Session } from "./auth/session.ts";
import { bodySha, checkQuestion, companyWords, startQuestion } from "./ask-first.ts";
import { look, lookResult } from "./look.ts";
import { agentShell, hostLabel } from "./core/agent.ts";
import { checkedWorkspaceId, checkRunPage, downloadCommand, expectedRunRevision, expectedWorkspace, matchesRunModel, observedSettings, orderFollowups, pinOf, readCommand, readFlags, readPosition, readWorkspaceId, rememberPosition, rememberRead, rememberSettings, resolvedRevision, scopedRead, selectedRunModel, DOWNLOAD_WORKSPACE_PARAMS, READ_WORKSPACE_PARAMS, SLUG, type RunScope } from "./core/read-workspace.ts";
import { countWords, loadToday, offerAnswers, offerOf, orderToday, severalToday, stopToday, type Offer, type Stop } from "./offer.ts";
import { asNamed, clauseOf, exactFact, exactStep, whyExact, type WhyExact } from "./why-exact.ts";
import { hasRunDetail, runSettings as compareRunSettings } from "./core/run-settings.ts";
import { fitWords, askFlags, atMostCents, atMostData, candidatesOf, candidateWords, PLACES, placeRows, readPlaces, wayWords, type Place, MAX_ORDER_CHOICES, NOT_YET, NOT_YET_REPOSITORY, notYetNext, notYetWords, oneJobAsk, oneJobRows, orderBody, RANGE_ONLY, outputAdvice, readCandidates, readQuote, readRunOneJob, runOneJobLines, TARGET_MS_MAX, targetOf, type Candidate, type RunOneJob, type Target, targetWords } from "./one-job.ts";
import { keychainUnread, store } from "./auth/store.ts";
import { processStartedMs } from "./auth/winsec.ts";
import type { Command } from "./commands.ts";
import { bool, KIT_RUN_SELECTION_HINT, num, only, req, requireRunSelection, RUN_PLACEHOLDER, RUN_SELECTION_HINT, STATUS_SELECTION_HINT, str, type Parsed } from "./core/args.ts";
import { blocksRetry, CliError, EXIT, isRunMismatch, OPTIMIZATIONS_PAGE, runPage, usage, type ExitName } from "./core/errors.ts";
import { pathArg, positional } from "./core/files.ts";
import { approveInBrowser, approveTerminal, orderPage, pay, runUntilDone, startPageSay, suppliedOrderPage, type OwnerPress } from "./core/human.ts";
import { isModelId } from "./machine/hf.ts";
import { readGpus, type Gpu } from "./machine/doctor.ts";
import { approveLines, awayLine, BEFORE_START, event, fitHint, fmt, humanLines, humanLoginLine, humanWaitLine, MCP_CALL_WAIT_S, nextLine, nextStep, personHint, selfArgv, table, terminalWidth, type Human, type Io, type Next, type Result } from "./core/output.ts";
import { colourOn, dimLine, marks, paintLines, rows } from "./core/style.ts";
import { createHome, readHome } from "./kit/home.ts";
import { ID } from "./kit/manifest.ts";
import { checkExpectedKit, downloadEvents, EXPECT_KIT_PARAM, gpuNamed, pullKit, reuseOrPull, shareLines, SHARED_PARAM, type Pulled } from "./kit/pull.ts";
import { stopPressed, includedReady, noIncludedConflict, separateKitSale } from "./kit/delivery.ts";
import { nowUtc } from "./trace/trace.ts";
import { liveLine, type LiveLine, type LiveTerminal, type Ticker } from "./core/live.ts";
import { monoOf, realClock, sleep, type WaitClock } from "./core/clock.ts";
import type { Answer, Call } from "./api/client.ts";
import { backLine, logsStep, lostLine, pageFrom, passing, restartLine, trackAttempts, RECONNECT_FIRST_MS, RECONNECT_GIVE_UP_MS, RECONNECT_MAX_MS, RUN_STAGES, RUN_STATUSES, RUN_STEPS, type RunEvent } from "./logs/logs.ts";
import { bestRows, END_NAMES, FAILED_END_REASONS, LIVE_NO_GAIN_WHY, liveEnd, noGainWords, orderEnd, OUTPUTS_IDENTICAL, OUTPUTS_TINY, readBest, readEndName, readRunLive, runLiveLines, stagePhrase, withIdenticalMeans, type EndName, type LiveBest, type RunLive } from "./run-live.ts";
import { isQuestionId, questionSay, questionWords, readLastQuestion, readQuestion, type LastQuestion, type RunQuestion } from "./run-question.ts";
import { endWords, readAgentEnd, readAgentGain, readCannotStart, type AgentEnd, type AgentGain, type CannotStart } from "./run-agent.ts";
import { skillInPlace, skillOlder, SKILL_DIFF, type InstalledSkill } from "./setup/agent.ts";

export { runUntilDone };

/**
 * The commands that talk to RightNow (contracts/cli-api.md). Each sends only what its contract names: no host name,
 * address, serial or environment value. Server text shown in a terminal is cleaned of control characters, and only
 * the members named here are read from an answer: nothing else the server sends reaches a terminal or an agent.
 */

function runId(p: Parsed, at: number): string {
  const id = positional(p, at, "run id");
  const hint = kitKeySet(process.env) ? KIT_RUN_SELECTION_HINT : p.flags.has("status-only") ? STATUS_SELECTION_HINT : undefined;
  requireRunSelection(id, hint);
  if (!ID.test(id)) throw usage("That is not a run id.", hint ?? (scopedRead() ? RUN_SELECTION_HINT : "Run `rightnow runs --json` for your runs (data.items[].id)."));
  return id;
}

const s = (v: unknown, max = 80) => (typeof v === "string" ? clean(v, max) : null);
/** `rightnow runs` shows RUNS_DEFAULT matches unless --limit asks for more, up to one server page. */
const RUNS_DEFAULT = 50;
const RUNS_MAX = 100;
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * A request that changes something on RightNow (an order, a withdraw), from a call that may be stopped
 * from outside (an MCP cancel sets io.signal). The sign-in is refreshed first, and that refresh is never cut: it rotates
 * the pair. Each send goes only while the call still runs: the first one, and the one sent again after RightNow refused
 * the token and the pair was renewed or taken up from another process (authed). A call cancelled meanwhile sends nothing
 * more. Once sent, a request is never cut either.
 */
async function sendUnlessStopped<T>(session: Session, io: Io, c: Omit<Call, "token" | "signal" | "beforeSend">,
  { sameSignIn }: { sameSignIn?: () => void } = {}): Promise<Answer<T>> {
  const go = (): void => {
    if (!io.signal?.aborted) return;
    throw new CliError("call_cancelled", "The call was cancelled before its request was sent. Nothing was sent.", "stopped", ERRORS.call_cancelled.next);
  };
  // A call already cancelled starts no refresh either.
  go();
  return authed<T>(session, c, () => {
    go();
    sameSignIn?.();
    // Leave credential renewal alone. Only a write that has reached the send
    // boundary can be outstanding when an interrupt arrives.
    if (c.method === "POST" && c.path === "/optimizations") io.order = "submitting";
  });
}

// "waiting": the run has not started measuring yet (requested, quoted, being checked or queued for its GPU).
// verified: the kit passed its own verify on the customer's machine (once 2.0.0 is the oldest release answered).
// stopped, cancelled and ended: a run that ended before a result, by its own word, once RightNow sends it (until then
// such a run reads failed, and endedKind() reads which end it was from its reason, its step and its end facts: endFacts).
const STATES = ["waiting", "measuring", "provisional", "confirmed", "verified", "no_gain", "failed", "stopped", "cancelled", "ended"] as const;
const KIT_STATES = ["locked", "payment_pending", "ready"] as const;
// Who a run waits on before it measures (the API's waiting_on, 2.1.1): RightNow's quote or review, the owner's payment,
// a GPU to start on, or nothing.
const WAITING_ON = ["quote", "review", "payment", "start", "none"] as const;
type WaitingOn = (typeof WAITING_ON)[number] | "unknown" | null;
const waitingOn = (v: unknown): WaitingOn => (v === undefined || v === null ? null : word(v, WAITING_ON));
const word = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" => (list.includes(v as T) ? (v as T) : "unknown");

// The next step of an order or a run (2.2.0): one closed code, who it waits on, and by when (UTC). Any other code or
// who reads "unknown", a time that is not a real UTC one reads null, and no step at all reads null.
const STEP_CODES = ["approve_terminal", "quote_by_hand", "add_funds", "cannot_run", "pay_run", "start_run", "quote_ended", "in_review", "queued", "held", "measuring", "settling", "kit_clearing", "kit_locked", "sale_not_open", "buy_kit", "pull_kit", "verify_kit", "check_below", "done", "no_kit", "ended"] as const;
type StepCode = (typeof STEP_CODES)[number];
const STEP_WHO = ["owner", "us", "timer", "customer", "nobody"] as const;
type StepWho = (typeof STEP_WHO)[number];
/** `ending`: this hold ends the run at until_utc and its payment returns. Present only when RightNow says so. */
export type Step = { code: StepCode | "unknown"; who: StepWho | "unknown"; until_utc: string | null; ending?: true } | null;
// Who each step waits on, the API's own table: a step sent as its bare code (POST /check answers one) reads its who here.
const STEP_WHO_OF: Readonly<Record<StepCode, StepWho>> = {
  approve_terminal: "owner", quote_by_hand: "us", add_funds: "owner", cannot_run: "nobody", pay_run: "owner", start_run: "owner",
  quote_ended: "timer", in_review: "us", queued: "us", held: "us", measuring: "timer", settling: "us", kit_clearing: "timer",
  kit_locked: "owner", sale_not_open: "us", buy_kit: "customer", pull_kit: "customer", verify_kit: "customer", check_below: "customer", done: "nobody", no_kit: "nobody", ended: "nobody",
};
const readStep = (v: unknown): Step => {
  if (typeof v === "string") {
    const code = word(v, STEP_CODES);
    return { code, who: code === "unknown" ? "unknown" : STEP_WHO_OF[code], until_utc: null };
  }
  if (v === null || v === undefined || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return { code: word(o.code, STEP_CODES), who: word(o.who, STEP_WHO), until_utc: utcTime(o.until_utc),
    ...(o.code === "held" && o.ending === true ? { ending: true as const } : {}) };
};
// Why an order the workspace withdrew or RightNow declined ended (2.2.0), as closed words only.
const WITHDRAWN_REASONS = ["person", "replaced", "quote_lapsed", "unquoted_lapsed"] as const;
const DECLINED_REASONS = ["not_supported", "gpu_unavailable", "model_unreadable", "operator"] as const;

// ---- an order asked from this terminal (POST /optimizations, 2.1.1): what the console's order form takes, checked here
// so a typo never reaches RightNow, and the order's answer as closed words, numbers and RightNow's own run page.
const GPU_KIND = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const ENGINE = /^[a-z][a-z0-9_-]{0,23}$/;
const ENGINE_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;
// Run review compares these values with the requested runtime. A truncated prefix is never an identity.
// "?" is the existing replacement for unreadable text and cannot be requested as a name or version.
const runtimeField = (v: unknown, max: number) => typeof v === "string" && v.length > max ? "?" : s(v, max);
// A preference as a word: which ones RightNow offers is the catalog's to say (GET /catalog preferences), never a list
// held here. A word it does not offer is its own refusal (preference_not_offered, or a goal it does not take: not_yet),
// with nothing asked or stored, so the CLI never offers a goal the server refuses.
const PREFERENCE_WORD = /^[a-z][a-z0-9_]{0,31}$/;
const ORDER_STATES = ["requested", "quoted", "declined"] as const;
// Why no run can take an order (the road's closed words), on a check and on an order declined at its ask; private_model
// is the ask's own refusal of a private model. Any other word reads "unknown".
const CANNOT_RUN_WHY = ["engine_card", "engine_other", "gated_model", "not_a_text_model", "weights_do_not_fit", "listing_files", "custom_code", "second_model",
  "config_path", "gpus_do_not_split", "gpu_count_off_road", "params_over_limit", "private_model", "weights_gguf_only",
  "weights_pickle_only"] as const;
// Each of those words as a person reads it, on a check's reach row and an order's declined row. The JSON keeps the code.
type FileReason = "weights_format" | "listing_paths";
function fileReason(word: string | null | undefined, why: unknown): why is FileReason {
  return word === "pickle_weights" && (why === "weights_format" || why === "listing_paths");
}

const CANNOT_RUN_WORDS: Readonly<Record<(typeof CANNOT_RUN_WHY)[number] | FileReason, string>> = {
  weights_format: "a run needs .safetensors weights, and we found none here",
  listing_paths: "the file paths did not pass the check. Choose another revision or model",
  engine_card: "this run needs another GPU type",
  engine_other: notYetWords("engine_not_offered"),
  gated_model: "the model is gated on Hugging Face",
  private_model: notYetWords("internal"),
  not_a_text_model: `${notYetWords("not_text")}. Name ${NOT_YET_REPOSITORY.not_text}`,
  weights_do_not_fit: "this model's weights do not fit on these GPUs",
  listing_files: notYetWords("pickle_weights"),
  custom_code: "this model needs its own Python code, and a run loads no code from a repository",
  // The same facts and step as the not_yet words, so a cannot-run row and a not-yet row say one thing.
  second_model: `${notYetWords("second_model")}. Name ${NOT_YET_REPOSITORY.second_model}`,
  config_path: `${notYetWords("config_path")}. Name ${NOT_YET_REPOSITORY.config_path}`,
  gpus_do_not_split: "it does not split across this many GPUs",
  gpu_count_off_road: "this run needs another number of GPUs",
  params_over_limit: "it is larger than this run takes",
  // A cannot-run row prints no Next line, so its words carry the step too.
  weights_gguf_only: `${notYetWords("weights_gguf_only")}. Name ${NOT_YET_REPOSITORY.weights_gguf_only}`,
  weights_pickle_only: `${notYetWords("weights_pickle_only")}. Name ${NOT_YET_REPOSITORY.weights_pickle_only}`,
};
/** engine_card covers the engine too. Only an ask that named one can have met that, so only it says so. */
const cannotRunWords = (why: Exclude<CheckData["why"], null | "unknown">, engine: unknown): string =>
  why === "engine_card" && engine != null ? "this run needs another GPU type or engine" : CANNOT_RUN_WORDS[why];

/** The one step after such a fact, in the words the dashboard and the mails say too (kernel-words.v2, engine_refusals_1222). */
const CANNOT_RUN_STEP: Partial<Readonly<Record<string, string>>> = {
  engine_card: "Choose another GPU type.",
  weights_do_not_fit: "Choose more GPU memory or a smaller model.",
  gpus_do_not_split: "Choose another count.",
  gpu_count_off_road: "Choose another count.",
  custom_code: "Choose another model.",
};
// The cannot-run words another GPU count may answer differently: a check that meets one names the count to try.
const OTHER_COUNT_WHY: readonly string[] = ["weights_do_not_fit", "gpus_do_not_split", "gpu_count_off_road"];
// Why a stored order carries no quote yet: a request in the largest sizes (quoted on its run page), or (engine_cannot_run) never.
const UNQUOTED = ["prices_unpublished", "size_unreadable", "gpu_unlisted", "band_unpriced", "engine_cannot_run", "engine_by_hand"] as const;
const GAIN_STATES = ["measured", "none_yet"] as const;

// ---- the GPU types and counts a run can be asked on (GET /catalog, 2.2.0): RightNow's one catalog, the same object the
// console's form draws, so this CLI holds no GPU list of its own. Only GPU types, counts, preferences and output limits are
// read: GPU kinds and makers by pattern, preferences as closed words, whole numbers in range. Anything else (a model list,
// an architecture) is dropped, never shown. A GPU's name is its kind in capitals (b200 is B200): the API's own name is
// never read.
const MAKER = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const MAX_GPUS = 64;

type CatalogGpu = { kind: string; name: string; vendor: string | null; counts: number[]; places?: Place["where"][]; memory_gb?: number;
  /** The counts a run on RightNow's GPUs can start with today. Beside places, counts says only which ones have a total. */
  open_counts?: number[] };
type VendorClaim = Pick<CatalogGpu, "kind" | "vendor">;
export const CATALOG_OUTPUTS = ["identical", "near_identical"] as const;
type OutputLimit = { outputs: (typeof CATALOG_OUTPUTS)[number]; max_load: number | null };

export interface Catalog {
  gpus: CatalogGpu[];
  preferences: string[];
  /** Absent on older servers. Null is an unreadable list and stays local. */
  outputs?: OutputLimit[] | null;
  /** For local matching only. A named but unrecognized vendor cannot match. */
  readonly suppliedVendors?: readonly VendorClaim[];
}

const gpuCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_GPUS;
const countsOf = (v: unknown): number[] => [...new Set((Array.isArray(v) ? v : []).filter(gpuCount))].sort((a, b) => a - b);
const kindOf = (v: unknown): string | null => (typeof v === "string" && GPU_KIND.test(v) ? v : null);
const objects = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x));

// A partial list could turn an unknown option into an apparent refusal.
// Never substitute the legacy overall maximum for a per-output limit.
function outputLimits(value: unknown): OutputLimit[] | null {
  if (!Array.isArray(value) || value.length > CATALOG_OUTPUTS.length) return null;
  const limits: OutputLimit[] = [];
  for (const row of value) {
    const raw = obj(row);
    const outputs = CATALOG_OUTPUTS.find(o => o === raw.outputs);
    const max_load = raw.max_load;
    if (!outputs || limits.some(o => o.outputs === outputs)) return null;
    if (max_load !== null && (typeof max_load !== "number" || !Number.isInteger(max_load) || max_load < 1 || max_load > 256)) return null;
    limits.push({ outputs, max_load });
  }
  return limits;
}

export function readCatalog(v: unknown): Catalog {
  const o = objects([v])[0] ?? {};
  const gpus: CatalogGpu[] = [];
  const suppliedVendors: VendorClaim[] = [];
  for (const g of objects(o.gpus)) {
    const kind = kindOf(g.kind);
    if (kind === null) continue;
    const vendor = typeof g.vendor === "string" && MAKER.test(g.vendor) ? g.vendor : null;
    // Keep all supplied constraints, even when a duplicate or its counts would hide the row.
    if (g.vendor != null) suppliedVendors.push({ kind, vendor });
    const counts = countsOf(g.counts);
    if (counts.length === 0 || gpus.some((x) => x.kind === kind)) continue;
    // Where a run on this GPU can happen at all. Absent on an older server.
    const places = Array.isArray(g.places) ? PLACES.filter(p => (g.places as unknown[]).includes(p)) : [];
    const memory = typeof g.memory_gb === "number" && g.memory_gb > 0 && g.memory_gb <= 1e5 ? g.memory_gb : null;
    gpus.push({ kind, name: kind.toUpperCase(), vendor, counts, ...(places.length && { places }), ...(memory !== null && { memory_gb: memory }), ...(Array.isArray(g.open_counts) && { open_counts: countsOf(g.open_counts) }) });
  }
  const offered = Array.isArray(o.preferences) ? o.preferences : [];
  return { gpus, preferences: [...new Set(offered.filter((p): p is string => typeof p === "string" && PREFERENCE_WORD.test(p)))].slice(0, 16),
    ...(o.outputs !== undefined && { outputs: outputLimits(o.outputs) }), suppliedVendors };
}

async function readCatalogOf(session: Session, signal?: AbortSignal, help?: Pick<Call, "retry" | "timeoutMs" | "beforeSend">): Promise<Catalog> {
  const verified = activeProfile() ? session.creds : undefined;
  const r = await authed<unknown>(session, { method: "GET", path: "/catalog", ...(signal && { signal }), ...help }, verified && (() => {
    if (session.creds !== verified) throw new CliError("workspace_unverified", "The sign-in changed after the workspace check.", "auth", ERRORS.workspace_unverified.next);
  }));
  return readCatalog(r.body);
}

const CATALOG_NEXT = (): Next => nextStep(["catalog"], null);

/**
 * This machine's GPU as a GPU type, in RightNow's shape for one: its name as doctor reads it, in lower case, the vendor's
 * word dropped, every other character turned to "-". Never use a clipped prefix. NVIDIA T4 reads t4, AMD Instinct MI355X reads
 * instinct-mi355x. Longer labels can still be used to look up a whole catalog kind.
 */
function deviceLabel(name: string): string {
  return name.toLowerCase().replace(/^\s*(?:nvidia|amd)\s+/, "").replace(/[^a-z0-9_-]+/g, "-").replace(/-+/g, "-").replace(/^[-_]+/, "").replace(/-+$/, "");
}

export function deviceKind(name: string): string | null {
  return kindOf(deviceLabel(name));
}

// A catalog kind must have a separate word in the device name for each part, including repeats.
function matchesParts(parts: string[], words: string[]): boolean {
  const remaining = [...words];
  return parts.length > 0 && parts.every((part) => {
    const index = remaining.indexOf(part);
    if (index < 0) return false;
    remaining.splice(index, 1);
    return true;
  });
}

/**
 * --gpu here: the GPU type and count this machine reads (rightnow doctor). A type of RightNow's catalog is named when
 * every part of its name (a100-80gb reads A100 and 80GB) is a whole word of the device's name, the one with the most parts
 * when several match. With no such type, two that read equally well, or no catalog to read (a sign-in that may not read
 * it), the device's own kind is sent (deviceKind), and RightNow's own answer says whether a run starts on it. The CLI
 * holds no card list. Ask for an explicit choice when a full name contradicts the catalog, the machine is mixed or
 * its name would be truncated.
 */
export function gpuHere(c: Catalog | null, gpu: Gpu | null): { kind: string; count: number; device: string } {
  if (gpu === null) {
    throw new CliError("no_gpu", "No GPU was read on this machine, so --gpu here has nothing to name.", "machine",
      "Nothing was asked. Name the GPU type with --gpu, or run this on the machine with the GPUs.", { next: [CATALOG_NEXT()] });
  }
  if (gpu.mixed === true) throw usage("GPU types or memory differ on this machine, so --gpu here cannot pick one.", "Choose the GPU type and count with --gpu KIND --count N.");
  if (gpu.name === "unknown") throw usage("--gpu here could not read the full GPU name.", "Choose the GPU type and count with --gpu KIND --count N.");
  const label = deviceLabel(gpu.name);
  const words = label.split(/[_-]+/u).filter(Boolean);
  const claims = c?.suppliedVendors ?? c?.gpus.filter((g) => g.vendor !== null) ?? [];
  const conflicts = new Set(claims.filter((g) => g.vendor !== gpu.vendor).map((g) => g.kind));
  const hits = (c?.gpus ?? [])
    .filter((g) => !conflicts.has(g.kind))
    .map((g) => ({ kind: g.kind, parts: g.kind.split(/[_-]+/u).filter(Boolean) }))
    .filter((h) => matchesParts(h.parts, words));
  const most = Math.max(0, ...hits.map((h) => h.parts.length));
  const best = hits.filter((h) => h.parts.length === most);
  const kind = best.length === 1 ? best[0]!.kind : kindOf(label);
  // A shorter matching word cannot override an explicit conflict on the full device name.
  if (kind === null || conflicts.has(label)) {
    throw usage("--gpu here could not identify a single matching GPU type.", "Choose the GPU type and count with --gpu KIND --count N.");
  }
  return { kind, count: gpu.count, device: gpu.name };
}

/**
 * Turns --gpu here into this machine's type (and its count unless --count names one), in place, before the ask is read.
 * Only the GPUs are read, with their own tool, while the catalog is asked: the engine has nothing to say about them.
 * A sign-in that may not read the catalog reads it as none: the device's own kind goes out.
 */
export async function resolveGpuHere(p: Parsed, session: Session, read: () => Promise<Gpu | null> = async () => (await readGpus()).gpu, signal?: AbortSignal): Promise<string | null> {
  if (p.flags.get("gpu") !== "here") return null;
  const [catalog, gpu] = await Promise.all([
    readCatalogOf(session, signal).catch((e: unknown) => {
      if (e instanceof CliError && e.code === "insufficient_scope") return null;
      throw e;
    }),
    read(),
  ]);
  const found = gpuHere(catalog, gpu);
  // A GPU that no list of RightNow's holds is asked about as it is: a run on the person's own GPUs needs no rent of it.
  if (gpu && catalog?.gpus.some(g => g.places) && !catalog.gpus.some(g => g.kind === found.kind)) {
    const plain = (x: string) => x.replace(/[^A-Za-z0-9 ._+-]/g, " ").replace(/ +/g, " ").trim().slice(0, 64);
    OWN_MACHINE.set(p, { maker: plain(gpu.vendor), name: plain(gpu.name), count: gpu.count, memory_gb: gpu.memory_gb, ...roomHere() });
  }
  p.flags.set("gpu", p.flags.has("count") ? found.kind : `${found.kind}:${found.count}`);
  return `This machine: ${found.count} x ${found.device}.`;
}

/** The GPU of this machine as `--gpu here` read it, for a check of a GPU that is in no list. Its name goes nowhere else. */
interface OwnMachine { maker: string; name: string; count: number; memory_gb: number; host_gb?: number; disk_gb?: number }
const OWN_MACHINE = new WeakMap<Parsed, OwnMachine>();
/** Free memory of the computer and free disk below the home folder, in whole GB: whether weights could wait there. Left out when not read. */
function roomHere(): Pick<OwnMachine, "host_gb" | "disk_gb"> {
  const gb = (bytes: number) => Math.floor(bytes / 1e9), host = gb(freemem());
  let disk = 0;
  try { const d = statfsSync(homedir()); disk = gb(d.bavail * d.bsize); } catch { /* not read */ }
  return { ...(host > 0 && { host_gb: host }), ...(disk > 0 && { disk_gb: disk }) };
}
export const ownMachineOf = (p: Parsed) => OWN_MACHINE.get(p);

function outputLines(limits: Catalog["outputs"]): string[] {
  if (limits === undefined) return [];
  if (limits === null) return ["  Output limits unconfirmed."];
  if (!limits.length) return ["  No output options listed."];
  return limits.map(({ outputs, max_load }) => {
    const label = outputs === "identical" ? "Identical" : "Near-identical";
    const limit = max_load === null ? "no separate load limit" : (max_load === 1 ? "" : "up to ") + requestLoad(max_load);
    return `  ${label} outputs: ${limit}`;
  });
}

/** The check of a model nobody named yet, for a person to fill in. It needs no target: without one the check says what is measured. */
const newCheck = (scope: Record<string, string | undefined> = {}, gpu = "KIND", count = "N"): Next =>
  nextStep(["check"], { name: "model", value: "ORG/NAME" }, { gpu, count, ...scope });

/** Offer the default Check example only when it is consistent with the stated choices. */
function catalogText(c: Catalog, io: Io): string {
  const first = (c.outputs === undefined || c.outputs?.some(o => o.outputs === "identical")) && c.gpus[0];
  return [
    "The GPU types and counts a run can be asked on:",
    // One GPU type a line: its name, the flag that names it, and how many of it a run takes at once.
    ...(c.gpus.length ? ["  GPUs:", ...c.gpus.map((g) => `    ${g.name} (--gpu ${g.kind}): ${countWords(g.counts)} at once${g.open_counts ? `, today ${countWords(g.open_counts) || "none"}` : ""}`)] : ["  GPUs: none listed"]),
    `  preferences: ${c.preferences.length ? c.preferences.join(", ") : "none listed"}`,
    ...outputLines(c.outputs),
    ...(first ? ["Use your Hugging Face model ID for ORG/NAME.",
      "Have a speed to reach? Add --target-ms MS --at-load LOAD.",
      `Next: ${shellLine(newCheck({}, first.kind, String(first.counts[0])), io)}`] : []),
  ].join("\n");
}

// ---- the order form's fields, as `optimize` sends them and `check` asks about them. Every field is checked here, so a
// typo never reaches RightNow, and only these fields are sent.
const WORKSPACE_PARAM: Command["params"][number] = {
  name: "workspace",
  type: "string",
  description: "The workspace this must run in, by its slug (rightnow whoami --json shows it, data.workspace.slug). A sign-in in any other workspace is refused (other_workspace, exit 4), and nothing is sent.",
};

/** The slug RightNow names for this sign-in's workspace (GET /me), or null when it does not say. */
function slugOf(body: Record<string, unknown> | null | undefined): string | null {
  const ws = obj(body?.workspace);
  return typeof ws.slug === "string" && SLUG.test(ws.slug) ? ws.slug : null;
}

/** Both facts must come from this token's own /me. The profile is an
 * assertion, never a source for a missing workspace, role or grant. */
function checkProfileIdentity(body: Record<string, unknown>, issued?: string): void {
  const profile = activeProfile();
  if (!profile) return;
  const id = checkedWorkspaceId(obj(body?.workspace).id);
  const slug = slugOf(body);
  if (!id || !slug) throw new CliError("workspace_unverified", "The workspace could not be confirmed.", "auth", ERRORS.workspace_unverified.next);
  if (slug !== profile.workspace || id !== profile.workspaceId || (issued !== undefined && issued !== id)) {
    throw new CliError("other_workspace", "The workspace does not match the selected profile.", "auth", ERRORS.other_workspace.next);
  }
}

/**
 * The workspace pin: before a call that orders (or right after a sign-in), this sign-in's workspace must be the one
 * --workspace names. A sign-in elsewhere is refused (other_workspace), and so is one RightNow does not name
 * (workspace_unverified): the call is never sent on a guess.
 */
async function checkPin(session: Session, pin: string | null, expectedId?: string, signal?: AbortSignal): Promise<string | undefined> {
  if (pin === null && expectedId === undefined) return checkedWorkspaceId(session.creds.workspace.id);
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me", ...(signal && { signal }) });
  checkProfileIdentity(r.body);
  pinHolds(slugOf(r.body), pin);
  return matchWorkspaceId(r.body, session, expectedId);
}

/** A workspace somebody typed that is not this sign-in's own: nothing changed, so the message names the one signed in here. */
const notYourWorkspace = (signedIn: string, stopped: string): CliError =>
  new CliError("other_workspace", `That is not your workspace: this sign-in is for ${signedIn}. ${stopped}`, "auth", ERRORS.other_workspace.next);

function matchWorkspaceId(body: Record<string, unknown> | null | undefined, session: Session, expectedId?: string): string | undefined {
  const id = checkedWorkspaceId(obj(body?.workspace).id), saved = session.fixed ? undefined : checkedWorkspaceId(session.creds.workspace.id);
  if (expectedId !== undefined && !id) throw new CliError("workspace_unverified", "Workspace ID unavailable. The command did not continue.", "auth", ERRORS.workspace_unverified.next);
  if (expectedId !== undefined && id !== expectedId && (!saved || saved === id)) throw notYourWorkspace(slugOf(body) ?? id!, "The command did not continue.");
  if (expectedId !== undefined && id !== expectedId) throw new CliError("other_workspace", "The workspace ID changed. The command did not continue.", "auth", ERRORS.other_workspace.next);
  return id;
}

/** The pin against the slug RightNow named for this sign-in (checkPin's refusals). */
function pinHolds(slug: string | null, pin: string | null): void {
  if (pin === null) return;
  if (slug === null) throw new CliError("workspace_unverified", "RightNow did not say which workspace this sign-in is in, so nothing was sent.", "auth", ERRORS.workspace_unverified.next);
  if (slug !== pin) throw new CliError("other_workspace", `This machine is signed in to another workspace, not ${pin}. Nothing was sent.`, "auth", ERRORS.other_workspace.next);
}

/** What a stop or a withdraw is, in its refusal's words. */
const END_WORDS = {
  stop: { needs: "Stopping a run needs a sign-in authorized for it.", page: "Stop it on the run's page" },
  withdraw: { needs: "Withdrawing a run needs a sign-in authorized for it.", page: "Withdraw it on the run's page" },
} as const;

/**
 * Before a stop or a withdraw, and before the question a terminal asks: the pin, and the ordering scope held now. RightNow
 * lets a sign-in made with --request ask for one order, then reads it as a plain sign-in, so the sign-in that asked can
 * neither stop nor withdraw that order (S3). Such a call is refused here, with nothing asked or sent: the run's
 * page does it, or one new sign-in that may order, in this same workspace. login --request starts that sign-in because
 * this one does not hold the scope, so the advice never comes round again.
 */
async function endScope(session: Session, pin: string | null, id: string, act: keyof typeof END_WORDS, expectedId?: string): Promise<{ keyWorkspace: string; read: RunScope }> {
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
  const slug = slugOf(r.body);
  pinHolds(slug, pin);
  // The workspace's id, as RightNow names it (RIGHTNOW_TOKEN holds none of its own), for a withdraw's key.
  const named = obj(r.body?.workspace).id;
  const checked = matchWorkspaceId(r.body, session, expectedId);
  if (scopesOf(r.body?.scope).includes(REQUEST_SCOPE)) {
    // Preserve the existing withdrawal key. Only a checked /me ID belongs on a recovery command.
    const keyWorkspace = typeof named === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(named) ? named : session.creds.workspace.id;
    return { keyWorkspace, read: { "workspace-id": checked, workspace: slug ?? undefined } };
  }
  const w = END_WORDS[act];
  if (session.fixed) {
    throw new CliError("insufficient_scope", w.needs, "auth",
      `Nothing was sent. Leave RIGHTNOW_TOKEN unchanged. Check the workspace and run ID on the page before deciding.\n${runPage(id)}`);
  }
  const login = nextStep(["login"], null, { request: true, workspace: pin ?? slug ?? undefined });
  const line = nextLine(login, true);
  throw Object.assign(new CliError("insufficient_scope", w.needs, "auth",
    `Nothing was sent. ${w.page}: ${runPage(id)}. Or ask the person, then run ${line} and show them its human block: the workspace owner authorizes it once. Then run the same command again.`,
    { human: signIn(true, pin ?? slug ?? undefined), next: [login] }),
  { person: `${w.page}: ${runPage(id)}\nOr sign in for it: ${nextLine(login)}` });
}

/**
 * A stop or a withdraw RightNow refused for its scope after /me said this sign-in holds it: another sign-in would read
 * the same, so the run's page is the one way left, and no sign-in is advised (nothing comes round again).
 */
function endRefused(e: unknown, id: string, act: keyof typeof END_WORDS, scope: RunScope): unknown {
  if (e instanceof CliError && mayHaveReached(e, `/optimizations/${id}/${act}`)) return endUnknown(id, act, scope, e.data);
  if (act === "withdraw" && e instanceof CliError && (e.code === "idempotency_key_reused" || e.code === "request_not_open")) return endStatus(id, act, scope, e);
  if (e instanceof CliError) {
    const advice = actionAdvice(e);
    if (advice || e.code === "rate_limited" || e.code === "server" || e.code === "network") {
      const wait = e.data?.retry_after_s;
      const note = typeof wait === "number" ? `Wait ${wait} s. ` : "";
      const read = scope["workspace-id"] ? nextStep(["run"], { name: "id", value: id }, scope) : undefined;
      const check = read ? nextLine(read, true) : runPage(id);
      return new CliError(e.code, e.message, e.exit, note + (advice ? advice + " " : "") +
        "Confirm the original workspace and check the run before deciding what to do.\n" + check,
        { next: read ? [read] : undefined, data: e.data, retry: false });
    }
  }
  if (!(e instanceof CliError) || e.code !== "insufficient_scope") return e;
  const w = END_WORDS[act];
  return Object.assign(new CliError("insufficient_scope", w.needs, "auth", `Nothing changed. ${w.page}: ${runPage(id)}. Tell the person.`),
    { person: `${w.page}: ${runPage(id)}` });
}

/**
 * A stop or a withdraw that may have reached RightNow with no answer back whole (client.ts mayHaveReached: its answer was
 * cut off or never came, came from something on the way, or was not the run): RightNow may have ended the run, so the
 * same act again could read as a refusal of what it already did. The run read says which, so it comes first, and
 * retry_safe is false. Like every refusal of a stop or a withdraw it names no line that ends a run: the run's page,
 * where the person ends it if it did not end. The cause the call named, when it named one, stays in error.data.
 */
function endUnknown(id: string, act: keyof typeof END_WORDS, scope: RunScope, data?: Record<string, unknown>): CliError {
  const message = `The ${act} may have reached RightNow, but its answer did not come back whole.`;
  return endStatus(id, act, scope, { code: "answer_lost", message, exit: "network", data });
}

function endStatus(id: string, act: keyof typeof END_WORDS, scope: RunScope, error: Pick<CliError, "code" | "message" | "exit" | "data">): CliError {
  const { code, message, exit, data } = error;
  if (!scope["workspace-id"]) {
    const hint = `Confirm the original workspace and check run ${id} on its page: ${runPage(id)}`;
    return Object.assign(new CliError(code, message, exit, hint, { data }), { person: hint });
  }
  const read = nextStep(["run"], { name: "id", value: id }, scope);
  if (code === "request_not_open") return new CliError(code, message, exit, `See where it stands: ${nextLine(read)}`, { next: [read], data });
  const page = act === "stop" ? `If it still runs, stop it on its page: ${runPage(id)}` : `If it still waits to start, withdraw it on its page: ${runPage(id)}`;
  return Object.assign(
    new CliError(code, message, exit, `Read the run first: ${nextLine(read, true)}\n${page}`, { next: [read], ...(data ? { data } : {}) }),
    { person: `See where it stands first: ${nextLine(read)}\n${page}` },
  );
}

/** A failed run alone does not confirm a withdrawal. Older replies may omit the run ID. */
function endAnswer(id: string, body: unknown, scope: RunScope): RunData {
  const b = obj(body);
  if (Object.hasOwn(b, "id") && b.id !== id) throw endUnknown(id, "withdraw", scope);
  // Validate the actual reply before the display hides stale payment steps on ended runs.
  if (b.waiting_on != null && b.waiting_on !== "none") throw endUnknown(id, "withdraw", scope);
  const run = runFrom(id, b);
  if (run.state !== "failed" || run.step?.code !== "ended" || !run.withdrawn_reason || run.withdrawn_reason === "unknown" ||
      (b.order_state != null && b.order_state !== "withdrawn") ||
      run.declined_reason !== null || run.buyer_stopped || run.run_cancelled || run.kit_not_taken) {
    throw endUnknown(id, "withdraw", scope);
  }
  return run;
}

/** Bind the validated console address independently of the API workspace ID. */
function startAddressHash(address: string): string {
  return createHash("sha256").update(address).digest("hex");
}

/** Local change detection only. The digest grants no permission or proof of a Start press. */
function checkedAsk(api: string, id: string, slug: string | undefined, body: Record<string, unknown>, wait: boolean, start?: string, attempt?: string, startOnly = false): string {
  // Preserve the exact digest format of existing commands when no return was registered.
  const operation = startOnly ? ["start-only"] : attempt ? [attempt] : [];
  return createHash("sha256").update(JSON.stringify([api, id, slug, body, wait, start, ...operation])).digest("hex");
}

type OrderFlags = Awaited<ReturnType<typeof orderAsk>>["again"];

/** Use only the checked slug or the original API ID, never an ID from a browser link. */
function orderWorkspace(flags: OrderFlags): string {
  return flags.workspace ? "Workspace: " + flags.workspace
    : flags["workspace-id"] ? "API workspace ID: " + flags["workspace-id"] : "Workspace unconfirmed.";
}

/** Never read /me to produce a suggestion. A token alone has no saved workspace ID. */
function continueOrder(session: Session, model: string, body: Record<string, unknown>, flags: OrderFlags, wait: boolean, address?: string | null, attempt?: string, startOnly = false): Next {
  const id = flags["workspace-id"];
  if (!id) return nextStep(["whoami"], null);
  const start = address ? startAddressHash(address) : undefined;
  return nextStep(["optimize"], { name: "model", value: model }, { ...flags,
    "check-sha256": checkedAsk(session.base, id, flags.workspace, body, wait, start, attempt, startOnly),
    "start-only": startOnly || undefined,
    "start-sha256": start, "start-attempt": attempt, wait: wait || undefined });
}

/** What Start takes nowhere today, in the dashboard neither: the check without it is the way on. Null when nothing of the kind was asked. */
function startLeavesOut(body: Record<string, unknown>): string | null {
  const engine = body.engine != null || body.engine_version != null, goal = body.preference !== undefined && body.preference !== "speed_per_user";
  if (!engine && !goal) return null;
  const said = engine && goal ? "Start takes no engine of your choice and no other goal than speed for each user today. RightNow picks the engine, and the run's page names it."
    : engine ? "Start takes no engine of your choice today. RightNow picks it, and the run's page names it." : "Start takes no other goal than speed for each user today.";
  return `${said} If that is fine for you, check again without ${engine && goal ? "them" : "it"}. Otherwise stop here.`;
}

/** The one thing that kept a Start page out of this check, for a person and an agent to read. Fixed words only. */
function startGap(c: { at_most_cents?: number }, read: CheckData): string {
  if (!read.start_url) return "RightNow named none for this workspace";
  if (c.at_most_cents === undefined) return "the price is not available yet";
  return read.model_public === true ? "the answer differs from what was asked" : "RightNow did not say that the model is public";
}

/** The Start page holds no measurements of the person's own. The steps that lead there leave them out: the check already
 * compared them, no file is read again and they are sent no second time. */
function startPageAsk(body: Record<string, unknown>, flags: OrderFlags): [Record<string, unknown>, OrderFlags] {
  const { yours_today, ...rest } = body;
  return yours_today === undefined ? [body, flags]
    : [rest, { ...flags, ...Object.fromEntries(COMPARISON_FLAGS.map(flag => [flag, undefined])) }];
}
const MEASUREMENTS_LEFT_OUT = "The Start page does not include your measurements. The run measures the stock engine itself.";

const REVISION_REVIEW = "This CLI cannot confirm the requested revision on the Start page. Keep the revision and stop here.";

const ORDER_PARAMS: Command["params"] = [
  { name: "model", type: "string", positional: true, required: true, description: "The Hugging Face model, as org/name." },
  { name: "revision", type: "string", description: "Only if explicitly chosen, the full Hugging Face commit (40 lowercase hexadecimal characters). Keep it on the same request. A requested revision does not confirm a run's commit." },
  { name: "gpu", type: "string", required: true, description: "The GPU type the kit is for, as rightnow catalog names it (b200), or here: this machine's GPU type and count, as rightnow doctor reads them. An unlisted GPU goes by its maker, name and memory, with this machine's free memory and disk. Up to four candidates, comma separated (b200,h200, or b200:1,h200:2 with each count): RightNow answers each with its fit, and proposes the best fit." },
  { name: "count", type: "number", numeric: { integer: true, minimum: 1, maximum: MAX_GPUS }, description: "How many GPUs of that type. Needed unless each --gpu entry carries its own count." },
  { name: "target-ms", type: "number", numeric: { minimum: 0.1, maximum: TARGET_MS_MAX }, description: `The target, with --at-load: the ms a token a user should see (0.1 to ${TARGET_MS_MAX}). Optional: leave both out if you have no figure. An input and a stop rule, never a promise.` },
  { name: "at-load", type: "number", numeric: { integer: true, minimum: 1, maximum: 256 }, description: "With --target-ms: at how many requests at once. rightnow catalog shows how many can be ordered today." },
  { name: "yours-today", type: "string", description: "The file rightnow bench wrote with --out, sent as Yours today: the person's own numbers, measured with their yes. Never called stock and never used for a price." },
  { name: "today-gpu", type: "string", description: "With --yours-today: the GPUs it was measured on, as kind:count (default: the first --gpu)." },
  { name: "today-engine", type: "string", description: "With --yours-today: the engine it was measured on, as rightnow detect reads it (data.engine). It goes with Yours today alone, never into the kit's engine." },
  { name: "today-engine-version", type: "string", description: "With --yours-today: that engine's version, as rightnow detect reads it (data.engine_version)." },
  { name: "preference", type: "string", description: "What to make faster first (default speed_per_user): one of the preferences rightnow catalog lists. RightNow refuses one it does not offer, and nothing is asked." },
  { name: "engine", type: "string", description: "The serving engine the kit is for, only if the person names one (vllm). Without it RightNow picks." },
  { name: "engine-version", type: "string", description: "That engine's version, only with --engine." },
  WORKSPACE_PARAM,
];

// A typed preview never resolves a file or device. Keep its allowlist shared
// with the restricted MCP view. Workspace selectors only guard service calls.
export const PREVIEW_SETTINGS = ["revision", "gpu", "count", "preference", "engine", "engine-version", "target-ms", "at-load"] as const;
export const COMPARISON_FLAGS = ["yours-today", "today-gpu", "today-engine", "today-engine-version"] as const;

/** Explain an unsupported measure only when it was the argument actually refused.
 * Never turn it into a supported target or infer numbers for the person. */
export function previewGoalHint(name: string): string | undefined {
  const timing = /^(?:p[1-9]\d?|percentile|first-(?:visible(?:-text)?|output|token)|ttft)(?:-ms)?$/;
  const arrivals = /^(?:rps|(?:requests|rate)-per-sec(?:ond)?)$/;
  if (!timing.test(name) && !arrivals.test(name)) return;
  return "Leave rates, percentiles and first-output deadlines in your plan. A target pairs ms per output token after the first with requests in flight.";
}

/** Describe only the typed inputs the local builder reads. The restricted
 * tool supplies dry-run itself and cannot accept workspace selectors. */
export function previewParams(params: Command["params"], surface: "cli" | "tool"): Command["params"] {
  const wording: Record<string, string> = {
    gpu: "One to four GPU types in the order given, separated by commas. Use --count for all types or give each as kind:N. Use only types the person named.",
    count: "Whole number of GPUs for each type. Which ones can be ordered is unknown here. Omit only when every GPU type includes its own count.",
    "target-ms": `With --at-load, the requested milliseconds per generated token from 0.1 to ${TARGET_MS_MAX}, with at most one decimal place.`,
    "at-load": "With --target-ms, the whole number of requests in flight at once. How many can be ordered is unknown here. Keep requests per second separate.",
    preference: "Requested preference. The default is speed_per_user. Availability is unknown.",
    engine: "Requested serving engine, only if the person named one. Compatibility is unknown.",
    workspace: "Optional workspace slug. Only the format is checked.",
    "workspace-id": "Optional API workspace ID. Only the format is checked.",
    "dry-run": "Preview locally. No sign-in, file or GPU lookup. Ask before sharing.",
  };
  return params.filter(p => p.name === "model" || PREVIEW_SETTINGS.some(name => name === p.name) ||
    (surface === "cli" && ["dry-run", "workspace", "workspace-id"].includes(p.name)))
    .map(p => ({ ...p, description: wording[p.name] ?? p.description }));
}

/** Validate the typed settings before any sign-in, hardware lookup or comparison file read. */
function orderInput(p: Parsed, action: "check" | "optimize" | "preview") {
  const checking = action !== "optimize";
  const extra = action === "preview" ? ["dry-run", "personal"] : [...COMPARISON_FLAGS, ...(checking ? ["personal", "body-sha256"] : ["wait", "timeout", "check-sha256", "start-sha256", "start-attempt", "start-only", "payment-shown"])];
  if (action === "preview") {
    if (!bool(p, "dry-run")) throw usage("A local preview requires --dry-run.", "Leave off the value. Nothing was sent.");
    if (COMPARISON_FLAGS.some(name => p.flags.has(name))) {
      throw usage("A local preview cannot include a benchmark comparison.", "Leave out the comparison options. No file was read.");
    }
    if (str(p, "gpu")?.split(",").some(part => part.split(":")[0]!.trim().toLowerCase() === "here")) {
      throw usage("A local preview cannot use --gpu here.", "Name the GPU type and count. No hardware was read.");
    }
  }
  only(p, [...PREVIEW_SETTINGS, "workspace", "workspace-id", ...extra], action === "preview" ? name => {
    const goal = previewGoalHint(name);
    return goal && "Keep --dry-run. " + goal;
  } : undefined);
  const revision = str(p, "revision");
  if (revision !== undefined && !resolvedRevision(revision)) {
    throw usage("--revision takes the full Hugging Face commit.", "Use exactly 40 lowercase hexadecimal characters.");
  }
  const here = p.flags.get("gpu") === "here";
  if (here && p.words.length === 1) throw usage("Name the model.", "Use org/name before --gpu here.");
  const model = positional(p, 1, "model");
  if (model.length > 193 || !isModelId(model)) throw usage("That is not a Hugging Face model name.", "Give it as org/name, as on its Hugging Face page.");
  const gpuArg = req(p, "gpu", "the GPU type, such as b200");
  const countArg = num(p, "count", 1, MAX_GPUS, RANGE_ONLY);
  if (countArg !== undefined && !Number.isInteger(countArg)) throw usage("--count takes a whole number of GPUs.");
  if (!here && countArg === undefined && !gpuArg.includes(":")) throw usage("--count is required: how many GPUs of that type, such as --count 1.");
  const preference = str(p, "preference") ?? "speed_per_user";
  if (!PREFERENCE_WORD.test(preference)) throw usage(action === "preview"
    ? "--preference takes up to 32 lowercase letters, digits or underscores. Start with a letter. Availability is unchecked."
    : "--preference takes one word that rightnow catalog lists, such as speed_per_user.");
  // The kit's engine: only the one the person names (--engine). The engine Yours today was measured on has flags of its
  // own (--today-engine, --today-engine-version, as rightnow detect reads them) and goes with Yours today alone.
  const engine = str(p, "engine");
  const engineVersion = str(p, "engine-version");
  if (engine !== undefined && !ENGINE.test(engine)) throw usage("--engine takes an engine's name, such as vllm.");
  if (engineVersion !== undefined && (engine === undefined || !ENGINE_VERSION.test(engineVersion))) throw usage("--engine-version takes a version, and only with --engine.");
  const todayEngine = str(p, "today-engine");
  const todayVersion = str(p, "today-engine-version");
  if ((todayEngine !== undefined || todayVersion !== undefined) && str(p, "yours-today") === undefined) throw usage("--today-engine and --today-engine-version go with --yours-today.");
  if (todayEngine !== undefined && !ENGINE.test(todayEngine)) throw usage("--today-engine takes an engine's name, as rightnow detect reads it.");
  if (todayVersion !== undefined && (todayEngine === undefined || !ENGINE_VERSION.test(todayVersion))) throw usage("--today-engine-version takes a version, and only with --today-engine.");
  const local = action === "preview" ? "preview" : undefined;
  const workspace = pinOf(p, local);
  const expected = expectedWorkspace(p, local);
  const reviewed = str(p, "check-sha256");
  const addressHash = str(p, "start-sha256");
  const attempt = str(p, "start-attempt");
  const startOnly = bool(p, "start-only");
  if (startOnly && (action !== "optimize" || bool(p, "wait") || !reviewed || !addressHash || !expected)) {
    throw usage("Use --start-only only on the exact command returned by check. Nothing was submitted.");
  }
  if (revision && reviewed && bool(p, "wait") && !attempt) throw usage("This CLI cannot resume a Start wait for a selected revision without its original attempt.",
    "A run may have started. Confirm the original workspace and run ID. Do not submit again.");
  if (attempt !== undefined && (action !== "optimize" || !bool(p, "wait") || !reviewed || !addressHash || !expected || !validStartAttempt(attempt))) {
    throw usage("Keep --start-attempt only with the original Start wait. Do not submit again.");
  }
  if (bool(p, "payment-shown") && attempt === undefined) throw usage("Keep --payment-shown only with the original Start wait. Do not submit again.");
  if (addressHash !== undefined && (!reviewed || !/^[a-f0-9]{64}$/.test(addressHash))) throw usage("Keep --start-sha256 with the checked command.");
  if (reviewed && bool(p, "wait") && !addressHash) throw usage("Keep the original Start address digest with the wait command.");
  if (!checking && (expected === undefined) !== (reviewed === undefined)) throw usage("Keep --workspace-id and --check-sha256 together from the original command.",
    "Run rightnow check first. It prints the optimize command to use.");
  if (here && reviewed !== undefined) throw usage("Keep the GPU type and count from the original command. No hardware was read.");
  if (reviewed !== undefined && !/^[a-f0-9]{64}$/.test(reviewed)) throw usage("--check-sha256 takes the digest from the checked command.");
  const yoursToday = str(p, "yours-today");
  const todayGpu = str(p, "today-gpu");
  if (todayGpu !== undefined && yoursToday === undefined) throw usage("--today-gpu goes with --yours-today.");
  // With --gpu here the target GPU is the only part of the input needing the catalog or this machine.
  if (here) {
    targetOf(p);
    if (yoursToday !== undefined && (!todayEngine || !todayVersion)) {
      throw usage("--yours-today needs --today-engine and --today-engine-version.");
    }
    if (todayGpu !== undefined) {
      if (todayGpu.includes(",")) throw usage("--today-gpu takes one measured GPU type and count, such as kind:2.");
      candidatesOf(todayGpu, todayGpu.includes(":") ? undefined : countArg);
    }
  }
  // A service call can resolve "here" first. A preview reaches only this builder with typed values.
  const build = () => {
    const ask = oneJobAsk(p, here ? str(p, "gpu")! : gpuArg, countArg, todayEngine, todayVersion);
    const gpu = ask.candidates[0]!.gpu_kind;
    const count = ask.candidates[0]!.gpu_count;
    if (!GPU_KIND.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
    // Bind the exact explicit choice to both the checked request and the order key.
    const body = orderBody({ hf_repo: model, ...(revision ? { hf_revision: revision } : {}), preference, ...(engine ? { engine } : {}), ...(engineVersion ? { engine_version: engineVersion } : {}) }, ask);
    // What the order takes besides the GPU, as it was read: the preference when not the default, the engine and its
    // version, and the workspace pin, which guards the order as it guarded the check.
    const kept = { revision, preference: preference === "speed_per_user" ? undefined : preference, engine, "engine-version": engineVersion, workspace: workspace ?? undefined };
    // The same ask again, every flag as it was read, for check's next: following it orders the body this check sent. Yours
    // today goes by its full path, with the engine it was measured on, so the line runs from any folder and over MCP.
    const today = ask.yoursToday !== null ? { "today-engine": todayEngine, "today-engine-version": todayVersion } : {};
    return { model, gpu, count, preference, body, ask, kept, today, yoursToday };
  };
  return { here, workspace, expected, reviewed, addressHash, attempt, startOnly, build };
}

export function checkPreview(p: Parsed, io?: Io): Result {
  const { model, body: typed, ask, preference, kept } = orderInput(p, "preview").build(), personal = bool(p, "personal"), body: Record<string, unknown> = { ...typed, ...(personal && { kind: "personal" }) };
  // The proposed body includes a default even when the person left the goal open.
  const namedGoal = p.flags.has("preference");
  const unspecified = [
    !p.flags.has("revision") && "revision",
    !p.flags.has("engine") ? "engine" : !p.flags.has("engine-version") && "engine version",
    !ask.target && "target, load",
  ].filter(Boolean);
  const width = !io?.json && io?.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
  // A full-width device name leaves no room for a comma.
  const hardware = width && ask.candidates.some(c => c.gpu_kind.length >= width)
    ? ask.candidates.map(c => candidateWords([c])).join(" or ") : candidateWords(ask.candidates);
  const prose = (line: string) => width ? fitHint(line, width) : line;
  const previewRow = (prefix: string, value: string) => {
    if (!width || prefix.length + value.length <= width) return prefix + value;
    const room = width - prefix.length;
    const lines = fitHint(value, room).split("\n");
    // Keep a long name intact below its label instead of splitting it.
    if (lines.some(line => line.length > room)) return prefix.trimEnd() + "\n" + fitHint(value, width);
    return prefix + lines.join("\n" + " ".repeat(prefix.length));
  };
  return {
    command: "check",
    data: { dry_run: true, sent: false, workspace_checked: false, preference_source: namedGoal ? "supplied" : "default", body, body_sha256: bodySha(body),
      ask: checkQuestion({ model, candidates: ask.candidates, target: ask.target, revision: kept.revision, engine: kept.engine, goal: kept.preference, personal, agent: hostLabel() }) },
    text: [
      prose("Local preview. Nothing sent."),
      ...rows([
        ["Hardware", hardware],
        ["Goal", namedGoal ? preference + " (availability unchecked)" : "Faster generation per user (default)"],
        ["Target", ask.target ? `${ask.target.value} ms per output token after the first` : null],
        ["Load", ask.target ? `${ask.target.at_load} ${ask.target.at_load === 1 ? "request" : "requests"} in flight (availability unchecked)` : null],
        ["Not set", unspecified.join(", ")],
      ], "  ", previewRow),
      "",
      ...(ask.target ? [prose("No percentile is specified. Keep any percentile goal separate.")] : []),
      prose("Workspace, fit and cost unchecked."),
      prose("The CLI saves no draft. To edit, reuse your full --dry-run command."),
      "",
      prose("Proposed RightNow check body"),
      JSON.stringify(body, null, 2),
    ].join("\n"),
  };
}

/** A stored login is a constraint on the destination, never proof of the
 * current workspace. Capture its ID before a refresh can replace it. */
async function modelWorkspace(session: Session, pin: string | null, expected: string | undefined, signal?: AbortSignal, sameSignIn?: () => void) {
  const saved = session.fixed ? undefined : checkedWorkspaceId(session.creds.workspace.id);
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me", signal }, sameSignIn);
  signal?.throwIfAborted();
  const id = checkedWorkspaceId(obj(r.body?.workspace).id);
  const slug = slugOf(r.body);
  const currentId = session.fixed ? undefined : checkedWorkspaceId(session.creds.workspace.id);
  const stopped = sameSignIn ? "The next status check was not sent." : "No model details were sent.";
  if (!id || (!session.fixed && (!saved || !currentId)) || (!slug && (pin || !expected))) {
    throw new CliError("workspace_unverified", "The workspace could not be confirmed. " + stopped, "auth", ERRORS.workspace_unverified.next);
  }
  if ((saved && saved !== id) || (currentId && currentId !== id)) throw new CliError("other_workspace", "The workspace changed. " + stopped, "auth", ERRORS.other_workspace.next);
  if ((expected && expected !== id) || (pin && slug !== pin)) throw notYourWorkspace(slug ?? id, stopped);
  // The name as this same answer gives it, for the questions a person reads. It decides nothing.
  return { id, slug, name: obj(r.body?.workspace).name };
}

/** Never read a pipe or the MCP transport as a person's answer. The next
 * check carries both selectors. No process-wide approval survives a switch. */
async function confirmModelWorkspace(session: Session, io: Io, workspace: { id: string; slug: string }, name: unknown, action: "check" | "optimize", asked: Parsed, signal?: AbortSignal) {
  const { id, slug } = workspace;
  const line = `Workspace ${slug} (API ID ${id})`;
  const env = session.env;
  const shell = io.entry === "shell" && !agentShell(env) && !hostLabel(env) && !env.AI_AGENT;
  if (shell && !io.json && process.stdin.isTTY && io.tty?.out && io.tty.err) {
    // The name a person typed stands only in what a person reads here, never in an error's own words below.
    io.err(`Workspace ${companyWords(name, slug)}, API ID ${id}`);
    const prompt = action === "check" ? "Send model details here for a check? [y/N] " : "Submit this optimization request here? [y/N] ";
    if (await answeredYes(prompt, signal)) return;
    throw new CliError("call_cancelled", "Stopped before sending model details.", "stopped", "Check the workspace before continuing.");
  }
  if (shell && session.fixed && !io.tty?.out && !io.tty?.err && (env.CI === "true" || env.CI === "1")) {
    if (io.json) event(io, { event: "workspace_confirmed", workspace });
    else io.err(line);
    return;
  }
  // The very check they typed, with the workspace named. An order starts from a check too.
  const typed = Object.fromEntries(ORDER_PARAMS.flatMap(param => {
    const value = param.positional ? undefined : asked.flags.get(param.name);
    return typeof value === "string" ? [[param.name, value]] : [];
  }));
  const line2 = shellLine(nextStep(["check"], { name: "model", value: asked.words[1]! }, { ...typed, workspace: slug, "workspace-id": id }), io);
  throw Object.assign(new CliError("workspace_confirmation_required", `${line} needs confirmation. No model details were sent.`, "auth",
    ERRORS.workspace_confirmation_required.next, { retry: false, data: { workspace, model_sent: false } }),
    { person: `If this is the right workspace, run the check with it named:\n  ${line2}` });
}

async function orderAsk(p: Parsed, action: "check" | "optimize", io: Io, signal?: AbortSignal) {
  const { here, workspace, expected, reviewed, addressHash, attempt, startOnly, build } = orderInput(p, action);
  // Validate locally before reading a sign-in, except when "here" needs the
  // catalog. Neither hardware nor the catalog is read before confirmation.
  const ready = here ? null : build();
  const session = await current();
  if (isKitKey(session)) throw kitKeyOnly();
  if (ready && expected && reviewed && reviewed !== checkedAsk(session.base, expected, ready.kept.workspace, ready.body, bool(p, "wait"), addressHash, attempt, startOnly)) {
    if (attempt || (addressHash && bool(p, "wait"))) throw usage("The Start wait changed. Confirm the original workspace and run ID. Do not submit again.");
    throw usage("The checked request, destination or action changed. Nothing was submitted.",
      "Review the current settings and measurements before sharing them. Run rightnow check again only with permission.");
  }
  signal?.throwIfAborted();
  const { id: workspaceId, slug, name: company } = await modelWorkspace(session, workspace, expected, signal);
  const identity = session.creds;
  // authed also calls this before retrying a rejected token. A replacement
  // sign-in does not inherit permission to receive these model details.
  const sameSignIn = () => {
    if (session.creds !== identity) throw new CliError("workspace_unverified",
      "The sign-in changed after the workspace check. The command stopped.", "auth", ERRORS.workspace_unverified.next);
  };
  if (!workspace && !expected && slug) await confirmModelWorkspace(session, io, { id: workspaceId, slug }, company, action, p, signal);
  signal?.throwIfAborted();
  const machineLine = here ? await resolveGpuHere(p, session, undefined, signal) : null;
  signal?.throwIfAborted();
  sameSignIn();
  const built = ready ?? build(), { model, gpu, count, preference, ask, kept, today, yoursToday } = built, own = action === "check" ? OWN_MACHINE.get(p) : undefined;
  // A GPU that no list holds is named by the machine alone, never by a kind that nobody else knows.
  const { gpu_kind: _kind, gpu_count: _count, ...unnamed } = built.body as Record<string, unknown>;
  const personal = action === "check" && bool(p, "personal");
  const body: Record<string, unknown> = { ...(own ? { ...unnamed, machine: { ...own, count } } : built.body), ...(personal && { kind: "personal" }) };
  // Only an existing registration may continue as a read, without sending this request.
  if (!attempt && !hostedStart(built.body)) throw differentRunLocation();
  const again = { ...askFlags(ask, yoursToday !== undefined ? resolve(pathArg(yoursToday)) : undefined), ...today, ...kept,
    ...(personal && { personal: true as const }), workspace: slug ?? undefined, "workspace-id": workspaceId };
  return { model, gpu, count, preference, body, ask, again, kept, session, workspaceId, company: slug ? companyWords(company, slug) : undefined, machineLine, addressHash, attempt, startOnly, guarded: reviewed !== undefined, sameSignIn };
}

/** What only a signed-in check can carry: the person's own workspace, target, numbers or engine. */
const NEEDS_SIGN_IN = ["workspace", "workspace-id", "target-ms", "at-load", "engine", "engine-version", ...COMPARISON_FLAGS];

/**
 * A check with nobody signed in, for a public model on one GPU type: RightNow answers fit and most cost to anybody
 * (look.ts). null: somebody is signed in, the ask needs a sign-in, or this RightNow has no such address, and the check goes
 * the ordinary way, which says to sign in.
 */
async function checkSignedOut(p: Parsed, io: Io): Promise<Result | null> {
  if (NEEDS_SIGN_IN.some(name => p.flags.has(name))) return null;
  const input = orderInput(p, "check");
  if (input.here) return null;
  const { model, body, ask, kept } = input.build(), personal = bool(p, "personal"), shown = str(p, "body-sha256");
  if (ask.candidates.length !== 1) return null;
  try {
    await current();
    return null;
  } catch (e) {
    if (!(e instanceof CliError) || e.code !== "signed_out") throw e;
    // A model's name can be a secret. Whoever types it at their own terminal has said it. An agent brings the person's yes.
    if (shown === undefined && (io.json || io.tty?.out !== true)) {
      throw new CliError(e.code, e.message, e.exit, e.hint, { human: e.human, data: { ...e.data, sent: false, without_sign_in: "RightNow may also answer this without a sign-in. Run the same command with --dry-run, show data.ask word for word and wait. After the yes, run it with --body-sha256 and data.body_sha256." } });
    }
  }
  // The yes was given to one body. What goes out here is less of the same.
  if (shown !== undefined && shown !== bodySha({ ...body, ...(personal && { kind: "personal" }) })) throw new CliError("usage", "This check is not the one that was shown to the person.", "usage", "Nothing was sent. Run the same command with --dry-run in place of --body-sha256, show data.ask again and wait for the answer.", { data: { sent: false } });
  const asked = ask.candidates[0]!, raw = await look(apiBase(process.env), { hf_repo: model, ...(kept.revision && { hf_revision: kept.revision }), gpu_kind: asked.gpu_kind, gpu_count: asked.gpu_count, ...(personal && { kind: "personal" as const }) }, io.signal);
  return raw && lookResult(raw, { ...asked, model, revision: kept.revision });
}

/** Keep the reviewed request intact. An explicit one_job_closed already has the complete answer. */
function closedFor(e: unknown, revision?: string): unknown {
  // A browser link without the selected commit would silently change the request.
  if (revision && e instanceof CliError && (e.code === "request_closed" || e.code === "start_open")) {
    return new CliError(e.code, REVISION_REVIEW, "refused", "Do not submit again or remove the revision.",
      { data: { requested_revision: revision, review_required: true } });
  }
  return e;
}

/** Reasons on our side, or a read that failed: no other model, GPU or target answers them. */
const NOT_THEIRS: ReadonlySet<string> = new Set(["runs_paused", "quote_unavailable", "listing_unread", "unreadable"]);

/**
 * The one line a person reads after a reason RightNow named for a run it does not start: what stops it, and that nothing
 * was asked. The reason is RightNow's own closed word, said in the CLI's words (one-job.ts notYetWords).
 */
export function notYetSay(word: string | null, detail?: CheckData["why"]): string {
  if (fileReason(word, detail)) {
    const fact = CANNOT_RUN_WORDS[detail];
    return `${fact[0]!.toUpperCase()}${fact.slice(1)}. Nothing was asked.`;
  }
  if (word === null || word === "unknown") return "This run did not start, and RightNow gave no reason. Check again, or try another model or setup. Nothing was asked.";
  const fact = notYetWords(word);
  // Nothing the person changes would help here: the fact stands alone.
  if (NOT_THEIRS.has(word)) return `${fact[0]!.toUpperCase()}${fact.slice(1)}. Nothing was asked.`;
  return `This run needs a change: ${fact}. Nothing was asked.`;
}

/**
 * The one next step of a check after a reason RightNow named for a run it does not start, as a person reads it, by that
 * reason (one-job.ts notYetNext): a catalog read for output limits, a check with another GPU type, or with a smaller
 * size of the model (over_size). Any other reason has no next step: the same ask gets the same answer. `flags` is the
 * ask's own preference, engine and workspace pin, kept on a check line. A line for a person only: it holds placeholders.
 */
export function notYetStep(word: string, model: string, flags: Record<string, string | number | undefined> = {}): string | null {
  // Removing the preference changes the goal. Never propose an unchanged check or switch goals on the person's behalf.
  if (word === "first_token" && flags.preference === "first_token") {
    return "Next: check again without --preference if speed per user is your goal.";
  }
  const advice = outputAdvice(word);
  if (advice) return advice;
  const kind = notYetNext(word);
  if (kind === "size" && flags.revision) {
    return "Choose a smaller model and confirm its own revision and measurements before checking it.";
  }
  if (kind === "size" && flags["yours-today"]) {
    return "Choose a smaller model. Review a comparison for the new model before checking it.";
  }
  if (kind === "count") return `Next: check another number of GPUs rightnow catalog lists for this type: ${nextLine(nextStep(["check"], { name: "model", value: model }, { gpu: "KIND", count: "N", ...flags }))}`;
  if (kind === "gpu") return `Next: check another GPU type rightnow catalog lists: ${nextLine(nextStep(["check"], { name: "model", value: model }, { gpu: "KIND", count: "N", ...flags }))}`;
  if (kind === "size") return `Next: check more GPUs or a GPU with more memory if rightnow catalog lists one, or a smaller size of the model: ${nextLine(nextStep(["check"], { name: "model", value: "ORG/NAME" }, { gpu: "KIND", count: "N", ...flags }))}`;
  if (kind === "repository") {
    // A new repository cannot inherit the original commit or its local benchmark.
    // Keep the requested comparison in the template without reusing any old inputs.
    const example = nextStep(["check"], { name: "model", value: "ORG/NAME" }, {
      gpu: "KIND", count: "N", ...flags,
      ...(flags.revision ? { revision: "REVISION" } : {}),
      ...(flags["yours-today"] ? {
        "yours-today": "BENCH_FILE", "today-gpu": "MEASURED_KIND:MEASURED_COUNT",
        "today-engine": "ENGINE", "today-engine-version": "VERSION",
      } : {}),
    });
    return [
      ...(flags.revision ? ["Use the replacement model's full commit for REVISION."] : []),
      ...(flags["yours-today"] ? ["Review the replacement model's benchmark, GPU and engine details before sharing them."] : []),
      `Next: check ${NOT_YET_REPOSITORY[word]}: ${nextLine(example)}`,
    ].join("\n");
  }
  return null;
}

// ---- what an ask would get, asked without asking (POST /check, 2.2.0): the same decision the order ask makes, with
// nothing stored. Every member is checked as closed words, ids and whole numbers. The figure is an estimate: the run's
// page shows the one the owner pays.
const REACH = ["quote_at_once", "quote_by_hand", "cannot_run", "not_yet"] as const;
const REACH_WORDS: Readonly<Record<(typeof REACH)[number], string>> = {
  quote_at_once: "estimate available",
  quote_by_hand: "its price is set on its run page",
  cannot_run: "needs a change",
  not_yet: "does not start (reason below)",
};
export const ESTIMATE_TEXT = "This is an estimate of the run limit. The owner reviews the final amount before Start.";

export interface CheckData {
  /** Local guidance only, never supplied by the service or included in a request. */
  before_start?: string;
  /** The one thing to do next, in words, where no command can be run as it is. Local guidance too. */
  next_step?: string;
  model: string | null;
  gpu: string | null;
  count: number | null;
  reach: (typeof REACH)[number] | "unknown";
  why: (typeof CANNOT_RUN_WHY)[number] | FileReason | "unknown" | null;
  declined_reason: (typeof DECLINED_REASONS)[number] | "unknown" | null;
  unquoted: (typeof UNQUOTED)[number] | "unknown" | null;
  gain_state: (typeof GAIN_STATES)[number] | "unknown" | null;
  step: Step;
  /** The reason RightNow names for a run it does not start (reach not_yet), as one of its closed words: present when sent. */
  not_yet?: (typeof NOT_YET)[number] | "unknown" | null;
  /** The exact reason beside it, as one closed word. A word this CLI does not know is left out. */
  why_exact?: WhyExact;
  /** At most: the most the run can cost, in cents, as RightNow sent it (one-job.ts atMostCents). Absent when it named none. */
  at_most_cents?: number;
  /** Why no figure is set, as RightNow's closed word, and the time the run ends by: each present when RightNow says it. */
  unpriced?: string;
  ends_by?: string;
  /** Present only when RightNow says this run's price includes the compiled kit. Absent, the kit is a second payment. */
  compiled_kit_included?: true;
  /** How a kit of this run is paid for, said before Start: in the run's price, or a second payment after the result. */
  kit_payment?: "included" | "second_payment";
  /** What this run does and what its kit needs, one signed sentence each, for the person to read before Start. */
  about_run?: string[];
  /** The open order this workspace already holds for the model, a checked run id: present when RightNow sends it. */
  open_order_id?: string | null;
  /**
   * Whether RightNow starts runs on the console's one screen for this workspace (2.6.17), its Start address there (a
   * Start address only, no query), and its yes that the model is public with no credential: each present when sent.
   */
  start_open?: boolean;
  start_stop?: StartStop["start_stop"];
  retry_at?: string;
  start_url?: string | null;
  model_public?: boolean;
}

const cents = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const orNull = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" | null => (v === null || v === undefined ? null : word(v, list));

/** The run's own price in the check's quote, for a check that names no hold: never handed on but as At most. */
const runPrice = (b: Record<string, unknown>): number | null => cents(obj(b.quote).run_cents);

export function readCheck(b: Record<string, unknown>): CheckData {
  if (b.open_order_id != null && (typeof b.open_order_id !== "string" || !ID.test(b.open_order_id))) {
    throw new CliError("request_open_exists", "The check returned an invalid open run ID.", "refused",
      "Confirm the run ID in the original workspace. Do not submit again.");
  }
  return {
    model: typeof b.model === "string" && b.model.length <= 193 && isModelId(b.model) ? b.model : null,
    gpu: kindOf(b.gpu),
    count: gpuCount(b.count) ? b.count : null,
    reach: word(b.reach, REACH),
    why: orNull(b.why, CANNOT_RUN_WHY),
    declined_reason: orNull(b.declined_reason, DECLINED_REASONS),
    unquoted: orNull(b.unquoted, UNQUOTED),
    gain_state: orNull(b.gain_state, GAIN_STATES),
    step: readStep(b.step),
    // Added members, kept only when RightNow sends them, so an answer without them reads as before.
    ...(b.not_yet !== undefined ? { not_yet: orNull(b.not_yet, NOT_YET) } : {}),
    ...(whyExact(b.why_exact) ? { why_exact: whyExact(b.why_exact)! } : {}),
    ...(b.compiled_kit_included === true ? { compiled_kit_included: true as const } : {}),
    ...(b.open_order_id !== undefined ? { open_order_id: b.open_order_id } : {}),
    ...(typeof b.start_open === "boolean" ? { start_open: b.start_open } : {}),
    ...(b.start_open === false && startStop(b.start_stop, b.retry_at)),
    ...(b.start_url !== undefined ? { start_url: startUrlOf(b.start_url) } : {}),
    ...(typeof b.model_public === "boolean" ? { model_public: b.model_public } : {}),
  };
}

/** A check need not echo a commit. It cannot substitute another for a chosen commit. */
function revisionAgrees(raw: Record<string, unknown>, chosen?: string): boolean {
  return !chosen || [raw.hf_revision, raw.model_revision].every(value => value === undefined || value === chosen);
}

const requestedCommit = (revision?: string) => revision ? { requested_revision: revision } : {};
const requestLine = (revision?: string) => revision ? "Requested revision " + revision + "\nThe check does not confirm the run's revision." : null;

/** RightNow took no request for a personal run, or for a GPU of the person's own. It is never asked again as another kind of run. */
const notOnTheirsYet = (): CliError => Object.assign(new CliError("refused", "Personal runs and runs on your own GPUs are in development.", "refused",
  "Nothing was asked or charged. Tell the person. Do not check it as another kind of run.", { retry: false }), { person: "Nothing was asked or charged." });

function differentRunLocation(): CliError {
  return new CliError("order_invalid", "This Start page is for production runs on RightNow's GPUs only.", "refused",
    "Keep your chosen run type and location. Do not switch GPUs or submit again.", { retry: false });
}

/** A quote or Start may omit echoes. Every identity it does give must describe the original ask. */
function checkDecision(raw: Record<string, unknown>, model: string, ask: ReturnType<typeof oneJobAsk>, start = false, revision?: string) {
  const wanted = ask.candidates;
  const revisionMatches = revisionAgrees(raw, revision);
  // Older replies omit the target. A returned timing must use the requested metric and load.
  const echo = obj(raw.target);
  const targetMatches = raw.target == null || (ask.target !== null &&
    echo.metric === ask.target.metric && echo.value === ask.target.value && echo.at_load === ask.target.at_load);
  // A check names catalog kinds, never device display names. Match ASCII case only, never prefixes.
  const kind = (k: unknown) => typeof k === "string" && k.length <= 32 ? k.replace(/[A-Z]/g, ch => ch.toLowerCase()) : k;
  const read = readCheck({ ...raw, gpu: kind(raw.gpu) });
  // Check before reducing the answer to the fields shown to the user.
  // An open order is still useful for manual review, never a new Start.
  const locationMatches = hostedStart(raw);
  if (!locationMatches && !read.open_order_id) throw differentRunLocation();
  const rows = raw.candidates;
  const candidates = readCandidates(Array.isArray(rows) && rows.length <= wanted.length
    ? rows.map(row => ({ ...obj(row), gpu_kind: kind(obj(row).gpu_kind) })) : rows);
  // A candidate reason belongs to that candidate. Name a shared cause only when all rows agree.
  const reasons = new Set<string | null>();
  for (const c of candidates ?? []) {
    c.not_yet = orNull(c.not_yet, NOT_YET);
    if (c.level === "not_yet") reasons.add(c.not_yet);
  }
  // The first pair gets the answer when an older check omits its selection.
  const selected = wanted.find(c => (raw.gpu == null || read.gpu === c.gpu_kind) && (raw.count == null || read.count === c.gpu_count));
  const selectedRow = candidates?.find(c => c.gpu_kind === selected?.gpu_kind && c.gpu_count === selected?.gpu_count);
  // A subset may be returned in any order. Never combine counts across rows or ignore a truncated tail.
  const seen = new Set<string>();
  const listed = rows == null || (Array.isArray(rows) && rows.length <= wanted.length && candidates !== null && candidates.every(row => {
    if (!row.gpu_kind || seen.has(row.gpu_kind)) return false;
    seen.add(row.gpu_kind);
    return wanted.some(c => c.gpu_kind === row.gpu_kind && c.gpu_count === row.gpu_count);
  }));
  const matches = locationMatches && revisionMatches && targetMatches && (raw.model == null || read.model?.toLowerCase() === model.toLowerCase()) && !!selected && listed;
  const first = !!read.model && read.gpu === wanted[0]?.gpu_kind && read.count === wanted[0]?.gpu_count;
  // An unavailable alternative can sit beside a genuine quote for the first pair.
  const priced = atMostCents(readQuote(raw.quote_v2 ?? raw.quote), runPrice(raw)) !== null;
  const firstQuoted = first && read.reach === "quote_at_once" && priced;
  const allUnavailable = candidates !== null && candidates.length > 0 &&
    (!firstQuoted || !!selectedRow) && candidates.every(c => c.level === "not_yet");
  const notYet = read.reach === "not_yet" || allUnavailable;
  const notYetWord = read.not_yet ?? (allUnavailable && reasons.size === 1 ? orNull(candidates?.[0]?.not_yet, NOT_YET) : null);
  const noRun = notYet || read.reach === "cannot_run" || read.step?.code === "cannot_run" || read.unquoted === "engine_cannot_run";
  const refusal = read.why != null || read.declined_reason != null || read.not_yet != null;
  // An unpriced v2 answer with no lines or amount is not itself a quote.
  const quoted = [raw.quote, raw.quote_v2].some(q => q != null &&
    (!readQuote(q)?.unpriced || obj(q).hold_cents != null || obj(q).run_cents != null || obj(q).lines != null));
  const selectedUnavailable = selectedRow?.level === "not_yet" || selectedRow?.not_yet != null;
  // A missing answer stays unknown. A complete set with no possible fit
  // cannot also offer an order. Keep any existing run for review only.
  const noFit = listed && candidates?.length === wanted.length &&
    candidates.some(c => c.fit.verdict === "does_not_fit") &&
    candidates.every(c => c.fit.verdict === "does_not_fit" || c.level === "not_yet" || c.not_yet != null);
  const conflict = (!noRun && (refusal || selectedUnavailable || noFit)) || (noRun && quoted) ||
    (selectedRow?.not_yet != null && selectedRow.level !== "not_yet") ||
    (read.not_yet != null && selectedRow?.not_yet != null && selectedRow.not_yet !== read.not_yet) ||
    (noRun && (selectedRow?.level === "instant" || selectedRow?.level === "assisted"));
  // A valid open ID is still useful for review. Keep unrelated settings and amounts out of the answer.
  const reviewOnly = !!read.open_order_id && (!matches || noRun || refusal || conflict);
  if (!read.open_order_id && !revisionMatches) {
    throw new CliError("order_invalid", "The check did not match the requested model revision.", "refused",
      "Keep the original repository and commit. Do not submit again.", { data: { ...requestedCommit(revision), review_required: true } });
  }
  if (!read.open_order_id && !targetMatches) {
    throw new CliError("order_invalid", "The check did not match the requested target and load.", "refused",
      "Check the original timing and simultaneous requests. Do not submit again.");
  }
  if (!read.open_order_id && (start || noRun || priced || rows != null || read.reach === "quote_at_once" || read.reach === "quote_by_hand")) {
    if (!matches) {
      throw new CliError("order_invalid", "The check does not match the requested model or GPU settings.", "refused",
        "Confirm the original model, GPU types and counts. Do not submit again.");
    }
    if (conflict) {
      if (noFit && !noRun) {
        throw new CliError("order_invalid", "The offer conflicts with the GPU fit results.", "refused",
          "None of the requested GPU choices can run this model according to the check. Review the GPU types and counts.");
      }
      throw new CliError("order_invalid", "The check returned conflicting results.", "refused",
        "Confirm the original settings before checking a change. Do not submit again.");
    }
    // A partial answer cannot distinguish a path from a weight format. No check confirms a revision.
    if (first && (!ask.target || raw.target != null) && read.reach === "not_yet" && read.step?.code === "cannot_run" && raw.quote === null &&
        read.unquoted === "engine_cannot_run" && fileReason(read.not_yet, raw.why) &&
        candidates?.length === wanted.length && candidates[0]?.level === "not_yet" && candidates[0].not_yet === read.not_yet &&
        candidates.every((c, i) => c.gpu_kind === wanted[i]?.gpu_kind && c.gpu_count === wanted[i]?.gpu_count)) {
      read.why = raw.why;
    }
  }
  // An explicit stop or conflicting Start flags cannot authorize either submission path.
  // Older replies can omit the browser fields altogether.
  const startBlocked = (raw.start_open !== undefined && raw.start_open !== true) || raw.start_stop != null;
  return { read, candidates, noRun, notYet, notYetWord, reviewOnly, startBlocked };
}

/** Signed sentences of the words window, the same on the Start page. Never "only" or "always" about how a run ends: rarer ends exist. */
const KIT_WORKS_ON = "A kit from this run works only on";
const aboutRun = (candidates: readonly Candidate[], hasTarget: boolean, offer: Offer | null): string[] => {
  const kinds = [...new Set(candidates.map(c => c.gpu_kind))];
  return [...(kinds.length === 1 ? [`${KIT_WORKS_ON} ${kinds[0]!.toUpperCase()}.`] : []),
    ...(hasTarget ? [] : ["We measure how fast this GPU can go, one request at a time." + severalToday(offer),
      "The run ends when our engine has nothing more to try, or when it reaches your At most."])];
};

const UNREAD_MODEL = "the model could not be read. Check the model ID and revision";
/** What stops a run on these GPUs alone. Anything else is about the model, and no other GPU answers it. */
const BY_GPU_WHY: readonly string[] = ["engine_card", "weights_do_not_fit", "gpus_do_not_split", "gpu_count_off_road"];

/** A check of a GPU on which no run starts now: what it would cost in each place, why it does not start, and the setups that would. */
function placesAnswer(c: CheckData, places: readonly Place[], o: { model: string; candidates: readonly Candidate[]; again: Record<string, string | number | true | undefined>; io: Io; head: (string | null)[]; today: string }): Result {
  const ways = places.flatMap(p => p.fact?.ways ?? []).filter((w, i, all) => all.findIndex(x => x.gpu === w.gpu && x.count === w.count && x.runs_on === w.runs_on) === i).slice(0, 3);
  const next = ways.length ? [nextStep(["check"], { name: "model", value: o.model }, { ...o.again, gpu: ways[0]!.gpu, count: ways[0]!.count })] : [];
  const step = ways.length ? "This model needs more memory than the GPUs asked about have. Show each setup in data.places[].fact.ways with its total, ask which one the person has, and check that one."
    : places.some(p => p.fact) ? "This model is too large for these GPUs at any count. Ask whether the person has larger ones."
    : "No run starts on this GPU today. Show both rows of data.places as they are: the total is what a run there costs. Nothing was ordered. Never propose another GPU yourself." + (o.today && ` ${o.today}`);
  const unseen = places.some(p => p.at_most_cents === null) || ways.some(w => w.at_most_cents === null) ? " A total of null is shown only to someone who may pay in this workspace. Say that, and never guess it." : "";
  const { reach: _reach, why: _why, step: _step, unquoted: _unquoted, ...rest } = c;
  return { command: "check", data: { ...rest, startable: false, next_step: step + unseen }, ...(next.length ? { next } : {}),
    text: [...o.head, `${marks().going} Checked ${o.model} on ${candidateWords(o.candidates)}. No order placed.`, ...rows(placeRows(places)),
      ...(ways.length ? ["GPUs that hold it:", ...ways.map(w => `  ${wayWords(w)}`), `Next: ${shellLine(next[0]!, o.io)}`] : o.today ? [o.today] : [])].filter(Boolean).join("\n") };
}

/** At the end of a wait a Start reads the same while its owner still reads, signs in or pays by card. */
const PAYING_START_STEP = "Start was pressed, and its card payment is still open. The run starts by itself once it is paid. Ask the person whether they want to finish the payment, then run next. It only reads, so run it again whenever they are back, until data.start_until. Never submit again.";
const PENDING_START_STEP = "No run is confirmed yet. The person may still be reading the page, signing in or paying by card. Never say that Start was not pressed. Ask where they are, then run next. It only reads, so run it again whenever they are back, until data.start_until. Never submit again.";
/** Its step for an agent, which reads data and never the row. */
const UNREAD_MODEL_STEP = "Hugging Face did not give RightNow this model. Check its name and revision there, then run the same check again.";

// Check says the same session already has a review for this public ask.
// A plain workspace URL has no start_ref. Never turn it into a fresh invitation.
function pendingReview(r: Answer<Record<string, unknown>>, read: CheckData, selection: Parameters<typeof startAskDigest>[0]) {
  if (r.body?.start_pending === undefined) return null;
  const pending = pendingStart(r.body.start_pending);
  if (!pending || r.status !== 200 || r.body.start_return !== true || read.start_open !== true ||
      (read.reach !== "quote_at_once" && read.reach !== "quote_by_hand") || !startAskDigest(selection, read)) {
    throw new CliError("order_invalid", "The check could not confirm the pending Start.",
      "refused", "Keep the original Start page and wait. Confirm the workspace and exact run ID before continuing. Do not submit again.",
      { data: { start_unconfirmed: true, review_required: true } });
  }
  return pending;
}

function pendingReviewText(pending: NonNullable<ReturnType<typeof pendingStart>>): string {
  return [
    "A Start review for these settings expires at " + pending.expires_utc + ".",
    "If you already pressed Start, confirm the workspace and exact run ID. Do not submit again.",
    "Otherwise keep the matching original Start page and wait command. If you cannot identify them, stop here.",
  ].join("\n");
}

/**
 * A check's reach as a person reads it: a run RightNow does not start says so, with its reason on its own line below
 * (`notYet`: every GPU type asked has a reason), else the road's word and why no run takes it.
 */
function reachWords(c: CheckData, notYet: boolean, said?: Stop | null): string {
  if (notYet || c.reach === "not_yet") return REACH_WORDS.not_yet;
  const why = said ? ` (${clauseOf(said.fact)})` : c.why !== null && c.why !== "unknown" ? ` (${CANNOT_RUN_WORDS[c.why]})` : "";
  // An unnamed cause cannot identify the GPU, a file or a weight format.
  if (c.reach === "cannot_run" && why === "") return c.declined_reason === "model_unreadable"
    ? UNREAD_MODEL
    : "the run cannot start. The check did not confirm why";
  return `${c.reach === "unknown" ? "unknown" : REACH_WORDS[c.reach]}${why}`;
}

// A quote does not establish fit. Match each requested pair to its own returned verdict.
// The local benchmark records concurrency only here. An equal load says nothing about the metric or result.
function checkCoverage(ask: ReturnType<typeof oneJobAsk>, reported: ReturnType<typeof readCandidates>) {
  const unconfirmed = ask.candidates.filter(pair => !reported?.some(row =>
    row.gpu_kind === pair.gpu_kind && row.gpu_count === pair.gpu_count && row.fit.verdict !== "unknown"));
  const loads = ask.yoursToday?.loads;
  const concurrency = Array.isArray(loads) ? loads.flatMap(row => {
    const n = obj(row).concurrency;
    return typeof n === "number" ? [n] : [];
  }) : [];
  return {
    ...(unconfirmed.length ? { unconfirmed_fits: unconfirmed } : {}),
    ...(concurrency.length ? { yours_today_loads: {
      concurrency,
      ...(ask.target ? { target_concurrency: ask.target.at_load, includes_target_concurrency: concurrency.includes(ask.target.at_load) } : {}),
    } } : {}),
  };
}

/**
 * A check as a person reads it: the marked line, the rows, then `extra` (each GPU type, and At most), and last the open run
 * this model already has, when RightNow names one. A run RightNow does not start (`notYet`) reads under the neutral mark:
 * its reason is RightNow's answer, never a failure of the check.
 */
function checkText(c: CheckData & ReturnType<typeof checkCoverage>, asked: { model: string; candidates: readonly Candidate[]; target: Target | null; said?: Stop | null }, notYet: boolean, extra: readonly string[], unresolved: boolean, review: "revision" | "browser" | "closed" | "pending" | null, width = 80): string {
  // The step an order would take next: no order exists yet, so it reads as what follows once ordered, and a check no
  // run can take (or that does not start) names none.
  const noRun = notYet || c.reach === "cannot_run" || c.reach === "not_yet" || c.step?.code === "cannot_run";
  const step = c.step && !noRun && !c.open_order_id && !review ? stepLine(c.step) : null;
  const canQuote = !noRun && c.reach === "quote_at_once";
  const reach = review === "closed" ? c.start_stop ? startStopMeaning({ start_stop: c.start_stop, retry_at: c.retry_at })
    : c.start_open === false ? START_CLOSED : "Start could not be confirmed."
    : review === "pending" ? "an existing Start review is pending"
    : review === "revision" ? "confirm the revision before Start"
    : review === "browser" ? "review required before Start"
    : canQuote && c.open_order_id ? "confirm the existing run"
    : canQuote && c.model_public === false ? "owner review required"
    : canQuote && unresolved ? "confirm the workspace first"
    : canQuote && c.at_most_cents === undefined ? "price unavailable. Review At most before Start"
    : canQuote && c.unconfirmed_fits ? "estimate available. Review GPU fit before Start"
    : reachWords(c, notYet, asked.said);
  const mark = c.reach === "cannot_run" ? marks().failed : notYet || c.reach === "not_yet" || c.unconfirmed_fits ? marks().going : marks().done;
  const heading = c.unconfirmed_fits ? `Check for ${asked.model} with` : `Checked ${asked.model} on`;
  const loads = c.yours_today_loads;
  const note = loads?.includes_target_concurrency === false ? `. No measurement at the target load of ${loads.target_concurrency}.`
    : loads?.includes_target_concurrency === true ? ". This check does not evaluate the target." : "";
  return [
    `${mark} ${heading} ${candidateWords(asked.candidates)}. ${review === "pending" ? "This check placed no order." : "No order placed."}`,
    ...(c.before_start ? [fitHint(c.before_start, width)] : []),
    // The kit row below says where the kit runs.
    ...(c.about_run ?? []).filter(line => !line.startsWith(KIT_WORKS_ON)).map(line => fitHint(line, width)),
    // A run no GPU here can take needs no word about its fit: the reason is on its own row.
    ...(c.reach === "cannot_run" ? [] : rows([["Fit unconfirmed", c.unconfirmed_fits?.map(pair => candidateWords([pair])).join(", ")]])),
    ...rows([
      // What was asked about, in the run's own words: the target is an input and a stop rule.
      ["target", asked.target ? targetWords(asked.target) : null],
      ["Yours today", loads ? `${loads.concurrency.join(", ")} in flight${note}` : null],
      ["reach", reach],
      ["gain", c.gain_state === "measured" ? "measured on this model" : null],
      ["once ordered", step === null ? null : step.replace(/^\s*next step: /, "")],
    ]),
    ...extra,
    ...(c.open_order_id ? ["Open run " + c.open_order_id + ". A teammate can have started it. Confirm the run ID in the original workspace before continuing.", "It is in the dashboard under Runs. Once it has ended, this check offers a new Start."] : []),
  ].join("\n");
}

export interface OrderData {
  id: string;
  state: (typeof ORDER_STATES)[number] | "unknown";
  unquoted: (typeof UNQUOTED)[number] | "unknown" | null;
  gain_state: (typeof GAIN_STATES)[number] | "unknown" | null;
  waiting_on: WaitingOn;
  /** The run's page in the console, where the owner pays or presses Start: RightNow's own site only. */
  link: string;
  /** The order's next step, or null from an API that does not say (2.2.0). */
  step: Step;
  /** The run's page as the API named it (run_url), always read back through orderPage: RightNow's own site only. */
  run_url: string;
  /** Why no run can take it, on an order declined at its ask: the road's closed word, or null. */
  why: (typeof CANNOT_RUN_WHY)[number] | "unknown" | null;
  /** Why RightNow declined it at its ask, or null. */
  declined_reason: (typeof DECLINED_REASONS)[number] | "unknown" | null;
}

/** An asked run's state as a person reads it. The JSON keeps RightNow's word. */
const ORDER_STATE_WORDS: Readonly<Record<OrderData["state"], string>> = { requested: "asked", quoted: "ready to start", declined: "declined", unknown: "unknown" };

/** A stored order as the CLI hands it on. An answer without an order id the CLI can use is no answer. */
export function readOrder(b: Record<string, unknown>): OrderData {
  if (typeof b.id !== "string" || !ID.test(b.id)) throw new CliError("server", "The response did not confirm a run ID.", "network",
    "Confirm the original workspace and run ID. Do not submit again.", { data: { start_unconfirmed: true } });
  const opt = <T extends string>(v: unknown, list: readonly T[]) => (v === undefined || v === null ? null : word(v, list));
  const page = suppliedOrderPage(b.pay_url, b.id, b.run_url);
  const view = orderPage(b.run_url ?? page?.replace(/\?tab=kit#run-kit$/, ""), b.id);
  return {
    id: b.id,
    state: word(b.state, ORDER_STATES),
    unquoted: opt(b.unquoted, UNQUOTED),
    gain_state: opt(b.gain_state, GAIN_STATES),
    waiting_on: waitingOn(b.waiting_on),
    link: page ?? view,
    step: readStep(b.step),
    run_url: view,
    why: opt(b.why, CANNOT_RUN_WHY),
    declined_reason: opt(b.declined_reason, DECLINED_REASONS),
  };
}

/** The folder a run's kit goes in when nobody names one: its own, under ~/rightnow. */
export const runFolder = (id: string) => `~/rightnow/${id}`;

/**
 * The order ask's idempotency key: "o" plus 40 hex of the sha256 of the exact body. RightNow keeps a key per sign-in
 * session, and a session asks for one order at most, so the same body asked again from the same sign-in after a lost
 * answer carries the same key whenever it is sent, and RightNow gives the first answer back instead of a second order.
 * No clock goes into it: a retry a second past the hour is the same ask. A different body reads as a different key.
 */
export function idempotencyKey(body: Record<string, unknown>): string {
  return "o" + createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 40);
}

export interface RunRow {
  id: string;
  /** Resolved model commit only. A list row cannot establish a requested pin. */
  hf_revision?: string;
  model: string | null;
  gpu_name: string | null;
  gpu_count: number | null;
  engine: string | null;
  engine_version: string | null;
  state: string;
  kit_state: string;
  /** Who the run waits on before it measures, or null from an API that does not say. */
  waiting_on: WaitingOn;
  /** The run's next step, or null from an API that does not say (2.2.0). */
  step: Step;
  created_utc: string | null;
  /** As on a run read (RunData), when the list row says it. */
  held_at?: string;
  buyer_stopped?: true;
  run_cancelled?: true;
  kit_not_taken?: true;
  /** The one name of the end, the same word for the page, the mail and this CLI. */
  end_name?: EndName;
  agent_end?: AgentEnd;
  /** Beside cannot_start alone. */
  agent_end_why?: CannotStart;
}

/**
 * How a run ended, as RightNow's own closed facts, each present only when it holds:
 * - buyer_stopped: the buyer's Stop ended it. The run host says so in its own last event (events: source host, step
 *   host_ended, action buyer_stopped) if the order has no stronger reason, or the order's hold settled as a stop
 *   (stop_settle.reason stopped), or the order read's own end says `stopped`, where the read carries it.
 * - run_cancelled: the buyer cancelled it before it started (the order's own run_cancelled, or its end
 *   `run_cancelled`), where the read carries it.
 * - kit_not_taken: the order read's end `kit_not_taken`: its result was read and no kit is sold for it, so no payment
 *   is asked and no kit comes, whatever its state and kit_state still read.
 * A result's end `cancelled` alone is no proof of either: RightNow stores it for its own cancel too.
 */
function endFacts(b: Record<string, unknown>): { buyer_stopped?: true; run_cancelled?: true; kit_not_taken?: true } {
  // A stop requested after a gain was confirmed can leave that result intact. Only a failed run
  // takes its reason from the host event. An explicit end or settled stop still rules out a kit action.
  // An earlier host can have stopped before the current attempt. Only the
  // last host event can explain the end, and never over the order's own reason.
  const host = b.state === "failed" ? objects(b.events).findLast(e => e.source === "host") : undefined;
  const hostStop = host?.step === "host_ended" && host.action === "buyer_stopped" &&
    b.end == null && b.run_cancelled !== true && obj(b.stop_settle).reason == null &&
    obj(obj(b.result).end).result !== "failed_ours" &&
    (b.attempt == null || host.attempt == null || host.attempt === b.attempt);
  return hostStop ? { buyer_stopped: true } : orderEnd(b);
}

const endNameOf = (b: Record<string, unknown>): { end_name?: EndName } => {
  const end_name = readEndName(b.end_name);
  return end_name === undefined ? {} : { end_name };
};

function runRow(x: Record<string, unknown>): RunRow | null {
  if (typeof x.id !== "string" || !ID.test(x.id)) return null;
  const revision = resolvedRevision(x.hf_revision);
  const malformed = x.hf_revision != null && !revision;
  const step = malformed ? null : readStep(x.step);
  const held = utcTime(x.held_at), agent = readAgentEnd(x), whyNot = readCannotStart(x.agent_end_why, agent);
  return currentKit<RunRow>({
    id: x.id,
    // A valid owner/name can be 193 characters. Keep it whole for JSON, MCP and terminal disambiguation.
    model: typeof x.model === "string" && x.model.length <= 193 && isModelId(x.model) ? x.model : s(x.model, 120),
    ...(revision && { hf_revision: revision }),
    gpu_name: s(x.gpu_name, 64),
    gpu_count: n(x.gpu_count),
    engine: runtimeField(x.engine, 24),
    engine_version: runtimeField(x.engine_version, 40),
    state: stateNow(word(x.state, STATES), step),
    kit_state: malformed ? "unknown" : word(x.kit_state, KIT_STATES),
    waiting_on: waitingOn(x.waiting_on),
    step,
    created_utc: s(x.created_utc, 24),
    ...(held ? { held_at: held } : {}),
    ...endFacts(x),
    ...endNameOf(x),
    ...(agent ? { agent_end: agent } : {}),
    ...(whyNot ? { agent_end_why: whyNot } : {}),
  }, x);
}

/**
 * A run's state as its newest verify says it: a run that once verified whose newest verify measured below RightNow's
 * numbers, or failed (its step check_below), reads confirmed, never verified. Every other state as RightNow sent it.
 */
function stateNow(state: (typeof STATES)[number] | "unknown", step: Step): (typeof STATES)[number] | "unknown" {
  return state === "verified" && step?.code === "check_below" ? "confirmed" : state;
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// The closed words of rightnow-run-event.v1 (uk-run-event.v1 before 2.0.0) that `rightnow run` hands on.
const GRADES = ["exact", "tiny"] as const;
const METRICS = ["tokens_per_second_per_user", "first_token_ms"] as const;
const ROW_STATES = ["provisional", "confirmed"] as const;
const RUN_ENDS = ["gain_confirmed", "no_kernel_gain", "failed_ours", "cancelled"] as const;

/** A closed word, null when the member is absent or null, `unknown` when it is a word this CLI does not list. */
const maybe = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" | null => (v === undefined || v === null ? null : word(v, list));
/** A whole number from 0 to `max`, else null. */
const whole = (v: unknown, max: number) => {
  const x = n(v);
  return x !== null && Number.isInteger(x) && x >= 0 && x <= max ? x : null;
};

export interface ResultRow {
  metric: (typeof METRICS)[number];
  percentile: number | null;
  /** Requests in flight while it was measured. */
  concurrency: number | null;
  stock: number | null;
  ours: number | null;
  state: (typeof ROW_STATES)[number] | "unknown" | null;
}

export interface RunResult {
  grade: (typeof GRADES)[number] | "unknown" | null;
  headline: ResultRow | null;
  rows: ResultRow[];
  end: (typeof RUN_ENDS)[number] | "unknown" | null;
  /**
   * RightNow's own yes that the tested outputs were identical to stock's (same tokens, same stopping point), present only
   * when it sends one. The one ground for saying identical: never the grade's word alone, a try or the live view.
   */
  identical_on_tested?: boolean;
  /** Stock and the best at the judged load with both rates on the gain's own basis, present only when RightNow sends it. */
  best?: LiveBest;
  /** The GPU driver the run measured on, as RightNow read it on the run's machine, present only when it sends one. */
  driver_version?: string;
}

/** A GPU driver's version as a driver names it (580.95.05): digits in up to four dot-separated parts, and nothing else. */
const DRIVER_VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;

/** One row of a run event: a metric this CLI names, and numbers. A row of any other metric is dropped. */
function resultRow(v: unknown): ResultRow | null {
  const r = obj(v);
  if (!METRICS.includes(r.metric as (typeof METRICS)[number])) return null;
  return {
    metric: r.metric as (typeof METRICS)[number],
    percentile: whole(r.percentile, 100),
    concurrency: whole(r.concurrency, 1_000_000),
    stock: n(r.stock),
    ours: n(r.ours),
    state: maybe(r.state, ROW_STATES),
  };
}

/**
 * A run's result as the CLI hands it on, read member by member from the run's newest run event (rightnow-run-event.v1, or uk-run-event.v1) (the one
 * GET /optimizations/{id} answers as `result`): the grade's word, the headline and rows as closed words and numbers,
 * how the run ended, and when RightNow sends them, its yes on identical outputs and its best on the gain's basis.
 * Nothing else of the server's object passes (no sentence, no other member), so no text the
 * server wrote reaches an agent.
 */
export function runResult(v: unknown): RunResult | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const rows = (Array.isArray(r.rows) ? r.rows.slice(0, 64) : []).map(resultRow).filter((x): x is ResultRow => x !== null);
  const best = readBest(r.best);
  return {
    grade: maybe(obj(r.grade).word, GRADES),
    headline: r.headline === undefined || r.headline === null ? null : resultRow(r.headline),
    rows,
    // The event's reason can differ from the settled order. Only read its outcome here.
    end: maybe(obj(r.end).result, RUN_ENDS),
    ...(typeof r.identical_on_tested === "boolean" ? { identical_on_tested: r.identical_on_tested } : {}),
    ...(best !== null ? { best } : {}),
    ...(typeof r.driver_version === "string" && DRIVER_VERSION.test(r.driver_version) ? { driver_version: r.driver_version } : {}),
  };
}

/** A person's sign-in lines on stderr, painted on a real terminal only (core/style.ts). */
const toPerson = (io: Io, lines: readonly string[]): void => io.err(paintLines(lines.join("\n"), colourOn(io.tty?.err === true)));

/** Only once the browser flow starts. Never repeat a name on the terminal. */
export function browserLabelNotice(io: Pick<Io, "json" | "err">, explicitLabel: boolean): void {
  if (explicitLabel && !io.json) io.err("--label is sent on new sign-ins. Use --device to show it on the code page.");
}

/** Until when a code works, as HH:MM UTC for a person in a terminal; null when its expiry does not read. */
export function untilUtc(expiresUtc: string): string | null {
  const t = Date.parse(expiresUtc);
  return Number.isNaN(t) ? null : `${new Date(t).toISOString().slice(11, 16)} UTC`;
}

/**
 * A code sign-in as a person reads it: the page, the code, who approves it, to confirm it's them if the page asks
 * (approveLines), and until when. The page is the one the sign-in named (verification_uri, never the link that
 * carries the code: a forwarded one-click page is not an approval), and the person sees what they approve.
 */
const codeLines = (pd: { verification_uri: string; user_code: string; expires_utc: string }, retry: string | null = null): string[] =>
  approveLines(pd.verification_uri, pd.user_code, [["Until", untilUtc(pd.expires_utc)], ...(retry !== null ? ([["Browser", `could not start. Try it later: ${retry}`]] as const) : [])]);

/**
 * After a sign-in, in a terminal: setup agent for Claude Code, when no skill is in Claude Code's folder or ours there is
 * from an older rightnow. At the same version, flag differing generated instructions without suggesting a replacement.
 * Return null when ours is up to date, or the file there is not ours.
 */
export function agentSkillLine(here: InstalledSkill | null = skillInPlace()): string | null {
  if (here?.differentSetup) return SKILL_DIFF;
  const line = nextLine(nextStep(["setup", "agent"], null));
  if (here === null) return line;
  return here.from !== null && skillOlder(here.from) ? `its skill is from ${here.from}: ${line}` : null;
}

/** A sign-in that finished, in a terminal: the workspace it is in, the skill for Claude Code when it needs one, then the runs. */
function signedInText(workspace: { name: string; id: string }, io: Io, again: Next): string {
  const slug = again.arguments.workspace;
  return [
    `${marks().done} Signed in to ${workspace.name}`,
    ...rows([["Claude Code", agentSkillLine()]]),
    workspaceRuns(io, workspace.id, typeof slug === "string" ? slug : null),
  ].join("\n");
}

/**
 * A sign-in that waited and is still not approved, in a terminal: its block is already on stderr above. It names the
 * step that has not happened yet (the Allow, the code's approval), never a refusal.
 */
const notYet = (same: "code" | "page", line: string): string =>
  `${marks().going} ${same === "page" ? "Authorize not pressed yet" : "Code not authorized yet"}: the next login picks up the same ${same}\nThen run: ${line}`;

/** Over MCP, the seconds a login's poll leaves before the call's end, so its last token call ends in time. */
const POLL_MARGIN_S = 5;

/**
 * The call that finishes a pending sign-in: the same code, with --new kept when this sign-in replaces a working one.
 * Always keep an issued code on the device flow. A wait copied from SSH to a desktop must
 * never open a new page. A browser link requested for manual opening also stays manual.
 */
function loginAgain(renew: boolean, request: boolean, method: "device" | "no-browser" | undefined, workspace: string | null): Next {
  const n = nextStep(["login"], null, {
    ...(method && { [method]: true as const }), wait: 90, new: renew || undefined,
    request: request || undefined, workspace: workspace ?? undefined,
  });
  return { ...n, arguments: { ...n.arguments, wait: MCP_CALL_WAIT_S } };
}

/**
 * The sign-in to start again after one ended (turned down or expired): the same --new,
 * --request and --workspace as the call that started it, so the owner is asked for the same permission once and the
 * sign-in lands in the same workspace (rules 5 and 6).
 */
interface Retry {
  next: Next;
  device: string;
}

const loginMethod = (p: Parsed): LoginChoice["method"] =>
  bool(p, "device") ? "device" : bool(p, "no-browser") ? "no-browser" : undefined;

const retryOf = (renew: boolean, request: boolean, workspace: string | null, manual: boolean): Retry => ({
  next: loginRetry({ renew, method: manual ? "no-browser" : undefined }, request, workspace),
  device: humanLoginLine(loginRetry({ method: "device", renew }, request, workspace)),
});

/** The line that tries the browser sign-in again, as a person types it: what a code shown as a fallback names. */
const browserAgain = (choice: LoginChoice, request: boolean, workspace: string | null, io: Io): string =>
  shellLine(loginRetry({ renew: choice.renew, method: choice.method === "no-browser" ? "no-browser" : undefined }, request, workspace), io);

/**
 * login --workspace's check of a pair RightNow just issued, before it is saved (session.ts Admit): the workspace RightNow
 * names for that pair's own access token must be the one the pin names. Anything else (another slug, none, no answer)
 * refuses it. None without a pin.
 */
function pinAdmit(base: string, pin: string | null): Admit | undefined {
  if (pin === null) return undefined;
  return async (creds) => {
    try {
      const r = await call<Record<string, unknown>>(base, { method: "GET", path: "/me", token: creds.access_token, timeoutMs: 15_000, signInStep: true });
      checkProfileIdentity(r.body, creds.workspace.id);
      const slug = slugOf(r.body);
      return slug === null ? "workspace_unverified" : slug === pin ? null : "other_workspace";
    } catch (error) {
      if (error instanceof CliError && error.code === "other_workspace") return "other_workspace";
      return "workspace_unverified";
    }
  };
}

/**
 * The browser sign-in could not start here: the push was refused or never landed, the loopback listener could not bind
 * (or WSL could not reach it), or the keeper did not start. Only this falls back to the device flow. Once a page is
 * open, a denial, an expiry, a refused exchange or a keeper gone is that answer, never a code.
 */
class BrowserNotStarted extends Error {
  constructor(readonly reason: unknown = null) {
    super("the browser sign-in could not start");
    this.name = "BrowserNotStarted";
  }
}

/** How long a sign-in's first call to RightNow may take before a person's terminal says it still waits. */
const STILL_ASKING_MS = 3_000;

/**
 * In a person's terminal, before a sign-in's first call to RightNow: one line on stderr at once, and one more if
 * RightNow has not answered after STILL_ASKING_MS, so a slow or silent RightNow never leaves a blank terminal. Nothing
 * under --json or over MCP. Returns what ends the second line's timer, called once the call ends.
 */
function askingRightNow(io: Io, first = "Asking RightNow for a sign-in..."): () => void {
  if (io.json || io.tty?.err !== true) return () => {};
  toPerson(io, [`${marks().going} ${first}`]);
  const timer = setTimeout(() => toPerson(io, [`${marks().wait} Still waiting for RightNow to answer...`]), STILL_ASKING_MS);
  timer.unref?.();
  return () => clearTimeout(timer);
}

/** The keeper's own end when its browser could not start: never shown (its output goes nowhere), read by its exit code. */
const keeperNotStarted = (): CliError => new CliError("server", "The browser sign-in could not start here.", "network", "The call that started this one shows a code instead.");

/**
 * The browser record that still waits for this address, scope and workspace pin (login --workspace; null: none): this
 * same CLI's keeper wrote it, its pid is alive and its expiry has not passed. Anything else is cleared. A page with
 * another pin, or none, is never this call's: it starts a keeper of its own, whose page the record then names.
 * `outcome` on a live record means a keeper already ended: the watcher reads it, this function does not.
 */
function liveBrowser(base: string, env: Env, scope: SignInScope, pin: string | null): BrowserPending | null {
  const r = store.readPending(env);
  if (r === null || !("method" in r) || r.api !== base || r.scope !== scope || !samePin(r, pin)) return null;
  return stillWaits(r, env) ? r : null;
}

/** Whether a waiting sign-in's record names this same --workspace pin (none and none are the same). */
const samePin = (r: { workspace?: unknown }, pin: string | null): boolean => (typeof r.workspace === "string" ? r.workspace : null) === pin;

/**
 * Whether a browser record still waits on its page, or holds its keeper's answer. One past its window with no answer
 * is cleared.
 */
function stillWaits(r: BrowserPending, env: Env): boolean {
  // An outcome is the answer the keeper left: it reads (and clears) even when the keeper is gone.
  if (r.outcome) return true;
  if (r.pid === process.pid) return true;
  if (!Number.isFinite(Date.parse(r.expires_utc)) || Date.parse(r.expires_utc) <= Date.now()) {
    store.clearPending(env);
    return false;
  }
  // A dead keeper is the watcher's answer to read (it clears the record and says the sign-in failed), not a quiet
  // fallback to a new sign-in: the record stays for watchBrowser.
  return true;
}

function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Whether a browser record's keeper is gone: its pid no longer runs, or it now names a process that started after the
 * record was written (Windows gives a pid to a new process soon), which cannot be the keeper that wrote it. The keeper
 * writes its record after it starts, so its own start is never past the record's time by more than that time's
 * rounding to the second. Where a start cannot be read, a process that runs is enough.
 */
function keeperGone(r: BrowserPending): boolean {
  if (r.pid === process.pid) return false;
  if (!pidAlive(r.pid)) return true;
  const began = processStartedMs(r.pid);
  const written = Date.parse(r.started_utc);
  return began !== null && Number.isFinite(written) && began > written + 2_000;
}

/**
 * A later `login --json` (or an MCP call) while a browser sign-in waits: watch the record every 500 ms until it turns
 * into credentials, an outcome, or the time is up. The keeper does the waiting on the callback; this only reads.
 * `before` is the refresh token saved when the login command began (null: none), so the answer can tell a new sign-in
 * from the one that was already here. `link` is the page this call came to watch, as its record named it: only the
 * sign-in redeemed with that page's request id answers it. A record that names another page (a `login --new` since,
 * from any terminal on this config folder) is this page's record gone: its outcome, link and scope are never read,
 * cleared or handed back here.
 */
async function watchBrowser(base: string, env: Env, scope: SignInScope, waitS: number, again: Next, io: Io, explicitLabel: boolean, before: string | null, link: string, retry: Retry): Promise<Result> {
  const end = callEnd(io);
  const deadline = Math.min(Date.now() + waitS * 1000, end ?? Infinity);
  const page = requestIdOf(link);
  /** The record of the page this call watches, or null when the record is gone or names anything else. */
  const own = (): BrowserPending | null => {
    const r = store.readPending(env);
    return r !== null && "method" in r && r.link === link ? r : null;
  };
  const gone = () => pageGone(base, env, scope, again, retry.next, io, end, before, page);
  const record = own();
  // The page this call came to watch is already gone: its answer is the sign-in saved, or none. Never a code instead.
  if (record === null || !stillWaits(record, env)) return gone();
  if (!record.outcome) browserLabelNotice(io, explicitLabel);
  // A person: the page already open (checked like every block, so never a page off the site), and the wait. With no
  // wait, the pending answer shows the same block on stdout.
  if (!record.outcome && !io.json && waitS > 0) toPerson(io, browserLines(approveInBrowser(record.link, base, again, record.expires_utc).link, waitS, again.arguments["no-browser"] !== true, retry.device));
  for (;;) {
    const r = own();
    if (r === null) return gone();
    if (r.outcome) {
      store.clearPending(env);
      throw browserError(r.outcome, again, retry);
    }
    if (keeperGone(r)) {
      // The keeper may have written its answer, or saved its sign-in, in the moment the look took: that is read first.
      const now = own();
      if (now === null) return gone();
      if (now.outcome) {
        store.clearPending(env);
        throw browserError(now.outcome, again, retry);
      }
      // The keeper is gone and left no answer: the sign-in failed, and its record goes.
      store.clearPending(env);
      throw signInEnded(again);
    }
    if (Date.now() >= deadline) {
      // The same pending answer again: the keeper keeps waiting its own window.
      return browserPendingResult(base, env, r, again, io, false, waitS > 0);
    }
    await Bun.sleep(Math.min(500, Math.max(1, deadline - Date.now())));
    if (io.signal?.aborted) {
      return browserPendingResult(base, env, r, again, io, false, waitS > 0);
    }
  }
}

/**
 * The request id a browser page's link carries in its fragment, or null when the link names none. The keeper saves its
 * sign-in with this id (its hash, on disk only), so a watcher finds that page's sign-in and no other.
 */
function requestIdOf(link: string): string | null {
  const at = link.indexOf("#");
  const id = at < 0 ? "" : link.slice(at + 1);
  return REQUEST_ID.test(id) ? id : null;
}

/**
 * A browser sign-in's record is gone: signed in only when the sign-in saved here was redeemed with this page's request
 * id (`page`: the keeper exchanged, saved and cleared it). Any other end reads as the sign-in failed: a dead keeper
 * with no credentials, an Allow on another page of this machine, another terminal's code, or `login --new` in another
 * window. Their sign-in stays saved, but it is never this page's answer. A page that asked for the order scope is
 * answered only by its own sign-in when RightNow says that sign-in holds it (GET /me with its own access token, never
 * whatever is saved here now), and `already` is true when the saved sign-in is the one that was here when the login
 * command began (`before`), never one this call made.
 */
async function pageGone(base: string, env: Env, scope: SignInScope, again: Next, retry: Next, io: Io, end: number | null, before: string | null, page: string | null): Promise<Result> {
  const creds = page === null ? null : await store.readRedeemed(page, env);
  if (creds && creds.api === base) {
    if (scope === REQUEST_SCOPE) await byEnd(end, (signal) => holdsOrderScope(base, creds, retry, signal), again, io.signal);
    const already = before !== null && creds.refresh_token === before;
    return { command: "login", data: { state: "signed_in", already, workspace: creds.workspace, expires_utc: creds.expires_utc }, text: signedInText(creds.workspace, io, again) };
  }
  throw signInEnded(again);
}

/**
 * The `--json` answer (and the human block) of a browser sign-in that still waits: method browser, no code to type. A
 * person reads the block once: on stdout, or on stderr above when this call `waited` on it.
 */
function browserPendingResult(base: string, env: Env, r: BrowserPending, again: Next, io: Io, fresh: boolean, waited = false): Result {
  // The page already exists. Repeating --new would abandon it, even if the
  // owner pressed Authorize between this response and the next invocation.
  const next = again.arguments.new === true ? loginAgain(false, r.scope === REQUEST_SCOPE,
    again.arguments["no-browser"] === true ? "no-browser" : undefined, r.workspace ?? null) : again;
  const data = {
    state: "pending",
    method: "browser",
    link: r.link,
    expires_utc: r.expires_utc,
    new_code: fresh,
    approve_by: "workspace_owner",
    scope: r.scope,
    user_code: null,
    verification_uri: null,
    verification_uri_complete: null,
  };
  const human = approveInBrowser(r.link, base, next, r.expires_utc);
  if (io.json) return { command: "login", data, human, next: [next] };
  const line = humanWaitLine(human.wait_command, io);
  const text = waited ? notYet("page", line) : [...approveLines(human.link, null), `Then run: ${line}`].join("\n");
  return { command: "login", data, text, next: [next] };
}

/**
 * The browser flow in this process (or, with --json, in a detached keeper): bind, push, open, wait, exchange. Only a
 * start that fails (BrowserNotStarted: the push, the bind, the keeper) is the caller's to map to the device flow; once
 * the listener holds, a denial, an expiry or a failed exchange is an answer, not a fallback. With `pin` (login
 * --workspace) the keeper is handed the same pin, and the pair is checked against it before it is saved (pinAdmit). The
 * request lives as long as this listener waits (60 to 600 s), so the console's page ends with it (S10).
 */
async function runBrowser(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, renew: boolean, request: boolean, explicitLabel: boolean, noBrowser: boolean, before: string | null, pin: string | null = null): Promise<Result> {
  const who = label ?? defaultLabel(process.platform, process.arch, env);
  const retry = retryOf(renew, request, pin, noBrowser);
  // --json without a keeper running: start one. The keeper waits the whole window, and this call answers with the
  // page at once. With a wait, this same call then watches it until the Allow (one call for an agent); the page's
  // link goes to stderr first, as a progress event.
  if (io.json && env.RIGHTNOW_LOGIN_KEEPER !== "1") {
    const started = await startKeeper(base, env, scope, who, io, noBrowser, renew, pin);
    const d = started.data as { state?: unknown; method?: unknown; link?: unknown };
    // Over MCP the call answers at once, as before: the host shows the person the page from its result.
    if (waitS > 0 && io.waitCapS === undefined && d.state === "pending" && d.method === "browser" && typeof d.link === "string") {
      event(io, { event: "sign_in_waits", method: "browser", link: d.link });
      // The page this call answered with is the one it watches, even if its keeper ends before the watch begins.
      return watchBrowser(base, env, scope, waitS, again, io, explicitLabel, before, d.link, retry);
    }
    return started;
  }
  const waitClamped = requestWindow(waitS > 0 ? waitS : REQUEST_WINDOW_S);
  let bw: BrowserWait;
  const quiet = askingRightNow(io);
  try {
    bw = await startBrowser(base, env, scope, who, Date.now(), undefined, shellLine(retry.next, io), { windowS: waitClamped, admit: pinAdmit(base, pin), workspace: pin });
  } catch (e) {
    throw new BrowserNotStarted(e);
  } finally {
    quiet();
  }
  browserLabelNotice(io, explicitLabel);
  if (!io.json) toPerson(io, browserLines(bw.link, waitClamped, !noBrowser, retry.device));
  if (!noBrowser) openBrowser(bw.link, base, env);
  const bounded = Math.min(waitClamped, end === null ? waitClamped : Math.max(0, end - Date.now() - POLL_MARGIN_S));
  const timer = setTimeout(() => {
    bw.close();
  }, bounded * 1000);
  try {
    const creds = await bw.wait();
    clearTimeout(timer);
    if (!io.json) return { command: "login", data: { state: "signed_in", already: false, workspace: creds.workspace, expires_utc: creds.expires_utc }, text: signedInText(creds.workspace, io, again) };
    return { command: "login", data: { state: "signed_in", already: false, workspace: creds.workspace, expires_utc: creds.expires_utc } };
  } catch (e) {
    clearTimeout(timer);
    if (e instanceof BrowserEnded) throw browserError(e.outcome, again, retry);
    throw e;
  }
}

/**
 * The CliError of a browser wait that ended without a sign-in. A turn-down and an expiry name the sign-in to start
 * again (`retry`) with the same --request and --workspace. A workspace refusal stops the handoff.
 */
function browserError(outcome: BrowserOutcome, again: Next, retry: Retry): CliError {
  if (outcome === "access_denied") return endedSignIn("access_denied", "The sign-in was turned down in the browser.", retry.next);
  if (outcome === "expired") return endedSignIn("code_expired", "The sign-in expired before it was authorized.", retry.next);
  if (outcome === "other_workspace" || outcome === "workspace_unverified") return refusedPair(outcome);
  return signInEnded(again);
}

/**
 * The keeper for `login --json`: this process answers at once, and a detached copy of this CLI runs the whole browser
 * flow with RIGHTNOW_LOGIN_KEEPER=1, waiting the full 600 s window. The record it writes tells the watcher where the
 * sign-in stands. On the npm path the real binary is spawned, never the launcher that checked the signature.
 *
 * A keeper never runs the device flow. One whose browser could not start ends at once, and this call then throws
 * BrowserNotStarted: the login command shows a code as a stated fallback, the only one made.
 */
async function startKeeper(base: string, env: Env, scope: SignInScope, label: string, io: Io, noBrowser: boolean, renew: boolean, pin: string | null = null): Promise<Result> {
  // RIGHTNOW_LOGIN_ENTRY is a test seam: an in-process caller (the MCP tests) runs under a host whose Bun.main is not
  // this CLI's entry, so the test names the entry file the keeper spawns. Nothing else sets it.
  const self = typeof env.RIGHTNOW_LOGIN_ENTRY === "string" && env.RIGHTNOW_LOGIN_ENTRY !== "" ? [process.execPath, env.RIGHTNOW_LOGIN_ENTRY] : selfArgv();
  // --new travels to the keeper: a keeper that read the saved sign-in would answer "already signed in" and never open
  // the browser the person asked for. So does --workspace: the keeper checks the pair against it before it saves it, so
  // an Allow from another workspace never replaces (or revokes) the sign-in saved here (S1).
  const argv = [...self, "login", "--json", "--wait", "600", ...(renew ? ["--new"] : []), ...(noBrowser ? ["--no-browser"] : []), ...(scope === REQUEST_SCOPE ? ["--request"] : []), ...(pin !== null ? ["--workspace", pin] : []), "--label", label];
  const keeperEnv: Env = { ...env, RIGHTNOW_LOGIN_KEEPER: "1" };
  // How the keeper ended, once it has: its exit code (null when a signal or a failed spawn ended it).
  const keeper: { ended: boolean; code: number | null } = { ended: false, code: null };
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(argv[0]!, argv.slice(1), { detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, ...keeperEnv } });
    child.on("error", () => {
      keeper.ended = true;
    });
    child.on("exit", (code) => {
      keeper.ended = true;
      keeper.code = code;
    });
    child.unref();
  } catch (e) {
    throw new BrowserNotStarted(e);
  }
  // Up to 5 s for the keeper's record (it names the keeper's pid). A keeper that ends first could not start its
  // browser (a refused push, a failed bind): the wait ends at once. The wait is async on purpose: an in-process caller
  // (the MCP server) keeps answering while this waits, and the keeper's own push to RightNow is one of the calls it
  // must be free to answer.
  const started = Date.now();
  for (;;) {
    const r = store.readPending(env);
    // A live keeper for this very API, scope and pin: this call's own, or one a second window started at the same
    // moment (two agents sharing one config folder), so neither call turns the other's open page into a code. A keeper
    // for another scope never answers: its Allow would sign in without the scope this call asked for. Nor does one for
    // another --workspace pin, or none: its pair is checked against that pin, never this call's.
    if (r !== null && "method" in r && r.api === base && r.scope === scope && samePin(r, pin) && r.pid !== process.pid) {
      // A final answer can land before this first read, even if the keeper already exited.
      // Only consume our child's answer, and leave a newer page alone under the lock.
      const outcome = r.outcome;
      if (outcome) {
        if (r.pid === child.pid) {
          await store.dropPending(() => {
            const now = store.readPending(env);
            return now !== null && "method" in now && now.pid === r.pid && now.link === r.link && now.outcome === outcome
              && now.api === base && now.scope === scope && samePin(now, pin);
          }, env).catch(() => false);
          const request = scope === REQUEST_SCOPE;
          throw browserError(outcome, loginAgain(renew, request, noBrowser ? "no-browser" : undefined, pin),
            retryOf(renew, request, pin, noBrowser));
        }
      } else if (!keeperGone(r)) {
        return browserPendingResult(base, env, r, loginAgain(false, scope === REQUEST_SCOPE, noBrowser ? "no-browser" : undefined, pin), io, true);
      }
    }
    if (keeper.ended || Date.now() - started > 5_000) break;
    await Bun.sleep(100);
  }
  if (!keeper.ended) {
    try {
      if (child.pid !== undefined && child.pid > 0) process.kill(child.pid);
    } catch {
      // already gone
    }
  }
  // The keeper's own refusal of a closed order gate (400 invalid_scope with --request) is this call's refusal too.
  if (keeper.code === EXIT.refused && scope === REQUEST_SCOPE) throw requestClosed();
  throw new BrowserNotStarted();
}

/**
 * The device flow, with the record naming why it ran. A person reads the page the sign-in named and the code apart
 * (codeLines), never the link that carries the code. A code shown because the browser could not start says so, with
 * the line that tries the browser again: never a silent switch.
 */
async function runDevice(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, why: "device_flag" | "no_browser" | "fallback", choice: LoginChoice, request: boolean, pin: string | null = null): Promise<Result> {
  try {
    return await deviceOnce(base, env, scope, label, waitS, again, io, end, why, choice, request, pin);
  } catch (e) {
    // The code was spent by a sign-in on this machine whose CLI stopped hard before its save: its record is gone, so a
    // new code starts at once, said in one plain line. Once only.
    if (!spentHere(e)) throw e;
    if (!io.json) toPerson(io, [`${marks().going} The last code was used by a sign-in that did not finish here, so here is a new code.`]);
    return deviceOnce(base, env, scope, label, waitS, again, io, end, why, choice, request, pin);
  }
}

async function deviceOnce(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, why: "device_flag" | "no_browser" | "fallback", choice: LoginChoice, request: boolean, pin: string | null): Promise<Result> {
  // A code this machine already holds is picked up with no call; a new one is asked of RightNow, said first.
  const quiet = pendingHere(base, env, Date.now(), scope, pin) === null
    ? askingRightNow(io, why === "fallback" ? "Getting a device code..." : undefined)
    : () => {};
  let started: Awaited<ReturnType<typeof start>>;
  try {
    started = await byEnd(end, () => start(base, env, label, undefined, scope, why, pin), again, io.signal);
  } finally {
    quiet();
  }
  const pd = started.pending;
  const retry = pd.why === "fallback" ? browserAgain(choice, request, pin, io) : null;
  // A new code shown as a fallback under --json (and over MCP) is answered at once, whatever the wait: the person must
  // see it before anything waits on it. A code already shown is waited on for the seconds asked.
  const waitFor = retry !== null && started.fresh && io.json ? 0 : waitS;
  // Show a fresh code immediately. A resumed code may already have an answer.
  // Its first regular poll must confirm it still needs the owner before we repeat it.
  let shown = false;
  const showCode = () => {
    if (shown || io.json || waitFor <= 0 || io.signal?.aborted) return;
    shown = true;
    toPerson(io, [...codeLines(pd, retry), `${marks().going} Waiting up to ${waitFor} s for the owner to press Authorize...`]);
  };
  if (started.fresh) showCode();
  const pinned = { ...choice, admit: pinAdmit(base, pin), workspace: pin, onPending: showCode };
  let r: Polled;
  if (end === null) r = await poll(base, env, started, waitFor, undefined, io.signal, pinned);
  else {
    // The poll stops early enough for its last call to end in time. One that does not still saves the sign-in in
    // the background, and the call says the code is pending: the next login then reads signed in.
    const pollS = Math.max(0, Math.min(waitFor, (end - Date.now()) / 1000 - POLL_MARGIN_S));
    const polled = await within(() => poll(base, env, started, pollS, undefined, io.signal, pinned), Math.max(0, end - Date.now()), io.signal);
    r = polled === LATE ? { state: "pending", pending: pd } : polled;
  }
  if (r.state === "pending") {
    const next = [again];
    const data = {
      state: "pending",
      method: "device",
      user_code: pd.user_code,
      verification_uri: pd.verification_uri,
      // Never the link that carries the code (as the browser answer): the person reads the page and the code apart.
      verification_uri_complete: null,
      expires_utc: pd.expires_utc,
      new_code: started.fresh,
      approve_by: "workspace_owner",
      scope,
      ...(pd.why !== undefined ? { why: pd.why } : {}),
    };
    const human = approveTerminal(pd, next[0]!, retry);
    if (io.json) return { command: "login", data, human, next };
    // A person reads the block once, with until when the code works: on stdout, or on stderr above after a wait.
    const line = humanWaitLine(human.wait_command, io);
    const text = waitFor > 0 ? notYet("code", line) : [...codeLines(pd, retry), `Then run: ${line}`].join("\n");
    return { command: "login", data, text, next };
  }
  return { command: "login", data: { state: "signed_in", already: false, workspace: r.creds.workspace, expires_utc: r.creds.expires_utc }, text: signedInText(r.creds.workspace, io, again) };
}

/** A scope word as the CLI hands it on: lower-case letters, digits and . _ : - only, so no server sentence passes. */
const SCOPE_WORD = /^[a-z][a-z0-9_.:-]{0,63}$/;

/** The scopes of a sign-in, each once, from the space-separated list /me answers. Anything else is dropped. */
export function scopesOf(v: unknown): string[] {
  if (typeof v !== "string") return [];
  return [...new Set(v.slice(0, 1024).split(/\s+/).filter((w) => SCOPE_WORD.test(w)))].slice(0, 16);
}

/** The workspace this machine is signed in to, when its saved sign-in still works here; null when it does not. */
async function signedIn(base: string, signal?: AbortSignal): Promise<{ session: Session; workspace: { id: string | null; name: string | null }; slug: string | null; scopes: string[] } | null> {
  const creds = await store.read();
  if (!creds || creds.api !== base) return null;
  try {
    const session = await current();
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me", ...(signal ? { signal } : {}) });
    checkProfileIdentity(r.body, session.creds.workspace.id);
    const ws = obj(r.body?.workspace);
    return { session, workspace: { id: checkedWorkspaceId(ws.id) ?? null, name: s(ws.name, 120) }, slug: slugOf(r.body), scopes: scopesOf(r.body?.scope) };
  } catch (e) {
    // Only a confirmed sign-out warrants opening a new authorization. A
    // workspace change during this read must reach the caller unchanged.
    if (e instanceof CliError && e.exit === "auth" && e.code === "signed_out" && e.human?.action === "sign_in") return null;
    throw e;
  }
}

// Keep the validated owner address and detail state private to this one read.
// Neither the MCP handler's structured result nor terminal JSON should carry them.
type RunAccess = {
  page?: string;
  suppliedView?: string;
  omittedEnd?: true;
  failedOrder?: boolean;
  cancelExcluded?: true;
  detailed?: true;
  pending?: true;
  deliveryLocked?: true;
  invalidRows?: true;
  invalidSelection?: true;
  incompleteKitIdentity?: true;
  omittedResult?: true;
  measurementReview?: MeasurementReview;
  hideComparison?: true;
  costConflict?: true;
  returnConflict?: true;
  orderTarget?: Target;
  orderChoices?: Candidate[];
  /** RightNow said in this read that the run has no target (null). A read that leaves the target out says nothing. */
  noTarget?: true;
  offerSuppressed?: true;
  separateSaleExcluded?: true;
  includedCandidate?: { id: string; step: NonNullable<Step>; gpu?: string };
  costWithheld?: true;
  orderState?: "kit_paid" | "kit_delivered" | "result_confirmed" | "run_failed" | null;
  noGainOrder?: boolean;
  excludeNoGainReason?: true;
};
const runAccess = new WeakMap<RunData, RunAccess>();
function markAccess(d: RunData, values: RunAccess): RunData {
  runAccess.set(d, { ...runAccess.get(d), ...values });
  return d;
}

/** One run as `rightnow run` hands it on: the members named here, as closed words and numbers. */
export interface RunData {
  id: string;
  /** Resolved model commit from this status. Never a default for another request. */
  hf_revision?: string;
  /** Valid repository from this run itself. No inference from a previous check or list. */
  model?: string;
  order: { gpu_vendor: string | null; gpu_name: string | null; gpu_count: number | null; engine: string | null; engine_version: string | null };
  state: (typeof STATES)[number] | "unknown";
  kit_state: (typeof KIT_STATES)[number] | "unknown";
  /** Who the run waits on before it measures (quote, review, payment, start, none), or null from an API that does not say. */
  waiting_on: WaitingOn;
  /** Since when a paid run waits on RightNow's side (UTC), or null. */
  held_at: string | null;
  trace: { accepted: boolean; rows: number | null } | null;
  result: RunResult | null;
  /** The run's newest kit (GET /optimizations/{id} `kit`): its id and state, or null when there is none. */
  kit: { kit_id: string; state: (typeof KIT_STATES)[number] | "unknown" } | null;
  /** Only present after matching both reads of the same included kit. */
  compiled_kit_included?: true;
  kit_delivery?: { state: "ready"; reason: null };
  /** The run's next step, or null from an API that does not say (2.2.0). */
  step: Step;
  /** The run's page as the API named it (run_url), read back to RightNow's own site only (2.2.0). */
  run_url: string;
  /** Why the order was withdrawn by the workspace, or null (2.2.0). */
  withdrawn_reason: (typeof WITHDRAWN_REASONS)[number] | "unknown" | null;
  /** The purchase terms the order was placed under (2026-12-05.5), or null when RightNow does not say. */
  terms_version: string | null;
  /** Supplied by the order, never inferred from a single attempt or the payment. */
  end_reason?: (typeof LIVE_NO_GAIN_WHY)[number] | (typeof FAILED_END_REASONS)[number];
  /** Our own side ended it, and that is on record. Absent wherever nobody knows. */
  end_why?: "our_fault";
  /** How a run in which RightNow's agent writes the new versions ended, and what the kept one gained (run-agent.ts). */
  /** The one name of the end, the same word for the page, the mail and this CLI. */
  end_name?: EndName;
  agent_end?: AgentEnd;
  /** Beside cannot_start alone. */
  agent_end_why?: CannotStart;
  agent_gain?: AgentGain;
  /** What RightNow's engine asks the person now, and the last question that closed (run-question.ts). */
  question?: RunQuestion;
  last_question?: LastQuestion;
  /** The one job's members (target, best fit, fit table, cost, kits per GPU type), once RightNow sends them. */
  one_job?: RunOneJob;
  /** Why RightNow declined the order, or null (2.2.0). */
  declined_reason: (typeof DECLINED_REASONS)[number] | "unknown" | null;
  /** The buyer's Stop ended it, present only when RightNow says so (endFacts). */
  buyer_stopped?: true;
  /** The buyer cancelled it before it started, present only when RightNow says so (endFacts, or its live view). */
  run_cancelled?: true;
  /** Its result was read and no kit is sold for it, present only when RightNow says so (endFacts): no payment, no kit. */
  kit_not_taken?: true;
  /**
   * Whether RightNow holds the run's result back for review (underReview: the one rule), handed on as a closed boolean by
   * every run read so an agent reads one member: true means no gain, kit or outputs are said of the run.
   */
  under_review?: boolean;
  /** The run as its page shows it (the detail's optimization-run-live.v1), once a detail read brought it. */
  live?: RunLive;
}

/** An optional read can be unavailable. A reply for a different run must stop the caller. */
function optionalRunFailure(e: unknown): null {
  if (isRunMismatch(e)) throw e;
  return null;
}

/** Keep an ID the order response confirmed, even when its follow-up read cannot be trusted. */
async function orderReadback(session: Session, recorded: Extract<Io["order"], object>, ask: ReturnType<typeof oneJobAsk>, io: Io, signal?: AbortSignal): Promise<RunData | null> {
  const { id } = recorded;
  const startTarget = ask.target;
  try {
    const run = await readRun(session, id, { signal });
    // A status already received can outlive the wait for its detail. Keep only
    // the checked state, never a stale action from an interrupted read.
    recorded.state = run.state;
    if (!ask.oneJob && !needsKitDetail(run)) return finalReading(run);
    // Start's target and load are in /detail, not the status reply. Read once after finding the ID.
    // If both replies give a target, neither may erase evidence of a different request.
    const detail = await withDetail(session, run, signal, { requireTarget: startTarget !== null });
    const first = run.one_job?.target;
    if (startTarget && first && (first.value !== startTarget.value || first.at_load !== startTarget.at_load)) {
      return markAccess({ ...detail, one_job: { ...(detail.one_job ?? run.one_job!), target: first } }, runAccess.get(detail) ?? {});
    }
    return detail;
  } catch (e) {
    if (!(e instanceof CliError)) return null;
    const pause = e.data?.retry_after_s;
    if (e.exit === "network" && typeof pause === "number" && Number.isSafeInteger(pause) && pause >= 0) {
      const next = nextStep(["run"], { name: "id", value: id }, { "status-only": true, ...recorded.scope });
      const advice = `Do not submit again. Wait ${pause} seconds, then check this run.\n`;
      const delayed = new CliError(e.code, "RightNow recorded the order (" + id + "). Its status is unavailable.", e.exit,
        advice + nextLine(next, true), { data: { order_id: id, retry_after_s: pause }, next: [next] });
      throw Object.assign(delayed, { person: advice + shellLine(next, io) });
    }
    if (e.code !== "run_identity_mismatch") return null;
    throw new CliError(e.code, "RightNow recorded the order (" + id + "). The status reply could not confirm the original run.", "failed",
      `Do not submit again. Check run ${id} in the console before continuing.`, { data: { order_id: id } });
  }
}

function suppliedRunView(b: Record<string, unknown>, id: string): string | undefined {
  const view = suppliedOrderPage(b.run_url, id) ?? suppliedOrderPage(b.pay_url, id, b.run_url);
  return view?.replace(/\?tab=kit#run-kit$/, "");
}

function runViewHash(view: string | undefined, id: string, checkedStart?: string): string | undefined {
  if (!view) return undefined;
  if (checkedStart) {
    // The Start digest identifies the original console address, never the run ID.
    const start = startUrlOf(view.slice(0, -id.length) + "new");
    if (!start || startAddressHash(start) !== checkedStart) return undefined;
  }
  return createHash("sha256").update(view).digest("hex");
}

function revisionMismatch(id: string) {
  return new CliError("run_identity_mismatch", "The model and revision could not be confirmed for this run.", "failed",
    "Check the original run and model revision in the console before continuing.", { data: { id } });
}

/** GET /optimizations/{id}, read member by member. `signal` cancels the read (a wait that gave up on it). */
export async function readRun(session: Session, id: string, o: { timeoutMs?: number; signal?: AbortSignal; sameSignIn?: () => void } = {}): Promise<RunData> {
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}`, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(o.signal ? { signal: o.signal } : {}) }, o.sameSignIn);
  const b = r.body ?? {};
  // Check before opening the page, producing an owner event, or using this poll.
  // Only a validated, explicitly supplied address can establish a console scope.
  const suppliedView = suppliedRunView(b, id);
  const expected = expectedRunRevision(id);
  if ((expected && b.hf_revision !== expected) || (b.hf_revision != null && !resolvedRevision(b.hf_revision))) throw revisionMismatch(id);
  if (b.model != null && !matchesRunModel(id, b.model)) throw revisionMismatch(id);
  checkRunPage(id, runViewHash(suppliedView, id));
  const data = runFrom(id, b);
  return suppliedView ? markAccess(data, { suppliedView }) : data;
}

function runSettings(d: RunData, previous?: string, requireDetail = false): string | undefined {
  const access = runAccess.get(d);
  return compareRunSettings(d, previous, requireDetail, access?.orderTarget, access?.orderChoices);
}

// A payment or download step may be vetoed by the current GPU's sale row.
// Check it before the first terminal line, progress event or tool result.
// Ordinary polls, log filtering and withdrawal checks need no extra read.
const needsKitDetail = (d: RunData) => d.step?.code === "buy_kit" || d.step?.code === "pull_kit" || d.step?.code === "verify_kit";
async function readForAction(session: Session, id: string, o: { timeoutMs?: number; signal?: AbortSignal; settings?: string; detail?: boolean; opening?: boolean } = {}): Promise<RunData> {
  const d = await readRun(session, id, o);
  // The same commit may occur in two repositories. An ordinary read of a
  // requested commit needs the repository too. Restricted status has no actions.
  if (expectedRunRevision(id) && !d.model) throw revisionMismatch(id);
  const previous = o.settings ?? observedSettings(id);
  const current = runSettings(d, previous);
  // Check the summary before any owner step. An interrupted detail can
  // still preserve settings that were already visible on the summary.
  rememberSettings(id, current);
  const requireDetail = hasRunDetail(previous) && !!(o.detail || o.opening || unpaid(d) || atResult(d) ||
    noKitEnd(d) || needsKitDetail(d) || d.result || d.kit_state === "payment_pending");
  // A ready summary without a named kit can only be settled after checking
  // detail. Share the original read budget even when the wait is one second.
  const unnamed = coarseReady(d);
  // A retired sale can still have a valid measured result. The wait path
  // needs the same paired read as a plain run before reporting it.
  // A finished comparison that is still settling is confirmed only by its detail. A wait that ends on it can then show it.
  const finished = awaitingSettlement(d) && !!d.result?.best;
  if (!o.detail && !requireDetail && !needsKitDetail(d) && !unnamed && !offerSuppressed(d) && !finished) return d;
  const read = await withDetail(session, d, o.signal, { timeoutMs: o.timeoutMs, requireTarget: requireDetail,
    reportDelay: o.detail && !noKitEnd(d),
    ...(unnamed && { retry: false as const }) });
  // A single legacy response can contain a disputed measurement beside an
  // independently owned kit. Preserve that distinction on the original read.
  const access = runAccess.get(read);
  if (requireDetail || !access?.measurementReview) {
    rememberSettings(id, runSettings(read, current, requireDetail));
  }
  return read;
}

/** A run read as the API answers it (GET /optimizations/{id}, and the withdraw's answer): only the members named here. */
function runFrom(id: string, b: Record<string, unknown>): RunData {
  const order = obj(b.order);
  const trace = b.trace === null || b.trace === undefined ? null : obj(b.trace);
  const step = readStep(b.step);
  const page = suppliedOrderPage(b.pay_url, id, b.run_url);
  const revision = resolvedRevision(b.hf_revision);
  const d: RunData = {
    id,
    ...(revision && { hf_revision: revision }),
    ...(typeof b.model === "string" && b.model.length <= 193 && isModelId(b.model) ? { model: b.model } : {}),
    order: { gpu_vendor: s(order.gpu_vendor, 8), gpu_name: s(order.gpu_name, 64), gpu_count: n(order.gpu_count), engine: runtimeField(order.engine, 24), engine_version: runtimeField(order.engine_version, 40) },
    state: stateNow(word(b.state, STATES), step),
    kit_state: word(b.kit_state, KIT_STATES),
    waiting_on: waitingOn(b.waiting_on),
    held_at: utcTime(b.held_at),
    trace: trace ? { accepted: trace.accepted === true,
      rows: typeof trace.rows === "number" && Number.isSafeInteger(trace.rows) && trace.rows >= 0 ? trace.rows : null } : null,
    result: runResult(b.result),
    kit: typeof obj(b.kit).kit_id === "string" && ID.test(obj(b.kit).kit_id as string) ? { kit_id: obj(b.kit).kit_id as string, state: word(obj(b.kit).state, KIT_STATES) } : null,
    step,
    run_url: orderPage(b.run_url ?? page?.replace(/\?tab=kit#run-kit$/, ""), id),
    withdrawn_reason: maybe(b.withdrawn_reason, WITHDRAWN_REASONS),
    declined_reason: maybe(b.declined_reason, DECLINED_REASONS),
    terms_version: typeof b.terms_version === "string" && TERMS_VERSION.test(b.terms_version) ? b.terms_version : null,
    ...endFacts(b),
    ...endNameOf(b),
    ...withOneJob(b),
  };
  // A missing observation can be reviewed with the owner. An explicitly unreadable one cannot confirm a choice.
  const name = order.gpu_name;
  if (name != null && (typeof name !== "string" || !d.order.gpu_name?.trim() || d.order.gpu_name !== name.slice(0, 64))) {
    d.order.gpu_name = null;
  } else if (typeof name === "string" && d.order.gpu_name && /[a-z0-9]{2}/i.test(name.slice(63, 65))) {
    // The display limit cut a word. Never turn its prefix into a complete GPU type.
    d.order.gpu_name = d.order.gpu_name.replace(/[a-z0-9]+$/i, "?");
  }
  for (const field of ["engine", "engine_version"] as const) {
    if (!d.order[field]?.trim()) d.order[field] = null;
  }
  const invalidSelection = (b.model != null && !d.model) || (b.order != null && b.order !== order) ||
    (order.engine != null && order.engine !== d.order.engine) ||
    (order.engine_version != null && order.engine_version !== d.order.engine_version) ||
    (name != null && !d.order.gpu_name) || (order.gpu_count != null && !gpuCount(order.gpu_count));
  if (invalidSelection && (unpaid(d) || needsKitDetail(d))) markAccess(d, { invalidSelection: true });
  if (!Object.hasOwn(b, "result")) markAccess(d, { omittedResult: true });
  if (page) markAccess(d, { page });
  if (b.cost === null) markAccess(d, { costWithheld: true });
  if (d.state === "no_gain" && b.order_state !== undefined) {
    markAccess(d, { noGainOrder: b.order_state === "no_gain" && b.id === id });
  }
  if (d.state === "no_gain") {
    const reason = maybe(b.end_reason, LIVE_NO_GAIN_WHY);
    const eligible = (b.id === undefined || b.id === id) && runAccess.get(d)?.noGainOrder !== false &&
      !kitOnHold(d) && !d.buyer_stopped && !d.run_cancelled && !d.kit_not_taken && b.end == null &&
      !d.withdrawn_reason && !d.declined_reason && step?.code !== "cannot_run" && step?.code !== "ended";
    if (!eligible || reason === "unknown") markAccess(d, { excludeNoGainReason: true });
    else if (reason && b.id === id && (d.result?.end == null || d.result.end === "no_kernel_gain")) {
      d.end_reason = reason;
      if (reason === "kernel_work_cut" && b.end_why === "our_fault") d.end_why = "our_fault";
    }
  }
  if (d.state === "failed" && b.id === id && b.order_state === "run_failed" && b.end == null &&
      !d.buyer_stopped && !d.run_cancelled && !d.kit_not_taken && !kitOnHold(d) && !stopPressed(b) &&
      !d.withdrawn_reason && !d.declined_reason && step?.code === "no_kit" &&
      (d.result?.end == null || d.result.end === "failed_ours")) {
    const reason = word(b.end_reason, FAILED_END_REASONS);
    if (reason !== "unknown" && (reason !== "gpu_unavailable" || b.started_at == null)) d.end_reason = reason;
  }
  const agent = b.id === undefined || b.id === id ? readAgentEnd(b) : null, gained = readAgentGain(b.agent_gain, agent);
  if (agent && !kitOnHold(d) && !d.withdrawn_reason && !d.declined_reason && !d.run_cancelled && !d.kit_not_taken) d.agent_end = agent;
  const whyNot = readCannotStart(b.agent_end_why, d.agent_end ?? null);
  if (whyNot) d.agent_end_why = whyNot;
  if (gained && d.agent_end) d.agent_gain = gained;
  // Only of a run that goes on: a question of one that ended is over, whatever a late read still carries.
  const question = d.state === "waiting" || d.state === "measuring" || d.state === "provisional" ? readQuestion(b.question) : null, last = readLastQuestion(b.last_question);
  if (question && !kitOnHold(d) && !stopPressed(b)) d.question = question;
  if (last) d.last_question = last;
  if (d.state === "failed") markAccess(d, {
    failedOrder: b.id === id && b.order_state === "run_failed" && b.end === null &&
      step?.code === "no_kit" && d.result?.end === "failed_ours",
    ...(!Object.hasOwn(b, "end") && { omittedEnd: true }),
    ...(b.run_cancelled === false && { cancelExcluded: true }),
  });
  // Old snapshots can omit the run ID. A paired order view identifies the
  // run on both reads, and a malformed registered kit is not an absent one.
  if (needsKitDetail(d) && ((b.order_state !== undefined && b.id !== id) || (obj(b.kit).kit_id != null && !d.kit))) {
    markAccess(d, { incompleteKitIdentity: true });
  }
  if (b.order_state !== undefined && (d.kit_not_taken || needsKitDetail(d))) {
    const state = b.order_state;
    markAccess(d, { orderState: state === "kit_paid" || state === "kit_delivered" || state === "result_confirmed" || state === "run_failed" ? state : null });
  }
  checkUnsoldReturn(d, b.cost);
  return currentKit(Object.assign(d, { under_review: underReview(d) }), b);
}

function withOneJob(b: Record<string, unknown>): { one_job?: RunOneJob } {
  const j = readRunOneJob(b);
  return j === null ? {} : { one_job: j };
}

/**
 * The run's detail (GET /optimizations/{id}/detail): its one-job members (target, best fit, fit table, cost, kits per GPU
 * type) and the run as its page shows it (`live`, optimization-run-live.v1: run-live.ts readRunLive) when RightNow sends
 * them. A run the live view says was cancelled before it started, or stopped, reads so (run_cancelled, buyer_stopped),
 * so it ends as that end, never as failed. A failed detail can be omitted from a status summary.
 * Before a sale, delivery or explicit GPU selection it has to answer. A 404 is lost access.
 */
export async function withDetail(session: Session, d: RunData, signal?: AbortSignal, options: { timeoutMs?: number; selectedGpu?: boolean; requireTarget?: boolean; reportDelay?: boolean; retry?: false } = {}): Promise<RunData> {
  if (runAccess.get(d)?.detailed) return d;
  try {
    const timeoutMs = Math.min(15_000, options.timeoutMs ?? 15_000);
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${d.id}/detail`, timeoutMs, signal, ...(options.retry === false ? { retry: false } : {}) });
    const read = detailOf(d, r.body ?? {}, options.requireTarget);
    if (!options.selectedGpu && needsKitDetail(read) && !consistentKitAdvice(d, read)) {
      // An earlier purchase can coexist with a locked replacement. Retain
      // both facts without offering the new purchase or an unqualified pull.
      if (read.step?.code === "buy_kit" && read.kit_state === "ready" && read.kit?.state === "locked") {
        read.step = null;
        return markAccess(read, { pending: true });
      }
      return pendingKit(read);
    }
    return read;
  } catch (e) {
    // A single full read has no outer wait to carry a server delay. Pass it
    // to the scoped retry handler before offering another action or opening a page.
    if (options.reportDelay && e instanceof CliError && (e.code === "rate_limited" || e.code === "server") &&
        typeof e.data?.retry_after_s === "number") throw e;
    // Let the original wait own the retry budget, including Retry-After.
    if (isRunMismatch(e) || needsKitDetail(d) || coarseReady(d) || unpaid(d) || options.selectedGpu || options.requireTarget) throw e;
    return finalReading(d);
  }
}

/** The order is authoritative. Never present the end of an earlier attempt
 * as part of a new one, or override an explicit cancellation or stop. */
export function matchesLiveState(d: RunData, live: RunLive): boolean {
  const kind = endedKind(d);
  if (d.state === "no_gain") return live.phase === "ended" && live.result === "no_gain";
  if (kind === "cancelled" || kind === "stopped") return live.phase === "ended" && liveEnd(live) === kind;
  if (kind !== null) return false;
  if (d.kit_not_taken) {
    // Some owner reads carry a full return only in the matching live view.
    // Never promote an older partial return, a different end or an absent amount.
    const money = live.money;
    return d.state === "failed" && d.step?.code === "no_kit" && runAccess.get(d)?.orderState === "run_failed" &&
      live.phase === "ended" && live.result === "ended_ours" && money !== null &&
      money.return_reason === "our_fault" && money.charged_cents === 0 && money.returned_cents === money.held_cents;
  }
  if (d.state === "failed") {
    if (live.phase !== "ended" || (live.result === "cancelled" && runAccess.get(d)?.cancelExcluded)) return false;
    // On older summaries that omit the order end, the live order can establish
    // a Stop even when the attempt itself failed. An explicit end stays authoritative.
    if (d.result?.end === "failed_ours") return live.result === "ended_ours" ||
      (live.result === "stopped" && runAccess.get(d)?.omittedEnd === true);
    return live.result !== "gain_confirmed" && live.result !== "no_gain";
  }
  if (atResult(d)) return live.phase === "ended" && live.result === "gain_confirmed";
  return live.phase !== "ended";
}

/** Detail stores the original pair first, ahead of any alternatives. Never
 * filter a bad first row out and promote the next one. Only retain identity. */
function orderChoices(value: unknown): Candidate[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > MAX_ORDER_CHOICES) return;
  const result: Candidate[] = [];
  for (const row of value) {
    const { gpu_kind, gpu_count } = obj(row);
    const kind = kindOf(gpu_kind);
    if (!kind || !gpuCount(gpu_count) || result.some(c => c.gpu_kind === kind)) return;
    result.push({ gpu_kind: kind, gpu_count });
  }
  return result;
}

/** A failed, unsold run can have a full return, never an old partial settlement.
 * Never infer a missing charge or repeat the same return from two snapshots. */
function checkUnsoldReturn(d: RunData, rawCost: unknown, summary?: RunData, view?: RunLive | null): void {
  if (!d.kit_not_taken || d.state !== "failed") return;
  const cost = d.one_job?.cost, first = summary?.one_job?.cost, money = view?.money;
  const held = first?.held_cents ?? cost?.held_cents ?? money?.held_cents;
  const raw = obj(rawCost);
  const conflict = runAccess.get(d)?.returnConflict ||
    (cost?.held_cents != null && cost.held_cents !== held) ||
    (money && (money.held_cents !== held || (money.returned_cents !== null && !d.live))) ||
    ((raw.charged_cents != null || raw.returned_cents != null) &&
      (raw.charged_cents !== 0 || cost?.held_cents == null || cost.returned_cents !== cost.held_cents));
  if (conflict) {
    markAccess(d, { returnConflict: true });
    if (cost && d.one_job) d.one_job = { ...d.one_job, cost: { ...cost, charged_cents: null, returned_cents: null } };
  }
  if (conflict) delete d.live;
}

/** A run read with what its detail adds: its one-job members and its live view, each only when it reads. */
export function detailOf(d: RunData, body: Record<string, unknown>, requireTarget = false): RunData {
  // Detail need not repeat the commit. It may never substitute another for the status.
  if (body.hf_revision != null && (!resolvedRevision(body.hf_revision) ||
      (d.hf_revision && body.hf_revision !== d.hf_revision))) throw revisionMismatch(d.id);
  if (body.model != null && !matchesRunModel(d.id, body.model)) throw revisionMismatch(d.id);
  if (d.hf_revision && d.model && body.model != null &&
      (typeof body.model !== "string" || d.model.toLowerCase() !== body.model.toLowerCase())) throw revisionMismatch(d.id);
  const one = body.one_job;
  const rawChoices = obj(one).candidates;
  const choices = orderChoices(rawChoices);
  const invalid = rawChoices !== undefined && (!choices || (d.order?.gpu_count != null && choices[0]!.gpu_count !== d.order.gpu_count));
  const j = typeof one === "object" && one !== null && !Array.isArray(one) ? readRunOneJob(one as Record<string, unknown>) : null;
  const view = readRunLive(body.live, d.id);
  // Keep both sides of a disagreement for the independent kit access check.
  const live = view && ((atResult(d) && endedKind(d) === null) || matchesLiveState(d, view)) ? view : null;
  const end = d.state === "failed" ? liveEnd(live) : null;
  const read = currentKit(markAccess({
    ...d,
    // A requested target must come from detail even when the first summary included it.
    ...(j !== null ? { one_job: j } : requireTarget ? { one_job: undefined } : {}),
    ...(live !== null ? { live } : {}),
    ...(end === "cancelled" ? { run_cancelled: true as const } : end === "stopped" ? { buyer_stopped: true as const } : {}),
  }, { ...runAccess.get(d), detailed: true, ...(choices && { orderChoices: choices }), noTarget: j !== null && obj(one).target === null ? true : undefined,
    ...(body.live != null && live?.result !== "ended_ours" && { failedOrder: false }),
    ...(invalid && { invalidSelection: true }) }), body, true);
  reconcileEndReason(read, body);
  checkUnsoldReturn(read, obj(one).cost, d, view);
  // If a read explicitly withholds money, do not carry another snapshot's
  // figures into a changed view of the included order.
  if (runAccess.get(read)?.separateSaleExcluded &&
      (runAccess.get(d)?.costWithheld || obj(one).cost === null || obj(body.live).money === null) &&
      (read.live?.money || read.one_job?.cost || d.one_job?.cost)) {
    if (read.live) read.live = { ...read.live, money: null };
    if (read.one_job) read.one_job = { ...read.one_job, cost: null };
    markAccess(read, { costConflict: true });
  }
  compareAmounts(read);
  const checked = compareMeasurement(d, read, body);
  return includedAdvice(d, checked, body, j);
}

// Only a matching order or its own live view can explain an end. An
// attempt can finish earlier and can have a different reason.
function reconcileEndReason(read: RunData, body: Record<string, unknown>): void {
  const end = read.end_reason;
  const live = read.live;
  const raw = obj(body.live);
  const conflict = (body.id != null && body.id !== read.id) || stopPressed(body) ||
    body.end != null || kitOnHold(read) || read.buyer_stopped || read.run_cancelled;
  if (end === "gpu_unavailable" || end === "hf_access_lost") {
    if (conflict || read.state !== "failed" || (body.state != null && body.state !== "run_failed" && body.state !== "failed") ||
        (body.end_reason != null && body.end_reason !== end) || obj(raw.stop).requested_at != null ||
        (body.live != null && live?.result !== "ended_ours" && !(end === "hf_access_lost" && live?.result === "could_not_run")) ||
        (end === "gpu_unavailable" && (raw.started_at != null || body.started_at != null))) delete read.end_reason;
    return;
  }
  const why = end ?? live?.no_gain_why;
  if (!why) return;
  if (conflict || read.state !== "no_gain" || runAccess.get(read)?.excludeNoGainReason ||
      (why === "budget_reached" && read.result?.end != null && read.result.end !== "no_kernel_gain") ||
      (body.state != null && body.state !== "no_gain") || (body.end_reason != null && body.end_reason !== why) ||
      (body.live != null && live?.result !== "no_gain") || (raw.no_gain_why != null && raw.no_gain_why !== why)) {
    delete read.end_reason;
    delete read.end_why;
    if (live) read.live = { ...live, no_gain_why: null, end_why: undefined, money: live.money?.return_reason === "not_confirmed"
      ? { ...live.money, return_reason: null } : live.money };
  } else if (why === "kernel_work_cut" && live?.money?.return_reason === "our_fault") {
    read.live = { ...live, money: { ...live.money, return_reason: null } };
  }
}

// These are two readings of one order. A charge so far is not a final
// charge. Compare the holds when present and like-for-like final amounts.
// Keep the actual readings separate even if they differ by only one cent.
function compareAmounts(d: RunData): void {
  const live = d.live?.money, cost = d.one_job?.cost;
  if (!live || !cost || awaitingSettlement(d) || d.kit_not_taken) return;
  const held = cost.held_cents != null && live.held_cents !== cost.held_cents;
  const final = live.returned_cents != null && cost.returned_cents != null &&
    (live.returned_cents !== cost.returned_cents ||
      (cost.charged_cents != null && live.charged_cents !== cost.charged_cents));
  if (!held && !final) return;
  markAccess(d, { costConflict: true });
  if (!unpaid(d)) return;
  // Do not revoke a separately purchased kit or turn a refused offer into
  // an instruction to download a different kit from the same order.
  d.step = null;
  if (d.waiting_on === "payment") d.waiting_on = "none";
  if (d.live?.kit === "for_sale") d.live = { ...d.live, kit: null };
  markAccess(d, { offerSuppressed: true });
}

const REVIEW_WORDS = {
  target: "The target and measured result do not agree.",
  load: "The reported loads do not match.",
  incomplete: "The comparison is incomplete.",
  outputs: "The output check does not confirm a match on the tested requests.",
  timing: "The reported times do not confirm a speedup.",
  times: "The run and live times do not agree.",
  gain: "The reported gains disagree.",
  candidate: "The run's hardware and measured load could not be confirmed.",
  sample: "The candidate times and live reading do not agree.",
  kit: "The kit does not match the measured result.",
  end: "The run status and result differ.",
} as const;
type MeasurementReason = keyof typeof REVIEW_WORDS;
const baseline = (b?: LiveBest | null) => b ? { stock_ms_per_token: b.stock_ms_per_token, at_load: b.at_load } : null;
type MeasurementReview = { reason: MeasurementReason; run: ReturnType<typeof baseline>; live: ReturnType<typeof baseline> };

// The live reading never says more than the run proved, so another record of it can read a closer match, never a weaker one.
const asClose = (grade: unknown, outputs: LiveBest["outputs"]) => grade === outputs || (grade === "identical" && outputs === "near_identical");

// A kit's deployment quantity is independent of the device count used for
// measurement. Use only the measured candidate and the original order here.
function candidateIssue(d: RunData, raw: Record<string, unknown>, best: LiveBest, sale: boolean): MeasurementReason | null {
  const choices = runAccess.get(d)?.orderChoices;
  const choice = choices?.[0];
  const candidate = obj(Array.isArray(raw.candidates) && raw.candidates[0]);
  if (!choice || !Array.isArray(raw.candidates) || raw.candidates.slice(1).some(c => obj(c).stage === "confirmed") ||
      choice.gpu_count !== d.order.gpu_count ||
      !d.order.gpu_name || !matchesParts(choice.gpu_kind.split(/[_-]+/), deviceLabel(d.order.gpu_name).split(/[_-]+/)) ||
      candidate.stage !== "confirmed" || !asClose(candidate.grade, best.outputs) ||
      obj(candidate.stock).at_load !== best.at_load || obj(candidate.best).at_load !== best.at_load) return "candidate";
  // Only the order's own p50 row repeats this measurement. The fit table
  // can describe other loads and a different rounding convention.
  if (obj(obj(candidate.stock).ms_per_token).p50 !== best.stock_ms_per_token ||
      obj(obj(candidate.best).ms_per_token).p50 !== best.best_ms_per_token) return "sample";
  const kit = obj(Array.isArray(raw.kits) && raw.kits[0]);
  if (!sale && (kit.state === "not_offered" || (kit.grade == null && kit.confirmed_gain_pct == null))) return null;
  // The run's end stores the smaller of the live gain and the sealed kit's own. Only a kit that claims more contradicts it.
  const gain = kit.confirmed_gain_pct;
  if (!Array.isArray(raw.kits) || raw.kits.length !== 1 || kit.gpu_kind !== choice.gpu_kind || !asClose(kit.grade, best.outputs) ||
      typeof gain !== "number" || !(gain > 0) || best.gain_pct === null || gain > best.gain_pct) return "kit";
  return null;
}

function readingIssue(best: LiveBest, load?: number): MeasurementReason | null {
  if (!best.confirmed || best.gain_pct == null || best.gain_pct <= 0) return "incomplete";
  if (load !== undefined && best.at_load !== load) return "load";
  const ms = best.best_ms_per_token;
  return ms == null || ms <= 0 || ms > best.stock_ms_per_token ? "timing" : null;
}

// An older summary can omit the entire result. Its page is read-only.
// Flag contradictory detail even when the first reading is absent.
function legacyOfferIssue(d: RunData, raw: Record<string, unknown>, one: Record<string, unknown>, load?: number): MeasurementReason | null {
  const kit = obj(Array.isArray(one.kits) && one.kits[0]);
  if (!Object.hasOwn(raw, "best") && !Object.hasOwn(one, "candidates") &&
      kit.grade == null && kit.confirmed_gain_pct == null &&
      !d.one_job?.fit_table.some(row => row.stock_ms !== null || row.ours_ms !== null) &&
      !d.live?.tries.some(t => t.gain_pct != null)) return null;
  const best = d.live?.best;
  if (!best) return "incomplete";
  if (best.outputs !== "identical") return "outputs";
  return readingIssue(best, load) ?? candidateIssue(d, one, best, true);
}

/** Each snapshot describes the same confirmed comparison. Never derive a
 * percentage from rounded times, or pair event rows to fill a missing best. */
function comparisonIssue(d: RunData, one: unknown, sale: boolean, load?: number): MeasurementReason | null {
  const r = d.result, a = r?.best, b = d.live?.best;
  if (!r || !a || !b || (sale && r.end !== "gain_confirmed")) return "incomplete";
  const issue = readingIssue(a, load) ?? readingIssue(b, a.at_load);
  if (issue) return issue;
  const exact = r.grade === "exact" && r.identical_on_tested === true && a.outputs === "identical";
  const tiny = !sale && r.grade === "tiny" && r.identical_on_tested !== true && a.outputs === "near_identical";
  if (a.outputs !== b.outputs || (!exact && !tiny)) return "outputs";
  if (a.gain_pct !== b.gain_pct) return "gain";
  if (a.stock_ms_per_token !== b.stock_ms_per_token || a.best_ms_per_token !== b.best_ms_per_token) return "times";
  return sale || one != null ? candidateIssue(d, obj(one), b, sale) : null;
}

/** The target verdict belongs to the live reading. The summary and live
 * comparison repeat the same observation, including both times and load. */
function compareMeasurement(summary: RunData, read: RunData, detail: Record<string, unknown>): RunData {
  const live = read.live;
  if (!atResult(read) || endedKind(read) !== null || kitOnHold(read) || conflictingKitEnd(read)) return read;
  // A version that our own judge kept was measured in pairs, request by request: its gain stands on the order, and no read
  // has two rates to compare. Rates beside it would be another run's, so those are still held against each other.
  if (read.agent_end === "kept" && read.agent_gain && !read.result?.best && !live?.best) return read;
  const first = summary.one_job?.target, job = read.one_job?.target;
  const raw = obj(detail.live), fromJob = obj(detail.one_job);
  const target = live?.target;
  const asked = first ?? job;
  const different = !!(first && job && (first.value !== job.value || first.at_load !== job.at_load)) ||
    !!(target && asked && (target.value_tenths_ms / 10 !== asked.value || target.at_load !== asked.at_load));
  // Legacy summaries may omit either target. A supplied target must be readable.
  const invalid = (fromJob.target != null && !job) || !!(live && raw.target != null && !target) ||
    !!(live && ((target && fromJob.target === null) || (job && raw.target === null)));
  const verdict = raw.target_verdict;
  const judged = !!live && (verdict === "met" || verdict === "missed");
  const best = live?.best, ms = best?.best_ms_per_token;
  // The live reader compares hundredths of a millisecond. The target uses tenths.
  const measured = ms == null ? null : Math.round(ms * 100);
  const inconsistent = judged && (!target || !best?.confirmed || !best.outputs ||
    measured == null || measured <= 0 || best.at_load !== target.at_load ||
    (verdict === "met" ? measured > target.value_tenths_ms * 10 : measured <= target.value_tenths_ms * 10));
  const sale = !hideKitSteps(read) && (summary.step?.code === "buy_kit" || raw.kit === "for_sale");
  // Old replies can omit result entirely. They cannot establish a current
  // payer or a measured comparison. Keep only the ordinary run page.
  const legacy = runAccess.get(summary)?.omittedResult === true;
  const pending = awaitingSettlement(read) && !read.result?.best && !live?.best;
  const check = sale || !!read.result?.best || !!live?.best || read.result?.identical_on_tested === true ||
    live?.result === "gain_confirmed";
  const load = asked?.at_load ?? target?.at_load;
  const reason = !pending && resultContradictsKit(read) && (read.result || sale) ? "end" :
    different || invalid || inconsistent ? "target" :
    legacy && sale ? legacyOfferIssue(read, raw, fromJob, load) :
    legacy || pending || !check ? null : comparisonIssue(read, detail.one_job, sale, load);
  if (!reason && !legacy && !pending) return read;

  // Keep independently checked ownership. An offer is never permission to charge.
  const offer = (!!reason && summary.step?.code === "buy_kit") || (legacy && read.step?.code === "buy_kit");
  if (offer) {
    read.step = null;
    if (read.waiting_on === "payment") read.waiting_on = "none";
    if (reason === "end" && read.kit_state !== "ready") pendingKit(read);
  }
  if (read.one_job) read.one_job = { ...read.one_job, best_fit: null, fit_table: [],
    target: different || invalid ? null : read.one_job.target,
    kits: read.one_job.kits.map(k => ({ ...k, gain_pct: null })) };
  if (live) read.live = { ...live, target: different || invalid ? null : live.target,
    target_verdict: null, best: null, tries: live.tries.map(t => ({ ...t, gain_pct: null })),
    kit: (reason || offer) && live.kit === "for_sale" ? null : live.kit };
  // The order target is independent of the live measurement. Keep the original
  // validated target for local continuity checks even when neither is displayed.
  return markAccess(read, { hideComparison: true,
    ...(reason && { measurementReview: { reason, run: baseline(read.result?.best), live: baseline(live?.best) } }),
    ...(job && { orderTarget: job }), ...(offer && { offerSuppressed: true }) });
}

// A short wait, interruption or optional detail failure can end with the
// summary alone. Never give it more authority than a completed two-part read.
function finalReading(d: RunData): RunData {
  const access = runAccess.get(d);
  if (access?.detailed || access?.hideComparison || !atResult(d) || (!d.result?.best && !d.result?.identical_on_tested)) return d;
  return compareMeasurement(d, markAccess({ ...d }, { ...access }), {});
}

export const hideComparison = (d: RunData) => runAccess.get(d)?.hideComparison === true || conflictingKitEnd(d);
const offerSuppressed = (d: RunData) => runAccess.get(d)?.offerSuppressed === true;
const disputedOffer = (d: RunData) => offerSuppressed(d) &&
  (runAccess.get(d)?.separateSaleExcluded === true || runAccess.get(d)?.costConflict === true || hideComparison(d));


/**
 * --gpu on kit pull: a GPU type this run made a kit for (its detail's kits, else its own GPU), or a refusal. The type is
 * matched whole, never as a part of another: h20 is not h200, and b20 is not b200.
 */
async function kitFor(session: Session, id: string, gpu: string, noSend: boolean): Promise<void> {
  const run = await withDetail(session, await readRun(session, id), undefined, { selectedGpu: true });
  const rows = run.one_job?.kits ?? [];
  const kinds = rows.filter((k) => k.state !== "not_offered").map((k) => k.gpu_kind);
  const own = run.order.gpu_name;
  const access = runAccess.get(run);
  const original = access?.orderChoices?.[0];
  if (!noKitEnd(run) && !access?.invalidRows && !access?.invalidSelection && !access?.pending && !access?.separateSaleExcluded &&
      (rows.length ? kinds.includes(gpu) : original ? original.gpu_kind === gpu : own !== null && gpuNamed(gpuWords(own), gpu))) return;
  // A different GPU or a newer kit needs its own selection. Do not suggest an unqualified pull.
  const keep = noSend ? " Keep --no-send on any later approved download." : "";
  throw new CliError("kit_not_offered", `This run has no kit for ${gpu}.`, "refused",
    `Nothing was downloaded.${keep} Check kit availability for this run with ${nextLine(nextStep(["run"], { name: "id", value: id }), true)}`);
}

// Measurement can finish before settlement. The feed cannot establish the
// final amounts or tell a buyer why a kit has not been offered.
export function awaitingSettlement(d: RunData | RunRow): boolean {
  return atResult(d) && endedKind(d) === null && (d.step?.code === "settling" ||
    ("kit" in d && d.kit_not_taken === true && runAccess.get(d)?.orderState === "result_confirmed"));
}

/** These runs cannot offer a kit, even if an earlier state still says ready or clearing. */
function noKitEnd(d: RunRow | RunData): boolean {
  return d.kit_not_taken === true || d.state === "no_gain" || d.state === "failed" || endedKind(d) !== null || d.step?.code === "no_kit";
}

/** A run that ends without a kit says so in one word everywhere, whatever an earlier read left behind. */
function oneKitWord<T extends RunRow | RunData>(d: T): T {
  return noKitEnd(d) && !kitOnHold(d) && !conflictingKitEnd(d) ? { ...d, kit_state: "none" } : d;
}

/** A paused run is distinct from the review of a result. Neither offers a kit action. */
export function kitOnHold(d: RunRow | RunData): boolean {
  return d.waiting_on === "review" || d.step?.code === "held" || d.step?.code === "in_review" || d.held_at != null;
}

/** Before a run starts, a pending review has no paused work or measured result. */
function waitingReview(d: RunRow | RunData): boolean {
  return d.state === "waiting" && d.held_at == null && d.step?.code !== "held" &&
    (d.waiting_on === "review" || d.step?.code === "in_review");
}

function hideKitSteps(d: RunRow | RunData): boolean {
  return noKitEnd(d) || kitOnHold(d) || awaitingSettlement(d) || d.step?.code === "sale_not_open";
}

function atResult(d: RunRow | RunData): boolean {
  return d.state === "confirmed" || d.state === "verified";
}

/** A measured result without a sale has its own end. A bare no_kit step
 * beside a confirmed result cannot tell us which reading is current. */
function conflictingKitEnd(d: RunRow | RunData): boolean {
  return atResult(d) && d.step?.code === "no_kit" && !d.kit_not_taken && endedKind(d) === null;
}

function pendingKit<T extends RunData>(d: T): T {
  d.step = null;
  d.kit_state = "unknown";
  if (d.kit) d.kit = { ...d.kit, state: "unknown" };
  markAccess(d, { pending: true });
  return d;
}

// Access can change after delivery or a successful check. A lock on those
// reads says nothing about its cause, or about an earlier measured gain.
const deliveryLocked = (d: RunData) => runAccess.get(d)?.deliveryLocked === true;
const previouslyVerified = (d: RunData) => d.state === "verified" && d.step?.code === "done";

// Check advice after both reads. Keep the explicit download's access checks
// independent of a stale suggestion, including for a kit already purchased.
function resultContradictsKit(d: RunData): boolean {
  // The latest attempt can report an ending even without a live view. Neither
  // reading can authorize a kit action over the other's contradictory result.
  if (d.result?.end != null && d.result.end !== "gain_confirmed") return true;
  return !!d.live && (d.live.phase !== "ended" || d.live.result !== "gain_confirmed");
}

function consistentKitAdvice(summary: RunData, detail: RunData): boolean {
  if (runAccess.get(summary)?.incompleteKitIdentity || resultContradictsKit(detail)) return false;
  const earlier = summary.one_job?.kits[0], later = detail.one_job?.kits[0];
  if (earlier?.kit_id && later?.kit_id && earlier.kit_id !== later.kit_id) return false;
  const first = runAccess.get(detail)?.orderChoices?.[0];
  if (first) return [earlier, later].every(row => !row || row.gpu_kind === first.gpu_kind);
  const words = deviceLabel(summary.order.gpu_name ?? "").split(/[_-]+/).filter(Boolean);
  return [earlier, later].every(row => !row || matchesParts(row.gpu_kind.toLowerCase().split(/[_-]+/).filter(Boolean), words));
}

// The two reads can straddle a payment, lock or return. A detail can rule
// out the earlier action, never supply a new one. Old readers omitted live.
function agreesWithKit(d: RunData, raw: unknown, action: "buy_kit" | "pull_kit" | "verify_kit", detail?: Record<string, unknown>): boolean {
  const state = runAccess.get(d)?.orderState;
  const required = action === "buy_kit" ? "result_confirmed" : action === "pull_kit" ? "kit_paid" : "kit_delivered";
  if (state !== undefined && state !== required) return false;
  if (detail?.state !== undefined && detail.state !== required) return false;
  const current = readStep(detail?.step);
  const step = current?.code;
  if (detail?.step !== undefined && (step !== action || current?.who !== STEP_WHO_OF[action])) return false;
  if (detail && state !== undefined && (detail.id !== d.id || step !== action || detail.state !== state)) return false;
  // The CLI step view checks actual locks but may omit kit facts. A paid
  // run can therefore have an explicit null and a fallback locked GPU row.
  // Only a matching pair of paid reads can disambiguate that row.
  const paid = action === "pull_kit" && step === action && detail?.id === d.id &&
    state === "kit_paid" && detail.state === state;
  if (detail?.live !== undefined) {
    const missingFacts = paid && d.live != null && obj(detail.live).kit === null;
    if (!missingFacts && d.live?.kit !== (action === "buy_kit" ? "for_sale" : "ready")) return false;
  }
  // Check raw length too: readRunOneJob drops unreadable rows on display.
  if (raw === undefined) return true;
  const rows = d.one_job?.kits ?? [];
  if (!Array.isArray(raw) || raw.length !== 1 || rows.length !== 1) return false;
  const row = rows[0]!;
  const first = runAccess.get(d)?.orderChoices?.[0];
  if (first ? first.gpu_kind !== row.gpu_kind : d.order.gpu_name && !gpuNamed(gpuWords(d.order.gpu_name), row.gpu_kind)) return false;
  if (row.kit_id && d.kit && row.kit_id !== d.kit.kit_id) return false;
  if (obj(raw[0]).kit_id != null && !row.kit_id) return false;
  if (action !== "buy_kit" && !row.kit_id) return false;
  if (paid && row.state === "locked") return true;
  return row.state === (action === "buy_kit" ? "locked" : "ready");
}

// Withheld figures are normal for readers who do not pay. A reported
// settlement must agree with the hold and must not be a whole return.
function includedCost(raw: unknown, cost: RunOneJob["cost"] | undefined): boolean {
  if (raw == null) return true;
  if (!cost || cost.held_cents == null || cost.charged_cents == null || cost.returned_cents == null) return false;
  return cost.charged_cents > 0 && cost.charged_cents + cost.returned_cents === cost.held_cents &&
    (obj(raw).charged_cents == null || obj(raw).charged_cents === cost.charged_cents);
}

// A summary on its own never offers an included kit. Keep only the exact
// validated identity and role while reading detail, out of display data.
function rememberIncluded(d: RunData, b: Record<string, unknown>) {
  const access = runAccess.get(d), step = d.step;
  if (d.kit?.state !== "ready" || !includedReady(b, d.kit.kit_id, d.hf_revision) ||
      !noIncludedConflict(obj(b.kit), d.kit.kit_id, d.hf_revision) ||
      b.id !== d.id || d.state !== "confirmed" || d.kit_state !== "ready" ||
      d.result?.end !== "gain_confirmed" || hideKitSteps(d) ||
      access?.incompleteKitIdentity || access?.invalidSelection || step?.who !== "customer" ||
      !includedCost(b.cost, d.one_job?.cost)) return;
  if (step.code !== "pull_kit" && step.code !== "verify_kit") return;
  if (!access?.orderState || !agreesWithKit(d, b.kits, step.code)) return;
  if (Array.isArray(b.kits) && !noIncludedConflict(obj(b.kits[0]), d.kit.kit_id, d.hf_revision)) return;
  markAccess(d, { includedCandidate: { id: d.kit.kit_id, step, gpu: d.one_job?.kits[0]?.gpu_kind } });
}

function includedAdvice(summary: RunData, d: RunData, body: Record<string, unknown>, job: RunOneJob | null): RunData {
  const access = runAccess.get(d), prior = access?.includedCandidate;
  const live = d.live, raw = obj(body.live), order = obj(body.one_job);
  const row = job?.kits[0];
  const cost = summary.one_job?.cost, final = job?.cost ?? live?.money;
  const reason = obj(raw.money).return_reason;
  if (!access || !prior || !includedReady(body, prior.id, d.hf_revision) || body.id !== d.id || body.state !== access.orderState ||
      ![raw, obj(body.kit), order, obj(Array.isArray(order.kits) && order.kits[0])]
        .every(part => noIncludedConflict(part, prior.id, d.hf_revision)) ||
      (cost && final && (cost.held_cents !== final.held_cents || cost.charged_cents !== final.charged_cents ||
        cost.returned_cents !== final.returned_cents)) || (reason != null && reason !== "unused") ||
      access.invalidSelection || access.invalidRows || access.costConflict || access.measurementReview ||
      hideComparison(d) || hideKitSteps(d) || resultContradictsKit(d) ||
      !live || raw.kit !== "ready" || obj(raw.stop).requested_at != null || obj(raw.stop).can === true ||
      (raw.money != null && (!live.money?.charged_cents || live.money.held_cents > live.money.at_most_cents)) ||
      (prior.gpu !== undefined && row?.gpu_kind !== prior.gpu) ||
      !includedCost(order.cost, job?.cost) || !row || row.state !== "ready" || row.kit_id !== prior.id ||
      (body.kit !== undefined && (obj(body.kit).state !== "ready" || obj(body.kit).kit_id !== prior.id))) return d;
  // Reuse the existing step, hardware and kit identity checks. A selector
  // cannot repair a stale payment, a lost permission or a missing kit.
  const { gpu_kind, kit_id, state, gain_pct } = row;
  const ready = markAccess({ ...d, one_job: { ...job, kits: [{ gpu_kind, kit_id, state, gain_pct }] },
    live: { ...live, kit: "ready" },
    kit: { kit_id: prior.id, state: "ready" }, kit_state: "ready", step: prior.step,
    compiled_kit_included: true, kit_delivery: { state: "ready", reason: null } },
    { ...access, pending: undefined, offerSuppressed: undefined, separateSaleExcluded: undefined });
  return agreesWithKit(ready, order.kits, prior.step.code === "pull_kit" ? "pull_kit" : "verify_kit", body) &&
    consistentKitAdvice(summary, ready) ? ready : d;
}

/** Normalize one response before deriving terminal, progress, JSON and MCP output. */
function currentKit<T extends RunRow | RunData>(d: T, source: Record<string, unknown>, second = false): T {
  const detail = second ? source : undefined;
  const rawKits = !second ? source.kits : source.one_job === undefined ? undefined : obj(source.one_job).kits ?? null;
  // Validate the original rows, before hiding unconfirmed kit access.
  if ("kit" in d && rawKits !== undefined && (!Array.isArray(rawKits) || rawKits.length === 0 || rawKits.length !== d.one_job?.kits.length ||
      d.one_job.kits.some(k => k.state === "unknown"))) markAccess(d, { invalidRows: true });
  // Either read can retire a separate sale. Never turn a delivery under
  // different terms into Buy, a payment reminder or an old paid-kit step.
  if (!separateKitSale(source) || ("kit" in d && runAccess.get(d)?.separateSaleExcluded)) {
    const code = d.step?.code;
    if (!second && "kit" in d) rememberIncluded(d, source);
    const setup = d.state === "waiting" && (code === "start_run" || code === "pay_run" || code === "add_funds");
    const unavailable = atResult(d) && !noKitEnd(d) && !kitOnHold(d) && !awaitingSettlement(d);
    if (code && (["buy_kit", "pull_kit", "verify_kit", "kit_locked", "kit_clearing", "check_below", "sale_not_open", "done"].includes(code) ||
        (!setup && OWNER_PRESSES.includes(code)))) d.step = null;
    if (!setup && d.waiting_on === "payment") d.waiting_on = "none";
    d.kit_state = "unknown";
    if ("kit" in d) {
      d.kit = null;
      if (d.live) d.live = { ...d.live, kit: null };
      if (d.one_job) d.one_job = { ...d.one_job, kits: [] };
      markAccess(d, { separateSaleExcluded: true, ...(unavailable && { pending: true, offerSuppressed: true }) });
    }
  }
  // A sale can close between the two reads. Only this run's confirmed
  // detail can retire an older Buy step. Never infer closure from a lock.
  const later = d.step?.code === "buy_kit" && detail?.id === d.id && detail.state === "result_confirmed"
    ? readStep(detail.step) : null;
  if (later?.code === "sale_not_open" && later.who === "us") d.step = later;
  const blocked = hideKitSteps(d);
  if (d.step?.code === "sale_not_open") {
    if (d.state !== "confirmed" || d.step.who !== "us" || kitOnHold(d) || noKitEnd(d)) d.step = null;
    else d.step = { ...d.step, until_utc: null };
    if (d.waiting_on === "payment") d.waiting_on = "none";
  }
  const code = d.step?.code;
  const setup = code === "pay_run" || code === "start_run" || code === "add_funds";
  const requiresPage = code === "pay_run" || code === "start_run" || code === "buy_kit";
  const hasPage = "kit" in d && runAccess.get(d)?.page;
  const needsActor = code && code !== "unknown" && (OWNER_PRESSES.includes(code) || code === "pull_kit" || code === "verify_kit");
  const wrongActor = needsActor && d.step?.who !== STEP_WHO_OF[code];
  // An order page is also a read link. With both amounts explicitly
  // withheld, it cannot support Buy. Older replies can omit either field.
  const withheld = code === "buy_kit" && obj(detail?.one_job).cost === null && obj(detail?.live).money === null;
  // Apply the same action rule on a later read of the run, including its detail.
  const invalidSelection = "kit" in d && runAccess.get(d)?.invalidSelection;
  if (wrongActor || withheld || invalidSelection || (setup && (d.state !== "waiting" || d.waiting_on === "start")) ||
      (requiresPage && (!hasPage || (setup && hasPage.endsWith("?tab=kit#run-kit"))))) {
    d.step = null;
    if (code === "buy_kit" && d.waiting_on === "payment") d.waiting_on = "none";
    // Retiring a stale owner step must not expose a different kit action from the summary.
    if (d.kit_state === "ready" || d.kit_state === "payment_pending") d.kit_state = "unknown";
    if ("kit" in d && d.kit) d.kit = null;
  }
  if (blocked || !atResult(d)) {
    if (awaitingSettlement(d)) {
      if (d.step?.code === "no_kit") d.step = null;
      if (d.waiting_on === "payment") d.waiting_on = "none";
      // Preserve the hold and measurement, but neither source can finalize the money yet.
      if ("one_job" in d && d.one_job?.cost) d.one_job = { ...d.one_job, cost: { ...d.one_job.cost, charged_cents: null, returned_cents: null } };
      if ("live" in d && d.live?.money) d.live = { ...d.live, money: { ...d.live.money, charged_cents: null, returned_cents: null, return_reason: null } };
    }
    if (noKitEnd(d) && d.waiting_on === "payment") d.waiting_on = "none";
    if (code && ((blocked && OWNER_PRESSES.includes(code)) || ["kit_locked", "buy_kit", "pull_kit", "verify_kit", "kit_clearing", "check_below", "done"].includes(code))) d.step = null;
    if (d.kit_state === "ready" || d.kit_state === "payment_pending") d.kit_state = "unknown";
    if ("kit" in d && d.kit !== null) d.kit = null;
    return d;
  }
  if (!("kit" in d)) {
    // List entries have neither the exact kit nor the payment link. Read the run first.
    if (code === "pull_kit" || (code === "verify_kit" && d.kit_state === "locked")) d.step = null;
    if (code === "buy_kit" && d.kit_state === "ready") d.kit_state = "unknown";
    return d;
  }
  // An inventory row can still list a built kit as ready. It cannot open
  // access or overrule a lock, even if the two reads straddled a change.
  const received = (d.state === "confirmed" && code === "verify_kit" && runAccess.get(d)?.orderState === "kit_delivered") ||
    previouslyVerified(d);
  if (deliveryLocked(d) || (received && (d.kit_state === "locked" || d.kit?.state === "locked" || d.live?.kit === "locked"))) {
    if (code === "verify_kit") d.step = null;
    d.kit_state = "locked";
    if (d.kit) d.kit = { ...d.kit, state: "locked" };
    if (d.live && d.live.kit !== "locked") d.live = { ...d.live, kit: null };
    // Keep the existing restriction on a disputed verify step. A historical
    // check alone has never decided an explicit download request.
    markAccess(d, { deliveryLocked: true, ...(code === "verify_kit" && { pending: true }) });
    return d;
  }
  if (code === "buy_kit" || code === "pull_kit" || (code === "verify_kit" && runAccess.get(d)?.orderState !== undefined)) {
    if (!d.step || d.state !== "confirmed" || !agreesWithKit(d, rawKits, code, detail)) {
      pendingKit(d);
    } else if (code === "verify_kit") {
      if (d.kit_state !== "ready" || d.kit?.state !== "ready") pendingKit(d);
    } else if (code === "pull_kit") {
      // Both coarse fields still say payment_pending on an unlocked purchase.
      // A null kit, a closed status or an unreadable ID cannot imply delivery.
      if (!d.kit || !["ready", "payment_pending"].includes(d.kit.state) ||
          !["ready", "payment_pending"].includes(d.kit_state)) pendingKit(d);
      else {
        d.kit = { ...d.kit, state: "ready" };
        d.kit_state = "ready";
      }
    }
  }
  // The step may already have been withdrawn on the summary, before
  // detail supplied the listing. Do not leave an agent a second offer.
  if (d.live?.kit === "for_sale" && d.step?.code !== "buy_kit") d.live = { ...d.live, kit: null };
  return d;
}

/** A later offer or lock can coexist with a kit the buyer already owns. Keep its facts but
 * do not recommend a run-wide pull or end the wait as though the new kit were open. */
function latestKitPending(d: RunRow | RunData): boolean {
  return d.step?.code === "kit_clearing" || ("kit" in d && (d.kit?.state === "locked" || d.kit?.state === "payment_pending"));
}

function readyKit(d: RunRow | RunData): boolean {
  return atResult(d) && d.kit_state === "ready" && !hideKitSteps(d) && !unpaid(d) && !latestKitPending(d);
}

/** The agent guide requires a stop on review, even when access is independently confirmed. */
function pullNext(d: RunData, here = true): Next[] {
  return runAccess.get(d)?.measurementReview ? [] : kitSteps(d, here);
}

/** A delivered copy can be missing on this machine. A completed check is historical. */
function kitSteps(d: RunData, here: boolean): Next[] {
  if (!d.kit || d.kit.kit_id === "KIT_ID" || !readyKit(d)) return [];
  const copy = d.step?.code === "verify_kit" && runAccess.get(d)?.orderState === "kit_delivered" && runAccess.get(d)?.detailed;
  if (!copy && d.step?.code !== "pull_kit") return [];
  // Reading a run gives no permission to share measurements or download errors.
  const run = { name: "id", value: d.id };
  const selection = { "expect-kit": d.kit.kit_id, "no-send": true } as const;
  if (!here && !copy && !runAccess.get(d)?.measurementReview) return [nextStep(["deploy"], run, selection)];
  // A run offers the current kit. A sole checked local copy may be an older one.
  // Keep the refresh request on unscoped handoffs. Never downgrade a selector for an older client.
  const scope: RunScope = readFlags(d.id);
  return [nextStep(["kit", "pull"], run, {
    dir: runFolder(d.id), refresh: scope.workspace || scope["workspace-id"] ? undefined : true, ...selection,
  })];
}

/** How a person reads the step that takes a ready kit on a machine that cannot serve one. */
export const ON_GPU_MACHINE = "Run this on the Linux machine with the GPUs:";

/** The console's page that starts a new optimization. */
export const NEW_RUN_PAGE = `${OPTIMIZATIONS_PAGE}/new`;

/** After a sign-in, in a terminal: the runs come next. */
const NEXT_RUNS = (io?: Io, workspace?: string, id?: string) => `Next: ${shellLine(nextStep(["runs"], null, { workspace, "workspace-id": id }), io)}`;

// A pasted hint can land in a different profile. A slug can be reused. Bind the
// list to the original API workspace even when an older response has no slug.
function workspaceRuns(io: Io | undefined, id: unknown, slug: string | null): string {
  const original = checkedWorkspaceId(id);
  if (!original) return `Workspace ID unavailable. Confirm it before continuing.\nNext: ${nextLine(nextStep(["whoami"], null), true)}`;
  const workspace = slug && SLUG.test(slug) ? slug : undefined;
  return `New run: ${shellLine(newCheck({ workspace, "workspace-id": original }), io)}\n${NEXT_RUNS(io, workspace, original)}`;
}

/** Preserve a person's choice in an agent shell. Machine steps keep their original arguments. */
function shellLine(step: Next, io?: Io): string {
  return humanWaitLine(nextLine(step, true), io);
}

/** A list cannot tell a person which run an interrupted Start created. */
const CONFIRM_RUN = "Confirm the workspace and exact run ID.";
type ListScope = { workspace?: string | undefined; "workspace-id": string };
function selectRunExample(scope?: ListScope, io?: Io) {
  const line = shellLine(nextStep(["run"], { name: "id", value: RUN_PLACEHOLDER }, scope), io);
  return `${CONFIRM_RUN}\nReplace ${RUN_PLACEHOLDER} with that ID.\n${line}`;
}

/** Offer an inspection example, never a kit action or a guess at the original run. */
export function runsNext(items: readonly RunRow[], _here = true, scope?: ListScope, showLocalHelp = false, io?: Io): string {
  if (items.length === 0) {
    if (scope) return ["If you just pressed Start, use its run page. Do not press it again.", `For a new run: ${shellLine(newCheck({ ...scope }), io)}`].join("\n");
    // An empty list never proves nothing started. Offer only local help in the terminal.
    const help = showLocalHelp ? ["Local help for a model check", shellLine(nextStep(["check"], null, { help: true }), io), "Or use the dashboard"] : [];
    const unsure = "Unsure if a run started?" + (showLocalHelp ? "\n" : " ") + "Do not retry.";
    return [unsure, "Check the original workspace.", "For a new run only", ...help, NEW_RUN_PAGE].join("\n");
  }
  const newest = [...items].sort(newestFirst);
  const ready = newest.find(readyKit);
  const kit = ready ?? newest.find((x) => x.kit_state === "payment_pending" && !hideKitSteps(x));
  if (!kit && items.length > 1) return selectRunExample(scope, io);
  const read = kit ?? newest[0]!;
  const next = `Next: ${shellLine(nextStep(["run"], { name: "id", value: read.id }, scope), io)}`;
  const example = items.length === 1 ? "" : ready ? "Example for a ready kit\n" : "Example for a pending payment\n";
  return `${CONFIRM_RUN}\n${example}${next}`;
}

/** Newest first by created_utc when the server gives it; rows without one keep the server's order, after the rest. */
function createdAt(row: RunRow): number {
  const time = row.created_utc;
  // Compare instants across UTC timestamps with minute, second or millisecond precision.
  if (!time || !utcTime(time.replace(/(:\d{2}:\d{2})\.\d{1,3}Z$/, "$1Z"))) return Number.MIN_SAFE_INTEGER;
  return Date.parse(time);
}
const newestFirst = (a: RunRow, b: RunRow): number => createdAt(b) - createdAt(a);

// Keep all six fractional digits. A millisecond Date would lose the order of runs created close together.
function runListCursor(value: unknown): value is string {
  return typeof value === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z~[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value) &&
    utcTime(value.slice(0, 19) + "Z") !== null;
}

function unreadableRunPage(): never {
  throw new CliError("server", "RightNow could not confirm this page of runs.", "network",
    "Stop paging. Check the original workspace and exact run ID on the dashboard.", { retry: false });
}

/** Omission only means a legacy list on the first read. A proxy dropping ?after must not restart the list. */
function runPageCursor(value: unknown, after: string | undefined, all: RunRow[], count: number): string | null | undefined {
  if (value === undefined && after === undefined) return;
  if (all.length !== count || count > RUNS_MAX || new Set(all.map(row => row.id)).size !== count) unreadableRunPage();
  if (after && (!count || all.some(row => row.id === after.slice(-36)))) unreadableRunPage();
  if (value === null) return null;
  // The cursor belongs to the last raw row, even if the local filter hides it.
  if (!runListCursor(value) || value.slice(-36) !== all.at(-1)?.id) unreadableRunPage();
  // Never rebuild the cursor from created_utc. The service orders by requested_at, then ID.
  if (after && (value.slice(-36) === after.slice(-36) || value.slice(0, 27) > after.slice(0, 27))) unreadableRunPage();
  return value;
}

// Who a waiting run in the list waits on, in a word that fits its State cell.
const ROW_WAITING: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none" | "payment">, string>> = { quote: "price", review: "review", start: "GPU" };

/**
 * `rightnow runs` as a person reads it: newest first, each row led by its mark (done, the person's step, failed, or
 * the plain mark for one still going or one that ended with no gain, so paintLines colours the row by it), the GPU as
 * its kind, the state with what a waiting run waits on, the kit only where it says something, and when the run was
 * asked. data.items keeps the server's own order and words.
 *
 * `width` is the terminal's, given only when stdout is one: a pipe, a file, --json and MCP give none and get every row
 * whole. On a terminal narrower than the rows, it tries in turn: the whole table, then without Created, then the model
 * cut in the middle (its org/ part and its tail kept, never under RUNS_MODEL_FLOOR characters). If a row still does not
 * fit or two model names would look the same, use as many lines as needed. Keep the run ID whole for copying.
 */
export function runsTable(items: readonly RunRow[], width?: number): string {
  const m = marks();
  const newest = [...items].sort(newestFirst);
  const mark = (x: RunRow): string => {
    // No gain, and a run that ended before a result, are ends with an outcome, not failures: they stay plain, and only
    // a failed run is red.
    if (x.state === "no_gain" || x.kit_not_taken || endedKind(x) !== null || kitOnHold(x)) return m.going;
    if (x.state === "failed") return m.failed;
    if (hideKitSteps(x)) return m.going;
    if (unpaid(x)) return m.wait;
    return readyKit(x) ? m.done : m.going;
  };
  const state = (x: RunRow): string => {
    const kind = endedKind(x);
    if (kind !== null) return ENDED_WORDS[kind];
    if (waitingReview(x)) return "waiting: review";
    if (kitOnHold(x)) return atResult(x) || x.state === "provisional" ? "under review" : "paused";
    if (conflictingKitEnd(x)) return "unconfirmed";
    if (awaitingSettlement(x)) return "settling";
    // The order's own name of its end. A cell stays short: "no gain", and the run's own block has the whole name.
    if (x.end_name && x.end_name !== "gain" && (x.state === "no_gain" || x.state === "failed")) return END_NAMES[x.end_name].toLowerCase().replace(" confirmed", "");
    if (x.state === "failed" && x.kit_not_taken) return "ended";
    // Gain from settings, a limit reached: the word of the run's own page, so a list never says another thing than the run.
    if (x.state === "no_gain" && x.agent_end) return endWords(x)!.head.toLowerCase().replace(" confirmed", "");
    // A cell of the table: "no gain" stays short there, and the run's own block leads with "no gain confirmed".
    return x.state === "waiting" && x.waiting_on !== null && x.waiting_on !== "none" && x.waiting_on !== "payment" && x.waiting_on !== "unknown" ? `waiting: ${ROW_WAITING[x.waiting_on]}` : x.state.replace(/_/g, " ");
  };
  const kit = (x: RunRow): string | null =>
    noKitEnd(x) ? "none" : kitOnHold(x) ? null : x.step?.code === "sale_not_open" ? "not for sale" : readyKit(x) ? "ready"
      : atResult(x) && x.kit_state === "locked" && (!x.step || x.step.code === "done") ? "locked"
      : x.step?.code === "kit_clearing" ? "clearing" : x.kit_state === "payment_pending" ? "pending" : x.kit_state === "unknown" ? "unknown" : null;
  const created = (c: string | null): string | null => (c !== null && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(c) ? `${c.slice(5, 10)} ${c.slice(11, 16)}` : null);
  const gpu = (x: RunRow): string | null => (x.gpu_name ? `${x.gpu_count ?? 1}x ${gpuWords(x.gpu_name)}` : null);
  const drawn = (cut: number | null, withCreated: boolean): string => {
    const model = (x: RunRow): string | null => (x.model === null || cut === null ? x.model : modelCut(x.model, cut, ell));
    const lines = table(
      ["Run", "Model", "GPU", "State", "Kit", ...(withCreated ? ["Created (UTC)"] : [])],
      newest.map((x) => [x.id, model(x), gpu(x), state(x), kit(x), ...(withCreated ? [created(x.created_utc)] : [])]),
    ).split("\n");
    return [`  ${lines[0]}`, ...lines.slice(1).map((l, i) => `${mark(newest[i]!)} ${l}`)].join("\n");
  };
  // The old Windows console draws no ellipsis: it gets the plain characters, as it gets the plain marks.
  const ell = m.done === "+" ? "..." : "…";
  // Different model IDs can have the same prefix and suffix. Keep one compact label for repeated runs of
  // the same model, but never ask someone to pick between two different models with identical labels.
  const distinct = (name: string, limit: number): string | null => {
    const short = modelCut(name, limit, ell);
    if (short === name) return name;
    return newest.some(x => x.model !== null && x.model !== name && modelCut(x.model, limit, ell) === short) ? null : short;
  };
  const whole = drawn(null, true);
  if (width === undefined || fitsWidth(whole, width)) return whole;
  const lean = drawn(null, false);
  if (fitsWidth(lean, width)) return lean;
  const longest = Math.max(0, ...newest.map((x) => x.model?.length ?? 0));
  for (let cut = longest - 1; cut >= RUNS_MODEL_FLOOR; cut--) {
    const t = drawn(cut, false);
    if (!fitsWidth(t, width)) continue;
    if (newest.some(x => x.model !== null && distinct(x.model, cut) === null)) break;
    return t;
  }
  // Cards: the mark and the whole run id, then its state and the kit while they fit beside it. Four spaces in, the model,
  // the GPUs, what did not fit above and when the run was asked, on one line while the model keeps RUNS_MODEL_FLOOR
  // characters. A narrower terminal gives the model a line of its own (cut in the middle only when it is wider than that
  // line), and the rest as many lines as it takes, so no line is wider than the terminal while a run id fits on one.
  const room = width - 4;
  return newest
    .flatMap((x) => {
      const k = kit(x);
      let head = `${mark(x)} ${x.id}`;
      const below: string[] = [];
      for (const piece of [state(x), k === null ? null : `kit ${k}`]) {
        if (piece === null) continue;
        if (below.length === 0 && fitsWidth(`${head}  ${piece}`, width)) head += `  ${piece}`;
        else below.push(piece);
      }
      const when = created(x.created_utc);
      const rest = [gpu(x), ...below, when === null ? null : `${when} UTC`].filter((v): v is string => v !== null);
      const restWidth = rest.reduce((a, v) => a + v.length + 2, 0);
      if (x.model !== null && room - restWidth >= Math.min(x.model.length, RUNS_MODEL_FLOOR)) {
        const compact = distinct(x.model, room - restWidth);
        if (compact !== null) return [head, "    " + [compact, ...rest].join("  ")];
      }
      const lines: string[] = [];
      if (x.model !== null) {
        const cap = Math.max(RUNS_CARD_MODEL_FLOOR, room);
        let model = distinct(x.model, cap) ?? x.model;
        // Only a collision can need extra lines. Prefer a break at a separator and keep every character.
        while (model.length > cap) {
          const end = Math.max(model.lastIndexOf("-", cap - 1), model.lastIndexOf("_", cap - 1), model.lastIndexOf("/", cap - 1)) + 1;
          const take = end > cap / 2 ? end : cap;
          lines.push(model.slice(0, take));
          model = model.slice(take);
        }
        lines.push(model);
      }
      for (const piece of rest) {
        const last = lines.at(-1);
        if (last !== undefined && last.length + 2 + piece.length <= room) lines[lines.length - 1] = `${last}  ${piece}`;
        else lines.push(piece);
      }
      return [head, ...lines.map((l) => `    ${l}`)];
    })
    .join("\n");
}

/** The fewest characters a model keeps in the runs table before rows become cards, and in a card's own model line. */
const RUNS_MODEL_FLOOR = 20;
const RUNS_CARD_MODEL_FLOOR = 12;

/** Whether every line of a text is at most `width` characters. */
const fitsWidth = (text: string, width: number): boolean => text.split("\n").every((l) => l.length <= width);

/**
 * A model id cut in the middle to `w` characters: the head keeps its org/ part when that leaves the tail a third of the
 * room, and the tail keeps where the size and the version live (mistralai/Mis...-Instruct-2506).
 */
function modelCut(s: string, w: number, ell: string): string {
  if (s.length <= w) return s;
  const keep = Math.max(2, w - ell.length);
  const org = s.indexOf("/") + 1;
  let head = keep - Math.ceil(keep / 2);
  if (org > head && org <= keep - Math.ceil(keep / 3)) head = org;
  return `${s.slice(0, head)}${ell}${s.slice(s.length - (keep - head))}`;
}

/**
 * The one hint of a refused end, a stop's and a withdraw's alike (codes.ts end_needs_person). A run is stopped on its run
 * page only; before it is paid, the person may also withdraw it by answering y in their own terminal. It names no
 * command line: a line that ends a run is never handed to anyone to run.
 */
export const END_NEEDS_PERSON_HINT = "Nothing was sent. Only the person ends a run, on its run page. Before it is paid, they can also withdraw it by answering y in their own terminal.";

/**
 * What a person reads in a terminal an editor or a coding agent's host names (VS Code, Cursor, Codex, Claude Code), in
 * place of the code's own sentence: why this terminal was refused. It points nowhere but the run page, which the human
 * block names next.
 */
const END_IN_HOST_TERMINAL = "Nothing was sent. This terminal is inside an editor or a coding agent, so it does not end a run.";

/**
 * What a person reads on Windows when rightnow got no terminal and no coding agent is named: Git Bash's own window gives
 * a native program a pipe, never a terminal, so the question cannot be asked there (as setup agent says). Where the
 * question can be asked, or the run page. No command line.
 */
const END_IN_GIT_BASH = "Nothing was sent. Git Bash's own window gives rightnow no terminal to ask you in: use PowerShell or Windows Terminal, or end the run on its page.";

/**
 * Withdrawing a run cannot be undone, so only the person withdraws one: on its run page, or by answering y to the
 * question in their own terminal (stdin and stderr both one, run from their own shell, without --json). Everything else
 * gets the run page to hand to the person, and nothing is sent, not even the read of the sign-in: a coding agent (over
 * MCP, in its own shell, or in a terminal its host names: Claude Code, Codex, Cursor, VS Code), a pipe or a script with
 * no terminal to ask, and --json: a program reads that answer, so a question there would read as a hang, and a program
 * in a pseudo-terminal could answer it. Called before current(), so a refusal reads no sign-in either.
 */
function endByPerson(io: Io, id: string, workspace: string | null, expectedId?: string): void {
  const host = hostLabel(process.env) !== null;
  // Any AI_AGENT counts, whatever its length: agentShell reads only a sane one, and a person never sets it.
  const agent = io.json || io.entry === "mcp" || agentShell() || host || (process.env.AI_AGENT ?? "") !== "";
  const terminal = io.entry === "shell" && process.stdin.isTTY === true && io.tty?.err === true;
  if (!agent && terminal) return;
  const link = runPage(id);
  const e = new CliError("end_needs_person", "Only the person withdraws a run, so nothing was sent.", "refused",
    END_NEEDS_PERSON_HINT, { human: { action: "end_run", run: id, link, say: `Confirm the workspace and run ID. Press Withdraw on the run's page, ${link}, if you want it never to start. This cannot be undone.`, wait_command: endWait(id, workspace, expectedId) } });
  // The person's own line (output.ts personHint): never in --json or over MCP, where the hint stays as it is.
  const person = host ? END_IN_HOST_TERMINAL : !agent && process.platform === "win32" ? END_IN_GIT_BASH : null;
  throw person !== null ? Object.assign(e, { person }) : e;
}

/** This handoff reads no account. Keep both selectors on the read, never in the browser URL. */
function endWait(id: string, workspace: string | null, expectedId?: string): string {
  return orderFollowups(id, { workspace: workspace ?? undefined, "workspace-id": expectedId })(() => nextLine(runUntilDone(id), true));
}

/**
 * A stop, for every caller: RightNow takes no stop from a terminal (it refuses each one), so a run is stopped on its run
 * page only, by the person. Nothing is read, asked or sent: the answer is the run page as the person's step, as an agent's
 * stop gets it, with the one wait line that follows the run. Its words are the code's own, a stop's and a withdraw's alike.
 */
/**
 * The run that somebody wants to stop: null when it could not be read, "none" when RightNow knows no such run here. The
 * page is never held up by it: no sign-in, a slow line or a workspace that does not match all end in null.
 */
async function runToStop(p: Parsed, id: string, stopped?: AbortSignal): Promise<RunData | "none" | null> {
  const limit = AbortSignal.timeout(4_000), signal = stopped ? AbortSignal.any([stopped, limit]) : limit;
  try {
    const session = await current(), slug = str(p, "workspace") ?? null, expected = expectedWorkspace(p);
    if (slug !== null || expected !== undefined) await modelWorkspace(session, slug, expected, signal);
    return await readRun(session, id, { signal });
  } catch (e) {
    if (stopped?.aborted) throw e;
    return e instanceof CliError && e.code === "not_found" ? "none" : null;
  }
}
/**
 * Over for whoever wants to stop it: it has its result or its end, nobody holds it and its amounts are settled. The run's
 * own state comes first: one that still waits or works is never over, whatever reason or step stands beside it.
 */
const runIsOver = (d: RunData): boolean => !["waiting", "measuring", "provisional", "unknown"].includes(d.state) && (noKitEnd(d) || atResult(d)) && !kitOnHold(d) && !awaitingSettlement(d) &&
  d.live?.phase !== "running" && d.live?.phase !== "waiting";

function stopOnPage(id: string, workspace: string | null, expectedId?: string): CliError {
  const link = runPage(id);
  return new CliError("end_needs_person", "A run is stopped on its run page only, so nothing was sent.", "refused", END_NEEDS_PERSON_HINT, {
    human: { action: "end_run", run: id, link, say: `Confirm the workspace and run ID. Review any charge before deciding. Press Stop run on the run's page, ${link}, if you want it to end now. This cannot be undone.`, wait_command: endWait(id, workspace, expectedId) },
  });
}

/**
 * The run id stop and withdraw end. A missing, extra or malformed id is a usage error whose hint names the runs list,
 * never the command's own example (commands.ts withUsage): no refusal of stop or withdraw names a line that ends a run.
 */
function endId(p: Parsed): string {
  try {
    return runId(p, 1);
  } catch (e) {
    throw e instanceof CliError && e.code === "usage" && !e.hint ? usage(e.message, "Run `rightnow runs --json` for your runs (data.items[].id).") : e;
  }
}

/** What a waiting order waits on, as withdraw's question names it. */
const ASK_WAITING: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none">, string>> = { quote: "its price on its run page", review: "a review", payment: "payment", start: "a GPU" };

/**
 * withdraw's question in a terminal, after the workspace pin and before anything is sent. It reads the order first, the
 * way rightnow run does, and its model from the runs list (printed only when it is a model id). An order that already
 * ended or already started is said so, and nothing is sent. A read that fails or is slow never holds the withdraw back:
 * the question then names the id alone. The answer defaults to no: an empty line, n, Ctrl-C or the end of input sends
 * nothing. Null when the person said yes.
 *
 * The two reads go one after the other, never at once: a sign-in at its end is refreshed by the first call, and the
 * refresh token rotates on every use, so a second refresh sent beside it would carry the token just used up.
 */
async function withdrawAsked(session: Session, id: string, io: Io, scope: RunScope, sameSignIn: () => void): Promise<Result | null> {
  const signal = AbortSignal.timeout(6_000);
  const d = await readRun(session, id, { signal, sameSignIn }).catch(optionalRunFailure);
  // Optional details can be absent, but a different sign-in needs its own workspace check and decision.
  sameSignIn();
  if (d !== null && d.state !== "waiting" && d.state !== "unknown") {
    const ended = d.state === "failed" || d.state === "no_gain" || endedKind(d) !== null;
    throw endStatus(id, "withdraw", scope, {
      code: "request_not_open", exit: "refused", data: undefined,
      message: `The run ${id} ${ended ? "already ended" : "has started"}: ${stateWords(d)}. Nothing was sent.`,
    });
  }
  const list = await authed<{ items?: unknown }>(session, { method: "GET", path: "/optimizations", signal }, sameSignIn).catch(() => null);
  sameSignIn();
  const items: unknown[] = list !== null && Array.isArray(list.body?.items) ? list.body.items : [];
  const row = items.map((x) => runRow((x ?? {}) as Record<string, unknown>)).find((x) => x?.id === id) ?? null;
  const model = row?.model && isModelId(row.model) ? row.model : null;
  const gpus = d?.order.gpu_name ? `${d.order.gpu_count ?? 1}x ${gpuWords(d.order.gpu_name)}` : null;
  const waits = d?.waiting_on && d.waiting_on !== "none" && d.waiting_on !== "unknown" ? `waiting on ${ASK_WAITING[d.waiting_on]}` : null;
  const m = marks();
  io.err(paintLines([`${m.wait} Withdraw run ${id}?`, ...rows([["model", model], ["GPUs", gpus], ["stage", waits]])].join("\n"), colourOn(true)));
  if (await answeredYes("No run starts on it, it leaves rightnow runs, and it cannot be undone. [y/N] ")) return null;
  return { command: "withdraw", data: { id, withdrawn: false }, text: `${m.going} Not withdrawn. Nothing was sent.`, exit: "refused" };
}

/** One line typed at the terminal, on stdin, after `question` on stderr: yes only for y or yes. */
async function answeredYes(question: string, signal?: AbortSignal): Promise<boolean> {
  const { createInterface } = await import("node:readline");
  if (signal?.aborted) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  const close = () => rl.close();
  signal?.addEventListener("abort", close, { once: true });
  try {
    return await new Promise<boolean>((done) => {
      rl.on("SIGINT", () => {
        process.stderr.write("\n");
        done(false);
      });
      rl.on("close", () => done(false));
      rl.question(question, (a) => done(/^\s*y(?:es)?\s*$/i.test(a)));
    });
  } finally {
    signal?.removeEventListener("abort", close);
    rl.close();
  }
}

/** Keep the validated owner link, including the original workspace and Kit tab. */
const ownerPage = (d: RunData) => ["start_run", "pay_run", "buy_kit"].includes(d.step?.code ?? "") ? runAccess.get(d)?.page ?? d.run_url : d.run_url;
const payFor = (d: RunData, wait?: Next) => pay(d.id, ownerPage(d), d.state === "waiting", pressOf(d.step), wait);

/** The person's own answer to a question of the engine, on the run's page and nowhere else. */
const askPerson = (d: RunData, q: RunQuestion, wait: Next): Human => ({ action: "answer", run: d.id, link: d.run_url, say: questionSay(q, d.run_url), wait_command: nextLine(wait, true) });

/** A locked kit asks the owner to check access, never to pay again. */
const pressOf = (st: Step | null | undefined): OwnerPress =>
  st?.code === "start_run" ? "start" : st?.code === "add_funds" ? "funds" : st?.code === "kit_locked" ? "sort" : "pay";

// A legacy waiting_on or kit_state alone cannot establish an owner step.
const OWNER_PRESSES: readonly string[] = ["pay_run", "start_run", "add_funds", "kit_locked", "buy_kit"];
export const unpaid = (d: RunData | RunRow) => !hideKitSteps(d) && OWNER_PRESSES.includes(d.step?.code ?? "");

/** A run that ended with no gain, under the terms of 2026-12-05: there is no kit, and the payment stays as credit. */
export const NO_GAIN_TEXT = "No gain confirmed, so there is no kit. Your payment stays as credit.";
/** The same end under terms the CLI does not know the words of: the run page says what happens to the payment. */
export const NO_GAIN_TEXT_PAGE = "No gain confirmed, so there is no kit. The run page says what happens to your payment.";

/** The purchase terms an order was placed under, as RightNow names them (2026-12-05.5), or null when it does not say. */
const TERMS_VERSION = /^\d{4}-\d{2}-\d{2}\.\d{1,3}$/;

/** Whether a run's order was placed under the terms of 2026-12-05 (any of its versions), the terms that keep credit. */
const creditTerms = (d: { terms_version?: string | null } | null | undefined): boolean => (d?.terms_version ?? null)?.startsWith("2026-12-05.") === true;

/**
 * What a run with no gain says: the order's own explanation, when not said already,
 * then the payment in the words of the terms its order was placed under. Every version of 2026-12-05 keeps the payment as
 * credit. Any other version, and a run that names none, reads the run page's own words, so the CLI never states a rule
 * the order's terms may not hold. A missing reason never tells us which checks ran.
 */
export function noGainText(d: { terms_version?: string | null; live?: RunLive | null; end_reason?: RunData["end_reason"]; end_why?: RunData["end_why"]; agent_end?: AgentEnd; agent_end_why?: CannotStart }, why = true): string {
  const agent = endWords(d);
  if (agent) return (why ? agent.line + " " : "") + (agent.line.includes("no kit") && why ? "" : "There is no kit. ") + "The run page says what happens to your payment.";
  const reason = d.live?.no_gain_why ?? d.end_reason;
  if (reason === "kernel_work_cut") {
    return (why ? noGainWords(reason, false, oursOnRecord(d)) + " " : "") + "There is no kit. " +
      (creditTerms(d) ? "Your payment stays as credit." : "The run page says what happens to your payment.");
  }
  if (reason === "budget_reached") return (why ? noGainWords(reason) + " " : "") + "No gain confirmed, so there is no kit.";
  if (!why || !reason) return creditTerms(d) ? NO_GAIN_TEXT : NO_GAIN_TEXT_PAGE;
  return `No gain confirmed. ${noGainWords(reason)} There is no kit. ${creditTerms(d) ? "Your payment stays as credit." : "The run page says what happens to your payment."}`;
}
/** A paid run RightNow could not complete (result.end failed_ours): after our own retries the payment returns to the balance once. */
export const FAILED_TEXT = "The run did not finish, so there is no kit. Your payment went back to your balance.";
/** The same end under any other terms, or none named: the run page says what happens to the payment. */
export const FAILED_TEXT_PAGE = "The run did not finish, so there is no kit. The run page says what happens to your payment.";

/** What a paid run RightNow could not complete says about the payment, by the same rule as noGainText. */
export function failedText(d: { terms_version?: string | null } | null): string {
  return creditTerms(d) ? FAILED_TEXT : FAILED_TEXT_PAGE;
}

// A failure explains this order only. It never supplies a new command,
// a payment instruction or permission to check a model again.
const FAILURE_REVIEW = "Review its page in the original workspace. A new check or run needs separate approval.";
function explainFailure(d: RunData): boolean {
  const access = runAccess.get(d);
  return access?.failedOrder === true && access.detailed === true && !access.costConflict &&
    !access.invalidSelection && !reviewResultOnly(d) && !kitOnHold(d) && endedKind(d) === null &&
    !d.kit_not_taken && d.waiting_on === "none" && d.step?.code === "no_kit";
}

/** A matched settlement answers the payment question here. A hold by itself never does. */
function endTotals(d: RunData): boolean {
  if (kitOnHold(d) || awaitingSettlement(d) || runAccess.get(d)?.costConflict) return false;
  const costs = [d.live?.phase === "ended" && d.live.result ? d.live.money : null, d.one_job?.cost];
  return costs.some(c => c?.held_cents != null && c.charged_cents != null && c.returned_cents != null &&
    c.held_cents === c.charged_cents + c.returned_cents);
}

const FRESH_CHECK = "To try again, run rightnow check. It orders nothing and needs your approval first.";
/** Said only where both readings of the run allow it: the order's own word, or its live view's. */
const oursOnRecord = (d: { live?: RunLive | null; end_why?: "our_fault" }): boolean => d.end_why === "our_fault" || d.live?.end_why === "our_fault";
const BUDGET_NEXT = "To go further, start a new run with a higher At most.";

function failureAdvice(d: RunData): string[] | null {
  if (d.state !== "failed" || endedKind(d) !== null || kitOnHold(d) || d.kit_not_taken || reviewResultOnly(d) ||
      runAccess.get(d)?.costConflict || runAccess.get(d)?.invalidSelection) return null;
  const reason = d.end_reason, agent = endWords(d);
  if (agent) return [agent.line, agent.next, FRESH_CHECK];
  if (reason === "gpu_unavailable") return ["No GPU became available for this run.", "Review the requested hardware before starting again.", FRESH_CHECK];
  if (reason === "hf_access_lost") return ["Hugging Face stopped letting us read this model, so the run ended.", "Check that the model is still public before you start again.", FRESH_CHECK];
  return null;
}

/** Do not turn a status read into an order, a suggested retry or an instruction to increase a live hold. */
function settledEndLines(d: RunData, kind: EndedKind | null): string[] | undefined {
  if (!endTotals(d) || d.kit_not_taken) return;
  const live = d.live?.result;
  if (kind === "stopped" || kind === "cancelled") {
    return live === kind ? [] : [kind === "stopped" ? "This run was stopped." : "Cancelled before it started."];
  }
  if (kind !== null) return;
  if (d.state === "no_gain") {
    const why = d.end_reason ?? d.live?.no_gain_why, agent = endWords(d);
    if (agent) return [...(live !== "no_gain" ? [agent.line] : []), agent.next, FRESH_CHECK];
    return [
      ...(live !== "no_gain" && why ? [noGainWords(why, false, oursOnRecord(d))] : []),
      ...(why === "budget_reached" ? [BUDGET_NEXT] : []),
      FRESH_CHECK,
    ];
  }
  if (d.state === "failed" && (live === "ended_ours" || live === "could_not_run" || explainFailure(d))) {
    return [...(!live ? ["RightNow could not complete this run."] : []), FRESH_CHECK];
  }
}

/**
 * Any other run that ended without a kit (cancelled, or an end this CLI does not know): the terms promise credit only for
 * no gain and for a paid run RightNow could not complete, so the CLI states no credit it cannot see.
 */
export const ENDED_TEXT = "The run ended without a kit. Its run page says why.";
/** A confirmed run whose kit closed later. The read does not say why, so this says nothing of a payment coming back. */
export const KIT_CLOSED_TEXT = "This run's kit is closed. There is no kit to download and nothing to pay. Its run page says why.";

/** A run whose result was read and for which no kit is sold (kit_not_taken): nothing to pay, nothing to pull. */
export const KIT_NOT_TAKEN_TEXT = "No kit is sold for this result. Its run page says why.";

/**
 * How a run ended before a result, with no kit to come and nothing failed: its quote ended, the workspace withdrew it,
 * RightNow declined it, the buyer stopped it, it was cancelled before it started, or another end. Never "failed".
 */
export const ENDED_KINDS = ["quote_ended", "withdrawn", "declined", "stopped", "cancelled", "ended"] as const;
export type EndedKind = (typeof ENDED_KINDS)[number];

/** Each end's word, as the run's state reads in a terminal. */
const ENDED_WORDS: Readonly<Record<EndedKind, string>> = {
  quote_ended: "ended unpaid",
  withdrawn: "withdrawn",
  declined: "declined",
  stopped: "stopped",
  cancelled: "cancelled",
  ended: "ended",
};

/** What each end says under the run's block: no kit, and where the money stands, by the run page where the CLI cannot see it. */
const ENDED_SAY: Readonly<Record<EndedKind, string>> = {
  quote_ended: "It ended before it was paid, so nothing was charged. For a new run, confirm the workspace with rightnow whoami. With the owner's approval, use rightnow login --new --request for that workspace. Confirm it again and review a fresh rightnow check. Never replay the old submission.",
  withdrawn: "Withdrawn before it started, so it never runs and nothing is charged for it.",
  declined: "RightNow declined it and charged nothing. rightnow check shows what it takes.",
  stopped: "Stopped before its end, so there is no kit. Its run page says what was charged and what went back to your balance.",
  cancelled: "Cancelled before it started, so there is no kit. Its run page says what went back to your balance.",
  ended: ENDED_TEXT,
};

/**
 * A machine sign-in must not be replaced as a side effect of looking at an expired quote.
 */
const endedSay = (kind: EndedKind, fixed: boolean): string =>
  kind === "quote_ended" && scopedRead() ? "It ended before it was paid, so nothing was charged."
  : kind === "quote_ended" && fixed
    ? "It ended before it was paid, so nothing was charged. This shell uses RIGHTNOW_TOKEN. For a new run, use a separate terminal without that setting. Have the owner authorize rightnow login --new --request for the original workspace. Confirm it with rightnow whoami and review a fresh rightnow check. Never replay the old submission."
    : ENDED_SAY[kind];

/**
 * How a run ended before a result, or null for any other run: its own word once RightNow sends one (stopped,
 * cancelled, ended), else read from what it sends today: a withdrawn or declined reason, the buyer's own stop or cancel
 * on a run that reads failed (endFacts), or a step that ends it (quote ended, no run takes it, ended). A failed run with
 * none of them failed: a result's end `cancelled` is RightNow's own word for its own cancel too.
 */
export function endedKind(d: { state: string; step?: Step | null; withdrawn_reason?: string | null; declined_reason?: string | null; buyer_stopped?: boolean; run_cancelled?: boolean }): EndedKind | null {
  if (d.state === "stopped" || d.state === "cancelled" || d.state === "ended") return d.state;
  if (d.state === "no_gain") return null;
  const reason = (v: string | null | undefined): boolean => v !== null && v !== undefined && v !== "unknown";
  if (reason(d.withdrawn_reason)) return "withdrawn";
  if (reason(d.declined_reason)) return "declined";
  if (d.state === "failed" && d.run_cancelled === true) return "cancelled";
  if (d.state === "failed" && d.buyer_stopped === true) return "stopped";
  // Conflicting state and end: no specific cause or money claim. The run page is the way back.
  if (d.run_cancelled === true || d.buyer_stopped === true) return "ended";
  const code = d.step?.code ?? null;
  if (code === "quote_ended") return "quote_ended";
  if (code === "cannot_run") return "declined";
  if (code === "ended") return "ended";
  return null;
}

/** A GPU as a person reads it: its kind in capitals, with no vendor word (NVIDIA B200 and b200 are both B200). */
export function gpuWords(name: string | null): string {
  if (name === null) return "?";
  const bare = name.replace(/^(?:nvidia|amd)\s+/i, "");
  return GPU_KIND.test(bare) ? bare.toUpperCase() : bare;
}

/**
 * A span of whole seconds as a person reads it: 45 s, 10 min, 6 h, 1 min 30 s. Nothing is cut off, so "at most 1 min 30 s"
 * never reads as a shorter wait than the one that runs.
 */
export function span(s: number): string {
  if (s < 60) return `${s} s`;
  const parts = [[Math.floor(s / 3600), "h"], [Math.floor((s % 3600) / 60), "min"], [s % 60, "s"]] as const;
  return parts.filter(([n]) => n > 0).map(([n, u]) => `${n} ${u}`).join(" ");
}

/** A next step as a person types it: a folder under ~ stays bare, so their own shell reads it as their home. */
const personLine = (n: Next): string => nextLine(n).replace(/ '(~\/[A-Za-z0-9_./=:,+-]*)'/g, " $1");

const WAITING_WORDS: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none">, string>> = {
  quote: "its price on the run's page",
  review: "RightNow, which reviews this run before it starts. Nothing is charged until it starts",
  payment: "the payment on the run's page",
  start: "a GPU to start on",
};

/** A step's code as a short plain sentence for a terminal (the JSON data.step carries the closed words themselves). */
const STEP_WORDS: Readonly<Record<StepCode, string>> = {
  approve_terminal: "the owner authorizes this terminal's sign-in",
  quote_by_hand: "the price is set on the run's page",
  add_funds: "the owner adds to the balance in the console first",
  cannot_run: "This order ended before its run. Start a new check: rightnow catalog lists the GPU types to choose from",
  pay_run: "the owner pays on the run's page",
  start_run: "press Start on the run's page; your credit pays it",
  quote_ended: "expired before payment. A new request needs a fresh check and owner approval",
  in_review: "RightNow reviews this run before it starts; nothing is charged until it starts",
  queued: "the run waits for its GPUs",
  held: "paused on our side",
  measuring: "the run measures",
  settling: "RightNow settles the result",
  kit_clearing: "the kit opens once its payment clears",
  kit_locked: "this kit is locked. Check access on the run page",
  sale_not_open: "the kit is not for sale",
  buy_kit: "buy the kit on the run's page",
  pull_kit: "pull the kit",
  verify_kit: "check, warm and verify the kit on your GPUs",
  check_below: "your last check did not confirm our result. Read its numbers on the run page",
  done: "none: the kit is verified",
  no_kit: "none: no kit (the run page says what happens to the payment)",
  ended: "none: the run ended",
};

const WHO_WORDS: Readonly<Record<StepWho, string>> = {
  owner: "the workspace owner",
  us: "RightNow",
  timer: "a clock",
  customer: "you",
  nobody: "nobody",
};

/** Who a step waits on, after its words: a step on RightNow's side leaves nothing for anyone to do. */
const whoSuffix = (who: StepWho | "unknown"): string =>
  who === "us" ? " (RightNow's side: nothing to do)" : who !== "nobody" && who !== "timer" && who !== "unknown" ? ` (waits on ${WHO_WORDS[who]})` : "";

/** The step line a terminal prints under the "waiting on" one: closed words only, no server text. */
function stepLine(st: NonNullable<Step>): string | null {
  if (st.code === "unknown") return null;
  const who = whoSuffix(st.who);
  const at = st.until_utc ? `${st.until_utc.slice(0, 10)} ${st.until_utc.slice(11, 16)} UTC` : null;
  // A clearing date is when the kit opens, never when access ends.
  if (st.code === "kit_clearing" && at) return `  next step: the kit opens on ${at}, once its payment clears`;
  // A hold's time is no promise to resume. Only RightNow's own word says what happens then.
  if (st.code === "held") return `  next step: ${STEP_WORDS.held}${who}` + (st.ending && at ? `. RightNow ends this run and returns its payment by ${at}` : "");
  const until = at ? ` until ${at}` : "";
  return `  next step: ${STEP_WORDS[st.code]}${who}${until}`;
}

type MarkSet = ReturnType<typeof marks>;

/** A run the workspace withdrew, or one RightNow declined: it ended, and no run took it. */
const withdrawn = (d: RunData): boolean => endedKind(d) === "withdrawn";
const declined = (d: RunData): boolean => endedKind(d) === "declined";

/** Why a run was withdrawn, as a person reads it. The JSON keeps the closed word. */
const WITHDRAWN_WORDS: Readonly<Record<(typeof WITHDRAWN_REASONS)[number], string>> = {
  person: "by your workspace",
  replaced: "replaced by a newer ask",
  quote_lapsed: "not paid in time",
  unquoted_lapsed: "no price in time: run it again",
};

/** Why RightNow declined a run, as a person reads it. The JSON keeps the closed word. */
const DECLINED_WORDS: Readonly<Record<(typeof DECLINED_REASONS)[number], string>> = {
  not_supported: "not supported",
  gpu_unavailable: "GPU unavailable",
  model_unreadable: "model unreadable",
  operator: "RightNow did not take this run",
};

/**
 * The run's state as a person reads it: no_gain is "no gain confirmed", and a run that ended before a result says how
 * (endedKind), a withdrawn or declined one with its closed reason. Never "failed" for such an end. The JSON keeps the
 * closed words.
 */
const stateWords = (d: RunData): string => {
  if (underReview(d)) return UNDER_REVIEW;
  if (conflictingKitEnd(d)) return "result unconfirmed";
  if (awaitingSettlement(d)) return "settling";
  if (runAccess.get(d)?.measurementReview || (runAccess.get(d)?.pending && resultContradictsKit(d))) return "result unconfirmed";
  const kind = endedKind(d);
  if (kind === "withdrawn" && d.withdrawn_reason !== null && d.withdrawn_reason !== "unknown") return `withdrawn (${WITHDRAWN_WORDS[d.withdrawn_reason]})`;
  if (kind === "declined" && d.declined_reason !== null && d.declined_reason !== "unknown") return `declined (${DECLINED_WORDS[d.declined_reason]})`;
  if (kind !== null) return ENDED_WORDS[kind];
  if (d.state === "failed" && d.kit_not_taken) return "ended";
  if (d.state === "measuring" && d.live?.phase === "waiting" && d.live.started_again) return "waiting";
  return d.state === "no_gain" ? (endWords(d)?.head ?? "No gain confirmed").toLowerCase() : d.state.replace(/_/g, " ");
};

/**
 * The mark a run's line starts with, so one colour means one thing: failed on a run that failed, done on a settled one,
 * the person's step on one only they can move, else the plain mark. A withdrawal is the person's own act and no gain is
 * an end with an outcome: neither is a failure, so both stay plain.
 */
function runMark(d: RunData, m: MarkSet): string {
  if (endedKind(d) !== null || d.state === "no_gain" || d.kit_not_taken === true || kitOnHold(d) || reviewResultOnly(d) || deliveryLocked(d)) return m.going;
  if (d.state === "failed") return m.failed;
  // The person's step comes before done: a ready kit whose newer kit waits on their payment is still theirs to move. An
  // order that ended with no kit is settled, never done.
  return unpaid(d) ? m.wait : settled(d) && !endedStep(d) ? m.done : m.going;
}

/** Keep the end reason and suppress an out-of-date kit or payment step in both run and watch. */
function visibleStep(d: RunData, st: Step): string | null {
  if ((d.kit_not_taken || awaitingSettlement(d)) && st?.code === "settling") return null;
  if (runAccess.get(d)?.measurementReview && (st?.code === "verify_kit" || st?.code === "pull_kit")) return null;
  if (!st || (hideKitSteps(d) && (OWNER_PRESSES.includes(st.code) || ["pull_kit", "verify_kit", "kit_clearing", "check_below"].includes(st.code)))) return null;
  return stepLine(st);
}

/** The kit as a word or two: ready, clearing (paid), none on a run that ended, not ready, or unknown. */
function kitWords(d: RunData): string {
  if (noKitEnd(d)) return "none";
  if (waitingReview(d) && !underReview(d)) return "not ready";
  if (kitOnHold(d)) return underReview(d) ? "under review" : "paused";
  if (d.step?.code === "sale_not_open") return "not for sale";
  if (deliveryLocked(d)) return "access locked. Check it on the run page. Do not pay again.";
  if (runAccess.get(d)?.pending || (reviewResultOnly(d) && coarseReady(d))) return "access unconfirmed";
  if (readyKit(d)) return "ready";
  if (d.step?.code === "kit_clearing") return "clearing";
  if (d.kit_state === "payment_pending") return "access unconfirmed";
  if (latestKitPending(d) || unpaid(d)) return "not ready";
  return d.kit_state === "locked" ? "not ready" : "unknown";
}

/**
 * The Next line after a run whose kit is ready to pull, or null. On a machine that cannot serve a kit it is a stated
 * step for the Linux machine with the GPUs: "Run this on the Linux machine with the GPUs: rightnow deploy RUN --expect-kit KIT_ID --no-send".
 */
function pullLine(d: RunData, here = true, width?: number): string | null {
  const next = kitSteps(d, here);
  if (d.kit_state !== "ready" || unpaid(d) || underReview(d) || !next.length) return null;
  const prose = (text: string) => width ? fitHint(text, width) : text;
  const handoff = activeProfile() ? [
    prose("Keep the profile in this terminal."),
    prose("On the Linux GPU machine, check the workspace in a separate terminal without a profile."),
    "rightnow whoami --json",
    prose("Stop unless the original workspace slug and API ID both match."),
  ] : [];
  if (runAccess.get(d)?.measurementReview) {
    return [
      prose("Review this run before using the kit."),
      ...handoff,
      prose("Your kit is still available. After review, use this command for a copy."),
      personLine(next[0]!),
    ].join("\n");
  }
  if (d.step?.code === "verify_kit" && d.kit) {
    return [
      ...handoff,
      prose(`Use the folder for kit ${d.kit.kit_id} on the Linux machine with the GPUs.`),
      prose("If you need a copy, download it with") + (width ? "\n" : " ") + personLine(next[0]!),
      prose("Use that exact kit folder for KIT and the approved model folder for MODEL_DIR."),
      prose("After checking the kit and warming it if needed, verify once on idle GPUs."),
      "  rightnow kit verify KIT --model MODEL_DIR --json",
    ].join("\n");
  }
  if (handoff.length) return [...handoff, personLine(next[0]!)].join("\n");
  return here ? `Next: ${personLine(next[0]!)}` : `${ON_GPU_MACHINE} ${awayLine(next[0]!)}`;
}

/** What a run whose result RightNow holds back for review reads: its words, beside no gain, kit or outputs. */
export const UNDER_REVIEW = "Result under review";

/**
 * A run with a result that RightNow holds back for review: its step says held, or it waits on review, or it is held
 * since a time, once the run has a result (its state reads one, or its result names a figure, a grade or an end). Such a
 * run reads "Result under review", and no gain, kit or outputs are said of it. A paid run held before it has any result
 * is paused on our side, as before.
 */
export function underReview(d: RunData): boolean {
  const held = kitOnHold(d);
  const r = d.result;
  const result = d.state === "provisional" || d.state === "confirmed" || d.state === "verified"
    || (r !== null && (r.headline !== null || r.rows.length > 0 || r.grade !== null || r.end !== null || r.best !== undefined));
  return held && result;
}

// A settlement without a sale can close the order as failed while the
// latest attempt still explicitly confirms the measured result.
function unsoldMeasurement(d: RunData): boolean {
  return d.kit_not_taken === true && d.state === "failed" && endedKind(d) === null && d.result?.end === "gain_confirmed";
}

/** Outputs are identical on the tested requests only with an explicit
 * identical_on_tested and an exact grade on the current measurement.
 * A try, a provisional row and the live view cannot confirm that. */
export function outputsWords(d: RunData): string | null {
  const r = d.result;
  if (r === null || underReview(d) || conflictingKitEnd(d) || hideComparison(d) || !atResult(d)) return null;
  if (r.grade === "tiny") return OUTPUTS_TINY;
  return r.grade === "exact" && r.identical_on_tested === true ? OUTPUTS_IDENTICAL : null;
}

/** Project only the current attempt into the human and agent reports. Keep
 * the original readings for the independent state, access and polling checks. */
function reportedResult(d: RunData): RunResult | null {
  const r = d.result;
  if (!r || underReview(d) || conflictingKitEnd(d)) return null;
  if (hideComparison(d)) return r.end && r.end !== "gain_confirmed"
    ? { end: r.end, grade: null, rows: [], headline: null } : null;
  const kind = endedKind(d);
  if (d.state === "failed" || d.state === "no_gain" || kind !== null) {
    // A closed sale can still carry the measured end and a stock reading.
    // Do not restore an old speedup, fit table or output claim from it.
    const unsold = unsoldMeasurement(d);
    const end = unsold || r.end !== "gain_confirmed" ? r.end : null;
    // The last attempt can fail its output check yet still have a measured
    // baseline. That time proves neither identical outputs nor a speedup.
    const same = unsold || (kind === "stopped" ? r.end === null || r.end === "cancelled"
      : kind === null && (r.end === "failed_ours" || (d.state === "no_gain" && (r.end === null || r.end === "no_kernel_gain"))));
    // An attempt kept before the order ended without a gain can leave its
    // output label beside stock. It says nothing about the final result.
    const stock = same && runAccess.get(d)?.noGainOrder !== false && !d.live?.best && r.best && !r.best.confirmed &&
      r.best.best_ms_per_token === null && r.best.gain_pct === null && (r.best.outputs === null || d.state === "no_gain")
      ? { ...r.best, outputs: null } : null;
    return end || stock ? { end, grade: unsold ? r.grade : null, headline: null, rows: [],
      ...(stock && { best: stock }) } : null;
  }
  if (d.live?.started_again && d.live.phase !== "ended") return null;
  if (!atResult(d) && (r.end !== null || r.best?.confirmed)) return null;
  return r;
}

/** The detail can still carry a table from an earlier attempt. Keep the
 * requested target, settlement and any independent, current measurement. */
function reportedJob(d: RunData): RunOneJob | undefined {
  // One end for one run: the live view has the host's own latest end, which counts the wait for a GPU. The plan's does not.
  const planned = d.one_job, job = planned?.ends_by && d.live?.ends_by && d.live.phase !== "ended" ? { ...planned, ends_by: null } : planned;
  if (!job || !hideKitSteps(d)) return job;
  if (kitOnHold(d) || d.state === "failed" || d.state === "no_gain" || endedKind(d) !== null) {
    return { ...job, best_fit: null, fit_table: [], kits: [] };
  }
  // A measured result can stand even when there is no kit for sale.
  return { ...job, kits: job.kits.filter(k => k.state === "not_offered" && k.kit_id === null && k.gain_pct === null) };
}

function reportedLive(d: RunData): RunLive | undefined {
  const live = d.live;
  if (!live || !hideKitSteps(d)) return live;
  if (!kitOnHold(d)) return live.kit === "not_for_sale" ? live : { ...live, kit: null };
  return { ...live, result: null, no_gain_why: null, no_faster_version: undefined, best: null, target_verdict: null, kit: null,
    tries: live.tries.map(t => ({ ...t, gain_pct: null })) };
}

/**
 * A run as a person reads it: the run's page first (unless a wait already said it), one marked line
 * (the state, padded to the rows' value column, then the GPUs and the engine), then aligned rows that each say
 * something. The payment is asked once, by the Your step block emit adds after it. A pair of rates comes only from the
 * result's best, on the gain's own basis (bestRows), and the outputs only as the result says them (outputsWords). A
 * result under review says so, and no gain, kit or outputs. The terms' sentence for a run that ended without a kit
 * comes last, in the words for the sign-in that reads it (`fixed`: a RIGHTNOW_TOKEN).
 */
function runBlock(d: RunData, view = true, here = true, fixed = false, watch?: { offer: true } | { shown: string }): string {
  const kind = endedKind(d);
  // The run as its page shows it, once a detail read brought it: what it does now or how it ended, the tries, the best
  // beside stock and the target, and the money. Never a step code: those stay in --json.
  // Do not merge a stale gain or parity claim into a conflicting live result.
  // Keep the two readings separate in structured output for a subsequent read.
  const measurement = runAccess.get(d)?.measurementReview;
  const costConflict = runAccess.get(d)?.costConflict;
  const conflict = !!measurement || (runAccess.get(d)?.pending && resultContradictsKit(d));
  const visibleLive = reportedLive(d);
  const live = conflict && visibleLive ? { ...visibleLive, best: null, target_verdict: null } : visibleLive ?? null;
  const review = underReview(d);
  const result = reportedResult(d);
  const outputs = conflict || !result ? null : outputsWords(d);
  // A pair of rates only from the result's best, on the gain's own basis; the live view's best says its gain alone.
  const rated = conflict ? null : result?.best ?? null;
  const stockReason = maybe(d.end_reason, LIVE_NO_GAIN_WHY);
  const shown = live?.result === "no_gain" && !live.no_gain_why && stockReason && stockReason !== "unknown"
    ? { ...live, no_gain_why: stockReason } : live;
  const failure = !review && !conflict ? failureAdvice(d) : null;
  const liveLines = shown !== null ? runLiveLines(shown, { best: rated, outputs, costConflict, settling: awaitingSettlement(d),
    specificFailure: failure !== null, agentEnd: endWords(d), endName: d.end_name, agentGain: review ? null : d.agent_gain,
    heldOnOrder: d.one_job?.cost?.held_cents != null && !d.kit_not_taken,
    review: review || ((conflict === true || hideComparison(d)) && shown.result === "gain_confirmed") }) : [];
  const ended = d.state === "no_gain" || d.state === "failed" || kind !== null;
  const person = unpaid(d);
  const pull = pullLine(d, here) !== null;
  const m = marks();
  // The GPUs and the engine, each only once RightNow has set it: never a lone "?" for a part not picked yet.
  const machine = [
    gpuCount(d.order.gpu_count) && d.order.gpu_name !== null ? `${d.order.gpu_count}x ${gpuWords(d.order.gpu_name)}` : null,
    d.order.engine !== null ? `${d.order.engine} ${d.order.engine_version ?? ""}`.trim() : null,
    // The driver the run measured on, once RightNow read it on the run's machine: a kit is judged against it.
    result?.driver_version ? `driver ${result.driver_version}` : null,
  ].filter((x): x is string => x !== null).join(", ");
  const st = d.step && d.step.code !== "unknown" ? d.step : null;
  const step = visibleStep(d, st);
  // The short detail's locked placeholder is not a second lock on a
  // confirmed pull. Keep the server's row intact in structured output.
  const visibleJob = reportedJob(d);
  const displayJob = conflict && visibleJob ? { ...visibleJob, best_fit: null, fit_table: [],
    kits: visibleJob.kits.map(k => ({ ...k, gain_pct: null })) } : visibleJob;
  // The same settlement arrives in two views. Keep the hold on its own
  // row and the return reason with the live amounts. The JSON keeps both.
  const money = live?.money, cost = displayJob?.cost;
  const repeated = money && cost && money.charged_cents !== null && money.returned_cents !== null &&
    money.held_cents === cost.held_cents && money.charged_cents === cost.charged_cents &&
    money.returned_cents === cost.returned_cents;
  const job = displayJob ? runOneJobLines({ ...displayJob, ...(live?.target && { target: null }),
    ...(repeated && { cost: { ...cost, charged_cents: null, returned_cents: null } }),
    ...(d.kit_not_taken && live?.money?.returned_cents != null && { cost: null }) }, pull, rated?.confirmed ? rated : undefined,
    ended || atResult(d) || live?.phase === "ended") : null;
  // Identify a single conflicting GPU row as a listing, not an instruction.
  if (job && deliveryLocked(d)) {
    for (const listing of job.rows) {
      if (listing[0].startsWith("kit ") && listing[1]) listing[1] = listing[1].replace(/^ready\b/, "listed");
    }
  } else if (job && d.one_job?.kits.length === 1 && runAccess.get(d)?.pending) {
    const listing = job.rows.find(([name]) => name.startsWith("kit "));
    if (listing?.[1]) listing[1] = "listed as " + listing[1];
  }
  // A result under review names no kit, no gain and no fit that meets a target: its money and its target stay.
  const invalidSelection = runAccess.get(d)?.invalidSelection === true;
  const oneJob = job !== null && (hideKitSteps(d) || invalidSelection || (reviewResultOnly(d) && coarseReady(d)))
    ? { rows: job.rows.filter(([k]) => !k.startsWith("kit ") && (!review || k !== "best fit")), table: review ? null : job.table }
    : job;
  // A watch can spend hours at the kit offer. Show the same checked result as a
  // one-time read before the decision, without repeating the link, model or kit.
  // Some orders report settlement only on the order, not in the live view.
  let repeat = false;
  if (watch) {
    const confirmed = runAccess.get(d)?.detailed && !review && !conflict && !costConflict &&
      !hideComparison(d) && live?.phase === "ended" && live.result === "gain_confirmed" &&
      result?.end === "gain_confirmed" && rated?.confirmed && outputs !== null;
    const settlement = oneJob?.rows.filter(([label]) => label === "charged" || label === "returned") ?? [];
    const report = confirmed ? [...liveLines, ...rows(settlement)].join("\n") : "";
    if ("offer" in watch) return d.step?.code === "buy_kit" && person ? report : "";
    // Keep a corrected result, new amounts or a redirected final report intact.
    repeat = report !== "" && report === watch.shown;
    if (repeat && oneJob) oneJob.rows = oneJob.rows.filter(row => !settlement.includes(row));
  }
  // A step the state or the end's own sentence already says (the order ended, its quote ended, no kit, the kit is
  // verified, or a result under review, which its marked line says: its held step or its review).
  const quietStep = st !== null && ((ended && (st.code === "ended" || st.code === "quote_ended" || st.code === "no_kit")) || st.code === "done" || st.code === "sale_not_open"
    || (d.state === "measuring" && st.code === "measuring" && !st.until_utc && !whoSuffix(st.who))
    || (review && (st.code === "held" || st.code === "in_review")));
  // The person's step comes in its own block, and a ready kit's pull on the Next line: neither is said again here.
  const until = person && st?.until_utc ? `${st.until_utc.slice(0, 10)} ${st.until_utc.slice(11, 16)} UTC` : null;
  const clearing = d.step?.code === "kit_clearing" && atResult(d) && !hideKitSteps(d) && !person;
  const kit = clearing ? `paid, the payment is clearing: ${personLine(runUntilDone(d.id))} ends once it clears`
    : withdrawn(d) || declined(d) || review || (d.kit_state === "locked" && !deliveryLocked(d) && !ended && d.kit_not_taken !== true && st?.code !== "sale_not_open") ? null : kitWords(d);
  const pairs: [string, string | null][] = [
    ["run stock", measurement?.run ? `${measurement.run.stock_ms_per_token.toFixed(2)} ms a token ${atLoad(measurement.run.at_load)}` : null],
    ["live stock", measurement?.live ? `${measurement.live.stock_ms_per_token.toFixed(2)} ms a token ${atLoad(measurement.live.at_load)}` : null],
    // With no live view, the result's best: stock beside ours on the gain's own basis. The headline's two rates are
    // never a pair here: they are not on that basis, and can disagree with the gain. The live view says its own.
    ...(live === null && !review ? bestRows(rated, true, ended) : []),
    // The outputs, as the result says them, said in the live view's rows when there is one.
    ["outputs", live === null ? outputs : null],
    ["kit", kit],
    ["question", d.question ? questionWords(d.question) : null],
    ["model", d.model ?? null],
    ["model commit", d.hf_revision ?? null],
    ["settings", invalidSelection ? "Check the recorded settings on the original run." : null],
    ["waiting on", !person && !review && st === null && d.waiting_on && d.waiting_on !== "none" && d.waiting_on !== "unknown" && d.waiting_on !== "payment" ? WAITING_WORDS[d.waiting_on] : null],
    // The Your step block names the action. Keep its deadline here.
    // A newest verify below RightNow's numbers (check_below) is said beside the pull: the kit is there, and its numbers
    // here are the person's to read.
    ["next step", person || (pull && st?.code !== "check_below") || quietStep || step === null ? null : step.replace(/^\s*next step: /, "")],
    [review ? "under review since" : "paused since", d.held_at ? `${d.held_at.slice(0, 10)} ${d.held_at.slice(11, 16)} UTC` : null],
    [byWord(st?.code), until],
    ["trace", d.trace ? [
      d.trace.accepted ? "accepted" : "not accepted",
      d.trace.rows == null ? "row count unknown" : `${fmt(d.trace.rows)} ${d.trace.rows === 1 ? "row" : "rows"}`,
    ].join(", ") : null],
    ...(oneJob ? oneJob.rows.map(([label, value]): [string, string | null] =>
      [costConflict && ["held", "charged", "returned"].includes(label) ? "order " + label : label === "held" && d.one_job?.cost?.charged_cents != null && d.one_job.cost.returned_cents !== null ? "was held" : label, value]) : []),
  ];
  // One value column for the marked line and the rows: the keys are padded so the rows' values start where the
  // machine does (two spaces in, the key, three spaces), and never left of it.
  const head = `${runMark(d, m)} ${stateWords(d)}`;
  const width = Math.max(head.length - 3, ...pairs.filter(([, v]) => v !== null && v !== "").map(([k]) => k.length));
  const kept = withIdenticalMeans(rows(pairs.map(([k, v]) => [k.padEnd(width), v] as const)), rated);
  // An end the live view says already (stopped, or cancelled before it started), with what was charged and what came
  // back, is not said twice; nor is why a run found no gain.
  const endSaid = live !== null && kind !== null && liveEnd(live) === kind;
  const settledEnd = failure ?? (!review && !conflict && !costConflict ? settledEndLines(d, kind) : undefined);
  return [
    ...(view ? [`View the run at ${d.run_url}`] : []),
    machine === "" ? head : `${kept.length ? head.padEnd(2 + width + 3) : `${head}  `}${machine}`,
    ...(costConflict ? ["The amounts disagree. Read this run again before acting."] : []),
    ...(d.compiled_kit_included ? ["The compiled kit is included in this run."] : []),
    ...(offerSuppressed(d) && runAccess.get(d)?.separateSaleExcluded
      ? ["Kit status is unavailable. Check the original run."] :
      offerSuppressed(d) && !measurement && !costConflict && runAccess.get(d)?.omittedResult
      ? ["Check the run page for kit availability."] : []),
    ...(repeat ? [] : liveLines),
    ...(measurement ? [REVIEW_WORDS[measurement.reason] + " Check this run again."]
      : conflict ? ["The run status and result differ. Check this run again."] : []),
    ...kept,
    // The one job's fit table, one GPU type a line: the numbers under their heads.
    ...(oneJob?.table ? ["", ...table(oneJob.table.head, oneJob.table.rows).split("\n").map((l) => `  ${l}`)] : []),
    ...(oneJob?.table?.note ? ["  " + oneJob.table.note] : []),
    ...(review ? [] : settledEnd ?? (d.state === "no_gain" ? [noGainText(d, live?.result !== "no_gain")] : kind !== null ? (endSaid ? [] : [kind === "ended" && (d.state === "confirmed" || d.state === "verified") ? KIT_CLOSED_TEXT : endedSay(kind, fixed)])
      : d.kit_not_taken === true ? [unsoldMeasurement(d) ? "An earlier measurement showed a gain. " + KIT_NOT_TAKEN_TEXT : KIT_NOT_TAKEN_TEXT]
      : d.state === "failed" ? [d.result?.end === "failed_ours" ? failedText(d) : ENDED_TEXT] : [])),
    ...(!settledEnd && explainFailure(d) ? [FAILURE_REVIEW] : []),
  ].join("\n");
}

/** The row that says by when the owner's press is due, in that press's word. */
const byWord = (code: string | undefined): string => (code === "start_run" ? "start by" : code === "add_funds" ? "add funds by" : "pay by");

/** A normal read can offer to follow the same run. It never begins a wait. */
function canFollowRun(d: RunData): boolean {
  const measuring = d.state === "measuring" && (!d.step || d.step.code === "measuring") &&
    (d.waiting_on === "none" || d.waiting_on === null);
  const queued = d.state === "waiting" && d.step?.code === "queued" && d.waiting_on === "start";
  return (measuring || queued) && !hideKitSteps(d) && !offerSuppressed(d) &&
    !d.result?.end && !runAccess.get(d)?.invalidSelection;
}

/** A fresh wait by ID can only see the summary until the next decision.
 * Hand off the target and hardware already checked on this detailed read. */
function checkedFollow(d: RunData, p: Parsed): boolean {
  if (!d.step || !canFollowRun(d) || !pinOf(p) || !expectedWorkspace(p)) return false;
  const scope: RunScope = readFlags(d.id, true);
  if (readWorkspaceId() !== scope["workspace-id"] || !scope["run-page-sha256"] || !hasRunDetail(scope["run-settings"])) return false;
  const access = runAccess.get(d), first = access?.orderChoices?.[0];
  if (!first || access?.costConflict || !d.model || !d.order.gpu_name || d.order.gpu_count !== first.gpu_count ||
      !matchesParts(first.gpu_kind.split(/[_-]+/), deviceLabel(d.order.gpu_name).split(/[_-]+/))) return false;
  const goal = d.one_job?.target, live = d.live?.target;
  // Start takes a run with no target. RightNow must have said so, and neither reading may name one.
  if (!goal) return access?.noTarget === true && !live;
  return !live || (live.at_load === goal.at_load && live.value_tenths_ms / 10 === goal.value);
}

/** `rightnow run`: the run's block, then the step that takes a ready kit as the one Next line. */
function runText(d: RunData, here = true, fixed = false, width?: number): string {
  const pull = pullLine(d, here, width);
  const block = runBlock(d, true, here, fixed);
  if (pull) return `${block}\n${pull}`;
  if (awaitingSettlement(d)) return block + "\nNext: " + nextLine(runUntilDone(d.id));
  if (width !== undefined && canFollowRun(d)) {
    return [block, "", "Follow this run", "Ctrl C pauses updates here.", nextLine(runWatch(d.id))].join("\n");
  }
  return block;
}

/** A person has authorized status reads for one run. Recheck every supplied
 * identity on every invocation, including settings only available in detail.
 * This entry cannot wait, open a browser, save a run or dispatch a next step. */
export const selectedRunStatus = readCommand(async (p, io) => {
  const id = runId(p, 1);
  if (!bool(p, "status-only") || !pinOf(p) || !expectedWorkspace(p)) {
    throw usage("Keep the original run and workspace for this read.");
  }
  const session = await current();
  const summary = await readRun(session, id, { signal: io.signal });
  if (p.flags.has("run-model-sha256") && !summary.model) throw revisionMismatch(id);
  const settings = observedSettings(id);
  if (settings) runSettings(summary, settings);
  const detailed = hasRunDetail(settings);
  const d = detailed || summary.state === "failed"
    ? await withDetail(session, summary, io.signal, { requireTarget: detailed })
    : summary;
  if (detailed) runSettings(d, settings, true);
  return { command: "run", exit: "refused", data: {
    state: word(d.state, STATES), review_required: true, under_review: underReview(d),
    ...(d.buyer_stopped === true && { buyer_stopped: true }),
    ...(d.run_cancelled === true && { run_cancelled: true }),
    ...(d.kit_not_taken === true && { kit_not_taken: true }),
  } };
});

// A review refresh cannot confirm the original settings in a new process.
function reviewStatus(d: RunData, width?: number): Result {
  const { id, state, held_at, buyer_stopped, run_cancelled, kit_not_taken, withdrawn_reason, declined_reason } = d;
  return {
    command: "run", exit: "refused",
    data: { id, state, review_required: true, under_review: underReview(d), held_at, withdrawn_reason, declined_reason,
      ...(d.hf_revision && { hf_revision: d.hf_revision }),
      ...(buyer_stopped ? { buyer_stopped } : {}), ...(run_cancelled ? { run_cancelled } : {}),
      ...(kit_not_taken ? { kit_not_taken } : {}) },
    text: "Run " + id + "  " + stateWords(d) + "\n" +
      (d.hf_revision ? "Model commit " + d.hf_revision + "\n" : "") +
      fitHint("Check the original request in the same workspace. Do not submit again.", width ?? 80),
  };
}

/** Keep the server's order state and ownership, but do not give a disputed result to an agent. */
function reportedRun(d: RunData) {
  d = finalReading(d);
  const data = { ...oneKitWord(d), result: reportedResult(d), ...(awaitingSettlement(d) && { settled: false }),
    ...(d.one_job && { one_job: reportedJob(d) }), ...(d.live && { live: reportedLive(d) }) };
  const measurement = runAccess.get(d)?.measurementReview;
  const failure = failureAdvice(d);
  return { ...data, ...((measurement || disputedOffer(d)) && { review_required: true }),
    ...(failure ? { failure_note: failure.join(" ") } : explainFailure(d) &&
      { failure_note: "RightNow could not complete this run. " + (endTotals(d) ? FRESH_CHECK : FAILURE_REVIEW) }),
    ...(measurement && { measurement_review: measurement }),
    ...(hideComparison(d) && data.live?.result === "gain_confirmed" && { live: { ...data.live, result: null } }) };
}

// A final detail can contradict a measurement after a summary already reported readiness.
// Keep a named ready kit, a completed verification and an existing payment independent.
const coarseReady = (d: RunData) => d.state === "confirmed" && readyKit(d) && d.kit?.state !== "ready";
const pendingKitDetail = (d: RunData) => readyKit(d) && !runAccess.get(d)?.detailed;
// A past check can still have a current lock. Wait for the final read
// before emitting its progress event as well as the terminal line.
const deferFinalLine = (d: RunData) => d.state === "failed" || coarseReady(d) || (previouslyVerified(d) && pendingKitDetail(d));
const clearingKit = (d: RunData) => atResult(d) && !hideKitSteps(d) && (d.kit_state === "payment_pending" || d.step?.code === "kit_clearing");
function reviewResultOnly(d: RunData): boolean {
  return conflictingKitEnd(d) || offerSuppressed(d) || (!!runAccess.get(d)?.measurementReview &&
    !awaitingSettlement(d) && !unpaid(d) && !clearingKit(d) && (!readyKit(d) || coarseReady(d)));
}

function runResultOf(d: RunData, text: string, here = true, follow = false): Result {
  if (conflictingKitEnd(d)) return reviewStatus(d);
  if (reviewResultOnly(d)) return { command: "run", data: reportedRun(d), text, exit: "refused" };
  // An unpaid kit: the person pays on the run's page, and the agent waits on the run until it is done, the one wait
  // that both human.wait_command and next name. Reading an old run never starts a new sign-in.
  const next = unpaid(d) || clearingKit(d) || awaitingSettlement(d) || follow ? [runUntilDone(d.id)] : pullNext(d, here);
  const human = unpaid(d) ? payFor(d) : d.question ? askPerson(d, d.question, waitAgain(d.id, true, undefined, d.question.id)) : undefined;
  const shownOrderPage = (d.step?.code === "pay_run" || d.step?.code === "start_run") && human?.link === d.run_url
    ? d.run_url : undefined;
  return { command: "run", data: reportedRun(d), text, ...(human ? { human } : {}),
    ...(shownOrderPage ? { shownOrderPage } : {}), ...(next.length ? { next } : {}) };
}

/**
 * A saved login can still have the request scope after its order ended. Plain
 * login --request would reuse it. Never suggest replacing it automatically.
 */
function expiredNext(d: RunData, fixed: boolean): Next[] {
  return endedKind(d) === "quote_ended" && !fixed && !scopedRead() ? [nextStep(["whoami"], null)] : [];
}

/** Compare only console addresses. An API workspace ID is in a different namespace. */
function sameConsoleRun(receipt: Record<string, unknown>, d: RunData, checked?: string): boolean {
  // Ignore an absent legacy field. Never repair an explicitly contradictory receipt into an invitation.
  if ((checked || unpaid(d) || needsKitDetail(d)) &&
      [receipt.run_url, receipt.pay_url].some(v => v != null && !suppliedOrderPage(v, d.id))) return false;
  const addresses = [receipt.run_url, receipt.pay_url, d.run_url]
    .map(v => suppliedOrderPage(v, d.id)?.replace(/\?tab=kit#run-kit$/, ""))
    .filter((v): v is string => v !== undefined);
  const named = addresses.filter(v => v !== runPage(d.id));
  if (new Set(named).size > 1) return false;
  // An unscoped link cannot replace a named workspace, even on the Kit tab.
  if ((unpaid(d) || needsKitDetail(d)) && named.length && addresses.length !== named.length) return false;
  if (!checked) return true;
  const page = named[0];
  if (!page) return !unpaid(d) && !needsKitDetail(d);
  const start = startUrlOf(page.slice(0, -d.id.length) + "new");
  return start !== null && startAddressHash(start) === checked;
}

/** A replay carries the current run's action and address, never an old payment link. */
function orderNow(o: OrderData, d: RunData): OrderData {
  return { ...o, waiting_on: d.waiting_on, step: d.step, link: ownerPage(d), run_url: d.run_url };
}

/**
 * An order over with no kit to come: it ended (withdrawn, declined, stopped or cancelled: state failed), it found no
 * gain, or its step ends it (its quote lapsed, no run takes it, it ended). Nothing on RightNow's side moves it any more.
 */
const overNoKit = (d: RunData): boolean => (d.state === "no_gain" || d.state === "failed" || endedStep(d) || endedKind(d) !== null) && d.kit_state !== "ready";

/**
 * A repeated submission can return an old order even after it ended. Keep its ID
 * and page visible. A new request needs a separate decision and a fresh check.
 * A fixed token cannot sign in again here. Never offer a login as an automatic next step.
 */
export function orderEnded(d: RunData, fixed: boolean): CliError {
  const way = fixed
    ? "Keep RIGHTNOW_TOKEN unchanged. For a new run, use a separate terminal without that setting."
    : "Confirm the original workspace with `rightnow whoami --json`.";
  return new CliError("insufficient_scope", `This sign-in's one run, ${d.id}, has ended with no kit to come, so this sign-in may not ask again.`, "auth",
    `No new run was requested. View the ended run at ${d.run_url} ${way} Only for a new run, have the owner authorize ` +
    "`rightnow login --new --request --json` for that workspace. Confirm the workspace again and review a fresh `rightnow check`. Never replay the old submission.",
    { data: { order_id: d.id, run_state: d.state }, ...(fixed ? {} : { next: [nextStep(["whoami"], null)] }) });
}

/**
 * An order this ask made before, handed on as it stands now (`d`, its run read): RightNow gave back the first answer
 * and the run has moved on since. The current status determines any payment or kit action.
 * with already_asked and the run's own state word (run_state).
 */
function askedBefore(d: RunData, model: string, here: boolean, stored: OrderData): Result {
  const over = settled(d) || endedStep(d);
  const person = unpaid(d);
  const next = person || !over ? [runUntilDone(d.id)] : pullNext(d, here);
  const pull = pullLine(d, here);
  // A step only the person takes comes alone, after the block (emit adds it): no second "next" line beside it.
  const tail = pull !== null ? [pull] : person || over ? [] : [`Next: ${nextLine(runWatch(d.id))}`];
  const order = orderNow(stored, d);
  return {
    command: "optimize",
    data: { ...order, already_asked: true, run_state: d.state },
    text: [`View the run at ${d.run_url}`, `${marks().done} A run for ${model} was already asked: ${d.id}. No second run was made.`, runBlock(d, false, here), ...tail].join("\n"),
    ...(person ? { human: payFor(d) } : {}),
    ...(next.length ? { next } : {}),
  };
}

/** How long a wait for the person's Start waits by default, and at most (rightnow optimize --wait, 2.6.17). */
export const START_WAIT_DEFAULT_S = 600;
export const START_WAIT_MAX_S = 3600;
/** The longest pause between two reads of a wait for Start that RightNow could not answer: it doubles up to this. */
const START_PAUSE_MAX_MS = 60_000;
/**
 * The longest pause RightNow's own Retry-After may ask of a wait for Start. It is its own bound, apart from the doubling's
 * cap: a busy RightNow that asks for two minutes gets two minutes, never a read at one.
 */
const START_RETRY_AFTER_MAX_MS = START_WAIT_MAX_S * 1000;

/** How a wait for Start ended: the run the check named, a stop (Ctrl-C, an MCP cancel), or its time ran out. */
export type StartWaitEnd = { id: string } | { stopped: true } | { timed_out: true };

function startRetryDelay(e: unknown, pause: number): number {
  if (!(e instanceof CliError) || blocksRetry(e) || !retrySafe(e.code)) throw e;
  const requested = e.data?.retry_after_s;
  return typeof requested === "number" && requested > 0
    ? Math.min(requested * 1000, START_RETRY_AFTER_MAX_MS)
    : Math.min(pause * 2, START_PAUSE_MAX_MS);
}

/**
 * Reads the check until it names a run, `capS` seconds at most, on `clock` (a test's stand-in, else the real one). The
 * first read is the caller's, at 0; this reads every RUN_POLL_MS after it. A read RightNow did not answer (retrySafe)
 * waits the time RightNow asked (Retry-After, up to START_RETRY_AFTER_MAX_MS), else twice the last pause up to
 * START_PAUSE_MAX_MS; any other refusal ends the wait as itself. The time left is read again on every wake, so no read
 * goes out at or past the limit: a 1 s wait reads only the caller's read at 0.
 */
export async function startWait(o: { capS: number; firstPauseMs?: number; clock?: WaitClock; signal?: AbortSignal; read: (signal?: AbortSignal) => Promise<CheckData> }): Promise<StartWaitEnd> {
  return pollStart(o, c => c.open_order_id ? { id: c.open_order_id } : null);
}

// A legacy check can only discover a possible order. A registered read can identify the exact press.
// Share timing and cancellation, never the interpretation of either response.
async function pollStart<T, R>(o: { capS: number; firstPauseMs?: number; spacePending?: boolean; clock?: WaitClock; signal?: AbortSignal; read: (signal?: AbortSignal) => Promise<T> },
  finish: (value: T) => R | null): Promise<R | { stopped: true } | { timed_out: true }> {
  const clock = o.clock ?? realClock;
  const tick = monoOf(clock);
  const began = tick(), deadline = began + o.capS * 1000;
  let pause = o.firstPauseMs ?? RUN_POLL_MS;
  let retryBase = pause || RUN_POLL_MS;
  while (tick() < deadline) {
    // Timers can wake slightly early. Keep the full delay, including a server's Retry-After.
    const due = Math.min(deadline, tick() + pause);
    for (let ms = due - tick(); ms > 0 && !o.signal?.aborted; ms = due - tick()) {
      await clock.sleep(Math.ceil(ms), o.signal);
    }
    if (o.signal?.aborted) return { stopped: true };
    const left = deadline - tick();
    if (left <= 0) break;
    try {
      // /check is a read. A stalled status reply must not keep a cancelled or expired wait alive.
      const c = await within((signal) => o.read(signal), left, o.signal);
      if (c === LATE) return o.signal?.aborted ? { stopped: true } : { timed_out: true };
      const result = finish(c);
      if (result !== null) return result;
      // Space out successful lookups after a minute, but keep their cadence
      // separate from failure backoff. A success resets the next retry to
      // twice the usual interval. A server-supplied Retry-After still wins.
      retryBase = RUN_POLL_MS;
      const now = tick();
      pause = o.spacePending && now - began >= 60_000 && deadline - now > 2 * RUN_POLL_MS
        ? 2 * RUN_POLL_MS : RUN_POLL_MS;
    } catch (e) {
      if (o.signal?.aborted) return { stopped: true };
      // A refusal that will not change ends the wait as itself; only a read RightNow could not answer waits on.
      pause = startRetryDelay(e, retryBase);
      retryBase = pause;
    }
  }
  return { timed_out: true };
}

/**
 * The Start page with what the ask and the check confirmed, as its five query fields: the
 * model only on RightNow's yes that it is public with no credential (model_public), the target as the ask gave it (one
 * decimal at most, as Start takes it), and the GPU type and count only as the check named them. Never a gated or private
 * model, an amount, a code or a credential: a field the check did not confirm is left for the person to fill in.
 */
export function startLink(base: string, c: Pick<CheckData, "model" | "gpu" | "count" | "model_public"> | null, target: Target | null, revision?: string): string {
  const q = new URLSearchParams();
  if (c !== null && c.model_public === true && c.model !== null) {
    q.set("model", revision ? `https://huggingface.co/${c.model}/tree/${revision}` : c.model);
  }
  const setup = c !== null && c.gpu !== null && c.count !== null;
  if (target !== null) {
    q.set("ms", String(target.value));
    q.set("at", String(target.at_load));
  } else if (setup) {
    // No target, in words. The page takes a missing one as not chosen yet: it asks, and it lets the waiting agent go.
    q.set("ms", "none");
    q.set("at", "");
  }
  if (setup) {
    q.set("gpu", c.gpu!);
    q.set("n", String(c.count));
  }
  const s = q.toString();
  return s === "" ? base : `${base}?${s}`;
}

// A wait counts all elapsed time, including preparation and a submission.
// Only reads use the timer. An in-flight order must keep its original answer.
function startWindow(io: Io, wait: boolean, timeoutS?: number) {
  const tick = monoOf(realClock), begin = tick();
  const end = begin + Math.min(timeoutS ?? START_WAIT_DEFAULT_S, io.waitCapS ?? Infinity) * 1000;
  const left = () => end - tick();
  const waited = () => Math.round((tick() - begin) / 1000);
  async function read<T>(work: (signal?: AbortSignal) => Promise<T>): Promise<T | typeof LATE> {
    if (io.signal?.aborted) return LATE;
    if (!wait) return work(io.signal);
    const ms = left();
    return ms <= 0 ? LATE : within(work, ms, io.signal);
  }
  return { wait, left, waited, read };
}

/**
 * The order ask while RightNow's Start is open (2.6.17, POST /optimizations answered start_open: nothing was stored).
 * The run starts on the workspace's Start page, so the person gets that page filled in with what the check confirmed
 * (startLink), in one human block (start_run), and the agent gets the same ask with --wait as its one next step. A
 * matching open run could belong to another request. When Check offers a session-bound return,
 * register the complete public ask once and read only that attempt. Otherwise poll the check
 * until an open run needs the person's confirmation, the time runs out
 * (exit 7) or Ctrl-C stops the wait (exit 130). A registered wait can report a still-pending
 * attempt at its default limit. Offer only that lookup, never another registration or order.
 * A read RightNow does not answer (the network, a busy RightNow: retrySafe) waits on, for the time RightNow asked (up to an hour) or twice the last pause up
 * to a minute (startWait); any other refusal (signed out, forbidden, closed) will not change, so it ends the wait as that
 * error. Before the wait the person's step goes out once: as text at a terminal, as the run_waits_on_person event
 * (action start_run) to an agent. Without an address RightNow named, the refusal stands as it came.
 */
async function startHandoff(o: {
  session: Session; io: Io; model: string; body: Record<string, unknown>; ask: ReturnType<typeof oneJobAsk>;
  sameSignIn: () => void; attempt?: string; startOnly?: boolean; resumeRead?: Next;
  /** The same read, told that the open payment was shown already: it goes on until the run starts. */
  resumePaid?: Next; paymentShown?: boolean;
  again: OrderFlags; refusal: CliError | null; window: ReturnType<typeof startWindow>;
  workspaceId: string | undefined; addressHash: string | undefined;
}): Promise<Result> {
  o.io.order = o.startOnly ? "registering" : "checking";
  const { read, wait, left, waited } = o.window;
  // A generated wait just checked its identity in orderAsk. Each subsequent
  // poll and the first read after a submission send the model again.
  let checked = o.refusal === null;
  const check = async (signal?: AbortSignal) => {
    try {
      if (!checked) await modelWorkspace(o.session, o.again.workspace ?? null, o.workspaceId, signal, o.sameSignIn);
      checked = false;
      const r = await authed<Record<string, unknown>>(o.session, { method: "POST", path: "/check", body: o.body, signal }, o.sameSignIn);
      const { read, noRun, notYet, notYetWord, startBlocked } = checkDecision(r.body ?? {}, o.model, o.ask, true, o.again.revision);
      // Only a full Check can offer registration. The preceding refusal is never a capability.
      const pending = !read.open_order_id && !noRun && !startBlocked ? pendingReview(r, read, o) : null;
      return { ...read, noRun, notYet, notYetWord, startBlocked, pending, canReturn: r.status === 200 && r.body?.start_return === true };
    } catch (error) {
      // The first status read can fail in the original command, before there is a generated wait.
      if (error instanceof CliError) throw Object.assign(error, { startRead: true });
      throw error;
    }
  };
  const named = startUrlOf(o.refusal?.data?.start_url);
  const changedAddress = () => new CliError("other_workspace", "The Start page does not match this workspace.",
    "auth", "Check the signed-in workspace before continuing.");
  if (o.addressHash && named && startAddressHash(named) !== o.addressHash) throw changedAddress();
  let firstPauseMs = RUN_POLL_MS;
  // A registered wait is only a lookup. Never resend the ask, even to /check.
  const initial = o.attempt ? null : await read(check).catch((e) => {
    if (o.startOnly) throw e;
    firstPauseMs = startRetryDelay(e, RUN_POLL_MS);
    return null;
  });
  const first = initial === LATE ? null : initial;
  const base = first?.start_url ?? named;
  // These validated addresses identify a console workspace. The saved sign-in has an API workspace id,
  // in a different namespace. Its --workspace pin was checked separately against the slug from /me.
  const checkWorkspace = (c: CheckData | null) => {
    const address = c?.start_url;
    if (address && ((o.addressHash && startAddressHash(address) !== o.addressHash) ||
        (named && named !== address) || (base && base !== address))) {
      throw changedAddress();
    }
  };
  checkWorkspace(first);
  const review = linkReview(o, first);
  function unconfirmed(stopped: boolean, unlinked = false, registered = !!o.attempt): Result {
    const elapsed = waited();
    const workspace = o.again.workspace;
    // A registered press has exactly one source of identity. Do not widen it to a workspace search.
    const lookup = !registered && o.workspaceId ? nextStep(["runs"], null, { workspace, "workspace-id": o.workspaceId }) : null;
    const text = [
      `${marks().going} ${stopped ? "Stopped waiting" : "Wait ended"} after ${span(elapsed)}. No run ID was confirmed.`,
      ...(unlinked ? ["An open run was found. Its ID could not be linked to this Start."] : []),
      "A run may have started. Do not submit again.",
      lookup ? "Check this workspace for the run ID. Confirm it before continuing." : "Confirm the original workspace and run ID before continuing.",
      ...(lookup ? [shellLine(lookup, o.io)] : []),
    ].join("\n");
    return {
      command: "optimize", text, exit: stopped ? "stopped" : "network",
      data: { asked: false, start_open: true, waited_s: elapsed, started: null,
        ...(registered ? { start_unconfirmed: true } : { model: o.model, start_review: review }),
        ...(unlinked || registered ? { review_required: true } : {}),
        ...(stopped ? { stopped: true, start_unconfirmed: true } : {}), ...(lookup ? { lookup_requires_permission: true } : {}) },
      ...(lookup ? { next: [lookup] } : {}),
    };
  }
  // An interrupted submission can receive start_open just as the user leaves.
  // A new browser action would invite a second attempt.
  if (o.io.signal?.aborted) return o.startOnly ? stoppedBeforeStart() : unconfirmed(true);
  if (o.attempt) return waitForPress(o.attempt, o.addressHash!);
  if (!o.refusal && !o.startOnly) {
    // A transient first failure carries no address to compare. Continue the same read-only
    // wait after its retry delay. A delivered reply without an address cannot be used.
    if (first && !first.start_url) return unconfirmed(o.io.signal?.aborted === true);
    if (first?.open_order_id) return unconfirmed(o.io.signal?.aborted === true, true);
    return waitForOpen();
  }
  if (first?.open_order_id) {
    // A check only identifies a model's open run. It never proves which request created it.
    const open = first.open_order_id;
    return { command: "optimize", exit: "refused",
      data: { asked: false, started: null, open_order_id: open, review_required: true, start_review: review },
      text: "Open run " + open + ". Confirm the run ID in the original workspace. Do not submit again." };
  }
  // This is the first invitation, before any browser step or progress event. A later refusal overrides
  // the earlier start_open address. A generated wait and any pre-existing run were handled above.
  if (first?.noRun) {
    const hint = "Do not submit again. Review the settings before checking a change.";
    if (first.notYet) {
      const reason = first.notYetWord;
      // Only the matching Check can supply a file detail. A direct refusal cannot.
      const detail = fileReason(reason, first.why) ? { why: first.why } : {};
      throw new CliError("not_yet", asNamed(notYetSay(reason, first.why), o.again.revision), "refused", hint,
        reason && reason !== "unknown" ? { data: { not_yet: reason, ...detail } } : {});
    }
    const why = first.why;
    const reason = why && why !== "unknown" ? " because " + cannotRunWords(why, o.body.engine)
      : first.reach === "cannot_run" && first.declined_reason === "model_unreadable" ? " because " + asNamed(UNREAD_MODEL, o.again.revision) : "";
    throw new CliError("engine_cannot_run", "The latest check ruled out this run" + reason + ".", "refused", hint);
  }
  if (first?.startBlocked) {
    if (first.start_stop) throw startStopError({ start_stop: first.start_stop, retry_at: first.retry_at });
    throw new CliError("request_closed", first.start_open === false ? START_CLOSED : "The latest check could not confirm Start.", "refused",
      "Do not submit again. If you already started a run, confirm its ID in the original workspace.");
  }
  const revision = o.again.revision;
  if (first?.pending) {
    return { command: "optimize", exit: "refused",
      data: { asked: false, start_pending: first.pending, review_required: true, ...requestedCommit(revision) },
      text: [orderWorkspace(o.again), requestLine(revision), pendingReviewText(first.pending)].filter(Boolean).join("\n") };
  }
  function cannotLink(): Result {
    return { command: "optimize", exit: "refused",
      data: { asked: false, review_required: true, ...requestedCommit(revision) },
      text: (revision ? REVISION_REVIEW : "This Start could not be linked to the checked settings.") +
        " No order was submitted. Do not submit again." };
  }
  if (!base) {
    if (o.refusal) throw o.refusal;
    return cannotLink();
  }
  const notice = linkNotice(review);
  // Do not put a different model or a combination of type and count that was never requested into the Start link.
  const selected = first && { ...first, ...(review.different.includes("model") ? { model: null } : {}),
    ...(review.different.includes("hardware") ? { gpu: null, count: null } : {}) };
  const samePage = o.startOnly ? !!o.addressHash && !!first?.start_url : named && first?.start_url === named;
  const askHash = first?.canReturn && first.start_open === true && samePage && o.workspaceId &&
      (first.reach === "quote_at_once" || first.reach === "quote_by_hand") &&
      !review.different.length && review.unconfirmed.every(field => field === "baseline") ? startAskDigest(o, selected) : undefined;
  let attempt: string | undefined;
  if (askHash) {
    o.io.order = "registering";
    const candidate = newStartAttempt();
    const ref = startRef(candidate);
    // A reference is optional on older servers. Never issue a second registration or a second order.
    // If registration fails there is no association to trust, even if the browser later starts a run.
    const ack = await read(async signal => {
      try {
        return await authed<unknown>(o.session, {
          method: "POST", path: "/starts", body: { ref, ask_sha256: askHash },
          retry: false, signal, pass: [404, 405, 409, 501],
        }, o.sameSignIn);
      } catch (e) {
        if (e instanceof CliError && e.exit === "network") return null;
        if (e instanceof CliError) throw Object.assign(e, { startRead: true });
        throw e;
      }
    });
    if (o.io.signal?.aborted) return stoppedBeforeStart();
    if (ack === LATE) return unconfirmed(false);
    o.sameSignIn();
    if (ack && registeredStart(ack, ref)) attempt = candidate;
  }
  // No fallback on a changed Check or a chosen revision. If only registration
  // failed, the freshly checked public page remains usable for manual review.
  if (o.startOnly && !attempt && (!askHash || revision)) return cannotLink();
  const link = startLink(base, selected, o.ask.target, revision) + (attempt ? "#start_ref=" + startRef(attempt) : "");
  o.io.order = "checking";
  if (o.startOnly && !attempt) {
    const manual = "No automatic return. Confirm the original workspace and exact run ID after Start.";
    return { command: "optimize",
      data: { asked: false, start_open: true, start_url: link, start_review: review, review_required: true },
      text: [orderWorkspace(o.again), "No order placed. Review At most and the terms.", manual].join("\n"),
      human: { action: "start_run", link, say: startPageSay(link, false, undefined, first?.compiled_kit_included === true) + " " + manual, wait_command: "" } };
  }
  // MCP progress contains no address. Return the invitation before polling, even if the first
  // tool call asked to wait. Only the generated continuation can wait for this press.
  const needsInvitation = !!attempt && o.io.entry === "mcp";
  const waitLine = wait && !needsInvitation ? null : continueOrder(o.session, o.model, ...(attempt ? startPageAsk(o.body, o.again) : [o.body, o.again] as const), true, base, attempt);
  const human: Human = { action: "start_run", link, say: [notice, startPageSay(link, !!attempt, revision, first?.compiled_kit_included === true)].filter(Boolean).join(" "), wait_command: waitLine ? nextLine(waitLine, true) : "" };
  const data = { asked: false, start_open: true, start_url: link, model: o.model, start_review: review, ...requestedCommit(revision) };
  const m = marks();
  const head = waitLine?.tool === "rightnow_optimize"
    ? [m.going + " " + orderWorkspace(o.again) + " · No order", linkNotice(review, true)].filter(Boolean).join("\n")
    : [m.going + " No order was created here. Review At most and the terms.", notice, orderWorkspace(o.again)].filter(Boolean).join("\n");
  if (waitLine) {
    const text = o.workspaceId ? head : head + "\nCheck the workspace ID and slug first, with permission. Stop if either is missing. Do not submit again.";
    return { command: "optimize", data, text, human, next: [waitLine] };
  }
  // The person's step comes before the wait, which can take minutes: at a terminal as text, to an agent as the one
  // structured event a run waiting on a person sends (on stderr under --json, a progress note over MCP), never a
  // second document on stdout.
  if (initial !== LATE && !o.io.signal?.aborted && left() > 0) {
    if (!o.io.json) o.io.err([head, ...humanLines(human, false, undefined, { width: terminalWidth(o.io.tty?.errColumns) }), `${m.going} Waiting for Start. Ctrl-C stops waiting, never a run.`].join("\n"));
    event(o.io, { event: "run_waits_on_person", action: "start_run", link, before_start: BEFORE_START });
  }
  return attempt ? waitForPress(attempt, startAddressHash(base)) : waitForOpen();

  async function waitForPress(attempt: string, checkedAddress: string): Promise<Result> {
    const ref = startRef(attempt);
    let checkedNow = !!o.attempt;
    let pending: Answer<unknown> | undefined;
    let lastDeclined = false, sawDecline = false, lastLost = false, paying = false as boolean;
    const poll = async (signal?: AbortSignal) => {
      // A failed or incomplete lookup must not turn an earlier refusal into a final answer.
      lastDeclined = false;
      try {
        // A generated wait just confirmed its workspace in orderAsk. Check again after every pause.
        if (!checkedNow) await modelWorkspace(o.session, o.again.workspace ?? null, o.workspaceId, signal, o.sameSignIn);
        checkedNow = false;
        const reply = await authed<unknown>(o.session, {
          method: "GET", path: "/starts/" + ref, signal, retry: false, pass: [404],
        }, o.sameSignIn);
        const value = readRegisteredStart(reply);
        pending = value.state === "pending" ? reply : undefined;
        const open = value.state === "pending" && value.paying === true;
        if (open && !paying && !o.paymentShown) event(o.io, { event: "start_pressed", waiting_for: "payment" });
        if (open && !paying && !o.io.json) o.io.err("Start was pressed. Waiting for its card payment. The run starts by itself once it is paid.");
        paying = open;
        lastLost = false;
        return value;
      } catch (error) {
        // The wait deadline aborts the final read. Only a completed refusal or
        // failed read (including Retry-After) supersedes the last pending reply. A read that never reached RightNow, or
        // met a fault of its site, says nothing about the Start: the last pending reply stands, and the answer says so.
        if (!signal?.aborted) {
          if (error instanceof CliError && (error.code === "network" || error.code === "server")) lastLost = true;
          else pending = undefined;
        }
        throw error;
      }
    };
    const end = await pollStart<StartRead, StartRead>({
      capS: left() / 1000, firstPauseMs: 0, spacePending: !!o.resumeRead, signal: o.io.signal, read: poll,
    }, value => {
      // An agent hears of an open payment only when its command ends, and its person may be waiting to be told. So the
      // first read that finds one ends the wait, and the next one goes on until the run starts.
      if (value.state === "pending" && value.paying && o.io.json && o.resumePaid && !o.paymentShown) return value;
      if (value.state === "pending") return null;
      if (value.state !== "ended") return value;
      // Only this press was refused. The same open reference can later point to
      // another press of the same ask. Stay within the original read-only wait.
      lastDeclined = true;
      if (!sawDecline && !o.io.json) o.io.err("Start was declined. Still checking the same request. Ctrl-C stops waiting.");
      sawDecline = true;
      return null;
    }).catch(e => {
      if (e instanceof CliError) throw Object.assign(e, { startRead: true });
      throw e;
    });
    const still = pending && readRegisteredStart(pending);
    const told = "state" in end && end.state === "pending";
    if (("timed_out" in end || told) && o.resumeRead && !o.io.signal?.aborted && still?.state === "pending") {
      const resume = paying && o.resumePaid ? o.resumePaid : o.resumeRead;
      // The lookup has the address digest, not the original URL. Do not rebuild a
      // page from a model name or assume the person has not already pressed Start.
      return { command: "optimize", exit: "network", data: { asked: false, start_state: "pending", start_until: still.until, ...(paying && { waiting_for: "payment" }), ...(lastLost ? { last_check: "not_reached" } : {}), waited_s: waited(), next_step: paying ? PAYING_START_STEP : PENDING_START_STEP },
        text: [
          lastLost ? "The last check did not reach RightNow. The check before it said that Start was still pending." : "Start was still pending at the last check.",
          ...(sawDecline || paying ? [] : ["If you have not pressed Start, use only the original Start page."]),
          ...(paying ? ["Its card payment is still open. Once it is paid, the run starts by itself."] : ["If you pressed Start and are paying by card now, finish it on that page. The run then starts by itself."]),
          "If you already pressed Start, get the run ID from the run page. Do not press again.",
          `To check again, use only this private status command for the same Start. It answers until ${untilUtc(still.until)}.`,
          shellLine(resume, o.io),
        ].join("\n"), next: [resume] };
    }
    if ("timed_out" in end && lastDeclined && !o.io.signal?.aborted) {
      return { command: "optimize", exit: "ended", data: { asked: false, started: false, start_state: "ended", waited_s: waited() },
        text: "At the last check, the Start request was declined. If a later Start succeeded, confirm its run ID in the original workspace. Do not submit again." };
    }
    if ("stopped" in end || "timed_out" in end) return unconfirmed("stopped" in end, false, true);
    if (end.state !== "started") {
      return { command: "optimize", exit: "refused",
        data: { asked: false, started: null, start_unconfirmed: true, review_required: true, waited_s: waited() },
        text: "No run ID was confirmed. Check the original workspace and run ID with the person who pressed Start. Do not submit again." };
    }
    // Commit the exact ID before a status read can time out or be interrupted. A status lookup
    // cannot authorize a payment, a download or another submission.
    const { id } = end;
    const selectedRevision = o.again.revision;
    const scope: RunScope = { workspace: o.again.workspace, "workspace-id": o.workspaceId,
      ...(selectedRevision && selectedRunModel(id, o.model, selectedRevision)) };
    const recorded: Extract<Io["order"], object> = { id, scope };
    o.io.order = recorded;
    const status = await read(signal => orderFollowups(id, scope)(() => orderReadback(o.session, recorded, o.ask, o.io, signal)));
    const now = status === LATE ? null : status;
    const access = now && runAccess.get(now);
    const matched = runReview(o, now, gpuWords, access?.orderChoices);
    const page = runViewHash(access?.suppliedView, id, checkedAddress);
    const wrongPage = !!now && (!page || !sameConsoleRun({}, now, checkedAddress));
    if (wrongPage) matched.unconfirmed.push("run");
    const stopped = o.io.signal?.aborted === true;
    const reviewRequired = !now || wrongPage || stopped || matched.different.length > 0 ||
      matched.unconfirmed.length > 0 || access?.invalidSelection || access?.measurementReview || access?.costConflict || access?.offerSuppressed;
    if (page) scope["run-page-sha256"] = page;
    if (now && !reviewRequired) scope["run-settings"] = runSettings(now);
    const next = nextStep(["run"], { name: "id", value: id }, { ...scope, "status-only": reviewRequired ? true : undefined });
    return { command: "optimize", exit: stopped ? "stopped" : !now ? "network" : reviewRequired ? "refused" : "ok",
      data: { id, asked: false, started: true, start_state: "started", waited_s: waited(), start_review: matched,
        ...requestedCommit(selectedRevision), ...(selectedRevision && now?.hf_revision && { hf_revision: now.hf_revision }),
        ...(stopped && { stopped: true }), ...(now && { run_state: now.state }), ...(reviewRequired && { review_required: true }) },
      text: ["Start confirmed for run " + id + ".", runNotice(matched),
        ...(reviewRequired ? ["Review the original run. Do not submit again."] : []), shellLine(next, o.io)].filter(Boolean).join("\n"),
      next: [next] };
  }

  async function waitForOpen(): Promise<Result> {
    const end: StartWaitEnd = o.io.signal?.aborted ? { stopped: true } : initial === LATE ? { timed_out: true } : await startWait({
      capS: left() / 1000, firstPauseMs,
      ...(o.io.signal ? { signal: o.io.signal } : {}),
      read: async (signal) => {
        const reply = await check(signal);
        checkWorkspace(reply);
        if (!o.refusal && !reply.start_url) throw new CliError("workspace_unverified",
          "The Start address could not be verified.", "auth", "Confirm the original workspace and run ID. Do not submit again.");
        return reply;
      },
    });
    // A later open order may be someone else's, even after an identical check. Never read or act on it here.
    if ("id" in end) return unconfirmed(o.io.signal?.aborted === true, true);
    // The page may have started a run even when the last check returned no ID. No second Start or optimize.
    return unconfirmed("stopped" in end);
  }
}

/** What marks a run's progress: its state, its kit's state, who it waits on and since when it is held, its trace, its result's end, grade, rows and yes on identical outputs, its newest kit, its next step, and whether no kit is sold for it. */
export function progressKey(d: RunData): string {
  return JSON.stringify([d.state, d.kit_state, d.waiting_on, d.held_at, d.trace?.accepted ?? null, d.trace?.rows ?? null, d.result?.end ?? null, d.result?.grade ?? null, d.result?.rows.map((r) => r.state) ?? null, d.result?.identical_on_tested ?? null, d.kit?.kit_id ?? null, d.kit?.state ?? null, d.step?.code ?? null, d.step?.until_utc ?? null, d.kit_not_taken ?? null, d.buyer_stopped ?? null, d.run_cancelled ?? null, ...(d.question ? [d.question.id] : [])]);
}

/**
 * A run nothing moves on RightNow's side any more, so waiting on it is no use: it has ended without a kit (its state, or
 * its order's step, says so), or its kit is ready to pull (or verified) and no newer kit waits on a payment.
 */
export function settled(d: RunData): boolean {
  if (awaitingSettlement(d)) return false;
  if (noKitEnd(d)) return true;
  if (kitOnHold(d)) return false;
  return d.step?.code === "sale_not_open" || deliveryLocked(d) || readyKit(d);
}

/** Steps that end an order without a kit to come: nothing on RightNow's side moves it any more. */
const ENDED_STEPS: readonly string[] = ["ended", "quote_ended", "cannot_run", "no_kit"];

/** The run waits on its owner, for a step this CLI does not know. */
const ownerUnread = (d: RunData): boolean => d.step?.code === "unknown" && d.step.who === "owner" && !settled(d) && !kitOnHold(d);

/** An order that ended with no kit to come, read from its step, whatever its state still reads. */
export const endedStep = (d: { step?: Step | null }): boolean => (d.step ?? null) !== null && ENDED_STEPS.includes(d.step!.code);

/**
 * A question is open that this wait was not told of. `shown` is the one the wait before it handed back: with it the next
 * wait goes on, and without it every wait would return at once until the person has answered.
 */
export const asksNow = (d: RunData, shown?: string): boolean => d.question !== undefined && d.question.id !== shown;

/**
 * Where `run --wait --until done` hands the run back to the agent: it settled (its order ended included), or something
 * new since the wait began is to be told: its kit's payment started clearing (exit 6 says so), or it waits on the
 * person (a payment or a press on its page). A wait that began on the person's step keeps waiting for them, and one
 * that began while a payment clears keeps waiting until the kit is ready, so the same wait run again after the agent
 * was told never returns at once.
 */
export function waitEnds(d: RunData, first: RunData, shown?: string): boolean {
  if (settled(d) || asksNow(d, shown)) return true;
  if (!kitOnHold(d) && (d.kit_state === "payment_pending" || d.step?.code === "kit_clearing")
      && first.kit_state !== "payment_pending" && first.step?.code !== "kit_clearing") return true;
  return (unpaid(d) || ownerUnread(d)) && progressKey(d) !== progressKey(first);
}

/** How long `run --wait --until done` waits by default, and at most: a run of hours, with its queue, in one call. */
export const UNTIL_DONE_DEFAULT_S = 21_600;
export const UNTIL_DONE_MAX_S = 86_400;

/**
 * How long a later `login --json` in a shell, with no --wait, waits on a page already open for the browser Allow before
 * it answers pending. The call that opens the page answers at once.
 */
export const JSON_BROWSER_WAIT_S = 90;

/** How long a wait sleeps between two reads of the run. */
export const RUN_POLL_MS = 5_000;

// The wait clock lives in core/clock.ts, so logs/logs.ts reads it without loading this file first.
export { realClock, type WaitClock };

/** What within() gives back when the time ran out, or `outer` stopped it, before the work ended. */
const LATE: unique symbol = Symbol("late");
/** What a wait's events read gives back when it failed while the run read already holds a move or an end. */
const HELD: unique symbol = Symbol("held");

/**
 * `work`, or LATE when `ms` of real time pass (or `outer` stops it) first. The work's reads take the signal it is handed,
 * and are cancelled when it is late, so none keeps running in a long-lived MCP server. A POST in it is never cut off
 * halfway: it runs to its end in the background, so what the server did (a sign-in approved, a token rotated) is kept.
 */
async function within<T>(work: (signal: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T | typeof LATE> {
  const reads = new AbortController();
  const timer = new AbortController();
  const end = () => timer.abort();
  if (outer?.aborted) timer.abort();
  outer?.addEventListener("abort", end, { once: true });
  const p = work(reads.signal);
  p.catch(() => {});
  try {
    const r = await Promise.race<T | typeof LATE>([p, sleep(Math.min(ms, 2_147_483_647), timer.signal).then((): typeof LATE => LATE)]);
    if (r === LATE) {
      reads.abort();
      if (outer?.aborted) {
        // An interrupt can beat the parser of a reply already in memory. Let that turn finish
        // before suggesting a resume. Never wait on I/O or treat late success as an approval.
        const parsed = p.then(() => {}, (e: unknown) => { if (isRunMismatch(e)) throw e; });
        await Promise.race([parsed, new Promise<void>((done) => setImmediate(done))]);
      }
    }
    return r;
  } finally {
    timer.abort();
    outer?.removeEventListener("abort", end);
  }
}

/** When one call over MCP must have ended (now plus io.waitCapS), every read and sign-in step in it included. Null in a terminal. */
const callEnd = (io: Io): number | null => (io.waitCapS === undefined ? null : Date.now() + io.waitCapS * 1000);

/** A call over MCP that RightNow did not answer before the call's time was up: nothing moved, and the same call goes on. */
function late(again: Next): CliError {
  return new CliError("network", "RightNow did not answer before this call's time was up.", "network", `Nothing changed. Run it again: ${nextLine(again)}`, { next: [again] });
}

/**
 * `work` by the call's end, or late(again) thrown when the end comes first. With no end (a terminal), `work` as it is.
 * `now` is the clock `end` was set on (the wall clock, or a terminal --timeout's forward-only one).
 */
async function byEnd<T>(end: number | null, work: (signal?: AbortSignal) => Promise<T>, again: Next, outer?: AbortSignal, now: () => number = Date.now): Promise<T> {
  if (end === null) return work();
  const r = await within(work, Math.max(0, end - now()), outer);
  if (r === LATE) throw late(again);
  return r;
}

export interface Waited {
  data: RunData;
  changed: boolean;
  previous_state: RunData["state"];
  waited_s: number;
  settled: boolean;
  /** The events read said nothing moves any more (a null pace), and the run read after it was the last word. */
  still?: boolean;
  /** RightNow's engine asks something that this wait was not told of before. */
  asks?: true;
}

/**
 * What the run's events read says about pace (GET /optimizations/{id}/events, optimization-run-events.v1): the order's
 * state as a word, how long to wait before the next read (null: nothing moves any more; undefined: a server that does
 * not say), the cursor past the events read, whether more wait to be read, and the page's events, each read member by
 * member as `rightnow logs` reads them (logs/logs.ts pageFrom: one reader, not two).
 */
type Pace = ReturnType<typeof pageFrom>;
type Attempt = Pick<Pace, "attempt" | "restarted">;

async function readPace(session: Session, id: string, after: string | null, o: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Pace> {
  const q = new URLSearchParams();
  if (after !== null) q.set("after", after);
  q.set("limit", "200");
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}/events?${q}`, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(o.signal ? { signal: o.signal } : {}) });
  return pageFrom(r.body ?? {});
}

/** A first-attempt end can predate a restart. An optional read gets at most
 * one second of the current MCP wait. Never use it to authorize an action. */
async function runningAgain(session: Session, id: string, ms: number, outer?: AbortSignal): Promise<boolean> {
  const answer = await within(signal => authed<Record<string, unknown>>(session, {
    method: "GET", path: "/optimizations/" + id + "/detail", timeoutMs: ms, retry: false, signal,
  }).catch(optionalRunFailure), ms, outer);
  if (!answer || answer === LATE || answer.body?.id !== id) return false;
  const raw = obj(answer.body.live);
  const live = readRunLive(raw, id);
  // The detail's stage and last event can lag the lease. Only use the
  // matching live identity, start time and explicit running restart.
  return raw.id === id && live?.phase === "running" && live.started_again && live.started_at !== null &&
    raw.ended_at === null && raw.result === null && !live.stop.requested_at;
}

/** The pace RightNow asks for, kept between 1 s and 5 minutes whatever it says. */
const PACE_MIN_MS = 1_000;
const PACE_MAX_MS = 300_000;
/** A paced wait still reads the run itself this often: a kit's lock shows on the run read only. */
export const RUN_SAFETY_MS = 300_000;

/**
 * Where a wait that follows the run's events read stands in it. A watch keeps it from one wait to the next, so each
 * event is read once and the order's state is not taken for a change at every wait.
 */
export interface RunFeed {
  cursor: string | null;
  /** Keep the latest known attempt with the cursor across watch rounds. */
  newestAttempt?: number;
  /** The latest accepted attempt across concurrent waits for this exact run. */
  sharedAttempt?: { latest: number };
  order_state: string | null;
  /** The events read is not there (404), refused or does not say its pace, or said nothing moves any more: the run is read every RUN_POLL_MS. */
  off: boolean;
  /** When the events read is due next by the wait's clock (RightNow's pace after the last one), so the next wait keeps it. */
  due_at?: number;
  /** A failed read still pending across watch rounds. Times are on the wait's forward-only clock. */
  retry?: { error: CliError; run: boolean; at: number; final: boolean };
}

/** A timer can wake early. The deadline, or cancellation, releases the next request. */
async function sleepTo(clock: WaitClock, at: number, signal?: AbortSignal): Promise<void> {
  const tick = monoOf(clock);
  do {
    await clock.sleep(Math.max(0, Math.ceil(at - tick())), signal);
  } while (!signal?.aborted && tick() < at);
}

/**
 * Wait until a run moves (progressKey), it has settled, `capS` passes, or `signal` stops it. With `until: "settled"` a
 * move does not end the wait: only the run's end, or a new step of the person's, does (`run --wait --until done`).
 *
 * A wait for one move reads the run every RUN_POLL_MS. A wait for the end follows the run's events read instead, a
 * small read whose poll_after_s says how long to wait before the next one (RightNow sets it by who moves the order
 * next, and null when nothing moves any more): the run itself is read only when the order's state changes, when
 * nothing moves any more, or every RUN_SAFETY_MS. A server with no events read (404), one that refuses it, or one that
 * does not say its pace, is read the first way.
 *
 * A wait RightNow asks for (a 429 or 503 past what call() waits by itself) is slept, as is a read that did not reach
 * RightNow, within the same cap. Every read is bounded by the time left, so the cap is wall-clock time. When the last
 * read failed and the cap passed, that failure is thrown, with its own exit code, unless a run read already showed the
 * move or the end the wait is for (a watch reads the events after it, and that read failed): the wait ends with it.
 */
export async function waitForRun(o: {
  session: Session;
  id: string;
  first: RunData;
  capS: number;
  signal?: AbortSignal;
  clock?: WaitClock;
  until?: "move" | "settled";
  /** The question that an earlier wait has shown already (--question-shown). */
  shown?: string;
  /** A watch's place in the events read, kept from one wait to the next. With it, a wait for one move follows the events read too. */
  feed?: RunFeed;
  /** Pause a redirected watch before polling for more output. */
  watchDrain?: () => Promise<boolean>;
  /** The events each read of the events read brings, oldest first, as `rightnow logs` reads them. */
  onEvents?: (events: RunEvent[], page: Attempt) => void;
  /** Each read of the run itself, as it comes back. */
  onRead?: (d: RunData) => void;
  /** How long the wait sleeps before its first read (default RUN_POLL_MS): a watch reads the events at once. */
  firstSleepMs?: number;
  /** How often a wait that follows the events read still reads the run itself (default RUN_SAFETY_MS). */
  runEveryMs?: number;
  /** The longest pace kept between two reads of the events read (default PACE_MAX_MS). */
  paceMaxMs?: number;
  /**
   * Each read that did not reach RightNow (a network exit), as it is waited out: how long to pause before the next read
   * (a watch backs off as logs --follow does). It may end the wait by throwing (a watch that gives up). Without it, the
   * wait pauses by its own pace.
   */
  onLost?: (e: CliError) => number | undefined;
  /** A non-interactive watch limits a lost connection from its last answer, even across rounds. */
  reconnectEnd?: () => number;
  /** Return the changed reading to a waiting caller before any owner prompt. A watch keeps following. */
  stopOnConflict?: boolean;
  /** A scoped MCP wait may have just lost the previous process's attempt history. */
  checkFirstEnd?: boolean;
  /** Each read that RightNow answered (a watch says it is back after a loss). */
  onBack?: () => void;
}): Promise<Waited> {
  const clock = o.clock ?? realClock;
  // The wait's own time: a wall clock set back or on while it waits never stretches it or makes it negative.
  const tick = monoOf(clock);
  const started = tick();
  const deadline = started + o.capS * 1000;
  const key = progressKey(o.first);
  let last = o.first;
  let settings = observedSettings(o.id) ?? runSettings(o.first);
  let retry = o.feed?.retry;
  let still = false;
  const done = (): Waited => ({ data: last, changed: progressKey(last) !== key, previous_state: o.first.state, waited_s: Math.max(0, Math.round((tick() - started) / 1000)), settled: settled(last), ...(still ? { still } : {}), ...(asksNow(last, o.shown) ? { asks: true as const } : {}) });
  // The same end the loop below checks, before its first sleep: a wait whose run is already there ends without one.
  if (o.until === "settled" ? waitEnds(last, o.first, o.shown) : settled(last) || asksNow(last, o.shown)) return done();
  const feed = o.feed;
  let paced = feed ? !feed.off : o.until === "settled";
  let cursor: string | null = feed?.cursor ?? null;
  let newestAttempt = feed?.newestAttempt ?? 0;
  let firstEnd = false;
  const superseded = (attempt: number) => attempt < Math.max(newestAttempt, feed?.sharedAttempt?.latest ?? 0);
  let orderState: string | null = feed?.order_state ?? null;
  let runReadAt = started;
  const runEveryMs = o.runEveryMs ?? RUN_SAFETY_MS;
  let delay = o.firstSleepMs ?? RUN_POLL_MS;
  // When the events were last read: the next read of them is due `delay` (RightNow's pace) after it, however often the
  // run itself is read.
  let eventsAt = started;
  // The events read said nothing moves this order any more.
  let stop = false;
  // The run's last read moved or ended on a wake for the run read alone: it is said only after the events read, so the
  // stages since the last one come before it.
  let pending = false;
  // Keep the failed endpoint and its full delay together. An events success cannot reset a run outage.
  const lost = (e: CliError, run = false): void => {
    const asked = e.data?.retry_after_s;
    const floor = typeof asked === "number" ? asked * 1000 : 0;
    // Keep the server's pause even if onLost ends a watch while we hold its final run read.
    retry = { error: e, run, at: tick() + floor, final: run && stop };
    if (feed) feed.retry = retry;
    const pause = o.onLost?.(e) ?? (typeof asked === "number" ? 0 : delay || RUN_POLL_MS);
    retry.at = Math.max(retry.at, tick() + pause);
  };
  const answered = (): void => {
    retry = undefined;
    if (feed) delete feed.retry;
    o.onBack?.();
  };
  const timeoutFor = (left: number): number => Math.max(1_000, Math.min(30_000, left));
  /**
   * One read of the events read: "lost" when it did not reach RightNow (the loop waits it out), LATE when the time ran
   * out, else whether the run itself is to be read now.
   */
  const readEvents = async (left: number): Promise<"lost" | typeof LATE | boolean> => {
    let p: Pace | typeof LATE | null;
    try {
      p = await within((signal) => readPace(o.session, o.id, cursor, { timeoutMs: timeoutFor(left), signal }), left, o.signal);
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      // A refusal of just the optional feed turns it off. Read the run itself below,
      // without retrying the denied endpoint. An explicit stop still wins.
      const answeredNo = unreadable4xx(e);
      if (e.retry === false || (!answeredNo && blocksRetry(e))) throw e;
      if (e.exit === "network" && !answeredNo) {
        lost(e);
        return "lost";
      }
      // A server with no events read, or one that refuses this read (a cursor it no longer takes, with a code or with
      // none): the run itself, every RUN_POLL_MS, from here on. A refusal that holds for the run too ends the wait on
      // the run read.
      if (e.exit !== "not_found" && e.exit !== "refused" && !answeredNo) throw e;
      p = null;
    }
    if (p === LATE) return LATE;
    eventsAt = tick();
    // An earlier attempt cannot change the cursor or end this feed. Keep
    // checking the run itself even if the events endpoint stays behind.
    if (p && p.attempt !== null && superseded(p.attempt)) {
      answered();
      delay = Math.max(RUN_POLL_MS, delay);
      if (feed) feed.due_at = eventsAt + delay;
      return tick() - runReadAt >= runEveryMs;
    }
    if (p === null || p.poll_after_s === undefined) {
      paced = false;
      if (feed) feed.off = true;
      rememberPosition(null);
      delay = RUN_POLL_MS;
      return true;
    }
    answered();
    // A page that left rows behind (more) is followed at once only when it brought events and moved the cursor: a page
    // that says more but brings nothing, or names the same place again, keeps the pace (at least PACE_MIN_MS), so a
    // pager that moves nowhere is never read in a tight loop.
    const onward = p.more && p.events.length > 0 && p.next !== null && p.next !== cursor;
    firstEnd = o.checkFirstEnd === true && cursor === null && newestAttempt === 0 && p.id === o.id &&
      p.attempt === 1 && !p.restarted && !p.more && !p.more_expected && p.poll_after_s === null;
    if (p.next !== null) cursor = p.next;
    rememberPosition(cursor);
    stop = p.poll_after_s === null;
    const readNow = stop || p.order_state !== orderState || tick() - runReadAt >= runEveryMs;
    orderState = p.order_state;
    delay = onward ? 0 : p.poll_after_s === null ? RUN_POLL_MS : Math.min(o.paceMaxMs ?? PACE_MAX_MS, Math.max(PACE_MIN_MS, p.poll_after_s * 1000));
    newestAttempt = p.attempt ?? newestAttempt;
    if (feed) {
      feed.newestAttempt = newestAttempt;
      if (feed.sharedAttempt) feed.sharedAttempt.latest = Math.max(newestAttempt, feed.sharedAttempt.latest);
      feed.cursor = cursor;
      feed.order_state = orderState;
      feed.due_at = eventsAt + delay;
    }
    if (p.events.length || p.restarted) o.onEvents?.(p.events, p);
    return readNow;
  };
  /**
   * The events read, while the run read may already hold a move or an end (pending): a failure that ends the wait (a
   * watch's onLost that gives up, or an error RightNow answered) ends it with that move or end, never without it. HELD
   * says so: the stages since the last events read are not said, the move or the end is.
   */
  const readEventsHeld = async (left: number): Promise<"lost" | typeof LATE | typeof HELD | boolean> => {
    try {
      return await readEvents(left);
    } catch (e) {
      if (pending && e instanceof CliError && !isRunMismatch(e)) return HELD;
      throw e;
    }
  };
  for (;;) {
    if (o.watchDrain && !await o.watchDrain()) return done();
    const by = retry ? Math.min(deadline, o.reconnectEnd?.() ?? Infinity) : deadline;
    const now = tick();
    if (now >= by || o.signal?.aborted) break;
    const runAt = paced && o.runEveryMs !== undefined ? runReadAt + runEveryMs : Infinity;
    const eventsDue = paced ? eventsAt + delay : now + delay;
    // During a retry, neither endpoint is due before the full pause. Retry the failed read first.
    const runOnly = paced && (retry ? retry.run : Math.max(now, runAt) < Math.max(now, eventsDue));
    await sleepTo(clock, Math.min(by, retry?.at ?? Math.min(eventsDue, runAt)), o.signal);
    // The first sleep is the caller's (firstSleepMs). Without the events read to pace it, every later read of the run
    // is RUN_POLL_MS apart, never at once.
    if (!paced) delay = RUN_POLL_MS;
    let left = by - tick();
    if (left <= 0 || o.signal?.aborted) break;
    stop = retry?.final ?? false;
    if (paced && !runOnly) {
      const r = await readEventsHeld(left);
      if (r === HELD) return done();
      if (r === "lost") continue;
      if (r === LATE) break;
      if (!r && !pending) continue;
      if (o.watchDrain && !await o.watchDrain()) return done();
      left = deadline - tick();
      if (left <= 0 || o.signal?.aborted) break;
    }
    let d: RunData | typeof LATE;
    try {
      d = await within((signal) => readForAction(o.session, o.id, { timeoutMs: timeoutFor(left), signal, settings }), left, o.signal);
    } catch (e) {
      // A wait RightNow asked for, or a read that did not get through, is waited out. Anything else ends the wait, a 4xx
      // with no code the CLI can read included (the same read gets it again, so waiting it out would only blind the
      // wait), with the move or the end the run read before it showed when it holds one (pending).
      if (!(e instanceof CliError)) throw e;
      try {
        if (e.exit !== "network" || blocksRetry(e) || unreadable4xx(e)) throw e;
        lost(e, true);
      } catch (x) {
        if (pending && x instanceof CliError && !isRunMismatch(x)) return done();
        throw x;
      }
      continue;
    }
    if (d === LATE) break;
    answered();
    settings = observedSettings(o.id) ?? runSettings(d, settings);
    last = d;
    runReadAt = tick();
    pending = false;
    o.onRead?.(d);
    if ((o.stopOnConflict && offerSuppressed(d)) || disputedOffer(d)) return done();
    const ends = (o.until !== "settled" && progressKey(d) !== key) || (o.until === "settled" ? waitEnds(d, o.first, o.shown) : settled(d) || asksNow(d, o.shown));
    if (ends && runOnly && !stop && o.runEveryMs !== undefined) {
      // Seen on the run read alone: the events read comes first, so the stages since the last one are said before the
      // move or the end, and none is missed at the end. Lost on the way, both are read again after the pause.
      left = deadline - tick();
      if (left <= 0 || o.signal?.aborted) return done();
      pending = true;
      const r = await readEventsHeld(left);
      if (r === "lost") continue;
    }
    if (ends) return done();
    // RightNow says nothing moves this order any more: the run read is as final as it gets.
    // A parallel wait can learn of a restart during the final run read.
    if (stop && !superseded(newestAttempt)) {
      if (awaitingSettlement(d)) {
        // A finished feed cannot close the order. Follow status at the usual
        // interval within this same deadline, without polling the feed again.
        if (feed) feed.off = true;
        paced = false;
        delay = RUN_POLL_MS;
        continue;
      }
      // After a server restart the first page alone cannot disprove a later
      // attempt. Only the same run's explicit live restart can contradict it.
      const ms = Math.min(1_000, deadline - tick());
      if (firstEnd && feed && ms > 0 && !o.signal?.aborted && o.first.state === "measuring" &&
          d.state === "measuring" && (!d.step || d.step.code === "measuring") && !d.result?.end && !kitOnHold(d)) {
        // A cancelled check must not commit the disputed page.
        feed.cursor = cursor = null;
        feed.order_state = null;
        rememberPosition(null);
        const restarted = await runningAgain(o.session, o.id, ms, o.signal);
        if (superseded(newestAttempt)) continue;
        if (restarted) {
          // Reuse the summary-only wait. Never infer an attempt number.
          feed.off = true;
          paced = false;
          delay = RUN_POLL_MS;
          continue;
        }
      }
      still = true;
      return done();
    }
  }
  // The time passed while the events read stayed lost after the run read showed a move or an end: the wait ends with
  // it, never with the failure (the next wait reads on from the same place in the events).
  if (retry && !pending && !o.signal?.aborted) throw retry.error;
  return done();
}

/**
 * The first read of a wait, read again within the wait's own time as every later read of the wait
 * is: one that did not reach RightNow, or one RightNow asked this machine to wait on past what a call waits by itself
 * (a 429 or 503 with Retry-After), is read again after the wait RightNow asked for, else after RUN_POLL_MS, never at
 * once. Every read is bounded by the time left, so a RightNow that does not answer ends the wait at its time, not later.
 * When the time passes, the last failure is thrown with its own code, or, for a read that never came back, a network
 * error that names the same wait (`again`). spent_ms is the time it took when its first try failed (0 when it did not),
 * which the wait after it does not get again. Anything else (a sign-in to make, a run not found) ends it at once.
 * `onLost` hears each failure that is read again, with the pause before the next read (RightNow's Retry-After, else
 * RUN_POLL_MS), so a person's terminal is never blank while it waits. `until` and spent_ms are on the clock the rest of
 * the wait counts on, its forward-only one (monoOf), so a wall clock set back or on never stretches the first read.
 */
export async function firstRead(o: { session: Session; id: string; until: number; again: Next; signal?: AbortSignal; opening?: boolean; clock?: WaitClock; onLost?: (e: CliError, pauseMs: number) => void }): Promise<{ first: RunData; spent_ms: number }> {
  const clock = o.clock ?? realClock;
  const tick = monoOf(clock);
  const started = tick();
  let failed = null as CliError | null;
  for (;;) {
    const left = o.until - tick();
    if (left <= 0 || o.signal?.aborted) break;
    let d: RunData | typeof LATE;
    try {
      d = await within((signal) => readForAction(o.session, o.id, { timeoutMs: Math.max(1_000, Math.min(30_000, left)), signal, opening: o.opening }), left, o.signal);
    } catch (e) {
      if (!(e instanceof CliError) || e.exit !== "network" || blocksRetry(e) || unreadable4xx(e)) throw e;
      failed = e;
      const retry = e.data?.retry_after_s;
      const pause = typeof retry === "number" ? retry * 1000 : RUN_POLL_MS;
      o.onLost?.(e, pause);
      // A pause that reaches the wait's end is slept to that end, and the wait ends with this answer: no read goes out
      // at the edge of its time.
      await sleepTo(clock, Math.min(o.until, tick() + pause), o.signal);
      continue;
    }
    if (d === LATE) break;
    return { first: d, spent_ms: failed === null ? 0 : tick() - started };
  }
  if (failed !== null) throw failed;
  throw new CliError("network", "RightNow did not answer before the wait's time was up.", "network", `Nothing changed. Run it again: ${nextLine(o.again)}`, { next: [o.again] });
}

/**
 * Why a wait's first read is read again, as a person reads it before ", for at most <time>": RightNow not reached,
 * RightNow asking this machine to wait (its Retry-After), or any other answer the read could not use yet.
 */
function lostWords(e: CliError, pauseMs: number): string {
  if (e.code === "network") return "RightNow is not reached. Reading the run again until it answers";
  if (typeof e.data?.retry_after_s === "number") return `RightNow asks this machine to wait ${span(Math.round(pauseMs / 1000))}. Reading the run again after that`;
  return "The run could not be read just now. Reading it again until it can be";
}

/**
 * Resume the next MCP wait from the last event in the same API, known workspace and run.
 * An unnamed workspace starts each call from the first page. A refused cursor is discarded.
 * A terminal that shows the run's stages reads them all and keeps none.
 */
const WAIT_CURSORS = new Map<string, {
  cursor: string | null; attempt: number; shared: { latest: number }; readers: number; revision: number;
}>();

/** Within an attempt the first completed read wins, even if the cursor text
 * is unchanged. A confirmed newer attempt supersedes an older one in either order. */
function waitCursor(key: string | null) {
  const entry = key ? WAIT_CURSORS.get(key) ?? { cursor: null, attempt: 0, shared: { latest: 0 }, readers: 0, revision: 0 } : null;
  const revision = entry?.revision;
  if (entry && key) {
    entry.readers++;
    WAIT_CURSORS.set(key, entry);
  }
  const feed: RunFeed = {
    cursor: entry?.cursor ?? null, newestAttempt: entry?.attempt ?? 0, sharedAttempt: entry?.shared,
    order_state: null, off: false,
  };
  return {
    feed,
    finish() {
      if (!entry || !key) return;
      // An ignored page sets the next poll time but never supplies an order state.
      const attempt = feed.newestAttempt ?? 0;
      if ((feed.off || feed.order_state !== null) && attempt === entry.shared.latest &&
          (entry.revision === revision || attempt > entry.attempt)) {
        entry.cursor = feed.off ? null : feed.cursor;
        entry.attempt = attempt;
        entry.revision++;
      }
      // An empty first page of a restart can have no cursor. Keep its attempt
      // so a delayed terminal page cannot settle the next wait.
      if (--entry.readers === 0 && entry.cursor === null && entry.attempt <= 1) WAIT_CURSORS.delete(key);
    },
  };
}

/**
 * How a `run --wait --until done` ended, as a closed word, each with its exit code from the CLI's closed list: the kit
 * is ready (0), the kit is verified (0), no gain was measured (3, as kit pull's no_kit), the run failed (1), the time ran
 * out while a kit waits on its payment (6, as payment_not_cleared), the time ran out on anything else (7, as a call
 * over MCP whose time is up), RightNow says nothing moves on the run any more while this CLI cannot read where it
 * stands, a state or a step newer than it (still: 9, as a run that ended, since no wait moves it: its run page says
 * where it stands, and a current rightnow reads it), or the person stopped the wait with Ctrl-C (130, never the run:
 * stoppedWait). A read that failed at the end is thrown with its own code, as any wait's is.
 */
export const OUTCOMES = ["kit_ready", "verified", "no_gain", "failed", "ended", "payment", "timeout", "still", "stopped", "review", "question"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_EXIT: Readonly<Record<Outcome, ExitName>> = { kit_ready: "ok", verified: "ok", no_gain: "refused", failed: "failed", ended: "ended", payment: "payment", timeout: "network", still: "ended", stopped: "stopped", review: "payment", question: "network" };

/** How a wait that ran to its end stands (never stopped: that is the stop's own word). */
export function outcomeOf(w: Waited): Exclude<Outcome, "stopped"> {
  const d = w.data;
  if (w.asks) return "question";
  if (d.state === "no_gain") return "no_gain";
  // A run that ended before a result (its quote ended, withdrawn, declined, stopped, cancelled): its own end, never failed.
  if (endedKind(d) !== null) return "ended";
  if (awaitingSettlement(d)) return "timeout";
  // A final result no kit is sold for needs no further action.
  if (d.kit_not_taken === true) return "ended";
  if (d.state === "failed") return "failed";
  // An order that ended with no kit to come, whatever its state still reads: no_kit is the no-gain end, the rest end it.
  // It is settled too, so it comes before the kit's end.
  if (endedStep(d)) return d.step?.code === "no_kit" ? "no_gain" : "ended";
  if (kitOnHold(d)) return w.still === true ? "still" : "timeout";
  // The measurement stands. A closed sale has neither a buyer step nor a pending payment.
  if (d.step?.code === "sale_not_open" || deliveryLocked(d)) return "ended";
  if (w.settled) return d.state === "verified" ? "verified" : "kit_ready";
  // A locked kit alone does not mean a payment is due or clearing.
  if (unpaid(d) || d.kit_state === "payment_pending" ||
      (atResult(d) && (d.step?.code === "kit_clearing" || d.kit?.state === "payment_pending"))) return "payment";
  // RightNow said nothing moves this order any more, and the run read does not say how it ended: no wait moves it.
  if (w.still === true) return "still";
  // The run waits on its owner for a step newer than this CLI. The wait gives it back at once, and its page says it.
  if (ownerUnread(d) && w.changed) return "review";
  return "timeout";
}

/** How a wait that is over ended, as a person reads it after "Done after 5 s:" or "Ended after 5 s:". */
const OUTCOME_TEXT: Readonly<Record<"kit_ready" | "verified" | "no_gain" | "failed", string>> = {
  kit_ready: "the kit is ready.",
  verified: "the kit is verified.",
  no_gain: "no gain confirmed.",
  failed: "failed.",
};

/** Said wherever a wait ends at its time limit with nothing wrong: an agent must not read the end of a wait as a fault. */
export const WAIT_ENDED = "This is not a failure: the wait reached its time limit.";

/**
 * Said when a wait for the end stops on a run RightNow says nothing moves any more, and the run read does not say how it
 * ended: waiting again would only return at once, so the run page is the way on.
 */
export const STILL_TEXT = "RightNow says nothing moves on this run any more. Its run page says where it stands.";

// Only a completed event feed can say that nothing else will change.
const UNREAD_TEXT = "This CLI cannot read the run state or next step. Check the run page.";
export const STILL_UNREAD_TEXT = `RightNow reports no further changes. ${UNREAD_TEXT} ${upgradeAdvice()}`;

const OWNER_UNREAD_TEXT = "The run page shows the next step.";

/** The kit state is deliberately separate. It can be unknown on a run with no kit. */
const unreadRun = (d: RunData): boolean => d.state === "unknown" || d.step?.code === "unknown";

/**
 * The same wait again: until done when `until` (the wait for the end, and the one wait every result names while a step
 * is the person's), else for one move. Over MCP a call that asked for a longer wait (`timeout`) keeps asking for it.
 */
function waitAgain(id: string, until: boolean, timeout?: number, shown?: string): Next {
  return nextStep(["run"], { name: "id", value: id }, { wait: true, until: until ? "done" : undefined, timeout, "question-shown": shown });
}

/**
 * A wait's result. shown.here: whether this machine serves kits (Io.servesKits), so a ready kit names its pull here, or
 * the deploy for the Linux machine with the GPUs.
 */
function waitedResult(w: Waited, until = false, shown: { viewed?: boolean; watched?: boolean; report?: string; timeout?: number; here?: boolean; fixed?: boolean; question?: string } = {}): Result {
  w = { ...w, data: finalReading(w.data) };
  const id = w.data.id;
  const here = shown.here !== false;
  if (reviewResultOnly(w.data)) return runResultOf(w.data, runText(w.data, here, shown.fixed === true), here);
  const outcome = until ? outcomeOf(w) : null;
  // A run RightNow says nothing moves any more, read in a state this CLI does not know: settled for an agent that waits
  // while data.settled is false, and said as still, so no wait is named again.
  const still = outcome === "still";
  const data = { ...reportedRun(w.data), changed: w.changed, previous_state: w.previous_state, waited_s: w.waited_s, settled: w.settled || still, ...(still ? { still: true } : {}), ...(outcome ? { outcome } : {}), ...(ownerUnread(w.data) ? { review_required: true } : {}) };
  const pull = pullNext(w.data, here);
  const person = unpaid(w.data);
  const asks = w.asks ? w.data.question : undefined;
  // The next wait is told which question was shown, so it goes on until that one is answered.
  const again = waitAgain(id, until || person, shown.timeout, w.data.question?.id);
  // A settled run needs no more polling. After an unpaid expiry, only offer a workspace read.
  const over = w.settled || still || outcome === "review" || endedStep(w.data) || w.data.state === "no_gain" || w.data.state === "failed" || endedKind(w.data) !== null;
  const next = over ? [...pull, ...expiredNext(w.data, shown.fixed === true)] : [...pull, again];
  // In a terminal: the run's block (its page only when the wait did not say it already), one marked line for how the
  // wait ended, then the one Next line. A wait for the end that stops on the person's step says so under their mark,
  // and their step comes in its own block after it (emit adds it), so no second command to wait with is printed beside
  // it. A watch already said the end on its last line, and says the run's page once more at the end, before the pull
  // (the reference CLI's last line names the run's page too): a watch of hours scrolls its first line away.
  const m = marks();
  const after = span(w.waited_s);
  // The run's own time, when its page says it. The wait's own says nothing about a run that was over before it began.
  const began = Date.parse(w.data.live?.started_at ?? ""), over_at = Date.parse(w.data.live?.ended_at ?? "");
  const itRan = over_at > began ? ` It ran ${span(Math.round((over_at - began) / 1000))}.` : "";
  const ended = !w.changed && w.waited_s < 2 ? "This run is over" : `Ended after ${after}`;
  // An order that ended has no wait to run again, as next says.
  const waitAgainLine = person || over ? [] : [`Next: ${nextLine(again)}`];
  // A run that ended before a result (withdrawn, stopped, its quote ended) and no gain are ends with an outcome: both end
  // neutral, never under the failed mark, and the end says which.
  const kind = endedKind(w.data);
  const ending = outcome === "kit_ready" || outcome === "verified" ? `${m.done} Done after ${after}: ${OUTCOME_TEXT[outcome]}`
    : kind !== null ? `${m.going} ${ended}: ${ENDED_WORDS[kind]}.${itRan}`
    : outcome === "ended" && w.data.kit_not_taken === true ? `${m.going} ${ended}: no kit is sold for this result.${itRan}`
    : outcome === "no_gain" ? `${m.going} ${ended}: ${OUTCOME_TEXT[outcome]}${itRan}`
    : outcome === "failed" ? `${m.failed} ${ended}: ${OUTCOME_TEXT[outcome]}${itRan}`
    : still ? `${m.going} Stopped waiting after ${after}. ${unreadRun(w.data) ? STILL_UNREAD_TEXT : STILL_TEXT}`
    : outcome === "review" ? `${m.wait} This run is waiting for its owner, so this command stopped. ${OWNER_UNREAD_TEXT}` : null;
  // A wait for the end on a kit whose payment clears ends when the payment starts clearing, or at its time limit: the
  // line says what it waits for, true either way, never that the time limit was reached.
  const notDone = ownerUnread(w.data) ? `${m.wait} Not done after ${after}. This run is waiting for its owner. ${OWNER_UNREAD_TEXT}` : !kitOnHold(w.data) && w.data.step?.code === "kit_clearing" ? `${m.going} Not done after ${after}: ${STEP_WORDS.kit_clearing}.` : `${m.going} Not done after ${after}. ${WAIT_ENDED}`;
  const lines = asks
    ? [`${m.wait} Stopped waiting after ${after}: RightNow's engine asks you something. The run goes on.`]
    : outcome
    ? over
      ? shown.watched || ending === null ? [] : [ending]
      : person
        ? [`${m.wait} Stopped waiting after ${after}: the next step is yours.`]
        : [notDone, ...waitAgainLine]
    : w.changed
      ? [`${runMark(w.data, m)} Moved after ${after} (it was ${w.previous_state.replace(/_/g, " ")}).`, ...waitAgainLine]
      : w.settled
        ? [`${runMark(w.data, m)} Nothing left to wait for on RightNow's side.`]
        : [`${m.going} Did not move in ${after}. ${WAIT_ENDED}`, ...waitAgainLine];
  const pageAgain = shown.watched && over ? [`View the run at ${w.data.run_url}`] : [];
  const pullAfter = pullLine(w.data, here);
  // An unpaid kit moves only once the person pays on the run's page: the agent shows them that page, then waits again.
  return {
    command: "run",
    data,
    text: [runBlock(w.data, !shown.viewed, here, shown.fixed === true, shown.report ? { shown: shown.report } : undefined), ...lines, ...pageAgain, ...(pullAfter ? [pullAfter] : [])].join("\n"),
    // The person's block names the same wait as next, with the --timeout this wait was given.
    ...(asks ? { human: askPerson(w.data, asks, again) } : person ? { human: payFor(w.data, again) } : {}),
    ...(next.length ? { next } : {}),
    ...(outcome ? { exit: OUTCOME_EXIT[outcome] } : {}),
  };
}

// Stopping a local read does not tell us whether the run started or is still active.
function afterLocalStop(d: RunData | null): string {
  if (!d) return "No status received. No stop request was sent.";
  return settled(d) || endedStep(d) ? "Check the run page for the final status." : "No stop request was sent.";
}

/**
 * A wait the person stopped with Ctrl-C offers the exact same wait again. It never says the wait
 * reached its time limit. data.stopped says it was stopped, a wait for the end says so as its outcome (stopped), and it
 * exits 130 (EXIT.stopped).
 */
function stoppedWait(w: Waited, until: boolean, timeout?: number): Result {
  // A normal owner handoff can wait until done. An interruption must preserve even the shorter one-change wait.
  const again = waitAgain(w.data.id, until, timeout);
  return {
    command: "run",
    data: { ...reportedRun(w.data), changed: w.changed, previous_state: w.previous_state, waited_s: w.waited_s, settled: w.settled, ...(until ? { outcome: "stopped" } : {}), stopped: true },
    text: `${marks().going} Stopped waiting after ${span(w.waited_s)}. ${afterLocalStop(w.data)}\nNext: ${nextLine(again)}`,
    next: [again],
    exit: "stopped",
  };
}

/**
 * A wait the person stopped before its first read came back. The run status is unknown.
 * A wait for the end (`until`) says stopped as its outcome too.
 */
function stoppedEarly(id: string, again: Next, until = false): Result {
  return { command: "run", data: { id, ...(until ? { outcome: "stopped" } : {}), stopped: true }, text: `${marks().going} Stopped. ${afterLocalStop(null)}\nNext: ${nextLine(again)}`, next: [again], exit: "stopped" };
}

/**
 * A watch the person stopped with Ctrl-C, or an MCP cancel (main.ts exits 130 after it). The block
 * says how to come back, as the reference CLI's detached run does. The run's page, the line that follows it again, and
 * its log from the last complete event page.
 */
function stoppedWatch(id: string, d: RunData | null, m: MarkSet, io: Io): Result {
  const watch = runWatch(id);
  const after = readPosition();
  const logs = logsStep(id, true, null, after);
  const notice = `${m.going} Stopped following. ${afterLocalStop(d)}`;
  const links = [
    ["View", d?.run_url ?? (scopedRead() ? null : runPage(id))],
    ["Follow", nextLine(watch)],
    ["Logs", nextLine(logs)],
  ] as const;
  const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
  const compact = rows(links);
  // Keep the page and each command intact on a line of their own when the labels no longer fit.
  const choices = width && compact.some(line => Bun.stringWidth(line) > width)
    ? links.flatMap(([label, value]) => value ? [label + ":", value] : []) : compact;
  return {
    command: "run",
    data: d ? { ...reportedRun(d), following: false } : { id, following: false },
    text: [width ? fitHint(notice, width) : notice, ...choices].join("\n"),
    // A new watch replays the stages. Only logs can continue after a confirmed event page.
    next: after ? [watch, logs] : [watch],
    exit: "stopped",
  };
}

/** Whether a failure already names the watch to follow the run again (watchEnds put it there): its argv carries --watch. */
const namesWatch = (e: CliError): boolean => (e.next ?? []).some((n) => n.argv.includes("--watch"));

/**
 * A failure that ends a watch, as logs --follow ends: the same error, code and exit, with the same watch as its last
 * next step (the run lives on RightNow, so following it again loses nothing), and that line for a person under the hint.
 */
function watchEnds(e: unknown, id: string): unknown {
  if (!(e instanceof CliError) || isRunMismatch(e) || blocksRetry(e) || namesWatch(e)) return e;
  // A sign-in the CLI cannot make by itself (a fixed RIGHTNOW_TOKEN, refused with no human block): the watch ends with
  // the error as it is, and no next step. Following the run again would answer the same sign-in error at once.
  if ((e.code === "signed_out" || e.code === "token_expired") && e.human === undefined) return e;
  const again = runWatch(id);
  const out = new CliError(e.code, e.message, e.exit, e.hint, { next: [...(e.next ?? []), again], data: e.data, human: e.human });
  return Object.assign(out, { person: `${personHint(e, "run")}\nNext: ${nextLine(again)}` });
}

/** The done mark as the terminal draws it: a check mark, or + on the old Windows console, which cannot draw one (as marks() does). */
export const tick = (env: Env = process.env, platform: string = process.platform): string =>
  platform === "win32" && !env.WT_SESSION ? "+" : "\u2713";

/** The line that follows a run again: `rightnow run RUN --watch`. Watch is not an MCP flag, so the step has no tool form. */
export const runWatch = (id: string): Next => ({ ...nextStep(["run"], { name: "id", value: id }, { watch: true }), tool: null });

// Steps a watch line need not repeat: its state says them, or the run's own block and Next line do at the end.
const WATCH_QUIET: readonly string[] = ["measuring", "ended", "quote_ended", "no_kit", "done", "pull_kit", "sale_not_open"];

/** The person's step. After a result, a missing step cannot confirm an offer. */
const beforeFunding = (d: RunData) => d.state === "waiting" && ["pay_run", "start_run", "add_funds"].includes(d.step?.code ?? "")
  ? { before_start: BEFORE_START } : {};
const personStep = (d: RunData, m: MarkSet, width = 80): string => {
  const code = d.step && d.step.code !== "unknown" ? d.step.code : null;
  const notice = beforeFunding(d).before_start;
  return (notice ? fitHint(notice, width) + "\n" : "") + `${m.wait} Your step: ${code !== null ? STEP_WORDS[code] : "check the run page"}`;
};

/**
 * One line of a wait or a watch: the run's mark as its state reads (done, the person's step, failed, still going), the
 * state, the kit, and the next step when it says something more. A step only a person takes is never folded into it:
 * with `person`, a run that waits on one gets it on a second line under the person's mark, so it is painted as theirs
 * (a wait says it so). The offer's readout precedes that step. A watch says both separately with the run's page.
 */
function watchLine(d: RunData, m: MarkSet, person = false, report?: string, width = 80): string {
  const st = d.step && d.step.code !== "unknown" && !WATCH_QUIET.includes(d.step.code) && !unpaid(d) ? d.step : null;
  const step = visibleStep(d, st);
  const kit = d.step?.code === "buy_kit" && unpaid(d) && runAccess.get(d)?.detailed ? "offered" : kitWords(d);
  const status = kit === "ready" && runAccess.get(d)?.measurementReview
    ? `kit ${d.state === "verified" ? "verified" : "ready"}, result unconfirmed`
    : `${stateWords(d)}, kit ${kit}`;
  const line = `${runMark(d, m)} ${status}${step ? `, ${step.replace(/^\s*next step: /, "")}` : ownerUnread(d) ? ", waiting for its owner. The run page shows the next step" : ""}`;
  return person && unpaid(d) ? [line, ...(report ? [report] : []), personStep(d, m, width)].join("\n") : line;
}

/** One human view of a checked kit offer, whether reconnecting with --watch or a bounded wait. */
function offerReport(d: RunData, io: Io, session: Session): string | undefined {
  if (io.json || d.step?.code !== "buy_kit" || !unpaid(d)) return;
  return runBlock(d, false, io.servesKits !== false, session.fixed, { offer: true }) || undefined;
}

/** Whether a wait's and a watch's own lines go to stderr as they happen: only when stderr is a terminal and --json is off. */
const live = (io: Io): boolean => !io.json && io.tty?.err === true;

/**
 * Writes a wait's and a watch's own lines to stderr, painted by their marks, only when stderr is a terminal: nothing in
 * a pipe, under --json or over MCP. The result on stdout (emit, core/output.ts) still says what matters there. The live
 * line (core/live.ts), when one is drawn, is erased first and drawn again under the new line, so a line that stays
 * never lands on it.
 */
const sayTo = (io: Io, m: MarkSet, status?: LiveLine) => (line: string): void => {
  if (!live(io)) return;
  status?.clear();
  io.err(paintLines(line, colourOn(true), m));
  status?.draw();
};

/**
 * Whether the result on stdout may leave out what a wait or a watch already said live (the run's page, a watch's end):
 * only when stdout is the same terminal. When stdout goes to a file or a pipe, the person keeps the run page link there.
 */
const saidHere = (io: Io): boolean => live(io) && io.tty?.out === true;

/**
 * The run's stages as its page names them, in the order a run goes through them: each of the server's closed stages
 * (logs/logs.ts holds the list) reads as its phrase (run-live.ts stagePhrase: queued is "Waiting for a GPU", kernel work
 * and serving setup are both "Optimizing"), and stages that share a phrase are one line. A stage outside the list names
 * nothing.
 */
const PHASES: readonly string[] = [...new Set(RUN_STAGES.map((st) => stagePhrase(st)!))];
const phaseOf = (stage: string): string | null => stagePhrase(stage);

/** The statuses a stage line may name: the run's own closed words. */
const STAGE_STATUSES: readonly string[] = RUN_STATUSES;
// The run's own closed steps, as the server keeps them: an event whose step is outside them still counts for its time.
const STAGE_STEPS: ReadonlySet<string> = new Set(RUN_STEPS);

/** A stage line's first column: as wide as the longest phrase ("Repeating the result"), so a watch's lines line up. */
const STAGE_W = Math.max(...PHASES.map((x) => x.length));

interface StageSeen {
  first: number | null;
  last: number | null;
  status: string | null;
  eta_s: number | null;
  /** When the event the line names happened. */
  step_at: number | null;
  failed: boolean;
  gpu: string | null;
}

/** A host event's GPUs ("1x B200"), only from a GPU name of the run host's shape and a whole count. */
function hostGpu(e: RunEvent): string | null {
  if (e.gpu === null || !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,31}$/.test(e.gpu)) return null;
  return e.count !== null && Number.isInteger(e.count) && e.count >= 1 && e.count <= MAX_GPUS ? `${e.count}x ${gpuWords(e.gpu)}` : null;
}

/** A server time in milliseconds, or null when it did not read. */
const timeOf = (at: string | null): number | null => {
  if (at === null) return null;
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : null;
};

export interface StageLine {
  line: string;
  /** When it happened by the server's clock (ms), for a line that stays in a pipe or a log. Null when no time read. */
  at: number | null;
}

/**
 * A run's stages as a watch draws them, as a tree under the run's own line, by the phrases its page says (PHASES): from
 * the events read, by the server's own rule (the console's run page reads the same), a stage is finished once a later
 * stage has events, or once the run has ended. A finished stage is one line that stays, under the done mark (the failed
 * mark when one of its events failed, or when the run failed in it), with how long it took by the server's clock, its
 * first event to its last. The stage under way is the live line in a terminal, or a line each time it says something new
 * anywhere else. A line names the stage's phrase, its status, the time left and its GPUs: never a step's own word, which
 * stays in --json and in rightnow logs --json.
 */
export function stageList(m: MarkSet, onRestart?: (attempt: number | null) => void) {
  const track = trackAttempts();
  const keys = new Set<string>();
  const seen = new Map<string, StageSeen>();
  const said = new Set<string>();
  let goingSaid = "";
  const current = (): string | null => PHASES.reduce<string | null>((at, ph) => (seen.has(ph) ? ph : at), null);
  const took = (s: StageSeen): string | null => (s.first !== null && s.last !== null && s.last - s.first >= 1_000 ? span(Math.round((s.last - s.first) / 1_000)) : null);
  // The time left as the stage's own estimate says it. With `now` (the live line) it counts down from when the event
  // that said it happened, and says nothing once the estimate has run out; a line that stays (going) keeps the estimate
  // as sent. A clock behind the server's counts no time gone, as the time the stage has run does.
  const left = (s: StageSeen, now?: number): string | null => {
    if (s.eta_s === null) return null;
    if (now === undefined) return `~${Math.round(s.eta_s / 60)} min left`;
    const rest = s.eta_s - Math.max(0, now - (s.step_at ?? s.first ?? now)) / 1_000;
    return rest >= 60 ? `~${Math.ceil(rest / 60)} min left` : rest > 0 ? "under a minute left" : null;
  };
  const detail = (s: StageSeen, now?: number): string[] =>
    [s.status !== null && s.status !== "started" ? s.status : null, left(s, now), s.gpu].filter((x): x is string => x !== null);
  const line = (mark: string, phase: string, parts: readonly (string | null)[]): string =>
    `  ${mark} ${phase.padEnd(STAGE_W)}  ${parts.filter((x): x is string => x !== null).join("  ")}`.trimEnd();
  return {
    /** Takes a read's events, each once. True when one of them was new. */
    add(events: readonly RunEvent[], page?: Attempt): boolean {
      // A new attempt can return to an earlier stage. The restart flag can stay set across pages.
      const progress = page && track(page);
      if (progress === "previous") return false;
      if (progress === "restart") {
        keys.clear();
        seen.clear();
        said.clear();
        goingSaid = "";
        onRestart?.(page!.attempt);
      }
      let fresh = false;
      for (const e of events) {
        const phase = phaseOf(e.stage);
        if (phase === null) continue;
        const key = JSON.stringify([e.source, e.seq, e.at_utc, e.stage, e.step, e.status]);
        if (keys.has(key)) continue;
        keys.add(key);
        fresh = true;
        const s = seen.get(phase) ?? { first: null, last: null, status: null, eta_s: null, step_at: null, failed: false, gpu: null };
        const t = timeOf(e.at_utc);
        if (t !== null) {
          s.first = s.first === null ? t : Math.min(s.first, t);
          s.last = s.last === null ? t : Math.max(s.last, t);
        }
        if (e.status === "failed") s.failed = true;
        // An event of a step outside the closed lists changes nothing the line says: only its time counts.
        if (STAGE_STEPS.has(e.step)) {
          s.status = STAGE_STATUSES.includes(e.status) ? e.status : null;
          s.eta_s = e.eta_s !== null && e.eta_s >= 0 ? e.eta_s : null;
          s.step_at = t;
        }
        s.gpu = hostGpu(e) ?? s.gpu;
        seen.set(phase, s);
      }
      return fresh;
    },
    /** The lines of the stages finished since the last call, in order. `all`: the run ended, so every stage is. */
    finished(all: boolean, lastMark = m.done): StageLine[] {
      const cur = current();
      const out: StageLine[] = [];
      for (const phase of PHASES) {
        const s = seen.get(phase);
        if (s === undefined || said.has(phase)) continue;
        if (phase === cur && !all) break;
        said.add(phase);
        const mark = s.failed ? m.failed : phase === cur ? lastMark : m.done;
        out.push({ line: line(mark, phase, [phase === PHASES[0] && mark === m.done ? s.gpu : null, took(s)]), at: s.last });
      }
      return out;
    },
    /** The stage under way as a line under the going mark, only when what it says changed since the last one. */
    going(): StageLine | null {
      const cur = current();
      if (cur === null || said.has(cur)) return null;
      const s = seen.get(cur)!;
      const text = line(m.going, cur, detail(s));
      if (text === goingSaid) return null;
      goingSaid = text;
      return { line: text, at: s.step_at ?? s.last };
    },
    /** The stage under way as the live line says it: the spinner's frame, its phrase, and how long it has run so far. */
    live(frame: string, now: number): string | null {
      const cur = current();
      if (cur === null || said.has(cur)) return null;
      const s = seen.get(cur)!;
      return line(frame, cur, [...detail(s, now), s.first !== null ? span(Math.max(0, Math.round((now - s.first) / 1_000))) : null]);
    },
  };
}

/**
 * What the live line says while a wait or a watch waits (core/live.ts): the person's step under their mark, the stage
 * under way, or where the run stands, each with the time since it last moved. Never a link.
 */
function waitingText(frame: string, d: RunData, sinceMs: number, m: MarkSet, stage: string | null, retryInMs?: number): string {
  // The last stage cannot tell us what is happening during a lost read.
  if (retryInMs !== undefined) return retryInMs > 0
    ? `${frame} Retry in ${span(Math.ceil(retryInMs / 1_000))}`
    : `${frame} Waiting to reconnect`;
  const time = span(Math.max(0, Math.round(sinceMs / 1_000)));
  if (deferFinalLine(d) || pendingKitDetail(d)) return `${frame} Checking final status  ${time}`;
  if (unpaid(d)) return `${m.wait} Waiting on your step  ${time}`;
  // Repeated reads may succeed without a single new event. Describe what
  // this terminal has seen, never guess that a worker is running or stuck.
  if (sinceMs >= 60_000) {
    const last = stage?.trimStart() ?? `${frame} ${stateWords(d)}, kit ${kitWords(d)}`;
    return `No change for ${time}  ${last}`;
  }
  return stage ?? `${frame} ${stateWords(d)}, kit ${kitWords(d)}  ${time}`;
}

/** How often a watch reads the run itself while it follows the events read: a kit that opens shows within this. */
export const WATCH_RUN_MS = 15_000;

/** The longest a watch waits between two reads of the events read: a person sees a new step within a minute. */
const WATCH_PACE_MAX_MS = 60_000;

/** The time on a line that stays in a pipe or a log: the clock time in UTC, and saying so. */
const stamp = (at: number): string => `${new Date(at).toISOString().slice(11, 19)} UTC`;

/**
 * `rightnow run RUN --watch` follows a run through its result and kit availability. The run's
 * page comes first, then one line each time the run moves (its mark, the state, the kit, the next step), the page for
 * each distinct owner action and the run's stages as they finish, as a tree under it (stageList). The run lives on
 * RightNow: Ctrl-C stops following, never the run, and the same line follows it again from any machine. It ends as
 * `run --wait --until done` does, by outcome: 0 kit ready or verified, 3 no gain, 1 failed, 9 ended before a result
 * (its quote ended, withdrawn, declined, stopped or cancelled), and with the run's page.
 *
 * In a terminal its lines go to stderr, with one live line under them that moves while it waits (core/live.ts).
 * Anywhere else they are what the watch prints, so they go to stdout in order, before its result, each with its time in
 * UTC: a watch in a pipe or a log still shows each move, each stage and the person's step, and when.
 */
export async function watchRun(o: { session: Session; id: string; first: RunData; io: Io; clock?: WaitClock; env?: Env; platform?: string; term?: LiveTerminal; ticker?: Ticker }): Promise<Result> {
  const { io, id } = o;
  const reviewOffer = (d: RunData) => runResultOf(d, runText(d, io.servesKits !== false, o.session.fixed));
  if (disputedOffer(o.first)) return reviewOffer(o.first);
  const env = o.env ?? process.env;
  const platform = o.platform ?? process.platform;
  const m = marks(env, platform);
  const clock = o.clock ?? realClock;
  const status = liveLine(io, { env, platform, term: o.term, ticker: o.ticker });
  const tick = monoOf(clock);
  const toPerson = sayTo(io, m, status);
  const say = (line: string, at: number | null = null): void => {
    if (live(io)) return toPerson(line);
    if (io.json) return;
    const on = colourOn(io.tty?.out === true);
    const when = stamp(at ?? clock.now());
    io.out(line.split("\n").map((l) => `${when}  ${paintLines(l, on, m)}`).join("\n"));
  };
  // Said on stdout itself, or on the terminal stdout is: the result leaves out the run's page and the end it said.
  const shown = !live(io) || saidHere(io);
  let last = o.first;
  // The run's page as its read named it (run_url, checked by orderPage): the page of the run's own workspace.
  say(`View the run at ${last.run_url}`);
  if (!deferFinalLine(last) && !pendingKitDetail(last)) say(watchLine(last, m));
  let announced: { step: string; link: string } | undefined;
  let report: string | undefined;
  const sayOwnerStep = (): void => {
    if (!unpaid(last) || !last.step) {
      announced = undefined;
      return;
    }
    const step = last.step.code, link = ownerPage(last);
    const current = offerReport(last, io, o.session);
    if (current && current !== report) {
      say(current);
      report = current;
    }
    if (announced?.step === step && announced.link === link) return;
    announced = { step, link };
    say(`${personStep(last, m, terminalWidth(io.tty?.errColumns))}: ${link}`);
    event(io, { event: "run_waits_on_person", action: "pay", link, ...beforeFunding(last) });
  };
  sayOwnerStep();
  const feed: RunFeed = { cursor: null, order_state: null, off: false };
  const startedTick = tick();
  let movedAt = startedTick;
  const stages = stageList(m, (attempt) => {
    movedAt = tick();
    say(restartLine(m.going, attempt));
    event(io, { event: "run_restarted", attempt: attempt ?? 0 });
  });
  const sayMove = (d: RunData, showStatus = true) => {
    const end = endedKind(d);
    if (settled(d) || endedStep(d)) {
      // A cancelled stage did not finish. Preserve explicitly failed stages.
      const mark = end !== null || d.kit_not_taken ? m.going : d.state === "failed" ? m.failed : m.done;
      for (const f of stages.finished(true, mark)) say(f.line, f.at);
    }
    if (showStatus) say(watchLine(d, m));
    const state = end === "stopped" || end === "cancelled" ? end : d.state;
    event(io, { event: "run_move", state, kit_state: reviewResultOnly(d) ? "unknown" : d.kit_state ?? null, step: d.step?.code ?? null, at: nowUtc() });
  };
  status.set((frame) => waitingText(frame, last, tick() - movedAt, m, stages.live(frame, clock.now()),
    feed.retry && feed.retry.at - tick()));
  const onEvents = (events: RunEvent[], page: Attempt): void => {
    if (!stages.add(events, page)) return;
    movedAt = tick();
    for (const f of stages.finished(false)) say(f.line, f.at);
    // The stage under way is the live line in a terminal. Without one, each new step of it is a line of its own.
    const g = stages.going();
    if (g !== null && !status.on) say(g.line, g.at);
  };
  // A watch outlives a lost connection (a laptop that slept, a network that dropped) as logs --follow does, across its
  // rounds of reads: it reads again from where the run stood, 1 s, 2 s, 4 s and so on up to a minute apart. On a
  // person's terminal it keeps trying until RightNow answers or Ctrl-C, and says so in one dim line when it lost
  // RightNow and one when it is back. In a pipe, under --json or in an agent's shell it gives up RECONNECT_GIVE_UP_MS
  // after the last read that answered. A failure that ends it names the same watch (watchEnds).
  const endless = live(io);
  let lastOk = clock.now();
  let lastOkTick = startedTick;
  const reconnectEnd = () => endless ? Infinity : lastOkTick + RECONNECT_GIVE_UP_MS;
  let lostAt: number | null = null;
  let tries = 0;
  const quiet = (line: string): void => say(live(io) ? dimLine(line, colourOn(true)) : line);
  const onLost = (e: CliError): number => {
    if (!passing(e) || tick() >= reconnectEnd()) throw watchEnds(e, id);
    tries++;
    if (lostAt === null) {
      lostAt = clock.now();
      // A line on stdout carries its own time already.
      quiet(lostLine(live(io) ? lostAt : null, endless));
    }
    event(io, { event: "reconnecting", attempt: tries, last_ok_utc: `${new Date(lastOk).toISOString().slice(0, 19)}Z` });
    return Math.min(RECONNECT_MAX_MS, RECONNECT_FIRST_MS * 2 ** (tries - 1));
  };
  const onBack = (): void => {
    lastOk = clock.now();
    lastOkTick = tick();
    if (lostAt === null) return;
    // Time disconnected is not evidence that the last status held.
    movedAt = lastOkTick;
    lostAt = null;
    tries = 0;
    quiet(backLine(live(io) ? lastOk : null));
    event(io, { event: "reconnected" });
  };
  let w: Waited = { data: last, changed: false, previous_state: last.state, waited_s: 0, settled: settled(last) };
  let firstWait = true;
  let pipeOpen = true;
  const drain = io.watchDrain;
  const watchDrain = drain ? async () => (pipeOpen = await drain()) : undefined;
  try {
    while (!w.settled && !endedStep(w.data) && !io.signal?.aborted) {
      // While RightNow is lost, the next round waits out the pause the last failed read asked for, then reads on. After a
      // move it keeps RightNow's pace for the events read, never a fresh first sleep.
      const paceLeft = feed.due_at !== undefined && !feed.off ? { firstSleepMs: Math.max(0, feed.due_at - tick()) } : {};
      const first = firstWait ? { firstSleepMs: 0 } : paceLeft;
      try {
        w = await waitForRun({ session: o.session, id, first: last, capS: 600, signal: io.signal, clock: o.clock, until: "move", ...(last.question && { shown: last.question.id }), feed, onEvents, watchDrain, runEveryMs: WATCH_RUN_MS, paceMaxMs: WATCH_PACE_MAX_MS, onLost, onBack, reconnectEnd, ...first });
      } catch (e) {
        if (isRunMismatch(e)) throw e;
        if (io.signal?.aborted) break;
        if (e instanceof CliError && namesWatch(e)) throw e;
        // The round's time passed while RightNow was lost: the next round reads on from the same place.
        if (passing(e) && tick() < reconnectEnd()) continue;
        throw watchEnds(e, id);
      }
      if (!pipeOpen) return stoppedWatch(id, last, m, io);
      if (disputedOffer(w.data)) return reviewOffer(w.data);
      firstWait = false;
      // RightNow said nothing moves any more, and the run did not end: it is followed by its own reads from here.
      if (w.still && !w.changed) feed.off = true;
      last = w.data;
      if (w.changed) {
        movedAt = tick();
        if (!deferFinalLine(last)) sayMove(last, !pendingKitDetail(last));
      }
      sayOwnerStep();
    }
  } catch (e) {
    if (!io.signal?.aborted || isRunMismatch(e)) throw e;
  } finally {
    status.stop();
  }
  const total = Math.max(0, Math.round((tick() - startedTick) / 1000));
  // Stopped from outside (Ctrl-C, or an MCP cancel): the run goes on, and the same line follows it again.
  if (io.signal?.aborted || (!w.settled && !endedStep(w.data))) return stoppedWatch(id, last, m, io);
  if (drain && !await drain()) return stoppedWatch(id, last, m, io);
  // The run ended: it is read once more in full, as a wait's end is, so its result reads as its page shows it (the live
  // view: how it ended, the best beside stock, the money) and a cancel before the start ends as that, never as failed.
  // A held final result can outlive a lost events read. Its optional detail must respect the same delay.
  const data = feed.retry && tick() < feed.retry.at ? w.data : await withDetail(o.session, w.data, io.signal);
  if (io.signal?.aborted) return stoppedWatch(id, last, m, io);
  if (deferFinalLine(w.data) || pendingKitDetail(w.data)) {
    if (w.changed && deferFinalLine(w.data)) sayMove(data);
    else say(watchLine(data, m));
    if (io.signal?.aborted) return stoppedWatch(id, data, m, io);
  }
  return waitedResult({ ...w, data, previous_state: o.first.state, waited_s: total }, true, { viewed: shown, watched: shown, report: shown ? report : undefined, here: io.servesKits !== false, fixed: o.session.fixed });
}

export interface PullCommandOptions {
  expectKit?: string;
  /** Ask for the current server answer even if a complete kit is present. */
  refresh?: boolean;
  /** Internal to deploy --start on a shared home. No archive or home changes. */
  existingOnly?: boolean;
  id: string;
  dir: string;
  io: Io;
  /** --post: RightNow is told the closed code of a refused kit. Without it nothing is sent. */
  post?: boolean;
  session?: Session;
  /** --shared: other users of this machine may read the kit (kit/pull.ts PullOptions). */
  shared?: boolean;
  /** --gpu: the GPU type whose kit was asked for. A kit RightNow sends for another one is refused before it downloads. */
  gpu?: string;
  /** Tests only: the kit keys (the CLI always uses the pinned ones). */
  keys?: Readonly<Record<string, string>>;
}

export interface PulledHere extends Pulled {
  /** The kit home for updates, when it belongs to this run. For this exact download, use kit_dir. */
  home: string | null;
  /** The kit the home names in use, when it is not the one just pulled (`rightnow update` switches it after verify). */
  home_current: string | null;
}

/**
 * `kit pull`: the kit is downloaded and checked into `--dir`, and `--dir` becomes its kit home when it is not one yet,
 * so every kit command takes `--dir` itself and `rightnow update` takes effect at the engine's next start. A home that
 * already names a kit is never switched here: `rightnow update` does that, after warm and verify.
 */
export async function pullCommand(o: PullCommandOptions): Promise<Result> {
  checkExpectedKit(o.expectKit);
  if (!ID.test(o.id)) throw usage("That is not a run id.");
  // Validate any explicit token as usual. A missing folder cannot supply a
  // local answer, so a signed-out invocation must not create it just to lock.
  const initial = o.session ?? (process.env.RIGHTNOW_TOKEN || !existsSync(pathArg(o.dir)) ? await current() : undefined);
  const key = initial !== undefined && isKitKey(initial);
  const options = {
    id: o.id,
    dir: o.dir,
    keys: o.keys,
    expectKit: o.expectKit,
    signal: o.io.signal,
    ...(o.shared ? { shared: true } : {}),
    ...(o.gpu !== undefined ? { gpu: o.gpu } : {}),
  };
  const request = async () => {
    const session = initial ?? (await current());
    // A key for a server can read the kit but cannot read the run. pullKit also
    // checks the GPU against the signed list before it downloads any archive.
    if (o.gpu !== undefined && !isKitKey(session)) await kitFor(session, o.id, o.gpu, !o.post);
    return pullKit({ ...options, session, progress: downloadEvents(o.io), existingOnly: o.existingOnly, post: o.post });
  };
  // Never use a local copy as proof of access, selection or workspace membership.
  const fresh = o.expectKit !== undefined || o.refresh || o.existingOnly || key || scopedRead() || !!activeProfile();
  const k = fresh ? await request() : await reuseOrPull(options, request);
  if (o.existingOnly) return { command: "kit pull", data: k };
  const folder = dirname(k.kit_dir);
  const name = basename(k.kit_dir);
  let home: string | null = null;
  let homeCurrent: string | null = null;
  try {
    // A home file is made only while the folder has none: a pull of another run into the same folder at the same moment
    // that made one first keeps it, and this pull reads what it names.
    const h = readHome(folder) ?? (k.local_only ? null : createHome(folder, { run_id: k.run_id, current: name, previous: null }));
    if (h !== null && h.run_id === k.run_id) {
      home = folder;
      if (h.current !== name) homeCurrent = h.current;
    }
  } catch {
    // A home file that does not read stays as it is: the kit folder itself is given below.
    home = null;
  }
  const data: PulledHere = { ...k, home, home_current: homeCurrent };
  // A later update may change the selected folder before the printed line or MCP step is used.
  const at = k.kit_dir;
  const next = [nextStep(["kit", "check"], { name: "dir", value: at })];
  const lines = k.local_only
    ? ["The kit of this run is already in this folder and checked. Nothing was downloaded.",
       "  To check current access or get a corrected kit, add --refresh to the same command."]
    : k.already
    ? [`The kit is already here: ${k.kit_dir}`]
    : [`Kit ${k.kit_id} checked and unpacked: ${fmt(k.files)} files in ${k.kit_dir}`, `  It fits ${k.order.gpu_count}x ${k.order.gpu_name} with ${k.order.engine} ${k.order.engine_version}.`];
  // --shared on a kit already here changes nothing of it, so the person is told, with the exact lines.
  const share = o.shared === true && k.already ? shareLines(k.kit_dir) : [];
  if (share.length > 0) lines.push("  Other users cannot read it yet: it keeps the access it was pulled with. To let them, run:", ...share.map((l) => `    ${l}`));
  if (k.moved_aside) lines.push(`  The folder that had changed is kept aside: ${k.moved_aside}`);
  lines.push(`  Use ${at} to keep working with this kit.`);
  if (homeCurrent) {
    lines.push(`  ${folder} still selects ${homeCurrent}. Pulling a new kit leaves that selection unchanged.`);
    lines.push("  Verify this copy separately on the intended hardware with the same model revision. A check of the other copy does not cover it.");
  }
  if (home && !key) {
    if (!o.post) {
      const inspect = nextStep(["update"], { name: "dir", value: home }, { check: true, "no-send": true });
      lines.push(`  To check the run for updates without switching kits, use ${shellLine(inspect, o.io)}`);
    } else lines.push(`  Use ${home} with rightnow update to follow verified updates.`);
  }
  if (key) lines.push("  A key for a server only downloads kits. Keep --no-send on any further pull or deploy.");
  lines.push(...copyText(at, key));
  lines.push(`Next: ${shellLine(next[0]!, o.io)}`);
  return { command: "kit pull", data, text: lines.join("\n"), next };
}

/**
 * What a copy of a pulled kit needs on another machine, as the code holds it: kit check, warm, serve and verify without
 * --post read only the folder and the signing keys built into rightnow (kit/local.ts openKit), so they need no sign-in.
 * The copy must be byte for byte, hidden files and the programs' run permission included, owned by the user who runs
 * rightnow and writable by no other user (kit/owner.ts). Sending numbers (--post) and rightnow update call RightNow.
 */
const copyText = (folder: string, key: boolean) => [
  `  Another of your own Linux machines with the same GPU type and engine version can use this kit too. Install rightnow there, then copy ${folder} whole, with its hidden files and file modes.`,
  "  The copy must belong to the user who runs rightnow there, and no other user may write to it.",
  key ? "  kit check, warm, verify and serve need no sign-in there. Keep verification results local."
    : "  kit check, warm, verify and serve need no sign-in there. Sending a result and rightnow update need one.",
];

const PROFILE_SIGN_IN = "Before signing in, set RIGHTNOW_PROFILE to the same local profile in this shell. Confirm the workspace after sign-in.";

/** Sign out locally. An empty server acknowledgement says nothing about which session matched. */
async function logout(): Promise<Result> {
  const fixed = !!process.env.RIGHTNOW_TOKEN;
  const profile = activeProfile();
  const out = await signOut(process.env);
  const m = marks();
  const lines: string[] = [];
  if (out === null) {
    lines.push(fixed ? `${m.going} No sign-in is saved on this machine` : `${m.going} Not signed in: nothing to do`);
  } else {
    lines.push(fixed
      ? `${m.going} The sign-in saved on this machine was deleted.`
      : `${out === true ? m.done : m.going} Signed out on this machine.`);
    if (out === true) {
      lines.push("  If this sign-in may have been copied, open Settings, Security, Signed-in terminals and end any sessions you do not recognize.",
        ...rows([["Open", END_SESSION_URL]]));
    } else {
      const why = out === "unreadable" ? "The saved sign-in could not be read." : "The sign-out request did not complete.";
      lines.push(`${m.wait} ${why} End the session in Settings, Security, Signed-in terminals.`,
        ...rows([["Open", END_SESSION_URL], ["Then", "pick this terminal's workspace there and end its session"]]));
    }
  }
  if (fixed) {
    const unset = process.platform === "win32"
      ? "Remove it from this shell with Remove-Item Env:RIGHTNOW_TOKEN in PowerShell, or set RIGHTNOW_TOKEN= in cmd, and from wherever it was set (a profile, a .env file, setx)."
      : "Remove it from this shell with unset RIGHTNOW_TOKEN, and from wherever it was set (a profile or a .env file).";
    lines.push(`${m.wait} RIGHTNOW_TOKEN is set, so every rightnow command in this shell still signs in with it. ${unset}`);
  }
  if (profile) lines.push("  " + PROFILE_SIGN_IN);
  return {
    command: "logout",
    data: {
      signed_out: !fixed, ...(fixed ? { token_from_env: true } : {}),
      ...(profile ? { profile_selected: true, sign_in_hint: PROFILE_SIGN_IN } : {}),
      ...(out === null ? { revoked: null } : revokeResult(out === true)),
      ...(out === "unreadable" ? { unreadable: true } : {}),
    },
    text: lines.join("\n"),
    ...(fixed || profile ? {} : { next: [nextStep(["login"], null)] }),
  };
}

// A null run explicitly covers the workspace. Never infer that grant from an incomplete answer.
function kitKeyOf(body: Record<string, unknown>) {
  const key = Object.hasOwn(body, "kit_key") ? obj(body.kit_key) : {};
  const name = s(key.name, 64);
  const run = Object.hasOwn(key, "run") ? key.run : undefined;
  // An explicit uncertainty must survive even if another field looks like a broad grant.
  if (key.run_scope !== "unknown" && (run === null || (typeof run === "string" && run !== RUN_PLACEHOLDER && ID.test(run)))) return { name, run };
  return { name, run_scope: "unknown" as const };
}

export function whoamiResult(body: Record<string, unknown>, source: "kit_key" | "fixed" | "session", io?: Io): Result {
  checkProfileIdentity(body);
  const ws = obj(body.workspace);
  // A kit key can only identify itself and download a kit, even if /me describes a wider sign-in.
  const scopes = scopesOf(body.scope).filter(scope => source !== "kit_key" || scope === "kit");
  const data = {
    // The ID is used as a selector. Never shorten or rewrite one into a different ID.
    workspace: { id: checkedWorkspaceId(ws.id) ?? null, name: s(ws.name, 120), slug: slugOf(body) },
    scope: scopes.length ? scopes.join(" ") : null,
    scopes,
    can_request: scopes.includes(REQUEST_SCOPE),
    expires_utc: s(body.expires_utc, 24),
    role: source !== "kit_key" && (body.role === "owner" || body.role === "admin") ? body.role : null,
    kit_key: source === "kit_key" ? kitKeyOf(body) : null,
  };
  const name = data.workspace.name ?? "?";
  if (data.kit_key) {
    const { name: called, run } = data.kit_key;
    const access = run === undefined ? "unconfirmed" : run === null ? "every paid kit of this workspace" : `the kit of run ${run}`;
    const next = run === undefined ? "Ask the workspace owner which kits this key opens."
      : run === null ? "Choose a paid kit and use its exact run ID with rightnow kit pull."
      : shellLine(nextStep(["kit", "pull"], { name: "id", value: run }, { "no-send": true }), io);
    const text = [
      `${marks().done} RIGHTNOW_TOKEN holds a key for a server of ${name}${called ? `: ${called}` : ""}`,
      ...rows([["kit access", access], ["it ends", data.expires_utc ?? "?"]]),
      `Next: ${next}`,
    ].join("\n");
    return { command: "whoami", data, text };
  }
  // Reading the catalog, checking a model or following a run never requires permission to order.
  const text = [
    `${marks().done} Signed in to ${data.workspace.slug ? `${name} (${data.workspace.slug})` : name}`,
    ...(data.role === "admin" ? rows([["signed in as", "an admin: it reads this workspace's runs and downloads its paid kits"]]) : rows([["can order", data.can_request ? "yes" : "no"]])),
    ...(data.role === "admin" || data.can_request || source === "fixed" ? []
      : ["You can read the catalog, check a model and follow a run.",
        data.workspace.id
          ? `For a direct order only: ${shellLine(nextStep(["login"], null, { request: true, workspace: data.workspace.slug ?? undefined }), io)}`
          : "Confirm the workspace before asking to place a direct order."]),
    workspaceRuns(io, data.workspace.id, data.workspace.slug),
  ].join("\n");
  return { command: "whoami", data, text };
}

/**
 * `rightnow login` on a machine whose RIGHTNOW_TOKEN holds a key for a server (kit-01, 2026-12-19): the key stands in
 * for a sign-in, so the answer is the key's own whoami and `rightnow login && rightnow kit ...` goes on. A key never
 * signs in, orders or changes workspace: --request, --new and another --workspace are refused with nothing sent. Any
 * other fixed token keeps the old answer: a sign-in here would not be used.
 */
async function keyInPlace(p: Parsed, io: Io): Promise<Result> {
  if (!kitKeySet(process.env)) {
    // A key cut short or with a stray line end: the session's own reading says so (set the whole key), nothing sent.
    if ((process.env.RIGHTNOW_TOKEN ?? "").startsWith("rnkit_")) await current();
    throw usage("RIGHTNOW_TOKEN is set, so a sign-in here would not be used.", "Unset it first.");
  }
  if (bool(p, "request") || bool(p, "new")) {
    throw usage("RIGHTNOW_TOKEN holds a key for a server, which never signs in or orders.", "Nothing was sent. Only a workspace owner orders, from a sign-in of their own.");
  }
  const session = await current();
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
  const who = whoamiResult(obj(r.body), "kit_key", io);
  const data = who.data as Record<string, unknown> & { workspace: { slug: string | null } };
  const wanted = str(p, "workspace");
  if (wanted !== undefined && data.workspace.slug === null) {
    throw new CliError("workspace_unverified", "RightNow did not say which workspace this key for a server is in, so nothing was downloaded.", "auth", ERRORS.workspace_unverified.next);
  }
  if (wanted !== undefined && data.workspace.slug !== wanted) {
    throw new CliError("other_workspace", "The key for a server in RIGHTNOW_TOKEN is for another workspace.", "auth", "Nothing was downloaded. Confirm the workspace with a workspace owner.");
  }
  return { ...who, command: "login", data: { ...data, state: "kit_key" }, text: `${who.text}\nNo sign-in is needed on this machine: it downloads with its key for a server.` };
}

export const REMOTE_COMMANDS: Command[] = [
  {
    words: ["login"],
    summary: "Sign in from this machine. The workspace owner presses Authorize on the RightNow page. For a browser sign-in, the owner opens the returned link on this computer if needed. For a device sign-in, the owner enters the code on the page. " + LOGIN_DETAILS + " Reuses a matching sign-in unless you ask for a new one or need additional access. With a key for a server in RIGHTNOW_TOKEN it signs nothing in: it reads GET /me and answers data.state kit_key with whoami's fields; --request and --new are refused.",
    params: [
      { name: "wait", type: "number", numeric: { minimum: 0, maximum: 900 }, description: "Seconds to wait for the owner to press Authorize. The default is 600 in a terminal and 0 with --json, over MCP or without a terminal. While pending, use the latest human.wait_command unchanged. Stop on error or a missing wait." },
      { name: "label", type: "string", description: "Both browser and device sign-ins send this label when started, even if you enter a machine name. The Authorize page shows it for device codes only. Use --device for a code. Use up to 64 ASCII letters, digits, spaces, dots, dashes or underscores." },
      { name: "new", type: "boolean", description: "Start a new sign-in even when this machine is signed in." },
      { name: "request", type: "boolean", description: "Ask the person first. The owner can authorize one direct order. This permission ends after one order and can expire sooner. It never pays. Use ordinary sign-in for the catalog, checks and run status." },
      { name: "device", type: "boolean", description: "Always the code flow, never the browser: for a terminal over SSH or a machine with no browser. The wait a code names carries it, so that wait stays on the same code." },
      { name: "no-browser", type: "boolean", description: "Show the browser sign-in's link instead of opening it: you open it yourself on this computer. With no browser here it means the code flow." },
      { ...WORKSPACE_PARAM, description: "The workspace this sign-in must be in, by its slug (rightnow whoami --json shows it, data.workspace.slug). Once signed in, a sign-in in any other workspace is refused (other_workspace, exit 4)." },
    ],
    booleans: ["new", "request", "device", "no-browser"],
    readOnly: false,
    async run(p, io) {
      only(p, ["wait", "label", "new", "request", "device", "no-browser", "workspace"]);
      const base = apiBase();
      if (process.env.RIGHTNOW_TOKEN !== undefined && process.env.RIGHTNOW_TOKEN !== "") return keyInPlace(p, io);
      const given = str(p, "label");
      if (given !== undefined && !LABEL.test(given)) throw usage("--label takes letters, numbers, spaces, dots, dashes and underscores, at most 64.");
      // No --label: the coding agent this runs inside names the terminal, as a claim (Claude Code, Cursor, VS Code, Codex).
      const label = given ?? hostLabel(process.env) ?? undefined;
      // Over MCP one call never waits past the server's own cap, whatever the arguments say: its reads and sign-in
      // steps included, from here on.
      const end = callEnd(io);
      const renew = bool(p, "new");
      const request = bool(p, "request");
      const method = loginMethod(p);
      const deviceFlag = method === "device";
      const noBrowser = bool(p, "no-browser");
      const scope: SignInScope = request ? REQUEST_SCOPE : PLAIN_SCOPE;
      // --workspace rides along every step of this sign-in: the keeper, the wait it names, and the sign-in to run again.
      const pin = pinOf(p);
      const again = loginAgain(renew, request, method, pin);
      const asked = num(p, "wait", 0, 900);
      // A keychain sign-in an older CLI saved is settled first (O4): kept as this folder's own when RightNow names
      // the same workspace for it, else let go, so it is never read as this machine's sign-in on a guess.
      await settleLegacy(process.env);
      // A sign-in whose tokens the keychain holds, which this session cannot read: no new sign-in starts over it, since
      // its save would leave those live tokens with no record that names them.
      const held = await store.readOr(process.env);
      if ("miss" in held && held.miss === "keychain_unread") throw keychainUnread();
      // The sign-in saved before this call starts anything: a page's record that goes is answered with `already` by it.
      const before = "creds" in held ? held.creds.refresh_token : null;
      // A start (no --wait) on a browser sign-in that already ended by itself (its window ran out, or its exchange
      // failed) begins afresh, as does a page whose keeper is gone with no answer. A turn-down or workspace
      // refusal stays the answer until read. A watcher (--wait) reads every end.
      if (asked === undefined && process.env.RIGHTNOW_LOGIN_KEEPER !== "1") {
        const ended = store.readPending(process.env);
        if (ended !== null && "method" in ended && ended.pid !== process.pid
          && (ended.outcome === "expired" || ended.outcome === "failed" || (ended.outcome === undefined && keeperGone(ended)))) {
          store.clearPending(process.env);
        }
      }
      // Only a live code or page of this scope at this address (a login --new not approved yet) is picked up, never the
      // old session. A code that ran out, or one of another scope, leaves the saved sign-in the answer.
      if (!renew && pendingHere(base, process.env, Date.now(), scope, pin) === null && liveBrowser(base, process.env, scope, pin) === null) {
        // A sign-in saved for this address is checked with RightNow first: a person's terminal is never left blank while
        // that call waits.
        const quiet = "creds" in held && held.creds.api === base ? askingRightNow(io, "Checking this machine's sign-in with RightNow...") : () => {};
        let now: Awaited<ReturnType<typeof signedIn>>;
        try {
          now = await byEnd(end, (signal) => signedIn(base, signal), again, io.signal);
        } finally {
          quiet();
        }
        // Never ask for more access over a different or unknown workspace.
        // Only a separately chosen --new may start over a mismatched sign-in.
        if (now) pinHolds(now.slug, pin);
        if (now && (!request || now.scopes.includes(REQUEST_SCOPE))) {
          const fresh = loginRetry({ method, renew: true }, request, pin);
          return {
            command: "login",
            data: { state: "signed_in", already: true, workspace: now.workspace, expires_utc: now.session.creds.expires_utc },
            text: [`${marks().done} Already signed in to ${now.workspace.name ?? "?"}`, ...rows([["new sign-in", shellLine(fresh, io)], ["Claude Code", agentSkillLine()]]), workspaceRuns(io, now.workspace.id, pin ?? now.slug)].join("\n"),
          };
        }
      }
      // --new asks for a new page: a browser sign-in this machine still waits on is let go (its record cleared, so the
      // new keeper's page is the one answered), never watched. Its keeper is not stopped by pid, which another process
      // may hold by now: its window ends on its own, it writes only its own record, and an Allow on its page from here
      // on saves nothing (its pair is revoked). The clear holds the settle lock that keeper's save holds, so it lands
      // either before that keeper looks at its record or after its save, never between the two.
      if (renew && process.env.RIGHTNOW_LOGIN_KEEPER !== "1") {
        const unlock = await store.lockSettle(process.env, { strict: true });
        try {
          const old = store.readPending(process.env);
          if (old !== null && "method" in old && old.api === base && old.pid !== process.pid) store.clearPending(process.env);
        } finally {
          unlock();
        }
      }
      // A live browser record waits on one: a later call only watches it, and in a terminal says where the page is.
      let browserLive = renew ? null : liveBrowser(base, process.env, scope, pin);
      // A keeper is started to open a page. An end another keeper left on the record (an expiry, a refused exchange or
      // a turn-down, which can land a moment after the call that started this keeper cleared it) is not its answer: it
      // opens its own page, and the call that watches reads the end of that one.
      if (browserLive?.outcome !== undefined && process.env.RIGHTNOW_LOGIN_KEEPER === "1" && browserLive.pid !== process.pid) browserLive = null;
      // Over MCP a call with no wait of its own answers at once when it starts a sign-in, so the person sees the page or the
      // code first. A later call on that same sign-in (its page still open here, or its code still live) waits for the
      // Allow up to the call's cap, so "call it again with the same arguments" waits as the instructions say. A page
      // counts only for a call that watches it: one that asks for the code (--device) starts a new code nobody has seen.
      const later = io.waitCapS !== undefined && asked === undefined
        && ((browserLive !== null && !deviceFlag) || pendingHere(base, process.env, Date.now(), scope, pin) !== null);
      const wait = Math.min(asked ?? (later ? io.waitCapS! : io.json || !process.stdin.isTTY ? 0 : 600), io.waitCapS ?? Infinity);
      // A later call on a page already open, under --json in a shell, waits for the Allow (up to JSON_BROWSER_WAIT_S)
      // unless it names its own wait. Over MCP a call never waits past its own cap.
      const browserWait = Math.min(asked ?? (io.json && io.waitCapS === undefined ? JSON_BROWSER_WAIT_S : wait), io.waitCapS ?? Infinity);
      if (browserLive && !deviceFlag) return watchBrowser(base, process.env, scope, browserWait, again, io, given !== undefined, before, browserLive.link, retryOf(renew, request, pin, noBrowser));
      // The method: --device always the code; no browser here, the code (--no-browser on such a machine too).
      // Else the browser, always first: a code this machine still holds, whatever its why, never holds it back. That
      // code is shown again only when the browser cannot start, and the wait handed on for it carries --device.
      const browserOpen = browserHere(process.env) === "open";
      if (!deviceFlag && browserOpen) {
        // A new browser sign-in under --json answers at once with its page while the keeper waits for the Allow (an
        // agent shows the person the page, then runs the wait it names). A call that names its own wait waits too.
        const startWait = io.json && asked === undefined ? 0 : browserWait;
        try {
          return await runBrowser(base, process.env, scope, label, startWait, again, io, end, renew, request, given !== undefined, noBrowser, before, pin);
        } catch (e) {
          // Only a browser that could not start falls back. An expiry, a denial, a failed exchange or a keeper gone
          // is that answer, thrown as it is.
          if (!(e instanceof BrowserNotStarted)) throw e;
          // A closed order gate (400 invalid_scope with --request) is a refusal, not a fallback.
          if (e.reason instanceof ParRefused && e.reason.status === 400 && request && e.reason.error === "invalid_scope") throw requestClosed();
        }
      }
      // A keeper never runs the device flow: it ends, and the call that started it shows the code (startKeeper).
      if (process.env.RIGHTNOW_LOGIN_KEEPER === "1") throw keeperNotStarted();
      // A fresh login can prefer a browser. A returned wait follows this very code.
      const why = deviceFlag ? "device_flag" : browserOpen ? "fallback" : "no_browser";
      return runDevice(base, process.env, scope, label, wait, loginAgain(renew, request, "device", pin), io, end, why, { renew, method }, request, pin);
    },
  },
  {
    words: ["logout"],
    summary: "Delete the saved sign-in here and ask RightNow to end its session. RIGHTNOW_TOKEN stays set in this shell.",
    params: [],
    readOnly: false,
    async run(p) {
      only(p, []);
      return logout();
    },
  },
  {
    words: ["whoami"],
    summary: "Show the signed-in workspace and scopes. can_request says whether this sign-in can place a direct order. An ordinary sign-in can read the catalog, check a model and follow a run.",
    params: [],
    readOnly: true,
    async run(p, io) {
      only(p, []);
      try {
        const session = await current();
        const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
        return whoamiResult(obj(r.body), isKitKey(session) ? "kit_key" : session.fixed ? "fixed" : "session", io);
      } catch (e) {
        const profile = activeProfile();
        if (!profile || profile.tokenOverride || !(e instanceof CliError) || e.code !== "signed_out") throw e;
        // A bare login after whoami --profile would change the default session.
        throw Object.assign(new CliError("signed_out", "This profile needs a sign-in.", "auth", PROFILE_SIGN_IN,
          { data: { profile_selected: true } }), { person: PROFILE_SIGN_IN });
      }
    },
  },
  {
    words: ["optimize"],
    summary: "Prepare a Hugging Face model for optimization. Use the exact step from check. Browser review and its status wait use an ordinary sign-in. Only the workspace owner presses Start. A direct order needs a sign-in made with rightnow login --request. Ask the person first.",
    params: [
      ...ORDER_PARAMS,
      { name: "workspace-id", type: "string", description: "Verify the original workspace ID before submitting. Keep it from the checked command." },
      { name: "check-sha256", type: "string", description: "Keep this command's digest. The Start wait has its own. Stop if settings change. Grants no permission." },
      { name: "start-sha256", type: "string", description: "Keep the original Start address digest. This does not confirm a run ID." },
      { name: "payment-shown", type: "boolean", description: "Only for the generated status wait, once it has told of an open payment." },
      { name: "start-only", type: "boolean", description: "Use only when returned by check. Prepare a browser review without submitting an order. The owner presses Start." },
      { name: "start-attempt", type: "string", description: "Only for the generated status wait. Keep this attempt private and unchanged. It cannot start a run." },
      { name: "wait", type: "boolean", description: `After showing the Start page, use the generated wait once with its exact arguments. A registered Start can return its run ID. An open run alone cannot identify your Start. Over MCP one call waits at most ${MCP_CALL_WAIT_S} s. Only for data.start_state pending, ask before waiting longer with the same returned status command. Otherwise, without a confirmed ID, ask for the workspace and exact run ID. Ask before listing runs. Ctrl-C stops waiting, never a run, and exits 130.` },
      { name: "timeout", type: "number", numeric: { minimum: 1, maximum: START_WAIT_MAX_S }, description: `Seconds --wait waits at most: default ${START_WAIT_DEFAULT_S}, at most ${START_WAIT_MAX_S}. If no run ID is confirmed, ask before listing runs in the same workspace. Never submit again.` },
    ],
    booleans: ["wait", "start-only", "payment-shown"],
    readOnly: false,
    sendsOut: true,
    async run(p, io) {
      const startWait = bool(p, "wait");
      const startTimeout = num(p, "timeout", 1, START_WAIT_MAX_S);
      if (startTimeout !== undefined && !startWait) throw usage("--timeout goes with --wait.");
      const window = startWindow(io, startWait, startTimeout);
      // Ctrl-C can arrive in the very turn the local sign-in resolves, before
      // the timer race has had a chance to cancel its own reads.
      const prepared = await window.read(signal => orderAsk(p, "optimize", io,
        startWait && signal && io.signal ? AbortSignal.any([signal, io.signal]) : signal));
      function beforeOrderEnded(): Result {
        // No verified workspace is available for a follow-up after a timed-out lookup.
        const checking = p.flags.has("start-sha256"), stopped = io.signal?.aborted === true;
        const end = stopped ? "Stopped waiting." : "Wait ended.";
        return { command: "optimize", exit: stopped ? "stopped" : "network",
          data: { asked: false, waited_s: window.waited(), ...(stopped && { stopped: true }),
            ...(checking && { started: null, start_unconfirmed: true }) },
          text: end + (checking ? " Confirm the original workspace and run ID. Do not submit again." : " No order was submitted.") };
      }
      if (prepared === LATE) return io.signal?.aborted && bool(p, "start-only") ? stoppedBeforeStart() : beforeOrderEnded();
      const { model, body, ask, again, session, workspaceId, machineLine, addressHash, guarded, sameSignIn } = prepared;
      // Whether a run starts on these GPUs is RightNow's to say: the CLI refuses no GPU type, count or preference of its
      // own, and RightNow's own refusal (not_yet, an ask it does not take) comes back as its answer, with nothing stored.
      const here = io.servesKits !== false;
      // A checked browser handoff only registers an invitation. Its wait only reads status.
      // Neither command needs the older order route or its broader sign-in scope.
      if (prepared.startOnly || (startWait && guarded)) {
        // A generated read can outlive the default terminal or tool wait. An
        // explicit timeout remains a stop. Keep even an explicitly absent slug.
        const resume = (paid: true | undefined) => prepared.attempt && startTimeout === undefined
          ? nextStep(["optimize"], { name: "model", value: model }, { ...again, workspace: prepared.kept.workspace,
            "check-sha256": str(p, "check-sha256"), "start-sha256": addressHash,
            "start-attempt": prepared.attempt, "payment-shown": paid, wait: true }) : undefined;
        const paymentShown = bool(p, "payment-shown");
        return startHandoff({ session, io, model, body, ask, again, workspaceId, addressHash, sameSignIn, refusal: null,
          window, attempt: prepared.attempt, startOnly: prepared.startOnly, resumeRead: resume(paymentShown || undefined), resumePaid: resume(true), paymentShown });
      }
      // The order ask is idempotent by key (2.2.0): the same body from the same sign-in, sent again whenever after a lost
      // answer, gets the first answer back, never a second order. The key is our own closed value, never anything of the
      // machine.
      // Credential renewal can use the rest of the wait. Check once more before
      // dispatch, but never discard a reply or change an in-flight order's retry key.
      const beforeOrder = () => {
        if (!startWait || window.left() > 0) return sameSignIn();
        if (io.order !== "submitting" && io.order !== "rate_limited") throw LATE;
        // A 401 can trigger a successful refresh after the first attempt.
        // Keep the saved sign-in, without a late send or a claim we never tried.
        throw new CliError("network", "The wait ended before another attempt.", "network",
          "Check the original workspace and review your request. Do not submit again automatically.", { retry: false });
      };
      // A 429 precedes admission. After a 503 even a later refusal leaves
      // the first attempt unresolved. Each actual resend restores submitting.
      let uncertain = false;
      const response = (status: 429 | 503) => {
        if (status === 503) uncertain = true;
        else if (!uncertain) io.order = "rate_limited";
      };
      let r: Answer<Record<string, unknown>>;
      try {
        r = await sendUnlessStopped<Record<string, unknown>>(session, io, {
          method: "POST", path: "/optimizations", body, idempotencyKey: idempotencyKey(body),
          retryWindow: { left: startWait ? window.left : undefined, signal: io.signal, response },
        }, { sameSignIn: beforeOrder });
      } catch (e) {
        if (e === LATE) return beforeOrderEnded();
        // RightNow starts runs on the Start page (2.6.17): nothing was stored, and the person gets that page filled in.
        if (!again.revision && e instanceof CliError && e.code === "start_open") {
          return startHandoff({ session, io, model, body, ask, again, workspaceId, addressHash, sameSignIn, refusal: e, window });
        }
        throw closedFor(e, again.revision);
      }
      // Only a 201 (including the same idempotency key's original answer) links an ID to this request.
      let order = readOrder(r.status === 201 ? r.body ?? {} : {});
      // Preserve every confirmed constraint. A saved sign-in may only name the API ID.
      const revision = again.revision;
      const requested = requestedCommit(revision);
      const scope: RunScope = { workspace: again.workspace, "workspace-id": workspaceId,
        ...(revision && selectedRunModel(order.id, model, revision)),
        "run-page-sha256": runViewHash(suppliedRunView(r.body ?? {}, order.id), order.id, addressHash) };
      const recorded: Extract<Io["order"], object> = { id: order.id, scope };
      io.order = recorded;
      const reviewRead = () => nextStep(["run"], { name: "id", value: order.id }, { "status-only": true, ...scope });
      // The ID is known even when an old response describes a different selection.
      const receiptModel = r.body?.model;
      if (revision && (!revisionAgrees(r.body ?? {}, revision) || (receiptModel != null &&
          (typeof receiptModel !== "string" || receiptModel.toLowerCase() !== model.toLowerCase())))) {
        return { command: "optimize", exit: "refused",
          data: { id: order.id, ...requested, review_required: true },
          text: "Run " + order.id + " was recorded. Confirm the original model and commit. Do not submit again.",
          next: [reviewRead()] };
      }
      const oneJob = { candidates: readCandidates(r.body?.candidates), quote: readQuote(r.body?.quote_v2 ?? r.body?.quote) };
      // A terminal answer has no follow-up. A stale step cannot reopen it, even if a status read would stall.
      const terminal = order.state === "declined" || endedStep(order);
      if (terminal) order = { ...order, waiting_on: "none", step: endedStep(order) ? readStep(order.step?.code) : null };
      // An idempotent replay can carry an old payment step. Check only the acknowledged run before offering it.
      const confirmed = (signal?: AbortSignal) => orderReadback(session, recorded, ask, io, signal);
      const now = terminal ? null : await window.read(confirmed);
      const request = { model, body, ask };
      const follow = orderFollowups(order.id, scope);
      if (now === LATE || (!terminal && (now === null || io.signal?.aborted))) {
        const next = reviewRead();
        const state = recorded.state ? " Last state: " + recorded.state.replaceAll("_", " ") + "." : "";
        return { command: "optimize", exit: io.signal?.aborted ? "stopped" : "network",
          data: { id: order.id, ...requested, review_required: true, start_review: runReview(request, null, gpuWords),
            ...(io.signal?.aborted ? { stopped: true } : {}), ...(recorded.state ? { run_state: recorded.state } : {}) },
          text: "Run " + order.id + " was recorded." + state + " Check its status. Do not submit again.\n" + shellLine(next, io),
          next: [next] };
      }
      const choices = now ? runAccess.get(now)?.orderChoices : undefined;
      const review = runReview(request, now, gpuWords, choices);
      const missingChoices = ask.oneJob && !choices;
      if (missingChoices && !review.different.includes("hardware") && !review.unconfirmed.includes("hardware")) review.unconfirmed.push("hardware");
      if (now !== null && !sameConsoleRun(r.body ?? {}, now, addressHash)) {
        return { command: "optimize", exit: "refused",
          data: { id: order.id, ...requested, run_state: now.state, review_required: true, start_review: review },
          text: "Run " + order.id + " was recorded. Confirm the original console workspace and run ID. Do not submit again.",
          next: [reviewRead()] };
      }
      // An older receipt may omit the address. Only learn it from an agreeing status,
      // never from a generated fallback or from the other side of a mismatch.
      if (now !== null) scope["run-page-sha256"] ??= runViewHash(runAccess.get(now)?.suppliedView, order.id, addressHash);
      const missingModel = revision && review.unconfirmed.some(k => k === "model" || k === "hf_revision");
      if (now !== null && (review.different.length || missingModel)) {
        return { command: "optimize", exit: "refused",
          data: { id: order.id, ...requested, run_state: now.state, review_required: true, start_review: review },
          text: [runNotice(review), ...(missingModel && !review.different.length ? ["Check the model and commit. Do not submit again."] : []),
            "View the run at " + now.run_url].join("\n"),
          next: [reviewRead()] };
      }
      if (now !== null && overNoKit(now)) throw orderEnded(now, session.fixed);
      const identity = { ...requested, ...(revision && now?.hf_revision && { hf_revision: now.hf_revision }) };
      if (now !== null) {
        const access = runAccess.get(now);
        const invalid = access?.invalidSelection || missingChoices;
        const measurement = access?.measurementReview;
        if (invalid || measurement || offerSuppressed(now) || (ask.target && !now.one_job?.target && (unpaid(now) || needsKitDetail(now)))) {
          const confirm = invalid ? "Check the recorded settings on the original run." :
            measurement ? REVIEW_WORDS[measurement.reason] + " Check this run again." :
            access?.costConflict ? "The amounts disagree. Check this run again." :
            access?.separateSaleExcluded ? "Kit status is unavailable. Check the original run." : "Confirm the target and load on the original run.";
          return { command: "optimize", exit: "refused",
            data: { id: order.id, ...requested, run_state: now.state, review_required: true, start_review: review,
              ...(measurement && { measurement_review: measurement }) },
            text: [runNotice(review), confirm + " Do not submit again.", "View the run at " + now.run_url].join("\n"),
            next: [reviewRead()] };
        }
        const stale = !unpaid(now) && OWNER_PRESSES.includes(order.step?.code ?? "");
        if (!unpaid(now) && (now.state === "waiting" || now.state === "unknown") &&
            (!now.step || now.step.code === "unknown") && (stale || now.waiting_on === "payment")) {
          return { command: "optimize", exit: "refused",
            data: { id: order.id, ...requested, run_state: now.state, review_required: true, start_review: review },
            text: [runNotice(review), "Run " + order.id + " was recorded. Check its current status in the original workspace. Do not submit again."].filter(Boolean).join("\n"),
            next: [reviewRead()] };
        }
        // Observations cannot select a commit or become arguments of a new order.
        scope["run-settings"] = runSettings(now);
        if (now.state !== "waiting" || stale) {
          const result = follow(() => askedBefore(now, model, here, order));
          return { ...result, data: { ...obj(result.data), ...identity, start_review: review },
            text: [result.text, runNotice(review)].filter(Boolean).join("\n") };
        }
        order = orderNow(order, now);
      }
      const step = order.step !== null && order.step.code !== "unknown" ? order.step : null;
      const ownerPays = now !== null && unpaid(now);
      // A current owner step may still leave requested settings unknown. Show them before the person acts.
      const showReview = ownerPays && review.unconfirmed.length > 0;
      const shownOrderPage = ownerPays && (step?.code === "pay_run" || step?.code === "start_run") && order.link === order.run_url
        ? order.link : undefined;
      const reviewWidth = showReview && shownOrderPage && !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
      // The person's wait and the agent's next point to the same run in the same workspace.
      const next = terminal ? [] : [follow(() => runUntilDone(order.id))];
      const human = ownerPays ? pay(order.id, order.link, true, pressOf(step), next[0]) : undefined;
      const declined = order.state === "declined";
      const stateWords = declined ? ORDER_STATE_WORDS.declined
        : step?.code === "cannot_run" ? "cannot run" : step?.code === "quote_ended" ? "quote expired"
        : step?.code === "no_kit" ? "ended without a kit" : terminal ? "ended" : ORDER_STATE_WORDS[order.state];
      const waits = declined ? "nothing: RightNow declined it and charged nothing. rightnow check shows what it takes"
        : ownerPays ? "the payment on the run's page" : order.waiting_on === "quote" ? "its price on the run's page"
        : order.waiting_on === "none" ? "nothing" : "unknown";
      // The Your step block names the owner's action once. Keep its deadline here.
      // If the API names no step, show what the run is waiting for.
      const stepWords = step?.code === "quote_ended" ? "none"
        : step !== null && !ownerPays ? stepLine(step)?.replace(/^\s*next step: /, "") ?? null : null;
      const until = ownerPays && step?.until_utc ? `${step.until_utc.slice(0, 10)} ${step.until_utc.slice(11, 16)} UTC` : null;
      const reason = order.why !== null && order.why !== "unknown" ? cannotRunWords(order.why, body.engine)
        : order.declined_reason !== null && order.declined_reason !== "unknown" ? DECLINED_WORDS[order.declined_reason] : null;
      const m = marks();
      const text = [
        `View the run at ${order.link}`,
        `${declined || step?.code === "cannot_run" ? m.failed : m.done} Asked for ${model} on ${candidateWords(ask.candidates)}.` +
          (terminal && !declined && step?.code !== "cannot_run" ? "" : " Nothing was paid or started."),
        ...rows([
          ["run", order.id],
          ["state", stateWords],
          ["declined", declined ? reason : null],
          // The payment is asked once, by the Your step block emit adds after the rows.
          ["requested commit", revision ?? null],
          ["model commit", revision ? now?.hf_revision ?? null : null],
          ["waiting on", human || stepWords !== null ? null : waits],
          ["next step", stepWords],
          [byWord(step?.code), until],
          ["target", ask.target ? targetWords(ask.target) : null],
          ...oneJobRows(oneJob.candidates, oneJob.quote, null, undefined, r.body?.compiled_kit_included === true),
        ]),
        ...(showReview ? [runNotice(review, reviewWidth)] : []),
        // A step only the person takes comes alone, after the rows (emit adds it): no second "next" line beside it.
        ...(human || terminal ? [] : [`Next: ${shellLine(follow(() => runWatch(order.id)), io)}`]),
      ].join("\n");
      const data = { ...order, ...identity, ...(oneJob.candidates ? { candidates: oneJob.candidates } : {}), ...atMostData(oneJob.quote),
        ...(r.body?.compiled_kit_included === true ? { compiled_kit_included: true } : {}),
        ...(showReview ? { start_review: review } : {}),
        ...(terminal && io.signal?.aborted ? { stopped: true } : {}) };
      return { command: "optimize", data, text: machineLine ? `${machineLine}\n${text}` : text, ...(human ? { human } : {}),
        ...(shownOrderPage ? { shownOrderPage } : {}),
        ...(terminal && io.signal?.aborted ? { exit: "stopped" as const } : {}), ...(next.length ? { next } : {}) };
    },
  },
  {
    words: ["catalog"],
    summary: "List GPU types, counts, preferences and available load limits by output option. An ordinary sign-in is enough. Reading the catalog creates no order.",
    params: [],
    readOnly: true,
    async run(p, io) {
      only(p, []);
      const session = await current();
      const profile = activeProfile();
      if (profile) {
        if (isKitKey(session)) throw kitKeyOnly();
        await checkPin(session, profile.workspace, profile.workspaceId);
      }
      const catalog = await readCatalogOf(session);
      const { gpus, preferences, outputs } = catalog;
      return { command: "catalog", data: { gpus, preferences, ...(outputs && { outputs }) }, text: catalogText(catalog, io) };
    },
  },
  {
    words: ["check"],
    summary: "Set dry-run to true for a local preview. Otherwise send the model ID and settings to RightNow to check fit on each GPU type. Shows At most, the estimated run limit, and any reason a run cannot start. Creates no order. Sending requires an ordinary sign-in. A key for a server cannot check a model.",
    params: [...ORDER_PARAMS, { name: "workspace-id", type: "string",
      description: "Check data.workspace.id from whoami before sending model details. The browser ID can differ. With workspace, both must match." },
    { name: "personal", type: "boolean", description: "Only if the person says it is their own computer, for their own use." },
    { name: "body-sha256", type: "string", description: "data.body_sha256 of the preview the person said yes to." },
    { name: "dry-run", type: "boolean", description: "Preview the proposed check in data.body locally. No file, GPU, sign-in or service is read. Name the GPU type and count, without --yours-today. Ask data.ask before sending." }],
    booleans: ["dry-run", "personal"],
    // A host may auto-approve a read. This tool can share the model and local measurements.
    // Only the separate plan-only preview always stays on this machine.
    readOnly: false,
    async run(p, io) {
      if (p.flags.has("dry-run")) return checkPreview(p, io);
      const forAnybody = await checkSignedOut(p, io);
      if (forAnybody) return forAnybody;
      const { model, body, ask, again, kept, session, company, machineLine, sameSignIn } = await orderAsk(p, "check", io, io.signal), own = OWN_MACHINE.has(p);
      // The yes was given to one body. Another one is another question.
      const shown = str(p, "body-sha256");
      if (shown !== undefined && shown !== bodySha(body)) throw new CliError("usage", "This check is not the one that was shown to the person.", "usage", "Nothing was sent. Run the same command with --dry-run in place of --body-sha256, show data.ask again and wait for the answer.", { data: { sent: false } });
      let r: Answer<Record<string, unknown>>;
      try {
        r = await authed<Record<string, unknown>>(session, { method: "POST", path: "/check", body, signal: io.signal }, sameSignIn);
        if (again.personal) {
          // An answer about another kind of run would be a total for GPUs the person did not ask about.
          // What stops the model itself is true for every kind of run. Such an answer has no place and no figure.
          const { why } = readCheck(r.body ?? {}), stopped = r.body?.places == null && why !== null && !BY_GPU_WHY.includes(why) &&
            atMostCents(readQuote(r.body?.quote_v2 ?? r.body?.quote), runPrice(r.body ?? {})) === null;
          if ((!stopped && !readPlaces(r.body?.places)?.every(place => place.where === "theirs")) || (r.body?.kind != null && r.body.kind !== "personal")) {
            throw notOnTheirsYet();
          }
          r = { ...r, body: { ...r.body, kind: undefined, runs_on: undefined } };
        }
      } catch (e) {
        // Every other setting was read here first. What such a request holds beyond them is the kind of run, or this machine.
        if (e instanceof CliError && e.code === "order_invalid" && (again.personal || own)) throw notOnTheirsYet();
        if (kept.revision && e instanceof CliError && e.code === "server") {
          const seconds = e.data?.retry_after_s;
          const delay = typeof seconds === "number" ? "Wait " + seconds + " s. " : "";
          throw new CliError(e.code, "RightNow could not complete the check.", e.exit,
            delay + "Only with permission, repeat the same check with the selected revision.",
            { data: { ...e.data, requested_revision: kept.revision } });
        }
        throw closedFor(e, again.revision);
      }
      const revision = kept.revision;
      const { read, candidates: cands, noRun, notYet, notYetWord, reviewOnly, startBlocked } = checkDecision(r.body ?? {}, model, ask, false, revision);
      if (read.open_order_id && (revision || reviewOnly || startBlocked || r.body?.start_pending !== undefined)) {
        const data = { ...readCheck({ open_order_id: read.open_order_id }), ...requestedCommit(revision), review_required: true };
        const line = "Open run " + read.open_order_id + ". Confirm the run ID in the original workspace before continuing.";
        return { command: "check", data, text: [machineLine, orderWorkspace(again), requestLine(revision), line].filter(Boolean).join("\n") };
      }
      // RightNow answers the one job's quote as quote_v2 (optimization-quote.v2), beside the order's own quote.
      const quote = readQuote(r.body?.quote_v2 ?? r.body?.quote);
      const price = runPrice(r.body ?? {});
      // A check does not confirm a commit. Never turn a server echo into a new selection.
      const c = { ...read, ...atMostData(quote, price), ...(cands ? { candidates: cands } : {}),
        ...requestedCommit(revision), ...checkCoverage(ask, cands) };
      // A model match does not identify the user's request. Only an explicit run ID authorizes following it.
      const open = read.open_order_id ?? null;
      // A different GPU count changes neither the target nor the machine that produced the comparison.
      // A different request needs fresh approval. Keep any explicit workspace
      // selection on its example, never the digest of the old request.
      const measured = ask.todayGpu ?? ask.candidates[0]!;
      const retry = { ...kept, workspace: again.workspace, "workspace-id": again["workspace-id"], "target-ms": again["target-ms"], "at-load": again["at-load"],
        ...(ask.yoursToday ? { "yours-today": again["yours-today"], "today-gpu": `${measured.gpu_kind}:${measured.gpu_count}`,
          "today-engine": again["today-engine"], "today-engine-version": again["today-engine-version"] } : {}) };
      // The order is next only for a run RightNow says starts at once. A run it does not start names no order: the same
      // ask would get the same answer. Nor does a price not set at once (its run page is the person's), nor a count the
      // person is told to change.
      // Browser Start and its automatic return are different capabilities. A missing
      // return never converts an advertised browser review into a direct submission.
      const closed = startBlocked && !noRun, places = readPlaces(r.body?.places);
      // A total stands in one place only. Two that differ are no answer to show.
      const total = atMostCents(quote, price), startable = places?.find(place => place.open);
      // The run's own place says it: the one that is open, and where none is, RightNow's GPUs before the person's own.
      const its = startable ?? ["ours", "theirs"].map(where => places?.find(p => p.where === where && typeof p.at_most_cents === "number")).find(p => p);
      if (places && total !== null && its?.at_most_cents !== total) {
        throw new CliError("order_invalid", "The check returned two different totals.", "refused", "Nothing was asked. Run the same check again later. Do not submit an order.");
      }
      if (places) Object.assign(c, { places });
      const runs = !noRun && !startBlocked && (read.reach === "quote_at_once" || read.reach === "quote_by_hand");
      // What can be ordered today is RightNow's list to say. It is read only where a word below needs it, and it carries nothing of the ask.
      const reasons = [read.why_exact ?? read.why ?? notYetWord, ...(cands ?? []).map(c => c.not_yet)];
      const byPlace = places !== null && !startable && open === null && (read.why === null || BY_GPU_WHY.includes(read.why));
      const offer = open === null && (byPlace || runs && !ask.target || reasons.some(offerAnswers)) ? await readCatalogOf(session, io.signal, { retry: false, timeoutMs: 5_000, beforeSend: sameSignIn }).then(offerOf, () => null) : null;
      if (byPlace) return placesAnswer(c, places, { model, candidates: ask.candidates, again, io, head: [machineLine, orderWorkspace(again), requestLine(revision)], today: orderToday(offer) });
      const askedOf = (c: { gpu_kind: string | null; gpu_count: number | null; places?: Place[] }) => ({ gpu: c.gpu_kind, count: c.gpu_count, open: (c.places ?? (ask.candidates.length === 1 ? places : null))?.some(p => p.open),
        engine: body.engine, version: body.engine_version, load: ask.target?.at_load });
      // The exact reason and its one step come first, with what can be ordered in its place where the list says it.
      const exact: Stop | null = open !== null || !noRun ? null : stopToday(reasons[0], offer, askedOf(cands?.find(row => row.gpu_kind === ask.candidates[0]!.gpu_kind) ?? ask.candidates[0]!))
        ?? (read.why_exact ? { fact: exactFact(read.why_exact), step: exactStep(read.why_exact) } : null);
      // One word of RightNow's covers an engine too. Where the reason is not the GPU type, or may not be, no answer names it alone.
      if (c.why_exact === "gpu_kind_not_offered" && exact?.again && "engine" in exact.again) delete c.why_exact;
      const another = (flags: Record<string, string | number | undefined>) => shellLine(nextStep(["check"], { name: "model", value: model }, { gpu: again.gpu, count: again.count, ...retry, ...flags }), io);
      const otherCount = open === null && ask.candidates.length === 1 && noRun && read.why !== null && OTHER_COUNT_WHY.includes(read.why)
        ? [...(exact ? [`Next: ${exact.step}`] : read.reach === "cannot_run" ? [`Next: ${CANNOT_RUN_STEP[read.why]}`] : []), ...(exact?.again === null ? [] : [`Try another ${exact?.again?.gpu ? "GPU type" : "count"}: ${another(exact?.again ?? { count: "N" })}`])]
        : exact && read.reach === "cannot_run" ? [`Next: ${exact.step}`]
        : open === null && read.reach === "cannot_run" && read.why && CANNOT_RUN_STEP[read.why] ? [`Next: ${CANNOT_RUN_STEP[read.why]}`] : [];
      const pricing = [...rows(placeRows(places)), ...rows(oneJobRows(cands, quote, price, ask.candidates.length, read.compiled_kit_included,
        c => (exact && ask.candidates.length === 1 ? exact : stopToday(c.not_yet, offer, askedOf(c)))?.fact ?? null)), ...(atMostCents(quote, price) !== null ? [`  ${ESTIMATE_TEXT}`] : [])];
      const pending = !noRun && !closed ? pendingReview(r, read, { model, body, ask }) : null;
      if (pending) {
        delete c.start_url;
        c.step = null;
        const lines = [machineLine, orderWorkspace(again), requestLine(revision),
          checkText(c, { model, candidates: ask.candidates, target: ask.target }, false, pricing, false, "pending"),
          pendingReviewText(pending)];
        return { command: "check", data: { ...c, start_pending: pending, review_required: true },
          text: lines.filter(Boolean).join("\n") };
      }
      const eligible = open === null && !noRun && !closed && (read.reach === "quote_at_once" || read.reach === "quote_by_hand");
      if (eligible) c.before_start = BEFORE_START;
      if (eligible) c.about_run = aboutRun(ask.candidates, ask.target !== null, offer);
      if (eligible) c.kit_payment = read.compiled_kit_included ? "included" : "second_payment";
      const browser = eligible && (read.start_open === true || r.body?.start_return === true);
      const startNeeds = !browser ? null : ask.candidates.length !== 1 ? "hardware"
        // RightNow offers the agent's Start return for a setup without a target only where Start takes one.
        : !ask.target && r.body?.start_return !== true ? "target" : null;
      const named = browser && r.status === 200 && read.start_open === true && !!read.start_url && !!again["workspace-id"];
      const publicSetup = named && !!startAskDigest({ model, body, ask }, read);
      const startOnly = publicSetup && r.body?.start_return === true;
      const leftOut = startOnly && ask.yoursToday !== null ? linkReview({ model, body, ask }, read) : null;
      const privateReview = eligible && read.reach === "quote_at_once" && read.model_public === false;
      const reviewBrowser = browser && !startOnly;
      const reviewRevision = !!revision && !startOnly && open === null && !noRun && !closed &&
        (privateReview || read.reach === "quote_by_hand" || browser || r.body?.start_url != null);
      if (closed || reviewRevision || privateReview || reviewBrowser) c.step = null;
      const next = !reviewRevision && !privateReview && !reviewBrowser && eligible && (startOnly || c.reach === "quote_at_once")
        ? [continueOrder(session, model, ...(startOnly ? startPageAsk(body, again) : [body, again] as const), false, read.start_url, undefined, startOnly)] : [];
      const unresolved = next[0]?.tool === "rightnow_whoami";
      const resolveWorkspace = kept.workspace ? "RightNow did not confirm the workspace ID. Stop here." :
        "To prepare a run, first confirm the workspace ID and slug with rightnow whoami. " +
        "With permission, repeat the same check using --workspace-id WORKSPACE_ID --workspace SLUG. Stop if access is denied or either value is missing.";
      if (unresolved && kept.workspace) next.length = 0;
      // A run RightNow does not start: its reason on a line of its own, said once, and nothing asked.
      const reason = !notYet ? [] : exact ? [`${exact.fact} Nothing was asked.`] : [notYetSay(notYetWord, read.why)];
      const extra = [...pricing, ...reason, ...otherCount];
      // A person reads the same next step as the agent: the very order next names, every flag of the check kept. A reason
      // about the GPUs or the size names the check to run with another type or a smaller model, and any other reason
      // nothing. A price not set at once can name the console's page.
      // A generic link opens the viewer's default workspace. Never send a pinned or
      // targeted request there. A named page can carry the same five fields as Start.
      const pricePage = eligible && !browser && !reviewRevision && read.reach === "quote_by_hand";
      const plain = !kept.workspace && !p.flags.has("workspace-id") && !ask.oneJob && !kept.engine && !kept.preference && ask.candidates[0]!.gpu_count === 1;
      const pageOpen = r.body?.start_open === undefined || read.start_open === true;
      const available = pricePage && pageOpen;
      const manual = reviewBrowser && named && !startNeeds && !revision && c.at_most_cents !== undefined &&
        (publicSetup || (privateReview && !!read.model && !!read.gpu && read.count !== null));
      const review = read.start_url && (manual || (available && (plain || again["workspace-id"]))) ? linkReview({ model, body, ask }, read) : null;
      const link = review && !review.different.length && read.start_url ? startLink(read.start_url, read, ask.target) : null;
      // Do not return an old page alongside a refusal, an existing run or a request for identity.
      // A separate review below can return a confirmed page with the selected settings.
      if (startOnly || revision || unresolved || !pageOpen || !next.length) delete c.start_url;
      // The second question, with the figure and the fit of this very answer: a new answer asks again.
      const question = startOnly && next.length && !unresolved ? startQuestion({ company: again.workspace && company, fit: cands?.length === 1 ? cands[0] : undefined, fitWords: cands?.length === 1 ? fitWords(cands[0]!) : "", atMostCents: c.at_most_cents }) : null;
      if (question) Object.assign(c, { ask: question });
      const generic = available && r.body?.start_url === undefined && plain;
      const ownStep = closed ? read.start_stop ? startStopHint({ start_stop: read.start_stop, retry_at: read.retry_at })
        : read.start_open === false ? ERRORS.shop_closed.say
        : "Keep your settings. Do not submit again."
        : startNeeds === "hardware"
        ? ["Start takes one GPU type and count. Choose one and check again:",
          "  " + shellLine(nextStep(["check"], { name: "model", value: model }, { ...again, gpu: "KIND", count: "N" }), io)].join("\n")
        : startNeeds === "target"
        ? ["Start needs your target. MS is the milliseconds per output token you want.", `LOAD is the requests at once${typeof loadToday(offer) === "number" ? `, today at most ${loadToday(offer)}` : ""}.`,
          "No numbers yet? rightnow bench measures what your engine does today.", "Check again with both:",
          "  " + shellLine(nextStep(["check"], { name: "model", value: model }, { ...again, "target-ms": "MS", "at-load": "LOAD" }), io)].join("\n")
        : reviewRevision ? REVISION_REVIEW
        : open !== null || otherCount.length > 0 ? null
        // A missing listing may be checked again for the same repository.
        // Preserve the original request for human review. Never retry or submit on its own.
        : notYet && exact
        ? [`Next: ${exact.step}`, ...(exact.again !== undefined ? exact.again === null ? [] : [another(exact.again)] : [/: (rightnow check .*)$/s.exec(notYetWord && notYetWord !== "unknown" ? notYetStep(notYetWord, model, retry) ?? "" : "")?.[1]])
          .filter(line => line !== undefined).map(line => `Then check it: ${line}`)].join("\n")
        : notYet && notYetWord === "listing_unread"
        ? ["Check the model's files on Hugging Face.",
          ...(ask.yoursToday ? ["Review the benchmark file before sharing its measurements again."] : []),
          "Only with approval, repeat the same check.\n  " + nextLine(nextStep(["check"], { name: "model", value: model }, again))].join("\n")
        : notYet ? (notYetWord !== null && notYetWord !== "unknown" ? notYetStep(notYetWord, model, retry) : null)
        : noRun ? null
        : privateReview || reviewBrowser ? review && link ? [linkNotice(review, true),
          privateReview ? "Only the owner can continue. Enter the model on the page and confirm the workspace and all settings."
            : "Only the owner can continue. Confirm the workspace, model, target, simultaneous requests and GPUs on the page.",
          "Keep this link private. There is no automatic return. Confirm the exact run ID before following a run.",
          link].filter(Boolean).join("\n")
          : startLeavesOut(body) ?? `No Start page from this check: ${startGap(c, read)}. Keep your settings. The workspace owner can start this run from Home in the dashboard.`
        : next.length || c.reach === "quote_at_once" ? null
        : review && link ? [linkNotice(review, true),
          ask.target ? "Confirm the workspace, target, simultaneous requests and GPUs on the page. Stop if any differ."
            : "Confirm the workspace and GPUs on the page. Stop if either differs.",
          "Next: continue this run at " + link].filter(Boolean).join("\n")
        : generic ? "Check the default workspace and GPU settings first.\nNext: continue this run at " +
          startLink(NEW_RUN_PAGE, { ...read, gpu: null, count: null }, null)
        : available && !again["workspace-id"] ? resolveWorkspace
        : pricePage ? "No workspace Start link was confirmed. Keep the original settings and check the workspace before continuing." : null;
      // Show the open ID for confirmation without an executable suggestion.
      const display = noRun && !notYet ? { ...c, reach: "cannot_run" as const } : c;
      const reviewReason = closed ? "closed" : reviewRevision && !startNeeds ? "revision" : reviewBrowser ? "browser" : null;
      const text = asNamed(checkText(display, { model, candidates: ask.candidates, target: ask.target, said: exact }, notYet, extra, unresolved, reviewReason, terminalWidth(io.tty?.out ? io.tty.outColumns : undefined))
        + (ownStep !== null ? `\n${ownStep}` : ""), revision);
      const step = next[0];
      const action = !step ? unresolved ? resolveWorkspace : null
        : unresolved ? `With permission, confirm the workspace ID and slug.\nNext: ${nextLine(step, true)}\nStop if either is missing. With permission, check again using --workspace-id WORKSPACE_ID --workspace SLUG.`
        : startOnly ? `${leftOut ? MEASUREMENTS_LEFT_OUT + "\n" : ""}After approval, prepare the review page once. Only the owner can press Start.\nNext: ${shellLine(step, io)}`
        : `Preview only. After approval, run the exact command once.\nNext: ${shellLine(step, io)}`;
      const answer = [machineLine, orderWorkspace(again), requestLine(revision), text, action].filter(Boolean).join("\n");
      // An agent reads data, never the text beside it. Without a command to run, it gets the same step in words.
      const said = startNeeds === "hardware" ? "Ask the person for one GPU type and count. Then check again with gpu and count set to that pair and every other setting kept."
        : startNeeds === "target" ? "Ask the person for a target: milliseconds per output token after the first, and how many requests run at once. Then check again with target-ms and at-load added and every other setting kept."
        // The private link is in data.start_url, and the model name is untrusted text an agent already holds.
        : (ownStep?.split("\n").filter(line => line !== link).map(line => line.trim()).join(" ") ?? otherCount[0])?.replaceAll(model, "this model")
          ?? (open !== null ? `This workspace already has a run for this model and these GPUs. A teammate can have started it. Ask the person if you should follow run ${open}. It is in the dashboard under Runs. With a yes, read it in this same workspace. Once it has ended, the same check offers a new Start.` : undefined);
      if (!exact && read.reach === "cannot_run" && read.why == null && read.declined_reason === "model_unreadable" && open === null) c.next_step = UNREAD_MODEL_STEP;
      else if (exact) c.next_step = [exact.fact, exact.step, ...(ownStep?.split("\n").slice(1) ?? otherCount.slice(1))].join(" ").replaceAll(model, "this model");
      // The fact comes with the step: a bare word such as "architecture" was explained to a person by a guess.
      else if (!next.length && notYet) c.next_step = [notYetSay(notYetWord, read.why), said].filter(Boolean).join(" ").replaceAll(model, "this model");
      else if (!next.length && said) c.next_step = said;
      if (c.next_step) c.next_step = asNamed(c.next_step, revision);
      return { command: "check", data: unresolved ? { ...c, workspace_help: resolveWorkspace }
        : startNeeds ? { ...c, start_needs: startNeeds }
        : link && review ? { ...c, start_url: link, start_review: review, review_required: true }
        : available && !plain && !again["workspace-id"] ? { ...c, review_required: true, workspace_help: resolveWorkspace }
        : open || closed || reviewRevision || reviewBrowser || privateReview || pricePage ? { ...c, review_required: true }
        : leftOut && step ? { ...c, start_review: leftOut } : c,
        text: answer, ...(next.length ? { next } : {}) };
    },
  },
  {
    words: ["withdraw"],
    summary: "Only a person can withdraw a run before payment. In their own terminal this requires confirmation and a sign-in made with rightnow login --request. Agents, pipes and --json only return the run page (end_needs_person). Check the workspace and run ID there. Withdrawal cannot be undone.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run's id (rightnow runs --json, data.items[].id)." },
      { ...WORKSPACE_PARAM, description: "Check this workspace slug before a terminal withdrawal. A page handoff keeps the slug for the status check only." },
      { name: "workspace-id", type: "string", description: "Check the original API workspace ID before a terminal withdrawal. A page handoff keeps it for the status check only. Use data.workspace.id from rightnow whoami --json." },
    ],
    readOnly: false,
    sendsOut: false, // Over MCP, endByPerson returns the page before the session is read.
    ends: true,
    async run(p, io) {
      only(p, ["workspace", "workspace-id"]);
      const id = endId(p);
      // Only the person ends a run, in their own terminal: an agent, a pipe or a script gets the run page and sends nothing.
      const pin = pinOf(p);
      const expected = expectedWorkspace(p);
      endByPerson(io, id, pin, expected);
      const session = await current();
      // The pin, and a sign-in that may withdraw: read before the question, so nobody says yes to a call that cannot go.
      const workspace = await endScope(session, pin, id, "withdraw", expected);
      const checkedSignIn = session.creds;
      const sameSignIn = () => {
        if (checkedSignIn !== session.creds) throw new CliError("workspace_unverified", "The sign-in changed after the workspace check. Withdrawal stopped.", "auth", ERRORS.workspace_unverified.next);
      };
      // Only the person's terminal reaches the question. JSON and agents get the page above.
      const no = await withdrawAsked(session, id, io, workspace.read, sameSignIn);
      if (no !== null) return no;
      let r: { body: Record<string, unknown> | null };
      try {
        // The person's own send carries the key of this run in this workspace: sent again after a lost answer, RightNow
        // gives back its first answer instead of a refusal of what it already did. A call cancelled first sends nothing.
        r = await sendUnlessStopped<Record<string, unknown>>(session, io, { method: "POST", path: `/optimizations/${id}/withdraw`, idempotencyKey: repeatKey("w", `${id}:${workspace.keyWorkspace}`) }, { sameSignIn });
      } catch (e) {
        throw endRefused(e, id, "withdraw", workspace.read);
      }
      const d = endAnswer(id, r.body, workspace.read);
      // A late withdrawal can carry the reason the quote or request expired.
      const why = d.withdrawn_reason === "quote_lapsed" ? "The quote expired."
        : d.withdrawn_reason === "unquoted_lapsed" ? "The request expired before it was priced."
        : d.withdrawn_reason === "replaced" ? "A newer request replaced it." : null;
      const done = why ? `Run ${id} was withdrawn. ${why}` : `Withdrew run ${id}. It never starts.`;
      return { command: "withdraw", data: d, text: `View the run at ${d.run_url}\n${marks().done} ${done}` };
    },
  },
  {
    words: ["stop"],
    summary: "A run is stopped on its run page only, by the person. In a shell it first says when the run is over or not there. It asks nothing and stops nothing: it hands over the run's page (end_needs_person), where only the person stops a run, if they want it stopped.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run's id (rightnow runs --json, data.items[].id)." },
      { ...WORKSPACE_PARAM, description: "Keep this slug for the status check. The link does not check the workspace." },
      { name: "workspace-id", type: "string", description: "Keep the original API workspace ID from rightnow whoami --json for the status check only. The link does not check the workspace." },
    ],
    readOnly: false,
    sendsOut: false, // Only the person can stop the run on its page.
    ends: true,
    async run(p, io) {
      only(p, ["workspace", "workspace-id"]);
      const pin = pinOf(p), id = endId(p), expected = expectedWorkspace(p);
      // Whoever wants to stop a run in a shell hears first whether there is one to stop. A tool call reads nothing here:
      // its agent has rightnow_run for that.
      const d = io.entry === "shell" ? await runToStop(p, id, io.signal) : null;
      const page = stopOnPage(id, pin, expected);
      // Never a word that all is well: whoever is signed in to another company reads this about a run that still costs money.
      if (d === "none") throw new CliError("not_found", "No run with this ID is in this workspace. A run of another workspace may still be going.", "not_found",
        "Nothing was stopped. Check the workspace and the ID with rightnow runs --json (data.items[].id).", { human: page.human });
      if (d !== null && runIsOver(d)) {
        return { command: "stop", data: { id, over: true, state: d.state, run_url: d.run_url, next_step: "Tell the person that this run is over, so there is nothing to stop." },
          text: `${marks().going} This run is over (${stateWords(d)}), so there is nothing to stop.` };
      }
      // A stop is the run page's alone: RightNow takes no stop from a terminal, so nothing is asked or sent, for any
      // caller. The person's own terminal gets the same page as an agent does.
      throw page;
    },
  },
  {
    words: ["runs"],
    summary: "List one page of optimization runs (50 by default) and whether each kit is ready.",
    params: [
      { ...WORKSPACE_PARAM, description: "Check the original workspace slug before listing runs. With --workspace-id, both must match." },
      { name: "workspace-id", type: "string", description: "Ask permission first. Check the original data.workspace.id with rightnow whoami --json. The browser link can use a different ID. Confirm the exact run ID with the person before following it." },
      { name: "limit", type: "number", numeric: { integer: true, minimum: 1, maximum: RUNS_MAX, default: RUNS_DEFAULT }, description: `The most matches to show on this page: 1 to ${RUNS_MAX} (default ${RUNS_DEFAULT}).` },
      { name: "state", type: "string", enum: [...STATES], description: "Only runs in this state on this page." },
      { name: "after", type: "string", description: "Read one older page with permission. Use data.next_cursor unchanged in the same workspace. Never pick a run by list position." },
    ],
    readOnly: true,
    run: readCommand(async (p, io) => {
      only(p, ["limit", "state", "workspace", "workspace-id", "after"]);
      const workspace = pinOf(p) ?? undefined;
      const expected = expectedWorkspace(p);
      const limit = num(p, "limit", 1, RUNS_MAX) ?? RUNS_DEFAULT;
      if (!Number.isInteger(limit)) throw usage("--limit must be a whole number.");
      const state = str(p, "state");
      if (state !== undefined && !(STATES as readonly string[]).includes(state)) throw usage("--state is not a state a run reads.", `The states: ${STATES.join(", ")}.`);
      const after = str(p, "after");
      if (after !== undefined && !runListCursor(after)) throw usage("--after needs the exact cursor from the previous run list.", "Use data.next_cursor from the same workspace.");
      const session = await current();
      // Use the same scoped read as run and logs. A renewed sign-in is checked before the list is read again.
      const path = after ? "/optimizations?" + new URLSearchParams({ after }) : "/optimizations";
      const r = await authed<{ items?: unknown; next_cursor?: unknown }>(session, { method: "GET", path, signal: io.signal, ...(after && { pass: [400] }) });
      if (r.status === 400) throw usage("RightNow declined this run list cursor.", "Confirm the workspace and ask before reading a fresh list.");
      const verified = readWorkspaceId();
      if (scopedRead() && !verified) throw new CliError("workspace_unverified", "The workspace could not be confirmed.", "auth");
      const rows = r.body?.items;
      if (!Array.isArray(rows)) unreadableRunPage();
      const all = rows.map(x => runRow(obj(x))).filter((x): x is RunRow => x !== null);
      const cursor = runPageCursor(r.body?.next_cursor, after, all, rows.length);
      if (rows.length > 0 && all.length === 0) {
        throw new CliError("server", "RightNow returned an unreadable run list.", "network", "Retry the same list in a minute.");
      }
      const matched = state === undefined ? all : all.filter((x) => x.state === state);
      // A paged response is already newest first by request time. Preserve the
      // older API's local creation-time selection for unordered legacy lists.
      const kept = cursor === undefined ? new Set([...matched].sort(newestFirst).slice(0, limit)) : null;
      const items = (kept ? matched.filter(x => kept.has(x)) : matched.slice(0, limit)).map(oneKitWord);
      const more = items.length < matched.length;
      // The table fits the terminal it prints on: a pipe, a file, --json and MCP read every row whole.
      const width = !io.json && io.tty?.out === true && process.stdout.columns > 0 ? process.stdout.columns : undefined;
      const here = io.servesKits !== false;
      const data = { items, more, ...(verified && { workspace: { id: verified, ...(workspace && { slug: workspace }) } }),
        ...(cursor !== undefined && { next_cursor: cursor }) };
      if (cursor !== undefined && (after || cursor || more)) {
        // Never jump over a match hidden by the local display limit. Offer one read, never a guessed run.
        const id = verified ?? checkedWorkspaceId(session.creds.workspace?.id);
        const step = id && (more || cursor) ? nextStep(["runs"], null, {
          limit: more ? RUNS_MAX : limit, state, after: more ? after : cursor ?? undefined, workspace, "workspace-id": id,
        }) : undefined;
        const lines = [items.length ? runsTable(items, width) : "No matching runs on this page."];
        if (more) lines.push(`Showing ${items.length} of ${matched.length} matches on this page.`);
        if (step) lines.push(more ? "Show this whole page with permission" : "Older runs with permission", shellLine(step, io));
        else if (more || cursor) lines.push("Confirm the workspace ID before listing more runs.");
        lines.push(CONFIRM_RUN);
        return { command: "runs", data, ...(step && { next: [step] }), text: lines.join("\n") };
      }
      const expand = () => shellLine(nextStep(["runs"], null, { limit: String(RUNS_MAX), state, workspace, "workspace-id": verified }), io);
      const rest = !more ? "" : `\nShowing the newest ${items.length} of ${matched.length}. ` +
        (limit < RUNS_MAX ? `Show up to ${RUNS_MAX}: ${expand()}` : "Use the exact run ID from your run page.");
      if (expected !== undefined) {
        const listed = { workspace, "workspace-id": expected };
        const text = [items.length ? runsTable(items, width) + rest : state === undefined ? "No runs were listed." : "No matching runs were listed.",
          // This is also the read after an uncertain Start. Listed runs get no command: a person confirms the ID first.
          items.length || state !== undefined ? CONFIRM_RUN : runsNext([], here, listed, false, io)].join("\n");
        return { command: "runs", data, text };
      }
      const scope = workspace && verified ? { workspace, "workspace-id": verified } : undefined;
      const none = state === undefined ? "No runs listed." : "No runs match that state.";
      const showLocalHelp = !io.json && io.tty?.out === true && p.flags.size === 0;
      const next = !items.length && state !== undefined ? NEXT_RUNS(io, workspace, verified)
        : more ? selectRunExample(scope, io) : runsNext(items, here, scope, showLocalHelp, io);
      return { command: "runs", data, text: `${items.length ? runsTable(items, width) + rest : none}\n${next}` };
    }),
  },
  {
    words: ["run"],
    summary: "One run: its GPUs, its state, its measured headline, its kit and its page. With --wait, it waits until the run moves (its state, its kit, its trace or its result), then returns changed. Use --wait --until done for an outcome. Read data.outcome before interpreting the exit code. A ready kit can suggest kit pull or deploy on the intended Linux GPU machine. Keep --no-send unless the person approves sharing.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id." },
      ...READ_WORKSPACE_PARAMS,
      ...RESUME_PARAMS,
      { name: "status-only", type: "boolean", description: "Read the current state once for review. Keep this option when supplied. A successful read returns data.review_required true and exit 3. No outcome, wait, link, payment or kit action." },
      { name: "revision", type: "string", description: "Check the expected 40-character lowercase model commit on this run. Keep it on run retries. A missing or different commit stops the read. No new order." },
      { name: "run-model-sha256", type: "string", description: "Keep this value and revision from the original run command. Checks the selected model locally. Never add it to logs or kit commands." },
      { name: "run-page-sha256", type: "string", description: "Keep this value from the original run command. A changed or missing run page stops this read." },
      { name: "run-settings", type: "string", description: "Keep this value on run reads only. Locally checks the model, hardware, runtime and target already observed. A mismatch stops the read." },
      { name: "wait", type: "boolean", description: "Read the run, then wait until it moves or the timeout passes. data.changed says whether it moved. Over MCP one call waits at most 50 s, or up to 600 s when its timeout asks for longer: while data.changed is false and data.settled is false, call it again. Ctrl-C stops waiting, not the run, and exits 130." },
      { name: "timeout", type: "number", numeric: { minimum: 1, maximum: UNTIL_DONE_MAX_S }, description: "Seconds --wait waits at most: default 600, at most 3600. With --until done, default 21600 (6 hours), at most 86400, so a run of hours is waited out in one call. The wait next names again, and a human block's wait_command, keep it. Over MCP one call waits at most 50 s, or as long as this asks up to 600 s." },
      { name: "question-shown", type: "string", description: "With wait: the question that was shown already, as next has it." },
      { name: "watch", type: "boolean", mcp: false, description: "Follow the run and its kit. In human output, see the measured result before the kit purchase link. Following never buys a kit. See the run page, each change, completed stages and a link once per owner decision. The watch reconnects after a dropped connection. If a retry is available, next repeats the watch. Ctrl-C leaves the run going and exits 130. Exit 0 when its kit is ready or verified, 3 when it ends with no gain, 1 when it fails, 9 for an ended run, a result without a kit or an unknown ending. Over MCP use --wait --until done." },
      { name: "open", type: "boolean", mcp: false, description: "Open the run's page in this computer's browser, from your own shell only. The page is printed either way. Not with --json and not over MCP." },
      { name: "until", type: "string", enum: ["done"], description: "With --wait, wait through progress until completion, Start, payment or timeout. Read error.code on failure. Only interpret the exit when data.outcome is present. 0 kit_ready or verified, 3 no_gain, 1 failed, 9 ended or still. During review only an approved settlement read can continue. For a timeout or no outcome, require data.settled false and either a settling step or data.kit_not_taken true. Use only the unchanged run wait in next for the same ID and workspace. For still, show the run page and stop. 6 payment can mean Start or clearing. Ask for no second payment. 7 timeout, 130 stopped. Resume a wait only for the same confirmed run and workspace." },
    ],
    booleans: ["wait", "watch", "open", "status-only", "agent-config"],
    readOnly: true,
    run: resumableRead(async (p, io) => {
      only(p, ["wait", "timeout", "until", "watch", "open", "workspace", "workspace-id", "run-page-sha256", "status-only", "revision", "run-model-sha256", "run-settings", "save-resume", "question-shown"]);
      const shownQuestion = str(p, "question-shown");
      if (shownQuestion !== undefined && (!bool(p, "wait") || !isQuestionId(shownQuestion))) throw usage("--question-shown goes with --wait and takes the ID from the wait before it.", "Run the returned next as it is.");
      const statusOnly = bool(p, "status-only");
      if (statusOnly && ["wait", "timeout", "until", "watch", "open"].some(flag => p.flags.has(flag))) {
        throw usage("Use --status-only without --wait, --timeout, --until, --watch or --open.");
      }
      const id = runId(p, 1);
      const waits = bool(p, "wait");
      // The run's page in the person's own browser: their own shell only, never for an agent or over MCP. Only a page
      // RightNow named for this run opens (openRunPage), and the page is printed whatever opens.
      const open = bool(p, "open");
      if (open && (io.json || io.entry !== "shell")) throw usage("--open opens the run's page for a person in their own shell, so it goes without --json.", "Leave --open out: the run's page is in data.run_url.");
      const openPage = (d: RunData, s: Session): void => {
        if (open && !io.signal?.aborted) openRunPage(d.run_url, id, s.base);
      };
      if (bool(p, "watch")) {
        if (waits || str(p, "until") !== undefined || p.flags.has("timeout")) {
          throw usage("--watch follows the run and its kit, so it goes with no --wait, --until or --timeout.", p.flags.has("timeout")
            ? "Keep the original --timeout, run ID and workspace. For a bounded wait, use --wait without --watch."
            : `Follow the run: ${nextLine(runWatch(id))}`);
        }
        if (io.waitCapS !== undefined) throw usage("--watch is not a tool call: one call over MCP waits a bounded time.", `Over MCP, follow a run with: ${nextLine(runUntilDone(id))}`);
        rememberRead(() => runWatch(id), nextLine);
        const session = await current();
        let first: RunData;
        try {
          first = await readForAction(session, id, { signal: io.signal, opening: open });
        } catch (e) {
          if (isRunMismatch(e)) throw e;
          if (io.signal?.aborted) return stoppedWatch(id, null, marks(), io);
          // RightNow not reached, or a sign-in to make first: the same watch follows the run once it can.
          throw e instanceof CliError && (e.exit === "network" || e.exit === "auth") ? watchEnds(e, id) : e;
        }
        openPage(first, session);
        return watchRun({ session, id, first, io });
      }
      const until = str(p, "until");
      // A wait for the run's end lasts as long as a run does (hours, its queue included); a wait for one move stays short.
      const timeout = num(p, "timeout", 1, until === "done" ? UNTIL_DONE_MAX_S : 3600);
      if (until !== undefined && until !== "done") throw usage("--until takes done.", `Wait until the run is done: ${nextLine(waitAgain(id, true, timeout))}`);
      if (until !== undefined && !waits) throw usage("--until goes with --wait.", `Wait until the run is done: ${nextLine(waitAgain(id, true, timeout))}`);
      if (timeout !== undefined && !waits) throw usage("--timeout goes with --wait.", `Wait on the run: ${nextLine(waitAgain(id, false, timeout))}`);
      // Keep explicit short waits too. Otherwise the next MCP call can take the default 50 seconds.
      const again = rememberRead(() => waits ? waitAgain(id, until !== undefined, timeout, shownQuestion)
        : nextStep(["run"], { name: "id", value: id }, statusOnly ? { "status-only": true } : {}), nextLine);
      // Over MCP a wait ends by io.waitCapS as one whole call: the sign-in check and the first read count, and the wait
      // gets the time left. A first read that is not back by then is cancelled, and the same wait is named again. In a
      // terminal a Ctrl-C cancels it.
      const mono = monoOf(realClock);
      const started = mono();
      const end = waits && io.waitCapS !== undefined ? started + io.waitCapS * 1000 : null;
      const waitS = timeout ?? (until ? UNTIL_DONE_DEFAULT_S : 600);
      // Both interfaces spend one explicit timeout, including a successful first
      // read. The host cap can shorten it. Keep the cap separate for retry reporting.
      const waitEnd = started + waitS * 1000;
      const budget = waits && timeout !== undefined ? Math.min(waitEnd, end ?? Infinity) : end;
      // A tool can report the reads already in this wait. Never send the run,
      // page, event text or error, and never change the reader's retry delay.
      const progress = waits && io.entry === "mcp" ? io.onEvent : undefined;
      let failures = 0;
      const interrupted = () => {
        failures++;
        progress?.({ event: "reconnecting", attempt: failures });
        return undefined;
      };
      const resumed = () => {
        if (failures) progress?.({ event: "reconnected" });
        failures = 0;
      };
      // In a terminal the wait is never silent, its first read included: while RightNow is not reached or asks to wait,
      // the run's page and why the wait goes on, once, on stderr. Nothing of it in a pipe, under --json or over MCP.
      let lostSaid = false;
      const onLost = (e: CliError, pauseMs: number): void => {
        if (progress) interrupted();
        if (lostSaid || !live(io)) return;
        lostSaid = true;
        const m = marks();
        const sayNow = sayTo(io, m);
        if (!scopedRead()) sayNow(`View the run at ${runPage(id)}`);
        sayNow(`${m.going} ${lostWords(e, pauseMs)}, for at most ${span(waitS)}. Ctrl-C stops waiting, not the run.`);
      };
      let got: { session: Session; first: RunData; spent_ms: number };
      try {
        got = await byEnd(
          end,
          async (signal) => {
            const stop = signal ?? io.signal;
            // The outer deadline already covers sign-in unless the caller asked for less.
            const session = budget === end ? await current() : await byEnd(budget, () => current(), again, stop, mono);
            // A wait's first read is read again within the wait's time when RightNow is not reached or asks to wait, as
            // its later reads are: never an end at once, and never past the wait's time (waitEnd, which is the budget
            // when --timeout is given). It counts on the wait's forward-only clock. Over MCP it gives up a second
            // before the call's end, so a read RightNow keeps refusing ends with its own code (rate_limited and its
            // retry_after_s), never as a call RightNow did not answer.
            const by = Math.min(waitEnd, end === null ? Infinity : end - 1_000);
            if (waits) return { session, ...(await firstRead({ session, id, until: by, again, onLost, opening: open, ...(stop ? { signal: stop } : {}) })) };
            const first = statusOnly ? await readRun(session, id, { signal: stop })
              : await readForAction(session, id, { signal: stop, detail: true });
            if (statusOnly && observedSettings(id)) runSettings(first, observedSettings(id));
            return { session, first, spent_ms: 0 };
          },
          again,
          io.signal,
          mono,
        );
      } catch (e) {
        if (isRunMismatch(e)) throw e;
        if (waits && end === null && io.signal?.aborted) return stoppedEarly(id, again, until !== undefined);
        throw e;
      }
      const { session, first } = got;
      resumed();
      const width = !io.json && io.tty?.out ? terminalWidth(io.tty.outColumns) : undefined;
      if (statusOnly) {
        // Only a failed summary can need detail to distinguish a stop or cancellation.
        return reviewStatus(first.state === "failed" ? await withDetail(session, first, io.signal) : first, width);
      }
      if (waits && reviewResultOnly(first)) return runResultOf(first, runText(first, io.servesKits !== false, session.fixed, width));
      if (!waits) {
        // The one-shot read has checked detail before opening the browser.
        openPage(first, session);
        const here = io.servesKits !== false;
        // A plain read can identify a known ending without understanding a new step.
        const result: Result = unreadRun(first) && !noKitEnd(first)
          ? {
            command: "run",
            // A status read succeeded. Preserve any separate refusal and never overwrite a saved name.
            ...(reviewResultOnly(first) || p.flags.has("save-resume") ? { exit: "refused" as const } : {}),
            data: { ...reportedRun(first), review_required: true },
            text: [runBlock(first, true, here, session.fixed), fitHint(UNREAD_TEXT, width ?? 80),
              "For update instructions, run", "rightnow version --human"].join("\n"),
          }
          : runResultOf(first, runText(first, here, session.fixed, width), here, checkedFollow(first, p));
        return saveConfirmedRun(p, session, id, result, io);
      }
      openPage(first, session);
      const left = budget === null ? Infinity : Math.max(0, (budget - mono()) / 1000);
      // A first read that had to be read again took its time out of the wait's (with a budget, left already holds it).
      const capS = Math.min(Math.max(0, waitS - got.spent_ms / 1000), left);
      // In a terminal the wait is never silent: the run's page, what it waits for and for how long at most, where the
      // run stands now, and the person's step when it waits on one, on stderr, with one live line under them that
      // moves while it waits (the stage under way, when a wait for the end reads it). Nothing of it in a pipe, under
      // --json or over MCP.
      const m = marks();
      const status = liveLine(io);
      const say = sayTo(io, m, status);
      // The run's page once: a first read that had to wait already named it, unless the run read names its workspace's.
      if (!lostSaid || scopedRead() || first.run_url !== runPage(id)) say(`View the run at ${first.run_url}`);
      if (!settled(first) && !(until && endedStep(first))) say(`${m.going} Waiting ${until ? "until it is done" : "for it to move"} (at most ${span(Math.round(capS))}). Ctrl-C stops waiting, not the run.`);
      // Leave an ambiguous ending to the same bounded final detail read as the result.
      // A resumed wait may sit on a kit decision until its timeout. Put the
      // result before that decision, even if the person interrupts the wait.
      let report: string | undefined;
      if (!deferFinalLine(first) && !pendingKitDetail(first) && live(io)) {
        report = offerReport(first, io, session);
        say(watchLine(first, m, true, report, terminalWidth(io.tty?.errColumns)));
      }
      // A step only the person takes that the run already waits on is said once, now, to an agent too: a wait started
      // again on it (a new session) never sits silent until its time is up. The wait then goes on without saying it again.
      if (unpaid(first)) event(io, { event: "run_waits_on_person", action: "pay", link: ownerPage(first), ...beforeFunding(first) });
      const stages = until !== undefined && status.on ? stageList(m) : null;
      // An MCP server can outlive the current sign-in. Resume only within the same known workspace.
      const workspaceId = readWorkspaceId() ?? checkedWorkspaceId(session.creds.workspace.id);
      const feedKey = workspaceId ? `${session.base} ${workspaceId} ${id}` : null;
      let last = first;
      let stageSaid: string | undefined;
      let movedAt = mono();
      status.set((frame) => waitingText(frame, last, mono() - movedAt, m, stages?.live(frame, Date.now()) ?? null,
        failures ? 0 : undefined));
      let w: Waited;
      const resume = until !== undefined && stages === null ? waitCursor(feedKey) : null;
      // A renewed sign-in can fail before the first new page confirms another cursor.
      if (resume && readWorkspaceId()) rememberPosition(resume.feed.cursor);
      try {
        w = await waitForRun({
          session,
          id,
          first,
          capS,
          signal: io.signal,
          until: until ? "settled" : "move",
          ...(shownQuestion !== undefined && { shown: shownQuestion }),
          stopOnConflict: true,
          checkFirstEnd: io.entry === "mcp" && !!readWorkspaceId(),
          onRead: (d) => {
            if (progressKey(d) !== progressKey(last)) {
              movedAt = mono();
              progress?.({ event: "run_move" });
            }
            last = d;
          },
          ...(progress || status.on ? {
            onLost: interrupted,
            onBack: () => {
              if (failures) movedAt = mono();
              resumed();
            },
          } : {}),
          ...(progress ? {
            onEvents: (rows: RunEvent[]) => {
              if (rows.length) progress({ event: "run_events", count: rows.length });
            },
          } : {}),
          // An agent that waits in the background hears each stage once, in RightNow's closed words. No text of the run's.
          ...(io.json && io.entry !== "mcp" && !stages ? {
            onEvents: (rows: RunEvent[]) => {
              const at = rows.findLast(row => stagePhrase(row.stage) !== null)?.stage;
              if (at === undefined || at === stageSaid) return;
              stageSaid = at;
              event(io, { event: "run_stage", stage: at, say: stagePhrase(at) });
            },
          } : {}),
          // A person's terminal reads the events at once, so the live line names the stage under way from the start.
          ...(stages ? {
            onEvents: (rows: RunEvent[], page: Attempt) => {
              if (stages.add(rows, page)) movedAt = mono();
            },
            firstSleepMs: 0,
          } : {}),
          ...(resume ? { feed: resume.feed } : {}),
        });
      } finally {
        status.stop();
        resume?.finish();
      }
      // Stopped with Ctrl-C. Preserve the wait and never report that it timed out.
      if (end === null && io.signal?.aborted) return stoppedWait(w, until !== undefined, timeout);
      // A run that ended is read once more in full: its best fit, fit table and kits (the detail) go with the news.
      const ended = w.settled || endedStep(w.data) || w.data.state === "no_gain" || w.data.state === "failed";
      // Within what a --timeout leaves: once it is spent, the run read the wait ended on is the answer.
      const detailed = async (): Promise<Waited> => {
        // MCP needs one bounded read to distinguish a failed summary from a stop.
        // Never retry optional detail or spend beyond the caller's original wait.
        if (end !== null) {
          const ambiguous = w.data.state === "failed" && endedKind(w.data) === null;
          const stock = (w.data.state === "no_gain" || w.data.state === "failed") && reportedResult(w.data)?.best;
          // The detail carries a no-gain baseline or the target for a confirmed result.
          // An offer has already had its mandatory read. Other final measurements
          // get at most one optional read inside the original wait.
          const remaining = Math.min(waitEnd, end) - mono();
          // A settled order can explain no gain even without an attempt.
          // A bare legacy status or conflicting end does not justify a probe.
          const noGain = runAccess.get(w.data)?.noGainOrder;
          const attempt = w.data.result?.end;
          const missingStock = w.data.state === "no_gain" && !stock && !kitOnHold(w.data) && noGain !== false &&
            (attempt === "no_kernel_gain" || attempt === "failed_ours" || (noGain && attempt == null));
          const gain = atResult(w.data) && (w.data.result?.end === "gain_confirmed" || w.data.result?.best?.confirmed);
          // A finished check describes an earlier verification. Read current
          // access within the same deadline even in a short agent wait.
          const needsResult = atResult(w.data) && (w.data.one_job?.target || deliveryLocked(w.data) ||
            previouslyVerified(w.data) || (gain && w.data.step?.code === "sale_not_open"));
          const measured = !w.data.under_review && (needsResult || (remaining > 1_000 && (missingStock || gain)));
          if ((!ambiguous && !stock && !measured) || io.signal?.aborted) return w;
          const ms = Math.min(1_000, remaining);
          if (ms <= 0) return w;
          const data = await within(signal => withDetail(session, w.data, signal, { timeoutMs: ms, retry: false }), ms, io.signal);
          return data === LATE ? w : { ...w, data };
        }
        if (budget === null) return { ...w, data: await withDetail(session, w.data, io.signal) };
        const rest = budget - mono();
        const d = rest > 0 ? await within((signal) => withDetail(session, w.data,
          io.signal ? AbortSignal.any([io.signal, signal]) : signal), rest) : LATE;
        return d === LATE ? w : { ...w, data: d };
      };
      // The run's page stays on stdout unless the same terminal already shows it, so stdout sent to a file keeps it.
      // A wait that ran out on a finished comparison read only its summary last. The run did not move since the first read,
      // so that read's checked comparison is still the run's own. It is never replaced by a claim that it is incomplete.
      const same = !ended && !w.changed && atResult(w.data) && runAccess.get(first)?.detailed && !runAccess.get(w.data)?.detailed &&
        progressKey(first) === progressKey(w.data);
      const final = ended ? await detailed() : same ? { ...w, data: first } : w;
      if (end === null && io.signal?.aborted) return stoppedWait(w, until !== undefined, timeout);
      if (pendingKitDetail(first)) say(watchLine(final.data, m, true));
      return waitedResult(final, until !== undefined, { viewed: saidHere(io), report: saidHere(io) ? report : undefined, timeout, here: io.servesKits !== false, fixed: session.fixed });
    }),
  },
  kitPullCommand(),
];

// login --workspace: once signed in, the sign-in must be in that workspace, read back from RightNow (the pin). A pair
// this call's sign-in got is checked before it is saved (pinAdmit, in the keeper too); the sign-in saved before, or
// one another call saved, is checked here, right after. Only a pair this call issued (store.tracking) is ever ended
// here, and only while it is still the one saved: a sign-in another call saved meanwhile is reported, never ended.
{
  const login = REMOTE_COMMANDS.find((c) => c.words.length === 1 && c.words[0] === "login")!;
  const inner = login.run.bind(login);
  login.run = async (p, io) => {
    const pin = pinOf(p);
    const { value: r, issued } = await store.tracking(() => inner(p, io));
    const d = r.data as { state?: unknown; already?: unknown } | null;
    if (pin === null || d?.state !== "signed_in") return r;
    const session = await current();
    // The sign-in saved here now is the pair this call issued, not one that was here before or one saved since.
    const ours = d.already !== true && issued.some((c) => c.api === session.creds.api && c.refresh_token === session.creds.refresh_token);
    try {
      await checkPin(session, pin, activeProfile()?.workspaceId);
    } catch (e) {
      // A sign-in this call just made in another workspace is ended at once, on RightNow and here: commands that take
      // no pin (runs, kit pull, deploy) must never act in it. A session that was here before, or that another call saved
      // since, stays as it was. Never suggest replacing that sign-in.
      if (e instanceof CliError && e.code === "other_workspace" && ours) await endIssued(session);
      throw e;
    }
    return r;
  };
}

/**
 * Ends the sign-in a login call issued (`session`, read right after it): requested on RightNow, and
 * deleted here whatever it answers, only while the sign-in saved here is still that pair, under the settle lock, so a
 * sign-in another call saves meanwhile is never revoked or deleted. A sign-in still waiting in a browser or on a code
 * is not this call's, and stays. True once it is ended here.
 */
async function endIssued(session: Session): Promise<boolean> {
  if (session.fixed) return false;
  let unlock: () => void;
  try {
    unlock = await store.lockSettle(session.env, { strict: true });
  } catch {
    return false;
  }
  try {
    const now = await store.read(session.env).catch(() => null);
    if (now === null || now.api !== session.base || now.refresh_token !== session.creds.refresh_token ||
        now.access_token !== session.creds.access_token || now.workspace.id !== session.creds.workspace.id) return false;
    await endOnServer(session.env, now);
    await store.clearCredentials(session.env);
    return true;
  } finally {
    unlock();
  }
}

/**
 * `rightnow kit pull`. The CLI's own takes no deps: the pinned keys and the signed-in session. Tests make the same
 * command with their own key and session, as they pass them to pullKit (there is no setting that adds a key).
 */
export function kitPullCommand(d: { keys?: Readonly<Record<string, string>>; session?: () => Promise<Session>; existingOnly?: boolean } = {}): Command {
  return {
    words: ["kit", "pull"],
    summary: "Download a paid kit, check its signature and every file, and unpack it into a folder that becomes its kit home. Installs nothing. A single checked copy for this run can be reused. If data.local_only is true, current access and updates were not checked. It sends no error code unless you add --post.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id." },
      { name: "dir", type: "string", description: "Download into this folder (default: the current folder). Use data.kit_dir for this exact kit and data.home for updates when available." },
      { name: "gpu", type: "string", description: "The GPU type whose kit to pull, one kit per GPU type (default: the run's best fit)." },
      EXPECT_KIT_PARAM,
      { name: "refresh", type: "boolean", description: "Ask RightNow for the current kit even with a checked local copy. Workspace checks and keys for servers always ask. Kit downloads cannot use a local profile." },
      { name: "post", type: "boolean", description: "Tell RightNow the error code when the kit is refused. Without it nothing is sent. Not with --no-send, --workspace or --workspace-id." },
      { name: "no-send", type: "boolean", description: "The default: an error code stays here. The kit can still download." },
      ...DOWNLOAD_WORKSPACE_PARAMS,
      SHARED_PARAM,
    ],
    booleans: ["post", "no-send", "refresh", SHARED_PARAM.name],
    readOnly: false,
    run: downloadCommand(async (p, io) => {
      only(p, ["dir", "gpu", "expect-kit", "refresh", "post", "no-send", "workspace", "workspace-id", SHARED_PARAM.name]);
      const id = runId(p, 2);
      const post = bool(p, "post");
      if (post && bool(p, "no-send")) throw usage("--no-send and --post do not go together.", "Leave both out to keep an error code here. Use --post only with the person's yes to sending it.");
      const gpu = str(p, "gpu")?.toLowerCase();
      if (gpu !== undefined && !GPU_KIND.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
      // Windows drops a dot or a space at the end of a folder's name, so the folder made would not be the one named,
      // and its access list could not be set: refused before anything is asked.
      const dir = str(p, "dir") ?? ".";
      const last = dir.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
      if (process.platform === "win32" && last !== "." && last !== ".." && /[. ]$/.test(last)) {
        throw usage("--dir ends in a dot or a space, which Windows drops from a folder's name.", "Give the folder without the dot or the space at its end.");
      }
      const refresh = bool(p, "refresh");
      const expectKit = str(p, "expect-kit");
      checkExpectedKit(expectKit);
      const session = await d.session?.();
      // A cancelled MCP call stops the download (the next pull resumes it), and its progress reaches the agent.
      return pullCommand({ id, dir, io, session, expectKit, keys: d.keys, existingOnly: d.existingOnly, refresh, post, shared: bool(p, SHARED_PARAM.name), ...(gpu !== undefined ? { gpu } : {}) });
    }, 2),
  };
}
