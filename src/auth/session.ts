import { existsSync } from "node:fs";
import { apiBase, call, type Answer, type Call } from "../api/client.ts";
import { END_SESSION_URL, ERRORS, SIGN_IN_ANEW, SIGN_IN_HINT } from "../core/codes.ts";
import { CliError, isBlockedHere, isWorkspaceMismatch, signedOut, writeLast } from "../core/errors.ts";
import { checkReadWorkspace } from "../core/read-workspace.ts";
import { accessRecoveryWords, signIn, signInStep } from "../core/human.ts";
import { humanLoginLine, nextLine, type Next } from "../core/output.ts";
import { marks } from "../core/style.ts";
import { configDir, keychainUnread, osVault, SAVE_HELD_MS, store, type Credentials, type Vault } from "./store.ts";
import { forgetRunReferences } from "../profiles/run-record.ts";
import { standsHere } from "../own/road.ts";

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
  /** The keychain the sign-in is read from and saved to: the OS keychain when not given (tests pass their own). */
  vault?: Vault | null;
}

/** The keychain a session reads and saves its sign-in with. */
const vaultOf = (s: Session): Vault | null => (s.vault === undefined ? osVault(s.env) : s.vault);

const TOKEN = /^[\x21-\x7e]{16,4096}$/;

/**
 * A kit key (2.6.19): made by an owner in the console for a machine that deploys, set as RIGHTNOW_TOKEN from its secret
 * store. It downloads the kits it was made for and says whose it is, and opens nothing else.
 */
const KIT_KEY = /^rnkit_[A-Za-z0-9_-]{43}$/;
function fixedToken(env: Env): string | undefined {
  const raw = env.RIGHTNOW_TOKEN, trimmed = raw?.trim();
  return trimmed?.startsWith("rnkit_") ? trimmed : raw;
}
export const isKitKey = (s: Pick<Session, "fixed" | "creds">): boolean => s.fixed && KIT_KEY.test(s.creds.access_token);
/** The same, read before any session is made: a long step that would end in a send a kit key may not make. */
export const kitKeySet = (env: Env): boolean => KIT_KEY.test(fixedToken(env) ?? "");
const KIT_KEY_OPENS = /^\/(?:me|optimizations\/[^/]+\/kit)$/;
const WHERE_MADE = "An owner of the workspace makes one on the run's Kit page: Key for a server.";
const ASK_AN_OWNER = "Ask an owner of the workspace for a new one: it is made on the run's Kit page: Key for a server. Set it in your deploy system's secret store.";

/** What the CLI says itself, with nothing sent: RightNow would only refuse it, and count the refusal. */
export const kitKeyOnly = (): CliError =>
  new CliError("kit_key_only", "RIGHTNOW_TOKEN holds a key for a server, and that key only downloads kits.", "refused", "Nothing was sent. Keep the key for a server in place. Ask a workspace owner about this action.");

/** The hint after a sign-in that failed on the server's side: start again, and update rightnow if it repeats. */
export const SIGN_IN_AGAIN = writeLast(`${SIGN_IN_ANEW} If it repeats, update rightnow with its installer.`);

/**
 * Text that somebody else chose never carries a sign into a terminal that nobody sees: no control character (no escape
 * sequence), none that turns the direction of the writing, and none that has no width, so a name reads as what it is.
 */
export function clean(s: string, max = 120): string {
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, "?").slice(0, max);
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
    workspace: { id: ws.id as string, name: clean(ws.name as string), ...(a.role === "admin" && { role: "admin" as const }) },
  };
}

export async function current(env: Env = process.env, vault: Vault | null = osVault(env)): Promise<Session> {
  const base = apiBase(env);
  const t = fixedToken(env);
  if (t !== undefined && t !== "") {
    // A key cut short by a copy is said here: RightNow would only answer that it knows no such key.
    if (t.startsWith("rnkit_") && !KIT_KEY.test(t)) throw new CliError("usage", "RIGHTNOW_TOKEN starts like a key for a server and is not a whole one.", "usage", `Set the whole key, or unset RIGHTNOW_TOKEN. Nothing was sent. A key is shown once, when it is made. ${WHERE_MADE}`);
    if (!TOKEN.test(t)) throw new CliError("usage", "RIGHTNOW_TOKEN is not a token.", "usage", `Unset RIGHTNOW_TOKEN, or set a current one. Nothing was sent. A key for a server starts with rnkit_. ${WHERE_MADE}`);
    return { base, env, fixed: true, creds: { api: base, access_token: t, refresh_token: "", expires_utc: "9999-12-31T00:00:00Z", workspace: { id: "", name: "" } } };
  }
  await settleLegacy(env, vault);
  // One read decides: a file that is there but does not read, or tokens a keychain this read could not reach, is never
  // told as no sign-in at all.
  const read = await store.readOr(env, vault);
  if ("miss" in read) {
    if (read.miss === "keychain_unread") throw keychainUnread(env);
    const message = read.miss === "unreadable" ? "The sign-in saved on this machine could not be read, so it was not used." : "You are not signed in.";
    const e = new CliError("signed_out", message, "auth", SIGN_IN_HINT, { human: signIn() });
    throw signedOut(e, read.miss === "unreadable" ? e : { title: message });
  }
  const creds = read.creds;
  if (creds.api !== base) {
    throw new CliError("other_api", "The saved sign-in belongs to another RightNow address, so it is not sent here.", "auth", "Unset RIGHTNOW_API_URL, or sign in for this address: run `rightnow login --json`.");
  }
  return { base, creds, env, fixed: false, vault };
}

export { keychainUnread } from "./store.ts";

/**
 * A call that has RightNow issue a pair (a refresh spends its refresh token, a device poll redeems its code): how long
 * each send waits for its answer, and the pause before the one repeat after a lost answer. RightNow answers a repeat
 * from the same client within 30 s of the first send with the pair it issued then, so both sends and the pause fit in
 * that window (12 + 2 + 12 s). A test may set them.
 */
export const ISSUE = { timeoutMs: 12_000, againMs: 2_000 };

/** A gateway on the way that lost RightNow's answer: a bad one from it (502), or none in time (504). */
const LOST_STATUS = [502, 504] as const;

/** A send whose answer was lost on the way: its connection broke, its time ran out, or its answer was cut off. */
const lostOnTheWay = (e: unknown): boolean =>
  e instanceof CliError && e.code === "network" && (e.data?.cause === "reset" || e.data?.cause === "timeout" || e.data?.cause === "answer_lost");

/**
 * A call that issues a pair, sent at most twice: once more with the very same body, ISSUE.againMs later, when the first
 * answer was lost on the way (lostOnTheWay, a 502 or a 504), as RightNow may have issued the pair already. Its repeat
 * gets that same pair, or, where RightNow cannot answer a repeat, the answer a spent token or code gets. `lost` is told
 * before the repeat leaves. Any other answer or error of the first send is the call's.
 */
export async function issue<T>(base: string, c: Call, pause: (ms: number) => Promise<unknown> = (ms) => Bun.sleep(ms), lost?: () => void): Promise<Answer<T>> {
  const once: Call = { ...c, timeoutMs: ISSUE.timeoutMs };
  try {
    const first = await call<T>(base, { ...once, pass: [...(c.pass ?? []), ...LOST_STATUS] });
    if (!(LOST_STATUS as readonly number[]).includes(first.status) || c.pass?.includes(first.status)) return first;
  } catch (e) {
    if (!lostOnTheWay(e)) throw e;
  }
  lost?.();
  await pause(ISSUE.againMs);
  return call<T>(base, once);
}

