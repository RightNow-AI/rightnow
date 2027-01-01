import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import * as os from "node:os";
import { desktopInterfaces, desktopOptions } from "./login-desktop.ts";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { find } from "../src/commands.ts";
import { MCP_CALL_WAIT_S } from "../src/core/output.ts";
import { callTool } from "../src/mcp.ts";
import { AUTHORIZE_ORIGIN, AUTH_CODE, browserHere, browserLines, makePkce, openerArgv, openerUrlOk, REQUEST_ID, startBrowser, startOpener, type StopSignal, type Stops } from "../src/auth/browser.ts";
import { store, type BrowserPending } from "../src/auth/store.ts";
import { marks } from "../src/core/style.ts";
import { fakeApi, type Fake } from "./fake-api.ts";
import { endKeepers } from "./keepers-ended.ts";
import { personWait } from "./person-wait.ts";

/**
 * The browser sign-in (contracts: Sign-in in a browser): the PKCE pair, the pushed request, the loopback listener and
 * the flow's choice and words. The browser is a test seam (RIGHTNOW_TEST_OPENER=fetch, loopback API only), so no real
 * browser opens here. The fake API acts as the console: Allow answers a code redirect, deny an error one.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
let dir = "";
let api: Fake;
/** The env of a machine with a browser: no CI, no SSH, not this test process's own sandbox vars. */
/**
 * A machine where a browser can open, wherever the test runs: CI's own marks cleared, and on Linux a display and an
 * xdg-open on PATH (a stub that opens nothing: the test plays the browser through the fake). On every platform the CLI
 * opens no real browser against this loopback API (auth/browser.ts openerAllowed), so no run puts a tab anywhere.
 */
const BROWSER_ENV = (config: string): Record<string, string> => ({
  BUN_OPTIONS: desktopOptions,
  RIGHTNOW_API_URL: api.url,
  RIGHTNOW_CONFIG_DIR: config,
  RIGHTNOW_KEYCHAIN: "off",
  CI: "",
  GITHUB_ACTIONS: "",
  SSH_CONNECTION: "",
  SSH_CLIENT: "",
  SSH_TTY: "",
  // A test file before this one in the same process may have left the no-browser switch on.
  RIGHTNOW_NO_BROWSER: "",
  ...(process.platform === "linux" ? { DISPLAY: ":99", PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH ?? ""}` } : {}),
});

/** One login run as the binary runs, with `extra` over the browser env. */
async function cli(extra: Record<string, string>, config: string, ...args: string[]) {
  const started = Date.now();
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...BROWSER_ENV(config), ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, ms: Date.now() - started, doc: args.includes("--json") ? JSON.parse(out.trim()) : null };
}

beforeAll(() => {
  const parent = join(import.meta.dir, "../tmp");
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  dir = mkdtempSync(join(parent, "login-"));
  mkdirSync(join(dir, "bin"), { recursive: true });
  writeFileSync(join(dir, "bin", "xdg-open"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(dir, "bin", "xdg-open"), 0o755);
  api = fakeApi();
});
afterAll(() => {
  endKeepers(dir);
  api.stop();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // A keeper that still holds its record's folder is a Windows lock; the temp dir goes at the next run.
  }
});

describe("the PKCE pair", () => {
  test("the RFC 7636 Appendix B vector holds: the verifier hashes to the challenge", () => {
    // The vector's own verifier: base64url(SHA-256(verifier)) is the challenge, letter for letter.
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const { createHash } = require("node:crypto") as typeof import("node:crypto");
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  test("a made pair is three base64url strings of 43 characters, all different", () => {
    const p = makePkce();
    for (const v of [p.verifier, p.challenge, p.state]) expect(v).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.challenge).not.toBe(p.verifier);
    expect(p.state).not.toBe(p.verifier);
  });
});

describe("the link and the opener", () => {
  test("the link is the pinned origin with the request id in its fragment", () => {
    const id = "rncli_q_" + "a".repeat(43);
    expect(`${AUTHORIZE_ORIGIN}/cli/authorize#${id}`).toMatch(/^https:\/\/www\.rightnowai\.co\/cli\/authorize#rncli_q_[A-Za-z0-9_-]{43}$/);
    expect(REQUEST_ID.test("rncli_q_" + "b".repeat(43))).toBe(true);
    expect(REQUEST_ID.test("rncli_q_short")).toBe(false);
    expect(AUTH_CODE.test("rncli_c_" + "c".repeat(43))).toBe(true);
  });

  test("openerArgv is an argument array per OS, the URL as one argument, never a shell", () => {
    const url = "https://www.rightnowai.co/cli/authorize#rncli_q_" + "d".repeat(43);
    expect(openerArgv(url, "win32", { SystemRoot: "C:\\Windows" })).toEqual(["C:\\Windows\\System32\\rundll32.exe", "url.dll,FileProtocolHandler", url]);
    expect(openerArgv(url, "darwin")).toEqual(["/usr/bin/open", url]);
    expect(openerArgv(url, "linux", {}, () => "/usr/bin/xdg-open")).toEqual(["/usr/bin/xdg-open", url]);
    // None in the system's own folders: the usual path, never a name that PATH would answer.
    expect(openerArgv(url, "linux", {}, () => null)).toEqual(["/usr/bin/xdg-open", url]);
    // In WSL the one that browserHere found starts, never an xdg-open that has no browser behind it.
    expect(openerArgv(url, "linux", { WSL_DISTRO_NAME: "Ubuntu" }, name => `/usr/bin/${name}`)).toEqual(["/usr/bin/wslview", url]);
    expect(openerArgv(url, "linux", { WSL_INTEROP: "/run/WSL/1", DISPLAY: ":0" }, name => name === "xdg-open" ? "/usr/bin/xdg-open" : null))
      .toEqual(["/mnt/c/Windows/System32/rundll32.exe", "url.dll,FileProtocolHandler", url]);
  });

  test("a missing opener's error event is swallowed: the link is printed anyway", async () => {
    // spawn never throws for a missing binary on Windows at spawn time; the error arrives on the child, where an
    // empty handler sits. The seam check still guards what may be handed to any opener at all.
    const url = "https://www.rightnowai.co/cli/authorize#rncli_q_" + "e".repeat(43);
    startOpener([join(dir, "missing-opener"), url]);
    await Bun.sleep(20);
    const r = await cli({}, join(dir, "opener-unavailable"), "login", "--json", "--wait", "1");
    expect(r.doc.data).toMatchObject({ state: "pending", method: "browser" });
    expect(JSON.parse(r.err.trim()).link).toBe(r.doc.data.link);
    expect(openerUrlOk(url, { RIGHTNOW_TEST_OPENER: "fetch" })).toBe(true);
    expect(openerUrlOk("https://evil.example/cli/authorize#rncli_q_" + "e".repeat(43), { RIGHTNOW_TEST_OPENER: "fetch" })).toBe(false);
    expect(openerUrlOk("http://127.0.0.1:9/cli/authorize#rncli_q_" + "f".repeat(43), {})).toBe(false);
    expect(openerUrlOk("http://127.0.0.1:9/cli/authorize#rncli_q_" + "f".repeat(43), { RIGHTNOW_TEST_OPENER: "fetch" })).toBe(true);
    expect(openerUrlOk("http://127.0.0.1:9/cli/authorize#<script>", { RIGHTNOW_TEST_OPENER: "fetch" })).toBe(false);
  }, 15_000);
});

