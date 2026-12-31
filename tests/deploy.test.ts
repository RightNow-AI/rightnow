import { afterAll, describe, expect, spyOn, test } from "bun:test";
import * as agent from "../src/core/agent.ts";
import * as doctor from "../src/machine/doctor.ts";
import { withBackground } from "./deploy-background.ts";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { commandHelp, find } from "../src/commands.ts";
import { parse } from "../src/core/args.ts";
import { orderFollowups } from "../src/core/read-workspace.ts";
import { fileSelection } from "../src/core/run-settings.ts";
import { CliError } from "../src/core/errors.ts";
import { commandLine, emit, emitError, errorBody, nextLine, shellQuote, type Io, type Result } from "../src/core/output.ts";
import { pathWord } from "./path-word.ts";
import { ERRORS } from "../src/core/codes.ts";
import { toError } from "../src/api/client.ts";
import { marks } from "../src/core/style.ts";
import { deploy as deployOn, SENDS_WHAT, type DeploySteps } from "../src/kit/deploy.ts";
import { lostDelivery } from "../src/kit/verification-post.ts";
import { REAL_SYSTEM, type StartSystem } from "../src/kit/deploy-start.ts";
import { writeHome } from "../src/kit/home.ts";
import { gpuGuard, unreadHint } from "../src/kit/local.ts";
import { MANIFEST_FILE } from "../src/kit/pull.ts";
import { argvOf, toolBody, toolList } from "../src/mcp.ts";
import { stepsOf, yesApart } from "./steps.ts";

// `rightnow deploy RUN`, part 1: follow the original verification until it ends, never starting a server. Each step is the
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
const LINUX: StartSystem = { ...REAL_SYSTEM, platform: "linux", gpuPresent: () => true, isRoot: () => false, portFree: async () => true };
const deploy = (o: Parameters<typeof deployOn>[0], s: DeploySteps, sys: StartSystem = LINUX) => deployOn(o, s, sys);

