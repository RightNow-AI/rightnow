import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { store, type BrowserPending } from "../src/auth/store.ts";
import { COMMANDS, find, type Command } from "../src/commands.ts";
import { argvOf, callTool, idOfEdges, INSTRUCTIONS, serve, toolList } from "../src/mcp.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * One MCP call from end to end: a call the client cancelled never reaches RightNow, every call answers within its own
 * deadline, the read loop never waits on a call or rescans a long line, odd frames get answers under their own ids, a
 * read-only call stops once the client is gone, a later sign-in call waits, runs lists stay small, and every argument
 * speaks in the tool's own words.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "at_" + "c4l5l6s7".repeat(6);
let dir = "";
let api: Fake;

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  api.tokens.add(TOKEN);
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

async function until<T>(get: () => T | undefined, ms: number): Promise<T | undefined> {
  const end = Date.now() + ms;
  for (;;) {
    const v = get();
    if (v !== undefined || Date.now() > end) return v;
    await Bun.sleep(20);
  }
}

const call = (id: unknown, name: string, args: Record<string, unknown>) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

/** `rightnow mcp` as a host runs it: a child process, one JSON-RPC message a line on stdin and stdout. */
function mcpServer(env: Record<string, string>) {
  const p = Bun.spawn(["bun", MAIN, "mcp"], { cwd: dir, env: { ...process.env, ...env }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const seen: any[] = [];
  void (async () => {
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of p.stdout) {
      buf += dec.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) seen.push({ at: Date.now(), msg: JSON.parse(line) });
      }
    }
  })();
  return {
    seen,
    send(msg: unknown) {
      p.stdin.write(JSON.stringify(msg) + "\n");
      p.stdin.flush();
    },
    reply(id: unknown, ms: number) {
      return until(() => seen.find((s) => s.msg.id === id && !("method" in s.msg)), ms);
    },
    async close(): Promise<number> {
      p.stdin.end();
      const code = await Promise.race([p.exited, Bun.sleep(20_000).then(() => null)]);
      if (code === null) p.kill();
      return code ?? -1;
    },
  };
}