describe("browserHere", () => {
  const whichFound = (n: string): string | null => (n === "xdg-open" ? "/usr/bin/xdg-open" : null);
  test("the checks in order: no-browser flag, CI, SSH, sandbox, WSL before the display rule, display, opener", () => {
    expect(browserHere({ RIGHTNOW_NO_BROWSER: "1" }, "linux", whichFound, desktopInterfaces)).toBe(null);
    expect(browserHere({ CI: "true" }, "linux", whichFound, desktopInterfaces)).toBe(null);
    expect(browserHere({ GITHUB_ACTIONS: "true" }, "win32", undefined, desktopInterfaces)).toBe(null);
    expect(browserHere({ SSH_CONNECTION: "1 2 3 4" }, "win32", undefined, desktopInterfaces)).toBe(null);
    expect(browserHere({ SSH_TTY: "/dev/pts/0" }, "linux", whichFound, desktopInterfaces)).toBe(null);
    expect(browserHere({ SSH_CONNECTION: "" }, "win32", undefined, desktopInterfaces)).toBe("open");
    expect(browserHere({ CODEX_SANDBOX: "1" }, "win32", undefined, desktopInterfaces)).toBe(null);
    expect(browserHere({ CODEX_SANDBOX_NETWORK_DISABLED: "1" }, "win32", undefined, desktopInterfaces)).toBe(null);
    // Loopback-only interfaces: a sandbox with no real network.
    expect(browserHere({}, "win32", () => null, () => ({ lo: [{ internal: true, name: "lo" } as never] }))).toBe(null);
    expect(browserHere({ DISPLAY: ":0" }, "linux", whichFound, () => ({
      lo: [{ ...desktopInterfaces().fixture![0]!, address: "::1", internal: true, cidr: "::1/128" }],
    }))).toBe(null);
    // WSL is read before the display rule: with an opener a page opens, no display needed. Without one it goes by address and code, a display set or not.
    expect(browserHere({ WSL_DISTRO_NAME: "Ubuntu" }, "linux", name => name === "wslview" ? "/usr/bin/wslview" : null, desktopInterfaces)).toBe("open");
    expect(browserHere({ WSL_DISTRO_NAME: "Ubuntu" }, "linux", () => null, desktopInterfaces)).toBe(null);
    expect(browserHere({ WSL_DISTRO_NAME: "Ubuntu", DISPLAY: ":0" }, "linux", name => name === "xdg-open" ? "/usr/bin/xdg-open" : null, desktopInterfaces)).toBe(null);
    // Windows' own opener counts where Linux may start Windows' programs, and only once it is found.
    const windows = (name: string) => name === "rundll32.exe" ? "/mnt/c/Windows/System32/rundll32.exe" : null;
    expect(browserHere({ WSL_DISTRO_NAME: "Ubuntu", WSL_INTEROP: "/run/WSL/1" }, "linux", windows, desktopInterfaces)).toBe("open");
    expect(browserHere({ WSL_DISTRO_NAME: "Ubuntu" }, "linux", windows, desktopInterfaces)).toBe(null);
    expect(browserHere({ WSL_DISTRO_NAME: "Ubuntu", WSL_INTEROP: "/run/WSL/1" }, "linux", () => null, desktopInterfaces)).toBe(null);
    // Linux, not WSL: no display or no opener means no.
    expect(browserHere({}, "linux", whichFound, desktopInterfaces)).toBe(null);
    expect(browserHere({ DISPLAY: ":0" }, "linux", () => null, desktopInterfaces)).toBe(null);
    expect(browserHere({ DISPLAY: ":0" }, "linux", whichFound, desktopInterfaces)).toBe("open");
    expect(browserHere({ WAYLAND_DISPLAY: "wayland-0" }, "linux", whichFound, desktopInterfaces)).toBe("open");
    // The real machines.
    expect(browserHere({}, "win32", undefined, desktopInterfaces)).toBe("open");
    expect(browserHere({}, "darwin", undefined, desktopInterfaces)).toBe("open");
  });
});

