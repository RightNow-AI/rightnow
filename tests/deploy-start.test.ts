import { withBackground } from "./deploy-background.ts";
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, closeSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readGpus } from "../src/machine/doctor.ts";
import { reserveGpus } from "../src/kit/local.ts";
import { agentAbove } from "../src/core/agent.ts";
import { bool, parse, str } from "../src/core/args.ts";
import { CliError } from "../src/core/errors.ts";
import { RESULT_SCHEMA, emit, emitError, errorBody, type Io, type Result } from "../src/core/output.ts";
import { pathWord } from "./path-word.ts";
import { DEPLOY_COMMAND, deploy, type DeploySteps } from "../src/kit/deploy.ts";
import { containerFacts } from "../src/core/container.ts";
import { DEPLOY_RECORD, deployRecord, observeDeploy, openServeLog, REAL_SYSTEM, selectionOf, SERVE_LOG, type StartSystem } from "../src/kit/deploy-start.ts";
import { writeHome } from "../src/kit/home.ts";
import { MANIFEST_FILE } from "../src/kit/pull.ts";
import { toolList } from "../src/mcp.ts";
import { stepsOf } from "./steps.ts";

// deploy --start --yes and --stop under its conditions: a start only from the person's own shell (the entry
// point says so in code), Linux, not root, the kit checked again right before, a free integer port, argv never a shell
// string, a 0600 log, no request logging, and a stop only of what deploy itself started.

const RUN = "run_start01";
const root = mkdtempSync(join(import.meta.dir, "../tmp-test-start-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
function stopFrom(result: Result, run: string, dir: string) {
  const line = (result.data as { stop_line: string }).stop_line;
  const prefix = `rightnow deploy ${run} --dir ${pathWord(dir)} --stop --stop-instance `;
  expect(line.startsWith(prefix)).toBe(true);
  expect(line.slice(prefix.length)).toMatch(/^[0-9a-f]{32}$/);
  return line;
}

const shell: Io = { out: () => {}, err: () => {}, json: true, entry: "shell" };
const ok = (data: Record<string, unknown>): Result => ({ command: "x", data, text: "" });

const SERVE = "#!/bin/sh\nexec python3 -m vllm.entrypoints.openai.api_server \"$@\"\n";

/** A kit folder given with --dir itself: its signed list names this run. */
function kit(name: string, serve = SERVE): string {
  const d = join(root, name);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, MANIFEST_FILE), JSON.stringify({ run_id: RUN }));
  writeFileSync(join(d, "serve.sh"), serve);
  return d;
}

/** The layout kit pull leaves: a kit home (rightnow-kit.json naming kit-<id>) with the kit folder in it. */
function kitHome(name: string): { home: string; kit: string } {
  const home = join(root, name);
  const k = join(home, "kit-abcdef12");
  mkdirSync(k, { recursive: true });
  writeFileSync(join(k, MANIFEST_FILE), JSON.stringify({ run_id: RUN }));
  writeFileSync(join(k, "serve.sh"), SERVE);
  writeHome(home, { run_id: RUN, current: "kit-abcdef12", previous: null });
  return { home, kit: k };
}

function steps(o: { verdict?: string; verifiedRun?: string; gpu?: string; run?: string } = {}): DeploySteps {
  return {
    pull: async () => ok({}),
    check: async () => ok({ run_id: o.run ?? RUN, order: { engine: "vllm", engine_version: "0.11.0", gpu_count: 1, gpu_name: "NVIDIA B200" }, fits: { gpu: o.gpu ?? "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false }),
    warm: async () => ok({}),
    verifyLast: async () => ok({ run_id: o.verifiedRun ?? RUN, program: { verdict: o.verdict ?? "verified" } }),
    verifyStart: async () => ok({}),
    line: async (name) => ok(name === "serve" ? { line: "rightnow kit serve /k --model /models/m --run", port: 8001, health_url: "http://127.0.0.1:8001/health" } : { line: "rightnow kit rollback /k --run" }),
  };
}

// Match the append descriptor handed to the detached process, without starting one.
function markLog(o: Parameters<StartSystem["spawnDetached"]>[1]): void {
  const fd = openSync(o.log, "a", 0o600);
  try { o.logOpened?.(fd); } finally { closeSync(fd); }
}

function system(over: Partial<StartSystem> & { free?: boolean } = {}) {
  const calls: { spawn: { argv: string[]; cwd: string; log: string }[]; stopped: number[]; written: Record<string, string>; removed: string[]; reserved: string[] } = { spawn: [], stopped: [], written: {}, removed: [], reserved: [] };
  const files: Record<string, string> = {};
  const disk = (path: string): string | null => { try { return readFileSync(path, "utf8"); } catch { return null; } };
  const base: StartSystem = {
    platform: "linux",
    isRoot: () => false,
    portFree: async () => over.free ?? true,
    readText: (path) => files[path] ?? disk(path),
    // A record on disk is read first (a test that writes one), then the one this stand-in keeps.
    readRecord: (path) => { const t = disk(path) ?? files[path] ?? null; return t === null ? null : { text: t }; },
    reserve: (path, text) => { if (files[path] !== undefined || existsSync(path)) return false; calls.reserved.push(path); files[path] = text; return true; },
    serveEnv: async () => ({ MODEL: "/models/m" }),
    spawnDetached: (argv, o) => { calls.spawn.push({ argv, cwd: o.cwd, log: o.log }); return 4242; },
    proc: () => ({ start: "123456", session: 4242, cmdline: "sh serve.sh --host 127.0.0.1 --port 8001" }),
    bootId: () => "boot-1",
    listener: () => "socket:[1]",
    stopGroup: (pid) => { calls.stopped.push(pid); },
    writePrivate: (path, text) => { calls.written[path] = text; files[path] = text; },
    remove: (path) => { calls.removed.push(path); delete files[path]; },
  };
  return { calls, files, sys: { ...base, ...over } as StartSystem };
}

const refused = async (p: Promise<unknown>): Promise<CliError> => {
  const e = await p.catch((x) => x);
  expect(e).toBeInstanceOf(CliError);
  return e as CliError;
};

describe("after the start, while the kit deploy started still runs", () => {
  const order = { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" };
  const on = (machineGpus: number): DeploySteps => ({
    ...steps(),
    check: async () => ok({ run_id: RUN, order, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false, machine_gpus: machineGpus }),
    verifyLast: async () => ok({ run_id: RUN, program: { verdict: "verified" }, posted: true, verdict: "verified" }),
  });

  test("the final guard gets the maker from the signed order", async () => {
    const seen: (string | undefined)[] = [];
    const s = system({ guardGpus: async (_need, _again, _allow, vendor) => { seen.push(vendor); } });
    await deploy({ id: RUN, dir: kit("second-driver"), io: shell, start: true, yes: true }, on(1), s.sys);
    expect(seen).toEqual([order.gpu_vendor]);
  });

  test("a selection unconfirmed at the Serve preview withholds a deployment even after a successful read", async () => {
    const dir = kit("saved-before-preview");
    const s = system();
    const reviewed = on(1);
    const changed: DeploySteps = { ...reviewed, line: async (name, ...rest) => name === "serve"
      ? ok({ line: "rightnow kit serve /k --model /models/m --run", port: 8001, model_status: "unconfirmed" })
      : reviewed.line(name, ...rest) };
    for (const start of [false, true]) {
      const r = await deploy({ id: RUN, dir, io: shell, start, yes: start, noSend: true }, changed, s.sys);
      expect(r).toMatchObject({ exit: "refused", data: { state: "not_verified", why: "selection_changed", rollback_line: null } });
      expect(r.text).not.toContain("--start");
      expect(r.text).not.toContain("kit serve");
      expect(r.next).toMatchObject([{ tool: "rightnow_kit_verify", arguments: { dir, last: true } }]);
    }
    expect(s.calls.reserved).toEqual([]);
    expect(s.calls.spawn).toEqual([]);
    expect(s.calls.stopped).toEqual([]);
  });

  test("a missing or invalid recorded port never falls back to the proposed kit port", async () => {
    const dir = kit("incomplete-record"), s = system();
    for (const port of [undefined, null, 0, 1.5, 1023, 8001.5, 65536, "8001"]) {
      s.files[join(dir, deployRecord(RUN))] = JSON.stringify({
        run: RUN, pid: 4242, session: 4242, start: "123456", boot_id: "boot-1", selection: selectionOf(dir, "/models/m"), port,
      });
      const r = await deploy({ id: RUN, dir, io: shell, noSend: true }, on(1), s.sys);
      expect(r.data).toMatchObject({ state: "ready", kit_port: 8001, started: { pid: 4242, port: null }, port: null, health_url: null, serve_line: null, rollback_line: null });
      expect((r.data as { lines: unknown }).lines).toEqual([
        { name: "stop_kit", line: expect.stringContaining("--stop --stop-instance "), theirs: false },
      ]);
      expect(r.text).toContain("no confirmed port");
      expect(r.text).not.toMatch(/Move traffic|Roll back|kit rollback|--start/);
      expect(r.next).toBeUndefined();
    }
    expect(s.calls.spawn).toEqual([]);
    expect(s.calls.stopped).toEqual([]);
  });

  test("an unknown recorded port cannot justify a second start or a port in Stop output", async () => {
    const { home, kit: child } = kitHome("old-port"), model = join(root, "old weights");
    const st: DeploySteps = {
      ...on(1),
      check: async () => ok({ run_id: RUN, kit_dir: child, order, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: model, warm: false, machine_gpus: 1 }),
      verifyLast: async () => ok({ run_id: RUN, kit_dir: child, verified_folder: model, program: { verdict: "verified" }, posted: true }),
    };
    for (const port of [undefined, 100, -10, 8001.2, 65536, "8001"]) {
      const s = system();
      s.files[join(home, deployRecord(RUN))] = JSON.stringify({
        run: RUN, pid: 4242, session: 4242, start: "123456", boot_id: "boot-1", selection: selectionOf(child, model), port,
      });
      for (const dir of [home, child]) {
        const err = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true, port: 8003 }, st, s.sys));
        expect(err).toMatchObject({ code: "already_started", data: { pid: 4242, port: null } });
        expect(err.hint).toContain("--stop-instance ");
        expect(err.hint).not.toContain(" on port ");
      }
      expect(s.calls.spawn).toEqual([]);
      expect(s.calls.stopped).toEqual([]);
      const done = await deploy({ id: RUN, dir: home, io: shell, stop: true }, st, s.sys);
      expect(done.data).toMatchObject({ state: "stopped", pid: 4242, port: null });
      expect(done.text).not.toContain("port ");
      expect(s.calls.stopped).toEqual([4242]);
    }
  });

  test("conflicting home and child records retain the chosen Stop without guessing a traffic destination", async () => {
    const { home, kit: child } = kitHome("conflicting-ports"), s = system();
    const model = join(root, "checked weights");
    const same = { run: RUN, pid: 4242, session: 4242, start: "123456", boot_id: "boot-1", selection: selectionOf(child, model), port: 8001 };
    const st: DeploySteps = {
      ...on(1),
      check: async () => ok({ run_id: RUN, kit_dir: child, order, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: model, warm: false, machine_gpus: 1 }),
      verifyLast: async () => ok({ run_id: RUN, kit_dir: child, verified_folder: model, program: { verdict: "verified" }, posted: true }),
    };
    s.files[join(home, deployRecord(RUN))] = JSON.stringify(same);
    for (const delta of [{ port: 8002 }, { launch: "another" }]) {
      s.files[join(child, deployRecord(RUN))] = JSON.stringify({ ...same, ...delta });
      for (const dir of [home, child]) {
        const r = await deploy({ id: RUN, dir, io: shell, noSend: true }, st, s.sys);
        expect(r.data).toMatchObject({ state: "ready", started: { pid: 4242, port: null }, port: null, health_url: null, serve_line: null, rollback_line: null });
        const lines = (r.data as { lines: { name: string; line: string }[] }).lines;
        expect(lines.map(x => x.name)).toEqual(["stop_kit"]);
        expect(lines[0]!.line).toContain("--dir " + pathWord(dir) + " --stop --stop-instance ");
        expect(r.text).toContain("records disagree");
        expect(r.text).not.toMatch(/Move traffic|Roll back|kit rollback|--start/);
        expect(r.next).toBeUndefined();
      }
    }
    s.files[join(child, deployRecord(RUN))] = JSON.stringify(same);
    const matching = await deploy({ id: RUN, dir: home, io: shell, noSend: true }, st, s.sys);
    expect(matching.data).toMatchObject({ port: 8001, health_url: "http://127.0.0.1:8001/health" });
    expect(s.calls.spawn).toEqual([]);
    expect(s.calls.stopped).toEqual([]);
  });

  test("deploy retains a matching launch and its stop line without identifying the listener", async () => {
    const dir = kit("runs-switch");
    const s = system();
    const started = await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, on(1), s.sys);
    const stop = stopFrom(started, RUN, dir);
    const r = await deploy({ id: RUN, dir, io: shell }, on(1), s.sys);
    expect(r.data).toMatchObject({ state: "ready", started: { pid: 4242, port: 8001 }, port: 8001, switch: true, health_url: "http://127.0.0.1:8001/health", rollback_line: `${stop} && rightnow kit rollback /k --run` });
    expect((r.data as { lines: unknown }).lines).toEqual([
      { name: "move_traffic", line: null, theirs: true },
      { name: "stop_kit", line: stop, theirs: false },
      { name: "roll_back", line: `${stop} && rightnow kit rollback /k --run`, theirs: false },
    ]);
    expect(r.text).toContain("A process started by deploy is running (pid 4242). It recorded port 8001.");
    expect(r.text).toContain("This check did not identify the service on that port.");
    expect(r.text).toContain("confirm any expected optimizations in this start's log, then");
    expect(r.text).toContain("Only clients or a proxy on this machine can reach 127.0.0.1.");
    expect(r.text).toContain("run the whole line in Bash on the Linux kit host");
    expect(r.text).toContain("after the kit stops, it starts stock vllm 0.11.0 here");
    expect(r.text).toContain("confirm stock is serving before moving traffic");
    expect(r.text).not.toMatch(/--start|Stop serving|Start beside/);
    expect(s.calls.spawn).toHaveLength(1);
  });

  for (const [label, file] of [["legacy", DEPLOY_RECORD], ["per-run", deployRecord(RUN)]] as const) {
    test(`a ${label} record without a selection identifies the process only, even in the exact kit folder`, async () => {
      const dir = kit(`unidentified-${label}`), s = system();
      s.files[join(dir, file)] = JSON.stringify({ run: RUN, pid: 4242, port: 8001, start: "123456", boot_id: "boot-1" });
      const r = await deploy({ id: RUN, dir, io: shell, noSend: true }, on(1), s.sys);
      expect(r.data).toMatchObject({ state: "ready", started: { pid: 4242, port: 8001 }, serve_line: null, health_url: null, rollback_line: null });
      expect((r.data as { lines: unknown }).lines).toEqual([
        { name: "stop_kit", line: expect.stringContaining("--stop --stop-instance "), theirs: false },
      ]);
      expect(r.text).toContain("The running process has no record of which model it started.");
      expect(r.text).not.toMatch(/It was verified here|Move traffic|Roll back|kit rollback/);
      expect(r.next).toBeUndefined();
      expect(s.calls.spawn).toEqual([]);
      expect(s.calls.stopped).toEqual([]);
    });
  }

  test("an explicit switch port stays on the recorded loopback endpoint through Stock", async () => {
    const dir = kit("switch-port-moved"), s = system();
    const started = await deploy({ id: RUN, dir, io: shell, start: true, yes: true, port: 8123 }, on(1), s.sys);
    const stop = stopFrom(started, RUN, dir);
    const r = await deploy({ id: RUN, dir, io: shell }, on(1), s.sys);
    const address = " -- --host 127.0.0.1 --port 8123";
    const stock = stop + " && rightnow kit rollback /k --run" + address;
    expect(r.data).toMatchObject({ state: "ready", port: 8123, kit_port: 8001, health_url: "http://127.0.0.1:8123/health",
      serve_line: "rightnow kit serve /k --model /models/m --run" + address, rollback_line: stock });
    expect((r.data as { lines: { name: string; line: string }[] }).lines.find(l => l.name === "roll_back")?.line).toBe(stock);
    expect(r.text).toContain(stock);
    expect(s.calls.spawn).toHaveLength(1);
    expect(s.calls.stopped).toEqual([]);
  });

  test("beside their own server, on the port it was moved to: the way back is their server, so Roll back only stops the kit", async () => {
    const dir = kit("runs-beside");
    const s = system();
    const started = await deploy({ id: RUN, dir, io: shell, start: true, yes: true, port: 8005 }, on(8), s.sys);
    const stop = stopFrom(started, RUN, dir);
    const r = await deploy({ id: RUN, dir, io: shell }, on(8), s.sys);
    expect(r.data).toMatchObject({ state: "ready", started: { pid: 4242, port: 8005 }, port: 8005, kit_port: 8001, switch: false, health_url: "http://127.0.0.1:8005/health", rollback_line: stop });
    expect(r.text).toContain("point your traffic back to your own server first");
  });

  test("once it ended, or when its pid is another process's, the lines are the first start's again", async () => {
    const dir = kit("runs-ended");
    const s = system();
    await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, on(1), s.sys);
    for (const proc of [() => null, () => ({ start: "999", session: 4242, cmdline: "other" })] as StartSystem["proc"][]) {
      const r = await deploy({ id: RUN, dir, io: shell }, on(1), { ...s.sys, proc });
      expect((r.data as { started?: unknown }).started).toBeUndefined();
      expect((r.data as { lines: { name: string }[] }).lines.map((l) => l.name)).toEqual(["stop_serving", "start_kit", "move_traffic", "roll_back"]);
    }
  });
});

