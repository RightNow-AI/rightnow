import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { arch, networkInterfaces, platform } from "node:os";
import { sentGone } from "../brief/sent.ts";
import { checkedError, readChecks } from "../checked.ts";
import { ERRORS, notBuilt, ORDER_SETTINGS_HINT, SIGN_IN_HINT, START_CLOSED, type ErrorCode } from "../core/codes.ts";
import { blockedHere, CliError, OPTIMIZATIONS_PAGE, runPage, UnreadReply, writeLast } from "../core/errors.ts";
import { pay, runUntilDone, signIn, suppliedOrderPage } from "../core/human.ts";
import { nextLine, nextStep } from "../core/output.ts";
import { explained, isPause, isUpdating, noData, noSays, readNo, refusalFace, updateLine } from "../one-face.ts";
import { NPM_PACKAGE, NPM_PLAIN_PACKAGE, PYPI_PACKAGE, pypiChannel } from "../core/packages.ts";
import { TARGETS } from "../core/platform-targets.ts";
import { monoOf, realClock, RETRY_MOST_S, spread, whenHere, type WaitClock } from "../core/clock.ts";
import { networkProblem, throughProxy } from "../core/network-env.ts";
import { personsScreen } from "../core/screen.ts";
import { answeredPause, timed } from "../core/slow.ts";
import type { Early } from "./early.ts";
import { usd } from "../core/money.ts";
import { VERSION } from "../core/version.ts";
import { ID } from "../kit/manifest.ts";
import { separateKitSale } from "../kit/delivery.ts";
import { MAKE_COPY, takesCopy } from "../converted-copy.ts";
import { PAY_PLACE, payFirst, payHow, payStep, readPayWays, type PayWays } from "../pay-ways.ts";
import { GATED, licenceSay, readLicence, readSignature, SIGNATURE_WORDS } from "../signature.ts";
import { hearWay, saysWay } from "../their-way.ts";
import { asNamed, COMPARE_MODEL, exactFact, exactStep, MISSING_MODEL, modelStep, orPrivate, whyExact } from "../why-exact.ts";
import { isFileCause } from "../packed-copy.ts";
import { upgradeLine, type UpgradeLine } from "../leave-tool.ts";
import { newerThan } from "../newer.ts";
import { forOwner, nameNeeded, singleName } from "../model-check.ts";
import { countedStep, countedWords, gpuCountNotRun, NOT_YET, NOT_YET_REPOSITORY, notYetWords, oneJobClosed, outputAdvice, readCounted } from "../one-job.ts";

/**
 * The one host the CLI talks to (contracts/cli-api.md). HTTPS always; plain HTTP only to this machine's loopback, for
 * a self-test. The user agent names the CLI, its version and the OS family; never the host name or the user.
 */

/** The console's own host, behind its sign-in rules and edge protections. */
export const DEFAULT_API = "https://www.rightnowai.co/api/cli/v1";
const API_HOST = new URL(DEFAULT_API).hostname;

export function apiBase(env: Record<string, string | undefined> = process.env): string {
  return checkedApiBase(env.RIGHTNOW_API_URL ?? DEFAULT_API);
}

/** The CLI session belongs to the website. Release and signed kit downloads have independent destinations. */
export function checkedApiBase(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new CliError("config", "RIGHTNOW_API_URL is not an address.", "usage");
  }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopback(u.hostname))) {
    throw new CliError("config", "RIGHTNOW_API_URL must be https (plain http only to this machine).", "usage");
  }
  // URL normalizes an explicit HTTPS port 443 to the empty string.
  if (!isLoopback(u.hostname) && (!isRightNowHost(u.hostname) || u.port)) {
    throw new CliError("config", "Use https://www.rightnowai.co for the API or this machine for a self-test.", "usage");
  }
  // Check the supplied authority too. URL alone discards empty user info,
  // normalizes other spellings of loopback and strips some control bytes.
  const authority = /^https?:\/\/([^/]+)/i.exec(raw)?.[1]?.toLowerCase();
  const defaultPort = u.protocol === "https:" ? "443" : "80";
  if (u.username || u.password || /[?#\\\u0000-\u0020\u007f]/.test(raw) ||
      (authority !== u.host && authority !== u.hostname + ":" + defaultPort)) {
    throw new CliError("config", "RIGHTNOW_API_URL must be a plain address.", "usage");
  }
  return u.origin + u.pathname.replace(/\/+$/, "");
}

export const USER_AGENT = `rightnow-cli/${VERSION} (${platform()}; ${arch()})`;
export const DEFAULT_TIMEOUT_MS = 30_000;

export interface Call {
  method: "GET" | "POST" | "DELETE";
  path: string;
  token?: string;
  /** A read that can retire a local run needs the server to name it. */
  requireRunId?: true;
  body?: unknown;
  timeoutMs?: number;
  /**
   * A large answer (the kit's signed list): timeoutMs covers its headers, and its body may take as long as it keeps
   * coming, so a slow link that still brings it is never cut. It is cut when nothing of it comes for idleMs, or when it
   * grows past maxBytes.
   */
  large?: { idleMs: number; maxBytes: number };
  /** With `large`: the answer's own bytes as its body, not read as JSON. What names it is the sha256 of exactly these (own/wire.ts). A refusal is read as ever. */
  raw?: true;
  /** Statuses returned to the caller instead of thrown (the device-token poll reads its 400s). */
  pass?: readonly number[];
  /**
   * An Idempotency-Key header: the order ask's (2.2.0), "o" plus 40 hex (remote.ts idempotencyKey), and a verify's and a
   * withdraw's (2.6.16, repeatKey). A repeat key with another body answers idempotency_key_reused. Set through this
   * member only, never a free headers map.
   */
  idempotencyKey?: string;
  /** What opens a file of a run on the person's own GPUs (own/wire.ts): in a header of its own, never in an address. */
  ownGrant?: string;
  /**
   * Stops the call from outside: its request is cancelled and it tries no more. Only reads take one (a run read a wait
   * gave up on): a POST cut off halfway could lose what the server already did, such as a rotated token.
   */
  signal?: AbortSignal;
  /**
   * Runs on the line just before each send, the first and every resend after a pause (a 429 or 503 Retry-After, a
   * GET's 502 or 504): it throws to stop the call before anything more goes out. The MCP cancel check (authed's go) uses
   * it, so a call the host cancelled during a pause never sends its request again.
   */
  beforeSend?: () => void;
  /** Simulate a disconnected link for this attempt, including a read's usual retries. */
  offline?: () => boolean;
  /** Once per HTTP response, including tries hidden by an automatic retry. No headers or body. */
  received?: (status: number, retryAfterS: number | null) => void;
  /** Bound automatic retries without ever cancelling a write that already went out. A look (a request without a key of its
   * own) is given no more than this time either. The remaining time is in milliseconds on the caller's monotonic clock. */
  retryWindow?: { left?: () => number; signal?: AbortSignal; response?: (status: 429 | 503) => void };
  /**
   * Never retry this call, whatever the answer, and whether or not one came: the sign-in push (/par) and the code exchange
   * (/token) use it, so a 503 before the wait window falls back at once and a one-time code is never sent twice. A read
   * that is only a help (the pull's, /me) asks once with it.
   */
  retry?: false;
  /**
   * A step of the sign-in itself that carries a token: a just-issued pair's /me (login --workspace), or a proof of which
   * pair is current. It keeps its own time and tries inside an MCP call's deadline (byDeadline): cut short, it would end
   * a pair the owner just allowed, or leave a sign-in unproved. A code's wait still answers in its own time, and the step
   * goes on after it (remote.ts runDevice).
   */
  signInStep?: true;
  /** This very read may have left already, beside the question before it (early.ts). Its answer is then this call's. */
  early?: Early;
  /** Takes back a read that left early, beside `signal`, which stays its caller's own. */
  takenBack?: AbortSignal;
  /** Told where a try brought no answer and the read goes out once more. */
  goesAgain?: () => void;
}

export interface Answer<T> {
  status: number;
  body: T;
  headers: Headers;
}

const RETRYABLE = new Set([429, 502, 503, 504]);
/**
 * A 429 precedes admission. A 503 can also come from a forwarder after it sent a request on.
 * Only the original keyed request can safely recover the first response in this call.
 */
const RETRYABLE_POST = new Set([429, 503]);

/**
 * The Idempotency-Key of a verify ("v", over the exact body bytes it sends) or a withdraw ("w", over the run id, a colon
 * and the workspace id): the letter, then the sha256 of `text` in base64url with no padding, 44 characters in all. No
 * clock goes into it, so the same send after a lost answer carries the same key, and RightNow answers it with its first
 * answer instead of doing it twice.
 */
export function repeatKey(kind: "v" | "w", text: string): string {
  return kind + createHash("sha256").update(text, "utf8").digest("base64url");
}

/**
 * Whether a body is RightNow's own error (contracts/cli-api.md, Errors): a JSON object whose error member is a word or
 * an object. A proxy's or a firewall's own page is not, whatever its status says.
 */
function rightNowsError(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const e = (body as { error?: unknown }).error;
  return (typeof e === "string" && e !== "") || (typeof e === "object" && e !== null && !Array.isArray(e));
}

/**
 * The 4xx statuses read by the status alone, with RightNow's body or without it: RightNow's own edge answers some of them
 * with no JSON (a 413 or a 429), and none is how a proxy refuses a request. Any other 4xx counts as RightNow's only with
 * its own body.
 */
const BY_STATUS = new Set([402, 404, 408, 410, 413, 429]);

/**
 * Whether an answer that is not a success came from something on the way (a company's proxy or firewall), never from
 * RightNow: a 407, any answer that asks for the proxy's own sign-in (Proxy-Authenticate), or a 4xx without RightNow's
 * own body that the status alone does not read. Bun hands a proxy's refusal of the tunnel back as the answer itself.
 */
function onTheWay(res: Response, body: unknown): boolean {
  if (res.status === 407 || res.headers.has("proxy-authenticate")) return true;
  return res.status >= 400 && res.status < 500 && !BY_STATUS.has(res.status) && !rightNowsError(body);
}

/**
 * The person's own step for a proxy's or a firewall's refusal, kept by the error proxyRefused made: whether the proxy asks
 * for its own sign-in, and the step in the person's words with no "run the command again", for a caller whose next line
 * is another command (a verify's numbers are sent again, never measured again).
 */
export interface ProxyStep {
  signIn: boolean;
  step: string;
}
const PROXY_STEPS = new WeakMap<object, ProxyStep>();

/** The proxy's step kept by a refusal proxyRefused made, or null for any other error. */
export const proxyStep = (e: unknown): ProxyStep | null => (typeof e === "object" && e !== null ? PROXY_STEPS.get(e) ?? null : null);

/**
 * A request a proxy or a firewall refused before it reached RightNow: never a sign-in RightNow refused, and never a step
 * of RightNow's. The step is the person's (their IT team's), so the agent hands it on and changes no proxy setting
 * itself. `asksSignIn`: the proxy asks for its own user and password (407), which Bun sends from HTTPS_PROXY.
 */
function proxyRefused(asksSignIn: boolean): CliError {
  const data = { data: { cause: "proxy" } };
  const kitHost = "Kit downloads use kits.rightnowai.co and storage.googleapis.com over HTTPS on port 443.";
  const step = (asksSignIn
    ? "This network's proxy wants its user and password. Put them in HTTPS_PROXY (http://user:password@proxy:port), or ask your IT team to let https://www.rightnowai.co through it."
    : "This network's proxy or firewall refused the request. Ask your IT team to let https://www.rightnowai.co through it, or use another network.") + " " + kitHost;
  const e = asksSignIn
    ? new CliError("network", "This network's proxy asks for its own sign-in, so the request never reached RightNow.", "network",
      "Stop and tell the person: this network's proxy wants its user and password. They put them in HTTPS_PROXY (http://user:password@proxy:port), or their IT team lets https://www.rightnowai.co through the proxy. " + kitHost + " Then run the command again. Never set it yourself.", data)
    : new CliError("network", "A proxy or firewall on the way refused the request, so it never reached RightNow.", "network",
      "Stop and tell the person: this network's proxy or firewall refused the request. Their IT team lets https://www.rightnowai.co through it, or they use another network. " + kitHost + " Then run the command again. Never change the proxy settings yourself.", data);
  PROXY_STEPS.set(e, { signIn: asksSignIn, step });
  return Object.assign(e, { person: `${step} Then run the command again.` });
}

/**
 * The refusal of a proxy or a firewall on the way, read from an answer that is not a success (onTheWay), or null when
 * the answer may be RightNow's. `body` is the answer read as JSON, or null.
 */
export function refusedOnTheWay(res: Response, body: unknown): CliError | null {
  return onTheWay(res, body) ? proxyRefused(res.status === 407 || res.headers.has("proxy-authenticate")) : null;
}

/**
 * How far a failed call got, as call() marks the error it throws, with the route it called: `answered` (RightNow read it
 * and did not do it: a refusal, or a wait or a busy answer of its own) or `maybe` (a call that changes something may
 * have been done: its answer was cut off or never came, an answer came from something on the way, or RightNow failed
 * while it worked). An error with no mark never reached RightNow: no connection, a certificate check, a redirect, a
 * proxy's refusal, or the caller stopped it. Only the callers that say whether anything was done read it, for their own
 * route (mayHaveReached, answeredNo), so a refresh of the sign-in that failed before the call is never read as the call.
 */
type Reach = "answered" | "maybe";
const REACH = new WeakMap<object, { reach: Reach; path: string }>();
const reachOf = (e: unknown, path: string): Reach | null => {
  const r = typeof e === "object" && e !== null ? REACH.get(e) : undefined;
  return r !== undefined && r.path === path ? r.reach : null;
};

/** Whether a failed call to `path` that changes something may still have been done by RightNow: the same call again could do it twice. */
export const mayHaveReached = (e: unknown, path: string): boolean => reachOf(e, path) === "maybe";

/** Whether RightNow itself answered a failed call to `path` and did not do it (a refusal, a wait it asked for, or busy). */
export const answeredNo = (e: unknown, path: string): boolean => reachOf(e, path) === "answered";

/**
 * A call that changes a run: a POST to a run's route or the order ask. The free check and the sign-in's own routes
 * change no run.
 */
const changesRun = (c: Pick<Call, "method" | "path">): boolean => c.method === "POST" && /^\/optimizations(\/|$)/.test(c.path);