/** The workspace id RightNow names in an answer (GET /me, a refresh), or null. */
function workspaceIdOf(body: unknown): string | null {
  const ws = (body as { workspace?: { id?: unknown } } | null)?.workspace;
  return typeof ws?.id === "string" && ws.id !== "" ? ws.id : null;
}

/**
 * A sign-in an older CLI saved in the keychain names its tokens by the address alone, so another config folder of this
 * OS user may have written them last (O4). They are this folder's only once RightNow names, for them, the
 * workspace this folder's file names: GET /me while the access token works, else a refresh, whose answer names it too
 * (and is held through a stop, as every refresh is). The same workspace: the pair moves to this folder's own entry, and
 * the entry an older CLI reads stays, kept in step (store.settleLegacy). Another workspace: this folder's record goes,
 * so it reads as signed out, and the entry stays for the folder it belongs to, with the pair the refresh rotated put
 * back there. A sign-in RightNow no longer takes goes the same way, but never on the refusal alone: another command may
 * be moving this same sign-in (its refresh spent the token a moment before this one, and it saves the new pair a moment
 * after), so the record and the entry are read again for ADOPT_WAIT_MS first, as rotate() does, and a sign-in moved
 * meanwhile is read anew. The whole settle holds the config folder's settle lock (store.lockSettle), so two commands
 * of this CLI never move the same sign-in at once. The tokens go only to the address the record names, and only when
 * that is this call's own address. A network failure leaves everything as it is and throws: the next command tries
 * again.
 */
export async function settleLegacy(env: Env, vault: Vault | null = osVault(env)): Promise<void> {
  if ((await store.readLegacy(env, vault)) === null) return;
  // Strict: a move never runs beside a refresh or a sign-out another command holds the lock for.
  const release = await store.lockSettle(env, { strict: true });
  try {
    await settleHeld(env, vault);
  } finally {
    release();
  }
}

/** settleLegacy's own steps, while its caller holds the settle lock. */
async function settleHeld(env: Env, vault: Vault | null): Promise<void> {
  for (let tries = 0; tries < 2; tries++) {
    const old = await store.readLegacy(env, vault);
    if (old === null || old.api !== apiBase(env)) return;
    // A pair this CLI wrote there for another workspace than this record names is another folder's moved sign-in
    // (store.entryWorkspace): this folder's record goes, and nothing is sent. Proving it here would spend that folder's
    // refresh token, and the folder that moved it would then send a spent one, which RightNow reads as a stolen token.
    const named = await store.entryWorkspace(old, env, vault);
    if (named !== null && named !== old.workspace.id) {
      if (await store.settleLegacy(old, null, null, env, vault)) return;
      continue;
    }
    const base = old.api;
    const me = await call<unknown>(base, { method: "GET", path: "/me", token: old.access_token, timeoutMs: 15_000, pass: [401], signInStep: true });
    if (me.status === 200) {
      const mine = workspaceIdOf(me.body) === old.workspace.id ? old : null;
      if (await store.settleLegacy(old, mine, null, env, vault)) return;
      continue;
    }
    if (errorCode(me.body) === "token_expired") {
      const release = holdStops(env);
      try {
        // A lost answer is sent once more with the same token (issue): RightNow may already have rotated it.
        const r = await issue<unknown>(base, { method: "POST", path: "/token/refresh", body: { refresh_token: old.refresh_token, client_id: CLIENT_ID }, pass: [400, 401] });
        if (r.status === 200) {
          const rotated = toCredentials(base, r.body);
          const mine = rotated.workspace.id === old.workspace.id ? rotated : null;
          const back = mine === null ? rotated : null;
          const settled = await store.settleLegacy(old, mine, back, env, vault).catch(async (e: unknown) => {
            // A rotated pair this machine could not save is held nowhere: it is ended on RightNow too.
            if (mine !== null) await revoke(base, mine.refresh_token);
            throw e;
          });
          if (settled) return;
          // Something wrote the record or the entry meanwhile: a pair rotated here is held nowhere, so it is ended.
          await revoke(base, rotated.refresh_token);
          continue;
        }
      } finally {
        release();
      }
    }
    // RightNow refused the pair: a refresh token another command spent a moment ago reads the same as a sign-in that
    // ended. Only a record that still holds the refused pair once the look ends goes, and store.settleLegacy reads it
    // once more right before.
    if (await movedMeanwhile(old, env, vault)) continue;
    if (await store.settleLegacy(old, null, null, env, vault)) return;
  }
}

/**
 * What stands beside a moved sign-in in the entry named by the address alone, once proveUnnamed looked: nothing to
 * prove ("none", or a pair it took as this folder's own), another workspace's sign-in ("theirs": this folder's own pair
 * goes on), or a pair RightNow could not name ("unproved": this folder's own refresh token is not sent).
 */
type Beside = "none" | "theirs" | "unproved";

/**
 * What a call already knows of one refresh token of this folder, before proveUnnamed looks: RightNow still takes it
 * (`current`: its access token answered token_expired, so the pair is the one RightNow holds now), or it does not (its
 * access token answered unauthorized, or the refresh itself was refused).
 */
interface Known {
  refresh: string;
  current: boolean;
}

/**
 * Whether RightNow still takes this folder's own pair, by its access token (GET /me): 200, or 401 token_expired (an
 * access token RightNow knows and that only ended), proves its refresh token is the current one. Any other 401 says it
 * is not: the pair was rotated away, or revoked. A 403 (account_held, forbidden) proves nothing either way, so it is
 * thrown as it is, as is a network failure.
 */
async function ownCurrent(base: string, accessToken: string): Promise<boolean> {
  const me = await call<unknown>(base, { method: "GET", path: "/me", token: accessToken, timeoutMs: 15_000, pass: [401], signInStep: true });
  return me.status === 200 || errorCode(me.body) === "token_expired";
}

/**
 * A moved sign-in's entry named by the address alone may hold another pair than this folder's own, naming no workspace
 * (store.readUnnamed): an older CLI wrote it there. It may be this sign-in, rotated by an older CLI that read it there:
 * this folder's own refresh token is then spent, and sent again it reads as a stolen token, so RightNow ends the
 * session. Or it is another folder's sign-in, or one that ended long ago. This folder's own pair is asked about first:
 * while RightNow still takes it (ownCurrent, or `known` when the call already holds that answer, with no call sent),
 * its refresh token is not spent, so it is refreshed as it is and the pair beside it is never taken ("none"). Only when
 * RightNow no longer takes it (unauthorized, or a refused refresh) is the pair beside it proved: GET /me with it, and
 * nothing else is sent. RightNow names this record's workspace, and the pair is taken as this folder's own
 * (store.adoptUnnamed); it names another one, and the pair is that folder's; anything else (its access token ended or is
 * gone, a 403, or RightNow did not say which workspace), and the pair stays unproved. A network failure throws. It holds
 * the settle lock, so a logout or a move under way here ends first.
 */
