import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { OWN_ROAD } from "../src/own/ship.ts";
import type { Session } from "../src/auth/session.ts";
import { find } from "../src/commands.ts";
import { parse } from "../src/core/args.ts";
import { CliError, EXIT } from "../src/core/errors.ts";
import { BEFORE_START, beforeStart, emitError, fitHint, type AgentEvent, type Io } from "../src/core/output.ts";
import { beside, liveLine, motionOn, still, type LiveTerminal } from "../src/core/live.ts";
import { authorizeWait, readRun, stageList, tick, waitForRun, watchRun, withDetail, WATCH_RUN_MS, type RunFeed, type WaitClock } from "../src/remote.ts";
import { onPersonsScreen } from "../src/core/screen.ts";
import { colourOn, marks } from "../src/core/style.ts";
import { lostLine, readEvent, RECONNECT_GIVE_UP_MS } from "../src/logs/logs.ts";
import { fakeApi, type Fake } from "./fake-api.ts";
import { Glass } from "./glass.ts";
import { measuredOffer } from "./measured-offer.ts";

// The words of a release without the road to a person's own computer. With it: same-as-the-page.test.ts.
const roadHere = OWN_ROAD.open;
beforeAll(() => { OWN_ROAD.open = false; });
afterAll(() => { OWN_ROAD.open = roadHere; });

// `rightnow run RUN --watch`: the reference CLI's re-attach in our words. The run page first, a line per move, the pay
// page once, the run's stages as a tree as they finish, one live line that moves while it waits, Ctrl-C stops following
// and never the run, and the end is by outcome as `run --wait --until done` ends, with the run's page again.

const TOKEN = "at_" + "w2a3t4c5".repeat(6);
let api: Fake;
const sessionFor = (base: string): Session => ({ base, env: {}, fixed: true, creds: { api: base, access_token: TOKEN, refresh_token: "", expires_utc: "9999-12-31T00:00:00Z", workspace: { id: "", name: "" } } });

/** A clock that moves only when slept on; `onSleep` runs after each sleep (the run moves meanwhile). */
function testClock(onSleep: (slept: number[]) => void = () => {}): WaitClock {
  let t = 1_000_000;
  const slept: number[] = [];
  return { now: () => t, sleep: async (ms) => { t += ms; slept.push(ms); onSleep(slept); } };
}

/** A person's terminal by default (stdout and stderr both one); `lines` are stderr's, `outs` stdout's, colour codes left out. */
function ioFor(json = false, tty: { out: boolean; err: boolean } = { out: true, err: true }): Io & { lines: string[]; outs: string[]; events: AgentEvent[] } {
  const lines: string[] = [];
  const outs: string[] = [];
  const events: AgentEvent[] = [];
  const plain = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");
  return { out: (s) => outs.push(plain(s)), err: (s) => lines.push(plain(s)), json, tty, onEvent: json ? (e) => events.push(e) : undefined, lines, outs, events };
}

beforeAll(() => {
  api = fakeApi();
  api.tokens.add(TOKEN);
});
afterAll(() => api.stop());

const payRun = (id: string) => ({
  state: "waiting", kit_state: "locked", waiting_on: "payment", step: { code: "pay_run", who: "owner" },
  pay_url: `https://www.rightnowai.co/dashboard/optimizations/${id}`,
});

const pullKit = (id: string) => ({
  state: "confirmed", kit_state: "payment_pending", step: { code: "pull_kit", who: "customer" },
  kit: { kit_id: "kit_" + id, state: "payment_pending", reason: "first" },
});

