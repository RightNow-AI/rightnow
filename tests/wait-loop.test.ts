import { withPollClock } from "./poll-clock.ts";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "../src/auth/session.ts";
import * as auth from "../src/auth/session.ts";
import { find } from "../src/commands.ts";
import { parse } from "../src/core/args.ts";
import { CliError, EXIT } from "../src/core/errors.ts";
import { BEFORE_START, nextStep, type Io, type Next, type Result } from "../src/core/output.ts";
import { callTool } from "../src/mcp.ts";
import { answered } from "./over-mcp.ts";
import { firstRead, OUTCOME_EXIT, outcomeOf, readRun, RUN_POLL_MS, waitForRun, watchRun, type WaitClock, type Waited } from "../src/remote.ts";
import { fakeApi, type Fake } from "./fake-api.ts";
import { personWait } from "./person-wait.ts";

/**
 * The wait loop as an agent meets it: funds in the balance are the owner's press, read as a payment is, a run RightNow
 * says nothing moves any more ends the wait for good, a short wait keeps its --timeout in every line that names it again,
 * the first read is waited out as any later read is, a pager that moves nowhere is never read in a tight loop, a later
 * wait reads on where the last one stopped, a quote that ended offers only a workspace read, and a run that
 * already exists is followed by one line. Commands run as the binary runs them (src/main.ts), against the local
 * stand-in of the API, or in process with a clock the test moves.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "at_" + "l9o8o7p6".repeat(6);
const PAGE_WS = "https://www.rightnowai.co/dashboard/acme_ws/optimizations/";
const pageHash = (id: string) => createHash("sha256").update(PAGE_WS + id).digest("hex");
let dir = "";
let api: Fake;
let env: Record<string, string>;

// Compare the private value from the tool with each shell and owner copy.
// These fixtures have order fields and no separate target.
function waitSettings(step?: Next): string {
  expect(step?.tool).toBe("rightnow_run");
  const value = step?.arguments["run-settings"];
  expect(value).toMatch(/^v1\.[0-7][0-9a-f]\.[A-Za-z0-9_-]{43}$/);
  return String(value);
}

const sessionFor = (base: string): Session => ({ base, env: {}, fixed: true, creds: { api: base, access_token: TOKEN, refresh_token: "", expires_utc: "9999-12-31T00:00:00Z", workspace: { id: "", name: "" } } });
const step = (code: string, who: string) => ({ code, who, until_utc: null });

/** A clock that moves only when slept on. `onSleep` runs after each sleep. */
function testClock(onSleep: (slept: number[]) => void = () => {}): WaitClock & { slept: number[] } {
  let t = 1_000_000;
  const slept: number[] = [];
  return {
    slept,
    now: () => t,
    sleep: async (ms) => {
      t += ms;
      slept.push(ms);
      onSleep(slept);
    },
  };
}

async function cli(args: string[], extra: Record<string, string> = {}) {
  const started = Date.now();
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, ms: Date.now() - started, doc: args.includes("--json") ? JSON.parse(out.trim()) : null };
}

