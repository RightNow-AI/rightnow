import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { BrowserEnded, startBrowser, type StopSignal, type Stops } from "../src/auth/browser.ts";
import { poll, start, type Clock } from "../src/auth/login.ts";
import { store, type BrowserPending, type Credentials, type DevicePending, type Vault } from "../src/auth/store.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * A sign-in that replaces another on this machine (`login --new`, `login --request`, another workspace) ends the one
 * it replaced on RightNow too, and two terminals waiting on one code both read signed in, while no other sign-in saved
 * meanwhile is ever a code's answer. A pair the server issued that this machine could not save is revoked. Everything
 * runs against the local fake API, the CLI as the binary runs it.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const JSON_HEADERS = { "content-type": "application/json" };
let dir = "";
let api: Fake;

interface Doc {
  ok: boolean;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; hint: string | null };
}

const envFor = (url: string, config: string): Record<string, string> => ({
  RIGHTNOW_API_URL: url,
  RIGHTNOW_CONFIG_DIR: join(dir, config),
  RIGHTNOW_KEYCHAIN: "off",
  RIGHTNOW_TOKEN: "",
  RIGHTNOW_NO_BROWSER: "1",
});

async function cli(url: string, config: string, ...args: string[]) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...envFor(url, config) }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, doc: JSON.parse(out.trim()) as Doc };
}

const saved = async (url: string, config: string): Promise<Credentials | null> => store.read(envFor(url, config));

/** A stand-in's pass-through to the fake: the pages the fake names are rewritten to the stand-in's own address. */
async function relay(target: string, self: string, req: Request, u: URL, body: string | undefined) {
  const res = await fetch(target + u.pathname + u.search, { method: req.method, headers: { "content-type": req.headers.get("content-type") ?? "application/json", ...(req.headers.get("authorization") ? { authorization: req.headers.get("authorization")! } : {}) }, body });
  const text = (await res.text()).replaceAll(target, self);
  return { status: res.status, answer: () => new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } }) };
}

/**
 * The real server redeems a device code once: a second poll of a code already answered is invalid_grant. The fake
 * answers every poll of an approved code, so this stand-in sits in front of it and keeps that one rule. The pages the
 * fake names are rewritten to this stand-in's own address, as the CLI shows only pages of the API it talks to. The
 * first answer is held until the other terminal polls (10 s at most), so that terminal reads invalid_grant before the
 * sign-in is saved: the closest the race gets.
 */
function redeemOnce(target: string) {
  const redeemed = new Set<string>();
  const seen = { refused: 0 };
  let release: () => void = () => {};
  let self = "";
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const u = new URL(req.url);
      const body = req.method === "GET" ? undefined : await req.text();
      const { status, answer } = await relay(target, self, req, u, body);
      if (u.pathname !== "/device/token" || status !== 200) return answer();
      const code = String((JSON.parse(body ?? "{}") as { device_code?: unknown }).device_code);
      if (redeemed.has(code)) {
        seen.refused++;
        release();
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      redeemed.add(code);
      await new Promise<void>((done) => {
        release = done;
        setTimeout(done, 10_000);
      });
      return answer();
    },
  });
  self = `http://127.0.0.1:${server.port}`;
  return { url: self, seen, stop: () => server.stop(true) };
}

/**
 * Another rightnow process refreshes the saved sign-in while this terminal waits on a code, and the code then
 * expires. Once armed, this stand-in plays both on the next poll: it refreshes the saved pair at the fake, saves the
 * rotated pair as that process would, then answers expired_token.
 */
