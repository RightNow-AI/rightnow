import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/core/args.ts";
import { COMMANDS, find, type Command } from "../src/commands.ts";
import { GUIDE, guideStep } from "../src/agent/text.ts";
import { argvOf, callTool, handle, INSTRUCTIONS, serve, toolList } from "../src/mcp.ts";
import { stopBackground } from "../src/trace/background.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * What an agent that reads only MCP needs to finish the journey: instructions that name the order's tools and their
 * order (G04), arguments in the shapes a strict client checks against the tools' schemas (G14), trace calls that each
 * end within one call's wait and a dry run the instructions keep the agent from (G15), and a guide it can read one step
 * at a time (G16). Everything runs against tests/fake-api.ts and loopback stand-ins only.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "at_" + "m1c2p3j4".repeat(6);
let dir = "";
let api: Fake;
let env: Record<string, string>;

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  api.tokens.add(TOKEN);
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_NO_BROWSER: "1", RIGHTNOW_TOKEN: TOKEN };
});
afterEach(async () => {
  await stopBackground();
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

type Tool = { name: string; inputSchema: { type: string; additionalProperties: boolean; properties: Record<string, Record<string, unknown>>; required?: string[] } };
const tools = (): Record<string, Tool> => Object.fromEntries((toolList() as Tool[]).map((t) => [t.name, t]));

/** `rightnow mcp` as a host runs it, for one call: initialize, the call, then close. */
async function mcpCall(name: string, args: Record<string, unknown>): Promise<any> {
  const p = Bun.spawn(["bun", MAIN, "mcp"], { cwd: dir, env: { ...process.env, ...env }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) + "\n");
  p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } }) + "\n");
  p.stdin.flush();
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of p.stdout) {
    buf += dec.decode(chunk, { stream: true });
    const reply = buf.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 2);
    if (reply) {
      p.stdin.end();
      await p.exited;
      return reply.result;
    }
  }
  throw new Error("no reply");
}

/** A loopback engine that answers a chat completion with token counts, as an engine does. */
function engine() {
  return Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json({ id: "x", choices: [], usage: { prompt_tokens: 120, completion_tokens: 30 } }) });
}

async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const port = probe.port!;
  probe.stop(true);
  return port;
}