describe("deploy --start --yes", () => {
  test("from the person's shell, a verified kit starts from an argv array on 127.0.0.1, its log in the kit folder, and the pid is recorded", async () => {
    const dir = kit("a");
    const s = system();
    const r = await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
    expect(s.calls.spawn).toEqual([{ argv: ["sh", "serve.sh", "--host", "127.0.0.1", "--port", "8001"], cwd: dir, log: join(dir, SERVE_LOG) }]);
    expect(r.data).toMatchObject({ state: "started", pid: 4242, port: 8001, health_url: "http://127.0.0.1:8001/health" });
    const rec = JSON.parse(s.calls.written[join(dir, deployRecord(RUN))]!);
    expect(rec).toMatchObject({ pid: 4242, start: "123456", cmdline: "sh serve.sh --host 127.0.0.1 --port 8001", port: 8001, run: RUN });
    expect(r.text).toContain("Your server was not touched.");
  });

  test("the layout kit pull leaves (a kit home naming kit-<id>): the kit starts from its own folder, its record stays in the home, and the stop line it prints stops it", async () => {
    const { home, kit: k } = kitHome("layout");
    const s = system();
    const pulls: string[] = [];
    const st: DeploySteps = { ...steps(), pull: async () => { pulls.push("pull"); return ok({}); } };
    const r = await deploy({ id: RUN, dir: home, io: shell, start: true, yes: true }, st, s.sys);
    // The home of this run's kit is not pulled into again.
    expect(pulls).toEqual([]);
    expect(s.calls.spawn).toEqual([{ argv: ["sh", "serve.sh", "--host", "127.0.0.1", "--port", "8001"], cwd: k, log: join(k, SERVE_LOG) }]);
    expect(r.data).toMatchObject({ state: "started", kit_dir: k, log: join(k, SERVE_LOG) });
    // The record stays in the folder deploy was given, where --stop reads it, whatever kit the home names later.
    expect(Object.keys(s.calls.written)).toEqual([join(home, deployRecord(RUN))]);
    writeFileSync(join(home, deployRecord(RUN)), s.calls.written[join(home, deployRecord(RUN))]!);
    const stop = stopFrom(r, RUN, home);
    expect(r.text).toEndWith(`To stop only this kit: ${stop}\nBack to the original: point your traffic at your own server, then stop the kit.`);
    // The stop line is said, never a next step: once traffic is on the kit, stopping it stops the person's serving.
    expect(r.next).toBeUndefined();
    const stopped = await deploy({ id: RUN, dir: home, io: shell, stop: true }, st, s.sys);
    expect((stopped.data as { state: string }).state).toBe("stopped");
    expect(s.calls.stopped).toEqual([4242]);
  });

  test("a saved selection can move while the same deployed process remains, and disappears only on Stop", async () => {
    const { home, kit: k } = kitHome("moved-selection");
    const s = system();
    const st = steps();
    const started = await deploy({ id: RUN, dir: home, io: shell, start: true, yes: true }, st, s.sys);
    expect(started.data).toMatchObject({ state: "started" });
    const key = selectionOf(k, "/models/m");
    const pairs = new Map<string, "current" | "previous">([[key, "current"]]);
    const inspect = () => observeDeploy(RUN, [home, k], pairs, s.sys);
    expect(inspect()).toEqual({ state: "matched", folders: "current" });
    pairs.set(key, "previous");
    expect(inspect()).toEqual({ state: "matched", folders: "previous" });
    pairs.clear();
    expect(inspect()).toEqual({ state: "matched", folders: null });
    expect(s.calls.spawn).toHaveLength(1);
    expect(s.calls.stopped).toEqual([]);
    expect(s.calls.removed).toEqual([]);
    const stopped = await deploy({ id: RUN, dir: home, io: shell, stop: true }, st, s.sys);
    expect(stopped.data).toMatchObject({ state: "stopped" });
    expect(inspect()).toEqual({ state: "not_recorded", folders: null });
    expect(s.calls.stopped).toEqual([4242]);
  });

  test("two runs that share one folder keep a record each: stopping one never stops the other, and the start line deploy prints for the second names its own kit folder", async () => {
    const OTHER = "run_start02";
    const { home, kit: kitA } = kitHome("shared");
    const kitB = join(home, "kit-bbbbbb02");
    mkdirSync(kitB, { recursive: true });
    writeFileSync(join(kitB, MANIFEST_FILE), JSON.stringify({ run_id: OTHER }));
    writeFileSync(join(kitB, "serve.sh"), SERVE);
    // A machine where each spawn is its own process, and the records are real files.
    const live = new Map<number, string>();
    let pid = 100;
    const s = system({
      spawnDetached: (argv, o) => { s.calls.spawn.push({ argv, cwd: o.cwd, log: o.log }); live.set(++pid, o.cwd); return pid; },
      proc: (p) => (live.has(p) ? { start: `t${p}`, session: p, cmdline: "sh serve.sh" } : null),
      stopGroup: (p) => { s.calls.stopped.push(p); live.delete(p); },
      writePrivate: (path, text) => { s.calls.written[path] = text; writeFileSync(path, text); },
      remove: (path) => { s.calls.removed.push(path); rmSync(path, { force: true }); },
    });
    const pulls: string[] = [];
    const ofB: DeploySteps = { ...steps({ run: OTHER, verifiedRun: OTHER }), pull: async (id, _dir, _io, _gpu, noSend, existingOnly) => {
      pulls.push(existingOnly && noSend ? "identify" : id);
      return ok({ home: null, home_current: null, kit_dir: kitB, already: true });
    } };
    // Run A starts from its own home. Run B, deployed with --dir naming that home, gets its kit pulled beside A's.
    await deploy({ id: RUN, dir: home, io: shell, start: true, yes: true }, steps(), s.sys);
    const ready = await deploy({ id: OTHER, dir: home, io: shell }, ofB, s.sys);
    const line = (ready.data as { lines: { line: string }[] }).lines[0]!.line;
    // The start line names B's own kit folder, so run as printed it opens B's kit at once and asks RightNow nothing.
    expect(line).toBe(`rightnow deploy ${OTHER} --dir ${pathWord(kitB)} --model /models/m --start --yes --no-send`);
    pulls.length = 0;
    const b = await deploy({ id: OTHER, dir: kitB, io: shell, start: true, yes: true, port: 9001 }, ofB, s.sys);
    expect(pulls).toEqual([]);
    expect(s.calls.spawn.map((c) => c.cwd)).toEqual([kitA, kitB]);
    expect(Object.keys(s.calls.written).sort()).toEqual([join(home, deployRecord(RUN)), join(kitB, deployRecord(OTHER))].sort());
    // B started by hand from the shared home too: its record is its own, beside A's, never over it.
    await deploy({ id: OTHER, dir: home, io: shell, start: true, yes: true, port: 9002 }, ofB, s.sys);
    expect(pulls).toEqual(["identify"]);
    expect(JSON.parse(readFileSync(join(home, deployRecord(RUN)), "utf8"))).toMatchObject({ pid: 101, run: RUN });
    expect(JSON.parse(readFileSync(join(home, deployRecord(OTHER)), "utf8"))).toMatchObject({ pid: 103, run: OTHER });
    // A's stop line stops A's kit alone.
    const stopA = await deploy({ id: RUN, dir: home, io: shell, stop: true }, steps(), s.sys);
    expect(stopA.data).toMatchObject({ state: "stopped", run: RUN, pid: 101 });
    expect(s.calls.stopped).toEqual([101]);
    expect(existsSync(join(home, deployRecord(OTHER)))).toBe(true);
    // B's own stop lines stop B's kits.
    stopFrom(b, OTHER, kitB);
    await deploy({ id: OTHER, dir: kitB, io: shell, stop: true }, ofB, s.sys);
    await deploy({ id: OTHER, dir: home, io: shell, stop: true }, ofB, s.sys);
    expect(s.calls.stopped).toEqual([101, 102, 103]);
  });

  test("an explicit GPU that differs from the cached kit never reaches a server start", async () => {
    const { home } = kitHome("another-gpu-start");
    const s = system();
    const st: DeploySteps = { ...steps(), pull: async () => { throw new Error("No pull on Start"); } };
    const result = await refused(deploy({ id: RUN, dir: home, gpu: "b20", io: shell, start: true, yes: true }, st, s.sys));
    expect(result.code).toBe("kit_not_offered");
    expect(s.calls.spawn).toEqual([]);
  });

  test("--start with --gpu in this run's own home asks RightNow nothing: the pull is skipped and the kit that was verified starts", async () => {
    const { home, kit: k } = kitHome("gpu-start");
    const s = system();
    const pulls: string[] = [];
    const st: DeploySteps = { ...steps(), pull: async (id) => { pulls.push(id); return ok({}); } };
    const r = await deploy({ id: RUN, dir: home, gpu: "b200", io: shell, start: true, yes: true }, st, s.sys);
    expect(pulls).toEqual([]);
    expect(r.data).toMatchObject({ state: "started", kit_dir: k });
  });

  test("a start that reaches deploy from the MCP server, or with no entry point, refuses and gives the line; nothing spawns", async () => {
    const ios: Io[] = [{ ...shell, entry: "mcp" }, { out: () => {}, err: () => {}, json: true }];
    for (const io of ios) {
      const s = system();
      const e = await refused(deploy({ id: RUN, dir: kit(`b-${io.entry ?? "none"}`), io, start: true, yes: true }, steps(), s.sys));
      expect(e.code).toBe("start_refused");
      expect(e.hint).toContain("rightnow kit serve /k --model /models/m --run");
      expect(s.calls.spawn).toEqual([]);
    }
  });

  test("a shell with no terminal on stdin (an agent's command tool) refuses and hands the person the exact line; nothing spawns", async () => {
    const dir = kit("tty");
    const s = system({ person: () => false });
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true, port: 8123 }, steps(), s.sys));
    expect(e.code).toBe("start_refused");
    // The line carries the folder and the model this deploy used, so it starts the very kit that was verified.
    const line = `rightnow deploy ${RUN} --dir ${pathWord(dir)} --model /models/m --start --yes --port 8123 --no-send`;
    expect(e.data).toEqual({ line });
    expect(e.hint).toContain(line);
    expect(s.calls.spawn).toEqual([]);
    // With --gpu too, and with no --port none is added.
    const g = await refused(deploy({ id: RUN, dir, gpu: "b200", model: "/data/models/x", io: shell, start: true, yes: true }, steps(), s.sys));
    expect(g.data).toEqual({ line: `rightnow deploy ${RUN} --dir ${pathWord(dir)} --model /data/models/x --gpu b200 --start --yes --no-send` });
  });

  test.skipIf(process.platform !== "linux")("whether a person types here is asked of the programs above this one too", () => {
    const code = `Object.defineProperty(process.stdin, "isTTY", { value: true }); const { REAL_SYSTEM } = await import(${JSON.stringify(join(import.meta.dir, "../src/kit/deploy-start.ts"))}); console.log(REAL_SYSTEM.person({ entry: "shell", json: false, tty: { out: true, err: true } }))`;
    // The mark is taken from the program itself, and the shell that started it still has it.
    const says = (mark: object) => { const p = Bun.spawnSync(["sh", "-c", '"$@"; exit 0', "sh", "env", "-u", "CLAUDECODE", process.execPath, "--no-env-file", "-e", code], { env: { PATH: process.env.PATH, HOME: root, ...mark }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 30_000 }); return p.stdout.toString().trim() || p.stderr.toString(); };
    expect([says({ CLAUDECODE: "1" }), says({ CI: "true" }), says({})]).toEqual(["false", "false", String(!agentAbove())]);
  });

  test("--start needs --yes typed with it, and --yes or --port alone are usage errors", async () => {
    const dir = kit("c");
    for (const o of [{ start: true }, { yes: true }, { port: 9000 }, { start: true, yes: true, stop: true }]) {
      const e = await refused(deploy({ id: RUN, dir, io: shell, ...o }, steps(), system().sys));
      expect(e.exit, JSON.stringify(o)).toBe("usage");
    }
    // --start alone names this call's line with both. The agent reads that only the person's yes types them; the person
    // reads it plainly.
    const s = system();
    const e = await refused(deploy({ id: RUN, dir, model: "/models/m", gpu: "b200", port: 8123, io: shell, start: true }, steps(), s.sys));
    const line = `rightnow deploy ${RUN} --dir ${pathWord(dir)} --model /models/m --gpu b200 --start --yes --port 8123 --no-send`;
    expect([e.code, e.message]).toEqual(["usage", "--start needs --yes with it."]);
    // The kit may start beside their server or in its place (a kit that needs every GPU here): the hint says neither.
    expect(e.hint).toBe(`Type both only after the person said yes to starting the kit: ${line}`);
    const lines: string[] = [];
    emitError({ out: () => {}, err: (x) => lines.push(x), json: false }, "deploy", e);
    expect(lines.join(" ").replace(/\s+/g, " ")).toContain(`Type both once you are sure: ${line}`);
    expect(lines.join(" ")).not.toContain("the person");
    const body = JSON.stringify(errorBody("deploy", e));
    expect(body).toContain("after the person said yes");
    expect(body).not.toContain("once you are sure");
    expect(s.calls.spawn).toEqual([]);
  });

  test("root: nothing starts, and the line is given. Not Linux: kit_os before any step, and nothing starts", async () => {
    const s = system({ isRoot: () => true });
    const e = await refused(deploy({ id: RUN, dir: kit("d-isRoot"), io: shell, start: true, yes: true }, steps(), s.sys));
    expect(e.code).toBe("start_refused");
    expect(s.calls.spawn).toEqual([]);
    const mac = system({ platform: "darwin" });
    const off = await refused(deploy({ id: RUN, dir: kit("d-platform"), io: shell, start: true, yes: true }, steps(), mac.sys));
    expect([off.code, off.exit]).toEqual(["kit_os", "machine"]);
    expect(mac.calls.spawn).toEqual([]);
  });

  test("a missing reviewed folder never downloads a replacement on Start or a poll for a recorded slot", async () => {
    const { home, kit: child } = kitHome("vanished");
    const replacement = kit("replacement");
    const operations: string[] = [];
    const script: DeploySteps = { ...steps(), pull: async () => { operations.push("pull"); return ok({ kit_dir: replacement }); } };
    const s = system();
    const start = (dir: string) => deploy({ id: RUN, dir, io: shell, start: true, yes: true }, script, s.sys);
    const missing = join(home, "kit-earlier");
    writeHome(home, { run_id: RUN, current: "kit-abcdef12", previous: "kit-earlier" });
    await expect(start(missing)).rejects.toMatchObject({ code: "start_refused", exit: "refused" });
    await expect(deploy({ id: RUN, dir: missing, io: shell, noSend: true }, script, s.sys))
      .rejects.toMatchObject({ code: "kit_not_found", exit: "not_found" });
    await expect(start(join(root, "not-a-folder"))).rejects.toMatchObject({ code: "start_refused" });
    renameSync(child, join(home, "moved"));
    await expect(start(home)).rejects.toMatchObject({ code: "start_refused" });
    await expect(start(child)).rejects.toMatchObject({ code: "start_refused" });
    expect(operations).toEqual([]);
    expect(s.calls.reserved).toEqual([]);
    expect(s.calls.spawn).toEqual([]);
  });

  test("a Start in a different run's home never pulls or starts a replacement", async () => {
    const { home } = kitHome("other-run-now");
    writeHome(home, { run_id: "run_other99", current: "kit-abcdef12", previous: null });
    const ops: string[] = [];
    const s = system();
    const live: DeploySteps = { ...steps(), pull: async (_run, _dir, _io, _gpu, noSend, existingOnly) => {
      if (!existingOnly || !noSend) ops.push("pull");
      // A response for a new download cannot take the place of a reviewed kit.
      return ok({ kit_dir: kit("new-child"), already: false });
    } };
    const error = await refused(deploy({ id: RUN, dir: home, io: shell, start: true, yes: true }, live, s.sys));
    expect(error).toMatchObject({ code: "start_refused", exit: "refused" });
    expect(error.hint).not.toMatch(/--start|kit pull|kit serve/);
    expect(ops).toEqual([]);
    expect(s.calls.reserved).toEqual([]);
    expect(s.calls.spawn).toEqual([]);
  });

  test("a home change during machine checks stops a home Start but preserves an explicit verified child", async () => {
    for (const when of ["gpu", "port", "environment"]) for (const exact of [false, true]) {
      const { home, kit: child } = kitHome("late-" + when + "-" + exact);
      const sibling = join(home, "kit-different");
      mkdirSync(sibling);
      const changed = () => writeHome(home, { run_id: RUN, current: "kit-different", previous: "kit-abcdef12" });
      const s = system({
        guardGpus: async () => { if (when === "gpu") changed(); },
        portFree: async () => { if (when === "port") changed(); return true; },
        serveEnv: async () => { if (when === "environment") changed(); return { MODEL: "/models/m" }; },
      });
      const model = join(root, "selected-model");
      const st = steps();
      const used: DeploySteps = {
        ...st,
        check: async (...args) => ok({ ...(await st.check(...args)).data as object, kit_dir: child, kit_id: "abcdef12", model_folder: model }),
        verifyLast: async () => ok({ run_id: RUN, kit_dir: child, verified_folder: model, program: { verdict: "verified" } }),
      };
      const requested = deploy({ id: RUN, dir: exact ? child : home, model, io: shell, start: true, yes: true }, used, s.sys);
      if (exact) {
        expect((await requested).data).toMatchObject({ state: "started" });
        expect(s.calls.spawn.map(v => v.cwd)).toEqual([child]);
      } else {
        await expect(requested).rejects.toMatchObject({ code: "start_refused", exit: "refused" });
        expect(s.calls.spawn).toEqual([]);
        expect(s.calls.reserved).toEqual([]);
      }
      expect(s.calls.stopped).toEqual([]);
    }
  });

  test("a mutable home changed during warm does not initiate a measurement for the old kit", async () => {
    const { home, kit: child } = kitHome("warm-home-changed");
    mkdirSync(join(home, "kit-later01"));
    const model = join(root, "model-warm");
    const ops: string[] = [];
    const st = steps();
    const local: DeploySteps = {
      ...st,
      check: async (...args) => ok({ ...(await st.check(...args)).data as object,
        kit_dir: child, kit_id: "abcdef12", model_folder: model, warm: true }),
      verifyLast: async () => { throw new CliError("verify_not_run", "No result.", "not_found"); },
      warm: async () => {
        ops.push("warm");
        writeHome(home, { run_id: RUN, current: "kit-later01", previous: "kit-abcdef12" });
        return ok({});
      },
      verifyStart: async () => { ops.push("verify"); return ok({}); },
    };
    await expect(deploy({ id: RUN, dir: home, model, io: shell }, local, system().sys))
      .rejects.toMatchObject({ code: "kit_home_invalid", exit: "refused" });
    expect(ops).toEqual(["warm"]);
  });

  test("a saved selection changed while preparing the environment cannot reach the process reservation", async () => {
    const dir = kit("check-after-env");
    let changed = false;
    const s = system({ serveEnv: async () => { changed = true; return { MODEL: "/models/m" }; } });
    const st = steps();
    const watched: DeploySteps = { ...st, verifyLast: async (...args) =>
      changed ? ok({ run_id: RUN, serve_withheld: "folder_unknown", program: { verdict: "verified" } }) : st.verifyLast(...args) };
    await expect(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, watched, s.sys))
      .rejects.toMatchObject({ code: "start_refused", exit: "refused" });
    expect(s.calls.reserved).toEqual([]);
    expect(s.calls.spawn).toEqual([]);
  });

  test("checked again right before: a verify of another run, another run's kit (even verified), or another GPU, refuses", async () => {
    for (const o of [{ verifiedRun: "run_other99" }, { run: "run_other99", verifiedRun: "run_other99" }, { gpu: "false" }]) {
      const s = system();
      // The first pass reads the kit as fine; the start's own re-check sees what changed since.
      let n = 0;
      const st = steps();
      const changed = steps(o);
      const live: DeploySteps = { ...st, check: async (...a) => (++n > 1 ? changed.check(...a) : st.check(...a)), verifyLast: async (...a) => (n > 1 ? changed.verifyLast(...a) : st.verifyLast(...a)) };
      const e = await refused(deploy({ id: RUN, dir: kit(`e-${Object.keys(o)[0]}`), io: shell, start: true, yes: true }, live, s.sys));
      expect([e.code, e.exit], JSON.stringify(o)).toEqual(["start_refused", "refused"]);
      expect(s.calls.reserved).toEqual([]);
      expect(s.calls.spawn).toEqual([]);
    }
  });

  test("a taken port is refused and never freed, and a port out of range is a usage error", async () => {
    const s = system({ free: false });
    const e = await refused(deploy({ id: RUN, dir: kit("f"), io: shell, start: true, yes: true }, steps(), s.sys));
    expect(e.code).toBe("port_taken");
    expect(s.calls.spawn).toEqual([]);
    const bad = await refused(deploy({ id: RUN, dir: kit("f2"), io: shell, start: true, yes: true, port: 80 }, steps(), system().sys));
    expect(bad.exit).toBe("usage");
  });

  test("a serve program that turns request logging on is refused", async () => {
    const s = system();
    const e = await refused(deploy({ id: RUN, dir: kit("g", "#!/bin/sh\nexec vllm serve --enable-log-requests \"$@\"\n"), io: shell, start: true, yes: true }, steps(), s.sys));
    expect(e.code).toBe("start_refused");
    expect(s.calls.spawn).toEqual([]);
    for (const [name, line] of [["g2", "exec vllm serve --enable-log-outputs \"$@\""], ["g3", "VLLM_DEBUG_LOG_API_SERVER_RESPONSE=1 exec vllm serve \"$@\""]]) {
      const t = system();
      const r = await refused(deploy({ id: RUN, dir: kit(name!, `#!/bin/sh\n${line}\n`), io: shell, start: true, yes: true }, steps(), t.sys));
      expect(r.code, name).toBe("start_refused");
      expect(t.calls.spawn).toEqual([]);
    }
  });

  test("a process that is gone right after the spawn is start_failed, never started, and nothing is recorded", async () => {
    const s = system({ proc: () => null });
    const dir = kit("k");
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys));
    expect(e.code).toBe("start_failed");
    expect(e.exit).toBe("machine");
    expect(s.calls.written).toEqual({});
    // The record reserved before the spawn goes with it.
    expect(s.files[join(dir, deployRecord(RUN))]).toBeUndefined();
  });
});

