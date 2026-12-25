import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { MONEY_RULE } from "../src/core/money.ts";
import { COMMANDS, find } from "../src/commands.ts";
import { REQUEST_COMMANDS } from "../src/core/human.ts";
import { callTool } from "../src/mcp.ts";
import { FAKE_CATALOG, fakeApi, type Fake } from "./fake-api.ts";
import { callLine } from "./over-mcp.ts";

/**
 * A direct order or a terminal withdrawal needs a sign-in made with `rightnow login --request`. Signed
 * out, it names that sign-in in its hint, its human block and its next, with the call's --workspace, so the owner
 * approves once. Catalog reads keep the plain sign-in. Stop opens no sign-in and withdrawal from an agent or pipe
 * needs the person. Commands run as the binary runs them (src/main.ts) and as the MCP server runs them (callTool), against the
 * local stand-in of the API, with no sign-in saved.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const ID = "0f6c1d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f";
const ORDER = ["optimize", "Qwen/Qwen3-8B", "--gpu", "b200", "--count", "1"];
let dir = "";
let api: Fake;
let env: Record<string, string>;

interface Doc {
  ok: boolean;
  data?: unknown;
  error?: { code: string; hint: string | null; exit: number };
  human?: { action: string; wait_command: string; link?: string };
  next?: { argv: string[]; tool: string; arguments: Record<string, unknown> }[];
}

async function cli(args: string[], extra: Record<string, string> = {}) {
  const p = Bun.spawn(["bun", "--no-env-file", MAIN, ...args], { cwd: dir, env: { ...process.env, ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, doc: (args.includes("--json") ? JSON.parse(out.trim()) : null) as Doc };
}

/** The result a --json command printed on a terminal's screen: the last line that reads as one JSON result. */
function docOf(screen: string): Doc {
  const docs = screen.split("\n").flatMap((l) => {
    try {
      const d = JSON.parse(l.trim()) as unknown;
      return d !== null && typeof d === "object" && "ok" in d ? [d as Doc] : [];
    } catch {
      return [];
    }
  });
  if (docs.length === 0) throw new Error(`No JSON result on the screen:\n${screen}`);
  return docs[docs.length - 1]!;
}

/**
 * The command in a real terminal (stdin, stdout and stderr one pseudo-terminal), as a person runs it, with nothing
 * typed: signed out, it ends before any question. The screen without its escapes, and under --json the one JSON result.
 */
async function inTerminal(args: string[]): Promise<{ code: number; screen: string; doc: Doc }> {
  let screen = "";
  const p = Bun.spawn(["bun", "--no-env-file", MAIN, ...args], {
    cwd: dir,
    env: { ...process.env, ...env, AI_AGENT: "", CLAUDECODE: "", NO_COLOR: "1" },
    terminal: { cols: 200, rows: 40, data: (_t, d) => void (screen += new TextDecoder().decode(d)) },
  });
  const code = await p.exited;
  p.terminal?.close();
  const clean = screen.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\u001b\][^\u0007]*\u0007/g, "").replace(/\r/g, "");
  return { code, screen: clean, doc: (args.includes("--json") ? docOf(clean) : null) as Doc };
}