function rotateThenExpire(target: string, config: string) {
  const seen = { rotated: null as string | null };
  let armed = false;
  let self = "";
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const u = new URL(req.url);
      const body = req.method === "GET" ? undefined : await req.text();
      if (armed && u.pathname === "/device/token" && req.method === "POST") {
        armed = false;
        const env = envFor(self, config);
        const old = (await store.read(env))!;
        const res = await fetch(target + "/token/refresh", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ refresh_token: old.refresh_token, client_id: "rightnow-cli" }) });
        const t = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
        const expires = new Date(Date.now() + t.expires_in * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
        await store.write({ ...old, access_token: t.access_token, refresh_token: t.refresh_token, expires_utc: expires }, env);
        seen.rotated = t.refresh_token;
        return Response.json({ error: "expired_token" }, { status: 400 });
      }
      return (await relay(target, self, req, u, body)).answer();
    },
  });
  self = `http://127.0.0.1:${server.port}`;
  return { url: self, seen, arm: () => (armed = true), stop: () => server.stop(true) };
}

/** A sign-in of another workspace, as another terminal of this machine saves it. */
const otherSignIn = (url: string): Credentials => ({ api: url, access_token: "at_" + "o".repeat(40), refresh_token: "rt_" + "p".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_other", name: "Other" } });

/**
 * Another sign-in lands on this machine while this terminal waits on its code (another code's, or a browser's), and the
 * server then ends this code with `word`. Once armed, this stand-in plays both on the next poll: it saves that other
 * sign-in and clears the code's record, as the other terminal does, then answers `word`.
 */
function saveThenAnswer(target: string, config: string, word: string) {
  const seen = { other: null as Credentials | null };
  let armed = false;
  let self = "";
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const u = new URL(req.url);
      const body = req.method === "GET" ? undefined : await req.text();
      if (armed && u.pathname === "/device/token" && req.method === "POST") {
        armed = false;
        const env = envFor(self, config);
        const other = otherSignIn(self);
        await store.write(other, env);
        store.clearPending(env);
        seen.other = other;
        return Response.json({ error: word }, { status: 400 });
      }
      return (await relay(target, self, req, u, body)).answer();
    },
  });
  self = `http://127.0.0.1:${server.port}`;
  return { url: self, seen, arm: () => (armed = true), stop: () => server.stop(true) };
}

/** A server slow to answer a revoke: each one is held `holdMs` before it reaches the fake. The rest passes through. */
function slowRevoke(target: string, holdMs: number) {
  const seen = { revokes: 0 };
  const held = new Set<ReturnType<typeof setTimeout>>();
  let self = "";
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const u = new URL(req.url);
      const body = req.method === "GET" ? undefined : await req.text();
      if (u.pathname === "/token/revoke") {
        seen.revokes++;
        await new Promise<void>((done) => {
          const t = setTimeout(() => {
            held.delete(t);
            done();
          }, holdMs);
          held.add(t);
        });
      }
      return (await relay(target, self, req, u, body)).answer();
    },
  });
  self = `http://127.0.0.1:${server.port}`;
  return {
    url: self,
    seen,
    stop: () => {
      for (const t of held) clearTimeout(t);
      server.stop(true);
    },
  };
}

/** A stand-in for the process's signals: the test presses them, and an exit is recorded, not run. */
function standInStops() {
  const handlers = new Map<StopSignal, (() => void)[]>();
  const exits: number[] = [];
  const stops: Stops = {
    on: (signal, stop) => handlers.set(signal, [...(handlers.get(signal) ?? []), stop]),
    off: (signal, stop) => handlers.set(signal, (handlers.get(signal) ?? []).filter((f) => f !== stop)),
    exit: (code) => void exits.push(code),
    say: () => {},
  };
  const press = (signal: StopSignal): void => {
    for (const f of handlers.get(signal) ?? []) f();
  };
  return { stops, exits, press };
}

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
});
afterAll(() => {
  api.stop();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // A Windows lock on a folder a child still held: the temp dir goes at the next run.
  }
});