/** A front on the fake API: `events` answers the events read (n counts from 0), anything else goes to the fake. */
function front(events: (n: number, after: string | null) => Response | null, runs?: (n: number) => Response | null) {
  let e = 0;
  let r = 0;
  const afters: (string | null)[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (req) => {
      const u = new URL(req.url);
      if (u.pathname.endsWith("/events")) {
        afters.push(u.searchParams.get("after"));
        const a = events(e++, u.searchParams.get("after"));
        if (a !== null) return a;
      } else if (/^\/optimizations\/[A-Za-z0-9_-]+$/.test(u.pathname) && runs) {
        const a = runs(r++);
        if (a !== null) return a;
      }
      return fetch(api.url + u.pathname + u.search, { method: req.method, headers: req.headers, ...(req.method === "GET" ? {} : { body: await req.arrayBuffer() }) });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, afters, events: () => e, runs: () => r, stop: () => server.stop(true) };
}

/** A person's terminal by default (stdout and stderr both one); `lines` are stderr's, `outs` stdout's, colour codes left out. */
function ioFor(json = false, tty: { out: boolean; err: boolean } = { out: true, err: true }): Io & { lines: string[]; outs: string[] } {
  const lines: string[] = [];
  const outs: string[] = [];
  const plain = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");
  return { out: (s) => outs.push(plain(s)), err: (s) => lines.push(plain(s)), json, tty, lines, outs };
}

/** `rightnow run ...args` in process with `io`, signed in by RIGHTNOW_TOKEN against `base`: its result, or what it threw. */
async function runIn(base: string, args: string[], io: Io): Promise<Result | unknown> {
  const cmd = find(["run"])!.cmd;
  process.env.RIGHTNOW_API_URL = base;
  process.env.RIGHTNOW_TOKEN = TOKEN;
  try {
    return await cmd.run(parse(["run", ...args], new Set(cmd.booleans ?? [])), io);
  } catch (e) {
    return e;
  } finally {
    delete process.env.RIGHTNOW_API_URL;
    delete process.env.RIGHTNOW_TOKEN;
  }
}

const page = (more: Record<string, unknown>) => Response.json({ schema: "optimization-run-events.v1", order_state: "running", more_expected: true, attempt: 1, restarted: false, events: [], next: null, more: false, poll_after_s: 10, ...more });
const event = (seq: number) => ({ source: "run", seq, stage: "measuring_stock", step: "stock_measured", status: "finished", at: "2026-12-14T10:00:00Z" });

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  api.tokens.add(TOKEN);
  api.meScope = "optimizations optimizations:request";
  api.meSlug = "studio";
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_NO_BROWSER: "1" };
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("only a recognized owner step can prompt the person", () => {
  test("a wait for the end returns when the run comes to wait on funds in the balance, as it does on a payment", async () => {
    const id = "run_own0001";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "quote", step: step("quote_by_hand", "us") });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const clock = testClock((slept) => {
      if (slept.length === 2) api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "quote", step: step("add_funds", "owner") });
    });
    const w = await waitForRun({ session, id, first, capS: 21_600, clock, until: "settled" });
    // Two reads, not six hours: the owner's step is told now.
    expect(w.waited_s).toBe((2 * RUN_POLL_MS) / 1000);
    expect(outcomeOf(w)).toBe("payment");
  });

  test("funds in the balance hand on the pay block on the run's page, with the one wait line and the wait's --timeout", async () => {
    const id = "run_own0002";
    const link = PAGE_WS + id;
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "quote", step: step("add_funds", "owner"), run_url: link });
    const read = await cli(["run", id, "--json"]);
    const settings = waitSettings(personWait(read.doc));
    expect(read.doc.human).toEqual({ action: "pay", run: id, link,
      say: `${BEFORE_START} Only the workspace owner can add funds to the balance, in the console. The run's price then shows on its page, ${link}, and your agent follows it from there.`,
      after_they_pressed: { command: `rightnow run ${id} --wait --until done --run-page-sha256 ${pageHash(id)} --run-settings ${settings} --news-exit 0 --json`,
        tool: "rightnow_run", arguments: { id, wait: true, until: "done", "run-page-sha256": pageHash(id), "run-settings": settings } } });
    expect(read.doc.next).toBeUndefined();
    const w = await cli(["run", id, "--wait", "--until", "done", "--timeout", "2", "--json"]);
    // The wait that begins on the owner's press keeps waiting for them: it ends at its time with exit 6, never 7, with
    // the block, which names the same wait, with the --timeout this wait was given.
    expect(w.code).toBe(EXIT.payment);
    expect(w.doc.data.outcome).toBe("payment");
    expect(waitSettings(personWait(w.doc))).toBe(settings);
    expect(w.doc.human).toMatchObject({ action: "pay", run: id, link, after_they_pressed: { command: `rightnow run ${id} --wait --until done --timeout 2 --run-page-sha256 ${pageHash(id)} --run-settings ${settings} --news-exit 0 --json` } });
    expect(w.doc.next).toBeUndefined();
    // A run page that names no workspace: the CLI's own address for the run.
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "quote", step: step("add_funds", "owner") });
    expect((await cli(["run", id, "--json"])).doc.human.link).toBe(`https://www.rightnowai.co/dashboard/optimizations/${id}`);
    // In a terminal: the owner's press under the person's mark, on the run's page.
    const t = await cli(["run", id]);
    expect(t.out).toContain(`Your step: ask the workspace owner to add funds in the console.\n  Open: https://www.rightnowai.co/dashboard/optimizations/${id}\n`);
    api.runAnswers.delete(id);
  }, 60_000);

  test("an unknown step never creates a payment prompt, even with waiting_on payment and a valid page", async () => {
    const id = "run_own0003";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "none", step: step("sign_contract", "owner"), run_url: PAGE_WS + id });
    const r = await cli(["run", id, "--json"]);
    expect(r.doc.data.step).toEqual({ code: "unknown", who: "owner", until_utc: null });
    expect(r.doc.human).toBeUndefined();
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: step("sign_contract", "owner"), run_url: PAGE_WS + id, pay_url: PAGE_WS + id });
    const unknown = await cli(["run", id, "--json"]);
    expect(unknown.doc.data.step).toEqual(r.doc.data.step);
    expect(unknown.doc.human).toBeUndefined();
    // A step that is RightNow's own is never the person's block.
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "none", step: step("in_review", "us") });
    expect((await cli(["run", id, "--json"])).doc.human).toBeUndefined();
    api.runAnswers.delete(id);
  });

  test("a step of the owner's that this CLI does not know ends the wait at once, and is never said as a payment", async () => {
    const id = "run_own0006";
    const row = (code: string, who: string, n: number) => ({ id, state: "waiting", kit_state: "locked", waiting_on: "none", step: step(code, who), trace: { accepted: true, rows: n }, run_url: PAGE_WS + id });
    const f = front(() => null, n => Response.json(n < 2 ? row("in_review", "us", 1) : row("sign_contract", "owner", 1)));
    try {
      const io = ioFor();
      const began = Date.now();
      const r = (await withPollClock(() => runIn(f.url, [id, "--wait", "--until", "done", "--timeout", "60"], io), elapsed => expect(elapsed).toBeLessThan(40_000))) as Result;
      expect(Date.now() - began).toBeLessThan(40_000);
      expect(r).toMatchObject({ exit: "payment", data: { id, outcome: "review", review_required: true, settled: false } });
      expect(r.next).toBeUndefined();
      expect(r.human).toBeUndefined();
      expect(r.text).toContain("This run is waiting for its owner, so this command stopped. The run page shows the next step.");
      expect(r.text + io.lines.join("\n")).not.toMatch(/Your step:|sign_contract|time limit/);
    } finally { f.stop(); }
  }, 60_000);

  test("unknown and missing steps keep the wait and watch free of payment prompts", async () => {
    const id = "run_own0005";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: step("sign_contract", "owner") });
    try {
      const io = ioFor();
      const r = (await withPollClock(() => runIn(api.url, [id, "--wait", "--until", "done", "--timeout", "1"], io))) as Result;
      expect(r.human).toBeUndefined();
      expect(r.data).toMatchObject({ id, outcome: "timeout", settled: false });
      const settings = waitSettings(r.next?.at(-1));
      expect(r.next?.at(-1)?.argv).toEqual(["rightnow", "run", id, "--wait", "--until", "done", "--timeout", "1", "--run-settings", settings, "--json"]);
      expect(io.lines.join("\n")).not.toContain("Your step:");
      const session = sessionFor(api.url);
      const first = await readRun(session, id);
      const watched = ioFor();
      const end = await watchRun({ session, id, first, io: watched, clock: testClock(() => api.runAnswers.set(id, { state: "no_gain", kit_state: "none" })), env: {}, platform: "linux" });
      expect(end.data).toMatchObject({ id, outcome: "no_gain" });
      expect(watched.lines.join("\n")).not.toContain("Your step:");
      api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: null });
      const older = ioFor();
      const missing = (await withPollClock(() => runIn(api.url, [id, "--wait", "--until", "done", "--timeout", "1"], older))) as Result;
      expect(missing.data).toMatchObject({ id, outcome: "timeout", settled: false });
      expect(missing.human).toBeUndefined();
      expect(older.lines.join("\n")).not.toContain("Your step:");
    } finally {
      api.runAnswers.delete(id);
    }
  }, 30_000);

  test("an unavailable status preserves a confirmed ID but never replays a stale payment step", async () => {
    const id = "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e53";
    // RightNow names a pay page only for a payment: this answer has none, and its run read fails.
    api.orderAnswer = { status: 201, body: { id, state: "requested", unquoted: "engine_by_hand", gain_state: null, waiting_on: "none", run_minutes: null, step: step("sign_contract", "owner"), run_url: PAGE_WS + id } };
    const f = front(() => null, () => new Response(null, { status: 500 }));
    try {
      const o = await cli(["optimize", "Qwen/Qwen3-8B", "--ours", "--gpu", "b200", "--count", "1", "--workspace", "studio", "--json"], { RIGHTNOW_API_URL: f.url });
      expect(o.code).toBe(7);
      expect(o.doc.human).toBeUndefined();
      expect(o.doc.data).toMatchObject({ id, review_required: true });
      expect(o.doc.next.map((n: { argv: string[] }) => n.argv)).toEqual([["rightnow", "run", id, "--status-only", "--workspace-id", "ws_test01", "--run-page-sha256", pageHash(id), "--json"]]);
      // An earlier payment step does not establish that payment is still due.
      api.orderAnswer = { status: 201, body: { id, state: "requested", unquoted: "engine_by_hand", gain_state: null, waiting_on: "payment", run_minutes: null, step: step("sign_contract", "owner"), run_url: PAGE_WS + id } };
      const pays = await cli(["optimize", "Qwen/Qwen3-14B", "--ours", "--gpu", "b200", "--count", "1", "--workspace", "studio", "--json"], { RIGHTNOW_API_URL: f.url });
      expect(pays.code).toBe(7);
      expect(pays.doc.human).toBeUndefined();
      expect(pays.doc.data).toMatchObject({ id, review_required: true });
      expect(pays.doc.next).toEqual(o.doc.next);
    } finally {
      f.stop();
      api.orderAnswer = null;
    }
  }, 30_000);

  test("an order whose answer names funds first hands on the pay block at once, from optimize itself", async () => {
    const id = "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e51";
    api.orderAnswer = { status: 201, body: { id, state: "requested", unquoted: "engine_by_hand", gain_state: null, waiting_on: "quote", run_minutes: null, step: step("add_funds", "owner"), run_url: PAGE_WS + id } };
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "quote", step: step("add_funds", "owner"), run_url: PAGE_WS + id });
    try {
      const o = await cli(["optimize", "Qwen/Qwen3-4B", "--ours", "--gpu", "b200", "--count", "1", "--workspace", "studio", "--json"]);
      expect(o.code).toBe(0);
      const settings = waitSettings(personWait(o.doc));
      expect(o.doc.human).toMatchObject({ action: "pay", run: id, after_they_pressed: { command: `rightnow run ${id} --wait --until done --workspace-id ws_test01 --run-page-sha256 ${pageHash(id)} --run-settings ${settings} --news-exit 0 --json` } });
      expect(o.doc.human.say).toContain("add funds to the balance");
      expect(o.doc.next).toBeUndefined();
    } finally {
      api.orderAnswer = null;
      api.runAnswers.delete(id);
    }
  });
});

