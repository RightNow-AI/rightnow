import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/core/args.ts";
import { CliError } from "../src/core/errors.ts";
import { BENCH_COMMAND, BENCH_RULES, endpointWord, percentile, RANDOM_WORDS } from "../src/bench/bench.ts";
import { commandLine, type AgentEvent, type Io } from "../src/core/output.ts";
import { callTool } from "../src/mcp.ts";
import { marks } from "../src/core/style.ts";

/**
 * The bench command against a fake engine: a fake that streams SSE like vLLM does (text chunks, a usage chunk, DONE),
 * a fake that answers 500, and the refusals. The command is run through the same parse-and-run entry record.test.ts
 * uses.
 */

function run(p: string[]): ReturnType<typeof parse> {
  return parse(p, new Set(["force"]));
}

type RunOut = { data: unknown; events: AgentEvent[]; errLines: string[]; text: string };

async function runBench(p: string[], tty?: Io["tty"]): Promise<RunOut> {
  const events: AgentEvent[] = [];
  const errLines: string[] = [];
  const mine: Io = { out: () => {}, err: (s) => errLines.push(s), json: false, onEvent: (e) => events.push(e), ...(tty ? { tty } : {}) };
  const r = await BENCH_COMMAND.run(run(p), mine);
  return { data: r.data, events, errLines, text: r.text ?? "" };
}

async function catchBench(p: string[]): Promise<CliError> {
  let out: CliError | undefined;
  try {
    await runBench(p);
  } catch (e) {
    out = e as CliError;
  }
  if (out === undefined) throw new Error("the command did not refuse");
  return out;
}

/** A fake engine: 5 text chunks, one a pull, then a usage chunk, then [DONE]. Pull-based, so the client waits per chunk. */
function fakeEngine(status = 200, strict = false) {
  let seen: { auth: string | null; model: unknown; stream: unknown; maxTokens: unknown; prompt: string } | null = null;
  return {
    seen: () => seen,
    serve: Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        if (new URL(req.url).pathname.endsWith("/v1/completions")) {
          if (status !== 200) return new Response("no", { status });
          const body = (await req.json()) as { model: unknown; max_tokens: unknown; stream: unknown; prompt: string; min_tokens?: unknown; ignore_eos?: unknown };
          // An engine that knows neither exact-length field (TGI answers 422 to a field it does not know).
          if (strict && (body.min_tokens !== undefined || body.ignore_eos !== undefined)) return new Response("unknown field", { status: 422 });
          seen = { auth: req.headers.get("authorization"), model: body.model, stream: body.stream, maxTokens: body.max_tokens, prompt: body.prompt };
          const chunks: string[] = [];
          for (let i = 0; i < 5; i++) chunks.push(`data: {"choices":[{"text":"w${i}"}]}\n\n`);
          chunks.push(`data: {"choices":[],"usage":{"prompt_tokens":512,"completion_tokens":${body.max_tokens}}}\n\n`);
          chunks.push("data: [DONE]\n\n");
          const enc = new TextEncoder();
          let at = 0;
          return new Response(
            new ReadableStream<Uint8Array>({
              async pull(c) {
                if (at >= chunks.length) {
                  c.close();
                  return;
                }
                await Bun.sleep(10);
                c.enqueue(enc.encode(chunks[at++]!));
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          );
        }
        return new Response("nope", { status: 404 });
      },
    }),
  };
}

