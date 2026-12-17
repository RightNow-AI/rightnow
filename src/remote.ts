import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { basename, dirname, resolve } from "node:path";
import { apiBase, call, mayHaveReached, repeatKey, requestClosed, startUrlOf, toError, unreadable4xx, utcTime } from "./api/client.ts";
import { BrowserEnded, ParRefused, REQUEST_ID, REQUEST_WINDOW_S, browserLines, browserHere, openBrowser, openRunPage, requestWindow, startBrowser, type BrowserOutcome, type BrowserWait } from "./auth/browser.ts";
import { END_SESSION_URL, ERRORS, retrySafe } from "./core/codes.ts";
import { signIn } from "./core/human.ts";
import type { Env } from "./auth/session.ts";
import type { BrowserPending } from "./auth/store.ts";
import { defaultLabel, holdsOrderScope, LABEL, pendingHere, PLAIN_SCOPE, poll, spentHere, start, type Polled, type SignInScope } from "./auth/login.ts";
import { authed, clean, current, endedSignIn, refusedPair, REQUEST_SCOPE, settleLegacy, signOut, type Admit, type Session } from "./auth/session.ts";
import { agentShell, hostLabel } from "./core/agent.ts";
import { askFlags, atMostCents, atMostData, candidateWords, NOT_YET, notYetNext, notYetWords, oneJobAsk, oneJobClosed, oneJobRows, orderBody, readCandidates, readQuote, readRunOneJob, runOneJobLines, TARGET_MS_MAX, type Candidate, type RunOneJob, type Target, targetWords } from "./one-job.ts";
import { keychainUnread, store } from "./auth/store.ts";
import { processStartedMs } from "./auth/winsec.ts";
import type { Command } from "./commands.ts";
import { bool, num, only, req, str, type Parsed } from "./core/args.ts";
import { CliError, EXIT, OPTIMIZATIONS_PAGE, runPage, usage, writeLast, type ExitName } from "./core/errors.ts";
import { pathArg, positional, readTraceFile } from "./core/files.ts";
import { approveInBrowser, approveTerminal, orderPage, pay, runUntilDone, runWait, startPageSay, type OwnerPress } from "./core/human.ts";
import { isModelId } from "./machine/hf.ts";
import { readGpus, type Gpu } from "./machine/doctor.ts";
import { approveLines, event, fmt, humanLines, MCP_CALL_WAIT_S, nextLine, nextStep, personHint, selfArgv, table, type Human, type Io, type Next, type Result } from "./core/output.ts";
import { colourOn, dimLine, marks, paintLines, rows } from "./core/style.ts";
import { createHome, readHome } from "./kit/home.ts";
import { ID } from "./kit/manifest.ts";
import { downloadEvents, pullKit, shareLines, SHARED_PARAM, type Pulled } from "./kit/pull.ts";
import { nowUtc, summarize, type Trace } from "./trace/trace.ts";
import { liveLine, type LiveLine, type LiveTerminal, type Ticker } from "./core/live.ts";
import { monoOf, realClock, sleep, type WaitClock } from "./core/clock.ts";
import type { Answer, Call } from "./api/client.ts";
import { backLine, lostLine, pageFrom, passing, RECONNECT_FIRST_MS, RECONNECT_GIVE_UP_MS, RECONNECT_MAX_MS, RUN_STAGES, RUN_STATUSES, RUN_STEPS, type RunEvent } from "./logs/logs.ts";
import { bestRows, liveEnd, noGainWords, OUTPUTS_IDENTICAL, OUTPUTS_TINY, readBest, readRunLive, runLiveLines, stagePhrase, withIdenticalMeans, type LiveBest, type RunLive } from "./run-live.ts";
import { skillInPlace, skillOlder } from "./setup/agent.ts";

export { runUntilDone };

/**
 * The commands that talk to RightNow (contracts/cli-api.md). Each sends only what its contract names: no host name,
 * address, serial or environment value. Server text shown in a terminal is cleaned of control characters, and only
 * the members named here are read from an answer: nothing else the server sends reaches a terminal or an agent.
 */

function runId(p: Parsed, at: number): string {
  const id = positional(p, at, "run id");
  if (!ID.test(id)) throw usage("That is not a run id.", "Run `rightnow runs --json` for your runs (data.items[].id).");
  return id;
}

const s = (v: unknown, max = 80) => (typeof v === "string" ? clean(v, max) : null);
/** `rightnow runs` lists the newest RUNS_DEFAULT runs unless --limit asks for more, up to all RightNow lists (100). */
const RUNS_DEFAULT = 50;
const RUNS_MAX = 100;
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * A request that changes something on RightNow (an order, a trace, a withdraw), from a call that may be stopped
 * from outside (an MCP cancel sets io.signal). The sign-in is refreshed first, and that refresh is never cut: it rotates
 * the pair. Each send goes only while the call still runs: the first one, and the one sent again after RightNow refused
 * the token and the pair was renewed or taken up from another process (authed). A call cancelled meanwhile sends nothing
 * more. Once sent, a request is never cut either.
 */
async function sendUnlessStopped<T>(session: Session, io: Io, c: Omit<Call, "token" | "signal" | "beforeSend">): Promise<Answer<T>> {
  const go = (): void => {
    if (io.signal?.aborted) throw new CliError("call_cancelled", "The call was cancelled before its request was sent. Nothing was sent.", "stopped", ERRORS.call_cancelled.next);
  };
  // A call already cancelled starts no refresh either.
  go();
  return authed<T>(session, c, go);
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
const STEP_CODES = ["approve_terminal", "quote_by_hand", "add_funds", "cannot_run", "pay_run", "start_run", "quote_ended", "in_review", "queued", "held", "measuring", "settling", "kit_clearing", "kit_locked", "buy_kit", "pull_kit", "verify_kit", "check_below", "done", "no_kit", "ended"] as const;
type StepCode = (typeof STEP_CODES)[number];
const STEP_WHO = ["owner", "us", "timer", "customer", "nobody"] as const;
type StepWho = (typeof STEP_WHO)[number];
export type Step = { code: StepCode | "unknown"; who: StepWho | "unknown"; until_utc: string | null } | null;
// Who each step waits on, the API's own table: a step sent as its bare code (POST /check answers one) reads its who here.
const STEP_WHO_OF: Readonly<Record<StepCode, StepWho>> = {
  approve_terminal: "owner", quote_by_hand: "us", add_funds: "owner", cannot_run: "nobody", pay_run: "owner", start_run: "owner",
  quote_ended: "timer", in_review: "us", queued: "us", held: "us", measuring: "timer", settling: "us", kit_clearing: "timer",
  kit_locked: "owner", buy_kit: "customer", pull_kit: "customer", verify_kit: "customer", check_below: "customer", done: "nobody", no_kit: "nobody", ended: "nobody",
};
const readStep = (v: unknown): Step => {
  if (typeof v === "string") {
    const code = word(v, STEP_CODES);
    return { code, who: code === "unknown" ? "unknown" : STEP_WHO_OF[code], until_utc: null };
  }
  if (v === null || v === undefined || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return { code: word(o.code, STEP_CODES), who: word(o.who, STEP_WHO), until_utc: utcTime(o.until_utc) };
};
// Why an order the workspace withdrew or RightNow declined ended (2.2.0), as closed words only.
const WITHDRAWN_REASONS = ["person", "replaced", "quote_lapsed", "unquoted_lapsed"] as const;
const DECLINED_REASONS = ["not_supported", "gpu_unavailable", "model_unreadable", "operator"] as const;

// ---- an order asked from this terminal (POST /optimizations, 2.1.1): what the console's order form takes, checked here
// so a typo never reaches RightNow, and the order's answer as closed words, numbers and RightNow's own run page.
const GPU_KIND = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const ENGINE = /^[a-z][a-z0-9_-]{0,23}$/;
const ENGINE_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;
// A preference as a word: which ones RightNow offers is the catalog's to say (GET /catalog preferences), never a list
// held here. A word it does not offer is its own refusal (preference_not_offered, or a goal it does not take: not_yet),
// with nothing asked or stored, so the CLI never offers a goal the server refuses.
const PREFERENCE_WORD = /^[a-z][a-z0-9_]{0,31}$/;
const ORDER_STATES = ["requested", "quoted", "declined"] as const;
// Why no run can take an order (the road's closed words), on a check and on an order declined at its ask; private_model
// is the ask's own refusal of a private model. Any other word reads "unknown".
const CANNOT_RUN_WHY = ["engine_card", "gated_model", "not_a_text_model", "weights_do_not_fit", "listing_files", "custom_code", "second_model",
  "config_path", "gpus_do_not_split", "gpu_count_off_road", "params_over_limit", "private_model"] as const;
// Each of those words as a person reads it, on a check's reach row and an order's declined row. The JSON keeps the code.
const CANNOT_RUN_WORDS: Readonly<Record<(typeof CANNOT_RUN_WHY)[number], string>> = {
  engine_card: "RightNow does not run this GPU type or engine",
  gated_model: "the model is gated on Hugging Face",
  private_model: "the model is private on Hugging Face",
  not_a_text_model: "it is not a text model",
  weights_do_not_fit: "its weights do not fit these GPUs",
  listing_files: "its files did not read on Hugging Face, check the name",
  custom_code: "it needs its own code to load, which RightNow does not run",
  second_model: "it needs a second model",
  config_path: "its config is one RightNow does not read",
  gpus_do_not_split: "it does not split across this many GPUs",
  gpu_count_off_road: "RightNow does not run it on this many GPUs",
  params_over_limit: "it is larger than this run takes",
};
// The cannot-run words another GPU count may answer differently: a check that meets one names the count to try.
const OTHER_COUNT_WHY: readonly string[] = ["weights_do_not_fit", "gpus_do_not_split", "gpu_count_off_road"];
// Why a stored order carries no quote yet: a request in the largest sizes (quoted on its run page), or (engine_cannot_run) never.
const UNQUOTED = ["prices_unpublished", "size_unreadable", "gpu_unlisted", "band_unpriced", "engine_cannot_run", "engine_by_hand"] as const;
const GAIN_STATES = ["measured", "none_yet"] as const;

// ---- the GPU types and counts a run can be asked on (GET /catalog, 2.2.0): RightNow's one catalog, the same object the
// console's form draws, so this CLI holds no GPU list of its own. Only its GPU types, their counts and the preferences are
// read: GPU kinds by pattern, vendors and preferences as closed words, whole numbers in range. Anything else (a model list,
// an architecture) is dropped, never shown. A GPU's name is its kind in capitals (b200 is B200): the API's own name is
// never read.
const VENDORS = ["nvidia", "amd"] as const;
const MAX_GPUS = 64;

export interface Catalog {
  gpus: { kind: string; name: string; vendor: (typeof VENDORS)[number] | null; counts: number[] }[];
  preferences: string[];
}

const gpuCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_GPUS;
const countsOf = (v: unknown): number[] => [...new Set((Array.isArray(v) ? v : []).filter(gpuCount))].sort((a, b) => a - b);
const kindOf = (v: unknown): string | null => (typeof v === "string" && GPU_KIND.test(v) ? v : null);
const objects = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v : []).filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x));

export function readCatalog(v: unknown): Catalog {
  const o = objects([v])[0] ?? {};
  const gpus: Catalog["gpus"] = [];
  for (const g of objects(o.gpus)) {
    const kind = kindOf(g.kind);
    const counts = countsOf(g.counts);
    if (kind === null || counts.length === 0 || gpus.some((x) => x.kind === kind)) continue;
    const vendor = (VENDORS as readonly unknown[]).includes(g.vendor) ? (g.vendor as (typeof VENDORS)[number]) : null;
    gpus.push({ kind, name: kind.toUpperCase(), vendor, counts });
  }
  const offered = Array.isArray(o.preferences) ? o.preferences : [];
  return { gpus, preferences: [...new Set(offered.filter((p): p is string => typeof p === "string" && PREFERENCE_WORD.test(p)))].slice(0, 16) };
}

async function readCatalogOf(session: Session): Promise<Catalog> {
  const r = await authed<unknown>(session, { method: "GET", path: "/catalog" });
  return readCatalog(r.body);
}

const CATALOG_NEXT = (): Next => nextStep(["catalog"], null);

/**
 * This machine's GPU as a GPU type, in RightNow's shape for one: its name as doctor reads it, in lower case, the vendor's
 * word dropped, every other character turned to "-", cut to 32 characters. NVIDIA T4 reads t4, AMD Instinct MI355X reads
 * instinct-mi355x. Null when nothing of the name is left in that shape.
 */
export function deviceKind(name: string): string | null {
  const kind = name.toLowerCase().replace(/^\s*(?:nvidia|amd)\s+/, "").replace(/[^a-z0-9_-]+/g, "-").replace(/-+/g, "-").replace(/^[-_]+/, "").slice(0, 32).replace(/-+$/, "");
  return GPU_KIND.test(kind) ? kind : null;
}

/**
 * --gpu here: the GPU type and count this machine reads (rightnow doctor). A type of RightNow's catalog is named when
 * every part of its name (a100-80gb reads A100 and 80GB) is a whole word of the device's name, the one with the most parts
 * when several match. With no such type, two that read equally well, or no catalog to read (a sign-in that may not read
 * it), the device's own kind is sent (deviceKind), and RightNow's own answer says whether a run starts on it. The CLI
 * holds no card list and refuses no type of its own. No GPU read, or two types on one machine, is refused: there is no
 * one type to name.
 */
export function gpuHere(c: Catalog | null, gpu: Gpu | null): { kind: string; count: number; device: string } {
  if (gpu === null) {
    throw new CliError("no_gpu", "No GPU was read on this machine, so --gpu here has nothing to name.", "machine",
      "Nothing was asked. Name the GPU type with --gpu, or run this on the machine with the GPUs.", { next: [CATALOG_NEXT()] });
  }
  if (gpu.mixed === true) throw usage("This machine holds more than one GPU type, so --gpu here cannot pick one.", "Name the type with --gpu.");
  const words = new Set(gpu.name.toUpperCase().split(/[\s_/-]+/u).filter(Boolean));
  const hits = (c?.gpus ?? [])
    .filter((g) => g.vendor === null || g.vendor === gpu.vendor)
    .map((g) => ({ kind: g.kind, parts: g.kind.toUpperCase().split(/[_-]+/u).filter(Boolean) }))
    .filter((h) => h.parts.length > 0 && h.parts.every((w) => words.has(w)));
  const most = Math.max(0, ...hits.map((h) => h.parts.length));
  const best = hits.filter((h) => h.parts.length === most);
  const kind = best.length === 1 ? best[0]!.kind : deviceKind(gpu.name);
  if (kind === null) throw usage("This machine's GPU name does not read as a GPU type, so --gpu here cannot name one.", "Name the type with --gpu.");
  return { kind, count: gpu.count, device: gpu.name };
}

/**
 * Turns --gpu here into this machine's type (and its count unless --count names one), in place, before the ask is read.
 * Turns --gpu here into this machine's type (and its count unless --count names one), in place, before the ask is read.
 * Only the GPUs are read, with their own tool, while the catalog is asked: the engine has nothing to say about them.
 * A sign-in that may not read the catalog reads it as none: the device's own kind goes out.
 */
export async function resolveGpuHere(p: Parsed, session: Session, read: () => Promise<Gpu | null> = async () => (await readGpus()).gpu): Promise<string | null> {
  if (p.flags.get("gpu") !== "here") return null;
  const [catalog, gpu] = await Promise.all([
    readCatalogOf(session).catch((e: unknown) => {
      if (e instanceof CliError && e.code === "insufficient_scope") return null;
      throw e;
    }),
    read(),
  ]);
  const found = gpuHere(catalog, gpu);
  p.flags.set("gpu", p.flags.has("count") ? found.kind : `${found.kind}:${found.count}`);
  return `This machine: ${found.count} x ${found.device}.`;
}

/** Counts as a person reads them: "1", "1 or 2", "1, 2, 4 or 8". */
const countWords = (counts: readonly number[]): string =>
  counts.length > 1 ? `${counts.slice(0, -1).join(", ")} or ${counts.at(-1)}` : counts.join("");

/** The catalog as a person reads it: each GPU type with its counts, then the preferences. No model and no family. */
function catalogText(c: Catalog): string {
  const first = c.gpus[0];
  return [
    "The GPU types and counts a run can be asked on:",
    // One GPU type a line: its name, the flag that names it, and how many of it a run takes at once.
    ...(c.gpus.length ? ["  GPUs:", ...c.gpus.map((g) => `    ${g.name} (--gpu ${g.kind}): ${countWords(g.counts)} at once`)] : ["  GPUs: none listed"]),
    `  preferences: ${c.preferences.length ? c.preferences.join(", ") : "none listed"}`,
    // The check orders nothing. <org/name> is a placeholder, so this is a line for a person only.
    ...(first ? [`Next: rightnow check <org/name> --gpu ${first.kind} --count ${first.counts[0]}`] : []),
  ].join("\n");
}

// ---- the order form's fields, as `optimize` sends them and `check` asks about them. Every field is checked here, so a
// typo never reaches RightNow, and only these fields are sent.
/** A workspace's public slug, the only shape --workspace takes and the only one read back from RightNow. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

const WORKSPACE_PARAM: Command["params"][number] = {
  name: "workspace",
  type: "string",
  description: "The workspace this must run in, by its slug (the console's prompt carries it). A sign-in in any other workspace is refused (other_workspace, exit 4), and nothing is sent.",
};

/** --workspace, checked for its shape, or null when not given. */
function pinOf(p: Parsed): string | null {
  const v = str(p, "workspace");
  if (v === undefined) return null;
  if (!SLUG.test(v)) throw usage("--workspace takes the workspace's slug, as the console's prompt gives it.");
  return v;
}

/** The slug RightNow names for this sign-in's workspace (GET /me), or null when it does not say. */
function slugOf(body: Record<string, unknown> | null | undefined): string | null {
  const ws = obj(body?.workspace);
  return typeof ws.slug === "string" && SLUG.test(ws.slug) ? ws.slug : null;
}

/**
 * The workspace pin: before a call that orders (or right after a sign-in), this sign-in's workspace must be the one
 * --workspace names. A sign-in elsewhere is refused (other_workspace), and so is one RightNow does not name
 * (workspace_unverified): the call is never sent on a guess.
 */
