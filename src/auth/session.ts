import { apiBase, call, type Answer, type Call } from "../api/client.ts";
import { SIGN_IN_HINT } from "../core/codes.ts";
import { CliError, tellPerson } from "../core/errors.ts";
import { signIn } from "../core/human.ts";
import { marks } from "../core/style.ts";
import { configDir, osVault, store, type Credentials, type Vault } from "./store.ts";

/**
 * A signed-in session: the saved tokens, bound to the API address they came from. A token is sent only to that
 * address, so pointing RIGHTNOW_API_URL somewhere else never hands it a production token. An access token close to its
 * end, or one the server calls expired, is refreshed once; the refresh token rotates on every use.
 */

export const CLIENT_ID = "rightnow-cli";
/** The scope a sign-in holds when it may ask RightNow for an optimization, beside the plain `optimizations`. */
export const REQUEST_SCOPE = "optimizations:request";
export type Env = Record<string, string | undefined>;

export interface Session {
  base: string;
  creds: Credentials;
  env: Env;
  /** RIGHTNOW_TOKEN: used as given, never refreshed or saved, and never replaced by a sign-in here (a security rule). */
  fixed: boolean;
}

const TOKEN = /^[\x21-\x7e]{16,4096}$/;

/** The hint after a sign-in that failed on the server's side: start again, and a person looks if it repeats. */
export const SIGN_IN_AGAIN = `${SIGN_IN_HINT} ${tellPerson(null, "If it repeats")}`;

/** Server-chosen text shown in a terminal never carries control characters (no escape sequences). */
export function clean(s: string, max = 120): string {
  return s.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?").slice(0, max);
}