const servers: ReturnType<typeof Bun.serve>[] = [];
function tracked<T extends { serve: ReturnType<typeof Bun.serve> }>(f: T): T {
  servers.push(f.serve);
  return f;
}
afterAll(() => {
  for (const s of servers) s.stop(true);
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

let dir = "";

// What these cases look at is the counting itself: no warming, no look at the asker, and 16 requests are enough.
const rules = { ...BENCH_RULES };
beforeAll(() => { Object.assign(BENCH_RULES, { warm_ms: 0, asker_ms: 0, least_requests: 16, least_ms: 0, failed: 1 }); });
afterAll(() => { Object.assign(BENCH_RULES, rules); });

/** Every load line a bench writes carries these numbers. */
function lineOf(events: AgentEvent[], concurrency: number): { ok: number; ttft: number; tok: number; total: number } {
  const e = events.find((x) => x.event === "bench_load" && x.concurrency === concurrency)!;
  return { ok: e.ok as number, ttft: (e.ttft_ms as { p50: number }).p50, tok: (e.tok_s_per_user as { p50: number }).p50, total: e.throughput_tok_s as number };
}

const SECRET = "BENCHSECRETKEY42";

describe("rightnow bench", () => {
  test("the request body carries stream, the model and max_tokens, and the run returns sane numbers", async () => {
    const up = tracked(fakeEngine());
    const r = await runBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "served/model", "--loads", "1,2", "--input-tokens", "16", "--output-tokens", "8", "--seconds", "10"]);
    expect(up.seen()!.stream).toBe(true);
    expect(up.seen()!.model).toBe("served/model");
    expect(up.seen()!.maxTokens).toBe(8);
    const data = r.data as { schema: string; endpoint: string; loads: { concurrency: number; ok: number; ttft_ms: { p50: number }; tok_s_per_user: { p50: number }; throughput_tok_s: number }[] };
    expect(data.schema).toBe("rightnow-bench.v1");
    expect(data.endpoint).toBe("loopback");
    expect(data.loads.length).toBe(2);
    for (const l of data.loads) {
      expect(l.ok).toBeGreaterThan(0);
      expect(l.ttft_ms.p50).toBeGreaterThan(0);
      expect(l.tok_s_per_user.p50).toBeGreaterThan(0);
      expect(l.throughput_tok_s).toBeGreaterThan(0);
    }
    expect(data.loads[0]!.ok).toBe(16); // default requests: max(16, 4 * 1)
    expect(data.loads[1]!.ok).toBe(16); // max(16, 4 * 2)
    // events and human lines carry the loads: what is measured first, then one done line per load (no terminal: no running line)
    expect(lineOf(r.events, 2).ok).toBe(16);
    expect(r.errLines[0]).toBe(`${marks().going} Measuring served/model at loads 1, 2, up to 20 s`);
    expect(r.errLines).toHaveLength(3);
    expect(r.errLines[2]!.startsWith(`${marks().done} load 2  16 requests, 0 errors, `)).toBe(true);
    expect(r.errLines[2]!).toMatch(/, [0-9.]+ ms per token$/);
    // The table stays within 80 columns, under Yours today: one column a load, each number named in full in the CLI's
    // own words (ms per token, the first token's p90), and the check to run next.
    const text = r.text.split("\n");
    expect(text[0]).toBe("Yours today: served/model (numbers only, no prompt or answer text was kept)");
    expect(text[2]).toMatch(/^ +load 1  load 2$/);
    expect(text.slice(3, 10).map((l) => l.replace(/(?<=\S) {2,}.*$/, ""))).toEqual(["requests", "errors", "ms per token", "tokens per second", "  for each request", "first token ms", "first token p90 ms"]);
    expect(text[3]).toMatch(/^requests +16 +16$/);
    expect(text[4]).toMatch(/^errors +0 +0$/);
    expect(text[10]).toMatch(/^completion ms +[0-9]+ +[0-9]+$/);
    expect(text[11]).toMatch(/^completion p90 ms +[0-9]+ +[0-9]+$/);
    expect(text[12]).toMatch(/^piece gap ms +[0-9.]+ +[0-9.]+$/);
    expect(text.find(l => l.includes("first text received"))).toBeDefined();
    expect(text).toContain("Use the Hugging Face ID for ORG/NAME. The served name can be an alias.");
    expect(text.at(-1)).not.toContain("served/model");
    expect(text.at(-1)).toBe("Next: rightnow check ORG/NAME --gpu KIND --count N --target-ms MS --at-load LOAD");
    for (const l of text) expect(l.length).toBeLessThanOrEqual(80);
  }, 40000);

  test("on a terminal each load shows while it runs, then its done line is drawn in its place; the check needs a confirmed model ID", async () => {
    const up = tracked(fakeEngine());
    const saved = { NO_COLOR: process.env.NO_COLOR, TERM: process.env.TERM };
    delete process.env.NO_COLOR;
    delete process.env.TERM;
    try {
      const r = await runBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--loads", "1", "--requests", "1", "--input-tokens", "16", "--output-tokens", "8", "--seconds", "10"], { out: false, err: true });
      expect(r.errLines[0]).toBe(`${marks().going} Measuring m at load 1, up to 10 s`);
      expect(r.errLines[1]).toBe(`${marks().going} load 1  1 request, up to 10 s`);
      // Up one line and clear it, then the done line, green.
      expect(r.errLines[2]!.startsWith(`\u001b[1A\u001b[2K\u001b[32m${marks().done} load 1  1 request, 0 errors, `)).toBe(true);
      expect(r.errLines).toHaveLength(3);
      expect(r.text.split("\n").at(-1)).toBe("Next: rightnow check ORG/NAME --gpu KIND --count N --target-ms MS --at-load LOAD");
    } finally {
      for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }, 40000);

  test("the key from --api-key-env is sent as the bearer and appears nowhere in any output", async () => {
    const up = tracked(fakeEngine());
    process.env.RNBENCH_TEST_KEY = SECRET;
    try {
      const r = await runBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--loads", "1", "--input-tokens", "16", "--output-tokens", "8", "--api-key-env", "RNBENCH_TEST_KEY"]);
      expect(up.seen()!.auth).toBe(`Bearer ${SECRET}`);
      const dump = JSON.stringify(r.data) + r.errLines.join("\n") + JSON.stringify(r.events);
      expect(dump).not.toContain(SECRET);
    } finally {
      delete process.env.RNBENCH_TEST_KEY;
    }
  }, 40000);

  test("an engine that refuses the exact-length fields is measured with a plain body, and the result says so", async () => {
    const strict = tracked(fakeEngine(200, true));
    const r = await runBench(["bench", "--url", `http://127.0.0.1:${strict.serve.port}`, "--model", "m", "--loads", "1", "--requests", "2", "--input-tokens", "16", "--output-tokens", "8", "--seconds", "10"]);
    const data = r.data as { exact_length: boolean; loads: { ok: number; errors: Record<string, number> }[] };
    expect(data.exact_length).toBe(false);
    expect(data.loads[0]!.ok).toBe(2);
    expect(data.loads[0]!.errors).toEqual({});
    const loose = tracked(fakeEngine());
    const exact = await runBench(["bench", "--url", `http://127.0.0.1:${loose.serve.port}`, "--model", "m", "--loads", "1", "--requests", "1", "--input-tokens", "16", "--output-tokens", "8", "--seconds", "10"]);
    expect((exact.data as { exact_length: boolean }).exact_length).toBe(true);
  });

  test("an address given with its /v1 measures the same engine", async () => {
    const up = tracked(fakeEngine());
    const r = await runBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}/v1`, "--model", "m", "--loads", "1", "--requests", "1", "--input-tokens", "16", "--output-tokens", "8", "--seconds", "10"]);
    expect((r.data as { loads: { ok: number; requests: number }[] }).loads[0]).toMatchObject({ ok: 1, requests: 1 });
  });

  test("a server answering 500 every time: bench_failed with an http_500 hint", async () => {
    const up = tracked(fakeEngine(500));
    const e = await catchBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--loads", "1", "--input-tokens", "16", "--output-tokens", "8"]);
    expect(e.code).toBe("bench_failed");
    expect(e.exit).toBe("refused");
    expect(e.hint).toContain("http_500");
    // The load's own line says failed before the error does: no request of it was answered.
    const errLines: string[] = [];
    const failed = await BENCH_COMMAND.run(run(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--loads", "1", "--requests", "2", "--input-tokens", "16", "--output-tokens", "8", "--seconds", "10"]), { out: () => {}, err: (s) => errLines.push(s), json: false }).catch((x) => x);
    expect(failed).toBeInstanceOf(CliError);
    expect(errLines).toEqual([`${marks().going} Measuring m at load 1, up to 10 s`, `${marks().failed} load 1  2 requests, 2 errors`]);
  }, 40000);

  test("no prompt word of either list appears in any output", async () => {
    const up = tracked(fakeEngine());
    const r = await runBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--loads", "1", "--input-tokens", "16", "--output-tokens", "8"]);
    const dump = JSON.stringify(r.data) + r.errLines.join("\n") + JSON.stringify(r.events);
    // The random head words are distinctive: none may appear as a word anywhere ("umber" is not "Numbers", a word
    // boundary check says which). The common words are the CLI's own English too ("first token ms"), so for those
    // the check is the prompt itself: the exact text the engine received (its 16 words, random head first) must not
    // be echoed in any output.
    for (const w of RANDOM_WORDS) expect(new RegExp(`\\b${w}\\b`).test(dump)).toBe(false);
    expect(dump.includes(up.seen()!.prompt)).toBe(false);
    expect(dump.includes(up.seen()!.prompt.split(" ").slice(8).join(" "))).toBe(false);
  }, 40000);

  test("--out writes the JSON and refuses an existing file without --force", async () => {
    dir = mkdtempSync(join(import.meta.dir, "../tmp-test-bench-"));
    const out = join(dir, "Sam's baseline.json");
    const up = tracked(fakeEngine());
    const r = await runBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--loads", "1", "--input-tokens", "16", "--output-tokens", "8", "--out", out]);
    expect(JSON.parse(await Bun.file(out).text()).schema).toBe("rightnow-bench.v1");
    expect((r.data as { loads: unknown[] }).loads.length).toBe(1);
    // The measured engine and GPUs belong to Yours today, independently of the kit and target GPUs.
    expect(r.text.split("\n").at(-2)).toContain("shares your measurements, GPU and engine details with RightNow");
    const check = commandLine(["rightnow", "check", "ORG/NAME", "--gpu", "KIND", "--count", "N", "--target-ms", "MS", "--at-load", "LOAD", "--yours-today", out,
      "--today-gpu", "MEASURED_KIND:MEASURED_COUNT", "--today-engine", "ENGINE", "--today-engine-version", "VERSION"]);
    expect(r.text.split("\n").at(-1)).toBe("Next: " + check);
    writeFileSync(out, "old");
    const e = await catchBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--loads", "1", "--input-tokens", "16", "--output-tokens", "8", "--out", out]);
    expect(e.code).toBe("exists");
  }, 40000);

  test("url refusals: a username, a query string, ftp", async () => {
    for (const url of ["http://user:pw@127.0.0.1:8000", "http://127.0.0.1:8000/?x=1", "ftp://127.0.0.1:8000"]) {
      const e = await catchBench(["bench", "--url", url, "--model", "m"]);
      expect(e.code).toBe("usage");
    }
  });

  test("a bad --url is named --url, the flag bench takes", async () => {
    for (const url of ["notaurl", "ftp://127.0.0.1:8000", "http://user:pw@127.0.0.1:8000", "http://127.0.0.1:8000/?x=1"]) {
      const e = await catchBench(["bench", "--url", url, "--model", "m"]);
      expect(e.message, url).toStartWith("--url ");
      expect(e.message).not.toContain("--upstream");
    }
  });

  test("an --out in a folder that is not there is refused before the first request, never after the measure", async () => {
    const where = mkdtempSync(join(import.meta.dir, "../tmp-test-bench-"));
    try {
      const up = tracked(fakeEngine());
      const e = await catchBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--loads", "1", "--input-tokens", "16", "--output-tokens", "8", "--out", join(where, "missing", "b.json")]);
      expect([e.code, e.exit, e.data]).toEqual(["out_unusable", "usage", { reason: "no_folder" }]);
      expect(up.seen()).toBeNull();
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  });

  test("bad values are refused before anything runs", async () => {
    const bad: [string, string][] = [
      ["--loads", "0,8"],
      ["--loads", "1,8,32,64,128,256,512"],
      ["--loads", "257"],
      ["--input-tokens", "8"],
      ["--output-tokens", "4"],
      ["--requests", "10001"],
      ["--seconds", "9"],
      ["--api-key-env", "lower-case"],
    ];
    for (const [flag, value] of bad) {
      const e = await catchBench(["bench", "--url", "http://127.0.0.1:8000", "--model", "m", flag, value]);
      expect(e.code).toBe("usage");
    }
    const missing = await catchBench(["bench", "--url", "http://127.0.0.1:8000", "--model", "m", "--api-key-env", "RNBENCH_NOPE"]);
    expect(missing.code).toBe("usage");
    expect(missing.message).toContain("RNBENCH_NOPE");
  });

  test("--api-key-env never names a RIGHTNOW_ variable: refused before any request, and over MCP it is no argument", async () => {
    const up = tracked(fakeEngine());
    const was = process.env.RIGHTNOW_TOKEN;
    process.env.RIGHTNOW_TOKEN = "rn_FAKE_bench_value_not_a_real_token";
    try {
      const e = await catchBench(["bench", "--url", `http://127.0.0.1:${up.serve.port}`, "--model", "m", "--api-key-env", "RIGHTNOW_TOKEN"]);
      expect(e.code).toBe("usage");
      expect(JSON.stringify({ m: e.message, h: e.hint })).not.toContain("rn_FAKE_bench_value_not_a_real_token");
      expect(up.seen()).toBe(null);
      const r = (await callTool(BENCH_COMMAND, { url: `http://127.0.0.1:${up.serve.port}`, model: "m", "api-key-env": "RIGHTNOW_TOKEN" })) as { isError: boolean };
      expect(r.isError).toBe(true);
      expect(up.seen()).toBe(null);
    } finally {
      if (was === undefined) delete process.env.RIGHTNOW_TOKEN;
      else process.env.RIGHTNOW_TOKEN = was;
    }
  });

  test("a redirect from the engine is never followed: the address it names gets no request, and the key stays with the engine", async () => {
    const other = tracked(fakeEngine());
    let hits = 0;
    const hop = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch() {
        hits++;
        return new Response(null, { status: 307, headers: { location: `http://127.0.0.1:${other.serve.port}/v1/completions` } });
      },
    });
    servers.push(hop);
    process.env.RNBENCH_TEST_KEY = SECRET;
    try {
      const e = await catchBench(["bench", "--url", `http://127.0.0.1:${hop.port}`, "--model", "m", "--loads", "1", "--requests", "1", "--input-tokens", "16", "--output-tokens", "8", "--seconds", "10", "--api-key-env", "RNBENCH_TEST_KEY"]);
      expect(e.code).toBe("bench_failed");
      expect(hits).toBeGreaterThan(0);
      expect(other.seen()).toBe(null);
    } finally {
      delete process.env.RNBENCH_TEST_KEY;
    }
  }, 40000);
});