describe("one read with an unfamiliar state or step", () => {
  for (const [name, answer] of [
    ["state", { state: "future_state", step: step("start_run", "owner"), waiting_on: "payment" }],
    ["step", { state: "waiting", step: step("future_step", "owner"), waiting_on: "payment" }],
    ["step on a result", { state: "confirmed", step: "future_step", kit_state: "payment_pending" }],
  ] as const) test(name + " keeps the same page and gives no new instruction to act", async () => {
    const id = "run_future001";
    const url = PAGE_WS + id;
    api.runAnswers.set(id, { run_url: url, pay_url: url, ...answer });
    const current = spyOn(auth, "current").mockResolvedValue(sessionFor(api.url));
    try {
      const t = await cli(["run", id, "--human"]);
      expect(t.out).toContain("This CLI cannot read the run state or next step.");
      expect(t.out).toContain("rightnow version --human");
      expect(t.out.split(url)).toHaveLength(2);
      expect(t.out).not.toMatch(/Next:|Press Start|rightnow (?:deploy|optimize)|future_state|future_step|no further changes/i);
      expect(t.code).toBe(0);
      const json = await cli(["run", id, "--json"]);
      expect(json.code).toBe(0);
      expect(json.doc.data).toMatchObject({ id, run_url: url, review_required: true });
      expect(json.doc.data).not.toHaveProperty("outcome");
      expect(json.doc.human).toBeUndefined();
      expect(json.doc.next).toBeUndefined();
      expect(json.out).not.toMatch(/future_state|future_step/);
      const tool = await callTool(find(["run"])!.cmd, { id });
      expect(tool).toMatchObject(answered(json.doc));
    } finally {
      current.mockRestore();
      api.runAnswers.delete(id);
    }
  });

  test("missing legacy fields, a known active step and an explicit end retain their own meaning", async () => {
    const id = "run_legacy001";
    try {
      for (const body of [
        { state: "measuring", step: null },
        { state: "measuring", step: "measuring" },
        { state: "failed", step: "future_step", end: "stopped" },
        { state: "no_gain", step: "future_step" },
      ]) {
        api.runAnswers.set(id, body);
        const r = await cli(["run", id, "--json"]);
        expect(r.code).toBe(0);
        expect(r.doc.data.state).toBe(body.state);
        expect(r.doc.data.review_required).toBeUndefined();
        if (body.end) expect(r.doc.data.buyer_stopped).toBe(true);
      }
    } finally { api.runAnswers.delete(id); }
  });
});

