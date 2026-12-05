import { createHash } from "node:crypto";
import { basename, dirname } from "node:path";
import { apiBase, call, utcTime } from "./api/client.ts";
import { LABEL, PLAIN_SCOPE, pendingHere, poll, start, type Polled, type SignInScope } from "./auth/login.ts";
import { authed, clean, current, REQUEST_SCOPE, type Session } from "./auth/session.ts";
import { store } from "./auth/store.ts";
import type { Command } from "./commands.ts";
import { bool, num, only, req, str, type Parsed } from "./core/args.ts";
import { CliError, OPTIMIZATIONS_PAGE, runPage, tellPerson, usage, type ExitName } from "./core/errors.ts";
import { positional, readTraceFile } from "./core/files.ts";
import { approveTerminal, DEVICE_PAGE, orderPage, pay, runWait } from "./core/human.ts";
import { isModelId } from "./machine/hf.ts";
import { fmt, MCP_CALL_WAIT_S, nextLine, nextStep, table, type Io, type Next, type Result } from "./core/output.ts";
import { readHome, writeHome } from "./kit/home.ts";
import { ID } from "./kit/manifest.ts";
import { downloadEvents, pullKit, type Pulled } from "./kit/pull.ts";
import { summarize, type Trace } from "./trace/trace.ts";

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

