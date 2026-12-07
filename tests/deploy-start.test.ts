import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CliError } from "../src/core/errors.ts";
import { shellQuote, type Io, type Result } from "../src/core/output.ts";
import { deploy, type DeploySteps } from "../src/kit/deploy.ts";
import { DEPLOY_RECORD, deployRecord, SERVE_LOG, type StartSystem } from "../src/kit/deploy-start.ts";
import { writeHome } from "../src/kit/home.ts";
import { MANIFEST_FILE } from "../src/kit/pull.ts";
import { toolList } from "../src/mcp.ts";

// deploy --start --yes and --stop under its conditions: a start only from the person's own shell (the entry
// point says so in code), Linux, not root, the kit checked again right before, a free integer port, argv never a shell
// string, a 0600 log, no request logging, and a stop only of what deploy itself started.

const RUN = "run_start01";
const root = mkdtempSync(join(import.meta.dir, "../tmp-test-start-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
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
    check: async () => ok({ run_id: o.run ?? RUN, fits: { gpu: o.gpu ?? "true", engine: "true" }, runs_here: true, model_folder: "/models/m", warm: false }),
    warm: async () => ok({}),
    verifyLast: async () => ok({ run_id: o.verifiedRun ?? RUN, program: { verdict: o.verdict ?? "verified" } }),
    verifyStart: async () => ok({}),
    line: async (name) => ok(name === "serve" ? { line: "rightnow kit serve /k --model /models/m --run", port: 8001, health_url: "http://127.0.0.1:8001/health" } : { line: "rightnow kit rollback /k --run" }),
  };
}

