import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Command } from "../src/commands.ts";
import { parse } from "../src/core/args.ts";
import { retrySafe } from "../src/core/codes.ts";
import { CliError } from "../src/core/errors.ts";
import { event, type Io } from "../src/core/output.ts";
import { stopBackground, windowCall } from "../src/trace/background.ts";
import { RECORD_COMMAND, startRecorder } from "../src/trace/record.ts";
import { traceSha256 } from "../src/trace/trace.ts";

/** A fake engine: answers chat completions three ways, chosen by a marker in the request body. */
function fakeUpstream() {
  const sse = (chunks: string[]) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
          c.close();
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      const body = await req.text();
      if (req.method !== "POST" || !new URL(req.url).pathname.endsWith("/v1/chat/completions")) return new Response("nope", { status: 404 });
      if (body.includes('"kind":"nonstream"')) {
        return Response.json({ id: "x", choices: [], usage: { prompt_tokens: 120, completion_tokens: 30, prompt_tokens_details: { cached_tokens: 100 } } });
      }
      if (body.includes('"kind":"stream"')) {
        return sse([
          'data: {"id":"1","choices":[{"delta":{"content":"he"}}]}\n\n',
          'data: {"id":"2","choices":[{"delta":{"content":"llo"}}]}\n\n',
          'data: {"id":"3","choices":[],"usage":{"prompt_tokens":50,"completion_tokens":3}}\n\n',
          "data: [DONE]\n\n",
        ]);
      }
      if (body.includes('"kind":"nousage"')) {
        return sse(['data: {"id":"4","choices":[{"delta":{"content":"hi"}}]}\n\n', "data: [DONE]\n\n"]);
      }
      return new Response("unknown", { status: 400 });
    },
  });
}

const io: Io = { out: () => {}, err: () => {}, json: true };

function run(p: string[]): { words: string[]; flags: Map<string, string | true>; rest: string[] } {
  return parse(p, new Set(["force"]));
}

async function catchRun(p: string[]): Promise<CliError> {
  let out: CliError | undefined;
  try {
    await RECORD_COMMAND.run(run(p), io);
  } catch (e) {
    out = e as CliError;
  }
  if (out === undefined) throw new Error("the command did not refuse");
  return out;
}

function body(kind: string): string {
  return JSON.stringify({ model: "m", kind, stream: kind !== "nonstream", messages: [{ role: "user", content: "SECRET PROMPT ACME" }] });
}

async function bytes(res: Response): Promise<Uint8Array> {
  return new Uint8Array(await res.arrayBuffer());
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]!);
}

const servers: ReturnType<typeof Bun.serve>[] = [];
function tracked(s: ReturnType<typeof Bun.serve>): ReturnType<typeof Bun.serve> {
  servers.push(s);
  return s;
}
afterAll(() => {
  for (const s of servers) s.stop(true);
  if (dir !== "") rmSync(dir, { recursive: true, force: true });
});

function temporaryFolder() {
  const parent = join(import.meta.dir, "../tmp");
  mkdirSync(parent, { recursive: true });
  return mkdtempSync(join(parent, "test-record-"));
}

let dir = "";

