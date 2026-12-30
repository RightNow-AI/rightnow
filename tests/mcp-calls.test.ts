import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { store, type BrowserPending } from "../src/auth/store.ts";
import { COMMANDS, find, type Command } from "../src/commands.ts";
import { argvOf, callTool, idOfEdges, INSTRUCTIONS, serve, toolList, toolWords } from "../src/mcp.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * One MCP call from end to end: a call the client cancelled never reaches RightNow, every call answers within its own
 * deadline, the read loop never waits on a call or rescans a long line, odd frames get answers under their own ids, a
 * read-only call stops once the client is gone, a later sign-in call waits, runs lists stay small, and every argument
 * speaks in the tool's own words.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "at_" + "c4l5l6s7".repeat(6);
const workspace = { id: "ws_test01", name: "Test", slug: "studio" };
// A direct submission takes the slug. The API ID travels with a checked request's digest.
const selectors = { ours: true, workspace: workspace.slug };
let dir = "";
let api: Fake;

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  api.tokens.add(TOKEN);
  api.meSlug = workspace.slug;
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
function mcpServer(env: Record<string, string>, args = ["mcp"]) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...env }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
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
    sendRaw(line: string) {
      p.stdin.write(line + "\n");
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

test("a version-only server offers a connection check even without host filtering", async () => {
  const host = mcpServer({ RIGHTNOW_CONFIG_DIR: join(dir, "empty"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_API_URL: api.url },
    ["mcp", "--version-only"]);
  try {
    host.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
    const init = (await host.reply(1, 5000))!.msg.result;
    expect(init.instructions.match(/rightnow_[a-z_]+/g)).toEqual(["rightnow_version"]);
    host.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    host.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect((await host.reply(2, 5000))!.msg.result.tools.map((t: { name: string }) => t.name)).toEqual(["rightnow_version"]);
    host.send(call(3, "rightnow_version", {}));
    expect((await host.reply(3, 5000))!.msg.result.structuredContent.data.version).toBe(init.serverInfo.version);
    host.send(call(4, "rightnow_whoami", {}));
    expect((await host.reply(4, 5000))!.msg.error.code).toBe(-32602);
    host.send({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "rightnow_version", arguments: null } });
    expect((await host.reply(5, 5000))!.msg.result.structuredContent).toMatchObject({
      ok: false, error: { code: "usage", exit: 2 },
    });
    host.send({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "rightnow_version" } });
    expect((await host.reply(6, 5000))!.msg.result.structuredContent.data.version).toBe(init.serverInfo.version);
  } finally { expect(await host.close()).toBe(0); }
});

test("a read-only server offers the tools that read, and answers no other", async () => {
  const seen = api.seen.length;
  const host = mcpServer({ RIGHTNOW_CONFIG_DIR: join(dir, "empty"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_API_URL: api.url },
    ["mcp", "--read-only"]);
  try {
    host.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
    expect((await host.reply(1, 5000))!.msg.result.instructions).toContain("Only the RightNow tools that read are available here.");
    host.send({ jsonrpc: "2.0", method: "notifications/initialized" });
    host.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[] = (await host.reply(2, 5000))!.msg.result.tools;
    expect(tools.every((t) => t.annotations.readOnlyHint && !t.annotations.destructiveHint)).toBe(true);
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["rightnow_version", "rightnow_guide", "rightnow_run", "rightnow_logs", "rightnow_kit_status", "rightnow_kit_check"]));
    // Whatever signs in, sends, downloads, measures or starts is not there, and naming it reaches nothing.
    const acting = ["rightnow_login", "rightnow_logout", "rightnow_check", "rightnow_optimize", "rightnow_kit_pull", "rightnow_kit_verify", "rightnow_kit_warm", "rightnow_deploy", "rightnow_update", "rightnow_bench", "rightnow_trace_upload", "rightnow_trace_record"];
    for (const [i, name] of acting.entries()) {
      expect(names).not.toContain(name);
      host.send(call(10 + i, name, {}));
      expect((await host.reply(10 + i, 5000))!.msg.error).toMatchObject({ code: -32602, message: expect.stringMatching(new RegExp("^Unknown tool " + name + "\\. ")) });
    }
    expect(api.seen.length).toBe(seen);
  } finally { expect(await host.close()).toBe(0); }
});