describe("deploy --stop", () => {
  const record = (dir: string, s: ReturnType<typeof system>, start = "123456", name = deployRecord(RUN), run = RUN) => {
    s.files[join(dir, name)] = JSON.stringify({ pid: 4242, start, boot_id: "boot-1", session: 4242, cmdline: "sh serve.sh --host 127.0.0.1 --port 8001", port: 8001, started_utc: "2026-12-06T00:00:00Z", run });
    writeFileSync(join(dir, name), s.files[join(dir, name)]!);
  };

  test("pid, start time and command line all match: only that process group is stopped, and the record goes", async () => {
    const dir = kit("h");
    const s = system();
    record(dir, s);
    const r = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys);
    expect(s.calls.stopped).toEqual([4242]);
    expect(s.calls.removed).toEqual([join(dir, deployRecord(RUN))]);
    expect((r.data as { state: string }).state).toBe("stopped");
  });

  test("the one record an older CLI kept per folder still stops its kit, only when it names this run", async () => {
    const dir = kit("h-legacy");
    const s = system();
    record(dir, s, "123456", DEPLOY_RECORD);
    const r = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys);
    expect((r.data as { state: string }).state).toBe("stopped");
    expect(s.calls.stopped).toEqual([4242]);
    expect(s.calls.removed).toEqual([join(dir, DEPLOY_RECORD)]);
    // One that names another run is never read as this run's: nothing is stopped, and it stays.
    const other = kit("h-legacy-other");
    const t = system();
    record(other, t, "123456", DEPLOY_RECORD, "run_other99");
    const e = await refused(deploy({ id: RUN, dir: other, io: shell, stop: true }, steps(), t.sys));
    expect(e.code).toBe("not_found");
    expect(t.calls.stopped).toEqual([]);
    expect(t.calls.removed).toEqual([]);
  });

  test("the engine's exec changed the command line, but start time, boot id and session match: it stops", async () => {
    const dir = kit("h2");
    const s = system({ proc: () => ({ start: "123456", session: 4242, cmdline: "python3 -m vllm.entrypoints.openai.api_server --host 127.0.0.1 --port 8001" }) });
    record(dir, s);
    const r = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys);
    expect((r.data as { state: string }).state).toBe("stopped");
    expect(s.calls.stopped).toEqual([4242]);
  });

  test("another boot (the same pid and start time again), or a process that is not its session's leader, is never stopped", async () => {
    for (const over of [{ bootId: () => "boot-2" }, { proc: () => ({ start: "123456", session: 1, cmdline: "x" }) }]) {
      const dir = kit(`h3-${Object.keys(over)[0]}`);
      const s = system(over);
      record(dir, s);
      const e = await refused(deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys));
      expect(e.code).toBe("stop_refused");
      expect(s.calls.stopped).toEqual([]);
    }
  });

  test("a pid that a new process took (another start time) is never stopped", async () => {
    const dir = kit("i");
    const s = system();
    record(dir, s, "999999");
    const e = await refused(deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys));
    expect(e.code).toBe("stop_refused");
    expect(s.calls.stopped).toEqual([]);
  });

  test("a process that already ended: nothing is stopped and the record is cleared; over MCP a stop refuses", async () => {
    const dir = kit("j");
    const s = system({ proc: () => null });
    record(dir, s);
    const r = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys);
    expect((r.data as { state: string }).state).toBe("already_ended");
    expect(s.calls.stopped).toEqual([]);
    const m = system();
    record(dir, m);
    const e = await refused(deploy({ id: RUN, dir, io: { ...shell, entry: "mcp" }, stop: true }, steps(), m.sys));
    expect(e.code).toBe("start_refused");
    expect(m.calls.stopped).toEqual([]);
  });
});