// "waiting": the run has not started measuring yet (requested, quoted, in review or queued for its GPU).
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
const STEP_CODES = ["approve_terminal", "quote_by_hand", "add_funds", "cannot_run", "pay_run", "start_run", "quote_ended", "in_review", "queued", "held", "measuring", "settling", "kit_clearing", "kit_locked", "pull_kit", "verify_kit", "check_below", "done", "no_kit", "ended"] as const;
type StepCode = (typeof STEP_CODES)[number];
const STEP_WHO = ["owner", "us", "timer", "customer", "nobody"] as const;
type StepWho = (typeof STEP_WHO)[number];
export type Step = { code: StepCode | "unknown"; who: StepWho | "unknown"; until_utc: string | null } | null;
// Who each step waits on, the API's own table: a step sent as its bare code (POST /check answers one) reads its who here.
const STEP_WHO_OF: Readonly<Record<StepCode, StepWho>> = {
  approve_terminal: "owner", quote_by_hand: "us", add_funds: "owner", cannot_run: "nobody", pay_run: "owner", start_run: "owner",
  quote_ended: "timer", in_review: "us", queued: "us", held: "us", measuring: "timer", settling: "us", kit_clearing: "timer",
  kit_locked: "owner", pull_kit: "customer", verify_kit: "customer", check_below: "customer", done: "nobody", no_kit: "nobody", ended: "nobody",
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
// Why a stored order carries no quote yet: RightNow quotes it by hand, or (engine_cannot_run) never.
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

function catalogText(c: Catalog): string {
  const on = (gpu: string, counts: number[]) => `${counts.join(", ")}x ${c.gpus.find((g) => g.kind === gpu)?.name ?? gpu}`;
  const first = c.gpus[0];
  return [
    "What RightNow takes for an optimization today:",
    `  GPUs: ${c.gpus.length ? c.gpus.map((g) => `${on(g.kind, g.counts)} (--gpu ${g.kind})`).join(", ") : "none"}`,
    `  preferences: ${c.preferences.length ? c.preferences.join(", ") : "none"}`,
    `  quoted at once: ${c.auto_quote.max_params > 0 && c.auto_quote.models.length
      ? `${c.auto_quote.models.map((m) => `${m.architecture} on ${on(m.gpu, m.counts)}`).join(", ")}, up to ${fmt(c.auto_quote.max_params)} parameters`
      : "none today"}`,
    `  gain measured: ${c.measured.length ? c.measured.map((m) => `${m.hf_repo} on ${on(m.gpu, [m.count])}`).join(", ") : "none yet"}`,
    "Another model on these GPUs is quoted by hand, or closed at once if no run can take it.",
    first ? `Ask: rightnow optimize <org/name> --gpu ${first.kind} --count ${first.counts[0]} --json` : "Nothing can be asked from this terminal today.",
  ].join("\n");
}

// ---- the order form's fields, as `optimize` sends them and `check` asks about them. Every field is checked here, so a
// typo never reaches RightNow, and only these fields are sent.
const ORDER_PARAMS: Command["params"] = [
  { name: "model", type: "string", positional: true, required: true, description: "The Hugging Face model, as org/name." },
  { name: "gpu", type: "string", required: true, description: "The GPU type the kit is for, as rightnow catalog names it (b200)." },
  { name: "count", type: "number", required: true, description: "How many GPUs of that type: one of the counts rightnow catalog lists for it." },
  { name: "preference", type: "string", enum: PREFERENCES, description: "What to make faster first (default speed_per_user): one of the preferences rightnow catalog lists." },
  { name: "engine", type: "string", description: "The serving engine the kit is for, only if the person names one (vllm). Without it RightNow picks." },
  { name: "engine-version", type: "string", description: "That engine's version, only with --engine." },
];

function orderAsk(p: Parsed) {
  only(p, ["gpu", "count", "preference", "engine", "engine-version"]);
  const model = positional(p, 1, "model");
  if (model.length > 193 || !isModelId(model)) throw usage("That is not a Hugging Face model name.", "Give it as org/name, as on its Hugging Face page.");
  const gpu = req(p, "gpu", "the GPU type, such as b200").toLowerCase();
  if (!GPU_KIND.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
  const count = num(p, "count", 1, MAX_GPUS);
  if (count === undefined || !Number.isInteger(count)) throw usage("--count is required: how many GPUs, as rightnow catalog lists them.");
  const preference = str(p, "preference") ?? "speed_per_user";
  if (!(PREFERENCES as readonly string[]).includes(preference)) throw usage(`--preference takes ${PREFERENCES.join(", ")}.`);
  const engine = str(p, "engine");
  const engineVersion = str(p, "engine-version");
  if (engine !== undefined && !ENGINE.test(engine)) throw usage("--engine takes an engine's name, such as vllm.");
  if (engineVersion !== undefined && (engine === undefined || !ENGINE_VERSION.test(engineVersion))) throw usage("--engine-version takes a version, and only with --engine.");
  const body = { hf_repo: model, gpu_kind: gpu, gpu_count: count, preference, ...(engine ? { engine } : {}), ...(engineVersion ? { engine_version: engineVersion } : {}) };
  return { model, gpu, count, preference, engine, engineVersion, body };
}

// ---- what an ask would get, asked without asking (POST /check, 2.2.0): the same decision the order ask makes, with
// nothing stored. Every member is checked as closed words, ids and whole numbers. The quote is the published list price
// today, an estimate: the order's own quote, fixed when it is asked, is what the owner pays.
const REACH = ["quote_at_once", "quote_by_hand", "cannot_run"] as const;
const REACH_WORDS: Readonly<Record<(typeof REACH)[number], string>> = {
  quote_at_once: "quoted at once when asked",
  quote_by_hand: "quoted by hand when asked",
  cannot_run: "no run can take it, so it would not be quoted",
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

function checkText(c: CheckData, asked: { model: string; gpu: string; count: number }): string {
  const q = c.quote;
  return [
    `Checked ${asked.model} on ${asked.count}x ${asked.gpu.toUpperCase()}. Nothing was asked or stored.`,
    `  reach: ${c.reach === "unknown" ? "unknown" : REACH_WORDS[c.reach]}${c.why !== null && c.why !== "unknown" ? ` (${c.why.replace(/_/g, " ")})` : ""}`,
    ...(q ? [`  run ${dollars(q.run_cents)}, kit ${dollars(q.kit_cents)}, kit less the run ${dollars(q.kit_less_run_cents)}`, `  ${ESTIMATE_TEXT}`] : []),
    ...(q && q.run_minutes !== null ? [`  run budget: ${fmt(q.run_minutes)} minutes`] : []),
    ...(c.gain_state === "measured" ? ["  gain: measured on this model"] : c.gain_state === "none_yet" ? ["  gain: none measured yet"] : []),
    ...(c.step && stepLine(c.step) !== null ? [stepLine(c.step) as string] : []),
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

const OPEN_PAGE = (pd: { verification_uri: string; user_code: string }) =>
  `Open ${pd.verification_uri}, sign in as the workspace owner (a sign-in from the last 15 minutes), type the code ${pd.user_code} and approve it.`;

/**
 * Who approves a code, and until when it works (its expiry as HH:MM UTC), for a person in a terminal. The page it means
 * is verification_uri: the link that carries the code (verification_uri_complete) is never printed, so a code sent on
 * is typed by the owner, who sees what they approve.
 */
export function ownerLine(expiresUtc: string): string {
  const t = Date.parse(expiresUtc);
  const until = Number.isNaN(t) ? "" : ` The code works until ${new Date(t).toISOString().slice(11, 16)} UTC.`;
  return `Only the workspace owner can approve. If that is not you, send them this page and the code.${until}`;
}

/** Over MCP, the seconds a login's poll leaves before the call's end, so its last token call ends in time. */
const POLL_MARGIN_S = 5;

/** The call that finishes a pending sign-in: the same code, with --new kept when this sign-in replaces a working one. */
function loginAgain(renew: boolean, request = false): Next {
  const n = nextStep(["login"], null, { wait: "90", new: renew || undefined, request: request || undefined });
  return { ...n, arguments: { wait: MCP_CALL_WAIT_S, ...(renew ? { new: true } : {}), ...(request ? { request: true } : {}) } };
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
  };
}

/** The pull, when the kit is ready or its payment clears: the pull delivers a paid kit once its payment clears. */
function pullNext(d: RunData): Next[] {
  // A paid kit is delivered by the pull itself: while its payment clears, the pull is still the next
  // step, and it answers payment_not_cleared until then.
  const pullable = d.kit_state === "ready" || d.kit_state === "payment_pending";
  return pullable ? [nextStep(["kit", "pull"], { name: "id", value: d.id }, { dir: runFolder(d.id) })] : [];
}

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
  const newest = [...items].sort((a, b) => (b.created_utc ?? "").localeCompare(a.created_utc ?? ""));
  const kit = newest.find((x) => x.kit_state === "ready" || x.kit_state === "payment_pending");
  const step = kit ? nextStep(["kit", "pull"], { name: "id", value: kit.id }, { dir: runFolder(kit.id) }) : nextStep(["run"], { name: "id", value: newest[0]!.id });
  return `Next: ${nextLine(step)}`;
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
const OWNER_PRESSES: readonly string[] = ["pay_run", "start_run", "kit_locked"];
export const unpaid = (d: RunData) => {
  const step = d.step ?? null;
  return step !== null && step.code !== "unknown"
    ? OWNER_PRESSES.includes(step.code)
    : d.waiting_on === "payment" || (d.state === "confirmed" && d.kit_state === "locked");
};

/** A run that ended with no gain: under the purchase terms there is no kit, and the payment stays as credit. */
export const NO_GAIN_TEXT = "No gain was measured, so there is no kit. Your payment stays as credit.";
/** A paid run RightNow could not complete (result.end failed_ours): the same terms leave the same credit. */
export const FAILED_TEXT = "The run did not finish, so there is no kit. Your payment stays as credit.";
/**
 * Any other run that ended without a kit (cancelled, or an end this CLI does not know): the terms promise credit only for
 * no gain and for a paid run RightNow could not complete, so the CLI states no credit it cannot see.
 */
export const ENDED_TEXT = "The run ended without a kit. Its run page says why.";

const METRIC_WORDS: Record<ResultRow["metric"], string> = {
  tokens_per_second_per_user: "tokens per second per user",
  first_token_ms: "first token time in ms",
};

/**
 * The run's measured headline as RightNow sent it: what was measured and at how many requests at once, then the two
 * numbers exactly as received. No ratio, percent or gain is worked out here: the page shows what RightNow states.
 */
export function headlineText(h: ResultRow | null | undefined): string | null {
  if (!h || h.stock === null || h.ours === null) return null;
  const at = [METRIC_WORDS[h.metric], ...(h.percentile !== null ? [`p${h.percentile}`] : []), ...(h.concurrency !== null ? [h.concurrency === 1 ? "1 request at a time" : `${h.concurrency} requests at a time`] : [])];
  const state = h.state === "provisional" || h.state === "confirmed" ? ` (${h.state})` : "";
  return `measured: ${at.join(", ")}, stock ${String(h.stock)}, ours ${String(h.ours)}${state}`;
}

const WAITING_WORDS: Readonly<Record<Exclude<(typeof WAITING_ON)[number], "none">, string>> = {
  quote: "RightNow's quote",
  review: "RightNow's review of the order",
  payment: "the payment on the run's page",
  start: "a GPU to start on",
};

/** A step's code as a short plain sentence for a terminal (the JSON data.step carries the closed words themselves). */
const STEP_WORDS: Readonly<Record<StepCode, string>> = {
  approve_terminal: "the owner approves this terminal's sign-in",
  quote_by_hand: "RightNow quotes the order by hand",
  add_funds: "the owner adds funds before the quote",
  cannot_run: "none: RightNow cannot run this model on these GPUs",
  pay_run: "the owner pays on the run's page",
  start_run: "the owner presses Start on the run's page (the credit pays it)",
  quote_ended: "the quote ended: asking again replaces it",
  in_review: "RightNow reviews the order",
  queued: "the run waits for its GPUs",
  held: "the run is held on RightNow's side",
  measuring: "the run measures",
  settling: "RightNow settles the result",
  kit_clearing: "the kit opens once its payment clears",
  kit_locked: "the owner sorts out the kit's payment on the run's page",
  pull_kit: "pull the kit",
  verify_kit: "check, warm and verify the kit on your GPUs",
  check_below: "read the last verify's numbers and tell the person",
  done: "none: the kit is verified",
  no_kit: "none: no kit, the payment stays as credit",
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

function runText(d: RunData): string {
  const next = pullNext(d);
  const ended = d.state === "no_gain" || d.state === "failed";
  const kit = d.kit_state === "ready" ? `ready: ${nextLine(next[0]!)}` : d.kit_state === "payment_pending" ? `paid, the payment is clearing: ${nextLine(next[0]!)} downloads it once it clears` : ended ? "none" : unpaid(d) ? "waiting for payment on the run's page" : d.kit_state === "locked" ? "not ready yet" : "unknown";
  const measured = headlineText(d.result?.headline);
  return [
    `Run ${d.id}: ${d.state}`,
    `  ${d.order.gpu_count ?? "?"}x ${d.order.gpu_name ?? "?"}, ${d.order.engine ?? "?"} ${d.order.engine_version ?? ""}`.trimEnd(),
    `  trace: ${d.trace ? `${d.trace.accepted ? "accepted" : "not accepted"}, ${fmt(d.trace.rows ?? 0)} rows` : "none"}`,
    `  kit: ${kit}`,
    // The payment is said once, on the kit's line.
    ...(d.waiting_on && d.waiting_on !== "none" && d.waiting_on !== "unknown" && d.waiting_on !== "payment" ? [`  waiting on: ${WAITING_WORDS[d.waiting_on]}`] : []),
    ...(d.step && stepLine(d.step) !== null ? [stepLine(d.step) as string] : []),
    ...(d.withdrawn_reason !== null && d.withdrawn_reason !== "unknown" ? [`  ended: withdrawn (${d.withdrawn_reason.replace(/_/g, " ")})`] : []),
    ...(d.declined_reason !== null && d.declined_reason !== "unknown" ? [`  ended: declined (${d.declined_reason.replace(/_/g, " ")})`] : []),
    ...(d.held_at ? [`  held on RightNow's side since ${d.held_at.slice(0, 10)} ${d.held_at.slice(11, 16)} UTC`] : []),
    ...(d.run_minutes !== null ? [`  run budget: ${fmt(d.run_minutes)} minutes`] : []),
    ...(measured ? [`  ${measured}`] : ended ? [] : ["  measured: not yet"]),
    ...(d.state === "no_gain" ? [NO_GAIN_TEXT] : d.state === "failed" ? [d.result?.end === "failed_ours" ? FAILED_TEXT : ENDED_TEXT] : []),
    `  run page: ${runPage(d.id)}`,
  ].join("\n");
}

function runResultOf(d: RunData, text: string): Result {
  // An unpaid kit: the person pays on the run's page, and the agent waits on the run until it moves.
  const next = unpaid(d) ? [runWait(d.id)] : pullNext(d);
  return { command: "run", data: d, text, ...(unpaid(d) ? { human: payFor(d) } : {}), ...(next.length ? { next } : {}) };
}

/** What marks a run's progress: its state, its kit's state, who it waits on and since when it is held, its trace, its result's end, grade and rows, its newest kit, and its next step. */
export function progressKey(d: RunData): string {
  return JSON.stringify([d.state, d.kit_state, d.waiting_on, d.held_at, d.trace?.accepted ?? null, d.result?.end ?? null, d.result?.grade ?? null, d.result?.rows.map((r) => r.state) ?? null, d.kit?.kit_id ?? null, d.kit?.state ?? null, d.step?.code ?? null, d.step?.until_utc ?? null]);
}

/**
 * A run nothing moves on RightNow's side any more, so waiting on it is no use: it has ended without a kit, or its kit
 * is ready to pull (or verified) and no newer kit waits on a payment.
 */
export function settled(d: RunData): boolean {
  if (d.state === "no_gain" || d.state === "failed") return true;
  const newerWaits = d.kit !== null && (d.kit.state === "locked" || d.kit.state === "payment_pending");
  return (d.kit_state === "ready" || d.state === "verified") && !newerWaits;
}

/** How long a wait sleeps between two reads of the run. */
export const RUN_POLL_MS = 5_000;

export interface WaitClock {
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<unknown>;
}

/** A sleep that ends early when `signal` stops it, and leaves no timer behind. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((done) => {
    if (signal?.aborted) return done();
    const end = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", end);
      done();
    };
    const timer = setTimeout(end, Math.max(0, ms));
    signal?.addEventListener("abort", end, { once: true });
  });
}

const realClock: WaitClock = { now: () => Date.now(), sleep };

/** What within() gives back when the time ran out, or `outer` stopped it, before the work ended. */
const LATE: unique symbol = Symbol("late");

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
}

/**
 * Wait until a run moves (progressKey), it has settled, `capS` passes, or `signal` stops it. With `until: "settled"` a
 * move does not end the wait: only the run settling does (`run --wait --until done`). It reads the run every
 * RUN_POLL_MS. A wait RightNow asks for (a 429 or 503 past what call() waits by itself) is slept, as is a read that did
 * not reach RightNow, within the same cap. Every read is bounded by the time left, so the cap is wall-clock time. When
 * the last read failed and the cap passed, that failure is thrown, with its own exit code.
 */
export async function waitForRun(o: { session: Session; id: string; first: RunData; capS: number; signal?: AbortSignal; clock?: WaitClock; until?: "move" | "settled" }): Promise<Waited> {
  const clock = o.clock ?? realClock;
  const started = clock.now();
  const deadline = started + o.capS * 1000;
  const key = progressKey(o.first);
  let last = o.first;
  let failed: CliError | null = null;
  const done = (): Waited => ({ data: last, changed: progressKey(last) !== key, previous_state: o.first.state, waited_s: Math.round((clock.now() - started) / 1000), settled: settled(last) });
  if (settled(last)) return done();
  for (;;) {
    let left = deadline - clock.now();
    if (left <= 0 || o.signal?.aborted) break;
    const retry = failed?.data?.retry_after_s;
    await clock.sleep(Math.min(typeof retry === "number" ? retry * 1000 : RUN_POLL_MS, left), o.signal);
    left = deadline - clock.now();
    if (left <= 0 || o.signal?.aborted) break;
    let d: RunData | typeof LATE;
    try {
      const ms = Math.max(1_000, Math.min(30_000, left));
      d = await within((signal) => readRun(o.session, o.id, { timeoutMs: ms, signal }), left, o.signal);
    } catch (e) {
      // A wait RightNow asked for, or a read that did not get through, is waited out. Anything else ends the wait.
      if (!(e instanceof CliError) || e.exit !== "network") throw e;
      failed = e;
      continue;
    }
    if (d === LATE) break;
    failed = null;
    last = d;
    if (o.until !== "settled" && progressKey(d) !== key) return done();
    if (settled(d)) return done();
  }
  if (failed && !o.signal?.aborted) throw failed;
  return done();
}

/**
 * How a `run --wait --until done` ended, as a closed word, each with its exit code from the CLI's closed list: the kit
 * is ready (0), the kit is verified (0), no gain was measured (3, as kit pull's no_kit), the run failed (1), the time ran
 * out while a kit waits on its payment (6, as payment_not_cleared), or the time ran out on anything else (7, as a call
 * over MCP whose time is up). A read that failed at the end is thrown with its own code, as any wait's is.
 */
export const OUTCOMES = ["kit_ready", "verified", "no_gain", "failed", "payment", "timeout"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_EXIT: Readonly<Record<Outcome, ExitName>> = { kit_ready: "ok", verified: "ok", no_gain: "refused", failed: "failed", payment: "payment", timeout: "network" };

export function outcomeOf(w: Waited): Outcome {
  const d = w.data;
  if (d.state === "no_gain") return "no_gain";
  if (d.state === "failed") return "failed";
  if (w.settled) return d.state === "verified" ? "verified" : "kit_ready";
  const newerWaits = d.kit !== null && (d.kit.state === "locked" || d.kit.state === "payment_pending");
  if (unpaid(d) || d.kit_state === "payment_pending" || ((d.kit_state === "ready" || d.state === "verified") && newerWaits)) return "payment";
  return "timeout";
}

const OUTCOME_TEXT: Readonly<Record<Outcome, string>> = {
  kit_ready: "its kit is ready.",
  verified: "its kit is verified.",
  no_gain: "it ended with no gain.",
  failed: "it did not finish.",
  payment: "its kit waits on a payment.",
  timeout: "it is still on its way.",
};

/** Said wherever a wait ends at its time limit with nothing wrong: an agent must not read the end of a wait as a fault. */
export const WAIT_ENDED = "This is not a failure: the wait reached its time limit.";

/** The wait that keeps going until the run settles: `rightnow run <id> --wait --until done`. */
export const runUntilDone = (id: string): Next => nextStep(["run"], { name: "id", value: id }, { wait: true, until: "done" });

function waitedResult(w: Waited, until = false): Result {
  const id = w.data.id;
  const outcome = until ? outcomeOf(w) : null;
  const data = { ...w.data, changed: w.changed, previous_state: w.previous_state, waited_s: w.waited_s, settled: w.settled, ...(outcome ? { outcome } : {}) };
  const pull = pullNext(w.data);
  const again = until ? runUntilDone(id) : runWait(id);
  // Until the run settles, the same wait stays a next step: after a move there can be another.
  const next = w.settled ? pull : [...pull, again];
  const head = outcome
    ? w.settled
      ? `Run ${id} is done after ${w.waited_s} s: ${OUTCOME_TEXT[outcome]}`
      : `Run ${id} is not done after ${w.waited_s} s: ${OUTCOME_TEXT[outcome]} ${WAIT_ENDED} Wait again: ${nextLine(again)}`
    : w.changed
      ? `Run ${id} moved after ${w.waited_s} s (it was ${w.previous_state}).${w.settled ? "" : ` Wait for the next move: ${nextLine(again)}`}`
      : w.settled
        ? `Run ${id} has nothing left to wait for on RightNow's side.`
        : `Run ${id} did not move in ${w.waited_s} s. ${WAIT_ENDED} Wait again: ${nextLine(again)}`;
  // An unpaid kit moves only once the person pays on the run's page: the agent shows them that page, then waits again.
  return {
    command: "run",
    data,
    text: `${head}\n${runText(w.data)}`,
    ...(unpaid(w.data) ? { human: payFor(w.data) } : {}),
    ...(next.length ? { next } : {}),
    ...(outcome ? { exit: OUTCOME_EXIT[outcome] } : {}),
  };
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
    summary: "Sign in from this machine with a code the workspace owner approves in the RightNow console. Sends no machine details. Already signed in: says so and starts nothing.",
    params: [
      { name: "wait", type: "number", description: "Seconds to wait for the approval (default 600 in a terminal; 0 with --json, over MCP or with no terminal: return the code at once, then call login again with --wait to finish)." },
      { name: "label", type: "string", description: "A name for this machine shown on the approval page, if you want one (letters, numbers, spaces, . _ -)." },
      { name: "new", type: "boolean", description: "Start a new sign-in even when this machine is signed in." },
      { name: "request", type: "boolean", description: "A sign-in that may also ask RightNow for an optimization (rightnow optimize). The owner approves it like any other, and it never pays. Ask the person first. A machine signed in without it starts a new sign-in." },
    ],
    booleans: ["new", "request"],
    readOnly: false,
    async run(p, io) {
      only(p, ["wait", "label", "new", "request"]);
      const base = apiBase();
      if (process.env.RIGHTNOW_TOKEN !== undefined && process.env.RIGHTNOW_TOKEN !== "") throw usage("RIGHTNOW_TOKEN is set, so a sign-in here would not be used.", "Unset it first.");
      const label = str(p, "label");
      if (label !== undefined && !LABEL.test(label)) throw usage("--label takes letters, numbers, spaces, dots, dashes and underscores, at most 64.");
      // Over MCP one call never waits past the server's own cap, whatever the arguments say: its reads and sign-in
      // steps included, from here on.
      const end = callEnd(io);
      const wait = Math.min(num(p, "wait", 0, 900) ?? (io.json || !process.stdin.isTTY ? 0 : 600), io.waitCapS ?? Infinity);
      const renew = bool(p, "new");
      const request = bool(p, "request");
      const scope: SignInScope = request ? REQUEST_SCOPE : PLAIN_SCOPE;
      const again = loginAgain(renew, request);
      // A code this machine already waits on (a login --new not approved yet) is always picked up, never the old session.
      if (!renew && pendingHere(base, process.env, undefined, scope) === null) {
        const now = await byEnd(end, (signal) => signedIn(base, signal), again, io.signal);
        // Asked for a sign-in that may order: a session without that scope is no answer, so a new sign-in starts.
        if (now && (!request || now.scopes.includes(REQUEST_SCOPE))) {
          const fresh = nextStep(["login"], null, { new: true });
          return {
            command: "login",
            data: { state: "signed_in", already: true, workspace: now.workspace, expires_utc: now.session.creds.expires_utc },
            text: `Already signed in to ${now.workspace.name ?? "?"}. For a new sign-in: ${nextLine(fresh)}\n${NEXT_RUNS()}`,
          };
        }
      }
      // A code asked for too late still lands in the pending file in the background, and the next login picks it up.
      const started = await byEnd(end, () => start(base, process.env, label, undefined, scope), again, io.signal);
      const pd = started.pending;
      if (!io.json) {
        io.err(OPEN_PAGE(pd));
        io.err(ownerLine(pd.expires_utc));
        io.err(`Waiting up to ${wait} s...`);
      }
      let r: Polled;
      if (end === null) r = await poll(base, process.env, started, wait, undefined, io.signal);
      else {
        // The poll stops early enough for its last call to end in time. One that does not still saves the sign-in in
        // the background, and the call says the code is pending: the next login then reads signed in.
        const pollS = Math.max(0, Math.min(wait, (end - Date.now()) / 1000 - POLL_MARGIN_S));
        const polled = await within(() => poll(base, process.env, started, pollS, undefined, io.signal), Math.max(0, end - Date.now()), io.signal);
        r = polled === LATE ? { state: "pending", pending: pd } : polled;
      }
      if (r.state === "pending") {
        const next = [again];
        const data = {
          state: "pending",
          user_code: pd.user_code,
          verification_uri: pd.verification_uri,
          verification_uri_complete: pd.verification_uri_complete,
          expires_utc: pd.expires_utc,
          new_code: started.fresh,
          approve_by: "workspace_owner",
          scope,
        };
        // The human block's Code line, then who approves it and until when: a person in a terminal only.
        const text = "Not approved yet. This is not a failure: the next login picks up the same code.";
        return { command: "login", data, text, human: approveTerminal(pd, next[0]!), next, tail: [ownerLine(pd.expires_utc)] };
      }
      return { command: "login", data: { state: "signed_in", already: false, workspace: r.creds.workspace, expires_utc: r.creds.expires_utc }, text: `Signed in to ${r.creds.workspace.name}.\n${NEXT_RUNS()}` };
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
        return { command: "logout", data: { signed_out: true, revoked: null }, text: "Not signed in, so there was nothing to do.", next };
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
      return {
        command: "logout",
        data: { signed_out: true, revoked, ...(revoked ? {} : { end_session_url: END_SESSION_URL }) },
        text: revoked ? "Signed out, and the session was ended on the server." : `Signed out on this machine. The server was not reached: end the session in the console (${END_SESSION_URL}, under Signed-in terminals).`,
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
      const r = await authed<Record<string, unknown>>(await current(), { method: "GET", path: "/me" });
      const ws = obj(r.body?.workspace);
      const scopes = scopesOf(r.body?.scope);
      const data = {
        workspace: { id: s(ws.id, 64), name: s(ws.name, 120) },
        scope: scopes.length ? scopes.join(" ") : null,
        scopes,
        can_request: scopes.includes(REQUEST_SCOPE),
        expires_utc: s(r.body?.expires_utc, 24),
      };
      const text = `Signed in to ${data.workspace.name ?? "?"}. Scopes: ${scopes.length ? scopes.join(", ") : "none"}. ${data.can_request ? "It can" : "It cannot"} request an optimization.\n${NEXT_RUNS()}`;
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
      const { model, gpu, count, preference, body } = orderAsk(p);
      // What RightNow takes is the catalog's to say, so an ask it would decline is refused here, before anything is asked.
      const session = await current();
      inCatalog(await readCatalogOf(session), gpu, count, preference);
      // The order ask is idempotent by key (2.2.0): a retry within the UTC hour after a lost answer gets the first
      // answer back, never a second order. The key is our own closed value, never anything of the machine.
      const r = await authed<Record<string, unknown>>(session, { method: "POST", path: "/optimizations", body, idempotencyKey: idempotencyKey(body, new Date()) });
      const order = readOrder(r.body ?? {});
      const next = [runWait(order.id)];
      const step = order.step !== null && order.step.code !== "unknown" ? order.step.code : null;
      const ownerPays = step !== null ? step === "pay_run" || step === "start_run" : order.waiting_on === "payment";
      const human = ownerPays ? pay(order.id, order.link, true) : undefined;
      const declined = order.state === "declined";
      const waits = declined ? "nothing: RightNow declined it, so it is never quoted or charged"
        : ownerPays ? "the payment on the run's page" : order.waiting_on === "quote" ? "RightNow's quote"
        : order.waiting_on === "none" ? "nothing: no run can take it, so it is never quoted" : "unknown";
      const reason = order.why !== null && order.why !== "unknown" ? order.why : order.declined_reason !== null && order.declined_reason !== "unknown" ? order.declined_reason : null;
      const text = [
        `Asked RightNow to optimize ${model} on ${count}x ${gpu}. Nothing was paid or started.`,
        `  order: ${order.id} (${order.state})`,
        ...(declined && reason !== null ? [`  declined: ${reason.replace(/_/g, " ")}`] : []),
        `  waiting on: ${waits}`,
        ...(order.run_minutes !== null ? [`  run budget: ${order.run_minutes} minutes`] : []),
        `  run page: ${order.link}`,
        `Follow it: ${nextLine(next[0]!)}`,
      ].join("\n");
      return { command: "optimize", data: order, text, ...(human ? { human } : {}), next };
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
    summary: "What RightNow would answer to an order, without asking it: whether it is quoted at once, by hand or not at all, and the price estimated at today's prices. Nothing is asked or stored. Any sign-in may check. The order's own quote is what the owner pays.",
    params: ORDER_PARAMS,
    readOnly: true,
    async run(p) {
      const { model, gpu, count, preference, engine, engineVersion, body } = orderAsk(p);
      const r = await authed<Record<string, unknown>>(await current(), { method: "POST", path: "/check", body });
      const c = readCheck(r.body ?? {});
      const next = c.reach === "quote_at_once" || c.reach === "quote_by_hand"
        ? [nextStep(["optimize"], { name: "model", value: model }, { gpu, count: String(count), preference: preference === "speed_per_user" ? undefined : preference, engine, "engine-version": engineVersion })]
        : [];
      const text = checkText(c, { model, gpu, count }) + (next.length ? `\nAsk for it, with the person's yes: ${nextLine(next[0]!)}` : "");
      return { command: "check", data: c, text, ...(next.length ? { next } : {}) };
    },
  },
  {
    words: ["withdraw"],
    summary: "Withdraw an order that has not started: one that is asked, quoted or in review. It ends the order, so no run starts on it, and it cannot be undone. Needs a sign-in made with rightnow login --request. Ask the person first.",
    params: [{ name: "id", type: "string", positional: true, required: true, description: "The order's run id (rightnow runs --json, data.items[].id)." }],
    readOnly: false,
    sendsOut: true,
    ends: true,
    async run(p) {
      only(p, []);
      const id = runId(p, 1);
      const r = await authed<Record<string, unknown>>(await current(), { method: "POST", path: `/optimizations/${id}/withdraw` });
      const d = runFrom(id, r.body ?? {});
      return { command: "withdraw", data: d, text: `Withdrew the order ${id}. No run starts on it.\n${runText(d)}` };
    },
  },
  {
    words: ["runs"],
    summary: "Your optimization runs and whether each kit is ready.",
    params: [],
    readOnly: true,
    async run(p) {
      only(p, []);
      const r = await authed<{ items?: unknown }>(await current(), { method: "GET", path: "/optimizations" });
      const items = (Array.isArray(r.body?.items) ? r.body.items : []).map((x) => runRow((x ?? {}) as Record<string, unknown>)).filter((x): x is RunRow => x !== null);
      const text = items.length
        ? table(["id", "model", "gpu", "engine", "state", "kit", "waits on"], items.map((x) => [x.id, x.model, x.gpu_name ? `${x.gpu_count ?? 1}x ${x.gpu_name}` : null, x.engine ? `${x.engine} ${x.engine_version ?? ""}`.trim() : null, x.state, x.kit_state,
          x.waiting_on === null || x.waiting_on === "none" || x.waiting_on === "unknown" ? null : x.waiting_on]))
        : "No runs yet.";
      return { command: "runs", data: { items }, text: `${text}\n${runsNext(items)}` };
    },
  },
  {
    words: ["run"],
    summary: "One run: its order, its state, its measured headline, its kit and its page. With --wait, it waits until the run moves (its state, its kit, its trace or its result), then returns changed. With --wait --until done, it waits until the run is done, and its exit code says how it ended.",
    params: [
      { name: "id", type: "string", positional: true, required: true, description: "The run id." },
      { name: "wait", type: "boolean", description: "Read the run, then wait until it moves or the timeout passes. data.changed says whether it moved. Over MCP one call waits at most 50 s: while changed is false, call it again." },
      { name: "timeout", type: "number", description: "Seconds --wait waits at most (default 600, at most 3600). Over MCP one call waits at most 50 s whatever this says." },
      { name: "until", type: "string", enum: ["done"], description: "With --wait: done keeps waiting past each move until the run is done (kit ready with no newer kit waiting, verified, no_gain or failed) or the timeout passes. data.outcome names how it ended, and the exit code follows it: 0 kit_ready or verified, 3 no_gain, 1 failed, 6 payment, 7 timeout." },
    ],
    booleans: ["wait"],
    readOnly: true,
    async run(p, io) {
      only(p, ["wait", "timeout", "until"]);
      const id = runId(p, 1);
      const waits = bool(p, "wait");
      const timeout = num(p, "timeout", 1, 3600);
      const until = str(p, "until");
      if (until !== undefined && until !== "done") throw usage("--until takes done.", `Wait until the run is done: ${nextLine(runUntilDone(id))}`);
      if (until !== undefined && !waits) throw usage("--until goes with --wait.", `Wait until the run is done: ${nextLine(runUntilDone(id))}`);
      if (timeout !== undefined && !waits) throw usage("--timeout goes with --wait.", `Wait on the run: ${nextLine(runWait(id))}`);
      const again = until ? runUntilDone(id) : runWait(id);
      // Over MCP a wait ends by io.waitCapS as one whole call: the sign-in check and the first read count, and the wait
      // gets the time left. A first read that is not back by then is cancelled, and the same wait is named again.
      const end = waits ? callEnd(io) : null;
      const { session, first } = await byEnd(
        end,
        async (signal) => {
          const session = await current();
          return { session, first: await readRun(session, id, signal ? { signal } : {}) };
        },
        again,
        io.signal,
      );
      if (!waits) return runResultOf(first, runText(first));
      const left = end === null ? Infinity : Math.max(0, (end - Date.now()) / 1000);
      const w = await waitForRun({ session, id, first, capS: Math.min(timeout ?? 600, left), signal: io.signal, until: until ? "settled" : "move" });
      return waitedResult(w, until !== undefined);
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
    ],
    readOnly: false,
    async run(p, io) {
      only(p, ["dir"]);
      // A cancelled MCP call stops the download (the next pull resumes it), and its progress reaches the agent.
      return pullCommand({ id: runId(p, 2), dir: str(p, "dir") ?? ".", io, session: d.session ? await d.session() : undefined, keys: d.keys });
    },
  };
}
