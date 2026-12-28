import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { installExample } from "../src/api/client.ts";
import { versionData } from "../src/commands.ts";
import { RESULT_SCHEMA } from "../src/core/output.ts";
import { VERSION } from "../src/core/version.ts";
import { agentMarks, agentShell, jsonByItself } from "../src/core/agent.ts";
import { blockedHere } from "../src/core/errors.ts";

/**
 * A coding agent's shell gets JSON by default, and --human gives a person the text back.
 * The suite's own shell is cleared by tests/setup-env.ts (bunfig.toml preload): the tests here set the variables
 * themselves, so the suite runs the same inside a coding agent's shell as on CI.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const { line, shell } = installExample();
const versionText = `rightnow ${VERSION}\nFor Python, upgrade rightnow-cli with the same tool and environment.\nFor a standalone copy, run this${shell ? ` in ${shell}` : ""}.\n${line}\n`;

/** One CLI run with this environment, cleared of nothing (setup-env already cleared the parent's shell). */
function run(args: string[], env: Record<string, string | undefined> = {}) {
  const p = Bun.spawnSync(["bun", MAIN, ...args], {
    cwd: import.meta.dir,
    env: { ...process.env, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

/** The same in a real terminal (stdin, stdout and stderr one pseudo-terminal), without its escapes. */
async function inTerminal(args: string[], env: Record<string, string>) {
  let screen = "";
  const p = Bun.spawn(["bun", MAIN, ...args], {
    cwd: import.meta.dir,
    env: { ...process.env, NO_COLOR: "1", ...env },
    terminal: { cols: 200, rows: 40, data: (_t, d) => void (screen += new TextDecoder().decode(d)) },
  });
  const code = await p.exited;
  p.terminal?.close();
  return { code, screen: screen.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\u001b\][^\u0007]*\u0007/g, "").replace(/\r/g, "") };
}

describe("agentShell", () => {
  test("CLAUDECODE=1 is an agent shell", () => {
    expect(agentShell({ CLAUDECODE: "1" })).toBe(true);
  });

  test("a non-empty AI_AGENT of at most 200 characters is an agent shell", () => {
    expect(agentShell({ AI_AGENT: "claude-code_2-1-337_agent" })).toBe(true);
    expect(agentShell({ AI_AGENT: "a".repeat(200) })).toBe(true);
    expect(agentShell({ AI_AGENT: "a".repeat(201) })).toBe(false);
  });

  test("an empty mark, a person or an editor alone keeps the terminal", () => {
    expect(agentShell({})).toBe(false);
    expect(agentShell({ CLAUDECODE: "0" })).toBe(false);
    expect(agentShell({ AI_AGENT: "" })).toBe(false);
    expect(agentShell({ CURSOR_TRACE_ID: "trace", TERM_PROGRAM: "vscode", VSCODE_PID: "42" })).toBe(false);
  });

  test("OpenCode's own terminal is its person's, although it carries OpenCode's mark too", () => {
    expect(agentShell({ OPENCODE: "1" })).toBe(true);
    expect(agentShell({ OPENCODE: "1", OPENCODE_TERMINAL: "1" })).toBe(false);
    expect(agentShell({ OPENCODE: "1", OPENCODE_TERMINAL: "1", CLAUDECODE: "1" })).toBe(true);
  });
});

describe("a mark in a terminal", () => {
  const MARKED = ["AI_AGENT", "CLAUDECODE", "CODEX_THREAD_ID", "CURSOR_AGENT", "GEMINI_CLI"].map(name => ({ [name]: "1" }));
  const SURE = { CLAUDE_CODE_CHILD_SESSION: "1" };

  test("a mark selects JSON where stdout is no terminal, and the surer mark everywhere", () => {
    for (const env of MARKED) expect([jsonByItself(env, false), jsonByItself(env, true)]).toEqual([true, false]);
    for (const env of [SURE, { ...SURE, CLAUDECODE: "1" }]) expect([jsonByItself(env, false), jsonByItself(env, true)]).toEqual([true, true]);
    for (const env of [{}, { CLAUDE_CODE_CHILD_SESSION: "" }, { TERM_PROGRAM: "vscode" }]) expect([jsonByItself(env, false), jsonByItself(env, true)]).toEqual([false, false]);
  });

  test("for a yes a mark is an agent in a terminal too", () => {
    for (const env of MARKED) expect([agentShell(env), agentMarks(env)]).toEqual([true, true]);
  });

  test("the program itself: text for a person whose editor left the mark, JSON for the surer mark and for --json", async () => {
    const shown = async (env: Record<string, string>, ...more: string[]) => {
      const r = await inTerminal(["version", ...more], env);
      expect(r.code).toBe(0);
      return r.screen;
    };
    const [marked, sure, asked, human] = await Promise.all([shown({ CLAUDECODE: "1" }), shown({ CLAUDECODE: "1", ...SURE }), shown({ CLAUDECODE: "1" }, "--json"), shown({ CLAUDECODE: "1", ...SURE }, "--human")]);
    for (const text of [marked, human]) {
      expect(text).toContain(`rightnow ${VERSION}\n`);
      expect(text).not.toContain('"ok"');
    }
    for (const json of [sure, asked]) expect(json).toContain('{"ok":true,"command":"version"');
    expect(run(["version"], SURE).out).toStartWith('{"ok":true,"command":"version"');
  }, 60_000);

  test("what a closed space stopped has the person's step first there, and the agent's after it", () => {
    const say = blockedHere("local_read", {}).hint!;
    expect(say).not.toContain("sandbox");
    expect(blockedHere("local_read", { CLAUDECODE: "1" }, true).hint).toBe(`${say} If a coding agent runs this, run the same line outside its sandbox.`);
    for (const e of [blockedHere("local_read", { CLAUDECODE: "1" }, false), blockedHere("local_read", SURE, true), blockedHere("local_read", { CODEX_SANDBOX_NETWORK_DISABLED: "1" }, true)])
      expect(e.hint).toBe(`Run this same line outside your agent's sandbox. If the answer stays the same, show the person this: ${say}`);
  });
});

describe("the CLI in an agent's shell", () => {
  for (const name of ["AI_AGENT", "CLAUDECODE", "CODEX_SANDBOX", "CODEX_THREAD_ID", "COPILOT_AGENT_SESSION_ID", "COPILOT_CLI", "CURSOR_AGENT", "GEMINI_CLI", "OPENCODE"]) {
    test(`${name} alone selects JSON for version`, () => {
      expect(agentShell({ [name]: "" })).toBe(false);
      const r = run(["version"], { [name]: name === "CLAUDECODE" ? "1" : "agent-fixture" });
      expect(r.code).toBe(0);
      expect(r.out.trim().split("\n").length).toBe(1);
      expect(JSON.parse(r.out)).toMatchObject({ ok: true, command: "version", schema: RESULT_SCHEMA, exit: 0, data: versionData() });
    });
  }

  test("the bare --version stays one text line in an agent shell: the installers read exactly that line", () => {
    for (const env of [{ AI_AGENT: "claude-code_test_agent" }, { CLAUDECODE: "1" }]) {
      const r = run(["--version"], env);
      expect(r.code).toBe(0);
      expect(r.out).toBe(`rightnow ${VERSION}\n`);
    }
  });

  test("the same with --human prints the text a person reads", () => {
    const r = run(["version", "--human"], { AI_AGENT: "claude-code_test_agent" });
    expect(r.code).toBe(0);
    expect(r.out).toBe(versionText);
    expect(() => JSON.parse(r.out)).toThrow();
  });

  test("--human with --json is a usage error, exit 2", () => {
    const r = run(["version", "--human", "--json"]);
    expect(r.code).toBe(2);
    expect(JSON.parse(r.out).error.code).toBe("usage");
    expect(JSON.parse(r.out).error.message).toBe("--human and --json do not go together.");
  });

  test("a plain terminal and a person's editor terminal both keep text", () => {
    const r = run(["version"]), { target } = versionData();
    expect(r.code).toBe(0);
    expect(r.out).toBe(`rightnow ${VERSION}\n${target ? `Built for ${target}.\n` : ""}To update: rightnow version --human\n`);
    expect(() => JSON.parse(r.out)).toThrow();
    expect(run(["version"], { CURSOR_TRACE_ID: "trace", TERM_PROGRAM: "vscode", VSCODE_PID: "42" }).out).toBe(r.out);
  });
});
