import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { find } from "../src/commands.ts";
import { parse } from "../src/core/args.ts";
import { CliError } from "../src/core/errors.ts";
import { emit, emitError, errorBody, nextLine, shellQuote, type Io, type Result } from "../src/core/output.ts";
import { ERRORS } from "../src/core/codes.ts";
import { toError } from "../src/api/client.ts";
import { marks } from "../src/core/style.ts";
import { deploy as deployOn, type DeploySteps } from "../src/kit/deploy.ts";
import { REAL_SYSTEM, type StartSystem } from "../src/kit/deploy-start.ts";
import { writeHome } from "../src/kit/home.ts";
import { unreadHint } from "../src/kit/local.ts";
import { MANIFEST_FILE } from "../src/kit/pull.ts";
import { argvOf, toolList } from "../src/mcp.ts";

// `rightnow deploy RUN`, part 1: one line run again until the kit is ready, never starting a server. Each step is the
// kit command's own code in the CLI; here they are stand-ins, so every case is read on its own.

const RUN = "run_deploy01";
const io: Io = { out: () => {}, err: () => {}, json: true };
const root = mkdtempSync(join(import.meta.dir, "../tmp-test-deploy-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const ok = (data: Record<string, unknown>): Result => ({ command: "x", data, text: "" });
const notRun = () => new CliError("verify_not_run", "No verify result is kept for this kit yet.", "not_found", "Run the verify first.");
const m = marks();
const textLines = (r: Result) => r.text!.split(String.fromCharCode(10));
/** A Linux machine with a GPU, as deploy reads it: every case below runs as on the machine with the GPUs, wherever it runs. The
 * GPU's presence is said, never read from the real file system (these run on a laptop too); the Linux case without one has its own test. */
const LINUX: StartSystem = { ...REAL_SYSTEM, platform: "linux", gpuPresent: () => true };
const deploy = (o: Parameters<typeof deployOn>[0], s: DeploySteps, sys: StartSystem = LINUX) => deployOn(o, s, sys);

function steps(over: Partial<DeploySteps> & { verify?: "none" | "running" | "verified" | "regressed" } = {}) {
  const calls: string[] = [];
  const base: DeploySteps = {
    pull: async () => { calls.push("pull"); return ok({ home: null, kit_dir: join(root, "pulled") }); },
    check: async () => { calls.push("check"); return ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: true }); },
    warm: async () => { calls.push("warm"); return ok({ warmed: true }); },
    verifyLast: async () => {
      calls.push("verifyLast");
      const v = over.verify ?? "none";
      if (v === "none") throw notRun();
      if (v === "running") return ok({ state: "running" });
      return ok({ program: { verdict: v === "verified" ? "verified" : "below_our_measure" } });
    },
    verifyStart: async () => { calls.push("verifyStart"); return ok({ state: "running" }); },
    line: async (name) => {
      calls.push(`line:${name}`);
      return ok(name === "serve"
        ? { line: "rightnow kit serve /k --model /models/m --run", port: 8001, health_url: "http://127.0.0.1:8001/health" }
        : { line: "rightnow kit rollback /k --model /models/m --run" });
    },
  };
  return { calls, steps: { ...base, ...over } as DeploySteps };
}

/** A kit folder given with --dir itself (its signed list names the run): it is never pulled into. */
function kitFolder(name: string, run = RUN): string {
  const d = join(root, name);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, MANIFEST_FILE), JSON.stringify({ run_id: run }));
  return d;
}

/** A kit home as kit pull leaves it: rightnow-kit.json naming kit-<id>, and that kit folder in it. */
function kitHome(name: string, run = RUN): string {
  const d = join(root, name);
  mkdirSync(join(d, "kit-abcdef12"), { recursive: true });
  writeFileSync(join(d, "kit-abcdef12", MANIFEST_FILE), JSON.stringify({ run_id: run }));
  writeHome(d, { run_id: run, current: "kit-abcdef12", previous: null });
  return d;
}