async function proveUnnamed(env: Env, vault: Vault | null, known?: Known): Promise<Beside> {
  if ((await store.readUnnamed(env, vault).catch(() => null)) === null) return "none";
  const release = await store.lockSettle(env);
  try {
    for (let tries = 0; tries < 2; tries++) {
      const u = await store.readUnnamed(env, vault);
      if (u === null || u.pair.api !== apiBase(env)) return "none";
      const ours = known !== undefined && known.refresh === u.own ? known.current : u.ownAccess !== null && (await ownCurrent(u.pair.api, u.ownAccess));
      if (ours) return "none";
      const me = await call<unknown>(u.pair.api, { method: "GET", path: "/me", token: u.pair.access_token, timeoutMs: 15_000, pass: [401, 403], signInStep: true });
      const named = me.status === 200 ? workspaceIdOf(me.body) : null;
      if (named === null) return "unproved";
      if (named !== u.pair.workspace.id) return "theirs";
      if (await store.adoptUnnamed(u.pair, u.own, env, vault)) return "none";
    }
    return (await store.readUnnamed(env, vault)) === null ? "none" : "unproved";
  } finally {
    release();
  }
}

/** A moved sign-in whose own refresh token was held back: proveUnnamed could not name the pair an older CLI wrote beside it. */
const heldBack = (): CliError =>
  new CliError("signed_out", "The sign-in here was not refreshed: an older rightnow CLI saved another sign-in beside it, and RightNow could not say which workspace that one is in.", "auth",
    `Nothing was sent or deleted. ${SIGN_IN_HINT}`, { human: signIn() });

/**
 * Whether an older CLI's keychain sign-in (`old`, as readLegacy read it) moved within ADOPT_WAIT_MS: another command
 * settled it (its record names an entry of its own now, or is gone), or a newer pair was written to its entry.
 */
async function movedMeanwhile(old: Credentials, env: Env, vault: Vault | null): Promise<boolean> {
  const until = Date.now() + ADOPT_WAIT_MS;
  for (;;) {
    const now = await store.readLegacy(env, vault).catch(() => null);
    if (now === null || now.api !== old.api || now.workspace.id !== old.workspace.id || now.refresh_token !== old.refresh_token) return true;
    if (Date.now() >= until) return false;
    await Bun.sleep(ADOPT_STEP_MS);
  }
}

/**
 * Sign out here (logout). True means the saved pair's requests were acknowledged. The server deliberately does
 * not say whether either token matched. False means we could not complete the requests. "unreadable" means a
 * damaged record could not be used, even via store.orphan. Null means there was no sign-in. A
 * sign-in whose tokens a keychain holds that this session cannot read is never read as none: nothing is deleted, and
 * keychain_unread is thrown, so its tokens never stay behind with no record that names them.
 *
 * An older CLI's keychain sign-in is ended on RightNow only once it is proved this folder's own (settleLegacy): its
 * entry, named by the address alone, may hold another config folder's sign-in (O4). One that could not be proved
 * (RightNow not reached) is sent nowhere, and still leaves this machine: its entry goes with its record
 * (store.clearLegacy), and the answer is false, so the person ends the session in the console. Never "nothing to do"
 * over tokens still saved here. A sign-in moved from that entry takes it along too (store.clear with logout). All of
 * it holds the settle lock, so a settle under way in another command ends first and this logout reads what it saved.
 */
export const signOut = (env: Env, vault: Vault | null = osVault(env)): Promise<SignedOut | "unreadable" | null> => store.leaving(() => endHere(env, vault));

async function endHere(env: Env, vault: Vault | null): Promise<SignedOut | "unreadable" | null> {
  // Strict: a sign-out never runs beside a refresh, whose save would bring the sign-in back after the clear. A folder
  // that is not there holds no sign-in to keep apart.
  const release = existsSync(configDir(env)) ? await store.lockSettle(env, { strict: true }) : () => {};
  try {
    if ((await store.readLegacy(env, vault).catch(() => null)) !== null) await settleHeld(env, vault).catch(() => {});
    const unproved = await store.readLegacy(env, vault).catch(() => null);
    if (unproved !== null) {
      await store.clearLegacy(unproved, env, vault);
      forgetRunReferences(unproved.api, env);
      return false;
    }
    // One read decides: a keychain that refuses this read is never read again and then cleared as if it were none.
    const read = await store.readOr(env, vault);
    if ("miss" in read) {
      if (read.miss === "keychain_unread") throw keychainUnread(env);
      // A record that no longer reads may still have left its tokens in the keychain, named for this folder there
      // (store.orphan). Ask RightNow to end that sign-in too.
      const orphan = read.miss === "unreadable" ? await store.orphan(env, vault).catch(() => null) : null;
      const requested: SignedOut = orphan !== null && (await endOnServer(env, orphan));
      await clearAfter(env, vault, requested);
      forgetRunReferences(orphan?.api, env);
      return requested ? requested : read.miss === "unreadable" ? "unreadable" : null;
    }
    const requested = await endOnServer(env, read.creds);
    await clearAfter(env, vault, requested);
    forgetRunReferences(read.creds.api, env);
    return requested;
  } finally {
    release();
  }
}

/** What RightNow says of an access token: taken, not taken, or no word on it. One that only ran out is no word: it ends by itself. */
async function tokenTaken(base: string, token: string): Promise<boolean | null> {
  try {
    const me = await call<unknown>(base, { method: "GET", path: "/me", token, timeoutMs: 5_000, retry: false, pass: [401], signInStep: true });
    return me.status === 200 ? true : me.status === 401 && errorCode(me.body) !== "token_expired" ? false : null;
  } catch {
    return null;
  }
}

/**
 * The saved login only. Even a valid saved login may belong to another API address. "ended": RightNow took this sign-in before,
 * both tokens were acknowledged, and it takes it no more. An acknowledgement alone is the same for a token that it never knew.
 */
export async function endOnServer(env: Env, creds: Credentials): Promise<SignedOut> {
  try {
    const base = apiBase(env), token = creds.access_token;
    if (creds.api !== base) return false;
    const before = token === env.RIGHTNOW_TOKEN || !TOKEN.test(token) ? null : await tokenTaken(base, token);
    if (!(await requestPairEnd(base, creds, 20_000, env.RIGHTNOW_TOKEN, 2))) return false;
    if (before !== true) return true;
    let after = await tokenTaken(base, token);
    // An answer from a moment ago can still stand somewhere on the way.
    if (after === true) {
      await new Promise(done => setTimeout(done, 1_000));
      after = await tokenTaken(base, token);
    }
    return after === null ? true : after ? false : "ended";
  } catch {
    return false;
  }
}

/**
 * A saved refresh token may already have rotated. Try the saved access token first, then the refresh token
 * under the same deadline. An empty 200 is the same for known and unknown tokens. `tries`: how often one is sent while
 * no answer comes that can be read, or one that says RightNow is busy. Any other answer stands. To end a sign-in twice changes nothing.
 */