function steps(over: Partial<DeploySteps> & { gpuName?: string; verify?: "none" | "running" | "verified" | "regressed" } = {}) {
  const calls: string[] = [];
  const base: DeploySteps = {
    pull: async () => { calls.push("pull"); return ok({ home: null, kit_dir: join(root, "pulled") }); },
    check: async (_dir, model) => { calls.push("check"); return ok({ run_id: RUN, order: { gpu_name: over.gpuName ?? "NVIDIA B200" }, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: model ?? "/models/m", warm: true }); },
    warm: async () => { calls.push("warm"); return ok({ warmed: true }); },
    verifyLast: async () => {
      calls.push("verifyLast");
      const v = over.verify ?? "none";
      if (v === "none") throw notRun();
      if (v === "running") return ok({ state: "running" });
      // As deploy's own verify leaves it: started with --post, so its numbers were sent and RightNow gave its verdict.
      return ok({ program: { verdict: v === "verified" ? "verified" : "below_our_measure" }, posted: true, verdict: v === "verified" ? "verified" : "below_our_measure" });
    },
    verifyStart: async () => { calls.push("verifyStart"); return ok({ state: "running" }); },
    line: async (name) => {
      calls.push(`line:${name}`);
      return ok(name === "serve"
        ? { line: "rightnow kit serve /k --model /models/m --run", port: 8001, health_url: "http://127.0.0.1:8001/health" }
        : { line: "rightnow kit rollback /k --model /models/m --run" });
    },
  };
  const steps: DeploySteps = { ...base, ...over };
  return { calls, steps: over.verify === "none" || over.verify === "running" ? withBackground(steps) : steps };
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
  test("background warm-up is opt-in, matches CLI and MCP, and cannot start or change an existing check", async () => {
    const cmd = find(["deploy"])!.cmd;
    const args = argvOf(cmd, { id: RUN, "background-warm": true, "no-send": true });
    const parsed = parse(args.slice(1), new Set(cmd.booleans));
    expect(parsed.flags.get("background-warm")).toBe(true);
    expect(parsed.flags.get("no-send")).toBe(true);
    for (const other of [{ start: true, yes: true }, { stop: true }, { resumeKit: "c".repeat(64) }]) {
      const s = steps({ verify: "none" });
      const refused = await deploy({ id: RUN, io, backgroundWarm: true, ...other }, s.steps).catch((e: CliError) => e);
      expect(refused).toMatchObject({ code: "usage" });
      expect(s.calls).toEqual([]);
    }
    const missing = steps({ check: async () => ok({ run_id: RUN, warm: true, fits: { gpu: "true" }, runs_here: true }) });
    const ask = await deploy({ id: RUN, io, dir: kitFolder("warm-prompt"), noSend: true, backgroundWarm: true }, missing.steps);
    expect(ask.data).toMatchObject({ state: "needs_model" });
    expect(ask.text).toContain("--background-warm");
    expect(ask.text).toContain("--no-send");
    expect(missing.calls).toEqual([]);
  });

  test("a private kit or a kit with no warm step only starts the usual verification", async () => {
    for (const privateKit of [true, false]) {
      const dir = kitFolder("warm-order-" + privateKit);
      let launches = 0;
      const s = steps({
        verify: "none",
        check: async () => ok({ run_id: RUN, kit_dir: dir, kit_id: "kit_test01", model_folder: root, warm: privateKit,
          ...(privateKit && { private_model: { alias: "private" } }), fits: { gpu: "true" }, runs_here: true }),
        verifyStart: async (_dir, _model, _io, _allow, post, warm) => {
          launches++;
          expect(post).toBe(false);
          expect(warm).toBeUndefined();
          return ok({ state: "running" });
        },
      });
      const started = await deploy({ id: RUN, dir, model: root, io, noSend: true, backgroundWarm: true }, s.steps);
      expect(launches).toBe(1);
      expect(s.calls).toEqual(["verifyLast"]);
      expect(started.next![0]!.arguments["background-warm"]).toBeUndefined();
      expect(started.next![0]!.arguments["no-send"]).toBe(true);
    }
  });

  test("--on rightnow is refused, since RightNow does not host kits: exit class usage, the line that deploys on this machine, and no step runs", async () => {
    const s = steps();
    const e = await deploy({ id: RUN, dir: kitFolder("a"), on: "rightnow", io }, s.steps).catch((x) => x);
    expect(e).toBeInstanceOf(CliError);
    expect((e as CliError).code).toBe("not_open_yet");
    expect((e as CliError).exit).toBe("usage");
    expect((e as CliError).message).toBe("RightNow does not host kits. A kit runs on your own GPUs.");
    expect((e as CliError).hint).toBe(`rightnow deploy ${RUN} --no-send deploys on this machine.`);
    expect(s.calls).toEqual([]);
  });

  test("an empty folder: pull, check, warm and return a status read for the background verification", async () => {
    const s = steps({ verify: "none" });
    const r = await deploy({ id: RUN, dir: join(root, "empty"), io, post: true }, s.steps);
    expect(s.calls).toEqual(["pull", "check", "verifyLast", "warm", "verifyStart"]);
    expect(r.data).toMatchObject({ verification_started_now: true, post: true });
    expect(r.text).not.toContain("--no-send keeps them here");
    expect((r.data as { state: string }).state).toBe("verifying");
    expect(r.next?.[0]?.argv.slice(1, 3)).toEqual(["deploy", RUN]);
    expect(r.next?.[0]?.arguments).toMatchObject({
      id: RUN, dir: join(root, "pulled"), model: "/models/m", "resume-kit": expect.stringMatching(/^[0-9a-f]{64}$/), "no-send": true,
    });
    expect(textLines(r)).toEqual([
      `${m.done} Pulled    the kit`,
      `${m.done} Checked   all as signed`,
      `${m.done} Warmed    once, before traffic`,
      `${m.going} Verify    started in the background`,
      "            sends its numbers to the run when it ends",
      ...SENDS_WHAT.map((w) => `            ${w}`),
      `Next: ${nextLine(r.next![0]!)}`,
    ]);
  });

  test("deploy says before its verify runs that nothing is sent without --post", () => {
    const cmd = find(["deploy"])!.cmd;
    for (const text of [cmd.summary, commandHelp(cmd).replace(/\s+/g, " ")]) {
      expect(text).toMatch(/It sends no measurement and no error report unless you add --post\.|Measurements and error reports stay here unless you use --post\./);
      expect(text).not.toMatch(/sends its measurements to your run|by default, a new verification/i);
    }
  });

  test("a person reads each step as a row, then the same status command as an agent", async () => {
    const s = steps({
      verify: "none",
      pull: async () => ok({ home: null, kit_dir: join(root, "pulled"), kit_id: "kit_run_deploy01", files: 6 }),
      check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false, verify_limit_s: 7200,
        order: { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" } }),
    });
    const r = await deploy({ id: RUN, dir: join(root, "rows"), io, post: true }, s.steps);
    expect(textLines(r)).toEqual([
      `${m.done} Pulled    kit_run_deploy01, 6 files`,
      `${m.done} Checked   all as signed, fits 1x NVIDIA B200 and vllm 0.11.0`,
      "  Warm      skipped: this kit has no warm step",
      `${m.going} Verify    started in the background`,
      "            sends its numbers to the run when it ends",
      ...SENDS_WHAT.map((w) => `            ${w}`),
      `Next: ${nextLine(r.next![0]!)}`,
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
      `${m.going} Verify    still runs in the background`,
      "            Reporting choice unknown.",
      `Next: ${nextLine(r.next![0]!)}`,
    ]);
    expect(r.data).toMatchObject({ verification_started_now: false, post: null });
    const legacy = await deploy({ id: RUN, dir: kitFolder("b"), io },
      steps({ verify: "running", verifyLast: async () => ok({ state: "running", post: false, post_unrecorded: true }) }).steps);
    expect(legacy.data).toMatchObject({ verification_started_now: false, post: null });
    expect(legacy.text).toContain("Reporting choice unknown.");
    // The current worker's choice is independent of the status read.
    const posting = await deploy({ id: RUN, dir: kitFolder("b"), io }, steps({ verify: "running", verifyLast: async () => ok({ state: "running", post: true }) }).steps);
    expect(textLines(posting).slice(2, -1)).toEqual(["            sends its numbers to the run when it ends", ...SENDS_WHAT.map((w) => `            ${w}`)]);
    expect(posting.data).toMatchObject({ verification_started_now: false, post: true });
    expect(posting.text).toContain("The status command sends nothing. It cannot change that choice.");
    expect(posting.next![0]!.arguments["no-send"]).toBe(true);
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
      { name: "start_beside", line: `rightnow deploy ${RUN} --dir ${pathWord(kitFolder("named"))} --model /models/m --start --yes --no-send`, theirs: false },
      { name: "move_traffic", line: null, theirs: true },
      { name: "roll_back", line: "rightnow kit rollback /k --model /models/m --run", theirs: false },
    ]);
    const lines = r.text!.split(String.fromCharCode(10));
    expect(lines.some((l) => l.startsWith("  Start beside   rightnow deploy"))).toBe(true);
    expect(lines.some((l) => l.startsWith("  Move traffic   yours:"))).toBe(true);
    expect(lines.some((l) => l.startsWith("  Roll back      rightnow kit rollback"))).toBe(true);
  });

  test("ready says how much of the measured gain the check reached, in data and in words, and nothing where the check does not say", async () => {
    const reached = { percent: 78, in_flight: 8 };
    const kept = (data: object) => steps({ verify: "verified", verifyLast: async () => ok({ run_id: RUN, program: { verdict: "verified" }, posted: false, verdict: null, ...data }) }).steps;
    const r = await deploy({ id: RUN, dir: kitFolder("reached"), io }, kept({ gain_reached: reached }));
    expect(r.data).toMatchObject({ state: "ready", gain_reached: reached });
    expect(textLines(r)[1]).toBe("  It reached 78% of the gain we measured (at 8 requests at once).");
    const older = await deploy({ id: RUN, dir: kitFolder("reached"), io }, kept({}));
    expect(older.data).toMatchObject({ state: "ready" });
    expect(older.data).not.toHaveProperty("gain_reached");
    expect(older.text).not.toContain("It reached");
    const failed = await deploy({ id: RUN, dir: kitFolder("reached"), io }, kept({ program: { verdict: "below_our_measure" }, gain_reached: reached }));
    expect(failed.data).toMatchObject({ state: "not_verified" });
    expect(failed.data).not.toHaveProperty("gain_reached");
  });

  test("ready fits each row within 80 columns: only a long folder in a line, or the health address, runs its own row longer", async () => {
    const r = await deploy({ id: RUN, dir: kitFolder("narrow"), io }, steps({ verify: "verified" }).steps);
    const start = `  Start beside   rightnow deploy ${RUN} --dir ${pathWord(kitFolder("narrow"))} --model /models/m --start --yes --no-send`;
    expect(textLines(r)).toEqual([
      `${m.done} Kit verified on this machine. Its numbers were sent to the run.`,
      start,
      "                 runs in your own terminal, and it never stops your server",
      "                 Only clients or a proxy on this machine can reach 127.0.0.1.",
      "  Move traffic   yours: when http://127.0.0.1:8001/health answers,",
      "                 confirm any expected optimizations in this start's log, then",
      "                 point your traffic at port 8001",
      "  Roll back      rightnow kit rollback /k --model /models/m --run",
      "                 starts the stock engine in this terminal;",
      "                 it does not stop the kit: stop the kit first,",
      "                 then point your traffic back",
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
    const line = `rightnow deploy ${RUN} --dir ${pathWord(dir)} --model /data/models/x --gpu b200 --start --yes --no-send`;
    expect((r.data as { lines: unknown[] }).lines[0]).toEqual({ name: "start_beside", line, theirs: false });
    expect(textLines(r)[1]).toBe(`  Start beside   ${line}`);
    // A folder given relative to the agent's shell is named whole: the person's shell may stand in another folder.
    const rel = await deploy({ id: RUN, dir, model: "models/x", io }, steps({ verify: "verified" }).steps);
    expect((rel.data as { lines: { line: string }[] }).lines[0]!.line).toBe(`rightnow deploy ${RUN} --dir ${pathWord(dir)} --model ${pathWord(resolve("models/x"))} --start --yes --no-send`);
    // Run as printed (with --model), the needs_model loop never comes back. Without it, needs_model keeps --start --yes in
    // the person's own Next line, with the model's folder to fill in.
    const none = steps({ check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: null, warm: false }) });
    const asked = await deploy({ id: RUN, dir, io: { ...io, entry: "shell" }, start: true, yes: true, port: 8123 }, none.steps);
    expect((asked.data as { state: string }).state).toBe("needs_model");
    expect(textLines(asked).at(-1)).toBe(`Next: rightnow deploy ${RUN} --dir ${pathWord(dir)} --model MODEL_DIR --start --yes --port 8123 --no-send`);
    // The agent gets no step to run: the one value missing is asked for, and its line never runs as it is.
    expect(asked.next).toBeUndefined();
  });

  test("Roll back names the kit's own engine, as its order names it, never a fixed one", async () => {
    for (const [engine, build] of [["sglang", "0.5.3rc1"], ["vllm", "0.11.0"]] as const) {
      const order = { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine, engine_version: build };
      const r = await deploy({ id: RUN, dir: kitFolder(`roll-${engine}`), io }, steps({
        verify: "verified",
        check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false, order }),
      }).steps);
      expect(textLines(r).slice(-5)).toEqual([
        "  Roll back      rightnow kit rollback /k --model /models/m --run",
        `                 starts stock ${engine} ${build} in this terminal;`,
        "                 it does not stop the kit: stop the kit first,",
        "                 then point your traffic back",
        "Nothing was started.",
      ]);
      expect(r.text).not.toContain("vLLM");
    }
    // An order that names no build: the engine build the kit fits, as its signed manifest says it.
    const fit = await deploy({ id: RUN, dir: kitFolder("roll-fit"), io }, steps({
      verify: "verified",
      check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false,
        order: { gpu_vendor: "amd", gpu_name: "AMD Instinct MI355X", gpu_count: 8, engine: "sglang" }, made_for: { gpu: "gfx950", engine: "0.5.3" } }),
    }).steps);
    expect(fit.text).toContain("starts stock sglang 0.5.3 in this terminal;");
  });

  test("fewer free GPUs here than the kit needs: needs_free_gpu, the person's step to stop what serves, and the same deploy line", async () => {
    const dir = kitFolder("busy-all");
    const same = `rightnow deploy ${RUN} --dir ${pathWord(dir)} --model /models/m --no-send --json`;
    // gpu_busy as the warm and the verify deploy starts throw it on a machine whose GPUs serve (kit/local.ts gpuGuard).
    const busy = (free: number[], busyGpus: number[], needs: number) => new CliError("gpu_busy", "A GPU on this machine is in use (it may be serving), so the kit's engine was not started.", "machine",
      `The kit needs ${needs} free GPU and ${free.length} are free. Run it when enough are free, or ask the person.`, { data: { free_gpus: free, busy_gpus: busyGpus, needs } });
    const cases: [number[], number[], number, string][] = [
      [[], [0], 1, "The kit needs 1 free GPU here, and none is free."],
      [[5, 6, 7], [0, 1, 2, 3, 4], 4, "The kit needs 4 free GPUs here, and only 3 are free."],
    ];
    for (const [free, used, needs, message] of cases) {
      for (const warm of [true, false]) {
        const s = steps({
          verify: "none",
          check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm }),
          warm: async () => { throw busy(free, used, needs); },
          verifyStart: async () => { throw busy(free, used, needs); },
        });
        const e = (await deploy({ id: RUN, dir, io }, s.steps).catch((x) => x)) as CliError;
        expect([e.code, e.exit, e.message]).toEqual(["needs_free_gpu", "machine", message]);
        expect(e.data).toEqual({ free_gpus: free, busy_gpus: used, needs, run: RUN });
        // What serves is the person's: their step, on their own machine, then this same deploy line, never a stop. The
        // person never typed that line here: their agent runs it again once they say what served is stopped.
        expect(e.human).toEqual({
          action: "free_gpus", run: RUN, link: `https://www.rightnowai.co/dashboard/optimizations/${RUN}?tab=kit#run-deploy`,
          say: `${message} If people use what serves on this machine's GPUs, leave it on. Choose another time or another computer with the same GPUs. Otherwise stop it yourself. Your agent runs the deploy again once you say it is stopped.`, wait_command: same,
        });
        expect(e.human?.say).not.toContain("run the same deploy line");
        expect(e.next?.map((n) => nextLine(n, true))).toEqual([same]);
        expect(e.hint).toBe(`Nothing was started. What serves on this machine's GPUs is the person's: show them the human block, and never stop it yourself. Once they say it is stopped, run the same line again: ${same}`);
      }
    }
    // Enough GPUs free (gpu_busy names them), or GPUs another step of this rightnow holds: gpu_busy, as it was.
    const enough = busy([1], [0], 1);
    const held = new CliError("gpu_busy", "Another kit step this rightnow process started is using the GPUs, so the kit's engine was not started.", "machine", "Wait for that step to end, then run this again.", { data: { needs: 1 } });
    for (const thrown of [enough, held]) {
      const e = (await deploy({ id: RUN, dir, io }, steps({ verify: "none", verifyStart: async () => { throw thrown; } }).steps).catch((x) => x)) as CliError;
      expect(e).toBe(thrown);
    }
    // A person reads what happened, the code's own sentence, then their step and the line to run.
    const err: string[] = [];
    const e = (await deploy({ id: RUN, dir, io }, steps({ verify: "none", warm: async () => { throw busy([], [0], 1); } }).steps).catch((x) => x)) as CliError;
    expect(emitError({ out: () => {}, err: (x) => void err.push(x), json: false }, "deploy", e)).toBe(8);
    // Read as one text: the sentence wraps within 80 columns.
    const said = err.join("\n").replace(/\s+/g, " ");
    expect(said).toContain(`${m.failed} The kit needs 1 free GPU here, and none is free.`);
    expect(said).toContain(ERRORS.needs_free_gpu.say);
    expect(said).toContain("Your step: stop what serves on the GPUs the kit needs.");
    expect(said).toContain(`Then run: rightnow deploy ${RUN} --dir ${pathWord(dir)}`);
    expect(said).not.toMatch(/the person|human\.|--json/);
  });

  test("a kit that needs every GPU of this machine: ready reads as a switch, stop anything that serves, start the kit, and Roll back starts stock", async () => {
    const order = { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 2, engine: "vllm", engine_version: "0.11.0" };
    const check = (machineGpus: number | null) => async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false, order, machine_gpus: machineGpus });
    const dir = kitFolder("switch");
    const start = `rightnow deploy ${RUN} --dir ${pathWord(dir)} --model /models/m --start --yes --no-send`;
    const r = await deploy({ id: RUN, dir, io }, steps({ verify: "verified", check: check(2) }).steps);
    expect(r.data).toMatchObject({ state: "ready", switch: true, port: 8001 });
    expect((r.data as { lines: unknown }).lines).toEqual([
      { name: "stop_serving", line: null, theirs: true },
      { name: "start_kit", line: start, theirs: false },
      { name: "move_traffic", line: null, theirs: true },
      { name: "roll_back", line: "rightnow kit rollback /k --model /models/m --run", theirs: false },
    ]);
    expect(textLines(r)).toEqual([
      `${m.done} Kit verified on this machine. Its numbers were sent to the run.`,
      "                  Only clients or a proxy on this machine can reach 127.0.0.1.",
      "  Stop serving    yours: the kit needs every GPU here, so first stop",
      "                  anything that serves on them",
      `  Start the kit   ${start}`,
      "                  runs in your own terminal, once those GPUs are free",
      "  Move traffic    yours: when http://127.0.0.1:8001/health answers,",
      "                  confirm any expected optimizations in this start's log, then",
      "                  point your traffic at port 8001",
      "  Roll back       rightnow kit rollback /k --model /models/m --run",
      "                  starts stock vllm 0.11.0 in this terminal;",
      "                  it does not stop the kit: stop the kit first,",
      "                  then point your traffic back",
      "Nothing was started.",
    ]);
    for (const line of textLines(r).filter((l) => !l.includes(start))) expect(line.length).toBeLessThanOrEqual(80);
    expect(r.text).not.toContain("beside");
    // Nothing may have served here when the verify ran: the switch never assumes a server of theirs, or that stock ran.
    expect(r.text).not.toMatch(/your server|\bagain\b/);
    // More GPUs here than the kit needs, or a count not read: beside the person's server, as before.
    for (const gpus of [8, null]) {
      const beside = await deploy({ id: RUN, dir, io }, steps({ verify: "verified", check: check(gpus) }).steps);
      expect(beside.data).toMatchObject({ state: "ready", switch: false });
      expect((beside.data as { lines: { name: string }[] }).lines.map((l) => l.name)).toEqual(["start_beside", "move_traffic", "roll_back"]);
      expect(beside.text).toContain("starts stock vllm 0.11.0 in this terminal;");
    }
  });

  test("a verify that did not pass: not_verified, with the rollback line, and no serve line", async () => {
    const s = steps({ verify: "regressed" });
    const r = await deploy({ id: RUN, dir: kitFolder("d"), io }, s.steps);
    expect(r.data).toMatchObject({ state: "not_verified", rollback_line: "rightnow kit rollback /k --model /models/m --run" });
    expect(s.calls).not.toContain("line:serve");
    expect(textLines(r)).toEqual([
      `${m.done} Checked   all as signed`,
      `${m.failed} Verify did not pass on this machine: below our measure. Nothing was started.`,
      "  Your server        keeps running as it is",
      expect.stringMatching(/^  Read its numbers   rightnow kit verify .+ --model \/models\/m --last$/),
      "  A new check        needs your yes and idle GPUs. Deploy alone reads this one again",
    ]);
    // The one step offered reads the saved report. It measures nothing and starts nothing.
    expect(r.next).toHaveLength(1);
    expect(r.next![0]!.arguments).toMatchObject({ model: "/models/m", last: true });
    expect(r.next![0]!.arguments).not.toHaveProperty("post");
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
    // The person's next line asks for the folder. An agent can pass --model itself, so the line carries the neutral
    // mark: never the yellow mark of a person's step.
    expect(textLines(r)).toEqual([
      `${m.done} Checked   all as signed`,
      `${m.going} Give the model's local folder. The CLI never downloads weights.`,
      `Next: rightnow deploy ${RUN} --dir ${pathWord(kitFolder("e"))} --model MODEL_DIR --no-send`,
    ]);
    expect(textLines(r).some((l) => l.startsWith(`${m.wait} `) || l.includes("Your step"))).toBe(false);
    // No runnable next: the same line without --model would only come back here (U9). data.input asks for the folder.
    expect(r.next).toBeUndefined();
    expect((r.data as { input: unknown }).input).toEqual({ name: "model", flag: "--model", value: "model_dir", line: `rightnow deploy ${RUN} --dir ${pathWord(kitFolder("e"))} --model MODEL_DIR --no-send` });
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
    expect(e.hint).toBe(`Nothing was started. This machine's GPU is not the one the kit was made for, so running it again here changes nothing. Run rightnow deploy ${RUN} --no-send --json on a Linux machine with 1x NVIDIA B200.`);
    // What the result used to say stays, in error.data.
    expect(e.data).toEqual({ state: "does_not_fit", run: RUN, kit_dir: kitFolder("f"), steps: [{ step: "pull", result: "skipped" }, { step: "check", result: "done" }], fits: { gpu: "false", engine: "true" }, made_for: { gpu: "sm_100", engine: "0.11.0" } });
    expect(e.next).toBeUndefined();
    expect(s.calls).toEqual(["check"]);
    // Under --json: ok false, exit 8, not safe to run again unchanged.
    const doc = errorBody("deploy", e) as { ok: boolean; error: { exit: number; retry_safe: boolean } };
    expect([doc.ok, doc.error.exit, doc.error.retry_safe]).toEqual([false, 8, false]);
    // A different requested GPU fails the signed selection before the fit check.
    const typed = (await deploy({ id: RUN, dir: kitFolder("f"), gpu: "another", io }, s.steps).catch((x) => x)) as CliError;
    expect([typed.code, typed.exit, typed.next]).toEqual(["kit_not_offered", "refused", undefined]);
    expect(typed.hint).toBe(`Nothing was started. Check the GPU type with rightnow kit check ${shellQuote(kitFolder("f"))}.`);
    const matched = (await deploy({ id: RUN, dir: kitFolder("f"), gpu: order.gpu_name.toLowerCase().replaceAll(" ", "-"), io }, s.steps).catch((x) => x)) as CliError;
    expect([matched.code, matched.exit]).toEqual(["kit_does_not_fit", "machine"]);
    expect(s.calls).toEqual(["check", "check", "check"]);
  });

  test("a kit made for another engine: kit_does_not_fit, and the hint names the engine to install, then the same line", async () => {
    const order = { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" };
    const s = steps({ check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "false" }, runs_here: true, model_folder: "/m", warm: false, order }) });
    const e = (await deploy({ id: RUN, dir: kitFolder("f-engine"), gpu: "b200", io }, s.steps).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["kit_does_not_fit", "machine"]);
    expect(e.hint).toBe(`Nothing was started. This machine's engine is not the one the kit was made for. Install vllm 0.11.0 on this machine, then run the same line again: rightnow deploy ${RUN} --dir ${pathWord(kitFolder("f-engine"))} --gpu b200 --no-send --json`);
    // A check that names no order still says what to read.
    const bare = (await deploy({ id: RUN, dir: kitFolder("f-bare"), io }, steps({ check: async () => ok({ run_id: RUN, fits: { gpu: "false", engine: "unknown" }, runs_here: true, model_folder: null, warm: false }) }).steps).catch((x) => x)) as CliError;
    expect(bare.message).toBe("The kit does not fit this machine.");
    expect(bare.hint).toContain(`on a Linux machine with the GPU it was made for (rightnow kit check ${shellQuote(kitFolder("f-bare"))} --json says which)`);
  });

  test("a kit the pull could not open yet: the person's pay block, the one wait line, and the same deploy line, never the kit pull", async () => {
    const dir = join(root, "unpaid-deploy");
    const same = `rightnow deploy ${RUN} --dir ${pathWord(dir)} --no-send --json`;
    const wait = { argv: ["rightnow", "run", RUN, "--wait", "--until", "done", "--json"], tool: "rightnow_run", arguments: { id: RUN, wait: true, until: "done" } };
    // The last member: whether the person has a step (a pay block). A payment that is clearing has none.
    const scoped = `https://www.rightnowai.co/dashboard/group/optimizations/${RUN}?tab=kit#run-kit`;
    const cases: [Record<string, unknown>, string, boolean][] = [
      [{ error: { code: "payment_not_cleared", data: { opens_utc: "2030-01-01T00:00:00Z", kit_lock: "clearing", pay_url: scoped } } }, `Nothing was downloaded. The payment's state is on ${scoped}. Run the same deploy again then: ${same}.`, false],
      [{ error: { code: "payment_not_cleared", data: { opens_utc: new Date(Date.now() + 86_400_000).toISOString().slice(0, 19) + "Z" } } }, `Nothing was downloaded. The payment's state is on https://www.rightnowai.co/dashboard/optimizations/${RUN}. Run the same deploy again then: ${same}.`, false],
      [{ error: { code: "kit_not_bought", data: { kit_lock: "not_bought", pay_url: `https://www.rightnowai.co/dashboard/optimizations/${RUN}` } } }, `Nothing was downloaded. Buy the kit on https://www.rightnowai.co/dashboard/optimizations/${RUN}, then run the same deploy again: ${same}.`, true],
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
      expect(e.next).toEqual([wait, { argv: ["rightnow", "deploy", RUN, "--dir", dir, "--no-send", "--json"], tool: "rightnow_deploy", arguments: { id: RUN, dir, "no-send": true } }]);
      expect(e.data).toEqual(pulled.data);
      // A person reads the line to run last, whole, with no --json.
      const err: string[] = [];
      emitError({ out: () => {}, err: (x) => void err.push(x), json: false }, "deploy", e);
      expect(err.join("\n")).not.toContain("kit pull");
      // A clearing payment never asks the person to pay.
      if (!pays) expect(err.join("\n")).not.toContain("Your step");
      expect(err.join("\n").replace(/\s+/g, " ")).toContain(`rightnow deploy ${RUN} --dir ${pathWord(dir)}`);
    }
    for (const pay_url of [undefined, null, "https://www.rightnowai.co/dashboard/optimizations/run_wrong1"]) {
      const refused = toError(402, { error: { code: "kit_not_bought", data: { kit_lock: "not_bought", pay_url } } }, `/optimizations/${RUN}/kit`);
      const e = await deploy({ id: RUN, dir, io }, steps({ pull: async () => { throw refused; } }).steps).catch((x) => x) as CliError;
      expect(e.human).toBeUndefined();
      expect(e.hint).not.toMatch(/https?:|Buy the kit|rightnow deploy/i);
      expect(e.next?.map(n => n.arguments)).toEqual([{ id: RUN }]);
    }
    for (const data of [{}, { kit_lock: "invalid" }, { kit_lock: "clearing" }]) {
      const refused = toError(402, { error: { code: "payment_not_cleared", data } }, `/optimizations/${RUN}/kit`);
      const e = await deploy({ id: RUN, dir, io }, steps({ pull: async () => { throw refused; } }).steps).catch((x) => x) as CliError;
      expect(e.hint).toContain("Check kit access");
      expect(e.human).toBeUndefined();
      expect(e.next).toBeUndefined();
      expect(errorBody("deploy", e)).toEqual(errorBody("deploy", refused));
    }
    // The reader may be an admin or an owner who does not pay.
    for (const code of ["kit_not_bought", "payment_not_cleared"]) {
      const admins = toError(402, { error: { code, data: { owner_only: "true" } } }, `/optimizations/${RUN}/kit`);
      const a = (await deploy({ id: RUN, dir, io }, steps({ pull: async () => { throw admins; } }).steps).catch((x) => x)) as CliError;
      expect([a.code, a.message, a.human, a.data]).toEqual([code, admins.message, undefined, { owner_only: true }] as never);
      expect(a.hint).toBe(admins.hint);
      expect(a.next).toBeUndefined();
      expect(errorBody("deploy", a)).toEqual(errorBody("deploy", admins));
      const read: string[] = [];
      emitError({ out: () => {}, err: (x) => void read.push(x), json: false }, "deploy", a);
      expect(read.join("\n").replace(/\s+/g, " ")).toContain("Ask whoever pays for this workspace to check kit access.");
      expect(read.join("\n")).not.toMatch(/Your step|Buy the kit|Check the payment|https?:/);
    }
    // A dispute keeps the original status check and never suggests a new deploy.
    const shut = toError(402, { error: { code: "payment_not_cleared", data: { kit_lock: "disputed" } } }, `/optimizations/${RUN}/kit`);
    const e = (await deploy({ id: RUN, dir, io }, steps({ pull: async () => { throw shut; } }).steps).catch((x) => x)) as CliError;
    expect(e.hint).toBe(shut.hint);
    expect(e.message).toBe("This kit is on hold.");
    expect(e.hint).toContain("Do not pay again.");
    expect(e.data).toEqual({ kit_lock: "disputed" });
    expect(e.next).toBeUndefined();
    expect(errorBody("deploy", e)).toEqual(errorBody("deploy", shut));
    expect(e.human).toBeUndefined();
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
        expect(e.message).toBe("rightnow deploy runs only on Linux, on the machine with the GPUs.");
        expect(e.hint).toBe(`Nothing was downloaded. On the Linux machine with the GPUs, install the CLI (curl -fsSL https://www.rightnowai.co/cli/install.sh | sh), sign in there (rightnow login --json), then run rightnow deploy ${RUN} --no-send --json. The kit can also go there from this computer. As one file, for a computer without internet: rightnow kit pack ${RUN} --json. Or as a folder: rightnow kit pull ${RUN} --no-send --json. Its answer says whether that folder can be copied there.`);
      }
      expect(s.calls).toEqual([]);
      expect(existsSync(dir)).toBe(false);
    }
    // --gpu goes with the line, and --start or a folder already holding the kit change nothing: no step runs off Linux.
    const s = steps({ verify: "verified" });
    const gpu = (await deploy({ id: RUN, dir: kitFolder("not-linux-kit"), gpu: "h200", io }, s.steps, { ...LINUX, platform: "darwin" }).catch((x) => x)) as CliError;
    expect(gpu.hint).toContain(`then run rightnow deploy ${RUN} --gpu h200 --no-send --json.`);
    const start = (await deploy({ id: RUN, dir: kitFolder("not-linux-start"), io: { ...io, entry: "shell" }, start: true, yes: true }, s.steps, { ...LINUX, platform: "darwin" }).catch((x) => x)) as CliError;
    expect(start.code).toBe("kit_os");
    expect(s.calls).toEqual([]);
  });

  test("offline advice keeps the selected download and never selects a kit again by run", async () => {
    const files = fileSelection(RUN, "example"), workspace = "20000000-0000-4000-8000-000000000005";
    const s = steps(), system = { ...LINUX, platform: "win32" };
    for (const scope of [{ "workspace-id": workspace }, { workspace: "example" }, { "run-settings": files }]) {
      const e = await orderFollowups(RUN, scope)(() => deploy({ id: RUN, io }, s.steps, system).catch(x => x)) as CliError;
      expect(e.code).toBe("kit_os");
      expect(e.hint).not.toContain(`kit pack ${RUN}`);
      const pull = e.hint!.split("kit pull ")[1]!.split("--json")[0]!;
      expect(pull).toContain(scope.workspace ? "--workspace example" : scope["workspace-id"] ? "--workspace-id " + workspace : "--expect-files " + files);
    }
    const e = await deploy({ id: RUN, io, expectKit: "kit_picked", gpu: "sample_gpu" }, s.steps, system).catch(x => x) as CliError;
    const pull = e.hint!.split("kit pull ")[1]!.split("--json")[0]!;
    for (const arg of [RUN, "--expect-kit kit_picked", "--gpu sample_gpu", "--no-send"]) expect(pull).toContain(arg);
    expect(e.hint).not.toContain(`kit pack ${RUN}`);
    expect(e.hint).toContain("data.kit_dir");
    expect(e.hint).not.toContain("--post");
    expect(s.calls).toEqual([]);
  });

  test("a person can carry the selected kit offline without losing the download checks", async () => {
    const lines: string[] = [], s = steps();
    const person: Io = { out: () => {}, err: x => lines.push(x), json: false };
    const files = fileSelection(RUN, "example"), workspace = "20000000-0000-4000-8000-000000000005";
    const e = await orderFollowups(RUN, { "workspace-id": workspace, "run-settings": files })(() =>
      deploy({ id: RUN, io: person, expectKit: "kit_picked", gpu: "sample_gpu" }, s.steps, { ...LINUX, platform: "win32" }).catch(x => x)) as CliError;
    expect(emitError(person, "deploy", e)).toBe(8);
    const text = lines.join("\n").replace(/\s+/g, " ");
    for (const command of ["deploy", "kit pull"]) {
      const line = text.split(`${command} ${RUN} `)[1]?.split(". ")[0] ?? "";
      for (const flag of [`--workspace-id ${workspace}`, `--expect-files ${files}`, "--expect-kit kit_picked", "--gpu sample_gpu", "--no-send"]) expect(line).toContain(flag);
    }
    expect(text).toContain("kit pack KIT_DIR");
    expect(text).not.toContain(`kit pack ${RUN}`);
    expect(text).not.toMatch(/data\.kit_dir|--json|--post/);
    expect(s.calls).toEqual([]);
  });

  test("offline MCP keeps the other computer's command and uses only listed tools here", async () => {
    const files = fileSelection(RUN, "example"), workspace = "20000000-0000-4000-8000-000000000005";
    const s = steps(), tool = { ...io, entry: "mcp" as const };
    const e = await orderFollowups(RUN, { "workspace-id": workspace, "run-settings": files })(() =>
      deploy({ id: RUN, io: tool, expectKit: "kit_picked", gpu: "sample_gpu" }, s.steps, { ...LINUX, platform: "win32" }).catch(x => x)) as CliError;
    for (const full of [false, true]) {
      const shown = full ? undefined : new Set(["rightnow_deploy", "rightnow_kit_pull"]);
      const { hint } = toolBody(errorBody("deploy", e), shown).error as { hint: string };
      expect(hint).toContain(`rightnow deploy ${RUN}`);
      expect(hint).not.toContain("rightnow_deploy");
      const pull = hint.split("rightnow_kit_pull ")[1]?.split("}")[0] ?? "";
      for (const value of [RUN, "dir:KIT_HOME", workspace, files, "kit_picked", "sample_gpu", '"no-send":true']) expect(pull).toContain(value);
      expect(hint).toContain(full ? "rightnow_kit_pack {kit:KIT_DIR}" : "kit pack KIT_DIR --json");
      expect(hint).not.toContain(`kit pack ${RUN}`);
    }
    expect(s.calls).toEqual([]);
  });

  test("a checked kit on the wrong system packs its own folder, including spaces", async () => {
    const dir = kitFolder("pack this one"), expectKit = "kit_picked";
    const s = steps({ check: async () => ok({ run_id: RUN, kit_id: expectKit, kit_dir: dir, runs_here: false }) });
    const e = await deploy({ id: RUN, io, dir, expectKit }, s.steps).catch(x => x) as CliError;
    expect(e.code).toBe("kit_os");
    expect(e.hint).toContain(commandLine(["kit", "pack", dir, "--json"]));
    const hint = (toolBody(errorBody("deploy", e)).error as { hint: string }).hint;
    expect(hint).toContain(`rightnow_kit_pack {kit:${JSON.stringify(dir)}}`);
    expect(hint).not.toContain("rightnow_kit_pull");
    expect(e.hint).not.toContain(`kit pack ${RUN}`);
    expect(e.hint).not.toContain("kit pull");
    expect(s.calls).toEqual([]);
  });

  test("deploy accepts an accelerator read by the system without a familiar device file", async () => {
    const files = spyOn(agent, "servesKits").mockReturnValue(false);
    const read = spyOn(doctor, "gpusNamed").mockResolvedValue({
      gpu: { name: "New Board", vendor: "unknown", count: 1, memory_gb: null, driver: "unknown", runtime: null }, gpus: null,
    });
    try {
      const s = steps({ verify: "running" });
      await deploy({ id: RUN, dir: join(root, "linux-accelerator"), io }, s.steps, { ...LINUX, gpuPresent: REAL_SYSTEM.gpuPresent });
      expect(s.calls[0]).toBe("pull");
      files.mockReturnValue(true);
      read.mockResolvedValue({ gpu: null, gpus: null });
      expect(await REAL_SYSTEM.gpuPresent!()).toBe(true);
    } finally { read.mockRestore(); files.mockRestore(); }
  });

  test("after a driver repair the local retry keeps both folders and the selected download", async () => {
    const dir = join(root, "chosen kits"), model = join(root, "chosen weights");
    const files = fileSelection(RUN, "example"), workspace = "20000000-0000-4000-8000-000000000005";
    const s = steps(), system = { ...LINUX, gpuPresent: () => false };
    for (const start of [false, true]) {
      const e = await orderFollowups(RUN, { "workspace-id": workspace, "run-settings": files })(() =>
        deploy({ id: RUN, dir, model, io, gpu: "sample_gpu", expectKit: "kit_picked", on: "here", noSend: true,
          ...(start ? { start, yes: true, port: 8123, allowUnread: true } : { backgroundWarm: true }) }, s.steps, system).catch(x => x)) as CliError;
      expect(e.code).toBe("no_gpu");
      const line = e.hint!.split("\n").at(-1)!;
      for (const choice of [`rightnow deploy ${RUN}`, `--dir ${pathWord(dir)}`, `--model ${pathWord(model)}`, "--gpu sample_gpu",
        "--expect-kit kit_picked", "--on here", "--no-send", `--workspace-id ${workspace}`, `--expect-files ${files}`,
        ...(start ? ["--start", "--port 8123"] : ["--background-warm"])]) expect(line).toContain(choice);
      expect(line).not.toMatch(/--yes|--allow-unread-gpus|--post/);
      expect(e.hint).toContain("fresh approval");
    }
    const resumeKit = "b".repeat(64);
    const poll = await deploy({ id: RUN, dir, model, io, resumeKit }, s.steps, system).catch(e => e) as CliError;
    expect(poll.code).toBe("no_gpu");
    const line = poll.hint!.split("\n").at(-1)!;
    for (const flag of [`--resume-kit ${resumeKit}`, `--dir ${pathWord(dir)}`, `--model ${pathWord(model)}`, "--no-send"]) expect(line).toContain(flag);
    expect(line).not.toMatch(/--post|--start|--yes/);
    expect(poll.next).toBeUndefined();
    const report = await deploy({ id: RUN, dir, model, io, post: true }, s.steps, system).catch(e => e) as CliError;
    expect(report.hint).toContain("fresh approval");
    expect(report.hint!.split("\n").at(-1)).toContain("--post");
    expect(report.next).toBeUndefined();
    expect(s.calls).toEqual([]);
  });

  test("an unreadable GPU stops a download and points to the local diagnosis", async () => {
    const s = steps();
    const dir = join(root, "linux-nogpu");
    const e = (await deploy({ id: RUN, dir, io }, s.steps, { ...LINUX, gpuPresent: async () => false }).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["no_gpu", "machine"]);
    expect(e.message).toBe("The GPU could not be read on this computer.");
    expect(e.hint).toContain("Nothing was downloaded. Run rightnow doctor");
    expect(e.hint).toContain(`rightnow deploy ${RUN} --no-send`);
    expect(e.hint).not.toContain("--allow-unread-gpus");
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
    expect(e.hint).toContain(`for a computer without internet: rightnow kit pack ${RUN} --json.`);
    expect(s.calls).toEqual(["check"]);
  });

  test("a person reads the refusal as one failed line and the step to take, with no --json", async () => {
    const lines: string[] = [];
    const person: Io = { out: () => {}, err: (x) => lines.push(x), json: false };
    const e = (await deploy({ id: RUN, dir: join(root, "person-mac"), io: person }, steps().steps, { ...LINUX, platform: "darwin" }).catch((x) => x)) as CliError;
    const { emitError } = await import("../src/core/output.ts");
    expect(emitError(person, "deploy", e)).toBe(8);
    const text = lines.join(String.fromCharCode(10));
    expect(text.split(String.fromCharCode(10))[0]).toBe(`${m.failed} rightnow deploy runs only on Linux, on the machine with the GPUs.`);
    expect(text).toContain(`rightnow deploy ${RUN} --no-send.`);
    expect(text).not.toContain("--json");
  });

  test("--gpu goes with the line in next, and a folder that holds a kit is still pulled for it (the pull checks the GPU type)", async () => {
    const pulls: (string | undefined)[] = [];
    const home = kitHome("gpu-home");
    const s = steps({ gpuName: "NVIDIA H200", verify: "running", pull: async (_id, _dir, _io, gpu) => { pulls.push(gpu); return ok({ home: null, kit_dir: kitFolder("gpu-kit"), already: true }); } });
    const r = await deploy({ id: RUN, dir: home, gpu: "h200", io }, s.steps);
    expect(pulls).toEqual(["h200"]);
    const ref = String(r.next![0]!.arguments["resume-kit"]);
    expect(ref).toMatch(/^[0-9a-f]{64}$/);
    expect(r.next?.[0]?.argv).toEqual(["rightnow", "deploy", RUN, "--dir", kitFolder("gpu-kit"), "--model", "/models/m", "--resume-kit", ref, "--gpu", "h200", "--no-send", "--json"]);
    expect(r.next?.[0]?.arguments).toEqual({ id: RUN, dir: kitFolder("gpu-kit"), model: "/models/m", "resume-kit": ref, gpu: "h200", "no-send": true });
    // A pull that found the kit already there is no step of its own.
    expect((r.data as { steps: unknown }).steps).toEqual([{ step: "pull", result: "skipped" }, { step: "check", result: "done" }, { step: "verify", result: "started" }]);
    // Without --gpu, a folder that holds this run's kit is not pulled again.
    const plain = steps({ verify: "running" });
    await deploy({ id: RUN, dir: home, io }, plain.steps);
    expect(plain.calls).not.toContain("pull");
  });

  test("a run handoff takes the selected kit beside an older home and keeps the checked folder", async () => {
    const dir = kitHome("selected-home");
    const expectKit = "kit_next01";
    const copy = kitFolder("selected-home/kit-" + expectKit);
    const calls: unknown[] = [];
    const s = steps({ verify: "verified",
      pull: async (id, home, _io, gpu, local, installed, selected) => {
        calls.push([id, home, gpu, local, installed, selected]);
        return ok({ run_id: id, kit_dir: copy, kit_id: expectKit, home, home_current: "kit-abcdef12" });
      },
      check: async (folder) => {
        calls.push(folder);
        return ok({ run_id: RUN, kit_dir: copy, kit_id: expectKit, model_folder: root, runs_here: true, fits: { gpu: "true", engine: "true" } });
      },
      verifyLast: async (folder, model) => {
        expect([folder, model]).toEqual([copy, root]);
        return ok({ run_id: RUN, kit_dir: copy, model_folder: root, program: { verdict: "verified" }, posted: true, verdict: "verified" });
      },
    });
    const result = await deploy({ id: RUN, dir, expectKit, io, noSend: true }, s.steps);
    expect(calls).toEqual([[RUN, dir, undefined, true, false, expectKit], copy]);
    expect(result.data).toMatchObject({ state: "ready", kit_dir: copy });
    const line = (result.data as { lines: { line: string }[] }).lines[0]!.line;
    expect(line).toContain("--dir " + pathWord(copy));
    expect(line).toContain("--expect-kit " + expectKit);
    expect(line).toContain("--no-send");
  });

  test("a mismatched kit at pull, check or local Start stops before verification", async () => {
    const expectKit = "kit_picked";
    const dir = kitHome("selected-changed");
    const exact = kitFolder("selected-changed/kit-" + expectKit);
    for (const point of ["pull", "check", "folder", "start"] as const) {
      const s = steps({ verify: "none",
        pull: async () => {
          s.calls.push("pull");
          return ok({ run_id: RUN, kit_dir: exact, kit_id: point === "pull" ? "kit_other1" : expectKit });
        },
        check: async () => {
          s.calls.push("check");
          return ok({ run_id: RUN, kit_dir: point === "folder" ? dir : exact, kit_id: point === "folder" ? expectKit : "kit_other1",
            model_folder: root, runs_here: true, fits: { gpu: "true" }, warm: true });
        },
      });
      const start = point === "start";
      await expect(deploy({ id: RUN, dir: start ? exact : dir, expectKit, io, noSend: true, start, yes: start }, s.steps))
        .rejects.toMatchObject({ code: "kit_selection_changed", exit: "refused" });
      expect(s.calls).toEqual(point === "pull" ? ["pull"] : start ? ["check"] : ["pull", "check"]);
    }
  });

  test("the status read keeps the kit ID without re-pulling or starting a second check", async () => {
    const dir = kitFolder("selected-poll");
    const expectKit = "kit_test01";
    const s = steps({ verify: "running", check: async () => ok({ run_id: RUN, kit_id: expectKit, kit_dir: dir,
      model_folder: root, runs_here: true, fits: { gpu: "true", engine: "true" } }) });
    const request = { id: RUN, io, dir, model: root, expectKit, noSend: true };
    const initial = await deploy(request, s.steps);
    const read = initial.next![0]!;
    expect(read.arguments).toMatchObject({ id: RUN, dir, model: root, "expect-kit": expectKit, "no-send": true });
    const resumeKit = String(read.arguments["resume-kit"]);
    const poll = await deploy({ ...request, resumeKit }, s.steps);
    expect(poll.next).toEqual(initial.next);
    await expect(deploy({ ...request, resumeKit, expectKit: "kit_other1" }, s.steps))
      .rejects.toMatchObject({ code: "kit_selection_changed" });
    expect(s.calls).toEqual(["verifyLast", "verifyLast"]);
  });

  test("the selected kit stays in machine hints and model prompts, never on Stop", async () => {
    const expectKit = "kit_picked";
    const dir = kitFolder("exact-machine");
    const o = { id: RUN, io, dir, expectKit, noSend: true };
    const s = steps({ check: async () => ok({ run_id: RUN, kit_dir: dir, kit_id: expectKit, runs_here: true }) });
    await expect(deploy(o, s.steps, { ...LINUX, platform: "win32" })).rejects.toMatchObject({
      code: "kit_os", hint: expect.stringContaining("--expect-kit " + expectKit),
    });
    await expect(deploy({ ...o, stop: true }, s.steps)).rejects.toMatchObject({ code: "usage" });
    await expect(deploy({ ...o, expectKit: "bad/id" }, s.steps)).rejects.toMatchObject({ code: "usage" });
    const result = await deploy(o, s.steps);
    expect(result.data).toMatchObject({ state: "needs_model", input: { line: expect.stringContaining("--expect-kit " + expectKit) } });
    expect(s.calls).toEqual([]);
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
      expect((r.data as { lines: { line: string }[] }).lines[0]!.line, name).toBe(`rightnow deploy ${RUN} --dir ${pathWord(ours)} --model /models/m --gpu b200 --start --yes --no-send`);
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
      expect(e.hint).toContain("Keep --dir");
      expect(e.hint).not.toContain("rightnow deploy");
      expect(e.data).toEqual({ run: RUN, kit_dir: dir, kit_run: "run_other99" });
      // A kit folder itself is never pulled into, and nothing runs after the check.
      expect(s.calls).toEqual(["check"]);
      expect(errorBody("deploy", e)).toMatchObject({ ok: false, error: { exit: 3, retry_safe: false } });
    }
  });

  test("deploy keeps the AMD selection hint when a waiver cannot fix the selection", async () => {
    const dir = kitFolder("bad-selection");
    const invalid = async () => {
      gpuGuard({ gpu: { vendor: "amd", name: "Fixture", count: 2, memory_gb: 16, runtime: null, driver: "unknown" },
        gpus: null }, 1, { ROCR_VISIBLE_DEVICES: "1,1" }, { argv: ["rightnow", "kit", "verify"], tool: "x", arguments: {} }, true);
      throw new Error("invalid selection ran");
    };
    for (const warm of [false, true]) {
      const s = steps({ verify: "none",
        check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm }),
        warm: invalid, verifyStart: invalid });
      const e = await deploy({ id: RUN, dir, io }, s.steps).catch(x => x);
      expect(e).toBeInstanceOf(CliError);
      expect(errorBody("deploy", e)).toMatchObject({ error: { code: "gpu_selection_invalid", exit: 8, retry_safe: false } });
      expect(e.hint).toContain("ROCR_VISIBLE_DEVICES");
      expect(e.hint).not.toContain("allow-unread-gpus");
      expect(e.next).toBeUndefined();
    }
  });

  test("gpu_unread from its warm or its verify names this same deploy line with --allow-unread-gpus, and with the person's yes deploy passes the flag to both", async () => {
    const dir = kitFolder("unread");
    const unread = (words: string[]) => new CliError("gpu_unread", "This machine's GPU use could not be read, so RightNow cannot tell if an engine is serving on them.", "machine",
      unreadHint({ argv: ["rightnow", ...words, "/k", "--model", "/models/m", "--json"], tool: "x", arguments: {} }), { data: { needs: 1 } });
    const same = `rightnow deploy ${RUN} --dir ${pathWord(dir)} --model /models/m --no-send --allow-unread-gpus --json`;
    for (const [warm, words] of [[true, ["kit", "warm"]], [false, ["kit", "verify"]]] as const) {
      const s = steps({
        verify: "none",
        check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm }),
        warm: async () => { throw unread([...words]); },
        verifyStart: async () => { throw unread([...words]); },
      });
      const e = (await deploy({ id: RUN, dir, io }, s.steps).catch((x) => x)) as CliError;
      expect([e.code, e.exit, e.data]).toEqual(["gpu_unread", "machine", { needs: 1 }]);
      expect(e.hint).toBe(`Nothing was started. Check nvidia-smi, amd-smi or rocm-smi. If no engine serves on these GPUs, start it anyway: ${same}`);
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

  test("deploy promises nothing for later: --on rightnow says RightNow does not host kits, never coming soon", async () => {
    const texts: string[] = [];
    for (const v of ["none", "running", "verified", "regressed"] as const) texts.push((await deploy({ id: RUN, dir: kitFolder(`h-${v}`), io }, steps({ verify: v }).steps)).text ?? "");
    // Deploying on this machine never speaks of RightNow GPUs.
    expect(texts.join("\n").toLowerCase()).not.toContain("coming soon");
    // --on rightnow, everywhere deploy names it: its refusal, its code, its summary and its --on flag.
    const e = await deploy({ id: RUN, dir: kitFolder("i"), on: "rightnow", io }, steps().steps).catch((x) => x) as CliError;
    const { cmd } = find(["deploy"])!;
    const on = cmd.params.find((p) => p.name === "on")!.description;
    for (const said of [e.message, ERRORS.not_open_yet.meaning, ERRORS.not_open_yet.say, cmd.summary, on]) expect(said, said).toContain("RightNow does not host kits");
    // The person's own deploy --help says the same, and its --start promises no place beside a server the kit may need.
    const help = commandHelp(cmd);
    expect(help.replace(/\s+/g, " ")).toContain("rightnow is refused: RightNow does not host kits");
    expect(help).not.toContain("beside your running server");
    const all = [...texts, e.message, e.hint ?? "", ERRORS.not_open_yet.meaning, ERRORS.not_open_yet.next, ERRORS.not_open_yet.say, cmd.summary, on, help].join("\n");
    expect(all).not.toMatch(/not open yet|\btoday\b|coming soon/i);
  });
});