describe("rightnow deploy", () => {
  test("--on rightnow is not open yet: exit class usage, and no step runs", async () => {
    const s = steps();
    const e = await deploy({ id: RUN, dir: kitFolder("a"), on: "rightnow", io }, s.steps).catch((x) => x);
    expect(e).toBeInstanceOf(CliError);
    expect((e as CliError).code).toBe("not_open_yet");
    expect((e as CliError).exit).toBe("usage");
    expect(s.calls).toEqual([]);
  });

  test("an empty folder: pull, check, warm, then verify started in the background, and next is the same deploy line", async () => {
    const s = steps({ verify: "none" });
    const r = await deploy({ id: RUN, dir: join(root, "empty"), io }, s.steps);
    expect(s.calls).toEqual(["pull", "check", "verifyLast", "warm", "verifyStart"]);
    expect((r.data as { state: string }).state).toBe("verifying");
    expect(r.next?.[0]?.argv.slice(1, 3)).toEqual(["deploy", RUN]);
    expect(textLines(r)).toEqual([
      `${m.done} Pulled    the kit`,
      `${m.done} Checked   all as signed`,
      `${m.done} Warmed    once, before traffic`,
      `${m.going} Verify    started in the background, it can take hours`,
      `Next: ${nextLine(r.next![0]!)}`,
    ]);
  });

  test("a person reads each step as a row, from what pull and check returned, then the same deploy line as next", async () => {
    const s = steps({
      verify: "none",
      pull: async () => ok({ home: null, kit_dir: join(root, "pulled"), kit_id: "kit_run_deploy01", files: 6 }),
      check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false, verify_limit_s: 7200,
        order: { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" } }),
    });
    const r = await deploy({ id: RUN, dir: join(root, "rows"), io }, s.steps);
    expect(textLines(r)).toEqual([
      `${m.done} Pulled    kit_run_deploy01, 6 files`,
      `${m.done} Checked   all as signed, fits 1x NVIDIA B200 and vllm 0.11.0`,
      "  Warm      skipped: this kit has no warm step",
      `${m.going} Verify    started in the background, up to 120 min`,
      `Next: rightnow deploy ${RUN} --dir ${shellQuote(join(root, "rows"))}`,
    ]);
  });

  test("a verify still running: verifying again, and no second verify starts", async () => {
    const s = steps({ verify: "running" });
    const r = await deploy({ id: RUN, dir: kitFolder("b"), io }, s.steps);
    expect((r.data as { state: string }).state).toBe("verifying");
    expect(s.calls).not.toContain("verifyStart");
    expect(s.calls).not.toContain("pull");
    expect(textLines(r)).toEqual([
      `${m.done} Checked   all as signed`,
      `${m.going} Verify    still runs in the background, it can take hours`,
      `Next: rightnow deploy ${RUN} --dir ${shellQuote(kitFolder("b"))}`,
    ]);
  });

  test("a verified kit: ready, with the serve line, the port, the health address and the rollback line, and nothing ran", async () => {
    const s = steps({ verify: "verified" });
    const r = await deploy({ id: RUN, dir: kitFolder("c"), io }, s.steps);
    expect(r.data).toMatchObject({ state: "ready", verdict: "verified", port: 8001, health_url: "http://127.0.0.1:8001/health",
      serve_line: "rightnow kit serve /k --model /models/m --run", rollback_line: "rightnow kit rollback /k --model /models/m --run" });
    expect(r.text).toContain("Nothing was started.");
    expect(r.text).toContain("it never stops your server");
    expect(s.calls.filter((c) => c === "warm" || c === "verifyStart")).toEqual([]);
  });

  test("ready names its three lines: Start beside (the person's own terminal), Move traffic (theirs) and Roll back", async () => {
    const r = await deploy({ id: RUN, dir: kitFolder("named"), io }, steps({ verify: "verified" }).steps);
    expect((r.data as { lines: unknown }).lines).toEqual([
      { name: "start_beside", line: `rightnow deploy ${RUN} --dir ${shellQuote(kitFolder("named"))} --model /models/m --start --yes`, theirs: false },
      { name: "move_traffic", line: null, theirs: true },
      { name: "roll_back", line: "rightnow kit rollback /k --model /models/m --run", theirs: false },
    ]);
    const lines = r.text!.split(String.fromCharCode(10));
    expect(lines.some((l) => l.startsWith("  Start beside   rightnow deploy"))).toBe(true);
    expect(lines.some((l) => l.startsWith("  Move traffic   yours:"))).toBe(true);
    expect(lines.some((l) => l.startsWith("  Roll back      rightnow kit rollback"))).toBe(true);
  });

  test("ready fits each row within 80 columns: only a long folder in a line, or the health address, runs its own row longer", async () => {
    const r = await deploy({ id: RUN, dir: kitFolder("narrow"), io }, steps({ verify: "verified" }).steps);
    const start = `  Start beside   rightnow deploy ${RUN} --dir ${shellQuote(kitFolder("narrow"))} --model /models/m --start --yes`;
    expect(textLines(r)).toEqual([
      `${m.done} Kit verified on this machine.`,
      start,
      "                 runs in your own terminal, and it never stops your server",
      "  Move traffic   yours: when http://127.0.0.1:8001/health answers,",
      "                 point your traffic at port 8001",
      "  Roll back      rightnow kit rollback /k --model /models/m --run",
      "Nothing was started.",
    ]);
    for (const line of textLines(r).filter((l) => l !== start)) expect(line.length).toBeLessThanOrEqual(80);
    // A long health address runs its own row long, and nothing else.
    const long = `http://127.0.0.1:8001/${"h".repeat(80)}`;
    const wide = await deploy({ id: RUN, dir: kitFolder("wide"), io }, steps({
      verify: "verified",
      line: async (name) => ok(name === "serve" ? { line: "rightnow kit serve /k --model /models/m --run", port: 8001, health_url: long } : { line: "rightnow kit rollback /k --model /models/m --run" }),
    }).steps);
    expect(textLines(wide).filter((l) => l.length > 80 && !l.startsWith("  Start beside"))).toEqual([`  Move traffic   yours: when ${long} answers,`]);
  });

  test("the Start beside line carries the folder, the model and the GPU type this deploy used, so run as printed it starts the kit that was verified", async () => {
    const dir = kitFolder("start-flags");
    const r = await deploy({ id: RUN, dir, model: "/data/models/x", gpu: "b200", io }, steps({ verify: "verified" }).steps);
    const line = `rightnow deploy ${RUN} --dir ${shellQuote(dir)} --model /data/models/x --gpu b200 --start --yes`;
    expect((r.data as { lines: unknown[] }).lines[0]).toEqual({ name: "start_beside", line, theirs: false });
    expect(textLines(r)[1]).toBe(`  Start beside   ${line}`);
    // A folder given relative to the agent's shell is named whole: the person's shell may stand in another folder.
    const rel = await deploy({ id: RUN, dir, model: "models/x", io }, steps({ verify: "verified" }).steps);
    expect((rel.data as { lines: { line: string }[] }).lines[0]!.line).toBe(`rightnow deploy ${RUN} --dir ${shellQuote(dir)} --model ${shellQuote(resolve("models/x"))} --start --yes`);
    // Run as printed (with --model), the needs_model loop never comes back. Without it, needs_model keeps --start --yes in
    // the person's own Next line, with the model's folder to fill in.
    const none = steps({ check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: null, warm: false }) });
    const asked = await deploy({ id: RUN, dir, io: { ...io, entry: "shell" }, start: true, yes: true, port: 8123 }, none.steps);
    expect((asked.data as { state: string }).state).toBe("needs_model");
    expect(textLines(asked).at(-1)).toBe(`Next: rightnow deploy ${RUN} --dir ${shellQuote(dir)} --model <model folder> --start --yes --port 8123`);
    // The agent's next step never carries --start or --yes.
    expect(asked.next?.[0]?.argv).not.toContain("--start");
  });

  test("a verify that did not pass: not_verified, with the rollback line, and no serve line", async () => {
    const s = steps({ verify: "regressed" });
    const r = await deploy({ id: RUN, dir: kitFolder("d"), io }, s.steps);
    expect(r.data).toMatchObject({ state: "not_verified", rollback_line: "rightnow kit rollback /k --model /models/m --run" });
    expect(s.calls).not.toContain("line:serve");
    expect(textLines(r)).toEqual([
      `${m.done} Checked   all as signed`,
      `${m.failed} Verify did not pass on this machine: below our measure. Nothing was started.`,
      "  Your server   keeps running as it is",
      "  Roll back     rightnow kit rollback /k --model /models/m --run",
    ]);
    expect(r.next).toBeUndefined();
    // A verdict was measured, so the result stays ok, and its exit (3, refused) ends a loop that runs the line again.
    expect(r.exit).toBe("refused");
    expect(emit({ out: () => {}, err: () => {}, json: true }, r)).toBe(3);
  });

  test("no model folder found and none given: needs_model, before any verify", async () => {
    const s = steps({ check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: null, warm: false }) });
    const r = await deploy({ id: RUN, dir: kitFolder("e"), io }, s.steps);
    expect((r.data as { state: string }).state).toBe("needs_model");
    expect(r.text).toContain("never downloads weights");
    expect(s.calls).not.toContain("verifyLast");
    // The person's next line asks for the folder. The agent's next step stays the same deploy line.
    // An agent can pass --model itself, so the line carries the neutral mark: never the yellow mark of a person's step.
    expect(textLines(r)).toEqual([
      `${m.done} Checked   all as signed`,
      `${m.going} Give the model's local folder. The CLI never downloads weights.`,
      `Next: rightnow deploy ${RUN} --dir ${shellQuote(kitFolder("e"))} --model <model folder>`,
    ]);
    expect(textLines(r).some((l) => l.startsWith(`${m.wait} `) || l.includes("Your step"))).toBe(false);
    expect(r.next?.[0]?.argv).not.toContain("--model");
  });

  test("a kit made for another GPU: kit_does_not_fit with exit 8, what it was made for, and nothing runs after the check", async () => {
    const order = { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" };
    const s = steps({ check: async () => { s.calls.push("check"); return ok({ run_id: RUN, fits: { gpu: "false", engine: "true" }, runs_here: true, model_folder: "/m", warm: false, order, made_for: { gpu: "sm_100", engine: "0.11.0" } }); } });
    const e = await deploy({ id: RUN, dir: kitFolder("f"), io }, s.steps).catch((x) => x);
    expect(e).toBeInstanceOf(CliError);
    expect([e.code, e.exit]).toEqual(["kit_does_not_fit", "machine"]);
    expect(e.message).toBe("The kit was made for 1x NVIDIA B200 with vllm 0.11.0.");
    // The pull serves the run's one kit whatever type --gpu names, so the hint never sends the agent to --gpu here. It
    // says deploy's own words first: nothing was started (never update's "Nothing was switched.").
    expect(e.hint).toBe(`Nothing was started. This machine's GPU is not the one the kit was made for, so running it again here changes nothing. Run rightnow deploy ${RUN} --json on a Linux machine with 1x NVIDIA B200.`);
    // What the result used to say stays, in error.data.
    expect(e.data).toEqual({ state: "does_not_fit", run: RUN, kit_dir: kitFolder("f"), steps: [{ step: "pull", result: "skipped" }, { step: "check", result: "done" }], fits: { gpu: "false", engine: "true" }, made_for: { gpu: "sm_100", engine: "0.11.0" } });
    expect(e.next).toBeUndefined();
    expect(s.calls).toEqual(["check"]);
    // Under --json: ok false, exit 8, not safe to run again unchanged.
    const doc = errorBody("deploy", e) as { ok: boolean; error: { exit: number; retry_safe: boolean } };
    expect([doc.ok, doc.error.exit, doc.error.retry_safe]).toEqual([false, 8, false]);
    // With this machine's own type in --gpu, the same kit comes back: the line on the machine with the kit's GPU is the
    // same, with no --gpu that names another GPU than the one it runs on.
    const typed = (await deploy({ id: RUN, dir: kitFolder("f"), gpu: "h100", io }, s.steps).catch((x) => x)) as CliError;
    expect([typed.code, typed.hint]).toEqual(["kit_does_not_fit", e.hint]);
  });

  test("a kit made for another engine: kit_does_not_fit, and the hint names the engine to install, then the same line", async () => {
    const order = { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" };
    const s = steps({ check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "false" }, runs_here: true, model_folder: "/m", warm: false, order }) });
    const e = (await deploy({ id: RUN, dir: kitFolder("f-engine"), gpu: "b200", io }, s.steps).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["kit_does_not_fit", "machine"]);
    expect(e.hint).toBe(`Nothing was started. This machine's engine is not the one the kit was made for. Install vllm 0.11.0 on this machine, then run the same line again: rightnow deploy ${RUN} --dir ${shellQuote(kitFolder("f-engine"))} --gpu b200 --json`);
    // A check that names no order still says what to read.
    const bare = (await deploy({ id: RUN, dir: kitFolder("f-bare"), io }, steps({ check: async () => ok({ run_id: RUN, fits: { gpu: "false", engine: "unknown" }, runs_here: true, model_folder: null, warm: false }) }).steps).catch((x) => x)) as CliError;
    expect(bare.message).toBe("The kit does not fit this machine.");
    expect(bare.hint).toContain(`on a Linux machine with the GPU it was made for (rightnow kit check ${shellQuote(kitFolder("f-bare"))} --json says which)`);
  });

  test("a kit the pull could not open yet: the person's pay block, the one wait line, and the same deploy line, never the kit pull", async () => {
    const dir = join(root, "unpaid-deploy");
    const same = `rightnow deploy ${RUN} --dir ${shellQuote(dir)} --json`;
    const wait = { argv: ["rightnow", "run", RUN, "--wait", "--until", "done", "--json"], tool: "rightnow_run", arguments: { id: RUN, wait: true, until: "done" } };
    // The last member: whether the person has a step (a pay block). A payment that is clearing has none.
    const cases: [Record<string, unknown>, string, boolean][] = [
      [{ error: { code: "payment_not_cleared" } }, `Nothing was downloaded. The payment's state is on https://www.rightnowai.co/dashboard/optimizations/${RUN}. Run the same deploy again once it has cleared: ${same}.`, true],
      [{ error: { code: "payment_not_cleared", data: { opens_utc: "2026-12-08T10:00:00Z" } } }, `Nothing was downloaded. The payment's state is on https://www.rightnowai.co/dashboard/optimizations/${RUN}. Run the same deploy again then: ${same}.`, false],
      [{ error: { code: "kit_not_bought" } }, `Nothing was downloaded. Buy the kit on https://www.rightnowai.co/dashboard/optimizations/${RUN}, then run the same deploy again: ${same}.`, true],
      [{ error: { code: "payment_not_cleared", data: { kit_lock: "clearing" } } }, `Nothing was downloaded. The payment's state is on https://www.rightnowai.co/dashboard/optimizations/${RUN}. Run the same deploy again once it has cleared: ${same}.`, false],
    ];
    for (const [body, hint, pays] of cases) {
      // The pull's own refusal, as the client reads RightNow's 402 for this run's kit.
      const pulled = toError(402, body, `/optimizations/${RUN}/kit`);
      expect(pulled.hint).toContain("kit pull");
      const s = steps({ pull: async () => { throw pulled; } });
      const e = (await deploy({ id: RUN, dir, io }, s.steps).catch((x) => x)) as CliError;
      expect([e.code, e.exit, e.message]).toEqual([pulled.code, "payment", pulled.message]);
      expect(e.hint).toBe(hint);
      expect(e.hint).not.toContain("kit pull");
      // The person's step when there is one, with the one wait line, then this same deploy line once the kit opens.
      if (pays) expect(e.human).toMatchObject({ action: "pay", run: RUN, wait_command: `rightnow run ${RUN} --wait --until done --json` });
      else expect(e.human).toBeUndefined();
      expect(e.next).toEqual([wait, { argv: ["rightnow", "deploy", RUN, "--dir", dir, "--json"], tool: "rightnow_deploy", arguments: { id: RUN, dir } }]);
      expect(e.data).toEqual(pulled.data);
      // A person reads the line to run last, whole, with no --json.
      const err: string[] = [];
      emitError({ out: () => {}, err: (x) => void err.push(x), json: false }, "deploy", e);
      expect(err.join("\n")).not.toContain("kit pull");
      // A clearing payment never asks the person to pay.
      if (!pays) expect(err.join("\n")).not.toContain("Your step");
      expect(err.join("\n").replace(/\s+/g, " ")).toContain(`rightnow deploy ${RUN} --dir ${shellQuote(dir)}`);
    }
    // A kit shut until the owner sorts out its payment: waiting alone will not open it, and the hint says only that.
    const shut = toError(402, { error: { code: "payment_not_cleared", data: { kit_lock: "disputed" } } }, `/optimizations/${RUN}/kit`);
    const e = (await deploy({ id: RUN, dir, io }, steps({ pull: async () => { throw shut; } }).steps).catch((x) => x)) as CliError;
    expect(e.hint).toBe(shut.hint);
    expect(e.data).toEqual({ kit_lock: "disputed" });
    // That one is the owner's step, so its pay block stays.
    expect(e.human).toMatchObject({ action: "pay", run: RUN });
  });

  test("kit_does_not_fit in a terminal: the message within 80 columns, deploy's own words, never update's", async () => {
    const long = { gpu_vendor: "nvidia", gpu_name: "NVIDIA H100 80GB HBM3 PCIe Gen5 Server Edition", gpu_count: 8, engine: "sglang", engine_version: "0.5.3rc1" };
    for (const order of [long, { ...long, gpu_name: "NVIDIA H100 80GB HBM3" }]) {
      const s = steps({ check: async () => ok({ run_id: RUN, fits: { gpu: "false", engine: "true" }, runs_here: true, model_folder: "/m", warm: false, order }) });
      const e = (await deploy({ id: RUN, dir: kitFolder("f-wide"), io }, s.steps).catch((x) => x)) as CliError;
      expect(e.code).toBe("kit_does_not_fit");
      const err: string[] = [];
      emitError({ out: () => {}, err: (x) => void err.push(x), json: false }, "deploy", e);
      // The mark, a space and the message: one line within 80 columns. The hint wraps itself within 80.
      for (const line of err.join("\n").split("\n")) expect(line.length, line).toBeLessThanOrEqual(80);
      expect(err.join("\n")).toContain("Nothing was started.");
      expect(err.join("\n")).not.toContain("Nothing was switched");
    }
    // The code's own words, for an agent and for a person, are deploy's as much as update's: neither ends with
    // update's "Nothing was switched."
    expect(ERRORS.kit_does_not_fit.next).not.toContain("Nothing was switched");
    expect(ERRORS.kit_does_not_fit.say).not.toContain("Nothing was switched");
  });

  test("a machine that is not Linux: kit_os with exit 8 before anything is pulled, every time, and the hint is the deploy line there", async () => {
    for (const platform of ["win32", "darwin"]) {
      const s = steps();
      const dir = join(root, `not-linux-${platform}`);
      for (let i = 0; i < 3; i++) {
        const e = (await deploy({ id: RUN, dir, io }, s.steps, { ...LINUX, platform }).catch((x) => x)) as CliError;
        expect([e.code, e.exit]).toEqual(["kit_os", "machine"]);
        expect(e.message).toBe("A kit runs only on Linux, on the machine with the GPUs.");
        expect(e.hint).toBe(`Nothing was downloaded. On the Linux machine with the GPUs, install the CLI (curl -fsSL https://www.rightnowai.co/cli/install.sh | sh), sign in there (rightnow login --json), then run rightnow deploy ${RUN} --json.`);
      }
      expect(s.calls).toEqual([]);
      expect(existsSync(dir)).toBe(false);
    }
    // --gpu goes with the line, and --start or a folder already holding the kit change nothing: no step runs off Linux.
    const s = steps({ verify: "verified" });
    const gpu = (await deploy({ id: RUN, dir: kitFolder("not-linux-kit"), gpu: "h200", io }, s.steps, { ...LINUX, platform: "darwin" }).catch((x) => x)) as CliError;
    expect(gpu.hint).toContain(`then run rightnow deploy ${RUN} --gpu h200 --json.`);
    const start = (await deploy({ id: RUN, dir: kitFolder("not-linux-start"), io: { ...io, entry: "shell" }, start: true, yes: true }, s.steps, { ...LINUX, platform: "darwin" }).catch((x) => x)) as CliError;
    expect(start.code).toBe("kit_os");
    expect(s.calls).toEqual([]);
  });

  test("Linux with no GPU device file: gpu_unread before anything is pulled, with no person's pay block (nothing to pay: the machine is wrong)", async () => {
    const s = steps();
    const dir = join(root, "linux-nogpu");
    const e = (await deploy({ id: RUN, dir, io }, s.steps, { ...LINUX, gpuPresent: () => false }).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["gpu_unread", "machine"]);
    expect(e.message).toBe("This Linux machine has no GPU a kit runs on.");
    expect(e.hint).toContain("Nothing was downloaded. This machine has no NVIDIA or AMD GPU.");
    expect(e.hint).toContain(`then run rightnow deploy ${RUN} --json.`);
    expect(e.next).toBeUndefined();
    expect(e.human).toBeUndefined();
    expect(s.calls).toEqual([]);
    expect(existsSync(dir)).toBe(false);
    // A system that does not say (no gpuPresent) reads as a machine with a GPU, so the other tests stand.
    const said = (await deploy({ id: RUN, dir: join(root, "linux-unsaid"), io }, steps({ verify: "running" }).steps, { ...LINUX, gpuPresent: undefined }).catch((x) => x));
    expect((said.data as { state: string }).state).toBe("verifying");
  });

  test("a check that says the kit cannot run here (runs_here false) is kit_os too, and nothing runs after it", async () => {
    const s = steps({ check: async () => { s.calls.push("check"); return ok({ run_id: RUN, fits: { gpu: "false", engine: "unknown" }, runs_here: false, model_folder: null, warm: false }); } });
    const e = (await deploy({ id: RUN, dir: kitFolder("f-mac"), io }, s.steps).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["kit_os", "machine"]);
    expect(e.hint).toStartWith("Nothing was started. On the Linux machine with the GPUs,");
    expect(s.calls).toEqual(["check"]);
  });

  test("a person reads the refusal as one failed line and the step to take, with no --json", async () => {
    const lines: string[] = [];
    const person: Io = { out: () => {}, err: (x) => lines.push(x), json: false };
    const e = (await deploy({ id: RUN, dir: join(root, "person-mac"), io: person }, steps().steps, { ...LINUX, platform: "darwin" }).catch((x) => x)) as CliError;
    const { emitError } = await import("../src/core/output.ts");
    expect(emitError(person, "deploy", e)).toBe(8);
    const text = lines.join(String.fromCharCode(10));
    expect(text.split(String.fromCharCode(10))[0]).toBe(`${m.failed} A kit runs only on Linux, on the machine with the GPUs.`);
    expect(text).toContain(`rightnow deploy ${RUN}.`);
    expect(text).not.toContain("--json");
  });

  test("--gpu goes with the line in next, and a folder that holds a kit is still pulled for it (the pull checks the GPU type)", async () => {
    const pulls: (string | undefined)[] = [];
    const home = kitHome("gpu-home");
    const s = steps({ verify: "running", pull: async (_id, _dir, _io, gpu) => { pulls.push(gpu); return ok({ home: null, kit_dir: kitFolder("gpu-kit"), already: true }); } });
    const r = await deploy({ id: RUN, dir: home, gpu: "h200", io }, s.steps);
    expect(pulls).toEqual(["h200"]);
    expect(r.next?.[0]?.argv).toEqual(["rightnow", "deploy", RUN, "--dir", home, "--gpu", "h200", "--json"]);
    expect(r.next?.[0]?.arguments).toEqual({ id: RUN, dir: home, gpu: "h200" });
    // A pull that found the kit already there is no step of its own.
    expect((r.data as { steps: unknown }).steps).toEqual([{ step: "pull", result: "skipped" }, { step: "check", result: "done" }, { step: "verify", result: "started" }]);
    // Without --gpu, a folder that holds this run's kit is not pulled again.
    const plain = steps({ verify: "running" });
    await deploy({ id: RUN, dir: home, io }, plain.steps);
    expect(plain.calls).not.toContain("pull");
  });

  test("a download cut short leaves only its .partial file: the next deploy pulls again, so the download resumes", async () => {
    const dir = join(root, "cut");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, ".kit-abcdef12.tar.partial"), "half");
    const s = steps({ verify: "running" });
    await deploy({ id: RUN, dir, io }, s.steps);
    expect(s.calls[0]).toBe("pull");
    // Any other folder that does not open to this run's kit is pulled into too: a stray file, or a home file that names a
    // kit folder that is not there.
    const stray = join(root, "stray");
    mkdirSync(stray, { recursive: true });
    writeFileSync(join(stray, "notes.txt"), "x");
    const t = steps({ verify: "running" });
    await deploy({ id: RUN, dir: stray, io }, t.steps);
    expect(t.calls[0]).toBe("pull");
  });

  test("another run's kit home is pulled into (the pull keeps that kit and puts this run's beside it), and this run's kit is the one checked", async () => {
    const home = kitHome("other-home", "run_other99");
    const ours = kitFolder("other-home-ours");
    const checked: string[] = [];
    const s = steps({
      verify: "running",
      pull: async () => ok({ home: null, home_current: null, kit_dir: ours, already: false }),
      check: async (dir) => { checked.push(dir); return ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false }); },
    });
    const r = await deploy({ id: RUN, dir: home, io }, s.steps);
    expect(checked).toEqual([ours]);
    expect((r.data as { state: string }).state).toBe("verifying");
  });

  test("a kit pulled beside another kit (another run's home, or a home that names an older kit in use): the Start beside line names that kit's own folder", async () => {
    const ours = kitFolder("beside-ours");
    for (const [name, pulled] of [
      ["beside-other", { home: null, home_current: null, kit_dir: ours }],
      ["beside-older", { home: join(root, "beside-older"), home_current: "kit-abcdef12", kit_dir: ours }],
    ] as const) {
      const home = kitHome(name, name === "beside-other" ? "run_other99" : RUN);
      const r = await deploy({ id: RUN, dir: home, gpu: "b200", io }, steps({ verify: "verified", pull: async () => ok({ ...pulled, already: true }) }).steps);
      expect((r.data as { lines: { line: string }[] }).lines[0]!.line, name).toBe(`rightnow deploy ${RUN} --dir ${shellQuote(ours)} --model /models/m --gpu b200 --start --yes`);
    }
  });

  test("a folder that holds another run's kit: refused right after the check, with exit 3, and nothing warms, verifies or starts", async () => {
    const dir = kitFolder("other-kit", "run_other99");
    const s = steps({ verify: "verified", check: async () => { s.calls.push("check"); return ok({ run_id: "run_other99", fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: true }); } });
    for (const o of [{}, { io: { ...io, entry: "shell" as const }, start: true, yes: true }]) {
      s.calls.length = 0;
      const e = (await deploy({ id: RUN, dir, io, ...o }, s.steps).catch((x) => x)) as CliError;
      expect([e.code, e.exit]).toEqual(["kit_other_run", "refused"]);
      expect(e.message).toBe("That folder holds the kit of another run.");
      expect(e.hint).toBe(`Nothing was started. Give another folder with --dir, or leave it out: rightnow deploy ${RUN} --json`);
      expect(e.data).toEqual({ run: RUN, kit_dir: dir, kit_run: "run_other99" });
      // A kit folder itself is never pulled into, and nothing runs after the check.
      expect(s.calls).toEqual(["check"]);
      expect(errorBody("deploy", e)).toMatchObject({ ok: false, error: { exit: 3, retry_safe: false } });
    }
  });

  test("gpu_unread from its warm or its verify names this same deploy line with --allow-unread-gpus, and with the person's yes deploy passes the flag to both", async () => {
    const dir = kitFolder("unread");
    const unread = (words: string[]) => new CliError("gpu_unread", "This machine's GPU use could not be read, so RightNow cannot tell if an engine is serving on them.", "machine",
      unreadHint({ argv: ["rightnow", ...words, "/k", "--model", "/models/m", "--json"], tool: "x", arguments: {} }), { data: { needs: 1 } });
    const same = `rightnow deploy ${RUN} --dir ${shellQuote(dir)} --allow-unread-gpus --json`;
    for (const [warm, words] of [[true, ["kit", "warm"]], [false, ["kit", "verify"]]] as const) {
      const s = steps({
        verify: "none",
        check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm }),
        warm: async () => { throw unread([...words]); },
        verifyStart: async () => { throw unread([...words]); },
      });
      const e = (await deploy({ id: RUN, dir, io }, s.steps).catch((x) => x)) as CliError;
      expect([e.code, e.exit, e.data]).toEqual(["gpu_unread", "machine", { needs: 1 }]);
      expect(e.hint).toBe(`Nothing was started. Check nvidia-smi (rocm-smi on AMD). If no engine serves on these GPUs, start it anyway: ${same}`);
      expect(e.hint).not.toContain("rightnow kit");
    }
    // With the person's yes (--allow-unread-gpus, allow_unread_gpus over MCP), warm and the verify it starts both get it.
    const got: [string, boolean | undefined][] = [];
    const s = steps({
      verify: "none",
      warm: async (_d, _m, _io, allow) => { got.push(["warm", allow]); return ok({}); },
      verifyStart: async (_d, _m, _io, allow) => { got.push(["verify", allow]); return ok({}); },
    });
    const r = await deploy({ id: RUN, dir, io, allowUnread: true }, s.steps);
    expect(got).toEqual([["warm", true], ["verify", true]]);
    // The flag is never in a next: the hint names it, for the person's yes.
    expect(r.next?.[0]?.argv).not.toContain("--allow-unread-gpus");
    // The command and its MCP tool take it.
    const { cmd } = find(["deploy"])!;
    expect(argvOf(cmd, { id: RUN, allow_unread_gpus: true })).toContain("--allow-unread-gpus");
    expect(argvOf(cmd, { id: RUN, allow_unread_gpus: false })).not.toContain("--allow-unread-gpus");
    const tool = (toolList() as unknown as { name: string; inputSchema: { properties: Record<string, { type: string }>; required?: string[] } }[]).find((t) => t.name === "rightnow_deploy")!;
    expect(tool.inputSchema.properties.allow_unread_gpus?.type).toBe("boolean");
    expect(tool.inputSchema.required).not.toContain("allow_unread_gpus");
    const parsed = await cmd.run(parse(["deploy", RUN, "--dir", kitFolder("unread-flag"), "--allow-unread-gpus", "--on", "rightnow"]), io).catch((x) => x);
    expect((parsed as CliError).code).toBe("not_open_yet");
  });

  test("the command refuses what is not a run id, and an --on word it does not know", async () => {
    const { cmd } = find(["deploy"])!;
    const bad = await cmd.run(parse(["deploy", "x"]), io).catch((x) => x);
    expect((bad as CliError).exit).toBe("usage");
    const on = await deploy({ id: RUN, dir: kitFolder("g"), on: "moon", io }, steps().steps).catch((x) => x);
    expect((on as CliError).exit).toBe("usage");
  });

  test("no output in any case says coming soon", async () => {
    const texts: string[] = [];
    for (const v of ["none", "running", "verified", "regressed"] as const) texts.push((await deploy({ id: RUN, dir: kitFolder(`h-${v}`), io }, steps({ verify: v }).steps)).text ?? "");
    const e = await deploy({ id: RUN, dir: kitFolder("i"), on: "rightnow", io }, steps().steps).catch((x) => x) as CliError;
    texts.push(e.message, e.hint ?? "");
    expect(texts.join("\n").toLowerCase()).not.toContain("coming soon");
  });
});