test("the MCP deploy tool has no start, yes, stop or port argument at all", () => {
  const tools = toolList() as unknown as { name: string; inputSchema: { properties: Record<string, unknown> } }[];
  const tool = tools.find((t) => t.name === "rightnow_deploy");
  expect(tool).toBeDefined();
  for (const k of ["start", "yes", "stop", "port"]) expect(Object.keys(tool!.inputSchema.properties)).not.toContain(k);
});

describe("deploy --start reads the kit's own health address and the kept verify of this model (U10, U2, U4)", () => {
  const withServe = (serve: Record<string, unknown>): DeploySteps => ({ ...steps(), line: async (name) => ok(name === "serve" ? serve : { line: "rightnow kit rollback /k --run" }) });

  test("the kit's own health path, on the port it starts on; a kit that names none says readiness is not known here", async () => {
    const r = await deploy({ id: RUN, dir: kit("u10-path"), io: shell, start: true, yes: true, port: 9100 }, withServe({ line: "x", port: 8001, health_url: "http://127.0.0.1:8001/v1/ready", health_path: "/v1/ready" }), system().sys);
    expect(r.data).toMatchObject({ state: "started", port: 9100, health_url: "http://127.0.0.1:9100/v1/ready", process: "started", healthy: null });
    expect(r.text).toContain("Wait for http://127.0.0.1:9100/v1/ready to answer. For an optimized kit, confirm it is on before moving traffic to port 9100.");
    const none = await deploy({ id: RUN, dir: kit("u10-none"), io: shell, start: true, yes: true }, withServe({ line: "x", port: 8001, health_url: null, health_path: null }), system().sys);
    expect(none.data).toMatchObject({ state: "started", health_url: null, process: "started", healthy: null });
    expect(none.text).toContain("This kit names no health address, so when it serves is not known here.");
    expect(none.text).toContain("Check readiness. For an optimized kit, confirm it is on before moving traffic.");
    expect(none.text).not.toContain("/health");
  });

  test("a saved check or Serve preview that no longer matches gives a local review only", async () => {
    for (const change of ["check", "saved", "serve", "replaced", "wrong-kit", "wrong-model", "other-weights", "not-verified"]) {
      const dir = kit("late-preview-" + change);
      const s = system();
      const original = steps();
      const fit = { gpu: "true", engine: "unknown" };
      const live: DeploySteps = {
        ...original,
        check: async (...args) => ok({ ...(await original.check(...args)).data as object, ...(change === "check" && { fits: fit }) }),
        verifyLast: async () => ok({ run_id: RUN, program: { verdict: "verified" }, ...(change === "saved" && { fits: fit }),
          ...(change === "not-verified" && { verified_here: false }) }),
        line: async (name, ...args) => name !== "serve" ? original.line(name, ...args) : ok({
          line: "rightnow kit serve /k --run", port: 8001, ...(change === "serve" && { fits: fit }),
          ...(change === "replaced" && { run_id: "run_other99" }), ...(change === "wrong-kit" && { kit_dir: join(root, "other") }),
          ...(change === "wrong-model" && { env: { MODEL: join(root, "other") } }),
          ...(change === "other-weights" && { model_status: "different" }),
        }),
      };
      for (const start of [false, true]) {
        const view = await deploy({ id: RUN, dir, io: shell, start, yes: start }, live, s.sys);
        expect(view, change).toMatchObject({ exit: "refused", data: { state: "not_verified", why: "selection_changed" } });
        expect(view.text).not.toMatch(/kit serve|--start|--post/);
        expect(view.next).toHaveLength(1);
        if (["check", "saved", "serve"].includes(change)) {
          expect(view.next![0]).toEqual({ tool: "rightnow_kit_check", arguments: { dir, model: "/models/m" },
            argv: ["rightnow", "kit", "check", dir, "--model", "/models/m", "--json"] });
          expect(view.text).toContain("This kit needs vllm 0.11.0.");
          expect(view.text!.split("\n").at(-1)).toBe(`rightnow kit check ${pathWord(dir)} --model /models/m`);
        } else {
          expect(view.next![0]).toMatchObject({ tool: "rightnow_kit_verify", arguments: { dir, last: true } });
        }
      }
      expect(s.calls.reserved).toEqual([]);
      expect(s.calls.spawn).toEqual([]);
    }
  });

  for (const change of ["fit", "unread", "saved-unread", "runtime", "build", "run", "revision", "gpu", "kit", "model",
    "changed-pin", "missing-pin", "digest", "replaced", "lost-match", "changed-count", "none"]) {
    test("Start rechecks the reviewed runtime and selection before reserving: " + change, async () => {
      const dir = kit("runtime-" + change), model = join(root, "reviewed-model");
      const order = { engine: "vllm", engine_version: "0.11.0", gpu_count: 1, gpu_name: "synthetic" };
      let prepared = false;
      const s = system({ serveEnv: async () => { prepared = true; return { MODEL: model }; } });
      const live: DeploySteps = {
        ...steps(), detached: () => null,
        open: async () => { throw new Error("No readiness probe in this test"); },
        check: async () => {
          const field = prepared ? change : "none";
          const fits = { gpu: field === "gpu" ? "false" : "true", engine: field === "fit" ? "false" : field === "unread" ? "unknown" : "true" };
          return ok({ run_id: field === "run" ? "run_other99" : RUN, kit_dir: dir, kit_id: field === "kit" ? "87654321" : "abcdef12",
            model: { repo: "sample/example", revision: field === "missing-pin" ? null : (field === "changed-pin" ? "b" : "a").repeat(40) },
            model_folder: model, model_matches: field === "revision" ? "false" : field === "lost-match" ? "unknown" : "true",
            runs_here: true, optimized: field !== "replaced", fits,
            order: field === "runtime" ? { ...order, engine: "sglang" } : field === "build" ? { ...order, engine_version: "0.12.0" }
              : field === "changed-count" ? { ...order, gpu_count: 2 } : order });
        },
        verifyLast: async () => ok({ run_id: RUN, kit_dir: dir, model_folder: null, ran: null, program: { verdict: "verified" },
          sha256: (prepared && change === "digest" ? "e" : "d").repeat(64),
          verified_folder: prepared && change === "model" ? join(root, "another-model") : model,
          fits: { gpu: "true", engine: prepared && change === "saved-unread" ? "unknown" : "true" } }),
      };
      const start = deploy({ id: RUN, dir, model, io: shell, start: true, yes: true, noSend: true }, live, s.sys);
      if (change === "none") {
        expect((await start).data).toMatchObject({ state: "started", engine_build: "vllm 0.11.0" });
        expect(s.calls.spawn).toHaveLength(1);
      } else {
        const e = await refused(start);
        expect(e).toMatchObject({ code: "start_refused", exit: "refused" });
        expect(e.hint ?? "").not.toMatch(/kit serve|--start/);
        if (change === "run" || change === "kit") {
          // A changed selection must not direct the caller back into this folder.
          expect(e.next).toBeUndefined();
          expect(e.data).toMatchObject(change === "run" ? { run: RUN, kit_run: "run_other99" } :
            { expected_kit: "abcdef12", found_kit: "87654321", found_in: "folder" });
        } else {
          // One local read of the same folders. Nothing that measures, sends or starts.
          expect(e.next).toHaveLength(1);
          expect(e.next![0]!.arguments).toEqual({ dir, model, ...(e.next![0]!.tool === "rightnow_kit_check" ? {} : { last: true }) });
        }
        if (["fit", "unread", "saved-unread"].includes(change)) {
          expect(e.hint).toContain(change === "fit" ? "engine differs" : "could not confirm the installed engine version");
          expect(e.hint).toContain("This kit needs vllm 0.11.0.");
          expect(e.hint!.split("\n").at(-1)).toBe(`rightnow kit check ${pathWord(dir)} --model ${pathWord(model)}`);
        }
        expect(s.calls.reserved).toEqual([]);
        expect(s.calls.spawn).toEqual([]);
      }
      expect(prepared).toBe(true);
      expect(s.calls.stopped).toEqual([]);
    });
  }

  test("checked again right before: no kept verify of this model folder (other weights), or RightNow's verdict that differs, refuses", async () => {
    const cases: Partial<DeploySteps>[] = [
      { verifyLast: async () => { throw new CliError("verify_not_run", "other model", "not_found"); } },
      { verifyLast: async () => ok({ run_id: RUN, program: { verdict: "verified" }, posted: true, verdict: "below_our_measure" }) },
      { verifyLast: async () => ok({ run_id: RUN, program: { verdict: "verified" }, priced: { loads: [8], missing: [8] } }) },
    ];
    for (const [i, c] of cases.entries()) {
      const s = system();
      let n = 0;
      const st = steps();
      const live: DeploySteps = { ...st, check: async (...a) => { n++; return st.check(...a); }, verifyLast: async (...a) => (n > 1 ? c.verifyLast!(...a) : st.verifyLast(...a)) };
      const e = await refused(deploy({ id: RUN, dir: kit(`u2-recheck-${i}`), io: shell, start: true, yes: true }, live, s.sys));
      expect(e.code, String(i)).toBe("start_refused");
      expect(s.calls.spawn).toEqual([]);
    }
  });
});