describe("a sign-in that replaces another", () => {
  test("login --new revokes the sign-in it replaced on RightNow; a first sign-in revokes nothing", async () => {
    const first = await cli(api.url, "config-new", "login", "--json");
    expect(first.doc.data).toMatchObject({ state: "pending" });
    api.approve();
    const done = await cli(api.url, "config-new", "login", "--wait", "5", "--json");
    expect(done.code).toBe(0);
    expect(done.doc.data).toMatchObject({ state: "signed_in", already: false });
    expect(api.revoked).toEqual([]);
    const old = (await saved(api.url, "config-new"))!.refresh_token;

    const fresh = await cli(api.url, "config-new", "login", "--new", "--json");
    expect(fresh.doc.data).toMatchObject({ state: "pending" });
    api.approve();
    const renewed = await cli(api.url, "config-new", "login", "--new", "--wait", "5", "--json");
    expect(renewed.code).toBe(0);
    expect(renewed.doc.data).toMatchObject({ state: "signed_in", already: false });
    expect(renewed.out + renewed.err).not.toContain("revoke");
    const now = (await saved(api.url, "config-new"))!.refresh_token;
    expect(now).not.toBe(old);
    expect(api.revoked).toEqual([old]);
    // The replaced sign-in no longer refreshes anywhere; the new one is untouched.
    const spent = await fetch(api.url + "/token/refresh", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ refresh_token: old, client_id: "rightnow-cli" }) });
    expect(spent.status).toBe(400);
    expect((await cli(api.url, "config-new", "whoami", "--json")).code).toBe(0);
  }, 30_000);

  test("a browser sign-in revokes the one it replaced, once the page is answered", async () => {
    const env = envFor(api.url, "config-browser");
    const old: Credentials = { api: api.url, access_token: "at_" + "a".repeat(40), refresh_token: "rt_" + "b".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } };
    await store.write(old, env);
    const revokedBefore = api.revoked.length;
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    const waiting = bw.wait();
    api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    const res = await fetch(page.headers.get("location")!, { redirect: "manual" });
    expect(res.headers.get("location")).toBe("/done");
    const creds = await waiting;
    expect(creds.refresh_token).not.toBe(old.refresh_token);
    expect(api.revoked.slice(revokedBefore)).toEqual([old.refresh_token]);
    expect((await store.read(env))?.refresh_token).toBe(creds.refresh_token);
    // The sign-in names the page it came from (its request id's hash, on disk only), and no other page.
    expect(await store.readRedeemed(bw.link.slice(bw.link.indexOf("#") + 1), env)).toEqual(creds);
    expect(await store.readRedeemed("rncli_q_" + "z".repeat(43), env)).toBeNull();
  });

  test("a sign-in saved for another address is never sent to this one", async () => {
    const env = envFor(api.url, "config-other-api");
    const other: Credentials = { api: "http://127.0.0.1:9", access_token: "at_" + "c".repeat(40), refresh_token: "rt_" + "d".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_other", name: "Other" } };
    await store.write(other, env);
    const first = await cli(api.url, "config-other-api", "login", "--json");
    expect(first.doc.data).toMatchObject({ state: "pending" });
    api.approve();
    const done = await cli(api.url, "config-other-api", "login", "--wait", "5", "--json");
    expect(done.doc.data).toMatchObject({ state: "signed_in" });
    expect(api.revoked).not.toContain(other.refresh_token);
  }, 30_000);
});