async function requestPairEnd(base: string, pair: Pick<Credentials, "access_token" | "refresh_token">, bound: number, fixed?: string, tries = 1): Promise<boolean> {
  const until = performance.now() + bound;
  let complete = true;
  for (const token of new Set([pair.access_token, pair.refresh_token])) {
    const left = () => Math.floor(until - performance.now());
    if (left() <= 0) return false;
    if (token === fixed || !TOKEN.test(token)) {
      complete = false;
      continue;
    }
    const send = () => call(base, { method: "POST", path: "/token/revoke", body: { token }, timeoutMs: Math.min(left(), 10_000), retry: false }).catch((e: unknown) => (e instanceof CliError && e.exit === "network" ? "lost" as const : null));
    let reply = await send();
    for (let i = 1; i < tries && reply === "lost" && left() > 1_500; i++) {
      await new Promise(done => setTimeout(done, 1_000));
      reply = await send();
    }
    if (reply === "lost" || reply?.status !== 200 || !reply.body || typeof reply.body !== "object" || Array.isArray(reply.body) || Object.keys(reply.body).length) complete = false;
  }
  return complete;
}

/** What came of a sign-out: "ended", read back. True: both tokens were acknowledged, and no read could prove more. False: not confirmed, or RightNow still takes it. */
export type SignedOut = boolean | "ended";
/** Keep the legacy key. A successful submission alone proves no server-side match: only the read after it does. */
export function revokeResult(requested: SignedOut) {
  return requested
    ? { revoked: requested === "ended" ? true : null, revocation_requested: true, end_session_url: END_SESSION_URL }
    : { revoked: false, end_session_url: END_SESSION_URL };
}

/** A local write error stays visible even when the server answered both requests. */
async function clearAfter(env: Env, vault: Vault | null, requested: SignedOut): Promise<void> {
  try {
    await store.clear(env, vault, true);
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    const hint = `${e.hint ?? ""} In the console, check Signed-in terminals (${END_SESSION_URL}).`.trim();
    throw new CliError(e.code, e.message, e.exit, hint, { data: { ...e.data, ...revokeResult(requested) } });
  }
}

/** The error code of an API answer: a plain string, or an error object's code. */
function errorCode(body: unknown): string {
  const e = (body as { error?: unknown } | null)?.error;
  return typeof e === "string" ? e : typeof (e as { code?: unknown } | undefined)?.code === "string" ? (e as { code: string }).code : "";
}

/** How long the revoke of a replaced sign-in may take: the bound a kit report has too. */
export const REVOKE_BOUND_MS = 3_000;

/**
 * A new sign-in saved here replaced `old` (`login --new`, `login --request`, another workspace). Ask RightNow
 * to end the old pair as logout does. Only a sign-in for
 * this same address, and never the new one. Any failure is ignored: the console's Signed-in terminals page ends it.
 * It is best effort, so it is bounded short (REVOKE_BOUND_MS): a sign-in already saved never waits long on it, and a
 * wait over MCP still answers signed_in inside its margin.
 */
export async function revokeReplaced(base: string, old: Credentials | null, now: Credentials): Promise<void> {
  if (old === null || old.api !== base || now.api !== base || !old.refresh_token) return;
  if ([old.access_token, old.refresh_token].some((t) => t === now.access_token || t === now.refresh_token)) return;
  await requestPairEnd(base, old, REVOKE_BOUND_MS);
}

/** Revoke one refresh token on RightNow, best effort and bounded short (REVOKE_BOUND_MS). Any failure is ignored. */
export async function revoke(base: string, token: string): Promise<void> {
  await call(base, { method: "POST", path: "/token/revoke", body: { token }, timeoutMs: REVOKE_BOUND_MS, retry: false }).catch(() => {});
}

/**
 * Why a pair the server just issued is not let in, before anything is saved (login --workspace): the Allow or the code
 * came from another workspace than the one asked for, or RightNow did not say which. The pair is then revoked, and the
 * sign-in saved here stays as it was (S1).
 */
export type Refusal = "other_workspace" | "workspace_unverified";

/** A check of a pair the server just issued, run before it is saved: null lets it in. */
export type Admit = (creds: Credentials) => Promise<Refusal | null>;

/** What on this computer hangs on the sign-in that is saved here: a paid run by its number, the offer of a rightnow connect at work, or an offer that cannot be read. */
export interface Stands { what: "run" | "offer" | "unread"; run: string | null }
const STANDS_REASON = { run: "run_stands_here", offer: "offer_stands_here", unread: "offer_unread" } as const;
export type StandsReason = (typeof STANDS_REASON)[Stands["what"]];
export const standsReason = (s: Stands): StandsReason => STANDS_REASON[s.what];
/** Whether the same stood here when this sign-in began, so that whoever began it was told or could end nothing by it. */
const sameStands = (a: Stands, b: Stands | null): boolean => b !== null && a.what === b.what && a.run === b.run;

/** A refused workspace ends this attempt. A new authorization is a separate decision. */
export function refusedPair(why: Refusal): CliError {
  const reason = why === "other_workspace"
    ? "That sign-in was for another workspace."
    : "RightNow could not confirm the workspace for that sign-in.";
  return Object.assign(new CliError(why, reason + " The new sign-in was not saved.", "auth", ERRORS[why].next),
    { person: accessRecoveryWords(why) });
}

/**
 * A sign-in that ended with none: turned down, or expired before the Allow. Its hint, its next and the person's line
 * all name the same sign-in again (`retry`), with its scope and workspace kept, so the owner is asked for the same
 * permission once more and nothing else (rules 5 and 6).
 */
export function endedSignIn(code: "access_denied" | "code_expired", message: string, retry: Next): CliError {
  // Keep the local executable in argv and the wait command, out of the general error text.
  const example = nextLine({ ...retry, argv: ["rightnow", ...retry.argv.slice(1)] }, true);
  const hint = (code === "access_denied" ? SIGN_IN_ANEW : SIGN_IN_HINT).replaceAll("rightnow login --json", () => example);
  const line = humanLoginLine(retry);
  if (code === "access_denied") {
    return Object.assign(new CliError("access_denied", message, "auth", `Ask the person before you start again. ${hint}`, { next: [retry] }),
      { person: `If you want to try again, run\n${line}` });
  }
  return Object.assign(new CliError("code_expired", message, "auth", hint, { next: [retry], human: signInStep(retry) }),
    { person: `To start a new sign-in, run\n${line}` });
}

/**
 * A page opened by somebody who may not approve it: the page's no comes back at once, and it says who can. No code is
 * handed on and nobody is asked to forward a link: an owner signs in, in this computer's own browser.
 */
export const ownerNeeded = (retry: Next): CliError =>
  Object.assign(endedSignIn("access_denied", "The account in the browser cannot approve this sign-in. An owner of the workspace can.", retry),
    { person: `Sign in there as an owner, then run\n${humanLoginLine(retry)}` });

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
    // A read that failed says nothing of the sign-in saved before: only one that found another, or none, ends it.
    const now = await store.read(env, vault).catch(() => before);
    if (before !== null && now?.refresh_token !== before.refresh_token) await revokeReplaced(base, before, creds);
    throw e;
  }
  // Only a committed replacement clears names. A refresh of this sign-in
  // keeps them. A local cleanup error must never revoke a saved sign-in or
  // skip settling the pending login. Unsafe indexes still refuse every read.
  if (handle !== undefined || (before && (before.api !== base || before.workspace.id !== creds.workspace.id))) {
    try { forgetRunReferences(before?.api ?? base, env); } catch {}
  }
}

/**
 * A code or a page approved after a newer sign-in on this machine replaced it (`login --new`, another sign-in started
 * since) or a sign-out ended it: its pair was revoked at once, and nothing here was saved or ended.
 */