describe("from verified to serving: root inside a container, the health address, the stop, the port, sending", () => {
  const start = (sys: StartSystem, dir = kit(`c-${Math.random().toString(36).slice(2, 8)}`)) =>
    deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), sys);

  test("root on a host starts nothing; root inside a container starts, says so, and only on folders that are root's alone", async () => {
    const host = system({ isRoot: () => true, inContainer: () => false });
    expect((await refused(start(host.sys))).code).toBe("start_refused");
    expect(host.calls.spawn).toHaveLength(0);
    const open = system({ isRoot: () => true, inContainer: () => true, unsafeAbove: () => "/srv" });
    const e = await refused(start(open.sys));
    expect([e.code, e.message]).toEqual(["kit_folder_unsafe", "/srv is not root's alone, so deploy starts nothing as root."]);
    expect(open.calls.spawn).toHaveLength(0);
    const ok2 = system({ isRoot: () => true, inContainer: () => true, unsafeAbove: () => null, answers: async () => true, sleep: async () => {} });
    const r = await start(ok2.sys);
    expect((r.data as { root_in_container: boolean; healthy: boolean }).root_in_container).toBe(true);
    expect(r.text!.split("\n")[0]).toBe("Running as root inside a container.");
  });

  test("the container is read from the machine's own facts: a marker file, the first process's cgroup, or an overlay root", () => {
    const none = () => "";
    expect(containerFacts(none, (p) => p === "/.dockerenv")).toBe(true);
    expect(containerFacts(none, (p) => p === "/run/.containerenv")).toBe(true);
    expect(containerFacts((p) => (p === "/proc/1/cgroup" ? "0::/kubepods/besteffort/pod1\n" : ""), () => false)).toBe(true);
    expect(containerFacts((p) => (p === "/proc/self/mountinfo" ? "512 1 0:44 / / rw,relatime - overlay overlay rw\n" : ""), () => false)).toBe(true);
    expect(containerFacts((p) => (p === "/proc/self/mountinfo" ? "25 1 259:2 / / rw,relatime - ext4 /dev/nvme0n1p2 rw\n" : ""), () => false)).toBe(false);
    expect(containerFacts(none, () => false)).toBe(false);
  });

  const startKnown = (sys: StartSystem, dir: string) =>
    deploy({ id: RUN, dir, io: shell, start: true, yes: true }, {
      ...steps(), open: async () => ({ uk: { serve: { ready_s: 5 }, ops: [{ loader: "kitops", names: ["attn"] }] } } as never),
    }, sys);

  test("a health answer of another process on that port cannot direct traffic, and one that this system can't tell counts as before", async () => {
    for (const owner of [null, "socket:[2]"] as const) {
      const s = system({ answers: async () => true, sleep: async () => {}, listener: () => owner });
      expect((await start(s.sys)).data).toMatchObject({ healthy: true });
    }
    for (const owner of [false] as const) {
      let asked = false;
      const s = system({ answers: async () => { asked = true; return true; }, sleep: async () => {},
        listener: () => asked ? owner : "socket:[1]" });
      const result = await start(s.sys);
      expect(result.data).toMatchObject({ healthy: false, health_answered: true, kit_on: null });
      expect(result.text).toContain("A server answered");
      expect(result.text).not.toMatch(/✓|Move your traffic|and it answers/);
      expect(s.calls.stopped).toEqual([]);
    }
  });

  test("once the engine answers, deploy says whether the kit is on, from its loader's own lines, never only that it answers", async () => {
    // `log`: what this start's engine writes to its log (null: it writes none).
    const said = async (log: string | null, known = true) => {
      const dir = kit(`on-${Math.random().toString(36).slice(2, 8)}`);
      const s = system({ answers: async () => true, sleep: async () => {}, spawnDetached: (_argv, o) => { markLog(o); if (log !== null) appendFileSync(o.log, log); return 4242; } });
      const r = await (known ? startKnown : start)(s.sys, dir);
      return { text: r.text ?? "", data: r.data as Record<string, unknown> };
    };
    const on = await said("INFO starting\nkitops loader ON | waiting for the model\n(Worker pid=7) kitops attn ON | 2 layers\n");
    expect(on.text).toContain("The kit is on. Move your traffic to port 8001 when you are ready.");
    expect(on.text).toContain("Only clients or a proxy on this machine can reach 127.0.0.1.");
    expect(on.data).toMatchObject({ healthy: true, kit_on: true });
    const unknown = await said("kitops loader ON | waiting\nkitops attn ON | 2 layers\n", false);
    expect(unknown.data).toMatchObject({ healthy: true, kit_on: null });
    expect(unknown.text).not.toContain("Move your traffic to port");
    // Said before upgrade day: the one engine build it runs on, and what an upgrade of it does.
    expect(on.text).toContain("It runs only on vllm 0.11.0: if vllm is upgraded on this machine the kit turns off and stock serves, at stock's speed, until vllm 0.11.0 is back.");
    expect(on.data.engine_build).toBe("vllm 0.11.0");
    const partial = await said("kitops loader ON | waiting\nkitops attn ON | sample\nkitops other OFF | partial\n");
    expect(partial.data).toMatchObject({ healthy: true, kit_on: true, kit_on_part: true });
    expect(partial.text).toContain("Check which parts are active before moving traffic.");
    expect(partial.text).not.toContain("Move your traffic to port");
    // A loader's OFF line: stock serves, and the person is told it, with the reason in the CLI's own closed words.
    const off = await said("kitops loader ON | waiting\nkitops loader OFF | this GPU is NVIDIA H100, the kit was made for B200\n");
    expect(off.text).toContain("The kit is OFF on this machine, so stock is serving: the GPU.");
    expect(off.text).toContain("Moving your traffic now gives you stock's speed, not the kit's");
    expect(off.text).not.toContain("H100");
    expect(off.data).toMatchObject({ kit_on: false, kit_off_why: "the GPU" });
    // The loader's own ON line alone proves nothing, and no log at all says nothing: neither reads as on.
    for (const log of ["kitops loader ON | waiting for the model\n", null]) {
      const unread = await said(log);
      expect(unread.text, String(log)).toContain("Whether the kit is on could not be read from its log yet");
      expect(unread.text, String(log)).not.toContain("The kit is on");
      expect(unread.data.kit_on, String(log)).toBeNull();
    }
  });

  test("a detached log stays private, append-only and independent of other files", () => {
    const dir = kit("detached-log-file");
    const log = join(dir, SERVE_LOG);
    const previous = join(dir, "previous");
    writeFileSync(previous, "previous\n");
    const before = statSync(previous).mode;
    linkSync(previous, log);
    expect(() => openServeLog(log)).toThrow(CliError);
    expect(statSync(previous).mode).toBe(before);
    expect(readFileSync(previous, "utf8")).toBe("previous\n");
    rmSync(log);
    if (process.platform !== "win32") {
      symlinkSync(previous, log);
      expect(() => openServeLog(log)).toThrow(CliError);
      expect(statSync(previous).mode).toBe(before);
      rmSync(log);
    }
    for (const part of ["first\n", "second\n"]) {
      const fd = openServeLog(log);
      try { writeFileSync(fd, part); } finally { closeSync(fd); }
    }
    expect(readFileSync(log, "utf8")).toBe("first\nsecond\n");
    if (process.platform !== "win32") expect(statSync(log).mode & 0o777).toBe(0o600);
  });

  test("a blocked log names the file and a safe way forward without the local path", async () => {
    const dir = kit("blocked-private-log");
    const log = join(dir, SERVE_LOG);
    mkdirSync(log);
    const failure = await refused(Promise.resolve().then(() => openServeLog(log)));
    // Bun can open the directory on Windows. The descriptor check then rejects it as unsafe.
    if (process.platform === "win32" && failure.code === "kit_folder_unsafe") {
      expect(failure.exit).toBe("refused");
    } else {
      expect(failure.code).toBe("local_write");
      expect(failure.exit).toBe("machine");
      expect(failure.data).toEqual({ reason: "not_writable" });
    }
    expect(failure.message).toContain(SERVE_LOG);
    expect(failure.hint).toContain("Nothing was started");
    expect(failure.hint).toContain("--dir");
    expect(failure.message + failure.hint).not.toContain(dir);
    expect(failure.hint).not.toMatch(/sudo|chmod|chown|delete|remove/);
    expect(statSync(log).isDirectory()).toBe(true);
  });

  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("a read-only log is not a full disk or a sign-in problem", async () => {
    const log = join(kit("unwritable-log"), SERVE_LOG);
    writeFileSync(log, "old log", { mode: 0o400 });
    const failure = await refused(Promise.resolve().then(() => openServeLog(log)));
    expect([failure.code, failure.exit, failure.data?.reason]).toEqual(["local_write", "machine", "not_writable"]);
    expect(failure.message).toContain(SERVE_LOG);
    expect(failure.hint).toContain("verify it there");
    expect(failure.hint).not.toMatch(/disk|sign-in|sudo|chmod|chown/);
    expect(readFileSync(log, "utf8")).toBe("old log");
    expect(statSync(log).mode & 0o777).toBe(0o400);
  });

  test("a detached log close error keeps the PID reachable without claiming the kit is on", async () => {
    const dir = kit("parent-log-close");
    const s = system({ answers: async () => true, sleep: async () => {}, spawnDetached: (_argv, o) => {
      markLog(o);
      appendFileSync(o.log, "kitops attn ON | 2 layers\n");
      o.logCloseFailed?.();
      return 4242;
    } });
    const r = await start(s.sys, dir);
    expect(r.data).toMatchObject({ state: "started", pid: 4242, healthy: true, kit_on: null });
    expect(r.text).not.toContain("Move your traffic");
    expect(s.calls.stopped).toEqual([]);
    expect((await refused(start(s.sys, dir))).code).toBe("already_started");
    const stopped = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), { ...s.sys, sleep: undefined });
    expect(stopped.data).toMatchObject({ state: "stopped", pid: 4242 });
    expect(s.calls.stopped).toEqual([4242]);
  });

  test("a replaced or cut log no longer identifies a detached start", async () => {
    for (const mode of ["short", "new-file", "regrown", "unknown"]) {
      const dir = kit("lost-boundary-" + mode);
      const prior = "before\n".repeat(20);
      const stale = "kitops attn ON | stale\n";
      writeFileSync(join(dir, SERVE_LOG), prior);
      const s = system({ answers: async () => true, sleep: async () => {}, spawnDetached: (_argv, o) => {
        if (mode === "unknown") o.logOpened?.(-1);
        else markLog(o);
        if (mode === "new-file") renameSync(o.log, o.log + ".prior");
        const prefix = mode === "short" ? "" : mode === "regrown" ? "x".repeat(prior.length) : prior;
        writeFileSync(o.log, prefix + stale);
        return 4242;
      } });
      const r = await start(s.sys, dir);
      expect(r.data).toMatchObject({ state: "started", healthy: true, kit_on: null });
      expect(r.text).not.toContain("Move your traffic");
      expect(s.calls.stopped).toEqual([]);
    }
  });

  test("the log is appended over every start: only what this start wrote says whether the kit is on", async () => {
    // An earlier start's lines stay in the log; this start's engine writes `now` after them.
    const again = async (before: string, now: string) => {
      const dir = kit(`again-${Math.random().toString(36).slice(2, 8)}`);
      writeFileSync(join(dir, SERVE_LOG), before);
      const s = system({ answers: async () => true, sleep: async () => {}, spawnDetached: (_argv, o) => { markLog(o); appendFileSync(o.log, now); return 4242; } });
      const r = await startKnown(s.sys, dir);
      return { text: r.text ?? "", on: (r.data as Record<string, unknown>).kit_on };
    };
    // An old ON, then a new engine that says nothing yet: never on.
    const silent = await again("kitops loader ON | waiting\nkitops attn ON | 2 layers\n", "INFO loading weights\n");
    expect(silent.on).toBeNull();
    expect(silent.text).not.toContain("The kit is on");
    // An old OFF, then the new engine's ON: on, the old OFF read no more.
    const back = await again("kitops loader OFF | this GPU is NVIDIA H100\n", "kitops loader ON | waiting\nkitops attn ON | 2 layers\n");
    expect(back.on).toBe(true);
    expect(back.text).toContain("The kit is on.");
    expect(back.text).not.toContain("OFF");
  });

  test("started is said only once the health address answers; an engine that ends first is start_failed and leaves no record", async () => {
    let asks = 0;
    const later = system({ answers: async () => ++asks >= 3, sleep: async () => {} });
    const r = await start(later.sys);
    expect((r.data as { healthy: boolean }).healthy).toBe(true);
    expect(r.text).toStartWith("✓ Started the kit's engine beside your server");
    let alive = true;
    const dies = system({ answers: async () => { alive = false; return false; }, sleep: async () => {}, proc: () => (alive ? { start: "123456", session: 4242, cmdline: "sh serve.sh" } : null) });
    const e = await refused(start(dies.sys));
    expect([e.code, e.message]).toEqual(["start_failed", "The kit's engine started, then ended before it answered."]);
    expect(dies.calls.removed.some((p) => p.endsWith(deployRecord(RUN)))).toBe(true);
    // No verified leader is left to authorize a signal.
    expect(dies.calls.stopped).toEqual([]);
    // The pid taken by a new process (another start time): that process is not ours, and nothing is stopped.
    let ours = true;
    const reused = system({ answers: async () => { ours = false; return false; }, sleep: async () => {}, proc: () => (ours ? { start: "123456", session: 4242, cmdline: "sh serve.sh" } : { start: "999999", session: 4242, cmdline: "other" }) });
    const r2 = await refused(start(reused.sys));
    expect(r2.code).toBe("start_failed");
    expect(reused.calls.stopped).toEqual([]);
  });

  test("a first process that ends early takes its workers along; workers that stay are named with the line that ends them", async () => {
    const dir = kit("early-workers"), path = join(dir, deployRecord(RUN));
    let alive = true, workers = [4243, 4250], obey = true;
    const s = system({
      answers: async () => { alive = false; return false; }, sleep: async () => {},
      proc: () => alive ? { start: "123456", session: 4242 } : null,
      members: () => alive ? [4242, ...workers] : workers,
      stopGroup: pid => { s.calls.stopped.push(pid); if (obey) workers = []; },
    });
    const go = () => start(s.sys, dir);
    expect((await refused(go())).code).toBe("start_failed");
    expect(s.calls.stopped).toEqual([4242]);
    expect(s.files[path]).toBeUndefined();
    // These two stay whatever they are told.
    alive = true; obey = false; workers = [4243, 4250];
    expect((await refused(go())).code).toBe("start_failed");
    expect(s.calls.stopped).toEqual([4242, 4242]);
    const again = await refused(go());
    expect([again.code, again.message]).toEqual(["already_started", "Processes of the kit still run here: 4243, 4250."]);
    expect(again.hint).toBe("Nothing was started. If they do not end by themselves, end them in your own shell: kill 4243 4250. If they still run after that: kill -9 4243 4250. Then run the same line again.");
    expect(again.data).toMatchObject({ run: RUN, processes: [4243, 4250] });
    // Stop sends nothing by a number whose first process is gone.
    const stop = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys);
    expect(stop).toMatchObject({ exit: "network", data: { state: "stopping", pid: 4242, processes: [4243, 4250] } });
    expect(stop.text).toBe("The kit's first process (pid 4242) has ended. Processes of the kit still run: 4243, 4250. Wait before starting stock. If they do not end by themselves, end them in your own shell: kill 4243 4250. If they still run after that: kill -9 4243 4250. Then run the same Stop line again.");
    expect(s.calls.stopped).toEqual([4242, 4242]);
    expect(s.files[path]).toBeDefined();
    // One is left, then none: the same line goes on.
    workers = [4250];
    expect((await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys)).text).toContain("A process of the kit still runs: 4250. Wait before starting stock. If it does not end by itself, end it in your own shell: kill 4250. If it still runs after that: kill -9 4250. Then");
    workers = [];
    expect((await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys)).data).toMatchObject({ state: "already_ended" });
    expect(s.files[path]).toBeUndefined();
  });

  test("a start's cleanup removes only its own record: one another start wrote there since stays", async () => {
    const dir = kit("t6-own");
    let alive = true;
    const theirs = JSON.stringify({ pid: 5151, start: "777", boot_id: "boot-1", session: 5151, cmdline: "sh serve.sh", port: 8001, started_utc: "x", run: RUN });
    const s = system({
      answers: async () => {
        // Another start takes the record while this one waits, then this one's engine ends.
        s.files[join(dir, deployRecord(RUN))] = theirs;
        alive = false;
        return false;
      },
      sleep: async () => {},
      proc: (pid) => (pid === 4242 && alive ? { start: "123456", session: 4242, cmdline: "sh serve.sh" } : null),
    });
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys));
    expect(e.code).toBe("start_failed");
    expect(s.files[join(dir, deployRecord(RUN))]).toBe(theirs);
    expect(s.calls.removed).toEqual([]);
  });

  test("a second start of a kit that still runs is told so before the GPU guard reads its GPUs as busy", async () => {
    const dir = kit("t6-gpu");
    const first = system();
    await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), first.sys);
    const busy = system({ guardGpus: () => { throw new CliError("gpu_busy", "A GPU on this machine is in use.", "machine", "x"); } });
    Object.assign(busy.files, first.files);
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), busy.sys));
    expect(e.code).toBe("already_started");
    expect(busy.calls.spawn).toEqual([]);
  });

  test("a GPU in use stops the start before anything is spawned", async () => {
    const busy = system({ guardGpus: () => { throw new CliError("gpu_busy", "A GPU on this machine is in use (it may be serving), so the kit's engine was not started.", "machine", "x"); } });
    expect((await refused(start(busy.sys))).code).toBe("gpu_busy");
    expect(busy.calls.spawn).toHaveLength(0);
  });

  test("deploy starts the engine with the driver's order for a numbered GPU on a mixed machine", async () => {
    let seen: Record<string, string> | undefined;
    const host = await readGpus(args => ({ ok: true, out: args[1]?.startsWith("--query-gpu=") ? "A, 8192, 1, 0, GPU-a, 0, 8.6, 0000:02:00.0\nB, 8192, 1, 1, GPU-b, 0, 8.6, 0000:01:00.0" : "" }), "linux");
    const s = system({
      guardGpus: async () => host,
      serveEnv: async () => ({ HOME: root, MODEL: "/models/m", CUDA_VISIBLE_DEVICES: "1" }),
      spawnDetached: (_, o) => { seen = o.env; return 4242; },
      answers: async () => true, sleep: async () => {},
    });
    await reserveGpus(host, { HOME: root, CUDA_VISIBLE_DEVICES: "1" }, () => start(s.sys));
    expect(seen).toEqual({ HOME: root, MODEL: "/models/m", CUDA_VISIBLE_DEVICES: "1", CUDA_DEVICE_ORDER: "PCI_BUS_ID" });
    expect(await reserveGpus(host, { HOME: root }, async () => true)).toBe(true);
  });

  test("a replacement at the same number during preparation cannot inherit the check", async () => {
    let calls = 0;
    const s = system({
      guardGpus: () => readGpus(args => ({ ok: true, out: args[1]?.startsWith("--query-gpu=")
        ? `Twin, 8192, 1, 0, GPU-${++calls}, 0, 8.6, 0000:01:00.0` : "" }), "linux"),
      serveEnv: async () => ({ HOME: root, MODEL: "/models/m", CUDA_VISIBLE_DEVICES: "0" }),
    });
    expect((await refused(start(s.sys))).code).toBe("start_refused");
    expect(s.calls.spawn).toHaveLength(0);
    expect(calls).toBe(2);
  });

  test("the only GPU here serves: needs_free_gpu, the person's step to stop what serves, the same start line, and nothing is spawned or recorded", async () => {
    const dir = kit("only-gpu");
    const needs: number[] = [];
    // gpu_busy as the guard throws it on a machine whose one GPU serves (kit/local.ts gpuGuard): none free of the one needed.
    // The guard reads the GPUs before it answers, so it may answer later: its refusal is caught all the same.
    const busy = system({ guardGpus: async (need) => {
      needs.push(need);
      throw new CliError("gpu_busy", "A GPU on this machine is in use (it may be serving), so the kit's engine was not started.", "machine",
        "The kit needs 1 free GPU and 0 are free. Run it when enough are free, or ask the person.", { data: { free_gpus: [], busy_gpus: [0], needs: need } });
    } });
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), busy.sys));
    const line = `rightnow deploy ${RUN} --dir ${pathWord(dir)} --model /models/m --start --yes --no-send`;
    expect(needs).toEqual([1]);
    expect([e.code, e.exit, e.message]).toEqual(["needs_free_gpu", "machine", "The kit needs 1 free GPU here, and none is free."]);
    expect(e.data).toEqual({ free_gpus: [], busy_gpus: [0], needs: 1, run: RUN });
    // The person typed the start in their own terminal: the line to run again is that same start, and no agent gets a step.
    expect(e.human).toMatchObject({ action: "free_gpus", run: RUN, link: `https://www.rightnowai.co/dashboard/optimizations/${RUN}?tab=kit#run-deploy`, wait_command: line });
    expect(e.human?.say).toBe("The kit needs 1 free GPU here, and none is free. If people use what serves on this machine's GPUs, leave it on. Choose another time or another computer with the same GPUs. Otherwise stop it yourself, then run the same deploy line again.");
    expect(e.next).toBeUndefined();
    expect(busy.calls.spawn).toEqual([]);
    expect(busy.calls.reserved).toEqual([]);
    expect(existsSync(join(dir, deployRecord(RUN)))).toBe(false);
    // In their terminal: what happened, their step, and the same start line, never a stop of their server.
    const err: string[] = [];
    expect(emitError({ out: () => {}, err: (x) => void err.push(x), json: false }, "deploy", e)).toBe(8);
    // Read as one text: the sentence wraps within 80 columns.
    const said = err.join("\n").replace(/\s+/g, " ");
    expect(said).toContain("Otherwise stop it yourself, then run the same deploy line again.");
    expect(said).toContain(`Then run: ${line}`);
    expect(said).not.toMatch(/the person|--stop|kill/);
  });

  test("a kit that needs every GPU here starts in place of what served there: its start never says beside, and the server stays untouched", async () => {
    const order = { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 1, engine: "vllm", engine_version: "0.11.0" };
    const all = (machineGpus: number): DeploySteps => ({ ...steps(), check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false, order, machine_gpus: machineGpus }) });
    const answers = system({ answers: async () => true, sleep: async () => {} });
    const r = await deploy({ id: RUN, dir: kit("in-place"), io: shell, start: true, yes: true }, all(1), answers.sys);
    expect(r.text).toStartWith("✓ Started the kit's engine on 127.0.0.1:8001 (pid 4242), and it answers. Your server was not touched.");
    expect(r.text).not.toContain("beside");
    expect(answers.calls.spawn).toHaveLength(1);
    // More GPUs here than the kit needs: beside, as before.
    const beside = await deploy({ id: RUN, dir: kit("in-place-8"), io: shell, start: true, yes: true }, all(8), system({ answers: async () => true, sleep: async () => {} }).sys);
    expect(beside.text).toStartWith("✓ Started the kit's engine beside your server, on 127.0.0.1:8001 (pid 4242), and it answers.");
  });

  test("--stop says stopped only once the process is gone, and says so when it is still running", async () => {
    const dir = kit("stopwait");
    const rec = { pid: 4242, start: "123456", boot_id: "boot-1", session: 4242, cmdline: "sh serve.sh", port: 8001, started_utc: "x", run: RUN };
    writeFileSync(join(dir, deployRecord(RUN)), JSON.stringify(rec));
    let waited = 0;
    const stuck = system({ sleep: async (ms) => { waited += ms; } });
    const r = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), stuck.sys);
    expect(waited).toBe(30_000);
    expect(stuck.calls.stopped).toEqual([4242]);
    expect(stuck.calls.removed).toEqual([]);
    const pending = { state: "stopping", run: RUN, pid: 4242, port: 8001 };
    expect(r.data).toEqual(pending);
    for (const json of [false, true]) {
      const out: string[] = [];
      expect(emit({ ...shell, json, out: (line) => void out.push(line) }, r)).toBe(7);
      expect(out).toHaveLength(1);
      if (json) expect(JSON.parse(out[0]!)).toEqual({ ok: true, command: "deploy", schema: RESULT_SCHEMA, exit: 7,
        exit_means: "There is no final answer yet, and data says what is known. This command did not fail.", data: pending });
      else {
        expect(out[0]).toContain("still running");
        expect(out[0]).toContain("Wait before starting stock");
        expect(out[0]).not.toContain("--stop again");
      }
    }
    expect(existsSync(join(dir, deployRecord(RUN)))).toBe(true);
    let gone = false;
    const ends = system({ sleep: async () => { gone = true; }, stopGroup: () => {}, proc: () => (gone ? null : { start: "123456", session: 4242, cmdline: "sh serve.sh" }) });
    const ended = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), ends.sys);
    expect(ended.data).toEqual({ ...pending, state: "stopped", way_back: "Back to the original: your own server. If it is off, start it as before the kit." });
    expect(ended.text).toEndWith(`\n${(ended.data as { way_back: string }).way_back}`);
    expect(emit(shell, ended)).toBe(0);
    expect(emit({ ...shell, json: false }, ended)).toBe(0);
    expect(ends.calls.removed).toEqual([join(dir, deployRecord(RUN))]);
  });

  test("Stop keeps the record and withholds recovery until the last worker exits", async () => {
    const dir = kit("stop-workers"), path = join(dir, deployRecord(RUN));
    let leader = true, worker = true, waited = 0;
    const s = system({
      proc: () => leader ? { start: "123456", session: 4242, cmdline: "serve" } : null,
      members: (pid, start) => {
        expect([pid, start]).toEqual([4242, "123456"]);
        return worker ? [4243] : [];
      },
      sleep: async ms => { waited += ms; leader = false; },
    });
    await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
    const stop = () => deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys);
    const pending = await stop();
    expect(pending).toMatchObject({ exit: "network", data: { state: "stopping" } });
    expect(pending.data).not.toHaveProperty("way_back");
    expect(waited).toBe(30_000);
    expect(s.files[path]).toBeDefined();
    expect((await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys))).code).toBe("already_started");
    s.sys.sleep = async () => { worker = false; };
    expect((await stop()).data).toMatchObject({ state: "stopped" });
    expect(s.calls.stopped).toEqual([4242]);
    expect(s.files[path]).toBeUndefined();
  });

  test("an unreadable group is neither an exit nor proof that the kit still runs", async () => {
    const dir = kit("stop-unreadable"), path = join(dir, deployRecord(RUN));
    const s = system({ members: () => null, sleep: async () => {} });
    await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
    s.sys.proc = () => null;
    const result = await deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys);
    expect(result.data).toMatchObject({ state: "stopping" });
    expect(result.data).not.toHaveProperty("way_back");
    expect(result.text).toContain("could not confirm");
    expect(s.files[path]).toBeDefined();
    expect(s.calls.stopped).toEqual([]);
  });

  test("a shared folder cannot authorize Stop from another or unreadable process space", async () => {
    const dir = kit("stop-space"), path = join(dir, deployRecord(RUN));
    const s = system({ pidSpace: () => "pid:[12]" });
    await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
    const held = s.files[path];
    for (const space of ["pid:[34]", null]) {
      const other = { ...s.sys, pidSpace: () => space };
      for (const proc of [() => null, s.sys.proc]) {
        const e = await refused(deploy({ id: RUN, dir, io: shell, stop: true }, steps(), { ...other, proc }));
        expect(e.code).toBe("stop_refused");
        expect(e.hint).toContain("same container");
        expect(observeDeploy(RUN, [dir], new Map(), { ...other, proc }).state).toBe("unconfirmed");
      }
      await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), { ...other, proc: () => null }));
      expect(s.files[path]).toBe(held);
      expect(s.calls.stopped).toEqual([]);
    }
  });

  test("after a restart of the computer the old record holds up neither Stop nor a new start", async () => {
    const program = { start: "777", session: 4242, cmdline: "another program" };
    // The number is free after the restart, or another program has it. Neither is the kit, and neither gets a signal.
    for (const [name, proc, members] of [["reboot-free", () => null, []], ["reboot-reused", () => program, [4242]]] as const) {
      const dir = kit(name), path = join(dir, deployRecord(RUN));
      const s = system({ pidSpace: () => "pid:[12]", members: () => [4242] });
      const start = () => deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
      await start();
      const first = s.files[path]!;
      Object.assign(s.sys, { bootId: () => "boot-2", pidSpace: () => "pid:[34]", proc, members: () => [...members] });
      const stop = deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys);
      if (proc()) expect((await refused(stop)).message).toBe("The process with that pid is not the one deploy started.");
      else {
        expect((await stop).data).toMatchObject({ state: "already_ended" });
        expect(s.files[path]).toBeUndefined();
        s.files[path] = first;
      }
      // A start clears the old record by itself.
      s.sys.proc = pid => s.calls.spawn.length > 1 && pid === 4242 ? { start: "123456", session: 4242 } : proc();
      expect((await start()).data, name).toMatchObject({ state: "started" });
      expect(JSON.parse(s.files[path]!)).toMatchObject({ boot_id: "boot-2", pid_space: "pid:[34]" });
      expect(s.calls.stopped).toEqual([]);
    }
  });

  test("a restart that cannot be read is no restart: the record stays, and the answer names its file", async () => {
    const dir = kit("reboot-unread"), path = join(dir, deployRecord(RUN));
    const s = system({ pidSpace: () => "pid:[12]" });
    const start = (sys: StartSystem) => deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), sys);
    await start(s.sys);
    const held = s.files[path];
    // Another container on the same computer, and a computer that does not say whether it was restarted.
    for (const other of [{ ...s.sys, pidSpace: () => "pid:[34]", proc: () => null }, { ...s.sys, bootId: () => null, proc: () => null }]) {
      for (const [code, act] of [["stop_refused", () => deploy({ id: RUN, dir, io: shell, stop: true }, steps(), other)], ["start_refused", () => start(other)]] as const) {
        const e = await refused(act());
        expect(e.code).toBe(code);
        expect(e.hint).toContain("same container");
        expect(e.hint).toContain(`remove the file ${path} and ${code === "start_refused" ? "run the same line again" : "start the kit again when you want it"}.`);
      }
      expect(s.files[path]).toBe(held);
    }
    // The way out that the answer names really works.
    delete s.files[path];
    expect((await start({ ...s.sys, pidSpace: () => "pid:[34]" })).data).toMatchObject({ state: "started" });
    expect(s.calls.stopped).toEqual([]);
  });

  test("ready names the next free port when the kit's own is taken here, and every line names that one port", async () => {
    const taken = system({ portFree: async (p) => p !== 8001 });
    const r = await deploy({ id: RUN, dir: kit("portshift"), io: shell }, steps(), taken.sys);
    const lines = (r.data as { lines: { name: string; line: string | null }[] }).lines;
    expect(lines[0]!.line).toContain("--port 8002");
    expect(r.text).toContain("(port 8002: 8001 is taken here)");
    expect(r.data).toMatchObject({
      serve_line: "rightnow kit serve /k --model /models/m --run -- --host 127.0.0.1 --port 8002",
      rollback_line: "rightnow kit rollback /k --run -- --host 127.0.0.1 --port 8002",
    });
    expect(lines.find(l => l.name === "roll_back")?.line).toBe((r.data as { rollback_line: string }).rollback_line);
    // The port the person says yes to, the health address and where traffic goes are the port the start line names.
    // The kit's own port stays apart.
    expect(r.data).toMatchObject({ port: 8002, kit_port: 8001, health_url: "http://127.0.0.1:8002/health" });
    expect(r.text).toContain("when http://127.0.0.1:8002/health answers,");
    expect(r.text).toContain("point your traffic at port 8002");
    expect(r.text).not.toContain("127.0.0.1:8001");
    // The kit's own port free: the same port everywhere, as before.
    const free = await deploy({ id: RUN, dir: kit("portfree"), io: shell }, steps(), system().sys);
    expect(free.data).toMatchObject({ port: 8001, kit_port: 8001, health_url: "http://127.0.0.1:8001/health" });
    expect((free.data as { lines: { line: string }[] }).lines[0]!.line).not.toContain("--port");
  });

  test("a switch keeps the kit's own port: what holds it now is most often the server the person stops first", async () => {
    const order = { gpu_vendor: "nvidia", gpu_name: "NVIDIA B200", gpu_count: 2, engine: "vllm", engine_version: "0.11.0" };
    const all = (machineGpus: number): DeploySteps => ({ ...steps(), check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false, order, machine_gpus: machineGpus }) });
    const taken = system({ portFree: async (p) => p !== 8001 });
    const r = await deploy({ id: RUN, dir: kit("switch-port"), io: shell }, all(2), taken.sys);
    const lines = (r.data as { lines: { name: string; line: string | null }[] }).lines;
    const start = lines.find((l) => l.name === "start_kit")!.line!;
    expect(start).toEndWith("--start --yes --no-send");
    expect(r.data).toMatchObject({ state: "ready", switch: true, port: 8001, kit_port: 8001, health_url: "http://127.0.0.1:8001/health" });
    // Its row says the port must be free too, and the person's clients keep their port.
    expect(r.text).toContain("runs in your own terminal, once those GPUs are free\n                  and port 8001 is free too");
    expect(r.text).toContain("point your traffic at port 8001");
    expect(r.text).not.toContain("8002");
    // Those rows stay within 80 columns.
    for (const row of (r.text ?? "").split("\n").filter((l) => /once those GPUs|is free too/.test(l))) expect(row.length).toBeLessThanOrEqual(80);
    // Its own port free: the row names only the GPUs.
    const free = await deploy({ id: RUN, dir: kit("switch-port-free"), io: shell }, all(2), system().sys);
    expect(free.text).toContain("runs in your own terminal, once those GPUs are free");
    expect(free.text).not.toContain("is free too");
    // Beside a server on more GPUs: the start moves to the next free port, as before.
    const beside = await deploy({ id: RUN, dir: kit("switch-port-beside"), io: shell }, all(8), system({ portFree: async (p) => p !== 8001 }).sys);
    expect(beside.data).toMatchObject({ switch: false, port: 8002, kit_port: 8001 });
  });

  test("no free port within 100 of the kit's own: no port is proposed, and the start line asks for one", async () => {
    const full = system({ portFree: async () => false });
    const r = await deploy({ id: RUN, dir: kit("portfull"), io: shell }, steps(), full.sys);
    expect(r.data).toMatchObject({ state: "ready", port: null, kit_port: 8001, health_url: null });
    const lines = (r.data as { lines: { name: string; line: string | null }[] }).lines;
    expect(lines[0]!.line).toEndWith("--start --yes --port FREE_PORT --no-send");
    expect(r.data).toMatchObject({ serve_line: expect.stringMatching(/--port FREE_PORT$/), rollback_line: expect.stringMatching(/--port FREE_PORT$/) });
    expect(r.text).toContain("port 8001 is taken here, and so is every port up to 8101:");
    expect(r.text).not.toContain("point your traffic at port 8001");
  });

  test("root on a host: ready gives the kit's walked serve line as start_here, never start_beside, and says what it does not do", async () => {
    const host = system({ isRoot: () => true, inContainer: () => false });
    const r = await deploy({ id: RUN, dir: kit("roothost"), io: shell }, steps(), host.sys);
    const lines = (r.data as { lines: { name: string; line: string | null }[] }).lines;
    const first = lines[0]!.line!;
    expect(first).toContain(" kit serve ");
    expect(first).not.toContain("--start");
    expect(lines[0]!.name).toBe("start_here");
    expect(lines.map((l) => l.name)).not.toContain("start_beside");
    expect(r.text).toContain("check again, no --stop record");
    // The kit's own port taken there too: the foreground line moves to the free one, and data says the same port.
    const busy = system({ isRoot: () => true, inContainer: () => false, portFree: async (p) => p !== 8001 });
    const moved = await deploy({ id: RUN, dir: kit("roothost-busy"), io: shell }, steps(), busy.sys);
    expect((moved.data as { lines: { line: string }[] }).lines[0]!.line).toEndWith("--run -- --port 8002");
    expect(moved.data).toMatchObject({ port: 8002, kit_port: 8001, health_url: "http://127.0.0.1:8002/health" });
    const full = system({ isRoot: () => true, inContainer: () => false, portFree: async () => false });
    const manual = await deploy({ id: RUN, dir: kit("roothost-full"), io: shell }, steps(), full.sys);
    expect(manual.data).toMatchObject({ port: null, health_url: null });
    expect((manual.data as { lines: { line: string }[] }).lines[0]!.line).toEndWith("--run -- --port FREE_PORT");
    expect(manual.text).toContain("put a free port in place of FREE_PORT");
    expect(manual.text).not.toContain("<free port>");
  });

  test("readiness counts only while the child deploy started still runs: an answer after it ended is start_failed", async () => {
    // The child is read once right after the spawn, then it is gone. Something else answers its health address.
    let reads = 0;
    const alive = { start: "123456", session: 4242, cmdline: "sh serve.sh" };
    const s = system({ answers: async () => true, sleep: async () => {}, proc: (p) => (p !== 4242 ? alive : ++reads === 1 ? alive : null) });
    const dir = kit("ready-dead");
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys));
    expect([e.code, e.message]).toEqual(["start_failed", "The kit's engine started, then ended before it answered."]);
    expect(s.files[join(dir, deployRecord(RUN))]).toBeUndefined();
    // A new process that took its pid (another start time) is no child of this start either.
    let later = 0;
    const t = system({ answers: async () => true, sleep: async () => {}, proc: (p) => (p !== 4242 ? alive : ++later === 1 ? alive : { ...alive, start: "999999" }) });
    expect((await refused(deploy({ id: RUN, dir: kit("ready-reused"), io: shell, start: true, yes: true }, steps(), t.sys))).code).toBe("start_failed");
  });

  test("--no-send verifies without sending, and its next line carries it", async () => {
    const sent: boolean[] = [];
    const s: DeploySteps = { ...steps(), verifyLast: async () => { throw new CliError("verify_not_run", "none", "not_found"); }, verifyStart: async (_d, _m, _io, _a, send) => { sent.push(send !== false); return ok({ state: "running" }); } };
    const r = await deploy({ id: RUN, dir: kit("nosend"), io: shell, noSend: true }, withBackground(s), system().sys);
    expect(sent).toEqual([false]);
    expect(JSON.stringify(r.next)).toContain("no-send");
    expect(r.text).not.toContain("sends its numbers to the run when it ends");
  });
});

