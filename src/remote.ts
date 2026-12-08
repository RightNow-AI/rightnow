import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { basename, dirname, resolve } from "node:path";
import { apiBase, call, requestClosed, toError, unreadable4xx, utcTime } from "./api/client.ts";
import { BrowserEnded, ParRefused, REQUEST_ID, browserLines, browserHere, openBrowser, startBrowser, type BrowserOutcome, type BrowserWait } from "./auth/browser.ts";
import { ERRORS, SIGN_IN_HINT } from "./core/codes.ts";
import { signIn } from "./core/human.ts";
import type { Env } from "./auth/session.ts";
import type { BrowserPending } from "./auth/store.ts";
import { defaultLabel, holdsOrderScope, LABEL, pendingHere, PLAIN_SCOPE, poll, start, type Polled, type SignInScope } from "./auth/login.ts";
import { authed, clean, current, REQUEST_SCOPE, type Session } from "./auth/session.ts";
import { hostLabel } from "./core/agent.ts";
import { askFlags, candidateWords, oneJobAsk, oneJobClosed, oneJobRows, orderBody, readCandidates, readQuoteLines, readRunOneJob, runOneJobLines, targetWords, type Candidate, type RunOneJob, type Target } from "./one-job.ts";
import { store } from "./auth/store.ts";
import type { Command } from "./commands.ts";
import { bool, num, only, req, str, type Parsed } from "./core/args.ts";
import { CliError, EXIT, OPTIMIZATIONS_PAGE, runPage, tellPerson, usage, type ExitName } from "./core/errors.ts";
import { pathArg, positional, readTraceFile } from "./core/files.ts";
import { approveInBrowser, approveTerminal, DEVICE_PAGE, orderPage, pay, runUntilDone, runWait } from "./core/human.ts";
import { isModelId } from "./machine/hf.ts";
import { approveLines, event, fmt, MCP_CALL_WAIT_S, nextLine, nextStep, personHint, selfArgv, table, type Io, type Next, type Result } from "./core/output.ts";
import { colourOn, dimLine, marks, paintLines, rows } from "./core/style.ts";
import { readHome, writeHome } from "./kit/home.ts";
import { ID } from "./kit/manifest.ts";
import { downloadEvents, pullKit, type Pulled } from "./kit/pull.ts";
import { nowUtc, summarize, type Trace } from "./trace/trace.ts";
import { liveLine, type LiveLine, type LiveTerminal, type Ticker } from "./core/live.ts";
import { realClock, sleep, type WaitClock } from "./core/clock.ts";
import { backLine, lostLine, pageFrom, passing, RECONNECT_FIRST_MS, RECONNECT_GIVE_UP_MS, RECONNECT_MAX_MS, RUN_STAGE_W, RUN_STAGES, RUN_STATUSES, RUN_STEPS, type RunEvent } from "./logs/logs.ts";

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
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// "waiting": the run has not started measuring yet (requested, quoted, being checked or queued for its GPU).
// verified: the kit passed its own verify on the customer's machine (once 2.0.0 is the oldest release answered).
const STATES = ["waiting", "measuring", "provisional", "confirmed", "verified", "no_gain", "failed"] as const;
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
// The words a preference may be (the API's own list). Which of them RightNow takes today is the catalog's to say.
const PREFERENCES = ["speed_per_user", "throughput", "first_token", "cost"] as const;
const ORDER_STATES = ["requested", "quoted", "declined"] as const;
// Why no run can take an order (the road's closed words), on a check and on an order declined at its ask; private_model
// is the ask's own refusal of a private model. Any other word reads "unknown".
const CANNOT_RUN_WHY = ["engine_card", "gated_model", "not_a_text_model", "weights_do_not_fit", "listing_files", "custom_code", "second_model",
  "config_path", "gpus_do_not_split", "gpu_count_off_road", "params_over_limit", "private_model"] as const;
// Each of those words as a person reads it, on a check's reach row and an order's declined row. The JSON keeps the code.
const CANNOT_RUN_WORDS: Readonly<Record<(typeof CANNOT_RUN_WHY)[number], string>> = {
  engine_card: "RightNow does not run this GPU type or engine yet",
  gated_model: "the model is gated on Hugging Face",
  private_model: "the model is private on Hugging Face",
  not_a_text_model: "it is not a text model",
  weights_do_not_fit: "its weights do not fit these GPUs",
  listing_files: "its files did not read on Hugging Face, check the name",
  custom_code: "it needs its own code to load, which RightNow does not run yet",
  second_model: "it needs a second model",
  config_path: "its config is one RightNow does not read yet",
  gpus_do_not_split: "it does not split across this many GPUs",
  gpu_count_off_road: "RightNow does not run it on this many GPUs",
  params_over_limit: "it is larger than RightNow takes today",
};
// The cannot-run words another GPU count may answer differently: a check that meets one names the count to try.
const OTHER_COUNT_WHY: readonly string[] = ["weights_do_not_fit", "gpus_do_not_split", "gpu_count_off_road"];
// Why a stored order carries no quote yet: a request in the largest sizes (quoted on its run page), or (engine_cannot_run) never.
const UNQUOTED = ["prices_unpublished", "size_unreadable", "gpu_unlisted", "band_unpriced", "engine_cannot_run", "engine_by_hand"] as const;
const GAIN_STATES = ["measured", "none_yet"] as const;

// ---- what RightNow takes for an order (GET /catalog, 2.2.0): RightNow's one catalog, the same object the console's
// order form draws, so this CLI holds no GPU list of its own. Every member is checked: GPU kinds and architectures by
// pattern, vendors and preferences as closed words, model ids by isModelId, whole numbers in range. Anything else is
// dropped, never shown. A GPU's name is its kind in capitals (b200 is B200): the API's own name is never read.
const ARCHITECTURE = /^[A-Z][A-Za-z0-9]{0,47}For[A-Z][A-Za-z]{0,31}$/;
const VENDORS = ["nvidia", "amd"] as const;
const MAX_GPUS = 64;

export interface Catalog {
  gpus: { kind: string; name: string; vendor: (typeof VENDORS)[number] | null; counts: number[] }[];
  preferences: (typeof PREFERENCES)[number][];
  auto_quote: { max_params: number; models: { architecture: string; gpu: string; counts: number[] }[] };
  measured: { hf_repo: string; gpu: string; count: number }[];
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
  const aq = objects([o.auto_quote])[0] ?? {};
  const maxParams = typeof aq.max_params === "number" && Number.isSafeInteger(aq.max_params) && aq.max_params >= 0 ? aq.max_params : 0;
  return {
    gpus,
    preferences: PREFERENCES.filter((p) => offered.includes(p)),
    auto_quote: {
      max_params: maxParams,
      models: objects(aq.models).flatMap((m) => {
        const gpu = kindOf(m.gpu);
        const counts = countsOf(m.counts);
        return typeof m.architecture === "string" && ARCHITECTURE.test(m.architecture) && gpu !== null && counts.length > 0
          ? [{ architecture: m.architecture, gpu, counts }] : [];
      }),
    },
    measured: objects(o.measured).flatMap((m) => {
      const gpu = kindOf(m.gpu);
      return typeof m.hf_repo === "string" && m.hf_repo.length <= 193 && isModelId(m.hf_repo) && gpu !== null && gpuCount(m.count)
        ? [{ hf_repo: m.hf_repo, gpu, count: m.count }] : [];
    }),
  };
}

async function readCatalogOf(session: Session): Promise<Catalog> {
  const r = await authed<unknown>(session, { method: "GET", path: "/catalog" });
  return readCatalog(r.body);
}

const CATALOG_NEXT = (): Next => nextStep(["catalog"], null);

/** An order the catalog does not take is refused here, before anything is asked: the field and what the catalog offers. */
function inCatalog(c: Catalog, gpu: string, count: number, preference: string): void {
  const refuse = (field: "gpu" | "count" | "preference", message: string, offered: (string | number)[]) =>
    new CliError("not_in_catalog", message, "refused",
      `Nothing was asked. RightNow takes ${offered.length ? offered.join(", ") : "none"} for --${field} today. Show the person, and ask again with one of those if they want. rightnow catalog --json lists all of it.`,
      { data: { field, offered }, next: [CATALOG_NEXT()] });
  const g = c.gpus.find((x) => x.kind === gpu);
  if (!g) throw refuse("gpu", `RightNow does not take the GPU type ${gpu} today.`, c.gpus.map((x) => x.kind));
  if (!g.counts.includes(count)) throw refuse("count", `RightNow does not take ${count}x ${g.name} today.`, g.counts);
  if (!(c.preferences as readonly string[]).includes(preference)) throw refuse("preference", `RightNow does not take the preference ${preference} today.`, c.preferences);
}

/** Counts as a person reads them: "1", "1 or 2", "1, 2, 4 or 8". */
const countWords = (counts: readonly number[]): string =>
  counts.length > 1 ? `${counts.slice(0, -1).join(", ")} or ${counts.at(-1)}` : counts.join("");

function catalogText(c: Catalog): string {
  const on = (gpu: string, counts: number[]) => `${counts.join(", ")}x ${c.gpus.find((g) => g.kind === gpu)?.name ?? gpu}`;
  const first = c.gpus[0];
  return [
    "What RightNow takes for an optimization today:",
    // One GPU type a line: its name, the flag that names it, and how many of it a run takes at once.
    ...(c.gpus.length ? ["  GPUs:", ...c.gpus.map((g) => `    ${g.name} (--gpu ${g.kind}): ${countWords(g.counts)} at once`)] : ["  GPUs: none"]),
    `  preferences: ${c.preferences.length ? c.preferences.join(", ") : "none"}`,
    `  quoted at once: ${c.auto_quote.max_params > 0 && c.auto_quote.models.length
      ? `${c.auto_quote.models.map((m) => `${m.architecture} on ${on(m.gpu, m.counts)}`).join(", ")}, up to ${fmt(c.auto_quote.max_params)} parameters`
      : "none today"}`,
    `  gain measured: ${c.measured.length ? c.measured.map((m) => `${m.hf_repo} on ${on(m.gpu, [m.count])}`).join(", ") : "none yet"}`,
    "Another model on these GPUs is a request only in the largest sizes, quoted on its run page. Anything else no run can take yet is answered not yet, with its reason.",
    // The free fit check comes first: it orders nothing. <org/name> is a placeholder, so this is a line for a person only.
    first ? `Next: rightnow check <org/name> --gpu ${first.kind} --count ${first.counts[0]}` : "Nothing can be asked from this terminal today.",
  ].join("\n");
}

// ---- the order form's fields, as `optimize` sends them and `check` asks about them. Every field is checked here, so a
// typo never reaches RightNow, and only these fields are sent.
/** A workspace's public slug, the only shape --workspace takes and the only one read back from RightNow. */
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

const WORKSPACE_PARAM: Command["params"][number] = {
  name: "workspace",
  type: "string",
  description: "The workspace this must run in, by its slug (the console's prompt carries it). A sign-in in any other workspace is refused with exit 4, and nothing is sent.",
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
  const slug = slugOf(r.body);
  if (slug === null) throw new CliError("workspace_unverified", "RightNow did not say which workspace this sign-in is in, so nothing was sent.", "auth", ERRORS.workspace_unverified.next);
  if (slug !== pin) throw new CliError("other_workspace", `This machine is signed in to another workspace, not ${pin}. Nothing was sent.`, "auth", ERRORS.other_workspace.next);
}

const ORDER_PARAMS: Command["params"] = [
  { name: "model", type: "string", positional: true, required: true, description: "The Hugging Face model, as org/name." },
  { name: "gpu", type: "string", required: true, description: "The GPU type the kit is for, as rightnow catalog names it (b200). Up to four candidates, comma separated (b200,h200, or b200:1,h200:2 with each count): RightNow answers each with its level and a free fit verdict, and proposes the best fit." },
  { name: "count", type: "number", description: "How many GPUs of that type: one of the counts rightnow catalog lists for it. Needed unless each --gpu entry carries its own count." },
  { name: "target-ms", type: "number", description: "The target, with --at-load: the ms a token a user should see (0.1 to 10000). An input and a stop rule, never a promise." },
  { name: "at-load", type: "number", description: "With --target-ms: at how many requests at once (1 to 256)." },
  { name: "yours-today", type: "string", description: "The file rightnow bench wrote with --out, sent as Yours today: the person's own numbers, measured with their yes. Never called stock and never used for a price." },
  { name: "today-gpu", type: "string", description: "With --yours-today: the GPUs it was measured on, as kind:count (default: the first --gpu)." },
  { name: "preference", type: "string", enum: PREFERENCES, description: "What to make faster first (default speed_per_user): one of the preferences rightnow catalog lists." },
  { name: "engine", type: "string", description: "The serving engine the kit is for, only if the person names one (vllm). Without it RightNow picks." },
  { name: "engine-version", type: "string", description: "That engine's version, only with --engine." },
  WORKSPACE_PARAM,
];

