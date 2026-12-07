import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { authed, current, toCredentials } from "../src/auth/session.ts";
import { store, type BrowserPending, type Credentials } from "../src/auth/store.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * The saved sign-in's refresh (auth/session.ts): the refresh token rotates on every use, so two refreshes of one token
 * must never cost the machine its sign-in. Everything runs against the local fake API.
 */

let dir = "";
let api: Fake;
const JSON_HEADERS = { "content-type": "application/json" };

/** A sign-in from the fake's device flow, saved with its access token at its end: the next call refreshes it first. */
async function ending(config: string): Promise<{ env: Record<string, string>; creds: Credentials }> {
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, config), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: JSON_HEADERS });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: JSON_HEADERS })).json();
  const creds = { ...toCredentials(api.url, t), expires_utc: "2026-01-01T00:00:00Z" };
  await store.write(creds, env);
  return { env, creds };
}

/** Another rightnow process spending a refresh token now: the server's answer, which that process saves later. */
async function spend(token: string): Promise<unknown> {
  return (await fetch(api.url + "/token/refresh", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ refresh_token: token, client_id: "rightnow-cli" }) })).json();
}

/** A browser sign-in another window still waits on, in the same config folder. */
const waiting = (): BrowserPending => ({
  method: "browser",
  api: api.url,
  scope: "optimizations",
  link: "https://www.rightnowai.co/cli/authorize#rncli_q_" + "a".repeat(43),
  port: 1,
  pid: 1,
  started_utc: "2026-12-07T00:00:00Z",
  expires_utc: "2099-01-01T00:00:00Z",
});