describe("--no-send holds through every line deploy hands on", () => {
  const io: Io = { out: () => {}, err: () => {}, json: true };
  /** No step a result hands on may send: no next with post, and no --post in any line. */
  const sendsNothing = (r: { next?: { argv: string[]; arguments: Record<string, unknown> }[]; hint?: string; data?: unknown }) => {
    for (const n of r.next ?? []) {
      expect(n.arguments.post).toBeUndefined();
      expect(n.argv).not.toContain("--post");
    }
    expect(r.hint ?? "").not.toContain("--post");
    expect(JSON.stringify(r.data ?? {})).not.toContain("--post");
  };

  test("no model folder found: the line that asks for it keeps --no-send", async () => {
    const s: DeploySteps = { ...steps(), check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: null, warm: false }) };
    const r = await deploy({ id: RUN, dir: kit("ns-model"), io, noSend: true }, s, system().sys);
    expect((r.data as { state: string; input: { line: string } }).input.line).toContain("--no-send");
    expect(r.text).toContain("--no-send");
  });

  test("ready with numbers not sent: --no-send offers only a human line for the reviewed report", async () => {
    const dir = kit("ns-ready");
    const sha256 = "b".repeat(64);
    const s: DeploySteps = { ...steps(), verifyLast: async () => ok({ run_id: RUN, kit_dir: dir, verified_folder: "/models/m", sha256, program: { verdict: "verified" }, posted: false, verdict: null }) };
    const r = await deploy({ id: RUN, dir, io, noSend: true }, s, system().sys);
    expect(r.data).toMatchObject({ state: "ready", posted: false });
    expect(r.next).toBeUndefined();
    sendsNothing(r);
    expect(r.text).toContain("Nothing was sent.");
    expect(r.text).not.toContain("Send them:");
    expect(r.text).toContain(`To send its numbers later: rightnow kit verify ${pathWord(dir)} --model /models/m --last --post --report-sha256 ${sha256}`);
  });

  test("deploy report selection while serving does not trigger another launch", async () => {
    const dir = kit("live-report");
    const sha256 = "c".repeat(64);
    const s = system();
    const st: DeploySteps = { ...steps(), verifyLast: async () => ok({ run_id: RUN, kit_dir: dir, model_folder: "/models/m", sha256, program: { verdict: "verified" }, posted: false }) };
    const first = await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, st, s.sys);
    expect(first.data).toMatchObject({ state: "started" });
    const r = await deploy({ id: RUN, dir, io: shell, post: true }, st, s.sys);
    expect(r.data).toMatchObject({ state: "ready", started: { pid: 4242 }, posted: false });
    expect(stepsOf(r)[0]?.arguments).toEqual({ dir, model: "/models/m", last: true, post: true, "report-sha256": sha256 });
    expect(r.text).toContain(`--last --post --report-sha256 ${sha256}`);
    const local = await deploy({ id: RUN, dir, io: shell, noSend: true }, st, s.sys);
    expect(local.next).toBeUndefined();
    expect(local.text).toContain(`--last --post --report-sha256 ${sha256}`);
    expect(s.calls.spawn.length).toBe(1);
    expect(s.calls.stopped).toEqual([]);
  });

  test("the recovery lines keep it: another revision, another run's folder, a start with no verify kept", async () => {
    const revision: DeploySteps = { ...steps(), check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/hf/snapshots/b", model_matches: "false", model: { repo: "org/m", revision: "a".repeat(40) }, warm: false }) };
    const e1 = await refused(deploy({ id: RUN, dir: kit("ns-rev"), io, noSend: true }, revision, system().sys));
    expect(e1.code).toBe("model_revision_differs");
    expect(e1.hint).toContain("--no-send");
    const other = await refused(deploy({ id: RUN, dir: kit("ns-other"), io, noSend: true }, steps({ run: "run_other99" }), system().sys));
    expect(other.code).toBe("kit_other_run");
    expect(other.hint).toContain("--no-send");
    const none: DeploySteps = { ...steps(), verifyLast: async () => { throw new CliError("verify_not_run", "none", "not_found"); } };
    const e3 = await refused(deploy({ id: RUN, dir: kit("ns-start"), io: shell, start: true, yes: true, noSend: true }, none, system().sys));
    expect(e3.code).toBe("start_refused");
    expect(e3.next?.[0]?.arguments).toMatchObject({ "no-send": true });
    expect(e3.hint).toContain("--no-send");
  });

  test("the start line keeps it: run as printed with no verify kept, the line it hands on verifies without sending", async () => {
    const dir = kit("ns startline");
    const r = await deploy({ id: RUN, dir, io, noSend: true }, steps(), system().sys);
    expect(r.data).toMatchObject({ state: "ready" });
    const line = (r.data as { lines: { name: string; line: string }[] }).lines[0]!;
    expect(line.name).toBe("start_beside");
    expect(line.line).toContain("--no-send");
    // Only the folder needs quoting here. Check its spelling and pass it on as one word.
    const parts = line.line.split(` --dir ${pathWord(dir)} `);
    expect(parts).toEqual([`rightnow deploy ${RUN}`, "--model /models/m --start --yes --no-send"]);
    const argv = [...parts[0]!.split(" "), "--dir", dir, ...parts[1]!.split(" ")];
    const p = parse(argv.slice(1), new Set(DEPLOY_COMMAND.booleans));
    expect(str(p, "dir")).toBe(dir);
    expect(p.words).toEqual(["deploy", RUN]);
    // The kept verify is gone by the time the person types it (the weights changed): the start is refused, and the
    // verify it names sends nothing.
    const none: DeploySteps = { ...steps(), verifyLast: async () => { throw new CliError("verify_not_run", "none", "not_found"); } };
    const e = await refused(deploy({ id: RUN, dir: str(p, "dir"), model: str(p, "model"), io: shell, start: bool(p, "start"), yes: bool(p, "yes"), noSend: bool(p, "no-send") }, none, system().sys));
    expect(e.code).toBe("start_refused");
    expect(e.next?.[0]?.arguments).toMatchObject({ "no-send": true });
    expect(e.hint).toContain("--no-send");
    sendsNothing(e);
    // A start typed without --yes is answered with the line that has both, and --no-send with them.
    const both = await refused(deploy({ id: RUN, dir, io: shell, start: true, noSend: true }, steps(), system().sys));
    expect(both.hint).toContain("--start --yes");
    expect(both.hint).toContain("--no-send");
    // A start that finds no model folder asks for it on the same start line, --no-send kept.
    const noModel: DeploySteps = { ...steps(), check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: null, warm: false }) };
    const asked = await deploy({ id: RUN, dir, io: shell, start: true, yes: true, noSend: true }, noModel, system().sys);
    expect((asked.data as { input: { line: string } }).input.line).toContain("--start --yes");
    expect((asked.data as { input: { line: string } }).input.line).toContain("--no-send");
  });

  test("a kept verify that could not compare, on a folder that lacks files: the verify line it names does not send", async () => {
    const s: DeploySteps = {
      ...steps(),
      check: async () => ok({ run_id: RUN, fits: { gpu: "true", engine: "true" }, runs_here: true, model_folder: "/models/m", model: { repo: "org/m", revision: "a".repeat(40) }, model_files: { missing: ["tokenizer.json"], differs: [] }, warm: false }),
      verifyLast: async () => ok({ run_id: RUN, program: { verdict: "not_comparable" }, posted: false, verdict: null }),
    };
    const e = await refused(deploy({ id: RUN, dir: kit("ns-files"), io, noSend: true }, s, system().sys));
    expect(e.code).toBe("model_files_missing");
    expect(e.hint).toContain("--detach");
    sendsNothing(e);
    // Only with --post does the same line send when it ends.
    const sends = await refused(deploy({ id: RUN, dir: kit("ns-files-send"), io, post: true }, s, system().sys));
    expect(sends.hint).toContain("--post --detach");
  });
});

