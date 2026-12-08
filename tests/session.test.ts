import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { poll, start } from "../src/auth/login.ts";
import { authed, current, saveIssued, setRefreshStops, toCredentials, type HeldSignal } from "../src/auth/session.ts";
import { store, type BrowserPending, type Credentials, type Vault } from "../src/auth/store.ts";
import { marks } from "../src/core/style.ts";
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

const MAIN = join(import.meta.dir, "../src/main.ts");

/** One command as the binary runs it, with `env` over this process's own. */
async function cli(env: Record<string, string>, ...args: string[]) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, RIGHTNOW_TOKEN: "", ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { code: await p.exited, out, err };
}

/** The refresh token the sign-in file names now (null: none, or no file to read). */
function savedToken(env: Record<string, string>): string | null {
  try {
    return (JSON.parse(readFileSync(store.credentialsPath(env), "utf8")) as Credentials).refresh_token;
  } catch {
    return null;
  }
}

/** A stand-in for the process's signals while a pair is saved: the test presses them, and an exit is recorded, not run. */
function standInStops(others: HeldSignal[] = []) {
  const handlers = new Map<HeldSignal, () => void>();
  const exits: { code: number; saved: string | null }[] = [];
  /** How many revokes RightNow had been sent at each exit. */
  const revokedAtExit: number[] = [];
  const said: string[] = [];
  let config: Record<string, string> = {};
  setRefreshStops({
    listeners: (signal) => (others.includes(signal) || handlers.has(signal) ? 1 : 0),
    on: (signal, stop) => handlers.set(signal, stop),
    off: (signal, stop) => {
      if (handlers.get(signal) === stop) handlers.delete(signal);
    },
    // What the sign-in file holds at the moment the CLI would end.
    exit: (code) => {
      exits.push({ code, saved: savedToken(config) });
      revokedAtExit.push(api.revoked.length);
    },
    say: (line) => void said.push(line),
  });
  return {
    handlers,
    exits,
    revokedAtExit,
    said,
    watch: (env: Record<string, string>) => void (config = env),
    press: (signal: HeldSignal) => handlers.get(signal)?.(),
  };
}

/** A server slow to answer a code it redeems: each 200 of /device/token is held `holdMs` on its way back. */
function slowRedeem(holdMs: number) {
  const seen = { holding: false };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const u = new URL(req.url);
      const body = req.method === "GET" ? undefined : await req.text();
      const res = await fetch(api.url + u.pathname + u.search, { method: req.method, headers: JSON_HEADERS, body });
      const text = await res.text();
      if (u.pathname === "/device/token" && res.status === 200) {
        seen.holding = true;
        await Bun.sleep(holdMs);
      }
      return new Response(text, { status: res.status, headers: JSON_HEADERS });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, seen, stop: () => server.stop(true) };
}

/** Until `ok` holds (10 s at most). */
async function until(ok: () => boolean): Promise<void> {
  const by = Date.now() + 10_000;
  while (!ok() && Date.now() < by) await Bun.sleep(10);
}

/** A keychain stand-in: a map. Every set past the first `setsThatWork` is refused. */
function standInVault(setsThatWork = Number.POSITIVE_INFINITY) {
  const box = new Map<string, string>();
  let sets = 0;
  const vault: Vault = {
    get: async (name) => box.get(name) ?? null,
    set: async (name, value) => {
      if (++sets > setsThatWork) throw new Error("the keychain refused the write");
      box.set(name, value);
    },
    delete: async (name) => box.delete(name),
  };
  return { vault, box };
}

/** Until the fake has been sent a refresh. */
async function refreshSent(): Promise<void> {
  const by = Date.now() + 10_000;
  while (!api.seen.some((x) => x.path === "/token/refresh") && Date.now() < by) await Bun.sleep(10);
}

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

  test("a rotated pair this machine could not save is revoked on RightNow, and the save's error goes on", async () => {
    const { env, creds } = await ending("config-unsaved");
    const session = await current(env);
    // A folder where the sign-in file goes: the save of the rotated pair is refused.
    const path = store.credentialsPath(env);
    rmSync(path);
    mkdirSync(path);
    const refreshes = api.refreshes;
    const revokedBefore = api.revoked.length;
    await expect(authed(session, { method: "GET", path: "/me" })).rejects.toBeInstanceOf(Error);
    // The server rotated the token, and the pair it issued, held nowhere here, is ended there too.
    expect(api.refreshes).toBe(refreshes + 1);
    const revoked = api.revoked.slice(revokedBefore);
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).not.toBe(creds.refresh_token);
    expect((await spend(revoked[0]!)) as { error?: string }).toMatchObject({ error: "invalid_grant" });
  });
});