describe("rightnow run RUN --watch", () => {
  test("the run page first, a line per move, the pay page once, and it ends at kit ready with exit 0", async () => {
    const id = "run_watch001";
    api.runAnswers.set(id, payRun(id));
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const clock = testClock((slept) => {
      if (slept.length === 1) api.runAnswers.set(id, payRun(id));
      if (slept.length === 2) api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "nobody" } });
      if (slept.length === 4) api.runAnswers.set(id, pullKit(id));
    });
    const io = ioFor();
    const r = await watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
    expect(io.lines[0]).toBe(`View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`);
    // Each line's mark follows the run: the person's step, still going, then done. The pay page is said once, under the
    // person's mark, so it is painted as their step.
    expect(io.lines.slice(1)).toEqual([
      "Ctrl-C stops watching. Your run continues.",
      "● waiting, kit not ready",
      fitHint(BEFORE_START, 80) + `\n● Your step: the owner pays on the run's page: https://www.rightnowai.co/dashboard/optimizations/${id}`,
      "○ running, kit not ready",
      "✓ confirmed, kit ready",
    ]);
    expect(r.exit).toBe("ok");
    expect((r.data as { outcome: string }).outcome).toBe("kit_ready");
    // Nothing went to stdout before the result, and the result does not say the end a second time. It ends with the
    // run's page and the one step: a watch of hours scrolls its first line away.
    expect(io.outs).toEqual([]);
    expect(r.text).not.toContain("Done after");
    const tail = r.text!.split("\n").slice(-2);
    expect(tail).toEqual([`View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`, `Next: rightnow deploy ${id} --expect-kit kit_${id} --no-send`]);
    expect(r.text!.match(/View the run at/g)).toHaveLength(1);
  });

  test("a watch of a run on their own GPUs says that place's words about money, once, and hands them to an agent", async () => {
    const id = "run_watchown", waits = { ...payRun(id), runs_on: "theirs" };
    for (const json of [false, true]) {
      api.runAnswers.set(id, waits);
      const session = sessionFor(api.url), first = await readRun(session, id);
      const clock = testClock(slept => { if (slept.length === 2) api.runAnswers.set(id, { ...pullKit(id), runs_on: "theirs" }); });
      const io = ioFor(json);
      await watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
      if (json) expect(io.events.filter(e => e.event === "run_waits_on_person").map(e => e.before_start)).toEqual([beforeStart(true)]);
      else {
        expect(io.lines.join("\n").split(fitHint(beforeStart(true), 80))).toHaveLength(2);
        expect(io.lines.join("\n")).not.toContain(fitHint(BEFORE_START, 80));
        expect(fitHint(beforeStart(true), 80).split("\n").every(line => line.length <= 80)).toBe(true);
      }
    }
  });

  test("in a pipe or a log the watch's lines go to stdout in order, before its result, and none to stderr", async () => {
    const id = "run_watch007";
    api.runAnswers.set(id, payRun(id));
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const clock = testClock((slept) => {
      if (slept.length === 1) api.runAnswers.set(id, pullKit(id));
    });
    const io = ioFor(false, { out: false, err: false });
    const r = await watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
    expect(io.lines).toEqual([]);
    // Each line carries its time, in UTC and saying so: a watch kept in a log is dated.
    expect(io.outs.every((l) => /^\d\d:\d\d:\d\d UTC  /.test(l))).toBe(true);
    expect(io.outs[0]!.slice(0, 12)).toBe("00:16:40 UTC");
    const lines = io.outs.join("\n").split("\n");
    expect(lines.every(l => l.startsWith("00:16:40 UTC  ") || /^\d\d:\d\d:\d\d UTC  /.test(l))).toBe(true);
    expect(lines.map((l) => l.slice(14))).toEqual([
      `View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`,
      "Ctrl-C stops watching. Your run continues.",
      "● waiting, kit not ready",
      ...fitHint(BEFORE_START, 80).split("\n"),
      `● Your step: the owner pays on the run's page: https://www.rightnowai.co/dashboard/optimizations/${id}`,
      "✓ confirmed, kit ready",
    ]);
    // Said once on stdout already: the result does not repeat the end, and names the run's page at its end.
    expect(r.text).not.toContain("Done after");
    expect(r.text!.split("\n").at(-2)).toBe(`View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`);
    expect(r.exit).toBe("ok");
  });

  test("a blocked redirected watch reads no further pages until its owner drains the lines", async () => {
    const id = "run_watch041";
    api.runAnswers.set(id, payRun(id));
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const io = ioFor(false, { out: false, err: false });
    const reached = Promise.withResolvers<void>();
    const ready = Promise.withResolvers<boolean>();
    io.watchDrain = () => { reached.resolve(); return ready.promise; };
    const reads = api.seen.length;
    const clock = testClock(() => api.runAnswers.set(id, pullKit(id)));
    const watching = watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
    await Promise.race([reached.promise, watching]);
    try {
      expect(io.outs).toHaveLength(4);
      expect(api.seen).toHaveLength(reads);
    } finally {
      ready.resolve(false);
    }
    const stopped = await watching;
    expect(stopped.exit).toBe("stopped");
    expect(stopped.text).toContain(`rightnow run ${id} --watch`);
    expect(api.seen).toHaveLength(reads);
  });

  test("a closed stage stream ends the watch before the run and detail reads", async () => {
    const id = "run_watch042";
    const session = sessionFor(api.url);
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    api.eventsAnswers.set(id, {
      order_state: "kit_delivered", poll_after_s: null,
      events: [{ seq: 1, stage: "measuring_stock", status: "done" }],
    });
    try {
      const first = await readRun(session, id);
      const io = ioFor(false, { out: false, err: false });
      const reads = api.seen.length;
      io.watchDrain = async () => !io.outs.some(line => line.includes("Measuring the original"));
      const clock = testClock(() => api.runAnswers.set(id, pullKit(id)));
      const result = await watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
      expect(io.outs.join("\n")).toContain("Measuring the original");
      expect(api.seen.slice(reads).map(q => q.path)).toEqual([`/optimizations/${id}/events`]);
      expect(result.exit).toBe("stopped");
      expect(result.next?.[0]?.arguments).toMatchObject({ id, watch: true });
    } finally {
      api.eventsAnswers.delete(id);
    }
  });

  test("with stdout sent to a file, the moves stay on the terminal and the file keeps the run page and the end", async () => {
    const id = "run_watch008";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const io = ioFor(false, { out: false, err: true });
    const r = await watchRun({ session, id, first, io, clock: testClock(() => api.runAnswers.set(id, pullKit(id))), env: {}, platform: "linux" });
    expect(io.lines[0]).toBe(`View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`);
    expect(io.outs).toEqual([]);
    expect(r.text!.split("\n")[0]).toBe(`View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`);
    expect(r.text).toMatch(/^. Done after \d+ s: the kit is ready\.$/m);
  });

  test("--json: one run_move event per move and one run_waits_on_person, and no human lines", async () => {
    const id = "run_watch002";
    api.runAnswers.set(id, payRun(id));
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const clock = testClock((slept) => {
      if (slept.length === 1) api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "nobody" } });
      if (slept.length === 2) api.runAnswers.set(id, pullKit(id));
    });
    const io = ioFor(true);
    await watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
    expect(io.lines).toEqual([]);
    expect(io.outs).toEqual([]);
    expect(io.events.filter((e) => e.event === "run_waits_on_person")).toEqual([{ event: "run_waits_on_person", action: "pay", link: `https://www.rightnowai.co/dashboard/optimizations/${id}`, before_start: BEFORE_START }]);
    expect(io.events.filter((e) => e.event === "run_move").map((e) => e.state)).toEqual(["measuring", "confirmed"]);
  });

  for (const json of [false, true]) {
    for (const available of [false, true]) {
      test("a watch shows each current owner step once, JSON " + json + ", kit offered " + available, async () => {
        const id = "run_actions01";
        const page = payRun(id).pay_url, kit = page + "?tab=kit#run-kit";
        const session = sessionFor(api.url);
        const io = ioFor(json);
        const stop = new AbortController();
        const { summary: offer, detail } = measuredOffer(kit);
        api.runAnswers.set(id, { ...payRun(id), order: offer.order });
        api.detailAnswers.set(id, detail.one_job);
        api.liveAnswers.set(id, { ...detail.live, kit: available ? "for_sale" : "ready",
          money: { at_most_cents: 9000, held_cents: 9000, charged_cents: 7000, returned_cents: 2000, return_reason: "unused" } });
        try {
          const first = await readRun(session, id);
          const clock = testClock(sleeps => {
            if (sleeps.length === 2) api.runAnswers.set(id, { state: "measuring", kit_state: "locked", order: offer.order });
            if (sleeps.length === 4) api.runAnswers.set(id, offer);
            if (sleeps.length === 6) api.runAnswers.set(id, { ...offer, trace: { accepted: true, rows: 1 } });
            if (sleeps.length >= 8) stop.abort();
          });
          const r = await watchRun({ session, id, first, io: { ...io, signal: stop.signal }, clock, env: {}, platform: "linux" });
          expect(r.exit).toBe("stopped");
          const links = available ? [page, kit] : [page];
          if (json) {
            expect(io.events.filter(e => e.event === "run_waits_on_person").map(e => e.link)).toEqual(links);
            expect(io.events.filter(e => e.event === "run_waits_on_person" && e.before_start).map(e => e.link)).toEqual([page]);
            expect(io.lines).toEqual([]);
            expect(io.outs).toEqual([]);
            expect(JSON.stringify(io.events)).not.toMatch(/faster than stock|charged_cents|gain_pct/);
          } else {
            const prompts = io.lines.filter(s => s.includes("Your step:"));
            expect(prompts.map(s => s.slice(s.indexOf("https:")))).toEqual(links);
            expect(prompts.some(s => s.includes("buy the kit"))).toBe(available);
            const text = io.lines.join("\n");
            if (available) {
              const beforeBuy = text.slice(0, text.indexOf("buy the kit"));
              expect(beforeBuy).toContain("confirmed, kit offered");
              expect(beforeBuy).toMatch(/stock +3\.29 ms per token with 4 requests at once/);
              expect(beforeBuy).toMatch(/yours +3\.00 ms per token with 4 requests at once, 9\.50% faster than stock/);
              expect(beforeBuy).toMatch(/outputs +identical outputs on the tested requests, 4 requests at once/);
              expect(beforeBuy).toMatch(/charged +USD 70\.00/);
              expect(beforeBuy).toMatch(/returned +USD 20\.00 \(unused\)/);
              expect(text.match(/9\.50% faster than stock/g)).toHaveLength(1);
            } else expect(text).not.toMatch(/faster than stock|identical outputs|charged +(?:\$|USD)/);
          }
        } finally {
          api.runAnswers.delete(id);
          api.liveAnswers.delete(id);
          api.detailAnswers.delete(id);
        }
      });
    }
  }

  for (const output of ["pipe", "redirected", "order amounts", "updated amounts"]) {
    test("reattaching to an offer shows the result before Buy and follows through delivery, " + output, async () => {
      const id = "run_offer002", session = sessionFor(api.url);
      const { summary, detail } = measuredOffer(payRun(id).pay_url + "?tab=kit#run-kit");
      const redirected = output === "redirected";
      const changed = output === "updated amounts";
      const cost = changed || output === "order amounts" ? { held_cents: 500, charged_cents: 500, returned_cents: 0 } : undefined;
      const job = { ...detail.one_job, cost };
      const io = ioFor(false, { out: false, err: redirected });
      const stop = new AbortController();
      try {
        api.runAnswers.set(id, summary);
        api.liveAnswers.set(id, detail.live);
        api.detailAnswers.set(id, job);
        const first = await withDetail(session, await readRun(session, id));
        const clock = testClock(sleeps => {
          if (sleeps.length >= 8) stop.abort();
          if (sleeps.length !== 2) return;
          api.runAnswers.set(id, { ...summary, ...pullKit(id), waiting_on: "none" });
          api.liveAnswers.set(id, { ...detail.live, kit: "ready" });
          api.detailAnswers.set(id, { ...job, cost: changed ? { held_cents: 500, charged_cents: 475, returned_cents: 25 } : cost,
            kits: [{ ...detail.one_job.kits[0], kit_id: "kit_" + id, state: "ready" }] });
        });
        const r = await watchRun({ session, id, first, io: { ...io, signal: stop.signal }, clock, env: {}, platform: "linux" });
        const report = (redirected ? io.lines : io.outs).join("\n");
        expect(report).toMatch(/9\.50% faster than stock[\s\S]*Your step: buy the kit[\s\S]*kit ready/);
        if (cost) {
          expect(report).toMatch(/charged +USD 5\.00[\s\S]*returned +USD 0\.00[\s\S]*Your step: buy the kit/);
          expect(r.text).not.toMatch(/charged +USD 5\.00|returned +USD 0\.00/);
          if (changed) expect(r.text).toMatch(/charged +USD 4\.75[\s\S]*returned +USD 0\.25/);
        } else expect(report).not.toMatch(/charged|returned|(?:\$|USD)/);
        if (!redirected) for (const line of report.split("\n")) expect(line).toMatch(/^\d\d:\d\d:\d\d UTC  /);
        expect(r.exit).toBe("ok");
        expect(r.text).toContain("Next: rightnow deploy");
        expect(r.text!.includes("9.50% faster than stock")).toBe(redirected || changed);
        expect(r.data).toMatchObject({ outcome: "kit_ready", result: { best: { gain_pct: 9.5 } } });
      } finally {
        api.runAnswers.delete(id);
        api.liveAnswers.delete(id);
        api.detailAnswers.delete(id);
      }
    });
  }

  test("no gain ends with exit refused (3), a failed run with exit failed (1), as --wait --until done ends", async () => {
    const session = sessionFor(api.url);
    for (const [id, state, exit] of [["run_watch003", "no_gain", "refused"], ["run_watch004", "failed", "failed"]] as const) {
      api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
      const first = await readRun(session, id);
      const r = await watchRun({ session, id, first, io: ioFor(), clock: testClock(() => api.runAnswers.set(id, { state, kit_state: "none" })), env: {}, platform: "linux" });
      expect(r.exit, id).toBe(exit);
      expect((r.data as { outcome: string }).outcome, id).toBe(state);
    }
  });

  test("a run its live view says was cancelled before it started ends the watch as cancelled (9), with the run page's words for it", async () => {
    const session = sessionFor(api.url);
    const id = "run_watch010";
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked" });
    api.liveAnswers.set(id, { schema: "optimization-run-live.v1", phase: "ended", result: "cancelled", tries: [], stop: { can: false, requested_at: null },
      money: { at_most_cents: 9000, held_cents: 9000, charged_cents: 0, returned_cents: 9000, return_reason: "unused" } });
    try {
      const first = await readRun(session, id);
      const io = ioFor();
      const r = await watchRun({ session, id, first, io, clock: testClock(() => api.runAnswers.set(id, { state: "failed", kit_state: "locked" })), env: {}, platform: "linux" });
      expect(r.exit).toBe("ended");
      expect(r.data).toMatchObject({ outcome: "ended", run_cancelled: true });
      expect(r.text).toMatch(/^ {2}result +Cancelled$/m);
      expect(io.lines.join("\n")).not.toMatch(/failed|✗/);
      expect(io.lines.at(-1)).toBe("○ cancelled, kit none");
      expect(r.text).toMatch(/^ {2}returned +USD 90\.00 \(unused\)$/m);
      expect(r.text).not.toMatch(/failed/);
    } finally {
      api.runAnswers.delete(id);
      api.liveAnswers.delete(id);
    }
  });

  test("Ctrl-C stops following, never the run, and names the line that follows it again", async () => {
    const id = "run_watch005";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const stop = new AbortController();
    const io = { ...ioFor(), signal: stop.signal };
    const r = await watchRun({ session, id, first, io, clock: testClock((slept) => { if (slept.length === 2) stop.abort(); }), env: {}, platform: "linux" });
    expect((r.data as { following: boolean }).following).toBe(false);
    // The way back, as the reference CLI's detached run says it: the run's page, the line that follows it again, its log.
    // main.ts exits 130 after it (tests/ctrl-c.test.ts).
    expect(r.text!.split("\n")).toEqual([
      "○ Stopped following. No stop request was sent.",
      `  View     https://www.rightnowai.co/dashboard/optimizations/${id}`,
      `  Follow   rightnow run ${id} --watch`,
      `  Logs     rightnow logs ${id} --follow`,
    ]);
    expect(r.next).toEqual([{ argv: ["rightnow", "run", id, "--watch", "--json"], tool: null, arguments: { id, watch: true } }]);
    // Its own exit is the stop's, 130 (EXIT.stopped), as main.ts ends it.
    expect(r.exit).toBe("stopped");
    expect(EXIT[r.exit!]).toBe(130);
  });

  test("--watch takes no --wait, --until or --timeout, and is not a tool call over MCP", async () => {
    const { cmd } = find(["run"])!;
    for (const extra of [["--wait"], ["--wait", "--until", "done"], ["--timeout", "60"]]) {
      const e = await cmd.run(parse(["run", "run_watch006", "--watch", ...extra], new Set(["wait", "watch"])), ioFor()).catch((x) => x);
      expect(e, extra.join(" ")).toBeInstanceOf(CliError);
      expect((e as CliError).exit).toBe("usage");
    }
    const mcp = await cmd.run(parse(["run", "run_watch006", "--watch"], new Set(["wait", "watch"])), { ...ioFor(true), waitCapS: 50 }).catch((x) => x);
    expect((mcp as CliError).exit).toBe("usage");
    expect((mcp as CliError).hint).toContain("--wait --until done");
  });

  test("the check mark falls back to + on the old Windows console", () => {
    expect(tick({}, "linux")).toBe("✓");
    expect(tick({}, "win32")).toBe("+");
    expect(tick({ WT_SESSION: "1" }, "win32")).toBe("✓");
  });
});