describe("the loopback listener", () => {
  test("allow: the exchange runs, the sign-in saves, the browser is answered 303 to /done", async () => {
    const config = join(dir, "config-allow");
    const env = BROWSER_ENV(config);
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    expect(bw.link.startsWith("https://www.rightnowai.co/cli/authorize#rncli_q_")).toBe(true);
    expect(REQUEST_ID.test(bw.link.slice(bw.link.indexOf("#") + 1))).toBe(true);
    // The pending record: closed words and numbers only, never the verifier.
    const rec = store.readPending(env)!;
    expect(rec).toMatchObject({ method: "browser", api: api.url, scope: "optimizations", port: bw.pending.port, pid: process.pid });
    expect(JSON.stringify(rec)).not.toContain("verifier");
    // The console acts as it does: a 302 to the redirect_uri with the code and the state. A fragment never reaches a
    // server, so the test hands the request id to the fake (the seam a real browser's location.hash plays).
    api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    expect(page.status).toBe(302);
    const loc = new URL(page.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe(bw.redirect_uri);
    expect(loc.searchParams.get("state")).toBe(bw.state);
    const code = loc.searchParams.get("code")!;
    expect(AUTH_CODE.test(code)).toBe(true);
    // The callback arrives at the listener, which exchanges once and saves.
    const res = await fetch(`${bw.redirect_uri}?code=${code}&state=${bw.state}`, { redirect: "manual" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toMatch(/^\/done\?[A-Za-z0-9_-]{22}$/);
    // The browser follows the 303 and lands on the done page, drawn by the same listener; the other two pages are not
    // drawn for a sign-in that succeeded.
    const last = new URL(res.headers.get("location")!, bw.redirect_uri);
    const done = await fetch(last);
    expect(done.status).toBe(200);
    const drawn = await done.text();
    for (const said of ["This terminal is signed in", "Close this tab and go back to your terminal or your coding agent."]) expect(drawn).toContain(said);
    for (const other of ["/denied", "/failed"]) expect((await fetch(new URL(other + last.search, bw.redirect_uri))).status).toBe(404);
    const creds = await bw.wait();
    expect(creds.access_token).toBeTruthy();
    expect(store.readPending(env)).toBe(null);
    const saved = JSON.parse(readFileSync(join(config, "credentials.json"), "utf8"));
    expect(saved.access_token).toBe(creds.access_token);
    expect(api.tokenExchanges).toBe(1);
    await Bun.sleep(2_300); // the server stops 2 s after the final page
  });

  test("the pages are static: a script in the query never appears in one", async () => {
    const env = BROWSER_ENV(join(dir, "config-static"));
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    // A state of the right length made of script text: the wrong state answers 400 NOT_THIS, whose page holds nothing
    // of the query. A code of script text with the right state fails the code check into /failed, static too.
    const evilState = "<script>alert(1)</script>".padEnd(43, "x");
    const res = await fetch(`${bw.redirect_uri}?code=${encodeURIComponent("<script>alert(1)</script>")}&state=${encodeURIComponent(evilState)}`, { redirect: "manual" });
    const text = await res.text();
    expect(text).not.toContain("script");
    expect(res.status).toBe(400);
    const rightState = await fetch(`${bw.redirect_uri}?code=${encodeURIComponent("rncli_c_<script>alert(1)</script>".slice(0, 51))}&state=${bw.state}`, { redirect: "manual" });
    expect(rightState.status).toBe(303);
    expect(rightState.headers.get("location")).toMatch(/^\/failed\?[A-Za-z0-9_-]{22}$/);
    await Bun.sleep(2_300);
    expect(existsSync(join(dir, "config-static", "credentials.json"))).toBe(false);
  });

  test("a wrong state (of a different length too), path or Host is ignored and the wait goes on", async () => {
    const env = BROWSER_ENV(join(dir, "config-wrong"));
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    // A wrong state of a different length, of the same length, and of as many signs that are longer as bytes.
    for (const s of ["short", "x".repeat(bw.state.length), "%C3%A9".repeat(bw.state.length)]) {
      const res = await fetch(`${bw.redirect_uri}?code=${"rncli_c_" + "a".repeat(43)}&state=${s}`, { redirect: "manual" });
      expect(res.status).toBe(400);
    }
    // A path that is not /callback, and a POST.
    expect((await fetch(`${bw.redirect_uri}/nope`, { redirect: "manual" })).status).toBe(404);
    expect((await fetch(bw.redirect_uri, { method: "POST", redirect: "manual" })).status).toBe(404);
    // A Host header that is not this listener.
    const host = await fetch(`http://127.0.0.1:${bw.pending.port}/callback?code=x&state=y`, { headers: { host: "evil.example" }, redirect: "manual" }).catch(() => null);
    void host;
    // The wait is still on: the record stands.
    expect(store.readPending(env)).not.toBe(null);
    bw.close();
    store.clearPending(env);
  });

  test("deny answers access_denied, another error is server, error_description is never shown", async () => {
    // A deny: the console sends error=access_denied (with an error_description the CLI never reads).
    api.authorizeError = "access_denied";
    const denied = await startBrowser(api.url, BROWSER_ENV(join(dir, "config-deny")), "optimizations", "testbox", Date.now());
    api.authorizeHandle = denied.link.slice(denied.link.indexOf("#") + 1);
    const r1 = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    const loc1 = new URL(r1.headers.get("location")!);
    expect(loc1.searchParams.get("error")).toBe("access_denied");
    const res1 = await fetch(loc1, { redirect: "manual" });
    expect(res1.status).toBe(303);
    expect(res1.headers.get("location")).toMatch(/^\/denied\?[A-Za-z0-9_-]{22}$/);
    const deniedPage = await fetch(new URL(res1.headers.get("location")!, loc1));
    expect(deniedPage.status).toBe(200);
    expect(await deniedPage.text()).toContain("Nothing was signed in");
    await expect(denied.wait()).rejects.toMatchObject({ outcome: "access_denied" });
    expect((store.readPending(BROWSER_ENV(join(dir, "config-deny"))) as BrowserPending | null)?.outcome).toBe("access_denied");
    // Another error word: the same listener page (/failed), and the wait ends failed.
    api.authorizeError = "server_error";
    const failed = await startBrowser(api.url, BROWSER_ENV(join(dir, "config-deny2")), "optimizations", "testbox", Date.now());
    api.authorizeHandle = failed.link.slice(failed.link.indexOf("#") + 1);
    const r2 = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    const loc2 = new URL(r2.headers.get("location")!);
    expect(loc2.searchParams.get("error")).toBe("server_error");
    const res2 = await fetch(loc2, { redirect: "manual" });
    expect(res2.headers.get("location")).toMatch(/^\/failed\?[A-Za-z0-9_-]{22}$/);
    await expect(failed.wait()).rejects.toMatchObject({ outcome: "failed" });
    api.authorizeError = null;
    store.clearPending(BROWSER_ENV(join(dir, "config-deny")));
    store.clearPending(BROWSER_ENV(join(dir, "config-deny2")));
  });

  // The page's own no to somebody who may not approve it: two words for the same, and any other word stays as it was.
  for (const word of ["owner_only", "forbidden", "owner", "OWNER_ONLY"]) test(`a page that answers ${word} ends the wait at once${/^(?:owner_only|forbidden)$/.test(word) ? " and says who can approve it" : " as a sign-in that failed"}`, async () => {
    const env = BROWSER_ENV(join(dir, "config-no-" + word)), known = word === "owner_only" || word === "forbidden";
    const wait = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    const ended = wait.wait().then(() => null, (e: { outcome?: string }) => ({ outcome: e.outcome, at: Date.now() }));
    const sent = Date.now();
    const back = await fetch(`${wait.redirect_uri}?error=${word}&error_description=Ask+Ada&state=${wait.state}`, { redirect: "manual" });
    const shown = await (await fetch(new URL(back.headers.get("location")!, wait.redirect_uri))).text();
    const end = await ended;
    expect(end?.outcome).toBe(known ? "owner_only" : "failed");
    expect(end!.at - sent).toBeLessThan(2_500);
    expect(shown.includes("An owner of the workspace can approve this sign-in.")).toBe(known);
    expect(shown).not.toContain("Ada");
    store.clearPending(env);
  }, 20_000);

  test("a second callback after one taken gets ALREADY, and the first result stands", async () => {
    const env = BROWSER_ENV(join(dir, "config-again"));
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    const loc = new URL(page.headers.get("location")!);
    const code = loc.searchParams.get("code")!;
    const first = await fetch(`${bw.redirect_uri}?code=${code}&state=${bw.state}`, { redirect: "manual" });
    expect(first.headers.get("location")).toMatch(/^\/done\?[A-Za-z0-9_-]{22}$/);
    const second = await fetch(`${bw.redirect_uri}?code=${code}&state=${bw.state}`, { redirect: "manual" });
    expect(second.status).toBe(200);
    expect(await second.text()).toContain("This sign-in is already finished");
    await bw.wait();
    await Bun.sleep(2_300);
  }, 20_000);

  test("the port is closed once the wait ends by expiry (code_expired)", async () => {
    const env = BROWSER_ENV(join(dir, "config-expire"));
    // A pushed request the fake ends at once, so the expiry is the wait's end.
    api.parAnswer = { status: 201, body: { request_uri: "rncli_q_" + "0".repeat(43), expires_in: 1 } };
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    api.parAnswer = null;
    const waitP = bw.wait().then(() => "signed_in", (e: unknown) => (e as { outcome?: string }).outcome ?? "other");
    const outcome = await waitP;
    expect(outcome).toBe("expired");
    const open = await fetch(`${bw.redirect_uri}?code=x&state=y`).then(() => "open", () => "closed");
    expect(open).toBe("closed");
  });

  test("an Allow whose exchange started before the page expired finishes: the sign-in is saved and the browser lands on done", async () => {
    // RightNow as the fake answers it, but the pushed request lives 3 s and the code's exchange answers 3 s late.
    const slow = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const u = new URL(req.url);
        const body = req.method === "GET" ? undefined : await req.text();
        const res = await fetch(api.url + u.pathname + u.search, { method: req.method, headers: { "content-type": "application/json" }, body });
        const text = await res.text();
        if (u.pathname === "/par" && res.status === 201) return Response.json({ ...(JSON.parse(text) as Record<string, unknown>), expires_in: 3 }, { status: 201 });
        if (u.pathname === "/token") await Bun.sleep(3_000);
        return new Response(text, { status: res.status, headers: { "content-type": "application/json" } });
      },
    });
    try {
      const config = join(dir, "config-late-allow");
      const env = { ...BROWSER_ENV(config), RIGHTNOW_API_URL: `http://127.0.0.1:${slow.port}` };
      const bw = await startBrowser(`http://127.0.0.1:${slow.port}`, env, "optimizations", "testbox", Date.now());
      const exchanges = api.tokenExchanges;
      const waiting = bw.wait().then((c) => ({ ok: true as const, c }), (e: unknown) => ({ ok: false as const, e }));
      // The Allow comes 1.5 s before the page's end, so its exchange is still under way when the page ends.
      await Bun.sleep(Math.max(0, Date.parse(bw.expires_utc) - Date.now() - 1_500));
      api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
      const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
      api.authorizeHandle = null;
      // The browser's callback: the exchange is still under way when the page ends.
      const res = await fetch(page.headers.get("location")!, { redirect: "manual" });
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toMatch(/^\/done\?[A-Za-z0-9_-]{22}$/);
      const got = await waiting;
      expect(got.ok).toBe(true);
      expect(api.tokenExchanges).toBe(exchanges + 1);
      const saved = JSON.parse(readFileSync(join(config, "credentials.json"), "utf8"));
      expect(got.ok && saved.access_token).toBe(got.ok ? got.c.access_token : "");
    } finally {
      slow.stop(true);
    }
  }, 20_000);

  test("the browser that follows the 303 lands on the done page while the wait is already running, as in login", async () => {
    const env = BROWSER_ENV(join(dir, "config-follow"));
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    // runBrowser waits before the person presses Allow: the wait is pending when the callback arrives.
    const waiting = bw.wait();
    api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    // The browser follows both redirects, as a real one does: the callback's 303 to /done reaches the same listener.
    const landed = await fetch(page.headers.get("location")!, { redirect: "follow" });
    expect(landed.status).toBe(200);
    expect(await landed.text()).toContain("This terminal is signed in");
    const creds = await waiting;
    expect(creds.access_token).toBeTruthy();
    // The listener is gone once the wait has returned.
    expect(await fetch(new URL("/done", bw.redirect_uri)).then(() => "open", () => "closed")).toBe("closed");
  });

  test("a final page asked for again and again never holds the listener open: the wait returns on time", async () => {
    const env = BROWSER_ENV(join(dir, "config-reload"));
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    let returned = 0;
    const waiting = bw.wait().then(() => {
      returned = Date.now();
    });
    api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    const res = await fetch(page.headers.get("location")!, { redirect: "manual" });
    expect(res.status).toBe(303);
    const called = Date.now();
    // A page reloaded every 0.3 s, or a local process asking for it: each ask may only bring the stop forward.
    while (returned === 0 && Date.now() - called < 4_000) {
      const status = await fetch(new URL(res.headers.get("location")!, bw.redirect_uri)).then((x) => x.status, () => 0);
      if (status === 0) break;
      await Bun.sleep(300);
    }
    await waiting;
    // Held open by the asks, it would end after the last of them (4 s). Not tighter: a busy machine takes seconds for this.
    expect(returned - called).toBeLessThan(4_000);
  });

  test("close() at the caller's bound ends the wait at once as expired, not at the pushed request's end", async () => {
    const env = BROWSER_ENV(join(dir, "config-bound"));
    // The fake's pushed request lives 60 s: a wait that only ended there would outlast this test.
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    const started = Date.now();
    setTimeout(() => bw.close(), 300);
    const outcome = await bw.wait().then(() => "signed_in", (e: unknown) => (e as { outcome?: string }).outcome ?? "other");
    expect(outcome).toBe("expired");
    // Far under the pushed request's 60 s is the claim. A busy machine took 3.9 s here.
    expect(Date.now() - started).toBeLessThan(15_000);
    expect((store.readPending(env) as BrowserPending | null)?.outcome).toBe("expired");
    store.clearPending(env);
  });

  test("a refused exchange is never retried and reads failed (server)", async () => {
    // A code the fake does not know: the listener answers 303 /failed, the wait ends failed, and the /token call ran
    // exactly once (retry:false), whatever the answer was.
    const env = BROWSER_ENV(join(dir, "config-503"));
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now());
    const before = api.seen.filter((x) => x.path === "/token").length;
    const badCode = "rncli_c_" + "z".repeat(43);
    const res = await fetch(`${bw.redirect_uri}?code=${badCode}&state=${bw.state}`, { redirect: "manual" });
    expect(res.headers.get("location")).toMatch(/^\/failed\?[A-Za-z0-9_-]{22}$/);
    await expect(bw.wait()).rejects.toMatchObject({ outcome: "failed" });
    expect(api.seen.filter((x) => x.path === "/token").length).toBe(before + 1);
  });
});