/** The server in this process, fed chunk by chunk, on the commands given. */
function localServer(commands: readonly Command[] = COMMANDS) {
  const queue: Uint8Array[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  const nudge = () => {
    const w = wake;
    wake = null;
    w?.();
  };
  async function* input(): AsyncIterable<Uint8Array> {
    for (;;) {
      if (queue.length > 0) {
        yield queue.shift()!;
        continue;
      }
      if (closed) return;
      await new Promise<void>((r) => (wake = r));
    }
  }
  const seen: any[] = [];
  const done = serve(input(), (line) => void seen.push({ at: Date.now(), msg: JSON.parse(line) }), commands);
  const enc = new TextEncoder();
  return {
    seen,
    done,
    raw(bytes: Uint8Array) {
      queue.push(bytes);
      nudge();
    },
    line(text: string) {
      queue.push(enc.encode(text + "\n"));
      nudge();
    },
    send(msg: unknown) {
      queue.push(enc.encode(JSON.stringify(msg) + "\n"));
      nudge();
    },
    close() {
      closed = true;
      nudge();
    },
    reply(id: unknown, ms: number) {
      return until(() => seen.find((s) => !Array.isArray(s.msg) && s.msg.id === id && !("method" in s.msg)), ms);
    },
  };
}

/** A tool of this test's own that waits until its call is stopped, or `ms` pass. */
function waiter(name: string, readOnly: boolean, ms: number, log: string[]): Command {
  return {
    words: [name],
    summary: "A test tool that waits.",
    params: [],
    readOnly,
    async run(_p, io) {
      const stopped = await new Promise<boolean>((done) => {
        const t = setTimeout(() => done(false), ms);
        io.signal?.addEventListener("abort", () => {
          clearTimeout(t);
          done(true);
        });
      });
      log.push(`${name} ${stopped ? "stopped" : "ended"}`);
      return { command: name, data: { stopped }, text: "" };
    },
  };
}

/** Process environment for a call run in this process, put back after. */
async function withEnv<T>(env: Record<string, string | undefined>, work: () => Promise<T>): Promise<T> {
  const was: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    was[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await work();
  } finally {
    for (const [k, v] of Object.entries(was)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/** A sign-in pair from the stand-in's own device flow, the owner's Authorize already pressed. */
async function devicePair(on: Fake = api): Promise<{ access_token: string; refresh_token: string }> {
  const post = async (path: string, body: unknown) => (await fetch(`${on.url}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  const dc = (await post("/device/code", { client_id: "rightnow-cli", scope: "optimizations" })) as { device_code: string };
  on.approve();
  return (await post("/device/token", { device_code: dc.device_code, client_id: "rightnow-cli" })) as { access_token: string; refresh_token: string };
}

const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

/** A trace file of two requests, checked by rightnow_trace_import the way an agent makes one. */
async function traceFile(name: string): Promise<string> {
  const log = join(dir, `${name}-log.jsonl`);
  writeFileSync(log, [0, 1].map((i) => JSON.stringify({ time: `2026-12-13T00:00:0${i}Z`, prompt_tokens: 100 + i, completion_tokens: 40 })).join("\n") + "\n");
  const out = join(dir, `${name}-trace.json`);
  const r = (await callTool(find(["trace", "import"])!.cmd, { file: log, out })) as any;
  expect(r.isError).toBe(false);
  return out;
}

/** How many trace uploads to this run reached the stand-in, refused or taken. */
const tracePuts = (run: string) => api.seen.filter((x) => x.method === "PUT" && x.path === `/optimizations/${run}/trace`).length;

describe("a call the client cancelled never reaches RightNow (item 3)", () => {
  test("an order and a trace cancelled while the sign-in refreshes send nothing, a retry meanwhile is told the call is stopping, and the sign-in stays", async () => {
    // A sign-in from the stand-in's own device flow, its access token already at its end, so the call refreshes first. Before
    // each cancelled call the saved pair is put back at its end, as an hour later.
    const dc = (await (await fetch(`${api.url}/device/code`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: "rightnow-cli", scope: "optimizations" }) })).json()) as { device_code: string };
    api.approve();
    const t = (await (await fetch(`${api.url}/device/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ device_code: dc.device_code, client_id: "rightnow-cli" }) })).json()) as { access_token: string; refresh_token: string };
    const saved = { RIGHTNOW_CONFIG_DIR: join(dir, "config-cancel"), RIGHTNOW_KEYCHAIN: "off" };
    const { store } = await import("../src/auth/store.ts");
    await store.write({ api: api.url, access_token: t.access_token, refresh_token: t.refresh_token, expires_utc: "2026-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } }, saved);
    const ending = async () => {
      const now = (await store.read(saved))!;
      await store.write({ ...now, expires_utc: "2026-01-01T00:00:00Z" }, saved);
    };
    const log = join(dir, "cancel-log.jsonl");
    writeFileSync(log, [0, 1].map((i) => JSON.stringify({ time: `2026-12-13T00:00:0${i}Z`, prompt_tokens: 100 + i, completion_tokens: 40 })).join("\n") + "\n");
    const trace = join(dir, "cancel-trace.json");
    const s = mcpServer({ RIGHTNOW_API_URL: api.url, ...saved, RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" });
    const order = { model: "Qwen/Qwen3-8B", gpu: "b200", count: 1 };
    try {
      s.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
      expect(await s.reply(1, 15_000)).toBeTruthy();
      s.send(call(2, "rightnow_trace_import", { file: log, out: trace }));
      expect((await s.reply(2, 15_000))?.msg.result.isError).toBe(false);
      api.orders.length = 0;
      api.refreshDelayMs = 2500;

      // The order: cancelled once its refresh is under way, before the order could go.
      await ending();
      const refreshes = api.refreshes;
      s.send(call(10, "rightnow_optimize", order));
      expect(await until(() => (api.refreshes > refreshes ? true : undefined), 10_000)).toBe(true);
      s.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 10, reason: "the person pressed Esc" } });
      // The same call again while the first still stops: refused, in words that say it was cancelled, never "it answers".
      s.send(call(11, "rightnow_optimize", order));
      const again = await s.reply(11, 5000);
      expect(again?.msg.result.structuredContent.error).toMatchObject({ code: "call_running", message: "The same call was cancelled, and it is still stopping here.", hint: "Call it again in a few seconds if you still need it." });
      await Bun.sleep(4000);
      expect(api.orders).toEqual([]);
      expect(s.seen.some((x) => x.msg.id === 10)).toBe(false);

      // The trace upload: the same.
      await ending();
      const before = api.refreshes;
      s.send(call(20, "rightnow_trace_upload", { file: trace, run: "run_wait01" }));
      expect(await until(() => (api.refreshes > before ? true : undefined), 10_000)).toBe(true);
      s.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 20 } });
      await Bun.sleep(4000);
      expect(api.traces.has("run_wait01")).toBe(false);
      expect(s.seen.some((x) => x.msg.id === 20)).toBe(false);

      // The refreshes the cancelled calls made were kept: the sign-in still orders, once.
      api.refreshDelayMs = 0;
      s.send(call(30, "rightnow_optimize", order));
      const ordered = await s.reply(30, 20_000);
      expect(ordered?.msg.result.isError).toBe(false);
      expect(api.orders).toHaveLength(1);
    } finally {
      api.refreshDelayMs = 0;
      expect(await s.close()).toBe(0);
    }
  }, 90_000);

  test("a cancel while the sign-in renews a token RightNow says has ended stops the request that would go again", async () => {
    // The saved pair ends an hour from now, but RightNow says its access token has ended (a clock that runs behind): the
    // request goes, hears token_expired, the pair is renewed, and the request would go again.
    const pair = await devicePair();
    const saved = { RIGHTNOW_CONFIG_DIR: join(dir, "config-cancel-expired"), RIGHTNOW_KEYCHAIN: "off" };
    await store.write({ api: api.url, access_token: pair.access_token, refresh_token: pair.refresh_token, expires_utc: inAnHour(), workspace: { id: "ws_test01", name: "Test" } }, saved);
    const endedEarly = async () => {
      const now = (await store.read(saved))!;
      api.expired.add(now.access_token);
      await store.write({ ...now, expires_utc: inAnHour() }, saved);
    };
    const trace = await traceFile("cancel-expired");
    const s = mcpServer({ RIGHTNOW_API_URL: api.url, ...saved, RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" });
    try {
      s.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
      expect(await s.reply(1, 15_000)).toBeTruthy();
      api.refreshDelayMs = 3000;

      // The trace upload: its first send is refused, then the call is cancelled while the pair is renewed.
      await endedEarly();
      const sent = tracePuts("run_late01");
      const before = api.refreshes;
      s.send(call(20, "rightnow_trace_upload", { file: trace, run: "run_late01" }));
      expect(await until(() => (api.refreshes > before ? true : undefined), 10_000)).toBe(true);
      s.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 20 } });
      await Bun.sleep(4500);
      expect(tracePuts("run_late01") - sent).toBe(1);
      expect(api.traces.has("run_late01")).toBe(false);
      expect(s.seen.some((x) => x.msg.id === 20)).toBe(false);

      // An order that names two GPU candidates: its ask is the call's first request, so nothing is read before it.
      await endedEarly();
      api.orders.length = 0;
      const was = api.refreshes;
      s.send(call(30, "rightnow_optimize", { model: "Qwen/Qwen3-8B", gpu: "b200:1,h200:1" }));
      expect(await until(() => (api.refreshes > was ? true : undefined), 10_000)).toBe(true);
      s.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 30 } });
      await Bun.sleep(4500);
      expect(api.orders).toEqual([]);
      expect(s.seen.some((x) => x.msg.id === 30)).toBe(false);
    } finally {
      api.refreshDelayMs = 0;
      expect(await s.close()).toBe(0);
    }
  }, 90_000);

  test("a cancel while the call takes up the pair another process saved stops the request that would go again", async () => {
    // RightNow no longer takes the access token held here: another rightnow process refreshed the pair, and saves its new
    // one a moment after this call's first send was refused.
    const mine = await devicePair();
    const theirs = await devicePair();
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: undefined, RIGHTNOW_CONFIG_DIR: join(dir, "config-cancel-adopt"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1" };
    const saved = { RIGHTNOW_CONFIG_DIR: env.RIGHTNOW_CONFIG_DIR, RIGHTNOW_KEYCHAIN: "off" };
    const ws = { id: "ws_test01", name: "Test" };
    await store.write({ api: api.url, access_token: mine.access_token, refresh_token: mine.refresh_token, expires_utc: inAnHour(), workspace: ws }, saved);
    api.tokens.delete(mine.access_token);
    const trace = await traceFile("cancel-adopt");
    const stop = new AbortController();
    const sent = tracePuts("run_adopt01");
    const other = (async () => {
      await until(() => (tracePuts("run_adopt01") > sent ? true : undefined), 10_000);
      await store.write({ api: api.url, access_token: theirs.access_token, refresh_token: theirs.refresh_token, expires_utc: inAnHour(), workspace: ws }, saved);
      stop.abort();
    })();
    const r = (await withEnv(env, () => callTool(find(["trace", "upload"])!.cmd, { file: trace, run: "run_adopt01" }, { signal: stop.signal }))) as any;
    await other;
    expect(tracePuts("run_adopt01") - sent).toBe(1);
    expect(api.traces.has("run_adopt01")).toBe(false);
    expect(r.structuredContent.error?.code).toBe("call_cancelled");
    // The pair taken up stays saved here.
    expect((await store.read(saved))?.refresh_token).toBe(theirs.refresh_token);
  }, 30_000);
});