/** A terminal for the live line that keeps what it was sent, and a ticker the test moves by hand. */
function liveTerm(cols = 100) {
  const writes: string[] = [];
  const ticks: (() => void)[] = [];
  const term: LiveTerminal = { write: (s) => void writes.push(s), columns: () => cols, tty: () => true };
  return { term, writes, ticks, ticker: (tick: () => void) => { ticks.push(tick); return () => void ticks.splice(0); } };
}

const ERASED = "\r\u001b[2K", XTERM = { env: { TERM: "xterm", NO_COLOR: "1" }, platform: "linux" };
test("a line from the other half of the window comes only after the moving line was erased, and that one stands below it again", () => {
  const t = liveTerm(), all: string[] = [], line = liveLine(ioFor(), { ...XTERM, term: t.term, ticker: t.ticker });
  t.term.write = s => void all.push(s);
  line.set(() => "the run is followed");
  beside(() => all.push("a piece works here\n"), t.term);
  expect(all).toEqual([`${ERASED}the run is followed`, ERASED, "a piece works here\n", `${ERASED}the run is followed`]);
  line.stop();
  all.length = 0;
  beside(() => all.push("and without a line\n"), t.term);
  expect(all).toEqual(["and without a line\n"]);
});

test("a window has one moving line: the newest that says something, and the one before it once that is done", () => {
  const t = liveTerm(), now = () => t.writes.at(-1), one = () => liveLine(ioFor(), { ...XTERM, term: t.term, ticker: tick => { t.ticks.push(tick); return () => void t.ticks.splice(t.ticks.indexOf(tick), 1); } });
  const lend = one(), watch = one();
  lend.set(() => "lent");
  expect(now()).toBe(`${ERASED}lent`);
  watch.set(() => "followed");
  expect(now()).toBe(`${ERASED}followed`);
  for (const tick of [...t.ticks]) tick();
  lend.draw();
  expect(now()).toBe(`${ERASED}followed`);
  watch.set(null);
  expect(now()).toBe(`${ERASED}lent`);
  watch.set(() => "followed");
  watch.stop();
  expect(now()).toBe(`${ERASED}lent`);
  lend.stop();
  expect(now()).toBe(ERASED);
});

test("a question has the bottom row for itself: nothing moves under it, and what others print waits for the answer", async () => {
  const t = liveTerm(), all: string[] = [], line = liveLine(ioFor(), { ...XTERM, term: t.term, ticker: t.ticker }), answer = Promise.withResolvers<boolean>();
  t.term.write = s => void all.push(s);
  line.set(() => "moves");
  const asked = still(() => answer.promise, t.term);
  all.length = 0;
  for (const tick of [...t.ticks]) tick();
  beside(() => all.push("a stage is over\n"), t.term);
  expect(all).toEqual([]);
  answer.resolve(true);
  expect(await asked).toBe(true);
  expect(all).toEqual(["a stage is over\n", `${ERASED}moves`]);
  line.stop();
});

test("what Ctrl-C does now is never cut, whatever else has to go", () => {
  const says = "Ctrl-C ends this paid run for good", shown = (cols: number, words: string) => {
    const t = liveTerm(cols), line = liveLine(ioFor(), { ...XTERM, term: t.term, ticker: t.ticker });
    line.set(() => words, () => says);
    line.stop();
    return t.writes[0]!.replace(ERASED, "");
  };
  expect(shown(80, "Optimizing")).toBe(`Optimizing   ${says}`);
  for (const cols of [36, 40, 60, 80]) {
    const row = shown(cols, "Our agent writes and tests a version of a part of this model  12 min");
    expect(row.endsWith(says), `${cols} ${row}`).toBe(true);
    expect(Bun.stringWidth(row)).toBeLessThan(cols);
  }
  // The time stands whole before it, and the name of the work is what is cut.
  expect(shown(80, "Our agent writes and tests a version of a part of this model  12 min")).toMatch(/^Our agent writes .*[a-z]  12 min   Ctrl-C ends/);
});

test("a watch beside a piece of the run on this computer says what Ctrl-C does there at each moment, also where RightNow is lost", async () => {
  const id = "run_beside01", session = sessionFor(api.url), t = liveTerm(100), io = ioFor(), frames: string[] = [];
  api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
  io.holds = "Ctrl-C ends this paid run";
  const clock = testClock(slept => {
    for (const tick of [...t.ticks]) tick();
    frames.push(t.writes.at(-1)!);
    // The piece is over, and the run goes on at RightNow.
    if (slept.length === 2) io.holds = undefined;
    if (slept.length === 4) api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
  });
  await watchRun({ session, id, first: await readRun(session, id), io, clock, env: XTERM.env, platform: "linux", term: t.term, ticker: t.ticker });
  expect(frames[0]).toEndWith("   Ctrl-C ends this paid run");
  expect(io.lines).not.toContain("Ctrl-C stops watching. Your run continues.");
  expect(frames[3]).not.toContain("Ctrl-C");
  expect([lostLine(null, true), lostLine(null, true, "Ctrl-C ends this paid run")]).toEqual(["Lost RightNow, trying again. Ctrl-C stops following, not the run.", "Lost RightNow, trying again. Ctrl-C ends this paid run."]);
});

test("a person who has to press Authorize sees a line that moves, and what Ctrl-C does there with and without an order", async () => {
  const shown = async (order: Io["order"], io = ioFor(), seconds = 600, columns = 120) => {
    const t = liveTerm();
    t.term.columns = () => columns;
    io.order = order;
    const line = await onPersonsScreen([], () => authorizeWait(io, seconds, { term: t.term, ticker: t.ticker, env: XTERM.env }));
    line?.stop();
    return line === null ? null : t.writes[0]!.replace(ERASED, "");
  };
  expect(await shown("preparing")).toMatch(/^\S Waiting for you to press Authorize, up to 10 minutes   0:00   Ctrl-C stops, nothing is ordered$/);
  // The number is the wait's own, and a narrow window keeps it.
  expect(await shown("preparing", ioFor(), 600, 80)).toMatch(/^\S Press Authorize, up to 10 minutes   0:00   Ctrl-C stops, nothing is ordered$/);
  expect(await shown(undefined, ioFor(), 300, 80)).toMatch(/^\S Press Authorize, up to 5 minutes   0:00   Ctrl-C ends the wait, not the page$/);
  expect(await shown(undefined, ioFor(), 45)).toContain("up to 45 seconds");
  expect(await shown(undefined)).toMatch(/   0:00   Ctrl-C ends the wait, not the page$/);
  // Nothing moves for --json, and nothing for a reader who is no person at a screen: they read the line of before.
  expect(await shown(undefined, ioFor(true))).toBeNull();
  expect(authorizeWait(ioFor(), 600, { term: liveTerm().term, env: XTERM.env })).toBeNull();
});

test("the live line is cut by the cells a terminal shows, never inside a sign, and a screen of one cell gets none", () => {
  const shown = (cols: number, words: string) => {
    const t = liveTerm(cols);
    const line = liveLine(ioFor(false, { out: true, err: true }), { env: { TERM: "xterm" }, platform: "linux", term: t.term, ticker: t.ticker });
    line.set(() => words);
    for (const tick of [...t.ticks]) tick();
    line.stop();
    return t.writes.map((w) => Bun.stripANSI(w).replace(/[\r\n]/g, "")).filter((w) => w !== "");
  };
  for (const words of ["模型正在测量模型正在测量", "e\u0301".repeat(30), "👩‍🚀".repeat(20), "plain words that are longer than the screen"]) {
    const frames = shown(12, words);
    expect(frames.length, words).toBe(1);
    expect(Bun.stringWidth(frames[0]!), words).toBeLessThanOrEqual(11);
    // It ends where a whole sign ends: after the first one, the first two and so on.
    let so = "";
    const ends = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(words)].map((x) => (so += x.segment));
    expect(ends, words).toContain(frames[0]!);
  }
  expect(shown(1, "words")).toEqual([]);
});

