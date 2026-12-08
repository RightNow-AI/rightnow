import { call, isLoopback, requestClosed } from "../api/client.ts";
import { SIGN_IN_HINT } from "../core/codes.ts";
import { CliError, tellPerson } from "../core/errors.ts";
import { barePage, signIn, SITE_ORIGIN } from "../core/human.ts";
import { nextStep } from "../core/output.ts";
import { CLIENT_ID, holdStops, REQUEST_SCOPE, revokeReplaced, saveIssued, SIGN_IN_AGAIN, toCredentials, type Env } from "./session.ts";
import { store, type Credentials, type DevicePending, type Pending } from "./store.ts";

/**
 * Sign-in from a machine with no browser: the OAuth 2.0 Device Authorization Grant (RFC 8628). The CLI shows a short
 * code and a RightNow page; the person approves it in a signed-in browser anywhere. The code waits in a private file,
 * so a coding agent can show it, return, and call `login` again to finish. The approval page names the terminal by the
 * person's --label, else by defaultLabel: closed facts only, never the host name, the user name or a path.
 */

export const LABEL = /^[A-Za-z0-9 ._-]{1,64}$/;

const OS_WORD: Record<string, string> = { linux: "linux", darwin: "macos", win32: "windows" };

/** Whether a CI run drives this terminal, from the variables CI services set; a value of 0 or false reads as no. */
export function inCi(env: Env = process.env): boolean {
  const ci = env.CI?.trim().toLowerCase();
  return (ci !== undefined && ci !== "" && ci !== "0" && ci !== "false") || env.GITHUB_ACTIONS === "true" || env.GITLAB_CI === "true" || env.BUILDKITE === "true";
}

/**
 * The name the approval page shows when the person gives no --label: the OS family, the CPU and whether a CI run drives
 * it, each from a closed list, such as "rightnow linux x64 ci". The User-Agent already names the first two.
 */
export function defaultLabel(platform: string = process.platform, arch: string = process.arch, env: Env = process.env): string {
  const cpu = arch === "x64" || arch === "arm64" ? arch : "other";
  return `rightnow ${OS_WORD[platform] ?? "other"} ${cpu}${inCi(env) ? " ci" : ""}`;
}
const USER_CODE = /^[A-Z0-9]{4,8}(-[A-Z0-9]{4,8})?$/;
const DEVICE_CODE = /^[\x21-\x7e]{8,512}$/;

function bad(): CliError {
  return new CliError("server", "The server's sign-in answer was not complete.", "network", SIGN_IN_AGAIN);
}

/** The page shown to the person must be on RightNow's own site, exactly (or on this machine, for a self-test). */
function page(u: unknown, base: string): string {
  if (typeof u !== "string" || u.length > 300) throw bad();
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw bad();
  }
  if (url.username || url.password) throw bad();
  if (url.origin === SITE_ORIGIN) return url.href;
  const b = new URL(base);
  if (isLoopback(b.hostname) && url.origin === b.origin) return url.href;
  // Asking again asks the same server: a person looks at it first.
  throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", tellPerson(null));
}

/**
 * The page the person types the code on (verification_uri): one on the site (page) that is bare, with no query, no
 * fragment and never the code in it (barePage). Only verification_uri_complete may carry the code, and it is never shown.
 */
function codePage(u: unknown, base: string, code: string): string {
  const href = page(u, base);
  if (!barePage(href, code)) throw bad();
  return href;
}

/** The two scopes a sign-in may ask for: read and pull (`optimizations`), or that and asking for an order. */
export const PLAIN_SCOPE = "optimizations";
export type SignInScope = typeof PLAIN_SCOPE | typeof REQUEST_SCOPE;
const scopeOf = (p: Pending): SignInScope | null => (p.scope === undefined ? PLAIN_SCOPE : p.scope === PLAIN_SCOPE || p.scope === REQUEST_SCOPE ? p.scope : null);

export interface Started {
  pending: DevicePending;
  fresh: boolean;
}

/**
 * A saved code, checked again as a fresh answer is checked: the file may come from an older CLI (2.0.0 took any
 * rightnowai.co host) or from anyone who can write the config folder. Null when any member fails. A browser record is
 * not a device code: null here (the login command reads it before it chooses a method).
 */