describe("a call cancelled during a pause never sends its request again", () => {
  // RightNow answers a changing request 429 or 503 with Retry-After: the CLI pauses, then sends it again. A cancel that
  // lands during the pause must stop that resend, or an order is made for a host that got no answer.
  const busy = (status: number) => {
    const seen = { post: 0, put: 0 };
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        if (req.method === "POST") seen.post += 1;
        if (req.method === "PUT") seen.put += 1;
        if (req.method === "GET") return Response.json({ error: "not_found", message: "Not found." }, { status: 404 });
        return Response.json({ error: "busy", message: "Busy." }, { status, headers: { "Retry-After": "2" } });
      },
    });
    return { server, seen, url: `http://127.0.0.1:${server.port}` };
  };

  test("an order answered 429 and cancelled during the pause is asked once", async () => {
    const b = busy(429);
    try {
      const stop = new AbortController();
      setTimeout(() => stop.abort(), 300);
      const env = { RIGHTNOW_API_URL: b.url, RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_CONFIG_DIR: join(dir, "config-pause-order") };
      const r = (await withEnv(env, () => callTool(find(["optimize"])!.cmd, { model: "Qwen/Qwen3-8B", gpu: "b200:1,h200:1" }, { signal: stop.signal }))) as any;
      await Bun.sleep(2500);
      expect(b.seen.post).toBe(1);
      expect(r.structuredContent.error?.code).toBe("call_cancelled");
    } finally {
      b.server.stop(true);
    }
  }, 30_000);

  test("a trace upload answered 503 and cancelled during the pause is sent once", async () => {
    const b = busy(503);
    try {
      const trace = await traceFile("pause-trace");
      const stop = new AbortController();
      setTimeout(() => stop.abort(), 300);
      const env = { RIGHTNOW_API_URL: b.url, RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_CONFIG_DIR: join(dir, "config-pause-trace") };
      const r = (await withEnv(env, () => callTool(find(["trace", "upload"])!.cmd, { file: trace, run: "run_pause01" }, { signal: stop.signal }))) as any;
      await Bun.sleep(2500);
      expect(b.seen.put).toBe(1);
      expect(r.structuredContent.error?.code).toBe("call_cancelled");
    } finally {
      b.server.stop(true);
    }
  }, 30_000);
});