test("a plan-only process refuses the live check even with a populated host environment", async () => {
  const seen = api.seen.length;
  const host = mcpServer({ RIGHTNOW_CONFIG_DIR: join(dir, "empty"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_API_URL: api.url,
    RIGHTNOW_TOKEN: "synthetic_value_for_test_only" }, ["mcp", "--plan-only"]);
  try {
    host.send({ jsonrpc: "2.0", id: 1, method: "initialize" });
    expect((await host.reply(1, 5000))!.msg.result.instructions).toContain("Local planning only");
    host.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect((await host.reply(2, 5000))!.msg.result.tools.map((t: { name: string }) => t.name))
      .toEqual(["rightnow_version", "rightnow_check_preview"]);
    const args = { model: "example/unseen", gpu: "sample", count: 2 };
    host.send(call(3, "rightnow_check_preview", args));
    host.send(call(4, "rightnow_check", args));
    host.send(call(5, "rightnow_login", {}));
    host.send(call(6, "rightnow_check_preview", { ...args, "dry-run": false }));
    host.sendRaw(JSON.stringify(call(7, "rightnow_check_preview", args)).replace('"count":2', '"count":2.0000000000000001'));
    const ok = (await host.reply(3, 5000))!.msg.result;
    expect(ok.structuredContent.data).toMatchObject({ sent: false, dry_run: true, body: { hf_repo: args.model, gpu_count: 2 } });
    expect(JSON.parse(ok.content[0].text)).toEqual(ok.structuredContent);
    for (const id of [4, 5]) expect((await host.reply(id, 5000))!.msg.error.code).toBe(-32602);
    expect((await host.reply(6, 5000))!.msg.result.structuredContent.error.exit).toBe(2);
    expect((await host.reply(7, 5000))!.msg.result.structuredContent.error.message).toContain("lose precision");
    expect(api.seen).toHaveLength(seen);
    expect(JSON.stringify(host.seen)).not.toContain("synthetic_value_for_test_only");
  } finally { expect(await host.close()).toBe(0); }
});

test("MCP rejects a pasted RUN_ID before a workspace read or kit action", async () => {
  let requests = 0;
  const endpoint = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch() {
    requests++;
    return Response.json({}, { status: 404 });
  } });
  const host = mcpServer({
    RIGHTNOW_CONFIG_DIR: join(dir, "placeholder"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: TOKEN,
    RIGHTNOW_API_URL: `http://127.0.0.1:${endpoint.port}`,
  }, ["mcp", "--all"]);
  try {
    for (const [index, tool] of ["run", "logs", "kit_pull", "deploy", "stop", "withdraw"].entries()) {
      const args = tool === "kit_pull" ? { dir: join(dir, "missing"), id: "RUN_ID" } : { id: "RUN_ID" };
      host.send(call(index, "rightnow_" + tool, args));
      const result = (await host.reply(index, 5000))?.msg.result;
      expect(result?.isError, tool).toBe(true);
      expect(result.structuredContent.error.code).toBe("usage");
      expect(result.structuredContent.error.hint).toContain("run ID");
      expect(result.structuredContent.human).toBeUndefined();
      expect(result.structuredContent.next ?? []).toHaveLength(0);
    }
    expect(requests).toBe(0);
  } finally {
    await host.close();
    endpoint.stop(true);
  }
});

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

// Let the workspace read succeed. Expire just this synthetic pair at its first submission
// so the renewal still tests the in-flight order, not a failure before it could be sent.
function expireOnOrder(token: string) {
  const previous = api.expired;
  api.expired = new class extends Set<string> {
    override has(value: string) {
      const request = api.seen.at(-1);
      if (value === token && request?.method === "POST" && request.path === "/optimizations") this.add(value);
      return super.has(value);
    }
  }(previous);
  return () => { api.expired = previous; };
}