describe("trace record", () => {
  test("passes answers through byte-identical and records only the numbers", async () => {
    const up = tracked(fakeUpstream());
    const rec = startRecorder({ upstream: `http://127.0.0.1:${up.port}`, host: "127.0.0.1", port: 0 });
    const kinds = ["nonstream", "stream", "nousage"];
    for (const kind of kinds) {
      const through = await fetch(`http://127.0.0.1:${rec.port}/v1/chat/completions`, { method: "POST", body: body(kind) });
      const direct = await fetch(`http://127.0.0.1:${up.port}/v1/chat/completions`, { method: "POST", body: body(kind) });
      expect(sameBytes(await bytes(through), await bytes(direct))).toBe(true);
    }
    const s = await rec.stop();
    expect(s.recorded).toBe(2);
    expect(s.skipped).toBe(1);
    expect(s.rows.length).toBe(2);
    expect(s.rows[0]!.slice(1)).toEqual([120, 100, 30, 0, 0, 0, 0]);
    expect(s.rows[1]!.slice(1)).toEqual([50, 0, 3, 1, 0, 0, 0]);
    expect(s.rows[0]![0]! > 0).toBe(true);
    expect(s.rows[1]![0]! >= s.rows[0]![0]!).toBe(true);
    const dump = JSON.stringify(s.rows);
    expect(dump).not.toContain("ACME");
    expect(dump).not.toContain("SECRET");
  }, 15000);

  test("a recording in which the engine refused every request says so, with the status", async () => {
    let n = 0;
    const up = tracked(Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("no", { status: n++ ? 503 : 404 }) }));
    const port = freePort(), where = temporaryFolder(), out = join(where, "none.json"), stop = new AbortController();
    const result = RECORD_COMMAND.run(run(["trace", "record", "--upstream", `http://127.0.0.1:${up.port}`, "--listen", `127.0.0.1:${port}`, "--seconds", "10", "--out", out]), { ...io, signal: stop.signal });
    try {
      for (let i = 0; i < 2; i++) await (await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: body("stream") })).arrayBuffer();
      stop.abort();
      await expect(result).rejects.toMatchObject({ code: "trace_empty", exit: "refused", message: "The engine answered 2 of 2 requests with an error, the last one with 503.", hint: "Make one request work against the engine itself first. Then record again." });
      expect(existsSync(out)).toBe(false);
    } finally {
      stop.abort();
      await result.catch(() => {});
      rmSync(where, { recursive: true, force: true });
    }
  });

  test("where only some were refused, it names what the others lacked", async () => {
    let n = 0;
    const up = tracked(Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => n++ ? Response.json({ id: "x", choices: [] }) : new Response("no", { status: 503 }) }));
    const port = freePort(), where = temporaryFolder(), stop = new AbortController();
    const result = RECORD_COMMAND.run(run(["trace", "record", "--upstream", `http://127.0.0.1:${up.port}`, "--listen", `127.0.0.1:${port}`, "--seconds", "10", "--out", join(where, "none.json")]), { ...io, signal: stop.signal });
    try {
      for (let i = 0; i < 3; i++) await (await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: body("stream") })).arrayBuffer();
      stop.abort();
      const e = await result.then(() => undefined, (x: CliError) => x);
      expect(e).toMatchObject({ code: "trace_empty", message: "No completed request had usable token counts." });
      expect(e!.hint).toContain("stream_options.include_usage");
    } finally {
      stop.abort();
      await result.catch(() => {});
      rmSync(where, { recursive: true, force: true });
    }
  });

  test("record distinguishes supplied request flags from defaults only on kept rows", async () => {
    const up = tracked(fakeUpstream()), port = freePort(), where = temporaryFolder(), out = join(where, "flags.json");
    const stop = new AbortController();
    const result = RECORD_COMMAND.run(run(["trace", "record", "--upstream", `http://127.0.0.1:${up.port}`,
      "--listen", `127.0.0.1:${port}`, "--seconds", "10", "--out", out]), { ...io, signal: stop.signal });
    try {
      for (const input of [{ kind: "stream", stream: true }, { kind: "nonstream", stream: false },
        { kind: "stream" }, { kind: "nonstream", stream: "true" }, { kind: "nousage" }]) {
        const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: JSON.stringify(input) });
        await response.arrayBuffer();
      }
      stop.abort();
      const recorded = await result;
      expect(recorded.data).toMatchObject({ recorded: 4, skipped: 1, summary: { stream_share: 0.25, stream_defaulted: 2, cache_defaulted: 2 } });
      expect(recorded.text).toContain("Cache use was unknown for 2 of 4 requests");
      expect(recorded.text).toContain("2 missing or unreadable stream flags defaulted to 0");
      expect(recorded.text).toContain("cannot confirm whether replies streamed");
      const trace = JSON.parse(readFileSync(out, "utf8"));
      expect(trace).not.toHaveProperty("stream_defaulted");
      expect(trace).not.toHaveProperty("cache_defaulted");
      expect(trace.rows.map((r: number[]) => r[4])).toEqual([1, 0, 0, 0]);
    } finally {
      stop.abort();
      await result.catch(() => {});
      rmSync(where, { recursive: true, force: true });
    }
  });

  test("a listen address that is not loopback is refused before anything starts", async () => {
    const e = await catchRun(["trace", "record", "--upstream", "http://127.0.0.1:8000", "--listen", "0.0.0.0:8001", "--out", "x.json"]);
    expect(e.code).toBe("usage");
    expect(e.exit).toBe("usage");
  });

  test("an existing --out without --force is refused before anything starts", async () => {
    dir = temporaryFolder();
    const out = join(dir, "t.json");
    writeFileSync(out, "old");
    const e = await catchRun(["trace", "record", "--upstream", "http://127.0.0.1:1", "--out", out]);
    expect(e.code).toBe("exists");
    expect(e.exit).toBe("refused");
  });

  test("a file made at --out during the recording is never replaced: the trace is kept beside it, and the command refuses", async () => {
    const up = tracked(fakeUpstream());
    const free = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
    const port = free.port;
    free.stop(true);
    const where = temporaryFolder();
    const out = join(where, "t.json");
    const stop = new AbortController();
    // Once recording: one request through, then another program writes --out, then the recording is stopped.
    const live: Io = {
      ...io,
      signal: stop.signal,
      onEvent: (e) => {
        if (e.event !== "recording") return;
        void (async () => {
          await (await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: body("nonstream") })).arrayBuffer();
          await Bun.sleep(50);
          writeFileSync(out, "theirs");
          stop.abort();
        })();
      },
    };
    try {
      let e: CliError | undefined;
      try {
        await RECORD_COMMAND.run(run(["trace", "record", "--upstream", `http://127.0.0.1:${up.port}`, "--listen", `127.0.0.1:${port}`, "--seconds", "10", "--out", out]), live);
      } catch (x) {
        e = x as CliError;
      }
      expect([e?.code, e?.exit]).toEqual(["exists", "refused"]);
      expect(readFileSync(out, "utf8")).toBe("theirs");
      const kept = e!.data!.file as string;
      expect(dirname(kept)).toBe(dirname(out));
      expect(e!.hint).toContain(kept);
      expect(JSON.parse(readFileSync(kept, "utf8")).schema).toBe("rightnow-trace.v1");
      expect(readdirSync(where).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  }, 20000);

  test("an unreachable upstream answers one 502 and records a skip", async () => {
    const dead = tracked(Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("x") }));
    const deadPort = dead.port;
    dead.stop(true);
    const rec = startRecorder({ upstream: `http://127.0.0.1:${deadPort}`, host: "127.0.0.1", port: 0 });
    const res = await fetch(`http://127.0.0.1:${rec.port}/v1/chat/completions`, { method: "POST", body: body("nonstream") });
    expect(res.status).toBe(502);
    expect(await res.text()).toBe('{"error":{"code":"upstream_unreachable"}}');
    const s = await rec.stop();
    expect(s.recorded).toBe(0);
    expect(s.skipped).toBe(1);
  }, 15000);
});