describe("a slow revoke of the replaced sign-in", () => {
  test("login --new answers signed_in within a few seconds when the revoke hangs", async () => {
    const proxy = slowRevoke(api.url, 15_000);
    try {
      expect((await cli(proxy.url, "config-slow-revoke", "login", "--json")).doc.data).toMatchObject({ state: "pending" });
      api.approve();
      expect((await cli(proxy.url, "config-slow-revoke", "login", "--wait", "5", "--json")).doc.data).toMatchObject({ state: "signed_in" });
      expect((await cli(proxy.url, "config-slow-revoke", "login", "--new", "--json")).doc.data).toMatchObject({ state: "pending" });
      api.approve();
      const started = Date.now();
      const r = await cli(proxy.url, "config-slow-revoke", "login", "--new", "--wait", "5", "--json");
      const took = Date.now() - started;
      expect(r.code).toBe(0);
      expect(r.doc.data).toMatchObject({ state: "signed_in", already: false });
      expect(proxy.seen.revokes).toBe(1);
      // The revoke is best effort: a sign-in already saved never waits the full call timeout on it.
      expect(took).toBeLessThan(8_000);
    } finally {
      proxy.stop();
    }
  }, 40_000);

  /** A browser sign-in through `proxy` that replaces a saved one, stopped with Ctrl-C once the page says done. */
  async function stoppedOnceSaved(proxy: { url: string }, config: string) {
    const env = envFor(proxy.url, config);
    const old: Credentials = { api: proxy.url, access_token: "at_" + "e".repeat(40), refresh_token: "rt_" + "f".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } };
    await store.write(old, env);
    const s = standInStops();
    const bw = await startBrowser(proxy.url, env, "optimizations", "testbox", Date.now(), s.stops);
    const waiting = bw.wait();
    api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    const res = await fetch(page.headers.get("location")!, { redirect: "manual" });
    expect(res.headers.get("location")).toBe("/done");
    const pressed = Date.now();
    s.press("SIGINT");
    const creds = await waiting;
    return { env, old, s, creds, took: Date.now() - pressed };
  }

  test("a stop once the browser sign-in is saved still waits for the revoke's answer: the exit after it cuts nothing off", async () => {
    const proxy = slowRevoke(api.url, 1_000);
    try {
      const { env, old, s, creds, took } = await stoppedOnceSaved(proxy, "config-slow-revoke-stop");
      // The replaced sign-in reached RightNow's revoke before the wait returned with the new one.
      expect(api.revoked).toContain(old.refresh_token);
      expect(took).toBeLessThan(3_500);
      expect(s.exits).toEqual([]);
      expect(creds.refresh_token).not.toBe(old.refresh_token);
      expect((await store.read(env))?.refresh_token).toBe(creds.refresh_token);
    } finally {
      proxy.stop();
    }
  }, 20_000);

  test("a stop once the browser sign-in is saved waits on a revoke that hangs 3 s at most", async () => {
    const proxy = slowRevoke(api.url, 15_000);
    try {
      const { env, s, creds, took } = await stoppedOnceSaved(proxy, "config-hung-revoke-stop");
      expect(took).toBeLessThan(5_000);
      expect(proxy.seen.revokes).toBe(1);
      expect(s.exits).toEqual([]);
      expect((await store.read(env))?.refresh_token).toBe(creds.refresh_token);
    } finally {
      proxy.stop();
    }
  }, 20_000);
});

