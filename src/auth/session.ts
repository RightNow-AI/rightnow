import { apiBase, call, type Answer, type Call } from "../api/client.ts";
import { SIGN_IN_HINT } from "../core/codes.ts";
import { CliError, tellPerson } from "../core/errors.ts";
import { signIn } from "../core/human.ts";
import { store, type Credentials } from "./store.ts";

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
    if (!TOKEN.test(t)) throw new CliError("usage", "RIGHTNOW_TOKEN is not a token.", "usage");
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

/** A refused RIGHTNOW_TOKEN: a sign-in here would not replace it, so the hint never sends the agent to `rightnow login`. */
function fixedRefused(code: "signed_out" | "token_expired" | "forbidden"): CliError {
  return new CliError(code, "RIGHTNOW_TOKEN was refused: it expired, was revoked, or is not this workspace's.", "auth", "Unset RIGHTNOW_TOKEN (or set a current one). `rightnow login` does not replace it.");
}

async function refresh(s: Session): Promise<void> {
  if (s.fixed) throw fixedRefused("token_expired");
  const used = s.creds.refresh_token;
  const r = await call<unknown>(s.base, { method: "POST", path: "/token/refresh", body: { refresh_token: used, client_id: CLIENT_ID }, pass: [400, 401] });
  if (r.status !== 200) {
    // Another rightnow process may have refreshed first and saved the rotated token: use it.
    const again = await store.read(s.env);
    if (again && again.api === s.base && again.refresh_token !== used) {
      s.creds = again;
      return;
    }
    await store.clear(s.env);
    throw new CliError("signed_out", "The sign-in has ended.", "auth", SIGN_IN_HINT, { human: signIn() });
  }
  s.creds = toCredentials(s.base, r.body);
  await store.write(s.creds, s.env);
}

/**
 * Refresh the access token now when it ends within a minute, as every call does first. A RIGHTNOW_TOKEN is used as it
 * is. A refresh that starts is let finish: the server rotates the refresh token, so cutting it off before the new one
 * is saved would end the sign-in.
 */
export async function freshen(s: Session): Promise<void> {
  if (!s.fixed && Date.parse(s.creds.expires_utc) - Date.now() < 60_000) await refresh(s);
}

/** One API call as the signed-in workspace. */
export async function authed<T>(s: Session, c: Omit<Call, "token">): Promise<Answer<T>> {
  await freshen(s);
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
    await refresh(s);
    return call<T>(s.base, { ...c, token: s.creds.access_token });
  }
}
