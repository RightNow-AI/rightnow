import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import * as os from "node:os";
import { desktopInterfaces, desktopOptions } from "./login-desktop.ts";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { AUTHORIZE_ORIGIN } from "../src/auth/browser.ts";
import { agentLabel } from "../src/auth/login.ts";
import { find } from "../src/commands.ts";
import { BROWSER_SAY } from "../src/core/human.ts";
import { callTool } from "../src/mcp.ts";
import { store, type BrowserPending, type Credentials, type DevicePending, type Pending } from "../src/auth/store.ts";
import { fakeApi, type Fake } from "./fake-api.ts";
import { personWait } from "./person-wait.ts";

/**
 * The browser goes first wherever a browser can open, and the code is a stated fallback only: a person's
 * `rightnow login --request` from Claude Code's shell (CLAUDECODE=1, stdin not a terminal, stdout a pipe)
 * replayed against the fake API on this machine. Against a loopback API the CLI opens no browser on any platform
 * (auth/browser.ts openerAllowed): the test plays the browser through the fake, and counts the pushed requests, each of
 * which is one page a real machine would open.
 */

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

/** The next step a result handed on, run as it is (its argv, with this repo's entry for the binary). */
const runNext = (extra: Record<string, string>, config: string, doc: any) => cli(extra, config, ...(doc.next?.[0] ?? doc.data.resume).argv.slice(1));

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

const device = (config: string): DevicePending | null => {
  const r = store.readPending(cfgEnv(config));
  return r !== null && !("method" in r) ? r : null;
};

const PAR_DOWN = { status: 500, body: { error: "server_error" } };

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

