import { call, isLoopback, requestClosed, spreadMs } from "../api/client.ts";
import { CliError, isBlockedHere, writeLast } from "../core/errors.ts";
import { barePage, OFF_SITE_STEP, SITE_ORIGIN } from "../core/human.ts";
import { humanLoginLine, nextLine, nextStep, type Next } from "../core/output.ts";
import { CLIENT_ID, endedSignIn, holdStops, issue, refusedPair, replacedSignIn, REQUEST_SCOPE, revoke, revokeReplaced, saveIfOurs, SIGN_IN_AGAIN, toCredentials, type Admit, type Env, type Stands } from "./session.ts";
import { store, type Credentials, type DevicePending, type Pending } from "./store.ts";
import { standsHere, standsRefused } from "../own/road.ts";

/**
 * Sign-in from a machine with no browser: the OAuth 2.0 Device Authorization Grant (RFC 8628). The CLI shows a short
 * code and a RightNow page; the person approves it in a signed-in browser anywhere. The code waits in a private file,
 * so a coding agent can show it, return, and call `login` again to finish. The approval page names the terminal by the
 * person's --label, else by agentLabel or defaultLabel: closed facts only, never the host name, the user name or a path.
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

const SYSTEM: Record<string, string> = { linux: "Linux", darwin: "macOS", win32: "Windows" };
/**
 * The same page's name for a terminal that a coding agent works in: the agent and the kind of computer, such as "Claude
 * Code on Linux". The agent's name alone was no machine that a person knows, and one person can have it on three.
 */
export const agentLabel = (host: string, platform: string = process.platform, env: Env = process.env): string =>
  `${host} on ${SYSTEM[platform] ?? "another system"}${inCi(env) ? " in CI" : ""}`;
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
  throw new CliError("server", "The sign-in page the server named is not on RightNow's own site, so it is not shown.", "network", writeLast(OFF_SITE_STEP));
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

/** What stood here when a saved code was asked for. Anything else in its place says that nothing did, and then a run that stands now counts as new. */
const stoodOf = (v: unknown): Stands | null => {
  const s = v as Stands | null | undefined;
  return s && typeof s === "object" && ["run", "offer", "unread"].includes(s.what) && (s.run === null || typeof s.run === "string") ? { what: s.what, run: s.run } : null;
};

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
      ...(typeof prior.started_utc === "string" && !Number.isNaN(Date.parse(prior.started_utc)) ? { started_utc: prior.started_utc } : {}),
      expires_utc: prior.expires_utc,
      scope,
      ...(prior.why === "device_flag" || prior.why === "no_browser" || prior.why === "fallback" ? { why: prior.why } : {}),
      ...(typeof prior.workspace === "string" ? { workspace: prior.workspace } : {}),
      ...(prior.lost === true ? { lost: true as const } : {}),
      ...(stoodOf(prior.stood) !== null ? { stood: stoodOf(prior.stood)! } : {}),
    };
  } catch {
    return null;
  }
}

/** A code with no more than this left is never picked up: nobody can read, type and approve it in that time. */
export const LAST_SECONDS_MS = 15_000;

/**
 * The device code this machine already waits on for `base`, `scope` and `workspace` (login --workspace; null: none),
 * while it has more than 15 s left: the next login picks it up. A saved code that fails its checks (a page off
 * RightNow's own site among them) is deleted, never shown. A code for the other scope, or for another workspace pin
 * (one with none included), is left as it is, and a new sign-in replaces it. A browser record is left as it is: the
 * login command reads it first and waits on the browser sign-in instead.
 */