async function checkPin(session: Session, pin: string | null): Promise<void> {
  if (pin === null) return;
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
  pinHolds(slugOf(r.body), pin);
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
async function endScope(session: Session, pin: string | null, id: string, act: keyof typeof END_WORDS): Promise<string> {
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
  const slug = slugOf(r.body);
  pinHolds(slug, pin);
  // The workspace's id, as RightNow names it (RIGHTNOW_TOKEN holds none of its own), for a withdraw's key.
  const named = obj(r.body?.workspace).id;
  if (scopesOf(r.body?.scope).includes(REQUEST_SCOPE)) return typeof named === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(named) ? named : session.creds.workspace.id;
  const w = END_WORDS[act];
  if (session.fixed) {
    throw new CliError("insufficient_scope", w.needs, "auth",
      `Nothing was sent. ${w.page}: ${runPage(id)}. Or unset RIGHTNOW_TOKEN and run \`rightnow login --request --json\`, or set a token from a sign-in made that way.`);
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
function endRefused(e: unknown, id: string, act: keyof typeof END_WORDS): unknown {
  if (e instanceof CliError && mayHaveReached(e, `/optimizations/${id}/${act}`)) return endUnknown(id, act, e.data);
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
function endUnknown(id: string, act: keyof typeof END_WORDS, data?: Record<string, unknown>): CliError {
  const read = nextStep(["run"], { name: "id", value: id });
  const page = act === "stop" ? `If it still runs, stop it on its page: ${runPage(id)}` : `If it still waits to start, withdraw it on its page: ${runPage(id)}`;
  return Object.assign(
    new CliError("answer_lost", `The ${act} may have reached RightNow, but its answer did not come back whole.`, "network", `Read the run first: ${nextLine(read, true)}. ${page}`, { next: [read], ...(data ? { data } : {}) }),
    { person: `See where it stands first: ${nextLine(read)}\n${page}` },
  );
}

/**
 * The run a stop or a withdraw answers with: RightNow's run read, a JSON object with its state. Anything else (an empty
 * 200 a middlebox made, a page) is no answer of RightNow's: the act may or may not have reached it (endUnknown).
 */
function endAnswer(id: string, act: keyof typeof END_WORDS, body: unknown): Record<string, unknown> {
  if (body !== null && typeof body === "object" && !Array.isArray(body) && typeof (body as { state?: unknown }).state === "string") return body as Record<string, unknown>;
  throw endUnknown(id, act);
}

const ORDER_PARAMS: Command["params"] = [
  { name: "model", type: "string", positional: true, required: true, description: "The Hugging Face model, as org/name." },
  { name: "gpu", type: "string", required: true, description: "The GPU type the kit is for, as rightnow catalog names it (b200), or here: this machine's GPU type and count, as rightnow doctor reads them. Up to four candidates, comma separated (b200,h200, or b200:1,h200:2 with each count): RightNow answers each with its fit, and proposes the best fit." },
  { name: "count", type: "number", description: "How many GPUs of that type. Needed unless each --gpu entry carries its own count." },
  { name: "target-ms", type: "number", description: `The target, with --at-load: the ms a token a user should see (0.1 to ${TARGET_MS_MAX}). An input and a stop rule, never a promise.` },
  { name: "at-load", type: "number", description: "With --target-ms: at how many requests at once (1 to 256)." },
  { name: "yours-today", type: "string", description: "The file rightnow bench wrote with --out, sent as Yours today: the person's own numbers, measured with their yes. Never called stock and never used for a price." },
  { name: "today-gpu", type: "string", description: "With --yours-today: the GPUs it was measured on, as kind:count (default: the first --gpu)." },
  { name: "today-engine", type: "string", description: "With --yours-today: the engine it was measured on, as rightnow detect reads it (data.engine). It goes with Yours today alone, never into the kit's engine." },
  { name: "today-engine-version", type: "string", description: "With --yours-today: that engine's version, as rightnow detect reads it (data.engine_version)." },
  { name: "preference", type: "string", description: "What to make faster first (default speed_per_user): one of the preferences rightnow catalog lists. RightNow refuses one it does not offer, and nothing is asked." },
  { name: "engine", type: "string", description: "The serving engine the kit is for, only if the person names one (vllm). Without it RightNow picks." },
  { name: "engine-version", type: "string", description: "That engine's version, only with --engine." },
  WORKSPACE_PARAM,
];

function orderAsk(p: Parsed, extra: readonly string[] = []) {
  only(p, ["gpu", "count", "preference", "engine", "engine-version", "workspace", "target-ms", "at-load", "yours-today", "today-gpu", "today-engine", "today-engine-version", ...extra]);
  const model = positional(p, 1, "model");
  if (model.length > 193 || !isModelId(model)) throw usage("That is not a Hugging Face model name.", "Give it as org/name, as on its Hugging Face page.");
  const gpuArg = req(p, "gpu", "the GPU type, such as b200");
  const countArg = num(p, "count", 1, MAX_GPUS);
  if (countArg !== undefined && !Number.isInteger(countArg)) throw usage("--count takes a whole number of GPUs.");
  if (countArg === undefined && !gpuArg.includes(":")) throw usage("--count is required: how many GPUs of that type, such as --count 1.");
  const preference = str(p, "preference") ?? "speed_per_user";
  if (!PREFERENCE_WORD.test(preference)) throw usage("--preference takes one word that rightnow catalog lists, such as speed_per_user.");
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
  const ask = oneJobAsk(p, gpuArg, countArg, todayEngine, todayVersion);
  const gpu = ask.candidates[0]!.gpu_kind;
  const count = ask.candidates[0]!.gpu_count;
  if (!GPU_KIND.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
  const body = orderBody({ hf_repo: model, preference, ...(engine ? { engine } : {}), ...(engineVersion ? { engine_version: engineVersion } : {}) }, ask);
  // What the order takes besides the GPU, as it was read: the preference when not the default, the engine and its
  // version, and the workspace pin, which guards the order as it guarded the check.
  const kept = { preference: preference === "speed_per_user" ? undefined : preference, engine, "engine-version": engineVersion, workspace: pinOf(p) ?? undefined };
  // The same ask again, every flag as it was read, for check's next: following it orders the body this check sent. Yours
  // today goes by its full path, with the engine it was measured on, so the line runs from any folder and over MCP.
  const yoursToday = str(p, "yours-today");
  const today = ask.yoursToday !== null ? { "today-engine": todayEngine, "today-engine-version": todayVersion } : {};
  const again = { ...askFlags(ask, yoursToday !== undefined ? resolve(pathArg(yoursToday)) : undefined), ...today, ...kept };
  return { model, gpu, count, preference, body, ask, again, kept };
}

/**
 * A refusal of a one-job ask, said for that ask (one-job.ts oneJobClosed). RightNow's own code for a target or several
 * GPU types it does not take in one run (one_job_closed) is said as RightNow's answer, with nothing to run in its place:
 * the CLI never hands on a narrower ask than the one the person approved.
 */
function closedFor(e: unknown, ask: ReturnType<typeof oneJobAsk>): unknown {
  const out = oneJobClosed(e, ask.oneJob, "");
  if (!(out instanceof CliError) || out.code !== "one_job_closed") return out;
  return new CliError("one_job_closed", out.message, out.exit, ONE_JOB_CLOSED_HINT);
}

/** What a one_job_closed refusal hands on: the answer itself, with no line that asks again. */
export const ONE_JOB_CLOSED_HINT = "Nothing was asked. Show the person this answer. The same ask gets the same answer.";

/** The console's page that starts a new run, with this model filled in. */
export const newRunPage = (model: string): string => `${NEW_RUN_PAGE}?model=${model}`;

/** A run whose price is set on its run page goes on from the console, as a person reads it: one line, one page. */
const goOnLine = (model: string): string => `Next: continue this run at ${newRunPage(model)}`;

/**
 * The one line a person reads after a reason RightNow named for a run it does not start: what stops it, and that nothing
 * was asked. The reason is RightNow's own closed word, said in the CLI's words (one-job.ts notYetWords).
 */
export function notYetSay(word: string | null): string {
  const why = word !== null && word !== "unknown" ? `: ${notYetWords(word)}` : "";
  return `RightNow does not start this run${why}. Nothing was asked.`;
}

/**
 * The one next step of a check after a reason RightNow named for a run it does not start, as a person reads it, by that
 * reason (one-job.ts notYetNext): the check with another GPU type (a reason about the GPUs or the load), or with a smaller
 * size of the model (over_size). Any other reason has no next step: the same ask gets the same answer. `flags` is the
 * ask's own preference, engine and workspace pin, kept on a check line. A line for a person only: it holds placeholders.
 */
export function notYetStep(word: string, model: string, flags: Record<string, string | undefined> = {}): string | null {
  const kind = notYetNext(word);
  if (kind === "gpu") return `Next: check another GPU type rightnow catalog lists: ${nextLine(nextStep(["check"], { name: "model", value: model }, { gpu: "<kind>", count: "<n>", ...flags }))}`;
  if (kind === "size") return `Next: check a smaller size of the model: ${nextLine(nextStep(["check"], { name: "model", value: "<smaller model>" }, { gpu: "<kind>", count: "<n>", ...flags }))}`;
  return null;
}

/**
 * A check of a model that already has an open order (409 request_open_exists): the check's own words, with that order
 * to follow as its next, by the one wait line every run that exists is followed with, or the runs list when RightNow
 * does not name it. data.order_id stays as it came.
 */
function openOrderOnCheck(e: unknown): unknown {
  if (!(e instanceof CliError) || e.code !== "request_open_exists") return e;
  const raw = e.data?.order_id;
  const id = typeof raw === "string" && ID.test(raw) ? raw : null;
  const follow = id !== null ? runUntilDone(id) : nextStep(["runs"], null);
  const out = new CliError("request_open_exists", "A run for this model is open.", "refused",
    id !== null ? `Nothing was asked. Follow that run: ${nextLine(follow, true)}.` : "Nothing was asked. Find that run with rightnow runs --json.",
    { next: [follow], ...(e.data ? { data: e.data } : {}) });
  return Object.assign(out, { person: `${id !== null ? "Follow it with" : "Find it with"}: ${nextLine(follow)}` });
}

/**
 * An order ask for a model that already has an open order (409 request_open_exists, such as a retry from a new sign-in
 * after a lost answer): that order is the one to follow, as next, never a second ask (S2). The runs list when
 * RightNow does not name it. The refusal's own words and data stay as they came.
 */
function openOrderOnAsk(e: unknown): unknown {
  if (!(e instanceof CliError) || e.code !== "request_open_exists") return e;
  const raw = e.data?.order_id;
  const id = typeof raw === "string" && ID.test(raw) ? raw : null;
  const follow = id !== null ? runUntilDone(id) : nextStep(["runs"], null);
  // The hint names the same line as next: the wait for the end, never a wait for one move, also once the runs list
  // finds the run when RightNow does not name it.
  const hint = id !== null ? `Nothing was asked. Follow that run: ${nextLine(follow, true)}.`
    : `Nothing was asked. Find that run with ${nextLine(follow, true)} and follow it with rightnow run <id> --wait --until done --json.`;
  const out = new CliError(e.code, e.message, e.exit, hint, { next: [follow], ...(e.data ? { data: e.data } : {}) });
  return Object.assign(out, { person: `${id !== null ? "Follow it with" : "Find it with"}: ${nextLine(follow)}` });
}

// ---- what an ask would get, asked without asking (POST /check, 2.2.0): the same decision the order ask makes, with
// nothing stored. Every member is checked as closed words, ids and whole numbers. The figure is an estimate: the run's
// page shows the one the owner pays.
const REACH = ["quote_at_once", "quote_by_hand", "cannot_run", "not_yet"] as const;
const REACH_WORDS: Readonly<Record<(typeof REACH)[number], string>> = {
  quote_at_once: "ready to start",
  quote_by_hand: "its price is set on its run page",
  cannot_run: "no run can take it",
  not_yet: "does not start (reason below)",
};
export const ESTIMATE_TEXT = "An estimate. The run's page shows the figure the owner pays.";

export interface CheckData {
  model: string | null;
  gpu: string | null;
  count: number | null;
  reach: (typeof REACH)[number] | "unknown";
  why: (typeof CANNOT_RUN_WHY)[number] | "unknown" | null;
  declined_reason: (typeof DECLINED_REASONS)[number] | "unknown" | null;
  unquoted: (typeof UNQUOTED)[number] | "unknown" | null;
  gain_state: (typeof GAIN_STATES)[number] | "unknown" | null;
  step: Step;
  /** The reason RightNow names for a run it does not start (reach not_yet), as one of its closed words: present when sent. */
  not_yet?: (typeof NOT_YET)[number] | "unknown" | null;
  /** At most: the most the run can cost, in cents, as RightNow sent it (one-job.ts atMostCents). Absent when it named none. */
  at_most_cents?: number;
  /** Why no figure is set, as RightNow's closed word, and the time the run ends by: each present when RightNow says it. */
  unpriced?: string;
  ends_by?: string;
  /** The open order this workspace already holds for the model, a checked run id: present when RightNow sends it. */
  open_order_id?: string | null;
  /**
   * Whether RightNow starts runs on the console's one screen for this workspace (2.6.17), its Start address there (a
   * Start address only, no query), and its yes that the model is public with no credential: each present when sent.
   */
  start_open?: boolean;
  start_url?: string | null;
  model_public?: boolean;
}

const cents = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const orNull = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" | null => (v === null || v === undefined ? null : word(v, list));

/** The run's own price in the check's quote, for a check that names no hold: never handed on but as At most. */
const runPrice = (b: Record<string, unknown>): number | null => cents(obj(b.quote).run_cents);

export function readCheck(b: Record<string, unknown>): CheckData {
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
    ...(b.open_order_id !== undefined ? { open_order_id: typeof b.open_order_id === "string" && ID.test(b.open_order_id) ? b.open_order_id : null } : {}),
    ...(typeof b.start_open === "boolean" ? { start_open: b.start_open } : {}),
    ...(b.start_url !== undefined ? { start_url: startUrlOf(b.start_url) } : {}),
    ...(typeof b.model_public === "boolean" ? { model_public: b.model_public } : {}),
  };
}

/**
 * A check's reach as a person reads it: a run RightNow does not start says so, with its reason on its own line below
 * (`notYet`: every GPU type asked has a reason), else the road's word and why no run takes it.
 */
function reachWords(c: CheckData, notYet: boolean): string {
  if (notYet || c.reach === "not_yet") return REACH_WORDS.not_yet;
  const why = c.why !== null && c.why !== "unknown" ? ` (${CANNOT_RUN_WORDS[c.why]})` : "";
  // No run takes it, for no reason it names: the catalog lists the GPU types a run can be asked on.
  if (c.reach === "cannot_run" && why === "") return `${REACH_WORDS.cannot_run}: rightnow catalog lists the GPU types a run can be asked on`;
  return `${c.reach === "unknown" ? "unknown" : REACH_WORDS[c.reach]}${why}`;
}

/**
 * A check as a person reads it: the marked line, the rows, then `extra` (each GPU type, and At most), and last the open run
 * this model already has, when RightNow names one. A run RightNow does not start (`notYet`) reads under the neutral mark:
 * its reason is RightNow's answer, never a failure of the check.
 */
function checkText(c: CheckData, asked: { model: string; candidates: readonly Candidate[]; target: Target | null }, notYet: boolean, extra: readonly string[] = []): string {
  // The step an order would take next: no order exists yet, so it reads as what follows once ordered, and a check no
  // run can take (or that does not start) names none.
  const noRun = notYet || c.reach === "cannot_run" || c.reach === "not_yet" || c.step?.code === "cannot_run";
  const step = c.step && !noRun ? stepLine(c.step) : null;
  return [
    `${c.reach === "cannot_run" ? marks().failed : notYet || c.reach === "not_yet" ? marks().going : marks().done} Checked ${asked.model} on ${candidateWords(asked.candidates)}. Nothing was asked or stored.`,
    ...rows([
      // What was asked about, in the run's own words: the target is an input and a stop rule.
      ["target", asked.target ? targetWords(asked.target) : null],
      ["reach", reachWords(c, notYet)],
      ["gain", c.gain_state === "measured" ? "measured on this model" : null],
      ["once ordered", step === null ? null : step.replace(/^\s*next step: /, "")],
    ]),
    ...extra,
    ...(c.open_order_id ? [`This model already has an open run. Follow it with: ${nextLine(runUntilDone(c.open_order_id))}`] : []),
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
  if (typeof b.id !== "string" || !ID.test(b.id)) throw new CliError("server", "RightNow's answer to the ask was not complete.", "network", writeLast("Check with rightnow runs --json whether the run was stored before you run it again."));
  const opt = <T extends string>(v: unknown, list: readonly T[]) => (v === undefined || v === null ? null : word(v, list));
  return {
    id: b.id,
    state: word(b.state, ORDER_STATES),
    unquoted: opt(b.unquoted, UNQUOTED),
    gain_state: opt(b.gain_state, GAIN_STATES),
    waiting_on: waitingOn(b.waiting_on),
    link: orderPage(b.pay_url, b.id),
    step: readStep(b.step),
    run_url: orderPage(b.run_url, b.id),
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

/** The largest packed trace RightNow takes in one upload: its edge refuses a body over 4.5 MB before any code runs. */
export const TRACE_MAX_PACKED = 4_500_000;

/** The largest trace RightNow takes in one upload once unpacked (24 MiB): its route refuses a bigger body. */
export const TRACE_MAX_UNPACKED = 25_165_824;

/** The hint of an upload refused for its size, by how the trace was made: a log is imported again, a window made again. */
function traceSmaller(source: Trace["source"]): string {
  if (source === "import") return "Nothing was sent. Cut the request log to fewer hours, run rightnow trace import <shorter log> --out <new file> --json, and upload that file.";
  return `Nothing was sent. Run the same rightnow trace ${source} line with fewer --seconds and a new --out, and upload that file.`;
}

/** How to make a trace that fits one upload, by how this one was made. */
function shorterTrace(source: Trace["source"]): string {
  if (source === "record") return "record a shorter window (fewer --seconds) into a new file";
  if (source === "metrics") return "watch a shorter window (fewer --seconds) into a new file";
  return "import a shorter window of the request log into a new file";
}

/** The exact body trace upload sends for a trace (the checked trace as compact JSON), and its gzip. */
function uploadBody(t: Trace): { body: Buffer; gz: Uint8Array } {
  const body = Buffer.from(JSON.stringify(t), "utf8");
  return { body, gz: Bun.gzipSync(body) };
}

/** How a trace's upload measures against what RightNow takes in one upload: its size unpacked and packed, and the limits. */
export interface UploadSize {
  bytes: number;
  gzip_bytes: number;
  max_bytes: number;
  max_gzip_bytes: number;
  /** true when it will not fit one upload: over max_gzip_bytes packed, or over max_bytes unpacked. */
  too_big: boolean;
}

export function uploadSize(t: Trace): UploadSize {
  const { body, gz } = uploadBody(t);
  return { bytes: body.length, gzip_bytes: gz.length, max_bytes: TRACE_MAX_UNPACKED, max_gzip_bytes: TRACE_MAX_PACKED, too_big: body.length > TRACE_MAX_UNPACKED || gz.length > TRACE_MAX_PACKED };
}

/**
 * Said up front by trace import, record and check, when the trace will not fit one upload. Empty when it fits. The way
 * to a shorter one follows how the trace was made (`source`): a recording records a shorter window.
 */
export function uploadSizeText(u: UploadSize, source: Trace["source"]): string {
  if (!u.too_big) return "";
  return `\n  It will not fit one upload: ${fmt(u.bytes)} bytes unpacked and ${fmt(u.gzip_bytes)} packed, and RightNow takes at most 24 MiB unpacked and 4.5 MB packed. Keep fewer rows: ${shorterTrace(source)}.`;
}

export interface RunRow {
  id: string;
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
  buyer_stopped?: true;
  run_cancelled?: true;
  kit_not_taken?: true;
}

/**
 * How a run ended, as RightNow's own closed facts, each present only when it holds:
 * - buyer_stopped: the buyer's Stop ended it. The run host says so in its own last event (events: source host, step
 *   host_ended, action buyer_stopped), whatever else was stored of the end, or the order's hold settled as a stop
 *   (stop_settle.reason stopped), or the order read's own end says `stopped`, where the read carries it.
 * - run_cancelled: the buyer cancelled it before it started (the order's own run_cancelled, or its end
 *   `run_cancelled`), where the read carries it.
 * - kit_not_taken: the order read's end `kit_not_taken`: its result was read and no kit is sold for it, so no payment
 *   is asked and no kit comes, whatever its state and kit_state still read.
 * A result's end `cancelled` alone is no proof of either: RightNow stores it for its own cancel too.
 */
function endFacts(b: Record<string, unknown>): { buyer_stopped?: true; run_cancelled?: true; kit_not_taken?: true } {
  const stopped = objects(b.events).some((e) => e.source === "host" && e.step === "host_ended" && e.action === "buyer_stopped") || obj(b.stop_settle).reason === "stopped" || b.end === "stopped";
  return {
    ...(stopped ? { buyer_stopped: true as const } : {}),
    ...(b.run_cancelled === true || b.end === "run_cancelled" ? { run_cancelled: true as const } : {}),
    ...(b.end === "kit_not_taken" ? { kit_not_taken: true as const } : {}),
  };
}

function runRow(x: Record<string, unknown>): RunRow | null {
  if (typeof x.id !== "string" || !ID.test(x.id)) return null;
  const step = readStep(x.step);
  return {
    id: x.id,
    model: s(x.model, 120),
    gpu_name: s(x.gpu_name, 64),
    gpu_count: n(x.gpu_count),
    engine: s(x.engine, 16),
    engine_version: s(x.engine_version, 40),
    state: stateNow(word(x.state, STATES), step),
    kit_state: kitNow(word(x.kit_state, KIT_STATES), step),
    waiting_on: waitingOn(x.waiting_on),
    step,
    created_utc: s(x.created_utc, 24),
    ...endFacts(x),
  };
}

/**
 * A run's state as its newest verify says it: a run that once verified whose newest verify measured below RightNow's
 * numbers, or failed (its step check_below), reads confirmed, never verified. Every other state as RightNow sent it.
 */
function stateNow(state: (typeof STATES)[number] | "unknown", step: Step): (typeof STATES)[number] | "unknown" {
  return state === "verified" && step?.code === "check_below" ? "confirmed" : state;
}

/**
 * A kit's state as its step says it: a run whose step is pull_kit has a kit to pull (its payment cleared and no lock
 * holds it), so it reads ready, whatever the older kit_state word says. Every other kit state as RightNow sent it.
 */
function kitNow<T extends string>(state: T, step: Step): T | "ready" {
  return step?.code === "pull_kit" ? "ready" : state;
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
    end: maybe(obj(r.end).result, RUN_ENDS),
    ...(typeof r.identical_on_tested === "boolean" ? { identical_on_tested: r.identical_on_tested } : {}),
    ...(best !== null ? { best } : {}),
    ...(typeof r.driver_version === "string" && DRIVER_VERSION.test(r.driver_version) ? { driver_version: r.driver_version } : {}),
  };
}

/** A person's sign-in lines on stderr, painted on a real terminal only (core/style.ts). */
const toPerson = (io: Io, lines: readonly string[]): void => io.err(paintLines(lines.join("\n"), colourOn(io.tty?.err === true)));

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
 * from an older rightnow. null when ours is up to date, or the file there is not ours.
 */
export function agentSkillLine(here: { from: string | null } | null = skillInPlace()): string | null {
  const line = nextLine(nextStep(["setup", "agent"], null));
  if (here === null) return line;
  return here.from !== null && skillOlder(here.from) ? `its skill is from ${here.from}: ${line}` : null;
}

/** A sign-in that finished, in a terminal: the workspace it is in, the skill for Claude Code when it needs one, then the runs. */
const signedInText = (workspace: string): string => [`${marks().done} Signed in to ${workspace}`, ...rows([["Claude Code", agentSkillLine()]]), NEXT_RUNS()].join("\n");

/**
 * A sign-in that waited and is still not approved, in a terminal: its block is already on stderr above. It names the
 * step that has not happened yet (the Allow, the code's approval), never a refusal.
 */
const notYet = (same: "code" | "page", again: Next): string =>
  `${marks().going} ${same === "page" ? "Authorize not pressed yet" : "Code not authorized yet"}: the next login picks up the same ${same}\nThen run: ${nextLine(again)}`;

/** Over MCP, the seconds a login's poll leaves before the call's end, so its last token call ends in time. */
const POLL_MARGIN_S = 5;

/**
 * The call that finishes a pending sign-in: the same code, with --new kept when this sign-in replaces a working one.
 * With `device`, the wait for a code shown on a machine that could open a browser (--device, or a browser that could
 * not start): --device keeps that call on this very code, so a browser that starts working later never replaces a code
 * the person is typing. `workspace` is login's --workspace: the wait checks the same pin (S1).
 */
function loginAgain(renew: boolean, request = false, device = false, workspace: string | null = null): Next {
  const n = nextStep(["login"], null, { device: device || undefined, wait: "90", new: renew || undefined, request: request || undefined, workspace: workspace ?? undefined });
  return { ...n, arguments: { ...(device ? { device: true } : {}), wait: MCP_CALL_WAIT_S, ...(renew ? { new: true } : {}), ...(request ? { request: true } : {}), ...(workspace !== null ? { workspace } : {}) } };
}

/**
 * The sign-in to start again after one ended (turned down, expired, allowed in another workspace): the same --new,
 * --request and --workspace as the call that started it, so the owner is asked for the same permission once and the
 * sign-in lands in the same workspace (rules 5 and 6).
 */
interface Retry {
  next: Next;
  request: boolean;
  workspace: string | null;
}

const retryOf = (renew: boolean, request: boolean, workspace: string | null): Retry =>
  ({ next: nextStep(["login"], null, { new: renew || undefined, request: request || undefined, workspace: workspace ?? undefined }), request, workspace });

/** The code sign-in of the same scope and workspace, as a person types it: the browser block's way out (rule 5). */
const deviceLine = (retry: Retry): string =>
  nextLine(nextStep(["login"], null, { device: true, request: retry.request || undefined, workspace: retry.workspace ?? undefined }));

/** The line that tries the browser sign-in again, as a person types it: what a code shown as a fallback names. */
const browserAgain = (renew: boolean, request: boolean, workspace: string | null = null): string => nextLine(retryOf(renew, request, workspace).next);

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
      const slug = slugOf(r.body);
      return slug === null ? "workspace_unverified" : slug === pin ? null : "other_workspace";
    } catch {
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
async function watchBrowser(base: string, env: Env, scope: SignInScope, waitS: number, again: Next, io: Io, deviceFlag: boolean, before: string | null, link: string, retry: Retry): Promise<Result> {
  const end = callEnd(io);
  const deadline = Math.min(Date.now() + waitS * 1000, end ?? Infinity);
  const page = requestIdOf(link);
  /** The record of the page this call watches, or null when the record is gone or names anything else. */
  const own = (): BrowserPending | null => {
    const r = store.readPending(env);
    return r !== null && "method" in r && r.link === link ? r : null;
  };
  const record = own();
  // The page this call came to watch is already gone: its answer is the sign-in saved, or none. Never a code instead.
  if (record === null || !stillWaits(record, env)) return pageGone(base, env, scope, again, io, end, before, page);
  // A person: the page already open (checked like every block, so never a page off the site), and the wait. With no
  // wait, the pending answer shows the same block on stdout.
  if (!io.json && waitS > 0) toPerson(io, browserLines(approveInBrowser(record.link, base, again).link, waitS, true, deviceLine(retry)));
  for (;;) {
    const r = own();
    if (r === null) return pageGone(base, env, scope, again, io, end, before, page);
    if (r.outcome) {
      store.clearPending(env);
      throw browserError(r.outcome, again, retry);
    }
    if (keeperGone(r)) {
      // The keeper may have written its answer, or saved its sign-in, in the moment the look took: that is read first.
      const now = own();
      if (now === null) return pageGone(base, env, scope, again, io, end, before, page);
      if (now.outcome) {
        store.clearPending(env);
        throw browserError(now.outcome, again, retry);
      }
      // The keeper is gone and left no answer: the sign-in failed, and its record goes.
      store.clearPending(env);
      throw new CliError("server", "The sign-in ended without signing in.", "network", `Run the sign-in again: ${nextLine(again)}.`);
    }
    if (Date.now() >= deadline) {
      // The same pending answer again: the keeper keeps waiting its own window.
      return browserPendingResult(base, env, r, again, io, false, waitS > 0);
    }
    await Bun.sleep(Math.min(500, Math.max(1, deadline - Date.now())));
    if (io.signal?.aborted) {
      return browserPendingResult(base, env, r, again, io, false, waitS > 0);
    }
    void deviceFlag;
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
async function pageGone(base: string, env: Env, scope: SignInScope, again: Next, io: Io, end: number | null, before: string | null, page: string | null): Promise<Result> {
  const againHint = `Run the sign-in again: ${nextLine(again)}.`;
  const creds = page === null ? null : await store.readRedeemed(page, env);
  if (creds && creds.api === base) {
    if (scope === REQUEST_SCOPE) await byEnd(end, (signal) => holdsOrderScope(base, creds, signal, againHint), again, io.signal);
    const already = before !== null && creds.refresh_token === before;
    return { command: "login", data: { state: "signed_in", already, workspace: creds.workspace, expires_utc: creds.expires_utc }, text: signedInText(creds.workspace.name) };
  }
  throw new CliError("server", "The sign-in ended without signing in.", "network", againHint);
}

/**
 * The `--json` answer (and the human block) of a browser sign-in that still waits: method browser, no code to type. A
 * person reads the block once: on stdout, or on stderr above when this call `waited` on it.
 */
function browserPendingResult(base: string, env: Env, r: BrowserPending, again: Next, io: Io, fresh: boolean, waited = false): Result {
  const next: Next = { ...again, arguments: { ...again.arguments, wait: 50 } };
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
  const human = approveInBrowser(r.link, base, next);
  if (io.json) return { command: "login", data, human, next: [next] };
  const text = waited ? notYet("page", next) : [...approveLines(human.link, null), `Then run: ${nextLine(next)}`].join("\n");
  return { command: "login", data, text, next: [next] };
}

/**
 * The browser flow in this process (or, with --json, in a detached keeper): bind, push, open, wait, exchange. Only a
 * start that fails (BrowserNotStarted: the push, the bind, the keeper) is the caller's to map to the device flow; once
 * the listener holds, a denial, an expiry or a failed exchange is an answer, not a fallback. With `pin` (login
 * --workspace) the keeper is handed the same pin, and the pair is checked against it before it is saved (pinAdmit). The
 * request lives as long as this listener waits (60 to 600 s), so the console's page ends with it (S10).
 */
async function runBrowser(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, renew: boolean, request: boolean, deviceFlag: boolean, noBrowser: boolean, before: string | null, pin: string | null = null): Promise<Result> {
  const who = label ?? defaultLabel(process.platform, process.arch, env);
  const retry = retryOf(renew, request, pin);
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
      return watchBrowser(base, env, scope, waitS, again, io, deviceFlag, before, d.link, retry);
    }
    return started;
  }
  const waitClamped = requestWindow(waitS > 0 ? waitS : REQUEST_WINDOW_S);
  let bw: BrowserWait;
  const quiet = askingRightNow(io);
  try {
    bw = await startBrowser(base, env, scope, who, Date.now(), undefined, nextLine(retry.next), { windowS: waitClamped, admit: pinAdmit(base, pin), workspace: pin });
  } catch (e) {
    throw new BrowserNotStarted(e);
  } finally {
    quiet();
  }
  if (!io.json) toPerson(io, browserLines(bw.link, waitClamped, !noBrowser, deviceLine(retry)));
  if (!noBrowser) openBrowser(bw.link, base, env);
  const bounded = Math.min(waitClamped, end === null ? waitClamped : Math.max(0, end - Date.now() - POLL_MARGIN_S));
  const timer = setTimeout(() => {
    bw.close();
  }, bounded * 1000);
  try {
    const creds = await bw.wait();
    clearTimeout(timer);
    if (!io.json) return { command: "login", data: { state: "signed_in", already: false, workspace: creds.workspace, expires_utc: creds.expires_utc }, text: signedInText(creds.workspace.name) };
    return { command: "login", data: { state: "signed_in", already: false, workspace: creds.workspace, expires_utc: creds.expires_utc } };
  } catch (e) {
    clearTimeout(timer);
    if (e instanceof BrowserEnded) throw browserError(e.outcome, again, retry);
    throw e;
  }
}

/**
 * The CliError of a browser wait that ended without a sign-in. A turn-down and an expiry name the sign-in to start
 * again (`retry`) with the same --request and --workspace, in the hint, the human block and next (S10); one
 * allowed in another workspace names it too (session.ts refusedPair). Any other end names the wait line `again`.
 */
function browserError(outcome: BrowserOutcome, again: Next, retry: Retry): CliError {
  const ws = retry.workspace ?? undefined;
  if (outcome === "access_denied") return endedSignIn("access_denied", "The sign-in was turned down in the browser.", retry.request, ws, retry.next);
  if (outcome === "expired") return endedSignIn("code_expired", "The sign-in expired before it was authorized.", retry.request, ws, retry.next, signIn(retry.request, ws));
  if (outcome === "other_workspace" || outcome === "workspace_unverified") return refusedPair(outcome, retry.next);
  return new CliError("server", "The sign-in ended without signing in.", "network", `Run the sign-in again: ${nextLine(again)}.`);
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
    if (r !== null && "method" in r && r.api === base && r.scope === scope && samePin(r, pin) && r.pid !== process.pid && !keeperGone(r)) {
      return browserPendingResult(base, env, r, loginAgain(false, scope === REQUEST_SCOPE, false, pin), io, true);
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
async function runDevice(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, why: "device_flag" | "no_browser" | "fallback", renew: boolean, request: boolean, pin: string | null = null): Promise<Result> {
  try {
    return await deviceOnce(base, env, scope, label, waitS, again, io, end, why, renew, request, pin);
  } catch (e) {
    // The code was spent by a sign-in on this machine whose CLI stopped hard before its save: its record is gone, so a
    // new code starts at once, said in one plain line. Once only.
    if (!spentHere(e)) throw e;
    if (!io.json) toPerson(io, [`${marks().going} The last code was used by a sign-in that did not finish here, so here is a new code.`]);
    return deviceOnce(base, env, scope, label, waitS, again, io, end, why, renew, request, pin);
  }
}

async function deviceOnce(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, why: "device_flag" | "no_browser" | "fallback", renew: boolean, request: boolean, pin: string | null): Promise<Result> {
  // A code this machine already holds is picked up with no call; a new one is asked of RightNow, said first.
  const quiet = pendingHere(base, env, Date.now(), scope, pin) === null ? askingRightNow(io) : () => {};
  let started: Awaited<ReturnType<typeof start>>;
  try {
    started = await byEnd(end, () => start(base, env, label, undefined, scope, why, pin), again, io.signal);
  } finally {
    quiet();
  }
  const pd = started.pending;
  const retry = pd.why === "fallback" ? browserAgain(renew, request, pin) : null;
  // login --workspace: an approved pair is checked against the pin before it is saved (S1).
  const pinned = { admit: pinAdmit(base, pin), workspace: pin };
  // A new code shown as a fallback under --json (and over MCP) is answered at once, whatever the wait: the person must
  // see it before anything waits on it. A code already shown is waited on for the seconds asked.
  const waitFor = retry !== null && started.fresh && io.json ? 0 : waitS;
  // A person: the block and the wait on stderr. With no wait, the pending answer shows the same block on stdout.
  if (!io.json && waitFor > 0) toPerson(io, [...codeLines(pd, retry), `${marks().going} Waiting up to ${waitFor} s for the owner to press Authorize...`]);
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
    const text = waitFor > 0 ? notYet("code", again) : [...codeLines(pd, retry), `Then run: ${nextLine(again)}`].join("\n");
    return { command: "login", data, text, next };
  }
  return { command: "login", data: { state: "signed_in", already: false, workspace: r.creds.workspace, expires_utc: r.creds.expires_utc }, text: signedInText(r.creds.workspace.name) };
}

/** A scope word as the CLI hands it on: lower-case letters, digits and . _ : - only, so no server sentence passes. */
const SCOPE_WORD = /^[a-z][a-z0-9_.:-]{0,63}$/;

/** The scopes of a sign-in, each once, from the space-separated list /me answers. Anything else is dropped. */
export function scopesOf(v: unknown): string[] {
  if (typeof v !== "string") return [];
  return [...new Set(v.slice(0, 1024).split(/\s+/).filter((w) => SCOPE_WORD.test(w)))].slice(0, 16);
}

/** The workspace this machine is signed in to, when its saved sign-in still works here; null when it does not. */
async function signedIn(base: string, signal?: AbortSignal): Promise<{ session: Session; workspace: { id: string | null; name: string | null }; scopes: string[] } | null> {
  const creds = await store.read();
  if (!creds || creds.api !== base) return null;
  try {
    const session = await current();
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me", ...(signal ? { signal } : {}) });
    const ws = obj(r.body?.workspace);
    return { session, workspace: { id: s(ws.id, 64), name: s(ws.name, 120) }, scopes: scopesOf(r.body?.scope) };
  } catch (e) {
    if (e instanceof CliError && e.exit === "auth") return null;
    throw e;
  }
}

/** One run as `rightnow run` hands it on: the members named here, as closed words and numbers. */
export interface RunData {
  id: string;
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
  /** The run's next step, or null from an API that does not say (2.2.0). */
  step: Step;
  /** The run's page as the API named it (run_url), read back to RightNow's own site only (2.2.0). */
  run_url: string;
  /** Why the order was withdrawn by the workspace, or null (2.2.0). */
  withdrawn_reason: (typeof WITHDRAWN_REASONS)[number] | "unknown" | null;
  /** The purchase terms the order was placed under (2026-12-05.5), or null when RightNow does not say. */
  terms_version: string | null;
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

/** GET /optimizations/{id}, read member by member. `signal` cancels the read (a wait that gave up on it). */
export async function readRun(session: Session, id: string, o: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<RunData> {
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}`, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(o.signal ? { signal: o.signal } : {}) });
  return runFrom(id, r.body ?? {});
}

/** A run read as the API answers it (GET /optimizations/{id}, and the withdraw's answer): only the members named here. */
function runFrom(id: string, b: Record<string, unknown>): RunData {
  const order = obj(b.order);
  const trace = b.trace === null || b.trace === undefined ? null : obj(b.trace);
  const step = readStep(b.step);
  const d: RunData = {
    id,
    order: { gpu_vendor: s(order.gpu_vendor, 8), gpu_name: s(order.gpu_name, 64), gpu_count: n(order.gpu_count), engine: s(order.engine, 16), engine_version: s(order.engine_version, 40) },
    state: stateNow(word(b.state, STATES), step),
    kit_state: kitNow(word(b.kit_state, KIT_STATES), step),
    waiting_on: waitingOn(b.waiting_on),
    held_at: utcTime(b.held_at),
    trace: trace ? { accepted: trace.accepted === true, rows: n(trace.rows) } : null,
    result: runResult(b.result),
    // The run's newest kit is the one its step names: a pull_kit step reads it ready too.
    kit: typeof obj(b.kit).kit_id === "string" && ID.test(obj(b.kit).kit_id as string) ? { kit_id: obj(b.kit).kit_id as string, state: kitNow(word(obj(b.kit).state, KIT_STATES), step) } : null,
    step,
    run_url: orderPage(b.run_url, id),
    withdrawn_reason: maybe(b.withdrawn_reason, WITHDRAWN_REASONS),
    declined_reason: maybe(b.declined_reason, DECLINED_REASONS),
    terms_version: typeof b.terms_version === "string" && TERMS_VERSION.test(b.terms_version) ? b.terms_version : null,
    ...endFacts(b),
    ...withOneJob(b),
  };
  return { ...d, under_review: underReview(d) };
}

function withOneJob(b: Record<string, unknown>): { one_job?: RunOneJob } {
  const j = readRunOneJob(b);
  return j === null ? {} : { one_job: j };
}

/**
 * The run's detail (GET /optimizations/{id}/detail): its one-job members (target, best fit, fit table, cost, kits per GPU
 * type) and the run as its page shows it (`live`, optimization-run-live.v1: run-live.ts readRunLive) when RightNow sends
 * them. A run the live view says was cancelled before it started, or stopped, reads so (run_cancelled, buyer_stopped),
 * so it ends as that end, never as failed. Read beside the run read only where a person or an agent reads the whole run,
 * never on every poll. A detail that does not answer leaves the run read as it is.
 */
export async function withDetail(session: Session, d: RunData): Promise<RunData> {
  try {
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${d.id}/detail`, timeoutMs: 15_000 });
    return detailOf(d, r.body ?? {});
  } catch {
    return d;
  }
}

/** A run read with what its detail adds: its one-job members and its live view, each only when it reads. */
export function detailOf(d: RunData, body: Record<string, unknown>): RunData {
  const one = body.one_job;
  const j = typeof one === "object" && one !== null && !Array.isArray(one) ? readRunOneJob(one as Record<string, unknown>) : null;
  const live = readRunLive(body.live);
  const end = liveEnd(live);
  return {
    ...d,
    ...(j !== null ? { one_job: j } : {}),
    ...(live !== null ? { live } : {}),
    ...(end === "cancelled" ? { run_cancelled: true as const } : end === "stopped" ? { buyer_stopped: true as const } : {}),
  };
}

/** A GPU type or name as letters and digits alone: "NVIDIA B200" and "b200" read b200, "RTX PRO 6000" and "rtx-pro-6000" the same. */
const gpuKey = (s: string): string => s.toLowerCase().replace(/^(?:nvidia|amd)\s+/, "").replace(/[^a-z0-9]/g, "");

/**
 * --gpu on kit pull: a GPU type this run made a kit for (its detail's kits, else its own GPU), or a refusal. The type is
 * matched whole, never as a part of another: h20 is not h200, and b20 is not b200.
 */
async function kitFor(session: Session, id: string, gpu: string): Promise<void> {
  const run = await withDetail(session, await readRun(session, id));
  const kinds = run.one_job?.kits.map((k) => k.gpu_kind) ?? [];
  const own = run.order.gpu_name;
  if (kinds.length ? kinds.includes(gpu) : own !== null && gpuKey(own) !== "" && gpuKey(own) === gpuKey(gpu)) return;
  const have = kinds.length ? kinds.join(", ") : run.order.gpu_name ?? "its own GPU";
  throw new CliError("kit_not_offered", `This run has no kit for ${gpu}. Its kit is for ${have}.`, "refused", `Pull the kit it has: rightnow kit pull ${id}`);
}

/**
 * The step that takes the kit, when it is ready or its payment clears. On a machine that serves kits (`here`: Linux
 * with a GPU) the pull delivers a paid kit once its payment clears: it is the pull into ~/rightnow/RUN, and it answers
 * payment_not_cleared until then. Anywhere else a clearing payment has no step of its own: the machine cannot serve the
 * kit, so the step is the until-done wait, which keeps waiting while the payment clears, ends exit 0 once the kit is
 * ready and names the deploy then, or ends exit 6 at its time limit.
 */
function pullNext(d: RunData, here = true): Next[] {
  const pullable = d.kit_state === "ready" || d.kit_state === "payment_pending";
  if (!pullable) return [];
  if (d.kit_state === "payment_pending" && !here) return [runUntilDone(d.id)];
  return [here ? nextStep(["kit", "pull"], { name: "id", value: d.id }, { dir: runFolder(d.id) }) : nextStep(["deploy"], { name: "id", value: d.id })];
}

/** How a person reads the step that takes a ready kit on a machine that cannot serve one. */
export const ON_GPU_MACHINE = "Run this on the Linux machine with the GPUs:";

/** The console's page that starts a new optimization. */
export const NEW_RUN_PAGE = `${OPTIMIZATIONS_PAGE}/new`;

/** After a sign-in, in a terminal: the runs come next. */
const NEXT_RUNS = () => `Next: ${nextLine(nextStep(["runs"], null))}`;

/**
 * After `runs`, in a terminal: take the newest run whose kit is ready, else read the newest run whose kit's payment
 * clears (its read says when it opens), else read the newest run, else start one in the console. Newest by created_utc
 * when the server gives it, else the server's own order. A ready kit is pulled on a machine that serves kits (`here`),
 * and anywhere else it is the deploy, a step for the Linux machine with the GPUs, as `rightnow run` says it.
 */
export function runsNext(items: readonly RunRow[], here = true): string {
  if (items.length === 0) return `Next: start one on ${NEW_RUN_PAGE}`;
  const newest = [...items].sort(newestFirst);
  const ready = newest.find((x) => x.kit_state === "ready");
  if (ready) {
    return here ? `Next: ${personLine(nextStep(["kit", "pull"], { name: "id", value: ready.id }, { dir: runFolder(ready.id) }))}`
      : `${ON_GPU_MACHINE} ${personLine(nextStep(["deploy"], { name: "id", value: ready.id }))}`;
  }
  const read = newest.find((x) => x.kit_state === "payment_pending") ?? newest[0]!;
  return `Next: ${personLine(nextStep(["run"], { name: "id", value: read.id }))}`;
}

/** Newest first by created_utc when the server gives it; rows without one keep the server's order, after the rest. */
const newestFirst = (a: RunRow, b: RunRow): number => (b.created_utc ?? "").localeCompare(a.created_utc ?? "");

// Who a waiting run in the list waits on, in a word that fits its State cell.
const ROW_WAITING: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none">, string>> = { quote: "price", review: "review", payment: "pay", start: "GPU" };

/**
 * `rightnow runs` as a person reads it: newest first, each row led by its mark (done, the person's step, failed, or
 * the plain mark for one still going or one that ended with no gain, so paintLines colours the row by it), the GPU as
 * its kind, the state with what a waiting run waits on, the kit only where it says something, and when the run was
 * asked. data.items keeps the server's own order and words.
 *
 * `width` is the terminal's, given only when stdout is one: a pipe, a file, --json and MCP give none and get every row
 * whole. On a terminal narrower than the rows, it tries in turn: the whole table, then without Created, then the model
 * cut in the middle (its org/ part and its tail kept, never under RUNS_MODEL_FLOOR characters). If a row still does not
 * fit, each run becomes a card of two lines. A run id is never shortened, so it can always be copied whole.
 */
export function runsTable(items: readonly RunRow[], width?: number): string {
  const m = marks();
  const newest = [...items].sort(newestFirst);
  const ended = (x: RunRow) => x.state === "no_gain" || x.state === "failed" || endedKind(x) !== null;
  const mark = (x: RunRow): string => {
    // No gain, and a run that ended before a result, are ends with an outcome, not failures: they stay plain, and only
    // a failed run is red.
    if (x.state === "no_gain" || endedKind(x) !== null) return m.going;
    if (x.state === "failed") return m.failed;
    // The API's step decides, as unpaid() does for one run; an API that names no step falls back to waiting_on. The
    // person's step comes before done, as on `rightnow run`: a ready kit whose newer kit waits on a payment is theirs.
    const code = x.step && x.step.code !== "unknown" ? x.step.code : null;
    const person = x.kit_not_taken !== true && (code !== null ? OWNER_PRESSES.includes(code) : x.waiting_on === "payment" || (x.state === "confirmed" && x.kit_state === "locked"));
    if (person) return m.wait;
    return x.kit_state === "ready" || x.state === "verified" ? m.done : m.going;
  };
  const state = (x: RunRow): string => {
    const kind = endedKind(x);
    if (kind !== null) return ENDED_WORDS[kind];
    // A cell of the table: "no gain" stays short there, and the run's own block leads with "no gain confirmed".
    return x.state === "waiting" && x.waiting_on !== null && x.waiting_on !== "none" && x.waiting_on !== "unknown" ? `waiting: ${ROW_WAITING[x.waiting_on]}` : x.state.replace(/_/g, " ");
  };
  const kit = (x: RunRow): string | null =>
    x.kit_state === "ready" ? "ready" : x.kit_state === "payment_pending" ? "clearing" : ended(x) || x.kit_not_taken === true ? "none" : x.kit_state === "locked" ? null : "unknown";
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
  const whole = drawn(null, true);
  if (width === undefined || fitsWidth(whole, width)) return whole;
  const lean = drawn(null, false);
  if (fitsWidth(lean, width)) return lean;
  const longest = Math.max(0, ...newest.map((x) => x.model?.length ?? 0));
  for (let cut = longest - 1; cut >= RUNS_MODEL_FLOOR; cut--) {
    const t = drawn(cut, false);
    if (fitsWidth(t, width)) return t;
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
        return [head, `    ${[modelCut(x.model, room - restWidth, ell), ...rest].join("  ")}`];
      }
      const lines: string[] = [];
      for (const piece of [...(x.model === null ? [] : [modelCut(x.model, Math.max(RUNS_CARD_MODEL_FLOOR, room), ell)]), ...rest]) {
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
function endByPerson(io: Io, id: string): void {
  const host = hostLabel(process.env) !== null;
  // Any AI_AGENT counts, whatever its length: agentShell reads only a sane one, and a person never sets it.
  const agent = io.json || io.entry === "mcp" || agentShell() || host || (process.env.AI_AGENT ?? "") !== "";
  const terminal = io.entry === "shell" && process.stdin.isTTY === true && io.tty?.err === true;
  if (!agent && terminal) return;
  const link = runPage(id);
  const e = new CliError("end_needs_person", "Only the person withdraws a run, so nothing was sent.", "refused",
    END_NEEDS_PERSON_HINT, { human: { action: "end_run", run: id, link, say: `Press Withdraw on the run's page, ${link}, if you want it never to start. This cannot be undone.`, wait_command: nextLine(runUntilDone(id), true) } });
  // The person's own line (output.ts personHint): never in --json or over MCP, where the hint stays as it is.
  const person = host ? END_IN_HOST_TERMINAL : !agent && process.platform === "win32" ? END_IN_GIT_BASH : null;
  throw person !== null ? Object.assign(e, { person }) : e;
}

/**
 * A stop, for every caller: RightNow takes no stop from a terminal (it refuses each one), so a run is stopped on its run
 * page only, by the person. Nothing is read, asked or sent: the answer is the run page as the person's step, as an agent's
 * stop gets it, with the one wait line that follows the run. Its words are the code's own, a stop's and a withdraw's alike.
 */
function stopOnPage(id: string): CliError {
  const link = runPage(id);
  return new CliError("end_needs_person", "A run is stopped on its run page only, so nothing was sent.", "refused", END_NEEDS_PERSON_HINT, {
    human: { action: "end_run", run: id, link, say: `Press Stop run on the run's page, ${link}, if you want it to end now. It stops before its end, and this cannot be undone.`, wait_command: nextLine(runUntilDone(id), true) },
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
async function withdrawAsked(session: Session, id: string, io: Io): Promise<Result | null> {
  const signal = AbortSignal.timeout(6_000);
  const d = await readRun(session, id, { signal }).catch(() => null);
  if (d !== null && d.state !== "waiting" && d.state !== "unknown") {
    const ended = d.state === "failed" || d.state === "no_gain" || endedKind(d) !== null;
    const hint = toError(409, { error: { code: "request_not_open" } }, `/optimizations/${id}/withdraw`, "POST").hint;
    throw new CliError("request_not_open", `The run ${id} ${ended ? "already ended" : "has started"}: ${stateWords(d)}. Nothing was sent.`, "refused", hint);
  }
  const list = await authed<{ items?: unknown }>(session, { method: "GET", path: "/optimizations", signal }).catch(() => null);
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
async function answeredYes(question: string): Promise<boolean> {
  const { createInterface } = await import("node:readline");
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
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
    rl.close();
  }
}

/**
 * A run whose gain is confirmed and whose kit is not paid yet: the person pays on the run's page. RightNow answers
 * confirmed with a locked kit for that state alone (a run past it reads payment_pending or ready).
 */
// An order that waits on its payment before it runs (waiting_on payment), or a measured kit still locked.
/**
 * The pay block of a run read: a quoted order not yet measuring starts once paid, a confirmed run's kit opens once paid.
 * Its link is the run's page as the run read named it (run_url, checked by orderPage), so a run of another workspace
 * than the person's default opens in its own. `wait` is the one wait line next names beside it.
 */
const payFor = (d: RunData, wait?: Next) => pay(d.id, d.run_url, d.state === "waiting", pressOf(d.step), wait);

/**
 * Which press of the owner's a step asks for: Start, funds added to the balance first, the payment of a paid kit that is
 * shut sorted out (kit_locked: never a payment asked again), else a payment.
 */
const pressOf = (st: Step | null | undefined): OwnerPress =>
  st?.code === "start_run" ? "start" : st?.code === "add_funds" ? "funds" : st?.code === "kit_locked" ? "sort" : "pay";

// The steps where the owner's press on the run's page comes next. The API's step decides (settling is RightNow's to
// settle, with nothing to pay); only an API that names no step falls back to the older waiting_on word.
// buy_kit (2.6.2): a run paid with its own hold, its hold settled, waits on the kit's own payment on the run's page.
// add_funds: the owner adds funds to the balance before the run's price is set, a press only they take, as paying is.
const OWNER_PRESSES: readonly string[] = ["pay_run", "start_run", "add_funds", "kit_locked", "buy_kit"];
export const unpaid = (d: RunData) => {
  // A result no kit is sold for asks no payment, whatever its state and kit_state still read.
  if (d.kit_not_taken === true) return false;
  const step = d.step ?? null;
  return step !== null && step.code !== "unknown"
    ? OWNER_PRESSES.includes(step.code)
    : d.waiting_on === "payment" || (d.state === "confirmed" && d.kit_state === "locked");
};

/** A run that ended with no gain, under the terms of 2026-12-05: there is no kit, and the payment stays as credit. */
export const NO_GAIN_TEXT = "No gain confirmed, so there is no kit. Your payment stays as credit.";
/** The same end under terms the CLI does not know the words of: the run page says what happens to the payment. */
export const NO_GAIN_TEXT_PAGE = "No gain confirmed, so there is no kit. The run page says what happens to your payment.";

/** The purchase terms an order was placed under, as RightNow names them (2026-12-05.5), or null when it does not say. */
const TERMS_VERSION = /^\d{4}-\d{2}-\d{2}\.\d{1,3}$/;

/** Whether a run's order was placed under the terms of 2026-12-05 (any of its versions), the terms that keep credit. */
const creditTerms = (d: { terms_version?: string | null } | null | undefined): boolean => (d?.terms_version ?? null)?.startsWith("2026-12-05.") === true;

/**
 * What a run with no gain says: why, as its live view names it (run-live.ts noGainWords: no faster version passed the
 * checks, our side cut it short, or nothing was tested), when a detail read brought one and `why` is not said already,
 * then the payment in the words of the terms its order was placed under. Every version of 2026-12-05 keeps the payment as
 * credit. Any other version, and a run that names none, reads the run page's own words, so the CLI never states a rule
 * the order's terms may not hold. With no live view it says no reason: the CLI never guesses that stock was fastest.
 */
export function noGainText(d: { terms_version?: string | null; live?: RunLive | null }, why = true): string {
  if (!why || !d.live) return creditTerms(d) ? NO_GAIN_TEXT : NO_GAIN_TEXT_PAGE;
  return `No gain confirmed. ${noGainWords(d.live.no_gain_why)} There is no kit. ${creditTerms(d) ? "Your payment stays as credit." : "The run page says what happens to your payment."}`;
}
/** A paid run RightNow could not complete (result.end failed_ours): after our own retries the payment returns to the balance once. */
export const FAILED_TEXT = "The run did not finish, so there is no kit. Your payment went back to your balance.";
/** The same end under any other terms, or none named: the run page says what happens to the payment. */
export const FAILED_TEXT_PAGE = "The run did not finish, so there is no kit. The run page says what happens to your payment.";

/** What a paid run RightNow could not complete says about the payment, by the same rule as noGainText. */
export function failedText(d: { terms_version?: string | null } | null): string {
  return creditTerms(d) ? FAILED_TEXT : FAILED_TEXT_PAGE;
}
/**
 * Any other run that ended without a kit (cancelled, or an end this CLI does not know): the terms promise credit only for
 * no gain and for a paid run RightNow could not complete, so the CLI states no credit it cannot see.
 */
export const ENDED_TEXT = "The run ended without a kit. Its run page says why.";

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
  quote_ended: "It ended before it was paid, so nothing was charged. To start it again, run rightnow login --request and have the workspace owner authorize it, then run the same rightnow optimize line.",
  withdrawn: "Withdrawn before it started, so it never runs and nothing is charged for it.",
  declined: "RightNow declined it and charged nothing. rightnow check shows what it takes.",
  stopped: "Stopped before its end, so there is no kit. Its run page says what was charged and what went back to your balance.",
  cancelled: "Cancelled before it started, so there is no kit. Its run page says what went back to your balance.",
  ended: ENDED_TEXT,
};

/**
 * What an end says under the run's block, read by a sign-in that is `fixed` (RIGHTNOW_TOKEN) or not. A quote that ended
 * names the new sign-in that may ask again, which login refuses while RIGHTNOW_TOKEN is set: for such a token the way on
 * is to unset it or set a token from that sign-in, as the ask's own refusal says (orderEnded).
 */
const endedSay = (kind: EndedKind, fixed: boolean): string =>
  kind === "quote_ended" && fixed
    ? "It ended before it was paid, so nothing was charged. To start it again, unset RIGHTNOW_TOKEN and run rightnow login --request, or set a token from a sign-in made that way, then run the same rightnow optimize line."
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
  cannot_run: "none: no run can take it. rightnow catalog lists the GPU types a run can be asked on",
  pay_run: "the owner pays on the run's page",
  start_run: "press Start on the run's page; your credit pays it",
  quote_ended: "it ended before it was paid: to start it again, the owner authorizes a new sign-in (rightnow login --request), then run the same optimize line",
  in_review: "RightNow reviews this run before it starts; nothing is charged until it starts",
  queued: "the run waits for its GPUs",
  held: "paused on our side",
  measuring: "the run measures",
  settling: "RightNow settles the result",
  kit_clearing: "the kit opens once its payment clears",
  kit_locked: "the kit is paid and shut: sort out its payment on the run's page",
  buy_kit: "buy the kit on the run's page",
  pull_kit: "pull the kit",
  verify_kit: "check, warm and verify the kit on your GPUs",
  check_below: "read the last verify's numbers and tell the person",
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
  const until = st.until_utc ? ` until ${st.until_utc.slice(0, 10)} ${st.until_utc.slice(11, 16)} UTC` : "";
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
  const kind = endedKind(d);
  if (kind === "withdrawn" && d.withdrawn_reason !== null && d.withdrawn_reason !== "unknown") return `withdrawn (${WITHDRAWN_WORDS[d.withdrawn_reason]})`;
  if (kind === "declined" && d.declined_reason !== null && d.declined_reason !== "unknown") return `declined (${DECLINED_WORDS[d.declined_reason]})`;
  if (kind !== null) return ENDED_WORDS[kind];
  return d.state === "no_gain" ? "no gain confirmed" : d.state.replace(/_/g, " ");
};

/**
 * The mark a run's line starts with, so one colour means one thing: failed on a run that failed, done on a settled one,
 * the person's step on one only they can move, else the plain mark. A withdrawal is the person's own act and no gain is
 * an end with an outcome: neither is a failure, so both stay plain.
 */
function runMark(d: RunData, m: MarkSet): string {
  if (endedKind(d) !== null || d.state === "no_gain" || underReview(d)) return m.going;
  if (d.state === "failed") return m.failed;
  // The person's step comes before done: a ready kit whose newer kit waits on their payment is still theirs to move. An
  // order that ended with no kit is settled, never done.
  return unpaid(d) ? m.wait : settled(d) && !endedStep(d) ? m.done : m.going;
}

/** The kit as a word or two: ready, clearing (paid), none on a run that ended, not ready, or unknown. */
function kitWords(d: RunData): string {
  if (d.kit_state === "ready") return "ready";
  if (d.kit_state === "payment_pending") return "clearing";
  if (d.state === "no_gain" || d.state === "failed" || endedKind(d) !== null || d.kit_not_taken === true) return "none";
  return d.kit_state === "locked" ? "not ready" : "unknown";
}

/**
 * The Next line after a run whose kit is ready to pull, or null. On a machine that cannot serve a kit it is a stated
 * step for the Linux machine with the GPUs: "Run this on the Linux machine with the GPUs: rightnow deploy RUN".
 */
function pullLine(d: RunData, here = true): string | null {
  const next = pullNext(d, here);
  if (d.kit_state !== "ready" || unpaid(d) || underReview(d) || !next.length) return null;
  return here ? `Next: ${personLine(next[0]!)}` : `${ON_GPU_MACHINE} ${personLine(next[0]!)}`;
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
  const held = d.step?.code === "held" || d.waiting_on === "review" || d.held_at !== null;
  const r = d.result;
  const result = d.state === "provisional" || d.state === "confirmed" || d.state === "verified"
    || (r !== null && (r.headline !== null || r.rows.length > 0 || r.grade !== null || r.end !== null || r.best !== undefined));
  return held && result;
}

/**
 * The outputs row of a run's result: identical on the tested requests only when RightNow says so (result.identical_on_tested
 * true) on an exact grade, a tiny difference on a tiny grade, and nothing otherwise. Only of a run whose result reads
 * confirmed or verified, never of one under review, and never from a try, a provisional row or the live view.
 */
export function outputsWords(d: RunData): string | null {
  const r = d.result;
  if (r === null || underReview(d) || (d.state !== "confirmed" && d.state !== "verified")) return null;
  if (r.grade === "tiny") return OUTPUTS_TINY;
  return r.grade === "exact" && r.identical_on_tested === true ? OUTPUTS_IDENTICAL : null;
}

/**
 * A run as a person reads it: the run's page first (unless a wait already said it), one marked line
 * (the state, padded to the rows' value column, then the GPUs and the engine), then aligned rows that each say
 * something. The payment is asked once, by the Your step block emit adds after it. A pair of rates comes only from the
 * result's best, on the gain's own basis (bestRows), and the outputs only as the result says them (outputsWords). A
 * result under review says so, and no gain, kit or outputs. The terms' sentence for a run that ended without a kit
 * comes last, in the words for the sign-in that reads it (`fixed`: a RIGHTNOW_TOKEN).
 */
function runBlock(d: RunData, view = true, here = true, fixed = false): string {
  const kind = endedKind(d);
  // The run as its page shows it, once a detail read brought it: what it does now or how it ended, the tries, the best
  // beside stock and the target, and the money. Never a step code: those stay in --json.
  const live = d.live ?? null;
  const review = underReview(d);
  const outputs = outputsWords(d);
  // A pair of rates only from the result's best, on the gain's own basis; the live view's best says its gain alone.
  const rated = d.result?.best ?? null;
  const liveLines = live !== null ? runLiveLines(live, { best: rated, outputs, review }) : [];
  const ended = d.state === "no_gain" || d.state === "failed" || kind !== null;
  const person = unpaid(d);
  const pull = pullLine(d, here) !== null;
  const m = marks();
  // The GPUs and the engine, each only once RightNow has set it: never a lone "?" for a part not picked yet.
  const machine = [
    d.order.gpu_count !== null && d.order.gpu_name !== null ? `${d.order.gpu_count}x ${gpuWords(d.order.gpu_name)}` : null,
    d.order.engine !== null ? `${d.order.engine} ${d.order.engine_version ?? ""}`.trim() : null,
    // The driver the run measured on, once RightNow read it on the run's machine: a kit is judged against it.
    d.result?.driver_version ? `driver ${d.result.driver_version}` : null,
  ].filter((x): x is string => x !== null).join(", ");
  const st = d.step && d.step.code !== "unknown" ? d.step : null;
  const step = st ? stepLine(st) : null;
  const job = d.one_job ? runOneJobLines(d.one_job) : null;
  // A result under review names no kit, no gain and no fit that meets a target: its money and its target stay.
  const oneJob = job !== null && review ? { rows: job.rows.filter(([k]) => !k.startsWith("kit ") && k !== "best fit"), table: null } : job;
  // A step the state or the end's own sentence already says (the order ended, its quote ended, no kit, the kit is
  // verified, or a result under review, which its marked line says: its held step or its review).
  const quietStep = st !== null && ((ended && (st.code === "ended" || st.code === "quote_ended" || st.code === "no_kit")) || st.code === "done"
    || (review && (st.code === "held" || st.code === "in_review")));
  // The person's step comes in its own block, and a ready kit's pull on the Next line: neither is said again here.
  const until = person && st?.until_utc ? `${st.until_utc.slice(0, 10)} ${st.until_utc.slice(11, 16)} UTC` : null;
  const clearingNext = d.kit_state === "payment_pending" ? pullNext(d, here)[0] ?? null : null;
  const kit = clearingNext !== null ? here ? `paid, the payment is clearing: ${personLine(clearingNext)} downloads it once it clears`
    : `paid, the payment is clearing: ${personLine(clearingNext)} ends once it clears`
    : withdrawn(d) || declined(d) || review || (d.kit_state === "locked" && !ended && d.kit_not_taken !== true) ? null : kitWords(d);
  const pairs: [string, string | null][] = [
    // With no live view, the result's best: stock beside ours on the gain's own basis. The headline's two rates are
    // never a pair here: they are not on that basis, and can disagree with the gain. The live view says its own.
    ...(live === null && !review ? bestRows(rated, true, ended) : []),
    // The outputs, as the result says them, said in the live view's rows when there is one.
    ["outputs", live === null ? outputs : null],
    ["kit", kit],
    ["waiting on", !person && !review && st === null && d.waiting_on && d.waiting_on !== "none" && d.waiting_on !== "unknown" && d.waiting_on !== "payment" ? WAITING_WORDS[d.waiting_on] : null],
    // The person's own step stays named here (Start, the kit's payment, buying the kit): the Your step block below
    // says only "pay", which is the step's own words for pay_run alone.
    // A newest verify below RightNow's numbers (check_below) is said beside the pull: the kit is there, and its numbers
    // here are the person's to read.
    ["next step", (person && st?.code === "pay_run") || (pull && st?.code !== "check_below") || quietStep || step === null ? null : step.replace(/^\s*next step: /, "")],
    [review ? "under review since" : "paused since", d.held_at ? `${d.held_at.slice(0, 10)} ${d.held_at.slice(11, 16)} UTC` : null],
    [byWord(st?.code), until],
    ["trace", d.trace ? `${d.trace.accepted ? "accepted" : "not accepted"}, ${fmt(d.trace.rows ?? 0)} rows` : null],
    ...(oneJob ? oneJob.rows : []),
  ];
  // One value column for the marked line and the rows: the keys are padded so the rows' values start where the
  // machine does (two spaces in, the key, three spaces), and never left of it.
  const head = `${runMark(d, m)} ${stateWords(d)}`;
  const width = Math.max(head.length - 3, ...pairs.filter(([, v]) => v !== null && v !== "").map(([k]) => k.length));
  const kept = withIdenticalMeans(rows(pairs.map(([k, v]) => [k.padEnd(width), v] as const)));
  // An end the live view says already (stopped, or cancelled before it started), with what was charged and what came
  // back, is not said twice; nor is why a run found no gain.
  const endSaid = live !== null && kind !== null && liveEnd(live) === kind;
  return [
    ...(view ? [`View the run at ${d.run_url}`] : []),
    machine === "" ? head : `${kept.length ? head.padEnd(2 + width + 3) : `${head}  `}${machine}`,
    ...liveLines,
    ...kept,
    // The one job's fit table, one GPU type a line: the numbers under their heads.
    ...(oneJob?.table ? ["", ...table(oneJob.table.head, oneJob.table.rows).split("\n").map((l) => `  ${l}`)] : []),
    ...(review ? [] : d.state === "no_gain" ? [noGainText(d, live?.result !== "no_gain")] : kind !== null ? (endSaid ? [] : [endedSay(kind, fixed)])
      : d.kit_not_taken === true ? [KIT_NOT_TAKEN_TEXT]
      : d.state === "failed" ? [d.result?.end === "failed_ours" ? failedText(d) : ENDED_TEXT] : []),
  ].join("\n");
}

/** The row that says by when the owner's press is due, in that press's word. */
const byWord = (code: string | undefined): string => (code === "start_run" ? "start by" : code === "add_funds" ? "add funds by" : "pay by");

/** `rightnow run`: the run's block, then the step that takes a ready kit as the one Next line. */
function runText(d: RunData, here = true, fixed = false): string {
  const pull = pullLine(d, here);
  return pull ? `${runBlock(d, true, here, fixed)}\n${pull}` : runBlock(d, true, here, fixed);
}

function runResultOf(d: RunData, text: string, here = true): Result {
  // An unpaid kit: the person pays on the run's page, and the agent waits on the run until it is done, the one wait
  // that both human.wait_command and next name. A plain read names no new sign-in for a quote that ended: only the wait
  // on the agent's own run does (askAgainNext), so an agent that reads an old run never starts a sign-in the person did
  // not ask for.
  const next = unpaid(d) ? [runUntilDone(d.id)] : pullNext(d, here);
  return { command: "run", data: d, text, ...(unpaid(d) ? { human: payFor(d) } : {}), ...(next.length ? { next } : {}) };
}

/**
 * The step after a quote that ended before it was paid: the same ask is refused from the sign-in that made it (it stored
 * its one order), so the next step is a sign-in that may ask again, which the workspace owner authorizes. Nothing for any
 * other run, nor for a RIGHTNOW_TOKEN (`fixed`), which login refuses while it is set.
 */
function askAgainNext(d: RunData, fixed: boolean): Next[] {
  return endedKind(d) === "quote_ended" && !fixed ? [nextStep(["login"], null, { request: true })] : [];
}

/** Whether an order's answer names the owner's payment (or Start) as its next step: its step, else its waiting_on. */
function ownerPaysNext(o: OrderData): boolean {
  const step = o.step !== null && o.step.code !== "unknown" ? o.step : null;
  return step !== null ? step.code === "pay_run" || step.code === "start_run" || step.code === "add_funds" : o.waiting_on === "payment";
}

/** Whether `url` is a run page RightNow named (orderPage kept it), not the CLI's own fallback address for the run. */
const named = (url: string, id: string): boolean => url !== runPage(id);

/**
 * An order's answer with what its run read says now: who it waits on, its step, and its page when the read names one. Its ask-time words (state, unquoted, gain_state, why, declined_reason) stay as RightNow answered them.
 */
function orderNow(o: OrderData, d: RunData): OrderData {
  const page = named(d.run_url, o.id) ? d.run_url : null;
  return { ...o, waiting_on: d.waiting_on, step: d.step, ...(page ? { link: page, run_url: page } : {}) };
}

/** An order as its run read names it, when no answer of the ask is at hand: requested while it waits on its quote, else quoted. */
function orderFromRun(d: RunData): OrderData {
  const quoting = d.state === "waiting" && (d.waiting_on === "quote" || d.step?.code === "quote_by_hand" || d.step?.code === "add_funds");
  return { id: d.id, state: quoting ? "requested" : "quoted", unquoted: null, gain_state: null, waiting_on: d.waiting_on,
    link: d.run_url, step: d.step, run_url: d.run_url, why: null, declined_reason: d.declined_reason };
}

/**
 * An order over with no kit to come: it ended (withdrawn, declined, stopped or cancelled: state failed), it found no
 * gain, or its step ends it (its quote lapsed, no run takes it, it ended). Nothing on RightNow's side moves it any more.
 */
const overNoKit = (d: RunData): boolean => (d.state === "no_gain" || d.state === "failed" || endedStep(d) || endedKind(d) !== null) && d.kit_state !== "ready";

/**
 * The scope refusal of an ask whose order, the one this sign-in stored, is over with no kit to come (`d`, its run read
 * now). RightNow keeps the first answer of an ask for good and a sign-in stores one order, so asking again from this
 * sign-in only gives that order back, never a new one: the one way on is a sign-in the owner approves to ask again. The
 * ended order is named (data.order_id, and its page in the hint) for the person to see. A RIGHTNOW_TOKEN cannot sign in
 * again in place (login refuses while it is set), so its way on is a new token, as the scope refusal of such a token says.
 */
export function orderEnded(d: RunData, fixed: boolean): CliError {
  const way = fixed
    ? "Unset RIGHTNOW_TOKEN and run `rightnow login --request --json`, or set a token from a sign-in made that way."
    : "To ask again, ask the person first. Then run `rightnow login --request --json` and show them its human block: the workspace owner authorizes a sign-in that may ask. Then run the same command again.";
  return new CliError("insufficient_scope", `This sign-in's one run, ${d.id}, has ended with no kit to come, so this sign-in may not ask again.`, "auth",
    `Nothing new was asked. Show the person the ended run: ${d.run_url}. ${way}`,
    { data: { order_id: d.id, run_state: d.state }, ...(fixed ? {} : { next: [nextStep(["login"], null, { request: true })] }) });
}

/**
 * An order this ask made before, handed on as it stands now (`d`, its run read): RightNow gave back the first answer
 * and the run has moved on since, or it refused the ask for its scope and named this sign-in's own order
 * (data.order_id). Nothing new was asked, and no second approval is needed. The run's own block and pay block, as
 * `rightnow run` gives them, under one line that says so, and the one wait line while it still moves (the pull once its
 * kit is ready). data is the order (`stored`, the answer RightNow gave back, else read from the run) as it stands now,
 * with already_asked and the run's own state word (run_state).
 */
function askedBefore(d: RunData, model: string, here: boolean, stored?: OrderData): Result {
  const over = settled(d) || endedStep(d);
  const person = unpaid(d);
  const next = person || !over ? [runUntilDone(d.id)] : pullNext(d, here);
  const pull = pullLine(d, here);
  // A step only the person takes comes alone, after the block (emit adds it): no second "next" line beside it.
  const tail = pull !== null ? [pull] : person || over ? [] : [`Next: ${nextLine(runWatch(d.id))}`];
  const order = stored ? orderNow(stored, d) : orderFromRun(d);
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

/**
 * Reads the check until it names a run, `capS` seconds at most, on `clock` (a test's stand-in, else the real one). The
 * first read is the caller's, at 0; this reads every RUN_POLL_MS after it. A read RightNow did not answer (retrySafe)
 * waits the time RightNow asked (Retry-After, up to START_RETRY_AFTER_MAX_MS), else twice the last pause up to
 * START_PAUSE_MAX_MS; any other refusal ends the wait as itself. The time left is read again on every wake, so no read
 * goes out at or past the limit: a 1 s wait reads only the caller's read at 0.
 */
export async function startWait(o: { capS: number; clock?: WaitClock; signal?: AbortSignal; read: (signal?: AbortSignal) => Promise<CheckData> }): Promise<StartWaitEnd> {
  const clock = o.clock ?? realClock;
  const tick = monoOf(clock);
  const start = tick();
  const left = () => o.capS * 1000 - (tick() - start);
  let pause = RUN_POLL_MS;
  while (left() > 0) {
    await clock.sleep(Math.min(pause, left()), o.signal);
    if (o.signal?.aborted) return { stopped: true };
    if (left() <= 0) break;
    try {
      const c = await o.read(o.signal);
      if (c.open_order_id) return { id: c.open_order_id };
      pause = RUN_POLL_MS;
    } catch (e) {
      if (o.signal?.aborted) return { stopped: true };
      // A refusal that will not change ends the wait as itself; only a read RightNow could not answer waits on.
      if (!(e instanceof CliError) || !retrySafe(e.code)) throw e;
      const asked = typeof e.data?.retry_after_s === "number" && e.data.retry_after_s > 0 ? Math.min(e.data.retry_after_s * 1000, START_RETRY_AFTER_MAX_MS) : null;
      pause = asked ?? Math.min(pause * 2, START_PAUSE_MAX_MS);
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
export function startLink(base: string, c: Pick<CheckData, "model" | "gpu" | "count" | "model_public"> | null, target: Target | null): string {
  const q = new URLSearchParams();
  if (c !== null && c.model_public === true && c.model !== null) q.set("model", c.model);
  if (target !== null) {
    q.set("ms", String(target.value));
    q.set("at", String(target.at_load));
  }
  if (c !== null && c.gpu !== null && c.count !== null) {
    q.set("gpu", c.gpu);
    q.set("n", String(c.count));
  }
  const s = q.toString();
  return s === "" ? base : `${base}?${s}`;
}

/** The run the person started on the Start page, as the order command hands it on: its block, its next step. */
function startedRun(d: RunData, model: string, here: boolean): Result {
  const over = settled(d) || endedStep(d);
  const person = unpaid(d);
  const next = person || !over ? [runUntilDone(d.id)] : pullNext(d, here);
  const pull = pullLine(d, here);
  const tail = pull !== null ? [pull] : person || over ? [] : [`Next: ${nextLine(runUntilDone(d.id))}`];
  return {
    command: "optimize",
    data: { ...orderFromRun(d), started_on_start_page: true, run_state: d.state },
    text: [`View the run at ${d.run_url}`, `${marks().done} The run for ${model} started on the Start page: ${d.id}.`, runBlock(d, false, here), ...tail].join("\n"),
    ...(person ? { human: payFor(d) } : {}),
    ...(next.length ? { next } : {}),
  };
}

/**
 * The order ask while RightNow's Start is open (2.6.17, POST /optimizations answered start_open: nothing was stored).
 * The run starts on the workspace's Start page, so the person gets that page filled in with what the check confirmed
 * (startLink), in one human block (start_run), and the agent gets the same ask with --wait as its one next step. A
 * model that already has an open run is that run, never a second: it is said as an open run, since the CLI cannot know
 * it came from Start (it may be older, or wait on its payment). With `wait`, the check is read again every few seconds
 * until it names a run, which is the one the person started (started_on_start_page), handed on; or the time runs out
 * (exit 7) or Ctrl-C stops the wait (exit 130), with the same wait as next. A read RightNow does not answer (the
 * network, a busy RightNow: retrySafe) waits on, for the time RightNow asked (up to an hour) or twice the last pause up
 * to a minute (startWait); any other refusal (signed out, forbidden, closed) will not change, so it ends the wait as that
 * error. Before the wait the person's step goes out once: as text at a terminal, as the run_waits_on_person event
 * (action start_run) to an agent. Without an address RightNow named, the refusal stands as it came.
 */
async function startHandoff(o: {
  session: Session; io: Io; model: string; body: Record<string, unknown>; target: Target | null;
  again: Record<string, string | undefined>; here: boolean; refusal: CliError; wait: boolean; timeoutS: number | undefined;
}): Promise<Result> {
  const check = async (signal?: AbortSignal): Promise<CheckData | null> => {
    try {
      const r = await authed<Record<string, unknown>>(o.session, { method: "POST", path: "/check", body: o.body, ...(signal ? { signal } : {}) });
      return readCheck(r.body ?? {});
    } catch {
      return null;
    }
  };
  const found = async (id: string, started: boolean): Promise<Result> => {
    const d = await readRun(o.session, id).catch(() => null);
    if (d !== null) return started ? startedRun(d, o.model, o.here) : askedBefore(d, o.model, o.here);
    const said = started ? `The run for ${o.model} started on the Start page: ${id}.` : `This model already has an open run: ${id}. No second run was made.`;
    return { command: "optimize", data: { id, ...(started ? { started_on_start_page: true } : { already_asked: true }) }, text: `${marks().done} ${said}\nNext: ${nextLine(runUntilDone(id))}`, next: [runUntilDone(id)] };
  };
  const first = await check();
  if (first?.open_order_id) return found(first.open_order_id, false);
  const named = startUrlOf(o.refusal.data?.start_url);
  const base = first?.start_url ?? named;
  if (base === null || base === undefined) throw o.refusal;
  const link = startLink(base, first, o.target);
  const waitLine = nextStep(["optimize"], { name: "model", value: o.model }, { ...o.again, wait: true, ...(o.timeoutS !== undefined ? { timeout: String(o.timeoutS) } : {}) });
  const human: Human = { action: "start_run", link, say: startPageSay(link), wait_command: nextLine(waitLine, true) };
  const data = { asked: false, start_open: true, start_url: link, model: o.model };
  const m = marks();
  const head = `${m.going} RightNow starts this run on the Start page. Nothing was asked here.`;
  if (!o.wait) return { command: "optimize", data, text: head, human, next: [waitLine] };
  // The person's step comes before the wait, which can take minutes: at a terminal as text, to an agent as the one
  // structured event a run waiting on a person sends (on stderr under --json, a progress note over MCP), never a
  // second document on stdout.
  if (!o.io.json) o.io.err([head, ...humanLines(human).slice(0, 2), `${m.going} Waiting for Start. Ctrl-C stops waiting, never a run.`].join("\n"));
  event(o.io, { event: "run_waits_on_person", action: "start_run", link });
  const capS = Math.min(o.timeoutS ?? START_WAIT_DEFAULT_S, o.io.waitCapS ?? Infinity);
  const started = Date.now();
  const waited = () => Math.round((Date.now() - started) / 1000);
  const end = await startWait({
    capS,
    ...(o.io.signal ? { signal: o.io.signal } : {}),
    read: async (signal) => readCheck((await authed<Record<string, unknown>>(o.session, { method: "POST", path: "/check", body: o.body, ...(signal ? { signal } : {}) })).body ?? {}),
  });
  if ("id" in end) return found(end.id, true);
  if ("stopped" in end) return { command: "optimize", data: { ...data, waited_s: waited(), stopped: true }, text: `${m.going} Stopped waiting after ${span(waited())}. Nothing was asked: the Start page still starts the run.\nNext: ${nextLine(waitLine)}`, human, next: [waitLine], exit: "stopped" };
  return { command: "optimize", data: { ...data, waited_s: waited(), started: false }, text: `${m.going} Not started after ${span(waited())}. ${WAIT_ENDED}`, human, next: [waitLine], exit: "network" };
}

/** What marks a run's progress: its state, its kit's state, who it waits on and since when it is held, its trace, its result's end, grade, rows and yes on identical outputs, its newest kit, its next step, and whether no kit is sold for it. */
export function progressKey(d: RunData): string {
  return JSON.stringify([d.state, d.kit_state, d.waiting_on, d.held_at, d.trace?.accepted ?? null, d.result?.end ?? null, d.result?.grade ?? null, d.result?.rows.map((r) => r.state) ?? null, d.result?.identical_on_tested ?? null, d.kit?.kit_id ?? null, d.kit?.state ?? null, d.step?.code ?? null, d.step?.until_utc ?? null, d.kit_not_taken ?? null]);
}

/**
 * A run nothing moves on RightNow's side any more, so waiting on it is no use: it has ended without a kit (its state, or
 * its order's step, says so), or its kit is ready to pull (or verified) and no newer kit waits on a payment.
 */
export function settled(d: RunData): boolean {
  if (d.state === "no_gain" || d.state === "failed" || endedStep(d) || endedKind(d) !== null || d.kit_not_taken === true) return true;
  const newerWaits = d.kit !== null && (d.kit.state === "locked" || d.kit.state === "payment_pending");
  return (d.kit_state === "ready" || d.state === "verified") && !newerWaits;
}

/** Steps that end an order without a kit to come: nothing on RightNow's side moves it any more. */
const ENDED_STEPS: readonly string[] = ["ended", "quote_ended", "cannot_run", "no_kit"];

/** An order that ended with no kit to come, read from its step, whatever its state still reads. */
export const endedStep = (d: { step?: Step | null }): boolean => (d.step ?? null) !== null && ENDED_STEPS.includes(d.step!.code);

/**
 * Where `run --wait --until done` hands the run back to the agent: it settled (its order ended included), or something
 * new since the wait began is to be told: its kit's payment started clearing (exit 6 says so), or it waits on the
 * person (a payment or a press on its page). A wait that began on the person's step keeps waiting for them, and one
 * that began while a payment clears keeps waiting until the kit is ready, so the same wait run again after the agent
 * was told never returns at once.
 */
export function waitEnds(d: RunData, first: RunData): boolean {
  if (settled(d)) return true;
  if (d.kit_state === "payment_pending" && first.kit_state !== "payment_pending") return true;
  return unpaid(d) && progressKey(d) !== progressKey(first);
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
    if (r === LATE) reads.abort();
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
}

/**
 * What the run's events read says about pace (GET /optimizations/{id}/events, optimization-run-events.v1): the order's
 * state as a word, how long to wait before the next read (null: nothing moves any more; undefined: a server that does
 * not say), the cursor past the events read, whether more wait to be read, and the page's events, each read member by
 * member as `rightnow logs` reads them (logs/logs.ts pageFrom: one reader, not two).
 */
interface Pace {
  order_state: string;
  poll_after_s: number | null | undefined;
  next: string | null;
  more: boolean;
  events: RunEvent[];
}

async function readPace(session: Session, id: string, after: string | null, o: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Pace> {
  const q = new URLSearchParams();
  if (after !== null) q.set("after", after);
  q.set("limit", "200");
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}/events?${q}`, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(o.signal ? { signal: o.signal } : {}) });
  const page = pageFrom(r.body ?? {});
  return { order_state: page.order_state, poll_after_s: page.poll_after_s, next: page.next, more: page.more, events: page.events };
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
  order_state: string | null;
  /** The events read is not there (404), refused or does not say its pace, or said nothing moves any more: the run is read every RUN_POLL_MS. */
  off: boolean;
  /** When the events read is due next by the wait's clock (RightNow's pace after the last one), so the next wait keeps it. */
  due_at?: number;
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
  /** A watch's place in the events read, kept from one wait to the next. With it, a wait for one move follows the events read too. */
  feed?: RunFeed;
  /** The events each read of the events read brings, oldest first, as `rightnow logs` reads them. */
  onEvents?: (events: RunEvent[]) => void;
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
  onLost?: (e: CliError) => number;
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
  // Set by lost() and answered() below: typed so that no narrowing from this first null survives their calls.
  let failed = null as CliError | null;
  let still = false;
  const done = (): Waited => ({ data: last, changed: progressKey(last) !== key, previous_state: o.first.state, waited_s: Math.max(0, Math.round((tick() - started) / 1000)), settled: settled(last), ...(still ? { still } : {}) });
  // The same end the loop below checks, before its first sleep: a wait whose run is already there ends without one.
  if (o.until === "settled" ? waitEnds(last, o.first) : settled(last)) return done();
  const feed = o.feed;
  let paced = feed ? !feed.off : o.until === "settled";
  let cursor: string | null = feed?.cursor ?? null;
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
  // The pause onLost asked for after the last read that failed, or null.
  let lostPause: number | null = null;
  const lost = (e: CliError): void => {
    failed = e;
    lostPause = o.onLost ? o.onLost(e) : null;
  };
  const answered = (): void => {
    failed = null;
    lostPause = null;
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
      // A 4xx with no code the CLI can read is an answer, not a read that got lost: the same read gets it again.
      const answeredNo = unreadable4xx(e);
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
    if (p === null || p.poll_after_s === undefined) {
      paced = false;
      if (feed) feed.off = true;
      delay = RUN_POLL_MS;
      return true;
    }
    answered();
    // A page that left rows behind (more) is followed at once only when it brought events and moved the cursor: a page
    // that says more but brings nothing, or names the same place again, keeps the pace (at least PACE_MIN_MS), so a
    // pager that moves nowhere is never read in a tight loop.
    const onward = p.more && p.events.length > 0 && p.next !== null && p.next !== cursor;
    if (p.next !== null) cursor = p.next;
    stop = p.poll_after_s === null;
    const readNow = stop || p.order_state !== orderState || tick() - runReadAt >= runEveryMs;
    orderState = p.order_state;
    delay = onward ? 0 : p.poll_after_s === null ? RUN_POLL_MS : Math.min(o.paceMaxMs ?? PACE_MAX_MS, Math.max(PACE_MIN_MS, p.poll_after_s * 1000));
    if (feed) {
      feed.cursor = cursor;
      feed.order_state = orderState;
      feed.due_at = eventsAt + delay;
    }
    if (p.events.length) o.onEvents?.(p.events);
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
      if (pending && e instanceof CliError) return HELD;
      throw e;
    }
  };
  for (;;) {
    let left = deadline - tick();
    if (left <= 0 || o.signal?.aborted) break;
    const retry = failed?.data?.retry_after_s;
    // A watch reads the run itself by runEveryMs, however long RightNow's pace for the events read is, and the events
    // read only at that pace, however often the run is read.
    const runDue = paced && o.runEveryMs !== undefined ? Math.max(0, runReadAt + runEveryMs - tick()) : Infinity;
    const eventsDue = paced ? Math.max(0, eventsAt + delay - tick()) : delay;
    // A wake for the run read alone: the events read is not due yet, and no read failed (after one, both are read).
    const runOnly = failed === null && runDue < eventsDue;
    // After a read that failed, the wait pauses by its pace (RUN_POLL_MS while it has none, as on its first read), or as
    // onLost asked, never at once, whatever read is due: a RightNow that answers an error at once is never read in a
    // tight loop.
    const pause = typeof retry === "number" ? Math.max(retry * 1000, lostPause ?? 0) : failed !== null ? lostPause ?? (delay || RUN_POLL_MS) : Math.min(eventsDue, runDue);
    await clock.sleep(Math.min(pause, left), o.signal);
    // The first sleep is the caller's (firstSleepMs). Without the events read to pace it, every later read of the run
    // is RUN_POLL_MS apart, never at once.
    if (!paced) delay = RUN_POLL_MS;
    left = deadline - tick();
    if (left <= 0 || o.signal?.aborted) break;
    stop = false;
    if (paced && !runOnly) {
      const r = await readEventsHeld(left);
      if (r === HELD) return done();
      if (r === "lost") continue;
      if (r === LATE) break;
      if (!r && !pending) continue;
      left = deadline - tick();
      if (left <= 0 || o.signal?.aborted) break;
    }
    let d: RunData | typeof LATE;
    try {
      d = await within((signal) => readRun(o.session, o.id, { timeoutMs: timeoutFor(left), signal }), left, o.signal);
    } catch (e) {
      // A wait RightNow asked for, or a read that did not get through, is waited out. Anything else ends the wait, a 4xx
      // with no code the CLI can read included (the same read gets it again, so waiting it out would only blind the
      // wait), with the move or the end the run read before it showed when it holds one (pending).
      if (!(e instanceof CliError)) throw e;
      try {
        if (e.exit !== "network" || unreadable4xx(e)) throw e;
        lost(e);
      } catch (x) {
        if (pending && x instanceof CliError) return done();
        throw x;
      }
      continue;
    }
    if (d === LATE) break;
    answered();
    last = d;
    runReadAt = tick();
    pending = false;
    o.onRead?.(d);
    const ends = (o.until !== "settled" && progressKey(d) !== key) || (o.until === "settled" ? waitEnds(d, o.first) : settled(d));
    if (ends && runOnly) {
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
    if (stop) {
      still = true;
      return done();
    }
  }
  // The time passed while the events read stayed lost after the run read showed a move or an end: the wait ends with
  // it, never with the failure (the next wait reads on from the same place in the events).
  if (failed && !pending && !o.signal?.aborted) throw failed;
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
export async function firstRead(o: { session: Session; id: string; until: number; again: Next; signal?: AbortSignal; clock?: WaitClock; onLost?: (e: CliError, pauseMs: number) => void }): Promise<{ first: RunData; spent_ms: number }> {
  const clock = o.clock ?? realClock;
  const tick = monoOf(clock);
  const started = tick();
  let failed = null as CliError | null;
  for (;;) {
    const left = o.until - tick();
    if (left <= 0 || o.signal?.aborted) break;
    let d: RunData | typeof LATE;
    try {
      d = await within((signal) => readRun(o.session, o.id, { timeoutMs: Math.max(1_000, Math.min(30_000, left)), signal }), left, o.signal);
    } catch (e) {
      if (!(e instanceof CliError) || e.exit !== "network" || unreadable4xx(e)) throw e;
      failed = e;
      const retry = e.data?.retry_after_s;
      const pause = typeof retry === "number" ? retry * 1000 : RUN_POLL_MS;
      o.onLost?.(e, pause);
      // A pause that reaches the wait's end is slept to that end, and the wait ends with this answer: no read goes out
      // at the edge of its time.
      const rest = Math.max(0, o.until - tick());
      if (pause >= rest) {
        await clock.sleep(rest, o.signal);
        break;
      }
      await clock.sleep(pause, o.signal);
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
 * Where the last wait for the end in this process stood in each run's events read (by API and run): the next wait on the
 * same run (the next call of an MCP server) reads on from there, never the whole log again from its first event. A
 * cursor RightNow refused is let go. A terminal that shows the run's stages reads them all, and keeps none.
 */
const WAIT_CURSORS = new Map<string, string>();

/**
 * How a `run --wait --until done` ended, as a closed word, each with its exit code from the CLI's closed list: the kit
 * is ready (0), the kit is verified (0), no gain was measured (3, as kit pull's no_kit), the run failed (1), the time ran
 * out while a kit waits on its payment (6, as payment_not_cleared), the time ran out on anything else (7, as a call
 * over MCP whose time is up), RightNow says nothing moves on the run any more while this CLI cannot read where it
 * stands, a state or a step newer than it (still: 9, as a run that ended, since no wait moves it: its run page says
 * where it stands, and a current rightnow reads it), or the person stopped the wait with Ctrl-C (130, never the run:
 * stoppedWait). A read that failed at the end is thrown with its own code, as any wait's is.
 */
export const OUTCOMES = ["kit_ready", "verified", "no_gain", "failed", "ended", "payment", "timeout", "still", "stopped"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_EXIT: Readonly<Record<Outcome, ExitName>> = { kit_ready: "ok", verified: "ok", no_gain: "refused", failed: "failed", ended: "ended", payment: "payment", timeout: "network", still: "ended", stopped: "stopped" };

/** How a wait that ran to its end stands (never stopped: that is the stop's own word). */
export function outcomeOf(w: Waited): Exclude<Outcome, "stopped"> {
  const d = w.data;
  if (d.state === "no_gain") return "no_gain";
  // A run that ended before a result (its quote ended, withdrawn, declined, stopped, cancelled): its own end, never failed.
  if (endedKind(d) !== null) return "ended";
  // A result no kit is sold for: nothing comes after it, and nothing failed.
  if (d.kit_not_taken === true) return "ended";
  if (d.state === "failed") return "failed";
  // An order that ended with no kit to come, whatever its state still reads: no_kit is the no-gain end, the rest end it.
  // It is settled too, so it comes before the kit's end.
  if (endedStep(d)) return d.step?.code === "no_kit" ? "no_gain" : "ended";
  if (w.settled) return d.state === "verified" ? "verified" : "kit_ready";
  const newerWaits = d.kit !== null && (d.kit.state === "locked" || d.kit.state === "payment_pending");
  if (unpaid(d) || d.kit_state === "payment_pending" || ((d.kit_state === "ready" || d.state === "verified") && newerWaits)) return "payment";
  // RightNow said nothing moves this order any more, and the run read does not say how it ended: no wait moves it.
  if (w.still === true) return "still";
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

/**
 * The same, when the run read holds a word this CLI cannot read (its state or its step): only then does a current
 * rightnow read more of it. The kit's state is left out: one this CLI does not list (a run with no kit can read so) says
 * nothing new about where the run stands.
 */
export const STILL_UNREAD_TEXT = "RightNow says nothing moves on this run any more, in a state this rightnow cannot read. Its run page says where it stands. Update rightnow with its installer to read it here.";

/** Whether a run read holds a state or a step whose word this CLI does not know. */
const unreadRun = (d: RunData): boolean => d.state === "unknown" || d.step?.code === "unknown";

/**
 * The same wait again: until done when `until` (the wait for the end, and the one wait every result names while a step
 * is the person's), else for one move. Over MCP a call that asked for a longer wait (`timeout`) keeps asking for it.
 */
function waitAgain(id: string, until: boolean, timeout?: number): Next {
  const n = nextStep(["run"], { name: "id", value: id }, { wait: true, ...(until ? { until: "done" } : {}), ...(timeout !== undefined ? { timeout: String(timeout) } : {}) });
  // The tool takes timeout as a number, as its schema says: the argv keeps the text a shell takes.
  return timeout === undefined ? n : { ...n, arguments: { ...n.arguments, timeout } };
}

/**
 * A wait's result. shown.here: whether this machine serves kits (Io.servesKits), so a ready kit names its pull here, or
 * the deploy for the Linux machine with the GPUs.
 */
function waitedResult(w: Waited, until = false, shown: { viewed?: boolean; watched?: boolean; timeout?: number; here?: boolean; fixed?: boolean } = {}): Result {
  const id = w.data.id;
  const here = shown.here !== false;
  const outcome = until ? outcomeOf(w) : null;
  // A run RightNow says nothing moves any more, read in a state this CLI does not know: settled for an agent that waits
  // while data.settled is false, and said as still, so no wait is named again.
  const still = outcome === "still";
  const data = { ...w.data, changed: w.changed, previous_state: w.previous_state, waited_s: w.waited_s, settled: w.settled || still, ...(still ? { still: true } : {}), ...(outcome ? { outcome } : {}) };
  // While a kit's payment clears on a machine that cannot serve it, the wait (this call) is itself the step that takes
  // the kit: pullNext names it again, and it must not be said twice beside itself.
  const clearing = !here && w.data.kit_state === "payment_pending";
  const pull = clearing ? [] : pullNext(w.data, here);
  const person = unpaid(w.data);
  const again = waitAgain(id, until || person, shown.timeout);
  // Until the run settles, the same wait stays a next step: after a move there can be another. An order that ended has
  // none, and a quote that ended names the sign-in that may ask again.
  const over = w.settled || still || endedStep(w.data) || w.data.state === "no_gain" || w.data.state === "failed" || endedKind(w.data) !== null;
  const next = over ? [...pull, ...askAgainNext(w.data, shown.fixed === true)] : [...pull, again];
  // In a terminal: the run's block (its page only when the wait did not say it already), one marked line for how the
  // wait ended, then the one Next line. A wait for the end that stops on the person's step says so under their mark,
  // and their step comes in its own block after it (emit adds it), so no second command to wait with is printed beside
  // it. A watch already said the end on its last line, and says the run's page once more at the end, before the pull
  // (the reference CLI's last line names the run's page too): a watch of hours scrolls its first line away.
  const m = marks();
  const after = span(w.waited_s);
  // An order that ended has no wait to run again, as next says.
  const waitAgainLine = person || over ? [] : [`Next: ${nextLine(again)}`];
  // A run that ended before a result (withdrawn, stopped, its quote ended) and no gain are ends with an outcome: both end
  // neutral, never under the failed mark, and the end says which.
  const kind = endedKind(w.data);
  const ending = outcome === "kit_ready" || outcome === "verified" ? `${m.done} Done after ${after}: ${OUTCOME_TEXT[outcome]}`
    : kind !== null ? `${m.going} Ended after ${after}: ${ENDED_WORDS[kind]}.`
    : outcome === "ended" && w.data.kit_not_taken === true ? `${m.going} Ended after ${after}: no kit is sold for this result.`
    : outcome === "no_gain" ? `${m.going} Ended after ${after}: ${OUTCOME_TEXT[outcome]}`
    : outcome === "failed" ? `${m.failed} Ended after ${after}: ${OUTCOME_TEXT[outcome]}`
    : still ? `${m.going} Stopped waiting after ${after}. ${unreadRun(w.data) ? STILL_UNREAD_TEXT : STILL_TEXT}` : null;
  // A wait for the end on a kit whose payment clears ends when the payment starts clearing, or at its time limit: the
  // line says what it waits for, true either way, never that the time limit was reached.
  const notDone = w.data.kit_state === "payment_pending" ? `${m.going} Not done after ${after}: ${STEP_WORDS.kit_clearing}.` : `${m.going} Not done after ${after}. ${WAIT_ENDED}`;
  const lines = outcome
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
    text: [runBlock(w.data, !shown.viewed, here, shown.fixed === true), ...lines, ...pageAgain, ...(pullAfter ? [pullAfter] : [])].join("\n"),
    // The person's block names the same wait as next, with the --timeout this wait was given.
    ...(person ? { human: payFor(w.data, again) } : {}),
    ...(next.length ? { next } : {}),
    ...(outcome ? { exit: OUTCOME_EXIT[outcome] } : {}),
  };
}

/**
 * A wait the person stopped with Ctrl-C: the run goes on, and the same wait follows it again. It never says the wait
 * reached its time limit. data.stopped says it was stopped, a wait for the end says so as its outcome (stopped), and it
 * exits 130 (EXIT.stopped).
 */
function stoppedWait(w: Waited, until: boolean, timeout?: number): Result {
  const again = waitAgain(w.data.id, until || unpaid(w.data), timeout);
  return {
    command: "run",
    data: { ...w.data, changed: w.changed, previous_state: w.previous_state, waited_s: w.waited_s, settled: w.settled, ...(until ? { outcome: "stopped" } : {}), stopped: true },
    text: `${marks().going} Stopped waiting after ${span(w.waited_s)}. The run keeps going on RightNow.\nNext: ${nextLine(again)}`,
    next: [again],
    exit: "stopped",
  };
}

/**
 * A wait the person stopped before its first read came back: nothing was read, the run goes on, and `again` follows it.
 * A wait for the end (`until`) says stopped as its outcome too.
 */
function stoppedEarly(id: string, again: Next, until = false): Result {
  return { command: "run", data: { id, ...(until ? { outcome: "stopped" } : {}), stopped: true }, text: `${marks().going} Stopped. The run keeps going on RightNow.\nNext: ${nextLine(again)}`, next: [again], exit: "stopped" };
}

/**
 * A watch the person stopped with Ctrl-C, or an MCP cancel (main.ts exits 130 after it): the run goes on, and the block
 * says how to come back, as the reference CLI's detached run does. The run's page, the line that follows it again, and
 * its log. A watch holds no event cursor, so the log line reads it from the start.
 */
function stoppedWatch(id: string, d: RunData | null, m: MarkSet): Result {
  const logs = nextStep(["logs"], { name: "id", value: id }, { follow: true });
  return {
    command: "run",
    data: d ? { ...d, following: false } : { id, following: false },
    text: [`${m.going} Stopped following. The run keeps going on RightNow.`, ...rows([["View", d?.run_url ?? runPage(id)], ["Follow", nextLine(runWatch(id))], ["Logs", nextLine(logs)]])].join("\n"),
    next: [runWatch(id)],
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
  if (!(e instanceof CliError) || namesWatch(e)) return e;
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
const WATCH_QUIET: readonly string[] = ["measuring", "ended", "quote_ended", "no_kit", "done", "pull_kit"];

/** The step of a run that waits on a person, under the person's mark: the step's own words, else the pay on its page. */
const personStep = (d: RunData, m: MarkSet): string => {
  const code = d.step && d.step.code !== "unknown" ? d.step.code : null;
  return `${m.wait} Your step: ${code !== null ? STEP_WORDS[code] : "pay on the run's page"}`;
};

/**
 * One line of a wait or a watch: the run's mark as its state reads (done, the person's step, failed, still going), the
 * state, the kit, and the next step when it says something more. A step only a person takes is never folded into it:
 * with `person`, a run that waits on one gets it on a second line under the person's mark, so it is painted as theirs
 * (a wait says it so). A watch leaves it out: it says the person's step once on its own line, with the run's page.
 */
function watchLine(d: RunData, m: MarkSet, person = false): string {
  const st = d.step && d.step.code !== "unknown" && !WATCH_QUIET.includes(d.step.code) && !unpaid(d) ? d.step : null;
  const step = st ? stepLine(st) : null;
  const line = `${runMark(d, m)} ${stateWords(d)}, kit ${kitWords(d)}${step ? `, ${step.replace(/^\s*next step: /, "")}` : ""}`;
  return person && unpaid(d) ? `${line}\n${personStep(d, m)}` : line;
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
export function stageList(m: MarkSet) {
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
    add(events: readonly RunEvent[]): boolean {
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
    finished(all: boolean, failedEnd = false): StageLine[] {
      const cur = current();
      const out: StageLine[] = [];
      for (const phase of PHASES) {
        const s = seen.get(phase);
        if (s === undefined || said.has(phase)) continue;
        if (phase === cur && !all) break;
        said.add(phase);
        const failed = s.failed || (failedEnd && phase === cur);
        out.push({ line: line(failed ? m.failed : m.done, phase, [phase === PHASES[0] && !failed ? s.gpu : null, took(s)]), at: s.last });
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
function waitingText(frame: string, d: RunData, sinceMs: number, m: MarkSet, stage: string | null): string {
  const time = span(Math.max(0, Math.round(sinceMs / 1_000)));
  if (unpaid(d)) return `${m.wait} Waiting on your step  ${time}`;
  return stage ?? `${frame} ${stateWords(d)}, kit ${kitWords(d)}  ${time}`;
}

/** How often a watch reads the run itself while it follows the events read: a kit that opens shows within this. */
export const WATCH_RUN_MS = 15_000;

/** The longest a watch waits between two reads of the events read: a person sees a new step within a minute. */
const WATCH_PACE_MAX_MS = 60_000;

/** The time on a line that stays in a pipe or a log: the clock time in UTC, and saying so. */
const stamp = (at: number): string => `${new Date(at).toISOString().slice(11, 19)} UTC`;

/**
 * The re-attach of the reference CLI, in our words: `rightnow run RUN --watch` follows a run until it ends. The run's
 * page comes first, then one line each time the run moves (its mark, the state, the kit, the next step), the pay page
 * once when a person must pay, and the run's stages as they finish, as a tree under it (stageList). The run lives on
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
  say(watchLine(last, m));
  let paySaid = false;
  const payOnce = (): void => {
    if (paySaid || !unpaid(last)) return;
    paySaid = true;
    // The person's step: its mark paints it as theirs.
    say(`${personStep(last, m)}: ${last.run_url}`);
    event(io, { event: "run_waits_on_person", action: "pay", link: last.run_url });
  };
  payOnce();
  const stages = stageList(m);
  const feed: RunFeed = { cursor: null, order_state: null, off: false };
  const started = clock.now();
  const startedTick = tick();
  let movedAt = started;
  status.set((frame) => waitingText(frame, last, clock.now() - movedAt, m, stages.live(frame, clock.now())));
  const onEvents = (events: RunEvent[]): void => {
    if (!stages.add(events)) return;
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
  let lostAt: number | null = null;
  let tries = 0;
  let retryAt = 0;
  const quiet = (line: string): void => say(live(io) ? dimLine(line, colourOn(true)) : line);
  const onLost = (e: CliError): number => {
    const gone = clock.now() - lastOk;
    if (!passing(e) || (!endless && gone >= RECONNECT_GIVE_UP_MS)) throw watchEnds(e, id);
    tries++;
    if (lostAt === null) {
      lostAt = clock.now();
      // A line on stdout carries its own time already.
      quiet(lostLine(live(io) ? lostAt : null, endless));
    }
    event(io, { event: "reconnecting", attempt: tries, last_ok_utc: `${new Date(lastOk).toISOString().slice(0, 19)}Z` });
    const asked = typeof e.data?.retry_after_s === "number" ? e.data.retry_after_s * 1000 : 0;
    const pause = Math.max(asked, Math.min(RECONNECT_MAX_MS, RECONNECT_FIRST_MS * 2 ** (tries - 1)));
    const wait = endless ? pause : Math.min(pause, RECONNECT_GIVE_UP_MS - gone);
    retryAt = clock.now() + wait;
    return wait;
  };
  const onBack = (): void => {
    lastOk = clock.now();
    if (lostAt === null) return;
    lostAt = null;
    tries = 0;
    quiet(backLine(live(io) ? lastOk : null));
    event(io, { event: "reconnected" });
  };
  let w: Waited = { data: last, changed: false, previous_state: last.state, waited_s: 0, settled: settled(last) };
  let firstWait = true;
  try {
    while (!w.settled && !endedStep(w.data) && !io.signal?.aborted) {
      // While RightNow is lost, the next round waits out the pause the last failed read asked for, then reads on. After a
      // move it keeps RightNow's pace for the events read, never a fresh first sleep.
      const paceLeft = feed.due_at !== undefined && !feed.off ? { firstSleepMs: Math.max(0, feed.due_at - tick()) } : {};
      const first = lostAt !== null ? { firstSleepMs: Math.max(0, retryAt - clock.now()) } : firstWait ? { firstSleepMs: 0 } : paceLeft;
      try {
        w = await waitForRun({ session: o.session, id, first: last, capS: 600, signal: io.signal, clock: o.clock, until: "move", feed, onEvents, runEveryMs: WATCH_RUN_MS, paceMaxMs: WATCH_PACE_MAX_MS, onLost, onBack, ...first });
      } catch (e) {
        if (io.signal?.aborted) break;
        if (e instanceof CliError && namesWatch(e)) throw e;
        // The round's time passed while RightNow was lost: the next round reads on from the same place.
        if (passing(e) && (endless || clock.now() - lastOk < RECONNECT_GIVE_UP_MS)) continue;
        throw watchEnds(e, id);
      }
      firstWait = false;
      // RightNow said nothing moves any more, and the run did not end: it is followed by its own reads from here.
      if (w.still && !w.changed) feed.off = true;
      last = w.data;
      if (w.changed) {
        movedAt = clock.now();
        // The run ended: every stage it went through is finished, the one it ended in failed when the run failed.
        if (w.settled || endedStep(last)) for (const f of stages.finished(true, last.state === "failed" && endedKind(last) === null)) say(f.line, f.at);
        say(watchLine(last, m));
        event(io, { event: "run_move", state: last.state, kit_state: last.kit_state ?? null, step: last.step?.code ?? null, at: nowUtc() });
      }
      payOnce();
    }
  } catch (e) {
    // A Ctrl-C that lands mid-read cancels that read: it is a stop, never a fault.
    if (!io.signal?.aborted) throw e;
  } finally {
    status.stop();
  }
  const total = Math.max(0, Math.round((tick() - startedTick) / 1000));
  // Stopped from outside (Ctrl-C, or an MCP cancel): the run goes on, and the same line follows it again.
  if (!w.settled && !endedStep(w.data)) return stoppedWatch(id, last, m);
  // The run ended: it is read once more in full, as a wait's end is, so its result reads as its page shows it (the live
  // view: how it ended, the best beside stock, the money) and a cancel before the start ends as that, never as failed.
  const data = await withDetail(o.session, w.data);
  return waitedResult({ ...w, data, previous_state: o.first.state, waited_s: total }, true, { viewed: shown, watched: shown, here: io.servesKits !== false, fixed: o.session.fixed });
}

export interface PullCommandOptions {
  id: string;
  dir: string;
  io: Io;
  session?: Session;
  /** --shared: other users of this machine may read the kit (kit/pull.ts PullOptions). */
  shared?: boolean;
  /** --gpu: the GPU type whose kit was asked for. A kit RightNow sends for another one is refused before it downloads. */
  gpu?: string;
  /** Tests only: the kit keys (the CLI always uses the pinned ones). */
  keys?: Readonly<Record<string, string>>;
}

export interface PulledHere extends Pulled {
  /** The kit home (`--dir`), when it names this run's kit in use: give it to every kit command and to `rightnow update`. */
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
  const k = await pullKit({
    session: o.session ?? (await current()),
    id: o.id,
    dir: o.dir,
    keys: o.keys,
    signal: o.io.signal,
    progress: downloadEvents(o.io),
    ...(o.shared ? { shared: true } : {}),
    ...(o.gpu !== undefined ? { gpu: o.gpu } : {}),
  });
  const folder = dirname(k.kit_dir);
  const name = basename(k.kit_dir);
  let home: string | null = null;
  let homeCurrent: string | null = null;
  try {
    // A home file is made only while the folder has none: a pull of another run into the same folder at the same moment
    // that made one first keeps it, and this pull reads what it names.
    const h = readHome(folder) ?? createHome(folder, { run_id: k.run_id, current: name, previous: null });
    if (h !== null && h.run_id === k.run_id) {
      home = folder;
      if (h.current !== name) homeCurrent = h.current;
    }
  } catch {
    // A home file that does not read stays as it is: the kit folder itself is given below.
    home = null;
  }
  const data: PulledHere = { ...k, home, home_current: homeCurrent };
  const at = home !== null && homeCurrent === null ? home : k.kit_dir;
  const next = [nextStep(["kit", "check"], { name: "dir", value: at })];
  const lines = k.already
    ? [`The kit is already here: ${k.kit_dir}`]
    : [`Kit ${k.kit_id} checked and unpacked: ${fmt(k.files)} files in ${k.kit_dir}`, `  It fits ${k.order.gpu_count}x ${k.order.gpu_name} with ${k.order.engine} ${k.order.engine_version}.`];
  // --shared on a kit already here changes nothing of it, so the person is told, with the exact lines.
  const share = o.shared === true && k.already ? shareLines(k.kit_dir) : [];
  if (share.length > 0) lines.push("  Other users cannot read it yet: it keeps the access it was pulled with. To let them, run:", ...share.map((l) => `    ${l}`));
  if (k.moved_aside) lines.push(`  The folder that had changed is kept aside: ${k.moved_aside}`);
  if (homeCurrent) lines.push(`  ${folder} still serves ${homeCurrent}. rightnow update switches it after the new kit's verify.`);
  else if (home) lines.push(`  Give ${home} to every kit command: it names this kit, and rightnow update switches it later.`);
  lines.push(...copyText(at));
  lines.push(`Next: ${nextLine(next[0]!)}`);
  return { command: "kit pull", data, text: lines.join("\n"), next };
}

/**
 * What a copy of a pulled kit needs on another machine, as the code holds it: kit check, warm, serve and verify without
 * --post read only the folder and the signing keys built into rightnow (kit/local.ts openKit), so they need no sign-in.
 * The copy must be byte for byte, hidden files and the programs' run permission included, owned by the user who runs
 * rightnow and writable by no other user (kit/owner.ts). Sending numbers (--post) and rightnow update call RightNow.
 */
const copyText = (folder: string) => [
  `  Another of your own Linux machines with the same GPU type and engine version can use this kit too. Install rightnow there, then copy ${folder} whole, with its hidden files and file modes.`,
  "  The copy must belong to the user who runs rightnow there, and no other user may write to it.",
  "  kit check, warm, verify and serve need no sign-in there. Sending numbers (--post) and rightnow update need one.",
];

/**
 * Sign out here (signOut), and what that says: ended on the server, only here (the console ends it), a record that did
 * not read, or nothing to do. RIGHTNOW_TOKEN is the logout command's own to add.
 */
async function logout(): Promise<Result> {
  const next = [nextStep(["login"], null)];
  // An older CLI's keychain sign-in is ended on RightNow only once it is proved this folder's own (O4). Offline,
  // nothing is proved: nothing is revoked, its tokens still leave this machine, and the answer names the console.
  const out = await signOut(process.env);
  if (out === null) {
    return { command: "logout", data: { signed_out: true, revoked: null }, text: `${marks().going} Not signed in: nothing to do`, next };
  }
  const m = marks();
  // A sign-in file that did not read: it is gone from this machine, and whether its session ended is not known, so
  // the console's page ends it. Never "nothing to do".
  if (out === "unreadable") {
    return {
      command: "logout",
      data: { signed_out: true, revoked: false, unreadable: true, end_session_url: END_SESSION_URL },
      text: [
        `${m.going} Signed out on this machine`,
        `${m.wait} The saved sign-in could not be read, so its session was not ended on the server: end it in the console, in Settings, Security, Signed-in terminals`,
        ...rows([["Open", END_SESSION_URL], ["Then", "pick this terminal's workspace there and end its session"]]),
      ].join("\n"),
      next,
    };
  }
  const revoked = out;
  // Not reached: the session still works on the server, so nothing here reads as done (no green line). The
  // neutral mark says what changed on this machine, and the person's step to end it comes next.
  return {
    command: "logout",
    data: { signed_out: true, revoked, ...(revoked ? {} : { end_session_url: END_SESSION_URL }) },
    text: revoked
      ? `${m.done} Signed out. The session ended on the server.`
      : [
        `${m.going} Signed out on this machine`,
        `${m.wait} The server was not reached: end the session in the console, in Settings, Security, Signed-in terminals`,
        ...rows([["Open", END_SESSION_URL], ["Then", "pick this terminal's workspace there and end its session"]]),
      ].join("\n"),
    next,
  };
}

export const REMOTE_COMMANDS: Command[] = [
  {
    words: ["login"],
    summary: "Sign in from this machine: a page opens in its browser and the workspace owner presses Authorize there. Where no browser can open, a code is shown for the owner to authorize. Sends no machine details. Already signed in: says so and starts nothing.",
    params: [
      { name: "wait", type: "number", description: "Seconds to wait for the owner to press Authorize (default 600 in a terminal; 0 with --json, over MCP or with no terminal: return the sign-in at once, then call login again with --wait to finish)." },
      { name: "label", type: "string", description: "A name for this machine shown on the Authorize page, if you want one (letters, numbers, spaces, . _ -)." },
      { name: "new", type: "boolean", description: "Start a new sign-in even when this machine is signed in." },
      { name: "request", type: "boolean", description: "A sign-in that may also ask RightNow for an optimization (rightnow optimize). The owner authorizes it like any other, and it never pays. Ask the person first. A machine signed in without it starts a new sign-in." },
      { name: "device", type: "boolean", description: "Always the code flow, never the browser: for a terminal over SSH or a machine with no browser. The wait a code names carries it, so that wait stays on the same code." },
      { name: "no-browser", type: "boolean", description: "Show the browser sign-in's link instead of opening it: you open it yourself on this computer. With no browser here it means the code flow." },
      { ...WORKSPACE_PARAM, description: "The workspace this sign-in must be in, by its slug (the console's prompt carries it). Once signed in, a sign-in in any other workspace is refused (other_workspace, exit 4)." },
    ],
    booleans: ["new", "request", "device", "no-browser"],
    readOnly: false,
    async run(p, io) {
      only(p, ["wait", "label", "new", "request", "device", "no-browser", "workspace"]);
      const base = apiBase();
      if (process.env.RIGHTNOW_TOKEN !== undefined && process.env.RIGHTNOW_TOKEN !== "") throw usage("RIGHTNOW_TOKEN is set, so a sign-in here would not be used.", "Unset it first.");
      const given = str(p, "label");
      if (given !== undefined && !LABEL.test(given)) throw usage("--label takes letters, numbers, spaces, dots, dashes and underscores, at most 64.");
      // No --label: the coding agent this runs inside names the terminal, as a claim (Claude Code, Cursor, VS Code, Codex).
      const label = given ?? hostLabel(process.env) ?? undefined;
      // Over MCP one call never waits past the server's own cap, whatever the arguments say: its reads and sign-in
      // steps included, from here on.
      const end = callEnd(io);
      const renew = bool(p, "new");
      const request = bool(p, "request");
      const deviceFlag = bool(p, "device");
      const noBrowser = bool(p, "no-browser");
      const scope: SignInScope = request ? REQUEST_SCOPE : PLAIN_SCOPE;
      // --workspace rides along every step of this sign-in: the keeper, the wait it names, and the sign-in to run again.
      const pin = pinOf(p);
      const again = loginAgain(renew, request, false, pin);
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
      // failed) begins afresh: that end was an earlier call's answer, and no call waits on it now. A turned-down
      // sign-in stays the answer, so an agent asks the person before it starts again. So does a page whose keeper is gone
      // with no answer (a Ctrl-C, a closed terminal): nothing waits on it. A watcher (--wait) reads every end.
      if (asked === undefined && process.env.RIGHTNOW_LOGIN_KEEPER !== "1") {
        const ended = store.readPending(process.env);
        if (ended !== null && "method" in ended && ended.pid !== process.pid
          && ((ended.outcome !== undefined && ended.outcome !== "access_denied") || (ended.outcome === undefined && keeperGone(ended)))) {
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
        // Asked for a sign-in that may order: a session without that scope is no answer, so a new sign-in starts.
        if (now && (!request || now.scopes.includes(REQUEST_SCOPE))) {
          const fresh = nextStep(["login"], null, { new: true });
          return {
            command: "login",
            data: { state: "signed_in", already: true, workspace: now.workspace, expires_utc: now.session.creds.expires_utc },
            text: [`${marks().done} Already signed in to ${now.workspace.name ?? "?"}`, ...rows([["new sign-in", nextLine(fresh)], ["Claude Code", agentSkillLine()]]), NEXT_RUNS()].join("\n"),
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
      if (browserLive && !deviceFlag) return watchBrowser(base, process.env, scope, browserWait, again, io, deviceFlag, before, browserLive.link, retryOf(renew, request, pin));
      // The method: --device always the code; no browser here, the code (--no-browser on such a machine too).
      // Else the browser, always first: a code this machine still holds, whatever its why, never holds it back. That
      // code is shown again only when the browser cannot start, and the wait handed on for it carries --device.
      const browserOpen = browserHere(process.env) === "open";
      if (!deviceFlag && browserOpen) {
        // A new browser sign-in under --json answers at once with its page while the keeper waits for the Allow (an
        // agent shows the person the page, then runs the wait it names). A call that names its own wait waits too.
        const startWait = io.json && asked === undefined ? 0 : browserWait;
        try {
          return await runBrowser(base, process.env, scope, label, startWait, again, io, end, renew, request, deviceFlag, noBrowser, before, pin);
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
      // The code. On a machine that could open a browser, it is the code of --device or a stated fallback, and the wait
      // handed on carries --device: it waits on this very code.
      const why = deviceFlag ? "device_flag" : browserOpen ? "fallback" : "no_browser";
      return runDevice(base, process.env, scope, label, wait, browserOpen ? loginAgain(renew, request, true, pin) : again, io, end, why, renew, request, pin);
    },
  },
  {
    words: ["logout"],
    summary: "Sign out: end this machine's session on the server, then delete the saved sign-in.",
    params: [],
    readOnly: false,
    async run(p) {
      only(p, []);
      const r = await logout();
      // RIGHTNOW_TOKEN signs every command of this shell in, whatever is saved here, and a logout cannot unset it: the
      // saved sign-in still goes, and the answer says the variable still signs in, never "signed out".
      const token = process.env.RIGHTNOW_TOKEN;
      if (token === undefined || token === "") return r;
      const m = marks();
      const unset = process.platform === "win32"
        ? "Remove it from this shell with Remove-Item Env:RIGHTNOW_TOKEN in PowerShell, or set RIGHTNOW_TOKEN= in cmd, and from wherever it was set (a profile, a .env file, setx)."
        : "Remove it from this shell with unset RIGHTNOW_TOKEN, and from wherever it was set (a profile or a .env file).";
      const was = r.data as Record<string, unknown>;
      // What ended is the sign-in saved here, never this shell's: no line reads as signed out.
      const saved = was.revoked === null
        ? `${m.going} No sign-in is saved on this machine`
        : was.revoked === true
          ? `${m.going} The sign-in saved on this machine was deleted, and its session ended on the server`
          : (r.text ?? "").replace(`${m.going} Signed out on this machine`, `${m.going} The sign-in saved on this machine was deleted`);
      return {
        command: "logout",
        data: { ...was, signed_out: false, token_from_env: true },
        text: [saved, `${m.wait} RIGHTNOW_TOKEN is set, so every rightnow command in this shell still signs in with it. ${unset}`].join("\n"),
      };
    },
  },
  {
    words: ["whoami"],
    summary: "The workspace this machine is signed in to, every scope its sign-in holds, and can_request: whether it may ask RightNow for an optimization.",
    params: [],
    readOnly: true,
    async run(p) {
      only(p, []);
      const session = await current();
      const r = await authed<Record<string, unknown>>(session, { method: "GET", path: "/me" });
      const ws = obj(r.body?.workspace);
      const scopes = scopesOf(r.body?.scope);
      const data = {
        workspace: { id: s(ws.id, 64), name: s(ws.name, 120), slug: slugOf(r.body) },
        scope: scopes.length ? scopes.join(" ") : null,
        scopes,
        can_request: scopes.includes(REQUEST_SCOPE),
        expires_utc: s(r.body?.expires_utc, 24),
      };
      // The scopes stay in data for an agent: a person reads whether this sign-in can order, and a sign-in that cannot
      // is pointed at the one that can. A RIGHTNOW_TOKEN is never replaced by a sign-in here (login refuses while it is
      // set, session.ts fixedRefused), so it keeps the runs.
      const name = data.workspace.name ?? "?";
      const text = [
        `${marks().done} Signed in to ${data.workspace.slug ? `${name} (${data.workspace.slug})` : name}`,
        ...rows([["can order", data.can_request ? "yes" : "no"]]),
        data.can_request || session.fixed ? NEXT_RUNS() : `Next: ${nextLine(nextStep(["login"], null, { request: true }))}`,
      ].join("\n");
      return { command: "whoami", data, text };
    },
  },
  {
    words: ["optimize"],
    summary: "Ask RightNow to optimize a Hugging Face model for a GPU type and count. It only asks: nothing is paid and nothing starts. The workspace owner pays or presses Start on the run's page, and the run starts then. A reason RightNow gives that the run does not start comes back as its answer. Needs a sign-in made with rightnow login --request. Ask the person first.",
    params: [
      ...ORDER_PARAMS,
      { name: "wait", type: "boolean", description: `Only while RightNow starts runs on the Start page: after showing its link, wait until Start is pressed there, then hand on the run it started. Over MCP one call waits at most ${MCP_CALL_WAIT_S} s: call it again while it has not started. Ctrl-C stops waiting, never a run, and exits 130.` },
      { name: "timeout", type: "number", description: `Seconds --wait waits at most: default ${START_WAIT_DEFAULT_S}, at most ${START_WAIT_MAX_S}. The wait it names again keeps it.` },
    ],
    readOnly: false,
    sendsOut: true,
    async run(p, io) {
      const early = p.flags.get("gpu") === "here" ? await current() : null;
      const machineLine = early ? await resolveGpuHere(p, early) : null;
      const { model, body, ask, again } = orderAsk(p, ["wait", "timeout"]);
      const startWait = bool(p, "wait");
      const startTimeout = num(p, "timeout", 1, START_WAIT_MAX_S);
      if (startTimeout !== undefined && !startWait) throw usage("--timeout goes with --wait.");
      // Whether a run starts on these GPUs is RightNow's to say: the CLI refuses no GPU type, count or preference of its
      // own, and RightNow's own refusal (not_yet, an ask it does not take) comes back as its answer, with nothing stored.
      const session = early ?? await current();
      await checkPin(session, pinOf(p));
      const here = io.servesKits !== false;
      // The order ask is idempotent by key (2.2.0): the same body from the same sign-in, sent again whenever after a lost
      // answer, gets the first answer back, never a second order. The key is our own closed value, never anything of the
      // machine.
      let r: { body: Record<string, unknown> | null };
      try {
        r = await sendUnlessStopped<Record<string, unknown>>(session, io, { method: "POST", path: "/optimizations", body, idempotencyKey: idempotencyKey(body) });
      } catch (e) {
        // Refused for its scope: this sign-in may not ask, or it stored its one order already. The same ask from the
        // same sign-in never lands here (RightNow gives its first answer back by key), so no other order of the
        // workspace is ever taken for this ask. Only the order RightNow names as this sign-in's own (data.order_id, a
        // checked id) is handed on, read now: over with no kit to come, the refusal names it. Without one, or when
        // its read does not come back, the refusal stands.
        // RightNow starts runs on the Start page (2.6.17): nothing was stored, and the person gets that page filled in.
        if (e instanceof CliError && e.code === "start_open") {
          return startHandoff({ session, io, model, body, target: ask.target, again, here, refusal: e, wait: startWait, timeoutS: startTimeout });
        }
        const own = e instanceof CliError && e.code === "insufficient_scope" && typeof e.data?.order_id === "string" ? e.data.order_id : null;
        const now = own !== null ? await readRun(session, own).catch(() => null) : null;
        if (now !== null) {
          if (overNoKit(now)) throw orderEnded(now, session.fixed);
          return askedBefore(now, model, here);
        }
        throw closedFor(openOrderOnAsk(e), ask);
      }
      let order = readOrder(r.body ?? {});
      const oneJob = { candidates: readCandidates(r.body?.candidates), quote: readQuote(r.body?.quote_v2 ?? r.body?.quote) };
      // RightNow answers a repeat of the same key with the answer it kept from the first ask, word for word and for good:
      // its payment line may be long past, and its order may have ended since. So every answer is read as its order
      // stands now. An order over with no kit to come is this sign-in's one order spent: asking again here would only
      // give it back, so the scope refusal names it (an answer that itself says it was declined at its ask, or that no
      // run takes it, is shown as it came: nothing in it asks again). An order that started, or no longer waits on the
      // owner, was asked before (its first answer lost) and has moved on: it is handed on as it stands, with the run's
      // own pay block only when it names one now. A read that does not come back leaves the answer as it came.
      const now = await readRun(session, order.id).catch(() => null);
      const declinedAtAsk = order.state === "declined" || order.step?.code === "cannot_run";
      if (now !== null && !declinedAtAsk && overNoKit(now)) throw orderEnded(now, session.fixed);
      if (now !== null && ownerPaysNext(order)) {
        if (now.state !== "waiting" || !unpaid(now)) return askedBefore(now, model, here, order);
        order = orderNow(order, now);
      }
      const step = order.step !== null && order.step.code !== "unknown" ? order.step : null;
      const ownerPays = ownerPaysNext(order);
      const human = ownerPays ? pay(order.id, order.link, true, pressOf(step)) : undefined;
      const declined = order.state === "declined";
      // An order that ended at its ask (declined, or its step says no run takes it): nothing moves on it any more, so no
      // wait is handed on and no Next line names one.
      const ended = declined || endedStep(order);
      // The one wait line while the person pays: the same line the pay block names as its wait_command.
      const next = ended ? [] : [runUntilDone(order.id)];
      const waits = declined ? "nothing: RightNow declined it and charged nothing. rightnow check shows what it takes"
        : ownerPays ? "the payment on the run's page" : order.waiting_on === "quote" ? "its price on the run's page"
        : order.waiting_on === "none" ? "nothing: no run can take it" : "unknown";
      // The order's own next step in the run's words, once RightNow names one. The owner's payment is the Your step
      // block's to ask, with its deadline here; funds to add first stay named, since that block says only "pay". An API
      // that names no step keeps the waiting words.
      const stepWords = step !== null && (!ownerPays || step.code === "add_funds") ? stepLine(step)?.replace(/^\s*next step: /, "") ?? null : null;
      const until = ownerPays && step?.until_utc ? `${step.until_utc.slice(0, 10)} ${step.until_utc.slice(11, 16)} UTC` : null;
      const reason = order.why !== null && order.why !== "unknown" ? CANNOT_RUN_WORDS[order.why]
        : order.declined_reason !== null && order.declined_reason !== "unknown" ? DECLINED_WORDS[order.declined_reason] : null;
      const m = marks();
      const text = [
        `View the run at ${order.link}`,
        `${declined ? m.failed : m.done} Asked for ${model} on ${candidateWords(ask.candidates)}. Nothing was paid or started.`,
        ...rows([
          ["run", order.id],
          ["state", ORDER_STATE_WORDS[order.state]],
          ["declined", declined ? reason : null],
          // The payment is asked once, by the Your step block emit adds after the rows.
          ["waiting on", human || stepWords !== null ? null : waits],
          ["next step", stepWords],
          [byWord(step?.code), until],
          ["target", ask.target ? targetWords(ask.target) : null],
          ...oneJobRows(oneJob.candidates, oneJob.quote),
        ]),
        // A step only the person takes comes alone, after the rows (emit adds it): no second "next" line beside it.
        ...(human || ended ? [] : [`Next: ${nextLine(runWatch(order.id))}`]),
      ].join("\n");
      const data = { ...order, ...(oneJob.candidates ? { candidates: oneJob.candidates } : {}), ...atMostData(oneJob.quote) };
      return { command: "optimize", data, text: machineLine ? `${machineLine}\n${text}` : text, ...(human ? { human } : {}), ...(next.length ? { next } : {}) };
    },
  },
  {
    words: ["catalog"],
    summary: "The GPU types and counts a run can be asked on, and the preferences: the same lists the console's form offers. Read it before rightnow optimize. Needs a sign-in made with rightnow login --request.",
    params: [],
    readOnly: true,
    async run(p) {
      only(p, []);
      const c = await readCatalogOf(await current());
      return { command: "catalog", data: c, text: catalogText(c) };
    },
  },
  {
    words: ["check"],
    summary: "Check a model on GPU types, asking nothing: for each type whether the model fits it, At most (the most the run can cost), and any reason RightNow gives that it does not start. Nothing is asked or stored. Any sign-in may check.",
    params: ORDER_PARAMS,
    readOnly: true,
    async run(p) {
      const early = p.flags.get("gpu") === "here" ? await current() : null;
      const machineLine = early ? await resolveGpuHere(p, early) : null;
      const { model, gpu, body, ask, again, kept } = orderAsk(p);
      const session = early ?? await current();
      await checkPin(session, pinOf(p));
      let r: { body: Record<string, unknown> | null };
      try {
        r = await authed<Record<string, unknown>>(session, { method: "POST", path: "/check", body });
      } catch (e) {
        throw closedFor(openOrderOnCheck(e), ask);
      }
      const read = readCheck(r.body ?? {});
      const cands = readCandidates(r.body?.candidates);
      // RightNow answers the one job's quote as quote_v2 (optimization-quote.v2), beside the order's own quote.
      const quote = readQuote(r.body?.quote_v2 ?? r.body?.quote);
      const price = runPrice(r.body ?? {});
      const c = { ...read, ...atMostData(quote, price), ...(cands ? { candidates: cands } : {}) };
      // A model that already has an open order: that order is the next to read, never a second ask. Else the order of
      // exactly what was checked, when RightNow says it starts: every GPU type, the target, Yours today and the pin. An
      // agent that follows next orders the job the person approved, never a narrower one.
      const open = read.open_order_id ?? null;
      // A run RightNow does not start, by its reason: the check's own reason, else the first candidate's that has one.
      const notYetWord = read.not_yet ?? cands?.find((x) => x.level === "not_yet" && x.not_yet !== null)?.not_yet ?? null;
      // It does not start on any GPU type asked: the check's own reach, or each candidate's level when the answer names them.
      const notYet = read.reach === "not_yet" || (cands !== null && cands.length > 0 && cands.every((x) => x.level === "not_yet"));
      // One GPU type no run takes at this count, for a reason the count decides: the same check at another count, for a
      // person to fill in, with the preference, engine and workspace pin as asked. The count is a placeholder, so it is
      // never a JSON next.
      const noRun = read.reach === "cannot_run" || notYet || read.step?.code === "cannot_run";
      const otherCount = ask.candidates.length === 1 && noRun && read.why !== null && OTHER_COUNT_WHY.includes(read.why)
        ? [`Try another count: ${nextLine(nextStep(["check"], { name: "model", value: model }, { gpu, count: "<n>", ...kept }))}`] : [];
      // The order is next only for a run RightNow says starts at once. A run it does not start names no order: the same
      // ask would get the same answer. Nor does a price not set at once (its run page is the person's), nor a count the
      // person is told to change.
      const next = open !== null ? [runUntilDone(open)]
        : !notYet && otherCount.length === 0 && c.reach === "quote_at_once" ? [nextStep(["optimize"], { name: "model", value: model }, again)] : [];
      // A run RightNow does not start: its reason on a line of its own, said once, and nothing asked.
      const reason = notYet ? [notYetSay(notYetWord)] : [];
      const extra = [...rows(oneJobRows(cands, quote, price)), ...(atMostCents(quote, price) !== null ? [`  ${ESTIMATE_TEXT}`] : []), ...reason, ...otherCount];
      // A person reads the same next step as the agent: the very order next names, every flag of the check kept. A reason
      // about the GPUs or the size names the check to run with another type or a smaller model, and any other reason
      // nothing. A price not set at once names the console's page with this model.
      const ownStep = open !== null || otherCount.length > 0 ? null
        : notYet ? (notYetWord !== null && notYetWord !== "unknown" ? notYetStep(notYetWord, model, kept) : null)
        : next.length || c.reach === "quote_at_once" ? null
        : read.reach === "quote_by_hand" ? goOnLine(model) : null;
      // The open order's line ends checkText and is its Next line already.
      const text = checkText(read, { model, candidates: ask.candidates, target: ask.target }, notYet, extra)
        + (ownStep !== null ? `\n${ownStep}` : next.length && open === null && otherCount.length === 0 ? `\nNext: ${nextLine(next[0]!)}` : "");
      return { command: "check", data: c, text: machineLine ? `${machineLine}\n${text}` : text, ...(next.length ? { next } : {}) };
    },
  },
  {
    words: ["withdraw"],
    summary: "Withdraw a run before it is paid: one that waits on its price or its payment. It ends the run before it starts, and it cannot be undone. Needs a sign-in made with rightnow login --request. Only the person withdraws a run, on its run page or by answering y in their own terminal: a coding agent or a script gets the run page to hand them (end_needs_person).",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run's id (rightnow runs --json, data.items[].id)." },
      WORKSPACE_PARAM,
    ],
    readOnly: false,
    sendsOut: true,
    ends: true,
    async run(p, io) {
      only(p, ["workspace"]);
      const id = endId(p);
      // Only the person ends a run, in their own terminal: an agent, a pipe or a script gets the run page and sends nothing.
      endByPerson(io, id);
      const session = await current();
      // The pin, and a sign-in that may withdraw: read before the question, so nobody says yes to a call that cannot go.
      const workspace = await endScope(session, pinOf(p), id, "withdraw");
      // The person is always asked first, --json too (the question on stderr), and nothing is sent before their yes.
      const no = await withdrawAsked(session, id, io);
      if (no !== null) return no;
      let r: { body: Record<string, unknown> | null };
      try {
        // The person's own send carries the key of this run in this workspace: sent again after a lost answer, RightNow
        // gives back its first answer instead of a refusal of what it already did. A call cancelled first sends nothing.
        r = await sendUnlessStopped<Record<string, unknown>>(session, io, { method: "POST", path: `/optimizations/${id}/withdraw`, idempotencyKey: repeatKey("w", `${id}:${workspace}`) });
      } catch (e) {
        throw endRefused(e, id, "withdraw");
      }
      const d = runFrom(id, endAnswer(id, "withdraw", r.body));
      // The person's own act, done: the run's page, then one done line. Its state (failed, withdrawn) stays in --json.
      return { command: "withdraw", data: d, text: `View the run at ${d.run_url}\n${marks().done} Withdrew run ${id}. It never starts.` };
    },
  },
  {
    words: ["stop"],
    summary: "A run is stopped on its run page only, by the person. This sends nothing and asks nothing: it hands over the run's page (end_needs_person), where only the person stops a run, if they want it stopped.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run's id (rightnow runs --json, data.items[].id)." },
      WORKSPACE_PARAM,
    ],
    readOnly: false,
    sendsOut: true,
    ends: true,
    async run(p) {
      only(p, ["workspace"]);
      pinOf(p);
      // A stop is the run page's alone: RightNow takes no stop from a terminal, so nothing is read, asked or sent, for any
      // caller. The person's own terminal gets the same page as an agent does.
      throw stopOnPage(endId(p));
    },
  },
  {
    words: ["runs"],
    summary: "Your newest optimization runs (50 unless you ask for more) and whether each kit is ready.",
    params: [
      { name: "limit", type: "number", description: `The most runs to list, the newest ones: 1 to ${RUNS_MAX} (default ${RUNS_DEFAULT}).` },
      { name: "state", type: "string", enum: [...STATES], description: "Only the runs in this state." },
    ],
    readOnly: true,
    async run(p, io) {
      only(p, ["limit", "state"]);
      const limit = num(p, "limit", 1, RUNS_MAX) ?? RUNS_DEFAULT;
      if (!Number.isInteger(limit)) throw usage("--limit must be a whole number.");
      const state = str(p, "state");
      if (state !== undefined && !(STATES as readonly string[]).includes(state)) throw usage("--state is not a state a run reads.", `The states: ${STATES.join(", ")}.`);
      const r = await authed<{ items?: unknown }>(await current(), { method: "GET", path: "/optimizations" });
      const all = (Array.isArray(r.body?.items) ? r.body.items : []).map((x) => runRow((x ?? {}) as Record<string, unknown>)).filter((x): x is RunRow => x !== null);
      const matched = state === undefined ? all : all.filter((x) => x.state === state);
      // The newest `limit` of them, kept in the server's own order: one result an agent reads stays small, however many
      // runs the workspace has.
      const kept = new Set([...matched].sort(newestFirst).slice(0, limit));
      const items = matched.filter((x) => kept.has(x));
      const more = items.length < matched.length;
      // The table fits the terminal it prints on: a pipe, a file, --json and MCP read every row whole.
      const width = !io.json && io.tty?.out === true && process.stdout.columns > 0 ? process.stdout.columns : undefined;
      const here = io.servesKits !== false;
      const rest = more ? `\nShowing the newest ${items.length} of ${matched.length}. All of them: ${nextLine(nextStep(["runs"], null, { limit: String(RUNS_MAX), state }))}` : "";
      const none = state === undefined ? "No runs yet." : "No run reads that state.";
      return { command: "runs", data: { items, more }, text: items.length ? `${runsTable(items, width)}${rest}\n${runsNext(items, here)}` : `${none}\n${state === undefined ? runsNext(items, here) : NEXT_RUNS()}` };
    },
  },
  {
    words: ["run"],
    summary: "One run: its GPUs, its state, its measured headline, its kit and its page. With --wait, it waits until the run moves (its state, its kit, its trace or its result), then returns changed. With --wait --until done, it waits until the run is done, and its exit code says how it ended. A ready kit's next is its kit pull on a Linux machine with a GPU, and rightnow deploy RUN, for the Linux machine with the GPUs, anywhere else.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id." },
      { name: "wait", type: "boolean", description: "Read the run, then wait until it moves or the timeout passes. data.changed says whether it moved. Over MCP one call waits at most 50 s, or up to 600 s when its timeout asks for longer: while changed is false, call it again. Ctrl-C stops waiting, not the run, and exits 130." },
      { name: "timeout", type: "number", description: "Seconds --wait waits at most: default 600, at most 3600. With --until done, default 21600 (6 hours), at most 86400, so a run of hours is waited out in one call. The wait next names again, and a human block's wait_command, keep it. Over MCP one call waits at most 50 s, or as long as this asks up to 600 s." },
      { name: "watch", type: "boolean", mcp: false, description: "Follow the run until it ends: the run page first, then one line each time it moves, its stages as they finish, and the pay page once when a person must pay. It outlives a lost connection as logs --follow does, and a failure that ends it names the same watch in next. Ctrl-C stops following, never the run, and exits 130. Exit 0 when its kit is ready or verified, 3 when it ends with no gain, 1 when it fails, 9 when it ended before a result (it was not paid in time, or it was withdrawn, declined, stopped or cancelled). Not over MCP: use --wait --until done there." },
      { name: "open", type: "boolean", mcp: false, description: "Open the run's page in this computer's browser, from your own shell only. The page is printed either way. Not with --json and not over MCP." },
      { name: "until", type: "string", enum: ["done"], description: "With --wait: done keeps waiting past each move and returns when the run is done (kit ready with no newer kit waiting, verified, no_gain or failed, or it ended before a result), when it comes to wait on the person (a payment or Start on its page), when its kit's payment starts clearing, or when the timeout passes. Run it as a background task where your host has one: it tells you when the run needs you. data.outcome names where it stands, and the exit code follows it: 0 kit_ready or verified, 3 no_gain, 1 failed, 9 ended (it was not paid in time, or it was withdrawn, declined, stopped or cancelled) or still (RightNow says nothing moves on it any more and the run read does not say how it ended: show the person the run page), 6 payment (show the person the run page, then run the same wait again), 7 timeout (run it again), 130 stopped (Ctrl-C stopped the wait, never the run: run it again)." },
    ],
    booleans: ["wait", "watch", "open"],
    readOnly: true,
    async run(p, io) {
      only(p, ["wait", "timeout", "until", "watch", "open"]);
      const id = runId(p, 1);
      const waits = bool(p, "wait");
      // The run's page in the person's own browser: their own shell only, never for an agent or over MCP. Only a page
      // RightNow named for this run opens (openRunPage), and the page is printed whatever opens.
      const open = bool(p, "open");
      if (open && (io.json || io.entry !== "shell")) throw usage("--open opens the run's page for a person in their own shell, so it goes without --json.", "Leave --open out: the run's page is in data.run_url.");
      const openPage = (d: RunData, s: Session): void => {
        if (open) openRunPage(d.run_url, id, s.base);
      };
      if (bool(p, "watch")) {
        if (waits || str(p, "until") !== undefined || p.flags.has("timeout")) {
          throw usage("--watch follows the run until it ends, so it goes with no --wait, --until or --timeout.", `Follow the run: ${nextLine(runWatch(id))}`);
        }
        if (io.waitCapS !== undefined) throw usage("--watch is not a tool call: one call over MCP waits a bounded time.", `Over MCP, follow a run with: ${nextLine(runUntilDone(id))}`);
        const session = await current();
        let first: RunData;
        try {
          first = await readRun(session, id, io.signal ? { signal: io.signal } : {});
        } catch (e) {
          // A Ctrl-C during the first read cancels that read: a stop, never a fault.
          if (io.signal?.aborted) return stoppedWatch(id, null, marks());
          // RightNow not reached, or a sign-in to make first: the same watch follows the run once it can.
          throw e instanceof CliError && (e.exit === "network" || e.exit === "auth") ? watchEnds(e, id) : e;
        }
        openPage(first, session);
        return watchRun({ session, id, first, io });
      }
      const until = str(p, "until");
      // A wait for the run's end lasts as long as a run does (hours, its queue included); a wait for one move stays short.
      const timeout = num(p, "timeout", 1, until === "done" ? UNTIL_DONE_MAX_S : 3600);
      if (until !== undefined && until !== "done") throw usage("--until takes done.", `Wait until the run is done: ${nextLine(runUntilDone(id))}`);
      if (until !== undefined && !waits) throw usage("--until goes with --wait.", `Wait until the run is done: ${nextLine(runUntilDone(id))}`);
      if (timeout !== undefined && !waits) throw usage("--timeout goes with --wait.", `Wait on the run: ${nextLine(runWait(id))}`);
      // A wait given --timeout keeps it in the step that names the same wait again (next, and the person's block
      // beside it), so an agent that waits in short rounds is never handed the six-hour wait. Over MCP a call keeps it
      // only when it asked for a longer wait than MCP_CALL_WAIT_S (mcp.ts lets it, up to its own cap).
      const keep = timeout !== undefined && (io.waitCapS === undefined || timeout > MCP_CALL_WAIT_S) ? timeout : undefined;
      const again = waitAgain(id, until !== undefined, keep);
      // Over MCP a wait ends by io.waitCapS as one whole call: the sign-in check and the first read count, and the wait
      // gets the time left. A first read that is not back by then is cancelled, and the same wait is named again. In a
      // terminal a Ctrl-C cancels it.
      const end = waits ? callEnd(io) : null;
      const waitS = timeout ?? (until ? UNTIL_DONE_DEFAULT_S : 600);
      // In a terminal a --timeout bounds the whole call from here, the first read and the end's last read included, on
      // a clock no wall-clock step moves: a wait sized to a host's tool limit ends within it. The wait's own time (waitEnd)
      // is counted on the same clock, with or without --timeout, so a first read read again while RightNow is lost takes
      // its time out of the wait's, never a separate wall clock.
      const mono = monoOf(realClock);
      const waitEnd = mono() + waitS * 1000;
      const budget = waits && end === null && timeout !== undefined ? waitEnd : null;
      // In a terminal the wait is never silent, its first read included: while RightNow is not reached or asks to wait,
      // the run's page and why the wait goes on, once, on stderr. Nothing of it in a pipe, under --json or over MCP.
      let lostSaid = false;
      const onLost = (e: CliError, pauseMs: number): void => {
        if (lostSaid || !live(io)) return;
        lostSaid = true;
        const m = marks();
        const sayNow = sayTo(io, m);
        sayNow(`View the run at ${runPage(id)}`);
        sayNow(`${m.going} ${lostWords(e, pauseMs)}, for at most ${span(waitS)}. Ctrl-C stops waiting, not the run.`);
      };
      let got: { session: Session; first: RunData; spent_ms: number };
      try {
        got = await byEnd(
          end,
          async (signal) => {
            // In a terminal a --timeout's budget bounds the sign-in check here, and the first read below by its own
            // deadline, the same budget, so the first read ends with its own answer when the budget runs out.
            const session = budget === null ? await current() : await byEnd(budget, () => current(), again, io.signal, mono);
            const stop = signal ?? io.signal;
            // A wait's first read is read again within the wait's time when RightNow is not reached or asks to wait, as
            // its later reads are: never an end at once, and never past the wait's time (waitEnd, which is the budget
            // when --timeout is given). It counts on the wait's forward-only clock. Over MCP it gives up a second
            // before the call's end, so a read RightNow keeps refusing ends with its own code (rate_limited and its
            // retry_after_s), never as a call RightNow did not answer.
            const by = Math.min(waitEnd, end === null ? Infinity : mono() + (end - Date.now()) - 1_000);
            if (waits) return { session, ...(await firstRead({ session, id, until: by, again, onLost, ...(stop ? { signal: stop } : {}) })) };
            return { session, first: await readRun(session, id, stop ? { signal: stop } : {}), spent_ms: 0 };
          },
          again,
          io.signal,
        );
      } catch (e) {
        if (waits && end === null && io.signal?.aborted) return stoppedEarly(id, again, until !== undefined);
        throw e;
      }
      const { session, first } = got;
      openPage(first, session);
      if (!waits) {
        const read = await withDetail(session, first);
        const here = io.servesKits !== false;
        return runResultOf(read, runText(read, here, session.fixed), here);
      }
      const left = end !== null ? Math.max(0, (end - Date.now()) / 1000) : budget !== null ? Math.max(0, (budget - mono()) / 1000) : Infinity;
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
      if (!lostSaid || first.run_url !== runPage(id)) say(`View the run at ${first.run_url}`);
      if (!settled(first) && !(until && endedStep(first))) say(`${m.going} Waiting ${until ? "until it is done" : "for it to move"} (at most ${span(Math.round(capS))}). Ctrl-C stops waiting, not the run.`);
      say(watchLine(first, m, true));
      // A step only the person takes that the run already waits on is said once, now, to an agent too: a wait started
      // again on it (a new session) never sits silent until its time is up. The wait then goes on without saying it again.
      if (unpaid(first)) event(io, { event: "run_waits_on_person", action: "pay", link: first.run_url });
      const stages = until !== undefined && status.on ? stageList(m) : null;
      // A wait for the end that shows no stages reads on in the run's events from where this process's last wait on it
      // stopped (an MCP server's earlier call), never the whole log again.
      const feedKey = `${session.base} ${id}`;
      const feed: RunFeed | null = until !== undefined && stages === null ? { cursor: WAIT_CURSORS.get(feedKey) ?? null, order_state: null, off: false } : null;
      let last = first;
      let movedAt = mono();
      status.set((frame) => waitingText(frame, last, mono() - movedAt, m, stages?.live(frame, Date.now()) ?? null));
      let w: Waited;
      try {
        w = await waitForRun({
          session,
          id,
          first,
          capS,
          signal: io.signal,
          until: until ? "settled" : "move",
          onRead: (d) => {
            if (progressKey(d) !== progressKey(last)) movedAt = mono();
            last = d;
          },
          // A person's terminal reads the events at once, so the live line names the stage under way from the start.
          ...(stages ? { onEvents: (events: RunEvent[]) => void stages.add(events), firstSleepMs: 0 } : {}),
          ...(feed ? { feed } : {}),
        });
      } finally {
        status.stop();
        if (feed?.off) WAIT_CURSORS.delete(feedKey);
        else if (feed?.cursor) WAIT_CURSORS.set(feedKey, feed.cursor);
      }
      // Stopped with Ctrl-C: the run goes on, and the wait says so, never that it reached its time limit.
      if (end === null && io.signal?.aborted) return stoppedWait(w, until !== undefined, keep);
      // A run that ended is read once more in full: its best fit, fit table and kits (the detail) go with the news.
      const ended = w.settled || endedStep(w.data) || w.data.state === "no_gain" || w.data.state === "failed";
      // Within what a --timeout leaves: once it is spent, the run read the wait ended on is the answer.
      const detailed = async (): Promise<Waited> => {
        if (budget === null) return { ...w, data: await withDetail(session, w.data) };
        const rest = budget - mono();
        const d = rest > 0 ? await within(() => withDetail(session, w.data), rest) : LATE;
        return d === LATE ? w : { ...w, data: d };
      };
      // The run's page stays on stdout unless the same terminal already shows it, so stdout sent to a file keeps it.
      return waitedResult(ended && end === null ? await detailed() : w, until !== undefined, { viewed: saidHere(io), timeout: keep, here: io.servesKits !== false, fixed: session.fixed });
    },
  },
  {
    words: ["trace", "upload"],
    summary: "Send a checked trace (numbers and a few fixed words, never a prompt or an output) to a run that has not started. Check it first with `trace show`.",
    params: [
      { name: "file", type: "string", positional: true, required: true, description: "The trace file (rightnow-trace.v1)." },
      { name: "run", type: "string", required: true, description: "The run id." },
      { name: "dry-run", type: "boolean", description: "Print the exact body that would be sent, and send nothing." },
    ],
    booleans: ["dry-run"],
    readOnly: false,
    async run(p, io) {
      only(p, ["run", "dry-run"]);
      const trace = readTraceFile(positional(p, 2, "trace file"));
      const id = req(p, "run", "the run id");
      if (!ID.test(id)) throw usage("--run is not a run id.");
      // Exactly the checked object, so nothing the check did not see can leave.
      const { body, gz } = uploadBody(trace);
      if (body.length > TRACE_MAX_UNPACKED) throw new CliError("trace_too_big", "The trace is larger than RightNow takes in one upload (24 MiB unpacked).", "refused", traceSmaller(trace.source));
      const sha = createHash("sha256").update(body).digest("hex");
      const tooBig = gz.length > TRACE_MAX_PACKED;
      if (bool(p, "dry-run")) {
        return {
          command: "trace upload",
          data: { dry_run: true, run: id, bytes: body.length, gzip_bytes: gz.length, too_big: tooBig, sha256: sha, body: trace },
          text: `Nothing was sent. This is the exact body (${fmt(body.length)} bytes, ${fmt(gz.length)} packed, sha256 ${sha.slice(0, 12)}):
${body.toString("utf8")}${tooBig ? `\nIt is larger than RightNow takes in one upload (4.5 MB packed): ${shorterTrace(trace.source)}.` : ""}`,
        };
      }
      if (tooBig) throw new CliError("trace_too_big", "The trace is larger than RightNow takes in one upload (4.5 MB packed).", "refused", traceSmaller(trace.source));
      const r = await sendUnlessStopped<Record<string, unknown>>(await current(), io, {
        method: "PUT",
        path: `/optimizations/${id}/trace`,
        raw: { bytes: gz, type: "application/json", encoding: "gzip" },
        // Cut only after 120 s in which the connection takes no new part of it, then 120 s for the answer. The system holds
        // up to about half a MB before it takes the next part, so only an uplink under about 4 KB/s is cut while it sends.
        sendIdleMs: 120_000,
        timeoutMs: 120_000,
      });
      if (r.body?.sha256 !== sha) throw new CliError("trace_upload_mismatch", "The server's copy of the trace differs from this one.", "network", "Run the upload again.");
      const sum = summarize(trace);
      return { command: "trace upload", data: { run: id, accepted: r.body?.accepted === true, rows: n(r.body?.rows), sha256: sha }, text: `Trace sent to run ${id}: ${fmt(sum.requests)} requests, sha256 ${sha.slice(0, 12)}.` };
    },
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
      await checkPin(session, pin);
    } catch (e) {
      // A sign-in this call just made in another workspace is ended at once, on RightNow and here: commands that take
      // no pin (runs, kit pull, deploy) must never act in it. A session that was here before, or that another call saved
      // since, is left as it was, and the sign-in that moves this machine names the same scope and workspace (rule 6).
      const ended = e instanceof CliError && e.code === "other_workspace" && ours && (await endIssued(session));
      if (e instanceof CliError && e.code === "other_workspace") {
        throw new CliError(e.code, e.message, e.exit, e.hint, { data: e.data, human: e.human, next: [retryOf(!ended || bool(p, "new"), bool(p, "request"), pin).next] });
      }
      throw e;
    }
    return r;
  };
}

/**
 * Ends the sign-in a login call issued (`session`, read right after it): revoked on RightNow when it answers, and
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
    if (now === null || now.api !== session.base || now.refresh_token !== session.creds.refresh_token) return false;
    try {
      await call(session.base, { method: "POST", path: "/token/revoke", body: { token: session.creds.refresh_token }, timeoutMs: 10_000 });
    } catch {
      // Deleted here even so: the console's Signed-in terminals page ends it on RightNow.
    }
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
export function kitPullCommand(d: { keys?: Readonly<Record<string, string>>; session?: () => Promise<Session> } = {}): Command {
  return {
    words: ["kit", "pull"],
    summary: "Download a paid kit, check its signature and every file, and unpack it into a folder that becomes its kit home. Installs nothing.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id." },
      { name: "dir", type: "string", description: "The folder to put the kit in (default: the current folder). It becomes the kit home: give it to every kit command and to rightnow update." },
      { name: "gpu", type: "string", description: "The GPU type whose kit to pull, one kit per GPU type (default: the run's best fit)." },
      SHARED_PARAM,
    ],
    booleans: [SHARED_PARAM.name],
    readOnly: false,
    async run(p, io) {
      only(p, ["dir", "gpu", SHARED_PARAM.name]);
      const id = runId(p, 2);
      const gpu = str(p, "gpu")?.toLowerCase();
      if (gpu !== undefined && !GPU_KIND.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
      // Windows drops a dot or a space at the end of a folder's name, so the folder made would not be the one named,
      // and its access list could not be set: refused before anything is asked.
      const dir = str(p, "dir") ?? ".";
      const last = dir.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
      if (process.platform === "win32" && last !== "." && last !== ".." && /[. ]$/.test(last)) {
        throw usage("--dir ends in a dot or a space, which Windows drops from a folder's name.", "Give the folder without the dot or the space at its end.");
      }
      const session = d.session ? await d.session() : undefined;
      // One kit per GPU type: RightNow serves a run's kit by its id alone today, so --gpu is checked here against the
      // run's own kits (or its GPU), and a GPU type the run made no kit for is refused before anything downloads. The
      // pull then checks the signed list's own GPU against it, so a kit for another type is never installed.
      if (gpu !== undefined) await kitFor(session ?? (await current()), id, gpu);
      // A cancelled MCP call stops the download (the next pull resumes it), and its progress reaches the agent.
      return pullCommand({ id, dir, io, session, keys: d.keys, shared: bool(p, SHARED_PARAM.name), ...(gpu !== undefined ? { gpu } : {}) });
    },
  };
}