describe("a run RightNow says nothing moves any more, in a state this CLI does not know", () => {
  test("its wait ends as still: exit 9, settled, and no wait named again, so it never loops every few seconds", async () => {
    const id = "run_still001";
    api.runAnswers.set(id, { state: "refunded", waiting_on: "none", kit_state: "locked", step: step("refunded", "nobody") });
    api.eventsAnswers.set(id, { order_state: "refunded", poll_after_s: null });
    try {
      const r = await cli(["run", id, "--wait", "--until", "done", "--timeout", "60", "--json"]);
      expect(r.code).toBe(EXIT.ended);
      expect(r.doc.ok).toBe(true);
      expect(r.doc.data).toMatchObject({ outcome: "still", still: true, settled: true });
      expect(r.doc.next).toBeUndefined();
      // A person reads why, and where the run stands.
      const t = await cli(["run", id, "--wait", "--until", "done", "--timeout", "60"]);
      expect(t.code).toBe(EXIT.ended);
      expect(t.out).toContain("This CLI cannot read the run state or next step. Check the run page.");
      expect(t.out).toContain("rightnow version --human on the same copy");
      expect(t.out).not.toMatch(/with its installer|npm i(?:nstall)? -g|install\.(sh|ps1)/);
      expect(t.out).not.toContain("Next:");
      expect(t.out).not.toContain("time limit");
      // Over MCP an agent that calls again while data.settled is false stops here.
      process.env.RIGHTNOW_API_URL = api.url;
      process.env.RIGHTNOW_TOKEN = TOKEN;
      const m = (await withPollClock(() => callTool(find(["run"])!.cmd, { id, wait: true, until: "done" }, { waitCapS: 20 }))) as any;
      expect(m.structuredContent.data).toMatchObject({ outcome: "still", settled: true });
      expect(m.structuredContent.next).toBeUndefined();
    } finally {
      delete process.env.RIGHTNOW_API_URL;
      delete process.env.RIGHTNOW_TOKEN;
      api.runAnswers.delete(id);
      api.eventsAnswers.delete(id);
    }
  }, 60_000);

  test("an ended feed cannot settle a confirmed run whose order is still settling", async () => {
    const id = "run_still002";
    // Older summaries can carry the step without a separate order_state.
    api.runAnswers.set(id, { state: "confirmed", kit_state: "locked", waiting_on: "payment", step: step("settling", "us") });
    api.eventsAnswers.set(id, { order_state: "result_confirmed", poll_after_s: null, more_expected: false });
    try {
      const r = await cli(["run", id, "--wait", "--until", "done", "--timeout", "6", "--json"]);
      expect(r.code).toBe(EXIT.network);
      expect(r.doc.data).toMatchObject({ outcome: "timeout", settled: false });
      expect(r.doc.data).not.toHaveProperty("kit_not_taken");
      expect(r.doc.next).toMatchObject([{ tool: "rightnow_run", arguments: { id, wait: true, until: "done", timeout: 6 } }]);
      const t = await cli(["run", id, "--wait", "--until", "done", "--timeout", "1"]);
      expect(t.code).toBe(EXIT.network);
      expect(t.out).toContain("settling");
      expect(t.out).toContain("rightnow run " + id);
      expect(t.out).not.toMatch(/nothing moves|cannot read|Update rightnow|Update the CLI|rightnow version --human/);
    } finally {
      api.runAnswers.delete(id);
      api.eventsAnswers.delete(id);
    }
  }, 60_000);

  test("still is its own outcome with exit 9; a run that only ran out of time stays timeout", () => {
    const base = { id: "run_x", order: null, state: "measuring", kit_state: "locked", result: null, trace: null, kit: null } as unknown as Waited["data"];
    const w = (still: boolean): Waited => ({ data: base, changed: false, previous_state: "measuring", waited_s: 5, settled: false, ...(still ? { still } : {}) });
    expect(outcomeOf(w(true))).toBe("still");
    expect(EXIT[OUTCOME_EXIT.still]).toBe(EXIT.ended);
    expect(outcomeOf(w(false))).toBe("timeout");
  });
});

