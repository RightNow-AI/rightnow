import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { installExample } from "../src/api/client.ts";
import { versionData } from "../src/commands.ts";
import { RESULT_SCHEMA } from "../src/core/output.ts";
import { VERSION } from "../src/core/version.ts";
import { agentShell } from "../src/core/agent.ts";

/**
 * A coding agent's shell (AI_AGENT, or CLAUDECODE=1) gets JSON by default, and --human gives a person the text back.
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

describe("agentShell", () => {
  test("CLAUDECODE=1 is an agent shell", () => {
    expect(agentShell({ CLAUDECODE: "1" })).toBe(true);
  });

  test("a non-empty AI_AGENT of at most 200 characters is an agent shell", () => {
    expect(agentShell({ AI_AGENT: "claude-code_2-1-337_agent" })).toBe(true);
    expect(agentShell({ AI_AGENT: "a".repeat(200) })).toBe(true);
    expect(agentShell({ AI_AGENT: "a".repeat(201) })).toBe(false);
  });

  test("neither variable, or an empty AI_AGENT, is not an agent shell", () => {
    expect(agentShell({})).toBe(false);
    expect(agentShell({ CLAUDECODE: "0" })).toBe(false);
    expect(agentShell({ AI_AGENT: "" })).toBe(false);
  });
});

describe("the CLI in an agent's shell", () => {
  test("version with AI_AGENT set prints one JSON document with ok true, as if --json were given", () => {
    const r = run(["version"], { AI_AGENT: "claude-code_test_agent" });
    expect(r.code).toBe(0);
    expect(r.out.trim().split("\n").length).toBe(1);
    expect(JSON.parse(r.out)).toEqual({ ok: true, command: "version", schema: RESULT_SCHEMA, exit: 0, data: versionData() });
  });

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

  test("with neither variable set, version prints the version, what it is built for and the command that says how to update", () => {
    const r = run(["version"]), { target } = versionData();
    expect(r.code).toBe(0);
    expect(r.out).toBe(`rightnow ${VERSION}\n${target ? `Built for ${target}.\n` : ""}To update: rightnow version --human\n`);
    expect(() => JSON.parse(r.out)).toThrow();
  });
});