export function toCredentials(base: string, body: unknown, now = Date.now()): Credentials {
  const a = (body ?? {}) as Record<string, unknown>;
  const ws = (a.workspace ?? {}) as Record<string, unknown>;
  const ok =
    typeof a.access_token === "string" &&
    TOKEN.test(a.access_token) &&
    typeof a.refresh_token === "string" &&
    TOKEN.test(a.refresh_token) &&
    typeof a.expires_in === "number" &&
    a.expires_in > 0 &&
    a.expires_in <= 86_400 &&
    (a.token_type === undefined || (typeof a.token_type === "string" && a.token_type.toLowerCase() === "bearer")) &&
    typeof ws.id === "string" &&
    /^[A-Za-z0-9_-]{1,64}$/.test(ws.id) &&
    typeof ws.name === "string";
  if (!ok) throw new CliError("server", "The server's sign-in answer was not complete.", "network", SIGN_IN_AGAIN);
  return {
    api: base,
    access_token: a.access_token as string,
    refresh_token: a.refresh_token as string,
    expires_utc: new Date(now + (a.expires_in as number) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
    workspace: { id: ws.id as string, name: clean(ws.name as string) },
  };
}

export async function current(env: Env = process.env): Promise<Session> {
  const base = apiBase(env);
  const t = env.RIGHTNOW_TOKEN;
  if (t !== undefined && t !== "") {
    if (!TOKEN.test(t)) throw new CliError("usage", "RIGHTNOW_TOKEN is not a token.", "usage", "Unset RIGHTNOW_TOKEN, or set a current one. Nothing was sent.");
    return { base, env, fixed: true, creds: { api: base, access_token: t, refresh_token: "", expires_utc: "9999-12-31T00:00:00Z", workspace: { id: "", name: "" } } };
  }
  const creds = await store.read(env);
  if (!creds || typeof creds.access_token !== "string" || typeof creds.refresh_token !== "string") {
    throw new CliError("signed_out", "You are not signed in.", "auth", SIGN_IN_HINT, { human: signIn() });
  }
  if (creds.api !== base) {
    throw new CliError("other_api", "The saved sign-in belongs to another RightNow address, so it is not sent here.", "auth", "Unset RIGHTNOW_API_URL, or sign in for this address: run `rightnow login --json`.");
  }
  return { base, creds, env, fixed: false };
}

/** How long the revoke of a replaced sign-in may take: the bound a kit report has too. */
export const REVOKE_BOUND_MS = 3_000;

/**
 * A new sign-in saved here replaced `old` (`login --new`, `login --request`, another workspace): its refresh token is
 * held nowhere on this machine any more, so it is revoked on RightNow too, as logout revokes one. Only a sign-in for
 * this same address, and never the new one. Any failure is ignored: the console's Signed-in terminals page ends it.
 * It is best effort, so it is bounded short (REVOKE_BOUND_MS): a sign-in already saved never waits long on it, and a
 * wait over MCP still answers signed_in inside its margin.
 */
export async function revokeReplaced(base: string, old: Credentials | null, now: Credentials): Promise<void> {
  if (old === null || old.api !== base || typeof old.refresh_token !== "string" || old.refresh_token === "" || old.refresh_token === now.refresh_token) return;
  await revoke(base, old.refresh_token);
}

/** Revoke one refresh token on RightNow, best effort and bounded short (REVOKE_BOUND_MS). Any failure is ignored. */
async function revoke(base: string, token: string): Promise<void> {
  await call(base, { method: "POST", path: "/token/revoke", body: { token }, timeoutMs: REVOKE_BOUND_MS, retry: false }).catch(() => {});
}

/**
 * Save a pair the server has just issued (a code redeemed, a refresh, a browser exchange). `handle` is what it was
 * redeemed with (a device code, or a browser page's request id), when it was. A save that fails leaves the saved
 * sign-in as it was, or none (store.write), so the new pair is held nowhere as a sign-in: it is revoked on RightNow
 * (best effort, bounded as revokeReplaced is) before the save's own error goes on as it is. The sign-in saved before
 * is revoked too when the store no longer reads it as it was (its keychain entry could not be put back).
 */
export async function saveIssued(base: string, creds: Credentials, env: Env, handle?: string, vault: Vault | null = osVault(env)): Promise<void> {
  const before = await store.read(env, vault).catch(() => null);
  try {
    await store.write(creds, env, vault, handle);
  } catch (e) {
    await revoke(base, creds.refresh_token);
    const now = await store.read(env, vault).catch(() => null);
    if (before !== null && now?.refresh_token !== before.refresh_token) await revokeReplaced(base, before, creds);
    throw e;
  }
}

/** A refused RIGHTNOW_TOKEN: a sign-in here would not replace it, so the hint never sends the agent to `rightnow login`. */
function fixedRefused(code: "signed_out" | "token_expired" | "forbidden"): CliError {
  return new CliError(code, "RIGHTNOW_TOKEN was refused: it expired, was revoked, or is not this workspace's.", "auth", "Unset RIGHTNOW_TOKEN (or set a current one). `rightnow login` does not replace it.");
}

/**
 * A refresh under way in this process: one request for one refresh token, and every session holding that token waits
 * for its answer. The MCP server runs tool calls at once, each with its own session: a second refresh of the same token
 * waits for the first one instead of spending a token the server has just rotated. `refused` settles once the server
 * refused the token: from then on no rotated token is in flight, so a waiter whose call stops may leave.
 */
interface Flight {
  done: Promise<Credentials>;
  refused: Promise<void>;
  /** Each waiter's signal, null for one that never stops. */
  signals: (AbortSignal | null)[];
}

/** The refreshes under way, by config folder, address and the refresh token they spend. */
const refreshing = new Map<string, Flight>();

/**
 * How long a refused refresh looks for the pair another process saved, before it calls the sign-in ended. The server
 * refuses a refresh token spent a moment ago and keeps the session: the process that spent it saves the new pair.
 */
const ADOPT_WAIT_MS = 2_000;
const ADOPT_STEP_MS = 100;

/** An access token that ends within a minute is refreshed before it is sent. */
const ending = (c: Credentials): boolean => Date.parse(c.expires_utc) - Date.now() < 60_000;

/** The call stopped (Ctrl-C, the end of a call over MCP) while its refresh had not been answered: nothing was deleted. */
const stopped = (): CliError => new CliError("network", "The call stopped before the sign-in was refreshed.", "network", "Nothing was deleted. Run the same command again.");

async function refresh(s: Session, signal?: AbortSignal): Promise<void> {
  if (s.fixed) throw fixedRefused("token_expired");
  // Another command may have refreshed since this session read the sign-in (a run --wait or --watch holds one session
  // for hours). The refresh token held here is then spent: sent again past the server's grace it reads as a stolen
  // token, and the server ends the sign-in everywhere. The pair saved since is taken instead, and spent only when its
  // own access token is at its end too. Only a pair of this same workspace: a session never moves to the sign-in of
  // another workspace saved here meanwhile.
  const saved = await store.read(s.env);
  if (saved !== null && saved.api === s.base && saved.workspace.id === s.creds.workspace.id && saved.refresh_token !== s.creds.refresh_token) {
    s.creds = saved;
    if (!ending(saved)) return;
  }
  if (signal?.aborted) throw stopped();
  const used = s.creds.refresh_token;
  const key = `${configDir(s.env)}\n${s.base}\n${used}`;
  let flight = refreshing.get(key);
  if (flight === undefined) {
    let onRefused = (): void => {};
    const f: Flight = { done: Promise.resolve(s.creds), refused: new Promise<void>((done) => (onRefused = done)), signals: [] };
    f.done = rotate(s.base, s.env, used, s.creds.workspace.id, onRefused, () => f.signals.every((x) => x !== null && x.aborted)).finally(() => refreshing.delete(key));
    f.done.catch(() => {}); // every waiter may have left: the answer is still read here
    refreshing.set(key, f);
    flight = f;
  }
  flight.signals.push(signal ?? null);
  s.creds = await answer(flight, signal);
}

/**
 * The flight's answer for one waiter. A rotation is never left halfway (the server rotates the token, so leaving before
 * the new pair is saved would end the sign-in); once the server refused the token, a stop of this call ends its wait.
 */
function answer(f: Flight, signal?: AbortSignal): Promise<Credentials> {
  if (!signal) return f.done;
  return new Promise<Credentials>((resolve, reject) => {
    let settled = false;
    const leave = (): void => reject(stopped());
    void f.refused.then(() => {
      if (settled) return;
      if (signal.aborted) leave();
      else signal.addEventListener("abort", leave, { once: true });
    });
    f.done.then(resolve, reject).finally(() => {
      settled = true;
      signal.removeEventListener("abort", leave);
    });
  });
}

/** A signal held while a pair the server issued is saved (a refresh, a device code redeemed). */
export type HeldSignal = "SIGINT" | "SIGTERM" | "SIGHUP";

/** Where a stop comes from while a pair is saved (holdStops), and how the CLI ends after it: the process, or a test's stand-in. */
export interface RefreshStops {
  listeners(signal: HeldSignal): number;
  on(signal: HeldSignal, stop: () => void): unknown;
  off(signal: HeldSignal, stop: () => void): unknown;
  exit(code: number): void;
  say(line: string): void;
}

const PROCESS_STOPS: RefreshStops = {
  listeners: (signal) => process.listenerCount(signal),
  on: (signal, stop) => process.on(signal, stop),
  off: (signal, stop) => process.off(signal, stop),
  exit: (code) => process.exit(code),
  say: (line) => void process.stderr.write(`${line}\n`),
};

let refreshStops: RefreshStops = PROCESS_STOPS;

/** Test seam: the stops holdStops holds (none given: the process's own again). */
export function setRefreshStops(s?: RefreshStops): void {
  refreshStops = s ?? PROCESS_STOPS;
}

const HELD_EXIT: Record<HeldSignal, number> = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };

