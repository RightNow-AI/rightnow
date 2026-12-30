import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { LEFT, type Io } from "../src/core/output.ts";
import { marks } from "../src/core/style.ts";
import { ctrlC, main, STOPPED_EXIT, stoppedHere, type Interrupts } from "../src/main.ts";
import { CliError } from "../src/core/errors.ts";
import { lostStart } from "../src/core/human.ts";
import { WAIT_ENDED } from "../src/remote.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * Ctrl-C does what the help promises: `run --watch`, `run --wait` and `logs --follow` stop following (or waiting), never
 * the run, print how to come back, and exit 130, so `run --watch && kit pull` does not pull. In process, through main()
 * itself, with a stand-in for the process's SIGINT: a test cannot send a terminal's Ctrl-C on every platform. A real
 * SIGINT is sent below where the platform delivers one (not on Windows, where a child takes no signal but a kill).
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "at_" + "c1t2r3l4".repeat(6);
let api: Fake;
let dir = "";

/** A stand-in for the process's SIGINT: press() is a Ctrl-C, exits are the codes the CLI ended with at once. */
function interrupts() {
  const presses: (() => void)[] = [];
  const terms: (() => void)[] = [];
  const exits: number[] = [];
  const handlers = (signal: "SIGINT" | "SIGTERM") => signal === "SIGINT" ? presses : terms;
  const sig: Interrupts = {
    on: (s, press) => handlers(s).push(press),
    off: (s, press) => handlers(s).splice(handlers(s).indexOf(press), 1),
    exit: (code) => void exits.push(code),
  };
  return { sig, presses, terms, exits, press: () => [...presses].forEach((p) => p()) };
}