describe("every call answers within its own deadline (item 48)", () => {
  test("a RightNow that never answers ends a read at the call's cap, with the time it waited, and no second try past it", async () => {
    const hung = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
    try {
      const whoami = find(["whoami"])!.cmd;
      const started = Date.now();
      const r = (await withEnv({ RIGHTNOW_API_URL: `http://127.0.0.1:${hung.port}`, RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_CONFIG_DIR: join(dir, "config-hung") }, () => callTool(whoami, {}, { waitCapS: 8 }))) as any;
      const took = Date.now() - started;
      expect(r.isError).toBe(true);
      expect(r.structuredContent.error).toMatchObject({ code: "network", message: "RightNow did not answer within 8 s.", data: { cause: "timeout" } });
      // Before, a read waited 30 s, then 30 s more: past a host that ends a call at a minute.
      expect(took).toBeLessThan(14_000);
    } finally {
      hung.stop(true);
    }
  }, 30_000);

  test("a wait RightNow asks for that does not fit the call is handed on at once, never slept past the cap", async () => {
    let reads = 0;
    const busy = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => (reads++, Response.json({ error: { code: "unavailable", message: "busy" } }, { status: 503, headers: { "Retry-After": "5" } })) });
    try {
      const whoami = find(["whoami"])!.cmd;
      const started = Date.now();
      const r = (await withEnv({ RIGHTNOW_API_URL: `http://127.0.0.1:${busy.port}`, RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_CONFIG_DIR: join(dir, "config-busy") }, () => callTool(whoami, {}, { waitCapS: 8 }))) as any;
      expect(r.structuredContent.error).toMatchObject({ code: "server", data: { retry_after_s: 5 } });
      expect(reads).toBe(1);
      expect(Date.now() - started).toBeLessThan(4000);
    } finally {
      busy.stop(true);
    }
  }, 30_000);

  test("a sign-in's own check of its workspace keeps its time near the call's end, so the owner's Allow is not lost", async () => {
    // RightNow answers /me only once the test lets it, after the call has answered: past what the call has left, within
    // the check's own 15 s. The test moves that moment itself, so a busy machine changes nothing (no real-time race).
    const fresh = fakeApi();
    fresh.meSlug = "acme";
    const behind = fresh.url;
    let answerMe = (): void => {};
    const meHeld = new Promise<void>((go) => (answerMe = go));
    let meAsked = 0;
    const slow = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === "/me") {
          meAsked += 1;
          await meHeld;
        }
        return fetch(behind + u.pathname + u.search, { method: req.method, headers: req.headers, body: req.method === "GET" ? undefined : await req.arrayBuffer() });
      },
    });
    // The pages the stand-in names are on the address this machine talks to.
    fresh.url = `http://127.0.0.1:${slow.port}`;
    const config = join(dir, "config-pin-slow");
    const env = { RIGHTNOW_API_URL: fresh.url, RIGHTNOW_TOKEN: undefined, RIGHTNOW_CONFIG_DIR: config, RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1", AI_AGENT: undefined, CLAUDECODE: undefined };
    try {
      await withEnv(env, async () => {
        const login = find(["login"])!.cmd;
        const first = (await callTool(login, { device: true, workspace: "acme" }, { waitCapS: 8 })) as any;
        expect(first.structuredContent.data).toMatchObject({ state: "pending", new_code: true });
        fresh.approve();
        // The call still answers in its own time, with the code pending: the sign-in it saves lands a moment after.
        const started = Date.now();
        const second = (await callTool(login, { device: true, workspace: "acme" }, { waitCapS: 8 })) as any;
        expect(second.structuredContent.data.state).toBe("pending");
        expect(Date.now() - started).toBeLessThan(9000);
        // The check was asked and still waits, so nothing is saved yet: the call answered without it.
        for (let i = 0; meAsked === 0 && i < 100; i++) await Bun.sleep(100);
        expect(meAsked).toBe(1);
        expect(await store.read(process.env)).toBeNull();
        answerMe();
        // The save goes on in this same process, as in the MCP server, so its environment stays until it lands. A check
        // cut at the call's end would have revoked the pair instead, and nothing would be kept.
        let kept = await store.read(process.env);
        for (let i = 0; kept === null && i < 200; i++) {
          await Bun.sleep(100);
          kept = await store.read(process.env);
        }
        expect(kept?.workspace.id).toBe("ws_test01");
        expect(fresh.revoked).toEqual([]);
      });
    } finally {
      answerMe();
      slow.stop(true);
      fresh.stop();
    }
  }, 40_000);
});