function system(over: Partial<StartSystem> & { free?: boolean } = {}) {
  const calls: { spawn: { argv: string[]; cwd: string; log: string }[]; stopped: number[]; written: Record<string, string>; removed: string[] } = { spawn: [], stopped: [], written: {}, removed: [] };
  const files: Record<string, string> = {};
  const base: StartSystem = {
    platform: "linux",
    isRoot: () => false,
    portFree: async () => over.free ?? true,
    readText: (path) => files[path] ?? (() => { try { return require("node:fs").readFileSync(path, "utf8") as string; } catch { return null; } })(),
    serveEnv: async () => ({ MODEL: "/models/m" }),
    spawnDetached: (argv, o) => { calls.spawn.push({ argv, cwd: o.cwd, log: o.log }); return 4242; },
    proc: () => ({ start: "123456", session: 4242, cmdline: "sh serve.sh --host 127.0.0.1 --port 8001" }),
    bootId: () => "boot-1",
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
    const stop = `rightnow deploy ${RUN} --dir ${shellQuote(home)} --stop`;
    expect((r.data as { stop_line: string }).stop_line).toBe(stop);
    expect(r.text).toContain(`To stop only this kit: ${stop}`);
    expect(r.next).toEqual([{ argv: ["rightnow", "deploy", RUN, "--dir", home, "--stop", "--json"], tool: "rightnow_deploy", arguments: { id: RUN, dir: home, stop: true } }]);
    const stopped = await deploy({ id: RUN, dir: home, io: shell, stop: true }, st, s.sys);
    expect((stopped.data as { state: string }).state).toBe("stopped");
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
    const ofB: DeploySteps = { ...steps({ run: OTHER, verifiedRun: OTHER }), pull: async (id) => { pulls.push(id); return ok({ home: null, home_current: null, kit_dir: kitB, already: true }); } };
    // Run A starts from its own home. Run B, deployed with --dir naming that home, gets its kit pulled beside A's.
    await deploy({ id: RUN, dir: home, io: shell, start: true, yes: true }, steps(), s.sys);
    const ready = await deploy({ id: OTHER, dir: home, io: shell }, ofB, s.sys);
    const line = (ready.data as { lines: { line: string }[] }).lines[0]!.line;
    // The start line names B's own kit folder, so run as printed it opens B's kit at once and asks RightNow nothing.
    expect(line).toBe(`rightnow deploy ${OTHER} --dir ${shellQuote(kitB)} --model /models/m --start --yes`);
    pulls.length = 0;
    const b = await deploy({ id: OTHER, dir: kitB, io: shell, start: true, yes: true, port: 9001 }, ofB, s.sys);
    expect(pulls).toEqual([]);
    expect(s.calls.spawn.map((c) => c.cwd)).toEqual([kitA, kitB]);
    expect(Object.keys(s.calls.written).sort()).toEqual([join(home, deployRecord(RUN)), join(kitB, deployRecord(OTHER))].sort());
    // B started by hand from the shared home too: its record is its own, beside A's, never over it.
    await deploy({ id: OTHER, dir: home, io: shell, start: true, yes: true, port: 9002 }, ofB, s.sys);
    expect(JSON.parse(readFileSync(join(home, deployRecord(RUN)), "utf8"))).toMatchObject({ pid: 101, run: RUN });
    expect(JSON.parse(readFileSync(join(home, deployRecord(OTHER)), "utf8"))).toMatchObject({ pid: 103, run: OTHER });
    // A's stop line stops A's kit alone.
    const stopA = await deploy({ id: RUN, dir: home, io: shell, stop: true }, steps(), s.sys);
    expect(stopA.data).toMatchObject({ state: "stopped", run: RUN, pid: 101 });
    expect(s.calls.stopped).toEqual([101]);
    expect(existsSync(join(home, deployRecord(OTHER)))).toBe(true);
    // B's own stop lines stop B's kits.
    expect((b.data as { stop_line: string }).stop_line).toBe(`rightnow deploy ${OTHER} --dir ${shellQuote(kitB)} --stop`);
    await deploy({ id: OTHER, dir: kitB, io: shell, stop: true }, ofB, s.sys);
    await deploy({ id: OTHER, dir: home, io: shell, stop: true }, ofB, s.sys);
    expect(s.calls.stopped).toEqual([101, 102, 103]);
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
    const s = system({ stdinTty: () => false });
    const e = await refused(deploy({ id: RUN, dir, io: shell, start: true, yes: true, port: 8123 }, steps(), s.sys));
    expect(e.code).toBe("start_refused");
    // The line carries the folder and the model this deploy used, so it starts the very kit that was verified.
    const line = `rightnow deploy ${RUN} --dir ${shellQuote(dir)} --model /models/m --start --yes --port 8123`;
    expect(e.data).toEqual({ line });
    expect(e.hint).toContain(line);
    expect(s.calls.spawn).toEqual([]);
    // With --gpu too, and with no --port none is added.
    const g = await refused(deploy({ id: RUN, dir, gpu: "b200", model: "/data/models/x", io: shell, start: true, yes: true }, steps(), s.sys));
    expect(g.data).toEqual({ line: `rightnow deploy ${RUN} --dir ${shellQuote(dir)} --model /data/models/x --gpu b200 --start --yes` });
  });

  test("--start needs --yes typed with it, and --yes or --port alone are usage errors", async () => {
    const dir = kit("c");
    for (const o of [{ start: true }, { yes: true }, { port: 9000 }, { start: true, yes: true, stop: true }]) {
      const e = await refused(deploy({ id: RUN, dir, io: shell, ...o }, steps(), system().sys));
      expect(e.exit, JSON.stringify(o)).toBe("usage");
    }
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

  test("checked again right before: a verify of another run, another run's kit (even verified), or another GPU, refuses", async () => {
    for (const o of [{ verifiedRun: "run_other99" }, { run: "run_other99", verifiedRun: "run_other99" }, { gpu: "false" }]) {
      const s = system();
      // The first pass reads the kit as fine; the start's own re-check sees what changed since.
      let n = 0;
      const st = steps();
      const changed = steps(o);
      const live: DeploySteps = { ...st, check: async (...a) => (++n > 1 ? changed.check(...a) : st.check(...a)), verifyLast: async (...a) => (n > 1 ? changed.verifyLast(...a) : st.verifyLast(...a)) };
      const e = await refused(deploy({ id: RUN, dir: kit(`e-${Object.keys(o)[0]}`), io: shell, start: true, yes: true }, live, s.sys));
      expect(e.code, JSON.stringify(o)).toBe("start_refused");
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