function orderAsk(p: Parsed) {
  only(p, ["gpu", "count", "preference", "engine", "engine-version", "workspace", "target-ms", "at-load", "yours-today", "today-gpu"]);
  const model = positional(p, 1, "model");
  if (model.length > 193 || !isModelId(model)) throw usage("That is not a Hugging Face model name.", "Give it as org/name, as on its Hugging Face page.");
  const gpuArg = req(p, "gpu", "the GPU type, such as b200");
  const countArg = num(p, "count", 1, MAX_GPUS);
  if (countArg !== undefined && !Number.isInteger(countArg)) throw usage("--count takes a whole number of GPUs.");
  if (countArg === undefined && !gpuArg.includes(":")) throw usage("--count is required: how many GPUs of that type, such as --count 1.");
  const preference = str(p, "preference") ?? "speed_per_user";
  if (!(PREFERENCES as readonly string[]).includes(preference)) throw usage(`--preference takes ${PREFERENCES.join(", ")}.`);
  const engine = str(p, "engine");
  const engineVersion = str(p, "engine-version");
  if (engine !== undefined && !ENGINE.test(engine)) throw usage("--engine takes an engine's name, such as vllm.");
  if (engineVersion !== undefined && (engine === undefined || !ENGINE_VERSION.test(engineVersion))) throw usage("--engine-version takes a version, and only with --engine.");
  const ask = oneJobAsk(p, gpuArg, countArg, engine, engineVersion);
  const gpu = ask.candidates[0]!.gpu_kind;
  const count = ask.candidates[0]!.gpu_count;
  if (!GPU_KIND.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
  const body = orderBody({ hf_repo: model, preference, ...(engine ? { engine } : {}), ...(engineVersion ? { engine_version: engineVersion } : {}) }, ask);
  // What today's order takes besides the GPU, as it was read: the preference when not the default, the engine and its
  // version, and the workspace pin, which guards the order as it guarded the check.
  const kept = { preference: preference === "speed_per_user" ? undefined : preference, engine, "engine-version": engineVersion, workspace: pinOf(p) ?? undefined };
  // The same order as today's, for the one_job_closed hint of the command that met it: one GPU type, no target and no
  // Yours today, everything else as asked.
  const today = (words: "check" | "optimize") => nextLine(nextStep([words], { name: "model", value: model }, { gpu, count: String(count), ...kept }));
  // The same ask again, every flag as it was read, for check's next: following it orders the body this check sent. Yours
  // today goes by its full path, so the line runs from any folder and over MCP.
  const yoursToday = str(p, "yours-today");
  const again = { ...askFlags(ask, yoursToday !== undefined ? resolve(pathArg(yoursToday)) : undefined), ...kept };
  return { model, gpu, count, preference, body, ask, today, again, kept };
}

// ---- what an ask would get, asked without asking (POST /check, 2.2.0): the same decision the order ask makes, with
// nothing stored. Every member is checked as closed words, ids and whole numbers. The quote is the published list price
// today, an estimate: the order's own quote, fixed when it is asked, is what the owner pays.
const REACH = ["quote_at_once", "quote_by_hand", "cannot_run"] as const;
const REACH_WORDS: Readonly<Record<(typeof REACH)[number], string>> = {
  quote_at_once: "quoted at once",
  quote_by_hand: "a request: its quote comes on its run page",
  cannot_run: "no run can take it yet",
};
export const ESTIMATE_TEXT = "Estimated at today's prices. The order's quote is what you pay.";

export interface CheckData {
  model: string | null;
  gpu: string | null;
  count: number | null;
  reach: (typeof REACH)[number] | "unknown";
  why: (typeof CANNOT_RUN_WHY)[number] | "unknown" | null;
  declined_reason: (typeof DECLINED_REASONS)[number] | "unknown" | null;
  quote: { run_cents: number | null; kit_cents: number | null; kit_less_run_cents: number | null; run_minutes: number | null } | null;
  unquoted: (typeof UNQUOTED)[number] | "unknown" | null;
  gain_state: (typeof GAIN_STATES)[number] | "unknown" | null;
  step: Step;
}

const cents = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const orNull = <T extends string>(v: unknown, list: readonly T[]): T | "unknown" | null => (v === null || v === undefined ? null : word(v, list));

export function readCheck(b: Record<string, unknown>): CheckData {
  const q = b.quote === null || b.quote === undefined ? null : objects([b.quote])[0] ?? null;
  return {
    model: typeof b.model === "string" && b.model.length <= 193 && isModelId(b.model) ? b.model : null,
    gpu: kindOf(b.gpu),
    count: gpuCount(b.count) ? b.count : null,
    reach: word(b.reach, REACH),
    why: orNull(b.why, CANNOT_RUN_WHY),
    declined_reason: orNull(b.declined_reason, DECLINED_REASONS),
    quote: q === null ? null : { run_cents: cents(q.run_cents), kit_cents: cents(q.kit_cents), kit_less_run_cents: cents(q.kit_less_run_cents), run_minutes: cents(q.run_minutes) },
    unquoted: orNull(b.unquoted, UNQUOTED),
    gain_state: orNull(b.gain_state, GAIN_STATES),
    step: readStep(b.step),
  };
}

const dollars = (c: number | null) => (c === null ? "?" : `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

function checkText(c: CheckData, asked: { model: string; candidates: readonly Candidate[]; target: Target | null }): string {
  const q = c.quote;
  // The step an order would take next: no order exists yet, so it reads as what follows once ordered, and a check no
  // run can take names none.
  const noRun = c.reach === "cannot_run" || c.step?.code === "cannot_run";
  const step = c.step && !noRun ? stepLine(c.step) : null;
  return [
    `${c.reach === "cannot_run" ? marks().failed : marks().done} Checked ${asked.model} on ${candidateWords(asked.candidates)}. Free: nothing was ordered or stored.`,
    ...rows([
      // What was asked about, in the run's own words: the target is an input and a stop rule.
      ["target", asked.target ? targetWords(asked.target) : null],
      ["reach", `${c.reach === "unknown" ? "unknown" : REACH_WORDS[c.reach]}${c.why !== null && c.why !== "unknown" ? ` (${CANNOT_RUN_WORDS[c.why]})` : ""}`],
      ["run", q ? dollars(q.run_cents) : null],
      ["kit", q ? `${dollars(q.kit_cents)}, less the run ${dollars(q.kit_less_run_cents)}` : null],
      ["run budget", q && q.run_minutes !== null ? `${fmt(q.run_minutes)} minutes` : null],
      ["gain", c.gain_state === "measured" ? "measured on this model" : c.gain_state === "none_yet" ? "none measured yet" : null],
      ["once ordered", step === null ? null : step.replace(/^\s*next step: /, "")],
    ]),
    ...(q ? [`  ${ESTIMATE_TEXT}`] : []),
  ].join("\n");
}

export interface OrderData {
  id: string;
  state: (typeof ORDER_STATES)[number] | "unknown";
  unquoted: (typeof UNQUOTED)[number] | "unknown" | null;
  gain_state: (typeof GAIN_STATES)[number] | "unknown" | null;
  waiting_on: WaitingOn;
  run_minutes: number | null;
  /** The run's page in the console, where the owner checks the quote and pays: RightNow's own site only. */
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

/** A stored order as the CLI hands it on. An answer without an order id the CLI can use is no answer. */
export function readOrder(b: Record<string, unknown>): OrderData {
  if (typeof b.id !== "string" || !ID.test(b.id)) throw new CliError("server", "RightNow's answer to the order was not complete.", "network", `Check with rightnow runs --json whether the order was stored before you ask again. ${tellPerson(null, "If it repeats")}`);
  const opt = <T extends string>(v: unknown, list: readonly T[]) => (v === undefined || v === null ? null : word(v, list));
  return {
    id: b.id,
    state: word(b.state, ORDER_STATES),
    unquoted: opt(b.unquoted, UNQUOTED),
    gain_state: opt(b.gain_state, GAIN_STATES),
    waiting_on: waitingOn(b.waiting_on),
    run_minutes: minutes(b.run_minutes),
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
 * The order ask's idempotency key: "o" plus 40 hex of the sha256 of the exact body and the UTC hour it was asked in
 * (2.2.0). A retry of the same body within the same hour after a lost answer carries the same key, so RightNow gives
 * the first answer back instead of a second order. A different body or hour reads as a different key.
 */
export function idempotencyKey(body: Record<string, unknown>, at: Date): string {
  const iso = at.toISOString();
  return "o" + createHash("sha256").update(JSON.stringify(body) + "|" + iso.slice(0, 13)).digest("hex").slice(0, 40);
}

/** Where a session a sign-out could not end on the server is ended by hand (the console's own page). */
export const END_SESSION_URL = DEVICE_PAGE;

/** The largest packed trace RightNow takes in one upload: its edge refuses a body over 4.5 MB before any code runs. */
export const TRACE_MAX_PACKED = 4_500_000;

/** The largest trace RightNow takes in one upload once unpacked (24 MiB): its route refuses a bigger body. */
export const TRACE_MAX_UNPACKED = 25_165_824;

const TRACE_SMALLER = "Nothing was sent. Cut the request log to fewer hours, run rightnow trace import <shorter log> --out <new file> --json, and upload that file.";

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

/** Said up front by trace import and trace check, when the trace will not fit one upload. Empty when it fits. */
export function uploadSizeText(u: UploadSize): string {
  if (!u.too_big) return "";
  return `\n  It will not fit one upload: ${fmt(u.bytes)} bytes unpacked and ${fmt(u.gzip_bytes)} packed, and RightNow takes at most 24 MiB unpacked and 4.5 MB packed. Keep fewer rows: import a shorter window of the request log into a new file.`;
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
}

function runRow(x: Record<string, unknown>): RunRow | null {
  if (typeof x.id !== "string" || !ID.test(x.id)) return null;
  return {
    id: x.id,
    model: s(x.model, 120),
    gpu_name: s(x.gpu_name, 64),
    gpu_count: n(x.gpu_count),
    engine: s(x.engine, 16),
    engine_version: s(x.engine_version, 40),
    state: word(x.state, STATES),
    kit_state: word(x.kit_state, KIT_STATES),
    waiting_on: waitingOn(x.waiting_on),
    step: readStep(x.step),
    created_utc: s(x.created_utc, 24),
  };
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
}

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
 * and how the run ended. Nothing else of the server's object passes (no sentence, no other member), so no text the
 * server wrote reaches an agent.
 */
export function runResult(v: unknown): RunResult | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const rows = (Array.isArray(r.rows) ? r.rows.slice(0, 64) : []).map(resultRow).filter((x): x is ResultRow => x !== null);
  return {
    grade: maybe(obj(r.grade).word, GRADES),
    headline: r.headline === undefined || r.headline === null ? null : resultRow(r.headline),
    rows,
    end: maybe(obj(r.end).result, RUN_ENDS),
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

/** A sign-in that finished, in a terminal: the workspace it is in, then the runs. */
const signedInText = (workspace: string): string => `${marks().done} Signed in to ${workspace}\n${NEXT_RUNS()}`;

/**
 * A sign-in that waited and is still not approved, in a terminal: its block is already on stderr above. It names the
 * step that has not happened yet (the Allow, the code's approval), never a refusal.
 */
const notYet = (same: "code" | "page", again: Next): string =>
  `${marks().going} ${same === "page" ? "Allow not pressed yet" : "Code not approved yet"}: the next login picks up the same ${same}\nThen run: ${nextLine(again)}`;

/** Over MCP, the seconds a login's poll leaves before the call's end, so its last token call ends in time. */
const POLL_MARGIN_S = 5;

/**
 * The call that finishes a pending sign-in: the same code, with --new kept when this sign-in replaces a working one.
 * With `device`, the wait for a code shown on a machine that could open a browser (--device, or a browser that could
 * not start): --device keeps that call on this very code, so a browser that starts working later never replaces a code
 * the person is typing.
 */
function loginAgain(renew: boolean, request = false, device = false): Next {
  const n = nextStep(["login"], null, { device: device || undefined, wait: "90", new: renew || undefined, request: request || undefined });
  return { ...n, arguments: { ...(device ? { device: true } : {}), wait: MCP_CALL_WAIT_S, ...(renew ? { new: true } : {}), ...(request ? { request: true } : {}) } };
}

/** The line that tries the browser sign-in again, as a person types it: what a code shown as a fallback names. */
const browserAgain = (renew: boolean, request: boolean): string => nextLine(nextStep(["login"], null, { new: renew || undefined, request: request || undefined }));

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

/** The keeper's own end when its browser could not start: never shown (its output goes nowhere), read by its exit code. */
const keeperNotStarted = (): CliError => new CliError("server", "The browser sign-in could not start here.", "network", "The call that started this one shows a code instead.");

/**
 * The browser record that still waits for this address and scope: this same CLI's keeper wrote it, its pid is alive
 * and its expiry has not passed. Anything else is cleared. `outcome` on a live record means a keeper already ended:
 * the watcher reads it, this function does not.
 */
function liveBrowser(base: string, env: Env, scope: SignInScope): BrowserPending | null {
  const r = store.readPending(env);
  if (r === null || !("method" in r) || r.api !== base || r.scope !== scope) return null;
  return stillWaits(r, env) ? r : null;
}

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
 * A later `login --json` (or an MCP call) while a browser sign-in waits: watch the record every 500 ms until it turns
 * into credentials, an outcome, or the time is up. The keeper does the waiting on the callback; this only reads.
 * `before` is the refresh token saved when the login command began (null: none), so the answer can tell a new sign-in
 * from the one that was already here. `link` is the page this call came to watch, as its record named it: only the
 * sign-in redeemed with that page's request id answers it. A record that names another page (a `login --new` since,
 * from any terminal on this config folder) is this page's record gone: its outcome, link and scope are never read,
 * cleared or handed back here.
 */
async function watchBrowser(base: string, env: Env, scope: SignInScope, waitS: number, again: Next, io: Io, deviceFlag: boolean, before: string | null, link: string): Promise<Result> {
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
  if (!io.json && waitS > 0) toPerson(io, browserLines(approveInBrowser(record.link, base, again).link, waitS));
  for (;;) {
    const r = own();
    if (r === null) return pageGone(base, env, scope, again, io, end, before, page);
    if (r.outcome) {
      store.clearPending(env);
      if (r.outcome === "access_denied") throw new CliError("access_denied", "The sign-in was turned down in the browser.", "auth", `Ask the person before you start again. ${SIGN_IN_HINT}`);
      if (r.outcome === "expired") throw new CliError("code_expired", "The sign-in expired before it was approved.", "auth", SIGN_IN_HINT, { human: signIn() });
      throw new CliError("server", "The sign-in ended without signing in.", "network", `Run the sign-in again: ${nextLine(again)}.`);
    }
    if (r.pid !== process.pid && !pidAlive(r.pid)) {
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
 * the listener holds, a denial, an expiry or a failed exchange is an answer, not a fallback.
 */
async function runBrowser(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, renew: boolean, request: boolean, deviceFlag: boolean, noBrowser: boolean, before: string | null): Promise<Result> {
  const who = label ?? defaultLabel(process.platform, process.arch, env);
  // --json without a keeper running: start one. The keeper waits the whole window, and this call answers with the
  // page at once. With a wait, this same call then watches it until the Allow (one call for an agent); the page's
  // link goes to stderr first, as a progress event.
  if (io.json && env.RIGHTNOW_LOGIN_KEEPER !== "1") {
    const started = await startKeeper(base, env, scope, who, io, noBrowser, renew);
    const d = started.data as { state?: unknown; method?: unknown; link?: unknown };
    // Over MCP the call answers at once, as before: the host shows the person the page from its result.
    if (waitS > 0 && io.waitCapS === undefined && d.state === "pending" && d.method === "browser" && typeof d.link === "string") {
      event(io, { event: "sign_in_waits", method: "browser", link: d.link });
      // The page this call answered with is the one it watches, even if its keeper ends before the watch begins.
      return watchBrowser(base, env, scope, waitS, again, io, deviceFlag, before, d.link);
    }
    return started;
  }
  let bw: BrowserWait;
  try {
    bw = await startBrowser(base, env, scope, who, Date.now());
  } catch (e) {
    throw new BrowserNotStarted(e);
  }
  const waitClamped = Math.max(60, Math.min(600, waitS > 0 ? waitS : 600));
  if (!io.json) toPerson(io, browserLines(bw.link, waitClamped, !noBrowser));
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
    if (e instanceof BrowserEnded) throw browserError(e.outcome, again);
    throw e;
  }
}

/** The CliError of a browser wait that ended without a sign-in. */
function browserError(outcome: BrowserOutcome, again: Next): CliError {
  if (outcome === "access_denied") return new CliError("access_denied", "The sign-in was turned down in the browser.", "auth", `Ask the person before you start again. ${SIGN_IN_HINT}`);
  if (outcome === "expired") return new CliError("code_expired", "The sign-in expired before it was approved.", "auth", SIGN_IN_HINT, { human: signIn() });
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
async function startKeeper(base: string, env: Env, scope: SignInScope, label: string, io: Io, noBrowser: boolean, renew: boolean): Promise<Result> {
  // RIGHTNOW_LOGIN_ENTRY is a test seam: an in-process caller (the MCP tests) runs under a host whose Bun.main is not
  // this CLI's entry, so the test names the entry file the keeper spawns. Nothing else sets it.
  const self = typeof env.RIGHTNOW_LOGIN_ENTRY === "string" && env.RIGHTNOW_LOGIN_ENTRY !== "" ? [process.execPath, env.RIGHTNOW_LOGIN_ENTRY] : selfArgv();
  // --new travels to the keeper: a keeper that read the saved sign-in would answer "already signed in" and never open
  // the browser the person asked for.
  const argv = [...self, "login", "--json", "--wait", "600", ...(renew ? ["--new"] : []), ...(noBrowser ? ["--no-browser"] : []), ...(scope === REQUEST_SCOPE ? ["--request"] : []), "--label", label];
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
    // A live keeper for this very API and scope: this call's own, or one a second window started at the same moment
    // (two agents sharing one config folder), so neither call turns the other's open page into a code. A keeper for
    // another scope never answers: its Allow would sign in without the scope this call asked for.
    if (r !== null && "method" in r && r.api === base && r.scope === scope && r.pid !== process.pid && pidAlive(r.pid)) {
      return browserPendingResult(base, env, r, loginAgain(false, scope === REQUEST_SCOPE), io, true);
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
async function runDevice(base: string, env: Env, scope: SignInScope, label: string | undefined, waitS: number, again: Next, io: Io, end: number | null, why: "device_flag" | "no_browser" | "fallback", renew: boolean, request: boolean): Promise<Result> {
  const started = await byEnd(end, () => start(base, env, label, undefined, scope, why), again, io.signal);
  const pd = started.pending;
  const retry = pd.why === "fallback" ? browserAgain(renew, request) : null;
  // A new code shown as a fallback under --json (and over MCP) is answered at once, whatever the wait: the person must
  // see it before anything waits on it. A code already shown is waited on for the seconds asked.
  const waitFor = retry !== null && started.fresh && io.json ? 0 : waitS;
  // A person: the block and the wait on stderr. With no wait, the pending answer shows the same block on stdout.
  if (!io.json && waitFor > 0) toPerson(io, [...codeLines(pd, retry), `${marks().going} Waiting up to ${waitFor} s for the approval...`]);
  let r: Polled;
  if (end === null) r = await poll(base, env, started, waitFor, undefined, io.signal);
  else {
    // The poll stops early enough for its last call to end in time. One that does not still saves the sign-in in
    // the background, and the call says the code is pending: the next login then reads signed in.
    const pollS = Math.max(0, Math.min(waitFor, (end - Date.now()) / 1000 - POLL_MARGIN_S));
    const polled = await within(() => poll(base, env, started, pollS, undefined, io.signal), Math.max(0, end - Date.now()), io.signal);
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
  /** The quote's run budget in minutes: the run's time once it starts. */
  run_minutes: number | null;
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
}

/** A whole number of minutes up to a week, or null. */
const minutes = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10_080 ? (v as number) : null);

/** GET /optimizations/{id}, read member by member. `signal` cancels the read (a wait that gave up on it). */
export async function readRun(session: Session, id: string, o: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<RunData> {
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${id}`, ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}), ...(o.signal ? { signal: o.signal } : {}) });
  return runFrom(id, r.body ?? {});
}