describe("a short wait keeps its --timeout", () => {
  test("next, the person's Next line and the pay block's own line all name the same short wait", async () => {
    const going = await cli(["run", "run_short01", "--wait", "--until", "done", "--timeout", "1", "--json"]);
    expect(going.doc.data.outcome).toBe("timeout");
    const goingSettings = waitSettings(going.doc.next.at(-1));
    expect(going.doc.next.at(-1).argv).toEqual(["rightnow", "run", "run_short01", "--wait", "--until", "done", "--timeout", "1", "--run-settings", goingSettings, "--news-exit", "0", "--json"]);
    expect((await cli(["run", "run_short01", "--wait", "--until", "done", "--timeout", "1"])).out).toContain(`Next: rightnow run run_short01 --wait --until done --timeout 1 --run-settings ${goingSettings}\n`);
    const id = "run_short02";
    const link = PAGE_WS + id;
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: step("pay_run", "owner"), pay_url: link });
    const pays = await cli(["run", id, "--wait", "--until", "done", "--timeout", "2", "--json"]);
    expect(pays.code).toBe(EXIT.payment);
    const settings = waitSettings(personWait(pays.doc));
    expect(settings).not.toBe(goingSettings);
    expect(pays.doc.human).toMatchObject({ action: "pay", run: id, link, after_they_pressed: { command: `rightnow run ${id} --wait --until done --timeout 2 --run-page-sha256 ${pageHash(id)} --run-settings ${settings} --news-exit 0 --json` } });
    expect(pays.doc.next).toBeUndefined();
    // A wait for one move that stops on the person's step names the wait for the end, with the same time.
    const plain = await cli(["run", id, "--wait", "--timeout", "1", "--json"]);
    expect(waitSettings(personWait(plain.doc))).toBe(settings);
    expect(plain.doc.human.after_they_pressed.command).toBe(`rightnow run ${id} --wait --until done --timeout 1 --run-page-sha256 ${pageHash(id)} --run-settings ${settings} --news-exit 0 --json`);
    // No --timeout given: the one wait line, as before.
    expect((await cli(["run", id, "--json"])).doc.human.after_they_pressed.command).toBe(`rightnow run ${id} --wait --until done --run-page-sha256 ${pageHash(id)} --run-settings ${settings} --news-exit 0 --json`);
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: step("start_run", "owner"), pay_url: link });
    const start = await cli(["run", id]);
    expect(start.out).toContain(`Your step: press Start on the run page. Your balance covers this run.\n  Open: ${link}\n`);
    expect(start.out).not.toContain("Your step: pay");
    api.runAnswers.delete(id);
  }, 60_000);
});