export function pendingHere(base: string, env: Env, now = Date.now(), scope: SignInScope = PLAIN_SCOPE, workspace: string | null = null): DevicePending | null {
  const prior = store.readPending(env);
  if (typeof prior !== "object" || prior === null || prior.api !== base) return null;
  // A browser sign-in's record is never this function's to clear: a keeper may be holding its page open right now.
  if ("method" in prior) return null;
  const ok = recheck(prior, base);
  if (ok === null) {
    store.clearPending(env);
    return null;
  }
  return ok.scope === scope && (ok.workspace ?? null) === workspace && Date.parse(ok.expires_utc) - now > LAST_SECONDS_MS ? ok : null;
}

/** The code that this machine waits on for the same address, scope and workspace, one that ran out too: a sign-in clears its record. */
export function codeHere(base: string, env: Env, scope: SignInScope, workspace: string | null, now = Date.now()): "stands" | "ran_out" | null {
  const prior = store.readPending(env);
  if (prior === null || "method" in prior || prior.api !== base || scopeOf(prior) !== scope || (prior.workspace ?? null) !== workspace) return null;
  return Date.parse(prior.expires_utc) - now > LAST_SECONDS_MS ? "stands" : "ran_out";
}

/**
 * The device code for this sign-in: the one this machine already waits on (pendingHere), else a new one. A code picked
 * up by --device (the wait handed on for that very code) keeps the why it was made with, so its answer reads the same
 * on every wait; any other call names its own. A new code's record names `workspace` (login --workspace), so a later
 * login with another pin, or none, starts its own code instead of waiting on this one. Every record is written under
 * the config folder's lock (store.putPending), so it never lands during another sign-in's save and is never cleared by
 * it; a rewrite of the code's own record lands only while the record still names that code.
 * `stood`: what hangs on the saved sign-in, as the login command read it before it asked its person about just that. A
 * code picked up again then takes that answer on. Left out: a new code reads it now, and one picked up keeps its own.
 */
export async function start(base: string, env: Env, label: string | undefined, now = Date.now(), scope: SignInScope = PLAIN_SCOPE, why?: "device_flag" | "no_browser" | "fallback",
  workspace: string | null = null, stood?: Stands | null): Promise<Started> {
  const prior = pendingHere(base, env, now, scope, workspace);
  const kept = prior === null ? undefined : why === "device_flag" ? (prior.why ?? why) : (why ?? prior.why);
  if (prior) {
    const { stood: before, ...rest } = prior, stands = stood === undefined ? before ?? null : stood;
    const pending: DevicePending = { ...rest, ...(kept !== undefined ? { why: kept } : {}), ...(stands !== null ? { stood: stands } : {}) };
    // The record says why too, so the next wait on this code reads the same (a code an older CLI saved as no_browser,
    // shown now because the browser could not start, is a fallback from here on). Only while the record still names
    // this code: a sign-out or a newer sign-in since is never undone by it. A lock that does not come in time leaves the
    // record as it was.
    if (kept !== prior.why || JSON.stringify(stands) !== JSON.stringify(before ?? null)) await store.putPending(pending, env, () => namesCode(env, prior.device_code)).catch(() => false);
    return { pending, fresh: false };
  }
  if (label !== undefined && !LABEL.test(label)) throw new CliError("usage", "--label takes letters, numbers, spaces, dots, dashes and underscores, at most 64.", "usage");
  const stands = stood === undefined ? await standsHere(env) : stood;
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
    started_utc: new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z"),
    expires_utc: new Date(now + a.expires_in * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
    scope,
    ...(why !== undefined ? { why } : {}),
    ...(workspace !== null ? { workspace } : {}),
    ...(stands !== null ? { stood: stands } : {}),
  };
  // Two logins at once on one machine each asked for a code. The one whose record lands first is the code the owner
  // is shown; the other, under the same lock, finds it there and waits on that code instead of writing its own over
  // it, so the owner's Authorize is never spent on a code no terminal waits on. Its own code is never shown and simply
  // runs out on RightNow.
  if (await store.putPending(pending, env, () => pendingHere(base, env, Date.now(), scope, workspace) === null)) return { pending, fresh: true };
  const landed = pendingHere(base, env, Date.now(), scope, workspace);
  if (landed !== null) return { pending: landed, fresh: false };
  await store.putPending(pending, env);
  return { pending, fresh: true };
}