/** A withdrawal or report may have reached the service before a forwarder returned a 503. */
const runWrite = (method: string, path: string) =>
  method === "POST" ? /^\/optimizations\/[^/?#]+\/(verify|withdraw)$/.exec(path)?.[1] : undefined;

function uncertainChange(path: string, seconds: number | null, cause?: NetCause): CliError {
  const id = runOf(path);
  const wait = seconds === null ? "" : `Wait ${seconds} s. `;
  const read = id ? `Read the run with rightnow run ${id} --json.` : "Confirm the run ID and check its page.";
  const message = path.endsWith("/verify")
    ? "RightNow may have received the verification report. Its reply did not confirm the result."
    : "RightNow could not confirm whether the request took effect.";
  const data = { ...(seconds !== null && { retry_after_s: seconds }), ...(cause && { cause }) };
  return new CliError("answer_lost", message, "network",
    wait + read + " Do not submit it again.", {
      ...(id && { next: [nextStep(["run"], { name: "id", value: id })] }),
      ...(Object.keys(data).length && { data }),
    });
}

/**
 * The step after a call that may have reached RightNow with no answer back whole: the order ask carries its key, so the
 * same ask again gets the first answer back; any other change of a run is read first; anything else runs again.
 */
function afterMaybe(c: Call): string {
  if (c.idempotencyKey !== undefined) return "Run the same command again: it carries the same key, so RightNow gives back its first answer and does nothing twice.";
  if (!changesRun(c)) return "Run the same command again in a minute.";
  const id = runOf(c.path);
  return id ? `It may already be done. Read the run before you run it again: rightnow run ${id} --json.` : "It may already be done. Read your runs before you run it again: rightnow runs --json.";
}

export function isLoopback(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

export function isRightNowHost(host: string): boolean {
  return host === API_HOST;
}

/** The run a route is about, when it is one: the id after /optimizations/ (an ID, never anything else). */
function runOf(path: string): string | null {
  const id = /^\/optimizations\/([^/?#]+)/.exec(path)?.[1];
  return id && ID.test(id) ? id : null;
}

/** Match the run before using a response for status, logs, Start or an update. Older replies may omit id. */
function checkRunIdentity(c: Call, body: unknown): void {
  if (c.method !== "GET" || !/^\/optimizations\/[^/?#]+(?:\/(?:detail|events))?(?:\?|$)/.test(c.path)) return;
  const requested = runOf(c.path);
  const named = body !== null && typeof body === "object" && Object.hasOwn(body, "id");
  if (requested !== null && (named ? (body as { id: unknown }).id !== requested : c.requireRunId)) {
    throw new CliError("run_identity_mismatch", "The response did not match this run.", "failed", `Check run ${requested} in the console before continuing.`);
  }
}

/** The kit's own route, GET /optimizations/{id}/kit: kit pull, deploy and update all reach a kit through it. */
const kitRoute = (c: Pick<Call, "method" | "path">): boolean => c.method === "GET" && /^\/optimizations\/[^/?#]+\/kit$/.test(c.path);

/** A stop, POST /optimizations/{id}/stop: the one route whose 503 not_available_yet the CLI reads as its own. */
const stopRoute = (path: string, method: string): boolean => method === "POST" && /^\/optimizations\/[^/?#]+\/stop$/.test(path);

/**
 * Both npm names install the same command. Keep the outer rightnow-cli name when it owns the native package.
 * A node_modules ancestor alone says nothing about a Python or standalone copy inside another project.
 */
export function npmPackage(execPath: string): string | null {
  const parts = execPath.split(/[\\/]/);
  const root = parts.lastIndexOf("node_modules");
  if (root < 0 || !/^rightnow(?:\.exe)?$/i.test(parts.at(-1)!)) return null;
  const pkg = parts.slice(root + 1, parts.at(-2) === "bin" ? -2 : -1).join("/");
  if (pkg === NPM_PLAIN_PACKAGE) return NPM_PLAIN_PACKAGE;
  const native = pkg.startsWith(NPM_PACKAGE + "-") && Object.hasOwn(TARGETS, pkg.slice(NPM_PACKAGE.length + 1));
  if (pkg !== NPM_PACKAGE && !native) return null;
  return parts.some((p, i) => p === NPM_PLAIN_PACKAGE && parts[i - 1] === "node_modules") ? NPM_PLAIN_PACKAGE : NPM_PACKAGE;
}

/** One unwrapped line for the person's shell, and the shell's name on Windows, where two of them take different lines. */
export function installExample(platform: string = process.platform, env: Record<string, string | undefined> = process.env, execPath: string = process.execPath): { line: string; shell?: string; npm?: true } {
  const pkg = npmPackage(execPath);
  if (pkg) return { line: `npm install -g ${pkg}@latest`, npm: true };
  if (platform === "win32" && !env.MSYSTEM) return { line: "irm https://www.rightnowai.co/cli/install.ps1 | iex", shell: "PowerShell" };
  return { line: "curl -fsSL https://www.rightnowai.co/cli/install.sh | sh", ...(platform === "win32" ? { shell: "Git Bash" } : {}) };
}

/** The line that renews the copy that runs now, by what the tool that put it here left beside it. */
export const upgradeExample = (platform: string = process.platform, env: Record<string, string | undefined> = process.env, execPath: string = process.execPath): UpgradeLine =>
  upgradeLine(installExample(platform, env, execPath), execPath, platform, env);

/** A Python wheel carries the same executable as a standalone installation. Never infer its tool from a path. */
export function upgradeGuide(platform: string = process.platform, env: Record<string, string | undefined> = process.env, execPath = process.execPath): string {
  const { line, shell, npm } = installExample(platform, env, execPath);
  if (npm) return [
    "For a project or npx, use the original package in that context.",
    "For a global npm install, run this.",
    line,
  ].join("\n");
  return [
    ...(pypiChannel(VERSION) ? [`For Python, upgrade ${PYPI_PACKAGE} with the same tool and environment.`] : []),
    `For a standalone copy, run this${shell ? " in " + shell : ""}.`,
    line,
  ].join("\n");
}

/** The hint can wrap. A required update carries the local installer separately so the line stays intact. `line` false: the words of a kit of the first version, which stay as they were. */
export function upgradeAdvice(execPath = process.execPath, line = true): string {
  // A project may hoist the native dependency. Its path cannot identify which name the person typed.
  const tool = npmPackage(execPath) ? "the original npm package" : "its original tool and environment";
  return `Update the CLI with ${tool}. ${line ? "Run rightnow upgrade for the line. " : ""}For steps, see rightnow version --human on the same copy.`;
}

/** Keep the remedy without inviting a second write. A lost reply has its own recovery. */
export function actionAdvice(e: CliError): string | undefined {
  if (e.code === "refused" || e.code === "cli_outdated") return upgradeAdvice();
  if (e.code !== "network") return;
  switch (e.data?.cause) {
    case "proxy":
    case "redirect":
      return "Ask your IT team to check the network and proxy. Leave proxy settings unchanged.";
    case "tls":
      return "Ask your IT team to check the certificate. Keep certificate checks on.";
  }
}

/**
 * The step after a refusal or an answer this CLI does not name: a newer rightnow may name it, so update, then run the
 * same command again. Keep the original installation method and point to a known run when available.
 */
const updateThenAgain = (id?: string | null): string =>
  `This rightnow does not name the reason. ${upgradeAdvice()} Then run the same command again.${id ? ` The run's page says where it stands: ${runPage(id)}` : ""}`;

/** The step after an answer that did not arrive whole, or a fault of the server's own: no message to RightNow mends it. */
const againInAMinute = (): string => `Run the same command again in a minute. Still failing? ${upgradeAdvice()}`;

/** The step after an answer that is a page and no JSON: RightNow sends none there, so something on the way answered, and an update mends nothing. */
const PAGE_IN_FRONT = "A page came back, so something on the way answered in RightNow's place. It is often the sign-in page of this network, as in a hotel. Open any web page in a browser and sign in to the network there, or use another network. Then run the same command again.";

/** Why a runtime was taken back, when the kit must not run on it. */
const RUNTIME_WHY = ["security_hole", "wrong_build"] as const;
/** The kit itself was called back, by RightNow's own closed words for why. The answer's code is the one that every CLI stops on. */
const CALLED_BACK: Readonly<Record<string, string>> = { wrong_answers: "it can give wrong answers", harmful_runtime: "what it runs in can do harm", unsafe_start: "it is not safe to start" };

/** The refusals a 409 or 422 may carry, each in the CLI's own words. Any other code reads as `refused`. */
const REFUSALS = {
  verify_invalid: "RightNow refused the verify: it does not meet the contract.",
  kit_not_ready: "The kit is not ready yet.",
  runtime_withdrawn: ERRORS.runtime_withdrawn.meaning,
  no_kit: ERRORS.no_kit.meaning,
  kit_not_delivered: "This kit has not been delivered to your workspace yet, so it takes no verify.",
  request_open_exists: "A run of this model on these GPUs is open already on this account.",
  requests_open_limit: "This workspace has as many open runs as it can hold.",
  not_offered: ERRORS.not_offered.meaning,
  engine_cannot_run: "No run could take this ask, so nothing was asked or charged.",
  not_yet: "RightNow did not start this run, so nothing was asked or charged.",
  preference_not_offered: "RightNow does not offer this preference now, so nothing was asked or charged.",
  request_not_open: "This run is past its payment, or it already ended, so it can no longer be withdrawn.",
  idempotency_key_reused: "This Idempotency-Key was already used for a different run.",
  run_not_running: "This run is not running, so there is nothing to stop.",
  run_already_stopped: "This run is already stopping.",
  run_not_stoppable: "This run cannot be stopped from here. Stop it on the run's page.",
} as const satisfies Partial<Record<ErrorCode, string>>;

/**
 * Why a paid kit is shut (402 payment_not_cleared's data.kit_lock, 2.2.0): it is clearing, or it is shut on a dispute, an
 * unpaid line, a rail over its threshold, one that never clears, or a refund still owed on the money that paid it. Any
 * other word is dropped. A kit nobody bought is no lock: its own code (kit_not_bought) asks for the purchase.
 */
export const KIT_LOCKS = ["clearing", "disputed", "unpaid", "rail_over_threshold", "never_clears", "refund_owed"] as const;

const KIT_LOCK_MESSAGES = {
  disputed: "This kit is on hold.",
  unpaid: "The payment does not cover this kit.",
  rail_over_threshold: "This payment method cannot open this kit at its price.",
  never_clears: "The funds used for this kit cannot clear for a download.",
  refund_owed: "This kit is on hold.",
} as const satisfies Record<Exclude<(typeof KIT_LOCKS)[number], "clearing">, string>;

/**
 * An account on hold (403 account_held): RightNow answers it from every bearer check, GET /me included, so no sign-in
 * and no retry changes it. The owner reads why in the console, with no step that waits on anyone at RightNow.
 */
export function accountHeld(): CliError {
  return new CliError("account_held", ERRORS.account_held.meaning, "refused", ERRORS.account_held.next);
}

/**
 * A kit's route refused this sign-in (401) while GET /me, with the same token, still answers: the sign-in works, but the
 * person may no longer pull this workspace's kits (their place in it changed). Signing in again would say "Already
 * signed in" and the next pull would meet the same 401, so it names no sign-in and no retry.
 */
export function kitAccessEnded(): CliError {
  return new CliError("kit_access_ended", "This sign-in still works, but it can no longer download this workspace's kits.", "refused",
    "Nothing was downloaded. Stop and tell the person to ask the workspace owner to check their access in the console. Signing in again or pulling again will not help.");
}

/**
 * A stop RightNow did not take for now (503 not_available_yet with a Retry-After: its account lock was busy, its database
 * not ready or its limiter down). Nothing was stopped. The run's page stops it too, and the same stop may run again
 * after the wait (`s`, the seconds RightNow asked for, when it named them).
 */
export function stopBusy(id: string | null, s: number | null): CliError {
  const page = id ? runPage(id) : OPTIMIZATIONS_PAGE;
  return new CliError("stop_busy", "RightNow is busy, so nothing was stopped yet.", "network",
    `Nothing was stopped. Stop it on the run's page: ${page}. Or wait ${s === null ? "a minute" : `${s} s`}, then run the same stop again.`,
    s === null ? {} : { data: { retry_after_s: s } });
}

/**
 * A workspace's Start address, the console's one screen, exactly as RightNow names it: no query, our own site only
 * (2.6.17). The CLI fills its query itself (remote.ts startLink), with what the check confirmed.
 */
const START_URL = /^https:\/\/www\.rightnowai\.co\/dashboard\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/optimizations\/new$/;

/** `v` when it is a Start address as RightNow names it (START_URL), else null: no other host, path or query is taken. */
export const startUrlOf = (v: unknown): string | null => (typeof v === "string" && START_URL.test(v) ? v : null);

// Only the server can map the authenticated API workspace to its console UUID.
// Check the exact wire string. A URL parser could silently normalize a different
// path or authority. The query selects a view, never a sign-in or a submission.
function privatePageOf(value: unknown): string | null {
  const query = "?hf=private";
  return typeof value === "string" && value.endsWith(query) && startUrlOf(value.slice(0, -query.length)) ? value : null;
}

/** The request was declined. A status alone does not identify an account restriction. */
export function requestClosed(): CliError {
  return new CliError("request_closed", ERRORS.request_closed.meaning, "refused", ERRORS.request_closed.next);
}

/** Why no run could take an order (engine_cannot_run's data.why), as the CLI's closed words. Any other word is dropped. */
export const ASK_REFUSALS = ["engine_card", "private_model", "gated_model"] as const;

/**
 * Only engine_card attributes this refusal to the GPU type or engine. Keep an unnamed cause
 * neutral for both a person and an agent.
 */
function modelNotRun(why: unknown): string | null {
  if (why !== "engine_card" && why !== "gated_model" && why !== "private_model") {
    return "The cause was not confirmed. Review the original settings before checking a change.";
  }
  if (why === "gated_model") return GATED.refused;
  if (why === "private_model") return modelStep();
  return null;
}

/** A refusal does not echo the request. Do not assume a preference was set or switch the model on a retry. */
function refusalAdvice(word: string | null, agent = false): string | null {
  if (word === "first_token") return agent
    ? "If --preference first_token was used, ask before changing the goal to speed per user by checking without --preference."
    : "If you used --preference first_token, check without --preference only if speed per user is your goal.";
  if (word !== null && Object.hasOwn(NOT_YET_REPOSITORY, word) && (word === "gated" || isFileCause(word))) {
    return `${agent ? "Ask before checking" : "Next: check"} ${NOT_YET_REPOSITORY[word]}.`;
  }
  return outputAdvice(word, agent);
}

/**
 * A run RightNow did not start: the reason it named (`word`), shown to the person, and nothing to run in its place. The
 * same ask gets the same answer, so no line asks again, and no page sends the ask somewhere else.
 */
export function notYetHint(word: string | null, given?: unknown): string {
  const exact = whyExact(given);
  if (exact) return `Nothing was asked or charged. Show the person this: ${exactFact(exact)} ${exactStep(exact)}`;
  const reason = word !== null ? `Show the person the reason: ${notYetWords(word)}.` : "Show the person this answer.";
  return ["Nothing was asked or charged.", reason, refusalAdvice(word, true)].filter(Boolean).join(" ");
}

function unlinkedRun(code: "request_open_exists" | "insufficient_scope", id: string | null, check = false): CliError {
  const message = code === "insufficient_scope" ? "This sign-in cannot order. A previous run may belong to another request."
    : check ? "A run for this model is open." : REFUSALS.request_open_exists;
  const hint = ERRORS.request_open_exists.next + " Do not submit again.";
  const error = new CliError(code, message, code === "insufficient_scope" ? "auth" : "refused", hint,
    id ? { data: { order_id: id } } : {});
  const person = (id ? "Run " + id + ". " : "") + "Confirm the run ID in the original workspace. Do not submit again.";
  return Object.assign(error, { person });
}

function refusalHint(code: Exclude<keyof typeof REFUSALS, "request_open_exists">, id: string | null, why?: unknown): string {
  const run = id ?? "RUN_ID";
  switch (code) {
    case "verify_invalid":
      return writeLast(`Nothing was recorded. ${upgradeAdvice()} Then review the kept numbers with rightnow kit verify KIT_DIR --model MODEL_DIR --last --json.`, id);
    case "kit_not_ready":
      // The wait for the run's end (next), never a loop of instant reads. A delivered kit not in place yet answers this
      // too, while the run is already done with its kit ready: the pull again, a few minutes later.
      return writeLast(`Nothing was downloaded. Wait for the run's end: ${nextLine(runUntilDone(run), true)}. Then run the same kit pull again. If the run is already done with its kit ready, run the same kit pull again in a few minutes.`, id);
    case "no_kit":
      return `Nothing was downloaded. Show the person data.state from ${nextLine(nextStep(["run"], { name: "id", value: run }), true)}.`;
    case "runtime_withdrawn":
      return ERRORS.runtime_withdrawn.next;
    case "kit_not_delivered":
      return `Check access and ask before downloading. Then use ${nextLine(nextStep(["kit", "pull"], { name: "id", value: run }, { dir: "KIT_HOME", "no-send": true }), true)}.`;
    case "request_not_open":
      return `Nothing changed. Show the person the run's state: rightnow run ${run} --json.`;
    case "run_not_running":
      return `Nothing was sent. Show the person the run's state: rightnow run ${run} --json.`;
    case "run_already_stopped":
      return id ? `Nothing was sent. The run's page shows when it has stopped: ${runPage(id)}` : "Nothing was sent. The run's page shows when it has stopped.";
    case "run_not_stoppable":
      return `Nothing was sent. Stop it on the run's page: ${id ? runPage(id) : OPTIMIZATIONS_PAGE}`;
    case "requests_open_limit":
      return ERRORS.requests_open_limit.next;
    case "not_offered":
      // The refusal does not distinguish an account hold from account closure.
      return ERRORS.not_offered.next;
    case "engine_cannot_run": {
      const model = modelNotRun(why);
      return model ? `Nothing was asked or charged. ${model} Tell the person.`
        : "Nothing was asked or charged. RightNow does not run this GPU type or engine (error.data.why). rightnow catalog --json lists the GPU types a run can be asked on: check one of those with the person.";
    }
    case "not_yet":
      // The reason, and nothing to run in its place: the same ask gets the same answer.
      return notYetHint(typeof why === "string" ? why : null);
    case "preference_not_offered":
      return "Nothing was asked or charged. Run rightnow catalog --json, pick one of its data.preferences with the person, then run it again with --preference.";
    case "idempotency_key_reused":
      return ERRORS.idempotency_key_reused.next;
  }
}

/** A conflict can also mean that the stored reply was unreadable. It cannot
 * establish whether these exact measurements were recorded. */
function keyReused(act: "verify" | "withdraw", id: string | null): CliError {
  if (act === "verify") {
    return new CliError("idempotency_key_reused", "RightNow could not confirm this report against the original request key.", "refused",
      "Do not submit this report again or change the key. Check the original workspace and run.",
      { data: { post_unconfirmed: true } });
  }
  const run = id ?? "RUN_ID";
  const page = id ? runPage(id) : OPTIMIZATIONS_PAGE;
  return Object.assign(
    new CliError("idempotency_key_reused", "RightNow already holds a different request sent with this key, so it did not take this withdraw.", "refused",
      `Nothing changed. Read the run first: rightnow run ${run} --json. If it is not paid yet, the person withdraws it on its page: ${page}`),
    { person: `Nothing changed. See where it stands first: rightnow run ${run}\nIf it is not paid yet, withdraw it on its page: ${page}` },
  );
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

/** A release holds new runs on the person's own GPUs. A plain pause, a full shop or another person's limit is a different stop. */
const OWN_UPDATE = "RightNow is being updated. Runs on your own GPUs open again";
const UPDATE_SOON = `${OWN_UPDATE} soon.`;
export function updateWords(time: unknown, now = Date.now()) {
  const utc = utcTime(time), at = utc?.length === 20 ? Date.parse(utc) : NaN;
  const known = at > now && at - now <= 86_400_000;
  const date = new Date(at), local = (n: number) => String(n).padStart(2, "0");
  const minute = known ? `${local(date.getHours())}:${local(date.getMinutes())}` : null;
  const says = minute ? `${OWN_UPDATE} at about ${minute}.` : UPDATE_SOON;
  // The given second is inside the displayed minute. The first safe check is in the next minute, even across midnight.
  const after = minute ? `after ${minute}, no sooner than ${new Date(at - at % 60_000 + 60_000).toISOString().replace(".000Z", "Z")}` : "later";
  const next_step = `Tell the person: ${says} With their permission, repeat the same check once ${after}. Do not loop or repeat Start.`;
  return { says, next_step, /** The next step in the words of whoever reads it at a terminal. */ person: `Run the same check again ${minute ? "after that" : "later"}: it costs nothing.`, ...(known && { reopens_utc: utc! }) };
}
export type OwnUpdate = ReturnType<typeof updateWords> & { words?: ReturnType<typeof noData> };
/**
 * Whether an answer that starts nothing says that a release is why. Two things say so: `reopens_utc`, in `because`, at the
 * top or on the row of their GPUs, and without a time RightNow's fixed sentence in `because.said`. That sentence is
 * compared with ours and never printed. Neither of them: the answer is read as it was before.
 */
export function ownUpdate(raw: Record<string, unknown>, own: boolean, now = Date.now()): OwnUpdate | null {
  if (raw.open_order_id != null || raw.signature != null || raw.start_pending != null || (raw.start_stop != null && raw.start_stop !== "shop_closed")) return null;
  const face = readNo(raw);
  if (face && !isPause(raw.because)) return null;
  const because = Object(raw.because) as { line?: unknown; said?: unknown; reopens_utc?: unknown };
  if (because.line != null && because.line !== "starts_closed" && because.line !== "own_closed") return null;
  // A stop of the model or the GPU itself outlasts a release. RightNow names the release in `because` only where nothing else stops the run.
  if (because.line == null && [raw.why, raw.why_exact, raw.not_yet].some(word => word != null)) return null;
  // A press can name the place without a quote. Only a single matching row can supply its time.
  const places = Array.isArray(raw.places) ? raw.places as ({ where?: unknown; open?: unknown; why?: unknown; reopens_utc?: unknown } | null)[] : [];
  const rows = places.filter(p => p?.where === "theirs"), theirs = rows[0], closed = theirs?.open === false;
  if (rows.length > 1 || theirs?.open === true || (closed && theirs.why != null && theirs.why !== "paused") || (!own && places.some(p => p?.where === "ours" && p.open === true))) return null;
  if (!closed && raw.start_open === true) return null;
  // Whoever asked about RightNow's GPUs alone is told of their own only where RightNow says it about those.
  const times = [because.reopens_utc, ...(own || closed ? [raw.reopens_utc] : []), ...(closed ? [theirs.reopens_utc] : [])].filter(time => time != null);
  if (!times.length && because.said !== UPDATE_SOON && !isUpdating(because)) return null;
  const said = times.map(time => updateWords(time, now)), update = said.find(one => one.reopens_utc) ?? updateWords(undefined, now);
  if (!face) return update;
  // The same pause and the same hour, in the words that the page has for it.
  const says = noSays(face);
  return { ...update, says, next_step: update.next_step.replace(update.says, says), words: noData(face) };
}

/** Refused previews and submissions carry their details either directly or under error.data. */
export function updateRefusal(body: unknown, own: boolean): OwnUpdate | null {
  const top = body as { error?: string | { code?: unknown; data?: Record<string, unknown> } } | null;
  const error = top?.error, code = typeof error === "string" ? error : error?.code;
  if (code != null && code !== "shop_closed" && code !== "not_open") return null;
  const raw = { ...top, ...(typeof error === "object" ? error?.data : undefined) } as Record<string, unknown>;
  if (refusalFace(raw.refusal)) return ownUpdate(raw.refusal as Record<string, unknown>, own);
  return ownUpdate(raw, own);
}

/**
 * What stops a Start. A stop that ends at a time RightNow may name says from when, in its own words, and the others name
 * none. One more word of RightNow is one row here and one in ERRORS (core/codes.ts), and every place that shows a stop has it.
 */
const STOPS = {
  shop_full: when => `Try again from ${when}.`,
  engine_full_today: when => `The same setup starts from ${when}, or earlier when a run ends and leaves room.`,
  shop_closed: null, payer_only: null, payment_disputed: null,
  setup_stopped: when => `They can start again from ${when}, or choose other GPUs.`,
  model_stopped: when => `It can start again from ${when}.`,
  faults_today: when => `You can start again from ${when}.`,
  limit_reached: when => `You can start again from ${when}.`,
  gated_in_development: null, runs_going: null,
  waits_for_our_look: when => `You can start the next one there from ${when}.`,
} as const satisfies Partial<Record<ErrorCode, ((when: string) => string) | null>>;
export type StopWord = keyof typeof STOPS;
export const START_STOPS = Object.keys(STOPS) as StopWord[];
const CLOSED_FOR_PAYER = {
  shop_closed: "New runs are closed right now.",
  setup_stopped: "New runs of this setup are stopped right now.",
  model_stopped: "New runs of this model are stopped right now.",
} as const;
const closedForPayer = (why: unknown): why is keyof typeof CLOSED_FOR_PAYER => typeof why === "string" && Object.hasOwn(CLOSED_FOR_PAYER, why);
/** `new_today`, beside a full shop: only the number of runs that a day has is used up, and places may be free. */
export type StopWhy = "our_side" | "your_machine" | "own_day" | "new_today" | keyof typeof CLOSED_FOR_PAYER;
/** Why the next run on their own GPUs waits, by RightNow's own word. Neither: the sentence of the stop itself. `your_machine` counts, and without a count it is not read. */
export type LookWhy = { start_stop_why?: Exclude<StopWhy, "your_machine"> } | { start_stop_why: "your_machine"; start_stop_runs: number };
export type StartStop = { start_stop: StopWord; retry_at?: string; start_stop_why?: StopWhy; start_stop_runs?: number } & Partial<PayWays>;
/** The two that say every place is taken, or the day's number of them. */
export const FULL: ReadonlySet<string> = new Set<StopWord>(["shop_full", "engine_full_today"]);
/** What of a full shop is used up: the places, or the number of a day. */
export const fullIs = (stop: Pick<StartStop, "start_stop" | "start_stop_why">): "full" | "today" => (stop.start_stop === "engine_full_today" || stop.start_stop_why === "new_today" ? "today" : "full");
/** Beside a setup that would start: what alone is missing. */
export const ONLY_FULL = { full: "This setup can be ordered as it is: only a free place is missing now.", today: "This setup can be ordered as it is: only today's number of runs is used up." } as const;
/** A check says it as start_stop_why and start_stop_runs, the refusal of a Start as why and runs. */
function lookWhy(word: StopWord, said: Record<string, unknown> | null | undefined): LookWhy {
  if (word === "payer_only") {
    const why = said?.start_stop_why;
    return closedForPayer(why) ? { start_stop_why: why } : {};
  }
  if (FULL.has(word)) return (said?.start_stop_why ?? said?.why) === "new_today" ? { start_stop_why: "new_today" } : {};
  // The faults of ours count beside the person's own runs there, so only this word says which of the two it was.
  if (word === "faults_today") {
    const why = said?.start_stop_why ?? said?.why;
    return why === "our_side" || why === "own_day" ? { start_stop_why: why } : {};
  }
  const why = word === "waits_for_our_look" ? said?.start_stop_why ?? said?.why : undefined, runs = said?.start_stop_runs ?? said?.runs;
  return why === "our_side" ? { start_stop_why: why } : why === "your_machine" && Number.isInteger(runs) && (runs as number) >= 1 && (runs as number) <= 10_000 ? { start_stop_why: why, start_stop_runs: runs as number } : {};
}
const whyOf = (c: Pick<StartStop, "start_stop_why" | "start_stop_runs">): Pick<StartStop, "start_stop_why" | "start_stop_runs"> =>
  ({ ...(c.start_stop_why && { start_stop_why: c.start_stop_why }), ...(c.start_stop_runs !== undefined && { start_stop_runs: c.start_stop_runs }) });
/** The stop alone, out of an answer that says more. */
export const stopOf = (c: { start_stop?: StartStop["start_stop"] } & Omit<StartStop, "start_stop">): StartStop | null => c.start_stop === undefined ? null
  : { start_stop: c.start_stop, ...(c.retry_at !== undefined && { retry_at: c.retry_at }), ...whyOf(c), ...(c.pass_by && c.pay_cents !== undefined && { pass_by: c.pass_by, pay_cents: c.pay_cents }) };
/** What a payment opens at once, where RightNow names how. */
export const waysOf = (stop: StartStop | null | undefined): PayWays | null => (stop?.pass_by && stop.pay_cents !== undefined ? { pass_by: stop.pass_by, pay_cents: stop.pay_cents } : null);

/** A capacity limit or service pause may name a time for a new check, or what a payment opens. Both only for the one stop that says so (pay-ways.ts), and never a transport retry. */
export function startStop(code: unknown, said: Record<string, unknown> | null | undefined): StartStop | undefined {
  const reason = START_STOPS.find(value => value === code);
  if (!reason) return;
  const at = said?.retry_at, ways = readPayWays(reason, said);
  const time = STOPS[reason] && typeof at === "string" && at.length === 20 ? utcTime(at) : null;
  return { start_stop: reason, ...(time && { retry_at: time }), ...lookWhy(reason, said), ...ways };
}

/** A limit of a day ends within one. Whatever ends later is none, however RightNow calls it. An hour for a clock that is off. */
const laterThanADay = (t: string): boolean => Date.parse(t) - Date.now() > 25 * 60 * 60 * 1000;

/** An hour on a person's own screen is one of their own clock, as everywhere else on it (core/clock.ts). */
const itsHour = (t: string): string => personsScreen() ? whenHere(t) : `${t.slice(0, 10)} ${t.slice(11, 19)} UTC`;

/** When it ends by itself. A pause of days ends on a day: its second is no help to anybody, and the day is the one of RightNow's clock, UTC. */
const endsItself = (stop: StartStop): string => {
  const t = stop.retry_at, from = STOPS[stop.start_stop];
  if (stop.start_stop_why === "new_today") return t ? `New ones start from ${itsHour(t)}.` : "Check again tomorrow.";
  if (!t || !from) return ERRORS[stop.start_stop].say;
  return from(stop.start_stop === "limit_reached" || laterThanADay(t) ? t.slice(0, 10) : itsHour(t));
};

/** What opens a Start beside the payment, for the one stop that opens by itself as well. */
export const withoutPaying = (stop: StartStop): string => stop.start_stop !== "limit_reached" ? ""
  : stop.retry_at ? `Or start it without a payment from ${stop.retry_at.slice(0, 10)}.` : "Or start it without a payment when one of your running runs ends.";
/** How a payment opens it, a sentence each. */
export const payStop = (stop: StartStop, ways: PayWays): string[] => [...payHow(ways), withoutPaying(stop)].filter(Boolean);

export function startStopHint(stop: StartStop): string {
  if (stop.start_stop === "payer_only" && closedForPayer(stop.start_stop_why)) return "Do not submit again.";
  const ways = waysOf(stop);
  return ways ? payStop(stop, ways).join(" ") : endsItself(stop);
}

/** Why no run starts now. That the person's own runs reached a limit is said only where RightNow says so. A full day is one only beside the time of the next. */
export function startStopMeaning(stop: StartStop): string {
  const { start_stop: word, retry_at: t } = stop, ways = waysOf(stop);
  if (word === "payer_only" && closedForPayer(stop.start_stop_why)) return CLOSED_FOR_PAYER[stop.start_stop_why];
  if (ways) return word === "limit_reached" ? `${ERRORS[word].meaning} A new payment of ${usd(ways.pay_cents)} opens this run now.` : payFirst(ways);
  if (word === "faults_today") {
    if (stop.start_stop_why === "our_side") return "Your last runs ended early on our side. The fault is ours. Nothing was charged for this attempt.";
    if (stop.start_stop_why === "own_day") return "You have reached today's limit for new runs. Nothing was charged for this attempt.";
    if (t && laterThanADay(t)) return "New runs are paused for you because of how your earlier runs ended. Nothing was charged for this attempt.";
  }
  if (stop.start_stop_why === "new_today") return "Today's runs are taken. Nothing was charged.";
  if (stop.start_stop_why === "our_side") return "Your last runs ended early on our side, and we look at them first. Nothing was charged for this attempt.";
  if (stop.start_stop_why === "your_machine") { const n = stop.start_stop_runs!; return `${n === 1 ? "1 run" : `${n.toLocaleString("en-US")} runs`} on your own GPUs in the last 30 days ended on your machine before our first version was made available to it, and nothing was charged for ${n === 1 ? "it" : "them"}.`; }
  return ERRORS[word === "engine_full_today" && !t ? "shop_full" : word].meaning;
}

export function startStopError(stop: StartStop): CliError {
  const code = stop.start_stop, ways = waysOf(stop);
  const hint = code === "payer_only" && stop.start_stop_why ? startStopHint(stop) : ERRORS[code].next;
  return Object.assign(new CliError(code, startStopMeaning(stop), ERRORS[code].exit, ways ? payStep("error.data") : hint,
    { retry: false, ...((ways || stop.retry_at || stop.start_stop_why) && { data: { ...ways, ...(stop.retry_at && { retry_at: stop.retry_at }), ...whyOf(stop) } }) }), { person: ways ? `${payStop(stop, ways).join("\n")}\n${PAY_PLACE}` : startStopHint(stop) });
}

/** What a member of an error's data has to hold to be handed on under its name. */
const figure = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v), truth = (v: unknown): boolean => typeof v === "boolean";
const KEPT_DATA: Readonly<Record<string, (v: unknown) => boolean>> = {
  retry_after_s: figure, opens_utc: v => utcTime(v) !== null, owner_only: truth, compiled_kit_included: truth, company_needs_tax_id: truth,
};
/**
 * The members of an error's data that any refusal hands on: a closed list of names, each with a number, a flag or a UTC
 * time in one fixed form. A name outside the list is dropped with its value, and a member with a reader of its own is read
 * there, so neither a name nor a word that the server wrote reaches an agent.
 */
export function closedData(d: unknown): Record<string, unknown> | undefined {
  if (!d || typeof d !== "object" || Array.isArray(d)) return undefined;
  const out = Object.fromEntries(Object.entries(KEPT_DATA).flatMap(([k, holds]) => Object.hasOwn(d, k) && holds((d as Record<string, unknown>)[k]) ? [[k, (d as Record<string, unknown>)[k]]] : []));
  return Object.keys(out).length ? out : undefined;
}

/**
 * The hint of a kit the pull did not open (402): kit_not_bought, bought on the run's page, or payment_not_cleared, while
 * its payment clears (`clearing`, with `opensUtc` when the API said when) or access is locked. `again`
 * is the line that runs once it opens: the same kit pull, unless the caller names its own (deploy names the same deploy
 * line, so the person is never sent to a kit pull deploy did for them). `page` is the run's page RightNow named for it,
 * already read back through orderPage; without it, the CLI's own address for the run.
 */
export function kitPayHint(code: "kit_not_bought" | "payment_not_cleared", id: string | null, o: { opensUtc?: string | null; again?: string; page?: string } = {}): string {
  const page = o.page ?? (id ? runPage(id) : "the run's page in the console");
  if (code === "kit_not_bought" && (!id || !suppliedOrderPage(o.page, id))) return "Nothing was downloaded. Ask the owner to check kit access in the original workspace." + (id ? ` Check run status with ${nextLine(nextStep(["run"], { name: "id", value: id }), true)}` : "");
  if (code === "kit_not_bought") return `Nothing was downloaded. Buy the kit on ${page}, then run ${o.again === undefined ? "the same kit pull again" : `the same deploy again: ${o.again}`}.`;
  if (!o.opensUtc) return `Nothing was downloaded. Check kit access on ${page}.`;
  // The line to run again comes last, so a person copies it whole.
  return o.again === undefined
    ? `Nothing was downloaded. Run the same kit pull again then. The payment's state is on ${page}.`
    : `Nothing was downloaded. The payment's state is on ${page}. Run the same deploy again then: ${o.again}.`;
}

// An older server denying this read never justifies asking for permission to order.
function catalogDenied(code: "insufficient_scope" | "forbidden"): CliError {
  return new CliError(code, "This sign-in cannot read the catalog.", "auth",
    "Check read access in the original workspace. Leave the current sign-in unchanged.");
}

/**
 * RightNow's one answer for facts that no GPU has: a memory, a number of them or a name outside what a run can take. A later
 * server names it by a code (`machine_unread`) with its limits as numbers. An older one says one sentence, which is told by its
 * whole form. Either way only the limits come from the answer, so nothing else a server writes gets through.
 */
const GPU_UNREAD = /^This GPU could not be read\. Send its maker, its name \(letters, digits, spaces, dots, dashes, plus signs and underscores, up to (\d{1,4})\), how many there are \(1 to (\d{1,6})\) and the memory of one in GB \(1 to (\d{1,7})\)\.$/;
function unreadGpu(e: unknown, request: unknown, coded: boolean): CliError | null {
  const said = (e as { message?: unknown } | null | undefined)?.message, d = (e as { data?: Record<string, unknown> | null } | null | undefined)?.data ?? {};
  if (!coded && (typeof said !== "string" || !said.startsWith("This GPU could not be read"))) return null;
  const limit = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 9_999_999;
  const given = [d.name_length_max, d.count_max, d.memory_gb_max];
  const limits = coded && given.every(limit) ? given as number[] : typeof said === "string" ? GPU_UNREAD.exec(said)?.slice(1).map(Number) ?? null : null;
  const [name, most, memory] = limits ?? [];
  const words = limits === null ? "This GPU could not be read. Send its maker, its name, how many there are and the memory of one in GB."
    : `This GPU could not be read. Send its maker, its name (letters, digits, spaces, dots, dashes, plus signs and underscores, up to ${name}), how many there are (1 to ${most}) and the memory of one in GB (1 to ${memory}).`;
  // What this computer sent, in numbers alone: which of them is outside is then plain. Its name is the driver's text.
  const { count, memory_gb } = (request as { machine?: Record<string, unknown> | null } | null | undefined)?.machine ?? {};
  const read = typeof count !== "number" ? "" : `This computer says: ${count} GPU${count === 1 ? "" : "s"}${typeof memory_gb === "number" ? `, ${memory_gb} GB each` : ", and no memory"}. `;
  return Object.assign(new CliError("order_invalid", words, "refused",
    "Nothing was ordered. error.data.machine holds the numbers that --gpu here read. Tell the person which one is outside. They can name the GPU type and the count in its place: --gpu KIND --count N. rightnow catalog --json lists the types. Never guess one.",
    { data: { gpu_unread: true, ...(typeof count === "number" && { machine: { count, memory_gb: typeof memory_gb === "number" ? memory_gb : null } }) } }),
  { person: `${read}Nothing was ordered.\nName the GPU and the count yourself: --gpu KIND --count N\nrightnow catalog lists them.` });
}
/** That answer names what to send, so no wider word may take its place. */
export const gpuUnread = (e: CliError): boolean => e.data?.gpu_unread === true;

/**
 * Errors the API answers with, as the CLI's own closed codes (core/codes.ts) and its own fixed sentences. No sentence
 * or word the server wrote is ever printed or handed to an agent over MCP (the security rule: no free text that
 * could steer an agent), so a code outside the CLI's list reads as `refused`. A code on the CLI's list is read by its
 * code under any 4xx status (only 401, a sign-in, and 402, a payment, are read by status first); the status decides only
 * when the code is not one of them. The error's closed data members are kept (closedData). `path` is the route called: a
 * run's id in it is the CLI's own (checked before the call), so a hint may name it.
 */
/** The access a Hugging Face connection grants (data.scope of hf_scope_missing), in a person's words. */
const HF_SCOPES = { "read-repos": "access to its private repositories", "gated-repos": "access to the gated repositories it was granted" } as const;

export function toError(status: number, body: unknown, path = "", method = "GET", request?: unknown): CliError {
  let error = refusal(status, body, path, method, request);
  if (method !== "POST" || status < 400 || status >= 500 || !["/check", "/look", "/optimizations", "/starts"].includes(path)) return error;
  // Keep the error code and the facts its reader already checked. A new reason cannot grant a previous action.
  const no = [400, 409, 410, 422].includes(status) && !explained(error.data) && refusalFace(body);
  if (no && error.code !== "start_open") {
    const { if_yes: _action, ...facts } = error.data ?? {};
    const update = no.step === "update" ? updateLine() : undefined;
    const hint = update ? "Ask before updating. With their yes use error.data.if_yes in their terminal." : undefined;
    error = Object.assign(new CliError(error.code, noSays(no), error.exit, hint, { retry: false,
      data: { ...facts, ...noData(no) }, ifYes: update, human: no.step === "settings" ? error.human : undefined }),
      { person: update ? nextLine(update) : "" });
  }
  // The refusal says itself that the owner's own computer can bring this model. Where its reason has no words for that, the step stands here.
  const said = [error.message, error.hint, (error as { person?: string }).person].join("\n");
  if (status === 422 && saysWay((body as { error?: { data?: unknown } } | null)?.error?.data) && orPrivate("") && !said.includes("--made-from "))
    error = Object.assign(new CliError(error.code, error.message, error.exit, `${/nothing was asked or charged/i.test(error.message) ? "" : "Nothing was asked or charged. "}Show the person this: ${orPrivate(COMPARE_MODEL)}`, { retry: false, ...(error.data && { data: error.data }) }), { person: orPrivate(COMPARE_MODEL) });
  return checkedError(error, readChecks((body as { checks?: unknown } | null)?.checks));
}

function refusal(status: number, body: unknown, path: string, method: string, request?: unknown): CliError {
  const e = (body as { error?: unknown })?.error;
  const raw = typeof e === "string" ? e : typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "";
  if (method === "POST" && [400, 409, 410, 422].includes(status) && ["/check", "/look", "/optimizations", "/starts"].includes(path)) {
    const asked = request as { runs_on?: unknown; kind?: unknown } | null;
    const update = updateRefusal(body, asked?.runs_on === "theirs" || asked?.kind === "personal");
    if (update) {
      const { says, next_step, person, words, ...data } = update;
      return Object.assign(new CliError("shop_closed", says, "refused", next_step, { retry: false, data: { ...data, ...words, next_step } }), { person: words ? "" : person });
    }
  }
  const id = runOf(path);
  const kept = closedData((e as { data?: unknown } | undefined)?.data);
  const withData = kept ? { data: kept } : {};
  if (status === 401) return new CliError(raw === "token_expired" ? "token_expired" : "signed_out", "You are not signed in, or the sign-in ended.", "auth", SIGN_IN_HINT, { human: signIn() });
  // The law of a place, never the person's fault. Another network is no way around it, so no hint names one.
  if (status === 451 && raw === "region_not_served") {
    return new CliError("region_not_served", ERRORS.region_not_served.meaning, "refused", ERRORS.region_not_served.next, { retry: false });
  }
  if (status === 451 && raw === "not_sold_here") return new CliError(raw, ERRORS.not_sold_here.meaning, "refused", ERRORS.not_sold_here.next, { retry: false });
  // A personal run alone is not sold there. Which of the two sentences it is, is said by one closed member and never by RightNow's text.
  if (status === 451 && raw === "personal_not_sold_here") {
    const { meaning, next } = ERRORS.personal_not_sold_here, tax = (e as { data?: { company_needs_tax_id?: unknown } } | undefined)?.data?.company_needs_tax_id === true;
    return new CliError(raw, tax ? meaning.replace(/\.$/, " with its tax ID.") : meaning, "refused", next, { retry: false });
  }
  // The workspace hold can outlast a card dispute. These two requests are
  // refused before a charge. The separate 402 below concerns a kit payment.
  if (status >= 400 && status < 500 && raw === "payment_disputed" && method === "POST" && (path === "/check" || path === "/optimizations")) {
    return startStopError({ start_stop: "payment_disputed" });
  }
  // A kit inside the run's price has no price of its own to give back. Read before the next check, which takes an
  // included kit beside a refusal for a contradiction. Only this exact answer says it, and it holds no other member.
  const given = (e as { data?: Record<string, unknown> } | undefined)?.data;
  if (status === 409 && raw === "no_kit" && method === "GET" && id && KIT_LINK.test(path) &&
      given?.kit_lock === "returned" && given.compiled_kit_included === true && Object.keys(given).length === 2) {
    return new CliError("no_kit", "The per-GPU part of the run's price went back to the balance that paid. This kit may no longer be used.", "refused",
      "There is no kit to download. Do not pay again.", { data: { kit_lock: "returned", compiled_kit_included: true }, retry: false });
  }
  // Whoever ordered it withdrew by letter: then its kit goes to nobody, whatever the run found. The sentence is the run page's own.
  if (status === 409 && raw === "no_kit" && method === "GET" && id && KIT_LINK.test(path) && given?.kit_lock === "person_withdrew") {
    return new CliError("no_kit", "You withdrew from this order.", "refused", "There is no kit to download. The run's page says what came back.", { data: { kit_lock: "person_withdrew" }, retry: false });
  }
  // They said so on the page, and nobody has decided it yet. Read before the next check too, for the same reason.
  if (status === 409 && raw === "withdrawal_deciding" && method === "GET" && id && KIT_LINK.test(path)) {
    return new CliError(raw, ERRORS.withdrawal_deciding.meaning, "refused", ERRORS.withdrawal_deciding.next, { retry: false });
  }
  // A refusal is not an offer. An old payment link beside an included
  // delivery cannot create a second charge or a command to retry it.
  if (method === "GET" && id && KIT_LINK.test(path) && (status === 402 || status === 409) &&
      (raw === "kit_included" || !separateKitSale((e as { data?: unknown })?.data) || !separateKitSale(body))) {
    const hint = "Nothing was downloaded. Check kit access on the original run.";
    return Object.assign(new CliError("kit_not_ready", "Kit status is unavailable.", "refused", hint,
      { retry: false }), { person: hint });
  }
  const detail = (e as { data?: { kit_lock?: unknown; opens_utc?: unknown; pay_url?: unknown; owner_only?: unknown } } | undefined)?.data;
  const kitRead = method === "GET" && !!id && KIT_LINK.test(path);
  const page = id && kitRead ? suppliedOrderPage(detail?.pay_url, id) : undefined;
  // An admin or an owner with a separate payer can read a run without being able to buy its kit.
  // A malformed restriction cannot authorize showing the payment link either.
  const ownersOnly = detail?.owner_only;
  if (status === 402 && ownersOnly !== undefined && ownersOnly !== false && ownersOnly !== "false") {
    const code = raw === "kit_not_bought" ? raw : "payment_not_cleared";
    const person = "Ask whoever pays for this workspace to check kit access.";
    return Object.assign(new CliError(code, "The kit is not open yet.", "payment",
      "Nothing was downloaded. " + person, { data: { owner_only: true } }), { person });
  }
  // A refused download is never a reason to buy again. A separate purchase
  // requires agreement on the reason, the lock, and this run's payment page.
  if (status === 402 && raw === "kit_not_bought") {
    if (!id || !page || detail?.kit_lock !== "not_bought" || detail.opens_utc !== undefined) {
      return new CliError("kit_not_bought", "The kit is not open yet.", "payment",
        kitPayHint("kit_not_bought", id),
        { retry: false, ...(id && kitRead && { next: [nextStep(["run"], { name: "id", value: id })] }) });
    }
    return new CliError("kit_not_bought", "The kit is not bought yet. It is bought on the run's page.", "payment", kitPayHint("kit_not_bought", id, { page }),
      { human: pay(id, page), next: [runUntilDone(id)] });
  }
  if (status === 402) {
    const lockRaw = detail?.kit_lock;
    const lock = typeof lockRaw === "string" && (KIT_LOCKS as readonly string[]).includes(lockRaw) ? (lockRaw as (typeof KIT_LOCKS)[number]) : null;
    // A date on an older response without a lock still applies. Never let a
    // stray date or retry field override an explicit, even unrecognised, lock.
    const opensUtc = kitRead && raw === "payment_not_cleared" && (lockRaw === undefined || lock === "clearing")
      ? utcTime(detail?.opens_utc) : null;
    // The clock alone cannot prove access. If the stated time has passed,
    // offer one read of the same run, never a wait, payment or deployment.
    if (id && opensUtc && Date.parse(opensUtc) <= Date.now()) {
      const read = nextStep(["run"], { name: "id", value: id });
      return new CliError("payment_not_cleared", "The opening time has passed. Kit access is unconfirmed.", "payment",
        `Nothing was downloaded. Check run status with ${nextLine(read, true)}`,
        { ...(lock && { data: { kit_lock: lock } }), next: [read], retry: false });
    }
    const data = { ...(lock && { kit_lock: lock }), ...(opensUtc && { opens_utc: opensUtc }) };
    if (lock !== null && lock !== "clearing") {
      const where = page ?? (id ? runPage(id) : "the run's page in the console");
      return new CliError("payment_not_cleared", KIT_LOCK_MESSAGES[lock], "payment",
        `Nothing was downloaded. Do not pay again. Waiting alone will not open it. Check kit access on ${where}.`,
        { data, retry: false });
    }
    // A pay block also starts a watch in the terminal. Without a known
    // opening time, only the original run page can show a change of status.
    const message = opensUtc ? `The kit opens on ${opensUtc.slice(0, 10)} ${opensUtc.slice(11, 16)} UTC.`
      : lock === "clearing" ? "The payment is clearing. No opening time was given." : "Kit access could not be confirmed.";
    const denied = new CliError("payment_not_cleared", message, "payment", kitPayHint("payment_not_cleared", id, { opensUtc, page }),
      { ...(lock || opensUtc ? { data } : {}), ...(id && opensUtc ? { next: [runUntilDone(id)] } : { retry: false }) });
    // Deploy can replace the pull hint. Retain its checked workspace page without creating a payment action.
    return opensUtc && page ? Object.assign(denied, { kitPage: page }) : denied;
  }
  // A version RightNow no longer answers reads so on every route, the order routes and withdraw included: the fix is an
  // update, never the console.
  // A kit can also be of a release that nobody has yet: then no update helps, and RightNow says so (2.6.29).
  if (raw === "cli_outdated" && (e as { data?: { kit_opens?: unknown } } | undefined)?.data?.kit_opens === "next_release")
    return new CliError("cli_outdated", "This opens with a release of rightnow that is not out yet.", "refused", "No update helps today. Run this command again once a newer release is out.", { data: { kit_opens: "next_release" }, retry: false });
  if (raw === "cli_outdated") {
    const info = (e as { data?: Record<string, unknown> })?.data;
    const minimum = newerThan(info?.cli_min ?? info?.min_cli_version ?? info?.minimum_version ?? info?.min_version);
    const message = minimum ? `This step needs ${minimum} or newer.` : "RightNow no longer answers this version of the CLI.";
    return new CliError("cli_outdated", message, "refused", `${upgradeAdvice()} Then run this command again.`,
      { data: { ...(minimum && { cli_min: minimum }), install: upgradeExample().line } });
  }
  // An account on hold, under any 4xx it comes with (403 today): never forbidden's advice to sign in again.
  if (status >= 400 && status < 500 && raw === "account_held") return accountHeld();
  if (method === "POST" && (path === "/check" || path === "/optimizations") &&
      status === 403 && raw === "owner_only" && (e as { data?: { order_id?: unknown } })?.data?.order_id == null) {
    const data = forOwner(request);
    if (data) return Object.assign(new CliError(raw, "Only the workspace owner can authorize the CLI for orders.",
      "refused", "Give the person data.for_owner to forward. Stop here. Never repeat a submission.",
      { data, retry: false }), { person: "Message for the workspace owner\n" + data.for_owner });
  }
  const repo = (request as { hf_repo?: unknown } | undefined)?.hf_repo;
  if (method === "POST" && (path === "/look" || path === "/check") && typeof repo === "string" && singleName(repo) &&
      (status === 400 || status === 422) && ["order_invalid", "invalid_model", "invalid_request", "bad_request", ""].includes(raw)) return nameNeeded(repo);
  // What only an owner may do, asked by an admin's sign-in: another sign-in of the same person is refused the same way.
  if (status === 403 && raw === "owner_only") {
    return new CliError("owner_only", "Only an owner can do this.", "refused", "Nothing was changed. Tell the person to ask an owner of this workspace. Signing in again will not help.");
  }
  // Stopping a run or withdrawing an order needs that scope too, and the sign-in that asked for the order holds it for
  // that one ask only (S3): the run's page does it at once, or a new sign-in that may order.
  const ends = method === "POST" ? /^\/optimizations\/[^/]+\/(stop|withdraw)$/.exec(path)?.[1] : undefined;
  if (status >= 400 && status < 500 && raw === "insufficient_scope" && ends !== undefined) {
    const stop = ends === "stop";
    const page = id ? runPage(id) : OPTIMIZATIONS_PAGE;
    return new CliError("insufficient_scope", stop ? "Stopping a run needs a sign-in authorized for it." : "Withdrawing a run needs a sign-in authorized for it.", "auth",
      `Nothing changed. Only the owner should decide whether to ${stop ? "stop" : "withdraw"} the run. Open ${page} to review it. Never retry this action automatically.`,
      { next: [nextStep(["login"], null, { request: true })] });
  }
  // Only a missing route leads to the public shop read. A service pause keeps its own refusal.
  if (/^\/place(?:\?|$)/.test(path)) {
    if (status === 404 || (status === 503 && raw === "not_available_yet")) return Object.assign(
      new CliError("not_available_yet", ERRORS.not_available_yet.meaning, "refused", ERRORS.not_available_yet.next, { retry: false }),
      { placeMissing: status === 404 });
    if (status === 409 && raw === "shop_closed") return startStopError({ start_stop: "shop_closed" });
    if (status === 403 && raw === "insufficient_scope") return Object.assign(new CliError("insufficient_scope", "This sign-in may not ask RightNow for a place.", "auth",
      "Nothing was sent. Ask the person. Only with their yes run next, and the workspace owner authorizes it once. Then run the same command again.", { next: [nextStep(["login"], null, { request: true })] }),
    { person: `Nothing was sent. Sign in once more for it, then type the same line again:\n  ${nextLine(nextStep(["login"], null, { request: true }))}` });
  }
  // A new review uses ordinary access. The owner orders on the Start page.
  if (status >= 400 && status < 500 && raw === "insufficient_scope") {
    if (path === "/catalog") return catalogDenied("insufficient_scope");
    // A prior run of this sign-in may belong to another request. Show it for review, never follow it.
    const ownRaw = path === "/optimizations" && method === "POST" ? (e as { data?: { order_id?: unknown } } | undefined)?.data?.order_id : undefined;
    const own = typeof ownRaw === "string" && ID.test(ownRaw) ? ownRaw : null;
    if (own !== null) return unlinkedRun("insufficient_scope", own);
    const permission = "Only with approval, use `rightnow login --new --json` and have the owner authorize it. Confirm the workspace with `rightnow whoami --json`. ";
    return new CliError("insufficient_scope", "This sign-in may not ask RightNow for an optimization.", "auth",
      permission + "Review a fresh `rightnow check` before preparing a new run. A person orders on the Start page. Never replay the old submission.",
      { next: [nextStep(["login"], null, { new: true })], ...(method === "POST" && (path === "/check" || path === "/optimizations") && { data: forOwner(request) }) });
  }
  if (status === 409 && raw === "gpu_count_not_run" && typeof e === "object" && method === "POST" && path === "/check") {
    const data = (e as { data?: { counts?: unknown; instead?: unknown } }).data;
    return gpuCountNotRun(data?.counts, request, data?.instead);
  }
  // A fact about the card. Its own words stand alone: no sign-in, no other spelling and no later hour changes it.
  if (status === 409 && raw === "brief_gone" && method === "POST" && path === "/check") return sentGone();
  if (status === 409 && raw === "card_not_built" && method === "POST") {
    const no = notBuilt((e as { data?: { why?: unknown } } | undefined)?.data?.why);
    return new CliError("card_not_built", no.says, ERRORS.card_not_built.exit, no.hint, no.why === undefined ? {} : { data: { why: no.why } });
  }
  if (status === 422 && raw === "target_not_taken" && method === "POST" && (path === "/check" || path === "/optimizations")) {
    return new CliError("target_not_taken", ERRORS.target_not_taken.meaning, "refused", ERRORS.target_not_taken.next);
  }
  if (status === 409 && raw === "revision_conflict" && method === "POST" && (path === "/check" || path === "/optimizations")) {
    return new CliError("revision_conflict", ERRORS.revision_conflict.meaning, "refused", ERRORS.revision_conflict.say);
  }
  if (status === 409 && method === "POST" && path === "/optimizations") {
    const stop = startStop(raw, (e as { data?: Record<string, unknown> } | undefined)?.data);
    if (stop) return startStopError(stop);
  }
  // The order ask while RightNow's Start is open (2.6.17): nothing is stored, and the run starts on the workspace's one
  // screen, the Start page, whose address RightNow names (data.start_url, a Start address only). The order command hands
  // the person that page (remote.ts startHandoff); this refusal stands only where it cannot.
  if (status === 409 && raw === "start_open" && path === "/optimizations" && method === "POST") {
    const url = startUrlOf((e as { data?: { start_url?: unknown } } | undefined)?.data?.start_url);
    return new CliError("start_open", ERRORS.start_open.meaning, "refused", ERRORS.start_open.next,
      url !== null ? { data: { start_url: url } } : {});
  }
  // A verify's or a withdraw's key that RightNow already holds for another body (422, 2.6.16): the same send again meets
  // the same answer, so neither names it. The order ask keeps its own words (REFUSALS).
  const keyed = runWrite(method, path);
  if (status >= 400 && status < 500 && raw === "idempotency_key_reused" && keyed !== undefined) return keyReused(keyed === "verify" ? "verify" : "withdraw", id);
  if (status >= 400 && status < 500 && Object.hasOwn(REFUSALS, raw)) {
    const code = raw as keyof typeof REFUSALS;
    // engine_cannot_run's why is one of three closed words; any other is dropped.
    const why = code === "engine_cannot_run" ? (e as { data?: { why?: unknown } } | undefined)?.data?.why : undefined;
    // not_yet names why in data.not_yet, one of RightNow's closed words (as a check's data.not_yet); any other is dropped.
    const notYetRaw = code === "not_yet" ? (e as { data?: { not_yet?: unknown } } | undefined)?.data?.not_yet : undefined;
    const notYet = typeof notYetRaw === "string" && (NOT_YET as readonly string[]).includes(notYetRaw) ? notYetRaw : null;
    // The exact reason beside it (why_exact): its fact and its one step come first, in the dashboard's words.
    const exact = code === "not_yet" ? whyExact((e as { data?: { why_exact?: unknown } } | undefined)?.data?.why_exact) : null;
    // Hugging Face can make a copy of older files. That is a way on only where RightNow says that it takes one.
    const takes = code === "not_yet" ? takesCopy({ not_yet: notYet, why_exact: exact, takes_converted_copy: (e as { data?: { takes_converted_copy?: unknown } } | undefined)?.data?.takes_converted_copy }) : {};
    const make = takes.takes_converted_copy ? ` ${MAKE_COPY}` : "";
    // request_open_exists carries the open order's id when the API knows it: a checked id only, else nothing.
    const orderIdRaw = code === "request_open_exists" ? (e as { data?: { order_id?: unknown } } | undefined)?.data?.order_id : undefined;
    const orderId = typeof orderIdRaw === "string" && ID.test(orderIdRaw) ? orderIdRaw : null;
    if (code === "request_open_exists") return unlinkedRun(code, orderId, path === "/check");
    // Only this exact kit read confirms a return to the payer's balance.
    // A bare no_kit, or a refusal on another route, says nothing about money.
    if (status === 409 && code === "no_kit" && method === "GET" && id && KIT_LINK.test(path) &&
        ownersOnly !== true && ownersOnly !== "true" &&
        (e as { data?: { kit_lock?: unknown } }).data?.kit_lock === "returned") {
      return new CliError(code, "The kit price was returned to the payer's balance.", "refused",
        "There is no kit to download. Do not pay again.", { data: { kit_lock: "returned" }, retry: false });
    }
    // The kit's runtime image was taken back after the sale. RightNow heard of this pull by itself, and nothing else opens it.
    if (code === "runtime_withdrawn") {
      const reason = (e as { data?: { why?: unknown } } | undefined)?.data?.why, known = RUNTIME_WHY.find(w => w === reason);
      if (typeof reason === "string" && Object.hasOwn(CALLED_BACK, reason)) return new CliError(code, `RightNow called this kit back: ${CALLED_BACK[reason]}.`, "refused",
        "Nothing was downloaded. Do not pull again, do not start a copy of this kit that is on a machine already, and tell the person to stop one that runs.",
        { data: { why: reason }, retry: false });
      return new CliError(code, ERRORS.runtime_withdrawn.meaning, "refused", ERRORS.runtime_withdrawn.next, { ...(known && { data: { why: known } }), retry: false });
    }
    // A name that is sold with several memories was counted with the least of them, so a no by the weights says with how much.
    const counted = why === "weights_do_not_fit" || exact === "weights_do_not_fit" || notYet === "over_size" ? readCounted((e as { data?: { counted_with?: unknown } } | undefined)?.data?.counted_with) : null;
    if (counted) {
      return Object.assign(new CliError(code, REFUSALS[code], "refused", `Nothing was ordered. ${countedStep("error.data.counted_with")}`,
        { data: { ...kept, ...(notYet !== null && { not_yet: notYet }), ...(exact && { why_exact: exact }), counted_with: counted } }), { person: countedWords(counted) });
    }
    const data = typeof why === "string" && (ASK_REFUSALS as readonly string[]).includes(why)
      ? { data: { ...kept, why } }
      : notYet !== null
        ? { data: { ...kept, not_yet: notYet, ...takes, ...(exact ? { why_exact: exact } : {}) } }
        : exact ? { data: { ...kept, ...takes, why_exact: exact } }
        : withData;
    // A confirmed result whose kit is not for sale cannot be unlocked by waiting or paying.
    if (status === 409 && code === "kit_not_ready" && method === "GET" && id && KIT_LINK.test(path) &&
        (e as { data?: { kit_lock?: unknown } }).data?.kit_lock === "sale_not_open") {
      return new CliError(code, "This kit is not for sale.", "refused", "Nothing was downloaded. No action is needed.",
        { data: { kit_lock: "sale_not_open" }, retry: false });
    }
    // A kit not ready yet: the wait for the run's end comes next, then the same pull (its hint), never instant reads.
    const wait = code === "kit_not_ready" && id ? { next: [runUntilDone(id)] } : {};
    const revision = (request as { hf_revision?: unknown } | undefined)?.hf_revision, named = (words: string) => asNamed(words, typeof revision === "string" ? revision : undefined);
    const refused = new CliError(code, REFUSALS[code], "refused", named((exact ? notYetHint(notYet, exact) : refusalHint(code, id, code === "not_yet" ? notYet ?? undefined : why)) + make), { ...data, ...wait });
    const model = code === "engine_cannot_run" ? modelNotRun(why) : null;
    // A person reads the reason in the CLI's own words, when RightNow named a word the CLI knows.
    const person = code === "engine_cannot_run" && why === "engine_card"
      ? "This run needs another GPU type or engine. Choose another GPU type. rightnow catalog lists them."
      : exact ? `${exactFact(exact)} ${exactStep(exact)}`
      : model ?? (notYet !== null ? [`Why: ${notYetWords(notYet)}.`, refusalAdvice(notYet)].filter(Boolean).join(" ") : null);
    return person ? Object.assign(refused, { person: named(person + make) }) : refused;
  }
  // A private or gated model needs the account's Hugging Face connection (both order endpoints, 422): the owner connects
  // it in the console, where the provider's own page asks for consent. No token ever passes through the CLI.
  // hf_scope_missing names the access the connection lacks in data.scope, one of two closed words; any other is dropped.
  if (method === "POST" && (path === "/check" || path === "/optimizations") && status === 422
    && (raw === "hf_not_connected" || raw === "hf_scope_missing")) {
    const detail = (e as { data?: { scope?: unknown; connect_url?: unknown } } | undefined)?.data;
    const scopeRaw = raw === "hf_scope_missing" ? detail?.scope : undefined;
    const scope = typeof scopeRaw === "string" && Object.hasOwn(HF_SCOPES, scopeRaw) ? scopeRaw as keyof typeof HF_SCOPES : null;
    const page = privatePageOf(detail?.connect_url);
    const access = raw === "hf_not_connected"
      ? "Connect Hugging Face using your own account."
      : `Connect Hugging Face again, allow ${scope ? HF_SCOPES[scope] : "the access this model needs"} and tick this model's organization.`;
    const guidance = [
      "In the console, confirm the original workspace. Only an owner can connect their own account.",
      'Choose "Use a private model" on the Start page. If it is missing, stop here.',
      access,
      "Review the same model and revision before checking again. Do not submit an order.",
    ].join("\n");
    const person = page ? `${guidance}\n${page}` : guidance;
    const handoff = page ? "Show the owner error.data.connect_url unchanged. Never open it.\n" : "";
    const data = { ...(scope && { scope }), ...(page && { connect_url: page }) };
    return Object.assign(new CliError(raw, ERRORS[raw].meaning, "refused",
      `${handoff}${guidance}\nNever ask for or accept a Hugging Face token. Ask before checking again.`,
      { retry: false, ...(scope || page ? { data } : {}) }), { person });
  }
  // The model's owner wants a signature first, or its licence limits the use: both are the person's alone.
  if (method === "POST" && (path === "/check" || path === "/optimizations") && status >= 400 && status < 500 && (raw === "signature_needed" || raw === "licence_needed")) {
    const asked = (request as { hf_repo?: unknown } | undefined)?.hf_repo, model = typeof asked === "string" ? asked : "", said = (e as { data?: Record<string, unknown> } | undefined)?.data;
    const signature = raw === "signature_needed" ? readSignature(said, model) : null, licence = raw === "licence_needed" ? readLicence(said?.licence, model) : null;
    const { meaning, next, say } = ERRORS[raw];
    return Object.assign(new CliError(raw, meaning, "refused", next, { retry: false, ...((signature || licence) && { data: { ...(signature && { signature }), ...(licence && { licence }) } }) }),
      { person: signature ? `${SIGNATURE_WORDS.accept}: ${signature.page}` : licence ? licenceSay(licence) : say });
  }
  if (method === "POST" && (path === "/look" || path === "/check") && (status === 404 || status === 422) &&
      (raw === "private_or_missing" || raw === "model_not_found" || raw === "private_model" || (status === 404 && raw === "model_unreadable")))
    return new CliError("model_unreadable", MISSING_MODEL, "refused", orPrivate(COMPARE_MODEL), { retry: false });
  // Both order endpoints use 422 for a model that Hugging Face did not give. Without RightNow's exact word the cause is
  // not known: a revision is named only where one was asked for.
  if (method === "POST" && (path === "/look" || path === "/check" || path === "/optimizations") && status === 422 && raw === "model_unreadable") {
    const pinned = typeof (request as { hf_revision?: unknown } | undefined)?.hf_revision === "string";
    const exact = whyExact((e as { data?: { why_exact?: unknown } } | undefined)?.data?.why_exact);
    const fact = exact ? exactFact(exact) : pinned ? "Hugging Face gave no model for this name and revision." : MISSING_MODEL;
    const step = exact ? exactStep(exact) : orPrivate(pinned ? "Check both on its Hugging Face page. The answer does not say which of the two is wrong." : COMPARE_MODEL);
    return Object.assign(new CliError("model_unreadable", fact, "refused",
      `Nothing was asked or charged. Show the person this: ${step} Do not submit again or change the ${pinned ? "revision" : "model"} automatically.`,
      exact ? { data: { why_exact: exact } } : {}), { person: step });
  }
  // The order routes: a 400 is an order RightNow does not take, and a 410 this account's order gate (not Optimizations as a whole).
  const ordering = (path === "/optimizations" && method === "POST") || path === "/catalog" || (path === "/check" && method === "POST");
  if (ordering && status === 400 && raw === "one_job_not_open") return oneJobClosed();
  const noGpu = status === 400 && (raw === "invalid_request" || raw === "machine_unread") && method === "POST" && (path === "/check" || path === "/look") ? unreadGpu(e, request, raw === "machine_unread") : null;
  if (noGpu) return noGpu;
  if (ordering && status === 400) {
    // The service did not say whether the model, hardware or another setting was refused.
    return new CliError("order_invalid", "RightNow could not accept the request. The response did not identify which setting to change.", "refused",
      path === "/catalog" ? "The catalog could not be read. Keep the original settings. Do not guess which GPU types or counts are available." : ORDER_SETTINGS_HINT);
  }
  // An explicit service refusal is distinct from a closed request. Preserve
  // the old fallback on order routes that return only a status.
  if (ordering && (status === 404 || status === 410) && raw === "not_open") {
    // A catalog read is not a Start attempt. It has words of its own.
    return new CliError("not_open", path === "/catalog" ? ERRORS.not_open.meaning : START_CLOSED, "refused", ERRORS.not_open.next);
  }
  if (ordering && status === 410) return requestClosed();
  if (method === "POST" && /^\/optimizations\/[^/]+\/withdraw$/.test(path) && status === 410) return requestClosed();
  // The order door off for every account answers 404 on its routes: the same for this terminal as a closed gate.
  if (ordering && status === 404) return requestClosed();
  // A stop's 503 not_available_yet comes back at once (the call passes retry:false). One that names a wait (Retry-After)
  // is RightNow busy, and call() reads it as stop_busy; one that names none is the stop not open here. On any other
  // route the same answer is RightNow being busy (server), never a word about stopping.
  if (status === 503 && raw === "not_available_yet" && stopRoute(path, method)) {
    return new CliError("stop_not_open", "RightNow takes no stop from the CLI.", "refused",
      `Nothing was sent. Stop it on the run's page: ${id ? runPage(id) : OPTIMIZATIONS_PAGE}`);
  }
  if (status === 403 && path === "/catalog") return catalogDenied("forbidden");
  if (status === 403) return new CliError("forbidden", "This sign-in cannot do that.", "auth", "Run `rightnow whoami --json`. If the workspace is wrong or the scope is not optimizations, run `rightnow login --new --json`.");
  if (status === 404) return new CliError("not_found", "Not found, or not in your workspace.", "not_found", id ? "Check the run id: `rightnow runs --json` lists yours (data.items[].id)." : againInAMinute());
  // A 413 is read by its status: the edge's own may carry no JSON at all, and the same body gets the same answer.
  if (status === 409 || status === 413 || status === 422) return new CliError("refused", "RightNow refused it.", "refused", updateThenAgain(id), withData);
  if (status === 410) {
    return new CliError("not_open", ERRORS.not_open.meaning, "refused", ERRORS.not_open.next);
  }
  if (status === 429) return new CliError("rate_limited", "Too many requests. RightNow asked this machine to wait.", "network", "Nothing was done. Wait a minute, then run the same command again.", withData);
  // Any other 4xx that names a code is a refusal this CLI does not name, and the same call gets the same answer again. A
  // 408 (the server's own time ran out) and a 4xx with no code the CLI can read stay a server answer.
  if (status >= 400 && status < 500 && status !== 408 && raw !== "") return new CliError("refused", "RightNow refused it.", "refused", updateThenAgain(id), withData);
  return new CliError("server", `RightNow answered ${status}.`, "network", status >= 500 ? "Run the same command again in a few minutes. The fault is on RightNow's side, not on this machine." : againInAMinute());
}


/**
 * An answer the same call gets again, so a wait or a follow never waits it out: it ends on it, or reads the run another
 * way. That is the `server` error toError builds from a 4xx with no code the CLI can read, a 408 aside (the server's own
 * time ran out, which passes), and a proxy's or a firewall's refusal (network, cause proxy). Their exit stays network
 * (7), as any answer the CLI cannot read.
 */
export function unreadable4xx(e: unknown): boolean {
  if (!(e instanceof CliError)) return false;
  if (e.code === "network") return e.data?.cause === "proxy";
  if (e.code !== "server") return false;
  const m = /^RightNow answered (4\d\d)\.$/.exec(e.message);
  return m !== null && m[1] !== "408";
}

/** A run's kit: its link is counted over a day. */
const KIT_LINK = /^\/optimizations\/[^/]+\/kit$/;

/** The most a command waits on Retry-After by itself, over all its tries. Past it, the wait is the agent's to make. */
const MAX_WAIT_S = 15;
/** The same while RightNow is busy (503), in a command that reads or checks and whose reader can wait: many customers at once are served within this time. */
const BUSY_WAIT_S = 45, BUSY_TRIES = 5;

export { spread };

/**
 * The pause before the next try, in ms, for `s` seconds: a wait RightNow asked for (Retry-After) and up to a fifth more,
 * or the CLI's own backoff, between half and one and a half of it. Whether a try comes at all is read on `s` alone.
 */
export function spreadMs(s: number, asked: boolean): number {
  const d = Math.min(1, Math.max(0, spread.draw(asked)));
  return Math.round(s * 1000 * (asked ? 1 + 0.2 * d : 0.5 + d));
}

/** A watch keeps the whole pause, even across rounds. */
export const askedS = (e: unknown): number | null => {
  const s = e instanceof CliError ? e.data?.retry_after_s : undefined;
  return typeof s === "number" && Number.isFinite(s) && s > 0 ? s : null;
};

const secondsLeft = (ms: number) => Math.max(1, Math.ceil(ms / 1000));

/** Only the unslept server pause goes back to the caller. Keep the original for later watch rounds. */
export function remainingPause(e: CliError, elapsedMs: number): CliError {
  const asked = askedS(e);
  if (asked === null) return e;
  const left = secondsLeft(asked * 1000 - Math.max(0, elapsedMs));
  if (left === asked) return e;
  return new CliError(e.code, e.message, e.exit, e.hint === waitHint(asked) ? waitHint(left) : e.hint,
    { data: { ...e.data, retry_after_s: left }, next: e.next, human: e.human, retry: e.retry });
}

export function waitUntil(e: unknown, now = Date.now()): string | undefined {
  const seconds = askedS(e);
  if (seconds === null) return;
  const at = new Date((Math.ceil(now / 1000) + seconds) * 1000);
  if (!Number.isFinite(at.getTime())) return `Wait at least ${seconds} seconds.`;
  return `RightNow asked us to wait until ${at.toISOString().slice(0, 19).replace("T", " ")} UTC.`;
}

// A watch can also read optional detail in parallel. A delay on that read applies to its next GET too.
const watching = new AsyncLocalStorage<{ tick: () => number; until: number; status: 429 | 503 }>();
export function watchReads<T>(on: boolean, work: () => Promise<T>, clock: WaitClock = realClock): Promise<T> {
  if (!on || watching.getStore()) return work();
  return watching.run({ tick: monoOf(clock), until: 0, status: 503 }, work);
}

/**
 * Whether RightNow itself answered that it has no time now: it named a wait, counted too many requests, or failed inside.
 * A heartbeat with HTTP retries off can get an intermediary's 503, even with
 * Retry-After. Keep its wait, but never attribute an uncertain reply to RightNow.
 * `server` stands for an answer that nobody could read too, such as the sign-in page of a network: that is no word of RightNow's.
 */
export const busyItself = (e: unknown): boolean => e instanceof CliError && REACH.get(e)?.reach !== "maybe" && (askedS(e) !== null || e.code === "rate_limited" ||
  (e.code === "server" && /^RightNow (is busy|answered (408|5\d\d)\.)/.test(e.message)));

/**
 * The pause of a wait after a try that did not get through, in ms: its own (`own`, in ms) or the one RightNow named, whichever
 * is longer, each spread (spreadMs). Many computers wait at the same time, and a rhythm they all kept would bring them all back
 * together. A pause that RightNow named is never made shorter. What a wait does while RightNow answers stays exact: this is
 * for a failure alone.
 */
export const pauseAfter = (e: unknown, own: number): number => {
  const asked = askedS(e);
  return Math.max(own > 0 ? spreadMs(own / 1000, false) : 0, asked === null ? 0 : spreadMs(asked, true));
};

/** A wait's own pause after its nth failure in a row (from 1): 5 s, then twice as long each time, a minute at most. */
export const doubled = (n: number): number => Math.min(60_000, 5_000 * 2 ** Math.min(n - 1, 10));

// Tests can advance just the backoff of their own requests, including nested calls from a command.
const retrySleep = new AsyncLocalStorage<typeof pause>();
export function withRetrySleep<T>(work: () => Promise<T>, sleep = pause): Promise<T> {
  return retrySleep.run(sleep, work);
}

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

/**
 * Retry-After in whole seconds, from a number or an HTTP date. Ordinary requests report up to a day.
 */
export function retryAfterS(raw: string | null, most = RETRY_MOST_S): number | null {
  if (raw === null) return null;
  const v = raw.trim();
  if (/^[A-Za-z]{3}, [0-9]{2} [A-Za-z]{3} [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/.test(v)) {
    const at = Date.parse(v);
    if (Number.isNaN(at)) return null;
    const s = Math.ceil((at - Date.now()) / 1000);
    return s > 0 ? Math.min(most, s) : null;
  }
  const n = Number(v);
  return v !== "" && Number.isFinite(n) && n > 0 ? Math.min(most, Math.ceil(n)) : null;
}

/**
 * Why a call got no answer, or no answer whole, as error.data.cause on network: a closed word. The first six are read
 * from the runtime's own error. `offline` is a connection never made while this computer itself says there is no network
 * for this command (noNetwork). `proxy` is a refusal by a proxy or a firewall on the way (onTheWay), and `answer_lost` a
 * call that changes something whose answer began and was cut off: RightNow got the request.
 */
const NET_CAUSES = ["timeout", "tls", "redirect", "refused", "dns", "reset", "proxy", "answer_lost", "offline"] as const;
export type NetCause = (typeof NET_CAUSES)[number];
/**
 * Something on the way answered in RightNow's place: a hotel's or a train's own page shows itself to an https address as
 * another certificate, as a redirect or as a refusal. One call ends on it, since the person has something to do. A wait that
 * RightNow answered before takes it for a lost connection for so long: people move between networks, and their run goes on.
 */
export const inTheWay = (e: unknown): boolean => e instanceof CliError && e.exit === "network" && e.retry !== false && ["tls", "redirect", "proxy"].includes(String(e.data?.cause));
export const IN_THE_WAY_MS = 3_600_000;
export const IN_THE_WAY = "This network answers in RightNow's place, as one does that wants its own sign-in first.";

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
  // Bun's name for a handshake that was cut before any certificate was judged: a server that starts again, a line that is
  // gone. A certificate that is wrong has a name of its own, and nothing is trusted by trying again.
  if (code === "UNKNOWN_CERTIFICATE_VERIFICATION_ERROR") return "reset";
  if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) return "tls";
  return "reset";
}

/** A closed space that says of itself, for as long as it stands, that it gives its commands no network (Codex). */
const closedOff = (): boolean => process.env.CODEX_SANDBOX_NETWORK_DISABLED === "1";

/** A single refused connection or unknown host proves nothing about other addresses.
 * Use only local evidence here. Never send a test request or record interface details. */
function noNetwork(base: string): boolean {
  if (isLoopback(new URL(base).hostname)) return false;
  if (closedOff()) return true;
  // Then it is the proxy that did not answer, and its own words name it.
  if (throughProxy(new URL(base).hostname)) return false;
  try {
    const links = Object.values(networkInterfaces()).flat();
    return links.length > 0 && links.every(link => link?.internal);
  } catch {
    return false;
  }
}

/**
 * Whether the runtime's error says that no connection was made at all, so nothing was sent. A line that broke, or a
 * network that went away, can also end a request that RightNow already has: that is told of a read alone. A refusal of
 * the system itself counts for every call in a closed space (closedOff), where no request ever left.
 */
export function neverSent(cause: NetCause, e: unknown, method: string): boolean {
  if (cause === "refused" || cause === "dns") return true;
  const code = String((e as NodeJS.ErrnoException | null)?.code);
  return cause === "reset" && (code === "FailedToOpenSocket" ||
    ((closedOff() || method === "GET") && ["EACCES", "EPERM"].includes(code)) ||
    (method === "GET" && ["ENETDOWN", "ENETUNREACH", "EHOSTUNREACH"].includes(code)));
}

/**
 * The addresses that heard this process, or may have. The runtime keeps the connection of an answer and uses it again: a request can
 * leave on it, and where it breaks, the runtime opens a new one by itself. So "no connection could be opened" is no proof there any more.
 * Nor is it behind a change that may have arrived: the next try of the same one speaks for both.
 */
const heardBefore = new Set<string>();
/** Said of a change where no connection was ever opened to that address. */
const NOTHING_SENT = "Nothing was sent.";

/** The look at this network, as a person types it: the first thing under "RightNow is not reached". */
const LOOK = "Run: rightnow doctor --network";
/** Whether the call to RightNow really went through the proxy that this shell names. */
const proxyUsed = (): boolean => { try { return throughProxy(new URL(apiBase()).hostname); } catch { return false; } };

/** Whole seconds, at least one, of a time waited. */
const seconds = (ms: number): number => Math.max(1, Math.round(ms / 1000));

/**
 * RightNow not reached, with why when the call knows it (error.data.cause). A call its caller stopped carries no cause:
 * nothing failed on the way. `waitedMs` is how long the call waited in all: every try and the pauses between them.
 */
export function unreachable(cause?: NetCause, waitedMs = 30_000): CliError {
  const data = cause ? { data: { cause } } : {};
  switch (cause) {
    case "offline":
      return blockedHere("network");
    case "timeout":
      return Object.assign(new CliError("network", `RightNow did not answer within ${seconds(waitedMs)} s.`, "network", "Run the same command again in a minute.", data),
        { title: `RightNow did not answer within ${seconds(waitedMs)} s. ${LOOK}`, person: "Or run the same line again in a minute." });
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
    default: {
      // A browser can use the system's proxy while this CLI reads the environment alone. The value is never printed: it can hold a password.
      const proxied = proxyUsed(), why = proxied ? "HTTPS_PROXY is set. Is that proxy running?" : "If this network needs a proxy, set HTTPS_PROXY.";
      return Object.assign(new CliError("network", "Could not reach RightNow.", "network", `Ask the person: "${why}" Only they change it.`, data),
        { title: `Can't reach RightNow${proxied ? " through your HTTPS_PROXY" : ""}. ${LOOK}`, person: proxied ? "Is that proxy running?" : why });
    }
  }
}

/** A large answer whose body stopped coming: its headers came in time, then nothing more of it for `idleMs`. */
function stalledAnswer(idleMs: number): CliError {
  return new CliError("network", `RightNow's answer stopped arriving: nothing more of it came for ${Math.max(1, Math.round(idleMs / 1000))} s.`, "network",
    "Run the same command again in a minute.", { data: { cause: "timeout" } });
}

/** Thrown inside bodyWhileComing when nothing came for its idle time: the call names it as stalledAnswer. */
class Stalled extends Error {}

/**
 * A large answer's body (Call.large), read as long as it keeps coming. The headers are in, so the call's own time limit
 * ends (`headersIn`) and `limit`, the controller that stops the request, is set off only when nothing comes for
 * `idleMs`. A body past `maxBytes` is refused before it is held whole.
 */
async function bodyWhileComing(res: Response, large: { idleMs: number; maxBytes: number }, limit: AbortController, headersIn: () => void): Promise<Uint8Array> {
  headersIn();
  let stalled = false;
  const idle = () =>
    setTimeout(() => {
      stalled = true;
      limit.abort();
    }, large.idleMs);
  let timer = idle();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    if (res.body) {
      for await (const part of res.body) {
        clearTimeout(timer);
        timer = idle();
        size += part.length;
        if (size > large.maxBytes) {
          limit.abort();
          throw new CliError("server", "RightNow's answer is larger than this CLI reads.", "network", againInAMinute());
        }
        parts.push(part);
      }
    }
  } catch (e) {
    if (e instanceof CliError) throw e;
    throw stalled ? new Stalled() : e;
  } finally {
    clearTimeout(timer);
  }
  return Buffer.concat(parts);
}

/**
 * A call that changes something whose request may have reached RightNow with no answer back whole: its answer began and
 * was cut off (answer_lost), it got no answer in time, or its connection broke once the request may have left. It never
 * says nothing was done, and the step after it reads first when the same call again could do it twice (afterMaybe).
 */
function lostAnswer(c: Call, cause: NetCause, waitedMs: number): CliError {
  const message = cause === "answer_lost"
    ? "RightNow got the request, but its answer was cut off."
    : cause === "timeout"
      ? `RightNow did not answer within ${seconds(waitedMs)} s, and the request may have reached it.`
      : "The connection to RightNow broke, and the request may have reached it.";
  return new CliError("network", message, "network", afterMaybe(c), { data: { cause } });
}

/** What stands on a person's screen while RightNow is busy and a request waits to go again. It gives back what takes it away. */
let shows: (() => () => void) | null = null;
/** Set inside hearsBusy: such a command waits longer for a busy RightNow. */
const patient = new AsyncLocalStorage<true>();
/** A command whose person hears of such a wait while it lasts. Null: nobody does, and the end says it. */
export async function hearsBusy<T>(line: typeof shows, does: () => Promise<T>): Promise<T> {
  const before = shows;
  shows = line;
  try { return await patient.run(true, does); } finally { shows = before; }
}

/** A 503 that named no wait, once its tries are spent: RightNow is busy, and no number of seconds is made up for it. */
const busy = () => new CliError("server", "RightNow is busy.", "network", "Nothing was done. Wait a minute, then run the same command again.");

/** A wait as a person reads it, wherever one is named. */
export const waitWords = (s: number): string => s > 7200 ? `about ${Math.ceil(s / 3600)} hours` : s > 120 ? `about ${Math.ceil(s / 60)} minutes` : `${s} s`;
const waitHint = (s: number) => `Nothing was done. Wait ${waitWords(s)}, then run the same command again.`;

/**
 * A 429 or 503 the call does not wait out by itself: nothing was done, and the wait RightNow asked for (`s`, already
 * parsed and bounded) goes to the agent as error.data.retry_after_s, beside the closed data the answer carried.
 */
function askedToWait(status: 429 | 503, s: number, data?: Record<string, unknown>): CliError {
  const words = status === 429 ? "Too many requests. RightNow asked this machine to wait." : "RightNow is busy and asked this machine to wait.";
  return new CliError(status === 429 ? "rate_limited" : "server", words, "network", waitHint(s), { data: { ...data, retry_after_s: s } });
}

/** A body read as JSON, or null when it is not JSON or did not arrive. */
async function jsonOf(res: Response): Promise<unknown> {
  try {
    return JSON.parse(await res.text());
  } catch {
    return null;
  }
}

/**
 * When one MCP tool call must have answered, in Date.now() ms: the server sets it for everything the call runs
 * (byDeadline, from the call's own cap), so the call ends with a coded error before a host that stops calls after a
 * minute cuts it off with none. A request made as the signed-in workspace (it carries a token) meets it: a read's time
 * is cut to what is left, and no request is tried again once its pause and a short try no longer fit. A request that
 * changes something keeps its own time, since one cut halfway may have been done. The sign-in's own steps keep their
 * bounds: those with no token (a refresh, a code poll) never meet it, since a refresh cut halfway could lose the pair
 * RightNow just rotated, and those with one say so (Call.signInStep).
 */
const callDeadline = new AsyncLocalStorage<{ end: number; stop?: AbortSignal }>();

/** Access and session timestamps can include fractional seconds. Keep the validated UTC day. */
export function signInTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return utcTime(value.replace(/(T\d\d:\d\d:\d\d)\.\d{1,9}Z$/, "$1Z")) ? value : null;
}

/** Keep only the session end for the current command. The saved access expiry can be much earlier. */
export const sessionDates = new AsyncLocalStorage<{ session_expires_utc?: string | null }>();

/** The shortest try a look is given near the end of its wait, even one already reached: it never goes out with no time. */
const MIN_TRY_MS = 5_000;
/** The whole ordinary read, including pauses. Leave room inside 45 s for the 4 s status check and the reply. */
const READ_MS = 38_000;

/**
 * Run `work` as one MCP call that must answer by `end` (Date.now() ms): every request it makes meets that deadline.
 * `stop`, given for a call that only reads, ends its reads at once, one with no signal of its own too. The sign-in's own
 * steps carry no token or say so, and are never cut.
 */
export function byDeadline<T>(end: number, work: () => Promise<T>, stop?: AbortSignal): Promise<T> {
  return callDeadline.run({ end, stop }, work);
}

const onlyThese = new AsyncLocalStorage<RegExp>();
/**
 * Run `work` with a closed list of what it may ask the service for, as "METHOD /path". Everything goes out through the one
 * place below, so a step that is not on the list never leaves this computer, whichever command came to ask for it.
 */
export function onlyRoutes<T>(allowed: RegExp, work: () => Promise<T>): Promise<T> {
  return onlyThese.run(allowed, work);
}
/** Held before each request, a download of a file too. `what`: the method and the path, or the whole address of another host. */
export function holdRoute(what: string): void {
  const allowed = onlyThese.getStore();
  if (allowed && !allowed.test(what)) throw new CliError("start_refused", "This step does more than this command may do.", "refused", "Nothing was sent.", { data: { reason: "not_this_command" }, retry: false });
}

export function call<T>(base: string, c: Call): Promise<Answer<T>> {
  const early = c.early?.take(base, c);
  return early ? takes<T>(base, c, early) : timed(() => send<T>(base, c));
}
/** The caller's own guard still stands before the answer of a read that left early. */
async function takes<T>(base: string, c: Call, early: Promise<Answer<unknown> | null>): Promise<Answer<T>> {
  // A question of one single try that did not get through went on a connection of its own. Its old place has an open one: that is its try.
  const answer = c.retry === false ? early.catch((e: unknown) => { if (e instanceof CliError && e.code === "network") return null; throw e; }) : early;
  answer.catch(() => {});
  c.beforeSend?.();
  return await answer as Answer<T> | null ?? await timed(() => send<T>(base, c));
}

async function send<T>(base: string, c: Call, attempt = 0, slept = 0, started = monoOf(realClock)()): Promise<Answer<T>> {
  const sleep = retrySleep.getStore() ?? pause;
  // Inside an MCP call (byDeadline): a read gets the time left, and a try again comes only while one still fits. A
  // request whose caller hands it a stop (a wait's read) keeps its tries: that caller ends it in time and names the step
  // after it. A read whose caller hands it none ends with the call's own stop.
  holdRoute(`${c.method} ${c.path}`);
  const bound = c.token !== undefined && c.signInStep !== true ? callDeadline.getStore() : undefined, end = bound?.end;
  const asker = c.signal ?? (c.method === "GET" ? bound?.stop : undefined), signal = asker && c.takenBack ? AbortSignal.any([asker, c.takenBack]) : asker ?? c.takenBack;
  if (signal?.aborted) throw unreachable();
  const waited = () => monoOf(realClock)() - started;
  const ordinary = c.method === "GET" && c.timeoutMs === undefined && !c.large && !c.signInStep;
  const remaining = () => ordinary ? READ_MS - waited() : Infinity;
  if (remaining() <= 0) throw unreachable("timeout", waited());
  const callMs = end !== undefined && c.method === "GET" ? Math.max(MIN_TRY_MS, end - Date.now()) : Infinity;
  const room = (pauseMs: number): boolean => remaining() - pauseMs >= MIN_TRY_MS &&
    (end === undefined || c.signal !== undefined || end - Date.now() - pauseMs >= MIN_TRY_MS);
  const mark = (e: CliError, reach: Reach): CliError => (REACH.set(e, { reach, path: c.path }), e);
  const change = runWrite(c.method, c.path);
  const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: "application/json" };
  if (c.token) headers.Authorization = `Bearer ${c.token}`;
  // Only our own key shape goes out: anything else is dropped, so no value a caller built up reaches the header.
  if (c.idempotencyKey !== undefined && /^[A-Za-z0-9_-]{1,64}$/.test(c.idempotencyKey)) headers["Idempotency-Key"] = c.idempotencyKey;
  if (c.ownGrant !== undefined && /^[A-Za-z0-9_-]{20,128}$/.test(c.ownGrant)) headers["rightnow-own-grant"] = c.ownGrant;
  let body: string | undefined;
  if (c.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(c.body);
  }
  // An order keeps its whole time: cut short, nobody could say whether it was placed.
  const left = c.idempotencyKey === undefined ? c.retryWindow?.left?.() : undefined;
  const timeoutMs = Math.min(c.timeoutMs ?? DEFAULT_TIMEOUT_MS, callMs, Math.max(1, Math.ceil(remaining())), left === undefined ? Infinity : Math.max(MIN_TRY_MS, Math.ceil(left)));
  // A large answer's time limit ends once its headers are in (bodyWhileComing), so it is a timer of its own; it never
  // keeps the process up by itself.
  const limit = c.large ? new AbortController() : null;
  const deadline = limit ? setTimeout(() => limit.abort(), timeoutMs) : undefined;
  (deadline as { unref?: () => void } | undefined)?.unref?.();
  const timeout = limit?.signal ?? AbortSignal.timeout(timeoutMs);
  // A try again of a GET, after its own spread pause.
  const again = async (): Promise<Answer<T>> => {
    c.goesAgain?.();
    await sleep(spreadMs(2 ** attempt, false), signal);
    return send(base, c, attempt + 1, slept + 2 ** attempt, started);
  };
  // An answer that did not reach this machine whole: a GET is read again, 1 s then 2 s later; one that got no answer in
  // time only once; one stopped by a certificate check or a redirect never, as the same call meets the same wall, and
  // neither is one its caller asks once (retry:false).
  // Anything else is not sent again, so a POST the server may have taken is never sent twice. A change that may have
  // reached RightNow says so (lostAnswer), with cause answer_lost once its answer began (`begun`). A call its caller
  // stopped tries no more and names no cause. `last` is the words once no try is left, when the cause has its own (a
  // large answer that stopped arriving).
  // `unsent`: no connection was ever opened, so a change is told as not sent.
  const notReached = async (cause: NetCause, begun: boolean, last?: CliError, unsent = false): Promise<Answer<T>> => {
    clearTimeout(deadline);
    if (signal?.aborted) throw unreachable();
    const tries = (cause === "offline" && closedOff()) || cause === "tls" || cause === "redirect" ? 0 : cause === "timeout" ? 1 : 2;
    if (c.method === "GET" && c.retry !== false && attempt < tries && room(1500 * 2 ** attempt)) return again();
    if (c.method !== "GET" && !unsent && (begun || cause === "timeout" || cause === "reset")) {
      const why = begun ? "answer_lost" : cause;
      throw mark(change ? uncertainChange(c.path, null, why) : lostAnswer(c, why, waited()), "maybe");
    }
    const failure = last ?? unreachable(cause, waited());
    const problem = !begun && cause !== "offline" && networkProblem(new URL(base));
    if (problem) Object.assign(failure, { title: undefined, person: problem,
      hint: `Stop and tell the person. ${problem} Never change these settings yourself.` });
    if (c.method !== "GET" && unsent) Object.assign(failure, { hint: `${NOTHING_SENT} ${failure.hint}`, person: `${NOTHING_SENT} ${(failure as { person?: string }).person ?? failure.hint}` });
    throw failure;
  };
  let res: Response;
  // Outside the try, so its refusal is the call's own answer and never read as a broken connection. Nothing awaits
  // between it and the send.
  c.beforeSend?.();
  const watch = c.method === "GET" ? watching.getStore() : undefined;
  if (watch) {
    const left = watch.until - watch.tick();
    if (left > 0) throw askedToWait(watch.status, secondsLeft(left));
  }
  if (c.offline?.()) return notReached("offline", false);
  try {
    // verbose false on every request rightnow sends: BUN_CONFIG_VERBOSE_FETCH in the person's shell would otherwise print
    // it whole on stderr (with curl, the bearer token and a body's refresh token or device code), where an agent's
    // transcript keeps it, and --json stderr would stop being JSON lines.
    res = await fetch(base + c.path, { method: c.method, headers, body, redirect: "error", signal: signal ? AbortSignal.any([timeout, signal]) : timeout, verbose: false });
  } catch (e) {
    const cause = causeOf(e, timeout);
    const none = neverSent(cause, e, c.method);
    if (!none && c.method !== "GET") heardBefore.add(base);
    return notReached(none && noNetwork(base) ? "offline" : cause, false, undefined, none && !heardBefore.has(base));
  }
  heardBefore.add(base);
  // The wait asked for: a whole number of seconds the CLI parsed and bounded itself, never the server's text.
  const asked = retryAfterS(res.headers.get("Retry-After"), watch ? Number.MAX_SAFE_INTEGER : RETRY_MOST_S);
  c.received?.(res.status, asked);
  const s = asked ?? 2 ** attempt;
  // Respect the complete server pause. A suspended laptop can wake well after
  // that pause, so check the caller's window again before reusing the key.
  const retrySignal = c.retryWindow?.signal ?? signal;
  if (res.status === 429 || res.status === 503) c.retryWindow?.response?.(res.status);
  const fits = (ms: number) => !c.retryWindow?.signal?.aborted && (c.retryWindow?.left?.() ?? Infinity) > ms;
  // An order and a change of a run keep the short wait: each of their tries can be the one that was taken.
  const long = res.status === 503 && patient.getStore() === true && !change && !(c.method === "POST" && c.path === "/optimizations");
  const canWait = c.retry !== false && attempt < (long ? BUSY_TRIES : 3) && slept + s <= (long ? BUSY_WAIT_S : MAX_WAIT_S) && !signal?.aborted && room(1500 * s) && fits(1500 * s);
  if (watch && asked !== null && (res.status === 429 || res.status >= 500)) {
    const until = watch.tick() + asked * 1000;
    if (until > watch.until) {
      watch.until = until;
      watch.status = res.status === 429 ? 429 : 503;
    }
    if (!canWait || !RETRYABLE.has(res.status)) {
      await res.body?.cancel().catch(() => {});
      throw mark(askedToWait(watch.status, secondsLeft(watch.until - watch.tick())), "answered");
    }
  }
  if (res.status === 503 && (change || (c.method === "POST" && c.path === "/optimizations"))) {
    // The site's own 503 can arrive after a write was accepted. A later refusal or
    // cancellation cannot say what happened to that first attempt. Keep its identity.
    await res.body?.cancel().catch(() => {});
    let wait = asked;
    if (canWait && headers["Idempotency-Key"]) {
      try {
        await answeredPause(sleep(spreadMs(s, asked !== null), retrySignal));
        if (fits(0)) return await send<T>(base, c, attempt + 1, slept + s, started);
      } catch (e) {
        // This explicit answer means the service takes no terminal orders. The
        // original Start handler still validates the page and checks the request.
        if (!change && e instanceof CliError && e.code === "start_open" && answeredNo(e, c.path)) throw e;
        if (mayHaveReached(e, c.path) && (!change || (e instanceof CliError && e.code === "answer_lost"))) throw e;
        if (e instanceof CliError && typeof e.data?.retry_after_s === "number") wait = e.data.retry_after_s;
        else if (!signal?.aborted) wait = null;
      }
    }
    if (change) throw mark(uncertainChange(c.path, wait), "maybe");
    throw mark(new CliError("server", "RightNow could not confirm whether the run was recorded.", "network",
      "Confirm the original workspace and run ID. Do not submit again.",
      wait === null ? {} : { data: { retry_after_s: wait } }), "maybe");
  }
  // retry:false skips the whole block: even a 429/503 comes back at once (the caller falls back or fails on it).
  if (c.retry !== false && (c.method === "POST" ? RETRYABLE_POST : RETRYABLE).has(res.status)) {
    // A POST with no key is sent again on a 503 only when RightNow wrote it: a proxy's own 503 may come after it passed
    // the request on, so the request may have reached RightNow, and it is never sent twice.
    if (c.method === "POST" && res.status === 503 && c.idempotencyKey === undefined && !rightNowsError(await jsonOf(res))) {
      throw mark(new CliError("server", "Something on the way answered in RightNow's place, so the request may have reached RightNow.", "network", afterMaybe(c)), "maybe");
    }
    if (canWait) {
      c.goesAgain?.();
      await res.body?.cancel().catch(() => {});
      const away = res.status === 503 ? shows?.() : undefined;
      try { await answeredPause(sleep(spreadMs(s, asked !== null), retrySignal)); } finally { away?.(); }
      if (fits(0)) return send(base, c, attempt + 1, slept + s, started);
    }
    if (res.status === 429 || res.status === 503) {
      // A keyed POST was sent again on any 503. The last one, when RightNow did not write it, came from something on the
      // way that may have passed the request on: never "nothing was done". The same key again gets the first answer. A
      // POST with no key got here only on a 503 RightNow wrote (its body was read above): busy, nothing done.
      if (c.method === "POST" && res.status === 503 && c.idempotencyKey !== undefined && !rightNowsError(await jsonOf(res))) {
        throw mark(new CliError("server", "Something on the way answered in RightNow's place, so the request may have reached RightNow.", "network", afterMaybe(c)), "maybe");
      }
      await res.body?.cancel().catch(() => {});
      // A rate limit refused this attempt. Cancellation stops the pause too.
      // An earlier ambiguous 503 still wins in the outer handler above.
      if (res.status === 429 && c.retryWindow?.signal?.aborted) {
        throw mark(new CliError("call_cancelled", "Stopped waiting before another attempt.", "stopped",
          ERRORS.call_cancelled.next, { retry: false }), "answered");
      }
      // A 429 or 503 that named no wait hands on none: the backoff's own seconds were never RightNow's to ask.
      if (asked === null) throw mark(res.status === 503 ? busy() : toError(429, null), "answered");
      throw mark(askedToWait(res.status, watch ? secondsLeft(watch.until - watch.tick()) : asked), "answered");
    }
  }
  // The body comes after the headers, under the same timeout and stop: a connection that drops, or a time that runs
  // out, while it arrives is an answer that did not reach this machine, never a fault inside the CLI. A large answer's
  // body may take as long as it keeps coming, and one that stops coming says so in words of its own.
  let text: string;
  try {
    const bytes = limit && c.large ? await bodyWhileComing(res, c.large, limit, () => clearTimeout(deadline)) : null;
    if (bytes && c.raw && res.ok) return { status: res.status, body: bytes as T, headers: res.headers };
    // As Response.text() reads it: UTF-8, with a byte order mark left out.
    text = bytes ? new TextDecoder().decode(bytes) : await res.text();
  } catch (e) {
    if (e instanceof CliError) throw e;
    if (e instanceof Stalled && !signal?.aborted) return notReached("timeout", true, stalledAnswer(c.large?.idleMs ?? 30_000));
    return notReached(causeOf(e, timeout), true);
  } finally {
    clearTimeout(deadline);
  }
  let parsed: unknown = null;
  let json = true;
  if (text !== "") {
    try {
      parsed = JSON.parse(text);
    } catch {
      json = false;
    }
  }
  hearWay(c.method, c.path, parsed);
  if (res.ok) {
    // Every route a GET reads answers a JSON object. JSON that is not one, or no body at all (an empty 200 a middlebox
    // made), did not come whole: it is read again, as a body cut off, and past that it is not complete. A body that is not
    // JSON at all ends below at once, as before.
    if (c.method === "GET" && json && (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))) {
      if (c.retry !== false && attempt < 2 && !signal?.aborted && room(1500 * 2 ** attempt)) return again();
      throw new UnreadReply("object", "RightNow's answer was not complete.", againInAMinute());
    }
    // A 2xx alone is not a verification receipt. Leave future verdict words to the
    // report reader, but never store a missing verdict as a confirmed upload.
    if (change === "verify") {
      const verdict = (parsed as { verdict?: unknown } | null)?.verdict;
      if (typeof verdict !== "string" || !verdict.trim()) throw mark(uncertainChange(c.path, asked), "maybe");
    }
    // A change answered with a success that is not JSON may have been done: its caller says so.
    if (!json) throw mark(new UnreadReply("json", "RightNow's answer was not JSON.", /^\s*</.test(text) ? PAGE_IN_FRONT : againInAMinute()), c.method === "GET" ? "answered" : "maybe");
    checkRunIdentity(c, parsed);
    const dates = sessionDates.getStore();
    if (dates && (c.path === "/me" || c.path === "/token")) {
      const fields = parsed as Record<string, unknown> | null;
      const end = fields?.session_expires_utc ?? fields?.sign_in_expires_utc ?? fields?.refresh_expires_utc;
      // A new sign-in supersedes a previous workspace read. An end that cannot be read stays named, as an empty word.
      if (c.path === "/token" || end != null || fields?.session_expires_utc === null) dates.session_expires_utc = end == null ? null : signInTime(end) ?? "";
    }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }
  // A proxy's or a firewall's refusal is never read as RightNow's (a refused sign-in, a scope, a refusal), whether the
  // caller reads that status itself or not: nothing reached RightNow.
  const way = refusedOnTheWay(res, parsed);
  if (way) throw way;
  if (c.pass?.includes(res.status)) return { status: res.status, body: parsed as T, headers: res.headers };
  const e = toError(res.status, parsed, c.path, c.method, c.body);
  if (change && res.status >= 500) throw mark(uncertainChange(c.path, asked), "maybe");
  // Run writes above keep their uncertainty. The remaining routes keep their own refusal rules.
  const reach: Reach = c.method !== "GET" && res.status >= 500 && !(res.status === 503 && rightNowsError(parsed)) ? "maybe" : "answered";
  // A kit's route that refuses this sign-in while GET /me still answers it: the sign-in works, and only the kits are
  // closed to it. A sign-out the same /me shows (its own 401) stays signed_out, and a refresh still runs on token_expired.
  if (res.status === 401 && e.code === "signed_out" && c.token !== undefined && kitRoute(c) && !signal?.aborted && (await stillSignedIn(base, c.token))) throw mark(kitAccessEnded(), reach);
  // Only a call that is never retried (retry:false, the stop) gets here on a 429 or 503: it still hands on the wait
  // Retry-After asked for, as a retried call does once it stops. A stop's 503 that names a wait is RightNow busy
  // (stop_busy), and one that names none stays stop_not_open.
  if (res.status === 503 && e.code === "stop_not_open" && asked !== null) throw mark(stopBusy(runOf(c.path), asked), reach);
  if (asked !== null && ((res.status === 429 && e.code === "rate_limited") || (res.status === 503 && e.code === "server"))) throw mark(askedToWait(res.status, asked, e.data), reach);
  throw mark(e, reach);
}

/** Whether GET /me, with `token`, answers 200: one try, and any failure reads as no. */
async function stillSignedIn(base: string, token: string): Promise<boolean> {
  try {
    return (await call<unknown>(base, { method: "GET", path: "/me", token, timeoutMs: 10_000, retry: false })).status === 200;
  } catch {
    return false;
  }
}