describe("an agent shell's login: the browser first, the page at once", () => {
  for (const agent of [false, true]) test(`bare login waits and signs in once in ${agent ? "an agent shell" : "a terminal"}`, async () => {
    const config = fresh(agent ? "bare-agent" : "bare-person");
    const env: Record<string, string> = agent ? AGENT : { CLAUDECODE: "", AI_AGENT: "" };
    const pars = api.pars.length;
    const waiting = cli(env, config, "login");
    const page = await browserRecord(config);
    await Bun.sleep(500);
    await allow(page);
    const result = await waiting;
    expect(result.code).toBe(0);
    expect(result.err).toContain(page.link);
    if (agent) {
      expect(result.doc.data).toMatchObject({ state: "signed_in", already: false, workspace: { id: "ws_test01" } });
      // The answer names the workspace itself, so no other line has to be run for it.
      expect(result.doc.data.workspace.name).toBeString();
      expect(result.doc.next).toBeUndefined();
    } else {
      expect(result.err).toContain("Waiting up to 90 s");
      expect(result.out).toMatch(/^Signed in to [^\n]+\n$/);
    }
    const again = await cli(env, config, "login");
    expect(again.code).toBe(0);
    expect(again.err).toBe("");
    if (agent) expect(again.doc.data).toMatchObject({ state: "signed_in", already: true });
    else expect(again.out).toBe("Signed in to Test Workspace\n");
    expect(api.pars.length - pars).toBe(1);
  }, 30_000);

  test("`login --request` from Claude Code's shell answers within seconds with the browser block, and the Allow signs it in with no code", async () => {
    const config = fresh("agent-allow");
    const codes = count("/device/code");
    const r = await cli(AGENT, config, "login", "--wait", "0", "--request");
    expect(r.code).toBe(0);
    expect(r.ms).toBeLessThan(5_000);
    expect(r.doc.data).toMatchObject({ state: "pending", method: "browser", user_code: null, approve_by: "workspace_owner", scope: "optimizations:request", new_code: true });
    expect(r.doc.data.link).toMatch(/^https:\/\/www\.rightnowai\.co\/cli\/authorize#rncli_q_[A-Za-z0-9_-]{43}$/);
    // The block a person reads: the page, who presses Allow, and the one command that waits for it.
    expect(r.doc.human).toMatchObject({ action: "approve_terminal", link: r.doc.data.link, say: expect.stringMatching(new RegExp(`^${RegExp.escape(BROWSER_SAY)} The link works for (?:less than a minute|about \\d+ more minutes?)\\. After that, ask your agent for a new one\\.$`)), wait_command: "rightnow login --wait 90 --request --json", then: { tool: "rightnow_login", arguments: { wait: 50, request: true } } });
    expect(count("/device/code")).toBe(codes);
    // The push carried the order scope and the agent's label.
    expect(api.pars.at(-1)).toMatchObject({ scope: "optimizations:request", device_label: agentLabel("Claude Code", process.platform, {}) });
    // The keeper holds the page; the console's Allow signs this machine in with nothing typed.
    const rec = store.readPending(cfgEnv(config)) as BrowserPending;
    expect(rec.method).toBe("browser");
    expect(rec.pid).not.toBe(process.pid);
    await allow(rec);
    for (let i = 0; i < 50 && !existsSync(join(config, "credentials.json")); i++) await Bun.sleep(100);
    expect(existsSync(join(config, "credentials.json"))).toBe(true);
    expect(store.readPending(cfgEnv(config))).toBe(null);
    // His next login reads signed in, and starts nothing.
    const was = api.meScope;
    api.meScope = "optimizations optimizations:request";
    try {
      const again = await cli(AGENT, config, "login", "--request");
      expect(again.doc.data).toMatchObject({ state: "signed_in", already: true });
    } finally {
      api.meScope = was;
    }
    expect(count("/device/code")).toBe(codes);
  }, 30_000);

  test("an agent's `login --json` answers within seconds with the browser block; a later call on the open page waits for the Allow", async () => {
    const config = fresh("agent-json");
    const r = await cli(AGENT, config, "login", "--wait", "0", "--json");
    expect(r.code).toBe(0);
    expect(r.ms).toBeLessThan(5_000);
    expect(r.doc.data).toMatchObject({ state: "pending", method: "browser", user_code: null, scope: "optimizations" });
    expect(r.doc.human).toMatchObject({ action: "approve_terminal", link: r.doc.data.link, say: expect.stringMatching(new RegExp(`^${RegExp.escape(BROWSER_SAY)} The link works for (?:less than a minute|about \\d+ more minutes?)\\. After that, ask your agent for a new one\\.$`)), wait_command: "rightnow login --wait 90 --json", then: { tool: "rightnow_login", arguments: { wait: 50 } } });
    // The same line again, as the guide names it, waits on the page: here the Allow comes 1.5 s in.
    const rec = store.readPending(cfgEnv(config)) as BrowserPending;
    const again = cli(AGENT, config, "login", "--json");
    await Bun.sleep(1_500);
    await allow(rec);
    const done = await again;
    expect(done.doc.data.state).toBe("signed_in");
    expect(done.ms).toBeGreaterThanOrEqual(1_000);
  }, 30_000);

  test("a manual browser link stays manual on the wait and keeps the same page", async () => {
    const config = fresh("agent-manual");
    const first = await cli(AGENT, config, "login", "--wait", "0", "--no-browser", "--request");
    expect(first.doc.data).toMatchObject({ state: "pending", method: "browser" });
    const page = store.readPending(cfgEnv(config)) as BrowserPending;
    const polls = api.pars.length;
    const wait = personWait(first.doc);
    expect(wait.arguments).toEqual({ "no-browser": true, wait: 50, request: true });
    expect(wait.argv).toEqual(["rightnow", "login", "--no-browser", "--wait", "90", "--request", "--json"]);
    expect(first.doc.human.after_they_pressed.command).toBe(wait.argv.join(" "));
    expect(first.doc.human.say).toContain("Open the link on this computer");
    expect(first.doc.human.say).not.toContain("page opened");
    const again = await cli(AGENT, config, "login", "--no-browser", "--request", "--wait", "0");
    expect(again.doc.data.link).toBe(first.doc.data.link);
    expect(personWait(again.doc)).toEqual(wait);
    for (const seconds of ["0", "1"]) {
      const human = await cli(AGENT, config, "login", "--no-browser", "--request", "--wait", seconds, "--human");
      expect(human.code).toBe(0);
      expect(human.out.trimEnd()).toEndWith("Then run: rightnow login --no-browser --wait 90 --request --human");
      expect(human.out + human.err).toContain(page.link);
    }
    expect(api.pars).toHaveLength(polls);
    await allow(page);
  }, 30_000);

  test("twenty looped calls start one keeper and push once: one page, never one per call", async () => {
    const config = fresh("agent-loop");
    const pars = api.pars.length;
    const codes = count("/device/code");
    const links = new Set<string>();
    const pids = new Set<number>();
    for (let i = 0; i < 20; i++) {
      // The person's line first, then the waits an agent runs on (shortened here, so the loop takes seconds).
      const r = await cli(AGENT, config, ...(i === 0 ? ["login", "--request", "--wait", "0"] : ["login", "--wait", String(i % 2), "--request"]));
      expect(r.code).toBe(0);
      expect(r.doc.data.method).toBe("browser");
      links.add(r.doc.data.link);
      pids.add((store.readPending(cfgEnv(config)) as BrowserPending).pid);
    }
    expect(links.size).toBe(1);
    expect(pids.size).toBe(1);
    expect(api.pars.length - pars).toBe(1);
    expect(count("/device/code")).toBe(codes);
  }, 60_000);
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

describe("a browser that cannot start: one code, stated, kept", () => {
  test("a refused push in an agent shell: a stated fallback with a new code at once, and the keeper makes no code of its own", async () => {
    const config = fresh("agent-par-down");
    const codes = count("/device/code");
    const polls = count("/device/token");
    api.parAnswer = PAR_DOWN;
    try {
      const r = await cli(AGENT, config, "login", "--wait", "0", "--request");
      expect(r.code).toBe(0);
      expect(r.ms).toBeLessThan(4_500);
      expect(r.doc.data).toMatchObject({ state: "pending", method: "device", why: "fallback", new_code: true, scope: "optimizations:request", user_code: "BCDF-GHJK" });
      // Said as a browser problem, with the line that tries the browser again, and the code as the way on.
      expect(r.doc.human.action).toBe("approve_terminal");
      expect(r.doc.human.code).toBe("BCDF-GHJK");
      expect(r.doc.human.say).toContain("The browser sign-in could not start");
      expect(r.doc.human.say).toContain("rightnow login --request");
      // The wait it hands on is for this code: --device, so a browser that starts working later never replaces it.
      expect(personWait(r.doc).argv).toEqual(["rightnow", "login", "--device", "--wait", "90", "--request", "--json"]);
      expect(r.doc.human.after_they_pressed.command).toBe("rightnow login --device --wait 90 --request --json");
      expect(count("/device/code") - codes).toBe(1);
      expect(device(config)?.why).toBe("fallback");
      // Nothing polls a code nobody was shown: no keeper left waiting on its own code.
      await Bun.sleep(2_500);
      expect(count("/device/token") - polls).toBe(0);
    } finally {
      api.parAnswer = null;
    }
  }, 30_000);

  test("a keeper that cannot start is said as a browser problem, and the code is its stated fallback", async () => {
    const config = fresh("agent-no-keeper");
    const pars = api.pars.length;
    // The keeper's entry is a file that is not there: the copy of the CLI that would hold the page ends at once.
    const r = await cli({ ...AGENT, RIGHTNOW_LOGIN_ENTRY: join(dir, "no-such-entry.ts") }, config, "login", "--wait", "0", "--request");
    expect(r.code).toBe(0);
    expect(r.ms).toBeLessThan(4_500);
    expect(r.doc.data).toMatchObject({ state: "pending", method: "device", why: "fallback", new_code: true });
    expect(r.doc.human.say).toContain("The browser sign-in could not start");
    expect(r.doc.human.after_they_pressed.command).toBe("rightnow login --device --wait 90 --request --json");
    expect(api.pars.length).toBe(pars);
  }, 20_000);

  test("in a person's terminal the code says the browser could not start, with the line that tries it again", async () => {
    const config = fresh("person-par-down");
    api.parAnswer = PAR_DOWN;
    try {
      const r = await cli({}, config, "login", "--wait", "0", "--request");
      expect(r.code).toBe(0);
      const lines = r.out.trimEnd().split("\n");
      expect(lines[0]).toContain("Authorize this terminal");
      expect(lines).toContain("  Browser   could not start. Try it later: rightnow login --request");
      expect(lines.at(-1)).toBe("Then run: rightnow login --device --wait 90 --request");
      for (const line of lines) if (!line.includes("://")) expect(line.length).toBeLessThanOrEqual(80);
    } finally {
      api.parAnswer = null;
    }
  }, 20_000);

  test("a code an older CLI left (why no_browser, as 2.6.x left one) is the one shown when the browser cannot start", async () => {
    const config = fresh("agent-old-code");
    store.writePending({ api: api.url, device_code: "dc_disk0001", user_code: "DISK-WXYZ", verification_uri: `${api.url}/device`, verification_uri_complete: null, interval: 1, expires_utc: stamp(600_000), scope: "optimizations:request", why: "no_browser" }, cfgEnv(config));
    const codes = count("/device/code");
    api.parAnswer = PAR_DOWN;
    try {
      const r = await cli(AGENT, config, "login", "--wait", "0", "--request");
      expect(r.doc.data).toMatchObject({ method: "device", why: "fallback", new_code: false, user_code: "DISK-WXYZ" });
      expect(count("/device/code")).toBe(codes);
      expect(device(config)).toMatchObject({ device_code: "dc_disk0001", why: "fallback" });
      // The wait it handed on reads the same answer: the same code, still a stated fallback.
      const again = await runNext(AGENT, config, { next: [{ argv: [...personWait(r.doc).argv.slice(0, -1).map((w: string) => (w === "90" ? "1" : w)), "--json"] }] });
      expect(again.doc.data).toMatchObject({ method: "device", why: "fallback", new_code: false, user_code: "DISK-WXYZ" });
      expect(again.doc.human.say).toContain("The browser sign-in could not start");
    } finally {
      api.parAnswer = null;
    }
  }, 20_000);

  // The fake's approval stays on until its next new code: this test approves, so the ones before it see none.
  test("the wait command handed for the code collects that code: the same code, the asked wait held, no second code", async () => {
    const config = fresh("agent-par-down-wait");
    api.parAnswer = PAR_DOWN;
    try {
      const first = await cli(AGENT, config, "login", "--wait", "0", "--request");
      expect(first.doc.data.method).toBe("device");
      const code = device(config)!.device_code;
      const codes = count("/device/code");
      // The general wait line every guide names (no --device): the browser is tried again, cannot start, and the call
      // waits on the same code for the seconds it asked.
      const polls = count("/device/token");
      const general = await cli(AGENT, config, "login", "--wait", "3", "--request");
      expect(general.code).toBe(0);
      // Held: polled once a second (the fake's interval) until the next poll would pass the 3 s, never the 0 s of 2.6.x.
      // The wait counts from the command's start, so a slow start on a busy runner leaves room for two polls, not three
      // (CI 12-16, run 49727493101): more than one poll and the time held are what prove the wait was kept.
      expect(general.ms).toBeGreaterThanOrEqual(1_800);
      expect(count("/device/token") - polls).toBeGreaterThanOrEqual(2);
      expect(general.doc.data).toMatchObject({ state: "pending", method: "device", why: "fallback", new_code: false });
      expect(device(config)!.device_code).toBe(code);
      // The person approves; the command the first answer handed on collects it, with no browser and no new code.
      api.approve();
      const pars = api.pars.length;
      const done = await runNext(AGENT, config, first.doc);
      expect(done.code).toBe(0);
      expect(done.doc.data.state).toBe("signed_in");
      expect(api.pars.length).toBe(pars);
      expect(count("/device/code")).toBe(codes);
    } finally {
      api.parAnswer = null;
    }
  }, 40_000);

  test("ten looped calls while the push is refused show one code, every time the same", async () => {
    const config = fresh("agent-par-down-loop");
    const codes = count("/device/code");
    api.parAnswer = PAR_DOWN;
    try {
      const seen = new Set<string>();
      for (let i = 0; i < 10; i++) {
        const r = await cli(AGENT, config, "login", "--wait", "0", "--request");
        expect(r.doc.data).toMatchObject({ method: "device", why: "fallback", new_code: i === 0 });
        seen.add(device(config)!.device_code);
      }
      expect(seen.size).toBe(1);
      expect(count("/device/code") - codes).toBe(1);
    } finally {
      api.parAnswer = null;
    }
  }, 60_000);
});

describe("a pending code never holds back the browser", () => {
  test("an explicit device wait from SSH finishes on the same machine after the browser becomes available", async () => {
    const config = fresh("agent-device-ssh");
    // Approval belongs to this device flow only. The next test resumes a
    // pre-existing code without asking for a new one to reset the fake.
    const deviceApi = fakeApi();
    deviceApi.meSlug = "sample";
    const env = { RIGHTNOW_API_URL: deviceApi.url };
    try {
      const first = await cli({ ...AGENT, ...env, SSH_TTY: "fixture" }, config, "login", "--wait", "0", "--device", "--workspace", "sample");
      expect(first.code).toBe(0);
      expect(first.doc.data).toMatchObject({ method: "device", why: "device_flag", new_code: true });
      expect(personWait(first.doc).argv).toEqual(["rightnow", "login", "--device", "--wait", "90", "--workspace", "sample", "--json"]);
      expect(first.doc.next).toBeUndefined();
      deviceApi.approve();
      const done = await runNext(env, config, first.doc);
      expect(done.code).toBe(0);
      expect(done.doc.data).toMatchObject({ state: "signed_in", already: false });
      expect(deviceApi.pars).toHaveLength(0);
      expect(deviceApi.seen.filter(s => s.path === "/device/code")).toHaveLength(1);
    } finally {
      deviceApi.stop();
    }
  }, 30_000);

  test("a fallback code does not block the browser once it can start; --device picks the same code up, its why kept", async () => {
    const rec: Pending = { api: api.url, device_code: "dc_fb0002", user_code: "FALL-WXYZ", verification_uri: `${api.url}/device`, verification_uri_complete: null, interval: 1, expires_utc: stamp(600_000), why: "fallback" };
    const a = fresh("stale-fallback");
    store.writePending(rec, cfgEnv(a));
    const r = await cli({}, a, "login", "--json", "--wait", "0");
    expect(r.doc.data.method).toBe("browser");
    expect(r.out).not.toContain("FALL-WXYZ");
    const b = fresh("stale-fallback-device");
    store.writePending(rec, cfgEnv(b));
    const d = await cli({}, b, "login", "--wait", "0", "--device", "--json");
    expect(d.doc.data).toMatchObject({ method: "device", why: "fallback", new_code: false, user_code: "FALL-WXYZ" });
    expect(personWait(d.doc).argv).toContain("--device");
  }, 30_000);
});

describe("only a browser that could not start falls back", () => {
  test("a browser sign-in that expired is code_expired, in a terminal and through the keeper, and makes no code", async () => {
    const codes = count("/device/code");
    api.parAnswer = { status: 201, body: { request_uri: "rncli_q_" + "1".repeat(43), expires_in: 1 } };
    try {
      // A person's terminal: the browser flow in this process.
      const person = await cli({}, fresh("expired-person"), "login", "--wait", "2");
      expect(person.code).toBe(4);
      expect(person.err + person.out).toContain("expired");
      // An agent's shell: the keeper's wait ends, and the call that watches it reads the expiry.
      // Long enough that a busy runner's call starts to watch before the page runs out: one that comes later begins a new
      // sign-in at once (below), which is right and is not this case.
      api.parAnswer = { status: 201, body: { request_uri: "rncli_q_" + "2".repeat(43), expires_in: 6 } };
      const agent = await cli(AGENT, fresh("expired-agent"), "login", "--wait", "15");
      expect(agent.code).toBe(4);
      expect(agent.doc.error.code).toBe("code_expired");
      await Bun.sleep(1_000);
      expect(count("/device/code")).toBe(codes);
    } finally {
      api.parAnswer = null;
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

describe("over MCP", () => {
  test("rightnow_login: the page at once with a wait that keeps request; a refused push gives the stated code and a wait on it", async () => {
    // This process is the MCP server here, so its own environment is the browser machine's, restored after.
    const keys = ["BUN_OPTIONS", "RIGHTNOW_API_URL", "RIGHTNOW_CONFIG_DIR", "RIGHTNOW_KEYCHAIN", "RIGHTNOW_TOKEN", "RIGHTNOW_NO_BROWSER", "CI", "GITHUB_ACTIONS", "SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY", "DISPLAY", "PATH", "RIGHTNOW_LOGIN_ENTRY"];
    const was: Record<string, string | undefined> = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    const page = fresh("mcp-page");
    Object.assign(process.env, MACHINE(page));
    // An in-process call has no CLI entry for the keeper to spawn: name this repo's own entry (a test seam).
    process.env.RIGHTNOW_LOGIN_ENTRY = MAIN;
    const network = spyOn(os, "networkInterfaces").mockImplementation(desktopInterfaces);
    try {
      const login = find(["login"])!.cmd;
      const first = (await callTool(login, { request: true, wait: 0 }, { waitCapS: 50 })) as any;
      expect(first.isError).toBe(false);
      expect(first.structuredContent.data).toMatchObject({ state: "pending", method: "browser", scope: "optimizations:request" });
      expect(personWait(first.structuredContent).arguments).toEqual({ wait: 50, request: true });
      noteKeeper(page);
      const down = fresh("mcp-down");
      process.env.RIGHTNOW_CONFIG_DIR = down;
      api.parAnswer = PAR_DOWN;
      const started = Date.now();
      const fb = (await callTool(login, { request: true, wait: 0 }, { waitCapS: 50 })) as any;
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(fb.isError).toBe(false);
      expect(fb.structuredContent.data).toMatchObject({ state: "pending", method: "device", why: "fallback", new_code: true });
      expect(fb.structuredContent.human.say).toContain("The browser sign-in could not start");
      expect(personWait(fb.structuredContent).arguments).toEqual({ device: true, wait: 50, request: true });
    } finally {
      network.mockRestore();
      api.parAnswer = null;
      for (const [k, v] of Object.entries(was)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }, 40_000);
});

describe("login --workspace and --request ride every step of the sign-in (S1, rules 5 and 6; S10)", () => {
  /** A sign-in saved here before: live on the fake, its file only. */
  const savedHere = async (config: string): Promise<Credentials> => {
    const mine: Credentials = { api: api.url, access_token: "at_pinned_here_0001", refresh_token: "rt_pinned_here_0001", expires_utc: stamp(3_600_000), workspace: { id: "ws_test01", name: "Acme" } };
    api.tokens.add(mine.access_token);
    await store.write(mine, cfgEnv(config), null);
    return mine;
  };

  for (const method of ["device", "no-browser"] as const) {
    for (const request of [true, false]) {
      test(`a saved sign-in in another workspace stays put with --${method} and request ${request}`, async () => {
        const config = fresh("existing-" + method + "-" + request);
        const mine = await savedHere(config);
        const { meScope, meSlug } = api;
        const seen = api.seen.length;
        api.meScope = "optimizations optimizations:request";
        api.meSlug = "another";
        try {
          const r = await cli(AGENT, config, "login", "--" + method, ...(request ? ["--request"] : []), "--workspace", "sample-ws");
          expect(r.code).toBe(4);
          expect(r.doc.error).toMatchObject({ code: "other_workspace", retry_safe: false });
          expect(r.doc.human).toBeUndefined();
          expect(r.doc.next).toBeUndefined();
          expect(r.doc.error.hint).toContain("Leave the current sign-in unchanged");
          expect(r.out).not.toContain("rightnow login");
          expect(api.seen.length).toBeGreaterThan(seen);
          expect(api.seen.slice(seen).every(row => row.method === "GET" && row.path === "/me")).toBeTrue();
          expect((await store.read(cfgEnv(config), null))?.refresh_token === mine.refresh_token).toBeTrue();
          expect(store.readPending(cfgEnv(config))).toBeNull();
        } finally {
          api.meSlug = meSlug;
          api.meScope = meScope;
        }
      });
    }
  }

  for (const method of ["device", "no-browser"] as const) {
    for (const request of [true, false]) {
      test(`the optional human login keeps --${method}, the workspace and request ${request}`, async () => {
        const config = fresh("reused-" + method + "-" + request);
        const mine = await savedHere(config);
        const { meScope, meSlug } = api;
        const seen = api.seen.length;
        api.meScope = "optimizations optimizations:request";
        api.meSlug = "sample-ws";
        try {
          const args = ["login", "--" + method, ...(request ? ["--request"] : []), "--workspace", "sample-ws",
            "--wait", "0", "--label", "test-label"];
          const person = await cli(AGENT, config, ...args, "--human");
          expect(person.code).toBe(0);
          expect(person.out.trim()).toBe("Signed in to Test Workspace");
          expect(person.out).not.toMatch(/--label|--wait|test-label/);
          const agent = await cli(AGENT, config, ...args);
          expect(agent.doc.data).toMatchObject({ state: "signed_in", already: true });
          expect(agent.doc.next).toBeUndefined();
          expect(api.seen.slice(seen).every(row => row.method === "GET" && row.path === "/me")).toBeTrue();
          expect((await store.read(cfgEnv(config), null))?.refresh_token === mine.refresh_token).toBeTrue();
        } finally {
          api.meSlug = meSlug;
          api.meScope = meScope;
        }
      });
    }
  }

  test("through the keeper, an Allow in another workspace ends unsaved without replacing the current sign-in or offering a retry", async () => {
    const config = fresh("pin-keeper");
    const mine = await savedHere(config);
    // Every sign-in the fake names is in globex: the owner allows the page while signed in to the wrong workspace.
    api.meSlug = "globex";
    try {
      const first = await cli(AGENT, config, "login", "--wait", "0", "--new", "--request", "--workspace", "acme");
      expect(first.doc.data).toMatchObject({ state: "pending", method: "browser", scope: "optimizations:request" });
      // The wait it hands on keeps the pin and the scope.
      expect(personWait(first.doc).argv.join(" ")).toContain("--request --workspace acme");
      const rec = await browserRecord(config);
      const revoked = api.revoked.length;
      api.authorizeHandle = idOf(rec);
      const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
      api.authorizeHandle = null;
      const cb = await fetch(page.headers.get("location")!, { redirect: "manual" });
      expect(cb.headers.get("location")).toStartWith("/other?");
      const r = await runNext(AGENT, config, first.doc);
      expect(r.code).toBe(4);
      expect(r.doc.error).toMatchObject({ code: "other_workspace", retry_safe: false });
      expect(r.doc.error.hint).toContain("Leave the current sign-in unchanged");
      expect(r.doc.human).toBeUndefined();
      expect(r.doc.next).toBeUndefined();
      // The sign-in here was neither replaced nor ended: only the pair from the other workspace was revoked.
      expect((await store.read(cfgEnv(config), null))?.refresh_token).toBe(mine.refresh_token);
      expect(api.revoked.slice(revoked)).toHaveLength(1);
      expect(api.revoked).not.toContain(mine.refresh_token);
    } finally {
      api.meSlug = undefined;
    }
  }, 40_000);

  for (const agent of [false, true]) test("a denied sign-in preserves the terminal, scope and workspace" + (agent ? " with --human" : ""), async () => {
    const config = fresh(agent ? "pin-agent-human" : "pin-terminal");
    const run = cli(agent ? AGENT : {}, config, "login", "--request", "--workspace", "acme", "--wait", "60", ...(agent ? ["--human"] : []));
    const rec = await browserRecord(config);
    // The console's page ends with this terminal's own wait, not ten minutes later.
    expect(api.pars.at(-1)).toMatchObject({ scope: "optimizations:request", expires_in: 60 });
    api.authorizeError = "access_denied";
    try {
      api.authorizeHandle = idOf(rec);
      const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
      api.authorizeHandle = null;
      await fetch(page.headers.get("location")!, { redirect: "manual" }).catch(() => null);
    } finally {
      api.authorizeError = null;
    }
    const r = await run;
    expect(r.code).toBe(4);
    // The way out to a code keeps the scope and the workspace, and so does the line to start again.
    const mode = agent ? " --human" : "";
    expect(r.err).toContain("Ctrl-C, then rightnow login --device --request --workspace acme" + mode);
    expect(r.err.trimEnd().split("\n").at(-1)?.trim()).toBe("rightnow login --request --workspace acme" + mode);
    expect(r.err.match(/turned down/g)).toHaveLength(1);
    expect(r.out).toBe("");
  }, 40_000);

  test("a page started for one --workspace is never watched by a login that names another, or none: that login starts its own keeper", async () => {
    const config = fresh("pin-other-page");
    const acme = await cli(AGENT, config, "login", "--wait", "0", "--workspace", "acme");
    expect(acme.doc.data).toMatchObject({ state: "pending", method: "browser" });
    expect((await browserRecord(config)).workspace).toBe("acme");
    const pars = api.pars.length;
    // Each later call waits a second at most on the page it answers with.
    const globex = await cli(AGENT, config, "login", "--workspace", "globex", "--wait", "1");
    expect(globex.doc.data).toMatchObject({ state: "pending", method: "browser" });
    expect(globex.doc.data.link).not.toBe(acme.doc.data.link);
    expect(api.pars.length).toBe(pars + 1);
    expect(store.readPending(cfgEnv(config))).toMatchObject({ link: globex.doc.data.link, workspace: "globex" });
    // The same pin again watches that same page: no second push.
    const again = await cli(AGENT, config, "login", "--workspace", "globex", "--wait", "1");
    expect(again.doc.data.link).toBe(globex.doc.data.link);
    expect(api.pars.length).toBe(pars + 1);
    // No pin: a page of its own too, whose record names none.
    const plain = await cli(AGENT, config, "login", "--wait", "1");
    expect(plain.doc.data.link).not.toBe(globex.doc.data.link);
    expect(api.pars.length).toBe(pars + 2);
    expect(store.readPending(cfgEnv(config))).not.toHaveProperty("workspace");
  }, 60_000);

  test("a turn-down through the keeper keeps --request and --workspace in the hint and next", async () => {
    const config = fresh("pin-keeper-denied");
    const first = await cli(AGENT, config, "login", "--wait", "0", "--request", "--workspace", "acme");
    const rec = await browserRecord(config);
    api.authorizeError = "access_denied";
    try {
      api.authorizeHandle = idOf(rec);
      const page = await fetch(`${api.url}/cli/authorize`, { redirect: "manual" });
      api.authorizeHandle = null;
      await fetch(page.headers.get("location")!, { redirect: "manual" }).catch(() => null);
    } finally {
      api.authorizeError = null;
    }
    const r = await runNext(AGENT, config, first.doc);
    expect(r.doc.error.code).toBe("access_denied");
    expect(r.doc.error.hint).toContain("rightnow login --request --workspace acme --json");
    expect(r.doc.next[0].argv.join(" ")).toContain("login --request --workspace acme");
  }, 40_000);
});