/** Whether the pending record names this device code still. */
function namesCode(env: Env, deviceCode: string): boolean {
  const r = store.readPending(env);
  return r !== null && !("method" in r) && r.device_code === deviceCode;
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
 * that terminal first, and its save lands a moment later. The save reads and writes the keychain and the per-folder
 * entry, which on a busy machine takes over a second: a shorter look told the second terminal the server refused it.
 * While no other terminal holds a poll of this code in flight (store.pollsElsewhere), the look is the short one: a mark
 * that went had its save land first, but a terminal with no mark this one can read (an older rightnow, or one in another
 * container on the same config folder) may still be saving, so a moment is left for it. A code the server refused
 * outright is then said in about a second.
 */
const SAVED_LOOK_MS = 5_000;
const UNMARKED_LOOK_MS = 1_000;
const SAVED_STEP_MS = 100;

/** The error word of a refused poll: a plain string, or the code of an error object. */
function errorWord(body: Record<string, unknown> | undefined): string {
  const e = body?.error;
  return typeof e === "string" ? e : typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "";
}

/** Leave a complete, copyable command on its own line in the terminal. */
export function signInEnded(again: Next) {
  return Object.assign(new CliError("server", "The sign-in ended without signing in.", "network",
    `Run the sign-in again: ${nextLine(again, true)}`),
    { person: `To try again, run\n${humanLoginLine(again)}` });
}

/** Check the scope on the sign-in issued for this page or code, never a later or refreshed pair. */
export async function holdsOrderScope(base: string, creds: Credentials, retry: Next, signal?: AbortSignal): Promise<void> {
  let scopes: string[];
  try {
    const r = await call<Record<string, unknown>>(base, { method: "GET", path: "/me", token: creds.access_token, ...(signal ? { signal } : {}) });
    const words = r.body?.scope;
    scopes = typeof words === "string" ? words.slice(0, 1024).split(/\s+/) : [];
  } catch (e) {
    if (e instanceof CliError && e.exit === "auth") throw signInEnded(retry);
    throw e;
  }
  if (!scopes.includes(REQUEST_SCOPE)) {
    throw new CliError("insufficient_scope", "The sign-in saved here may not ask RightNow for an optimization.", "auth",
      "Ask the person before requesting run access. Only with approval, run:\n" + nextLine(retry, true),
      { next: [retry] });
  }
}

export interface LoginChoice {
  renew?: boolean;
  method?: "device" | "no-browser";
}
/** `onOther`: once in a wait, when RightNow says that somebody opened this code's page who cannot approve it. Who that was is never said. */
type PollOptions = LoginChoice & { admit?: Admit; workspace?: string | null; onPending?: () => void | Promise<void>; onOther?: () => void | Promise<void> };

/** Build a fresh login only after approval. Never reuse a pending page's timer or label. */
export function loginRetry({ method, renew }: LoginChoice, request: boolean, workspace?: string | null) {
  return nextStep(["login"], null, {
    ...(method && { [method]: true as const }), new: renew || undefined, request: request || undefined, workspace: workspace ?? undefined,
  });
}

/**
 * Poll until approved, refused, expired, or `waitS` has passed. A code just made is not polled before one interval
 * (RFC 8628 3.5); a resumed one is polled at once, so `login` after approval finishes without waiting. A stop from
 * outside (`signal`, an MCP cancel) ends the wait at once with the code still pending, kept for the next call. Two
 * terminals may wait on one code: the one the server answers second (invalid_grant, a code already redeemed) reads the
 * sign-in the other saved for this very code, never a refusal. No other sign-in saved here meanwhile is ever an answer.
 * The wait writes and clears only this code's own record: a record written since (a browser page another call watches,
 * another code) is not this wait's to end, and an approval that lands after it is no sign-in here (replacedSignIn: the
 * pair is revoked, and the newer sign-in, or the sign-out, stays). `o.admit` checks an approved pair before it is saved (login --workspace): a
 * pair it refuses is revoked, the code's record goes, and the sign-in saved here stays as it was. A turn-down or an
 * expiry names the sign-in to run again with this code's scope and `o.workspace` kept (rule 6).
 */
export async function poll(base: string, env: Env, s: Started, waitS: number, clock: Clock = realClock, signal?: AbortSignal, o: PollOptions = {}): Promise<Polled> {
  try {
    return await pollCode(base, env, s, waitS, clock, signal, o);
  } finally {
    // The folder made ready for this code's save (store.prepareSave) is checked in full again at the next save: a
    // process that goes on after the wait (the MCP server) never skips that check for the rest of the minute.
    store.endPrepared();
  }
}

async function pollCode(base: string, env: Env, s: Started, waitS: number, clock: Clock, signal: AbortSignal | undefined, o: PollOptions): Promise<Polled> {
  const pending = s.pending;
  const request = pending.scope === REQUEST_SCOPE;
  const workspace = o.workspace ?? undefined;
  // A pending code keeps its original reason. The current wait can explicitly
  // choose --device even if the code began without a browser on another machine.
  const method = o.method ?? (pending.why === "device_flag" ? "device" : undefined);
  const retry = loginRetry({ method, renew: o.renew }, request, workspace);
  const expires = Date.parse(pending.expires_utc);
  const until = Math.min(clock.now() + waitS * 1000, expires);
  let interval = pending.interval;
  let wait = s.fresh;
  /** Whether the pending record still names this code. */
  const ours = (): boolean => namesCode(env, pending.device_code);
  // A poll of this code another CLI here sent, which ended before its save (a hard kill): read before anything here
  // sweeps its mark away.
  const diedHere = store.pollDied(pending.device_code, env);
  /** This code's own record goes, under the lock every record is written with (best effort: a busy lock leaves it). */
  const dropOurs = (): Promise<unknown> => store.dropPending(ours, env).catch(() => false);
  /** The last poll's first answer was lost on the way, and its repeat read the code as used: that lost answer used it. */
  let lostAnswer = false;
  // An answer lost in an earlier poll of this same wait: the code it may have spent is no refusal later on.
  let lostBefore = false;
  let reached = false;
  let lastLost: unknown;
  let opened = false, told = false;
  /**
   * One poll of the server: this code's sign-in once it is approved, saved with the code's hash beside it (so a second
   * terminal on this code finds it), else the server's error word. It is saved only while the pending record still
   * names this code (saveIfOurs): once a newer sign-in or a sign-out replaced it, the pair is revoked, nothing here
   * changes, and the wait ends with replacedSignIn. A stop that lands while the poll is sent is held until the answer
   * is saved and the sign-in it replaced is revoked (bounded short): the server spends the code as it answers, so a CLI
   * that ended first would leave a live sign-in held nowhere. Between polls a stop ends the wait at once.
   */
  const ask = async (): Promise<Polled | string> => {
    // The folder is made ready before a poll can redeem the code (store.prepareSave, checked again at most once a
    // minute): after an approved answer only the write, its sync and the rename remain, so a CLI stopped hard in that
    // moment rarely loses the sign-in. A folder that will not do is said by the save itself.
    try {
      store.prepareSave(env);
    } catch (e) {
      if (isBlockedHere(e)) throw e;
      // the save checks it again, and says why
    }
    const release = holdStops(env);
    // In flight from before it is sent until its save ends: a terminal the server answers second for this code waits
    // for that save, and only then (redeemedElsewhere).
    const unmark = store.markPoll(pending.device_code, env);
    let lost = false;
    try {
      // An answer lost on the way may have carried the pair: the same poll goes once more, 2 s later (issue), and
      // RightNow answers it with that pair. Where it cannot, the repeat reads the code as used (lostAnswer).
      const r = await issue<Record<string, unknown>>(base, {
        method: "POST",
        path: "/device/token",
        body: { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: pending.device_code, client_id: CLIENT_ID },
        pass: [400],
      }, (ms) => clock.sleep(ms), () => (lost = true)).catch(async (e: unknown) => {
        // The repeat got no answer either, so the first may have redeemed the code: the record says so, and a later
        // wait that reads the code as used starts a new code at once (spentHere), never a refusal.
        if (lost) {
          lostBefore = true;
          await store.putPending({ ...pending, interval, lost: true }, env, ours).catch(() => false);
        }
        throw e;
      });
      if (r.status !== 200) {
        const word = errorWord(r.body);
        lostAnswer = lost && word === "invalid_grant";
        if (r.body?.opened_by_other === true) opened = true;
        return word;
      }
      const creds = toCredentials(base, r.body, clock.now());
      // A pair from another workspace than the one asked for is ended at once and never saved: the sign-in saved here
      // is neither replaced nor revoked (S1).
      const refused = o.admit ? await o.admit(creds).catch(() => "workspace_unverified" as const) : null;
      if (refused !== null) {
        await revoke(base, creds.refresh_token);
        await dropOurs();
        throw refusedPair(refused);
      }
      const saved = await saveIfOurs(base, creds, env, pending.device_code, ours, () => store.clearPending(env), pending.stood ?? null);
      if (!saved.saved && saved.stands) {
        // The code is spent, so its record goes.
        await dropOurs();
        throw standsRefused(saved.stands, request);
      }
      if (!saved.saved) throw replacedSignIn();
      await revokeReplaced(base, saved.old, creds);
      store.noteIssued(creds);
      return { state: "signed_in", creds };
    } finally {
      unmark();
      release();
    }
  };
  /**
   * The sign-in another terminal saved for this very code (the hash beside it matches), looked for a moment: while
   * another terminal's poll of this code is in flight, up to SAVED_LOOK_MS, and with none that this one can read, up to
   * UNMARKED_LOOK_MS. The last read comes after the last look at the marks: a poll whose mark went between the two saved
   * its sign-in before it removed the mark.
   */
  const redeemedElsewhere = async (): Promise<Credentials | null> => {
    const began = clock.now();
    const theirs = async (): Promise<Credentials | null> => {
      const c = await store.readRedeemed(pending.device_code, env);
      return c !== null && c.api === base ? c : null;
    };
    for (;;) {
      const c = await theirs();
      if (c !== null) return c;
      const look = store.pollsElsewhere(pending.device_code, env) ? SAVED_LOOK_MS : UNMARKED_LOOK_MS;
      if (clock.now() - began >= look || signal?.aborted) return theirs();
      await clock.sleep(SAVED_STEP_MS);
    }
  };
  /** An answer that ends this code. Only invalid_grant, a code redeemed, reads the sign-in redeemed with it. */
  const ended = async (word: string): Promise<Polled> => {
    const theirs = word === "invalid_grant" ? await redeemedElsewhere() : null;
    await dropOurs();
    if (theirs !== null) {
      // A code that asked to order is answered only by a sign-in RightNow says holds that scope.
      if (pending.scope === REQUEST_SCOPE) await holdsOrderScope(base, theirs, retry, signal);
      return { state: "signed_in", creds: theirs };
    }
    // Spent by a poll of another CLI here that stopped hard before its save: not a refusal. The record is gone, and the
    // login starts a new code at once (spentHere).
    if (word === "invalid_grant" && diedHere) {
      throw Object.assign(endedSignIn("code_expired", "This sign-in's code was used by a sign-in on this machine that did not finish, so it cannot sign in.", retry),
        { spentHere: true });
    }
    // Used by this poll's own answer, lost on the way, where RightNow could not answer the repeat with its pair, or by
    // an earlier poll here whose answer and repeat were both lost (pending.lost): no refusal either. The record is gone,
    // and the login starts a new code at once (spentHere).
    if (word === "invalid_grant" && (lostAnswer || lostBefore || pending.lost === true)) {
      throw Object.assign(endedSignIn("code_expired", "This sign-in's code was used by an answer that was lost on the way, so it cannot sign in.", retry),
        { spentHere: true });
    }
    if (word === "access_denied") throw endedSignIn("access_denied", "The sign-in was turned down in the browser.", retry);
    if (word === "expired_token") throw endedSignIn("code_expired", "The sign-in code expired before it was authorized.", retry);
    const message = word === "invalid_grant"
      ? "This sign-in code is no longer valid. It may have been used elsewhere."
      : "The server refused the sign-in.";
    throw new CliError("server", message, "network", SIGN_IN_AGAIN);
  };
  for (;;) {
    if (signal?.aborted) return { state: "pending", pending: { ...pending, interval } };
    if (wait) {
      const remaining = until - clock.now();
      if (interval * 1000 > remaining) {
        // Do not poll early or hand a host the wait again before its time is up.
        if (remaining > 0 && until < expires && reached) await pause(clock, remaining, signal);
        break;
      }
      await pause(clock, interval * 1000, signal);
      if (signal?.aborted) return { state: "pending", pending: { ...pending, interval } };
    }
    wait = true;
    let a: Polled | string;
    try {
      a = await ask();
      reached = true;
    } catch (e) {
      // RightNow was not reached, or asked to wait. The code is still good and the owner can be pressing Authorize now:
      // the wait goes on until its own time or the code's ends. A certificate no trust store knows is no blip.
      const ms = blipMs(e, interval * 1000);
      if (ms === null || signal?.aborted) throw e;
      lastLost = e;
      if (clock.now() + ms > until) break;
      if (ms > interval * 1000) await pause(clock, ms - interval * 1000, signal);
      continue;
    }
    if (typeof a !== "string") return a;
    if ((a === "authorization_pending" || a === "slow_down") && clock.now() < expires - 1000) {
      await o.onPending?.();
      if (opened && !told) {
        told = true;
        await o.onOther?.();
      }
    }
    if (a === "authorization_pending") continue;
    if (a === "slow_down") {
      interval = Math.min(60, interval + 5);
      // Under the lock a sign-out takes too, and only while the record still names this code: a rewrite never brings
      // back a record a sign-out or a newer sign-in cleared, so a late approval of this code never signs in again.
      await store.putPending({ ...pending, interval, ...(lostBefore ? { lost: true } : {}) }, env, ours).catch(() => false);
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
  // Not one answer in the whole wait: that is a connection to look at, not a person to wait for.
  if (!reached && lastLost !== undefined) throw lastLost;
  return { state: "pending", pending: { ...pending, interval } };
}

/** How long to pause after a poll that got no answer, or null when waiting cannot help. A pause RightNow asked for is spread, never shorter. */
function blipMs(e: unknown, intervalMs: number): number | null {
  // Without any network for as long as it runs, a poll has nothing to wait for. A network that was only away comes back.
  if (!(e instanceof CliError) || (isBlockedHere(e) && e.retry === false) || !["network", "server", "rate_limited"].includes(e.code)) return null;
  const cause = e.data?.cause;
  if (cause === "tls" || cause === "redirect" || cause === "proxy") return null;
  const asked = e.data?.retry_after_s;
  return Math.max(intervalMs, typeof asked === "number" ? spreadMs(asked, true) : 0);
}

/** Whether a login's error is a code a CLI here spent with an answer it never saved (poll, ended): a new code starts. */
export function spentHere(e: unknown): boolean {
  return (e as { spentHere?: unknown } | null)?.spentHere === true;
}