/** A sample IPv4 address from its four numbers (the public export holds no address written out). */
const v4 = (a: number, b: number, c: number, d: number): string => [a, b, c, d].join(".");

describe("bench helpers", () => {
  test("percentile is nearest-rank on sorted values", () => {
    expect(percentile([], 50)).toBe(null);
    expect(percentile([5], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4], 75)).toBe(3);
    expect(percentile([1, 2, 3, 4], 100)).toBe(4);
    expect(percentile([1, 2, 3, 4], 1)).toBe(1);
    expect(percentile([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 90)).toBe(90);
  });

  test("endpointWord: loopback, private and public", () => {
    expect(endpointWord("http://127.0.0.1:8000")).toBe("loopback");
    expect(endpointWord("http://localhost:8000")).toBe("loopback");
    expect(endpointWord("http://[::1]:8000")).toBe("loopback");
    expect(endpointWord("http://[7f::1]:8000")).toBe("public");
    expect(endpointWord("http://[::ffff:127.0.0.1]:8000")).toBe("loopback");
    expect(endpointWord("http://[::ffff:c0a8:1]:8000")).toBe("private");
    expect(endpointWord(`http://${v4(127, 5, 5, 5)}:8000`)).toBe("loopback");
    expect(endpointWord(`http://${v4(10, 1, 2, 3)}:8000`)).toBe("private");
    expect(endpointWord(`http://${v4(172, 16, 0, 1)}:8000`)).toBe("private");
    expect(endpointWord(`http://${v4(172, 31, 255, 255)}:8000`)).toBe("private");
    expect(endpointWord(`http://${v4(192, 168, 1, 1)}:8000`)).toBe("private");
    expect(endpointWord("http://[fc00::1]:8000")).toBe("private");
    expect(endpointWord(`http://${v4(8, 8, 8, 8)}:8000`)).toBe("public");
    expect(endpointWord(`http://${v4(172, 32, 0, 1)}:8000`)).toBe("public");
    expect(endpointWord("http://[fe80::1]:8000")).toBe("public");
  });
});
