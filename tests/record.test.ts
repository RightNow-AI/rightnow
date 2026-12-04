import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/core/args.ts";
import type { CliError } from "../src/core/errors.ts";
import type { Io } from "../src/core/output.ts";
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