describe("trace record: what an engine may send back", () => {
  test("failed requests under HTTP 200 pass through unchanged and never count their partial usage", async () => {
    const usage = { prompt_tokens: 8, completion_tokens: 2 };
    const failed = JSON.stringify({ status: " Failed ", usage });
    const last = "data: " + JSON.stringify({ usage }) + "\n\ndata: " + failed + "\n\ndata: [DONE]\n\n";
    const valid = JSON.stringify({ status: "success", usage, error: false });
    const replies = [failed, last, JSON.stringify({ status_code: 503, usage }),
      JSON.stringify({ finish_reason: "cancelled", usage: { prompt_tokens: 99, completion_tokens: 1 } }), valid];
    let next = 0;
    const up = tracked(Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
      await req.arrayBuffer();
      const reply = replies[next++]!;
      return new Response(reply, { headers: { "content-type": reply === last ? "text/event-stream" : "application/json" } });
    } }));
    const rec = startRecorder({ upstream: `http://127.0.0.1:${up.port}`, host: "127.0.0.1", port: 0 });
    try {
      for (const expected of replies) {
        const response = await fetch(`http://127.0.0.1:${rec.port}/v1/chat/completions`,
          { method: "POST", body: body(expected === last ? "stream" : "nonstream") });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe(expected);
      }
      const result = await rec.stop();
      expect(result).toMatchObject({ skipped: 4, recorded: 1 });
      expect(result.rows.map(row => row.slice(1, 5))).toEqual([[8, 0, 2, 0]]);
    } finally {
      await rec.stop();
    }
  });

  test("an engine that compresses anyway: the client gets plain bytes and the request is counted", async () => {
    const seen: (string | null)[] = [];
    const up = tracked(Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        seen.push(req.headers.get("accept-encoding"));
        await req.text();
        const json = JSON.stringify({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } });
        return new Response(Bun.gzipSync(Buffer.from(json)), { headers: { "content-type": "application/json", "content-encoding": "gzip" } });
      },
    }));
    const rec = startRecorder({ upstream: `http://127.0.0.1:${up.port}`, host: "127.0.0.1", port: 0 });
    const res = await fetch(`http://127.0.0.1:${rec.port}/v1/chat/completions`, { method: "POST", body: body("nonstream"), headers: { "content-type": "application/json", "accept-encoding": "gzip" } });
    expect(((await res.json()) as { usage: { prompt_tokens: number } }).usage.prompt_tokens).toBe(7);
    await Bun.sleep(50);
    const r = await rec.stop();
    expect(seen).toEqual(["identity"]);
    expect(r.rows.map((x) => [x[1], x[3]])).toEqual([[7, 2]]);
  });

  test("a stream longer than the held tail still has its usage counted", async () => {
    const piece = 'data: {"choices":[{"delta":{"content":"' + "x".repeat(1000) + '"}}]}\n\n';
    const up = tracked(Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        await req.text();
        return new Response(
          new ReadableStream<Uint8Array>({
            start(c) {
              for (let i = 0; i < 600; i++) c.enqueue(new TextEncoder().encode(piece));
              c.enqueue(new TextEncoder().encode('data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":600}}\n\ndata: [DONE]\n\n'));
              c.close();
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
      },
    }));
    const rec = startRecorder({ upstream: `http://127.0.0.1:${up.port}`, host: "127.0.0.1", port: 0 });
    const res = await fetch(`http://127.0.0.1:${rec.port}/v1/chat/completions`, { method: "POST", body: body("stream") });
    expect((await bytes(res)).length).toBeGreaterThan(600_000);
    await Bun.sleep(50);
    const r = await rec.stop();
    expect(r.rows.map((x) => [x[1], x[3], x[4]])).toEqual([[11, 600, 1]]);
  });
});

