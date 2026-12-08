import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { installCommand } from "../src/api/client.ts";
import { mcpTerminalLines } from "../src/main.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * The first words a person types: a command under another name, a flag that is no option, a word a command does not
 * take, and `rightnow mcp` typed in a terminal. Each says what was wrong and the one thing to type instead. Commands run
 * as the binary runs them (src/main.ts) against the local stand-in of the API.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
let dir = "";
let api: Fake;
let env: Record<string, string>;

async function cli(...args: string[]) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, flat: err.replace(/\s+/g, " ") };
}

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" };
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("a command under another name", () => {
  test("upgrade names the installer, and says what rightnow update takes", async () => {
    for (const word of ["upgrade", "self-update"]) {
      const r = await cli(word, "--human");
      expect(r.code).toBe(2);
      expect(r.flat).toContain(`To update rightnow itself, run its installer again: ${installCommand()} rightnow update takes a newer kit.`);
      expect(r.err).not.toContain("Did you mean: rightnow update");
    }
  });

  test("ls, list, status and ps point at runs, and auth, signin and sign-in at login", async () => {
    for (const word of ["ls", "list", "status", "ps"]) expect((await cli(word, "--human")).err, word).toContain("\n  Did you mean: rightnow runs\n");
    for (const word of ["auth", "signin", "sign-in"]) expect((await cli(word, "--human")).err, word).toContain("\n  Did you mean: rightnow login\n");
  });

  test("the agent's message and hint stay as they were", async () => {
    const r = await cli("ls", "--json");
    expect(r.code).toBe(2);
    expect(JSON.parse(r.out).error).toEqual({ code: "usage", message: '"ls" is not a rightnow command.', hint: "Run `rightnow --help` for the list.", exit: 2, retry_safe: false });
  });
});

describe("a flag alone that is no option", () => {
  test("-v says so and points at --version, with no help on stdout", async () => {
    // A help flag beside it is never the one named.
    for (const args of [["-v"], ["-V"], ["--help", "-v"]]) {
      const flag = args.at(-1)!;
      const r = await cli(...args, "--human");
      expect(r.code).toBe(2);
      expect(r.out).toBe("");
      expect(r.err).toContain(`"${flag}" is not a rightnow option.`);
      expect(r.err).toContain("\n  Did you mean: rightnow --version\n");
      expect(r.err).not.toContain('"--help" is not');
    }
  });

  test("any other flag says which one, and where the list is", async () => {
    const r = await cli("--verbose", "--human");
    expect(r.code).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).toContain('"--verbose" is not a rightnow option.');
    expect(r.err).toContain("\n  Try: rightnow --help\n");
    const j = await cli("-v", "--json");
    expect(j.code).toBe(2);
    expect(JSON.parse(j.out).error).toMatchObject({ code: "usage", message: '"-v" is not a rightnow option.', hint: "Run `rightnow --help` for the list." });
    const h = await cli("-h", "--verbose", "--json");
    expect(h.code).toBe(2);
    expect(JSON.parse(h.out).error).toMatchObject({ code: "usage", message: '"--verbose" is not a rightnow option.' });
  });
});

describe("a word a command does not take", () => {
  test("runs with a run id points at run, and nothing is listed", async () => {
    const r = await cli("runs", "run_abc123", "--human");
    expect(r.code).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).toContain('"run_abc123" is not an argument of rightnow runs.');
    expect(r.err).toContain("\n  Did you mean: rightnow run run_abc123\n");
    // A word that cannot be a run id is not guessed as one.
    const list = await cli("runs", "list", "--human");
    expect(list.code).toBe(2);
    expect(list.err).toContain('"list" is not an argument of rightnow runs.');
    expect(list.err).toContain("\n  Try: rightnow runs --help\n");
    expect(list.err).not.toContain("rightnow run list");
  });

  test("whoami and version refuse it too, and the agent reads where the command's help is", async () => {
    const who = await cli("whoami", "extra", "--json");
    expect(who.code).toBe(2);
    expect(JSON.parse(who.out).error).toMatchObject({ code: "usage", message: '"extra" is not an argument of rightnow whoami.', hint: "Run `rightnow whoami --help` for what it takes." });
    const version = await cli("version", "extra", "--human");
    expect(version.code).toBe(2);
    expect(version.err).toContain("\n  Try: rightnow version --help\n");
    // Help still answers with a word given.
    expect((await cli("whoami", "extra", "--help")).code).toBe(0);
  });

  test("a flag's value is not a stray word: login --wait 5 still runs", async () => {
    const start = await cli("login", "--json");
    expect(JSON.parse(start.out).data).toMatchObject({ state: "pending" });
    api.approve();
    const done = await cli("login", "--wait", "5", "--json");
    expect(done.code).toBe(0);
    expect(JSON.parse(done.out).data).toMatchObject({ state: "signed_in" });
  });
});

describe("rightnow mcp typed in a terminal", () => {
  test("a terminal reads what it waits for and how to stop it; a host's pipes read nothing", () => {
    expect(mcpTerminalLines(true)).toEqual(["rightnow mcp serves a coding agent's host over stdin and stdout. To add it to a host: rightnow mcp --config", "Ctrl-C stops it."]);
    expect(mcpTerminalLines(false)).toEqual([]);
  });

  test("started on pipes, it writes nothing a host did not ask for", async () => {
    const r = await cli("mcp");
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
    expect(r.err).toBe("");
  });
});