describe("the read loop never waits on a call, and odd frames get answers (items 66 and 73)", () => {
  test("a call whose id is not a string or an integer is refused at once and runs nothing, so a ping behind it answers", async () => {
    const log: string[] = [];
    const s = localServer([...COMMANDS, waiter("slow", true, 20_000, log)]);
    try {
      for (const id of [null, true, { a: 1 }, 1.5]) {
        s.send(call(id, "rightnow_slow", {}));
        s.send({ jsonrpc: "2.0", id: "p", method: "ping" });
        const ping = await s.reply("p", 1000);
        expect(ping?.msg.result).toEqual({});
        const refused = s.seen.find((x) => x.msg.id === null && x.msg.error?.code === -32600);
        expect(refused?.msg.error.message).toBe("Invalid request: an id is a string or an integer.");
        s.seen.length = 0;
      }
      expect(log).toEqual([]);
    } finally {
      s.close();
      expect(await s.done).toBe(0);
    }
  });

  test("a line too large is refused under its own id, read at the front or at the end, and never searched again chunk by chunk", async () => {
    const s = localServer();
    const enc = new TextEncoder();
    const filler = enc.encode("a".repeat(64 * 1024));
    try {
      // The id first, as most clients write a message: 100 MB in 64 KiB chunks.
      const started = Date.now();
      s.raw(enc.encode('{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"rightnow_version","arguments":{"x":"'));
      for (let i = 0; i < 1600; i++) s.raw(filler);
      s.raw(enc.encode('"}}}\n'));
      const big = await s.reply(7, 20_000);
      expect(big?.msg.error).toEqual({ code: -32600, message: "Message too large." });
      // Before, every chunk searched the whole line again: seconds for a line this size.
      expect(Date.now() - started).toBeLessThan(5000);
      // The id last, as the TypeScript SDK writes a message.
      s.raw(enc.encode('{"method":"tools/call","params":{"name":"rightnow_version","arguments":{"id":"run_x","x":"'));
      for (let i = 0; i < 160; i++) s.raw(filler);
      s.raw(enc.encode('"}},"jsonrpc":"2.0","id":"last-8"}\n'));
      expect((await s.reply("last-8", 10_000))?.msg.error.message).toBe("Message too large.");
      // A line that fits after it is read as before.
      s.send({ jsonrpc: "2.0", id: 9, method: "ping" });
      expect((await s.reply(9, 2000))?.msg.result).toEqual({});
    } finally {
      s.close();
      expect(await s.done).toBe(0);
    }
  }, 40_000);

  test("an id is read only at the top of the message", () => {
    expect(idOfEdges('{"jsonrpc":"2.0","id":12,"method":"x"', "")).toBe(12);
    expect(idOfEdges('{"id":"a\\"b","method":"x"', "")).toBe('a"b');
    expect(idOfEdges('{"method":"tools/call","params":{"arguments":{"id":"run_x"', '"}},"jsonrpc":"2.0","id":5}')).toBe(5);
    // An id inside params is not the message's.
    expect(idOfEdges('{"method":"tools/call","params":{"id":"run_x"', '"x":"y","id":"run_x"}}')).toBeNull();
    expect(idOfEdges('{"method":"x","params":{', '"id":null}')).toBeNull();
  });

  test("a batch gets one array of answers once all are in, a batch of notifications none, an empty one an error", async () => {
    const log: string[] = [];
    const s = localServer([...COMMANDS, waiter("pause", true, 300, log)]);
    try {
      s.line(JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }, call(2, "rightnow_pause", {}), { jsonrpc: "2.0", method: "notifications/initialized" }]));
      const batch = await until(() => s.seen.find((x) => Array.isArray(x.msg)), 5000);
      expect(batch?.msg.map((m: any) => m.id)).toEqual([1, 2]);
      expect(batch?.msg[1].result.structuredContent.data).toEqual({ stopped: false });
      s.line(JSON.stringify([{ jsonrpc: "2.0", method: "notifications/initialized" }]));
      s.line("[]");
      const empty = await until(() => s.seen.find((x) => !Array.isArray(x.msg) && x.msg.error?.code === -32600), 2000);
      expect(empty?.msg).toEqual({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request." } });
      expect(s.seen.filter((x) => Array.isArray(x.msg))).toHaveLength(1);
    } finally {
      s.close();
      expect(await s.done).toBe(0);
    }
  });
});

