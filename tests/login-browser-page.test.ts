import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { desktopOptions } from "./login-desktop.ts";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { AUTHORIZE_ORIGIN } from "../src/auth/browser.ts";
import { store, type BrowserPending, type Credentials } from "../src/auth/store.ts";
import { fakeApi, type Fake } from "./fake-api.ts";
import { personWait } from "./person-wait.ts";

// Whose page a sign-in waits on: the program that goes on is this call's own, a watcher reads only its own page's sign-in, and an
// earlier page that ended with nobody watching. Which page opens first stands in login-browser-first.test.ts.

const MAIN = join(import.meta.dir, "../src/main.ts");
let dir = "";
let api: Fake;
/** Every keeper a test left behind: stopped at the end, so no process outlives the suite. */
const keepers = new Set<number>();

/** A machine where a browser can open: CI's and SSH's marks cleared, and on Linux a display and a stub xdg-open. */
const MACHINE = (config: string): Record<string, string> => ({
  BUN_OPTIONS: desktopOptions,
  RIGHTNOW_API_URL: api.url,
  RIGHTNOW_CONFIG_DIR: config,
  RIGHTNOW_KEYCHAIN: "off",
  RIGHTNOW_TOKEN: "",
  RIGHTNOW_NO_BROWSER: "",
  CI: "",
  GITHUB_ACTIONS: "",
  SSH_CONNECTION: "",
  SSH_CLIENT: "",
  SSH_TTY: "",
  ...(process.platform === "linux" ? { DISPLAY: ":99", PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH ?? ""}` } : {}),
});

/** Claude Code's shell, as a person's `!` line runs there: every command answers as JSON with no --json given. */
const AGENT = { CLAUDECODE: "1" };

const cfgEnv = (config: string) => ({ RIGHTNOW_CONFIG_DIR: config });
const count = (path: string): number => api.seen.filter((s) => s.path === path).length;
const stamp = (ms: number): string => new Date(Date.now() + ms).toISOString().replace(/\.\d{3}Z$/, "Z");

function noteKeeper(config: string): void {
  const r = store.readPending(cfgEnv(config));
  if (r !== null && "method" in r && r.pid !== process.pid) keepers.add(r.pid);
}

function fresh(name: string): string {
  const config = join(dir, name);
  mkdirSync(config, { recursive: true });
  return config;
}

/** One CLI run as the binary runs, its stdout read as the one JSON document it prints. Never longer than 20 s. */
async function cli(extra: Record<string, string>, config: string, ...args: string[]) {
  const started = Date.now();
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...MACHINE(config), ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const kill = setTimeout(() => p.kill(), 20_000);
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  clearTimeout(kill);
  noteKeeper(config);
  let doc: any = null;
  try {
    doc = JSON.parse(out.trim());
  } catch {
    doc = null;
  }
  return { code, out, err, ms: Date.now() - started, doc };
}

/** What a watched page that ended with no sign-in of its own answers: never signed in, and the sign-in to run again. */
function endedWithout(r: Awaited<ReturnType<typeof cli>>): void {
  expect(r.doc.data?.state).toBeUndefined();
  expect(r.code).toBe(7);
  expect(r.doc.error).toMatchObject({ code: "server", message: "The sign-in ended without signing in." });
  expect(r.doc.error.hint).toMatch(/^Run the sign-in again: rightnow login /);
}

/**
 * The console's Allow on the page a keeper's record names, as a browser follows it to the keeper's listener, and the
 * listener's page it lands on (`lands`): /done once the keeper saved its sign-in.
 */
async function allow(rec: BrowserPending, lands = "/done"): Promise<void> {
  api.authorizeHandle = rec.link.slice(rec.link.indexOf("#") + 1);
  const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
  api.authorizeHandle = null;
  expect(page.status).toBe(302);
  const cb = await fetch(page.headers.get("location")!, { redirect: "manual" });
  expect(cb.headers.get("location")?.split("?")[0]).toBe(lands);
}

/** The request id a record's page carries: the handle its sign-in is saved under (its hash, on disk only). */
const idOf = (rec: BrowserPending): string => rec.link.slice(rec.link.indexOf("#") + 1);

/** The browser record in a config folder once one is there (10 s at most), its keeper noted for the end. */
async function browserRecord(config: string): Promise<BrowserPending> {
  for (let i = 0; i < 100; i++) {
    const r = store.readPending(cfgEnv(config));
    if (r !== null && "method" in r) {
      noteKeeper(config);
      return r;
    }
    await Bun.sleep(100);
  }
  throw new Error("no browser record");
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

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
  for (const pid of keepers) {
    try {
      process.kill(pid);
    } catch {
      // already gone
    }
  }
  api.stop();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // A keeper that still holds its record's folder is a Windows lock; the temp dir goes at the next run.
  }
});

describe("the keeper is this call's own", () => {
  test("a timed browser renewal resumes its one pending page without another renewal", async () => {
    const config = fresh("agent-resume-renewal");
    const before = api.pars.length;
    const r = await cli(AGENT, config, "login", "--new", "--no-browser", "--request", "--workspace", "acme", "--wait", "1");
    expect(r.doc.data).toMatchObject({ state: "pending", method: "browser" });
    const step = personWait(r.doc);
    expect(step.arguments).toEqual({ "no-browser": true, wait: 50, request: true, workspace: "acme" });
    expect(step.argv).toEqual(["rightnow", "login", "--no-browser", "--wait", "90", "--request", "--workspace", "acme", "--json"]);
    expect(r.doc.human.after_they_pressed.command).toBe(step.argv.join(" "));
    const same = await cli(AGENT, config, ...step.argv.slice(1).map((word: string) => word === "90" ? "0" : word));
    expect(same.doc.data.link).toBe(r.doc.data.link);
    expect(personWait(same.doc)).toEqual(step);
    expect(same.doc.next).toBeUndefined();
    expect(api.pars.length - before).toBe(1);
  }, 30_000);

  test("`login --new` on a signed-in machine opens a new browser sign-in, not a code", async () => {
    const config = fresh("agent-new");
    const first = await cli(AGENT, config, "login", "--wait", "0", "--json");
    await allow(store.readPending(cfgEnv(config)) as BrowserPending);
    for (let i = 0; i < 50 && !existsSync(join(config, "credentials.json")); i++) await Bun.sleep(100);
    expect(first.doc.data.method).toBe("browser");
    const codes = count("/device/code");
    const pars = api.pars.length;
    const r = await cli(AGENT, config, "login", "--wait", "0", "--new", "--json");
    expect(r.code).toBe(0);
    expect(r.doc.data).toMatchObject({ state: "pending", method: "browser", user_code: null });
    expect(api.pars.length).toBe(pars + 1);
    expect(count("/device/code")).toBe(codes);
  }, 30_000);

  test("`login --new` while a page still waits opens a new page at once, and never watches the old one", async () => {
    const config = fresh("agent-new-open");
    const first = await cli(AGENT, config, "login", "--wait", "0", "--request", "--json");
    expect(first.doc.data).toMatchObject({ state: "pending", method: "browser" });
    const pars = api.pars.length;
    const r = await cli(AGENT, config, "login", "--wait", "0", "--request", "--new", "--json");
    expect(r.code).toBe(0);
    expect(r.ms).toBeLessThan(8_000);
    expect(r.doc.data).toMatchObject({ state: "pending", method: "browser", user_code: null, scope: "optimizations:request" });
    expect(r.doc.data.link).not.toBe(first.doc.data.link);
    expect(api.pars.length).toBe(pars + 1);
    // The record now names the new page, and its Allow signs this machine in.
    const rec = store.readPending(cfgEnv(config)) as BrowserPending;
    expect(rec.link).toBe(r.doc.data.link);
    await allow(rec);
    for (let i = 0; i < 50 && !existsSync(join(config, "credentials.json")); i++) await Bun.sleep(100);
    expect(existsSync(join(config, "credentials.json"))).toBe(true);
    expect(store.readPending(cfgEnv(config))).toBeNull();
  }, 40_000);

  test.skipIf(process.platform === "win32")("Ctrl-C and another login use the same browser approval", async () => {
    const config = fresh("interrupt-browser");
    const before = api.pars.length;
    const child = Bun.spawn(["bun", MAIN, "login", "--human"], {
      cwd: dir, env: { ...process.env, ...MACHINE(config) }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
    });
    const record = await browserRecord(config);
    const reader = child.stderr.getReader();
    let progress = "";
    while (!progress.includes(record.link)) {
      const chunk = await reader.read();
      if (chunk.done) break;
      progress += new TextDecoder().decode(chunk.value);
    }
    expect(progress).toContain(record.link);
    child.kill("SIGINT");
    await child.exited;
    const again = cli(AGENT, config, "login", "--json");
    await Bun.sleep(500);
    expect((await browserRecord(config)).link).toBe(record.link);
    await allow(record);
    expect((await again).doc.data.state).toBe("signed_in");
    expect(api.pars.length - before).toBe(1);
  }, 30_000);

  test("two logins at the same moment on one machine share the browser sign-in: no code, no loop", async () => {
    const config = fresh("agent-twice");
    const codes = count("/device/code");
    const pars = api.pars.length;
    const [a, b] = await Promise.all([cli(AGENT, config, "login", "--json", "--wait", "2"), cli(AGENT, config, "login", "--json", "--wait", "2")]);
    const rec = store.readPending(cfgEnv(config));
    expect(rec !== null && "method" in rec).toBe(true);
    for (const r of [a, b]) {
      expect(r.ms).toBeLessThan(8_000);
      expect(r.code).toBe(0);
      expect(r.doc.data).toMatchObject({ state: "pending", method: "browser", user_code: null, scope: "optimizations", link: (rec as BrowserPending).link });
    }
    expect(api.pars.length).toBe(pars + 1);
    expect(count("/device/code")).toBe(codes);
  }, 30_000);

  test("a plain sign-in's open page is never answered to a call that asks to order", async () => {
    const config = fresh("agent-scope");
    const plain = await cli(AGENT, config, "login", "--wait", "0", "--json");
    expect(plain.doc.data).toMatchObject({ method: "browser", scope: "optimizations" });
    const ordering = await cli(AGENT, config, "login", "--wait", "0", "--request", "--json");
    expect(ordering.doc.data).toMatchObject({ method: "browser", scope: "optimizations:request" });
    expect(ordering.doc.data.link).not.toBe(plain.doc.data.link);
    expect((store.readPending(cfgEnv(config)) as BrowserPending).scope).toBe("optimizations:request");
  }, 30_000);

  test("a watched page that asks to order is never answered signed in by an Allow on the older plain page", async () => {
    const config = fresh("agent-scope-gone");
    await cli(AGENT, config, "login", "--wait", "0", "--json");
    const plainPage = store.readPending(cfgEnv(config)) as BrowserPending;
    const ordering = await cli(AGENT, config, "login", "--wait", "0", "--request", "--json");
    expect(ordering.doc.data).toMatchObject({ method: "browser", scope: "optimizations:request" });
    const orderingPage = store.readPending(cfgEnv(config)) as BrowserPending;
    // The agent waits on the page that may order. The person presses Allow on the plain page still open in a tab: the
    // record names the page that may order now, so the plain page's keeper saves nothing (its pair is revoked), and
    // leaves that record alone.
    const watch = cli(AGENT, config, "login", "--request", "--json", "--wait", "5");
    await Bun.sleep(1_500);
    await allow(plainPage, "/replaced");
    const r = await watch;
    // The wait still waits on its own page, and hands that page on, never signed in.
    expect(r.code).toBe(0);
    expect(r.doc.data).toMatchObject({ state: "pending", method: "browser", scope: "optimizations:request", link: ordering.doc.data.link });
    expect(store.readPending(cfgEnv(config))).toEqual(orderingPage);
    expect(await store.readRedeemed(idOf(plainPage), cfgEnv(config), null)).toBeNull();
    expect(await store.read(cfgEnv(config), null)).toBeNull();
  }, 40_000);

  test("a watched page whose record another window clears answers that it ended, and the sign-in already here stays", async () => {
    const config = fresh("agent-new-gone");
    await cli(AGENT, config, "login", "--wait", "0", "--json");
    await allow(store.readPending(cfgEnv(config)) as BrowserPending);
    for (let i = 0; i < 50 && !existsSync(join(config, "credentials.json")); i++) await Bun.sleep(100);
    const was = (await store.read(cfgEnv(config)))!.refresh_token;
    const renew = await cli(AGENT, config, "login", "--wait", "0", "--new", "--json");
    expect(renew.doc.data).toMatchObject({ state: "pending", method: "browser" });
    const watch = cli(AGENT, config, "login", "--json", "--wait", "10");
    await Bun.sleep(1_500);
    // What another window's `login --new` does first: the new page's record goes, and no Allow came.
    store.clearPending(cfgEnv(config));
    const r = await watch;
    endedWithout(r);
    expect((await store.read(cfgEnv(config)))!.refresh_token).toBe(was);
  }, 40_000);
});

describe("a watcher reads only its own page's sign-in", () => {
  /** A sign-in another terminal's code saved here: the file only (no keychain), with that code's hash beside it. */
  const otherTerminal = async (config: string): Promise<void> => {
    const theirs: Credentials = { api: api.url, access_token: "at_other_terminal", refresh_token: "rt_other_terminal", expires_utc: stamp(3_600_000), workspace: { id: "ws_other01", name: "Other Workspace" } };
    await store.write(theirs, cfgEnv(config), null, "dc_otherterminal01");
  };

  test("a page whose record another terminal's device sign-in clears is answered that it ended, never signed in", async () => {
    const config = fresh("agent-device-gone");
    const first = await cli(AGENT, config, "login", "--wait", "0", "--json");
    expect(first.doc.data).toMatchObject({ state: "pending", method: "browser" });
    const watch = cli(AGENT, config, "login", "--json", "--wait", "10");
    await Bun.sleep(1_500);
    // Another terminal's `login --device`: its code is approved, its sign-in saved here, and the record goes.
    await otherTerminal(config);
    store.clearPending(cfgEnv(config));
    const r = await watch;
    endedWithout(r);
    // That sign-in stays saved as it was: the watcher neither takes it nor clears it.
    expect((await store.read(cfgEnv(config), null))!.refresh_token).toBe("rt_other_terminal");
  }, 40_000);

  test("the page's own Allow still reads signed in to its watcher, over a sign-in another terminal saved before", async () => {
    const config = fresh("agent-own-page");
    await otherTerminal(config);
    const renew = await cli(AGENT, config, "login", "--wait", "0", "--new", "--json");
    expect(renew.doc.data).toMatchObject({ state: "pending", method: "browser" });
    const rec = store.readPending(cfgEnv(config)) as BrowserPending;
    const watch = cli(AGENT, config, "login", "--json", "--wait", "10");
    await Bun.sleep(1_500);
    await allow(rec);
    const r = await watch;
    expect(r.code).toBe(0);
    expect(r.doc.data).toMatchObject({ state: "signed_in", already: false, workspace: { id: "ws_test01" } });
    // The sign-in saved is the one the page's keeper redeemed with its own request id.
    const saved = await store.readRedeemed(rec.link.slice(rec.link.indexOf("#") + 1), cfgEnv(config), null);
    expect(saved?.refresh_token).not.toBe("rt_other_terminal");
    expect(saved?.workspace.id).toBe("ws_test01");
  }, 40_000);

  test("an Allow on an older page saves nothing, and leaves the newer page's record and its keeper alone", async () => {
    const config = fresh("agent-old-allow");
    const a = await cli(AGENT, config, "login", "--wait", "0", "--json");
    expect(a.doc.data).toMatchObject({ state: "pending", method: "browser" });
    const older = store.readPending(cfgEnv(config)) as BrowserPending;
    const b = await cli(AGENT, config, "login", "--wait", "0", "--new", "--json");
    const newer = store.readPending(cfgEnv(config)) as BrowserPending;
    expect(newer.link).toBe(b.doc.data.link);
    expect(newer.link).not.toBe(older.link);
    // The person presses Allow on the older page, still open in a tab: --new replaced it, so its keeper saves nothing,
    // and the pair RightNow issued for it is revoked.
    const revokedBefore = api.revoked.length;
    await allow(older, "/replaced");
    expect(await store.readRedeemed(idOf(older), cfgEnv(config), null)).toBeNull();
    expect(await store.read(cfgEnv(config), null)).toBeNull();
    expect(api.revoked.slice(revokedBefore)).toHaveLength(1);
    expect(store.readPending(cfgEnv(config))).toEqual(newer);
    expect(alive(newer.pid)).toBe(true);
    // The newer page's own wait still waits on it, and its own Allow still signs in with it.
    const wait = await cli(AGENT, config, "login", "--json", "--wait", "1");
    expect(wait.doc.data).toMatchObject({ state: "pending", method: "browser", link: newer.link });
    await allow(newer);
    expect(await store.readRedeemed(idOf(newer), cfgEnv(config), null)).not.toBeNull();
    expect(store.readPending(cfgEnv(config))).toBeNull();
  }, 40_000);

  /**
   * Another page's record laid straight over the one a call watches, as a second keeper writes its own (two starts at
   * one moment, or a `login --new` from another terminal): its keeper a live process here, its page one the call never
   * showed.
   */
  const otherPage = (pid: number, scope: string, outcome?: BrowserPending["outcome"]): BrowserPending => ({
    method: "browser",
    api: api.url,
    scope,
    link: `${AUTHORIZE_ORIGIN}/cli/authorize#rncli_q_${"n".repeat(43)}`,
    port: 1,
    pid,
    started_utc: stamp(0),
    expires_utc: stamp(300_000),
    ...(outcome !== undefined ? { outcome } : {}),
  });
  const sleeper = () => Bun.spawn(["bun", "-e", "setTimeout(() => {}, 30000)"], { stdout: "ignore", stderr: "ignore" });

  test("a plain page's watcher never hands back another page's link or scope", async () => {
    const config = fresh("agent-watch-other-scope");
    const other = sleeper();
    try {
      const watch = cli(AGENT, config, "login", "--json", "--wait", "8");
      const own = await browserRecord(config);
      // The watch has its own page in hand; then another terminal's page that may order holds the record.
      await Bun.sleep(1_000);
      const theirs = otherPage(other.pid, "optimizations:request");
      expect(theirs.link).not.toBe(own.link);
      store.writePending(theirs, cfgEnv(config));
      const r = await watch;
      // Its own page's record is gone and nothing was redeemed with it: that page ended. The other page is no answer.
      endedWithout(r);
      expect(r.doc.error.hint).not.toContain("--request");
      expect(r.out + r.err).not.toContain(idOf(theirs));
      expect(r.out).not.toContain("optimizations:request");
      expect(store.readPending(cfgEnv(config))).toEqual(theirs);
    } finally {
      other.kill();
    }
  }, 40_000);

  test("a watcher never reads or clears another page's turn-down: that page's own wait reads it", async () => {
    const config = fresh("agent-watch-other-denied");
    const other = sleeper();
    try {
      const watch = cli(AGENT, config, "login", "--json", "--wait", "8");
      await browserRecord(config);
      await Bun.sleep(1_000);
      // Another terminal's page holds the record, and the person turned that page down.
      const theirs = otherPage(other.pid, "optimizations", "access_denied");
      store.writePending(theirs, cfgEnv(config));
      const r = await watch;
      endedWithout(r);
      expect(store.readPending(cfgEnv(config))).toEqual(theirs);
      // The wait on that page reads its turn-down, and only then does its record go.
      const wait = await cli(AGENT, config, "login", "--json", "--wait", "5");
      expect(wait.code).toBe(4);
      expect(wait.doc.error.code).toBe("access_denied");
      expect(store.readPending(cfgEnv(config))).toBeNull();
    } finally {
      other.kill();
    }
  }, 40_000);

  test("a page that asks to order is checked on its own sign-in, never on a pair refreshed from it", async () => {
    const config = fresh("agent-request-own-token");
    const first = await cli(AGENT, config, "login", "--wait", "0", "--request", "--json");
    expect(first.doc.data).toMatchObject({ state: "pending", method: "browser", scope: "optimizations:request" });
    const rec = store.readPending(cfgEnv(config)) as BrowserPending;
    const watch = cli(AGENT, config, "login", "--request", "--json", "--wait", "10");
    await Bun.sleep(1_500);
    const was = api.meScope;
    const refreshes = api.refreshes;
    // RightNow no longer takes the access token the page's own sign-in was issued, while a refreshed pair would order.
    api.meScope = "optimizations optimizations:request";
    api.expireMeOnce = true;
    try {
      await allow(rec);
      const r = await watch;
      endedWithout(r);
      expect(r.doc.error.hint).toContain("--request");
      expect(api.refreshes).toBe(refreshes);
      expect(api.expireMeOnce).toBe(false);
    } finally {
      api.meScope = was;
      api.expireMeOnce = false;
    }
  }, 40_000);
});