const at = (s: number) => new Date(Date.UTC(2026, 11, 7, 9, 0, 0) + s * 1000).toISOString().replace(".000Z", "Z");
const ev = (stage: string, step: string, status: string, s: number, more: Record<string, unknown> = {}) => ({ source: "box", seq: s, at_utc: at(s), stage, step, status, ...more });

describe("a watch that loses RightNow (G20)", () => {
  /**
   * A stand-in in front of the API: while `down(elapsed)` says so, a run's reads answer a page that is not JSON (what a
   * proxy's error page looks like), and every such read is counted at the elapsed time it came.
   */
  function flaky(down: (elapsed: number) => boolean, elapsed: () => number) {
    const failed: number[] = [];
    const proxy = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const u = new URL(req.url);
        if (down(elapsed()) && u.pathname.startsWith("/optimizations/")) {
          failed.push(elapsed());
          return new Response("<html>bad gateway</html>", { status: 200, headers: { "content-type": "text/html" } });
        }
        return fetch(api.url + u.pathname + u.search, { method: req.method, headers: req.headers });
      },
    });
    return { url: `http://127.0.0.1:${proxy.port}`, failed, stop: () => proxy.stop(true) };
  }

  /** A clock that starts at 0 elapsed and moves only when slept on; `onSleep` sees the elapsed time after each sleep. */
  function elapsedClock(onSleep: (elapsed: number) => void = () => {}) {
    const t0 = 1_000_000;
    let t = t0;
    const clock: WaitClock = { now: () => t, sleep: async (ms) => { t += ms; onSleep(t - t0); } };
    return { clock, elapsed: () => t - t0 };
  }

  test("on a person's terminal it keeps following across its 600 s round, with one dim Lost line and one Back line", async () => {
    const id = "run_lost0001";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const c = elapsedClock((el) => {
      if (el >= 700_000) api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
    });
    // Down from 585 s to 640 s: the watch's first round of reads ends at 600 s, in the middle of it.
    const p = flaky((el) => el >= 585_000 && el < 640_000, c.elapsed);
    try {
      const session = sessionFor(p.url);
      const first = await readRun(session, id);
      const raw: string[] = [];
      const io = ioFor(false, { out: true, err: true });
      const err = io.err;
      io.err = (x) => {
        raw.push(x);
        err(x);
      };
      const r = await watchRun({ session, id, first, io, clock: c.clock, env: {}, platform: "linux" });
      // Reads failed on both sides of the round's end, and the watch went on to the end.
      expect(p.failed.some((el) => el < 600_000)).toBe(true);
      expect(p.failed.some((el) => el >= 600_000)).toBe(true);
      expect(r.exit).toBe("ok");
      expect((r.data as { outcome: string }).outcome).toBe("kit_ready");
      const lost = io.lines.filter((l) => l.startsWith("Lost RightNow"));
      const back = io.lines.filter((l) => l.startsWith("Back at"));
      expect(lost).toHaveLength(1);
      expect(back).toHaveLength(1);
      // On a terminal it keeps trying: no time limit is named.
      expect(lost[0]).toMatch(/^Lost RightNow at \d\d:\d\d:\d\d UTC, trying again\. Ctrl-C stops following, not the run\.$/);
      expect(back[0]).toMatch(/^Back at \d\d:\d\d:\d\d UTC, following again\.$/);
      expect(io.lines.indexOf(lost[0]!)).toBeLessThan(io.lines.indexOf(back[0]!));
      expect(io.lines.at(-1)).toBe("✓ confirmed, kit ready");
      // Dim, as a Next line is, wherever a terminal draws colour.
      const rawLost = raw.find((x) => x.includes("Lost RightNow"))!;
      expect(rawLost.startsWith("\u001b[2m")).toBe(colourOn(true));
      // Nothing of it on stdout before the result.
      expect(io.outs).toEqual([]);
    } finally {
      p.stop();
    }
  }, 60_000);

  test("under --json it says reconnecting and reconnected, and in a pipe its two lines are dated on stdout", async () => {
    const id = "run_lost0002";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const c = elapsedClock((el) => {
      if (el >= 200_000) api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
    });
    const p = flaky((el) => el >= 100_000 && el < 130_000, c.elapsed);
    try {
      const session = sessionFor(p.url);
      const json = ioFor(true, { out: false, err: false });
      await watchRun({ session, id, first: await readRun(session, id), io: json, clock: c.clock, env: {}, platform: "linux" });
      const tries = json.events.filter((e) => e.event === "reconnecting");
      expect(tries.length).toBeGreaterThan(0);
      expect(tries.map((e) => e.attempt)).toEqual(tries.map((_, i) => i + 1));
      expect(tries.every((e) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(String(e.last_ok_utc)))).toBe(true);
      expect(json.events.filter((e) => e.event === "reconnected")).toHaveLength(1);
      expect(json.lines).toEqual([]);
      expect(json.outs).toEqual([]);
    } finally {
      p.stop();
    }
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const c2 = elapsedClock((el) => {
      if (el >= 200_000) api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
    });
    const p2 = flaky((el) => el >= 100_000 && el < 130_000, c2.elapsed);
    try {
      const session = sessionFor(p2.url);
      const pipe = ioFor(false, { out: false, err: false });
      await watchRun({ session, id, first: await readRun(session, id), io: pipe, clock: c2.clock, env: {}, platform: "linux" });
      // Each line carries its own time, so the two lines say none again, and the pipe's tries are bounded.
      const said = pipe.outs.map((l) => l.slice(14));
      expect(said.filter((l) => l === "Lost RightNow, trying again for up to 10 min. Ctrl-C stops following, not the run.")).toHaveLength(1);
      expect(said.filter((l) => l === "Back, following again.")).toHaveLength(1);
      expect(pipe.lines).toEqual([]);
    } finally {
      p2.stop();
    }
  }, 60_000);

  test("without a terminal it gives up 10 minutes after the last read that answered, and the failure names the same watch", async () => {
    const id = "run_lost0003";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const c = elapsedClock();
    const p = flaky((el) => el >= 50_000, c.elapsed);
    try {
      const session = sessionFor(p.url);
      const io = ioFor(true, { out: false, err: false });
      const e = (await watchRun({ session, id, first: await readRun(session, id), io, clock: c.clock, env: {}, platform: "linux" }).catch((x) => x)) as CliError;
      expect(e).toBeInstanceOf(CliError);
      expect([e.code, e.exit]).toEqual(["server", "network"]);
      // The last read that answered was before 50 s: it gave up 10 minutes after it, never sooner, never much later.
      expect(c.elapsed()).toBeGreaterThanOrEqual(50_000 + RECONNECT_GIVE_UP_MS - 5_000);
      expect(c.elapsed()).toBeLessThanOrEqual(50_000 + RECONNECT_GIVE_UP_MS);
      expect(e.next?.at(-1)).toEqual({ argv: ["rightnow", "run", id, "--watch", "--json"], tool: null, arguments: { id, watch: true } });
      // A person reads the same watch as the Next line under the hint.
      const err: string[] = [];
      emitError({ out: () => {}, err: (x) => void err.push(x), json: false }, "run", e);
      expect(err.join("\n")).toContain(`Next: rightnow run ${id} --watch`);
    } finally {
      p.stop();
    }
  }, 60_000);

  test("a failure that is not RightNow lost ends it at once, with the same watch as its last next", async () => {
    const id = "run_lost0004";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const c = elapsedClock();
    // The sign-in ended mid-watch: RightNow answers 401 to the run's reads.
    const proxy = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const u = new URL(req.url);
        if (c.elapsed() >= 20_000 && u.pathname.startsWith("/optimizations/")) return Response.json({ error: { code: "token_expired" } }, { status: 401 });
        return fetch(api.url + u.pathname + u.search, { method: req.method, headers: req.headers });
      },
    });
    try {
      const session = sessionFor(`http://127.0.0.1:${proxy.port}`);
      const io = ioFor(false, { out: true, err: true });
      const e = (await watchRun({ session, id, first: await readRun(session, id), io, clock: c.clock, env: {}, platform: "linux" }).catch((x) => x)) as CliError;
      // A token this terminal was given (RIGHTNOW_TOKEN) that ended: refused at once, with its own code, and no next
      // step (a fixed sign-in cannot be made again here, so following the run again would answer the same at once).
      expect([e.code, e.exit]).toEqual(["token_expired", "auth"]);
      expect(c.elapsed()).toBeLessThan(60_000);
      expect(e.next ?? []).toEqual([]);
      expect(io.lines.filter((l) => l.startsWith("Lost RightNow"))).toEqual([]);
    } finally {
      proxy.stop(true);
    }
  }, 60_000);
});

