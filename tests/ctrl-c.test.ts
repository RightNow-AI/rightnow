import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Io } from "../src/core/output.ts";
import { marks } from "../src/core/style.ts";
import { ctrlC, main, STOPPED_EXIT, type Interrupts } from "../src/main.ts";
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
  const exits: number[] = [];
  const sig: Interrupts = {
    on: (_s, press) => presses.push(press),
    off: (_s, press) => presses.splice(presses.indexOf(press), 1),
    exit: (code) => void exits.push(code),
  };
  return { sig, presses, exits, press: () => [...presses].forEach((p) => p()) };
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
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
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
    expect(r.out).toContain([
      `${marks().going} Stopped following. The run keeps going on RightNow.`,
      `  View     https://www.rightnowai.co/dashboard/optimizations/${id}`,
      `  Follow   rightnow run ${id} --watch`,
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
    expect(doc.next).toEqual([{ argv: ["rightnow", "run", id, "--watch", "--json"], tool: null, arguments: { id, watch: true } }]);
  });

  test("run --wait --until done: it stopped waiting, never the time limit and never exit 7, with data.stopped", async () => {
    const id = "run_ctrlc003";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const text = await stopped(["run", id, "--wait", "--until", "done", "--human"], 300);
    expect(text.code).toBe(130);
    expect(text.out).toContain(`${marks().going} Stopped waiting after 0 s. The run keeps going on RightNow.\nNext: rightnow run ${id} --wait --until done`);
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
      expect(r.out).toContain(`${marks().going} Stopped. The run keeps going on RightNow.\nNext: rightnow logs ${id} --follow`);
      expect(`${r.out}${r.err}`).not.toContain("Could not reach RightNow");
    } finally {
      slow.stop(true);
    }
  });

  test("a second press ends the CLI at once with 130, and only a follow or a wait gets a handler", () => {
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
    // run --wait and logs --follow too. A plain read, the kit's own steps (they pass the stop to the engine), update
    // and trace record (which holds it until the trace is written) keep their own.
    expect(ctrlC({ ...io }, ["run"], new Map([["wait", true]]), interrupts().sig)).not.toBeNull();
    expect(ctrlC({ ...io }, ["logs"], new Map([["follow", true]]), interrupts().sig)).not.toBeNull();
    for (const [words, flags] of [[["run"], []], [["logs"], []], [["runs"], []], [["kit", "verify"], ["wait"]], [["kit", "serve"], []], [["update"], []], [["trace", "record"], []], [["login"], ["wait"]]] as const) {
      const quiet = interrupts();
      expect(ctrlC({ ...io }, words, new Map(flags.map((f) => [f, true])), quiet.sig), words.join(" ")).toBeNull();
      expect(quiet.presses).toEqual([]);
    }
  });

  test.skipIf(process.platform === "win32")("a real SIGINT to the binary: the stop block on stdout and exit 130", async () => {
    const id = "run_ctrlc005";
    api.runAnswers.set(id, { state: "measuring", kit_state: "locked" });
    const p = Bun.spawn(["bun", MAIN, "run", id, "--watch", "--human"], {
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
    expect(out).toContain("Stopped following. The run keeps going on RightNow.");
  }, 20_000);
});