describe("an earlier page that ended with nobody watching", () => {
  test("a start after the page ran out begins a new sign-in at once, never an expired error", async () => {
    const config = fresh("stale-expired");
    // Long enough that a busy runner still answers the first call before the page runs out (its end is kept to the second).
    api.parAnswer = { status: 201, body: { request_uri: "rncli_q_" + "3".repeat(43), expires_in: 5 } };
    let firstLink = "";
    try {
      const first = await cli(AGENT, config, "login", "--wait", "0", "--json");
      expect(first.doc.data).toMatchObject({ state: "pending", method: "browser" });
      firstLink = first.doc.data.link;
      // The keeper's window runs out and it leaves its end on the record; no call watches it.
      for (let i = 0; i < 200; i++) {
        const r = store.readPending(cfgEnv(config));
        if (r !== null && "method" in r && r.outcome === "expired") break;
        await Bun.sleep(100);
      }
      expect((store.readPending(cfgEnv(config)) as BrowserPending).outcome).toBe("expired");
    } finally {
      api.parAnswer = null;
    }
    const pars = api.pars.length;
    const waiting = cli(AGENT, config, "login", "--json");
    let record = store.readPending(cfgEnv(config)) as BrowserPending | null;
    for (let i = 0; i < 100 && (!record || record.link === firstLink); i++) {
      await Bun.sleep(100);
      record = store.readPending(cfgEnv(config)) as BrowserPending | null;
    }
    expect(record!.link).not.toBe(firstLink);
    await allow(record!);
    const again = await waiting;
    expect(again.code).toBe(0);
    expect(again.doc.data.state).toBe("signed_in");
    expect(api.pars.length).toBe(pars + 1);
  }, 40_000);

  test("a keeper that finds another keeper's end on the record opens its own page instead of answering with that end", async () => {
    // The end of an older page can land on the record a moment after the start that spawned this keeper cleared it.
    const config = fresh("keeper-ended");
    const other = Bun.spawn(["bun", "-e", "setTimeout(() => {}, 20000)"], { stdout: "ignore", stderr: "ignore" });
    try {
      const expires = new Date(Date.now() + 300_000).toISOString().replace(/\.\d{3}Z$/, "Z");
      store.writePending({ method: "browser", api: api.url, scope: "optimizations", link: `${AUTHORIZE_ORIGIN}/cli/authorize#rncli_q_${"e".repeat(43)}`, port: 1, pid: other.pid, started_utc: expires, expires_utc: expires, outcome: "expired" }, cfgEnv(config));
      const pars = api.pars.length;
      const keeper = Bun.spawn(["bun", MAIN, "login", "--json", "--wait", "3"], { cwd: dir, env: { ...process.env, ...MACHINE(config), ...AGENT, RIGHTNOW_LOGIN_KEEPER: "1" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
      let own: BrowserPending | null = null;
      for (let i = 0; i < 80 && own === null; i++) {
        const r = store.readPending(cfgEnv(config));
        if (r !== null && "method" in r && r.pid === keeper.pid && r.outcome === undefined) own = r;
        else await Bun.sleep(100);
      }
      keeper.kill();
      await keeper.exited;
      expect(own).not.toBeNull();
      expect(own?.link).not.toContain("e".repeat(43));
      expect(api.pars.length).toBe(pars + 1);
    } finally {
      other.kill();
    }
  }, 30_000);

  test("logout cancels an open sign-in: its helper ends by itself, no other process is touched, and its page signs nobody in", async () => {
    const config = fresh("logout-ends-keeper");
    await cli(AGENT, config, "login", "--wait", "0", "--json");
    const rec = store.readPending(cfgEnv(config)) as BrowserPending;
    const runs = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    expect(runs(rec.pid)).toBe(true);
    const out = await cli(AGENT, config, "logout", "--json");
    expect(out.doc.data).toMatchObject({ signed_out: true, open_sign_in_cancelled: true });
    for (let i = 0; i < 300 && runs(rec.pid); i++) await Bun.sleep(100);
    expect(runs(rec.pid)).toBe(false);
    // Nothing listens on its page's way back any more, and nothing of it is left here.
    await expect(fetch(`http://127.0.0.1:${rec.port}/callback`)).rejects.toThrow();
    expect(store.readPending(cfgEnv(config))).toBeNull();
    // With none open there is none to cancel. A record that names a stranger's process never ends that process.
    expect((await cli(AGENT, config, "logout", "--json")).doc.data).not.toHaveProperty("open_sign_in_cancelled");
    const stranger = Bun.spawn(["bun", "-e", "setTimeout(() => {}, 20000)"], { stdout: "ignore", stderr: "ignore" });
    try {
      store.writePending({ ...rec, pid: stranger.pid, expires_utc: new Date(Date.now() + 300_000).toISOString().replace(/\.\d{3}Z$/, "Z") }, cfgEnv(config));
      await cli(AGENT, config, "logout", "--json");
      await Bun.sleep(500);
      expect(stranger.exitCode).toBeNull();
    } finally {
      stranger.kill();
    }
  }, 60_000);

  test("a page the person turned down stays the answer: the next start says so, and starts nothing", async () => {
    const config = fresh("stale-denied");
    const first = await cli(AGENT, config, "login", "--wait", "0", "--json");
    const rec = store.readPending(cfgEnv(config)) as BrowserPending;
    api.authorizeError = "access_denied";
    try {
      api.authorizeHandle = rec.link.slice(rec.link.indexOf("#") + 1);
      const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
      api.authorizeHandle = null;
      // The keeper ends at once on a turn-down, so its answer to the browser may be cut short.
      await fetch(page.headers.get("location")!, { redirect: "manual" }).catch(() => null);
    } finally {
      api.authorizeError = null;
    }
    for (let i = 0; i < 50; i++) {
      const r = store.readPending(cfgEnv(config));
      if (r !== null && "method" in r && r.outcome === "access_denied") break;
      await Bun.sleep(100);
    }
    expect(first.doc.data.method).toBe("browser");
    const pars = api.pars.length;
    const again = await cli(AGENT, config, "login", "--json");
    expect(again.doc.error.code).toBe("access_denied");
    expect(api.pars.length).toBe(pars);
  }, 40_000);
});