describe("an agent that reads only MCP is told how to order (G04)", () => {
  test("the instructions name the order's tools in their order, with one sign-in that may order", () => {
    // The order's own sentences, after the sign-in that comes first.
    const order = INSTRUCTIONS.slice(INSTRUCTIONS.indexOf("To order:"));
    const at = (s: string) => order.indexOf(s);
    for (const s of ["rightnow_login {request:true}", "data.can_request", "rightnow_catalog", "rightnow_check", "rightnow_optimize", "rightnow_withdraw", "rightnow_deploy", "rightnow_guide"]) expect(at(s), s).toBeGreaterThan(-1);
    expect(at("rightnow_catalog")).toBeLessThan(at("rightnow_check"));
    expect(at("rightnow_check")).toBeLessThan(at("rightnow_optimize"));
    expect(at("rightnow_optimize")).toBeLessThan(at("rightnow_deploy"));
    // The order is what the person said yes to: the check's own arguments, which check's next carries whole too.
    expect(INSTRUCTIONS).toContain("exactly the arguments the check had");
    // deploy is called again only while it verifies: every other state ends the loop.
    expect(INSTRUCTIONS).toContain("while data.state is verifying");
    expect(INSTRUCTIONS).not.toContain("until data.state reads ready");
    expect(INSTRUCTIONS).not.toContain("exit 8");
    // Asked of the person first: an order, a measure of their engine and a deploy on their GPUs. Ending a run is theirs
    // alone: the withdraw and stop tools hand them the run page.
    expect(INSTRUCTIONS).toContain("Only after their yes, call rightnow_optimize");
    expect(INSTRUCTIONS).toContain("Only the person ends a run: rightnow_withdraw and rightnow_stop send nothing from here");
    expect(INSTRUCTIONS).toContain("Never quote a price or promise a speed-up.");
    expect(INSTRUCTIONS).not.toMatch(/[;–—`]/);
  });

  test("the first sign-in is already one that may order when the person wants to order, so the owner approves once", () => {
    // The sign-in sentence comes before the order's: an agent that follows it alone must not make a plain sign-in first.
    const first = INSTRUCTIONS.slice(0, INSTRUCTIONS.indexOf("To order:"));
    // Its first call is the sign-in that may order, made before anything else: a read-only whoami that succeeds never
    // leaves a plain sign-in in place for a check that then needs a second approval.
    expect(first).toContain("When the person wants to order, the first call is rightnow_login {request:true}");
    expect(first.indexOf("rightnow_login {request:true}")).toBeLessThan(first.indexOf("rightnow_doctor"));
    expect(first).not.toContain("Only if it fails, call rightnow_login, with request:true");
    // After signed_out the calls that ask RightNow for something sign in again with request:true. A check, the runs and
    // the kit keep the plain sign-in: a sign-in asks only for what its call needs.
    expect(first).toContain("with request:true when that call was rightnow_catalog or rightnow_optimize.");
    // withdraw and stop over MCP answer end_needs_person before any sign-in is read, so they never ask for one.
    expect(first).not.toContain("rightnow_withdraw");
    expect(first).not.toContain("rightnow_stop");
    expect(first).not.toContain("rightnow_catalog, rightnow_check, rightnow_runs and the kit tools included");
    // Yours today goes with what it was measured on and with, as the guide sends it, in its own flags: never the kit's engine.
    expect(INSTRUCTIONS).toContain("yours-today with today-gpu (KIND:N, the GPUs it ran on), today-engine and today-engine-version");
    // A bench call answers only after every load ran: the instructions say it can outlast one call's wait, and what to do.
    expect(INSTRUCTIONS).toContain("One bench call runs every load before it answers (up to seconds each, 120 by default), which can take minutes");
    const bench = tools().rightnow_bench!.inputSchema.properties;
    expect(bench.seconds!.description).toContain("default 120");
    expect(bench.loads!.description).toContain("default 1,8,32");
  });

  test("initialize hands them to the host", async () => {
    const r = (await handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })) as any;
    expect(r.result.instructions).toBe(INSTRUCTIONS);
  });
});

describe("arguments in the shapes a strict client checks (G14)", () => {
  test("every tool's schema is plain JSON Schema: one type a property, string enums, required only when some are", () => {
    for (const t of Object.values(tools())) {
      expect(t.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(t.inputSchema.type).toBe("object");
      expect(t.inputSchema.additionalProperties).toBe(false);
      const props = t.inputSchema.properties;
      for (const [key, p] of Object.entries(props)) {
        expect(key, t.name).toMatch(/^[a-zA-Z0-9_.-]{1,64}$/);
        expect(["string", "number", "boolean"], `${t.name}.${key}`).toContain(p.type as string);
        for (const union of ["anyOf", "oneOf", "allOf", "not", "$ref"]) expect(p[union], `${t.name}.${key}.${union}`).toBeUndefined();
        if (p.enum !== undefined) for (const v of p.enum as unknown[]) expect(typeof v).toBe("string");
      }
      // An empty required list is refused by validators of the older drafts: a tool with none leaves the key out.
      if (t.inputSchema.required !== undefined) {
        expect(t.inputSchema.required.length, t.name).toBeGreaterThan(0);
        for (const r of t.inputSchema.required) expect(Object.keys(props), t.name).toContain(r);
      }
    }
    expect(tools().rightnow_version!.inputSchema.required).toBeUndefined();
    expect(tools().rightnow_trace_check!.inputSchema.required).toEqual(["file"]);
  });

  test("check's next carries every argument in the type its tool declares, and the server takes it as it is", async () => {
    const r = await mcpCall("rightnow_check", { model: "Qwen/Qwen3-8B", gpu: "b200", count: 1 });
    expect(r.isError).toBe(false);
    const next = r.structuredContent.next[0];
    expect(next.tool).toBe("rightnow_optimize");
    expect(next.arguments.count).toBe(1);
    const schema = tools()[next.tool]!.inputSchema.properties;
    for (const [k, v] of Object.entries(next.arguments)) {
      expect(schema[k], k).toBeDefined();
      expect(typeof v, k).toBe(schema[k]!.type === "number" ? "number" : schema[k]!.type === "boolean" ? "boolean" : "string");
    }
    expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent);
    const optimize = COMMANDS.find((c) => c.words.join(" ") === "optimize")!;
    expect(argvOf(optimize, next.arguments)).toEqual(["optimize", "Qwen/Qwen3-8B", "--gpu=b200", "--count=1"]);
    // The command line beside it stays text, as a shell takes it.
    expect(next.argv.slice(-4)).toEqual(["b200", "--count", "1", "--json"]);
  }, 30_000);

  test("a next number with more decimals than a host's number text still reaches the client as a number", async () => {
    // A command whose next names rightnow_optimize with a target of four decimals, as a check may write it.
    const stub: Command = {
      words: ["check"],
      summary: "stub",
      params: [],
      readOnly: true,
      async run() {
        return { command: "check", data: {}, next: [{ argv: ["rightnow", "optimize", "Qwen/Qwen3-8B", "--target-ms", "12.3456", "--json"], tool: "rightnow_optimize", arguments: { model: "Qwen/Qwen3-8B", gpu: "b200", "target-ms": "12.3456", "at-load": "8" } }] };
      },
    };
    const r = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "rightnow_check", arguments: {} } }, {}, [stub])) as any;
    const next = r.result.structuredContent.next[0];
    expect(next.arguments["target-ms"]).toBe(12.3456);
    expect(next.arguments["at-load"]).toBe(8);
    expect(next.argv).toContain("12.3456");
    const optimize = COMMANDS.find((c) => c.words.join(" ") === "optimize")!;
    expect(argvOf(optimize, next.arguments)).toContain("--target-ms=12.3456");
  });
});

describe("trace calls an agent can finish over MCP (G15)", () => {
  test("the instructions make a trace only with the person's yes, send it before the run starts, and keep the agent off the dry run", () => {
    expect(INSTRUCTIONS).toContain("A trace is optional: it sets the prompt and answer lengths the run measures (its medians), and its arrival times are not used.");
    expect(INSTRUCTIONS).toContain("Make one only with the person's yes");
    expect(INSTRUCTIONS).toContain("Send it with rightnow_trace_upload before the run starts.");
    expect(INSTRUCTIONS).toContain("never the dry run of rightnow_trace_upload");
    const upload = tools().rightnow_trace_upload!;
    expect(upload.inputSchema.properties["dry-run"]!.description).toContain("data.body");
    expect(upload.inputSchema.properties["dry-run"]!.description).toContain("rightnow_trace_check");
    expect(upload.inputSchema.properties["dry-run"]!.description).toContain("rightnow_trace_show");
    expect(JSON.stringify(upload)).not.toContain("`");
  });

  test("a record window longer than one call runs on in this server: the call returns at once, the same call reads it", async () => {
    const up = engine();
    try {
      const port = await freePort();
      const out = join(dir, "bg-record.json");
      const args = { upstream: `http://127.0.0.1:${up.port}`, listen: `127.0.0.1:${port}`, seconds: 10, out };
      const cmd = find(["trace", "record"])!.cmd;
      const t0 = Date.now();
      const first = (await callTool(cmd, args, { waitCapS: 1 })) as any;
      expect(Date.now() - t0).toBeLessThan(3000);
      expect(first.isError).toBe(false);
      const d = first.structuredContent.data;
      expect(d.state).toBe("recording");
      expect(d.seconds).toBe(10);
      expect(d.listen).toBe(`http://127.0.0.1:${port}`);
      expect(d.out).toBe(out);
      expect(Date.parse(d.ends_utc) - Date.parse(d.started_utc)).toBe(10_000);
      expect(first.structuredContent.next[0].tool).toBe("rightnow_trace_record");
      expect(first.structuredContent.next[0].arguments).toEqual(args);

      // The recorder passes a request through while the call is long over.
      const through = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: JSON.stringify({ model: "m", stream: false, messages: [] }) });
      expect(through.status).toBe(200);
      // The same call again waits at most one call's wait, then says where it stands.
      const t1 = Date.now();
      const again = (await callTool(cmd, args, { waitCapS: 1 })) as any;
      expect(Date.now() - t1).toBeLessThan(2500);
      expect(again.structuredContent.data.state).toBe("recording");
      // Other arguments for the same file while it runs: refused, nothing second starts.
      const other = (await callTool(cmd, { ...args, seconds: 20 }, { waitCapS: 1 })) as any;
      expect(other.isError).toBe(true);
      expect(other.structuredContent.error.code).toBe("call_running");

      let last: any = again;
      for (let i = 0; i < 30 && last.structuredContent.data?.state === "recording"; i++) last = await callTool(cmd, args, { waitCapS: 1 });
      expect(last.isError).toBe(false);
      expect(last.structuredContent.data.state).toBeUndefined();
      expect(last.structuredContent.data.file).toBe(out);
      expect(last.structuredContent.data.recorded).toBe(1);
      expect(JSON.parse(readFileSync(out, "utf8")).rows.length).toBe(1);
      // Read once: the same call again is a new recording, which the written file refuses.
      const after = (await callTool(cmd, args, { waitCapS: 1 })) as any;
      expect(after.structuredContent.error.code).toBe("exists");
    } finally {
      up.stop(true);
    }
  }, 40_000);

  test("a metrics window longer than one call returns at once, and a stop of the server writes nothing", async () => {
    const page = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("vllm:num_requests_running 0\n") });
    try {
      const out = join(dir, "bg-metrics.json");
      const args = { url: `http://127.0.0.1:${page.port}/metrics`, seconds: 30, out };
      const cmd = find(["trace", "metrics"])!.cmd;
      const t0 = Date.now();
      const first = (await callTool(cmd, args, { waitCapS: 1 })) as any;
      expect(Date.now() - t0).toBeLessThan(3000);
      expect(first.structuredContent.data.state).toBe("watching");
      expect(first.structuredContent.data.seconds).toBe(30);
      expect(first.structuredContent.next[0].arguments.seconds).toBe(30);
      await stopBackground();
      expect(existsSync(out)).toBe(false);
      // Stopped and forgotten: the same call starts a new watch.
      const anew = (await callTool(cmd, args, { waitCapS: 1 })) as any;
      expect(anew.structuredContent.data.state).toBe("watching");
    } finally {
      page.stop(true);
    }
  }, 20_000);

  test("a window that fits one call runs in that call, as before", async () => {
    const page = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("vllm:num_requests_running 0\n") });
    try {
      const cmd = find(["trace", "metrics"])!.cmd;
      // A stop of the call that runs it stops the watch, and nothing is written.
      const stop = new AbortController();
      setTimeout(() => stop.abort(), 500);
      const out = join(dir, "fits.json");
      const r = (await callTool(cmd, { url: `http://127.0.0.1:${page.port}/metrics`, seconds: 30, out }, { signal: stop.signal })) as any;
      expect(r.structuredContent.error.code).toBe("trace_stopped");
      expect(existsSync(out)).toBe(false);
    } finally {
      page.stop(true);
    }
  }, 20_000);

  test("a window's next, followed as it is, reads that window, even when the first call gave its numbers as text", async () => {
    const page = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("vllm:num_requests_running 0\n") });
    try {
      const cmd = find(["trace", "metrics"])!.cmd;
      // Some hosts send a number as text: the next comes back typed by the schema (seconds: 60), and is the same call.
      const first = (await callTool(cmd, { url: `http://127.0.0.1:${page.port}/metrics`, seconds: "60", out: join(dir, "as-text.json"), force: false }, { waitCapS: 1 })) as any;
      expect(first.structuredContent.data.state).toBe("watching");
      const next = first.structuredContent.next[0];
      expect(next.arguments.seconds).toBe(60);
      const again = (await callTool(cmd, next.arguments, { waitCapS: 1 })) as any;
      expect(again.isError).toBe(false);
      expect(again.structuredContent.data.state).toBe("watching");
      // The same arguments in another order, with the false switch left out, are the same call too.
      const reordered = (await callTool(cmd, { out: join(dir, "as-text.json"), seconds: 60, url: `http://127.0.0.1:${page.port}/metrics` }, { waitCapS: 1 })) as any;
      expect(reordered.structuredContent.data.state).toBe("watching");
    } finally {
      page.stop(true);
    }
  }, 20_000);

  test("a slow first read of the engine leaves less of the call: a window that would end past it runs on in this server", async () => {
    let reads = 0;
    const page = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: async () => {
        if (reads++ === 0) await Bun.sleep(2_000);
        return new Response("vllm:num_requests_running 0\n");
      },
    });
    try {
      const cmd = find(["trace", "metrics"])!.cmd;
      // 30 s fits a 31 s wait alone, but not after a first read of 2 s: the call returns at once instead of past its wait.
      const t0 = Date.now();
      const r = (await callTool(cmd, { url: `http://127.0.0.1:${page.port}/metrics`, seconds: 30, out: join(dir, "slow-first.json") }, { waitCapS: 31 })) as any;
      expect(Date.now() - t0).toBeLessThan(6_000);
      expect(r.structuredContent.data.state).toBe("watching");
    } finally {
      page.stop(true);
    }
  }, 20_000);

  test("a recording the closing server stops writes what passed through, as Ctrl-C does, and its tool says so", async () => {
    expect(tools().rightnow_trace_record!.inputSchema.properties.seconds!.description).toContain("writes what passed through by then");
    expect(tools().rightnow_trace_metrics!.inputSchema.properties.seconds!.description).toContain("It stops, writing nothing, if this server stops first.");
    const up = engine();
    const enc = new TextEncoder();
    const port = await freePort();
    const out = join(dir, "closed-with-one.json");
    const seen: any[] = [];
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    async function* input(): AsyncIterable<Uint8Array> {
      yield enc.encode(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "rightnow_trace_record", arguments: { upstream: `http://127.0.0.1:${up.port}`, listen: `127.0.0.1:${port}`, seconds: 600, out } } }) + "\n");
      await hold;
    }
    try {
      const done = serve(input(), (line) => void seen.push(JSON.parse(line)));
      for (let i = 0; i < 50 && seen.length === 0; i++) await Bun.sleep(100);
      expect(seen[0]?.result?.structuredContent?.data?.state).toBe("recording");
      const through = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: "POST", body: JSON.stringify({ model: "m", stream: false, messages: [] }) });
      expect(through.status).toBe(200);
      release();
      expect(await Promise.race([done, Bun.sleep(10_000).then(() => "late")])).toBe(0);
      expect(JSON.parse(readFileSync(out, "utf8")).rows.length).toBe(1);
    } finally {
      up.stop(true);
    }
  }, 20_000);

  test("the server stops its trace windows when the client closes it, and writes nothing", async () => {
    const up = engine();
    const enc = new TextEncoder();
    const port = await freePort();
    const out = join(dir, "closed.json");
    const lines = [
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "rightnow_trace_record", arguments: { upstream: `http://127.0.0.1:${up.port}`, listen: `127.0.0.1:${port}`, seconds: 600, out } } },
    ];
    const seen: any[] = [];
    let release!: () => void;
    const hold = new Promise<void>((r) => (release = r));
    async function* input(): AsyncIterable<Uint8Array> {
      for (const l of lines) yield enc.encode(JSON.stringify(l) + "\n");
      await hold;
    }
    try {
      const done = serve(input(), (line) => void seen.push(JSON.parse(line)));
      for (let i = 0; i < 50 && seen.length === 0; i++) await Bun.sleep(100);
      expect(seen[0]?.result?.structuredContent?.data?.state).toBe("recording");
      release();
      const ended = await Promise.race([done, Bun.sleep(10_000).then(() => "late")]);
      expect(ended).toBe(0);
      expect(existsSync(out)).toBe(false);
      // Its port is free again: the recorder stopped.
      const probe = Bun.serve({ port, hostname: "127.0.0.1", fetch: () => new Response("") });
      probe.stop(true);
    } finally {
      up.stop(true);
    }
  }, 20_000);
});