/** A stand-in for the process's signals: the test presses them, and the exit and the line are recorded, not run. */
function standInStops() {
  const handlers = new Map<StopSignal, (() => void)[]>();
  const exits: number[] = [];
  const said: string[] = [];
  const stops: Stops = {
    on: (signal, stop) => handlers.set(signal, [...(handlers.get(signal) ?? []), stop]),
    off: (signal, stop) => handlers.set(signal, (handlers.get(signal) ?? []).filter((f) => f !== stop)),
    exit: (code) => void exits.push(code),
    say: (line) => void said.push(line),
  };
  const press = (signal: StopSignal): void => {
    for (const f of handlers.get(signal) ?? []) f();
  };
  const held = (): StopSignal[] => [...handlers].filter(([, fs]) => fs.length > 0).map(([s]) => s).sort();
  return { stops, exits, said, press, held };
}

describe("a stop while the browser sign-in waits", () => {
  test("Ctrl-C clears this process's record, says how to start again, and exits 130 once", async () => {
    const env = BROWSER_ENV(join(dir, "config-ctrl-c"));
    const s = standInStops();
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now(), s.stops);
    expect(store.readPending(env)).toMatchObject({ method: "browser", pid: process.pid });
    const waiting = bw.wait().then(() => "signed_in", (e: unknown) => (e as { outcome?: string }).outcome ?? "other");
    await Bun.sleep(50);
    expect(s.held()).toEqual(["SIGHUP", "SIGINT", "SIGTERM"]);
    s.press("SIGINT");
    // The next `rightnow login` finds no record of a sign-in that will never answer.
    expect(store.readPending(env)).toBe(null);
    expect(s.exits).toEqual([130]);
    expect(s.said).toEqual([`${marks(env).going} Sign-in stopped. To try again, run\n  rightnow login`]);
    // The stand-in ends nothing: the wait ends with its listener, and lets its handlers go.
    expect(await waiting).toBe("expired");
    expect(s.held()).toEqual([]);
    expect(s.exits).toEqual([130]);
    expect(await fetch(`${bw.redirect_uri}?code=x&state=y`).then(() => "open", () => "closed")).toBe("closed");
  });

  test("a SIGTERM exits 143, and a record another process wrote meanwhile is not this one's to clear", async () => {
    const env = BROWSER_ENV(join(dir, "config-sigterm"));
    const s = standInStops();
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now(), s.stops);
    const waiting = bw.wait().catch(() => null);
    await Bun.sleep(50);
    const theirs: BrowserPending = { ...bw.pending, pid: process.pid + 1 };
    store.writePending(theirs, env);
    s.press("SIGTERM");
    expect(s.exits).toEqual([143]);
    expect(store.readPending(env)).toEqual(theirs);
    await waiting;
    store.clearPending(env);
  });

  test("the keeper holds no hangup: only Ctrl-C and SIGTERM stop its wait, and a stop leaves its record marked ended", async () => {
    const env = { ...BROWSER_ENV(join(dir, "config-keeper-stops")), RIGHTNOW_LOGIN_KEEPER: "1" };
    const s = standInStops();
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now(), s.stops);
    const waiting = bw.wait().catch(() => null);
    await Bun.sleep(50);
    expect(s.held()).toEqual(["SIGINT", "SIGTERM"]);
    s.press("SIGHUP");
    expect(s.exits).toEqual([]);
    expect(store.readPending(env)).not.toBe(null);
    s.press("SIGINT");
    expect(s.exits).toEqual([130]);
    // The call watching this keeper (`login --wait`) reads that the sign-in ended, never a sign-in saved before it.
    expect(store.readPending(env)).toMatchObject({ method: "browser", pid: process.pid, outcome: "failed" });
    await waiting;
    // The wait's own end does not write an expiry over the stop's.
    expect(store.readPending(env)).toMatchObject({ outcome: "failed" });
    store.clearPending(env);
  });

  test("the stop line names the sign-in that was stopped: --request kept, and the caller's own command when it gives one", async () => {
    const env = BROWSER_ENV(join(dir, "config-stop-line"));
    const request = standInStops();
    const bw = await startBrowser(api.url, env, "optimizations:request", "testbox", Date.now(), request.stops);
    const waiting = bw.wait().catch(() => null);
    await Bun.sleep(50);
    request.press("SIGINT");
    expect(request.said).toEqual([`${marks(env).going} Sign-in stopped. To try again, run\n  rightnow login --request`]);
    await waiting;

    const renew = standInStops();
    const bw2 = await startBrowser(api.url, env, "optimizations", "testbox", Date.now(), renew.stops, "rightnow login --new");
    const waiting2 = bw2.wait().catch(() => null);
    await Bun.sleep(50);
    renew.press("SIGTERM");
    expect(renew.said).toEqual([`${marks(env).going} Sign-in stopped. To try again, run\n  rightnow login --new`]);
    expect(renew.exits).toEqual([143]);
    await waiting2;
  });

  test("a stop once the sign-in is saved lets the wait return with it at once: no exit, no stopped line", async () => {
    const env = BROWSER_ENV(join(dir, "config-stop-saved"));
    const s = standInStops();
    const bw = await startBrowser(api.url, env, "optimizations", "testbox", Date.now(), s.stops);
    const waiting = bw.wait();
    api.authorizeHandle = bw.link.slice(bw.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    const res = await fetch(page.headers.get("location")!, { redirect: "manual" });
    expect(res.headers.get("location")).toMatch(/^\/done\?[A-Za-z0-9_-]{22}$/);
    // The listener would stay up 2 s for the browser's last page: the stop ends that grace, not the sign-in.
    const pressed = Date.now();
    s.press("SIGINT");
    const creds = await waiting;
    expect(Date.now() - pressed).toBeLessThan(1_900);
    expect(s.exits).toEqual([]);
    expect(s.said).toEqual([]);
    expect((await store.read(env))?.refresh_token).toBe(creds.refresh_token);
  });
});