describe("the first read of a wait is waited out as a later read is", () => {
  test("RightNow asking to wait on the first read is slept within the wait's time, never an end at once", async () => {
    const id = "run_first01";
    // Every run read is asked to wait 16 s, past what a call waits by itself.
    const f = front(() => null, () => new Response(null, { status: 429, headers: { "Retry-After": "16" } }));
    try {
      const r = await cli(["run", id, "--wait", "--until", "done", "--timeout", "2", "--json"], { RIGHTNOW_API_URL: f.url });
      expect(r.code).toBe(EXIT.network);
      expect(r.doc.error.code).toBe("rate_limited");
      // The first read uses part of the two seconds. Round any fraction left up.
      expect([14, 15]).toContain(r.doc.error.data.retry_after_s);
      // It used the time it had, and asked once: the pause RightNow asked for is longer than the wait.
      expect(r.ms).toBeGreaterThanOrEqual(1_800);
      expect(f.runs()).toBe(1);
    } finally {
      f.stop();
    }
  }, 30_000);

  test("in process: a first read lost or asked to wait is read again after the pause, and its time leaves the wait", async () => {
    const id = "run_first02";
    api.runAnswers.set(id, { state: "measuring" });
    const f = front(() => null, (n) => (n === 0 ? new Response(null, { status: 429, headers: { "Retry-After": "16" } }) : null));
    try {
      const clock = testClock();
      const got = await firstRead({ session: sessionFor(f.url), id, until: clock.now() + 21_600_000, again: nextStep(["run"], { name: "id", value: id }, { wait: true, until: "done" }), clock });
      expect(got.first.state).toBe("measuring");
      expect(clock.slept).toEqual([16_000]);
      expect(got.spent_ms).toBe(16_000);
      expect(f.runs()).toBe(2);
      // A first read that came back at once takes nothing from the wait.
      expect((await firstRead({ session: sessionFor(api.url), id, until: clock.now() + 1_000, again: nextStep(["run"], null), clock })).spent_ms).toBe(0);
    } finally {
      f.stop();
    }
  });

  test("a person's terminal is never blank while the first read does not reach RightNow, --json tells it once and a pipe says nothing", async () => {
    const id = "run_lost001";
    // A server that closes every connection at once: RightNow is not reached.
    const closed = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { open: (s) => void s.end(), data: () => {} } });
    const cmd = find(["run"])!.cmd;
    process.env.RIGHTNOW_API_URL = `http://127.0.0.1:${closed.port}`;
    process.env.RIGHTNOW_TOKEN = TOKEN;
    try {
      // A person's terminal, a pipe and --json, side by side: each waits past the read's first failure (its own few
      // seconds of tries), then its time ends.
      const [person, pipe, json] = [ioFor(), ioFor(false, { out: false, err: false }), ioFor(true, { out: false, err: false })];
      const started = Date.now();
      const ends = await Promise.all([person, pipe, json].map((io) => cmd.run(parse(["run", id, "--wait", "--until", "done", "--timeout", "6"], new Set(cmd.booleans ?? [])), io).catch((e: unknown) => e)));
      for (const e of ends) {
        expect(e).toBeInstanceOf(CliError);
        expect((e as CliError).code).toBe("network");
      }
      // It waited its time, and said why as soon as the read failed: the run's page, then what it does and for how
      // long, once.
      expect(Date.now() - started).toBeGreaterThanOrEqual(5_500);
      expect(person.lines[0]).toBe(`View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`);
      expect(person.lines[1]).toContain("RightNow is not reached. Reading the run again until it answers, for at most 6 s. Ctrl-C stops waiting, not the run.");
      expect(person.lines).toHaveLength(2);
      expect(person.outs).toEqual([]);
      expect(pipe.lines).toEqual([]);
      // A program that waits hears it once too: silence there reads as a hang.
      expect(json.lines.map((x) => JSON.parse(x))).toEqual([{ event: "reconnecting", attempt: 1, say: "RightNow could not be read just now. Trying again." }]);
    } finally {
      delete process.env.RIGHTNOW_API_URL;
      delete process.env.RIGHTNOW_TOKEN;
      closed.stop(true);
    }
  }, 30_000);

  test("over MCP a first read RightNow keeps asking to wait on ends before the call's time with that answer, never as not answered", async () => {
    // Every run read is asked to wait 120 s, past the whole call.
    const f = front(() => null, () => new Response(null, { status: 429, headers: { "Retry-After": "120" } }));
    process.env.RIGHTNOW_API_URL = f.url;
    process.env.RIGHTNOW_TOKEN = TOKEN;
    try {
      const started = Date.now();
      const m = (await callTool(find(["run"])!.cmd, { id: "run_first04", wait: true, until: "done" }, { waitCapS: 3 })) as any;
      expect(Date.now() - started).toBeLessThan(3_000);
      expect(m.structuredContent.error.code).toBe("rate_limited");
      expect([118, 119]).toContain(m.structuredContent.error.data.retry_after_s);
    } finally {
      delete process.env.RIGHTNOW_API_URL;
      delete process.env.RIGHTNOW_TOKEN;
      f.stop();
    }
  }, 30_000);

  test("a first read that cannot go on (a run not found, a sign-in) ends the wait at once", async () => {
    const f = front(() => null, () => Response.json({ error: { code: "not_found" } }, { status: 404 }));
    try {
      const clock = testClock();
      const e = await firstRead({ session: sessionFor(f.url), id: "run_first03", until: clock.now() + 21_600_000, again: nextStep(["run"], null), clock }).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(CliError);
      expect((e as CliError).exit).toBe("not_found");
      expect(clock.slept).toEqual([]);
      expect(f.runs()).toBe(1);
    } finally {
      f.stop();
    }
  });
});

