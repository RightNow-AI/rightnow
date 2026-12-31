import { ownRunsOpen } from "../src/own/ship.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_API, installExample } from "../src/api/client.ts";
import { store } from "../src/auth/store.ts";
import { RESULT_SCHEMA } from "../src/core/output.ts";
import { VERSION } from "../src/core/version.ts";
import { COMMANDS, commandHelp, environmentHelp, find, versionData } from "../src/commands.ts";
import { handle, planView, toolList } from "../src/mcp.ts";
import { fakeApi } from "./fake-api.ts";

const MAIN = join(import.meta.dir, "../src/main.ts");
let dir = "";

beforeAll(() => {
  const tmp = join(import.meta.dir, "../tmp");
  mkdirSync(tmp, { recursive: true });
  dir = mkdtempSync(join(tmp, "cli-"));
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
  const p = Bun.spawnSync(["bun", "--no-env-file", MAIN, ...args], { cwd: dir, env: { ...process.env,
    RIGHTNOW_API_URL: "http://127.0.0.1:9", RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "" }, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("the command line", () => {
  test("changelog reads the ten newest notes offline and --since excludes the named release", () => {
    const folder = join(import.meta.dir, "../release-notes");
    const versions = readdirSync(folder).filter(f => /^\d+\.\d+\.\d+\.md$/.test(f)).map(f => f.slice(0, -3))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true })).slice(0, 10);
    const result = run("changelog", "--json");
    expect([result.code, result.err]).toEqual([0, ""]);
    const notes: { version: string; says: string }[] = JSON.parse(result.out).data.releases;
    expect(notes.map(n => n.version)).toEqual(versions);
    expect(Buffer.byteLength(result.out)).toBeLessThan(8_000);
    for (const { version, says } of notes) {
      expect(says).not.toBe("");
      expect(readFileSync(join(folder, version + ".md"), "utf8").replaceAll("`", "").replace(/\s+/g, " ")).toContain(says);
    }
    const since = ["changelog", "--since", versions[1]!];
    expect(JSON.parse(run(...since, "--json").out).data.releases).toEqual(notes.slice(0, 1));
    expect(run(...since, "--human").out.trim()).toBe(`rightnow ${versions[0]}\n${notes[0]!.says}`);
    expect(JSON.parse(run("changelog", "--since", versions[0]!, "--json").out).data.releases).toEqual([]);
    for (const input of [[], ["2.6"], ["2.6.1-extra"], ["private_value"]]) {
      const bad = run("changelog", "--since", ...input, "--json");
      expect(bad.code).toBe(2);
      expect(bad.out + bad.err).not.toContain("private_value");
    }
  });

  test("kit pull help separates the access host from the download host", () => {
    const r = run("help", "kit", "pull", "--all", "--human");
    expect(r.code).toBe(0);
    const words = r.out.replace(/\s+/g, " ");
    expect(words).toContain("HTTPS on port 443 to www.rightnowai.co for access. Downloads use kits.rightnowai.co and storage.googleapis.com.");
    expect(words).toContain("Keep the download link private.");
    expect(words).not.toMatch(/\*\.|[?&]X-Goog-/i);
  });

  test("version reports only the release platform family and built-in API contract", () => {
    for (const [os, arch, target] of [
      ["linux", "x64", "linux-x64"], ["linux", "arm64", "linux-arm64"],
      ["darwin", "x64", "darwin-x64"], ["darwin", "arm64", "darwin-arm64"],
      ["win32", "x64", "windows-x64"], ["win32", "arm64", "windows-x64"],
      ["linux", "ia32", null], ["win32", "other", null], ["other", "x64", null],
    ] as const) {
      expect(versionData(os, arch)).toEqual({ version: VERSION, target, api_contract: "v1", commit: null, build_utc: null });
    }
    expect(new URL(DEFAULT_API).pathname).toBe("/api/cli/" + versionData().api_contract);
  });

  test("version explains shell resolution and keeps local paths out of every MCP mode", async () => {
    const r = run("version", "--json");
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    const receipt = { ok: true, command: "version", schema: RESULT_SCHEMA, exit: 0, data: versionData() };
    expect(JSON.parse(r.out)).toMatchObject({ ...receipt, data: { ...receipt.data, executable: process.execPath, script: MAIN, plain_rightnow: expect.any(Boolean) } });
    expect(run("--version", "--json")).toEqual(r);
    for (const registry of [COMMANDS, [find(["version"])!.cmd], planView()]) {
      const msg = await handle({ jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "rightnow_version", arguments: {} } }, {}, registry);
      expect(msg).toMatchObject({ result: { isError: false, structuredContent: receipt,
        content: [{ type: "text", text: JSON.stringify(receipt) }] } });
    }
  });

  test("version names the earlier program without running it", () => {
    const earlier = join(dir, "earlier");
    mkdirSync(earlier);
    const other = join(earlier, process.platform === "win32" ? "rightnow.exe" : "rightnow");
    writeFileSync(other, "another program", { mode: 0o755 });
    const p = Bun.spawnSync([process.execPath, "--no-env-file", MAIN, "version", "--json"], {
      cwd: dir, env: { ...process.env, PATH: earlier }, stdout: "pipe", stderr: "pipe",
    });
    expect(p.exitCode).toBe(0);
    expect(JSON.parse(p.stdout.toString()).data).toMatchObject({ executable: process.execPath, script: MAIN, path_first: other, plain_rightnow: false });
  });

  test("version names an update only once a newer version is known, --human says how, and the bare --version stays the one line installers read", () => {
    const plain = run("version"), { target } = versionData();
    expect([plain.code, plain.out]).toEqual([0, `rightnow ${VERSION}\n${target ? `Built for ${target}.\n` : ""}`]);
    const asked = run("version", "--human");
    expect(asked.code).toBe(0);
    // The child runs the same bun with the same environment as this test, so its install line is this one.
    const { line, shell } = installExample();
    expect(asked.out).toBe(`rightnow ${VERSION}\nFor Python, upgrade rightnow-cli with the same tool and environment.\nFor a standalone copy, run this${shell ? ` in ${shell}` : ""}.\n${line}\n`);
    expect(run("--version").out).toBe(`rightnow ${VERSION}\n`);
  });

  test("help all: Usage, named groups with one short line each, every command's first word listed once", async () => {
    const r = run("help", "all");
    expect(r.code).toBe(0);
    const lines = r.out.trimEnd().split("\n");
    // Usage first, the one line under it, no version line above it and no footer under the options.
    // Reuse the current sign-in when possible. Explain the scope needed before signing in.
    expect(lines.slice(0, 19)).toEqual([
      "Usage: rightnow [OPTIONS] COMMAND [ARGS]...",
      "",
      "  RightNow generates kernels for your model and your GPU.",
      "  What wins is yours to keep.",
      "  Multiple installs? Use this CLI's full path in place of rightnow.",
      "  Prepare:  rightnow prepare MODEL --gpu here",
      "  Set up:  rightnow setup",
      "  Agent:   rightnow guide",
      "  Today:   rightnow catalog",
      "  Sign in: rightnow login",
      "  Check:   rightnow check ORG/NAME --gpu KIND",
      "           Sends your model ID and settings to RightNow. Creates no order.",
      "  Runs use your GPUs. On that computer use --gpu here. The workspace owner",
      "  presses Start in the browser.",
      "  Guide:   rightnow guide --help",
      "  Plan:    rightnow guide --plan",
      "  Account: rightnow whoami",
      "  Preview: rightnow check --dry-run ORG/NAME --gpu KIND",
      "           Keep --dry-run to preview offline. Nothing is sent.",
    ]);
    // What the first screen no longer explains stands on the page of its command.
    const said = (...words: string[]) => run("help", ...words, "--all").out.replace(/\s+/g, " ");
    for (const line of ["--gpu here reads this machine's GPU type and count.", "With --at-load, target ms per token after the first", "Check if a run can start and see At most.", "Each preview starts fresh."]) expect(said("check")).toContain(line);
    expect(said("version")).toContain("rightnow --version prints just the version. The example includes upgrade steps.");
    expect(r.out).not.toContain(VERSION);
    expect(r.out).not.toContain("Add --json");
    const group = (title: string) => {
      const at = lines.indexOf(title);
      expect(at, title).toBeGreaterThan(-1);
      const end = lines.indexOf("", at);
      return lines.slice(at + 1, end === -1 ? undefined : end).map((l) => l.trim().split(/\s{2,}/)[0]);
    };
    // The check comes before the ask it checks. Its line names At most and the reason, never a fit check as a gate.
    expect(group("Commands:")).toEqual(["prepare", "check", "optimize", "catalog"]);
    const commandWidth = Math.max(...lines.slice(lines.indexOf("Commands:") + 1, lines.indexOf("Environment:"))
      .filter((line) => line.startsWith("  ")).map((line) => line.trim().split(/\s{2,}/)[0]!.length));
    expect(lines).toContain("  " + "check".padEnd(commandWidth + 2) + "Check if a run can start and see At most.");
    expect(r.out).not.toMatch(/fit check|orders nothing/i);
    expect(lines).toContain("  " + "setup".padEnd(commandWidth + 2) + "Set up coding agents on this computer, and sign in.");
    expect(said("setup", "agent")).toContain("Claude Code setup checks your sign-in with RightNow. Previews skip this check.");
    expect(said("doctor")).toContain("Checks stay local unless you use --network.");
  expect(said("doctor")).toContain("List blocked addresses. With --for, ask Hugging Face for a file. Sends no machine details.");
    expect(said("detect")).toContain("Queries the engine. Sends nothing to RightNow.");
    expect(said("detect")).toContain("Variable holding the key. Sends its value only to --url.");
    expect(group("Runs:")).toEqual(["runs", "run", "logs", "withdraw", "place", "stop", ...(ownRunsOpen() ? ["connect"] : [])]);
    expect(group("Kits:")).toEqual(["deploy", "kit", "update"]);
    expect(group("Measure:")).toEqual(["doctor", "gpu-test", "detect", "brief", "shape", "models", "bench", "trace"]);
    expect(group("Configuration:")).toEqual(["setup", "uninstall", "login", "whoami", "logout", "profile", "guide", "completion", "mcp", "version", "upgrade", "changelog", "report"]);
    const variables = run("help", "environment").out.trimEnd().split("\n");
    expect(r.out).toContain(variables.slice(variables.indexOf("Environment:")).join("\n"));
    expect(lines.slice(lines.indexOf("More:"), lines.indexOf("Options:") - 1)).toEqual(["More:", "  Help on one: rightnow COMMAND --help"]);
    // --human is the way back to text in a coding agent's shell.
    expect(lines.slice(lines.indexOf("Options:"))).toEqual([
      "Options:",
      "  --json       One JSON document on stdout, for agents.",
      "  --human      Text for a person, even in a coding agent's shell.",
      "  -q, --quiet  Show changes without motion or colour.",
      "  -h, --help   Show this message and exit.",
    ]);
    // What a person can set in the shell has a page of its own, and the first screen names it.
    expect(run("help", "environment").out.trimEnd().split("\n")).toEqual([
      "Usage: rightnow help environment",
      "",
      "  What you can set in your shell. Each one is optional.",
      "",
      "Environment:",
      "  NO_COLOR=1                No colour.",
      "  RIGHTNOW_QUIET=1          No motion or colour, like --quiet.",
      "  RIGHTNOW_NO_BROWSER=1     Use a device code for sign-in.",
      "  RIGHTNOW_CONFIG_DIR=PATH  The sign-in's folder (full path), one per workspace.",
      "  RIGHTNOW_PROFILE=NAME     Keep this local profile for model checks and runs.",
      "  RIGHTNOW_TOKEN            Overrides the saved sign-in. Keep it private.",
      "  RIGHTNOW_KEYCHAIN=off     Store the sign-in in a private file.",
      "  HTTPS_PROXY               Use your network's HTTPS proxy.",
      "  NO_PROXY                  Comma-separated hosts that skip the proxy.",
      "  NODE_EXTRA_CA_CERTS       File of extra CA certificates for HTTPS.",
      "  XDG_CACHE_HOME            Private cache for kit checks on Linux.",
      "  RIGHTNOW_MODEL_DIR        Kit model folder when --model is omitted.",
      "  MODEL                     Used only if RIGHTNOW_MODEL_DIR is also unset.",
    ]);
    expect(JSON.parse(run("help", "environment", "--json").out)).toMatchObject({ ok: true, command: "help", data: { environment: { RIGHTNOW_TOKEN: "Overrides the saved sign-in. Keep it private." } } });
    // One short line each: no paragraph on the first screen.
    for (const l of lines.filter((x) => x.startsWith("  "))) expect(l.length, l).toBeLessThanOrEqual(80);
    // Every command's first word is in exactly one group and on the screen, so a new command cannot be left off it.
    const { COMMANDS, HELP_GROUPS } = await import("../src/commands.ts");
    const listed = HELP_GROUPS.flatMap((g) => g.items.map(([name]) => name));
    expect(new Set(listed).size).toBe(listed.length);
    for (const w of new Set(COMMANDS.map((c) => c.words[0]!))) { expect(listed, w).toContain(w); expect(r.out).toMatch(new RegExp(`^  (?:.*, )?${w}(?:,|  |$)`, "m")); }
    // --json keeps its shape and begins with the agent's first command.
    const doc = JSON.parse(run("--help", "--json").out);
    expect(doc.data.commands[0].words).toEqual(["prepare"]);
  });

  test("operator help keeps environment names readable at narrow widths and out of JSON", () => {
    for (const columns of [32, 40, 52, 80]) {
      const environment = environmentHelp(columns).text!.split("Environment:\n")[1]!;
      expect(environment.replace(/\s+/g, " ")).toContain("RIGHTNOW_TOKEN Overrides the saved sign-in.");
      expect(environment).not.toContain("RIGHTNOW_API_URL");
      for (const line of environment.split("\n")) expect(line.length, line).toBeLessThanOrEqual(columns);
    }
    const json = JSON.parse(run("--help", "--json").out);
    expect(Object.keys(json.data).sort()).toEqual(["all_commands_with_options", "commands", "details", "every_option_in_full", "for_people", "guide", "mcp", ...(ownRunsOpen() ? ["on_their_own_gpus"] : []), "start_here", "version"]);
  });

  test("deploy help separates interactive start from a verified kit under a process manager", () => {
    const deploy = find(["deploy"])!.cmd;
    const id = "For a first download, use the full run ID with a server key or the first 8 characters without one.";
    for (const columns of [32, 40, 80]) {
      const text = commandHelp(deploy, columns).replace(/\s+/g, " ");
      expect(text).toContain(id);
      expect(text).toContain("--start requires your own terminal, even with --yes.");
      expect(text).toContain("process manager");
      expect(text).toContain("verified kit and model folders");
      expect(text).toContain("rightnow kit serve KIT_DIR --run --model MODEL_DIR");
      expect(text.split("Example:").at(-1)).not.toContain("--run");
    }
    const json = JSON.parse(run("help", "deploy", "--all", "--json").out);
    expect(json.command).toBe("help");
    expect(json.data.commands[0].words).toEqual(["deploy"]);
    expect(json.data.commands[0].params.find((p: { name: string }) => p.name === "id").description).toBe(id);
    expect(json.data.commands[0].params.some((p: { name: string }) => p.name === "run")).toBe(false);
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
      "  status    List kits on this computer or show the current and previous kits in",
      "            a kit home.",
      "  check     Check the kit's files and compatibility.",
      "  warm      Run the kit's warm step once, before traffic.",
      "  verify    Compare answers and speed on your GPUs with and without the kit.",
      "  serve     Serve the kit in the foreground.",
      "  rollback  Return to your own engine.",
      "  manifest  Print a Kubernetes Deployment and Service for an engine other pods",
      "            can reach.",
      "  pack      Pack a kit for offline use.",
      "",
      "With the new Python lines, set RIGHTNOW_KIT=off and restart your program to load",
      "the original.",
      "",
      "Help on one: rightnow kit pull --help",
    ]);
    const words = (out: string) => {
      const lines = out.trimEnd().split("\n");
      return lines.slice(lines.indexOf("Commands:") + 1, lines.indexOf("", lines.indexOf("Commands:"))).map((l) => l.trim().split(/\s{2,}/)[0]);
    };
    const trace = run("trace", "--help").out;
    expect(words(trace)).toEqual(["import", "metrics", "record", "check", "show"]);
    expect(trace.trimEnd().split("\n").at(-1)).toBe("Help on one: rightnow trace import --help");
    const setup = run("help", "setup").out;
    expect(setup.split("\n")[0]).toBe("Usage: rightnow setup COMMAND [ARGS]...");
    expect(words(setup)).toEqual(["agent"]);
    // setup alone runs its one command, but its --help is still the group's.
    expect(run("setup", "--help").out).toBe(setup);
  });

  test("a group of one command typed alone runs it: rightnow setup answers as rightnow setup agent does", async () => {
    const api = fakeApi();
    const home = mkdtempSync(join(dir, "setup-"));
    const TOKEN = "at_" + "h3s1e2t3".repeat(6);
    api.tokens.add(TOKEN);
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "RIGHTNOW_TOKEN") env[k] = v;
    Object.assign(env, { HOME: home, USERPROFILE: home, RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(home, "config"), RIGHTNOW_KEYCHAIN: "off" });
    // A spawned CLI that reads this process's fake API: spawnSync would hold the API from answering.
    const cli = async (...args: string[]) => {
      const p = Bun.spawn(["bun", "--no-env-file", MAIN, ...args], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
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
      expect(doc).toMatchObject({ ok: true, command: "setup agent", data: { target: "claude", dry_run: true, signed_in: null, workspace: null } });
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
    const r = run("help", "run", "--all");
    expect(r.code).toBe(0);
    expect(r.out.trimEnd().split("\n")).toEqual([
      "Usage: rightnow run [OPTIONS] RUN_ID",
      "",
      "  Show a run's state, result, kit and page.",
      "  RUN_ID can be an ID's first eight characters, or last for the newest run.",
      "  To resume, use the same run ID, workspace slug and workspace ID.",
      "",
      "Options:",
      "  --watch                    Follow the run and its kit, included in the price.",
      "                             Use separately from --wait, --until and --timeout.",
      "                             Ctrl-C stops updates, leaving the run active.",
      "  -w, --wait                 Print the run when it changes.",
      "  --until done               Wait until completion, Start,",
      "                             payment or timeout.",
      "  --timeout SECONDS          Default 10 minutes per change or 24 hours with",
      "                             --until done in your terminal.",
      "  --status-only              Read the state once for a person to review, without",
      "                             links or actions. Exit 3 means that they should",
      "                             read it, not that it failed.",
      "                             Use without --watch, --wait, --until,",
      "                             --timeout or --open.",
      "  --open                     Open the run's page in this computer's browser.",
      "Workspace:",
      "  --workspace SLUG           The workspace this must run in, by its slug.",
      "  --workspace-id ID          Match the ID under workspace from",
      "                               rightnow whoami --json",
      "                             The browser link can use a different ID.",
      "                             With --workspace, both must match.",
      "Resume:",
      "  --save-resume NAME         Save this read for 30 days or until sign-out.",
      "                             Keep the workspace ID and all checks.",
      "                             Use your own terminal without --wait or --watch.",
      "  --resume NAME              Read a saved run. Add --watch or --open.",
      "                             Use this instead of a run ID in your own terminal.",
      "  --agent-config             With --resume, print one MCP entry for status.",
      "                             Keep it private. It includes the run ID, workspace",
      "                             ID, slug and checks. No settings are written.",
      "Original checks:",
      "  --revision COMMIT          Check the original model commit on this run.",
      "                             Use all 40 lowercase hexadecimal characters.",
      "                             Keep this option when resuming.",
      "  --run-model-sha256 SHA256  Keep this value and --revision together.",
      "                             Checks the selected model locally on this run.",
      "  --run-page-sha256 SHA256   Keep this value from the original run command.",
      "                             A changed or missing run page stops this read.",
      "  --run-settings VALUE       Keep this check of the original run settings.",
      "Wait progress:",
      "  --question-shown ID        With --wait, keep this value from the line that",
      "                             named it.",
      "  --told WORD                With --wait --until done, keep this value",
      "                             from the line that named it.",
      "  --heard NUMBER             With --wait --until done, keep this value",
      "                             from the line that named it.",
      "  --news-cursor VALUE        With --wait --until done, keep this value",
      "                             from the line that named it.",
      "  --news-exit 0              With --wait --until done, end with 0 at news",
      "                             of a run that goes on.",
      "  --all                      Leave nothing out of a long JSON answer.",
      "Output and profile:",
      "  --profile PROFILE          Use this profile over RIGHTNOW_PROFILE.",
      "  --json                     One JSON document on stdout, for agents.",
      "  -h, --help                 Show this message and exit.",
      "",
      "Wait up to 60 seconds for one change",
      "  rightnow run --workspace-id ID RUN_ID --wait --timeout 60",
      "",
      "Example:",
      "  rightnow run --workspace-id ID RUN_ID --watch",
    ]);
    const logs = run("help", "logs", "--all");
    expect(logs.code).toBe(0);
    expect(logs.out).toContain("--workspace SLUG");
    expect(logs.out).toContain("--workspace-id ID  Match the ID under workspace from");
    expect(run("bench", "--help").out.split("\n")[0]).toBe("Usage: rightnow bench [OPTIONS] --url URL (--model NAME | --request FILE)");
    expect(run("kit", "serve", "--help").out.split("\n")[0]).toBe("Usage: rightnow kit serve [OPTIONS] KIT_DIR [-- ENGINE_ARGS]...");
    // The flag that skips the serving-GPU check keeps its caveat, and MODEL there is the variable, not a model id.
    for (const words of [["kit", "warm"], ["kit", "verify"], ["kit", "serve"], ["update"]]) {
      const out = run("help", ...words, "--all").out;
      expect(out, words.join(" ")).toContain("Pass it only when no engine serves on these GPUs.");
      expect(out, words.join(" ")).toContain("(else the MODEL environment variable)");
    }
    // update names how to update rightnow itself, its install line whole on a line of its own.
    const update = run("help", "update", "--all").out.split("\n");
    const { line: installer, shell: inShell } = installExample();
    expect(update).toContain("  For Python, upgrade rightnow-cli with the same tool and environment.");
    const heading = `  For a standalone copy, run this${inShell ? ` in ${inShell}` : ""}.`;
    expect(update.slice(update.indexOf(heading), update.indexOf(heading) + 2)).toEqual([heading, `  ${installer}`]);
    // A single named type defaults to one. The local count comes from the machine.
    for (const word of ["optimize", "check"]) {
      const lines = run("help", word, "--all").out.split("\n");
      expect(lines[0], word).toBe(`Usage: rightnow ${word} [OPTIONS] MODEL --gpu KIND`);
      // On the machine with the GPUs, here reads this machine's own.
      expect(lines.find((l) => l.startsWith("  --gpu KIND ")), word).toContain("or here for this machine's");
      const gpu = lines.join(" ").replace(/\s+/g, " ");
      expect(gpu, word).toContain("--gpu here reads this machine's GPU type and count.");
      expect(gpu, word).toContain("For an unlisted GPU a check also sends maker, name, type, memory, free memory and free disk.");
      const at = lines.findIndex((l) => l.startsWith("  --count N "));
      const column = lines[at]!.indexOf("One GPU by default");
      expect(lines.slice(at, at + 2).map((l) => l.slice(column)), word).toEqual([
        "One GPU by default. With here, read the local count.",
        "For several types use --count, or KIND:N for each.",
      ]);
      expect(lines[at + 1]!.slice(0, column).trim(), word).toBe("");
    }
    // Keep --json on the workspace read and where dropping it could start a server or ask for withdrawal.
    const { COMMANDS, commandHelp } = await import("../src/commands.ts");
    for (const c of COMMANDS) {
      const lines = commandHelp(c, 80).split("\n");
      const name = c.words.join(" ");
      expect(lines[0]!.startsWith(`Usage: rightnow ${name} [OPTIONS]`), name).toBe(true);
      if (name === "check") {
        const page = lines.join(" ").replace(/\s+/g, " ");
        expect(page).toContain("For gpu: named_by_person, least_that_fits, their_own.");
        expect(page).toContain("Typed settings need no sign-in or file. Nothing is sent.");
      }
      if (name === "stop" || name === "withdraw") {
        expect(lines.filter(l => l.trim() === "rightnow whoami --json"), name).toHaveLength(1);
        expect(lines.some(l => l.trim() === "Match the ID under workspace from"), name).toBe(true);
      }
      // The last two rows, aligned with the command's own options.
      const json = lines.find((l) => l.startsWith("  --json "))!;
      expect(lines, name).toContain("  -h, --help".padEnd(json.indexOf("One")) + "Show this message and exit.");
      expect(lines.at(-2), name).toBe("Example:");
      for (const l of lines) {
        // Keep the full approved scope on one copyable line, even if the terminal soft-wraps it.
        if ((name === "check" || name === "optimize") && l === lines.at(-1)) {
          expect(l).toBe("  rightnow check --workspace-id ID ORG/NAME --gpu KIND");
        } else expect(l.length, `${name}: ${l}`).toBeLessThanOrEqual(80);
        expect(l, name).not.toMatch(/[;–—`]|\bdata\.|\bhuman\.|\bthe person\b/u);
        if (l.trim() === "rightnow whoami --json") {
          expect(["check", "prepare", "optimize", "run", "runs", "logs", "stop", "withdraw", "place", "kit pull", "kit pack", "deploy", "profile save"]).toContain(name);
          expect(lines.some((row) => row.trimStart().startsWith("--workspace-id ID ")), name).toBe(true);
        } else if (name === "withdraw" && l.includes("--json") && l !== json) {
          expect(l).toContain("Agents, pipes and --json only return the run page.");
        } else if ((name === "kit serve" || name === "kit rollback") && l.includes("--json") && l !== json) {
          expect(l.includes("replace --json") || l.trim() === "rightnow " + name + " --json --model MODEL_DIR KIT_DIR", l).toBe(true);
          expect(lines.at(-1)?.trim()).toBe("rightnow " + name + " --json --model MODEL_DIR KIT_DIR");
        } else if (!l.startsWith("  --json ")) expect(l, name).not.toContain("--json");
      }
    }
  });

  test("login's options read as whole sentences, and the first screen's guide line starts with what it does", () => {
    const lines = run("help", "login", "--all").out.trimEnd().split("\n");
    const at = lines.indexOf("Options:");
    const options = lines.slice(at + 1, lines.indexOf("", at));
    expect(options.some((l) => l.startsWith("  --request "))).toBe(true);
    // No row stops in the middle of a sentence: each ends where a sentence or a clause ends.
    for (const l of options) expect(l.trimEnd(), l).toMatch(/[.,:)]$/);
    expect(run("--help").out).toMatch(/^ {2}guide {2,}Print the prompt to paste into a coding agent\.$/m);
  });

  test("catalog help says that it is read first, and names no sign-in as the condition", () => {
    for (const args of [["catalog", "--help"], ["catalog", "--help", "--json"]]) {
      const help = run(...args);
      expect(help.code).toBe(0);
      expect(help.out).toContain("Read it first.");
      expect(help.out).toContain("ithout a sign-in it");
      expect(help.out).not.toContain("--request");
    }
  });

  test("a captured saved-run handoff discloses no entry or local name", () => {
    const args = ["run", "--resume", "sample-quiet", "--agent-config"];
    const human = run(...args, "--human");
    expect(human.out).toBe("");
    expect(human.err.trim().split("\n")).toEqual(["Print a saved run entry only in your own interactive terminal."]);
    const agent = run(...args, "--json");
    expect(JSON.parse(agent.out)).toMatchObject({ ok: false, exit: 2, error: { code: "usage" } });
    expect(agent.out + agent.err + human.err).not.toMatch(/sample-quiet|mcpServers|--run-only/);
  });

  test("a mistake's second line moves the person on, and --json keeps the agent's hint", () => {
    const typo = run("logn", "--human");
    expect(typo.code).toBe(2);
    expect(typo.err.trimEnd().split("\n")).toHaveLength(2);
    expect(typo.err).toContain("\n  Did you mean: rightnow login\n");
    const far = run("nope", "--human");
    expect(far.err).toContain("\n  Try: rightnow --help\n");
    const kit = run("kit", "--human");
    expect(kit.err).toContain("\n  Commands: pull, status, check, warm, verify, serve, rollback, manifest, pack\n  Try: rightnow kit --help\n");
    expect(run("kit", "pul", "--human").err).toContain("\n  Did you mean: rightnow kit pull\n");
    // A command named through help with no page there points at its own help, never at itself.
    expect(run("help", "run", "extra", "--human").err).toContain("\n  Try: rightnow run --help\n");
    // help mcp and help help have a page: the very help mcp --help and --help print.
    expect(run("help", "mcp", "--human").out).toBe(run("mcp", "--help").out);
    expect(run("help", "help", "--human").out).toBe(run("--help").out);
    const flag = run("version", "--short", "--human");
    expect(flag.err).toContain("\n  This command takes no flags.\n  Try: rightnow version --help\n");
    expect(run("doctor", "--gpu", "b200", "--human").err).toContain("\n  Flags: --for, --kit-dir, --network, --report, --out\n  Try: rightnow doctor --help\n");
    // The agent's hints are the same as before, word for word, with the command meant named first when there is one.
    expect(JSON.parse(run("logn", "--json").out).error.hint).toBe("Did you mean `rightnow login`? Run `rightnow --help` for the list.");
    expect(JSON.parse(run("version", "--short", "--json").out).error.hint).toBe("This command takes no flags but --json.");
    expect(JSON.parse(run("kit", "--json").out).error.hint).toBe(
      "The kit commands: rightnow kit pull, rightnow kit status, rightnow kit check, rightnow kit manifest, rightnow kit warm, rightnow kit serve, rightnow kit verify, rightnow kit rollback, rightnow kit pack. Help on one: rightnow kit pull --help",
    );
    expect(JSON.parse(run("logn", "--json").out).error).not.toHaveProperty("person");
  });

  test("MCP help describes the flags even when the configuration flag is present", () => {
    expect(run("mcp", "--config", "--help")).toEqual(run("mcp", "--help"));
    for (const restriction of ["--version-only", "--plan-only", "--read-only"]) {
      expect(run("-h", "mcp", "--config=true", restriction, "--json")).toEqual(run("mcp", restriction, "--help", "--json"));
    }
    expect(run("mcp", "--config", "--help=0")).toEqual(run("mcp", "--config"));
    for (const args of [["--help=maybe", "--config"], ["--help", "--config=maybe"]]) {
      const result = run("mcp", ...args, "--json");
      expect(result.code).toBe(2);
      expect(JSON.parse(result.out).error.code).toBe("usage");
    }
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
    // An entry that starts whatever PATH finds first names the copy that printed it, so another one is noticed.
    const copy = { printed_by: { version: VERSION, path: expect.any(String) }, note: expect.stringContaining("starts the rightnow that comes first on PATH") };
    expect(r.err).toContain("It was printed by " + VERSION);
    const j = run("mcp", "--config", "--json");
    expect(JSON.parse(j.out)).toEqual({ ok: true, command: "mcp", schema: RESULT_SCHEMA, exit: 0, data: { mcpServers: { rightnow: entry }, ...copy } });
    const version = { ...entry, args: [...entry.args, "--version-only"] };
    for (const args of [["mcp", "--version-only", "--config"], ["--version-only", "mcp", "--config=true"]]) {
      expect(JSON.parse(run(...args).out)).toEqual({ mcpServers: { rightnow: version } });
      expect(JSON.parse(run(...args, "--json").out).data).toEqual({ mcpServers: { rightnow: version }, ...copy });
    }
    // The longer list is the same entry with one more word.
    expect(JSON.parse(run("mcp", "--all", "--config").out)).toEqual({ mcpServers: { rightnow: { ...entry, args: [...entry.args, "--all"] } } });
  });

  test("mcp --all conflicts with version, plan and read restrictions in either order", () => {
    for (const other of ["--version-only", "--plan-only", "--read-only"]) for (const both of [["--all", other], [other, "--all"]]) {
      const result = run("mcp", ...both, "--config", "--json");
      expect([both, result.code, JSON.parse(result.out).error.code]).toEqual([both, 2, "usage"]);
    }
  });

  test("mcp --config refuses invalid mode values and incomplete flag names", () => {
    for (const invalid of ["--all=false", "--version-only=false", "--version-only=0", "--version-only=maybe", "--version-onl"]) {
      const result = run("mcp", invalid, "--config", "--json");
      expect(result.code).toBe(2);
      expect(JSON.parse(result.out).error.code).toBe("usage");
    }
  });

  test("mcp help describes the same setup and modes with --all, -h and --help", () => {
    expect(run("mcp", "--all", "--help").out).toBe(run("mcp", "--help").out);
    const h = run("help", "mcp", "--all");
    expect(h.code).toBe(0);
    // The same Usage, Options and Example shape as every command's help, within 80 columns.
    expect(h.out.trimEnd().split("\n")).toEqual([
      "Usage: rightnow mcp [OPTIONS]",
      "",
      "  Serve CLI tools over MCP.",
      "  Your host starts it over stdio. One reply lists tools from check to kit.",
      "  Find guide steps in host resources.",
      "  Prompts include rightnow_plan, rightnow_continue and rightnow_review_kit.",
      "  Choosing a prompt grants no permission to act.",
      "  Multiple installs? Use this CLI's full path in place of rightnow.",
      "",
      "If the list is cut off, find a guide topic offline.",
      "  rightnow guide --help --human",
      "",
      "Preview Codex without signing in. The default allows only a version check.",
      "  rightnow setup agent --target codex",
      "",
      "Plan locally in Codex. Codex may retain typed settings.",
      "  rightnow setup agent --target codex --plan-only",
      "",
      "Options:",
      "  --config           Print the host entry and exit without starting a server. It",
      "                     uses this CLI's full path, or rightnow for npm (via cmd on",
      "                     Windows). With --human, read mcpServers at the top level.",
      "                     For --json or automatic JSON, read data.mcpServers. Codex",
      "                     config.toml needs TOML. Never paste JSON there.",
      "  --all              List all tools, including logs, kit steps and traces. By",
      "                     default, only read-only calls work for unlisted tools.",
      "  --version-only     Offer only rightnow_version. Use it to check the connection",
      "                     without signing in.",
      "  --plan-only        Offer only rightnow_version and rightnow_check_preview. No",
      "                     sign-in, file or GPU lookup. In Codex, keep --plan-only in",
      "                     args and only these tools in enabled_tools.",
      "  --read-only        Use the current sign-in to read runs and kits. No sign-in,",
      "                     orders, downloads, measurements, starts or changes.",
      "  --run-only RUN_ID  Read one run with your sign-in. See --run-only --help for",
      "                     workspace requirements and checks.",
      "  --json             One JSON document on stdout, for agents.",
      "  -h, --help         Show this message and exit.",
      "",
      "Example:",
      "  rightnow mcp --config --human",
    ]);
    expect(run("mcp", "-h").out).toBe(run("mcp", "--help").out);
    // --json keeps its own document, word for word.
    expect(JSON.parse(run("help", "mcp", "--all", "--json").out)).toEqual({
      ok: true,
      command: "mcp",
      schema: RESULT_SCHEMA,
      exit: 0,
      data: {
        name: "mcp",
        summary: "Serve CLI tools over MCP (stdio). The default list covers checks through kits. Use --all for all tools. Both include guide steps and prompts for plans, runs and saved kit results.",
        flags: [
          { name: "config", description: "Print the host entry and exit without starting a server. It uses this CLI's full path, or rightnow for npm (via cmd on Windows). With --human, read mcpServers at the top level. For --json or automatic JSON, read data.mcpServers. Codex config.toml needs TOML. Never paste JSON there." },
          { name: "all", description: "List all tools, including logs, kit steps and traces. By default, only read-only calls work for unlisted tools." },
          { name: "version-only", description: "Offer only rightnow_version. Use it to check the connection without signing in." },
          { name: "plan-only", description: "Offer only rightnow_version and rightnow_check_preview. No sign-in, file or GPU lookup. In Codex, keep --plan-only in args and only these tools in enabled_tools." },
          { name: "read-only", description: "Use the current sign-in to read runs and kits. No sign-in, orders, downloads, measurements, starts or changes." },
          { name: "run-only", description: expect.stringContaining("rightnow_run_status") },
          ...["workspace", "workspace-id", "revision", "run-model-sha256", "run-page-sha256", "run-settings"].map(name =>
            ({ name, description: expect.stringContaining("--run-only") })),
        ],
      },
    });
  });

  test("an unknown command exits 2 with a JSON error", () => {
    const r = run("deploy", "--json");
    expect(r.code).toBe(2);
    expect(JSON.parse(r.out).error.code).toBe("usage");
  });

  test("trace upload is gone: it answers as any word that is not a trace command does", () => {
    const answer = (...args: string[]) => {
      const json = run("trace", ...args, "--json");
      expect(json.code, args.join(" ")).toBe(2);
      const human = run("trace", ...args);
      expect(human.code, args.join(" ")).toBe(2);
      return { error: JSON.parse(json.out).error, err: human.err };
    };
    const upload = answer("upload", "x");
    expect(upload.error).toMatchObject({ code: "usage", message: '"upload" is not a trace command.', retry_safe: false });
    expect(upload.error.hint).not.toContain("trace upload");
    const other = answer("nope", "x");
    expect(JSON.parse(JSON.stringify(upload).replaceAll("upload", "nope"))).toEqual(other);
    // Its old flags change nothing: no file is opened and no sign-in is asked for.
    expect(answer("upload", "x", "--run", "run_abc123", "--dry-run").error).toEqual(upload.error);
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
    const check = run("trace", "check", "t.json", "--json");
    expect(check.code).toBe(0);
    const digest = JSON.parse(check.out).data.sha256;
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    const show = run("trace", "show", "t.json", "--rows", "1");
    expect(show.code).toBe(0);
    expect(show.out).toContain("Showing the first 1 of 2 rows.");
    expect(show.out).toContain("Trace preview. Nothing was sent.");
    expect(show.out).toContain("No prompts or model outputs.");
    expect(show.out).toContain("Trace SHA256\n" + digest);
    expect(show.out).not.toContain("hidden");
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
    // The tool that sent a trace is gone, and a host that still remembers it hears so.
    expect((toolList() as any[]).some((t) => t.name === "rightnow_trace_upload")).toBe(false);
    const upload = (await handle({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "rightnow_trace_upload", arguments: { file: join(dir, "t.json"), run: "run_abc123" } } })) as any;
    expect(upload).toEqual({ jsonrpc: "2.0", id: 6, error: { code: -32602, message: expect.stringMatching(/^Unknown tool rightnow_trace_upload\. The nearest are .*rightnow_trace_check/) } });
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
