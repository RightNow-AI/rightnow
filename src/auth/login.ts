import { call, isLoopback } from "../api/client.ts";
import { SIGN_IN_HINT } from "../core/codes.ts";
import { CliError, tellPerson } from "../core/errors.ts";
import { CLIENT_ID, SIGN_IN_AGAIN, toCredentials, type Env } from "./session.ts";
import { store, type Credentials, type Pending } from "./store.ts";

/**
 * Sign-in from a machine with no browser: the OAuth 2.0 Device Authorization Grant (RFC 8628). The CLI shows a short
 * code and a RightNow page; the person approves it in a signed-in browser anywhere. The code waits in a private file,
 * so a coding agent can show it, return, and call `login` again to finish. Nothing about the machine is sent unless the
 * person names it with --label.
 */

export const LABEL = /^[A-Za-z0-9 ._-]{1,64}$/;
const USER_CODE = /^[A-Z0-9]{4,8}(-[A-Z0-9]{4,8})?$/;
const DEVICE_CODE = /^[\x21-\x7e]{8,512}$/;

function bad(): CliError {
  return new CliError("server", "The server's sign-in answer was not complete.", "network", SIGN_IN_AGAIN);
}

/** The page shown to the person must be a RightNow page (or this machine, for a self-test). */
function page(u: unknown, base: string): string {
  if (typeof u !== "string" || u.length > 300) throw bad();
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw bad();
  }
  if (url.username || url.password) throw bad();
  if (url.protocol === "https:" && (url.hostname === "rightnowai.co" || url.hostname.endsWith(".rightnowai.co"))) return url.href;
  const b = new URL(base);
  if (isLoopback(b.hostname) && url.origin === b.origin) return url.href;
  // Asking again asks the same server: a person looks at it first.
  throw new CliError("server", "The sign-in page the server named is not a RightNow address, so it is not shown.", "network", tellPerson(null));
}

export interface Started {
  pending: Pending;
  fresh: boolean;
}

/** The code this machine already waits on for `base`, while it has more than 15 s left: the next login picks it up. */
export function pendingHere(base: string, env: Env, now = Date.now()): Pending | null {
  const prior = store.readPending(env);
  return prior && prior.api === base && Date.parse(prior.expires_utc) - now > 15_000 ? prior : null;
}

export async function start(base: string, env: Env, label: string | undefined, now = Date.now()): Promise<Started> {
  const prior = pendingHere(base, env, now);
  if (prior) return { pending: prior, fresh: false };
  if (label !== undefined && !LABEL.test(label)) throw new CliError("usage", "--label takes letters, numbers, spaces, dots, dashes and underscores, at most 64.", "usage");
  const r = await call<Record<string, unknown>>(base, {
    method: "POST",
    path: "/device/code",
    body: { client_id: CLIENT_ID, scope: "optimizations", ...(label ? { device_label: label } : {}) },
  });
  const a = r.body ?? {};
  if (typeof a.device_code !== "string" || !DEVICE_CODE.test(a.device_code)) throw bad();
  if (typeof a.user_code !== "string" || !USER_CODE.test(a.user_code)) throw bad();
  if (typeof a.expires_in !== "number" || !(a.expires_in > 0) || a.expires_in > 3600) throw bad();
  const interval = typeof a.interval === "number" && a.interval > 0 ? Math.min(60, Math.ceil(a.interval)) : 5;
  const pending: Pending = {
    api: base,
    device_code: a.device_code,
    user_code: a.user_code,
    verification_uri: page(a.verification_uri, base),
    verification_uri_complete: a.verification_uri_complete === undefined || a.verification_uri_complete === null ? null : page(a.verification_uri_complete, base),
    interval,
    expires_utc: new Date(now + a.expires_in * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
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
 * Poll until approved, refused, expired, or `waitS` has passed. A code just made is not polled before one interval
 * (RFC 8628 3.5); a resumed one is polled at once, so `login` after approval finishes without waiting. A stop from
 * outside (`signal`, an MCP cancel) ends the wait at once with the code still pending, kept for the next call.
 */
export async function poll(base: string, env: Env, s: Started, waitS: number, clock: Clock = realClock, signal?: AbortSignal): Promise<Polled> {
  const pending = s.pending;
  const expires = Date.parse(pending.expires_utc);
  const until = Math.min(clock.now() + waitS * 1000, expires);
  let interval = pending.interval;
  let wait = s.fresh;
  for (;;) {
    if (signal?.aborted) return { state: "pending", pending: { ...pending, interval } };
    if (wait) {
      if (clock.now() + interval * 1000 > until) break;
      await pause(clock, interval * 1000, signal);
      if (signal?.aborted) return { state: "pending", pending: { ...pending, interval } };
    }
    wait = true;
    const r = await call<Record<string, unknown>>(base, {
      method: "POST",
      path: "/device/token",
      body: { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: pending.device_code, client_id: CLIENT_ID },
      pass: [400],
    });
    if (r.status === 200) {
      const creds = toCredentials(base, r.body, clock.now());
      await store.write(creds, env);
      store.clearPending(env);
      return { state: "signed_in", creds };
    }
    const e = r.body?.error;
    const code = typeof e === "string" ? e : typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "";
    if (code === "authorization_pending") continue;
    if (code === "slow_down") {
      interval = Math.min(60, interval + 5);
      store.writePending({ ...pending, interval }, env);
      continue;
    }
    store.clearPending(env);
    if (code === "access_denied") throw new CliError("access_denied", "The sign-in was turned down in the browser.", "auth", `Ask the person before you start again. ${SIGN_IN_HINT}`);
    if (code === "expired_token") throw new CliError("code_expired", "The sign-in code expired before it was approved.", "auth", SIGN_IN_HINT);
    throw new CliError("server", "The server refused the sign-in.", "network", SIGN_IN_AGAIN);
  }
  if (clock.now() >= expires - 1000) {
    store.clearPending(env);
    throw new CliError("code_expired", "The sign-in code expired before it was approved.", "auth", SIGN_IN_HINT);
  }
  return { state: "pending", pending: { ...pending, interval } };
}