/** A run read as the API answers it (GET /optimizations/{id}, and the withdraw's answer): only the members named here. */
function runFrom(id: string, b: Record<string, unknown>): RunData {
  const order = obj(b.order);
  const trace = b.trace === null || b.trace === undefined ? null : obj(b.trace);
  return {
    id,
    order: { gpu_vendor: s(order.gpu_vendor, 8), gpu_name: s(order.gpu_name, 64), gpu_count: n(order.gpu_count), engine: s(order.engine, 16), engine_version: s(order.engine_version, 40) },
    state: word(b.state, STATES),
    kit_state: word(b.kit_state, KIT_STATES),
    waiting_on: waitingOn(b.waiting_on),
    run_minutes: minutes(b.run_minutes),
    held_at: utcTime(b.held_at),
    trace: trace ? { accepted: trace.accepted === true, rows: n(trace.rows) } : null,
    result: runResult(b.result),
    kit: typeof obj(b.kit).kit_id === "string" && ID.test(obj(b.kit).kit_id as string) ? { kit_id: obj(b.kit).kit_id as string, state: word(obj(b.kit).state, KIT_STATES) } : null,
    step: readStep(b.step),
    run_url: orderPage(b.run_url, id),
    withdrawn_reason: maybe(b.withdrawn_reason, WITHDRAWN_REASONS),
    declined_reason: maybe(b.declined_reason, DECLINED_REASONS),
    terms_version: typeof b.terms_version === "string" && TERMS_VERSION.test(b.terms_version) ? b.terms_version : null,
    ...withOneJob(b),
  };
}

function withOneJob(b: Record<string, unknown>): { one_job?: RunOneJob } {
  const j = readRunOneJob(b);
  return j === null ? {} : { one_job: j };
}

/**
 * The run's detail (GET /optimizations/{id}/detail): its one-job members (target, best fit, fit table, cost, kits per GPU
 * type) when RightNow sends them. Read beside the run read only where a person or an agent reads the whole run, never on
 * every poll. A detail that does not answer leaves the run read as it is.
 */
