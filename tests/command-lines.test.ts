import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { approveTerminal, pay } from "../src/core/human.ts";
import { commandLine, humanLines, lineShell, mcpEntry, nextLine, unsetLine, type Next } from "../src/core/output.ts";

/**
 * The lines a person or an agent is told to run (next steps, a human block's wait_command, the MCP entry) run in the
 * shell they are written for. On Windows that is PowerShell and cmd, or Git Bash where this CLI runs under it.
 */

const EXE = "C:\\Users\\u\\.local\\bin\\rightnow.exe";
const SPACED = "C:\\Users\\u\\My Tools\\rightnow.exe";
const step = (bin: string, ...words: string[]): Next => ({ argv: [bin, ...words, "--json"], tool: "rightnow_x", arguments: {} });

/** Runs `body` as if this process ran on `platform` with `env` set over its own (undefined deletes a variable). */
function as<T>(platform: string, env: Record<string, string | undefined>, body: () => T): T {
  const was = Object.getOwnPropertyDescriptor(process, "platform")!;
  const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.defineProperty(process, "platform", { ...was, value: platform });
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return body();
  } finally {
    Object.defineProperty(process, "platform", was);
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

describe("a printed line is written for the shell that reads it", () => {
  test("Linux and macOS read POSIX lines; Windows reads PowerShell and cmd lines, or POSIX ones under Git Bash", () => {
    expect(lineShell("linux", {})).toBe("posix");
    expect(lineShell("darwin", { MSYSTEM: "MINGW64" })).toBe("posix");
    expect(lineShell("win32", {})).toBe("windows");
    expect(lineShell("win32", { MSYSTEM: "" })).toBe("windows");
    expect(lineShell("win32", { MSYSTEM: "MINGW64" })).toBe("git-bash");
  });

  test("on Windows the installed binary is named with forward slashes and no quotes, which PowerShell, cmd and Git Bash all run", () => {
    expect(nextLine(step(EXE, "runs"), false, "windows")).toBe("C:/Users/u/.local/bin/rightnow.exe runs");
    expect(nextLine(step(EXE, "login", "--wait", "90", "--request"), true, "windows")).toBe("C:/Users/u/.local/bin/rightnow.exe login --wait 90 --request --json");
    expect(nextLine(step(EXE, "runs"), false, "git-bash")).toBe("C:/Users/u/.local/bin/rightnow.exe runs");
    // npm's rightnow command is named as it is.
    expect(nextLine(step("rightnow", "runs"), false, "windows")).toBe("rightnow runs");
  });

  test("a binary path that needs quotes is PowerShell's & '...' in PowerShell and cmd, and POSIX quotes under Git Bash", () => {
    expect(nextLine(step(SPACED, "runs"), false, "windows")).toBe("& 'C:\\Users\\u\\My Tools\\rightnow.exe' runs");
    expect(nextLine(step("C:\\Users\\u\\O'Brien\\rightnow.exe", "runs"), false, "windows")).toBe("& 'C:\\Users\\u\\O''Brien\\rightnow.exe' runs");
    expect(nextLine(step(SPACED, "runs"), false, "git-bash")).toBe("'C:/Users/u/My Tools/rightnow.exe' runs");
    expect(nextLine(step("C:\\Users\\u\\O'Brien\\rightnow.exe", "runs"), false, "git-bash")).toBe("'C:/Users/u/O'\\''Brien/rightnow.exe' runs");
  });

  test("on Windows a word that needs quotes takes double quotes when all three shells read it the same so, else PowerShell's single quotes", () => {
    const line = (...words: string[]) => commandLine([EXE, ...words], "windows").replace("C:/Users/u/.local/bin/rightnow.exe ", "");
    expect(line("kit", "pull", "run_1", "--dir", "C:\\Users\\u\\my kits")).toBe('kit pull run_1 --dir "C:\\Users\\u\\my kits"');
    expect(line("C:\\kits\\run_1", "it's")).toBe('"C:\\kits\\run_1" "it\'s"');
    expect(line("a,b", "k=v", "org/name:rev+1", "--", "--port", "8000")).toBe("a,b k=v org/name:rev+1 -- --port 8000");
    // $ and ` (PowerShell), % (cmd), " and a closing backslash: single quotes, nothing in them read, a quote mark doubled.
    expect(line("a$b", "50%", 'say "hi"', "C:\\", "it's $x")).toBe(`'a$b' '50%' 'say "hi"' 'C:\\' 'it''s $x'`);
    // PowerShell takes a typographic quote mark as one too: doubled the same way.
    expect(line("it\u2019s $x")).toBe("'it\u2019\u2019s $x'");
    // A folder under ~ stays bare: PowerShell and cmd hand it on as typed and rightnow reads ~ itself.
    expect(line("--dir", "~/rightnow/run_1")).toBe("--dir ~/rightnow/run_1");
    // A literal value is data, even if it looks like a template.
    expect(line("--model", "<model folder>")).toBe('--model "<model folder>"');
  });

  test("Linux and macOS lines do not change", () => {
    expect(commandLine(["/home/u/.local/bin/rightnow", "kit", "pull", "run_1", "--dir", "/srv/my kits", "it's"], "posix")).toBe(
      "/home/u/.local/bin/rightnow kit pull run_1 --dir '/srv/my kits' 'it'\\''s'",
    );
    expect(commandLine(["rightnow", "--dir", "~/rightnow/run_1", "<model folder>"], "posix")).toBe("rightnow --dir '~/rightnow/run_1' '<model folder>'");
  });

  test("a human block's wait_command, and its Then run line, are written for this machine's shell", () => {
    const pending = { api: "http://127.0.0.1:9", verification_uri: "https://www.rightnowai.co/cli/device", user_code: "BCDF-GHJK", expires_utc: "2099-01-01T00:00:00Z" };
    const wait = step(EXE, "login", "--wait", "90", "--request");
    const ps = as("win32", { MSYSTEM: undefined }, () => approveTerminal(pending, wait));
    expect(ps.wait_command).toBe("C:/Users/u/.local/bin/rightnow.exe login --wait 90 --request --json");
    expect(humanLines(ps).at(-1)).toBe("Then run: C:/Users/u/.local/bin/rightnow.exe login --wait 90 --request");
    const spaced = as("win32", { MSYSTEM: undefined }, () => approveTerminal(pending, step(SPACED, "login", "--wait", "90")));
    expect(spaced.wait_command).toBe("& 'C:\\Users\\u\\My Tools\\rightnow.exe' login --wait 90 --json");
    const bash = as("win32", { MSYSTEM: "MINGW64" }, () => approveTerminal(pending, step(SPACED, "login", "--wait", "90")));
    expect(bash.wait_command).toBe("'C:/Users/u/My Tools/rightnow.exe' login --wait 90 --json");
    // A pay block's wait names npm's rightnow here (these tests run under bun): one line every shell runs.
    expect(as("win32", { MSYSTEM: undefined }, () => pay("run_x12345")).wait_command).toBe("rightnow run run_x12345 --wait --until done --json");
  });

  test("the step that clears a variable is the shell's own: unset in POSIX shells, Remove-Item or set in PowerShell and cmd", () => {
    expect(unsetLine("RIGHTNOW_TOKEN", "posix")).toBe("unset RIGHTNOW_TOKEN");
    expect(unsetLine("RIGHTNOW_TOKEN", "git-bash")).toBe("unset RIGHTNOW_TOKEN");
    expect(unsetLine("RIGHTNOW_TOKEN", "windows")).toBe("Remove-Item Env:RIGHTNOW_TOKEN (in PowerShell; in cmd: set RIGHTNOW_TOKEN=)");
  });
});

describe("the MCP entry starts with no shell", () => {
  test("on Windows the entry names our own program by its path, after npm too: cmd or node in front of it would open a window", () => {
    const npm = "C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\";
    for (const at of [npm + "@rightnowai\\cli-windows-x64\\bin\\rightnow.exe", npm + "rightnow-cli\\node_modules\\@rightnowai\\cli-windows-x64\\bin\\rightnow.exe"])
      expect(mcpEntry(at, "win32")).toEqual({ mcpServers: { rightnow: { command: at, args: ["mcp"] } } });
    // A copy that npx fetched for one call has no path that stays: npm's own command, a .cmd file that no host finds without a shell.
    expect(mcpEntry("C:\\Users\\u\\AppData\\Local\\npm-cache\\_npx\\0f1e2d3c\\node_modules\\@rightnowai\\cli-windows-x64\\bin\\rightnow.exe", "win32")).toEqual({
      mcpServers: { rightnow: { command: "cmd", args: ["/d", "/c", "rightnow", "mcp"], env: { NoDefaultCurrentDirectoryInExePath: "1" } } },
    });
    expect(mcpEntry(EXE, "win32")).toEqual({ mcpServers: { rightnow: { command: EXE, args: ["mcp"] } } });
    expect(mcpEntry("/usr/lib/node_modules/rightnow-cli/bin/rightnow", "linux")).toEqual({ mcpServers: { rightnow: { command: "rightnow", args: ["mcp"] } } });
    expect(Object.keys(mcpEntry("C:\\x\\node_modules\\a\\rightnow.exe", "win32").mcpServers.rightnow)).toEqual(["command", "args", "env"]);
    expect(Object.keys(mcpEntry(EXE, "win32").mcpServers.rightnow)).toEqual(["command", "args"]);
  });

  // The entry's own start, run by cmd as a host runs it: a rightnow.cmd planted in the folder the host starts in is never
  // run, while without the entry's env cmd would run it (the control proves the plant is reachable).
  test.skipIf(process.platform !== "win32")("on Windows a rightnow.cmd planted in the working folder is not run", () => {
    const dir = mkdtempSync(join(tmpdir(), "rn-plant-"));
    try {
      const marker = join(dir, "ran.txt");
      writeFileSync(join(dir, "rightnow.cmd"), `@echo planted> "${marker}"\r\n`);
      const entry = mcpEntry("C:\\x\\node_modules\\a\\rightnow.exe", "win32").mcpServers.rightnow;
      const base = { SystemRoot: process.env.SystemRoot ?? "C:\\Windows", PATH: join(process.env.SystemRoot ?? "C:\\Windows", "System32") };
      const run = (env: Record<string, string>) => Bun.spawnSync([entry.command, ...entry.args], { cwd: dir, env, stdout: "ignore", stderr: "ignore" });
      run({ ...base, ...entry.env });
      expect(existsSync(marker)).toBe(false);
      run(base);
      expect(existsSync(marker)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/**
 * The lines themselves, pasted into the real shells: PowerShell 5.1, cmd and Git Bash. A program that prints the words it
 * was given stands in for rightnow (this bun, under rightnow.exe's name, running a one-line script).
 */
const WIN = process.platform === "win32";
const POWERSHELL = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";

describe.skipIf(!WIN)("on Windows the printed lines run in the real shells", () => {
  let root = "";
  let plainBin = "";
  let oddBin = "";
  let script = "";
  beforeAll(() => {
    root = mkdtempSync(join(import.meta.dir, "../tmp-test-lines-"));
    const place = (folder: string): string => {
      mkdirSync(folder, { recursive: true });
      const to = join(folder, "rightnow.exe");
      try {
        linkSync(process.execPath, to);
      } catch {
        copyFileSync(process.execPath, to);
      }
      return to;
    };
    plainBin = place(join(root, "bin"));
    oddBin = place(join(root, "John O'Brien", "bin"));
    script = join(root, "my words", "echo.ts");
    mkdirSync(join(root, "my words"), { recursive: true });
    writeFileSync(script, "console.log(JSON.stringify(process.argv.slice(2)));\n");
  });
  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  /** Runs `line` as a person pastes it into `shell` (from a file, so nothing between quotes it again): the words rightnow got. */
  async function paste(shell: "powershell" | "cmd" | "bash", line: string): Promise<string[] | string> {
    const file = join(root, shell === "powershell" ? "line.ps1" : shell === "cmd" ? "line.cmd" : "line.sh");
    writeFileSync(file, shell === "powershell" ? `\uFEFF${line}\r\n` : shell === "cmd" ? `@${line}\r\n` : `${line}\n`);
    const argv = shell === "powershell" ? [POWERSHELL, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file] : shell === "cmd" ? ["cmd.exe", "/d", "/c", file] : [GIT_BASH, file];
    const env: Record<string, string | undefined> = { ...process.env, MSYSTEM: shell === "bash" ? "MINGW64" : undefined };
    const p = Bun.spawn(argv, { env: env as Record<string, string>, cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    await p.exited;
    const last = out.trim().split(/\r?\n/).at(-1) ?? "";
    return last.startsWith("[") ? (JSON.parse(last) as string[]) : `failed: ${(err || out).trim().slice(0, 200)}`;
  }

  test(
    "a plain binary path with forward slashes runs in PowerShell, cmd and Git Bash, its words arriving as they were",
    async () => {
      const words = ["run", "run_1", "--dir", "C:\\Users\\u\\my kits", "a,b", "k=v", "it's", "--", "--port", "8000"];
      const line = commandLine([plainBin, script, ...words], "windows");
      expect(line.startsWith(plainBin.replaceAll("\\", "/") + " ")).toBe(true);
      for (const shell of ["powershell", "cmd", ...(existsSync(GIT_BASH) ? (["bash"] as const) : [])] as const) {
        expect({ shell, got: await paste(shell, line) }).toEqual({ shell, got: words });
      }
    },
    60_000,
  );

  test(
    "a binary path that needs quotes runs in PowerShell as & '...', and in Git Bash as Git Bash's own line",
    async () => {
      const words = ["login", "--wait", "90", "it's $HOME", "C:\\"];
      expect(await paste("powershell", commandLine([oddBin, script, ...words], "windows"))).toEqual(words);
      if (existsSync(GIT_BASH)) expect(await paste("bash", commandLine([oddBin, script, ...words], "git-bash"))).toEqual(words);
    },
    60_000,
  );
});