interface Holding {
  holds: number;
  got: HeldSignal | null;
  added: { signal: HeldSignal; stop: () => void }[];
  via: RefreshStops;
}

/** The stops held in this process: one set of listeners, however many holds are under way. */
let holding: Holding | null = null;

/**
 * Hold Ctrl-C, SIGTERM and a hangup while the server issues a pair and this machine saves it: a refresh (the server
 * rotates the refresh token as it answers) or a device code redeemed (the code is spent as it answers). A CLI that
 * ended before the save would end the sign-in, or leave a live one held nowhere. Only a signal nothing else listens to
 * is held (run --watch, run --wait and logs --follow keep their own; a detached verify and the sign-in keeper ignore a
 * hangup). One that arrives ends the CLI once the last hold is released (the pair saved, or the call failed), with
 * 130, 143 or 129. The first Ctrl-C or SIGTERM says so on stderr at once; a hangup says nothing, as its terminal is
 * gone. A hard kill cannot be held. Returns the release.
 */
export function holdStops(env: Env): () => void {
  if (holding === null) {
    const h: Holding = { holds: 0, got: null, added: [], via: refreshStops };
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      if (h.via.listeners(signal) > 0) continue;
      const stop = (): void => {
        if (h.got !== null) return;
        h.got = signal;
        if (signal !== "SIGHUP") h.via.say(`${marks(env).going} Stopping once the sign-in is saved.`);
      };
      h.via.on(signal, stop);
      h.added.push({ signal, stop });
    }
    holding = h;
  }
  const h = holding;
  h.holds++;
  return () => {
    h.holds--;
    if (h.holds > 0) return;
    if (holding === h) holding = null;
    for (const a of h.added) h.via.off(a.signal, a.stop);
    if (h.got !== null) h.via.exit(HELD_EXIT[h.got]);
  };
}