describe("two terminals waiting on one code", () => {
  test("the one the server answers second reads the sign-in the first saved: both exit 0, signed in", async () => {
    const proxy = redeemOnce(api.url);
    try {
      const first = await cli(proxy.url, "config-two", "login", "--json");
      expect(first.doc.data).toMatchObject({ state: "pending", user_code: "BCDF-GHJK" });
      const code = (store.readPending(envFor(proxy.url, "config-two")) as DevicePending).device_code;
      // Both pick up the same code and poll it; the person approves once.
      const a = cli(proxy.url, "config-two", "login", "--wait", "20", "--json");
      const b = cli(proxy.url, "config-two", "login", "--wait", "20", "--json");
      await Bun.sleep(1_500);
      api.approve();
      const [ra, rb] = await Promise.all([a, b]);
      for (const r of [ra, rb]) {
        expect(r.code).toBe(0);
        expect(r.doc.data).toMatchObject({ state: "signed_in", workspace: { id: "ws_test01" } });
      }
      // The second terminal was told the code was already redeemed, and still read signed in.
      expect(proxy.seen.refused).toBe(1);
      // One code, one sign-in: the server answered it once, and both terminals name that one.
      const one = (await saved(proxy.url, "config-two"))!;
      expect(ra.doc.data?.expires_utc).toBe(one.expires_utc);
      expect(rb.doc.data?.expires_utc).toBe(one.expires_utc);
      expect(api.revoked).not.toContain(one.refresh_token);
      // The saved sign-in names the code it was redeemed with by its hash, on disk only: never the code, never printed.
      const file = readFileSync(store.credentialsPath(envFor(proxy.url, "config-two")), "utf8");
      const hash = createHash("sha256").update(code).digest("hex");
      expect((JSON.parse(file) as { redeemed_sha256?: string }).redeemed_sha256).toBe(hash);
      expect(file).not.toContain(code);
      for (const r of [ra, rb]) {
        expect(r.out + r.err).not.toContain(hash);
        expect(r.out + r.err).not.toContain(code);
      }
    } finally {
      proxy.stop();
    }
  }, 40_000);

  test("a code that asks to order reads the other terminal's sign-in only when RightNow says that sign-in may order", async () => {
    const proxy = redeemOnce(api.url);
    try {
      for (const [scope, adopter] of [["optimizations", "insufficient_scope"], ["optimizations optimizations:request", "signed_in"]] as const) {
        api.meScope = scope;
        const config = `config-two-request-${adopter}`;
        expect((await cli(proxy.url, config, "login", "--request", "--json")).doc.data).toMatchObject({ state: "pending", scope: "optimizations:request" });
        const a = cli(proxy.url, config, "login", "--request", "--wait", "20", "--json");
        const b = cli(proxy.url, config, "login", "--request", "--wait", "20", "--json");
        await Bun.sleep(1_500);
        api.approve();
        const ends = (await Promise.all([a, b])).map((r) => (r.doc.ok ? String(r.doc.data?.state) : String(r.doc.error?.code))).sort();
        // The terminal the server answered is signed in; the one that read the code redeemed answers as RightNow says.
        expect(ends).toEqual([adopter, "signed_in"].sort());
      }
    } finally {
      api.meScope = "optimizations";
      proxy.stop();
    }
  }, 60_000);

  test("another sign-in saved during the wait is no answer: the code then expires and reads code_expired, never signed_in", async () => {
    const proxy = saveThenAnswer(api.url, "config-other-expired", "expired_token");
    try {
      expect((await cli(proxy.url, "config-other-expired", "login", "--json")).doc.data).toMatchObject({ state: "pending" });
      const revokedBefore = api.revoked.length;
      proxy.arm();
      const r = await cli(proxy.url, "config-other-expired", "login", "--wait", "5", "--json");
      expect(proxy.seen.other).not.toBeNull();
      expect(r.code).toBe(4);
      expect(r.doc.ok).toBe(false);
      expect(r.doc.error?.code).toBe("code_expired");
      // The other terminal's sign-in stays as it was saved, and nothing was revoked.
      expect(await saved(proxy.url, "config-other-expired")).toEqual(proxy.seen.other);
      expect(api.revoked.slice(revokedBefore)).toEqual([]);
    } finally {
      proxy.stop();
    }
  }, 30_000);

  test("a code the server calls redeemed reads only the sign-in redeemed with it: another code's sign-in is a refusal", async () => {
    const proxy = saveThenAnswer(api.url, "config-other-redeemed", "invalid_grant");
    try {
      expect((await cli(proxy.url, "config-other-redeemed", "login", "--json")).doc.data).toMatchObject({ state: "pending" });
      proxy.arm();
      const r = await cli(proxy.url, "config-other-redeemed", "login", "--wait", "5", "--json");
      expect(proxy.seen.other).not.toBeNull();
      expect(r.code).toBe(7);
      expect(r.doc.error?.code).toBe("server");
      expect(await saved(proxy.url, "config-other-redeemed")).toEqual(proxy.seen.other);
      expect(store.readPending(envFor(proxy.url, "config-other-redeemed"))).toBeNull();
    } finally {
      proxy.stop();
    }
  }, 30_000);

  test("in the keychain a code reads its sign-in only while the entry names that code too", async () => {
    const env = envFor(api.url, "config-entry-pair");
    const box = new Map<string, string>();
    const vault: Vault = { get: async (k) => box.get(k) ?? null, set: async (k, v) => void box.set(k, v), delete: async (k) => box.delete(k) };
    const code = "dc_" + "x".repeat(20);
    const mine: Credentials = { api: api.url, access_token: "at_" + "m".repeat(40), refresh_token: "rt_" + "n".repeat(40), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } };
    expect(await store.write(mine, env, vault, code)).toBe("keychain");
    // The entry names the code by its hash beside the tokens: one more member, which a reader of the tokens ignores.
    const entry = box.get(api.url)!;
    expect(JSON.parse(entry)).toEqual({ access_token: mine.access_token, refresh_token: mine.refresh_token, redeemed_sha256: createHash("sha256").update(code).digest("hex") });
    expect(entry).not.toContain(code);
    expect(await store.readRedeemed(code, env, vault)).toEqual(mine);
    // A third sign-in on this machine has saved its keychain entry and not yet its file: its tokens sit under this
    // code's file for a moment, and are never this code's answer.
    const third = otherSignIn(api.url);
    box.set(api.url, JSON.stringify({ access_token: third.access_token, refresh_token: third.refresh_token }));
    expect(await store.readRedeemed(code, env, vault)).toBeNull();
    box.set(api.url, entry);
    expect(await store.readRedeemed(code, env, vault)).toEqual(mine);
  });

  test("at the code's own end the server is asked once more: a sign-in saved meanwhile is no answer", async () => {
    const env = envFor(api.url, "config-local-end");
    const started = await start(api.url, env, "testbox", Date.now());
    // The code's last 1.5 s, picked up again (so polled at once), and nobody presses Allow.
    const last = { pending: { ...started.pending, expires_utc: new Date(Date.now() + 1_500).toISOString() }, fresh: false };
    const other = otherSignIn(api.url);
    let landed = false;
    // Another terminal's sign-in lands during the first pause, and clears this code's record as it saves.
    const clock: Clock = {
      now: () => Date.now(),
      sleep: async (ms) => {
        if (!landed) {
          landed = true;
          await store.write(other, env);
          store.clearPending(env);
        }
        await Bun.sleep(ms);
      },
    };
    const tokenPolls = () => api.seen.filter((x) => x.path === "/device/token").length;
    api.seen = [];
    const err = await poll(api.url, env, last, 10, clock).then(
      () => null,
      (e: unknown) => e as { code?: string },
    );
    expect(landed).toBe(true);
    expect(err?.code).toBe("code_expired");
    // The last word was the server's: one more poll at the end, after the two of the wait.
    expect(tokenPolls()).toBe(3);
    expect(await store.read(env)).toEqual(other);
  }, 20_000);

  test("a refresh of the old sign-in during the wait is no answer: an expired code still reads code_expired, nothing revoked", async () => {
    const proxy = rotateThenExpire(api.url, "config-rotated");
    try {
      expect((await cli(proxy.url, "config-rotated", "login", "--json")).doc.data).toMatchObject({ state: "pending" });
      api.approve();
      expect((await cli(proxy.url, "config-rotated", "login", "--wait", "5", "--json")).doc.data).toMatchObject({ state: "signed_in" });
      expect((await cli(proxy.url, "config-rotated", "login", "--new", "--json")).doc.data).toMatchObject({ state: "pending" });
      const revokedBefore = api.revoked.length;
      proxy.arm();
      const r = await cli(proxy.url, "config-rotated", "login", "--new", "--wait", "5", "--json");
      expect(proxy.seen.rotated).not.toBeNull();
      expect(r.code).toBe(4);
      expect(r.doc.ok).toBe(false);
      expect(r.doc.error?.code).toBe("code_expired");
      // The other process's rotated pair stays saved, nothing was revoked, and the expired code is gone.
      expect((await saved(proxy.url, "config-rotated"))?.refresh_token).toBe(proxy.seen.rotated!);
      expect(api.revoked.slice(revokedBefore)).toEqual([]);
      expect(store.readPending(envFor(proxy.url, "config-rotated"))).toBeNull();
    } finally {
      proxy.stop();
    }
  }, 40_000);
});