export async function withDetail(session: Session, d: RunData): Promise<RunData> {
  try {
    const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${d.id}/detail`, timeoutMs: 15_000 });
    const one = r.body?.one_job;
    const j = typeof one === "object" && one !== null ? readRunOneJob(one as Record<string, unknown>) : null;
    return j === null ? d : { ...d, one_job: j };
  } catch {
    return d;
  }
}

/** --gpu on kit pull: a GPU type this run made a kit for (its detail's kits, else its own GPU), or a refusal. */
async function kitFor(session: Session, id: string, gpu: string): Promise<void> {
  const run = await withDetail(session, await readRun(session, id));
  const kinds = run.one_job?.kits.map((k) => k.gpu_kind) ?? [];
  if (kinds.length ? kinds.includes(gpu) : (run.order.gpu_name ?? "").toLowerCase().replace(/\s+/g, "").includes(gpu)) return;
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
 * After `runs`, in a terminal: pull the newest run whose kit is ready or paid, else read the newest run, else start one
 * in the console. Newest by created_utc when the server gives it, else the server's own order.
 */
export function runsNext(items: readonly RunRow[]): string {
  if (items.length === 0) return `Next: start one on ${NEW_RUN_PAGE}`;
  const newest = [...items].sort(newestFirst);
  const kit = newest.find((x) => x.kit_state === "ready" || x.kit_state === "payment_pending");
  const step = kit ? nextStep(["kit", "pull"], { name: "id", value: kit.id }, { dir: runFolder(kit.id) }) : nextStep(["run"], { name: "id", value: newest[0]!.id });
  return `Next: ${personLine(step)}`;
}

/** Newest first by created_utc when the server gives it; rows without one keep the server's order, after the rest. */
const newestFirst = (a: RunRow, b: RunRow): number => (b.created_utc ?? "").localeCompare(a.created_utc ?? "");

// Who a waiting run in the list waits on, in a word that fits its State cell.
const ROW_WAITING: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none">, string>> = { quote: "quote", review: "review", payment: "pay", start: "GPU" };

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
  const ended = (x: RunRow) => x.state === "no_gain" || x.state === "failed";
  const mark = (x: RunRow): string => {
    // No gain is an end with an outcome, not a failure: it stays plain, and only a failed run is red.
    if (x.state === "no_gain") return m.going;
    if (x.state === "failed") return m.failed;
    // The API's step decides, as unpaid() does for one run; an API that names no step falls back to waiting_on. The
    // person's step comes before done, as on `rightnow run`: a ready kit whose newer kit waits on a payment is theirs.
    const code = x.step && x.step.code !== "unknown" ? x.step.code : null;
    const person = code !== null ? OWNER_PRESSES.includes(code) : x.waiting_on === "payment" || (x.state === "confirmed" && x.kit_state === "locked");
    if (person) return m.wait;
    return x.kit_state === "ready" || x.state === "verified" ? m.done : m.going;
  };
  const state = (x: RunRow): string =>
    x.state === "waiting" && x.waiting_on !== null && x.waiting_on !== "none" && x.waiting_on !== "unknown" ? `waiting: ${ROW_WAITING[x.waiting_on]}` : x.state.replace(/_/g, " ");
  const kit = (x: RunRow): string | null =>
    x.kit_state === "ready" ? "ready" : x.kit_state === "payment_pending" ? "clearing" : ended(x) ? "none" : x.kit_state === "locked" ? null : "unknown";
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
 * Whether withdraw asks before it sends: a person typing in their own terminal (stdin and stderr both one). Never under
 * --json, over MCP, in an agent's shell (which answers as if --json were given), a pipe or a script: there the bytes
 * and the one call stay as they were, and the agent asks the person first, as its guide and its host say.
 */
const withdrawAsks = (io: Io): boolean => !io.json && io.entry === "shell" && process.stdin.isTTY === true && io.tty?.err === true;

/** What a waiting order waits on, as withdraw's question names it. */
const ASK_WAITING: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none">, string>> = { quote: "RightNow's quote", review: "its checks", payment: "payment", start: "a GPU" };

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
    const ended = d.state === "failed" || d.state === "no_gain";
    const hint = toError(409, { error: { code: "request_not_open" } }, `/optimizations/${id}/withdraw`, "POST").hint;
    throw new CliError("request_not_open", `The order ${id} ${ended ? "already ended" : "has started"}: ${stateWords(d)}. Nothing was sent.`, "refused", hint);
  }
  const list = await authed<{ items?: unknown }>(session, { method: "GET", path: "/optimizations", signal }).catch(() => null);
  const items: unknown[] = list !== null && Array.isArray(list.body?.items) ? list.body.items : [];
  const row = items.map((x) => runRow((x ?? {}) as Record<string, unknown>)).find((x) => x?.id === id) ?? null;
  const model = row?.model && isModelId(row.model) ? row.model : null;
  const gpus = d?.order.gpu_name ? `${d.order.gpu_count ?? 1}x ${gpuWords(d.order.gpu_name)}` : null;
  const waits = d?.waiting_on && d.waiting_on !== "none" && d.waiting_on !== "unknown" ? `waiting on ${ASK_WAITING[d.waiting_on]}` : null;
  const m = marks();
  io.err(paintLines([`${m.wait} Withdraw order ${id}?`, ...rows([["model", model], ["GPUs", gpus], ["stage", waits]])].join("\n"), colourOn(true)));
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
/** The pay block of a run read: a quoted order not yet measuring starts once paid, a confirmed run's kit opens once paid. */
const payFor = (d: RunData) => pay(d.id, runPage(d.id), d.state === "waiting");

// The steps where the owner's press on the run's page comes next. The API's step decides (settling is RightNow's to
// settle, with nothing to pay); only an API that names no step falls back to the older waiting_on word.
// buy_kit (2.6.2): a run paid with its own hold, its hold settled, waits on the kit's own payment on the run's page.
const OWNER_PRESSES: readonly string[] = ["pay_run", "start_run", "kit_locked", "buy_kit"];
export const unpaid = (d: RunData) => {
  const step = d.step ?? null;
  return step !== null && step.code !== "unknown"
    ? OWNER_PRESSES.includes(step.code)
    : d.waiting_on === "payment" || (d.state === "confirmed" && d.kit_state === "locked");
};

/** A run that ended with no gain, under the terms of 2026-12-05: there is no kit, and the payment stays as credit. */
export const NO_GAIN_TEXT = "No gain was measured, so there is no kit. Your payment stays as credit.";
/** The same end under terms the CLI does not know the words of: the run page says what happens to the payment. */
export const NO_GAIN_TEXT_PAGE = "No gain was measured, so there is no kit. The run page says what happens to your payment.";

/** The purchase terms an order was placed under, as RightNow names them (2026-12-05.5), or null when it does not say. */
const TERMS_VERSION = /^\d{4}-\d{2}-\d{2}\.\d{1,3}$/;

/**
 * What a run with no gain says about the payment: the words of the terms its order was placed under. Every version of
 * 2026-12-05 keeps the payment as credit. Any other version reads the run page's own words, so the CLI never states a
 * rule the order's terms do not hold. An order that names no version was placed before versions were sent: today's.
 */
export function noGainText(d: { terms_version?: string | null }): string {
  const v = d.terms_version ?? null;
  return v === null || v.startsWith("2026-12-05.") ? NO_GAIN_TEXT : NO_GAIN_TEXT_PAGE;
}
/** A paid run RightNow could not complete (result.end failed_ours): the same terms leave the same credit. */
export const FAILED_TEXT = "The run did not finish, so there is no kit. Your payment stays as credit.";
/**
 * Any other run that ended without a kit (cancelled, or an end this CLI does not know): the terms promise credit only for
 * no gain and for a paid run RightNow could not complete, so the CLI states no credit it cannot see.
 */
export const ENDED_TEXT = "The run ended without a kit. Its run page says why.";

const METRIC_WORDS: Record<ResultRow["metric"], string> = {
  tokens_per_second_per_user: "tok/s per user",
  first_token_ms: "first token ms",
};

/**
 * The run's measured headline as RightNow sent it, as three rows: what was measured and at how many requests at once,
 * then the two numbers exactly as received. No ratio, percent or gain is worked out here: the page shows what RightNow
 * states.
 */
export function headlineRows(h: ResultRow | null | undefined): [string, string][] | null {
  if (!h || h.stock === null || h.ours === null) return null;
  const at = [METRIC_WORDS[h.metric], ...(h.percentile !== null ? [`p${h.percentile}`] : []), ...(h.concurrency !== null ? [h.concurrency === 1 ? "1 request at a time" : `${h.concurrency} requests at a time`] : [])];
  const state = h.state === "provisional" || h.state === "confirmed" ? ` (${h.state})` : "";
  return [["measured", at.join(", ")], ["stock", String(h.stock)], ["ours", `${String(h.ours)}${state}`]];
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
  quote: "RightNow's quote",
  review: "the automatic checks before the start",
  payment: "the payment on the run's page",
  start: "a GPU to start on",
};

/** A step's code as a short plain sentence for a terminal (the JSON data.step carries the closed words themselves). */
const STEP_WORDS: Readonly<Record<StepCode, string>> = {
  approve_terminal: "the owner approves this terminal's sign-in",
  quote_by_hand: "the request's quote comes on its run page",
  add_funds: "the owner adds funds before the quote",
  cannot_run: "none: no run can take it",
  pay_run: "the owner pays on the run's page",
  start_run: "the owner presses Start on the run's page (the credit pays it)",
  quote_ended: "the quote ended: asking again replaces it",
  in_review: "the automatic checks run before the start",
  queued: "the run waits for its GPUs",
  held: "the run is held on RightNow's side",
  measuring: "the run measures",
  settling: "RightNow settles the result",
  kit_clearing: "the kit opens once its payment clears",
  kit_locked: "the owner sorts out the kit's payment on the run's page",
  buy_kit: "buy the kit on the run's page",
  pull_kit: "pull the kit",
  verify_kit: "check, warm and verify the kit on your GPUs",
  check_below: "read the last verify's numbers and tell the person",
  done: "none: the kit is verified",
  no_kit: "none: no kit (the run page says what happens to the payment)",
  ended: "none: the order ended",
};

const WHO_WORDS: Readonly<Record<StepWho, string>> = {
  owner: "the workspace owner",
  us: "RightNow",
  timer: "a clock",
  customer: "you",
  nobody: "nobody",
};

/** The step line a terminal prints under the "waiting on" one: closed words only, no server text. */
function stepLine(st: NonNullable<Step>): string | null {
  if (st.code === "unknown") return null;
  const who = st.who !== "nobody" && st.who !== "timer" && st.who !== "unknown" ? ` (waits on ${WHO_WORDS[st.who]})` : "";
  const until = st.until_utc ? ` until ${st.until_utc.slice(0, 10)} ${st.until_utc.slice(11, 16)} UTC` : "";
  return `  next step: ${STEP_WORDS[st.code]}${who}${until}`;
}

type MarkSet = ReturnType<typeof marks>;

/** An order the workspace withdrew, or one RightNow declined: it ended, and no run took it. */
const withdrawn = (d: RunData): boolean => d.state === "failed" && d.withdrawn_reason !== null && d.withdrawn_reason !== "unknown";
const declined = (d: RunData): boolean => d.state === "failed" && !withdrawn(d) && d.declined_reason !== null && d.declined_reason !== "unknown";

/**
 * The run's state as a person reads it: no_gain is "no gain", and an order withdrawn or declined says so, with its
 * closed reason. The JSON keeps the closed words.
 */
const stateWords = (d: RunData): string =>
  withdrawn(d) ? `withdrawn (${d.withdrawn_reason!.replace(/_/g, " ")})` : declined(d) ? `declined (${d.declined_reason!.replace(/_/g, " ")})` : d.state.replace(/_/g, " ");

/**
 * The mark a run's line starts with, so one colour means one thing: failed on a run that failed, done on a settled one,
 * the person's step on one only they can move, else the plain mark. A withdrawal is the person's own act and no gain is
 * an end with an outcome: neither is a failure, so both stay plain.
 */
function runMark(d: RunData, m: MarkSet): string {
  if (withdrawn(d) || d.state === "no_gain") return m.going;
  if (d.state === "failed") return m.failed;
  // The person's step comes before done: a ready kit whose newer kit waits on their payment is still theirs to move. An
  // order that ended with no kit is settled, never done.
  return unpaid(d) ? m.wait : settled(d) && !endedStep(d) ? m.done : m.going;
}

/** The kit as a word or two: ready, clearing (paid), none on a run that ended, not ready, or unknown. */
function kitWords(d: RunData): string {
  if (d.kit_state === "ready") return "ready";
  if (d.kit_state === "payment_pending") return "clearing";
  if (d.state === "no_gain" || d.state === "failed") return "none";
  return d.kit_state === "locked" ? "not ready" : "unknown";
}

/**
 * The Next line after a run whose kit is ready to pull, or null. On a machine that cannot serve a kit it is a stated
 * step for the Linux machine with the GPUs: "Run this on the Linux machine with the GPUs: rightnow deploy RUN".
 */
function pullLine(d: RunData, here = true): string | null {
  const next = pullNext(d, here);
  if (d.kit_state !== "ready" || unpaid(d) || !next.length) return null;
  return here ? `Next: ${personLine(next[0]!)}` : `${ON_GPU_MACHINE} ${personLine(next[0]!)}`;
}

/**
 * A run as a person reads it: the run's page first (unless a wait already said it), one marked line
 * (the state, padded to the rows' value column, then the GPUs and the engine), then aligned rows that each say
 * something. The payment is asked once, by the Your step block emit adds after it. The headline's numbers are
 * RightNow's own. The terms' sentence for a run that ended without a kit comes last.
 */
function runBlock(d: RunData, view = true, here = true): string {
  const ended = d.state === "no_gain" || d.state === "failed";
  const person = unpaid(d);
  const pull = pullLine(d, here) !== null;
  const m = marks();
  // The GPUs and the engine, each only once RightNow has set it: never a lone "?" for a part not picked yet.
  const machine = [
    d.order.gpu_count !== null && d.order.gpu_name !== null ? `${d.order.gpu_count}x ${gpuWords(d.order.gpu_name)}` : null,
    d.order.engine !== null ? `${d.order.engine} ${d.order.engine_version ?? ""}`.trim() : null,
  ].filter((x): x is string => x !== null).join(", ");
  const st = d.step && d.step.code !== "unknown" ? d.step : null;
  const step = st ? stepLine(st) : null;
  const oneJob = d.one_job ? runOneJobLines(d.one_job) : null;
  // A step the state or the end's own sentence already says (the order ended, no kit, the kit is verified).
  const quietStep = st !== null && ((ended && (st.code === "ended" || st.code === "no_kit")) || st.code === "done");
  // The person's step comes in its own block, and a ready kit's pull on the Next line: neither is said again here.
  const until = person && st?.until_utc ? `${st.until_utc.slice(0, 10)} ${st.until_utc.slice(11, 16)} UTC` : null;
  const clearingNext = d.kit_state === "payment_pending" ? pullNext(d, here)[0] ?? null : null;
  const kit = clearingNext !== null ? here ? `paid, the payment is clearing: ${personLine(clearingNext)} downloads it once it clears`
    : `paid, the payment is clearing: ${personLine(clearingNext)} ends once it clears`
    : withdrawn(d) || declined(d) || (d.kit_state === "locked" && !ended) ? null : kitWords(d);
  const pairs: [string, string | null][] = [
    ...(headlineRows(d.result?.headline) ?? []),
    ["kit", kit],
    ["waiting on", !person && st === null && d.waiting_on && d.waiting_on !== "none" && d.waiting_on !== "unknown" && d.waiting_on !== "payment" ? WAITING_WORDS[d.waiting_on] : null],
    // The person's own step stays named here (Start, the kit's payment, buying the kit): the Your step block below
    // says only "pay", which is the step's own words for pay_run alone.
    ["next step", (person && st?.code === "pay_run") || pull || quietStep || step === null ? null : step.replace(/^\s*next step: /, "")],
    ["held since", d.held_at ? `${d.held_at.slice(0, 10)} ${d.held_at.slice(11, 16)} UTC, on RightNow's side` : null],
    ["budget", d.run_minutes !== null && !ended ? `${fmt(d.run_minutes)} min` : null],
    [st?.code === "start_run" ? "start by" : "pay by", until],
    ["trace", d.trace ? `${d.trace.accepted ? "accepted" : "not accepted"}, ${fmt(d.trace.rows ?? 0)} rows` : null],
    ...(oneJob ? oneJob.rows : []),
  ];
  // One value column for the marked line and the rows: the keys are padded so the rows' values start where the
  // machine does (two spaces in, the key, three spaces), and never left of it.
  const head = `${runMark(d, m)} ${stateWords(d)}`;
  const width = Math.max(head.length - 3, ...pairs.filter(([, v]) => v !== null && v !== "").map(([k]) => k.length));
  const kept = rows(pairs.map(([k, v]) => [k.padEnd(width), v] as const));
  return [
    ...(view ? [`View the run at ${runPage(d.id)}`] : []),
    machine === "" ? head : `${kept.length ? head.padEnd(2 + width + 3) : `${head}  `}${machine}`,
    ...kept,
    // The one job's fit table, one GPU type a line: the numbers under their heads.
    ...(oneJob?.table ? ["", ...table(oneJob.table.head, oneJob.table.rows).split("\n").map((l) => `  ${l}`)] : []),
    ...(d.state === "no_gain" ? [noGainText(d)] : d.state === "failed" && !withdrawn(d) ? [d.result?.end === "failed_ours" ? FAILED_TEXT : ENDED_TEXT] : []),
  ].join("\n");
}