export const replacedSignIn = (): CliError =>
  new CliError("signed_out", "A newer sign-in on this machine, or a sign-out, replaced this sign-in, so it was ended and not saved.", "auth",
    "Nothing here changed. Run `rightnow whoami --json` to see the sign-in this machine holds now.");

/** Whether this very pair is the sign-in that is saved here now. */
const savedAlready = async (creds: Credentials, env: Env): Promise<boolean> => {
  const saved = await store.read(env).catch(() => null);
  return saved !== null && saved.api === creds.api && saved.refresh_token === creds.refresh_token;
};
/**
 * Save a pair a code or a page just issued (`handle`: what it was redeemed with), only while this sign-in's own pending
 * record still names it (`ours`): under the config folder's settle lock, held strictly, so the look and the save are
 * one step that a `login --new`, a sign-out or another sign-in started since never lands between. A record that names
 * it no more means a newer sign-in or a sign-out won: the pair is revoked at once, nothing is saved, nothing else is
 * revoked, and the answer is `saved: false`. Saved, `clear` ends the record (still under the lock) while `ours` still
 * holds: every pending record and rewrite of one is written under this same lock (store.putPending), so a newer
 * sign-in started during the save (on Windows it takes up to a second) writes its record after this clear, never
 * before it, and a record written without the lock (an older CLI's) is never this sign-in's to clear. The sign-in this
 * one replaced (`old`, null when none) is handed back, for the caller to revoke once it may wait on RightNow. A lock
 * that does not come in time, a pending record that cannot be read (another program holds it open), or a save that
 * fails, revokes the pair too (saveIssued), and the error goes on.
 * `stood` is what hung on the saved sign-in when this one began. Anything else that hangs on it now, a run above all,
 * began since and would be lost: the pair is revoked, the saved sign-in stays, and `stands` says why.
 * Two commands can wait for one code. RightNow gives both the same pair, so the second finds it saved and ends nothing.
 */
export async function saveIfOurs(base: string, creds: Credentials, env: Env, handle: string, ours: () => boolean, clear: () => void, stood: Stands | null): Promise<{ saved: true; old: Credentials | null } | { saved: false; stands?: StandsReason }> {
  let unlock: () => void;
  try {
    unlock = await store.lockSettle(env, { strict: true });
  } catch (e) {
    if (!(await savedAlready(creds, env))) await revoke(base, creds.refresh_token);
    throw e;
  }
  try {
    // A pending record another program holds open past a read's wait (file_in_use) cannot be looked at: nothing is
    // saved, so the pair, held nowhere, is revoked before that error goes on.
    let mine: boolean, stands: Stands | null;
    try {
      mine = ours();
      stands = mine ? await standsHere(env) : null;
    } catch (e) {
      if (!(await savedAlready(creds, env))) await revoke(base, creds.refresh_token);
      throw e;
    }
    if (!mine) {
      if (await savedAlready(creds, env)) return { saved: true, old: null };
      await revoke(base, creds.refresh_token);
      return { saved: false };
    }
    if (stands !== null && !sameStands(stands, stood)) {
      await revoke(base, creds.refresh_token);
      return { saved: false, stands: standsReason(stands) };
    }
    // A record that no longer reads may have left its keychain tokens behind (store.orphan): they are the sign-in this
    // one replaces, ended on RightNow like any other.
    const old = (await store.read(env).catch(() => null)) ?? (await store.orphan(env).catch(() => null));
    await saveIssued(base, creds, env, handle);
    // Saved: a pending record held open now only stays behind, and the next login sweeps or answers it. The sign-in
    // this one replaced still goes back to the caller, to be ended on RightNow.
    try {
      if (ours()) clear();
    } catch {
      // the record stays behind
    }
    return { saved: true, old };
  } finally {
    unlock();
  }
}

/** What a refused read can say of the sign-in it used, from this computer alone: nothing is sent and no keychain is asked. */
export function signInHere(env: Env = process.env): { workspace?: string; token?: boolean } {
  if (env.RIGHTNOW_TOKEN) return { token: true };
  try {
    const saved = store.savedWorkspace(env);
    return saved && saved.api === apiBase(env) ? { workspace: saved.name } : {};
  } catch { return {}; }
}

/** A refused RIGHTNOW_TOKEN: a sign-in here would not replace it, so the hint never sends the agent to `rightnow login`. */
function fixedRefused(code: "signed_out" | "token_expired" | "forbidden"): CliError {
  if (code === "token_expired") return new CliError(code, "RIGHTNOW_TOKEN expired.", "auth", ERRORS.token_expired.next);
  return new CliError(code, "RIGHTNOW_TOKEN was refused: it expired, was revoked, or is not this workspace's.", "auth", "Unset RIGHTNOW_TOKEN (or set a current one). `rightnow login` does not replace it.");
}

/**
 * A refresh under way in this process: one request for one refresh token, and every session holding that token waits
 * for its answer. The MCP server runs tool calls at once, each with its own session: a second refresh of the same token
 * waits for the first one instead of spending a token the server has just rotated. `refused` settles once the server
 * refused the token: from then on no rotated token is in flight, so a waiter whose call stops may leave.
 */
interface Flight extends Turn {
  done: Promise<Credentials>;
  refused: Promise<void>;
  /** Each waiter's signal, null for one that never stops. */
  signals: (AbortSignal | null)[];
}

/** Where one refresh stands against the CLI's end: whether its request left, and whether the CLI is ending. */
interface Turn {
  /** When the refresh request was sent (Date.now()), null while it waits for the lock or reads the sign-in again. */
  sentAt: number | null;
  /** The CLI is ending (refreshesSettled): a refresh not sent yet gives up, and nothing of it is spent. */
  leaving: boolean;
}

/** The refreshes under way, by config folder, address and the refresh token they spend. */
const refreshing = new Map<string, Flight>();

/**
 * How long the CLI waits, at most, for a refresh it already sent before it ends, counted from the send: past a refresh's
 * two sends (12 s each, 2 s apart) and the save after it. A wait for another command's lock before the send is never
 * counted.
 */
export const REFRESH_SETTLE_MS = 45_000;

/**
 * Every refresh this process already sent, answered and saved (or failed), or `boundMs` passed since its send. The CLI
 * awaits it before it exits: a call may stop waiting on a refresh (a wait whose time ran out mid-refresh), but the
 * refresh goes on, and an exit before its save would leave the rotated pair held nowhere and the spent one saved. A
 * refresh not sent yet (waiting for another command's lock) gives up here instead, and sends nothing: an exit then costs
 * nothing, and it is never cut off halfway once it is sent late.
 */
export async function refreshesSettled(boundMs: number = REFRESH_SETTLE_MS): Promise<void> {
  const now = Date.now();
  const sent: Promise<void>[] = [];
  for (const f of refreshing.values()) {
    f.leaving = true;
    if (f.sentAt !== null) sent.push(within(f.done, f.sentAt + boundMs - now));
  }
  await Promise.all(sent);
}