describe("once the client is gone, a read-only call stops and a changing one finishes (item 69)", () => {
  test("closing stdin stops a wait that only reads, and the server ends once the call that changes something ends", async () => {
    const log: string[] = [];
    const s = localServer([...COMMANDS, waiter("reads", true, 30_000, log), waiter("writes", false, 1500, log)]);
    s.send(call(1, "rightnow_reads", {}));
    s.send(call(2, "rightnow_writes", {}));
    await Bun.sleep(200);
    const closed = Date.now();
    s.close();
    expect(await s.done).toBe(0);
    expect(Date.now() - closed).toBeLessThan(10_000);
    expect(log.sort()).toEqual(["reads stopped", "writes ended"]);
  }, 40_000);
});

describe("a later sign-in call over MCP waits for the Allow (item 64)", () => {
  test("the call that starts a sign-in answers at once, and the same call again waits for the owner", async () => {
    const login = find(["login"])!.cmd;
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: undefined, RIGHTNOW_CONFIG_DIR: join(dir, "config-login"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1", AI_AGENT: undefined, CLAUDECODE: undefined };
    await withEnv(env, async () => {
      const first = (await callTool(login, {}, { waitCapS: 15 })) as any;
      expect(first.structuredContent.data).toMatchObject({ state: "pending", method: "device", new_code: true });
      // The owner presses Authorize a moment after the agent called again with the same arguments.
      setTimeout(() => api.approve(), 1500);
      const started = Date.now();
      const second = (await callTool(login, {}, { waitCapS: 15 })) as any;
      expect(second.structuredContent.data.state).toBe("signed_in");
      expect(Date.now() - started).toBeGreaterThan(1000);
    });
    expect(INSTRUCTIONS).toContain("Then call rightnow_login again with the same arguments while data.state is pending: each later call waits up to 50 s for the person to press Authorize.");
    expect(INSTRUCTIONS).not.toContain("waits for the person to press Authorize. Otherwise");
  }, 40_000);

  test("a call that asks for the code while a browser page waits here answers at once with that new code", async () => {
    // The page opened where the person cannot see it (a browser on an SSH box), so the agent asks for the code instead.
    // That call starts a new code nobody has seen yet: it shows it first, and never waits on it.
    const fresh = fakeApi();
    const login = find(["login"])!.cmd;
    const env = { RIGHTNOW_API_URL: fresh.url, RIGHTNOW_TOKEN: undefined, RIGHTNOW_CONFIG_DIR: join(dir, "config-login-device"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1", AI_AGENT: undefined, CLAUDECODE: undefined };
    try {
      await withEnv(env, async () => {
        const now = Date.now();
        const page: BrowserPending = { api: fresh.url, method: "browser", scope: "optimizations", link: `https://www.rightnowai.co/cli/authorize#rncli_q_${"a".repeat(43)}`, port: 1, pid: process.pid,
          started_utc: new Date(now).toISOString(), expires_utc: new Date(now + 300_000).toISOString() };
        store.writePending(page, process.env);
        const started = Date.now();
        const r = (await callTool(login, { device: true }, { waitCapS: 15 })) as any;
        expect(r.structuredContent.data).toMatchObject({ state: "pending", method: "device", new_code: true });
        expect(Date.now() - started).toBeLessThan(3000);
      });
    } finally {
      fresh.stop();
    }
  }, 30_000);
});

describe("arguments speak in the tool's own words (item 67)", () => {
  const tools = () => toolList() as { name: string; inputSchema: { properties: Record<string, { description: string }> } }[];

  test("a negative number or one with an exponent is refused by its argument's name, and a range by the tool's word", async () => {
    const run = find(["run"])!.cmd;
    expect(() => argvOf(run, { id: "run_abc123", wait: true, timeout: -5 })).toThrow("timeout must be 0 or more.");
    expect(() => argvOf(run, { id: "run_abc123", wait: true, timeout: 1e21 })).toThrow("timeout is too large.");
    expect(() => argvOf(run, { id: "run_abc123", wait: true, timeout: 1e-7 })).toThrow("timeout is too small.");
    expect(() => argvOf(run, { id: "run_abc123", timeout: "soon" })).toThrow("timeout must be a number.");
    const r = (await callTool(run, { id: "run_abc123", wait: true, timeout: -5 })) as any;
    expect(r.structuredContent.error.hint).toContain("This tool takes:");
    // A range the command checks itself names the argument, never the flag.
    const logs = find(["logs"])!.cmd;
    const tail = (await callTool(logs, { id: "run_abc123", tail: 5000 })) as any;
    expect(tail.structuredContent.error.code).toBe("usage");
    expect(tail.structuredContent.error.message).toBe("tail must be between 1 and 1000.");
  });

  test("no argument of any tool names a shell flag, a shell command line or an exit code", () => {
    for (const t of tools()) {
      for (const [name, p] of Object.entries(t.inputSchema.properties)) {
        const at = `${t.name}.${name}`;
        expect(p.description, at).not.toMatch(/(^|[\s(`{])--[a-z]/);
        expect(p.description, at).not.toMatch(/\brightnow [a-z]/);
        expect(p.description, at).not.toMatch(/\bexit [0-9]/i);
        expect(p.description, at).not.toContain("--json");
      }
    }
    const by = Object.fromEntries(tools().map((t) => [t.name, t.inputSchema.properties]));
    expect(by.rightnow_update!["no-verify"]!.description).toContain("unless allow_unread_gpus true.");
    expect(by.rightnow_withdraw!.id!.description).toBe("The run's id (rightnow_runs, data.items[].id).");
    expect(by.rightnow_deploy!["no-send"]!.description).toContain("(rightnow_kit_verify {last:true, post:true})");
    expect(by.rightnow_optimize!.workspace!.description).toContain("is refused (other_workspace), and nothing is sent.");
    expect(by.rightnow_optimize!.gpu!.description).toContain("as rightnow_catalog names it");
    expect(by.rightnow_kit_check!.dir!.description).toBe("The kit folder rightnow_kit_pull printed (kit-<id>), or the kit home that holds it (the kit in use, as rightnow_update keeps it).");
    // The shell keeps its own words.
    expect(find(["update"])!.cmd.params.find((p) => p.name === "no-verify")!.description).toContain("unless --allow-unread-gpus.");
  });
});

describe("a runs list stays small (item 70)", () => {
  async function runs(...args: string[]) {
    const p = Bun.spawn(["bun", MAIN, "runs", ...args, "--json"], { cwd: dir, env: { ...process.env, RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_CONFIG_DIR: join(dir, "config-runs") }, stdout: "pipe", stderr: "pipe" });
    const out = await new Response(p.stdout).text();
    return { code: await p.exited, doc: JSON.parse(out.trim()) };
  }

  test("the newest 50 by default, --limit and --state choose, data.more says more matched, in the server's order", async () => {
    const more = Array.from({ length: 60 }, (_, i) => ({ id: `run_many${String(i).padStart(2, "0")}`, model: "org/m", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0", state: "measuring", kit_state: "locked", created_utc: `2026-12-${String(5 + Math.floor(i / 24)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00Z` }));
    api.runListMore.push(...more);
    try {
      const all = await runs();
      expect(all.code).toBe(0);
      expect(all.doc.data.items).toHaveLength(50);
      expect(all.doc.data.more).toBe(true);
      // The two oldest runs and the ten oldest of the many are the ones left out.
      const ids = all.doc.data.items.map((x: { id: string }) => x.id);
      expect(ids).not.toContain("run_abc123");
      expect(ids).not.toContain("run_wait01");
      expect(ids[0]).toBe("run_many10");
      const one = await runs("--limit", "1");
      expect(one.doc.data.items.map((x: { id: string }) => x.id)).toEqual(["run_many59"]);
      const waiting = await runs("--state", "waiting");
      expect(waiting.doc.data).toMatchObject({ items: [{ id: "run_wait01" }], more: false });
      const bad = await runs("--state", "IGNORE");
      expect(bad.code).toBe(2);
      expect(JSON.stringify(bad.doc)).not.toContain("IGNORE");
    } finally {
      api.runListMore.length = 0;
    }
    const tool = (toolList() as { name: string; inputSchema: { properties: Record<string, { type: string; enum?: string[] }> } }[]).find((t) => t.name === "rightnow_runs")!;
    expect(tool.inputSchema.properties.limit!.type).toBe("number");
    expect(tool.inputSchema.properties.state!.enum).toContain("measuring");
  }, 60_000);
});