/** An engine by hand: it breaks a stream off in the middle (cut), sends a status that no answer can carry (odd), or holds a stream open. */
function brokenEngine() {
  return Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data(s, d) {
    const asked = d.toString();
    if (asked.includes("/odd")) { s.end("HTTP/1.1 999 Odd\r\nContent-Length: 2\r\n\r\nok"); return; }
    s.write("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n");
    if (!asked.includes("/hold")) setTimeout(() => s.terminate(), 20);
  } } });
}

describe("trace record: an engine that breaks an answer off", () => {
  test("nobody sees this program's own code: nothing is printed here, the client gets one closed word or a cut answer, and it is told once", async () => {
    // A program of its own, because Bun writes past process.stderr.
    const code = `
      import { startRecorder } from ${JSON.stringify(join(import.meta.dir, "../src/trace/record.ts").replaceAll("\\", "/"))};
      let told = 0;
      const rec = startRecorder({ upstream: process.argv[1], host: "127.0.0.1", port: 0, onBroken: () => told++ }), at = "http://127.0.0.1:" + rec.port;
      const left = new AbortController(), held = await fetch(at + "/hold", { signal: left.signal });
      await held.body.getReader().read();
      left.abort();
      await Bun.sleep(100);
      const own = told, odd = await fetch(at + "/odd"), said = [odd.status, await odd.text()], cut = [];
      for (let i = 0; i < 2; i++) cut.push(await fetch(at + "/v1/chat/completions", { method: "POST", body: "{}" }).then(r => r.text()).then(() => "whole", () => "cut"));
      const kept = await rec.stop();
      console.log(JSON.stringify({ own, said, cut, told, skipped: kept.skipped, recorded: kept.recorded }));
      process.exit(0);`;
    const engine = brokenEngine();
    try {
      const run = Bun.spawn([process.execPath, "--no-env-file", "-e", code, `http://127.0.0.1:${engine.port}`], { stdout: "pipe", stderr: "pipe", windowsHide: true });
      const [out, err] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
      // A client that leaves is no break of the engine's (own), and more breaks than one are told once.
      expect([out.trim(), err]).toEqual([JSON.stringify({ own: 0, said: [502, '{"error":{"code":"upstream_invalid"}}'], cut: ["cut", "cut"], told: 1, skipped: 2, recorded: 0 }), ""]);
    } finally { engine.stop(true); }
  }, 30_000);
});

/** A loopback port free now. */
function freePort(): number {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const port = s.port as number;
  s.stop(true);
  return port;
}