/**
 * Spend `used` once and save the new pair; or, when the server refuses it, the pair another process saved for it. The
 * look for that pair ends early, deleting nothing, once every call waiting on it has stopped (`gone`). A stop that
 * arrives while the refresh is sent is held until the new pair is saved, or revoked when it could not be (holdStops,
 * saveIssued).
 */
async function rotate(base: string, env: Env, used: string, workspaceId: string, refused: () => void, gone: () => boolean): Promise<Credentials> {
  const release = holdStops(env);
  try {
    const r = await call<unknown>(base, { method: "POST", path: "/token/refresh", body: { refresh_token: used, client_id: CLIENT_ID }, pass: [400, 401] });
    if (r.status === 200) {
      const creds = toCredentials(base, r.body);
      await saveIssued(base, creds, env);
      return creds;
    }
  } finally {
    release();
  }
  refused();
  // Another rightnow process may have refreshed first: its new pair, for this same address and workspace, can land a
  // moment after this refusal.
  const theirs = (c: Credentials | null): Credentials | null =>
    c !== null && c.api === base && c.workspace.id === workspaceId && c.refresh_token !== used ? c : null;
  const until = Date.now() + ADOPT_WAIT_MS;
  for (;;) {
    const again = theirs(await store.read(env));
    if (again !== null) return again;
    if (gone()) throw stopped();
    if (Date.now() >= until) break;
    await Bun.sleep(ADOPT_STEP_MS);
  }
  // Read once more right before anything goes: only the sign-in that spent `used` is deleted, never a newer one (of
  // this workspace or another), and never a sign-in still waiting in a browser or on a code.
  const last = await store.read(env);
  if (theirs(last) !== null) return last as Credentials;
  if (last !== null && last.api === base && last.refresh_token === used) await store.clearCredentials(env);
  throw new CliError("signed_out", "The sign-in has ended.", "auth", SIGN_IN_HINT, { human: signIn() });
}

/**
 * Refresh the access token now when it ends within a minute, as every call does first. A RIGHTNOW_TOKEN is used as it
 * is. A refresh that starts is let finish: the server rotates the refresh token, so cutting it off before the new one
 * is saved would end the sign-in. Only the look for another process's pair, after the server refused the token, ends
 * when `signal` stops the call.
 */
export async function freshen(s: Session, signal?: AbortSignal): Promise<void> {
  if (!s.fixed && ending(s.creds)) await refresh(s, signal);
}

/** One API call as the signed-in workspace. */
export async function authed<T>(s: Session, c: Omit<Call, "token">): Promise<Answer<T>> {
  await freshen(s, c.signal);
  try {
    return await call<T>(s.base, { ...c, token: s.creds.access_token });
  } catch (e) {
    if (!(e instanceof CliError) || e.exit !== "auth") throw e;
    // A token that may not order is not a refused token: it is one made without that scope.
    if (s.fixed && e.code === "insufficient_scope") {
      throw new CliError("insufficient_scope", "RIGHTNOW_TOKEN may not ask RightNow for an optimization.", "auth", "Unset RIGHTNOW_TOKEN and run `rightnow login --request --json`, or set a token from a sign-in made that way.");
    }
    if (s.fixed) throw fixedRefused(e.code === "token_expired" || e.code === "forbidden" ? e.code : "signed_out");
    if (e.code !== "token_expired") throw e;
    await refresh(s, c.signal);
    return call<T>(s.base, { ...c, token: s.creds.access_token });
  }
}