/** main(argv) in this process, against the fake API, with stdout and stderr kept; Ctrl-C pressed after `pressMs`. */
async function stopped(argv: string[], pressMs: number, base?: string) {
  const it = interrupts();
  const out: string[] = [];
  const err: string[] = [];
  const was = { out: process.stdout.write, err: process.stderr.write, url: process.env.RIGHTNOW_API_URL, token: process.env.RIGHTNOW_TOKEN, cfg: process.env.RIGHTNOW_CONFIG_DIR };
  process.env.RIGHTNOW_API_URL = base ?? api.url;
  process.env.RIGHTNOW_TOKEN = TOKEN;
  process.env.RIGHTNOW_CONFIG_DIR = join(dir, "config");
  process.stdout.write = ((s: string | Uint8Array) => out.push(String(s)) > 0) as typeof process.stdout.write;
  process.stderr.write = ((s: string | Uint8Array) => err.push(String(s)) > 0) as typeof process.stderr.write;
  const pressed = setTimeout(it.press, pressMs);
  const started = Date.now();
  // The text as it reads: run from a person's terminal, stdout and stderr are painted, and stderr has the live line.
  const plain = (s: string[]) => s.join("").replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
  try {
    const code = await main(argv, it.sig);
    return { code, out: plain(out), err: plain(err), ms: Date.now() - started, it };
  } finally {
    clearTimeout(pressed);
    process.stdout.write = was.out;
    process.stderr.write = was.err;
    for (const [k, v] of [["RIGHTNOW_API_URL", was.url], ["RIGHTNOW_TOKEN", was.token], ["RIGHTNOW_CONFIG_DIR", was.cfg]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

beforeAll(() => {
  const tmp = join(import.meta.dir, "../tmp");
  mkdirSync(tmp, { recursive: true });
  dir = mkdtempSync(join(tmp, "ctrl-c-"));
  api = fakeApi();
  api.tokens.add(TOKEN);
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("Ctrl-C on a follow or a wait", () => {
  test("run --watch: the run goes on, the block says how to come back, exit 130", async () => {
    const id = "run_ctrlc001";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const r = await stopped(["run", id, "--watch", "--human"], 300);
    expect(r.code).toBe(STOPPED_EXIT);
    expect(STOPPED_EXIT).toBe(130);
    expect(r.ms).toBeLessThan(4_000);
    const settings = r.out.match(/--watch --run-settings (v1\.[0-7][0-9a-f]\.[\w-]{43})\n/)?.[1];
    expect(settings).toBeDefined();
    expect(r.out).toContain([
      `${marks().going} Stopped following. No stop request was sent.`,
      `  View     https://www.rightnowai.co/dashboard/optimizations/${id}`,
      `  Follow   rightnow run ${id} --watch --run-settings ${settings}`,
      `  Logs     rightnow logs ${id} --follow`,
    ].join("\n"));
    expect(`${r.out}${r.err}`).not.toContain("Could not reach RightNow");
    // The handler is gone once the command ended: a later Ctrl-C is the shell's again.
    expect(r.it.presses).toEqual([]);
    expect(r.it.exits).toEqual([]);
  });

  test("run --watch --json: one document on stdout, data.following false and the same watch next, exit 130", async () => {
    const id = "run_ctrlc002";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const r = await stopped(["run", id, "--watch", "--json"], 300);
    expect(r.code).toBe(130);
    const doc = JSON.parse(r.out.trim());
    expect(doc).toMatchObject({ ok: true, command: "run", data: { id, following: false } });
    const settings = doc.next?.[0]?.arguments["run-settings"];
    expect(settings).toMatch(/^v1\.[0-7][0-9a-f]\.[\w-]{43}$/);
    expect(doc.next).toEqual([{ argv: ["rightnow", "run", id, "--watch", "--run-settings", settings, "--json"],
      tool: null, arguments: { id, watch: true, "run-settings": settings } }]);
  });

  test("run --wait --until done: it stopped waiting, never the time limit and never exit 7, with data.stopped", async () => {
    const id = "run_ctrlc003";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const text = await stopped(["run", id, "--wait", "--until", "done", "--human"], 300);
    expect(text.code).toBe(130);
    expect(text.out).toContain(`${marks().going} Stopped waiting after 0 s. No stop request was sent.\nNext: rightnow run ${id} --wait --until done`);
    expect(text.out).not.toContain(WAIT_ENDED);
    const json = await stopped(["run", id, "--wait", "--until", "done", "--json"], 300);
    expect(json.code).toBe(130);
    expect(JSON.parse(json.out.trim()).data).toMatchObject({ id, stopped: true });
  });

  test("logs --follow stopped inside its first read: never a network error, the same line to go on, exit 130", async () => {
    const id = "run_ctrlc004";
    // A first read slower than the press.
    const slow = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (req) =>
        new Promise<Response>((done) => {
          const t = setTimeout(() => done(Response.json({ events: [], more_expected: true })), 8_000);
          req.signal.addEventListener("abort", () => {
            clearTimeout(t);
            done(new Response(null, { status: 499 }));
          });
        }),
    });
    try {
      const r = await stopped(["logs", id, "--follow", "--human"], 300, `http://127.0.0.1:${slow.port}`);
      expect(r.code).toBe(130);
      expect(r.ms).toBeLessThan(4_000);
      expect(r.out).toContain(`${marks().going} Stopped. No stop request was sent.\nNext: rightnow logs ${id} --follow`);
      expect(`${r.out}${r.err}`).not.toContain("Could not reach RightNow");
    } finally {
      slow.stop(true);
    }
  });

  test("interrupting the workspace read sends no model and never offers a second submission", async () => {
    const requests: string[] = [];
    const slow = Bun.serve({
      port: 0, hostname: "127.0.0.1",
      fetch(req) {
        requests.push(req.method + " " + new URL(req.url).pathname);
        return new Promise<Response>(done => {
          const timer = setTimeout(() => done(Response.json({ workspace: { id: "ws_test01", slug: "studio" } })), 8_000);
          req.signal.addEventListener("abort", () => {
            clearTimeout(timer);
            done(new Response(null, { status: 499 }));
          }, { once: true });
        });
      },
    });
    try {
      for (const wait of [[], ["--wait"]]) {
        requests.length = 0;
        const r = await stopped(["optimize", "example/private-fixture", "--ours", "--workspace", "studio",
          "--gpu", "sample", "--count", "1", ...wait, "--json"], 300, "http://127.0.0.1:" + slow.port);
        expect(r.code).toBe(130);
        expect(r.ms).toBeLessThan(4_000);
        expect(requests).toEqual(["GET /me"]);
        const doc = JSON.parse(r.out);
        expect(doc).toMatchObject({ ok: true, data: { asked: false, stopped: true } });
        expect(doc.next).toBeUndefined();
        expect(doc.human).toBeUndefined();
        expect(doc.data.id).toBeUndefined();
        expect(r.out + r.err).not.toContain("example/private-fixture");
      }
    } finally {
      slow.stop(true);
    }
  }, 15_000);

  test("optimize --wait: the first press stops waiting for Start, never asks again, exit 130 with data.stopped", async () => {
    const previous = api.meSlug;
    api.meSlug = "studio";
    const WS = "5b0c1d2e-3f4a-4b5c-8d9e-0f1a2b3c4d5e";
    const START = `https://www.rightnowai.co/dashboard/${WS}/optimizations/new`;
    api.orderAnswer = { status: 409, body: { error: { code: "start_open", message: "start", data: { start_url: START } } } };
    api.checkAnswer = { status: 200, body: { model: "Qwen/Qwen3-8B", gpu: "b200", count: 1, reach: "quote_at_once", why: null, declined_reason: null, unquoted: null, gain_state: "measured", step: null, start_open: true, start_url: START, model_public: true } };
    try {
      const asked = api.orders.length;
      const before = api.seen.length;
      const r = await stopped(["optimize", "Qwen/Qwen3-8B", "--ours", "--workspace", "studio", "--gpu", "b200", "--count", "1", "--wait", "--timeout", "120", "--json"], 600);
      expect(r.code).toBe(130);
      expect(r.ms).toBeLessThan(10_000);
      const doc = JSON.parse(r.out.trim()) as { data: Record<string, unknown> };
      expect(doc.data).toMatchObject({ stopped: true, start_open: true, started: null });
      expect(doc.data.start_url).toBeUndefined();
      expect(doc).not.toHaveProperty("human");
      // The confirmed API workspace scopes a separate lookup. It cannot identify the run.
      expect(doc.data).toMatchObject({ start_unconfirmed: true, lookup_requires_permission: true });
      expect(doc).toMatchObject({ next: [{ tool: "rightnow_runs", arguments: { "workspace-id": "ws_test01" } }] });
      expect(JSON.stringify(doc)).not.toContain(WS);
      expect(api.seen.slice(before).map(c => c.path)).toEqual(["/me", "/catalog", "/optimizations", "/me", "/check"]);
      expect(doc.data.id).toBeUndefined();
      // One ask went out, the one before the wait: the press asked nothing more.
      expect(api.orders.length - asked).toBe(1);
    } finally {
      api.meSlug = previous;
      api.orderAnswer = null;
      api.checkAnswer = null;
    }
  }, 30_000);

  test("Ctrl-C before displaying a checked Start page never suggests a second order or a lookup", () => {
    const out: string[] = [];
    const io: Io = { json: true, out: line => out.push(line), err: () => {} };
    const sig = interrupts();
    const handler = ctrlC(io, ["optimize"], new Map<string, unknown>([["start-only", true], ["start-sha256", "a".repeat(64)]]), sig.sig)!;
    try {
      sig.press();
      expect(stoppedHere("optimize", null, io.order).text).toContain("No Start page was shown");
      sig.press();
      expect(out).toHaveLength(1);
      expect(sig.exits).toEqual([130]);
      const doc = JSON.parse(out[0]!);
      expect(doc.data).toEqual({ stopped: true, asked: false });
      expect(doc.next).toBeUndefined();
      expect(doc.human).toBeUndefined();
    } finally { handler.off(); }
  });

  test("a pull stopped during a retry keeps the download's own words in the terminal and JSON", () => {
    const e = new CliError("kit_pull_stopped", "Download stopped.", "failed", "What was downloaded is kept. Run the same command to resume.");
    const stopped = stoppedHere("kit pull", e);
    expect(stopped.text).toContain(e.hint!);
    expect(stopped.exitMeans).toContain(e.hint!);
    expect(stopped.exit).toBe("stopped");
  });

  test("an order stopped before its handoff never claims a run", () => {
    const unsent = stoppedHere("optimize", new CliError("call_cancelled", "The call was cancelled before its request was sent. Nothing was sent.", "stopped"));
    expect(unsent.data).toEqual({ stopped: true, asked: false });
    expect(unsent.text).toContain("Stopped waiting. No order was submitted.");
    expect(stoppedHere("optimize", null, "preparing")).toEqual(unsent);
    const sent = stoppedHere("optimize", new Error("aborted"));
    expect(sent.data).toEqual({ stopped: true, started: null, start_unconfirmed: true, next_step: lostStart().hint });
    expect(sent.text).toContain("Do not submit again.");
    for (const phase of ["submitting", "checking"] as const) {
      const uncertain = stoppedHere("optimize", null, phase);
      expect(uncertain).toEqual(sent);
      expect(uncertain.text).not.toContain("No order was submitted.");
    }
    for (const r of [unsent, sent]) {
      expect(r.text).not.toMatch(/run keeps going|The run /);
      expect(r.text).not.toMatch(/rightnow optimize|--wait|press Start/);
      expect(r.next).toBeUndefined();
    }
    // A local interruption says nothing about the state of a run.
    expect(stoppedHere("run", new Error("aborted")).text).toContain("No stop request was sent.");
  });

  test("interrupts while the final reply drains never send another document or force a second exit", () => {
    for (const command of ["run", "logs", "optimize", "bench", "update", "kit verify"]) {
      for (const prior of [false, true]) {
        const it = interrupts();
        const lines: string[] = [];
        const io: Io = { out: s => lines.push(s), err: s => lines.push(s), json: true };
        const h = ctrlC(io, command.split(" "), new Map([[command === "logs" ? "follow" : "wait", true]]), it.sig)!;
        if (prior) it.press();
        const draining = h.drain();
        expect(draining.aborted).toBe(false);
        if (command === "optimize") it.terms[0]!();
        else it.press();
        it.press();
        expect(draining.aborted).toBe(true);
        expect(h.stopped()).toBe(prior);
        expect(it.exits).toEqual([]);
        expect(lines).toEqual([]);
        h.off();
        expect(it.presses).toHaveLength(0);
        expect(it.terms).toHaveLength(0);
      }
    }
  });

  test("a second press ends the CLI with 130, and unrelated commands retain their signal behavior", () => {
    const it = interrupts();
    const io: Io = { out: () => {}, err: () => {}, json: false };
    const h = ctrlC(io, ["run"], new Map([["watch", true]]), it.sig)!;
    expect(io.signal?.aborted).toBe(false);
    it.press();
    expect(io.signal?.aborted).toBe(true);
    expect(h.stopped()).toBe(true);
    expect(it.exits).toEqual([]);
    it.press();
    expect(it.exits).toEqual([130]);
    h.off();
    expect(it.presses).toEqual([]);
    // run --wait and logs --follow too. A plain read, the kit's own steps (they pass the stop to the engine)
    // and trace record (which holds it until the trace is written) keep their own.
    expect(ctrlC({ ...io }, ["run"], new Map([["wait", true]]), interrupts().sig)).not.toBeNull();
    expect(ctrlC({ ...io }, ["logs"], new Map([["follow", true]]), interrupts().sig)).not.toBeNull();
    expect(ctrlC({ ...io }, ["logs"], new Map([["poll-after", "3"]]), interrupts().sig)).not.toBeNull();
    const statusInterrupt = interrupts();
    const status = ctrlC({ ...io }, ["kit", "status"], new Map([["poll-after", "3"]]), statusInterrupt.sig)!;
    statusInterrupt.press();
    expect(status.stopped()).toBe(true);
    expect(stoppedHere("kit status", null).text).toContain("Only the status read stopped.");
    expect(status.keepDelivered).toBe(false);
    status.off();
    expect(statusInterrupt.presses).toEqual([]);
    expect(ctrlC({ ...io }, ["kit", "status"], new Map(), interrupts().sig)).toBeNull();
    expect(ctrlC({ ...io }, ["optimize"], new Map([["wait", true]]), interrupts().sig)).not.toBeNull();
    const plain = interrupts();
    const submit = ctrlC({ ...io }, ["optimize"], new Map(), plain.sig)!;
    expect(plain.presses).toHaveLength(1);
    expect(plain.terms).toHaveLength(1);
    submit.off();
    expect(plain.terms).toEqual([]);
    expect(plain.presses).toEqual([]);
    for (const [words, flags] of [[["run"], []], [["logs"], []], [["runs"], []], [["kit", "check"], []], [["kit", "serve"], []], [["trace", "record"], []], [["login"], ["wait"]]] as const) {
      const quiet = interrupts();
      expect(ctrlC({ ...io }, words, new Map(flags.map((f) => [f, true])), quiet.sig), words.join(" ")).toBeNull();
      expect(quiet.presses).toEqual([]);
    }
  });

  test("while programs of ours work on this computer no press and no signal ends the CLI, and each says whose word it was", () => {
    for (const [first, reason] of [["press", undefined], ["term", LEFT]] as const) {
      const it = interrupts(), said: string[] = [], io: Io = { out: s => said.push(s), err: s => said.push(s), json: false };
      const h = ctrlC(io, ["optimize"], new Map([["gpu", "here"]]), it.sig)!;
      let ended = 0;
      io.signal!.addEventListener("abort", () => ended++);
      io.holds = "Ctrl-C ends this paid run";
      const term = () => it.terms.forEach(t => t());
      if (first === "press") it.press(); else term();
      // However often it comes, from the keys or from outside: the work is told once, and this program waits for its end.
      it.press(); term(); it.press();
      expect([ended, it.exits, said, h.forced(), h.stopped()], first).toEqual([1, [], [], false, true]);
      if (reason) expect(io.signal!.reason).toBe(reason); else expect(io.signal!.reason).not.toBe(LEFT);
      // The work is over. Whoever is still held up here gets out at once, as ever.
      io.holds = undefined;
      it.press();
      expect(it.exits).toEqual([130]);
      h.off();
    }
  });

  test("update and verify cancel once and wait for the foreground process group to finish cleanup", () => {
    for (const [command, flag] of [["update", "no-send"], ["update", "check"], ["update", "back"], ["update", "detach"],
      ["kit verify", "last"], ["kit verify", "post"], ["kit verify", "detach"]] as const) {
      const it = interrupts();
      const io: Io = { out: () => {}, err: () => {}, json: false };
      const h = ctrlC(io, command.split(" "), new Map([[flag, true]]), it.sig)!;
      let cancelled = 0;
      io.signal?.addEventListener("abort", () => cancelled++);
      it.press();
      it.press();
      expect(cancelled).toBe(1);
      expect(h.stopped()).toBe(true);
      expect(h.forced()).toBe(false);
      expect(it.exits).toEqual([]);
      h.off();
      expect(it.presses).toEqual([]);
    }
  });

  test.skipIf(process.platform === "win32")("a real SIGINT to the binary: the stop block on stdout and exit 130", async () => {
    const id = "run_ctrlc005";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const p = Bun.spawn(["bun", "--no-env-file", MAIN, "run", id, "--watch", "--human"], {
      cwd: dir,
      env: { ...process.env, RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_CONFIG_DIR: join(dir, "config-spawn"), RIGHTNOW_KEYCHAIN: "off" },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    await Bun.sleep(1_500);
    p.kill("SIGINT");
    const [out] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    expect(await p.exited).toBe(130);
    expect(out).toContain("Stopped following. No stop request was sent.");
  }, 20_000);
});