/** `p` settled, or `ms` passed (at once when none is left). Never throws. */
async function within(p: Promise<unknown>, ms: number): Promise<void> {
  if (ms <= 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([p.then(() => {}, () => {}), new Promise<void>((done) => (timer = setTimeout(done, ms)))]);
  clearTimeout(timer);
}

/**
 * How long a refused refresh looks for the pair another process saved, before it calls the sign-in ended. The server
 * refuses a refresh token spent a moment ago and keeps the session: the process that spent it saves the new pair. That
 * process holds the settle lock until then, so where no lock stands one look is enough (store.renewalMayRun): a sign-in
 * that ended is said at once, and no command waits for a pair that nobody saves.
 */
const ADOPT_WAIT_MS = 2_000;
const ADOPT_STEP_MS = 100;

/** An access token that ends within a minute is refreshed before it is sent. */
const ending = (c: Credentials): boolean => Date.parse(c.expires_utc) - Date.now() < 60_000;

/** The call stopped (Ctrl-C, the end of a call over MCP) while its refresh had not been answered: nothing was deleted. */
const stopped = (): CliError => new CliError("network", "The call stopped before the sign-in was refreshed.", "network", "Nothing was deleted. Run the same command again.");

/**
 * The sign-in saved here now, as store.read reads it: this folder's own entry, or the newer pair a moved sign-in's
 * address-only entry holds (another config folder that moved the same sign-in rotated it there). With `settle`, a
 * record an older CLI saved meanwhile is proved and moved first (settleLegacy): an older CLI still running here reads
 * the address-only entry, and when it refreshes, it saves its record over this folder's, so the pair it rotated to is
 * read as this folder's own, never the spent one a session holds. So is a pair an older CLI rotated a moved sign-in to
 * in the address-only entry, once RightNow names this workspace for it (proveUnnamed, with what the caller knows of the
 * refresh token it held: `known`). A settle or a proof that fails (RightNow not reached) reads as no newer pair.
 */
async function savedNow(env: Env, vault: Vault | null, settle: boolean, known?: Known): Promise<Credentials | null> {
  if (settle) {
    await settleLegacy(env, vault).catch(() => {});
    await proveUnnamed(env, vault, known).catch(() => {});
  }
  return store.read(env, vault);
}

/**
 * `expired`: the call came here because RightNow answered token_expired for this session's access token. That answer
 * already says RightNow still takes this pair, so proveUnnamed sends nothing to learn it again.
 */
async function refresh(s: Session, signal?: AbortSignal, expired = false): Promise<void> {
  if (s.fixed) throw fixedRefused("token_expired");
  // Another command may have refreshed since this session read the sign-in (a run --wait or --watch holds one session
  // for hours). The refresh token held here is then spent: sent again past the server's grace it reads as a stolen
  // token, and the server ends the sign-in everywhere. The pair saved since is taken instead, and spent only when its
  // own access token is at its end too. Only a pair of this same workspace: a session never moves to the sign-in of
  // another workspace saved here meanwhile. An older CLI may have spent it too, through the address-only entry a moved
  // sign-in keeps in step: while RightNow still takes this folder's own pair, that is never so and the pair there is not
  // looked at; once it does not, the pair there is proved first, and while RightNow cannot name it, this folder's own
  // refresh token is never sent (proveUnnamed). A proof RightNow did not answer throws, and nothing is sent.
  const vault = vaultOf(s);
  await settleLegacy(s.env, vault).catch(() => {});
  const beside = await proveUnnamed(s.env, vault, expired ? { refresh: s.creds.refresh_token, current: true } : undefined);
  const saved = await store.read(s.env, vault);
  if (saved !== null && saved.api === s.base && saved.workspace.id === s.creds.workspace.id && saved.refresh_token !== s.creds.refresh_token) {
    s.creds = saved;
    if (!ending(saved)) return;
  }
  if (beside === "unproved") throw heldBack();
  if (signal?.aborted) throw stopped();
  const used = s.creds.refresh_token;
  const key = `${configDir(s.env)}\n${s.base}\n${used}`;
  let flight = refreshing.get(key);
  if (flight === undefined) {
    let onRefused = (): void => {};
    const f: Flight = { done: Promise.resolve(s.creds), refused: new Promise<void>((done) => (onRefused = done)), signals: [], sentAt: null, leaving: false };
    f.done = rotate(s.base, s.env, vaultOf(s), used, s.creds.workspace, onRefused, () => f.signals.every((x) => x !== null && x.aborted), f).finally(() => refreshing.delete(key));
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
  // A line that is still moving stands on the terminal, so this one starts below it.
  say: (line) => void process.stderr.write(`${process.stderr.isTTY ? "\n" : ""}${line}\n`),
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

/** RightNow answered a refresh with a pair of another workspace: that pair was ended, and nothing here was saved. */
const otherWorkspaceRefresh = (): CliError =>
  new CliError("signed_out", "RightNow renewed this sign-in for another workspace, so the new sign-in was ended and not saved.", "auth", SIGN_IN_HINT, { human: signIn() });

/**
 * The sign-in here changed while a refresh ran: nothing was deleted. Signed in to another workspace of this same address
 * meanwhile (`now`): other_workspace, with no sign-in block, since this machine is signed in and a sign-in would only
 * bring back the question. The workspace this command began in (`was`) and the one this machine is signed in to now are
 * named only in error.data: a workspace's name is text a person typed, so the CLI's own message and hint say them in
 * fixed words. Signed out, or anything else: signed_out, with the sign-in to run.
 */
function changedHere(was: { id: string; name: string }, now: Credentials | null, base: string): CliError {
  if (now !== null && now.api === base && now.workspace.id !== was.id) {
    return new CliError("other_workspace", "This machine was signed in to another workspace while this command ran.", "auth",
      ERRORS.other_workspace.next,
      { data: { workspace: { id: was.id, name: was.name }, signed_in_to: { id: now.workspace.id, name: now.workspace.name } } });
  }
  return new CliError("signed_out", "The sign-in on this machine changed while this command ran.", "auth", SIGN_IN_HINT, { human: signIn() });
}

/**
 * Spend `used` once and save the new pair, only over the sign-in that held `used`; or, when the server refuses it, the
 * pair another process saved for it. The look for that pair ends early, deleting nothing, once every call waiting on it
 * has stopped (`gone`). A stop that arrives while the refresh is sent is held until the new pair is saved, or revoked
 * when it could not be or the sign-in here changed meanwhile (holdStops, saveIssued).
 *
 * The refresh holds the config folder's settle lock, strictly (store.lockSettle), from before the sign-in is read again
 * until the new pair is saved: two rightnow processes never spend the same refresh token, however slow a save is (each
 * save on Windows runs whoami and icacls). The one that waited reads the pair the other saved and takes it, sending
 * nothing. A lock that does not come in time ends this call, never the sign-in. A refused refresh deletes nothing: the
 * sign-in saved here stays until a new sign-in or a sign-out replaces it.
 *
 * The request waits 12 s for its answer. A 429 or 503 is never sent again (it ends the call with nothing spent). An
 * answer lost on the way (the connection broke, the time ran out, the answer was cut off, a 502 or a 504) is sent once
 * more with the same token 2 s later (issue), as RightNow may have rotated it already and answers that repeat with the
 * same pair. So the lock is held for two sends at most (26 s) and the save, well short of the age past which another
 * command takes a lock over. The folder
 * is made ready before the token is spent (store.prepareSave), so after the answer only the write and the rename
 * remain. `turn` says when it left; once the CLI is ending (refreshesSettled), a refresh not sent yet stops waiting
 * for the lock and sends nothing.
 */
async function rotate(base: string, env: Env, vault: Vault | null, used: string, workspace: { id: string; name: string }, refused: () => void, gone: () => boolean, turn: Turn): Promise<Credentials> {
  const workspaceId = workspace.id;
  let unauthorized = false;
  // A pair saved here since this session read its own: same address, same workspace, not the one that held `used`.
  const theirs = (c: Credentials | null): Credentials | null =>
    c !== null && c.api === base && c.workspace.id === workspaceId && c.refresh_token !== used ? c : null;
  // Before the stops are held: a stop while this waits for the lock has spent nothing.
  const unlock = await store.lockSettle(env, { strict: true, giveUp: () => turn.leaving });
  const release = holdStops(env);
  try {
    // Under the lock no other rightnow process refreshes this sign-in. The pair another one saved before this took the
    // lock is taken as it is, and nothing is sent.
    const before = await store.read(env, vault);
    const newer = theirs(before);
    if (newer !== null) return newer;
    if (before === null || before.api !== base || before.refresh_token !== used) throw changedHere(workspace, before, base);
    if (turn.leaving) throw stopped();
    // The folder is made ready, and the record checked replaceable, before the token is spent: a record that cannot be
    // saved refuses the refresh here, with nothing sent, and after the answer only the write and the rename remain.
    store.prepareSave(env);
    turn.sentAt = Date.now();
    const r = await issue<unknown>(base, { method: "POST", path: "/token/refresh", body: { refresh_token: used, client_id: CLIENT_ID }, retry: false, pass: [400, 401] });
    unauthorized = r.status === 401;
    if (r.status === 200) {
      const creds = toCredentials(base, r.body);
      // A refresh renews this sign-in's own workspace, never another one: an answer that names another is ended and
      // never saved.
      if (creds.workspace.id !== workspaceId) {
        await revoke(base, creds.refresh_token);
        throw otherWorkspaceRefresh();
      }
      // The rotated pair replaces only the sign-in this refresh spent. A command that holds its session for hours (run
      // --wait, run --watch) can refresh while the person signs in again (login --new, --request, another workspace) or
      // signs out: written over that, it would undo the sign-out, or leave the newer pair live on RightNow and held
      // nowhere. A refresh carries no redeemed handle, so the refresh token it spent names the sign-in (a pair is
      // refreshed only near its end, an hour after the login that waited on its handle, so the record's redeemed mark
      // is not carried). Another rightnow process waits for the lock; an older CLI or a sign-in saved by hand does not,
      // so the sign-in is read once more right before the save.
      // The new pair is held only in memory until it is saved, so a record another program holds open (a backup, sync
      // or scan tool) is read again for as long as the save itself waits for one (SAVE_HELD_MS): a hold that passes
      // never costs the pair. One still held past that is said as it is, never as a sign-in that changed, and the
      // rotated pair, held nowhere, is revoked. So is a file or a keychain that this command may no longer read.
      let now: Credentials | null = null;
      const answered = Date.now();
      for (;;) {
        try {
          now = await store.read(env, vault);
          break;
        } catch (e) {
          const blocked = isBlockedHere(e);
          if (!blocked && !(e instanceof CliError && e.code === "file_in_use")) break;
          if (Date.now() - answered < SAVE_HELD_MS) {
            if (blocked) await Bun.sleep(ADOPT_STEP_MS);
            continue;
          }
          await revoke(base, creds.refresh_token);
          throw e;
        }
      }
      if (now !== null && now.api === base && now.refresh_token === used) {
        await endOwnBeforeAdopted(base, env, vault, used, creds);
        await saveIssued(base, creds, env, undefined, vault);
        return creds;
      }
      // The sign-in here changed while the server answered. It stays as it is, nothing is deleted, and the rotated
      // pair, held nowhere, is revoked on RightNow (best effort, bounded short). The command goes on with the newer
      // sign-in only when it is of this address and workspace.
      await revoke(base, creds.refresh_token);
      const later = theirs(now);
      if (later !== null) return later;
      throw changedHere(workspace, now, base);
    }
  } finally {
    store.endPrepared();
    unlock();
    release();
  }
  refused();
  // An older CLI, or another config folder that moved the same sign-in, may have refreshed first: its new pair, for
  // this same address and workspace, can land a moment after this refusal. RightNow refused `used`, so the pair an
  // older CLI wrote beside a moved sign-in is proved at once (savedNow).
  const until = Date.now() + ADOPT_WAIT_MS;
  for (let look = 0; ; look++) {
    const mayCome = store.renewalMayRun(env);
    const saved = await savedNow(env, vault, look === 0, { refresh: used, current: false });
    const again = theirs(saved);
    if (again !== null) return again;
    if (gone()) throw stopped();
    if (saved !== null && saved.api === base && saved.workspace.id !== workspaceId) throw changedHere(workspace, saved, base);
    if (!mayCome || Date.now() >= until) break;
    await Bun.sleep(ADOPT_STEP_MS);
  }
  // Nothing is deleted: a refusal may be another process's refresh still on its way, and a sign-in that did end is
  // replaced by the next sign-in here.
  if (unauthorized) {
    const review = "If you did not sign out, end this session in the console, under Signed-in terminals.";
    const human = signIn();
    throw new CliError("signed_out", "Signed out. If unexpected, check Signed-in terminals in the console.", "auth",
      `${review} ${END_SESSION_URL} ${SIGN_IN_HINT}`, { human: { ...human, say: `${review} ${human.say}` }, data: { end_session_url: END_SESSION_URL } });
  }
  throw new CliError("signed_out", "The sign-in has ended.", "auth", SIGN_IN_HINT, { human: signIn() });
}

/**
 * A moved sign-in may refresh the pair it read in the entry named by the address alone (store.read takes that one when
 * it ends later), and the save writes the rotated pair over this folder's own entry. When that entry holds another pair
 * than the one spent (`used`), and RightNow still takes it (ownCurrent), it is another sign-in of this workspace that
 * would be left live on RightNow and held nowhere: it is revoked first. A pair RightNow no longer takes was rotated into
 * the one spent here, and is left as it is. Best effort: nothing here stops the save.
 */
async function endOwnBeforeAdopted(base: string, env: Env, vault: Vault | null, used: string, creds: Credentials): Promise<void> {
  const own = await store.ownEntryPair(env, vault).catch(() => null);
  if (own === null || [own.access_token, own.refresh_token].some(t => t === used || t === creds.refresh_token || t === creds.access_token)) return;
  if (await ownCurrent(base, own.access_token).catch(() => false)) await requestPairEnd(base, own, REVOKE_BOUND_MS);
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

/**
 * A 401 that reads as signed out, while the pair this session holds may only have been refreshed by another rightnow
 * process: the server swaps the access token at once, so the one held here stops working a moment before that process
 * saves the new pair (S8). The saved pair is read again, while one may still be under way (store.renewalMayRun) and for
 * ADOPT_WAIT_MS at most, and taken once it is of this address and workspace and is not the pair this session held
 * (savedNow: a pair an older CLI still running rotated to is read too, once proved). The refresh token this session held
 * is never sent here, so one already spent is never sent again. False when no such pair lands: the sign-in did end.
 */
async function adoptSaved(s: Session, signal?: AbortSignal): Promise<boolean> {
  const until = Date.now() + ADOPT_WAIT_MS;
  // RightNow just refused this session's access token as unknown: its refresh token is not the current one.
  const known: Known = { refresh: s.creds.refresh_token, current: false };
  for (let look = 0; ; look++) {
    const mayCome = store.renewalMayRun(s.env);
    const saved = await savedNow(s.env, vaultOf(s), look === 0, known).catch(() => null);
    if (saved !== null && saved.api === s.base && saved.workspace.id === s.creds.workspace.id && saved.refresh_token !== s.creds.refresh_token) {
      s.creds = saved;
      return true;
    }
    if (!mayCome || signal?.aborted || Date.now() >= until) return false;
    await Bun.sleep(ADOPT_STEP_MS);
  }
}

/** A call about one run. */
const A_RUN = /^\/optimizations\/[^/]+(?:\/|$)/;

/**
 * One API call as the signed-in workspace. `go`, when given, runs right before each send, the one after a renewed or
 * taken-up pair included, and throws to send nothing more: a call stopped from outside while the sign-in is renewed
 * (seconds) or while another process's pair is waited on (up to ADOPT_WAIT_MS) never sends its request again.
 */
export async function authed<T>(s: Session, c: Omit<Call, "token">, go?: () => void): Promise<Answer<T>> {
  const key = isKitKey(s);
  if (key && !(c.method === "GET" && KIT_KEY_OPENS.test(c.path))) throw kitKeyOnly();
  await freshen(s, c.signal);
  const send = async (): Promise<Answer<T>> => {
    go?.();
    // Check the very sign-in used for this read, including on the second attempt.
    // The lookup carries no run ID or cursor. Do not re-enter authed from /me.
    if (c.method === "GET" && (c.path === "/optimizations" || c.path.startsWith("/optimizations?") || A_RUN.test(c.path))) {
      for (;;) {
        const identity = s.creds;
        const checked = checkReadWorkspace(identity, async () => {
          try {
            const me = await call<{ workspace?: { id?: unknown; slug?: unknown } }>(s.base, {
              method: "GET", path: "/me", token: identity.access_token,
              signal: c.signal, timeoutMs: c.timeoutMs, beforeSend: go,
            });
            return me.body?.workspace;
          } catch (e) {
            if (e instanceof CliError && e.code === "not_found") return undefined;
            throw e;
          }
        });
        if (!checked) break;
        await checked;
        go?.();
        if (c.signal?.aborted) throw new CliError("call_cancelled", "The read was cancelled.", "stopped");
        if (identity === s.creds) break;
      }
    }
    // The session guard also runs before request preparation and identity reads.
    // A caller's final send hook belongs only to the actual request, after that guard.
    const commit = c.beforeSend;
    const beforeSend = go && commit ? () => { go(); commit(); } : go ?? commit;
    return await call<T>(s.base, { ...c, token: s.creds.access_token, beforeSend });
  };
  try {
    return await send();
  } catch (e) {
    if (isWorkspaceMismatch(e)) throw e;
    if (key && e instanceof CliError && e.exit === "auth") {
      throw new CliError("signed_out", "The key for a server in RIGHTNOW_TOKEN was refused: it was ended, it ran out, or RightNow knows no such key.", "auth", `Nothing was downloaded. ${ASK_AN_OWNER}`);
    }
    if (key && e instanceof CliError && e.code === "not_found") {
      throw new CliError("not_found", "This key for a server opens no such kit.", "not_found", "Nothing was downloaded. A key made for one run opens that run's kit alone: `rightnow whoami --json` says which (data.kit_key). Check the run id.");
    }
    if (!(e instanceof CliError)) throw e;
    // Even when the reply omits owner_only, a kit key cannot read the run or buy a kit.
    if (key && e.data?.owner_only !== true && (e.code === "kit_not_bought" || e.code === "payment_not_cleared")) {
      throw new CliError(e.code, "The kit is not open yet.", e.exit,
        "Nothing was downloaded. Ask an owner of this workspace to check kit access.", { data: e.data });
    }
    // The wait a person is told of reads the run, and a key may not: no next step names it.
    if (key && e.code === "kit_not_ready" && e.data?.kit_lock !== "sale_not_open") {
      throw new CliError(e.code, e.message, e.exit, "Nothing was downloaded. Run the same kit pull again in a few minutes. An owner of the workspace can see on the run's page whether it has ended.", e.data ? { data: e.data } : {});
    }
    // The end of a run with no kit is read on its page: the run read itself is closed to a key.
    if (key && e.code === "no_kit") {
      if (e.data?.kit_lock === "returned") {
        throw new CliError(e.code, "This run has no kit to pull.", e.exit,
          "Nothing was downloaded. An owner of the workspace can check kit access.", { retry: false });
      }
      throw new CliError(e.code, e.message, e.exit, "Nothing was downloaded, and there is no kit to pull. An owner of the workspace can see on the run's page how it ended.", e.data ? { data: e.data } : {});
    }
    // The display name belongs in marked data. The same fixed message goes to JSON and MCP.
    if (e.code === "not_found" && A_RUN.test(c.path) && typeof s.creds.workspace.name === "string" && s.creds.workspace.name !== "") {
      throw new CliError("not_found", "Not found in the workspace this machine is signed in to.", "not_found",
        "Check the run id: `rightnow runs --json` lists this workspace's (data.items[].id). If the run is in another workspace, sign in to that one: `rightnow login --new --json`.",
        { data: { ...e.data, workspace: { name: clean(s.creds.workspace.name) } } });
    }
    if (e.exit !== "auth") throw e;
    // A previous order does not identify this request. Keep the confirmation hint for both sign-in methods.
    if (e.code === "insufficient_scope" && typeof e.data?.order_id === "string") throw e;
    // A token without ordering scope needs different advice from a signed-out session.
    if (s.fixed && e.code === "insufficient_scope") {
      throw new CliError("insufficient_scope", "RIGHTNOW_TOKEN may not ask RightNow for an optimization.", "auth", "Leave this shell unchanged. Only with approval, use a separate terminal without RIGHTNOW_TOKEN for `rightnow login --new --json`. Confirm the workspace with `rightnow whoami --json` and review a fresh `rightnow check` before a new run. A person orders on the Start page. Never replay the old submission.",
        e.data ? { data: e.data } : {});
    }
    if (s.fixed) throw fixedRefused(e.code === "token_expired" || e.code === "forbidden" ? e.code : "signed_out");
    // Another process's refresh, not a sign-out: the call goes again once, with the pair it saved.
    if (e.code === "signed_out" && (await adoptSaved(s, c.signal))) {
      await freshen(s, c.signal);
      return send();
    }
    // Not another process's refresh: the sign-in this session held was ended. When the person signed this machine in
    // to another workspace of this address meanwhile (login --new or --request ends the sign-in it replaces at once),
    // that is said as it is, naming both workspaces, with no sign-in block: this machine is signed in.
    if (e.code === "signed_out") {
      const saved = await store.read(s.env, vaultOf(s)).catch(() => null);
      if (saved !== null && saved.api === s.base && saved.workspace.id !== s.creds.workspace.id) throw changedHere(s.creds.workspace, saved, s.base);
      throw e;
    }
    if (e.code !== "token_expired") throw e;
    // RightNow knows this access token and says only that it ended: the pair is the current one (proveUnnamed).
    await refresh(s, c.signal, true);
    return send();
  }
}