describe("the events read's pages", () => {
  test("a page that says more but brings nothing and moves nowhere keeps the pace, never read at once", async () => {
    const id = "run_more001";
    api.runAnswers.set(id, { state: "measuring" });
    // A pager that says more with no events and the same cursor, 30 times, then the order's end.
    const f = front((n) => (n < 30 ? page({ more: true, events: [], next: "c1", poll_after_s: 0 }) : page({ order_state: "no_gain", poll_after_s: null })));
    try {
      const session = sessionFor(f.url);
      const first = await readRun(session, id);
      const clock = testClock((slept) => {
        if (slept.length === 31) api.runAnswers.set(id, { state: "no_gain", kit_state: "none" });
      });
      const w = await waitForRun({ session, id, first, capS: 21_600, clock, until: "settled" });
      expect(outcomeOf(w)).toBe("no_gain");
      // Never a read at once: every pause is at least a second.
      expect(clock.slept.filter((ms) => ms < 1_000)).toEqual([]);
    } finally {
      f.stop();
      api.runAnswers.delete(id);
    }
  });

  test("a page that brings events and moves the cursor is still followed at once", async () => {
    const id = "run_more002";
    api.runAnswers.set(id, { state: "measuring" });
    const f = front((n) => (n < 3 ? page({ more: true, events: [event(n + 1)], next: `c${n + 1}`, poll_after_s: 0 }) : page({ order_state: "no_gain", poll_after_s: null, next: "c3" })));
    try {
      const session = sessionFor(f.url);
      const first = await readRun(session, id);
      const clock = testClock((slept) => {
        if (slept.length === 4) api.runAnswers.set(id, { state: "no_gain", kit_state: "none" });
      });
      const w = await waitForRun({ session, id, first, capS: 21_600, clock, until: "settled" });
      expect(outcomeOf(w)).toBe("no_gain");
      expect(clock.slept).toEqual([RUN_POLL_MS, 0, 0, 0]);
      expect(f.afters).toEqual([null, "c1", "c2", "c3"]);
    } finally {
      f.stop();
      api.runAnswers.delete(id);
    }
  });
});

describe("a later wait reads on where the last one stopped", () => {
  test("the next MCP call on the same run in a known workspace reads from where the last call stopped", async () => {
    const id = "run_cursor01";
    api.runAnswers.set(id, { state: "measuring" });
    // Three pages of events, then the log's end, where RightNow says nothing moves any more (the call ends at once).
    const f = front((_n, after) => {
      const at = after === null ? 0 : Number(after.slice(1));
      return at < 3 ? page({ more: true, events: [event(at + 1)], next: `c${at + 1}`, poll_after_s: 0 }) : page({ poll_after_s: null, next: "c3" });
    });
    const saved = sessionFor(f.url);
    saved.fixed = false;
    saved.creds.workspace = { id: "ws_cursor", name: "Example" };
    const current = spyOn(auth, "current").mockResolvedValue(saved);
    try {
      const run = find(["run"])!.cmd;
      await withPollClock(() => callTool(run, { id, wait: true, until: "done" }, { waitCapS: 20 }));
      expect(f.afters).toEqual([null, "c1", "c2", "c3"]);
      await withPollClock(() => callTool(run, { id, wait: true, until: "done" }, { waitCapS: 20 }));
      // The second call starts at the end the first one reached: one read, from c3.
      expect(f.afters.slice(4)).toEqual(["c3"]);
    } finally {
      current.mockRestore();
      f.stop();
      api.runAnswers.delete(id);
    }
  }, 60_000);
});