describe("a browser page another call watches", () => {
  test("a code's wait never writes over or clears it: the watcher is never answered by that code's sign-in", async () => {
    const config = "config-page-kept";
    const env = envFor(api.url, config);
    // This terminal's code came first; a browser page opened since, and another call watches it.
    const started = await start(api.url, env, "testbox", Date.now());
    const stamp = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
    // A live keeper's record: its pid is this test's own process, alive for the whole call, and it never answers.
    const page: BrowserPending = { method: "browser", api: api.url, scope: "optimizations", link: "https://www.rightnowai.co/cli/authorize#rncli_q_" + "e".repeat(43), port: 1, pid: process.pid, started_utc: stamp(Date.now()), expires_utc: stamp(Date.now() + 300_000) };
    store.writePending(page, env);
    const watcher = cli(api.url, config, "login", "--wait", "4", "--json");
    await Bun.sleep(1_000);
    // The code is approved after one slow_down: neither the longer interval nor the sign-in touches the page's record.
    api.slowDownOnce = true;
    api.approve();
    let skew = 0;
    const clock: Clock = { now: () => Date.now() + skew, sleep: async (ms) => void (skew += ms) };
    const r = await poll(api.url, env, { ...started, fresh: false }, 60, clock);
    expect(r.state).toBe("signed_in");
    expect(store.readPending(env)).toEqual(page);
    // The page was never answered: the call watching it still waits on it, never signed in by this code.
    const w = await watcher;
    expect(w.code).toBe(0);
    expect(w.doc.data).toMatchObject({ state: "pending", method: "browser", link: page.link });
    store.clearPending(env);
  }, 30_000);
});

