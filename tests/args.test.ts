import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "../src/core/args.ts";
import type { CliError } from "../src/core/errors.ts";
import { candidatesOf, oneJobAsk } from "../src/one-job.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * How the command line is read, as the binary reads it (src/main.ts) against the local stand-in of the API: what follows
 * `--`, the global flags, the command word, a mistyped command in an agent's shell, `--gpu kind:N` and `--yours-today`.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const TOKEN = "at_" + "a1r2g3s4".repeat(6);
let dir = "";
let api: Fake;
let env: Record<string, string>;

interface Doc {
  ok: boolean;
  command: string;
  data?: Record<string, unknown>;
  error?: { code: string; message: string; hint: string | null; data?: Record<string, unknown> };
}

/** The command as a script runs it: no terminal, stdin closed. A command still running after `ms` is killed (code null). */
async function cli(args: string[], extra: Record<string, string> = {}, ms = 20_000) {
  const p = Bun.spawn(["bun", "--no-env-file", MAIN, ...args], { cwd: dir, env: { ...process.env, ...env, ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => p.kill(), ms);
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  await p.exited;
  clearTimeout(timer);
  const code = p.signalCode === null ? p.exitCode : null;
  let doc: Doc | null = null;
  try {
    doc = JSON.parse(out.trim()) as Doc;
  } catch {
    doc = null;
  }
  return { code, out, err, doc };
}

const signedIn = { RIGHTNOW_TOKEN: TOKEN };
const workspace = ["--workspace", "acme", "--workspace-id", "ws_test01"];

/** A bench file as rightnow bench --out writes it, with `pad` spaces after its last brace. */
function benchFile(name: string, pad = 0): string {
  const path = join(dir, name);
  const loads = [{ concurrency: 8, tok_s_per_user: { p50: 40 }, ms_per_token: { p50: 25, p90: 30, p99: 35 }, ttft_ms: { p50: 200, p90: 250, p99: 300 }, throughput_tok_s: 320 }];
  writeFileSync(path, JSON.stringify({ schema: "rightnow-bench.v1", started_utc: "2026-12-01T00:00:00Z", loads }) + " ".repeat(pad));
  return path;
}

beforeAll(() => {
  const tmp = join(import.meta.dir, "../tmp");
  mkdirSync(tmp, { recursive: true });
  dir = mkdtempSync(join(tmp, "args-"));
  api = fakeApi();
  api.meSlug = "acme";
  api.tokens.add(TOKEN);
  env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "", RIGHTNOW_NO_BROWSER: "1" };
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("words after --", () => {
  test("a flag after -- never changes what an order does: it is refused, and nothing is ordered", async () => {
    api.orders.length = 0;
    const r = await cli(["optimize", "org/model-7B", "--gpu", "b200", "--count", "1", "--json", "--", "--workspace", "globex"], signedIn);
    expect(r.code).toBe(2);
    expect(r.doc?.error?.code).toBe("usage");
    // The words after -- are never quoted back.
    expect(r.out + r.err).not.toContain("globex");
    expect(api.orders).toEqual([]);
  });

  test("--help after -- shows no help and runs nothing: stop and version refuse it at once", async () => {
    const stop = await cli(["stop", "run_wait01", "--json", "--", "--help"], signedIn);
    expect(stop.code).toBe(2);
    expect(stop.doc?.error?.code).toBe("usage");
    const version = await cli(["version", "--", "--help"]);
    expect(version.code).toBe(2);
    expect(version.err).toContain("rightnow version reads nothing after --.");
  });

  test("a bound after -- is refused, never waited past: run --wait ends at once", async () => {
    const started = Date.now();
    const r = await cli(["run", "run_wait01", "--wait", "--json", "--", "--timeout", "3"], signedIn);
    expect(r.code).toBe(2);
    expect(r.doc?.error?.code).toBe("usage");
    expect(Date.now() - started).toBeLessThan(15_000);
  });

  test("--json and --human after -- are not read: the answer stays in the form asked before it", async () => {
    const r = await cli(["version", "--", "--json"]);
    expect(r.code).toBe(2);
    expect(r.doc).toBeNull();
    expect(r.err).toContain("rightnow version reads nothing after --.");
    const human = await cli(["version", "--json", "--", "--human"]);
    expect(human.code).toBe(2);
    expect(human.doc?.error?.code).toBe("usage");
  });

  test("what follows -- is never a command or a group's help: a line with no command before -- is refused", async () => {
    const none = await cli(["--json", "--", "stop", "run_wait01"], signedIn);
    expect(none.code).toBe(2);
    expect(none.doc?.error?.code).toBe("usage");
    expect(none.doc?.error?.message).toBe("rightnow reads nothing after --.");
    expect(none.out).not.toContain("run_wait01");
    const group = await cli(["kit", "--json", "--", "--help"]);
    expect(group.code).toBe(2);
    expect(group.doc?.error?.message).toBe("rightnow kit needs one more word.");
    const help = await cli(["help", "runs", "--json", "--", "--bogus"]);
    expect(help.code).toBe(2);
    expect(help.doc?.error?.message).toBe("rightnow help reads nothing after --.");
    expect(help.out).not.toContain("bogus");
  });

  test("kit serve still hands what follows -- to the engine: no usage refusal for it", async () => {
    mkdirSync(join(dir, "not-a-kit"), { recursive: true });
    const r = await cli(["kit", "serve", join(dir, "not-a-kit"), "--json", "--", "--port", "8001"]);
    expect(r.doc?.error?.code).toBe("kit_not_found");
  });
});

describe("the global flags, help, --version and mcp", () => {
  test("--json=true asks for JSON as --json does; any other value is refused", async () => {
    const yes = await cli(["version", "--json=true"]);
    expect(yes.code).toBe(0);
    expect(yes.doc).toMatchObject({ ok: true, command: "version" });
    const bad = await cli(["version", "--json=maybe"]);
    expect(bad.code).toBe(2);
    expect(bad.doc?.error?.message).toBe("--json takes no value.");
  });

  test("--version and help refuse a flag they do not read", async () => {
    expect((await cli(["--version", "--bogus"])).code).toBe(2);
    expect((await cli(["help", "runs", "--bogus"])).code).toBe(2);
    expect((await cli(["help", "runs"])).code).toBe(0);
    expect((await cli(["--version"])).code).toBe(0);
  });

  test("help mcp answers as mcp --help does, and help help as --help does", async () => {
    const mcp = await cli(["help", "mcp"]);
    expect(mcp.code).toBe(0);
    expect(mcp.out).toBe((await cli(["mcp", "--help"])).out);
    const help = await cli(["help", "help"]);
    expect(help.code).toBe(0);
    expect(help.out).toBe((await cli(["--help"])).out);
  });

  test("mcp reads its flags as every command does: --config=true prints the entry, a typo or a stray word starts no server", async () => {
    const entry = await cli(["mcp", "--config=true"]);
    expect(entry.code).toBe(0);
    expect(JSON.parse(entry.out)).toHaveProperty("mcpServers.rightnow");
    expect(entry.out).toBe((await cli(["mcp", "--config"])).out);
    for (const args of [["mcp", "--config=yes", "--json"], ["mcp", "--typo", "--json"], ["mcp", "word", "--json"], ["mcp", "--json", "--", "x"]]) {
      const r = await cli(args, {}, 10_000);
      expect(r.code, args.join(" ")).toBe(2);
      expect(r.doc?.error?.code, args.join(" ")).toBe("usage");
    }
  });

  test("a flag and its value before the command word are read as such: --gpu b200 check runs the check", async () => {
    api.checks.length = 0;
    const args = ["--gpu", "b200", "check", "org/model-7B", "--count", "1", "--ours", "--json"];
    // Model a local script even when Bun itself is running inside CI.
    const unscoped = await cli(args, { ...signedIn, CI: "false" });
    expect(unscoped.code).toBe(3);
    expect(unscoped.doc?.error?.code).toBe("workspace_confirmation_required");
    // A person reads the whole command they typed, with the workspace named, never two loose flags.
    const person = await cli([...args.slice(0, -1), "--human"], { ...signedIn, CI: "false" });
    expect(person.err + person.out).toMatch(/\n +rightnow check org\/model-7B --gpu b200 --count 1 --ours --workspace-id \S+/);
    expect(api.checks).toEqual([]);
    const r = await cli([...args, ...workspace], signedIn);
    expect(r.doc?.command).toBe("check");
    expect(r.code).toBe(0);
    expect(api.checks).toHaveLength(1);
  });

  test("a flag name given twice is never quoted back whole", async () => {
    const name = `--${"a".repeat(300)}`;
    const r = await cli(["version", name, name, "--json"]);
    expect(r.code).toBe(2);
    expect(r.out).not.toContain("a".repeat(300));
  });
});

describe("a mistyped command", () => {
  test("in an agent's shell the close match is in the hint and in error.data.did_you_mean", async () => {
    const agent = { CLAUDECODE: "1" };
    const logs = await cli(["lgos"], agent);
    expect(logs.code).toBe(2);
    expect(logs.doc?.command).toBe("help");
    expect(logs.doc?.error?.hint).toContain("rightnow logs");
    expect(logs.doc?.error?.data).toEqual({ did_you_mean: "logs" });
    expect((await cli(["stpo"], agent)).doc?.error?.data).toEqual({ did_you_mean: "stop" });
    expect((await cli(["kit", "pul"], agent)).doc?.error?.data).toEqual({ did_you_mean: "kit pull" });
    // A word another CLI uses for one of ours names ours.
    expect((await cli(["ls"], agent)).doc?.error?.data).toEqual({ did_you_mean: "runs" });
    // Nothing close: no guess.
    const far = await cli(["zzzzzz"], agent);
    expect(far.doc?.error?.data).toBeUndefined();
    expect(far.doc?.error?.hint).toBe("Run `rightnow --help` for the list.");
  });
});

describe("--gpu kind:N", () => {
  test("N is read as --count is: whole digits, 1 to 64", () => {
    for (const bad of ["b200:0x10", "b200:1e1", "b200:0b11", "b200:+2", "b200:2.0", "b200:0", "b200:65", "b200: 2", "b200:"]) {
      expect(() => candidatesOf(bad, undefined), bad).toThrow("whole number from 1 to 64");
    }
    expect(() => candidatesOf("sample:2,other", undefined)).toThrow("Each GPU type needs a count");
    expect(candidatesOf("b200:2,h200:8", undefined)).toEqual([{ gpu_kind: "b200", gpu_count: 2 }, { gpu_kind: "h200", gpu_count: 8 }]);
    expect(candidatesOf("b200,h200", 4)).toEqual([{ gpu_kind: "b200", gpu_count: 4 }, { gpu_kind: "h200", gpu_count: 4 }]);
  });

  test("a third field is refused, and so is --count beside kind:N", () => {
    expect(() => candidatesOf("b200:2:64", undefined)).toThrow("kind:N");
    expect(() => candidatesOf("b200:2", 8)).toThrow("not both");
    expect(() => candidatesOf("b200,h200:2", 8)).toThrow("not both");
  });

  test("a refused --gpu names no GPU that the person did not type, and says where the names stand", () => {
    for (const [typed, count] of [["sample gpu!", undefined], ["a".repeat(40), 1], ["sample:1:2", undefined], ["sample:2", 8], ["sample,other", undefined], ["a,b,c,d,e,f,g,h,i,j", 1]] as const) {
      let no: CliError | undefined;
      try { candidatesOf(typed, count); } catch (e) { no = e as CliError; }
      const says = `${no?.message} ${no?.hint ?? ""}`;
      // A GPU's name is letters with a number of two digits or more. None stands in a sentence of ours.
      expect(says, typed).not.toMatch(/\b[a-z]+_?\d{2,}/i);
      expect(says, typed).toMatch(/rightnow catalog|KIND/);
    }
  });

  test("--today-gpu keeps its own kind:N beside --count, which is --gpu's: check's next line runs as it reads", () => {
    const ask = oneJobAsk(parse(["--today-gpu", "h100:2", "--yours-today", benchFile("today.json")]), "b200", 4, "vllm", "0.11.0");
    expect(ask.candidates).toEqual([{ gpu_kind: "b200", gpu_count: 4 }]);
    expect(ask.todayGpu).toEqual({ gpu_kind: "h100", gpu_count: 2 });
  });

  test("a count read wrong is refused before anything is asked", async () => {
    api.checks.length = 0;
    for (const gpu of ["b200:0x10", "b200:1e1", "b200:2:64"]) {
      const r = await cli(["check", "org/model-7B", "--gpu", gpu, "--json"], signedIn);
      expect(r.code, gpu).toBe(2);
      expect(r.doc?.error?.code, gpu).toBe("usage");
    }
    const both = await cli(["check", "org/model-7B", "--gpu", "b200:2", "--count", "8", "--json"], signedIn);
    expect(both.code).toBe(2);
    expect(api.checks).toEqual([]);
  });
});

describe("a comma list PowerShell hands on as one word", () => {
  test("pairs with their own counts read back, and a device name is never two GPU types", () => {
    const pair = [{ gpu_kind: "b200", gpu_count: 1 }, { gpu_kind: "h200", gpu_count: 2 }];
    for (const value of ["b200:1,h200:2", "b200:1 h200:2", " b200:1  h200:2 ", "b200:1, h200:2"]) expect(candidatesOf(value, undefined), value).toEqual(pair);
    expect(() => candidatesOf("b200 h200", 1)).toThrow(expect.objectContaining({ code: "usage", hint: expect.stringContaining("rightnow catalog") }));
    // One card in several words is one card, in the shape of this machine's own.
    for (const [value, gpu_kind] of [["NVIDIA B200", "b200"], ["h100 sxm", "h100-sxm"]] as const) expect(candidatesOf(value, 1), value).toEqual([{ gpu_kind, gpu_count: 1 }]);
    expect(() => candidatesOf("b200:1,,h200:2", undefined)).toThrow("Empty GPU choice.");
  });
});

describe("--yours-today", () => {
  test("a path that is no plain file (a console, a pipe) is refused at once, never read", async () => {
    let path = "CON";
    if (process.platform !== "win32") {
      path = join(dir, "fifo");
      expect(Bun.spawnSync(["mkfifo", path]).exitCode).toBe(0);
    }
    api.checks.length = 0;
    const r = await cli(["check", "org/model-7B", "--gpu", "b200", "--count", "1", "--yours-today", path, "--today-engine", "vllm", "--today-engine-version", "0.11.0", "--json"], signedIn, 15_000);
    expect(r.code).toBe(2);
    expect(r.doc?.error?.code).toBe("usage");
    expect(api.checks).toEqual([]);
  });

  test("a file larger than any bench file is refused before it is read", async () => {
    api.checks.length = 0;
    const check = ["check", "org/model-7B", "--gpu", "b200", "--count", "1", "--ours", ...workspace,
      "--today-engine", "vllm", "--today-engine-version", "0.11.0", "--json", "--yours-today"];
    const small = await cli([...check, benchFile("small.json")], signedIn);
    expect(small.code).toBe(0);
    // Without the numbers first, and with them once RightNow said that this model writes text.
    expect(api.checks.map(c => "yours_today" in (c as object))).toEqual([false, true]);
    const big = await cli([...check, benchFile("big.json", 2 * 1024 * 1024)], signedIn);
    expect(big.code).toBe(2);
    expect(big.doc?.error?.code).toBe("usage");
    expect(api.checks).toHaveLength(2);
  });
});