describe("the run's stages in a watch", () => {
  test("a long gap names the last status until a fresh stage arrives, even with successful repeat reads", async () => {
    const id = "run_quiet001";
    const t = liveTerm(60);
    const io = ioFor();
    const event = ev("preparing", "fetching_weights", "started", 0);
    const update = ev("measuring_stock", "stock_measured", "started", 61);
    const events = (rows: typeof event[]) => api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: rows });
    events([event]);
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const session = sessionFor(api.url);
    const frames = new Map<number, string>();
    const clock = testClock(sleeps => {
      const at = sleeps.reduce((total, delay) => total + delay, 0);
      for (const tick of t.ticks) tick();
      frames.set(at, t.writes.at(-1) ?? "");
      if (at >= 70_000) events([event, update]);
      if (at >= 90_000) api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
    });
    const r = await watchRun({ session, id, first: await readRun(session, id), io, clock,
      env: { NO_COLOR: "1" }, platform: "linux", term: t.term, ticker: t.ticker });
    expect(r.exit).toBe("ok");
    expect(frames.get(50_000)).toContain("Preparing");
    expect(frames.get(60_000)).toContain("No change for 1 min");
    expect(frames.get(60_000)).toContain("Preparing");
    expect(frames.get(80_000)).toContain("Measuring the original");
    expect(frames.get(80_000)).not.toContain("No change");
    expect(io.lines.join("\n")).not.toContain("No change");
    expect(io.outs).toEqual([]);
  });

  test("a run on the person's own machine: the watch says when it waits for that machine and how it goes on, once, in the live line too", async () => {
    const id = "run_ownmachine1";
    const runs = (own_run: object, more: object = {}) => ({ state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" }, runs_on: "theirs", own_run, ...more });
    const away = (last: string) => runs({ state: "away", last_heard_utc: last, returns_by_utc: "2026-12-23T10:00:00Z" });
    const session = sessionFor(api.url);
    const follow = async (json: boolean, tty: { out: boolean; err: boolean }) => {
      api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 5, events: [ev("measuring_stock", "stock_measured", "started", 0)] });
      api.runAnswers.set(id, runs({ state: "working" }));
      const t = liveTerm(100), io = ioFor(json, tty), frames = new Map<number, string>();
      const clock = testClock(sleeps => {
        const at = sleeps.reduce((total, delay) => total + delay, 0) / 1000;
        for (const beat of t.ticks) beat();
        frames.set(at, t.writes.at(-1) ?? "");
        // Two tests follow one another, then it falls silent, is heard once more, comes back, and rests by its hours.
        if (at === 20) api.runAnswers.set(id, runs({ state: "idle" }));
        if (at === 40) api.runAnswers.set(id, away("2026-12-23T09:00:00Z"));
        if (at === 80) api.runAnswers.set(id, away("2026-12-23T09:01:00Z"));
        if (at === 120) api.runAnswers.set(id, runs({ state: "working" }));
        if (at === 160) api.runAnswers.set(id, runs({ state: "resting", rests_until_utc: "2026-12-23T18:00:00Z" }));
        if (at === 200) api.runAnswers.set(id, { state: "confirmed", kit_state: "ready", runs_on: "theirs", own_run: { state: "away" } });
      });
      const r = await watchRun({ session, id, first: await readRun(session, id), io, clock, env: { NO_COLOR: "1" }, platform: "linux", term: t.term, ticker: t.ticker });
      expect(r.exit).toBe("ok");
      return { io, frames, r };
    };
    try {
      const AWAY = ["  Your machine has not answered since 2026-12-23 09:00 UTC.", "  Open its window. The run goes on where it stopped.", "  If it does not come back by 2026-12-23 10:00 UTC, the run ends.", "  The run's page shows the command for that machine."];
      const lines = [`View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`, "Ctrl-C stops watching. Your run continues.", "○ running, kit not ready", "  RightNow is measuring your original model. Nothing for you to do.", "○ machine away, kit not ready", ...AWAY, "○ running, kit not ready",
        "○ resting, kit not ready", "  Your machine rests until 2026-12-23 18:00 UTC.", "  The run goes on then, and resting costs nothing.", "✓ confirmed, kit ready"];
      const seen = await follow(false, { out: true, err: true });
      expect(seen.io.lines.join("\n").split("\n").filter(line => !/^ {2}\S .*(Measuring the original|Finishing)/.test(line))).toEqual(lines);
      expect(seen.frames.get(20)).toContain("Measuring the original");
      expect(seen.frames.get(70)).toContain("machine away");
      expect(seen.frames.get(70)).not.toContain("Measuring the original");
      expect(seen.frames.get(150)).toContain("Measuring the original");
      expect(seen.frames.get(190)).toContain("resting");
      // A log gets the same lines, each with its time, and an agent the closed word with each move.
      const piped = await follow(false, { out: false, err: false });
      expect(piped.io.outs.join("\n").split("\n").map(line => line.replace(/^\d\d:\d\d:\d\d UTC {2}/, "")).filter(line => !/^ {2}\S .*(Measuring the original|Finishing)/.test(line))).toEqual(lines);
      const agent = await follow(true, { out: false, err: false });
      expect(agent.io.events.filter(e => e.event === "run_move").map(e => [e.state, e.own_state])).toEqual([["measuring", "away"], ["measuring", "working"], ["measuring", "resting"], ["confirmed", "ended"]]);
      expect([...agent.io.lines, ...agent.io.outs]).toEqual([]);
    } finally {
      api.eventsAnswers.delete(id);
    }
  });

  test("a wait for one move ends when the person's own machine falls silent or comes back, and says what it was", async () => {
    const id = "run_ownmachine2", session = sessionFor(api.url);
    const at = (state: string, runs_on = "theirs") => api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" }, runs_on, own_run: { state } });
    const wait = async (from: string, to: string, runs_on?: string) => {
      at(from, runs_on);
      return waitForRun({ session, id, first: await readRun(session, id), capS: 30, clock: testClock(() => at(to, runs_on)) });
    };
    expect(await wait("working", "away")).toMatchObject({ changed: true, previous_state: "measuring", data: { own_run: { state: "away" } } });
    expect(await wait("away", "working")).toMatchObject({ changed: true, was: "machine away" });
    // One test after another is no move, and a run on our GPUs never has one of these.
    expect(await wait("working", "idle")).toMatchObject({ changed: false });
    const ours = await wait("working", "away", "ours");
    expect(ours.changed).toBe(false);
    expect(ours).not.toHaveProperty("was");
  });

  // queued (one host event with the GPUs), preparing (2 min), measuring stock, then kernel work under way. An off-list
  // stage and an off-list step come in too: neither is ever printed.
  const early = [
    { ...ev("queued", "leased", "done", 0), source: "host", gpu: "B200", count: 1 },
    ev("preparing", "fetching_weights", "started", 60, { eta_s: 120 }),
    ev("preparing", "gpu_starting", "done", 180),
    ev("secret_stage", "small_m_gemm", "done", 200),
    ev("measuring_stock", "stock_measured", "done", 400),
    ev("kernel_work", "kernel_candidate_tested", "started", 500, { eta_s: 2100 }),
    ev("kernel_work", "fused_gemm_xyz", "started", 520),
  ];
  const late = [...early, ev("kernel_work", "kernel_kept", "done", 2000), ev("packaging", "kit_built", "done", 2100), ev("done", "run_ended", "done", 2200)];
  // Each stage by its page's phrase, never its code: kernel work reads Optimizing, and packaging and done, which share
  // Finishing, are one line.
  const tree = [
    "  ✓ Waiting for a GPU       1x B200",
    "  ✓ Preparing               2 min",
    "  ✓ Measuring the original",
    "  ✓ Optimizing              25 min",
    "  ✓ Finishing               1 min 40 s",
  ];

  test("a watch sees the stage on the page that takes the run out of the queue, once", async () => {
    const id = "run_stage_queue";
    const session = sessionFor(api.url), io = ioFor();
    api.runAnswers.set(id, { state: "waiting", kit_state: "locked", step: { code: "queued", who: "us" } });
    const first = await readRun(session, id);
    const clock = testClock(slept => {
      if (slept.length < 3) {
        api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "timer" } });
        api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: [ev("measuring_stock", "stock_measured", "started", 60)] });
      } else {
        api.runAnswers.set(id, pullKit(id));
        api.eventsAnswers.set(id, { order_state: "kit_delivered", poll_after_s: null, events: [] });
      }
    });
    try {
      const result = await watchRun({ session, id, first, io, clock, env: { TERM: "dumb" }, platform: "linux" });
      expect(io.lines.filter(line => line.includes("Nothing for you to do."))).toEqual([
        "  RightNow is measuring your original model. Nothing for you to do.",
      ]);
      expect(result.text).not.toContain("Nothing for you to do.");
    } finally {
      api.runAnswers.delete(id);
      api.eventsAnswers.delete(id);
    }
  });

  test("a terminal draws a tree of finished stages under the run's line, in the server's order, with how long each took", async () => {
    const id = "run_stage001";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: early });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const clock = testClock((slept) => {
      if (slept.length === 3) {
        api.eventsAnswers.set(id, { order_state: "kit_delivered", poll_after_s: null, events: late });
        api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
      }
    });
    const io = ioFor();
    const t = liveTerm();
    const r = await watchRun({ session, id, first, io, clock, env: {}, platform: "linux", term: t.term, ticker: t.ticker });
    expect(io.lines).toEqual([
      `View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`,
      "Ctrl-C stops watching. Your run continues.",
      "○ running, kit not ready",
      ...tree.slice(0, 3),
      "  RightNow is trying new versions of your model. Nothing for you to do.",
      ...tree.slice(3),
      "✓ confirmed, kit ready",
    ]);
    // Nothing off the closed lists reaches a line, the live one included, and no stage or step code does either.
    for (const text of [...io.lines, ...t.writes, r.text!]) {
      expect(text).not.toContain("secret");
      expect(text).not.toContain("gemm");
      expect(text).not.toMatch(/kernel work|kernel tried|kernel_|leased|GPU reserved|fetching_weights|kit_built|run_ended|\bqueued\b/);
    }
    expect(r.exit).toBe("ok");
    api.eventsAnswers.delete(id);
  });

  test("the stage under way is the live line: it moves on its own, is erased before each line that stays, and is gone at the end", async () => {
    const id = "run_stage002";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: early });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const t = liveTerm();
    const timeline: string[] = [];
    const io = ioFor();
    const err = io.err;
    io.err = (s) => {
      timeline.push(`err:${s}`);
      err(s);
    };
    t.term.write = (s) => {
      t.writes.push(s);
      timeline.push(`term:${s}`);
    };
    const clock = testClock((slept) => {
      // While the wait sleeps the live line ticks on its own: four frames a second.
      for (const tick of [...t.ticks]) tick();
      if (slept.length === 3) {
        api.eventsAnswers.set(id, { order_state: "kit_delivered", poll_after_s: null, events: late });
        api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
      }
    });
    await watchRun({ session, id, first, io, clock, env: {}, platform: "linux", term: t.term, ticker: t.ticker });
    const frames = t.writes.filter((w) => w.length > 4);
    // The stage under way by its phrase and what is left, behind a spinner frame, never a step's own word.
    expect(frames.some((w) => /Optimizing +~35 min left/.test(w))).toBe(true);
    expect(frames.some((w) => /kernel/.test(w))).toBe(false);
    expect(frames.every((w) => w.startsWith("\r\u001b[2K"))).toBe(true);
    expect(new Set(frames.map((w) => w.match(/[\u2800-\u28ff]/)?.[0]).filter(Boolean)).size).toBeGreaterThan(1);
    // No going line stays in a terminal that has the live line: the tree holds finished stages only.
    expect(io.lines.some((l) => l.includes("○ Optimizing"))).toBe(false);
    // Each line that stays comes after the live line was erased, and the last thing sent to the terminal erases it.
    timeline.forEach((entry, i) => {
      if (!entry.startsWith("err:") || i === 0) return;
      const before = timeline.slice(0, i).filter((x) => x.startsWith("term:"));
      if (before.length) expect(before.at(-1), entry).toBe("term:\r\u001b[2K");
    });
    expect(t.writes.at(-1)).toBe("\r\u001b[2K");
    api.eventsAnswers.delete(id);
  });

  for (const result of ["stopped", "cancelled"]) {
    test("final detail resolves a coarse failure before marking the current stage or announcing a move to an agent " + result, async () => {
      const id = "run_stage_end";
      const session = sessionFor(api.url);
      try {
        for (const json of [false, true]) {
          api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
          api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: early });
          api.liveAnswers.set(id, { schema: "optimization-run-live.v1", phase: "ended", result,
            tries: [], stop: { can: false, requested_at: null } });
          const first = await readRun(session, id);
          const clock = testClock(sleeps => {
            if (sleeps.length < 2) return;
            api.eventsAnswers.set(id, { order_state: "failed", poll_after_s: null, events: [] });
            api.runAnswers.set(id, { state: "failed", kit_state: "none" });
          });
          const io = ioFor(json), t = liveTerm();
          const r = await watchRun({ session, id, first, io, clock, env: {}, platform: "linux", term: t.term, ticker: t.ticker });
          expect(r.exit).toBe("ended");
          expect(r.data).toMatchObject({ state: "failed", outcome: "ended" });
          expect([...io.lines, ...t.writes, r.text].join("\n")).not.toMatch(/failed|✗|✓ Optimizing/);
          if (json) expect(io.events.filter(e => e.event === "run_move").map(e => e.state)).toEqual([result]);
          else {
            expect(io.lines.some(line => line.startsWith("  ○ Optimizing"))).toBe(true);
            expect(io.lines.at(-1)).toBe("○ " + result + ", kit none");
            expect(t.writes.at(-1)).toBe("\r\u001b[2K");
          }
        }
      } finally {
        api.runAnswers.delete(id);
        api.eventsAnswers.delete(id);
        api.liveAnswers.delete(id);
      }
    });
  }

  for (const env of [{ TERM: "dumb" }, { RIGHTNOW_QUIET: "1" }] as const) test(`${Object.keys(env)[0]} shows each change once and keeps failures without motion`, async () => {
    const id = "run_stage003";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: early });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const failedLate = [...early, ev("kernel_work", "kernel_measured", "failed", 900)];
    const clock = testClock((slept) => {
      if (slept.length === 2) api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: failedLate });
      if (slept.length === 4) {
        api.eventsAnswers.set(id, { order_state: "failed", poll_after_s: null, events: failedLate });
        api.runAnswers.set(id, { state: "failed", kit_state: "none" });
      }
    });
    const io = ioFor();
    const t = liveTerm(24);
    const r = await watchRun({ session, id, first, io, clock, env, platform: "linux", term: t.term, ticker: t.ticker });
    expect(t.writes).toEqual([]);
    expect(io.lines).toEqual([
      `View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`,
      "Ctrl-C stops watching. Your run continues.",
      "○ running, kit not ready",
      ...tree.slice(0, 3),
      "  ○ Optimizing              ~35 min left",
      "  RightNow is trying new versions of your model. Nothing for you to do.",
      "  ○ Optimizing              failed",
      "  ✗ Optimizing              6 min 40 s",
      "✗ failed, kit none",
    ]);
    expect(r.exit).toBe("failed");
    api.eventsAnswers.delete(id);
  });

  test("in a pipe or a log the stages are lines on stdout with the server's time, in UTC and saying so", async () => {
    const id = "run_stage004";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: early });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const clock = testClock((slept) => {
      if (slept.length === 3) {
        api.eventsAnswers.set(id, { order_state: "kit_delivered", poll_after_s: null, events: late });
        api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
      }
    });
    const io = ioFor(false, { out: false, err: false });
    await watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
    expect(io.lines).toEqual([]);
    expect(io.outs.filter((l) => l.includes("    ✓ "))).toEqual([
      "09:00:00 UTC    ✓ Waiting for a GPU       1x B200",
      "09:03:00 UTC    ✓ Preparing               2 min",
      "09:06:40 UTC    ✓ Measuring the original",
      "09:33:20 UTC    ✓ Optimizing              25 min",
      "09:36:40 UTC    ✓ Finishing               1 min 40 s",
    ]);
    // The stage under way said once, by its phrase, and no step's word, on the list or off it.
    expect(io.outs.filter((l) => l.includes("○ Optimizing"))).toEqual(["09:08:20 UTC    ○ Optimizing              ~35 min left"]);
    expect(io.outs.join("\n")).not.toMatch(/kernel|gemm/);
    api.eventsAnswers.delete(id);
  });

  test("a target far below what the GPU can do is said once in an attempt, and never in place of the stage its line moves to", async () => {
    const id = "run_stage015";
    // RightNow's own line: it says that the work began too.
    const line = { source: "host", seq: 22, at_utc: "2026-12-22T09:03:41Z", stage: "kernel_work", step: "target_beyond", status: "started", eta_s: null, estimate: false, deadline_at: null, least_ms: 96.5, target_ms: 12 };
    const far = [...early.slice(0, 5), line], { least_ms: _, ...bare } = line;
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: far });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const clock = testClock((slept) => {
      if (slept.length === 2) api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, events: [...far, { ...line, seq: 23 }] });
      // A new attempt starts its list again, and this one names no time.
      if (slept.length === 3) api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 10, attempt: 2, restarted: true, events: [ev("measuring_stock", "stock_measured", "done", 900), { ...bare, seq: 31, at_utc: "2026-12-22T10:00:00Z" }] });
      if (slept.length === 5) {
        api.eventsAnswers.set(id, { order_state: "kit_delivered", poll_after_s: null, attempt: 2, restarted: true, events: [] });
        api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
      }
    });
    const io = ioFor(false, { out: false, err: false });
    await watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
    const said = io.outs.map((l) => l.slice(14)).filter((l) => /far below|Measuring the original|Optimizing|started again/.test(l));
    expect(said).toEqual([
      "  ✓ Measuring the original", "  Your target is far below what this GPU can do with this model. The work of this model alone takes about 96.5 ms.", "  ○ Optimizing",
      expect.stringContaining("attempt 2: the run started again"),
      "  ✓ Measuring the original", "  Your target is far below what this GPU can do with this model.", "  ○ Optimizing", expect.stringMatching(/✓ Optimizing/),
    ]);
    api.eventsAnswers.delete(id);
  });

  test("a watch reads the events at once, then at RightNow's pace, and the run itself within WATCH_RUN_MS", async () => {
    const id = "run_stage005";
    api.runAnswers.set(id, { state: "confirmed", kit_state: "locked", step: { code: "kit_locked", who: "owner" } });
    api.eventsAnswers.set(id, { order_state: "confirmed", poll_after_s: 600, events: [] });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const reads = () => api.seen.filter((s) => s.path === `/optimizations/${id}`).length;
    const before = reads();
    let sleeps: number[] = [];
    const clock = testClock((slept) => {
      sleeps = slept;
      // The kit opens without the order's state changing: the run read alone shows it.
      if (slept.reduce((a, b) => a + b, 0) >= 20_000) api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
    });
    const r = await watchRun({ session, id, first, io: ioFor(), clock, env: {}, platform: "linux" });
    expect(r.exit).toBe("ok");
    // The events at once, then RightNow's ten minutes held to the run read's 15 s: the kit that opened shows by then.
    expect(WATCH_RUN_MS).toBe(15_000);
    expect(sleeps).toEqual([0, WATCH_RUN_MS, WATCH_RUN_MS]);
    expect(reads() - before).toBe(3);
    api.eventsAnswers.delete(id);
  });

  /** The events read's and the run read's own counts for one run on the fake API. */
  const readsOf = (id: string) => ({
    run: api.seen.filter((s) => s.path === `/optimizations/${id}`).length,
    events: api.seen.filter((s) => s.path.startsWith(`/optimizations/${id}/events`)).length,
  });

  test("a watch reads the events at RightNow's pace when it is slower than the run read, never at the run read's 15 s", async () => {
    const id = "run_stage006";
    api.runAnswers.set(id, payRun(id));
    api.eventsAnswers.set(id, { order_state: "quoted", poll_after_s: 60, events: [] });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const before = readsOf(id);
    const stop = new AbortController();
    const clock = testClock((slept) => {
      if (slept.reduce((a, b) => a + b, 0) >= 150_000) stop.abort();
    });
    await watchRun({ session, id, first, io: { ...ioFor(), signal: stop.signal }, clock, env: {}, platform: "linux" });
    const after = readsOf(id);
    // Over 135 s of reads: the events at 0, 60 and 120 s as RightNow asked, and the run itself every 15 s.
    expect(after.events - before.events).toBe(3);
    expect(after.run - before.run).toBe(10);
    api.eventsAnswers.delete(id);
  });

  test("a move seen on a run read of its own says the stages since the last events read first, and the next round keeps RightNow's pace", async () => {
    const id = "run_stage007";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 60, events: early });
    const session = sessionFor(api.url);
    const first = await readRun(session, id);
    const before = readsOf(id);
    let sleeps: number[] = [];
    const clock = testClock((slept) => {
      sleeps = slept;
      const total = slept.reduce((a, b) => a + b, 0);
      // At 30 s kernel work finishes and packaging starts, and the run's step moves: the run read alone sees the move.
      if (total === 30_000) {
        api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 60, events: [...early, ev("kernel_work", "kernel_kept", "done", 2000), ev("packaging", "kit_built", "started", 2100)] });
        api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "settling", who: "us" } });
      }
      if (total === 120_000) {
        api.eventsAnswers.set(id, { order_state: "kit_delivered", poll_after_s: null, events: late });
        api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
      }
    });
    const io = ioFor();
    const t = liveTerm();
    const r = await watchRun({ session, id, first, io, clock, env: {}, platform: "linux", term: t.term, ticker: t.ticker });
    expect(r.exit).toBe("ok");
    // The finished stage comes before the move it led to, and every stage is said by the end.
    expect(io.lines).toEqual([
      `View the run at https://www.rightnowai.co/dashboard/optimizations/${id}`,
      "Ctrl-C stops watching. Your run continues.",
      "○ running, kit not ready",
      ...tree.slice(0, 3),
      "  RightNow is trying new versions of your model. Nothing for you to do.",
      tree[3],
      expect.stringMatching(/^○ running, kit not ready, /),
      ...tree.slice(4),
      "✓ confirmed, kit ready",
    ]);
    // Each wake is the run read's 15 s, and the round after the move waits out RightNow's pace, never a fresh 5 s.
    expect(sleeps).toEqual([0, ...Array(8).fill(WATCH_RUN_MS)]);
    const after = readsOf(id);
    // The events at 0 s, again at 30 s before the move was said, at 90 s (60 s later), and at 120 s before the end.
    expect(after.events - before.events).toBe(4);
    expect(after.run - before.run).toBe(9);
    api.eventsAnswers.delete(id);
  });

  test("an events read lost right after a move seen on the run read is read again before the move is said", async () => {
    const id = "run_stage008";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 60, events: early });
    // A front that answers the next events read with a proxy's error page once (not JSON: RightNow lost for a moment).
    let failEvents = false;
    const proxy = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const u = new URL(req.url);
        if (failEvents && u.pathname.endsWith("/events")) {
          failEvents = false;
          return new Response("<html>bad gateway</html>", { status: 200, headers: { "content-type": "text/html" } });
        }
        return fetch(api.url + u.pathname + u.search, { method: req.method, headers: req.headers });
      },
    });
    try {
      const session = sessionFor(`http://127.0.0.1:${proxy.port}`);
      const first = await readRun(session, id);
      const clock = testClock((slept) => {
        const total = slept.reduce((a, b) => a + b, 0);
        if (total === 30_000) {
          api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 60, events: [...early, ev("kernel_work", "kernel_kept", "done", 2000), ev("packaging", "kit_built", "started", 2100)] });
          api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "settling", who: "us" } });
          failEvents = true;
        }
        if (total >= 60_000) {
          api.eventsAnswers.set(id, { order_state: "kit_delivered", poll_after_s: null, events: late });
          api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
        }
      });
      const io = ioFor();
      const t = liveTerm();
      const r = await watchRun({ session, id, first, io, clock, env: {}, platform: "linux", term: t.term, ticker: t.ticker });
      expect(r.exit).toBe("ok");
      const at = (re: RegExp) => io.lines.findIndex((l) => re.test(l));
      const lostAt = at(/^Lost RightNow at /);
      const backAt = at(/^Back at /);
      const keptAt = io.lines.indexOf(tree[3]!);
      const movedAt = at(/^○ running, kit not ready, /);
      // The events read failed after the move was seen: it was read again, and its stage came before the move.
      expect(lostAt).toBeGreaterThan(0);
      expect(backAt).toBeGreaterThan(lostAt);
      expect(keptAt).toBeGreaterThan(backAt);
      expect(movedAt).toBeGreaterThan(keptAt);
      expect(io.lines.filter((l) => /^○ running, kit not ready, /.test(l))).toHaveLength(1);
      expect(io.lines.slice(-2)).toEqual([...tree.slice(4), "✓ confirmed, kit ready"]);
    } finally {
      proxy.stop(true);
      api.eventsAnswers.delete(id);
    }
  });

  /** A front that answers the run's events read with a proxy's error page (not JSON) while `down()` says so. */
  function eventsDown(down: () => boolean) {
    const proxy = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const u = new URL(req.url);
        if (down() && u.pathname.endsWith("/events")) return new Response("<html>bad gateway</html>", { status: 200, headers: { "content-type": "text/html" } });
        return fetch(api.url + u.pathname + u.search, { method: req.method, headers: req.headers });
      },
    });
    return { url: `http://127.0.0.1:${proxy.port}`, stop: () => proxy.stop(true) };
  }

  test("an events read that stays lost after the run read showed the end ends the watch with that end, never the failure", async () => {
    const id = "run_stage009";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 60, events: early });
    let down = false;
    const p = eventsDown(() => down);
    try {
      const session = sessionFor(p.url);
      const first = await readRun(session, id);
      let total = 0;
      const clock = testClock((slept) => {
        total = slept.reduce((a, b) => a + b, 0);
        // At 30 s the run read alone sees the kit ready, and the events read is down from then on.
        if (total === 30_000) {
          api.runAnswers.set(id, { state: "confirmed", kit_state: "ready" });
          down = true;
        }
      });
      // Without a terminal (--json): the watch gives up 10 minutes after the last read that answered (the run read at 30 s).
      const io = ioFor(true, { out: false, err: false });
      const r = await watchRun({ session, id, first, io, clock, env: {}, platform: "linux" });
      expect(r.exit).toBe("ok");
      expect((r.data as { outcome: string }).outcome).toBe("kit_ready");
      expect(io.events.filter((e) => e.event === "run_move")).toEqual([expect.objectContaining({ state: "confirmed", kit_state: "ready" })]);
      // The end is said once the round's 600 s pass, before the watch would give up at 630 s.
      expect(total).toBe(600_000);
    } finally {
      p.stop();
      api.eventsAnswers.delete(id);
    }
  });

  test("a wait whose onLost gives up after the run read showed a move ends with that move, never the failure", async () => {
    const id = "run_stage010";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "measuring", who: "us" } });
    api.eventsAnswers.set(id, { order_state: "running", poll_after_s: 60, events: early });
    let down = false;
    const p = eventsDown(() => down);
    try {
      const session = sessionFor(p.url);
      const first = await readRun(session, id);
      const clock = testClock((slept) => {
        if (slept.reduce((a, b) => a + b, 0) === 30_000) {
          api.runAnswers.set(id, { state: "measuring", kit_state: "locked", step: { code: "settling", who: "us" } });
          down = true;
        }
      });
      const feed: RunFeed = { cursor: null, order_state: null, off: false };
      let losses = 0;
      const onLost = (e: CliError): number => {
        if (++losses >= 2) throw new CliError("server", "gave up", "network");
        return e.exit === "network" ? 1_000 : 0;
      };
      const w = await waitForRun({ session, id, first, capS: 600, clock, until: "move", feed, runEveryMs: WATCH_RUN_MS, paceMaxMs: 60_000, firstSleepMs: 0, onLost });
      expect(losses).toBe(2);
      expect(w.changed).toBe(true);
      expect(w.data.step?.code).toBe("settling");
      // Without a move held, the same give-up still ends the wait with its failure.
      down = true;
      let again = 0;
      const e = await waitForRun({ session, id, first: w.data, capS: 600, clock, until: "move", feed, runEveryMs: WATCH_RUN_MS, paceMaxMs: 60_000, firstSleepMs: 0, onLost: () => {
        if (++again >= 2) throw new CliError("server", "gave up", "network");
        return 1_000;
      } }).catch((x) => x);
      expect(e).toBeInstanceOf(CliError);
      expect((e as CliError).message).toBe("gave up");
    } finally {
      p.stop();
      api.eventsAnswers.delete(id);
    }
  });

  test("a stage list prints only the closed stages, each once, and a finished stage only once a later one has events", () => {
    const m = marks({}, "linux");
    const list = stageList(m);
    // Read member by member as the events read is: the watch and rightnow logs share one reader.
    const read = (...events: Record<string, unknown>[]) => events.map(readEvent);
    expect(list.add(read(ev("queued", "leased", "done", 0)))).toBe(true);
    expect(list.add(read(ev("queued", "leased", "done", 0)))).toBe(false);
    expect(list.finished(false)).toEqual([]);
    expect(list.going()!.line).toBe("  ○ Waiting for a GPU       done");
    expect(list.going()).toBe(null);
    list.add(read(ev("nope", "x", "done", 5), ev("preparing", "model_checked", "started", 30)));
    expect(list.finished(false).map((f) => f.line)).toEqual(["  ✓ Waiting for a GPU"]);
    expect(list.live("⠋", Date.parse(at(90)))).toBe("  ⠋ Preparing               1 min");
    expect(list.finished(true).map((f) => f.line)).toEqual(["  ✓ Preparing"]);
    expect(list.live("⠋", Date.parse(at(90)))).toBe(null);
  });

  test("a person reads one time for a step: the clock that ran and the line that stays count from the same moment", () => {
    const read = (...events: Record<string, unknown>[]) => events.map(readEvent), t0 = Date.parse(at(0));
    const steps = () => {
      const list = stageList(marks({}, "linux"));
      list.add(read(ev("preparing", "model_checked", "started", 0), ev("preparing", "model_checked", "done", 9)));
      const running = list.live("⠋", t0 + 14_000);
      list.add(read(ev("done", "run_ended", "started", 14), ev("done", "run_ended", "done", 40)));
      return { running, stays: list.finished(false).map(f => f.line), last: list.live("⠋", t0 + 55_000), end: list.finished(true).map(f => f.line) };
    };
    const person = onPersonsScreen([], steps), other = steps();
    expect(person.running).toBe("  ⠋ Preparing               14 s");
    expect(person.stays).toEqual(["  ✓ Preparing               14 s"]);
    expect(person.last).toBe("  ⠋ Finishing               26 s");
    expect(person.end).toEqual(["  ✓ Finishing               26 s"]);
    // Everybody else keeps the time between a step's own first and last event.
    expect(other.stays).toEqual(["  ✓ Preparing               9 s"]);
    expect(other.last).toBe("  ⠋ Finishing               done  41 s");
    expect(other.end).toEqual(["  ✓ Finishing               26 s"]);
  });

  test("the live line's estimate counts down from its step, and says nothing once it has run out", () => {
    const list = stageList(marks({}, "linux"));
    list.add([ev("kernel_work", "kernel_candidate_tested", "started", 0, { eta_s: 1800 })].map(readEvent));
    const t0 = Date.parse(at(0));
    const min = 60_000;
    expect(list.live("⠋", t0)).toBe("  ⠋ Optimizing              ~30 min left  0 s");
    expect(list.live("⠋", t0 + 25 * min)).toBe("  ⠋ Optimizing              ~5 min left  25 min");
    expect(list.live("⠋", t0 + 29.5 * min)).toBe("  ⠋ Optimizing              under a minute left  29 min 30 s");
    expect(list.live("⠋", t0 + 45 * min)).toBe("  ⠋ Optimizing              45 min");
    // A clock behind the server's counts no time gone.
    expect(list.live("⠋", t0 - 5 * min)).toBe("  ⠋ Optimizing              ~30 min left  0 s");
    // The line that stays carries its own time, so it keeps the estimate as the step sent it.
    expect(list.going()!.line).toBe("  ○ Optimizing              ~30 min left");
  });
});