describe("deploy --start starts the engine on the model folder it checked", () => {
  test("a model folder given relative to the shell reaches the engine and the check before the start as its whole path", async () => {
    const rel = join("tmp-test-models", "weights-rel");
    const whole = resolve(rel);
    const seen: string[] = [];
    const s = system({ serveEnv: async (_k, model) => { seen.push(`serve ${model}`); return { MODEL: model }; } });
    const base = steps();
    const st: DeploySteps = {
      ...base,
      check: async (d, m) => { seen.push(`check ${m}`); return base.check(d, m); },
      verifyLast: async (d, m, io) => { seen.push(`verify ${m}`); return base.verifyLast(d, m, io); },
    };
    const r = await deploy({ id: RUN, dir: kit("t7-rel"), model: rel, io: shell, start: true, yes: true }, st, s.sys);
    expect((r.data as { state: string }).state).toBe("started");
    expect(seen.filter((x) => x.startsWith("serve "))).toEqual([`serve ${whole}`]);
    // The environment receives the whole path before the final check of that same path.
    expect(seen.slice(-3)).toEqual([`serve ${whole}`, `check ${whole}`, `verify ${whole}`]);
  });
});

describe("the stop record: reserved before the spawn, one live start per record, and no child left without one", () => {
  const recordOf = (dir: string) => join(dir, deployRecord(RUN));

  test("the kit can run only after its Stop record is readable", async () => {
    for (const lost of [false, true]) {
      const dir = kit("gate-" + lost), path = recordOf(dir);
      const released: boolean[] = [];
      const s = system();
      s.sys.spawnDetached = () => ({ pid: 4242, release(start) {
        if (start) expect(JSON.parse(s.files[path]!)).toMatchObject({ run: RUN, pid: 4242, session: 4242, start: "123456" });
        released.push(start);
      } });
      if (lost) s.sys.writePrivate = () => {};
      const attempt = deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
      if (lost) {
        await refused(attempt);
        expect(observeDeploy(RUN, [dir], new Map(), s.sys).state).toBe("unconfirmed");
        expect((await refused(deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys))).code).toBe("stop_refused");
        expect(s.calls.stopped).toEqual([]);
      } else await attempt;
      expect(released).toEqual([!lost]);
    }
  });

  test.skipIf(process.platform !== "linux")("the detached shell exits on a closed pipe and keeps argv and PID on release", async () => {
    for (const start of [false, true]) {
      const dir = kit("pipe-" + start), file = join(dir, "ran");
      writeFileSync(join(dir, "fixture.sh"), 'printf "%s\\n" "$$" "$1" >ran\n');
      const child = REAL_SYSTEM.spawnDetached(["sh", "fixture.sh", "a b $c"], { cwd: dir, env: { PATH: "/usr/bin:/bin" }, log: join(dir, SERVE_LOG) });
      if (typeof child === "number") throw new Error("The kit ran before its record was written");
      expect(existsSync(file)).toBe(false);
      child.release(start);
      for (let tries = 0; tries < 200 && REAL_SYSTEM.proc(child.pid); tries++) await Bun.sleep(10);
      expect(REAL_SYSTEM.proc(child.pid)).toBeNull();
      if (start) expect(readFileSync(file, "utf8")).toBe(`${child.pid}\na b $c\n`);
      else expect(existsSync(file)).toBe(false);
    }
  });

  test("a record that cannot be written stops the child deploy just started, and nothing keeps running", async () => {
    const dir = kit("t6-full");
    const s = system({ writePrivate: () => { throw Object.assign(new Error("no space left"), { code: "ENOSPC", syscall: "write" }); } });
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys));
    expect([e.code, e.exit, e.data?.reason]).toEqual(["local_write", "machine", "disk_full"]);
    expect(e.hint).toStartWith("Nothing keeps running.");
    expect(s.calls.spawn).toHaveLength(1);
    expect(s.calls.stopped).toEqual([4242]);
    expect(s.files[recordOf(dir)]).toBeUndefined();
  });

  test("a boot id that cannot be read stops the child: no engine runs that --stop could not find", async () => {
    const dir = kit("t6-boot");
    const s = system({ bootId: () => null });
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys));
    expect([e.code, e.exit]).toEqual(["start_failed", "machine"]);
    expect(s.calls.stopped).toEqual([4242]);
    expect(s.files[recordOf(dir)]).toBeUndefined();
  });

  test("the record is reserved before the spawn: a reservation another start took first refuses, and nothing spawns", async () => {
    const dir = kit("t6-order");
    const order: string[] = [];
    const s = system({
      reserve: (path) => { order.push(`reserve ${path === recordOf(dir)}`); return true; },
      spawnDetached: () => { order.push("spawn"); return 4242; },
      writePrivate: (path) => { order.push(`write ${path === recordOf(dir)}`); },
    });
    await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
    expect(order).toEqual(["reserve true", "spawn", "write true"]);
    const taken = system({ reserve: () => false });
    const e = await refused(deploy({ id: RUN, dir: kit("t6-taken"), io: shell, start: true, yes: true }, steps(), taken.sys));
    expect([e.code, e.exit]).toEqual(["already_started", "refused"]);
    expect(taken.calls.spawn).toEqual([]);
  });

  test("a second start while the kit deploy started for this run still runs is refused, and the first record stays", async () => {
    const dir = kit("t6-twice");
    const s = system();
    await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
    const first = s.files[recordOf(dir)];
    expect(JSON.parse(first!)).toMatchObject({ pid: 4242, run: RUN });
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true, port: 9002 }, steps(), s.sys));
    expect([e.code, e.exit]).toEqual(["already_started", "refused"]);
    expect(e.hint).toContain(`rightnow deploy ${RUN} --dir ${pathWord(dir)} --stop`);
    expect(e.data).toMatchObject({ run: RUN, pid: 4242, port: 8001 });
    expect(s.calls.spawn).toHaveLength(1);
    expect(s.files[recordOf(dir)]).toBe(first);
    expect(s.calls.stopped).toEqual([]);
    // A start still under way (its reservation names a CLI process that runs) is refused the same way.
    const under = system();
    const busy = kit("t6-under");
    under.files[recordOf(busy)] = JSON.stringify({ state: "starting", run: RUN, cli_pid: 999, cli_start: "123456", boot_id: "boot-1" });
    expect((await refused(deploy({ id: RUN, dir: busy, io: shell, start: true, yes: true }, steps(), under.sys))).code).toBe("already_started");
    expect(under.calls.spawn).toEqual([]);
  });

  test("a record whose process ended (or another boot's) is cleared, and the start goes on", async () => {
    for (const [name, rec] of [
      ["t6-ended", { pid: 777, start: "old", boot_id: "boot-1", session: 777, cmdline: "sh serve.sh", port: 8001, started_utc: "x", run: RUN }],
      ["t6-boot2", { pid: 4242, start: "123456", boot_id: "boot-0", session: 4242, cmdline: "sh serve.sh", port: 8001, started_utc: "x", run: RUN }],
      ["t6-boot2-space", { pid: 4242, start: "123456", boot_id: "boot-0", pid_space: "pid:[12]", session: 4242, cmdline: "sh serve.sh", port: 8001, started_utc: "x", run: RUN }],
      ["t6-crashed", { state: "starting", run: RUN, cli_pid: 999, cli_start: "gone", boot_id: "boot-1" }],
      ["t6-crashed-boot2", { state: "starting", run: RUN, pid_space: "pid:[12]", cli_pid: 999, cli_start: "123456", boot_id: "boot-0" }],
    ] as const) {
      const s = system();
      const dir = kit(name);
      s.files[recordOf(dir)] = JSON.stringify(rec);
      const r = await deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys);
      expect((r.data as { state: string }).state, name).toBe("started");
      expect(JSON.parse(s.files[recordOf(dir)]!)).toMatchObject({ pid: 4242, start: "123456", boot_id: "boot-1", run: RUN });
    }
  });

  test("a record that is not this user's own: --stop stops nothing, and --start starts nothing", async () => {
    const dir = kit("t6-foreign");
    const s = system({ readRecord: () => ({ foreign: true }) });
    writeFileSync(recordOf(dir), JSON.stringify({ pid: 4242, start: "123456", boot_id: "boot-1", session: 4242, cmdline: "x", port: 8001, started_utc: "x", run: RUN }));
    const e = await refused(deploy({ id: RUN, dir, io: shell, stop: true }, steps(), s.sys));
    expect([e.code, e.exit]).toEqual(["kit_folder_unsafe", "refused"]);
    expect(e.hint).toStartWith("Nothing was stopped.");
    expect(s.calls.stopped).toEqual([]);
    expect(s.calls.removed).toEqual([]);
    const f = await refused(deploy({ id: RUN, dir: kit("t6-foreign-start"), io: shell, start: true, yes: true }, steps(), s.sys));
    expect(f.code).toBe("kit_folder_unsafe");
    expect(s.calls.spawn).toEqual([]);
  });

  test("on this machine: the record is made only where none is, private, and read back only as this user's own file", () => {
    const dir = kit("t6-real");
    const path = recordOf(dir);
    expect(REAL_SYSTEM.readRecord(path)).toBeNull();
    expect(REAL_SYSTEM.reserve(path, "{\"state\":\"starting\"}")).toBe(true);
    expect(REAL_SYSTEM.reserve(path, "{}")).toBe(false);
    expect(REAL_SYSTEM.readRecord(path)).toEqual({ text: "{\"state\":\"starting\"}" });
    REAL_SYSTEM.writePrivate(path, "{\"pid\":1}", "{\"state\":\"starting\"}");
    expect(REAL_SYSTEM.readRecord(path)).toEqual({ text: "{\"pid\":1}" });
    // The pid is written only over this start's own reservation: a record that holds anything else, or none, stays.
    expect(() => REAL_SYSTEM.writePrivate(path, "{\"pid\":2}", "{\"state\":\"starting\"}")).toThrow();
    expect(REAL_SYSTEM.readRecord(path)).toEqual({ text: "{\"pid\":1}" });
    const gone = join(dir, ".rightnow-deploy-run_gone01.json");
    expect(() => REAL_SYSTEM.writePrivate(gone, "{\"pid\":1}", "{\"state\":\"starting\"}")).toThrow();
    expect(existsSync(gone)).toBe(false);
    if (process.platform !== "win32") {
      expect(statSync(path).mode & 0o777).toBe(0o600);
      // A link is never read through, and a file other users may write is not this user's alone.
      const link = join(dir, ".rightnow-deploy-run_link01.json");
      symlinkSync(path, link);
      expect(REAL_SYSTEM.readRecord(link)).toEqual({ foreign: true });
      expect(REAL_SYSTEM.reserve(link, "{}")).toBe(false);
      chmodSync(path, 0o620);
      expect(REAL_SYSTEM.readRecord(path)).toEqual({ foreign: true });
    }
  });

  test.skipIf(process.platform === "win32")("on this machine: a pipe put where the record goes is read as not this user's own at once, never waited on", () => {
    const path = recordOf(kit("t6-fifo"));
    expect(spawnSync("mkfifo", [path]).status).toBe(0);
    // In a child of its own, so a read that waits on the pipe ends at the timeout instead of holding this file's tests.
    const src = resolve(import.meta.dir, "../src/kit/deploy-start.ts");
    const r = spawnSync(process.execPath, ["-e", `const { REAL_SYSTEM } = await import(${JSON.stringify(src)}); console.log(JSON.stringify(REAL_SYSTEM.readRecord(${JSON.stringify(path)})));`], { encoding: "utf8", timeout: 15_000 });
    expect(r.signal).toBeNull();
    expect(JSON.parse(r.stdout.trim())).toEqual({ foreign: true });
  });

  test("the same start typed again while its kit serves on that port is refused as already started, never as a taken port", async () => {
    const s = system({ free: false });
    const dir = kit("t6-port");
    s.files[recordOf(dir)] = JSON.stringify({ pid: 4242, start: "123456", boot_id: "boot-1", session: 4242, cmdline: "sh serve.sh", port: 8001, started_utc: "x", run: RUN });
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys));
    expect([e.code, e.exit]).toEqual(["already_started", "refused"]);
    expect(e.hint).toContain(`rightnow deploy ${RUN} --dir ${pathWord(dir)} --stop`);
    expect(s.calls.spawn).toEqual([]);
    // A start under way is refused the same way while the port it takes is not free yet.
    const under = system({ free: false });
    const busy = kit("t6-port-under");
    under.files[recordOf(busy)] = JSON.stringify({ state: "starting", run: RUN, cli_pid: 999, cli_start: "123456", boot_id: "boot-1" });
    expect((await refused(deploy({ id: RUN, dir: busy, io: shell, start: true, yes: true }, steps(), under.sys))).code).toBe("already_started");
  });

  test("a kit an older CLI started and recorded for the whole folder still runs: a start for that run on another port is refused", async () => {
    const live = { pid: 4242, start: "123456", boot_id: "boot-1", session: 4242, cmdline: "sh serve.sh", port: 8001, started_utc: "x" };
    const s = system();
    const dir = kit("t6-legacy-start");
    writeFileSync(join(dir, DEPLOY_RECORD), JSON.stringify({ ...live, run: RUN }));
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true, port: 9002 }, steps(), s.sys));
    expect([e.code, e.exit]).toEqual(["already_started", "refused"]);
    expect(e.data).toMatchObject({ run: RUN, pid: 4242, port: 8001 });
    expect(s.calls.spawn).toEqual([]);
    // One that names another run, or whose process ended, holds nothing: the start goes on.
    for (const [name, rec] of [["t6-legacy-other", { ...live, run: "run_other99" }], ["t6-legacy-ended", { ...live, start: "old", run: RUN }]] as const) {
      const t = system();
      const d = kit(name);
      writeFileSync(join(d, DEPLOY_RECORD), JSON.stringify(rec));
      const r = await deploy({ id: RUN, dir: d, io: shell, start: true, yes: true, port: 9002 }, steps(), t.sys);
      expect((r.data as { state: string }).state, name).toBe("started");
    }
  });

  test("a start whose record another start took before its pid was written stops its own engine, and leaves that record as it is", async () => {
    const theirs = JSON.stringify({ state: "starting", run: RUN, cli_pid: 999, cli_start: "123456", boot_id: "boot-1", started_utc: "x" });
    for (const [name, takeOver] of [["t6-took", true], ["t6-cleared", false]] as const) {
      const dir = kit(name);
      const path = recordOf(dir);
      const s = system({
        readRecord: REAL_SYSTEM.readRecord, reserve: REAL_SYSTEM.reserve, writePrivate: REAL_SYSTEM.writePrivate, remove: REAL_SYSTEM.remove,
        // Between this start's spawn and its record write, another start clears the record, and takes it or not yet.
        spawnDetached: (argv, o) => {
          s.calls.spawn.push({ argv, cwd: o.cwd, log: o.log });
          rmSync(path);
          if (takeOver) REAL_SYSTEM.reserve(path, theirs);
          return 4242;
        },
      });
      const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true }, steps(), s.sys));
      expect([e.code, e.exit], name).toEqual(["already_started", "refused"]);
      expect(e.hint, name).toStartWith("Nothing keeps running from this start.");
      expect(s.calls.stopped, name).toEqual([4242]);
      if (takeOver) expect(readFileSync(path, "utf8")).toBe(theirs);
      else expect(existsSync(path), name).toBe(false);
    }
  });
});