describe("a pair this machine could not save", () => {
  test("a redeemed code whose sign-in cannot be saved is revoked on RightNow, and the save's error goes on", async () => {
    const env = envFor(api.url, "config-unsaved-code");
    const started = await start(api.url, env, "testbox", Date.now());
    // A folder where the sign-in file goes: the write is refused.
    mkdirSync(store.credentialsPath(env));
    api.approve();
    const revokedBefore = api.revoked.length;
    const err = await poll(api.url, env, started, 5).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).not.toBeNull();
    const revoked = api.revoked.slice(revokedBefore);
    expect(revoked).toHaveLength(1);
    expect(revoked[0]).toMatch(/^rt_/);
    // The revoked pair no longer refreshes anywhere.
    const spent = await fetch(api.url + "/token/refresh", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ refresh_token: revoked[0], client_id: "rightnow-cli" }) });
    expect(spent.status).toBe(400);
  }, 20_000);

  test("a browser exchange whose sign-in cannot be saved is revoked, and the wait ends with the save's own error", async () => {
    const env = envFor(api.url, "config-unsaved-browser");
    // The sign-in file cannot take its name (a refused rename); the page's own record still saves. A folder in its
    // place would refuse both on Windows, where a folder holding anything but the records is never made private.
    const target = store.credentialsPath(env);
    const realRename = fs.renameSync;
    const refused = spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      if (String(to) === target) throw Object.assign(new Error("EACCES: permission denied, rename"), { code: "EACCES", syscall: "rename" });
      realRename(from, to);
    }) as never);
    let err: unknown;
    try {
      const s = standInStops();
      const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now(), s.stops);
      const waiting = bw.wait().then(
        () => null,
        (e: unknown) => e,
      );
      const revokedBefore = api.revoked.length;
      const exchangesBefore = api.tokenExchanges;
      api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
      const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
      api.authorizeHandle = null;
      const res = await fetch(page.headers.get("location")!, { redirect: "manual" });
      expect(res.headers.get("location")).toBe("/failed");
      err = await waiting;
      expect(api.tokenExchanges).toBe(exchangesBefore + 1);
      expect(api.revoked.slice(revokedBefore)).toHaveLength(1);
    } finally {
      refused.mockRestore();
    }
    expect(fs.existsSync(target)).toBe(false);
    // The write's own error, not a plain failed sign-in: the CLI says what this machine refused.
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(BrowserEnded);
    expect(store.readPending(env)).toMatchObject({ method: "browser", outcome: "failed" });
    store.clearPending(env);
  }, 20_000);
});
