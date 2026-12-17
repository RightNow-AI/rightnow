import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installCommand } from "../src/api/client.ts";
import { store } from "../src/auth/store.ts";
import { VERSION } from "../src/core/version.ts";
import { handle, toolList } from "../src/mcp.ts";
import { fakeApi } from "./fake-api.ts";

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
  const p = Bun.spawnSync(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("the command line", () => {
  test("--json prints exactly one document", () => {
    const r = run("version", "--json");
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toEqual({ ok: true, command: "version", data: { version: VERSION } });
  });

  test("version tells a person how to update rightnow itself; the bare --version stays the one line installers read", () => {
    const plain = run("version");
    expect(plain.code).toBe(0);
    // The child runs the same bun with the same environment as this test, so its install line is this one.
    expect(plain.out).toBe(`rightnow ${VERSION}\nTo update: ${installCommand()}\n`);
    expect(run("--version").out).toBe(`rightnow ${VERSION}\n`);
  });

  test("help: Usage, named groups with one short line each, every command's first word listed once", async () => {
    const r = run("--help");
    expect(r.code).toBe(0);
    const lines = r.out.trimEnd().split("\n");
    // Usage first, the one line under it, no version line above it and no footer under the options.
    // Then where a new person starts: the sign-in that may order, asked for once (rule 5), then the check.
    expect(lines.slice(0, 8)).toEqual([
      "Usage: rightnow [OPTIONS] COMMAND [ARGS]...",
      "",
      "  RightNow optimizes your model's kernels. Serve the kit on your own GPUs.",
      "  Start: rightnow login --request",
      "  Then:  rightnow check ORG/NAME --gpu KIND --count N",
      "         How it fits, At most, and any reason it cannot start.",
      "         rightnow catalog lists each KIND and N.",
      "         On the GPU machine, --gpu here reads its KIND and N.",
    ]);
    expect(r.out).not.toContain(VERSION);
    expect(r.out).not.toContain("Add --json");
    const group = (title: string) => {
      const at = lines.indexOf(title);
      expect(at, title).toBeGreaterThan(-1);
      const end = lines.indexOf("", at);
      return lines.slice(at + 1, end === -1 ? undefined : end).map((l) => l.trim().split(/\s{2,}/)[0]);
    };
    // The check comes before the ask it checks. Its line names At most and the reason, never a fit check as a gate.
    expect(group("Commands:")).toEqual(["check", "optimize", "catalog", "deploy"]);
    expect(lines).toContain("  check     Check a model: At most, and any reason it cannot start.");
    expect(r.out).not.toMatch(/fit check|orders nothing/i);
    expect(lines).toContain("  setup     Put the RightNow skill in Claude Code and sign in.");
    expect(group("Runs:")).toEqual(["runs", "run", "logs", "withdraw", "stop"]);
    expect(group("Kits:")).toEqual(["kit", "update"]);
    expect(group("Onboarding:")).toEqual(["setup"]);
    expect(group("Configuration:")).toEqual(["login", "whoami", "logout", "guide", "mcp", "version"]);
    // --human is the way back to text in a coding agent's shell, and the variables a person may set are named.
    expect(lines.slice(lines.indexOf("Options:"))).toEqual([
      "Options:",
      "  --json      One JSON document on stdout, for agents.",
      "  --human     Text for a person, even in a coding agent's shell.",
      "  --version   Print the version and exit.",
      "  -h, --help  Show this message and exit.",
      "",
      "Environment:",
      "  NO_COLOR=1                No colour.",
      "  RIGHTNOW_NO_BROWSER=1     Show the sign-in link instead of opening a browser.",
      "  RIGHTNOW_CONFIG_DIR=PATH  The sign-in's folder (full path), one per workspace.",
    ]);
    // One short line each: no paragraph on the first screen.
    for (const l of lines.filter((x) => x.startsWith("  "))) expect(l.length, l).toBeLessThanOrEqual(80);
    // Every command's first word is in exactly one group, so a new command cannot be left off the first screen.
    const { COMMANDS, HELP_GROUPS } = await import("../src/commands.ts");
    const listed = HELP_GROUPS.flatMap((g) => g.items.map(([name]) => name));
    expect(new Set(listed).size).toBe(listed.length);
    for (const w of new Set(COMMANDS.map((c) => c.words[0]!))) expect(listed, w).toContain(w);
    // --json keeps its shape: every command in the catalog's order.
    const doc = JSON.parse(run("--json").out);
    expect(doc.data.commands[0].words).not.toEqual(["doctor"]);
  });

  test("a group's help: Usage, its line, its commands in step order, then where one command's help is", () => {
    const kit = run("kit", "--help");
    expect(kit.code).toBe(0);
    expect(kit.out.trimEnd().split("\n")).toEqual([
      "Usage: rightnow kit COMMAND [ARGS]...",
      "",
      "  Pull, check, warm, verify, serve or roll back a kit.",
      "",
      "Commands:",
      "  pull      Download a kit and check its signature and every file.",
      "  check     Check a pulled kit, and whether it fits this machine.",
      "  warm      Run the kit's warm step once, before traffic.",
      "  verify    Run the kit's verify: the engine without the kit, then with it.",
      "  serve     Run the engine with the kit, in the foreground.",
      "  rollback  Run the engine as before the kit, in the foreground.",
      "  manifest  Print a Kubernetes Deployment and Service for the kit.",
      "",
      "Help on one: rightnow kit pull --help",
    ]);
    const words = (out: string) => {
      const lines = out.trimEnd().split("\n");
      return lines.slice(lines.indexOf("Commands:") + 1, lines.indexOf("", lines.indexOf("Commands:"))).map((l) => l.trim().split(/\s{2,}/)[0]);
    };
    const trace = run("trace", "--help").out;
    expect(words(trace)).toEqual(["import", "metrics", "record", "check", "show", "upload"]);
    expect(trace.trimEnd().split("\n").at(-1)).toBe("Help on one: rightnow trace import --help");
    const setup = run("help", "setup").out;
    expect(setup.split("\n")[0]).toBe("Usage: rightnow setup COMMAND [ARGS]...");
    expect(words(setup)).toEqual(["agent"]);
    // setup alone runs its one command, but its --help is still the group's.
    expect(run("setup", "--help").out).toBe(setup);
  });

  test("a group of one command typed alone runs it: rightnow setup answers as rightnow setup agent does", async () => {
    const api = fakeApi();
    const home = mkdtempSync(join(import.meta.dir, "../tmp-test-setup-"));
    const TOKEN = "at_" + "h3s1e2t3".repeat(6);
    api.tokens.add(TOKEN);
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "RIGHTNOW_TOKEN") env[k] = v;
    Object.assign(env, { HOME: home, USERPROFILE: home, RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(home, "config"), RIGHTNOW_KEYCHAIN: "off" });
    // A spawned CLI that reads this process's fake API: spawnSync would hold the API from answering.
    const cli = async (...args: string[]) => {
      const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
      const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
      return { code, out, err };
    };
    try {
      // A sign-in saved on this machine, so setup reads its workspace through whoami.
      await store.write({ api: api.url, access_token: TOKEN, refresh_token: "rt_" + "r".repeat(30), expires_utc: "2099-01-01T00:00:00Z", workspace: { id: "ws_test01", name: "Test Workspace" } }, env);
      // --target's value is no second word, and --dry-run changes nothing, so both runs read the same machine.
      for (const flags of [["--target", "claude", "--dry-run", "--json"], ["--dry-run", "--json"]]) {
        const alone = await cli("setup", ...flags);
        const named = await cli("setup", "agent", ...flags);
        expect(alone.code, `${flags} ${alone.err}`).toBe(0);
        expect(JSON.parse(alone.out)).toEqual(JSON.parse(named.out));
      }
      const doc = JSON.parse((await cli("setup", "--target", "claude", "--dry-run", "--json")).out);
      expect(doc).toMatchObject({ ok: true, command: "setup agent", data: { target: "claude", signed_in: true, workspace: "Test Workspace" } });
      // Run as a coding agent's shell tool runs it (stdin a pipe, no terminal): refused, and no skill is written.
      const piped = await cli("setup", "--target", "claude", "--json");
      expect(piped.code).toBe(3);
      expect(JSON.parse(piped.out).error.code).toBe("setup_needs_terminal");
      expect(existsSync(join(home, ".claude", "skills", "rightnow", "SKILL.md"))).toBe(false);
      // A second word is still not a setup command.
      const stray = await cli("setup", "cursor");
      expect(stray.code).toBe(2);
      expect(stray.err).toContain('"cursor" is not a setup command.');
    } finally {
      api.stop();
      rmSync(home, { recursive: true, force: true });
    }
  }, 30_000);

  test("a command's help: Usage with its argument and required flags, its line, one column of options, an example", async () => {
    const r = run("run", "--help");
    expect(r.code).toBe(0);
    expect(r.out.trimEnd().split("\n")).toEqual([
      "Usage: rightnow run [OPTIONS] RUN_ID",
      "",
      "  Show one run: its state, result, kit and page.",
      "",
      "Options:",
      "  --watch            Follow the run until it ends.",
      "                     Ctrl-C stops following, never the run.",
      "  --wait             Wait until the run moves, then print it.",
      "  --until done       With --wait: wait until the run is done.",
      "  --timeout SECONDS  How long --wait waits (600, or 21600 with --until).",
      "  --open             Open the run's page in this computer's browser.",
      "  --json             One JSON document on stdout, for agents.",
      "  -h, --help         Show this message and exit.",
      "",
      "Example:",
      "  rightnow run <run id> --watch",
    ]);
    expect(run("bench", "--help").out.split("\n")[0]).toBe("Usage: rightnow bench [OPTIONS] --url URL --model NAME");
    expect(run("kit", "serve", "--help").out.split("\n")[0]).toBe("Usage: rightnow kit serve [OPTIONS] KIT_DIR [-- ENGINE_ARGS]...");
    // The flag that skips the serving-GPU check keeps its caveat, and MODEL there is the variable, not a model id.
    for (const words of [["kit", "warm"], ["kit", "verify"], ["update"]]) {
      const out = run(...words, "--help").out;
      expect(out, words.join(" ")).toContain("Pass it only when no engine serves on these GPUs.");
      expect(out, words.join(" ")).toContain("(else the MODEL environment variable)");
    }
    // update names how to update rightnow itself, its install line whole on a line of its own.
    const update = run("update", "--help").out.split("\n");
    expect(update.slice(update.indexOf("  To update rightnow itself, run:"), update.indexOf("  To update rightnow itself, run:") + 2)).toEqual(["  To update rightnow itself, run:", `  ${installCommand()}`]);
    // An order needs --count unless each --gpu entry carries its own: its Usage line names it, and so does its help under --count.
    for (const word of ["optimize", "check"]) {
      const lines = run(word, "--help").out.split("\n");
      expect(lines[0], word).toBe(`Usage: rightnow ${word} [OPTIONS] MODEL --gpu KIND --count N`);
      // On the machine with the GPUs, here reads this machine's own.
      expect(lines.find((l) => l.startsWith("  --gpu KIND ")), word).toContain("or here for this machine's");
      const at = lines.findIndex((l) => l.startsWith("  --count N "));
      const column = lines[at]!.indexOf("How");
      expect(lines.slice(at, at + 3).map((l) => l.slice(column)), word).toEqual([
        "How many GPUs of that type.",
        "Needed unless each --gpu entry has its own,",
        "such as --gpu b200:1,h200:2.",
      ]);
      expect(lines[at + 1]!.slice(0, column).trim(), word).toBe("");
    }
    // Every command: within 80 columns, no agent words, no markdown, and --json only on its own row.
    const { COMMANDS, commandHelp } = await import("../src/commands.ts");
    for (const c of COMMANDS) {
      const lines = commandHelp(c).split("\n");
      const name = c.words.join(" ");
      expect(lines[0]!.startsWith(`Usage: rightnow ${name} [OPTIONS]`), name).toBe(true);
      // The last two rows, aligned with the command's own options.
      const json = lines.find((l) => l.startsWith("  --json "))!;
      expect(lines, name).toContain("  -h, --help".padEnd(json.indexOf("One")) + "Show this message and exit.");
      expect(lines.at(-2), name).toBe("Example:");
      for (const l of lines) {
        expect(l.length, `${name}: ${l}`).toBeLessThanOrEqual(80);
        expect(l, name).not.toMatch(/[;–—`]|\bdata\.|\bhuman\.|\bthe person\b/u);
        if (!l.startsWith("  --json ")) expect(l, name).not.toContain("--json");
      }
    }
  });

  test("login's options read as whole sentences, and the first screen's guide line starts with what it does", () => {
    const lines = run("login", "--help").out.trimEnd().split("\n");
    const at = lines.indexOf("Options:");
    const options = lines.slice(at + 1, lines.indexOf("", at));
    expect(options.some((l) => l.startsWith("  --request "))).toBe(true);
    // No row stops in the middle of a sentence: each ends where a sentence or a clause ends.
    for (const l of options) expect(l.trimEnd(), l).toMatch(/[.,:)]$/);
    expect(run("--help").out).toMatch(/^ {2}guide {2,}Print the prompt to paste into a coding agent\.$/m);
  });

  test("a mistake's second line moves the person on, and --json keeps the agent's hint", () => {
    const typo = run("logn", "--human");
    expect(typo.code).toBe(2);
    expect(typo.err.trimEnd().split("\n")).toHaveLength(2);
    expect(typo.err).toContain("\n  Did you mean: rightnow login\n");
    const far = run("nope", "--human");
    expect(far.err).toContain("\n  Try: rightnow --help\n");
    const kit = run("kit", "--human");
    expect(kit.err).toContain("\n  Commands: pull, check, warm, verify, serve, rollback, manifest\n  Try: rightnow kit --help\n");
    expect(run("kit", "pul", "--human").err).toContain("\n  Did you mean: rightnow kit pull\n");
    // A command named through help with no page there points at its own help, never at itself.
    expect(run("help", "run", "extra", "--human").err).toContain("\n  Try: rightnow run --help\n");
    // help mcp and help help have a page: the very help mcp --help and --help print.
    expect(run("help", "mcp", "--human").out).toBe(run("mcp", "--help").out);
    expect(run("help", "help", "--human").out).toBe(run("--help").out);
    const flag = run("version", "--short", "--human");
    expect(flag.err).toContain("\n  This command takes no flags.\n  Try: rightnow version --help\n");
    expect(run("doctor", "--gpu", "b200", "--human").err).toContain("\n  Flags: --for\n  Try: rightnow doctor --help\n");
    // The agent's hints are the same as before, word for word, with the command meant named first when there is one.
    expect(JSON.parse(run("logn", "--json").out).error.hint).toBe("Did you mean `rightnow login`? Run `rightnow --help` for the list.");
    expect(JSON.parse(run("version", "--short", "--json").out).error.hint).toBe("This command takes no flags but --json.");
    expect(JSON.parse(run("kit", "--json").out).error.hint).toBe(
      "The kit commands: rightnow kit pull, rightnow kit check, rightnow kit manifest, rightnow kit warm, rightnow kit serve, rightnow kit verify, rightnow kit rollback. Help on one: rightnow kit pull --help",
    );
    expect(JSON.parse(run("logn", "--json").out).error).not.toHaveProperty("person");
  });

  test("mcp --config prints the MCP entry for an agent's host and starts no server", () => {
    const r = run("mcp", "--config");
    expect(r.code).toBe(0);
    // Run from source, the entry names the rightnow command: on Windows through cmd, since a host starts it with no shell
    // and npm's rightnow there is a .cmd file. The installed binary names its own full path.
    // On Windows cmd never looks in the host's working folder for it (NoDefaultCurrentDirectoryInExePath).
    const entry = process.platform === "win32"
      ? { command: "cmd", args: ["/d", "/c", "rightnow", "mcp"], env: { NoDefaultCurrentDirectoryInExePath: "1" } }
      : { command: "rightnow", args: ["mcp"] };
    expect(JSON.parse(r.out)).toEqual({ mcpServers: { rightnow: entry } });
    expect(r.out.trim().split("\n").length).toBe(1);
    const j = run("mcp", "--config", "--json");
    expect(JSON.parse(j.out)).toEqual({ ok: true, command: "mcp", data: { mcpServers: { rightnow: entry } } });
    const h = run("mcp", "--help");
    expect(h.code).toBe(0);
    // The same Usage, Options and Example shape as every command's help, within 80 columns.
    expect(h.out.trimEnd().split("\n")).toEqual([
      "Usage: rightnow mcp [OPTIONS]",
      "",
      "  Serve these commands to a coding agent over MCP.",
      "  Your agent's host starts it, and talks to it over stdio.",
      "",
      "Options:",
      "  --config    Print the MCP entry for an agent's host, then exit. Starts no",
      "              server. It names this binary by its full path, or from npm the",
      "              rightnow command (on Windows through cmd).",
      "  --json      One JSON document on stdout, for agents.",
      "  -h, --help  Show this message and exit.",
      "",
      "Example:",
      "  rightnow mcp --config",
    ]);
    expect(run("mcp", "-h").out).toBe(h.out);
    // --json keeps its own document, word for word.
    expect(JSON.parse(run("mcp", "--help", "--json").out)).toEqual({
      ok: true,
      command: "mcp",
      data: {
        name: "mcp",
        summary: "Serve these commands as tools to a coding agent over MCP (stdio).",
        flags: [{ name: "config", description: "Print the MCP entry for an agent's host, then exit. Starts no server. It names this binary by its full path, or from npm the rightnow command (on Windows through cmd)." }],
      },
    });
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