// The same for a token RightNow stops taking at its first submission, as when another process renewed the pair.
function refuseOnOrder(token: string) {
  const { tokens } = api;
  const has = tokens.has.bind(tokens);
  tokens.has = (value: string) => {
    const request = api.seen.at(-1);
    if (value === token && request?.method === "POST" && request.path === "/optimizations") tokens.delete(value);
    return has(value);
  };
  return () => { tokens.has = has; };
}

test("a slow sign-in renewal saves the new pair but cannot retry Start after the wait", async () => {
  const pair = await devicePair();
  const saved = { RIGHTNOW_CONFIG_DIR: join(dir, "config-late-start"), RIGHTNOW_KEYCHAIN: "off" };
  await store.write({ api: api.url, access_token: pair.access_token, refresh_token: pair.refresh_token,
    expires_utc: inAnHour(), workspace: { id: "ws_test01", name: "Test" } }, saved);
  const restore = expireOnOrder(pair.access_token);
  const s = mcpServer({ RIGHTNOW_API_URL: api.url, ...saved, RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" });
  try {
    const attempts = () => api.seen.filter(r => r.method === "POST" && r.path === "/optimizations").length;
    const before = attempts(), orders = api.orders.length;
    api.refreshDelayMs = 1250;
    const sent = api.seen.length;
    s.send(call(1, "rightnow_optimize", { model: "example/synthetic", gpu: "sample", count: 1, wait: true, timeout: 1, ...selectors }));
    const result = (await s.reply(1, 10_000))?.msg.result.structuredContent;
    expect(api.seen.slice(sent, sent + 3).map(r => [r.method, r.path])).toEqual([["GET", "/me"], ["GET", "/catalog"], ["POST", "/optimizations"]]);
    expect(attempts() - before).toBe(1);
    expect(api.orders).toHaveLength(orders);
    const after = await store.read(saved);
    expect(!!after && after.refresh_token !== pair.refresh_token).toBeTrue();
    expect(result).toMatchObject({ ok: false, error: { code: "network", retry_safe: false } });
    expect(result.next).toBeUndefined();
    expect(result.human).toBeUndefined();
    expect(result.error.hint).not.toMatch(/login|run the same command again/i);
  } finally {
    restore();
    api.refreshDelayMs = 0;
    expect(await s.close()).toBe(0);
  }
}, 20_000);

// A cancelled call still saves its renewal. Wait for that write before
// picking the pair to expire for the next call, including on a slow runner.
async function savedRenewal(saved: { RIGHTNOW_CONFIG_DIR: string; RIGHTNOW_KEYCHAIN: string }, previous: string) {
  for (let i = 0; i < 200; i++) {
    const current = await store.read(saved);
    if (current && current.refresh_token !== previous) return current;
    await Bun.sleep(100);
  }
  throw new Error("The cancelled call's pair was never saved");
}

describe("a call the client cancelled never reaches RightNow (item 3)", () => {
  test("an order cancelled while the sign-in refreshes sends nothing, a retry meanwhile is told the call is stopping, and the sign-in stays", async () => {
    // A sign-in from the stand-in's own device flow, its access token already at its end, so the call refreshes first.
    const dc = (await (await fetch(`${api.url}/device/code`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: "rightnow-cli", scope: "optimizations" }) })).json()) as { device_code: string };
    api.approve();
    const t = (await (await fetch(`${api.url}/device/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ device_code: dc.device_code, client_id: "rightnow-cli" }) })).json()) as { access_token: string; refresh_token: string };
    const saved = { RIGHTNOW_CONFIG_DIR: join(dir, "config-cancel"), RIGHTNOW_KEYCHAIN: "off" };
    const { store } = await import("../src/auth/store.ts");
    await store.write({ api: api.url, access_token: t.access_token, refresh_token: t.refresh_token, expires_utc: "2026-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test" } }, saved);
    const s = mcpServer({ RIGHTNOW_API_URL: api.url, ...saved, RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" });
    const order = { model: "Qwen/Qwen3-8B", gpu: "b200", count: 1, ...selectors };
    try {
      s.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
      expect(await s.reply(1, 15_000)).toBeTruthy();
      api.orders.length = 0;
      api.refreshDelayMs = 2500;

      // The order: cancelled once its refresh is under way, before the order could go.
      const first = (await store.read(saved))!.refresh_token;
      const refreshes = api.refreshes;
      s.send(call(10, "rightnow_optimize", order));
      expect(await until(() => (api.refreshes > refreshes ? true : undefined), 10_000)).toBe(true);
      s.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 10, reason: "the person pressed Esc" } });
      // The same call again while the first still stops: refused, in words that say it was cancelled, never "it answers".
      s.send(call(11, "rightnow_optimize", order));
      const again = await s.reply(11, 5000);
      expect(again?.msg.result.structuredContent.error).toMatchObject({ code: "call_running", message: "The same call was cancelled, and it is still stopping here.", retry_safe: false, data: { start_unconfirmed: true } });
      await savedRenewal(saved, first);
      // Time for an order that should not go.
      await Bun.sleep(1500);
      expect(api.orders).toEqual([]);
      expect(s.seen.some((x) => x.msg.id === 10)).toBe(false);

      // The refresh the cancelled call made was kept: the sign-in still orders, once.
      api.refreshDelayMs = 0;
      const sent = api.seen.length;
      s.send(call(30, "rightnow_optimize", order));
      const ordered = await s.reply(30, 20_000);
      expect(ordered?.msg.result.isError).toBe(false);
      expect(api.seen.slice(sent, sent + 3).map(r => [r.method, r.path])).toEqual([["GET", "/me"], ["GET", "/catalog"], ["POST", "/optimizations"]]);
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
    const s = mcpServer({ RIGHTNOW_API_URL: api.url, ...saved, RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" });
    try {
      s.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
      expect(await s.reply(1, 15_000)).toBeTruthy();

      // A two-GPU comparison: the workspace read succeeds, then the submission hears token_expired.
      api.refreshDelayMs = 3000;
      api.orders.length = 0;
      const was = api.refreshes;
      const start = api.seen.length;
      const restore = expireOnOrder(pair.access_token);
      try {
        s.send(call(30, "rightnow_optimize", { model: "Qwen/Qwen3-8B", gpu: "b200:1,h200:1", ...selectors }));
        expect(await until(() => (api.refreshes > was ? true : undefined), 10_000)).toBe(true);
        s.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 30 } });
        await savedRenewal(saved, pair.refresh_token);
        await Bun.sleep(1500);
        const sent = api.seen.slice(start).filter(r => r.path === "/me" || r.path === "/optimizations");
        expect(sent.map(r => [r.method, r.path])).toEqual([["GET", "/me"], ["POST", "/optimizations"]]);
        expect(api.orders).toEqual([]);
        expect(s.seen.some((x) => x.msg.id === 30)).toBe(false);
      } finally {
        restore();
      }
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
    const restore = refuseOnOrder(mine.access_token);
    const stop = new AbortController();
    const asked = () => api.seen.filter((x) => x.method === "POST" && x.path === "/optimizations").length;
    const sent = asked(), orders = api.orders.length;
    const other = (async () => {
      await until(() => (asked() > sent ? true : undefined), 10_000);
      await store.write({ api: api.url, access_token: theirs.access_token, refresh_token: theirs.refresh_token, expires_utc: inAnHour(), workspace: ws }, saved);
      stop.abort();
    })();
    const r = (await withEnv(env, () => callTool(find(["optimize"])!.cmd, { model: "Qwen/Qwen3-8B", gpu: "b200:1,h200:1", ...selectors }, { signal: stop.signal }))) as any;
    await other;
    restore();
    expect(asked() - sent).toBe(1);
    expect(api.orders).toHaveLength(orders);
    expect(r.structuredContent.error?.code).toBe("call_cancelled");
    // The pair taken up stays saved here.
    expect((await store.read(saved))?.refresh_token).toBe(theirs.refresh_token);
  }, 30_000);
});

describe("a call cancelled during a pause never sends its request again", () => {
  // RightNow answers a changing request 429 or 503 with Retry-After: the CLI pauses, then sends it again. A cancel that
  // lands during the pause must stop that resend, or an order is made for a host that got no answer.
  const busy = (status: number) => {
    const seen = { post: 0, me: 0 };
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        if (req.method === "GET" && new URL(req.url).pathname === "/me") {
          seen.me += 1;
          return Response.json({ workspace, scope: "optimizations:request" });
        }
        if (req.method === "POST") seen.post += 1;
        if (req.method === "GET") return Response.json({ error: "not_found", message: "Not found." }, { status: 404 });
        return Response.json({ error: "busy", message: "Busy." }, { status, headers: { "Retry-After": "2" } });
      },
    });
    return { server, seen, url: `http://127.0.0.1:${server.port}` };
  };

  for (const status of [429, 503]) test("an order answered " + status + " and cancelled during the pause is asked once", async () => {
    const b = busy(status);
    try {
      const stop = new AbortController();
      setTimeout(() => stop.abort(), 300);
      const env = { RIGHTNOW_API_URL: b.url, RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_CONFIG_DIR: join(dir, "config-pause-order") };
      const r = (await withEnv(env, () => callTool(find(["optimize"])!.cmd, { model: "Qwen/Qwen3-8B", gpu: "b200:1,h200:1", ...selectors }, { signal: stop.signal }))) as any;
      await Bun.sleep(2500);
      expect(b.seen.me).toBe(1);
      expect(b.seen.post).toBe(1);
      expect(r.structuredContent.error).toMatchObject(status === 429
        ? { code: "call_cancelled", exit: 130, retry_safe: false }
        : { code: "server", retry_safe: false, data: { start_unconfirmed: true } });
      expect(r.structuredContent.error.message).not.toContain("Nothing was sent");
      expect(r.structuredContent.next).toBeUndefined();
      expect(r.structuredContent.human).toBeUndefined();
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
        const first = (await callTool(login, { device: true, wait: 0, workspace: "acme" }, { waitCapS: 8 })) as any;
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
  test("a model check requires permission to share but both in-flight checks still stop on disconnect", async () => {
    const log: string[] = [];
    const check = find(["check"])!.cmd;
    expect(check.readOnly).toBe(false);
    const s = localServer([waiter("check", check.readOnly, 3_000, log)]);
    s.send(call(1, "rightnow_check", {}));
    s.send(call(2, "rightnow_check", {}));
    await Bun.sleep(100);
    s.close();
    expect(await s.done).toBe(0);
    expect(log).toEqual(["check stopped", "check stopped"]);
  });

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
  test("a new code comes back at once, and its line for after the press waits for the owner", async () => {
    const login = find(["login"])!.cmd;
    const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: undefined, RIGHTNOW_CONFIG_DIR: join(dir, "config-login"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1", AI_AGENT: undefined, CLAUDECODE: undefined };
    await withEnv(env, async () => {
      // A host shows an answer when its call ends: the person has to have the code before anybody waits for them.
      let started = Date.now();
      const progress: unknown[] = [];
      const onEvent = (event: { event?: unknown }) => { if (event.event === "sign_in_waits") progress.push(event); };
      const first = await callTool(login, {}, { waitCapS: 15, onEvent }) as any;
      expect(first.structuredContent.data).toMatchObject({ state: "pending", method: "device", new_code: true, user_code: "BCDF-GHJK" });
      expect(first.structuredContent.data.next_step).toContain("Write this to your person now and end your turn");
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(first.structuredContent).not.toHaveProperty("next");
      expect(first.structuredContent.show_first).toEndWith("When they say that they pressed Authorize, call rightnow_login with human.after_they_pressed.arguments.");
      const step = first.structuredContent.data.resume;
      expect(step.tool).toBe("rightnow_login");
      started = Date.now();
      setTimeout(() => api.approve(), 1500);
      const second = await callTool(login, step.arguments, { waitCapS: 15, onEvent }) as any;
      expect(progress.at(-1)).toEqual({ event: "sign_in_waits", method: "device", link: api.url + "/device", code: "BCDF-GHJK" });
      expect(second.structuredContent.data.state).toBe("signed_in");
      expect(Date.now() - started).toBeGreaterThan(1000);
    });
    expect(INSTRUCTIONS).toContain("While pending, call next now. Without next, show the link or code and end your turn. Call data.resume only after they confirm pressing.");
    expect(INSTRUCTIONS).toContain("Each call waits up to 50 s.");
    expect(INSTRUCTIONS).not.toContain("rightnow_login again with the same arguments");
    expect(INSTRUCTIONS).not.toContain("waits for the person to press Authorize. Otherwise");
  }, 40_000);

  test("a call that asks for the code while a browser page waits here answers at once with that new code", async () => {
    // The page opened where the person cannot see it (a browser on an SSH box), so the agent asks for the code instead.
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
        const r = (await callTool(login, { device: true, wait: 0 }, { waitCapS: 15 })) as any;
        expect(r.structuredContent.data).toMatchObject({ state: "pending", method: "device", new_code: true });
        // Under the 15 s a call may wait.
        expect(Date.now() - started).toBeLessThan(10_000);
      });
    } finally {
      fresh.stop();
    }
  }, 30_000);
});

describe("arguments speak in the tool's own words (item 67)", () => {
  const tools = () => toolList() as { name: string; description: string; inputSchema: { properties: Record<string, { description: string }> } }[];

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

  test("tool summaries and arguments do not suggest shell flags, shell command lines or exit codes", () => {
    for (const t of tools()) {
      expect(t.description, t.name).not.toMatch(/--[a-z]|\brightnow [a-z]|\bexit [0-9]/);
      for (const [name, p] of Object.entries(t.inputSchema.properties)) {
        const at = `${t.name}.${name}`;
        if (p.description === undefined) continue; // Its name says it, or another tool does (rightnow_check, rightnow_whoami).
        expect(p.description, at).not.toMatch(/(^|[\s(`{])--[a-z]/);
        expect(p.description, at).not.toMatch(/\brightnow [a-z]/);
        expect(p.description, at).not.toMatch(/\bexit [0-9]/i);
        expect(p.description, at).not.toContain("--json");
      }
    }
    const by = Object.fromEntries(tools().map((t) => [t.name, t.inputSchema.properties]));
    const deploy = tools().find(t => t.name === "rightnow_deploy")!;
    expect(deploy.description).toContain("Sends no measurement and no error report unless post is true, which needs its own yes.");
    expect(by.rightnow_deploy!.post!.description).toStartWith("Only with a separate yes: send");
    expect(deploy.description).toContain("never starts or stops a service");
    for (const name of ["start", "stop", "yes", "port"]) expect(deploy.inputSchema.properties).not.toHaveProperty(name);
    expect(by.rightnow_run!["status-only"]!.description).toContain("data.review_required true. No outcome, wait, link, payment or kit action.");
    expect(by.rightnow_update!["no-verify"]!.description).toContain("Skip only the fresh check. An optimized kit must already have passed its own check on the same unchanged model folder.");
    for (const name of ["rightnow_update", "rightnow_deploy", "rightnow_kit_warm", "rightnow_kit_verify"]) {
      expect(by[name]!.allow_unread_gpus!.description, name).toMatch(/Only after gpu_unread, on a clear yes .* If unsure, stop\./);
    }
    expect(INSTRUCTIONS).toContain("A running verification keeps its reporting choice: no-send is the default and changes nothing.");
    expect(by.rightnow_kit_pull!.post!.description).toStartWith("Only with a separate yes: tell RightNow the error code");
    // Exercise conversion directly. An upload is never the advice for a local-only call.
    expect(toolWords("kit verify --last --post", find(["deploy"])!.cmd)).toBe("rightnow_kit_verify {last:true, post:true}");
    expect(by.rightnow_check!.workspace!.description).toContain("is refused (other_workspace) before model details are sent.");
    expect(by.rightnow_check!.gpu!.description).toContain("as rightnow_catalog names them");
    // An order points back to the check for a setting, so the check has to explain each one.
    const back = Object.entries(by.rightnow_optimize!).filter(([, p]) => p.description === undefined);
    expect(back.length).toBeGreaterThan(5);
    for (const [name] of back) {
      // The explicit hosted switch has no promotional copy on either tool.
      if (name === "ours") expect(by.rightnow_check![name]).toHaveProperty("type", "boolean");
      else if (name === "workspace-id") expect(tools().find(t => t.name === "rightnow_whoami")!.description).toContain(name);
      else expect(by.rightnow_check![name]?.description?.length, name).toBeGreaterThan(15);
    }
    for (const step of ["check", "manifest", "warm", "verify", "serve", "rollback"]) {
      const params = by[`rightnow_kit_${step}`]!;
      expect(params.dir!.description).toContain("data.kit_dir from rightnow_kit_pull");
      expect(params.dir!.description).toContain("current selection");
      if (step === "verify") expect(params.dir!.description).toContain("data.new_kit.dir");
      if (step === "manifest" || step === "check") continue;
      expect(params.model!.description).toContain("Never sent");
    }
    expect(INSTRUCTIONS).toContain("Without it they take RIGHTNOW_MODEL_DIR, then MODEL, and rightnow_kit_check looks in the Hugging Face cache too.");
    // The shell keeps its own words.
    const shell = find(["update"])!.cmd.params.find((p) => p.name === "no-verify")!.description;
    expect(shell).toMatch(/gpu_unread,? unless (?:you use )?--allow-unread-gpus\./);
    expect(shell).not.toContain("allow_unread_gpus");
  });
});

describe("a runs list stays small (item 70)", () => {
  async function runs(...args: string[]) {
    const p = Bun.spawn(["bun", MAIN, "runs", ...args, "--json"], { cwd: dir, env: { ...process.env, RIGHTNOW_API_URL: api.url, RIGHTNOW_TOKEN: TOKEN, RIGHTNOW_CONFIG_DIR: join(dir, "config-runs") }, stdout: "pipe", stderr: "pipe" });
    const out = await new Response(p.stdout).text();
    return { code: await p.exited, doc: JSON.parse(out.trim()) };
  }

  test("a page ends where its answer would be too long and its cursor meets every run once, --all --limit and --state choose, in the server's order", async () => {
    const more = Array.from({ length: 60 }, (_, i) => ({ id: `run_many${String(i).padStart(2, "0")}`, model: "org/m", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0", state: "measuring", kit_state: "locked", created_utc: `2026-12-${String(5 + Math.floor(i / 24)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00Z` }));
    api.runListMore.push(...more);
    try {
      const met: string[] = [];
      let after: string | undefined;
      do {
        const page = await runs(...(after ? ["--after", after] : []));
        expect(page.code).toBe(0);
        expect(Buffer.byteLength(JSON.stringify(page.doc))).toBeLessThanOrEqual(8_192);
        met.push(...page.doc.data.items.map((x: { id: string }) => x.id));
        after = page.doc.data.next_cursor;
        expect([page.doc.data.more, page.doc.data.unfinished_left_out > 0]).toEqual([!!after, !!after]);
      } while (after && met.length < 100);
      expect(met).toHaveLength(62);
      expect(new Set(met).size).toBe(62);
      const all = await runs("--all", "--limit", "50");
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
    expect(tool.inputSchema.properties.limit).toMatchObject({ type: "integer", minimum: 1, maximum: 100, default: 50 });
    expect(tool.inputSchema.properties.state!.enum).toContain("measuring");
  }, 60_000);
});