describe("the whole flow, through the binary", () => {
  test("a PAR the server refuses, a throw and a failed bind fall back to the device flow, why fallback", async () => {
    // A 404 from /par: the device flow runs instead, and its record says why.
    api.parAnswer = { status: 404, body: { error: "not_found" } };
    const r404 = await cli({}, join(dir, "config-fb404"), "login", "--json", "--wait", "1");
    api.parAnswer = null;
    expect(r404.doc?.data?.method).toBe("device");
    expect(r404.code).toBe(0);
    expect(r404.doc.data.state).toBe("pending");
    expect(r404.doc.data.method).toBe("device");
    expect(r404.doc.data.why).toBe("fallback");
    // Nobody has seen this code yet, so the call ends with it at once, and the wait that would name it on stderr is the next call's.
    expect(r404.doc.data).toMatchObject({ new_code: true, user_code: "BCDF-GHJK" });
    expect(r404.err).toBe("");
    // A refused push with --request and invalid_scope is a closed order gate, not a fallback: the keeper dies with
    // the refusal, the parent raises it, and the device start that would follow is refused the same way.
    api.refuseRequestPar = true;
    api.refuseRequestScope = true;
    const rc = await cli({ RIGHTNOW_NO_BROWSER: "" }, join(dir, "config-fbrc"), "login", "--request", "--json");
    api.refuseRequestPar = false;
    api.refuseRequestScope = false;
    expect(rc.code).toBe(3);
    expect(rc.doc.error.code).toBe("request_closed");
    store.clearPending({ RIGHTNOW_CONFIG_DIR: join(dir, "config-fb404") });
  }, 30_000);

  test("the verifier never reaches a file, argv or output, and the tokens never reach the output", async () => {
    const config = join(dir, "config-leak");
    const r = await cli({}, config, "login", "--json", "--wait", "0");
    // The keeper runs detached, so the answer comes from the device flow only when the keeper fails; on this machine
    // the keeper starts. Either way: no pkce-shaped string beyond the state of this run is in any output.
    expect(r.out + r.err).not.toMatch(/code_verifier/);
    const pendingFile = join(config, "pending-sign-in.json");
    if (existsSync(pendingFile)) {
      const raw = readFileSync(pendingFile, "utf8").toLowerCase();
      expect(raw).not.toContain("verifier");
      expect(raw).not.toContain("rncli_c_");
    }
    const credFile = join(config, "credentials.json");
    if (existsSync(credFile)) {
      const saved = JSON.parse(readFileSync(credFile, "utf8"));
      expect(r.out).not.toContain(saved.access_token ?? "\u0000none");
      expect(r.out).not.toContain(saved.refresh_token ?? "\u0000none");
    }
  }, 20_000);

  test("--json --wait 0 starts a keeper and answers at once with method browser; a later --wait 90 reads signed_in", async () => {
    const config = join(dir, "config-keeper");
    mkdirSync(config, { recursive: true });
    const r = await cli({}, config, "login", "--json", "--wait", "0");
    expect(r.code).toBe(0);
    expect(r.doc.data.state).toBe("pending");
    expect(r.doc.data.method).toBe("browser");
    expect(r.doc.data.link).toMatch(/^https:\/\/www\.rightnowai\.co\/cli\/authorize#rncli_q_[A-Za-z0-9_-]{43}$/);
    expect(r.doc.data.user_code).toBe(null);
    expect(r.doc.human.action).toBe("approve_terminal");
    expect(r.doc.human.say).toContain("Still waiting. If no page opened");
    expect(personWait(r.doc).arguments.wait).toBe(MCP_CALL_WAIT_S);
    expect(r.ms).toBeLessThan(8_000);
    // The keeper's record stands, with the child's pid (never ours).
    const rec = store.readPending({ RIGHTNOW_CONFIG_DIR: config }) as BrowserPending;
    expect(rec.method).toBe("browser");
    expect(rec.pid).not.toBe(process.pid);
    // A person's login while that page is open, with no wait: the block once on stdout (never the data as JSON), and
    // nothing on stderr.
    const person = await cli({}, config, "login", "--wait", "0");
    expect(person.code).toBe(0);
    expect(person.out.trimEnd().split("\n")).toEqual([
      `${marks().wait} Press Authorize in your browser to sign in this terminal`,
      `  Link    ${rec.link}`,
      "  Where   this computer, in the browser where you use RightNow",
      "  Who     the workspace owner",
      "Then run: rightnow login --wait 90",
    ]);
    expect(person.err.trim()).toBe("");
    // The console approves: the keeper exchanges and saves, and a later call reads signed_in. A real browser follows
    // the console's 302 to the keeper's listener; the test does the same, off the record's port.
    api.authorizeHandle = rec.link.slice(rec.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    expect(page.status).toBe(302);
    const cb = await fetch(page.headers.get("location")!, { redirect: "manual" });
    expect(cb.headers.get("location")).toMatch(/^\/done\?[A-Za-z0-9_-]{22}$/);
    const waitP = Bun.spawn(["bun", MAIN, "login", "--json", "--wait", "90"], { cwd: dir, env: { ...process.env, ...BROWSER_ENV(config) }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const out = await new Response(waitP.stdout).text();
    expect(JSON.parse(out.trim()).data.state).toBe("signed_in");
    expect(store.readPending({ RIGHTNOW_CONFIG_DIR: config })).toBe(null);
  }, 30_000);

  test("the default JSON call flushes the link before the press five seconds later and returns one result", async () => {
    const config = join(dir, "config-onecall");
    mkdirSync(config, { recursive: true });
    const p = Bun.spawn(["bun", MAIN, "login", "--json"], { cwd: dir, env: { ...process.env, ...BROWSER_ENV(config) }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    // The keeper's record stands while the same call waits; the console approves it then.
    let rec: BrowserPending | null = null;
    for (let i = 0; i < 100 && rec === null; i++) {
      const r = store.readPending({ RIGHTNOW_CONFIG_DIR: config });
      if (r !== null && "method" in r && r.pid !== process.pid) rec = r as BrowserPending;
      else await Bun.sleep(100);
    }
    expect(rec).not.toBe(null);
    const reader = p.stderr.getReader();
    let live = "";
    while (!live.includes("\n")) {
      const chunk = await reader.read();
      if (chunk.done) break;
      live += new TextDecoder().decode(chunk.value);
    }
    expect(JSON.parse(live.trim())).toEqual({ event: "sign_in_waits", method: "browser", link: rec!.link });
    expect(p.exitCode).toBeNull();
    await Bun.sleep(5_000);
    api.authorizeHandle = rec!.link.slice(rec!.link.indexOf("#") + 1);
    const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
    api.authorizeHandle = null;
    await fetch(page.headers.get("location")!, { redirect: "manual" });
    const out = await new Response(p.stdout).text();
    expect(await p.exited).toBe(0);
    expect(out.trim().split("\n")).toHaveLength(1);
    const result = JSON.parse(out.trim());
    expect(result.data.state).toBe("signed_in");
    expect(result.next).toBeUndefined();
    expect(out).not.toContain(rec!.link);
  }, 30_000);

  test("a person's login that waits on an open page with no Allow says the Allow is not pressed yet, never a refusal", async () => {
    const config = join(dir, "config-not-pressed");
    mkdirSync(config, { recursive: true });
    // A live keeper's record: its pid is this test's own process, alive for the whole call, and it never answers.
    const link = `${AUTHORIZE_ORIGIN}/cli/authorize#${"d".repeat(43)}`;
    const now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const expires = new Date(Date.now() + 300_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    store.writePending({ method: "browser", api: api.url, scope: "optimizations", link, port: 1, pid: process.pid, started_utc: now, expires_utc: expires }, { RIGHTNOW_CONFIG_DIR: config });
    const r = await cli({}, config, "login", "--wait", "1");
    expect(r.code).toBe(7); // Nobody is signed in, so a script stops here.
    const m = marks();
    expect(r.out.trimEnd().split("\n")).toEqual([`${m.going} Still waiting for Authorize on the same page.`, "Then run: rightnow login --wait 90"]);
    expect(r.out).not.toContain("Not allowed");
    // The page's block went to stderr first, with the wait as its last line.
    expect(r.err.trimEnd().split("\n")).toEqual(browserLines(link, 1));
    // The record stands for the next login: nothing was ended.
    expect((store.readPending({ RIGHTNOW_CONFIG_DIR: config }) as BrowserPending).link).toBe(link);
    store.clearPending({ RIGHTNOW_CONFIG_DIR: config });
  }, 20_000);

  test("a denial and an expiry are read from the record by a later call, and a dead keeper reads server", async () => {
    // A denial the keeper recorded: a later call reads access_denied and clears it.
    const config = join(dir, "config-outcome");
    mkdirSync(config, { recursive: true });
    const expires = new Date(Date.now() + 300_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    store.writePending({ method: "browser", api: api.url, scope: "optimizations", link: `${AUTHORIZE_ORIGIN}/cli/authorize#${"a".repeat(43)}`, port: 1, pid: process.pid + 100_000, started_utc: expires, expires_utc: expires, outcome: "access_denied" }, { RIGHTNOW_CONFIG_DIR: config });
    const denied = await cli({}, config, "login", "--json");
    expect(denied.code).toBe(4);
    expect(denied.doc.error.code).toBe("access_denied");
    // An expired one reads code_expired, to the call that watches it (--wait). A start without --wait begins a new
    // sign-in instead (login-browser-page.test.ts, "an earlier page that ended with nobody watching").
    store.writePending({ method: "browser", api: api.url, scope: "optimizations", link: `${AUTHORIZE_ORIGIN}/cli/authorize#${"b".repeat(43)}`, port: 1, pid: process.pid + 100_000, started_utc: expires, expires_utc: expires, outcome: "expired" }, { RIGHTNOW_CONFIG_DIR: config });
    const expired = await cli({}, config, "login", "--json", "--wait", "2");
    expect(expired.code).toBe(4);
    expect(expired.doc.error.code).toBe("code_expired");
    // A dead keeper with a live record: the watcher says the sign-in failed, and clears the record.
    store.writePending({ method: "browser", api: api.url, scope: "optimizations", link: `${AUTHORIZE_ORIGIN}/cli/authorize#${"c".repeat(43)}`, port: 1, pid: 999_999_999, started_utc: expires, expires_utc: new Date(Date.now() + 600_000).toISOString().replace(/\.\d{3}Z$/, "Z") }, { RIGHTNOW_CONFIG_DIR: config });
    const dead = await cli({}, config, "login", "--json", "--wait", "2");
    expect(dead.code).toBe(7);
    expect(dead.doc.error.code).toBe("server");
    expect(store.readPending({ RIGHTNOW_CONFIG_DIR: config })).toBe(null);
  }, 30_000);

  test("MCP: two rightnow_login calls wait on one page, each capped, and both read the same sign-in", async () => {
    const config = join(dir, "config-mcp");
    mkdirSync(config, { recursive: true });
    // This process is the MCP server here, so its own environment is the browser machine's (CI's marks cleared, a
    // display and an opener on Linux), restored after.
    const set: Record<string, string> = { ...BROWSER_ENV(config), RIGHTNOW_TOKEN: "" };
    const was: Record<string, string | undefined> = Object.fromEntries(Object.keys(set).map((k) => [k, process.env[k]]));
    Object.assign(process.env, set);
    // An in-process call has no CLI entry for the keeper to spawn: name this repo's own entry (a test seam).
    process.env.RIGHTNOW_LOGIN_ENTRY = MAIN;
    const network = spyOn(os, "networkInterfaces").mockImplementation(desktopInterfaces);
    try {
      const started = Date.now();
      const events: unknown[] = [];
      const first = (await callTool(find(["login"])!.cmd, { wait: 1 }, { waitCapS: 50, onEvent: e => events.push(e) })) as any;
      expect(Date.now() - started).toBeLessThan(15_000);
      expect(first.isError).toBe(false);
      expect(first.structuredContent.data.method).toBe("browser");
      expect(first.structuredContent.data.state).toBe("pending");
      expect(personWait(first.structuredContent).arguments.wait).toBe(MCP_CALL_WAIT_S);
      const rec = store.readPending({ RIGHTNOW_CONFIG_DIR: config }) as BrowserPending;
      expect(rec.method).toBe("browser");
      expect(events).toContainEqual({ event: "sign_in_waits", method: "browser", link: rec.link });
      // The page is approved; the second call (the one next named) reads it signed in. The browser follows the
      // console's 302 to the keeper's listener; so does the test, off the record's port.
      api.authorizeHandle = rec.link.slice(rec.link.indexOf("#") + 1);
      const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
      api.authorizeHandle = null;
      await fetch(page.headers.get("location")!, { redirect: "manual" });
      const second = (await callTool(find(["login"])!.cmd, { wait: MCP_CALL_WAIT_S }, {})) as any;
      expect(second.isError).toBe(false);
      expect(second.structuredContent.data.state).toBe("signed_in");
    } finally {
      network.mockRestore();
      delete process.env.RIGHTNOW_LOGIN_ENTRY;
      for (const [k, v] of Object.entries(was)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }, 40_000);

  test("a device record without why never holds back the browser; with no browser here it is picked up as it is", async () => {
    const expires = new Date(Date.now() + 600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    // A 2.2.x record (no why): with a browser here it goes, and the browser flow starts.
    const configA = join(dir, "config-rec-a");
    mkdirSync(configA, { recursive: true });
    store.writePending({ api: api.url, device_code: "dc_old001", user_code: "OLDW-OLDS", verification_uri: `${api.url}/device`, verification_uri_complete: null, interval: 1, expires_utc: expires }, { RIGHTNOW_CONFIG_DIR: configA });
    const a = await cli({}, configA, "login", "--json", "--wait", "0");
    expect(a.doc.data.method).toBe("browser");
    expect(a.doc.data.user_code).toBe(null);
    expect(String(a.out)).not.toContain("OLDW-OLDS");
    // The same record, but no browser can open here: it is picked up as it is.
    const configB = join(dir, "config-rec-b");
    mkdirSync(configB, { recursive: true });
    store.writePending({ api: api.url, device_code: "dc_keep001", user_code: "KEEK-WXYZ", verification_uri: `${api.url}/device`, verification_uri_complete: null, interval: 1, expires_utc: expires }, { RIGHTNOW_CONFIG_DIR: configB });
    const b = await cli({ RIGHTNOW_NO_BROWSER: "1" }, configB, "login", "--wait", "0", "--json");
    expect(b.doc.data.method).toBe("device");
    expect(b.doc.data.new_code).toBe(false);
    expect(b.doc.data.user_code).toBe("KEEK-WXYZ");
    // A record with a why (a fallback among them) holds the browser back no more than one without:
    // tests/login-browser-first.test.ts.
  }, 30_000);

  test("the default wait on a browser page says 90 seconds", () => {
    const link = `${AUTHORIZE_ORIGIN}/cli/authorize#${"a".repeat(43)}`;
    const m = marks();
    expect(browserLines(link, 90)).toEqual([
      `${m.wait} Press Authorize in your browser to sign in this terminal`,
      `  Link    ${link}`,
      "  Where   this computer, in the browser where you use RightNow",
      "  Who     the workspace owner",
      "  Else    Ctrl-C, then rightnow login --device",
      `${m.going} Waiting up to 90 s for the owner to press Authorize...`,
    ]);
    // --no-browser: nothing opened, so the step starts with opening the link.
    expect(browserLines(link, 90, false)[0]).toBe(`${m.wait} Open the link and press Authorize to sign in this terminal`);
    // Nothing waits: no wait line at all.
    expect(browserLines(link, 0).at(-1)).toBe("  Else    Ctrl-C, then rightnow login --device");
  });
});
