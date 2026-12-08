import { arch, platform } from "node:os";
import { SIGN_IN_HINT, type ErrorCode } from "../core/codes.ts";
import { CliError, OPTIMIZATIONS_PAGE, runPage, tellPerson } from "../core/errors.ts";
import { pay, runUntilDone, signIn } from "../core/human.ts";
import { nextStep } from "../core/output.ts";
import { NPM_PACKAGE, NPM_PLAIN_PACKAGE } from "../core/packages.ts";
import { VERSION } from "../core/version.ts";
import { ID } from "../kit/manifest.ts";

/**
 * The one host the CLI talks to (contracts/cli-api.md). HTTPS always; plain HTTP only to this machine's loopback, for
 * a self-test. The user agent names the CLI, its version and the OS family; never the host name or the user.
 */

/** The console's own host, behind its sign-in rules and edge protections. */
export const DEFAULT_API = "https://www.rightnowai.co/api/cli/v1";

export function apiBase(env: Record<string, string | undefined> = process.env): string {
  const raw = env.RIGHTNOW_API_URL ?? DEFAULT_API;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new CliError("config", "RIGHTNOW_API_URL is not an address.", "usage");
  }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopback(u.hostname))) {
    throw new CliError("config", "RIGHTNOW_API_URL must be https (plain http only to this machine).", "usage");
  }
  // A sign-in is only ever sent to RightNow or to this machine: no setting can point the CLI at another host.
  if (!isLoopback(u.hostname) && !isRightNowHost(u.hostname)) {
    throw new CliError("config", "RIGHTNOW_API_URL must be a rightnowai.co address (or this machine, for a self-test).", "usage");
  }
  if (u.username || u.password || u.search || u.hash) throw new CliError("config", "RIGHTNOW_API_URL must be a plain address.", "usage");
  return u.origin + u.pathname.replace(/\/+$/, "");
}

export const USER_AGENT = `rightnow-cli/${VERSION} (${platform()}; ${arch()})`;

export interface Call {
  method: "GET" | "POST" | "PUT";
  path: string;
  token?: string;
  body?: unknown;
  /** A raw body already encoded (a gzip trace). */
  raw?: { bytes: Uint8Array; type: string; encoding?: string };
  timeoutMs?: number;
  /** Statuses returned to the caller instead of thrown (the device-token poll reads its 400s). */
  pass?: readonly number[];
  /**
   * An Idempotency-Key header for the order ask (2.2.0): "o" plus 40 hex (remote.ts idempotencyKey). A repeat key with
   * another body answers 409 idempotency_key_reused. Set through this member only, never a free headers map.
   */
  idempotencyKey?: string;
  /**
   * Stops the call from outside: its request is cancelled and it tries no more. Only reads take one (a run read a wait
   * gave up on): a POST cut off halfway could lose what the server already did, such as a rotated token.
   */
  signal?: AbortSignal;
  /**
   * Never retry this call, whatever the answer: the sign-in push (/par) and the code exchange (/token) use it, so a
   * 503 before the wait window falls back at once and a one-time code is never sent twice.
   */
  retry?: false;
}

export interface Answer<T> {
  status: number;
  body: T;
  headers: Headers;
}

const RETRYABLE = new Set([429, 502, 503, 504]);
/** A POST is retried only when the server said it did not take it (429, 503), so a verify is never posted twice. */
const RETRYABLE_POST = new Set([429, 503]);