describe("deploy reads the kept verify whole (U2, U4, U9, row 4)", () => {
  /** A kept verify as `kit verify --last` returns it. */
  const kept = (v: Record<string, unknown>) => steps({ verifyLast: async () => ok(v) });

  test("RightNow's verdict on the numbers sent differs from the program's: not_verified with why server_differs, never ready", async () => {
    const s = kept({ program: { verdict: "verified" }, posted: true, verdict: "below_our_measure" });
    const r = await deploy({ id: RUN, dir: kitFolder("u4-differs"), io }, s.steps);
    expect(r.data).toMatchObject({ state: "not_verified", verdict: "verified", server_verdict: "below_our_measure", posted: true, why: "server_differs" });
    expect(r.exit).toBe("refused");
    expect(s.calls).not.toContain("line:serve");
    expect(textLines(r)[1]).toBe(`${m.failed} RightNow read the numbers sent as below our measure, not verified. Nothing was started.`);
    expect(r.text).not.toContain("Start beside");
  });

  test("a confirmed background send with a missing local receipt is never offered again", async () => {
    for (const verdict of ["verified", "below_our_measure"]) {
      const s = kept({ program: { verdict: "verified" }, posted: true, receipt_saved: false, verdict });
      const r = await deploy({ id: RUN, dir: kitFolder("receipt-" + verdict), io }, s.steps);
      expect(r.data).toMatchObject({ state: verdict === "verified" ? "ready" : "not_verified",
        verdict: "verified", server_verdict: verdict, posted: true, receipt_saved: false });
      expect(r.text).toContain("RightNow received the report");
      expect(r.text).not.toContain("--post");
      expect(r.next).toBeUndefined();
      if (verdict !== "verified") expect(s.calls).not.toContain("line:serve");
    }
  });

  test("a lost report on --no-send keeps its delay without offering a run read or a new verify", async () => {
    const s = steps({ verifyLast: async () => { throw lostDelivery(RUN, 12); } });
    const e = await deploy({ id: RUN, dir: kitFolder("lost-local"), io, noSend: true }, s.steps).catch(x => x);
    expect(e).toBeInstanceOf(CliError);
    const doc = errorBody("deploy", e);
    expect(doc).toMatchObject({ ok: false, error: { code: "answer_lost", retry_safe: false, data: { post_unconfirmed: true, retry_after_s: 12 } } });
    expect(doc.next).toBeUndefined();
    expect(e.hint).not.toContain("rightnow run");
    expect(s.calls).toEqual(["check"]);
  });

  test("a background report without a reply offers a run read only with --post, never another send", async () => {
    const dir = kitFolder("unconfirmed-post");
    for (const flags of [{ noSend: true }, { noSend: false }, { post: true }]) for (const verdict of ["verified", "failed"]) {
      const s = kept({ run_id: RUN, kit_dir: dir, verified_folder: "/models/m", sha256: "a".repeat(64),
        program: { verdict }, posted: false, post_unconfirmed: true, retry_after_s: 12 });
      const r = await deploy({ id: RUN, dir, io, ...flags }, s.steps);
      expect(r.data).toMatchObject({ state: verdict === "verified" ? "ready" : "not_verified",
        posted: false, post_unconfirmed: true, retry_after_s: 12 });
      expect(r.text).toContain("may already have received");
      expect(r.text).toContain("12 s");
      expect(r.text).not.toMatch(/--post|Nothing was sent|numbers were not sent/);
      if (!flags.post) expect(r.next).toBeUndefined();
      else expect(r.next).toMatchObject([{ tool: "rightnow_run", arguments: { id: RUN } }]);
    }
  });

  test("a verify whose numbers were not sent: ready, and the next step names the reviewed report", async () => {
    const dir = kitFolder("u4-unsent");
    const sha256 = "a".repeat(64);
    const unsent = kept({ run_id: RUN, kit_dir: dir, verified_folder: "/models/m", sha256, program: { verdict: "verified" }, posted: false, verdict: null }).steps;
    const r = await deploy({ id: RUN, dir, io, post: true }, unsent);
    expect(r.data).toMatchObject({ state: "ready", verdict: "verified", server_verdict: null, posted: false, why: null });
    yesApart(r);
    expect(stepsOf(r)).toEqual([{ argv: ["rightnow", "kit", "verify", dir, "--model", "/models/m", "--last", "--post", "--report-sha256", sha256, "--json"], tool: "rightnow_kit_verify", arguments: { dir, model: "/models/m", last: true, post: true, "report-sha256": sha256 } }]);
    expect(r.text).toContain(`Its numbers were not sent to the run. Send them: rightnow kit verify ${pathWord(dir)} --model /models/m --last --post --report-sha256 ${sha256}`);
    // Without --post the same result offers no send to an agent. A person can read the line for later.
    const here = await deploy({ id: RUN, dir, io }, unsent);
    expect(here.next).toBeUndefined();
    expect(here.text).toContain("Nothing was sent.");
    expect(here.text).toContain("To send its numbers later: rightnow kit verify");
    const sent = await deploy({ id: RUN, dir, io }, kept({ program: { verdict: "verified" }, posted: true, verdict: "verified" }).steps);
    expect(sent.next).toBeUndefined();
    expect(sent.data).toMatchObject({ state: "ready", server_verdict: "verified", posted: true });
  });

  test("deploy report selection follows the checked child, even if the home switches before output", async () => {
    const home = join(root, "report home");
    const child = join(home, "kit-checked1");
    const model = join(root, "measured model");
    const sha256 = "12".repeat(32);
    for (const name of ["kit-checked1", "kit-second02"]) mkdirSync(join(home, name), { recursive: true });
    writeHome(home, { run_id: RUN, current: "kit-checked1", previous: null });
    const s = steps({
      check: async () => ok({ run_id: RUN, kit_dir: child, model_folder: model, fits: { gpu: "true", engine: "true" } }),
      verifyLast: async () => {
        writeHome(home, { run_id: RUN, current: "kit-second02", previous: "kit-checked1" });
        return ok({ run_id: RUN, kit_dir: child, model_folder: null, verified_folder: model, sha256, program: { verdict: "verified" }, posted: false });
      },
    });
    const r = await deploy({ id: RUN, dir: home, model: "model-alias", io, post: true }, s.steps);
    expect(r.data).toMatchObject({ state: "ready", posted: false });
    expect(stepsOf(r)[0]?.arguments).toEqual({ dir: child, model, last: true, post: true, "report-sha256": sha256 });
    expect(r.text).toContain(`rightnow kit verify ${pathWord(child)} --model ${pathWord(model)} --last --post --report-sha256 ${sha256}`);
    expect(s.calls).toEqual(["line:rollback", "line:serve"]);
  });

  test("deploy report selection offers review only when the saved identity is missing or inconsistent", async () => {
    const dir = kitFolder("review-only");
    const model = "/models/m";
    const report = { run_id: RUN, kit_dir: dir, verified_folder: model, sha256: "a".repeat(64), program: { verdict: "verified" }, posted: false };
    for (const bad of [
      { sha256: undefined }, { sha256: "a".repeat(63) }, { sha256: "Z".repeat(64) }, { sha256: 1 },
      { kit_dir: undefined }, { kit_dir: join(root, "other") }, { run_id: "run_other" }, { posted: undefined },
      { verified_folder: null }, { verified_folder: "/elsewhere" }, { model_folder: "/elsewhere" },
      { serve_withheld: "weights_changed" }, { serve_withheld: "folder_unknown" },
    ]) {
      const r = await deploy({ id: RUN, dir, io }, kept({ ...report, ...bad }).steps);
      // A missing upload digest withholds Send. A changed kit or model also withholds Start.
      const changed = bad.kit_dir || bad.run_id || "verified_folder" in bad || bad.model_folder || bad.serve_withheld;
      expect(r.data).toMatchObject({ state: changed ? "not_verified" : "ready", posted: false });
      if (changed) {
        expect(r.exit).toBe("refused");
        expect(r.text).not.toContain("--start");
      }
      expect(r.next).toEqual([{ argv: ["rightnow", "kit", "verify", dir, "--model", model, "--last", "--json"], tool: "rightnow_kit_verify", arguments: { dir, model, last: true } }]);
      expect(r.text).toContain(`rightnow kit verify ${pathWord(dir)} --model /models/m --last --json`);
      expect(r.text).not.toContain("--post");
    }
    const local = await deploy({ id: RUN, dir, io, noSend: true }, kept({ ...report, sha256: undefined }).steps);
    expect(local.next).toMatchObject([{ tool: "rightnow_kit_verify", arguments: { dir, model, last: true } }]);
    expect(local.text).toContain("--last --json");
    expect(local.text).not.toContain("--post");
  });

  test("a load the kit was priced on that the verify did not measure fails the check: not_verified, why priced_load_missing", async () => {
    const r = await deploy({ id: RUN, dir: kitFolder("rn820-missing"), io }, kept({ program: { verdict: "verified" }, posted: true, verdict: "verified", priced: { loads: [1, 8], missing: [8] } }).steps);
    expect(r.data).toMatchObject({ state: "not_verified", why: "priced_load_missing", missing_loads: [8] });
    expect(textLines(r)[1]).toBe(`${m.failed} Verify did not measure the load the kit was priced on (8 requests at once). Nothing was started.`);
    // Every priced load measured, or a kit that names none (every kit made before): ready, as before.
    for (const priced of [{ loads: [1, 8], missing: [] }, null]) {
      const ok8 = await deploy({ id: RUN, dir: kitFolder("rn820-all"), io }, kept({ program: { verdict: "verified" }, posted: true, verdict: "verified", priced }).steps);
      expect((ok8.data as { state: string }).state).toBe("ready");
    }
  });

  test("a kept verified result on a machine whose GPU is not read as the kit's: not_verified, why gpu_differs, never ready", async () => {
    const s = steps({ verifyLast: async () => ok({ program: { verdict: "verified" }, posted: true, verdict: "verified" }),
      check: async () => ok({ run_id: RUN, fits: { gpu: "unknown", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false }) });
    const r = await deploy({ id: RUN, dir: kitFolder("gpu-unread"), io }, s.steps);
    expect(r.data).toMatchObject({ state: "not_verified", why: "gpu_differs" });
    expect(r.exit).toBe("refused");
    expect(textLines(r)[1]).toBe(`${m.failed} This machine's GPU is not read as the one the kit was made for, so its verify does not count here. Nothing was started.`);
    expect(s.calls).not.toContain("line:serve");
  });

  test("a verify that did not pass says the program's own note, quoted, under its rows", async () => {
    const r = await deploy({ id: RUN, dir: kitFolder("u10-note"), io }, kept({ program: { verdict: "failed", why: "the engine with the kit did not start" }, posted: true, verdict: "failed" }).steps);
    expect(r.data).toMatchObject({ state: "not_verified", why: "program", verdict: "failed" });
    expect(textLines(r).at(-1)).toMatch(/^  Its note +"the engine with the kit did not start"$/);
  });

  test("a model folder of another revision than the kit pins: model_revision_differs, and nothing is verified on it", async () => {
    const s = steps({ verify: "verified", check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/hf/snapshots/b", model_matches: "false", model: { repo: "org/m", revision: "a".repeat(40) }, warm: false }) });
    const e = (await deploy({ id: RUN, dir: kitFolder("u2-revision"), io }, s.steps).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["model_revision_differs", "usage"]);
    expect(e.data).toMatchObject({ revision: "a".repeat(40), model_dir: "/hf/snapshots/b" });
    expect(s.calls).not.toContain("verifyLast");
    expect(s.calls).not.toContain("verifyStart");
  });

  test("a kept verify of other weights reads as none (verify_not_run from --last --model): a new verify starts for this folder", async () => {
    const asked: string[] = [];
    const s = steps({
      verify: "none",
      verifyLast: async (_dir, model) => { asked.push(model); throw notRun(); },
      verifyStart: async (_dir, model) => { asked.push(`start ${model}`); return ok({ state: "running" }); },
    });
    const r = await deploy({ id: RUN, dir: kitFolder("u2-other"), model: "/models/b", io }, s.steps);
    expect((r.data as { state: string }).state).toBe("verifying");
    expect(asked).toEqual(["/models/b", "start /models/b"]);
  });

  test("verifying carries where the verify is, how long it has run, its limit and when to read again", async () => {
    const running = steps({ verify: "running", verifyLast: async () => ok({ state: "running", phase: "measuring", seconds: 754, limit_s: 7200 }) });
    const r = await deploy({ id: RUN, dir: kitFolder("u9-running"), io }, running.steps);
    expect(r.data).toMatchObject({ state: "verifying", phase: "measuring", seconds: 754, limit_s: 7200, poll_after_s: 60 });
    expect(textLines(r)[1]).toBe(`${m.going} Verify    still runs in the background, measuring, 12 min in`);
    // Just started: checking, at 0 s, with the limit kit check names.
    const started = await deploy({ id: RUN, dir: join(root, "u9-start"), io }, steps({ verify: "none",
      check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false, verify_limit_s: 3600 }) }).steps);
    expect(started.data).toMatchObject({ state: "verifying", phase: "checking", seconds: 0, limit_s: 3600, poll_after_s: 60 });
  });
});
