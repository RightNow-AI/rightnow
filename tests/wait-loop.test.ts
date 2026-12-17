import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "../src/auth/session.ts";
import { find } from "../src/commands.ts";
import { parse } from "../src/core/args.ts";
import { CliError, EXIT } from "../src/core/errors.ts";
import { nextStep, type Io, type Result } from "../src/core/output.ts";
import { callTool } from "../src/mcp.ts";
import { firstRead, OUTCOME_EXIT, outcomeOf, readRun, RUN_POLL_MS, waitForRun, watchRun, type WaitClock, type Waited } from "../src/remote.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * The wait loop as an agent meets it: funds in the balance are the owner's press, read as a payment is, a run RightNow
 * says nothing moves any more ends the wait for good, a short wait keeps its --timeout in every line that names it again,
 * the first read is waited out as any later read is, a pager that moves nowhere is never read in a tight loop, a later
 * wait reads on where the last one stopped, a quote that ended names the sign-in that may ask again, and a run that
 * already exists is followed by one line. Commands run as the binary runs them (src/main.ts), against the local
 * stand-in of the API, or in process with a clock the test moves.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "at_" + "l9o8o7p6".repeat(6);
const PAGE_WS = "https://www.rightnowai.co/dashboard/acme_ws/optimizations/";
let dir = "";
let api: Fake;
let env: Record<string, string>;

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
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_NO_BROWSER: "1" };
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("funds in the balance are the owner's press, read as a payment is, and a step word this CLI does not know reads by waiting_on", () => {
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
    expect(read.doc.human).toEqual({ action: "pay", run: id, link,
      say: `Only the workspace owner can add funds to the balance, in the console. The run's price then shows on its page, ${link}, and your agent follows it from there.`,
      wait_command: `rightnow run ${id} --wait --until done --json` });
    expect(read.doc.next.map((n: { argv: string[] }) => n.argv.join(" "))).toEqual([read.doc.human.wait_command]);
    const w = await cli(["run", id, "--wait", "--until", "done", "--timeout", "2", "--json"]);
    // The wait that begins on the owner's press keeps waiting for them: it ends at its time with exit 6, never 7, with
    // the block, which names the same wait as next, with the --timeout this wait was given.
    expect(w.code).toBe(EXIT.payment);
    expect(w.doc.data.outcome).toBe("payment");
    expect(w.doc.human).toMatchObject({ action: "pay", run: id, link, wait_command: `rightnow run ${id} --wait --until done --timeout 2 --json` });
    expect(w.doc.next.at(-1).argv.join(" ")).toBe(w.doc.human.wait_command);
    // A run page that names no workspace: the CLI's own address for the run.
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "quote", step: step("add_funds", "owner") });
    expect((await cli(["run", id, "--json"])).doc.human.link).toBe(`https://www.rightnowai.co/dashboard/optimizations/${id}`);
    // In a terminal: the owner's press under the person's mark, on the run's page.
    const t = await cli(["run", id]);
    expect(t.out).toContain(`Your step: pay on the run's page.\n  Open: https://www.rightnowai.co/dashboard/optimizations/${id}\n`);
    api.runAnswers.delete(id);
  }, 60_000);

  test("a step word this CLI does not know is read by waiting_on: no block while it names nothing of the person's", async () => {
    const id = "run_own0003";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "none", step: step("sign_contract", "owner"), run_url: PAGE_WS + id });
    const r = await cli(["run", id, "--json"]);
    expect(r.doc.data.step).toEqual({ code: "unknown", who: "owner", until_utc: null });
    expect(r.doc.human).toBeUndefined();
    // The older word for a payment: the pay block on the run's page of its workspace, with the one wait line.
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: step("sign_contract", "owner"), run_url: PAGE_WS + id });
    expect((await cli(["run", id, "--json"])).doc.human).toMatchObject({ action: "pay", run: id, link: PAGE_WS + id, wait_command: `rightnow run ${id} --wait --until done --json` });
    // A step that is RightNow's own is never the person's block.
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "none", step: step("in_review", "us") });
    expect((await cli(["run", id, "--json"])).doc.human).toBeUndefined();
    api.runAnswers.delete(id);
  });

  test("the person's own line names a step word this CLI does not know, waiting on a payment, as the pay on the run's page, in a wait and in a watch", async () => {
    const id = "run_own0005";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: step("sign_contract", "owner") });
    try {
      const io = ioFor();
      const r = (await runIn(api.url, [id, "--wait", "--until", "done", "--timeout", "1"], io)) as Result;
      expect(r.human?.action).toBe("pay");
      // The block names the same short wait the person's terminal was given.
      expect(r.human?.wait_command).toBe(`rightnow run ${id} --wait --until done --timeout 1 --json`);
      expect(io.lines.join("\n")).toContain("Your step: pay on the run's page");
      // A watch says the same step once, with the run's page, and follows the run to its end.
      const session = sessionFor(api.url);
      const first = await readRun(session, id);
      const watched = ioFor();
      await watchRun({ session, id, first, io: watched, clock: testClock(() => api.runAnswers.set(id, { state: "no_gain", kit_state: "none" })), env: {}, platform: "linux" });
      expect(watched.lines.join("\n")).toContain(`Your step: pay on the run's page: https://www.rightnowai.co/dashboard/optimizations/${id}`);
      // An API that names no step, with the older waiting_on word for a payment, reads the same.
      api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: null });
      const older = ioFor();
      await runIn(api.url, [id, "--wait", "--until", "done", "--timeout", "1"], older);
      expect(older.lines.join("\n")).toContain("Your step: pay on the run's page");
    } finally {
      api.runAnswers.delete(id);
    }
  }, 30_000);

  test("an order whose step word this CLI does not know is read by waiting_on, even when its run read does not come back", async () => {
    const id = "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e53";
    // RightNow names a pay page only for a payment: this answer has none, and its run read fails.
    api.orderAnswer = { status: 201, body: { id, state: "requested", unquoted: "engine_by_hand", gain_state: null, waiting_on: "none", run_minutes: null, step: step("sign_contract", "owner"), run_url: PAGE_WS + id } };
    const f = front(() => null, () => new Response(null, { status: 500 }));
    try {
      const o = await cli(["optimize", "Qwen/Qwen3-8B", "--gpu", "b200", "--count", "1", "--json"], { RIGHTNOW_API_URL: f.url });
      expect(o.code).toBe(0);
      expect(o.doc.human).toBeUndefined();
      // The older word for a payment: the pay block, beside the one wait line.
      api.orderAnswer = { status: 201, body: { id, state: "requested", unquoted: "engine_by_hand", gain_state: null, waiting_on: "payment", run_minutes: null, step: step("sign_contract", "owner"), run_url: PAGE_WS + id } };
      const pays = await cli(["optimize", "Qwen/Qwen3-14B", "--gpu", "b200", "--count", "1", "--json"], { RIGHTNOW_API_URL: f.url });
      expect(pays.code).toBe(0);
      expect(pays.doc.human).toMatchObject({ action: "pay", run: id, wait_command: `rightnow run ${id} --wait --until done --json` });
      expect(pays.doc.next.map((n: { argv: string[] }) => n.argv.join(" "))).toEqual([pays.doc.human.wait_command]);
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
      const o = await cli(["optimize", "Qwen/Qwen3-4B", "--gpu", "b200", "--count", "1", "--json"]);
      expect(o.code).toBe(0);
      expect(o.doc.human).toMatchObject({ action: "pay", run: id, wait_command: `rightnow run ${id} --wait --until done --json` });
      expect(o.doc.human.say).toContain("add funds to the balance");
      expect(o.doc.next.map((n: { argv: string[] }) => n.argv.join(" "))).toEqual([o.doc.human.wait_command]);
    } finally {
      api.orderAnswer = null;
      api.runAnswers.delete(id);
    }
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
      expect(t.out).toContain("RightNow says nothing moves on this run any more, in a state this rightnow cannot read. Its run page says where it stands. Update rightnow with its installer to read it here.");
      expect(t.out).not.toContain("Next:");
      expect(t.out).not.toContain("time limit");
      // Over MCP an agent that calls again while data.settled is false stops here.
      process.env.RIGHTNOW_API_URL = api.url;
      process.env.RIGHTNOW_TOKEN = TOKEN;
      const m = (await callTool(find(["run"])!.cmd, { id, wait: true, until: "done" }, { waitCapS: 20 })) as any;
      expect(m.structuredContent.data).toMatchObject({ outcome: "still", settled: true });
      expect(m.structuredContent.next).toBeUndefined();
    } finally {
      delete process.env.RIGHTNOW_API_URL;
      delete process.env.RIGHTNOW_TOKEN;
      api.runAnswers.delete(id);
      api.eventsAnswers.delete(id);
    }
  }, 60_000);

  test("a run read this CLI reads in full ends as still too, and sends nobody to update rightnow, which would change nothing", async () => {
    const id = "run_still002";
    // A confirmed gain whose kit is not offered: RightNow settles the result, and says nothing moves on it any more.
    api.runAnswers.set(id, { state: "confirmed", kit_state: "locked", waiting_on: "payment", step: step("settling", "us") });
    api.eventsAnswers.set(id, { order_state: "result_confirmed", poll_after_s: null, more_expected: false });
    try {
      const r = await cli(["run", id, "--wait", "--until", "done", "--timeout", "30", "--json"]);
      expect(r.code).toBe(EXIT.ended);
      expect(r.doc.data).toMatchObject({ outcome: "still", still: true, settled: true });
      expect(r.doc.next).toBeUndefined();
      const t = await cli(["run", id, "--wait", "--until", "done", "--timeout", "30"]);
      expect(t.code).toBe(EXIT.ended);
      // The CLI reads where it stands, and says it.
      expect(t.out).toMatch(/next step +RightNow settles the result/);
      expect(t.out).toContain("RightNow says nothing moves on this run any more. Its run page says where it stands.");
      expect(t.out).not.toContain("cannot read");
      expect(t.out).not.toContain("Update rightnow");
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
  test("next, the person's Next line and the pay block's wait_command all name the same short wait", async () => {
    const going = await cli(["run", "run_short01", "--wait", "--until", "done", "--timeout", "1", "--json"]);
    expect(going.doc.data.outcome).toBe("timeout");
    expect(going.doc.next.at(-1).argv).toEqual(["rightnow", "run", "run_short01", "--wait", "--until", "done", "--timeout", "1", "--json"]);
    expect((await cli(["run", "run_short01", "--wait", "--until", "done", "--timeout", "1"])).out).toContain("Next: rightnow run run_short01 --wait --until done --timeout 1\n");
    const id = "run_short02";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "payment", step: step("pay_run", "owner") });
    const pays = await cli(["run", id, "--wait", "--until", "done", "--timeout", "2", "--json"]);
    expect(pays.doc.human.wait_command).toBe(`rightnow run ${id} --wait --until done --timeout 2 --json`);
    expect(pays.doc.next.at(-1).argv.join(" ")).toBe(pays.doc.human.wait_command);
    // A wait for one move that stops on the person's step names the wait for the end, with the same time.
    const plain = await cli(["run", id, "--wait", "--timeout", "1", "--json"]);
    expect(plain.doc.human.wait_command).toBe(`rightnow run ${id} --wait --until done --timeout 1 --json`);
    // No --timeout given: the one wait line, as before.
    expect((await cli(["run", id, "--json"])).doc.human.wait_command).toBe(`rightnow run ${id} --wait --until done --json`);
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
      expect(r.doc.error.data.retry_after_s).toBe(16);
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

  test("a person's terminal is never blank while the first read does not reach RightNow; a pipe and --json say nothing", async () => {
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
      expect(json.lines).toEqual([]);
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
      expect(m.structuredContent.error.data.retry_after_s).toBe(120);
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
  test("the next MCP call on the same run reads the events from where the last call stopped, never the whole log again", async () => {
    const id = "run_cursor01";
    api.runAnswers.set(id, { state: "measuring" });
    // Three pages of events, then the log's end, where RightNow says nothing moves any more (the call ends at once).
    const f = front((_n, after) => {
      const at = after === null ? 0 : Number(after.slice(1));
      return at < 3 ? page({ more: true, events: [event(at + 1)], next: `c${at + 1}`, poll_after_s: 0 }) : page({ poll_after_s: null, next: "c3" });
    });
    process.env.RIGHTNOW_API_URL = f.url;
    process.env.RIGHTNOW_TOKEN = TOKEN;
    try {
      const run = find(["run"])!.cmd;
      await callTool(run, { id, wait: true, until: "done" }, { waitCapS: 20 });
      expect(f.afters).toEqual([null, "c1", "c2", "c3"]);
      await callTool(run, { id, wait: true, until: "done" }, { waitCapS: 20 });
      // The second call starts at the end the first one reached: one read, from c3.
      expect(f.afters.slice(4)).toEqual(["c3"]);
    } finally {
      delete process.env.RIGHTNOW_API_URL;
      delete process.env.RIGHTNOW_TOKEN;
      f.stop();
      api.runAnswers.delete(id);
    }
  }, 60_000);
});

describe("a quote that ended before it was paid", () => {
  test("it names the sign-in that may ask again, never the same optimize line alone, which that sign-in is refused", async () => {
    const id = "run_qend001";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", waiting_on: "none", step: step("quote_ended", "timer") });
    const said = "It ended before it was paid, so nothing was charged. To start it again, run rightnow login --request and have the workspace owner authorize it, then run the same rightnow optimize line.";
    // A sign-in saved on this machine: the next step is the new sign-in, in next.
    const cfg = { RIGHTNOW_CONFIG_DIR: join(dir, "cfg-qend"), RIGHTNOW_TOKEN: "" };
    expect((await cli(["login", "--request", "--json"], cfg)).doc.data?.state).toBe("pending");
    api.approve();
    expect((await cli(["login", "--request", "--json"], cfg)).doc.data?.state).toBe("signed_in");
    const w = await cli(["run", id, "--wait", "--until", "done", "--json"], cfg);
    expect(w.code).toBe(EXIT.ended);
    expect(w.doc.data.outcome).toBe("ended");
    expect(w.doc.next).toEqual([{ argv: ["rightnow", "login", "--request", "--json"], tool: "rightnow_login", arguments: { request: true } }]);
    // A plain read of the run names no sign-in: only the wait on the agent's own run does, so an agent that reads an old
    // run never starts a sign-in the person did not ask for.
    expect((await cli(["run", id, "--json"], cfg)).doc.next).toBeUndefined();
    const t = await cli(["run", id, "--wait", "--until", "done"], cfg);
    expect(t.out).toContain(said);
    // The end's sentence says the way on once: no step row beside it says it again.
    expect(t.out).not.toContain("the owner authorizes a new sign-in");
    // A RIGHTNOW_TOKEN cannot sign in again in place (login refuses while it is set): no next, and the token's own way on.
    const fixedSaid = "It ended before it was paid, so nothing was charged. To start it again, unset RIGHTNOW_TOKEN and run rightnow login --request, or set a token from a sign-in made that way, then run the same rightnow optimize line.";
    const fixed = await cli(["run", id, "--wait", "--until", "done", "--json"]);
    expect(fixed.doc.next).toBeUndefined();
    for (const out of [(await cli(["run", id])).out, (await cli(["run", id, "--wait", "--until", "done"])).out]) {
      expect(out).toContain(fixedSaid);
      expect(out).not.toContain(said);
    }
    api.runAnswers.delete(id);
  }, 60_000);
});

describe("a run that already exists is followed by one line", () => {
  test("a check that names the open run, and an open run refused at the check or the ask, all name the wait for the end", async () => {
    const id = "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e52";
    const follow = ["rightnow", "run", id, "--wait", "--until", "done", "--json"];
    try {
      api.checkAnswer = { status: 200, body: { model: "org/model-7B", gpu: "b200", count: 1, reach: "quote_at_once", step: "pay_run", open_order_id: id } };
      const named = await cli(["check", "org/model-7B", "--gpu", "b200", "--count", "1", "--json"]);
      expect(named.doc.next.map((n: { argv: string[] }) => n.argv)).toEqual([follow]);
      api.checkAnswer = { status: 409, body: { error: { code: "request_open_exists", data: { order_id: id } } } };
      const checked = await cli(["check", "org/model-7B", "--gpu", "b200", "--count", "1", "--json"]);
      expect(checked.doc.next.map((n: { argv: string[] }) => n.argv)).toEqual([follow]);
      expect(checked.doc.error.hint).toBe(`Nothing was asked. Follow that run: ${follow.join(" ")}.`);
      api.orderAnswer = { status: 409, body: { error: { code: "request_open_exists", data: { order_id: id } } } };
      const asked = await cli(["optimize", "org/model-7B", "--gpu", "b200", "--count", "1", "--json"]);
      expect(asked.doc.next.map((n: { argv: string[] }) => n.argv)).toEqual([follow]);
      expect(asked.doc.error.hint).toBe(`Nothing was asked. Follow that run: ${follow.join(" ")}.`);
      // RightNow does not name it: the runs list finds it, and the hint names the same wait for the end to follow it.
      api.orderAnswer = { status: 409, body: { error: { code: "request_open_exists" } } };
      const unnamed = await cli(["optimize", "org/model-7B", "--gpu", "b200", "--count", "1", "--json"]);
      expect(unnamed.doc.next.map((n: { argv: string[] }) => n.argv)).toEqual([["rightnow", "runs", "--json"]]);
      expect(unnamed.doc.error.hint).toBe("Nothing was asked. Find that run with rightnow runs --json and follow it with rightnow run <id> --wait --until done --json.");
    } finally {
      api.checkAnswer = null;
      api.orderAnswer = null;
    }
  }, 30_000);
});