export function isLoopback(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

export function isRightNowHost(host: string): boolean {
  return host === "rightnowai.co" || host.endsWith(".rightnowai.co");
}

/** The run a route is about, when it is one: the id after /optimizations/ (an ID, never anything else). */
function runOf(path: string): string | null {
  const id = /^\/optimizations\/([^/?#]+)/.exec(path)?.[1];
  return id && ID.test(id) ? id : null;
}

/**
 * The installer line for this machine, as its own shell takes it (Git Bash on Windows takes the sh one). An npm copy
 * updates under the name it was installed by: both names put the same `rightnow` command on the path, so the other
 * name's line would stop on that command's link (npm EEXIST). A global rightnow-cli holds the binary in its own
 * node_modules.
 */
export function installCommand(platform: string = process.platform, env: Record<string, string | undefined> = process.env, execPath: string = process.execPath): string {
  const parts = execPath.split(/[\\/]/);
  if (parts.some((p, i) => p === NPM_PLAIN_PACKAGE && parts[i - 1] === "node_modules")) return `npm i -g ${NPM_PLAIN_PACKAGE}@latest`;
  if (parts.includes("node_modules")) return `npm i -g ${NPM_PACKAGE}@latest`;
  return platform === "win32" && !env.MSYSTEM ? "irm https://www.rightnowai.co/cli/install.ps1 | iex (in PowerShell)" : "curl -fsSL https://www.rightnowai.co/cli/install.sh | sh";
}

/** The refusals a 409 or 422 may carry, each in the CLI's own words. Any other code reads as `refused`. */
const REFUSALS = {
  trace_invalid: "RightNow refused the trace: it does not meet the contract.",
  run_started: "The run has started, so it takes no trace now.",
  quote_first: "The run takes a trace only once its order is quoted, being checked or paid.",
  trace_limit: "This workspace already holds 10 traces, the most it takes.",
  verify_invalid: "RightNow refused the verify: it does not meet the contract.",
  kit_not_ready: "The kit is not ready yet.",
  no_kit: "This run has no kit: it found no gain, or it failed.",
  kit_not_delivered: "This kit has not been delivered to your workspace yet, so it takes no verify.",
  request_open_exists: "This model already has an open order in this workspace.",
  requests_open_limit: "The workspace already holds the most open orders that are not paid.",
  not_offered: "This account may not ask for an optimization now.",
  engine_cannot_run: "No run could take this order, so nothing was asked or charged.",
  preference_not_offered: "RightNow does not offer this preference now, so nothing was asked or charged.",
  request_not_open: "This order has gone past asked, quoted or being checked, so it can no longer be withdrawn.",
  idempotency_key_reused: "This Idempotency-Key was already used for a different order.",
  run_not_running: "This run is not running, so there is nothing to stop.",
  run_already_stopped: "A stop was already asked for this run.",
  run_not_stoppable: "This run cannot be stopped from here. Stop it on the run's page.",
} as const satisfies Partial<Record<ErrorCode, string>>;

/**
 * Why a kit is shut while its payment is sorted out (402 payment_not_cleared's data.kit_lock, 2.2.0): it is clearing
 * (today's sentences fit), or it is shut on a dispute, an unpaid line, a rail over its threshold, or one that never
 * clears. Any other word is dropped.
 */
export const KIT_LOCKS = ["clearing", "disputed", "unpaid", "rail_over_threshold", "never_clears"] as const;

/** RightNow takes no order from a terminal for this account (410 on the order routes, invalid_scope on a sign-in that may ask). */
export function requestClosed(): CliError {
  return new CliError("request_closed", "RightNow does not take an optimization order from a terminal for this account.", "refused",
    "Nothing was asked. Stop and tell the person: they ask for the optimization in the console (Optimizations), and you follow it with rightnow runs --json. Retrying will not help.");
}

/** Why no run could take an order (engine_cannot_run's data.why), as the CLI's closed words. Any other word is dropped. */
export const ASK_REFUSALS = ["engine_card", "private_model", "gated_model"] as const;

/**
 * A gated or a private model on Hugging Face, said plainly: no run could take it, and it is not a fault to report. For
 * a person (personWords prints it first) and inside the agent's hint. Any other why keeps the code's own words.
 */
function modelNotRun(why: unknown): string | null {
  if (why === "gated_model") return "The model is gated on Hugging Face, and RightNow does not run gated models.";
  if (why === "private_model") return "The model is private on Hugging Face, and RightNow does not run private models.";
  return null;
}

function refusalHint(code: keyof typeof REFUSALS, id: string | null, orderId?: string | null, why?: unknown): string {
  const run = id ?? "<run id>";
  switch (code) {
    case "trace_invalid":
      return "Nothing was taken. Check it with rightnow trace check <file> --json.";
    case "run_started":
      return `Nothing was sent: the run already measures (rightnow run ${run} --json).`;
    case "quote_first":
      return `Nothing was sent. Send the trace again once the order is quoted. Its state: rightnow run ${run} --json.`;
    case "trace_limit":
      return `Nothing was sent. Traces of ended orders count too. ${tellPerson(id)}`;
    case "verify_invalid":
      return `Nothing was recorded. Update the CLI (${installCommand()}), then send the kept numbers. ${tellPerson(id, "If it repeats")}`;
    case "kit_not_ready":
      // A delivered kit not in place yet answers this too, while data.kit_state already reads ready: waiting will not end that.
      return `Nothing was downloaded. Run rightnow run ${run} --json until data.kit_state reads ready. ${tellPerson(id, "If it already reads ready")}`;
    case "no_kit":
      return `Nothing was downloaded, and there is no kit to pull. Show the person data.state from rightnow run ${run} --json (no_gain or failed).`;
    case "kit_not_delivered":
      return `Pull it first: rightnow kit pull ${run} --dir <folder> --json.`;
    case "request_open_exists":
      return orderId
        ? `Nothing was asked. Follow that order: rightnow run ${orderId} --wait --json.`
        : "Nothing was asked. Find that order with rightnow runs --json and follow it with rightnow run <id> --wait --json.";
    case "request_not_open":
      return `Nothing changed. Show the person the order's state: rightnow run ${run} --json.`;
    case "run_not_running":
      return `Nothing was sent. Show the person the run's state: rightnow run ${run} --json.`;
    case "run_already_stopped":
      return id ? `Nothing was sent. The run's page shows when it has stopped: ${runPage(id)}` : "Nothing was sent. The run's page shows when it has stopped.";
    case "run_not_stoppable":
      return `Nothing was sent. ${tellPerson(id)}`;
    case "requests_open_limit":
      return `Nothing was asked. ${tellPerson(null)} They pay for or withdraw an open order in the console first.`;
    case "not_offered":
      return `Nothing was asked. ${tellPerson(null)}`;
    case "engine_cannot_run": {
      const model = modelNotRun(why);
      return model ? `Nothing was asked or charged. ${model} Tell the person.` : `Nothing was asked or charged. ${tellPerson(null)} error.data.why says why.`;
    }
    case "preference_not_offered":
      return "Nothing was asked or charged. Run rightnow catalog --json, pick one of its data.preferences with the person, then ask again with --preference.";
    case "idempotency_key_reused":
      return "Nothing was asked. The order may already be there: check rightnow runs --json before you ask again.";
  }
}

/**
 * A UTC time the API names (`2026-12-07T09:00:00Z`, seconds optional), or null. The form alone is not enough: a date
 * that does not exist (February 30, 24:00) is read by Date.parse as another day, so the time must read back as itself.
 */
export function utcTime(v: unknown): string | null {
  if (typeof v !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?Z$/.test(v)) return null;
  const t = Date.parse(v);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().startsWith(v.slice(0, -1)) ? v : null;
}

/**
 * The closed members of an error's data, under snake_case names: a UTC time in one fixed form under a name ending in
 * _utc (opens_utc), else a number or a flag (retry_after_s). A word, a sentence or anything nested is dropped, so no text
 * the server wrote reaches an agent. At most 16 members.
 */
export function closedData(d: unknown): Record<string, unknown> | undefined {
  if (!d || typeof d !== "object" || Array.isArray(d)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d).slice(0, 16)) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(k)) continue;
    // A member named *_utc holds a time and nothing else; every other member a number or a flag.
    if (k.endsWith("_utc") ? utcTime(v) !== null : typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The hint of a kit the pull did not open (402): kit_not_bought, bought on the run's page, or payment_not_cleared, while
 * its payment clears (`clearing`, with `opensUtc` when the API said when) or shut until the owner sorts it out. `again`
 * is the line that runs once it opens: the same kit pull, unless the caller names its own (deploy names the same deploy
 * line, so the person is never sent to a kit pull deploy did for them).
 */
export function kitPayHint(code: "kit_not_bought" | "payment_not_cleared", id: string | null, o: { opensUtc?: string | null; clearing?: boolean; again?: string } = {}): string {
  const page = id ? runPage(id) : "the run's page in the console";
  const when = o.opensUtc ? "then" : "once it has cleared";
  if (code === "kit_not_bought") return `Nothing was downloaded. Buy the kit on ${page}, then run ${o.again === undefined ? "the same kit pull again" : `the same deploy again: ${o.again}`}.`;
  if (o.clearing === false) return `Nothing was downloaded. Waiting alone will not open it. The payment's state is on ${page}.`;
  // The line to run again comes last, so a person copies it whole.
  return o.again === undefined
    ? `Nothing was downloaded. Run the same kit pull again ${when}. The payment's state is on ${page}.`
    : `Nothing was downloaded. The payment's state is on ${page}. Run the same deploy again ${when}: ${o.again}.`;
}

/**
 * Errors the API answers with, as the CLI's own closed codes (core/codes.ts) and its own fixed sentences. No sentence
 * or word the server wrote is ever printed or handed to an agent over MCP (the security rule: no free text that
 * could steer an agent), so a code outside the CLI's list reads as `refused`. A code on the CLI's list is read by its
 * code under any 4xx status (only 401, a sign-in, and 402, a payment, are read by status first); the status decides only
 * when the code is not one of them. The error's closed data members are kept (closedData). `path` is the route called: a
 * run's id in it is the CLI's own (checked before the call), so a hint may name it.
 */
export function toError(status: number, body: unknown, path = "", method = "GET"): CliError {
  const e = (body as { error?: unknown })?.error;
  const raw = typeof e === "string" ? e : typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "";
  const id = runOf(path);
  const kept = closedData((e as { data?: unknown } | undefined)?.data);
  const withData = kept ? { data: kept } : {};
  if (status === 401) return new CliError(raw === "token_expired" ? "token_expired" : "signed_out", "You are not signed in, or the sign-in ended.", "auth", SIGN_IN_HINT, { human: signIn() });
  // A run paid with its own hold (2.6.2): its kit is bought on the run's page, a second payment, before the pull opens. The
  // link is the CLI's own address for the run, never the server's pay_url.
  if (status === 402 && raw === "kit_not_bought") {
    return new CliError("kit_not_bought", "The kit is not bought yet. It is bought on the run's page.", "payment", kitPayHint("kit_not_bought", id),
      id ? { human: pay(id), next: [runUntilDone(id)] } : {});
  }
  if (status === 402) {
    // When the kit opens, if the API says it: a UTC time in one fixed form, never a sentence (anything else is dropped).
    const opensUtc = utcTime((e as { data?: { opens_utc?: unknown } } | undefined)?.data?.opens_utc);
    // Why the kit is shut (data.kit_lock, 2.2.0): a closed word or nothing. Any other word is dropped.
    const lockRaw = (e as { data?: { kit_lock?: unknown } } | undefined)?.data?.kit_lock;
    const lock = typeof lockRaw === "string" && (KIT_LOCKS as readonly string[]).includes(lockRaw) ? (lockRaw as (typeof KIT_LOCKS)[number]) : null;
    // clearing is today's state, and today's sentences say it. Any other known lock: the kit is paid and shut until the
    // payment is sorted out on the run's page, and waiting alone will not open it.
    const clearing = lock === null || lock === "clearing";
    const message = !clearing
      ? "The kit is paid and shut until the owner sorts out its payment on the run's page."
      : opensUtc
        ? `The kit opens on ${opensUtc.slice(0, 10)} ${opensUtc.slice(11, 16)} UTC.`
        : "The kit opens once its payment has fully cleared.";
    const lockData = lock === null ? {} : { kit_lock: lock };
    // The pay block only when the step is the person's: the kit shut for the owner's reason, or an answer that names
    // neither a lock nor a date (an older server). A payment that is clearing has nothing for the person to do: the one
    // wait line alone.
    const ownersStep = (lock !== null && lock !== "clearing") || (lock === null && opensUtc === null);
    return new CliError("payment_not_cleared", message, "payment", kitPayHint("payment_not_cleared", id, { opensUtc, clearing }),
      { ...(kept || opensUtc || lock ? { data: { ...kept, ...(opensUtc ? { opens_utc: opensUtc } : {}), ...lockData } } : {}), ...(id ? { ...(ownersStep ? { human: pay(id) } : {}), next: [runUntilDone(id)] } : {}) });
  }
  // A version RightNow no longer answers reads so on every route, the order routes and withdraw included: the fix is an
  // update, never the console.
  if (raw === "cli_outdated") return new CliError("cli_outdated", "RightNow no longer answers this version of the CLI.", "refused", `Update the CLI: ${installCommand()}, then run this command again.`);
  // Asking for an order needs a sign-in the owner approved for it: never `login --new`, which asks for the plain scope again.
  if (status >= 400 && status < 500 && raw === "insufficient_scope") {
    return new CliError("insufficient_scope", path === "/catalog" ? "Reading the catalog needs a sign-in that may order." : "This sign-in may not ask RightNow for an optimization.", "auth",
      "Ask the person first. Then run `rightnow login --request --json` and show them its human block: the workspace owner approves a sign-in that may ask. Then run the same command again.",
      { next: [nextStep(["login"], null, { request: true })] });
  }
  if (status >= 400 && status < 500 && Object.hasOwn(REFUSALS, raw)) {
    const code = raw as keyof typeof REFUSALS;
    // engine_cannot_run's why is one of three closed words; any other is dropped.
    const why = code === "engine_cannot_run" ? (e as { data?: { why?: unknown } } | undefined)?.data?.why : undefined;
    // request_open_exists carries the open order's id when the API knows it: a checked id only, else nothing.
    const orderIdRaw = code === "request_open_exists" ? (e as { data?: { order_id?: unknown } } | undefined)?.data?.order_id : undefined;
    const orderId = typeof orderIdRaw === "string" && ID.test(orderIdRaw) ? orderIdRaw : null;
    const data = typeof why === "string" && (ASK_REFUSALS as readonly string[]).includes(why)
      ? { data: { ...kept, why } }
      : orderId !== null
        ? { data: { ...kept, order_id: orderId } }
        : withData;
    const refused = new CliError(code, REFUSALS[code], "refused", refusalHint(code, id, orderId, why), data);
    const model = code === "engine_cannot_run" ? modelNotRun(why) : null;
    return model ? Object.assign(refused, { person: model }) : refused;
  }
  // The order routes: a 400 is an order RightNow does not take, and a 410 this account's order gate (not Optimizations as a whole).
  const ordering = (path === "/optimizations" && method === "POST") || path === "/catalog" || (path === "/check" && method === "POST");
  // The one job's members while RightNow's switch is off (2.6.2: its own code; before, a plain 400). The order's own
  // command replaces the hint with the same ask as today's order (one-job.ts oneJobClosed).
  if (ordering && status === 400 && raw === "one_job_not_open") {
    return new CliError("one_job_closed", "RightNow does not take a target or several GPU types in one order yet.", "refused",
      "Nothing was asked. Ask for one GPU type with no target.");
  }
  if (ordering && status === 400) {
    return new CliError("order_invalid", "RightNow refused the order: the model, the GPU type, the count, the preference or the engine is not one it takes.", "refused",
      "Nothing was asked. Check the model (org/name on Hugging Face), the GPU type and the count with the person, then ask again.");
  }
  if (ordering && status === 410) return requestClosed();
  if (method === "POST" && /^\/optimizations\/[^/]+\/withdraw$/.test(path) && status === 410) return requestClosed();
  // The order door off for every account answers 404 on its routes: the same for this terminal as a closed gate.
  if (ordering && status === 404) return requestClosed();
  // Stop behind its server switch (2.6.6): a 503 that says so comes back at once (the call passes retry:false), and
  // reads as its own refusal, never as RightNow being busy.
  if (status === 503 && raw === "not_available_yet") {
    return new CliError("stop_not_open", "Stopping a run from the CLI is not open yet.", "refused",
      `Nothing was sent. Stop it on the run's page: ${id ? runPage(id) : OPTIMIZATIONS_PAGE}`);
  }
  if (status === 403) return new CliError("forbidden", "This sign-in cannot do that.", "auth", "Run `rightnow whoami --json`. If the workspace is wrong or the scope is not optimizations, run `rightnow login --new --json`.");
  if (status === 404) return new CliError("not_found", "Not found, or not in your workspace.", "not_found", id ? "Check the run id: `rightnow runs --json` lists yours (data.items[].id)." : tellPerson(null, "If it repeats"));
  if (status === 409 || status === 422) return new CliError("refused", "RightNow refused it.", "refused", tellPerson(id), withData);
  if (status === 410) {
    return new CliError("not_open", "RightNow has not opened Optimizations yet, so its API answers no command.", "refused", "Stop and tell the person: Optimizations are not open yet. Retrying or reinstalling will not help.");
  }
  // Keyed on the status: the edge's own 413 may carry no JSON at all.
  if (status === 413) return new CliError("trace_too_big", "The trace is larger than RightNow takes in one upload (4.5 MB packed).", "refused", "Sending it again will not help: make it smaller.");
  if (status === 429) return new CliError("rate_limited", "Too many requests. RightNow asked this machine to wait.", "network", "Nothing was done. Wait a minute, then run the same command again.", withData);
  // Any other 4xx that names a code is a refusal this CLI does not name, and the same call gets the same answer again. A
  // 408 (the server's own time ran out) and a 4xx with no code the CLI can read stay a server answer.
  if (status >= 400 && status < 500 && status !== 408 && raw !== "") return new CliError("refused", "RightNow refused it.", "refused", tellPerson(id), withData);
  return new CliError("server", `RightNow answered ${status}.`, "network", `Try again in a minute. ${tellPerson(null, "If it repeats")}`);
}

/**
 * The `server` error toError builds from a 4xx with no code the CLI can read, a 408 aside (the server's own time ran
 * out, which passes). Its exit stays network (7), as any answer the CLI cannot read, but RightNow did answer, and the
 * same call gets the same answer again: a wait or a follow never waits it out. It ends on it, or reads the run another
 * way.
 */
export function unreadable4xx(e: unknown): boolean {
  if (!(e instanceof CliError) || e.code !== "server") return false;
  const m = /^RightNow answered (4\d\d)\.$/.exec(e.message);
  return m !== null && m[1] !== "408";
}

/** The most a command waits on Retry-After by itself, over all its tries. Past it, the wait is the agent's to make. */
const MAX_WAIT_S = 15;

/** A sleep between two tries that ends early when `signal` stops the call, and leaves no timer behind. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return Bun.sleep(ms);
  return new Promise((done) => {
    if (signal.aborted) return done();
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", end);
      done();
    };
    const timer = setTimeout(end, ms);
    signal.addEventListener("abort", end, { once: true });
  });
}

/** Why a call got no answer, as error.data.cause on network: a closed word, read from the runtime's own error. */
const NET_CAUSES = ["timeout", "tls", "redirect", "refused", "dns", "reset"] as const;
export type NetCause = (typeof NET_CAUSES)[number];

/**
 * The cause of a failed fetch or body read: the call's own time ran out (`timeout` is that call's timer), then the
 * runtime's error code. Anything it does not know reads as reset, which keeps the plain "Could not reach RightNow"
 * words.
 */
export function causeOf(e: unknown, timeout?: AbortSignal): NetCause {
  if (timeout?.aborted || (e as { name?: unknown } | null | undefined)?.name === "TimeoutError") return "timeout";
  const raw = (e as { code?: unknown } | null | undefined)?.code;
  const code = typeof raw === "string" ? raw : "";
  if (code === "ConnectionRefused" || code === "ECONNREFUSED") return "refused";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "dns";
  if (code === "UnexpectedRedirect") return "redirect";
  if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) return "tls";
  return "reset";
}

/**
 * RightNow not reached, with why when the call knows it (error.data.cause). A call its caller stopped carries no cause:
 * nothing failed on the way.
 */
function unreachable(cause?: NetCause, timeoutMs = 30_000): CliError {
  const data = cause ? { data: { cause } } : {};
  switch (cause) {
    case "timeout":
      return new CliError("network", `RightNow did not answer within ${Math.max(1, Math.round(timeoutMs / 1000))} s.`, "network", "Run the same command again in a minute.", data);
    case "tls":
      // The CA to trust is the person's to give: a certificate this machine was shown may be the one in the middle, and
      // the next call would send the sign-in to it. So the agent hands the step on and never sets it itself.
      return Object.assign(
        new CliError("network", "Could not check RightNow's HTTPS certificate.", "network",
          "Stop and tell the person: if this network inspects HTTPS, they set NODE_EXTRA_CA_CERTS to the CA file their IT team gives, then run the command again. Never set it yourself.", data),
        { person: "If this network inspects HTTPS, set NODE_EXTRA_CA_CERTS to the CA file your IT team gives, then run the command again." },
      );
    case "redirect":
      return new CliError("network", "The network sent the request somewhere else, such as a proxy's sign-in page.", "network", "Sign in to this network's proxy, or use another network, then run the command again.", data);
    default:
      return new CliError("network", "Could not reach RightNow.", "network", "Check this machine can open https://www.rightnowai.co, then run the command again.", data);
  }
}

/** A 503 that named no wait, once its tries are spent: RightNow is busy, and no number of seconds is made up for it. */
const busy = () => new CliError("server", "RightNow is busy.", "network", "Nothing was done. Wait a minute, then run the same command again.");

/**
 * A 429 or 503 the call does not wait out by itself: nothing was done, and the wait RightNow asked for (`s`, already
 * parsed and bounded) goes to the agent as error.data.retry_after_s, beside the closed data the answer carried.
 */
function askedToWait(status: 429 | 503, s: number, data?: Record<string, unknown>): CliError {
  const words = status === 429 ? "Too many requests. RightNow asked this machine to wait." : "RightNow is busy and asked this machine to wait.";
  return new CliError(status === 429 ? "rate_limited" : "server", words, "network", `Nothing was done. Wait ${s} s, then run the same command again.`, { data: { ...data, retry_after_s: s } });
}

export async function call<T>(base: string, c: Call, attempt = 0, slept = 0): Promise<Answer<T>> {
  if (c.signal?.aborted) throw unreachable();
  const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: "application/json" };
  if (c.token) headers.Authorization = `Bearer ${c.token}`;
  // Only our own key shape goes out: anything else is dropped, so no value a caller built up reaches the header.
  if (c.idempotencyKey !== undefined && /^[A-Za-z0-9_-]{1,64}$/.test(c.idempotencyKey)) headers["Idempotency-Key"] = c.idempotencyKey;
  let body: Uint8Array | string | undefined;
  if (c.raw) {
    headers["Content-Type"] = c.raw.type;
    if (c.raw.encoding) headers["Content-Encoding"] = c.raw.encoding;
    body = c.raw.bytes;
  } else if (c.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(c.body);
  }
  const timeout = AbortSignal.timeout(c.timeoutMs ?? 30_000);
  // An answer that did not reach this machine whole: a GET is read again, 1 s then 2 s later; one that got no answer in
  // time only once; one stopped by a certificate check or a redirect never, as the same call meets the same wall.
  // Anything else is not sent again, so a POST the server may have taken is never sent twice. A call its caller stopped
  // tries no more and names no cause.
  const notReached = async (cause: NetCause): Promise<Answer<T>> => {
    if (c.signal?.aborted) throw unreachable();
    const again = cause === "tls" || cause === "redirect" ? 0 : cause === "timeout" ? 1 : 2;
    if (c.method === "GET" && attempt < again) {
      await pause(1000 * 2 ** attempt, c.signal);
      return call(base, c, attempt + 1, slept + 2 ** attempt);
    }
    throw unreachable(cause, c.timeoutMs);
  };
  let res: Response;
  try {
    res = await fetch(base + c.path, { method: c.method, headers, body, redirect: "error", signal: c.signal ? AbortSignal.any([timeout, c.signal]) : timeout });
  } catch (e) {
    return notReached(causeOf(e, timeout));
  }
  const after = Number(res.headers.get("Retry-After"));
  // The wait asked for: a whole number of seconds the CLI parsed and bounded itself, never the server's text.
  const asked = Number.isFinite(after) && after > 0 ? Math.min(3600, Math.ceil(after)) : null;
  const s = asked ?? 2 ** attempt;
  // retry:false skips the whole block: even a 429/503 comes back at once (the caller falls back or fails on it).
  if (c.retry !== false && (c.method === "POST" ? RETRYABLE_POST : RETRYABLE).has(res.status)) {
    if (attempt < 3 && slept + s <= MAX_WAIT_S && !c.signal?.aborted) {
      await res.body?.cancel().catch(() => {});
      await pause(s * 1000, c.signal);
      return call(base, c, attempt + 1, slept + s);
    }
    if (res.status === 429 || res.status === 503) {
      await res.body?.cancel().catch(() => {});
      // A 503 that named no wait hands on none: the backoff's own seconds were never RightNow's to ask.
      if (res.status === 503 && asked === null) throw busy();
      throw askedToWait(res.status, s);
    }
  }
  // The body comes after the headers, under the same timeout and stop: a connection that drops, or a time that runs
  // out, while it arrives is an answer that did not reach this machine, never a fault inside the CLI.
  let text: string;
  try {
    text = await res.text();
  } catch (e) {
    return notReached(causeOf(e, timeout));
  }
  let parsed: unknown = null;
  if (text !== "") {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (res.ok) throw new CliError("server", "RightNow's answer was not JSON.", "network", tellPerson(null, "If it repeats"));
    }
  }
  if (!res.ok && !c.pass?.includes(res.status)) {
    const e = toError(res.status, parsed, c.path, c.method);
    // Only a call that is never retried (retry:false, the stop) gets here on a 429 or 503: it still hands on the wait
    // Retry-After asked for, as a retried call does once it stops. A 503 read as its own refusal (stop_not_open) stays.
    if (asked !== null && ((res.status === 429 && e.code === "rate_limited") || (res.status === 503 && e.code === "server"))) throw askedToWait(res.status, asked, e.data);
    throw e;
  }
  return { status: res.status, body: parsed as T, headers: res.headers };
}