/** `rightnow run`: the run's block, then the step that takes a ready kit as the one Next line. */
function runText(d: RunData, here = true): string {
  const pull = pullLine(d, here);
  return pull ? `${runBlock(d, true, here)}\n${pull}` : runBlock(d, true, here);
}

function runResultOf(d: RunData, text: string, here = true): Result {
  // An unpaid kit: the person pays on the run's page, and the agent waits on the run until it is done, the one wait
  // that both human.wait_command and next name.
  const next = unpaid(d) ? [runUntilDone(d.id)] : pullNext(d, here);
  return { command: "run", data: d, text, ...(unpaid(d) ? { human: payFor(d) } : {}), ...(next.length ? { next } : {}) };
}

/** What marks a run's progress: its state, its kit's state, who it waits on and since when it is held, its trace, its result's end, grade and rows, its newest kit, and its next step. */
export function progressKey(d: RunData): string {
  return JSON.stringify([d.state, d.kit_state, d.waiting_on, d.held_at, d.trace?.accepted ?? null, d.result?.end ?? null, d.result?.grade ?? null, d.result?.rows.map((r) => r.state) ?? null, d.kit?.kit_id ?? null, d.kit?.state ?? null, d.step?.code ?? null, d.step?.until_utc ?? null]);
}

/**
 * A run nothing moves on RightNow's side any more, so waiting on it is no use: it has ended without a kit (its state, or
 * its order's step, says so), or its kit is ready to pull (or verified) and no newer kit waits on a payment.
 */