function recheck(prior: Pending, base: string): DevicePending | null {
  if ("method" in prior) return null;
  try {
    if (typeof prior.device_code !== "string" || !DEVICE_CODE.test(prior.device_code)) return null;
    if (typeof prior.user_code !== "string" || !USER_CODE.test(prior.user_code)) return null;
    if (typeof prior.interval !== "number" || !(prior.interval > 0) || prior.interval > 60) return null;
    if (typeof prior.expires_utc !== "string" || !Number.isFinite(Date.parse(prior.expires_utc))) return null;
    const scope = scopeOf(prior);
    if (scope === null) return null;
    const complete = prior.verification_uri_complete;
    return {
      api: base,
      device_code: prior.device_code,
      user_code: prior.user_code,
      verification_uri: codePage(prior.verification_uri, base, prior.user_code),
      verification_uri_complete: complete === undefined || complete === null ? null : page(complete, base),
      interval: prior.interval,
      expires_utc: prior.expires_utc,
      scope,
      ...(prior.why === "device_flag" || prior.why === "no_browser" || prior.why === "fallback" ? { why: prior.why } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * The device code this machine already waits on for `base` and `scope`, while it has more than 15 s left: the next
 * login picks it up. A saved code that fails its checks (a page off RightNow's own site among them) is deleted, never
 * shown. A code for the other scope is left as it is, and a new sign-in replaces it. A browser record is left as it
 * is: the login command reads it first and waits on the browser sign-in instead.
 */
export function pendingHere(base: string, env: Env, now = Date.now(), scope: SignInScope = PLAIN_SCOPE): DevicePending | null {
  const prior = store.readPending(env);
  if (typeof prior !== "object" || prior === null || prior.api !== base) return null;
  // A browser sign-in's record is never this function's to clear: a keeper may be holding its page open right now.
  if ("method" in prior) return null;
  const ok = recheck(prior, base);
  if (ok === null) {
    store.clearPending(env);
    return null;
  }
  return ok.scope === scope && Date.parse(ok.expires_utc) - now > 15_000 ? ok : null;
}

/**
 * The device code for this sign-in: the one this machine already waits on (pendingHere), else a new one. A code picked
 * up by --device (the wait handed on for that very code) keeps the why it was made with, so its answer reads the same
 * on every wait; any other call names its own.
 */
export async function start(base: string, env: Env, label: string | undefined, now = Date.now(), scope: SignInScope = PLAIN_SCOPE, why?: "device_flag" | "no_browser" | "fallback"): Promise<Started> {
  const prior = pendingHere(base, env, now, scope);
  const kept = prior === null ? undefined : why === "device_flag" ? (prior.why ?? why) : (why ?? prior.why);
  if (prior) {
    const pending: DevicePending = { ...prior, ...(kept !== undefined ? { why: kept } : {}) };
    // The record says why too, so the next wait on this code reads the same (a code an older CLI saved as no_browser,
    // shown now because the browser could not start, is a fallback from here on).
    if (kept !== prior.why) store.writePending(pending, env);
    return { pending, fresh: false };
  }
  if (label !== undefined && !LABEL.test(label)) throw new CliError("usage", "--label takes letters, numbers, spaces, dots, dashes and underscores, at most 64.", "usage");
  const r = await call<Record<string, unknown>>(base, {
    method: "POST",
    path: "/device/code",
    body: { client_id: CLIENT_ID, scope, device_label: label ?? defaultLabel(process.platform, process.arch, env) },
    // A sign-in that may ask for an order is refused (invalid_scope) while RightNow takes none from a terminal.
    ...(scope === REQUEST_SCOPE ? { pass: [400] } : {}),
  });
  if (r.status === 400) {
    const e = r.body?.error;
    const code = typeof e === "string" ? e : typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "";
    if (code === "invalid_scope") throw requestClosed();
    throw new CliError("server", "The server refused the sign-in.", "network", SIGN_IN_AGAIN);
  }
  const a = r.body ?? {};
  if (typeof a.device_code !== "string" || !DEVICE_CODE.test(a.device_code)) throw bad();
  if (typeof a.user_code !== "string" || !USER_CODE.test(a.user_code)) throw bad();
  if (typeof a.expires_in !== "number" || !(a.expires_in > 0) || a.expires_in > 3600) throw bad();
  const interval = typeof a.interval === "number" && a.interval > 0 ? Math.min(60, Math.ceil(a.interval)) : 5;
  const pending: Pending = {
    api: base,
    device_code: a.device_code,
    user_code: a.user_code,
    verification_uri: codePage(a.verification_uri, base, a.user_code),
    verification_uri_complete: a.verification_uri_complete === undefined || a.verification_uri_complete === null ? null : page(a.verification_uri_complete, base),
    interval,
    expires_utc: new Date(now + a.expires_in * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
    scope,
    ...(why !== undefined ? { why } : {}),
  };
  store.writePending(pending, env);
  return { pending, fresh: true };
}

export type Polled = { state: "signed_in"; creds: Credentials } | { state: "pending"; pending: Pending };

export interface Clock {
  now: () => number;
  sleep: (ms: number) => Promise<unknown>;
}

const realClock: Clock = { now: () => Date.now(), sleep: (ms) => Bun.sleep(ms) };

/** A sleep that ends early when `signal` stops the wait. */
function pause(clock: Clock, ms: number, signal?: AbortSignal): Promise<unknown> {
  if (!signal) return clock.sleep(ms);
  if (signal.aborted) return Promise.resolve();
  return new Promise((done) => {
    const stop = () => done(undefined);
    signal.addEventListener("abort", stop, { once: true });
    clock.sleep(ms).then(() => {
      signal.removeEventListener("abort", stop);
      done(undefined);
    });
  });
}

/**
 * How long a code the server calls redeemed looks for the sign-in another terminal saved with it: the server answers
 * that terminal first, and its save lands a moment later.
 */
const SAVED_LOOK_MS = 1_000;
const SAVED_STEP_MS = 100;

/** The error word of a refused poll: a plain string, or the code of an error object. */
function errorWord(body: Record<string, unknown> | undefined): string {
  const e = body?.error;
  return typeof e === "string" ? e : typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "";
}

/**
 * A sign-in redeemed with a code or a page that asked to order holds that scope only when RightNow says so (GET /me
 * with that sign-in's own access token, never whatever is saved here now, and never a pair refreshed from it). Throws
 * otherwise: a token RightNow no longer takes reads as the sign-in ended, with `again` as the hint.
 */
export async function holdsOrderScope(base: string, creds: Credentials, signal?: AbortSignal, again: string = SIGN_IN_AGAIN): Promise<void> {
  let scopes: string[];
  try {
    const r = await call<Record<string, unknown>>(base, { method: "GET", path: "/me", token: creds.access_token, ...(signal ? { signal } : {}) });
    const words = r.body?.scope;
    scopes = typeof words === "string" ? words.slice(0, 1024).split(/\s+/) : [];
  } catch (e) {
    if (e instanceof CliError && e.exit === "auth") throw new CliError("server", "The sign-in ended without signing in.", "network", again);
    throw e;
  }
  if (!scopes.includes(REQUEST_SCOPE)) {
    throw new CliError("insufficient_scope", "The sign-in saved here may not ask RightNow for an optimization.", "auth",
      "Ask the person first. Then run `rightnow login --request --json` and show them its human block: the workspace owner approves a sign-in that may ask.",
      { next: [nextStep(["login"], null, { request: true })] });
  }
}

/**
 * Poll until approved, refused, expired, or `waitS` has passed. A code just made is not polled before one interval
 * (RFC 8628 3.5); a resumed one is polled at once, so `login` after approval finishes without waiting. A stop from
 * outside (`signal`, an MCP cancel) ends the wait at once with the code still pending, kept for the next call. Two
 * terminals may wait on one code: the one the server answers second (invalid_grant, a code already redeemed) reads the
 * sign-in the other saved for this very code, never a refusal. No other sign-in saved here meanwhile is ever an answer.
 * The wait writes and clears only this code's own record: a record written since (a browser page another call watches,
 * another code) is not this wait's to end.
 */
export async function poll(base: string, env: Env, s: Started, waitS: number, clock: Clock = realClock, signal?: AbortSignal): Promise<Polled> {
  const pending = s.pending;
  const expires = Date.parse(pending.expires_utc);
  const until = Math.min(clock.now() + waitS * 1000, expires);
  let interval = pending.interval;
  let wait = s.fresh;
  /** Whether the pending record still names this code. */
  const ours = (): boolean => {
    const r = store.readPending(env);
    return r !== null && !("method" in r) && r.device_code === pending.device_code;
  };
  /**
   * One poll of the server: this code's sign-in once it is approved, saved with the code's hash beside it (so a second
   * terminal on this code finds it), else the server's error word. A stop that lands while the poll is sent is held
   * until the answer is saved and the sign-in it replaced is revoked (bounded short): the server spends the code as it
   * answers, so a CLI that ended first would leave a live sign-in held nowhere. Between polls a stop ends the wait at
   * once.
   */
  const ask = async (): Promise<Polled | string> => {
    const release = holdStops(env);
    try {
      const r = await call<Record<string, unknown>>(base, {
        method: "POST",
        path: "/device/token",
        body: { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: pending.device_code, client_id: CLIENT_ID },
        pass: [400],
      });
      if (r.status !== 200) return errorWord(r.body);
      const creds = toCredentials(base, r.body, clock.now());
      const old = await store.read(env);
      await saveIssued(base, creds, env, pending.device_code);
      if (ours()) store.clearPending(env);
      await revokeReplaced(base, old, creds);
      return { state: "signed_in", creds };
    } finally {
      release();
    }
  };
  /** The sign-in another terminal saved for this very code (the hash beside it matches), looked for a moment. */
  const redeemedElsewhere = async (): Promise<Credentials | null> => {
    const look = clock.now() + SAVED_LOOK_MS;
    for (;;) {
      const c = await store.readRedeemed(pending.device_code, env);
      if (c !== null && c.api === base) return c;
      if (clock.now() >= look || signal?.aborted) return null;
      await clock.sleep(SAVED_STEP_MS);
    }
  };
  /** An answer that ends this code. Only invalid_grant, a code redeemed, reads the sign-in redeemed with it. */
  const ended = async (word: string): Promise<Polled> => {
    const theirs = word === "invalid_grant" ? await redeemedElsewhere() : null;
    if (ours()) store.clearPending(env);
    if (theirs !== null) {
      // A code that asked to order is answered only by a sign-in RightNow says holds that scope.
      if (pending.scope === REQUEST_SCOPE) await holdsOrderScope(base, theirs, signal);
      return { state: "signed_in", creds: theirs };
    }
    if (word === "access_denied") throw new CliError("access_denied", "The sign-in was turned down in the browser.", "auth", `Ask the person before you start again. ${SIGN_IN_HINT}`);
    if (word === "expired_token") throw new CliError("code_expired", "The sign-in code expired before it was approved.", "auth", SIGN_IN_HINT, { human: signIn() });
    throw new CliError("server", "The server refused the sign-in.", "network", SIGN_IN_AGAIN);
  };
  for (;;) {
    if (signal?.aborted) return { state: "pending", pending: { ...pending, interval } };
    if (wait) {
      if (clock.now() + interval * 1000 > until) break;
      await pause(clock, interval * 1000, signal);
      if (signal?.aborted) return { state: "pending", pending: { ...pending, interval } };
    }
    wait = true;
    const a = await ask();
    if (typeof a !== "string") return a;
    if (a === "authorization_pending") continue;
    if (a === "slow_down") {
      interval = Math.min(60, interval + 5);
      if (ours()) store.writePending({ ...pending, interval }, env);
      continue;
    }
    return ended(a);
  }
  if (clock.now() >= expires - 1000) {
    // The code's end here: the server is asked once more, never the saved sign-in. An Allow in its last moment signs
    // in, and a code another terminal redeemed reads that terminal's sign-in; a code still waiting has expired.
    const a = await ask();
    if (typeof a !== "string") return a;
    return ended(a === "authorization_pending" || a === "slow_down" ? "expired_token" : a);
  }
  return { state: "pending", pending: { ...pending, interval } };
}