describe("the live line (core/live.ts)", () => {
  const person = { json: false, tty: { out: true, err: true }, out: () => {}, err: () => {} };

  test("it is drawn only on a person's terminal: never under --json, in a pipe, on TERM=dumb or in an agent's shell", () => {
    const term = liveTerm().term;
    expect(motionOn(person, {}, term)).toBe(true);
    expect(motionOn(person, { NO_COLOR: "1" }, term)).toBe(true);
    expect(motionOn(person, { RIGHTNOW_QUIET: "1" }, term)).toBe(false);
    expect(motionOn(person, { RIGHTNOW_QUIET: "0" }, term)).toBe(true);
    expect(motionOn({ ...person, json: true }, {}, term)).toBe(false);
    expect(motionOn({ ...person, tty: { out: true, err: false } }, {}, term)).toBe(false);
    expect(motionOn(person, { TERM: "dumb" }, term)).toBe(false);
    expect(motionOn(person, { CLAUDECODE: "1" }, term)).toBe(false);
    expect(motionOn(person, { AI_AGENT: "x" }, term)).toBe(false);
    expect(motionOn(person, { CODEX_SANDBOX: "seatbelt" }, term)).toBe(false);
    // Any mark that only an agent leaves. What an editor leaves in its person's terminal too takes nothing from them.
    for (const mark of ["CURSOR_AGENT", "GEMINI_CLI", "OPENCODE", "CLINE_ACTIVE", "GOOSE_TERMINAL", "CODEX_THREAD_ID"]) expect([mark, motionOn(person, { [mark]: "1" }, term)]).toEqual([mark, false]);
    for (const env of [{ TERM_PROGRAM: "vscode" }, { VSCODE_PID: "7" }, { CURSOR_TRACE_ID: "a" }]) expect([env, motionOn(person, env, term)]).toEqual([env, true]);
    expect(motionOn(person, {}, { ...term, tty: () => false })).toBe(false);
    const off = liveLine({ ...person, json: true }, { env: {}, term });
    off.set(() => "x");
    expect(off.on).toBe(false);
  });

  test("a window made narrower or wider while it moves keeps no half of it, and no line that stays is lost", () => {
    for (const cols of [30, 21, 12, 90]) {
      const glass = new Glass(60, 24), ticks: (() => void)[] = [];
      glass.write("the run's page\n");
      const line = liveLine(person, { env: { NO_COLOR: "1" }, platform: "linux", term: glass, ticker: tick => { ticks.push(tick); return () => {}; } });
      line.set(f => `${f} measuring this model on your own computer  12 s`);
      glass.resize(cols);
      ticks[0]!();
      expect(glass.text().split("\n")).toEqual([...(cols < 14 ? ["the run's pa", "ge"] : ["the run's page"]), expect.stringMatching(/^⠙ measuring/)]);
      line.stop();
      expect(glass.text().trimEnd()).toBe(cols < 14 ? "the run's pa\nge" : "the run's page");
    }
    // Where a terminal cuts the row in place of folding it, no row above is touched.
    for (const env of [{ XTERM_VERSION: "XTerm(390)" }, { STY: "12.pts-0" }, { TERM: "rxvt-unicode" }]) {
      const t = liveTerm(60), line = liveLine(person, { env: { ...env, NO_COLOR: "1" }, platform: "linux", term: { ...t.term, columns: () => (t.writes.length > 0 ? 20 : 60) }, ticker: t.ticker });
      line.set(f => `${f} measuring this model on your own computer`);
      t.ticks[0]!();
      line.stop();
      expect(t.writes.join("")).not.toMatch(/\u001b\[\d*[AJ]/);
    }
  });

  test("it is cut under the terminal's width, dim, the person's step painted as theirs, and plain frames on the old console", () => {
    const t = liveTerm(20);
    const line = liveLine(person, { env: {}, platform: "linux", term: t.term, ticker: t.ticker });
    line.set((f) => `${f} measuring, kit not ready  3 min 12 s`);
    expect(t.writes.at(-1)).toBe("\r\u001b[2K\u001b[2m⠋ measuring, kit no\u001b[0m");
    t.ticks[0]!();
    expect(t.writes.at(-1)).toBe("\r\u001b[2K\u001b[2m⠙ measuring, kit no\u001b[0m");
    line.set(() => "● Waiting on your step  3 s");
    expect(t.writes.at(-1)).toBe("\r\u001b[2K\u001b[33m● Waiting on your s\u001b[0m");
    line.stop();
    expect(t.writes.at(-1)).toBe("\r\u001b[2K");
    expect(t.ticks).toEqual([]);
    const old = liveTerm();
    const plain = liveLine(person, { env: { NO_COLOR: "1" }, platform: "win32", term: old.term, ticker: old.ticker });
    plain.set((f) => `${f} waiting`);
    old.ticks[0]!();
    expect(old.writes).toEqual(["\r\u001b[2K| waiting", "\r\u001b[2K/ waiting"]);
    plain.stop();
  });

  test("the time in it stands whole or not at all, at every width, with what Ctrl-C does behind it and without", () => {
    const stop = "Ctrl-C stops, nothing is ordered", again = "Ctrl-C twice ends this paid run for good";
    const shown = (cols: number, text: string, end?: string): string => {
      const t = liveTerm(cols), line = liveLine(person, { ...XTERM, term: t.term, ticker: t.ticker });
      line.set(() => text, end === undefined ? undefined : () => end);
      const said = t.writes.at(-1)!.slice(ERASED.length);
      line.stop();
      return said;
    };
    const waits = "  ⠋ Tuning your model  12 min  no change for 2 min";
    expect([40, 60, 80, 100].map(cols => shown(cols, waits))).toEqual(["  ⠋ Tuning your model  12 min", waits, waits, waits]);
    expect([60, 80, 100].map(cols => shown(cols, waits, again))).toEqual([`  ⠋ Tuni  12 min   ${again}`, `  ⠋ Tuning your model  12 min   ${again}`, `${waits}   ${again}`]);
    // Too narrow for both: what a press does stands alone, as ever.
    expect(shown(40, waits, again)).toBe(again.slice(0, 39));
    for (const end of [undefined, stop, again]) for (let cols = 24; cols <= 120; cols++) for (const time of ["2 min", "59 min", "1 h 3 min"]) {
      const said = shown(cols, `  ⠋ Tuning your model  12 min  no change for ${time}`, end);
      expect(Bun.stringWidth(said)).toBeLessThan(cols);
      const left = said.replace(end ?? "", "").trimEnd();
      expect(left === (end ?? "").slice(0, cols - 1).trimEnd() || !/no|\d/.test(left) || left.endsWith(`  12 min  no change for ${time}`) || left.endsWith("  12 min"), `${cols}: ${said}`).toBe(true);
    }
  });
});