describe("trace record: a full trace, a busy address, an --out it cannot write, the next step", () => {
  test("past the most one trace takes, every request still passes through, the first are kept and the rest only counted", async () => {
    const up = tracked(fakeUpstream());
    let full = 0;
    const rec = startRecorder({ upstream: `http://127.0.0.1:${up.port}`, host: "127.0.0.1", port: 0, maxRows: 2, onFull: () => full++ });
    for (let i = 0; i < 4; i++) {
      const res = await fetch(`http://127.0.0.1:${rec.port}/v1/chat/completions`, { method: "POST", body: body("nonstream") });
      expect(res.status).toBe(200);
      expect(((await res.json()) as { usage: { prompt_tokens: number } }).usage.prompt_tokens).toBe(120);
      await Bun.sleep(30);
    }
    await Bun.sleep(100);
    const s = await rec.stop();
    expect([s.rows.length, s.recorded, s.left_out, full]).toEqual([2, 2, 2, 1]);
  }, 15000);

  test("a --listen address another program holds is listen_busy, never safe to run unchanged, with a free port as its next step", async () => {
    const holder = tracked(Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }));
    const where = temporaryFolder();
    try {
      const out = join(where, "t.json");
      const e = await catchRun(["trace", "record", "--upstream", "http://127.0.0.1:1", "--listen", `127.0.0.1:${holder.port}`, "--seconds", "10", "--out", out]);
      expect([e.code, e.exit, retrySafe(e.code)]).toEqual(["listen_busy", "refused", false]);
      const listen = e.next![0]!.arguments.listen as string;
      expect(listen).toMatch(/^127\.0\.0\.1:[0-9]+$/);
      expect(listen).not.toBe(`127.0.0.1:${holder.port}`);
      expect(e.hint).toContain(`--listen ${listen}`);
      expect(e.next![0]!.arguments.out).toBe(out);
      expect(e.next![0]!.arguments.seconds).toBe(10);
      const argv = e.next![0]!.argv;
      expect(argv.slice(argv.indexOf("--seconds"), argv.indexOf("--seconds") + 2)).toEqual(["--seconds", "10"]);
      expect(existsSync(out)).toBe(false);
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  });

  test("an --out in a folder that is not there is refused before the window starts, never after it", async () => {
    const where = temporaryFolder();
    try {
      const t0 = Date.now();
      const e = await catchRun(["trace", "record", "--upstream", "http://127.0.0.1:1", "--listen", `127.0.0.1:${freePort()}`, "--seconds", "10", "--out", join(where, "missing", "t.json")]);
      expect(Date.now() - t0).toBeLessThan(5000);
      expect([e.code, e.exit, e.data, retrySafe(e.code)]).toEqual(["out_unusable", "usage", { reason: "no_folder" }, false]);
      expect(e.message).not.toContain(where);
      expect(readdirSync(where)).toEqual([]);
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  }, 20000);

  test("an --out that names a folder is refused as a folder, before the window starts", async () => {
    const where = temporaryFolder();
    try {
      const e = await catchRun(["trace", "record", "--upstream", "http://127.0.0.1:1", "--listen", `127.0.0.1:${freePort()}`, "--seconds", "10", "--out", where, "--force"]);
      expect([e.code, e.data]).toEqual(["out_unusable", { reason: "is_folder" }]);
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  }, 20000);

  test("record preserves the millisecond span of kept arrivals through an early stop", async () => {
    const up = tracked(fakeUpstream()), port = freePort(), where = temporaryFolder(), out = join(where, "span.json");
    const stop = new AbortController();
    const result = RECORD_COMMAND.run(run(["trace", "record", "--upstream", `http://127.0.0.1:${up.port}`,
      "--listen", `127.0.0.1:${port}`, "--seconds", "10", "--out", out]), { ...io, signal: stop.signal });
    const clock = Date.now;
    try {
      let elapsed = 0;
      Date.now = () => 1765000000000 + elapsed;
      for (elapsed of [0, 3, 4]) {
        const response = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`,
          { method: "POST", body: body(elapsed === 4 ? "nousage" : "nonstream") });
        await response.arrayBuffer();
      }
      stop.abort();
      const recorded = await result;
      expect(recorded.data).toMatchObject({ recorded: 2, skipped: 1, summary: { duration_s: 0.003, rate_per_s: 2 / 0.003 } });
      const trace = JSON.parse(readFileSync(out, "utf8"));
      expect(trace.duration_s).toBe(0.003);
      const { rows, columns, ...fields } = trace;
      expect(recorded.data).toMatchObject({ fields });
      expect(recorded.data).not.toHaveProperty("rows");
      expect(recorded.data).not.toHaveProperty("fields.rows");
      expect(fields).toMatchObject({ source: "record", arrivals: "measured", counts: "engine", duration_s: 0.003 });
      expect(trace.rows.map((r: number[]) => r[0])).toEqual([0, 3]);
    } finally {
      Date.now = clock;
      stop.abort();
      await result.catch(() => {});
      rmSync(where, { recursive: true, force: true });
    }
  });

  test("the result names the trace's digest and only its review as the next step", async () => {
    const up = tracked(fakeUpstream());
    const port = freePort();
    const where = temporaryFolder();
    const out = join(where, "t.json");
    const stop = new AbortController();
    const live: Io = {
      ...io,
      signal: stop.signal,
      onEvent: (e) => {
        if (e.event !== "recording") return;
        void (async () => {
          await (await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: body("nonstream") })).arrayBuffer();
          await Bun.sleep(50);
          stop.abort();
        })();
      },
    };
    try {
      const r = await RECORD_COMMAND.run(run(["trace", "record", "--upstream", `http://127.0.0.1:${up.port}`, "--listen", `127.0.0.1:${port}`, "--seconds", "10", "--out", out]), live);
      const data = r.data as { sha256: string; full: boolean; left_out: number };
      expect(data).not.toHaveProperty("upload");
      expect(data.sha256).toBe(traceSha256(JSON.parse(readFileSync(out, "utf8"))));
      expect([data.full, data.left_out]).toEqual([false, 0]);
      expect(r.next!.map((n) => n.tool)).toEqual(["rightnow_trace_show"]);
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  }, 20000);
});

describe("trace windows over MCP: one window a file", () => {
  test("the same file spelled another way (through a link to its folder, or in another case where names ignore case) is refused while its window runs", async () => {
    const where = temporaryFolder();
    mkdirSync(join(where, "real"));
    symlinkSync(join(where, "real"), join(where, "link"), "junction");
    let started = 0;
    const cmd: Command = {
      words: ["trace", "record"],
      summary: "a window that runs until it is stopped",
      params: [],
      readOnly: false,
      async run(_p, wio) {
        started++;
        event(wio, { event: "recording", seconds: 3600, listen: "http://127.0.0.1:1" });
        await new Promise((done) => wio.signal!.addEventListener("abort", done));
        throw new CliError("trace_stopped", "Stopped.", "failed");
      },
    };
    const mcpIo: Io = { out: () => {}, err: () => {}, json: true, waitCapS: 1 };
    const callOf = (out: string) => {
      const args = { out, seconds: 3600 };
      return windowCall(cmd, parse(["trace", "record", "--out", out, "--seconds", "3600"], new Set()), args, mcpIo, "recording");
    };
    try {
      const first = await callOf(join(where, "real", "t.json"));
      expect((first.data as { state: string }).state).toBe("recording");
      const other = process.platform === "win32" || process.platform === "darwin" ? "T.json" : "t.json";
      let e: CliError | undefined;
      try {
        await callOf(join(where, "link", other));
      } catch (x) {
        e = x as CliError;
      }
      expect(e?.code).toBe("call_running");
      expect(started).toBe(1);
    } finally {
      await stopBackground();
      rmSync(where, { recursive: true, force: true });
    }
  }, 20000);
});

describe("ending a trace recording", () => {
  const first = 'data: {"usage":{"prompt_tokens":9,"completion_tokens":1}}\n\n';
  const last = 'data: {"usage":{"prompt_tokens":9,"completion_tokens":2}}\n\ndata: [DONE]\n\n';

  // Deliberately send an early usage record. It cannot stand in for an interrupted answer.
  async function openStream(finishMs: number, clientMs = 4000) {
    let left = false;
    let calls = 0;
    let complete!: () => void;
    const up = tracked(Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      idleTimeout: 0, // The fake engine must leave the stream open until the test completes it.
      async fetch(req) {
        calls++;
        await req.arrayBuffer();
        req.signal.addEventListener("abort", () => { left = true; });
        return new Response(new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode(first));
            complete = () => {
              if (left) return;
              c.enqueue(new TextEncoder().encode(last));
              c.close();
            };
          },
          cancel() { left = true; },
        }), { headers: { "content-type": "text/event-stream" } });
      },
    }));
    const recorder = startRecorder({ upstream: `http://127.0.0.1:${up.port}`, host: "127.0.0.1", port: 0, finishMs });
    const url = `http://127.0.0.1:${recorder.port}/v1/chat/completions`;
    const request = await fetch(url, { method: "POST", body: body("stream"), signal: AbortSignal.timeout(clientMs) });
    return { url, recorder, request, complete, calls: () => calls, left: () => left };
  }

  test("an accepted stream reaches EOF and the window admits no new arrival", async () => {
    const run = await openStream(1500);
    const received = run.request.text().catch(() => null);
    const closing = run.recorder.stop();
    try {
      const refused = await fetch(run.url, { method: "POST", body: body("stream"), keepalive: false, signal: AbortSignal.timeout(500) }).catch(() => null);
      expect(refused === null || refused.status === 503).toBe(true);
      run.complete();
      const counted = await closing;
      expect(await received).toBe(first + last);
      expect(run.calls()).toBe(1);
      expect([counted.recorded, counted.skipped, counted.timed_out]).toEqual([1, 0, 0]);
      expect(counted.rows[0]!.slice(1)).toEqual([9, 0, 2, 1, 0, 0, 0]);
      expect(await run.recorder.stop()).toEqual(counted);
    } finally {
      await closing;
    }
  });

  test("a pause between events preserves every reply and counts only successful completions", async () => {
    const paths = ["/v1/chat/completions", "/v1/responses", "/v1/messages", "/v1/embeddings", "/generate", "/v1/completions"];
    const up = tracked(Bun.serve({
      hostname: "127.0.0.1", port: 0, idleTimeout: 0,
      async fetch(req) {
        await req.arrayBuffer();
        const status = new URL(req.url).pathname === "/v1/completions" ? 429 : 200;
        return new Response(new ReadableStream<Uint8Array>({
          async start(c) {
            c.enqueue(new TextEncoder().encode(first));
            await Bun.sleep(15_000); // Bun checks its default 10 s idle limit at coarse intervals.
            if (req.signal.aborted) return;
            c.enqueue(new TextEncoder().encode(last));
            c.close();
          },
        }), { status, headers: { "content-type": "text/event-stream" } });
      },
    }));
    const recorder = startRecorder({ upstream: "http://127.0.0.1:" + up.port, host: "127.0.0.1", port: 0 });
    try {
      const replies = await Promise.all(paths.map(async (path) => {
        const response = await fetch("http://127.0.0.1:" + recorder.port + path, {
          method: "POST", body: body("stream"), signal: AbortSignal.timeout(25_000),
        });
        return [path, response.status, await response.text().catch(() => null)];
      }));
      expect(replies).toEqual(paths.map((path) => [path, path === "/v1/completions" ? 429 : 200, first + last]));
      const counted = await recorder.stop();
      expect([counted.recorded, counted.skipped, counted.timed_out]).toEqual([1, 1, 0]);
      expect(counted.rows[0]!.slice(1)).toEqual([9, 0, 2, 1, 0, 0, 0]);
    } finally {
      await recorder.stop();
    }
  }, 30_000);

  test("a client leaving cancels generation before the recorder stops and counts one skip", async () => {
    const run = await openStream(150);
    try {
      const reader = run.request.body!.getReader();
      expect((await reader.read()).done).toBe(false);
      await reader.cancel();
      for (let i = 0; i < 100 && !run.left(); i++) await Bun.sleep(10);
      expect(run.left()).toBe(true);
      const counted = await run.recorder.stop();
      expect(counted).toEqual({ recorded: 0, skipped: 1, timed_out: 0, rows: [], left_out: 0 });
      expect(run.calls()).toBe(1);
    } finally {
      await run.recorder.stop();
    }
  });

  test("a stalled stream reaches the bounded deadline and early usage is discarded", async () => {
    const run = await openStream(75);
    const received = run.request.text().catch(() => null);
    const start = performance.now();
    const counted = await run.recorder.stop();
    expect(performance.now() - start).toBeLessThan(2000);
    expect(counted).toEqual({ recorded: 0, skipped: 1, timed_out: 1, rows: [], left_out: 0 });
    expect(await received).not.toBe(first + last);
    for (let i = 0; i < 100 && !run.left(); i++) await Bun.sleep(10);
    expect(run.left()).toBe(true);
    expect(await run.recorder.stop()).toEqual(counted);
  });

  test("a slow first response keeps all bytes and counts once after a long wait for headers", async () => {
    const text = JSON.stringify({ usage: { prompt_tokens: 7, completion_tokens: 3 } });
    const up = tracked(Bun.serve({
      port: 0, hostname: "127.0.0.1", idleTimeout: 0,
      async fetch(req) {
        await req.arrayBuffer();
        await Bun.sleep(15_000);
        return new Response(text, { headers: { "content-type": "application/json" } });
      },
    }));
    const recorder = startRecorder({ upstream: "http://127.0.0.1:" + up.port, host: "127.0.0.1", port: 0 });
    try {
      const response = await fetch("http://127.0.0.1:" + recorder.port + "/v1/completions", {
        method: "POST", body: body("nonstream"), signal: AbortSignal.timeout(25_000),
      });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(text);
      const counts = await recorder.stop();
      expect([counts.recorded, counts.skipped, counts.timed_out]).toEqual([1, 0, 0]);
      expect(counts.rows[0]!.slice(1)).toEqual([7, 0, 3, 0, 0, 0, 0]);
    } finally {
      await recorder.stop();
    }
  }, 30_000);

  test("a request awaiting headers is included when the recorder stops", async () => {
    let finish!: () => void;
    let began!: () => void;
    const ready = new Promise<void>((resolve) => { began = resolve; });
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    const data = { usage: { prompt_tokens: 1, completion_tokens: 3 } };
    const up = tracked(Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        await req.arrayBuffer();
        began();
        await gate;
        return Response.json(data);
      },
    }));
    const rec = startRecorder({ upstream: `http://127.0.0.1:${up.port}`, host: "127.0.0.1", port: 0, finishMs: 1500 });
    const response = fetch(`http://127.0.0.1:${rec.port}/v1/completions`, { method: "POST", body: body("nonstream") }).then((r) => r.json()).catch(() => null);
    await ready;
    const stopped = rec.stop();
    finish();
    expect(await response).toEqual(data);
    const counts = await stopped;
    expect([counts.recorded, counts.skipped, counts.timed_out]).toEqual([1, 0, 0]);
  });
  test("a command stop waits for its last answer before writing the private trace", () => stopDuringAnswer("mcp"));
  test("SIGTERM in the shell keeps the last reply and a second signal does not interrupt the write", () => stopDuringAnswer("shell"));

  async function stopDuringAnswer(entry: "mcp" | "shell") {
    const before = process.listeners("SIGTERM");
    let release!: () => void;
    const up = tracked(Bun.serve({
      port: 0, hostname: "127.0.0.1",
      async fetch(req) {
        await req.arrayBuffer();
        return new Response(new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode(first));
            release = () => {
              c.enqueue(new TextEncoder().encode(last));
              c.close();
            };
          },
        }), { headers: { "content-type": "text/event-stream" } });
      },
    }));
    const where = temporaryFolder();
    const out = join(where, "trace.json");
    const port = freePort();
    const stop = new AbortController();
    let ready!: () => void;
    const started = new Promise<void>((resolve) => { ready = resolve; });
    const live: Io = {
      ...io,
      entry,
      signal: stop.signal,
      onEvent(e) {
        if (e.event === "recording") {
          expect(e.finish_seconds).toBe(10);
          ready();
        }
      },
    };
    const result = RECORD_COMMAND.run(run(["trace", "record", "--upstream", `http://127.0.0.1:${up.port}`, "--listen", `127.0.0.1:${port}`, "--seconds", "10", "--out", out]), live);
    try {
      await started;
      const active = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: body("stream") });
      const response = active.text().catch(() => null);
      // Only invoke this recorder's callback, never the test runner's signal handlers.
      const handlers = process.listeners("SIGTERM").filter((fn) => !before.includes(fn));
      expect(handlers).toHaveLength(entry === "shell" ? 1 : 0);
      if (entry === "shell") handlers[0]!("SIGTERM");
      else stop.abort();
      await Bun.sleep(25);
      if (entry === "shell") {
        expect(process.listeners("SIGTERM")).toContain(handlers[0]!);
        handlers[0]!("SIGTERM");
      }
      expect(existsSync(out)).toBe(false);
      release();
      expect(await response).toBe(first + last);
      expect((await result).data).toMatchObject({ recorded: 1, skipped: 0, timed_out: 0 });
      expect(process.listeners("SIGTERM")).toEqual(before);
      const trace = readFileSync(out, "utf8");
      expect(trace).not.toContain("ACME");
      expect(trace).not.toContain("usage");
      expect(JSON.parse(trace).rows).toEqual([[0, 9, 0, 2, 1, 0, 0, 0]]);
    } finally {
      stop.abort();
      await Promise.resolve(result).catch(() => {});
      rmSync(where, { recursive: true, force: true });
    }
  }

  test("a background call budgets for finishing answers and stops advertising a closed listener", async () => {
    const where = temporaryFolder();
    const out = join(where, "trace.json");
    const cmd: Command = {
      words: ["trace", "record"], summary: "A synthetic window", params: [], readOnly: false,
      async run(_p, wio) {
        event(wio, { event: "recording", seconds: 0, finish_seconds: 10, listen: "http://127.0.0.1:1" });
        await Promise.race([Bun.sleep(500), new Promise<void>((done) => wio.signal!.addEventListener("abort", () => done()))]);
        return { command: "trace record", data: { recorded: 1 } };
      },
    };
    try {
      const upstream = "http://127.0.0.1:8000";
      const progress = await windowCall(cmd, parse(["trace", "record", "--upstream", upstream, "--out", out], new Set()), { upstream, out }, { ...io, waitCapS: 1 }, "recording");
      expect(progress.data).toMatchObject({ state: "recording", finish_seconds: 10, listen: null });
      expect(progress.next).toHaveLength(1);
      expect(progress.next?.[0]?.arguments).toEqual({ upstream, out });
    } finally {
      await stopBackground();
      rmSync(where, { recursive: true, force: true });
    }
  });

});