describe("the guide one step at a time (G16)", () => {
  test("--step gives the rules and that step only, the report after the last, and the whole guide stays the default", async () => {
    const cmd = find(["guide"])!.cmd;
    const io = { out: () => {}, err: () => {}, json: true };
    const r = (await cmd.run(parse(["guide", "--step", "8"]), io)) as any;
    expect(r.data.step).toBe(8);
    expect(r.data.prompt).toBeNull();
    expect(r.data.guide).toContain("## Rules");
    expect(r.data.guide).toContain("## 8. Pull and check the kit");
    expect(r.data.guide).not.toContain("## 7.");
    expect(r.data.guide).not.toContain("## 9.");
    expect(r.data.guide).not.toContain("## The report");
    expect(r.data.guide.length).toBeLessThan(GUIDE.length / 2);
    expect(guideStep(11)).toContain("## The report");
    // Every step reads whole, in the guide's own words, with the rules before it.
    for (let n = 1; n <= 11; n++) {
      const part = guideStep(n)!;
      expect(part.indexOf("## Rules")).toBe(0);
      expect(part).toContain(`## ${n}. `);
      for (const line of part.split("\n")) expect(GUIDE).toContain(line);
    }
    const whole = (await cmd.run(parse(["guide"]), io)) as any;
    expect(Object.keys(whole.data)).toEqual(["guide", "prompt", "guide_url", "guide_sha256"]);
    for (const bad of [["--step", "0"], ["--step", "12"], ["--step", "2.5"], ["--step", "3", "--check"]]) {
      let code = "";
      try {
        await cmd.run(parse(["guide", ...bad], new Set(["check"])), io);
      } catch (e) {
        code = (e as { code: string }).code;
      }
      expect(code, bad.join(" ")).toBe("usage");
    }
  });

  test("over MCP one step is a small call, and the instructions say how to ask for it", async () => {
    const step = (await callTool(find(["guide"])!.cmd, { step: 10 })) as any;
    expect(step.isError).toBe(false);
    expect(step.structuredContent.data.guide).toContain("## 10. Warm and verify");
    expect(JSON.stringify(step).length).toBeLessThan(12_000);
    expect(INSTRUCTIONS).toContain("rightnow_guide {step:N}");
  });
});