describe("a stop while a refresh is under way", () => {
  test("Ctrl-C is held until the rotated pair is saved, then ends the CLI with 130", async () => {
    const { env, creds } = await ending("config-hold-int");
    const s = standInStops();
    s.watch(env);
    api.seen = [];
    api.refreshDelayMs = 600;
    try {
      const call = me(env);
      await refreshSent();
      // The server has rotated the token: only the answer it is still sending can keep this machine signed in.
      expect([...s.handlers.keys()].sort()).toEqual(["SIGHUP", "SIGINT", "SIGTERM"]);
      s.press("SIGINT");
      expect(s.exits).toEqual([]);
      // The person is told at once why the CLI has not stopped yet, once however often they press.
      expect(s.said).toEqual([`${marks(env).going} Stopping once the sign-in is saved.`]);
      s.press("SIGINT");
      s.press("SIGTERM");
      expect(s.said).toHaveLength(1);
      const r = await call;
      expect(r.status).toBe(200);
      const saved = await store.read(env);
      expect(saved?.refresh_token).not.toBe(creds.refresh_token);
      // One exit, after the new pair reached the file.
      expect(s.exits).toEqual([{ code: 130, saved: saved!.refresh_token }]);
      expect(s.handlers.size).toBe(0);
    } finally {
      api.refreshDelayMs = 0;
      setRefreshStops();
    }
  });

  test("a SIGTERM ends with 143, and a signal something else already listens to is left to it", async () => {
    const { env } = await ending("config-hold-term");
    // run --watch, run --wait and logs --follow hold Ctrl-C themselves.
    const s = standInStops(["SIGINT"]);
    s.watch(env);
    api.seen = [];
    api.refreshDelayMs = 300;
    try {
      const call = me(env);
      await refreshSent();
      expect([...s.handlers.keys()].sort()).toEqual(["SIGHUP", "SIGTERM"]);
      s.press("SIGTERM");
      expect((await call).status).toBe(200);
      expect(s.exits.map((x) => x.code)).toEqual([143]);
    } finally {
      api.refreshDelayMs = 0;
      setRefreshStops();
    }
  });

  test("a hangup is held without a word until the rotated pair is saved, then ends the CLI with 129", async () => {
    const { env, creds } = await ending("config-hold-hup");
    const s = standInStops();
    s.watch(env);
    api.seen = [];
    api.refreshDelayMs = 300;
    try {
      const call = me(env);
      await refreshSent();
      s.press("SIGHUP");
      expect(s.exits).toEqual([]);
      // The terminal is gone: nothing is written to it.
      expect(s.said).toEqual([]);
      expect((await call).status).toBe(200);
      const saved = await store.read(env);
      expect(saved?.refresh_token).not.toBe(creds.refresh_token);
      expect(s.exits).toEqual([{ code: 129, saved: saved!.refresh_token }]);
      expect(s.handlers.size).toBe(0);
    } finally {
      api.refreshDelayMs = 0;
      setRefreshStops();
    }
  });

  test("a refresh nobody stopped holds nothing after it and ends nothing", async () => {
    const { env } = await ending("config-hold-none");
    const s = standInStops();
    s.watch(env);
    try {
      expect((await me(env)).status).toBe(200);
      expect(s.exits).toEqual([]);
      expect(s.said).toEqual([]);
      expect(s.handlers.size).toBe(0);
    } finally {
      setRefreshStops();
    }
  });

  // A real Ctrl-C to a child process: Windows has no such signal to send, so this one runs where it exists.
  test.skipIf(process.platform === "win32")("`runs` stopped with SIGINT while it refreshes exits 130, and the next `whoami` is still signed in", async () => {
    const { env } = await ending("config-kill");
    api.seen = [];
    api.refreshDelayMs = 3_000;
    try {
      const p = Bun.spawn(["bun", MAIN, "runs"], { cwd: dir, env: { ...process.env, RIGHTNOW_TOKEN: "", ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
      await refreshSent();
      await Bun.sleep(1_000);
      p.kill("SIGINT");
      expect(await p.exited).toBe(130);
    } finally {
      api.refreshDelayMs = 0;
    }
    const who = await cli(env, "whoami");
    expect(who.code).toBe(0);
  }, 30_000);
});

describe("a stop while a device code is redeemed", () => {
  test("Ctrl-C while the server's answer is on its way is held until the sign-in is saved, then ends the CLI with 130", async () => {
    const proxy = slowRedeem(600);
    const env = { RIGHTNOW_API_URL: proxy.url, RIGHTNOW_CONFIG_DIR: join(dir, "config-redeem-int"), RIGHTNOW_KEYCHAIN: "off" };
    const s = standInStops();
    s.watch(env);
    try {
      const started = await start(api.url, env, "testbox", Date.now());
      // Between polls nothing is held: Ctrl-C ends the wait at once.
      expect(s.handlers.size).toBe(0);
      api.approve();
      const polled = poll(proxy.url, env, { ...started, fresh: false }, 5);
      await until(() => proxy.seen.holding);
      // The server has spent the code: only the answer it is still sending can keep this sign-in.
      expect([...s.handlers.keys()].sort()).toEqual(["SIGHUP", "SIGINT", "SIGTERM"]);
      s.press("SIGINT");
      expect(s.exits).toEqual([]);
      expect(s.said).toEqual([`${marks(env).going} Stopping once the sign-in is saved.`]);
      const r = await polled;
      expect(r.state).toBe("signed_in");
      const saved = await store.read(env);
      expect(saved).toEqual(r.state === "signed_in" ? r.creds : null);
      // One exit, after the sign-in reached the file.
      expect(s.exits).toEqual([{ code: 130, saved: saved!.refresh_token }]);
      expect(s.handlers.size).toBe(0);
    } finally {
      setRefreshStops();
      proxy.stop();
    }
  });

  test("a hangup is held without a word, and a sign-in this machine could not save is revoked before the CLI ends with 129", async () => {
    const proxy = slowRedeem(300);
    const env = { RIGHTNOW_API_URL: proxy.url, RIGHTNOW_CONFIG_DIR: join(dir, "config-redeem-hup"), RIGHTNOW_KEYCHAIN: "off" };
    const s = standInStops();
    s.watch(env);
    try {
      const started = await start(api.url, env, "testbox", Date.now());
      // A folder where the sign-in file goes: the save is refused.
      mkdirSync(store.credentialsPath(env));
      api.approve();
      const revokedBefore = api.revoked.length;
      const polled = poll(proxy.url, env, { ...started, fresh: false }, 5).then(
        () => null,
        (e: unknown) => e,
      );
      await until(() => proxy.seen.holding);
      s.press("SIGHUP");
      expect(s.exits).toEqual([]);
      // The terminal is gone: nothing is written to it.
      expect(s.said).toEqual([]);
      expect(await polled).toBeInstanceOf(Error);
      const revoked = api.revoked.slice(revokedBefore);
      expect(revoked).toHaveLength(1);
      expect(revoked[0]).toMatch(/^rt_/);
      // The revoke was sent before the CLI would end.
      expect(s.exits.map((x) => x.code)).toEqual([129]);
      expect(s.revokedAtExit).toEqual([revokedBefore + 1]);
    } finally {
      setRefreshStops();
      proxy.stop();
    }
  });
});

describe("a save that fails after the keychain took the new pair", () => {
  const old: Credentials = { api: "", access_token: "at_" + "q".repeat(40), refresh_token: "rt_" + "r".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_old", name: "Old" } };
  const fresh: Credentials = { api: "", access_token: "at_" + "s".repeat(40), refresh_token: "rt_" + "t".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_new", name: "New" } };

  /** A sign-in saved in the keychain, then a file write that fails: a folder where the save writes its file first. */
  async function failingSave(config: string, setsThatWork?: number) {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, config), RIGHTNOW_KEYCHAIN: "off" };
    const { vault, box } = standInVault(setsThatWork);
    const before = { ...old, api: api.url };
    const after = { ...fresh, api: api.url };
    expect(await store.write(before, env, vault)).toBe("keychain");
    mkdirSync(`${store.credentialsPath(env)}.${process.pid}.tmp`);
    const revokedBefore = api.revoked.length;
    const err = await saveIssued(api.url, after, env, "dc_" + "u".repeat(20), vault).then(
      () => null,
      (e: unknown) => e,
    );
    return { env, vault, box, before, after, err, revoked: api.revoked.slice(revokedBefore) };
  }

  test("the new pair is revoked, and the keychain goes back to the sign-in the file still names", async () => {
    const { env, vault, before, after, err, revoked } = await failingSave("config-vault-back");
    expect(err).toBeInstanceOf(Error);
    expect(revoked).toEqual([after.refresh_token]);
    // The machine stays signed in as it was: never the new tokens under the old workspace's name.
    expect(await store.read(env, vault)).toEqual(before);
  });

  test("a keychain that cannot be put back costs the sign-in before too: both pairs are revoked, and nothing reads as signed in", async () => {
    // The first set saves the old sign-in, the second the new pair; putting the old one back is refused.
    const { env, vault, box, before, after, err, revoked } = await failingSave("config-vault-lost", 2);
    expect(err).toBeInstanceOf(Error);
    expect(revoked).toEqual([after.refresh_token, before.refresh_token]);
    expect(await store.read(env, vault)).toBeNull();
    expect(box.size).toBe(0);
  });
});

describe("RIGHTNOW_TOKEN", () => {
  test("a value that is not a token says to unset it, and nothing is sent", async () => {
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config-bad-token"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "at_nope" };
    api.seen = [];
    const r = await cli(env, "runs", "--json");
    expect(r.code).toBe(2);
    const doc = JSON.parse(r.out.trim()) as { error?: { code: string; message: string; hint: string | null } };
    expect(doc.error).toMatchObject({ code: "usage", message: "RIGHTNOW_TOKEN is not a token.", hint: "Unset RIGHTNOW_TOKEN, or set a current one. Nothing was sent." });
    expect(api.seen).toEqual([]);
  });
});