describe("a quote that ended before it was paid", () => {
  test("an expired quote keeps the current workspace visible without replaying a submission or replacing a sign-in", async () => {
    const id = "run_qend001";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "none", step: step("quote_ended", "timer") });
    const said = "It ended before it was paid, so nothing was charged. For a new run, confirm the workspace with rightnow whoami. With the owner's approval, use rightnow login --new for that workspace. Confirm it again and review a fresh rightnow check. A person orders on the Start page. Never replay the old submission.";
    // An existing sign-in can still report the request scope. This does not
    // establish that a new request can be made with that sign-in.
    const cfg = { RIGHTNOW_CONFIG_DIR: join(dir, "cfg-qend"), RIGHTNOW_TOKEN: "" };
    expect((await cli(["login", "--wait", "0", "--request", "--json"], cfg)).doc.data?.state).toBe("pending");
    api.approve();
    expect((await cli(["login", "--request", "--json"], cfg)).doc.data?.state).toBe("signed_in");
    const w = await cli(["run", id, "--wait", "--until", "done", "--json"], cfg);
    expect(w.code).toBe(EXIT.ended);
    expect(w.doc.data.outcome).toBe("ended");
    const count = api.seen.length;
    const reused = await cli(["login", "--request", "--json"], cfg);
    expect(reused.doc.data).toMatchObject({ state: "signed_in", already: true });
    expect(w.doc.next).toEqual([{ argv: ["rightnow", "whoami", "--json"], tool: "rightnow_whoami", arguments: {} }]);
    const checked = await cli(w.doc.next[0].argv.slice(1), cfg);
    expect(checked.code).toBe(0);
    expect(checked.doc.data.workspace.id).toBe(reused.doc.data.workspace.id);
    expect(api.seen.slice(count).some(x => x.method === "POST")).toBe(false);
    // A plain read of an expired run offers no extra operation.
    expect((await cli(["run", id, "--json"], cfg)).doc.next).toBeUndefined();
    const t = await cli(["run", id, "--wait", "--until", "done"], cfg);
    expect(t.out).toContain(said);
    expect(t.out).not.toContain("same rightnow optimize");
    // The end's sentence says the way on once: no step row beside it says it again.
    expect(t.out).not.toContain("the owner authorizes a new sign-in");
    // A RIGHTNOW_TOKEN cannot sign in again in place (login refuses while it is set): no next, and the token's own way on.
    const fixedSaid = "It ended before it was paid, so nothing was charged. This shell uses RIGHTNOW_TOKEN. For a new run, use a separate terminal without that setting. Have the owner authorize rightnow login --new for the original workspace. Confirm it with rightnow whoami and review a fresh rightnow check. A person orders on the Start page. Never replay the old submission.";
    const fixed = await cli(["run", id, "--wait", "--until", "done", "--json"]);
    expect(fixed.doc.next).toBeUndefined();
    for (const out of [(await cli(["run", id])).out, (await cli(["run", id, "--wait", "--until", "done"])).out]) {
      expect(out).toContain(fixedSaid);
      expect(out).not.toContain(said);
    }
    // Only an explicit decision for a different run opens a new authorization.
    // Follow its actual wait, then recheck the original workspace before any new preview.
    const oldSlug = api.meSlug;
    try {
      api.meSlug = "example";
      const fresh = await cli(["login", "--wait", "0", "--new", "--workspace", api.meSlug, "--json"], cfg);
      expect(fresh.doc.data).toMatchObject({ state: "pending", new_code: true });
      const wait = personWait(fresh.doc).argv;
      expect(wait).not.toContain("--request");
      expect(wait).toContain("--wait");
      expect(wait.slice(wait.indexOf("--workspace"), wait.indexOf("--workspace") + 2)).toEqual(["--workspace", api.meSlug]);
      api.approve();
      const authorized = await cli(wait.slice(1), cfg);
      expect(authorized.doc.data).toMatchObject({ state: "signed_in", already: false });
      const current = await cli(["whoami", "--json"], cfg);
      expect(current.doc.data.workspace).toMatchObject({ id: checked.doc.data.workspace.id, slug: api.meSlug });
      expect(api.seen.slice(count).filter(x => x.method === "POST" && x.path === "/device/code")).toHaveLength(1);
      expect(api.seen.slice(count).some(x => x.method === "POST" && x.path === "/optimizations")).toBe(false);
    } finally {
      api.meSlug = oldSlug;
      api.runAnswers.delete(id);
    }
  }, 60_000);
});

describe("a run that already exists is followed by one line", () => {
  test("a matching open run never supplies an automatic wait or a second order", async () => {
    const id = "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e52";
    const args = ["org/model-7B", "--ours", "--gpu", "b200", "--count", "1", "--workspace", "studio", "--json"];
    try {
      api.checkAnswer = { status: 200, body: { model: args[0], gpu: "b200", count: 1, reach: "quote_at_once", step: "pay_run", open_order_id: id } };
      const named = await cli(["check", ...args]);
      expect(named.doc.data.open_order_id).toBe(id);
      expect(named.doc.next).toBeUndefined();
      for (const data of [{ order_id: id }, {}]) {
        api.checkAnswer = api.orderAnswer = { status: 409, body: { error: { code: "request_open_exists", data } } };
        for (const command of ["check", "optimize"]) {
          const result = await cli([command, ...args]);
          expect(result.doc.next).toBeUndefined();
          expect(result.doc.human).toBeUndefined();
          expect(result.doc.error.hint).toContain("Confirm the exact run ID and original workspace");
          expect(result.doc.error.hint).not.toContain("rightnow run");
          expect(result.doc.error.data?.order_id).toBe(data.order_id);
        }
      }
    } finally {
      api.checkAnswer = null;
      api.orderAnswer = null;
    }
  }, 30_000);
});
