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
    await Bun.sleep(100); // let the counting branches finish
    const s = rec.stop();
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

  test("a listen address that is not loopback is refused before anything starts", async () => {
    const e = await catchRun(["trace", "record", "--upstream", "http://127.0.0.1:8000", "--listen", "0.0.0.0:8001", "--out", "x.json"]);
    expect(e.code).toBe("usage");
    expect(e.exit).toBe("usage");
  });

  test("an existing --out without --force is refused before anything starts", async () => {
    dir = mkdtempSync(join(import.meta.dir, "../tmp-test-record-"));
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
    const where = mkdtempSync(join(import.meta.dir, "../tmp-test-record-"));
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
    const s = rec.stop();
    expect(s.recorded).toBe(0);
    expect(s.skipped).toBe(1);
  }, 15000);
});

describe("trace record: what an engine may send back", () => {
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
    const r = rec.stop();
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
    const r = rec.stop();
    expect(r.rows.map((x) => [x[1], x[3], x[4]])).toEqual([[11, 600, 1]]);
  });
});

/** A loopback port free now. */
function freePort(): number {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const port = s.port as number;
  s.stop(true);
  return port;
}

describe("trace record: a full trace, a busy address, an --out it cannot write, the upload size", () => {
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
    const s = rec.stop();
    expect([s.rows.length, s.recorded, s.left_out, full]).toEqual([2, 2, 2, 1]);
  }, 15000);

  test("a --listen address another program holds is listen_busy, never safe to run unchanged, with a free port as its next step", async () => {
    const holder = tracked(Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }));
    const where = mkdtempSync(join(import.meta.dir, "../tmp-test-record-"));
    try {
      const out = join(where, "t.json");
      const e = await catchRun(["trace", "record", "--upstream", "http://127.0.0.1:1", "--listen", `127.0.0.1:${holder.port}`, "--seconds", "10", "--out", out]);
      expect([e.code, e.exit, retrySafe(e.code)]).toEqual(["listen_busy", "refused", false]);
      const listen = e.next![0]!.arguments.listen as string;
      expect(listen).toMatch(/^127\.0\.0\.1:[0-9]+$/);
      expect(listen).not.toBe(`127.0.0.1:${holder.port}`);
      expect(e.hint).toContain(`--listen ${listen}`);
      expect(e.next![0]!.arguments.out).toBe(out);
      expect(existsSync(out)).toBe(false);
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  });

  test("an --out in a folder that is not there is refused before the window starts, never after it", async () => {
    const where = mkdtempSync(join(import.meta.dir, "../tmp-test-record-"));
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
    const where = mkdtempSync(join(import.meta.dir, "../tmp-test-record-"));
    try {
      const e = await catchRun(["trace", "record", "--upstream", "http://127.0.0.1:1", "--listen", `127.0.0.1:${freePort()}`, "--seconds", "10", "--out", where, "--force"]);
      expect([e.code, e.data]).toEqual(["out_unusable", { reason: "is_folder" }]);
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  }, 20000);

  test("the result says whether the trace fits one upload, and names the upload step when it does", async () => {
    const up = tracked(fakeUpstream());
    const port = freePort();
    const where = mkdtempSync(join(import.meta.dir, "../tmp-test-record-"));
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
      const data = r.data as { upload: { too_big: boolean; gzip_bytes: number }; full: boolean; left_out: number };
      expect(data.upload.too_big).toBe(false);
      expect(data.upload.gzip_bytes).toBeGreaterThan(0);
      expect([data.full, data.left_out]).toEqual([false, 0]);
      expect(r.next!.map((n) => n.tool)).toEqual(["rightnow_trace_show", "rightnow_trace_upload"]);
    } finally {
      rmSync(where, { recursive: true, force: true });
    }
  }, 20000);
});

describe("trace windows over MCP: one window a file", () => {
  test("the same file spelled another way (through a link to its folder, or in another case where names ignore case) is refused while its window runs", async () => {
    const where = mkdtempSync(join(import.meta.dir, "../tmp-test-record-"));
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