export function settled(d: RunData): boolean {
  if (d.state === "no_gain" || d.state === "failed" || endedStep(d)) return true;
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

/** `work` by the call's end, or late(again) thrown when the end comes first. With no end (a terminal), `work` as it is. */
async function byEnd<T>(end: number | null, work: (signal?: AbortSignal) => Promise<T>, again: Next, outer?: AbortSignal): Promise<T> {
  if (end === null) return work();
  const r = await within(work, Math.max(0, end - Date.now()), outer);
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
  const started = clock.now();
  const deadline = started + o.capS * 1000;
  const key = progressKey(o.first);
  let last = o.first;
  // Set by lost() and answered() below: typed so that no narrowing from this first null survives their calls.
  let failed = null as CliError | null;
  let still = false;
  const done = (): Waited => ({ data: last, changed: progressKey(last) !== key, previous_state: o.first.state, waited_s: Math.round((clock.now() - started) / 1000), settled: settled(last), ...(still ? { still } : {}) });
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
    eventsAt = clock.now();
    if (p === null || p.poll_after_s === undefined) {
      paced = false;
      if (feed) feed.off = true;
      delay = RUN_POLL_MS;
      return true;
    }
    answered();
    if (p.next !== null) cursor = p.next;
    stop = p.poll_after_s === null;
    const readNow = stop || p.order_state !== orderState || clock.now() - runReadAt >= runEveryMs;
    orderState = p.order_state;
    delay = p.more ? 0 : p.poll_after_s === null ? RUN_POLL_MS : Math.min(o.paceMaxMs ?? PACE_MAX_MS, Math.max(PACE_MIN_MS, p.poll_after_s * 1000));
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
    let left = deadline - clock.now();
    if (left <= 0 || o.signal?.aborted) break;
    const retry = failed?.data?.retry_after_s;
    // A watch reads the run itself by runEveryMs, however long RightNow's pace for the events read is, and the events
    // read only at that pace, however often the run is read.
    const runDue = paced && o.runEveryMs !== undefined ? Math.max(0, runReadAt + runEveryMs - clock.now()) : Infinity;
    const eventsDue = paced ? Math.max(0, eventsAt + delay - clock.now()) : delay;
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
    left = deadline - clock.now();
    if (left <= 0 || o.signal?.aborted) break;
    stop = false;
    if (paced && !runOnly) {
      const r = await readEventsHeld(left);
      if (r === HELD) return done();
      if (r === "lost") continue;
      if (r === LATE) break;
      if (!r && !pending) continue;
      left = deadline - clock.now();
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
    runReadAt = clock.now();
    pending = false;
    o.onRead?.(d);
    const ends = (o.until !== "settled" && progressKey(d) !== key) || (o.until === "settled" ? waitEnds(d, o.first) : settled(d));
    if (ends && runOnly) {
      // Seen on the run read alone: the events read comes first, so the stages since the last one are said before the
      // move or the end, and none is missed at the end. Lost on the way, both are read again after the pause.
      left = deadline - clock.now();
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
 * How a `run --wait --until done` ended, as a closed word, each with its exit code from the CLI's closed list: the kit
 * is ready (0), the kit is verified (0), no gain was measured (3, as kit pull's no_kit), the run failed (1), the time ran
 * out while a kit waits on its payment (6, as payment_not_cleared), the time ran out on anything else (7, as a call
 * over MCP whose time is up), or the person stopped the wait with Ctrl-C (130, never the run: stoppedWait). A read that
 * failed at the end is thrown with its own code, as any wait's is.
 */
export const OUTCOMES = ["kit_ready", "verified", "no_gain", "failed", "payment", "timeout", "stopped"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_EXIT: Readonly<Record<Outcome, ExitName>> = { kit_ready: "ok", verified: "ok", no_gain: "refused", failed: "failed", payment: "payment", timeout: "network", stopped: "stopped" };

/** How a wait that ran to its end stands (never stopped: that is the stop's own word). */
export function outcomeOf(w: Waited): Exclude<Outcome, "stopped"> {
  const d = w.data;
  if (d.state === "no_gain") return "no_gain";
  if (d.state === "failed") return "failed";
  // An order that ended with no kit to come, whatever its state still reads: no_kit is the no-gain end, the rest end it.
  // It is settled too, so it comes before the kit's end.
  if (endedStep(d)) return d.step?.code === "no_kit" ? "no_gain" : "failed";
  if (w.settled) return d.state === "verified" ? "verified" : "kit_ready";
  const newerWaits = d.kit !== null && (d.kit.state === "locked" || d.kit.state === "payment_pending");
  if (unpaid(d) || d.kit_state === "payment_pending" || ((d.kit_state === "ready" || d.state === "verified") && newerWaits)) return "payment";
  return "timeout";
}

/** How a wait that is over ended, as a person reads it after "Done after 5 s:" or "Ended after 5 s:". */
const OUTCOME_TEXT: Readonly<Record<"kit_ready" | "verified" | "no_gain" | "failed", string>> = {
  kit_ready: "the kit is ready.",
  verified: "the kit is verified.",
  no_gain: "no gain.",
  failed: "failed.",
};

/** Said wherever a wait ends at its time limit with nothing wrong: an agent must not read the end of a wait as a fault. */
export const WAIT_ENDED = "This is not a failure: the wait reached its time limit.";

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
function waitedResult(w: Waited, until = false, shown: { viewed?: boolean; watched?: boolean; timeout?: number; here?: boolean } = {}): Result {
  const id = w.data.id;
  const here = shown.here !== false;
  const outcome = until ? outcomeOf(w) : null;
  const data = { ...w.data, changed: w.changed, previous_state: w.previous_state, waited_s: w.waited_s, settled: w.settled, ...(outcome ? { outcome } : {}) };
  // While a kit's payment clears on a machine that cannot serve it, the wait (this call) is itself the step that takes
  // the kit: pullNext names it again, and it must not be said twice beside itself.
  const clearing = !here && w.data.kit_state === "payment_pending";
  const pull = clearing ? [] : pullNext(w.data, here);
  const person = unpaid(w.data);
  const again = waitAgain(id, until || person, shown.timeout);
  // Until the run settles, the same wait stays a next step: after a move there can be another. An order that ended has none.
  const over = w.settled || endedStep(w.data) || w.data.state === "no_gain" || w.data.state === "failed";
  const next = over ? pull : [...pull, again];
  // In a terminal: the run's block (its page only when the wait did not say it already), one marked line for how the
  // wait ended, then the one Next line. A wait for the end that stops on the person's step says so under their mark,
  // and their step comes in its own block after it (emit adds it), so no second command to wait with is printed beside
  // it. A watch already said the end on its last line, and says the run's page once more at the end, before the pull
  // (the reference CLI's last line names the run's page too): a watch of hours scrolls its first line away.
  const m = marks();
  const after = span(w.waited_s);
  // An order that ended has no wait to run again, as next says.
  const waitAgainLine = person || over ? [] : [`Next: ${nextLine(again)}`];
  // A withdrawal is the person's own act, and no gain an end with an outcome: both end neutral, never under the failed mark.
  const ending = outcome === "kit_ready" || outcome === "verified" ? `${m.done} Done after ${after}: ${OUTCOME_TEXT[outcome]}`
    : withdrawn(w.data) ? `${m.going} Ended after ${after}: withdrawn.`
    : outcome === "no_gain" ? `${m.going} Ended after ${after}: ${OUTCOME_TEXT[outcome]}`
    : outcome === "failed" ? `${m.failed} Ended after ${after}: ${OUTCOME_TEXT[outcome]}` : null;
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
  const pageAgain = shown.watched && over ? [`View the run at ${runPage(id)}`] : [];
  const pullAfter = pullLine(w.data, here);
  // An unpaid kit moves only once the person pays on the run's page: the agent shows them that page, then waits again.
  return {
    command: "run",
    data,
    text: [runBlock(w.data, !shown.viewed, here), ...lines, ...pageAgain, ...(pullAfter ? [pullAfter] : [])].join("\n"),
    ...(person ? { human: payFor(w.data) } : {}),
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
    text: [`${m.going} Stopped following. The run keeps going on RightNow.`, ...rows([["View", runPage(id)], ["Follow", nextLine(runWatch(id))], ["Logs", nextLine(logs)]])].join("\n"),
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
const WATCH_QUIET: readonly string[] = ["measuring", "ended", "no_kit", "done", "pull_kit"];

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

/** The run's stages, in the order a run goes through them: the server's own closed words (logs/logs.ts holds the lists). */
const STAGES = RUN_STAGES;
type Stage = (typeof STAGES)[number];

/**
 * The steps a stage line may name: the run's own closed steps and the run host's, as the server keeps them. A step
 * outside them, and a stage's catch-all (its name and "other"), names nothing, so no word a fault wrote reaches a line.
 */
const STAGE_STEPS: ReadonlySet<string> = new Set(RUN_STEPS);
const STAGE_STATUSES: readonly string[] = RUN_STATUSES;

/** A stage line's first column: as wide as the longest stage in words ("measuring stock"), so a watch's lines line up. */
const STAGE_W = RUN_STAGE_W;

/** A stage or a step as words: underscores become spaces, and a GPU is said in capitals. */
const stageWords = (s: string): string => s.replace(/_/g, " ").replace(/\bgpu\b/, "GPU");

interface StageSeen {
  first: number | null;
  last: number | null;
  step: string | null;
  status: string | null;
  eta_s: number | null;
  /** When the step the line names happened. */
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
 * A run's stages as a watch draws them, as a tree under the run's own line: from the events read, by the server's own
 * rule (the console's run page reads the same), a stage is finished once a later stage has events, or once the run
 * has ended. A finished stage is one line that stays, under the done mark (the failed mark when one of its events
 * failed, or when the run failed in it), with how long it took by the server's clock, its first event to its last.
 * The stage under way is the live line in a terminal, or a line each time its step changes anywhere else. Only the
 * closed words above are printed: a stage outside them is left out, and a step outside them names nothing.
 */
export function stageList(m: MarkSet) {
  const keys = new Set<string>();
  const seen = new Map<Stage, StageSeen>();
  const said = new Set<Stage>();
  let goingSaid = "";
  const current = (): Stage | null => STAGES.reduce<Stage | null>((at, s) => (seen.has(s) ? s : at), null);
  const took = (s: StageSeen): string | null => (s.first !== null && s.last !== null && s.last - s.first >= 1_000 ? span(Math.round((s.last - s.first) / 1_000)) : null);
  // The time left as the step's own estimate says it. With `now` (the live line) it counts down from when the step
  // happened, and says nothing once the estimate has run out; a line that stays (going) keeps the estimate as sent. A
  // clock behind the server's counts no time gone, as the time the stage has run does.
  const left = (s: StageSeen, now?: number): string | null => {
    if (s.eta_s === null) return null;
    if (now === undefined) return `~${Math.round(s.eta_s / 60)} min left`;
    const rest = s.eta_s - Math.max(0, now - (s.step_at ?? s.first ?? now)) / 1_000;
    return rest >= 60 ? `~${Math.ceil(rest / 60)} min left` : rest > 0 ? "under a minute left" : null;
  };
  const detail = (s: StageSeen, now?: number): string[] =>
    [s.step ? stageWords(s.step) : null, s.status !== null && s.status !== "started" ? s.status : null, left(s, now), s.gpu].filter((x): x is string => x !== null);
  const line = (mark: string, stage: Stage, parts: readonly (string | null)[]): string =>
    `  ${mark} ${stageWords(stage).padEnd(STAGE_W)}  ${parts.filter((x): x is string => x !== null).join("  ")}`.trimEnd();
  return {
    /** Takes a read's events, each once. True when one of them was new. */
    add(events: readonly RunEvent[]): boolean {
      let fresh = false;
      for (const e of events) {
        if (!(STAGES as readonly string[]).includes(e.stage)) continue;
        const key = JSON.stringify([e.source, e.seq, e.at_utc, e.stage, e.step, e.status]);
        if (keys.has(key)) continue;
        keys.add(key);
        fresh = true;
        const stage = e.stage as Stage;
        const s = seen.get(stage) ?? { first: null, last: null, step: null, status: null, eta_s: null, step_at: null, failed: false, gpu: null };
        const t = timeOf(e.at_utc);
        if (t !== null) {
          s.first = s.first === null ? t : Math.min(s.first, t);
          s.last = s.last === null ? t : Math.max(s.last, t);
        }
        if (e.status === "failed") s.failed = true;
        // A step outside the closed lists names nothing and changes nothing the line says: only its time counts.
        if (STAGE_STEPS.has(e.step)) {
          s.step = e.step;
          s.status = STAGE_STATUSES.includes(e.status) ? e.status : null;
          s.eta_s = e.eta_s !== null && e.eta_s >= 0 ? e.eta_s : null;
          s.step_at = t;
        }
        s.gpu = hostGpu(e) ?? s.gpu;
        seen.set(stage, s);
      }
      return fresh;
    },
    /** The lines of the stages finished since the last call, in order. `all`: the run ended, so every stage is. */
    finished(all: boolean, failedEnd = false): StageLine[] {
      const cur = current();
      const out: StageLine[] = [];
      for (const stage of STAGES) {
        const s = seen.get(stage);
        if (s === undefined || said.has(stage)) continue;
        if (stage === cur && !all) break;
        said.add(stage);
        const failed = s.failed || (failedEnd && stage === cur);
        out.push({ line: failed ? line(m.failed, stage, [s.step ? stageWords(s.step) : null, took(s)]) : line(m.done, stage, [stage === "queued" ? s.gpu : null, took(s)]), at: s.last });
      }
      return out;
    },
    /** The stage under way as a line under the going mark, only when its stage, step or status changed since the last one. */
    going(): StageLine | null {
      const cur = current();
      if (cur === null || said.has(cur)) return null;
      const s = seen.get(cur)!;
      const key = JSON.stringify([cur, s.step, s.status]);
      if (key === goingSaid) return null;
      goingSaid = key;
      return { line: line(m.going, cur, detail(s)), at: s.step_at ?? s.last };
    },
    /** The stage under way as the live line says it: the spinner's frame, its words, and how long it has run so far. */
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
 * `run --wait --until done` does, by outcome: 0 kit ready or verified, 3 no gain, 1 failed, and with the run's page.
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
  say(`View the run at ${runPage(id)}`);
  say(watchLine(last, m));
  let paySaid = false;
  const payOnce = (): void => {
    if (paySaid || !unpaid(last)) return;
    paySaid = true;
    // The person's step: its mark paints it as theirs.
    say(`${personStep(last, m)}: ${runPage(id)}`);
    event(io, { event: "run_waits_on_person", action: "pay", link: runPage(id) });
  };
  payOnce();
  const stages = stageList(m);
  const feed: RunFeed = { cursor: null, order_state: null, off: false };
  const started = clock.now();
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
      const paceLeft = feed.due_at !== undefined && !feed.off ? { firstSleepMs: Math.max(0, feed.due_at - clock.now()) } : {};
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
        if (w.settled || endedStep(last)) for (const f of stages.finished(true, last.state === "failed" && !withdrawn(last))) say(f.line, f.at);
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
  const total = Math.round((clock.now() - started) / 1000);
  // Stopped from outside (Ctrl-C, or an MCP cancel): the run goes on, and the same line follows it again.
  if (!w.settled && !endedStep(w.data)) return stoppedWatch(id, last, m);
  return waitedResult({ ...w, previous_state: o.first.state, waited_s: total }, true, { viewed: shown, watched: shown, here: io.servesKits !== false });
}

export interface PullCommandOptions {
  id: string;
  dir: string;
  io: Io;
  session?: Session;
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
  });
  const folder = dirname(k.kit_dir);
  const name = basename(k.kit_dir);
  let home: string | null = null;
  let homeCurrent: string | null = null;
  try {
    const h = readHome(folder);
    if (h === null) {
      writeHome(folder, { run_id: k.run_id, current: name, previous: null });
      home = folder;
    } else if (h.run_id === k.run_id) {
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

export const REMOTE_COMMANDS: Command[] = [
  {
    words: ["login"],
    summary: "Sign in from this machine: a page opens in its browser and the workspace owner presses Allow there. Where no browser can open, a code is shown for the owner to approve. Sends no machine details. Already signed in: says so and starts nothing.",
    params: [
      { name: "wait", type: "number", description: "Seconds to wait for the approval (default 600 in a terminal; 0 with --json, over MCP or with no terminal: return the sign-in at once, then call login again with --wait to finish)." },
      { name: "label", type: "string", description: "A name for this machine shown on the approval page, if you want one (letters, numbers, spaces, . _ -)." },
      { name: "new", type: "boolean", description: "Start a new sign-in even when this machine is signed in." },
      { name: "request", type: "boolean", description: "A sign-in that may also ask RightNow for an optimization (rightnow optimize). The owner approves it like any other, and it never pays. Ask the person first. A machine signed in without it starts a new sign-in." },
      { name: "device", type: "boolean", description: "Always the code flow, never the browser: for a terminal over SSH or a machine with no browser. The wait a code names carries it, so that wait stays on the same code." },
      { name: "no-browser", type: "boolean", description: "Show the browser sign-in's link instead of opening it: you open it yourself on this computer. With no browser here it means the code flow." },
      { ...WORKSPACE_PARAM, description: "The workspace this sign-in must be in, by its slug (the console's prompt carries it). Once signed in, a sign-in in any other workspace is refused with exit 4." },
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
      const again = loginAgain(renew, request);
      const asked = num(p, "wait", 0, 900);
      // The sign-in saved before this call starts anything: a page's record that goes is answered with `already` by it.
      const before = (await store.read(process.env))?.refresh_token ?? null;
      // A start (no --wait) on a browser sign-in that already ended by itself (its window ran out, or its exchange
      // failed) begins afresh: that end was an earlier call's answer, and no call waits on it now. A turned-down
      // sign-in stays the answer, so an agent asks the person before it starts again. So does a page whose keeper is gone
      // with no answer (a Ctrl-C, a closed terminal): nothing waits on it. A watcher (--wait) reads every end.
      if (asked === undefined && process.env.RIGHTNOW_LOGIN_KEEPER !== "1") {
        const ended = store.readPending(process.env);
        if (ended !== null && "method" in ended && ended.pid !== process.pid
          && ((ended.outcome !== undefined && ended.outcome !== "access_denied") || (ended.outcome === undefined && !pidAlive(ended.pid)))) {
          store.clearPending(process.env);
        }
      }
      // Only a live code or page of this scope at this address (a login --new not approved yet) is picked up, never the
      // old session. A code that ran out, or one of another scope, leaves the saved sign-in the answer.
      if (!renew && pendingHere(base, process.env, Date.now(), scope) === null && liveBrowser(base, process.env, scope) === null) {
        const now = await byEnd(end, (signal) => signedIn(base, signal), again, io.signal);
        // Asked for a sign-in that may order: a session without that scope is no answer, so a new sign-in starts.
        if (now && (!request || now.scopes.includes(REQUEST_SCOPE))) {
          const fresh = nextStep(["login"], null, { new: true });
          return {
            command: "login",
            data: { state: "signed_in", already: true, workspace: now.workspace, expires_utc: now.session.creds.expires_utc },
            text: [`${marks().done} Already signed in to ${now.workspace.name ?? "?"}`, ...rows([["new sign-in", nextLine(fresh)]]), NEXT_RUNS()].join("\n"),
          };
        }
      }
      // --new asks for a new page: a browser sign-in this machine still waits on is let go (its record cleared, so the
      // new keeper's page is the one answered), never watched. Its keeper is not stopped by pid, which another process
      // may hold by now: its window ends on its own, and it writes only its own record.
      if (renew && process.env.RIGHTNOW_LOGIN_KEEPER !== "1") {
        const old = store.readPending(process.env);
        if (old !== null && "method" in old && old.api === base && old.pid !== process.pid) store.clearPending(process.env);
      }
      // A live browser record waits on one: a later call only watches it, and in a terminal says where the page is.
      let browserLive = renew ? null : liveBrowser(base, process.env, scope);
      // A keeper is started to open a page. An end another keeper left on the record (an expiry, a refused exchange or
      // a turn-down, which can land a moment after the call that started this keeper cleared it) is not its answer: it
      // opens its own page, and the call that watches reads the end of that one.
      if (browserLive?.outcome !== undefined && process.env.RIGHTNOW_LOGIN_KEEPER === "1" && browserLive.pid !== process.pid) browserLive = null;
      const wait = Math.min(asked ?? (io.json || !process.stdin.isTTY ? 0 : 600), io.waitCapS ?? Infinity);
      // A later call on a page already open, under --json in a shell, waits for the Allow (up to JSON_BROWSER_WAIT_S)
      // unless it names its own wait. Over MCP a call never waits past its own cap.
      const browserWait = Math.min(asked ?? (io.json && io.waitCapS === undefined ? JSON_BROWSER_WAIT_S : wait), io.waitCapS ?? Infinity);
      if (browserLive && !deviceFlag) return watchBrowser(base, process.env, scope, browserWait, again, io, deviceFlag, before, browserLive.link);
      // The method: --device always the code; no browser here, the code (--no-browser on such a machine too).
      // Else the browser, always first: a code this machine still holds, whatever its why, never holds it back. That
      // code is shown again only when the browser cannot start, and the wait handed on for it carries --device.
      const browserOpen = browserHere(process.env) === "open";
      if (!deviceFlag && browserOpen) {
        // A new browser sign-in under --json answers at once with its page while the keeper waits for the Allow (an
        // agent shows the person the page, then runs the wait it names). A call that names its own wait waits too.
        const startWait = io.json && asked === undefined ? 0 : browserWait;
        try {
          return await runBrowser(base, process.env, scope, label, startWait, again, io, end, renew, request, deviceFlag, noBrowser, before);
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
      return runDevice(base, process.env, scope, label, wait, browserOpen ? loginAgain(renew, request, true) : again, io, end, why, renew, request);
    },
  },
  {
    words: ["logout"],
    summary: "Sign out: end this machine's session on the server, then delete the saved sign-in.",
    params: [],
    readOnly: false,
    async run(p) {
      only(p, []);
      const next = [nextStep(["login"], null)];
      const creds = await store.read();
      if (!creds) {
        await store.clear();
        return { command: "logout", data: { signed_out: true, revoked: null }, text: `${marks().going} Not signed in: nothing to do`, next };
      }
      let revoked = false;
      try {
        const base = apiBase();
        if (creds.api === base) {
          await call(base, { method: "POST", path: "/token/revoke", body: { token: creds.refresh_token }, timeoutMs: 10_000 });
          revoked = true;
        }
      } catch {
        revoked = false;
      }
      await store.clear();
      const m = marks();
      // Not reached: the session still works on the server, so nothing here reads as done (no green line). The
      // neutral mark says what changed on this machine, and the person's step to end it comes next.
      return {
        command: "logout",
        data: { signed_out: true, revoked, ...(revoked ? {} : { end_session_url: END_SESSION_URL }) },
        text: revoked
          ? `${m.done} Signed out. The session ended on the server.`
          : [`${m.going} Signed out on this machine`, `${m.wait} The server was not reached: end the session in the console`, ...rows([["Open", `${END_SESSION_URL}   (Signed-in terminals)`]])].join("\n"),
        next,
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
    summary: "Ask RightNow to optimize a Hugging Face model for a GPU type and count. It only asks: nothing is paid and nothing starts. It first reads RightNow's catalog and asks nothing the catalog does not take. RightNow quotes it, the workspace owner checks the quote and pays on the run's page, and the run starts after that. Needs a sign-in made with rightnow login --request. Ask the person first.",
    params: ORDER_PARAMS,
    readOnly: false,
    sendsOut: true,
    async run(p) {
      const { model, gpu, count, preference, body, ask, today } = orderAsk(p);
      // What RightNow takes is the catalog's to say, so an ask it would decline is refused here, before anything is asked.
      // A one-job ask names candidates the catalog may not list yet: RightNow answers each with its own level.
      const session = await current();
      await checkPin(session, pinOf(p));
      if (!ask.oneJob) inCatalog(await readCatalogOf(session), gpu, count, preference);
      // The order ask is idempotent by key (2.2.0): a retry within the UTC hour after a lost answer gets the first
      // answer back, never a second order. The key is our own closed value, never anything of the machine.
      let r: { body: Record<string, unknown> | null };
      try {
        r = await authed<Record<string, unknown>>(session, { method: "POST", path: "/optimizations", body, idempotencyKey: idempotencyKey(body, new Date()) });
      } catch (e) {
        throw oneJobClosed(e, ask.oneJob, today("optimize"));
      }
      const order = readOrder(r.body ?? {});
      const oneJob = { candidates: readCandidates(r.body?.candidates), quote: readQuoteLines(r.body?.quote_v2 ?? r.body?.quote) };
      const step = order.step !== null && order.step.code !== "unknown" ? order.step : null;
      const ownerPays = step !== null ? step.code === "pay_run" || step.code === "start_run" : order.waiting_on === "payment";
      const human = ownerPays ? pay(order.id, order.link, true) : undefined;
      const declined = order.state === "declined";
      // An order that ended at its ask (declined, or its step says no run takes it): nothing moves on it any more, so no
      // wait is handed on and no Next line names one.
      const ended = declined || endedStep(order);
      // The one wait line while the person pays: the same line the pay block names as its wait_command.
      const next = ended ? [] : [runUntilDone(order.id)];
      const waits = declined ? "nothing: RightNow declined it, so it is never quoted or charged"
        : ownerPays ? "the payment on the run's page" : order.waiting_on === "quote" ? "RightNow's quote"
        : order.waiting_on === "none" ? "nothing: no run can take it, so it is never quoted" : "unknown";
      // The order's own next step in the run's words, once RightNow names one. The owner's payment is the Your step
      // block's to ask, with its deadline here. An API that names no step keeps the waiting words.
      const stepWords = step !== null && !ownerPays ? stepLine(step)?.replace(/^\s*next step: /, "") ?? null : null;
      const until = ownerPays && step?.until_utc ? `${step.until_utc.slice(0, 10)} ${step.until_utc.slice(11, 16)} UTC` : null;
      const reason = order.why !== null && order.why !== "unknown" ? CANNOT_RUN_WORDS[order.why]
        : order.declined_reason !== null && order.declined_reason !== "unknown" ? order.declined_reason.replace(/_/g, " ") : null;
      const m = marks();
      const text = [
        `View the run at ${order.link}`,
        `${declined ? m.failed : m.done} Asked for ${model} on ${candidateWords(ask.candidates)}. Nothing was paid or started.`,
        ...rows([
          ["order", order.id],
          ["state", order.state],
          ["declined", declined ? reason : null],
          // The payment is asked once, by the Your step block emit adds after the rows.
          ["waiting on", human || stepWords !== null ? null : waits],
          ["next step", stepWords],
          [step?.code === "start_run" ? "start by" : "pay by", until],
          ["budget", order.run_minutes !== null ? `${fmt(order.run_minutes)} min` : null],
          ["target", ask.target ? targetWords(ask.target) : null],
          ...oneJobRows(oneJob.candidates, oneJob.quote),
        ]),
        // A step only the person takes comes alone, after the rows (emit adds it): no second "next" line beside it.
        ...(human || ended ? [] : [`Next: ${nextLine(runWatch(order.id))}`]),
      ].join("\n");
      const data = oneJob.candidates || oneJob.quote ? { ...order, candidates: oneJob.candidates, quote_lines: oneJob.quote } : order;
      return { command: "optimize", data, text, ...(human ? { human } : {}), ...(next.length ? { next } : {}) };
    },
  },
  {
    words: ["catalog"],
    summary: "What RightNow takes for an optimization today: the GPU types and the counts a run has proven, the preferences, the models quoted at once and where a gain was measured. The same list the console's order form offers. Read it before rightnow optimize. Needs a sign-in made with rightnow login --request.",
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
    summary: "What RightNow would answer to an order, without asking it: whether it is quoted at once, taken as a request, or not yet, and the price estimated at today's prices. Nothing is asked or stored. Any sign-in may check. The order's own quote is what the owner pays.",
    params: ORDER_PARAMS,
    readOnly: true,
    async run(p) {
      const { model, gpu, body, ask, today, again, kept } = orderAsk(p);
      const session = await current();
      await checkPin(session, pinOf(p));
      let r: { body: Record<string, unknown> | null };
      try {
        r = await authed<Record<string, unknown>>(session, { method: "POST", path: "/check", body });
      } catch (e) {
        throw oneJobClosed(e, ask.oneJob, today("check"));
      }
      const read = readCheck(r.body ?? {});
      const cands = readCandidates(r.body?.candidates);
      // RightNow answers the one job's quote as quote_v2 (optimization-quote.v2), beside the order's own quote.
      const lines = readQuoteLines(r.body?.quote_v2 ?? r.body?.quote);
      const c = cands || lines ? { ...read, candidates: cands, quote_lines: lines } : read;
      // The order of exactly what was checked: every GPU type, the target, Yours today and the pin. An agent that follows
      // next orders the job the person approved, never a narrower one.
      const next = c.reach === "quote_at_once" || c.reach === "quote_by_hand" ? [nextStep(["optimize"], { name: "model", value: model }, again)] : [];
      const extra = rows(oneJobRows(cands, lines));
      // One GPU type no run takes at this count, for a reason the count decides: the same check at another count, for a
      // person to fill in, with the preference, engine and workspace pin as asked. The count is a placeholder, so it is
      // never a JSON next.
      const noRun = read.reach === "cannot_run" || read.step?.code === "cannot_run";
      const otherCount = ask.candidates.length === 1 && noRun && read.why !== null && OTHER_COUNT_WHY.includes(read.why)
        ? `\nTry another count: ${nextLine(nextStep(["check"], { name: "model", value: model }, { gpu, count: "<n>", ...kept }))}` : "";
      const text = checkText(read, { model, candidates: ask.candidates, target: ask.target }) + (extra.length ? `\n${extra.join("\n")}` : "")
        + otherCount + (next.length ? `\nNext: ${nextLine(next[0]!)}` : "");
      return { command: "check", data: c, text, ...(next.length ? { next } : {}) };
    },
  },
  {
    words: ["withdraw"],
    summary: "Withdraw an order that has not started: one that is asked, quoted or being checked. It ends the order, so no run starts on it, and it cannot be undone. Needs a sign-in made with rightnow login --request. Ask the person first.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The order's run id (rightnow runs --json, data.items[].id)." },
      WORKSPACE_PARAM,
      { name: "yes", type: "boolean", mcp: false, description: "Skip the question a terminal asks before it withdraws. Nothing is asked under --json, over MCP or in a pipe." },
    ],
    booleans: ["yes"],
    readOnly: false,
    sendsOut: true,
    ends: true,
    async run(p, io) {
      only(p, ["workspace", "yes"]);
      const id = runId(p, 1);
      const yes = bool(p, "yes");
      const session = await current();
      await checkPin(session, pinOf(p));
      // A person in their own terminal is asked first, and nothing is sent before their yes.
      if (!yes && withdrawAsks(io)) {
        const no = await withdrawAsked(session, id, io);
        if (no !== null) return no;
      }
      const r = await authed<Record<string, unknown>>(session, { method: "POST", path: `/optimizations/${id}/withdraw` });
      const d = runFrom(id, r.body ?? {});
      // The person's own act, done: the run's page, then one done line. Its state (failed, withdrawn) stays in --json.
      return { command: "withdraw", data: d, text: `View the run at ${runPage(id)}\n${marks().done} Withdrew the order ${id}. No run starts on it.` };
    },
  },
  {
    words: ["stop"],
    summary: "Stop a run that is running now, before its end. It cannot be undone. Needs a sign-in made with rightnow login --request. Ask the person first.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run's id (rightnow runs --json, data.items[].id)." },
      WORKSPACE_PARAM,
      { name: "yes", type: "boolean", mcp: false, description: "Skip the question a terminal asks before it stops a run. Nothing is asked under --json, over MCP or in a pipe." },
    ],
    booleans: ["yes"],
    readOnly: false,
    sendsOut: true,
    ends: true,
    async run(p, io) {
      only(p, ["workspace", "yes"]);
      const id = runId(p, 1);
      const yes = bool(p, "yes");
      const session = await current();
      await checkPin(session, pinOf(p));
      // A person in their own terminal is asked first, and nothing is sent before their yes.
      if (!yes && withdrawAsks(io)) {
        const m = marks();
        io.err(paintLines(`${m.wait} Stop run ${id}?`, colourOn(true)));
        if (!(await answeredYes("It stops before its end, and this cannot be undone. [y/N] "))) {
          return { command: "stop", data: { id, stopped: false }, text: `${m.going} Not stopped. Nothing was sent.`, exit: "refused" };
        }
      }
      // Never retried: a stop sent twice would read the run twice, and a 503 behind the server switch comes back at once.
      const r = await authed<Record<string, unknown>>(session, { method: "POST", path: `/optimizations/${id}/stop`, retry: false });
      const d = runFrom(id, r.body ?? {});
      const at = utcTime(obj(r.body?.stop).requested_at);
      const when = at ? ` at ${at.slice(0, 10)} ${at.slice(11, 16)} UTC` : "";
      return {
        command: "stop",
        data: { ...d, stop_requested_at: at },
        text: `View the run at ${runPage(id)}\n${marks().done} Stop requested for ${id}${when}. The run page shows when it has stopped.`,
        next: [runUntilDone(id)],
      };
    },
  },
  {
    words: ["runs"],
    summary: "Your optimization runs and whether each kit is ready.",
    params: [],
    readOnly: true,
    async run(p, io) {
      only(p, []);
      const r = await authed<{ items?: unknown }>(await current(), { method: "GET", path: "/optimizations" });
      const items = (Array.isArray(r.body?.items) ? r.body.items : []).map((x) => runRow((x ?? {}) as Record<string, unknown>)).filter((x): x is RunRow => x !== null);
      // The table fits the terminal it prints on: a pipe, a file, --json and MCP read every row whole.
      const width = !io.json && io.tty?.out === true && process.stdout.columns > 0 ? process.stdout.columns : undefined;
      return { command: "runs", data: { items }, text: items.length ? `${runsTable(items, width)}\n${runsNext(items)}` : `No runs yet.\n${runsNext(items)}` };
    },
  },
  {
    words: ["run"],
    summary: "One run: its order, its state, its measured headline, its kit and its page. With --wait, it waits until the run moves (its state, its kit, its trace or its result), then returns changed. With --wait --until done, it waits until the run is done, and its exit code says how it ended. A ready kit's next is its kit pull on a Linux machine with a GPU, and rightnow deploy RUN, for the Linux machine with the GPUs, anywhere else.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id." },
      { name: "wait", type: "boolean", description: "Read the run, then wait until it moves or the timeout passes. data.changed says whether it moved. Over MCP one call waits at most 50 s, or up to 600 s when its timeout asks for longer: while changed is false, call it again. Ctrl-C stops waiting, not the run, and exits 130." },
      { name: "timeout", type: "number", description: "Seconds --wait waits at most: default 600, at most 3600. With --until done, default 21600 (6 hours), at most 86400, so a run of hours is waited out in one call. Over MCP one call waits at most 50 s, or as long as this asks up to 600 s." },
      { name: "watch", type: "boolean", mcp: false, description: "Follow the run until it ends: the run page first, then one line each time it moves, its stages as they finish, and the pay page once when a person must pay. It outlives a lost connection as logs --follow does, and a failure that ends it names the same watch in next. Ctrl-C stops following, never the run, and exits 130. Exit 0 when its kit is ready or verified, 3 when it ends with no gain, 1 when it fails. Not over MCP: use --wait --until done there." },
      { name: "until", type: "string", enum: ["done"], description: "With --wait: done keeps waiting past each move and returns when the run is done (kit ready with no newer kit waiting, verified, no_gain or failed, or its order ended), when it comes to wait on the person (a payment or Start on its page), when its kit's payment starts clearing, or when the timeout passes. Run it as a background task where your host has one: it tells you when the run needs you. data.outcome names where it stands, and the exit code follows it: 0 kit_ready or verified, 3 no_gain, 1 failed, 6 payment (show the person the run page, then run the same wait again), 7 timeout (run it again), 130 stopped (Ctrl-C stopped the wait, never the run: run it again)." },
    ],
    booleans: ["wait", "watch"],
    readOnly: true,
    async run(p, io) {
      only(p, ["wait", "timeout", "until", "watch"]);
      const id = runId(p, 1);
      const waits = bool(p, "wait");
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
        return watchRun({ session, id, first, io });
      }
      const until = str(p, "until");
      // A wait for the run's end lasts as long as a run does (hours, its queue included); a wait for one move stays short.
      const timeout = num(p, "timeout", 1, until === "done" ? UNTIL_DONE_MAX_S : 3600);
      if (until !== undefined && until !== "done") throw usage("--until takes done.", `Wait until the run is done: ${nextLine(runUntilDone(id))}`);
      if (until !== undefined && !waits) throw usage("--until goes with --wait.", `Wait until the run is done: ${nextLine(runUntilDone(id))}`);
      if (timeout !== undefined && !waits) throw usage("--timeout goes with --wait.", `Wait on the run: ${nextLine(runWait(id))}`);
      // Over MCP a call that asked for a longer wait than MCP_CALL_WAIT_S (mcp.ts lets it, up to its own cap) keeps
      // asking for it in the step that names the same wait again. In a terminal the same wait is named as before.
      const keep = io.waitCapS !== undefined && timeout !== undefined && timeout > MCP_CALL_WAIT_S ? timeout : undefined;
      const again = waitAgain(id, until !== undefined, keep);
      // Over MCP a wait ends by io.waitCapS as one whole call: the sign-in check and the first read count, and the wait
      // gets the time left. A first read that is not back by then is cancelled, and the same wait is named again. In a
      // terminal a Ctrl-C cancels it.
      const end = waits ? callEnd(io) : null;
      let got: { session: Session; first: RunData };
      try {
        got = await byEnd(
          end,
          async (signal) => {
            const session = await current();
            const stop = signal ?? io.signal;
            return { session, first: await readRun(session, id, stop ? { signal: stop } : {}) };
          },
          again,
          io.signal,
        );
      } catch (e) {
        if (waits && end === null && io.signal?.aborted) return stoppedEarly(id, again, until !== undefined);
        throw e;
      }
      const { session, first } = got;
      if (!waits) {
        const read = await withDetail(session, first);
        const here = io.servesKits !== false;
        return runResultOf(read, runText(read, here), here);
      }
      const left = end === null ? Infinity : Math.max(0, (end - Date.now()) / 1000);
      const capS = Math.min(timeout ?? (until ? UNTIL_DONE_DEFAULT_S : 600), left);
      // In a terminal the wait is never silent: the run's page, what it waits for and for how long at most, where the
      // run stands now, and the person's step when it waits on one, on stderr, with one live line under them that
      // moves while it waits (the stage under way, when a wait for the end reads it). Nothing of it in a pipe, under
      // --json or over MCP.
      const m = marks();
      const status = liveLine(io);
      const say = sayTo(io, m, status);
      say(`View the run at ${runPage(id)}`);
      if (!settled(first) && !(until && endedStep(first))) say(`${m.going} Waiting ${until ? "until it is done" : "for it to move"} (at most ${span(Math.round(capS))}). Ctrl-C stops waiting, not the run.`);
      say(watchLine(first, m, true));
      const stages = until !== undefined && status.on ? stageList(m) : null;
      let last = first;
      let movedAt = Date.now();
      status.set((frame) => waitingText(frame, last, Date.now() - movedAt, m, stages?.live(frame, Date.now()) ?? null));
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
            if (progressKey(d) !== progressKey(last)) movedAt = Date.now();
            last = d;
          },
          // A person's terminal reads the events at once, so the live line names the stage under way from the start.
          ...(stages ? { onEvents: (events: RunEvent[]) => void stages.add(events), firstSleepMs: 0 } : {}),
        });
      } finally {
        status.stop();
      }
      // Stopped with Ctrl-C: the run goes on, and the wait says so, never that it reached its time limit.
      if (end === null && io.signal?.aborted) return stoppedWait(w, until !== undefined);
      // A run that ended is read once more in full: its best fit, fit table and kits (the detail) go with the news.
      const ended = w.settled || endedStep(w.data) || w.data.state === "no_gain" || w.data.state === "failed";
      // The run's page stays on stdout unless the same terminal already shows it, so stdout sent to a file keeps it.
      return waitedResult(ended && end === null ? { ...w, data: await withDetail(session, w.data) } : w, until !== undefined, { viewed: saidHere(io), timeout: keep, here: io.servesKits !== false });
    },
  },
  {
    words: ["trace", "upload"],
    summary: "Send a checked trace (numbers only) to a run that has not started. Check it first with `trace show`.",
    params: [
      { name: "file", type: "string", positional: true, required: true, description: "The trace file (rightnow-trace.v1)." },
      { name: "run", type: "string", required: true, description: "The run id." },
      { name: "dry-run", type: "boolean", description: "Print the exact body that would be sent, and send nothing." },
    ],
    booleans: ["dry-run"],
    readOnly: false,
    async run(p) {
      only(p, ["run", "dry-run"]);
      const trace = readTraceFile(positional(p, 2, "trace file"));
      const id = req(p, "run", "the run id");
      if (!ID.test(id)) throw usage("--run is not a run id.");
      // Exactly the checked object, so nothing the check did not see can leave.
      const { body, gz } = uploadBody(trace);
      if (body.length > TRACE_MAX_UNPACKED) throw new CliError("trace_too_big", "The trace is larger than RightNow takes in one upload (24 MiB unpacked).", "refused", TRACE_SMALLER);
      const sha = createHash("sha256").update(body).digest("hex");
      const tooBig = gz.length > TRACE_MAX_PACKED;
      if (bool(p, "dry-run")) {
        return {
          command: "trace upload",
          data: { dry_run: true, run: id, bytes: body.length, gzip_bytes: gz.length, too_big: tooBig, sha256: sha, body: trace },
          text: `Nothing was sent. This is the exact body (${fmt(body.length)} bytes, ${fmt(gz.length)} packed, sha256 ${sha.slice(0, 12)}):
${body.toString("utf8")}${tooBig ? "\nIt is larger than RightNow takes in one upload (4.5 MB packed): import a shorter window." : ""}`,
        };
      }
      if (tooBig) throw new CliError("trace_too_big", "The trace is larger than RightNow takes in one upload (4.5 MB packed).", "refused", TRACE_SMALLER);
      const r = await authed<Record<string, unknown>>(await current(), {
        method: "PUT",
        path: `/optimizations/${id}/trace`,
        raw: { bytes: gz, type: "application/json", encoding: "gzip" },
        timeoutMs: 120_000,
      });
      if (r.body?.sha256 !== sha) throw new CliError("trace_upload_mismatch", "The server's copy of the trace differs from this one.", "network", "Run the upload again.");
      const sum = summarize(trace);
      return { command: "trace upload", data: { run: id, accepted: r.body?.accepted === true, rows: n(r.body?.rows), sha256: sha }, text: `Trace sent to run ${id}: ${fmt(sum.requests)} requests, sha256 ${sha.slice(0, 12)}.` };
    },
  },
  kitPullCommand(),
];

// login --workspace: once signed in, the sign-in must be in that workspace, read back from RightNow (the pin). The pin
// rides in the sign-in request itself once RightNow's sign-in takes it; until then it is checked right after.
{
  const login = REMOTE_COMMANDS.find((c) => c.words.length === 1 && c.words[0] === "login")!;
  const inner = login.run.bind(login);
  login.run = async (p, io) => {
    const pin = pinOf(p);
    const r = await inner(p, io);
    const d = r.data as { state?: unknown; already?: unknown } | null;
    if (pin === null || d?.state !== "signed_in") return r;
    const session = await current();
    try {
      await checkPin(session, pin);
    } catch (e) {
      // A sign-in this call just made in another workspace is ended at once, on RightNow and here: commands that take
      // no pin (runs, kit pull, deploy) must never act in it. A session that was here before is left as it was.
      if (e instanceof CliError && e.code === "other_workspace" && d.already !== true) await endSignIn(session);
      throw e;
    }
    return r;
  };
}

/** Ends this machine's sign-in: revoked on RightNow when it answers, and deleted here whatever it answers. */
async function endSignIn(session: Session): Promise<void> {
  try {
    if (!session.fixed) await call(session.base, { method: "POST", path: "/token/revoke", body: { token: session.creds.refresh_token }, timeoutMs: 10_000 });
  } catch {
    // Deleted here even so: the console's Signed-in terminals page ends it on RightNow.
  }
  if (!session.fixed) await store.clear(session.env);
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
    ],
    readOnly: false,
    async run(p, io) {
      only(p, ["dir", "gpu"]);
      const id = runId(p, 2);
      const gpu = str(p, "gpu")?.toLowerCase();
      if (gpu !== undefined && !GPU_KIND.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
      const session = d.session ? await d.session() : undefined;
      // One kit per GPU type: RightNow serves a run's kit by its id alone today, so --gpu is checked here against the
      // run's own kits (or its GPU), and a GPU type the run made no kit for is refused before anything downloads.
      if (gpu !== undefined) await kitFor(session ?? (await current()), id, gpu);
      // A cancelled MCP call stops the download (the next pull resumes it), and its progress reaches the agent.
      return pullCommand({ id, dir: str(p, "dir") ?? ".", io, session, keys: d.keys });
    },
  };
}