const me = async (env: Record<string, string>) => authed(await current(env), { method: "GET", path: "/me" });

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("the refresh of a saved sign-in", () => {
  test("two calls at once with a token at its end refresh it once, and both go through", async () => {
    // What the MCP server does after an idle hour: two tool calls side by side, each with its own session.
    const { env, creds } = await ending("config-two");
    store.writePending(waiting(), env);
    // The rotation answers late, as a real one can: a second refresh sent meanwhile would carry the token just spent.
    // The requests sent are counted, not the rotations: a second request refused, then rescued by the look for the
    // saved pair, would still end with one rotation.
    api.seen = [];
    api.refreshDelayMs = 300;
    try {
      const [a, b] = await Promise.allSettled([me(env), me(env)]);
      expect(a.status).toBe("fulfilled");
      expect(b.status).toBe("fulfilled");
      expect(api.seen.filter((x) => x.path === "/token/refresh")).toHaveLength(1);
    } finally {
      api.refreshDelayMs = 0;
    }
    const saved = await store.read(env);
    expect(saved?.refresh_token).not.toBe(creds.refresh_token);
    expect(store.readPending(env)).toEqual(waiting());
  });

  test("a refresh refused because another process spent the token first takes the pair that process saves", async () => {
    const { env, creds } = await ending("config-other");
    // Another rightnow process spends the same token now, and its new pair lands on disk only 500 ms later.
    const answer = await (await fetch(api.url + "/token/refresh", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ refresh_token: creds.refresh_token, client_id: "rightnow-cli" }) })).json();
    const theirs = toCredentials(api.url, answer);
    const session = await current(env);
    const late = Bun.sleep(500).then(() => store.write(theirs, env));
    const r = await authed(session, { method: "GET", path: "/me" });
    await late;
    expect(r.status).toBe(200);
    expect(session.creds.refresh_token).toBe(theirs.refresh_token);
    expect(await store.read(env)).toEqual(theirs);
  });

  test("a session held while another command refreshed takes the pair saved since, and never sends the spent token", async () => {
    // A run --wait or --watch holds one session for hours. Another command meanwhile spends the same refresh token and
    // saves the new pair: the held token is spent, and sent again past the server's grace it would end every sign-in.
    const { env } = await ending("config-held");
    const held = await current(env);
    const theirs = toCredentials(api.url, await spend(held.creds.refresh_token));
    await store.write(theirs, env);
    api.seen = [];
    const r = await authed(held, { method: "GET", path: "/me" });
    expect(r.status).toBe(200);
    expect(held.creds).toEqual(theirs);
    expect(api.seen.filter((x) => x.path === "/token/refresh")).toHaveLength(0);
  });

  test("the pair saved since is the one refreshed when its own access token is at its end too", async () => {
    const { env, creds } = await ending("config-held-ending");
    const held = await current(env);
    const theirs = { ...toCredentials(api.url, await spend(creds.refresh_token)), expires_utc: "2026-01-01T00:00:00Z" };
    await store.write(theirs, env);
    api.seen = [];
    const r = await authed(held, { method: "GET", path: "/me" });
    expect(r.status).toBe(200);
    const sent = api.seen.filter((x) => x.path === "/token/refresh").map((x) => (JSON.parse(x.body ?? "{}") as { refresh_token?: string }).refresh_token);
    expect(sent).toEqual([theirs.refresh_token]);
    expect(held.creds.refresh_token).not.toBe(theirs.refresh_token);
    expect(await store.read(env)).toEqual(held.creds);
  });

  test("a call that stops while a refused refresh looks for the saved pair ends at once, and deletes nothing", async () => {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config-stop"), RIGHTNOW_KEYCHAIN: "off" };
    await store.write({ api: api.url, access_token: "at_" + "g".repeat(40), refresh_token: "rt_" + "h".repeat(40), expires_utc: "2026-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } }, env);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 300);
    const started = Date.now();
    await expect(authed(await current(env), { method: "GET", path: "/me", signal: stop.signal })).rejects.toMatchObject({ code: "network" });
    expect(Date.now() - started).toBeLessThan(1_500);
    // The look was cut short, so nothing was decided: past the 2 s it would have looked, the sign-in is still saved.
    await Bun.sleep(Math.max(0, started + 2_600 - Date.now()));
    expect(existsSync(store.credentialsPath(env))).toBe(true);
  });

  test("one waiter whose call stops leaves alone: the other waiter of the same refresh still takes the saved pair", async () => {
    const { env, creds } = await ending("config-mixed");
    // Another process spends the token now, and its pair lands on disk only 800 ms later.
    const theirs = toCredentials(api.url, await spend(creds.refresh_token));
    const late = Bun.sleep(800).then(() => store.write(theirs, env));
    const [stopping, staying] = [await current(env), await current(env)];
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 300);
    api.seen = [];
    const started = Date.now();
    const left = authed(stopping, { method: "GET", path: "/me", signal: stop.signal }).then(
      () => "answered",
      (e: unknown) => `${(e as { code?: string }).code}@${Date.now() - started}`,
    );
    const kept = authed(staying, { method: "GET", path: "/me" });
    const [l, k] = await Promise.all([left, kept]);
    await late;
    expect(l.startsWith("network@")).toBe(true);
    expect(Number(l.slice("network@".length))).toBeLessThan(700);
    expect(k.status).toBe(200);
    expect(staying.creds).toEqual(theirs);
    expect(api.seen.filter((x) => x.path === "/token/refresh")).toHaveLength(1);
  });

  test("a refresh token the server no longer knows ends the sign-in, and only the saved sign-in goes", async () => {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config-ended"), RIGHTNOW_KEYCHAIN: "off" };
    await store.write({ api: api.url, access_token: "at_" + "a".repeat(40), refresh_token: "rt_" + "b".repeat(40), expires_utc: "2026-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } }, env);
    store.writePending(waiting(), env);
    await expect(me(env)).rejects.toMatchObject({ code: "signed_out" });
    expect(existsSync(store.credentialsPath(env))).toBe(false);
    // A sign-in another window waits on in the browser is not this refresh's to end.
    expect(store.readPending(env)).toEqual(waiting());
  });

  test("a held session never takes a pair saved meanwhile for another workspace: it refreshes its own token", async () => {
    // The person signed in to another workspace while a run --wait of this one held its session.
    const { env, creds } = await ending("config-other-ws");
    const held = await current(env);
    const otherWs: Credentials = { api: api.url, access_token: "at_" + "g".repeat(40), refresh_token: "rt_" + "h".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_other", name: "Other" } };
    await store.write(otherWs, env);
    api.seen = [];
    await authed(held, { method: "GET", path: "/me" }).catch(() => null);
    expect(held.creds.workspace.id).toBe(creds.workspace.id);
    const sent = api.seen.filter((x) => x.path === "/token/refresh").map((x) => (JSON.parse(x.body ?? "{}") as { refresh_token?: string }).refresh_token);
    expect(sent).toEqual([creds.refresh_token]);
  });

  test("a refused refresh never deletes a sign-in saved meanwhile for another workspace", async () => {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config-other-ws-kept"), RIGHTNOW_KEYCHAIN: "off" };
    await store.write({ api: api.url, access_token: "at_" + "i".repeat(40), refresh_token: "rt_" + "j".repeat(40), expires_utc: "2026-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } }, env);
    const session = await current(env);
    const otherWs: Credentials = { api: api.url, access_token: "at_" + "k".repeat(40), refresh_token: "rt_" + "l".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_other", name: "Other" } };
    // Saved after the session read its own pair, before its refresh: the session's own token is refused.
    await store.write(otherWs, env);
    await expect(authed(session, { method: "GET", path: "/me" })).rejects.toMatchObject({ code: "signed_out" });
    expect(await store.read(env)).toEqual(otherWs);
  });

  test("a sign-in saved for another address meanwhile is never deleted by a refused refresh", async () => {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config-moved"), RIGHTNOW_KEYCHAIN: "off" };
    await store.write({ api: api.url, access_token: "at_" + "c".repeat(40), refresh_token: "rt_" + "d".repeat(40), expires_utc: "2026-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } }, env);
    const session = await current(env);
    const other: Credentials = { api: "http://127.0.0.1:9/api", access_token: "at_" + "e".repeat(40), refresh_token: "rt_" + "f".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_test02", name: "Other" } };
    await store.write(other, env);
    await expect(authed(session, { method: "GET", path: "/me" })).rejects.toMatchObject({ code: "signed_out" });
    expect(await store.read(env)).toEqual(other);
  });
});