/** A tool call with this test's environment, the way the MCP server runs one. */
async function tool(words: string[], args: Record<string, unknown>): Promise<Doc & { isError: boolean }> {
  const was: Record<string, string | undefined> = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    const r = (await callTool(find(words)!.cmd, args)) as unknown as { structuredContent: Doc; isError: boolean };
    return { ...r.structuredContent, isError: r.isError };
  } finally {
    for (const [k, v] of Object.entries(was)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/** The answer of a call that orders, signed out: every place names the sign-in that may order, as a line or as a tool call. */
function namesRequest(doc: Doc, workspace?: string, mcp = false): void {
  // The hint's start and wait, the human block and next all name the same sign-in, in the same workspace.
  const args = { request: true, ...(workspace ? { workspace } : {}) };
  const login = mcp ? callLine({ tool: "rightnow_login", arguments: args }) : `rightnow login --request${workspace ? ` --workspace ${workspace}` : ""} --json`;
  expect(doc.error?.code).toBe("signed_out");
  expect(doc.error?.hint).toContain(mcp ? "Run " + login + "." : "Run `" + login + "`.");
  expect(doc.error?.hint).toContain("the latest human.after_they_pressed unchanged");
  expect(doc.error?.hint).toContain("its arguments for rightnow_login over MCP");
  expect(doc.error?.hint).not.toContain("--wait");
  expect(doc.error?.hint).not.toContain("rightnow login --json");
  expect(doc.human).toMatchObject({ action: "sign_in", wait_command: login });
  expect(doc.next).toHaveLength(1);
  expect(doc.next![0]!.tool).toBe("rightnow_login");
  if (mcp) expect(doc.next![0]).not.toHaveProperty("argv");
  else expect(doc.next![0]!.argv).toEqual(["rightnow", "login", "--request", ...(workspace ? ["--workspace", workspace] : []), "--json"]);
  expect(doc.next![0]!.arguments).toEqual(args);
}

beforeAll(() => {
  const tmp = join(import.meta.dir, "../tmp");
  mkdirSync(tmp, { recursive: true });
  dir = mkdtempSync(join(tmp, "sign-in-scope-"));
  api = fakeApi();
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" };
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("a command that orders, signed out", () => {
  test("a direct order names login --request in the hint, the human block and next", async () => {
    const order = await cli([...ORDER, "--json"]);
    expect(order.code).toBe(4);
    namesRequest(order.doc);
    // Nothing was asked of RightNow: a call with no sign-in sends nothing.
    expect(api.orders).toHaveLength(0);
  });

  test("next carries the call's --workspace", async () => {
    namesRequest((await cli([...ORDER, "--workspace", "acme", "--json"])).doc, "acme");
  });

  test("withdraw and stop from a pipe or an agent get end_needs_person without a sign-in, and ask for none", async () => {
    api.seen.length = 0;
    for (const args of [["withdraw", ID, "--json"], ["withdraw", ID, "--workspace", "acme", "--json"], ["stop", ID, "--workspace", "acme", "--json"]]) {
      for (const extra of [{}, { CLAUDECODE: "1" }] as Record<string, string>[]) {
        const r = await cli(args, extra);
        const label = `${args.join(" ")} ${JSON.stringify(extra)}`;
        expect(r.code, label).toBe(3);
        expect(r.doc.error?.code, label).toBe("end_needs_person");
        expect(r.doc.human?.action, label).toBe("end_run");
        // No sign-in step: the page is the answer without one.
        expect(r.doc.next, label).toBeUndefined();
      }
    }
    expect(api.seen).toEqual([]);
  });

  test("in a person's terminal withdraw names login --request, with the call's --workspace, and stop names no sign-in", async () => {
    // The person's own withdraw (no --json: under --json it never asks, and hands over the run page without a sign-in).
    const w = await inTerminal(["withdraw", ID, "--human"]);
    expect(w.code).toBe(4);
    expect(w.screen.replace(/\s+/g, " ")).toContain(" Run rightnow login --request, then have the workspace owner authorize it. ");
    const pinned = await inTerminal(["withdraw", ID, "--workspace", "acme", "--human"]);
    expect(pinned.screen.replace(/\s+/g, " ")).toContain(" Run rightnow login --request --workspace acme, then have the workspace owner authorize it. ");
    // Signed out, nothing is asked: the sign-in comes first.
    expect(w.screen).not.toContain("[y/N]");
    const json = await inTerminal(["withdraw", ID, "--json"]);
    expect(json.doc.error?.code).toBe("end_needs_person");
    expect(JSON.stringify(json.doc)).not.toContain("login");
    // A stop needs no sign-in: a run is stopped on its run page, which it hands over, signed in or not.
    const s = await inTerminal(["stop", ID, "--workspace", "acme", "--json"]);
    expect(s.code).toBe(3);
    expect(s.doc.error?.code).toBe("end_needs_person");
    expect(s.doc.next).toBeUndefined();
    expect(JSON.stringify(s.doc)).not.toContain("login");
  }, 60_000);

  test("a malformed workspace stops withdraw and stop before sign-in or a run handoff", async () => {
    api.seen.length = 0;
    const workspace = "Bad Slug;x";
    for (const command of ["withdraw", "stop"]) {
      const args = [command, ID, "--workspace", workspace];
      const person = await inTerminal([...args, "--human"]);
      expect(person.code).toBe(2);
      expect(person.screen.replace(/\s+/g, " ")).toContain("--workspace takes the workspace's slug");
      expect(person.screen).not.toMatch(/Bad Slug|login|\[y\/N\]/);
      const shell = await cli([...args, "--json"]);
      const agent = await tool([command], { id: ID, workspace });
      expect(shell.code).toBe(2);
      expect(agent.isError).toBe(true);
      for (const doc of [shell.doc, agent]) {
        expect(doc.error).toMatchObject({ code: "usage", exit: 2 });
        expect(doc.human).toBeUndefined();
        expect(doc.next).toBeUndefined();
        expect(JSON.stringify(doc)).not.toMatch(/Bad Slug|login/);
      }
    }
    expect(api.seen).toEqual([]);
  }, 30_000);

  test("a person sees ordinary login for the catalog and ordering access for withdrawal", async () => {
    const r = await cli(["catalog", "--human"]);
    expect(r.code).toBe(4);
    expect(r.err).toContain("What can start today is public: https://www.rightnowai.co/pricing.md\n  Read that page. It needs no sign-in. This command got no list from RightNow.\n  Only for the list of a workspace, run rightnow login.\n");
    expect(r.err).not.toContain("--request");
    expect(r.out).toBe("");
    // withdraw, in the person's own terminal.
    const pinned = await inTerminal(["withdraw", ID, "--workspace", "acme", "--human"]);
    expect(pinned.code).toBe(4);
    // A longer line wraps in the terminal: its words are read as one line.
    expect(pinned.screen.replace(/\s+/g, " ")).toContain(" Run rightnow login --request --workspace acme, then have the workspace owner authorize it. ");
  }, 30_000);

  test("catalog and runs keep the plain sign-in for CLI and MCP, with no next", async () => {
    const before = api.seen.length;
    for (const command of ["catalog", "runs"]) {
      const r = await cli([command, "--json"]);
      const mcp = await tool([command], {});
      expect(r.code).toBe(4);
      expect(mcp.isError).toBe(true);
      for (const doc of [r.doc, mcp]) {
        expect(doc.error?.code).toBe("signed_out");
        const login = doc === mcp ? "un rightnow_login." : "un `rightnow login --json`.";
        expect(doc.error?.hint).toContain(command === "catalog" ? `Only for the list of a workspace, ask the person, then r${login}` : `R${login}`);
        expect(JSON.stringify(doc)).not.toContain("--request");
        // The catalog names the public page first, so it begins no sign-in by itself.
        if (command === "catalog") {
          expect(doc.error?.hint).toStartWith("Read https://www.rightnowai.co/pricing.md first.");
          expect(doc.human).toBeUndefined();
          expect(doc.next).toBeUndefined();
        } else {
          expect(doc.human?.wait_command).toBe(doc === mcp ? "rightnow_login" : "rightnow login --json");
          // What to do is a step of its own too, never only a sentence.
          expect(doc.next).toMatchObject([{ tool: "rightnow_login", arguments: {} }]);
        }
      }
    }
    // The catalog alone asks for the public list, by the CLI and by MCP, with no sign-in and nothing of theirs in it.
    const asked = api.seen.slice(before);
    expect(asked.map(r => `${r.method} ${r.path}`)).toEqual(["GET /look", "GET /look"]);
    for (const r of asked) expect(r).toMatchObject({ auth: false, key: null, body: null, query: "" });
  });

  test("a refused RIGHTNOW_TOKEN keeps its own hint: a sign-in here would not replace it", async () => {
    const r = await cli(["catalog", "--json"], { RIGHTNOW_TOKEN: "at_" + "r1e2f3u4".repeat(6) });
    expect(r.code).toBe(4);
    expect(r.doc.error?.hint).toBe("Unset RIGHTNOW_TOKEN (or set a current one). `rightnow login` does not replace it.");
    expect(r.doc.human).toBeUndefined();
    expect(r.doc.next).toBeUndefined();
  });
});

describe("over MCP", () => {
  test("rightnow_optimize signed out names login with request:true, in the call's workspace", async () => {
    const r = await tool(["optimize"], { model: "Qwen/Qwen3-8B", gpu: "b200", count: 1, workspace: "acme" });
    expect(r.isError).toBe(true);
    namesRequest(r, "acme", true);
  });

  test("rightnow_withdraw and rightnow_stop answer end_needs_person, never a sign-in step", async () => {
    for (const words of [["withdraw"], ["stop"]]) {
      const r = await tool(words, { id: ID, workspace: "acme" });
      expect(r.isError).toBe(true);
      expect(r.error?.code).toBe("end_needs_person");
      expect(r.human?.action).toBe("end_run");
      expect(r.next).toBeUndefined();
    }
  });
});

test("a read-only session gets the same catalog through CLI and MCP and a refusal leaves it unchanged", async () => {
  const token = "at_" + "read1234".repeat(6);
  api.tokens.add(token);
  env.RIGHTNOW_TOKEN = token;
  const before = api.seen.length;
  try {
    const read = await cli(["catalog", "--json"]);
    const toolRead = await tool(["catalog"], {});
    expect(read.code).toBe(0);
    expect(toolRead.isError).toBe(false);
    expect(read.doc.data).toEqual({ today: "This list does not say what starts today. The check of the model says it.", money_rule: MONEY_RULE, gpus: FAKE_CATALOG.gpus, preferences: FAKE_CATALOG.preferences });
    expect(toolRead.data).toEqual(read.doc.data);
    // A script reads the list, as in every release, and its short form beside it. An agent's host cuts a long answer off, so a tool says it in short alone.
    const row = Array.from({ length: 64 }, (_, i) => i + 1);
    api.catalogAnswer = { status: 200, body: { ...FAKE_CATALOG, gpus: [{ kind: "sample", vendor: null, counts: row, open_counts: [1, 2, 4] }] } };
    const gpu = { kind: "sample", name: "SAMPLE", vendor: null, open_counts: [1, 2, 4] }, gpusOf = (data: unknown) => (data as { gpus: object[] }).gpus;
    expect(gpusOf((await cli(["catalog", "--json"])).doc.data)).toEqual([{ ...gpu, counts: row, counts_text: "1 to 64" }]);
    expect(gpusOf((await tool(["catalog"], {})).data)).toEqual([{ ...gpu, counts_text: "1 to 64" }]);
    api.catalogAnswer = { status: 200, body: { ...FAKE_CATALOG, gpus: [{ kind: "sample", vendor: null, counts: row, open_counts: row.slice(0, 8) }] } };
    expect(gpusOf((await tool(["catalog"], {})).data)).toEqual([{ kind: "sample", name: "SAMPLE", vendor: null, counts_text: "1 to 64", open_counts_text: "1 to 8" }]);
    expect(gpusOf((await cli(["catalog", "--json"])).doc.data)).toEqual([{ kind: "sample", name: "SAMPLE", vendor: null, counts: row, counts_text: "1 to 64", open_counts: row.slice(0, 8), open_counts_text: "1 to 8" }]);
    for (const code of ["insufficient_scope", "forbidden"]) {
      api.catalogAnswer = { status: 403, body: { error: { code, data: { order_id: ID } } } };
      const human = await cli(["catalog", "--human"]);
      const denied = await cli(["catalog", "--json"]);
      const mcp = await tool(["catalog"], {});
      expect(human.code).toBe(4);
      expect(denied.code).toBe(4);
      expect(mcp.isError).toBe(true);
      expect(human.err).toContain("read access");
      expect(human.err).not.toMatch(/login|--request/);
      for (const doc of [denied.doc, mcp]) {
        expect(doc.error?.code).toBe(code);
        expect(doc.human).toBeUndefined();
        expect(doc.next).toBeUndefined();
        expect(JSON.stringify(doc)).not.toMatch(/login|--request|order_id/);
      }
    }
    expect(api.seen.slice(before).map(x => x.method + " " + x.path)).toEqual(Array(12).fill("GET /catalog"));
  } finally {
    api.catalogAnswer = null;
    api.tokens.delete(token);
    env.RIGHTNOW_TOKEN = "";
  }
}, 30_000);

test("the commands that need a sign-in made with login --request are exactly REQUEST_COMMANDS", () => {
  const need = COMMANDS.filter((c) => c.summary.includes("a sign-in made with rightnow login --request")).map((c) => c.words.join(" "));
  expect([...need].sort()).toEqual([...REQUEST_COMMANDS].sort());
});
