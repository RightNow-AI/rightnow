import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../src/core/version.ts";
import { handle, toolList } from "../src/mcp.ts";

const MAIN = join(import.meta.dir, "../src/main.ts");
let dir = "";

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  writeFileSync(
    join(dir, "log.jsonl"),
    [
      JSON.stringify({ time: "2026-12-03T10:00:00Z", prompt_tokens: 100, completion_tokens: 10, messages: "hidden words" }),
      JSON.stringify({ time: "2026-12-03T10:00:01Z", prompt_tokens: 200, completion_tokens: 20 }),
    ].join("\n"),
  );
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(...args: string[]) {
  const p = Bun.spawnSync(["bun", MAIN, ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("the command line", () => {
  test("--json prints exactly one document", () => {
    const r = run("version", "--json");
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toEqual({ ok: true, command: "version", data: { version: VERSION } });
  });

  test("help leads with the first steps, then the kit in its order, then the rest", () => {
    const r = run("--help");
    expect(r.code).toBe(0);
    const lines = r.out.split("\n");
    const group = (title: string) => {
      const at = lines.indexOf(title);
      expect(at, title).toBeGreaterThan(-1);
      const end = lines.indexOf("", at);
      return lines.slice(at + 1, end).map((l) => l.trim().split(/\s{2,}/)[0]);
    };
    expect(group("Start here:")).toEqual(["doctor", "login", "whoami"]);
    expect(group("Your kit, in order:")).toEqual(["runs", "run", "kit pull", "kit check", "kit warm", "kit verify", "kit serve", "kit rollback"]);
    const rest = group("Optional:");
    expect(rest.at(-1)).toBe("mcp");
    for (const word of ["doctor", "login", "runs", "kit verify"]) expect(rest).not.toContain(word);
    expect(rest).toContain("trace import");
    // --json keeps its shape: every command in the catalog's order.
    const doc = JSON.parse(run("--json").out);
    expect(doc.data.commands[0].words).not.toEqual(["doctor"]);
  });

  test("mcp --config prints the MCP entry for an agent's host and starts no server", () => {
    const r = run("mcp", "--config");
    expect(r.code).toBe(0);
    // Run from source, the entry names the rightnow command. The installed binary names its own full path.
    expect(JSON.parse(r.out)).toEqual({ mcpServers: { rightnow: { command: "rightnow", args: ["mcp"] } } });
    expect(r.out.trim().split("\n").length).toBe(1);
    const j = run("mcp", "--config", "--json");
    expect(JSON.parse(j.out)).toEqual({ ok: true, command: "mcp", data: { mcpServers: { rightnow: { command: "rightnow", args: ["mcp"] } } } });
    const h = run("mcp", "--help");
    expect(h.code).toBe(0);
    expect(h.out).toContain("rightnow mcp [--config]");
    expect(h.out).toContain("--config");
  });

  test("an unknown command exits 2 with a JSON error", () => {
    const r = run("deploy", "--json");
    expect(r.code).toBe(2);
    expect(JSON.parse(r.out).error.code).toBe("usage");
  });

  test("a flag given twice and an unknown flag are refused", () => {
    expect(run("trace", "check", "x.json", "--rows", "1", "--rows", "2").code).toBe(2);
    expect(run("trace", "check", "x.json", "--nope").code).toBe(2);
  });

  test("import, then check and show, end to end; nothing of the log's text is written", () => {
    const imp = run("trace", "import", "log.jsonl", "--out", "t.json", "--json");
    expect(imp.code).toBe(0);
    const body = readFileSync(join(dir, "t.json"), "utf8");
    expect(body).not.toContain("hidden");
    expect(JSON.parse(body).rows).toEqual([
      [0, 100, 0, 10, 1, 0, 0, 0],
      [1000, 200, 0, 20, 1, 0, 0, 0],
    ]);
    expect(run("trace", "import", "log.jsonl", "--out", "t.json").code).toBe(3);
    expect(run("trace", "check", "t.json", "--json").code).toBe(0);
    const show = run("trace", "show", "t.json");
    expect(show.out).toContain("No text.");
  });
});

describe("MCP", () => {
  test("initialize answers the client's protocol version and names the server", async () => {
    const r = (await handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })) as any;
    expect(r.result.protocolVersion).toBe("2025-06-18");
    expect(r.result.serverInfo.name).toBe("rightnow");
  });

  test("tools carry their schemas and read-only marks", () => {
    const tools = toolList() as any[];
    const check = tools.find((t) => t.name === "rightnow_trace_check");
    expect(check.annotations.readOnlyHint).toBe(true);
    expect(check.inputSchema.required).toEqual(["file"]);
    expect(tools.find((t) => t.name === "rightnow_doctor")).toBeTruthy();
  });

  test("a tool call runs the command and returns its JSON; a bad call is an error, not a crash", async () => {
    const ok = (await handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "rightnow_version", arguments: {} } })) as any;
    expect(ok.result.isError).toBe(false);
    expect(ok.result.structuredContent.data.version).toBe(VERSION);
    const missing = (await handle({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "rightnow_trace_check", arguments: { file: join(dir, "nope.json") } } })) as any;
    expect(missing.result.isError).toBe(true);
    expect(missing.result.structuredContent.error.code).toBe("not_found");
    const unknown = (await handle({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "rightnow_rm", arguments: {} } })) as any;
    expect(unknown.error.code).toBe(-32602);
    // An argument the tool does not take is a tool error the model reads, not a protocol error a host may hide.
    const extra = (await handle({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "rightnow_version", arguments: { x: 1 } } })) as any;
    expect(extra.result.isError).toBe(true);
    expect(extra.result.structuredContent.error.code).toBe("usage");
    expect(extra.result.structuredContent.error.hint).toBe("This tool takes no arguments.");
  });

  test("notifications get no answer", async () => {
    expect(await handle({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeUndefined();
  });
});
