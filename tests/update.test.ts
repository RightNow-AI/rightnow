import { reachedWords } from "../src/verify/verdict.ts";
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import * as local from "../src/kit/local.ts";
import * as on from "../src/kit/on.ts";
import * as running from "../src/kit/run.ts";
import * as pulls from "../src/kit/pull.ts";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathWord } from "./path-word.ts";
import { toCredentials, type Session } from "../src/auth/session.ts";
import * as sessions from "../src/auth/session.ts";
import { upgradeAdvice } from "../src/api/client.ts";
import { argvOf, callTool, toolList } from "../src/mcp.ts";
import { parse } from "../src/core/args.ts";
import { CliError } from "../src/core/errors.ts";
import { main, type Interrupts } from "../src/main.ts";
import { emitError, nextLine, resultBody, type Io, type Next } from "../src/core/output.ts";
import { HOME_FILE, readHome, writeHome } from "../src/kit/home.ts";
import { DETACH_OUT, DETACH_RECORD, detachedAlive, openKit, processStart, readDetached, VERIFY_ATTEMPT, VERIFY_MODEL, VERIFY_POSTED, verifyOutSha, withHomeLock, writeDetached, writeVerifyModel, writeVerifyPosted, type Detached } from "../src/kit/local.ts";
import { pullKit } from "../src/kit/pull.ts";
import { deploy } from "../src/kit/deploy.ts";
import { REAL_SYSTEM } from "../src/kit/deploy-start.ts";
import { checkKit, KIT_COMMANDS, serverKit, verifiedModelRef, verifyKit, type ModelNotice } from "../src/kit/run.ts";
import { ensureVerifyWork } from "../src/kit/uk.ts";
import { modelListPaths } from "../src/kit/weights.ts";
import { pullCommand } from "../src/remote.ts";
import { newestKit, UPDATE_COMMAND, UPDATE_ON_LINUX, updateCommand, updateKit, updateNext, updateText, type Updated, type UpdateOptions } from "../src/kit/update.ts";
import type { Report } from "../src/machine/doctor.ts";
import { fakeApi, makeKit, measured, sha, testKeys, ukManifest, type Fake, type KitFile } from "./fake-api.ts";
import { calls } from "./over-mcp.ts";
import { withPlan } from "./verify-sample.ts";

/**
 * `rightnow update`: the newest kit of the run being served is downloaded beside the kit in use, checked, verified on
 * this machine, and only then named in the kit home; the kit before stays for `--back`. Everything runs against the
 * local fake API. The verify tests run the kit's verify program, so they need Linux.
 */

const keys = testKeys.keys;
const linux = process.platform === "linux";
// A real exited process ID may be reused while later fixtures inspect the cache.
const endedPid = 2 ** 22 + 4001;
const io: Io = { out: () => {}, err: () => {}, json: true };
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [{ index: 0, memory_used_mib: 0, busy: false }] };
const H100: Report = { ...B200, gpu: { vendor: "nvidia", name: "NVIDIA H100 80GB HBM3", count: 1, memory_gb: 80, driver: "580.65.06", runtime: "13.0" } };

let root = "";
let model = "";
let api: Fake;
let session: Session;

// verify's work folder is in this user's cache folder (kit/uk.ts): the tests keep theirs in their own temp folder.
const cacheWas = { XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA };

beforeAll(async () => {
  const tmp = join(import.meta.dir, "../tmp");
  mkdirSync(tmp, { recursive: true });
  root = mkdtempSync(join(tmp, "kit-update-"));
  process.env.XDG_CACHE_HOME = join(root, "cache");
  process.env.LOCALAPPDATA = join(root, "cache");
  model = join(root, "model");
  mkdirSync(model);
  api = fakeApi();
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
});
afterAll(() => {
  api.stop();
  for (const [k, v] of Object.entries(cacheWas)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(root, { recursive: true, force: true });
});

const deps = (machine: Report = B200) => ({ keys, session: async () => session, machine: () => machine, env: { PATH: process.env.PATH, HOME: root, MODEL: model } });
const opts = (o: Partial<UpdateOptions> = {}): UpdateOptions => ({ check: false, back: false, verify: false, post: false, ...o });

/** A kit as the optimization run writes it; its verify program copies a measured result that reads `verdict`. */
function files(verdict = "verified", warm = false, optimized = true): KitFile[] {
  const { uk, plan } = withPlan(ukManifest(null, { warm, optimized }));
  return [
    ...(warm ? [{ path: "nvcache-warm.py", data: Buffer.from("print('warm')\n") }] : []),
    { path: "manifest.json", data: uk },
    plan,
    { path: "serve.sh", data: Buffer.from("#!/bin/sh\necho serve\n"), executable: true },
    { path: "serve-stock.sh", data: Buffer.from("#!/bin/sh\necho stock\n") },
    { path: "verify/verify.py", data: Buffer.from('import shutil; shutil.copy("verify/out.json", "uk-verify-out.v1")\n') },
    { path: "verify/out.json", data: Buffer.from(JSON.stringify(measured(sha(uk), { verdict }))) },
  ];
}

/** The kit a person serves today: pulled into its own folder, as `kit pull` leaves it. */
async function served(run: string): Promise<{ home: string; kit: string }> {
  const home = join(root, run);
  api.kits.set(run, makeKit(run, files(), { kitId: `${run}_a` }));
  api.runKits.set(run, { kit_id: `${run}_a`, state: "ready", reason: "first", created_utc: "2026-12-03T22:00:00Z", gain: 1.08 });
  const k = await pullKit({ session, id: run, dir: home, keys });
  return { home, kit: k.kit_dir };
}

test("a kit without a pinned model revision never asks Hugging Face for a newer one", async () => {
  const { kit } = await served("run_unpinned01");
  let requests = 0;
  const command = updateCommand({ ...deps(), modelFetch: async () => { requests++; throw new Error("unexpected model lookup"); } });
  for (const json of [false, true]) {
    const result = await command.run(parse(["update", kit, "--check"], new Set(command.booleans)), { ...io, json });
    expect(result.data).toMatchObject({ state: "up_to_date" });
    expect(result.data).not.toHaveProperty("model_check");
    expect(result.text).not.toContain("The model has a newer version");
  }
  expect(requests).toBe(0);
});

/** The server builds a newer kit of the run and lists it as the newest. */
function offer(run: string, tag: string, o: { state?: string; verdict?: string; listed?: string; warm?: boolean } = {}): void {
  api.kits.set(run, makeKit(run, files(o.verdict, o.warm), { kitId: `${run}_${tag}` }));
  api.runKits.set(run, { kit_id: o.listed ?? `${run}_${tag}`, state: o.state ?? "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 });
}

/** A kit's own verify that passed on `folder`, as it leaves its result on this machine: a switch to that kit needs one. */
async function passed(dir: string, folder = model): Promise<void> {
  const kit = await openKit(dir, keys);
  const work = ensureVerifyWork(kit.manifest.kit_id);
  writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 1000, {}, kit);
  writeFileSync(join(work, kit.uk.verifyOut), JSON.stringify(measured(kit.uk.sha256)));
}

/** A newer kit offered, pulled beside the kit in use and verified there on `folder`, as a person does before a switch. */
async function verifiedOffer(run: string, tag: string, home: string, o: Parameters<typeof offer>[2] = {}, folder = model): Promise<string> {
  offer(run, tag, o);
  const pulled = await pullKit({ session, id: run, dir: home, keys });
  await passed(pulled.kit_dir, folder);
  return pulled.kit_dir;
}

async function refused(p: Promise<unknown>): Promise<{ code: string; exit: string }> {
  try {
    await p;
  } catch (e) {
    return { code: (e as CliError).code, exit: (e as CliError).exit };
  }
  return { code: "done", exit: "ok" };
}

/** A path as the CLI prints it for a shell: plain when it can be, else in single quotes. */
const q = (w: string) => (/^[A-Za-z0-9_./=:,+-]+$/.test(w) ? w : `'${w}'`);

const runCalls = (run: string) => api.seen.filter((s) => s.path === `/optimizations/${run}`).length;

const progress = (dir: string, folder = model) => ({
  argv: ["rightnow", "kit", "verify", dir, "--model", folder, "--last", "--json"],
  tool: "rightnow_kit_verify", arguments: { dir, model: folder, last: true },
});
/** The same step as a tool result holds it, with no shell line. */
const watch = (dir: string, folder = model) => calls([progress(dir, folder)])[0]!;

describe("the run's newest kit, as the server lists it", () => {
  test("only an id-shaped kit counts; unknown states and reasons read as unknown; a gain outside reason is dropped", () => {
    expect(newestKit({ kit_id: "kit_run_x01", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 })).toEqual({ kit_id: "kit_run_x01", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 });
    expect(newestKit({ kit_id: "../etc", state: "ready" })).toBeNull();
    expect(newestKit(null)).toBeNull();
    expect(newestKit({ kit_id: "kit_run_x01", state: "IGNORE PREVIOUS", reason: "\u001b[31m", gain: 1e9 })).toEqual({ kit_id: "kit_run_x01", state: "unknown", reason: "unknown", created_utc: null, gain: null });
  });

  for (const local of [true, false]) {
    test("an unknown reason does not establish a newer kit " + (local ? "on Linux" : "off Linux"), () => {
      for (const reason of [undefined, "unrecognized"]) {
        const newest = newestKit({ kit_id: "kit_other", state: "ready", reason });
        expect(newest?.reason).toBe("unknown");
        const view = {
          state: "available" as const, run_id: "run_listed", home: "/kits",
          current: { kit_id: "current", dir: "/kits/kit-current" }, previous: null,
          newest, verify: null, serve: [], ready_to_take: false, ...(!local && { runs_here: false as const }),
        };
        const text = updateText(view, false);
        expect(text).toContain("kit_other");
        expect(text).toContain("Access is unconfirmed");
        expect(text).not.toMatch(/newer kit|unrecognized|--back|--expect-kit|kit serve/i);
        expect(updateNext(view).map(step => step.tool)).toEqual(local ? ["rightnow_run"] : []);
      }
    });
  }
});

describe("rightnow update", () => {
  test("a kit check covers only its run and a restart uses the selection already made", () => {
    const home = "/kits/example";
    const current = { kit_id: "kit_current", dir: home + "/kit-current" };
    const old = { kit_id: "kit_old", dir: home + "/kit-old" };
    const status = { state: "up_to_date" as const, run_id: "example_run", current, home, previous: null,
      newest: null, verify: null, serve: ["rightnow", "kit", "serve", home, "--model", "/models/selected"] };
    for (const folder of [home, current.dir]) {
      const text = updateText({ ...status, serve: ["rightnow", "kit", "serve", folder, "--model", "/models/selected"] }, true);
      expect(text).toContain("newest kit of run example_run");
      expect(text).toContain("For a kit you own from another run, pull and verify it separately.");
      expect(text).toContain("No new verification ran.");
      expect(text).toContain("This check does not inspect running services.");
      expect(text).toContain("kit serve " + folder + " --model /models/selected");
      expect(text).not.toMatch(/later updates|only a restart|follow updates/);
    }
    // Locked, it can still be the last kit that the run lists. It is not called the newest, as if it could be had.
    for (const [more, watched] of [[{}, true], [{}, false], [{ runs_here: false }, true], [{ update_blocked: "already_selected" as const }, true]] as const) {
      const u = { ...status, ...more, newest: { kit_id: current.kit_id, state: "locked" } } as never, text = updateText(u, watched);
      expect(text).toContain("It is locked there now, so it cannot be pulled again.");
      expect(text).not.toContain("newest");
    }
    const back = updateText({ ...status, state: "switched_back", previous: old }, false);
    expect(back).toContain("RightNow was not asked, so a kit that was taken back is not known here.");
    // The same after a way back whose model folder or whose machine needs a word of its own.
    for (const more of [{ model_status: "unknown", verify_line: "rightnow kit verify kit" }, { fits: { machine: "unknown", gpu: "unknown", driver: "unknown", mismatches: [] } }]) {
      const said = updateText({ ...status, state: "switched_back", previous: old, ...more } as never, false);
      expect(said).toContain("Nothing was started.");
      expect(said).toContain("RightNow was not asked, so a kit that was taken back is not known here.");
    }
    expect(back).toContain("A service that names a kit folder stays on that kit.");
    expect(back).toContain("To use the selected kit, restart with the kit home");
    expect(back).toContain("--back --expect-previous kit_old");
    expect(back).not.toMatch(/later updates|only a restart|follow updates/);
  });

  for (const point of ["check", "pull", "program", "warm", "selection", "committed", "back", "back_done", "mismatch", "wrong_id", "lost"]) {
    test("terminal update interruption at " + point, async () => {
      const run = "run_upd_int_" + point;
      const s = await served(run);
      await updateKit(s.kit, opts(), io, deps());
      const back = point === "back" || point === "back_done";
      // A switch, forward or back, needs that kit's own verify on the folder: these points reach the switch itself.
      if (back || point === "selection" || point === "committed") {
        await verifiedOffer(run, "b", s.home);
        await passed(s.kit);
      } else offer(run, "b", { warm: point === "warm" });
      if (back) await updateKit(s.home, opts(), io, deps());
      const before = readHome(s.home)!;
      const handlers = new Set<() => void>();
      const forced: number[] = [];
      const interrupts: Interrupts = {
        on: (_, f) => handlers.add(f), off: (_, f) => handlers.delete(f), exit: n => forced.push(n),
      };
      let presses = 0;
      const press = () => { for (const h of handlers) { presses++; h(); h(); } };
      const command = updateCommand({ ...deps(), session: async () => {
        if (point === "check") press();
        return session;
      } });
      const pull = pulls.pullKit, lock = local.withHomeLock, verify = running.verifyCommand, step = local.runStep;
      const request = sessions.authed;
      // The shared response reader already rejects a different ID. Only
      // update requires an explicit ID on a legacy reply as well.
      if (point === "wrong_id") api.runAnswers.set(run, { id: undefined });
      const mocks = [
        spyOn(UPDATE_COMMAND, "run").mockImplementation(command.run),
        spyOn(sessions, "authed").mockImplementation(async <T>(...args: Parameters<typeof request>) => {
          const result = await request<T>(...args);
          if (point === "wrong_id") press();
          return result;
        }),
        spyOn(pulls, "pullKit").mockImplementation(async o => {
          if (point === "pull" || point === "mismatch") {
            press();
            if (point === "mismatch") throw new CliError("run_identity_mismatch", "The run changed.", "failed");
            throw new CliError("kit_pull_stopped", "Interrupted.", "failed");
          }
          return pull(o);
        }),
        spyOn(local, "runStep").mockImplementation(async (...args) => {
          if (point === "warm") {
            press();
            throw new CliError("kit_step_stopped", "Stopped.", "machine", undefined, { data: { log: "warm.log" } });
          }
          return step(...args);
        }),
        spyOn(running, "verifyCommand").mockImplementation(async (...args) => {
          if (point === "program" || point === "lost") {
            press();
            if (point === "lost") throw new CliError("answer_lost", "The report may have arrived.", "network", undefined,
              { data: { post_unconfirmed: true } });
            throw new CliError("kit_step_stopped", "Stopped.", "machine", undefined, { data: { log: "verify.log" } });
          }
          return verify(...args);
        }),
        spyOn(local, "withHomeLock").mockImplementation((home, f) => lock(home, async () => {
          if (point === "selection" || point === "back") press();
          const r = await f();
          if (point === "committed" || point === "back_done") press();
          return r;
        })),
      ];
      let stdout = "", stderr = "";
      const out = process.stdout.write, err = process.stderr.write;
      process.stdout.write = ((s: string) => { stdout += s; return true; }) as typeof out;
      process.stderr.write = ((s: string) => { stderr += s; return true; }) as typeof err;
      try {
        const flags = point === "check" || point === "wrong_id" ? ["--check"] : back ? ["--back", "--expect-previous", run + "_a"]
          : point === "warm" ? ["--detach"] : point === "program" || point === "lost" ? [] : ["--no-verify"];
        const dir = back ? join(s.home, before.current) : s.home;
        const json = point !== "back";
        const status = await main(["update", dir, ...flags, "--model", model, point === "lost" ? "--post" : "--no-send", json ? "--json" : "--human"], interrupts);
        const doc = json ? JSON.parse(stdout) : null;
        expect(presses).toBe(1);
        expect(handlers.size).toBe(0);
        expect(forced).toEqual([]);
        expect(api.verifies.has(run)).toBe(false);
        const after = readHome(s.home)!;
        if (point === "committed" || point === "back_done") {
          expect(status).toBe(0);
          expect(after.previous).toBe(before.current);
          expect(after.current).toBe("kit-" + run + (back ? "_a" : "_b"));
          expect(doc).toMatchObject({ ok: true, data: { state: back ? "switched_back" : "switched",
            current: { kit_id: after.current.slice(4) }, previous: { kit_id: before.current.slice(4) } } });
        } else {
          expect(after).toEqual(before);
          if (point === "lost" || point === "mismatch" || point === "wrong_id") {
            expect(doc.error.code).toBe(point === "lost" ? "answer_lost" : "run_identity_mismatch");
            if (point === "lost") expect(doc.error.data.post_unconfirmed).toBe(true);
          } else {
            expect(status).toBe(130);
            if (json) {
              expect(doc).toMatchObject({ ok: false, command: "update", error: { code: "call_cancelled", exit: 130, retry_safe: false } });
              expect(doc).not.toHaveProperty("next");
              expect(doc.error.hint).toContain("--no-send");
              if (point === "program") {
                expect(doc.error.hint).toContain("sent no verification report");
                expect(doc.error.hint).not.toContain("background");
              }
              if (point === "warm") expect(doc.error.hint).toContain("background");
            } else {
              expect(stdout).toBe("");
              expect(stderr).toContain("before switching kits");
              expect(stderr).not.toContain("run it again");
            }
          }
        }
      } finally {
        process.stdout.write = out;
        process.stderr.write = err;
        api.runAnswers.delete(run);
        for (const m of mocks.reverse()) m.mockRestore();
      }
    });
  }

  test("an unknown signed check never replaces the current selection or starts a verification", async () => {
    const run = "run_newformat";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, deps());
    const before = readFileSync(join(s.home, HOME_FILE), "utf8");
    offer(run, "b");
    const next = files();
    const inner = next.find(f => f.path === "manifest.json")!;
    const doc = JSON.parse(inner.data.toString("utf8"));
    doc.figures = { ...doc.figures, grade: "envelope", closeness: {} };
    inner.data = Buffer.from(JSON.stringify(doc));
    api.kits.set(run, makeKit(run, next, { kitId: run + "_b" }));
    const sent = api.reports.length;
    for (const mode of [{ verify: true, post: true }, { verify: true, detach: true }, { verify: false }]) {
      await expect(updateKit(s.home, opts(mode), io, deps())).rejects.toMatchObject({ code: "cli_outdated", exit: "refused" });
      expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
      expect(api.reports.length).toBe(sent);
    }
  });

  test("the newest kit is the one in use: nothing to do, and the kit home is set up once (not by --check)", async () => {
    const s = await served("run_upd01");
    const checked = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(checked.state).toBe("up_to_date");
    expect(existsSync(join(s.home, HOME_FILE))).toBe(false);

    const u = await updateKit(s.kit, opts(), io, deps());
    expect(u.state).toBe("up_to_date");
    expect(readHome(s.home)).toMatchObject({ run_id: "run_upd01", current: "kit-run_upd01_a", previous: null });
    expect((await updateKit(s.home, opts(), io, deps())).state).toBe("up_to_date");
    expect(updateText(u, true)).toContain(`rightnow kit serve ${q(s.home)}`);
  });

  test("a check reports both home slots and refuses a change during the lookup", async () => {
    const run = "run_upd_pair";
    const s = await served(run), d = deps();
    await verifiedOffer(run, "b", s.home);
    await passed(s.kit);
    const selected = await updateKit(s.kit, opts(), io, d);
    const command = updateCommand(d);
    const check = (dir: string) => command.run(parse(["update", dir, "--check"], new Set(command.booleans)), io);
    const old = await command.run(parse(["update", s.kit, "--check", "--model", model, "--no-send"], new Set(command.booleans)), io);
    expect(old.data).toMatchObject({ current: selected.previous, home_selection: { current: selected.current, previous: selected.previous },
      update_blocked: "already_selected", ready_to_take: false, serve: [] });
    expect(old.text).toContain("The home already selects the newest kit");
    expect(old.text).toContain("If the environment selects another folder or none, add --model");
    expect(old.text).toContain("the model folder verified for that kit");
    expect(old.text?.split("\n").filter(s => s.includes("rightnow update"))).toEqual([
      "  " + nextLine(old.next![0]!),
    ]);
    expect(old.text).not.toContain("Take it");
    const read = { dir: selected.current.dir, check: true, "no-send": true };
    expect(old.next?.map(n => n.arguments)).toEqual([read]);
    expect(await callTool(command, { dir: s.kit, model, check: true, "no-send": true })).toMatchObject({
      isError: false, structuredContent: { data: { home_selection: { current: selected.current },
        update_blocked: "already_selected", ready_to_take: false, serve: [] }, next: [{ arguments: read }] },
    });
    const other = updateCommand(deps({ ...B200, gpu: null }));
    const unavailable = await other.run(parse(["update", s.kit, "--check", "--model", model, "--no-send"], new Set(other.booleans)), io);
    expect(unavailable.text).toContain("could not identify");
    expect(unavailable.text).toContain("kit check");
    expect(unavailable.text).not.toContain("kit serve");
    expect(unavailable.next?.map(n => n.arguments)).toEqual([read]);
    const selectedCheck = await check(selected.current.dir);
    expect(selectedCheck.data).toMatchObject({ state: "up_to_date", current: selected.current });
    expect(selectedCheck.next).toBeUndefined();
    const listed = api.runKits.get(run)!;
    for (const status of [{ reason: "first" }, { state: "locked" }]) {
      api.runKits.set(run, { ...listed, ...status });
      const older = await check(s.kit);
      expect(older.data).toMatchObject({ ready_to_take: false, serve: [], home_selection: { current: selected.current } });
      expect(older.next?.map(n => n.tool)).toEqual(["rightnow_run"]);
      expect(older.text).not.toContain("kit serve");
    }
    offer(run, "c");
    const preview = await check(s.home);
    expect(preview.data).toMatchObject({ state: "available", current: selected.current, previous: selected.previous });
    expect(preview.text).toContain("kit " + run + "_a as the previous selection");
    expect((await check(s.kit)).text).not.toContain("The home still names kit " + run + "_a");
    const machine = async () => {
      await updateKit(s.home, opts({ back: true }), io, d);
      return d.machine();
    };
    await expect(updateKit(s.home, opts({ check: true }), io, { ...d, machine })).rejects.toMatchObject({ code: "kit_home_invalid" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-" + run + "_a", previous: "kit-" + run + "_b" });
  });

  test("a separately pulled optimized kit cannot become the first selection on unknown or mismatched hardware", async () => {
    const s = await served("run_upd_first_device");
    const devices: [Report, string][] = [
      [{ ...B200, gpu: null }, "no_gpu"],
      [H100, "kit_does_not_fit"],
      [{ ...B200, engine: { name: "vllm", version: "0.0.0" } }, "kit_does_not_fit"],
    ];
    for (const [here, code] of devices) {
      const check = await updateKit(s.kit, opts({ check: true }), io, deps(here));
      expect(check.serve).toEqual([]);
      expect(check.serve_env).toBeUndefined();
      expect(updateText(check, true)).toContain("kit check");
      for (const verify of [true, false]) {
        await expect(updateKit(s.kit, opts({ verify }), io, deps(here))).rejects.toMatchObject({ code, exit: "machine" });
        expect(existsSync(join(s.home, HOME_FILE))).toBe(false);
      }
    }
    await updateKit(s.kit, opts(), io, deps());
    const saved = readFileSync(join(s.home, HOME_FILE), "utf8");
    // Reading an existing selection can still report that it is current, without proposing to start it.
    for (const [here] of devices) {
      expect(await updateKit(s.home, opts(), io, deps(here))).toMatchObject({ state: "up_to_date", serve: [] });
      expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(saved);
    }
  });

  test("update check keeps the preferred folder and refuses a missing one before asking for an update", async () => {
    const s = await served("run_update_model");
    const d = deps();
    const check = (dir: string, explicit?: string) => updateKit(s.kit, opts({ check: true, model: explicit }), io,
      { ...d, env: { ...d.env, RIGHTNOW_MODEL_DIR: dir } });
    const preferred = join(root, "selected model");
    mkdirSync(preferred);
    const fromEnv = await check(preferred), explicit = await check(preferred, model);
    expect(fromEnv.serve.slice(-2)).toEqual(["--model", realpathSync(preferred)]);
    expect(explicit.serve.slice(-2)).toEqual(["--model", realpathSync(model)]);
    expect(fromEnv.serve_env).toBeUndefined();
    expect(explicit.serve_env).toBeUndefined();
    const before = api.seen.length;
    for (const bad of ["", join(root, "missing")]) {
      await expect(check(bad)).rejects.toMatchObject({ code: "model_folder_missing", hint: expect.stringContaining("RIGHTNOW_MODEL_DIR") });
    }
    expect(api.seen.length).toBe(before);
    expect(existsSync(join(s.home, HOME_FILE))).toBe(false);
  });

  test("before a home file is written, the serve line retains legacy MODEL and asks only for RIGHTNOW_MODEL_DIR when no folder is known", async () => {
    const s = await served("run_upd10");
    const checked = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(checked.serve.slice(1)).toEqual(["kit", "serve", s.kit, "--model", model]);
    expect(checked.serve_env).toBeUndefined();
    expect(updateText(checked, true)).toContain("once without --check to set up its kit home");
    expect(updateText(checked, true)).toContain("--expect-kit run_upd10_a --no-send");
    const command = updateCommand({ ...deps(), env: { PATH: process.env.PATH, HOME: root } });
    const bare = await command.run(parse(["update", s.kit, "--check", "--no-send"], new Set(command.booleans)), io);
    const expected = { serve: checked.serve.slice(0, 4), serve_env: ["RIGHTNOW_MODEL_DIR"] };
    expect(resultBody(bare)).toMatchObject({ ok: true, data: expected });
    expect(bare.text).toContain("Add --model MODEL_DIR or set RIGHTNOW_MODEL_DIR in the process manager. MODEL is used only when both are omitted.");
    expect(await callTool(command, { dir: s.kit, check: true, "no-send": true }))
      .toMatchObject({ isError: false, structuredContent: { data: expected } });
    offer("run_upd10", "b");
    const start = api.seen.length;
    await expect(updateKit(s.kit, opts({ verify: true, expectKit: "run_upd10_a", model, noSend: true }), io, deps()))
      .rejects.toMatchObject({ code: "kit_not_newest", next: [{ arguments: { dir: s.kit, check: true, model, "no-send": true } }] });
    expect(api.seen.slice(start).map(x => x.path)).toEqual(["/optimizations/run_upd10"]);
    expect((await updateKit(s.kit, opts({ check: true }), io, deps())).serve[3]).toBe(s.kit);
    expect(existsSync(join(s.home, HOME_FILE))).toBe(false);
  });

  test.skipIf(!linux)("the serve line --check gives is one kit serve takes", async () => {
    const s = await served("run_upd11");
    const checked = await updateKit(s.kit, opts({ check: true }), io, deps());
    const r = await serverKit("serve", checked.serve[3]!, { model: checked.serve[5], io }, { keys, machine: () => B200, env: {} });
    expect((r.data as { home: string }).home).toBe(s.kit);
  });

  test("--check says a newer kit exists, what it is for and its gain, and downloads and changes nothing", async () => {
    const s = await served("run_upd02");
    offer("run_upd02", "b");
    const u = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(u.state).toBe("available");
    expect(u.newest).toMatchObject({ kit_id: "run_upd02_b", reason: "kernels", gain: 1.12 });
    expect(readdirSync(s.home)).toEqual(["kit-run_upd02_a"]);
    expect(updateText(u, true)).toContain("new kernels, same model and engine, its gain here measured by its verify, tested load not listed");
    expect(updateText(u, true)).not.toContain("12% faster");
    expect(updateNext(u)).toEqual([]);
    expect(u.take?.arguments).toMatchObject({ dir: s.kit, model, "expect-kit": "run_upd02_b" });
    expect(updateText(u, true)).toContain(nextLine(u.take!));
    // A kit ready to take is nothing for the person to do.
    expect(u).not.toHaveProperty("human");
  });

  test("a reviewed offer checks the same listing, existing signed contents and date before transferring bytes", async () => {
    const run = "run_review_same_id", s = await served(run);
    offer(run, "b");
    const listing = api.runKits.get(run) as Record<string, unknown>;
    const cmd = updateCommand(deps());
    const check = () => updateKit(s.kit, opts({ check: true, model, noSend: true }), io, deps());
    const action = (n: Next) => cmd.run(parse(n.argv.slice(1), new Set(cmd.booleans)), io);
    const start = api.seen.length, hits = api.archiveHits, reports = api.reports.length;
    const links = () => api.seen.slice(start).filter(s => s.path.endsWith("/kit")).length;
    const changed = (n: Next) => expect(action(n)).rejects.toMatchObject({
      code: "kit_not_newest", retry: false, data: { reason: "offer_changed" },
      next: [{ tool: "rightnow_update", arguments: { check: true, "no-send": true, dir: s.kit, model } }],
    });
    const first = (await check()).take!;
    for (const edit of [{ gain: 1.11 }, { reason: "gpu" }, { reason: "first" }, { created_utc: null }, { created_utc: "2026-12-04T22:00:01Z" }]) {
      api.runKits.set(run, { ...listing, ...edit });
      await changed(first);
    }
    expect(links()).toBe(0);
    api.runKits.set(run, { ...listing, created_utc: null });
    const undated = await check();
    expect(undated.take).toBeDefined();
    expect(updateText(undated, true)).toContain("kit ID");
    api.runKits.set(run, listing);
    await changed(undated.take!);
    expect(links()).toBe(0);
    expect(api.archiveHits).toBe(hits);
    const local = await pullKit({ session, id: run, dir: s.home, keys });
    const old = await openKit(local.kit_dir, keys);
    expect(old.manifest.created_utc).not.toBe(listing.created_utc);
    const installed = (await check()).take!;
    expect(installed.arguments).not.toEqual(first.arguments);
    await changed(first);
    expect(links()).toBe(1);
    // Same signed date and ID, different signed contents.
    api.kits.set(run, makeKit(run, files("verified", true), { kitId: run + "_b" }));
    await changed(installed);
    expect(links()).toBe(2);
    expect((await openKit(local.kit_dir, keys)).manifest_sha256).toBe(old.manifest_sha256);
    const moved = join(s.home, "held");
    renameSync(local.kit_dir, moved);
    await changed(installed);
    expect(links()).toBe(2);
    expect(api.archiveHits).toBe(hits + 1);
    expect(api.reports.length).toBe(reports);
    expect(readHome(s.home)).toBeNull();
  });

  for (const selected of [false, true]) {
    test("a reviewed offer never substitutes the next kit or a changed source, selected " + selected, async () => {
      const id = "run_review_" + Number(selected);
      const s = await served(id);
      if (selected) await updateKit(s.kit, opts(), io, deps());
      offer(id, "b");
      const home = join(s.home, HOME_FILE);
      const original = readHome(s.home);
      const before = readdirSync(s.home).sort();
      const from = api.seen.length, reports = api.reports.length, hits = api.archiveHits;
      const links = () => api.seen.slice(from).filter(r => r.path.endsWith("/kit")).length;
      const cmd = updateCommand(deps());
      const source = selected ? s.home : s.kit;
      const review = { dir: source, model, check: true, "no-send": true };
      const call = async (args: Record<string, unknown>, command = cmd) =>
        (await callTool(command, args) as unknown as { structuredContent: {
          error?: { code: string; retry_safe: boolean; hint: string }; next?: Next[]; data?: { take?: Next };
        } }).structuredContent;
      const first = await call(review);
      expect(first.next).toBeUndefined();
      const take = first.data?.take!;
      expect(take).toMatchObject({ tool: "rightnow_update", arguments: { dir: s.kit, model, "no-send": true,
        detach: true, "expect-kit": id + "_b" } });
      expect(take.arguments["from-selection"]).toMatch(/^[a-f0-9]{64}$/);
      expect(take.arguments["from-offer"]).toMatch(/^[a-f0-9]{64}$/);
      expect(take).not.toHaveProperty("argv");
      const input = take.arguments;
      const check = { ...review, dir: s.kit };
      const unchanged = () => {
        expect(readHome(s.home)).toEqual(original);
        expect(readdirSync(s.home).sort()).toEqual(before);
        expect(api.archiveHits).toBe(hits);
        expect(api.reports.length).toBe(reports);
      };
      const mismatch = async (args = input, command = cmd) => {
        const refusal = await call(args, command);
        expect(refusal.error).toMatchObject({ code: "kit_not_newest", exit: 7, retry_safe: false });
        expect(refusal.error?.hint).toContain("check:true");
        expect(refusal.next?.map(n => n.arguments)).toEqual([check]);
        expect(refusal.next?.[0]?.tool).toBe("rightnow_update");
        expect(refusal.data?.take).toBeUndefined();
      };
      const n = api.seen.length;
      const { ["from-offer"]: offerToken, ["from-selection"]: selectionToken, ...without } = input;
      expect((await call({ ...without, "from-offer": offerToken })).error?.code).toBe("usage");
      expect((await call({ ...without, "from-selection": selectionToken })).error?.code).toBe("usage");
      await mismatch({ ...input, "from-offer": "9".repeat(64) });
      for (const edit of [{ "expect-kit": null }, { "expect-kit": "bad id" }, { "expect-kit": "" },
        { "from-selection": "short" }, { "from-selection": null }, { check: true }, { back: true },
        { "no-verify": true, detach: false }, { post: true, "no-send": false }, { post: true }, { shared: true }]) {
        expect((await call({ ...input, ...edit })).error?.code).toBe("usage");
      }
      await mismatch({ ...input, "from-selection": "9".repeat(64) });
      await mismatch(input, updateCommand({ ...deps(), session: async () => ({ ...session,
        creds: { ...session.creds, workspace: { ...session.creds.workspace, id: "other" } } }) }));
      writeFileSync(join(model, "config.json"), "{}");
      try { await mismatch(); } finally { rmSync(join(model, "config.json")); }
      writeHome(s.home, { run_id: id, current: "kit-" + id + "_a", previous: "kit-" + id + "_x" });
      await mismatch();
      writeHome(s.home, { run_id: id, current: "kit-" + id + "_x", previous: "kit-" + id + "_a" });
      await mismatch();
      writeFileSync(home, "{");
      await mismatch();
      if (original) writeFileSync(home, JSON.stringify(original));
      else rmSync(home);
      expect(api.seen.length).toBe(n);
      const originalKit = api.kits.get(id)!, originalOffer = api.runKits.get(id)!;
      offer(id, "c");
      await mismatch();
      const refused = await cmd.run(parse(argvOf(cmd, take.arguments), new Set(cmd.booleans)), io).catch(e => e);
      expect(refused.code).toBe("kit_not_newest");
      expect(refused.next[0].arguments).toEqual(check);
      api.runKits.delete(id);
      await mismatch();
      expect(links()).toBe(0);
      unchanged();
      // The listing still says B, but the signed manifest now names C.
      api.runKits.set(id, originalOffer);
      await mismatch();
      expect(links()).toBe(1);
      unchanged();
      api.kits.set(id, originalKit);
      api.runKits.set(id, { ...originalOffer, state: "locked" });
      expect((await call(input)).error?.code).toBe("kit_not_paid");
      expect((await call(review)).data?.take).toBeUndefined();
      expect(links()).toBe(1);
      unchanged();
      api.runKits.set(id, originalOffer);
      const noModel = updateCommand({ ...deps(), env: { HOME: root } });
      const missing = await call({ dir: source, check: true, "no-send": true }, noModel);
      expect(missing.error).toBeUndefined();
      expect(missing.data?.take).toBeUndefined();
      expect((await call(review, updateCommand(deps({ ...B200, os: "darwin" })))).data?.take).toBeUndefined();
      expect(JSON.stringify(api.seen.slice(from))).not.toContain(String(input["from-selection"]));
      expect(JSON.stringify(api.seen.slice(from))).not.toContain(String(input["from-offer"]));
      expect(JSON.stringify(api.seen.slice(from))).not.toContain(model);
      // The signed listing still says B but the folder opened after the pull
      // is another already installed kit. Do not warm it or start a check.
      const pull = pulls.pullKit;
      const redirected = spyOn(pulls, "pullKit").mockImplementation(async o => ({ ...await pull(o), kit_dir: s.kit }));
      try {
        await mismatch();
        expect(links()).toBe(2);
        expect(readHome(s.home)).toEqual(original);
        expect(api.reports.length).toBe(reports);
      } finally {
        redirected.mockRestore();
      }
    });
  }

  for (const state of ["locked", "payment_pending", "unknown"]) {
    test("an update with " + state + " access can only suggest the original run", async () => {
      const id = "run_upd_closed_" + ["locked", "payment_pending", "unknown"].indexOf(state);
      const s = await served(id);
      offer(id, "b", { state });
      const read = [{ argv: ["rightnow", "run", id, "--json"], tool: "rightnow_run", arguments: { id } }];
      const failure = await updateKit(s.kit, opts(), io, deps()).then(() => { throw Error("Expected no update"); }, (e: CliError) => e);
      expect([failure.code, failure.exit]).toEqual(["kit_not_paid", "payment"]);
      expect(failure.human).toBeUndefined();
      expect(failure.next).toEqual(read);
      expect(failure.hint).not.toMatch(/buy|paid|pay|update/i);
      const cmd = updateCommand(deps());
      const check = await cmd.run(parse(["update", s.kit, "--check"], new Set(cmd.booleans)), io);
      expect(check.data).toMatchObject({ state: "available", ready_to_take: false });
      expect(check.human).toBeUndefined();
      expect(check.next).toEqual(read);
      expect(check.text).toContain("Access is unconfirmed");
      expect(check.text).not.toMatch(/buy the kit|once it is paid|payment is due/i);
      const tool = await callTool(cmd, { dir: s.kit, check: true }) as any;
      expect(tool.structuredContent.next).toEqual(calls(read));
      expect(tool.structuredContent.human).toBeUndefined();
      expect(readdirSync(s.home)).toEqual(["kit-" + id + "_a"]);
    });
  }

  test("an update cannot treat a conflicting or returned kit as ready", async () => {
    const id = "run_upd_conflict";
    const s = await served(id);
    offer(id, "b");
    for (const status of [{ kit_state: "locked" }, { kit_state: "payment_pending" }, { state: "failed" },
      { step: { code: "ended" } }, { step: "kit_locked" }, { step: "kit_clearing" }, { step: null },
      { waiting_on: "review" }, { under_review: true },
      { order_state: "verified", step: { code: "pull_kit", who: "customer" } }, { kit_not_taken: true },
      { end: "kit_not_taken" }, { end: "stopped" }, { end: "run_cancelled" }, { run_cancelled: true },
      { stop_settle: { reason: "stopped" } },
      { compiled_kit_included: true, kit_delivery: { state: "locked" } },
      { compiled_kit_included: "false" }, { kit_delivery: { state: "pending" } },
      { order_state: "kit_paid", step: { code: "pull_kit", who: "customer" }, end: "kit_not_taken" },
      { order_state: "result_confirmed", step: "pull_kit" }, { order_state: "kit_paid" }, { order_state: null },
      { order_state: "kit_paid", step: { code: "pull_kit", who: "timer" } }]) {
      api.runAnswers.set(id, status);
      const check = await updateKit(s.kit, opts({ check: true }), io, deps());
      expect(check.ready_to_take).toBe(false);
      expect(updateNext(check).map(n => n.tool)).toEqual(["rightnow_run"]);
      expect(updateText(check, true)).not.toMatch(/Take it|once it is paid|buy the kit/i);
      expect((await refused(updateKit(s.kit, opts(), io, deps()))).code).toBe("kit_not_paid");
    }
    expect(readdirSync(s.home)).toEqual(["kit-" + id + "_a"]);
  });

  test("a kit that RightNow took back is told as that, and no line starts it", async () => {
    const id = "run_upd_back", s = await served(id);
    api.runKits.set(id, { ...api.runKits.get(id)!, state: "locked" });
    const locked = (reason: string | null) => api.runAnswers.set(id, { compiled_kit_included: true, kit_delivery: { state: "locked", reason } });
    // Locked for another reason, the kit in use is still the person's to start.
    locked(null);
    const shut = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect([shut.kit_note, updateText(shut, true).includes("Do not start a copy")]).toEqual([undefined, false]);
    locked("called_back");
    for (const check of [true, false]) {
      const u = await updateKit(s.kit, opts({ check }), io, deps()), text = updateText(u, true);
      expect(u).toMatchObject({ state: "up_to_date", serve: [], kit_note: expect.stringContaining("Kit taken back.") });
      expect([text.includes("Do not start a copy"), text.includes("kit serve"), text.includes("newest"), updateNext(u)]).toEqual([true, false, false, []]);
    }
    expect(readHome(s.home)).toBeNull();
  });

  test("a Stop that was pressed takes no kit back that the run's own answer calls ready", async () => {
    const id = "run_upd_stopped", s = await served(id);
    offer(id, "b");
    for (const stop of [{}, { stop_requested_at: "2026-12-01T00:00:00Z" }, { stop_requested_utc: "2026-12-01T00:00:00Z" }]) {
      api.runAnswers.set(id, stop);
      expect((await updateKit(s.kit, opts({ check: true }), io, deps())).ready_to_take, JSON.stringify(stop)).toBe(true);
    }
  });

  test("a different run in the update reply cannot change the selection or offer a download", async () => {
    const id = "run_upd_cross";
    const s = await served(id);
    offer(id, "b");
    const from = api.seen.length;
    for (const value of ["run_upd_else", null, undefined]) {
      api.runAnswers.set(id, { id: value });
      for (const check of [true, false]) {
        const result = await callTool(updateCommand(deps()), { dir: s.kit, check, "no-send": true }) as any;
        expect(result.structuredContent.error?.code).toBe("run_identity_mismatch");
        expect(result.structuredContent.next).toBeUndefined();
        expect(result.structuredContent.human).toBeUndefined();
      }
    }
    expect(api.seen.slice(from).map(r => r.path)).toEqual(Array(6).fill("/optimizations/" + id));
    expect(readdirSync(s.home)).toEqual(["kit-" + id + "_a"]);
    expect(readHome(s.home)).toBeNull();
  });

  test("a returned kit without an offer suggests only the original run, never a second update", async () => {
    const id = "run_upd_return";
    const s = await served(id);
    api.runAnswers.set(id, { order_state: "verified", state: "verified", kit_state: "locked",
      step: { code: "ended", who: "nobody", until_utc: null }, pay_url: null, kit: null });
    for (const check of [true, false]) {
      const result = await callTool(updateCommand(deps()), { dir: s.kit, check, "no-send": true }) as any;
      expect(result.structuredContent.error.code).toBe("server");
      expect(result.structuredContent.next?.map((n: Next) => n.arguments)).toEqual([{ id }]);
      expect(result.structuredContent.error.hint).not.toMatch(/rightnow update|buy|payment/i);
      expect(result.structuredContent.human).toBeUndefined();
    }
    expect(readHome(s.home)).toBeNull();
  });

  test("a coherent replacement can still be inspected without downloading", async () => {
    const id = "run_upd_paid";
    const s = await served(id);
    offer(id, "b");
    api.runAnswers.set(id, { order_state: "kit_paid", step: { code: "pull_kit", who: "customer" } });
    const u = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(u.ready_to_take).toBe(true);
    expect(readdirSync(s.home)).toEqual(["kit-" + id + "_a"]);
  });

  test("the first kit in a run never creates an upgrade or a second purchase", async () => {
    const id = "run_upd_first";
    const s = await served(id);
    for (const state of ["locked", "payment_pending", "ready"]) {
      api.runKits.set(id, { kit_id: id + "_a", state, reason: "first" });
      const actual = await updateKit(s.kit, opts({ check: true }), io, deps());
      expect(actual.state).toBe("up_to_date");
      expect(updateNext(actual)).toEqual([]);
      expect(updateText(actual, true)).not.toMatch(/buy|newer kit|payment/i);
    }
    api.runKits.set(id, { kit_id: id + "_other", state: "ready", reason: "first" });
    expect((await updateKit(s.kit, opts({ check: true }), io, deps())).ready_to_take).toBe(false);
    expect((await refused(updateKit(s.kit, opts(), io, deps()))).code).toBe("kit_not_paid");
    expect(readdirSync(s.home)).toEqual(["kit-" + id + "_a"]);
  });

  test("a late download refusal during update never asks the person to buy", async () => {
    const id = "run_upd_late";
    const s = await served(id);
    offer(id, "b");
    for (const code of ["kit_not_bought", "payment_not_cleared"] as const) {
      api.kitRefusals.set(id, { status: 402, code, data: { pay_url: "https://www.rightnowai.co/dashboard/optimizations/" + id } });
      const error = await updateKit(s.kit, opts({ noSend: true }), io, deps()).then(() => { throw Error("Expected refusal"); }, (e: CliError) => e);
      expect(error.code).toBe(code);
      expect(error.human).toBeUndefined();
      expect(error.hint).not.toMatch(/buy|pay|purchase/i);
      expect(error.next?.map(n => n.tool)).toEqual(["rightnow_run"]);
    }
    for (const kit_lock of ["clearing", undefined]) {
      api.kitRefusals.set(id, { status: 402, code: "payment_not_cleared", data: {
        kit_lock, opens_utc: new Date(Date.now() - 60_000).toISOString().slice(0, 19) + "Z",
      } });
      const error = await updateKit(s.kit, opts({ noSend: true }), io, deps()).then(() => { throw Error("Expected refusal"); }, (e: CliError) => e);
      expect(error.code).toBe("payment_not_cleared");
      expect(error.human).toBeUndefined();
      expect(error.hint).not.toMatch(/retry|buy|--wait|--watch|pull again/i);
      expect(error.next?.map(n => n.arguments)).toEqual([{ id }]);
      expect(error.retry).toBe(false);
    }
    for (const lock of ["disputed", "never_clears", "returned"]) {
      const returned = lock === "returned";
      const code = returned ? "no_kit" : "payment_not_cleared";
      const page = "https://www.rightnowai.co/dashboard/group/optimizations/" + id;
      api.kitRefusals.set(id, { status: returned ? 409 : 402, code, data: { kit_lock: lock, pay_url: page } });
      const error = await updateKit(s.kit, opts({ noSend: true }), io, deps()).then(() => { throw Error("Expected refusal"); }, (e: CliError) => e);
      expect(error.code).toBe(code);
      expect(error.data).toEqual({ kit_lock: lock });
      expect(error.next).toBeUndefined();
      expect(error.human).toBeUndefined();
      expect(error.hint).not.toMatch(/retry|purchase|--wait|--watch|pull again/i);
      if (returned) expect(error.message).toContain("payer's balance");
      else expect(error.hint).toContain(page);
    }
    expect(readdirSync(s.home)).toEqual(["kit-" + id + "_a"]);
  });

  test("an earlier update cannot overwrite a second terminal's completed rollback", async () => {
    const run = "run_upd_concurrent";
    const s = await served(run);
    const d = deps();
    await verifiedOffer(run, "b", s.home);
    await passed(s.kit);
    await updateKit(s.kit, opts(), io, d);
    offer(run, "c");
    let restored = "";
    const machine = async () => {
      if (!restored) {
        expect((await updateKit(s.home, opts({ back: true }), io, d)).current.dir).toBe(s.kit);
        restored = readFileSync(join(s.home, HOME_FILE), "utf8");
      }
      return d.machine();
    };
    await expect(updateKit(s.home, opts({ noSend: true }), io, { ...d, machine })).rejects.toMatchObject({ code: "kit_home_invalid" });
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(restored);
    // The final compare and switch share one short lock. Read-only checks stay available.
    await withHomeLock(s.home, async () => {
      expect((await updateKit(s.home, opts({ check: true }), io, d)).current.dir).toBe(s.kit);
      await expect(updateKit(s.home, opts({ back: true }), io, d)).rejects.toMatchObject({ code: "kit_busy" });
    });
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(restored);
    expect((await updateKit(s.home, opts({ back: true }), io, d)).current.kit_id).toBe(run + "_b");
  });

  test("a second terminal establishing the first home keeps its choice", async () => {
    const run = "run_upd_first";
    const s = await served(run);
    const d = deps();
    expect(readHome(s.home)).toBeNull();
    let installed = "";
    const machine = async () => {
      await verifiedOffer(run, "b", s.home);
      expect((await updateKit(s.kit, opts({ noSend: true }), io, d)).current.kit_id).toBe(run + "_b");
      installed = readFileSync(join(s.home, HOME_FILE), "utf8");
      offer(run, "c");
      return d.machine();
    };
    await expect(updateKit(s.kit, opts({ noSend: true }), io, { ...d, machine })).rejects.toMatchObject({ code: "kit_home_invalid" });
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(installed);
  });

  test("checking a child without MODEL keeps a saved folder and refuses to suggest Serve from incomplete local evidence", async () => {
    const s = await served("run_inspect_cache");
    const d = { ...deps(), env: { HOME: root } };
    const kit = await openKit(s.kit, keys);
    const work = ensureVerifyWork(kit.manifest.kit_id);
    const folder = join(root, "checked weights");
    mkdirSync(folder);
    writeFileSync(join(folder, "config.json"), "{}");
    const check = () => updateKit(s.kit, opts({ check: true, noSend: true }), io, d);
    const result = join(work, kit.uk.verifyOut);
    const blocked = async () => {
      const u = await check();
      expect(u).toMatchObject({ state: "up_to_date", verify: null, serve: [], model_status: "unconfirmed" });
      expect(u.serve_env).toBeUndefined();
      expect(updateText(u, true)).not.toContain("kit serve");
      expect(updateText(u, true)).toContain("kit verify");
      expect(updateNext(u)).toHaveLength(0);
    };
    copyFileSync(join(kit.dir, "verify", "out.json"), result);
    await blocked();
    writeVerifyModel(work, folder, modelListPaths(kit), Date.now() + 5000, {}, kit);
    await blocked();
    writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 5000, {}, kit);
    const same = await check();
    expect(same.serve.slice(-2)).toEqual(["--model", folder]);
    expect(same.serve_env).toBeUndefined();
    expect(same.verify).toBeNull();
    expect(updateText(same, true)).toContain("No new verification ran.");
    expect(existsSync(join(s.home, HOME_FILE))).toBe(false);
    expect(api.verifies.has(kit.manifest.run_id)).toBe(false);
  });

  test("checking or retrying a saved selection with changed hardware never recommends a stale launch or switch", async () => {
    const run = "run_local_environment";
    const s = await served(run);
    const first = api.runKits.get(run)!;
    offer(run, "b");
    const second = api.runKits.get(run)!;
    const other = await pullKit({ session, id: run, dir: s.home, keys });
    const folder = join(root, "environment check");
    mkdirSync(folder);
    writeFileSync(join(folder, "config.json"), "{}");
    const gpu = B200.gpu!;
    const saved = async (dir: string) => {
      const kit = await openKit(dir, keys);
      const work = ensureVerifyWork(kit.manifest.kit_id);
      const file = join(work, kit.uk.verifyOut);
      writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 5000, {
        driver: gpu.driver, gpus: gpu.count + " x " + gpu.name,
        hardware: { vendor: gpu.vendor, memory_gb: gpu.memory_gb, runtime: gpu.runtime },
      }, kit);
      copyFileSync(join(dir, "verify", "out.json"), file);
      return { dir, file, id: kit.manifest.kit_id, ref: verifiedModelRef(kit, folder, { posted: false }) };
    };
    const a = await saved(s.kit), b = await saved(other.kit_dir);
    writeHome(s.home, { run_id: run, current: "kit-" + a.id, previous: "kit-" + b.id,
      current_model_ref: a.ref, previous_model_ref: b.ref });
    const contents = () => [join(s.home, HOME_FILE), a.file, b.file].map(path => readFileSync(path, "utf8"));
    const before = contents();
    for (const [dir, kit, newest] of [[s.home, a, first], [a.dir, a, first], [b.dir, b, second]] as const) {
      api.runKits.set(run, newest);
      const check = (machine: Report, inspect = true) => {
        const cmd = updateCommand(deps(machine));
        const p = parse(["update", dir, ...(inspect ? ["--check"] : []), "--model", folder, "--no-send"], new Set(cmd.booleans));
        return cmd.run(p, { ...io, json: false });
      };
      for (const [changed, reason, message] of [[{ driver: "2.0" }, "driver_changed", "GPU driver changed"],
        [{ runtime: "9.0" }, "runtime_changed", "GPU runtime changed"],
        [{ memory_gb: gpu.memory_gb! + 1 }, "gpu_changed", "GPUs changed"],
        [{ count: gpu.count + 1 }, "gpu_changed", "GPUs changed"]] as const) {
        const machine = { ...B200, gpu: { ...gpu, ...changed } };
        const r = await check(machine);
        expect(r.data).toMatchObject({ current: { dir: kit.dir }, state: "up_to_date", verify: null,
          model_status: "unconfirmed", serve: [], verify_line: expect.stringContaining("kit verify") });
        expect(r.text).toContain("environment check");
        expect(r.text).toContain(message);
        expect(r.data).not.toHaveProperty("environmentNotice");
        expect(r.text).not.toMatch(/kit serve|switch the kit home/);
        expect(r.next).toBeUndefined();
        if (kit === a) {
          const retry = await check(machine, false);
          expect(retry.data).toEqual(r.data);
          expect(retry.text).toContain(message);
          expect(retry.text).not.toContain("kit serve");
          expect(retry.next).toBeUndefined();
          const retryTool = await callTool(updateCommand(deps(machine)), { dir, model: folder, "no-send": true });
          expect(retryTool).toMatchObject({ structuredContent: { ok: true, data: { serve: [], model_status: "unconfirmed" } } });
        }
        const tool = await callTool(updateCommand(deps(machine)), { dir, model: folder, check: true, "no-send": true });
        expect(tool).toMatchObject({ structuredContent: { ok: true, data: { serve: [], model_status: "unconfirmed" } } });
        await expect(verifyKit(kit.dir, { last: true, model: folder, post: false }, io, deps(machine)))
          .rejects.toMatchObject({ code: "verify_not_run", data: { reason } });
        const preview = (name: "serve" | "rollback") => serverKit(name, dir, { model: folder, io }, { ...deps(machine), platform: "linux" });
        const serve = await preview("serve");
        expect(serve.data).toMatchObject({ ran: false, kit_dir: kit.dir, model_status: "unconfirmed" });
        expect(serve.text).toContain(message);
        expect(serve.text).toContain("kit verify");
        const stock = await preview("rollback");
        expect(stock.data).toMatchObject({ ran: false, kit_dir: kit.dir });
        expect(stock.data).not.toHaveProperty("model_status");
        expect(contents()).toEqual(before);
      }
      for (const probe of [gpu, { ...gpu, driver: "unknown", runtime: null }]) {
        const same = await check({ ...B200, gpu: probe });
        // Update never offers an implicit return to the previous child. An explicit
        // Serve preview still resolves that exact child and its own checked model.
        expect(same.data).toMatchObject({ current: { dir: kit.dir }, verify: null,
          serve: kit === a ? ["rightnow", "kit", "serve", s.home, "--model", folder] : [] });
        expect(same.data).not.toHaveProperty("model_status");
        if (kit === a) expect((await check({ ...B200, gpu: probe }, false)).data).toEqual(same.data);
        else {
          expect(same.data).toMatchObject({ update_blocked: "previous_kit" });
          expect(same.next).toBeUndefined();
          const direct = await serverKit("serve", dir, { model: folder, io }, { ...deps({ ...B200, gpu: probe }), platform: "linux" });
          expect(direct.data).toMatchObject({ ran: false, kit_dir: kit.dir, env: { MODEL: folder } });
        }
      }
    }
    expect(api.verifies.has(run)).toBe(false);
    expect(contents()).toEqual(before);

    // The original command can name the older child after another terminal switched the home.
    // Inspect the selection that will actually serve, leaving both slots and reports alone.
    api.runKits.set(run, second);
    writeHome(s.home, { run_id: run, current: "kit-" + b.id, previous: "kit-" + a.id,
      current_model_ref: b.ref, previous_model_ref: a.ref });
    const selected = contents();
    const cmd = updateCommand(deps({ ...B200, gpu: { ...gpu, driver: "2.0" } }));
    const args = { dir: a.dir, model: folder, "no-verify": true, "no-send": true };
    const refresh = await cmd.run(parse(argvOf(cmd, args), new Set(cmd.booleans)), { ...io, json: false });
    expect(refresh.data).toMatchObject({ state: "up_to_date", current: { dir: b.dir }, previous: { dir: a.dir },
      model_status: "unconfirmed", serve: [], verify: null, verify_line: expect.stringContaining(b.id) });
    expect(refresh.text).toContain("GPU driver changed");
    expect(refresh.text).not.toContain("kit serve");
    expect(refresh.next).toBeUndefined();
    expect(await callTool(cmd, args)).toMatchObject({ structuredContent: {
      ok: true, data: { current: { dir: b.dir }, model_status: "unconfirmed", serve: [] },
    } });
    expect(contents()).toEqual(selected);
    expect(api.verifies.has(run)).toBe(false);
  });

  test("retrying an old child refuses a concurrent change to either home slot before suggesting Serve", async () => {
    const run = "run_child_retry", s = await served(run);
    offer(run, "b");
    const pulled = await pullKit({ session, id: run, dir: s.home, keys });
    const a = "kit-" + run + "_a", b = "kit-" + pulled.kit_id;
    const initial = { run_id: run, current: b, previous: a };
    const cmd = updateCommand(deps());
    const args = { dir: s.kit, model, "no-send": true, "no-verify": true };
    const retry = () => cmd.run(parse(argvOf(cmd, args), new Set(cmd.booleans)), io);
    writeHome(s.home, initial);
    const control = await retry();
    expect(control.data).toMatchObject({ state: "up_to_date", current: { dir: pulled.kit_dir }, previous: { dir: s.kit } });
    expect(readHome(s.home)).toMatchObject(initial);
    for (const peer of [{ ...initial, current: a, previous: b }, { ...initial, previous: null }]) {
      // Another terminal finishes while this call is waiting for its already downloaded kit.
      const download = spyOn(pulls, "pullKit").mockImplementation(async () => {
        writeHome(s.home, peer);
        return pulled;
      });
      try {
        for (const via of ["shell", "mcp"]) {
          writeHome(s.home, initial);
          if (via === "shell") {
            await expect(retry()).rejects.toMatchObject({ code: "kit_home_invalid", exit: "refused" });
          } else {
            const response = await callTool(cmd, args);
            expect(response).toMatchObject({ isError: true, structuredContent: { error: { code: "kit_home_invalid" } } });
            expect(JSON.stringify(response)).not.toContain("kit serve");
          }
          expect(readHome(s.home)).toMatchObject(peer);
        }
        expect(download).toHaveBeenCalledTimes(2);
      } finally { download.mockRestore(); }
    }
    expect(api.verifies.has(run)).toBe(false);
  });

  test("a failed check in a separately pulled folder cannot replace the running selection", async () => {
    const run = "run_upd_staged";
    const s = await served(run);
    const d = { ...deps(), platform: "linux" };
    await updateKit(s.kit, opts(), io, d);
    const before = readFileSync(join(s.home, HOME_FILE), "utf8");
    offer(run, "b", { verdict: "failed" });
    const pulled = await pullKit({ session, id: run, dir: s.home, keys });
    const kit = await openKit(pulled.kit_dir, keys);
    const work = ensureVerifyWork(pulled.kit_id);
    const folder = join(root, "staged weights");
    mkdirSync(folder);
    writeFileSync(join(folder, "config.json"), "{}");
    writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 1000, {}, kit);
    copyFileSync(join(kit.dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
    const selection = { model: folder, verify: true, noSend: true };
    expect(await updateKit(kit.dir, opts({ ...selection, check: true }), io, d)).toMatchObject({ serve: [], model_status: "unconfirmed" });
    await expect(updateKit(kit.dir, opts(selection), io, d)).rejects.toMatchObject({ code: "update_not_verified" });
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
    const other = join(root, "other staged weights");
    mkdirSync(other);
    writeFileSync(join(other, "config.json"), '{"other":true}');
    const moved = { ...selection, model: other };
    expect((await updateKit(kit.dir, opts({ ...moved, check: true }), io, d)).serve).toEqual([]);
    await expect(updateKit(kit.dir, opts(moved), io, d)).rejects.toMatchObject({ code: "update_not_verified" });
    // --no-verify can skip a new measurement. It cannot make a known failure count.
    for (const dir of [kit.dir, s.home]) {
      await expect(updateKit(dir, opts({ ...moved, verify: false }), io, d)).rejects.toMatchObject({ code: "update_not_verified" });
    }
    const text = () => readFileSync(join(s.home, HOME_FILE), "utf8");
    expect(text()).toBe(before);

    // A previous slot created without a check has no model reference. Going back stays local.
    writeHome(s.home, { run_id: run, current: "kit-" + run + "_a", previous: "kit-" + pulled.kit_id });
    const previous = text();
    const calls = runCalls(run);
    let sessions = 0;
    const local = { ...d, session: async (): Promise<never> => { sessions++; throw Error("Unexpected session"); } };
    const back = (model: string) => updateKit(s.home, opts({ ...selection, model, back: true }), io, local);
    await expect(back(other)).rejects.toMatchObject({ code: "update_not_verified" });
    await expect(updateKit(s.home, opts({ ...moved, verify: false, back: true }), io, local)).rejects.toMatchObject({ code: "update_not_verified" });
    expect(text()).toBe(previous);
    expect((await serverKit("rollback", kit.dir, { model: other, io }, local)).data)
      .toMatchObject({ ran: false, kit_dir: kit.dir, env: { MODEL: other } });

    // A present but unreadable record, an unfinished check and a rejected report all leave the home intact.
    writeFileSync(join(work, kit.uk.verifyOut), JSON.stringify(measured(kit.uk.sha256)));
    writeFileSync(join(work, VERIFY_MODEL), "{");
    await expect(back(other)).rejects.toMatchObject({ code: "update_not_verified" });
    writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 1000, {}, kit);
    writeFileSync(join(work, VERIFY_ATTEMPT), String(Date.now()));
    await expect(back(other)).rejects.toMatchObject({ code: "update_not_verified" });
    rmSync(join(work, VERIFY_ATTEMPT));
    writeVerifyPosted(pulled.kit_id, "below_our_measure", verifyOutSha(kit)!);
    await expect(back(other)).rejects.toMatchObject({ code: "update_not_verified" });
    expect(text()).toBe(previous);

    // A later pass applies to its own folder. Keep it when restoring the previous slot.
    writeVerifyPosted(pulled.kit_id, "verified", verifyOutSha(kit)!);
    await expect(back(other)).rejects.toMatchObject({ code: "verify_not_run" });
    expect(text()).toBe(previous);
    expect((await back(folder)).current.dir).toBe(kit.dir);
    const selected = readHome(s.home)?.current_model_ref;
    expect(selected).toBeDefined();
    expect(sessions).toBe(0);
    expect(runCalls(run)).toBe(calls);

    // Keep the previous model reference. On another machine without this kit's verify kept, nothing is switched back.
    const first = "kit-" + run + "_a";
    writeHome(s.home, { run_id: run, current: first, previous: "kit-" + pulled.kit_id, previous_model_ref: selected });
    const original = text();
    const unreadable = { ...local, machine: () => ({ ...B200, gpu: null }) };
    for (const verify of [true, false]) {
      const restore = (model: string) => updateKit(s.home, opts({ ...selection, model, verify, back: true }), io, unreadable);
      await expect(restore(other)).rejects.toMatchObject({ code: "no_gpu" });
      writeFileSync(join(work, VERIFY_ATTEMPT), String(Date.now()));
      await expect(restore(folder)).rejects.toMatchObject({ code: "no_gpu" });
      rmSync(join(work, VERIFY_ATTEMPT));
      writeVerifyPosted(pulled.kit_id, "below_our_measure", verifyOutSha(kit)!);
      await expect(restore(folder)).rejects.toMatchObject({ code: "no_gpu" });
      expect(text()).toBe(original);
      writeVerifyPosted(pulled.kit_id, "verified", verifyOutSha(kit)!);
      const restored = await restore(folder);
      expect(restored).toMatchObject({ state: "switched_back", serve: [], verify: null, fits: { gpu: "unknown" } });
      expect(readHome(s.home)?.current_model_ref).toEqual(selected);
      writeFileSync(join(s.home, HOME_FILE), original);
    }
    const cache = { XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA };
    process.env.XDG_CACHE_HOME = process.env.LOCALAPPDATA = join(root, "empty device cache");
    try {
      // A partial background check is different from an empty cache on this machine.
      const partial = ensureVerifyWork(pulled.kit_id);
      for (const marker of [DETACH_RECORD, DETACH_OUT, VERIFY_POSTED]) {
        writeFileSync(join(partial, marker), "{");
        const inspect = await updateKit(kit.dir, opts({ ...selection, check: true }), io, d);
        expect(inspect).toMatchObject({ verify: null, serve: [], model_status: "unconfirmed" });
        expect(text()).toBe(original);
        for (const verify of [true, false]) {
          await expect(updateKit(s.home, opts({ ...selection, verify, back: true }), io, unreadable))
            .rejects.toMatchObject({ code: "no_gpu" });
          expect(text()).toBe(original);
          await expect(updateKit(s.home, opts({ ...selection, verify, back: true }), io, local))
            .rejects.toMatchObject({ code: "update_not_verified" });
          expect(text()).toBe(original);
        }
        rmSync(join(partial, marker));
      }
      const machines: [Report, string][] = [[{ ...B200, gpu: null }, "no_gpu"], [H100, "kit_does_not_fit"]];
      for (const [machine, code] of machines) {
        const here = { ...d, machine: () => machine };
        const offline = { ...local, machine: here.machine };
        const checked = await updateKit(kit.dir, opts({ ...selection, check: true }), io, here);
        expect(checked).toMatchObject({ state: "up_to_date", serve: [] });
        expect(updateText(checked, true)).toContain("kit check");
        for (const verify of [true, false]) {
          const beforeBack = runCalls(run);
          const restore = updateKit(s.home, opts({ ...selection, verify, back: true }), io, offline);
          if (code === "no_gpu") {
            // The exact prior selection, but no verify of that kit is kept on this machine: nothing is switched back.
            await expect(restore).rejects.toMatchObject({ code: "start_refused", data: { reason: "not_verified" } });
          } else {
            const error = await restore.then(() => null, (e: CliError) => e);
            expect(error).toMatchObject({ code, exit: "machine" });
            expect(error?.hint).toContain("--json kit rollback");
            expect(error?.hint).toContain("before reusing its port");
          }
          expect(runCalls(run)).toBe(beforeBack);
          expect(sessions).toBe(0);
          expect(text()).toBe(original);
          await expect(updateKit(kit.dir, opts({ ...selection, verify }), io, here)).rejects.toMatchObject({ code, exit: "machine" });
          expect(text()).toBe(original);
        }
        expect((await serverKit("rollback", kit.dir, { model: folder, io }, offline)).data)
          .toMatchObject({ ran: false, kit_dir: kit.dir, env: { MODEL: folder } });
        expect(text()).toBe(original);
      }
      // A home's saved selection never stands in for the kit's own verify on this machine.
      await expect(updateKit(s.home, opts({ ...selection, verify: false, back: true }), io, local))
        .rejects.toMatchObject({ code: "start_refused", data: { reason: "not_verified" } });
      expect(text()).toBe(original);
      expect(sessions).toBe(0);
    } finally {
      Object.assign(process.env, cache);
    }

    writeHome(s.home, { run_id: run, current: "kit-" + run + "_a", previous: null });
    const withoutOverride = { ...d, env: { HOME: root } };
    const direct = await updateKit(kit.dir, opts({ verify: true, noSend: true }), io, withoutOverride);
    expect(direct.serve.slice(-2)).toEqual(["--model", folder]);
    expect(readHome(s.home)?.current_model_ref).toEqual(selected);
    expect(api.verifies.has(run)).toBe(false);
  });

  test("checking a separate child preserves the inspected kit, the selected home and the intended model", async () => {
    const run = "run_status_binding";
    const s = await served(run);
    const child = async (tag: string) => {
      offer(run, tag);
      return pullKit({ session, id: run, dir: s.home, keys });
    };
    const prior = await child("b");
    const named = await child("c");
    const selected = "kit-" + run + "_a";
    writeHome(s.home, { run_id: run, current: selected, previous: "kit-" + prior.kit_id });
    const folder = join(root, "binding model");
    mkdirSync(folder);
    const check = (dir: string, machine: Report) => {
      const command = updateCommand(deps(machine));
      const p = parse(["update", dir, "--check", "--model", folder, "--no-send"], new Set(command.booleans));
      return command.run(p, { ...io, json: false });
    };
    const file = join(s.home, HOME_FILE);
    const original = readFileSync(file, "utf8");
    const home = await check(s.home, B200);
    expect(home.data).toMatchObject({
      state: "available", current: { dir: s.kit }, previous: { dir: prior.kit_dir }, newest: { kit_id: named.kit_id },
    });
    expect(home.text).toContain("home still names kit " + run + "_a");
    expect(home.text).toContain("kit " + prior.kit_id + " as the previous selection");
    const inspect = await check(named.kit_dir, B200);
    expect(inspect.data).toMatchObject({ state: "up_to_date", current: { dir: named.kit_dir }, previous: { dir: s.kit } });
    expect(inspect.next).toBeUndefined();
    expect(inspect.text).toContain("home still names kit " + run + "_a");
    expect(inspect.text).toContain("--json kit serve");
    expect(inspect.text).not.toContain("set up its kit home");
    const change = inspect.text!.split("switch the kit home")[1]!;
    expect(change).toContain("--no-send");
    expect(change).toContain("--model");
    expect(change).toContain("binding model");
    expect(change).toContain("--expect-kit " + named.kit_id);
    for (const machine of [{ ...B200, gpu: null }, H100]) {
      const here = await check(named.kit_dir, machine);
      expect(here.data).toMatchObject({ current: { dir: named.kit_dir }, serve: [], fits: { gpu: machine.gpu ? "false" : "unknown" } });
      expect(here.text).toContain("home still names kit " + run + "_a");
      expect(here.text).toContain("kit check");
      expect(here.text).toContain("binding model");
      expect(here.text).not.toContain("kit serve");
      expect(here.next).toBeUndefined();
    }
    const attempt = join(ensureVerifyWork(named.kit_id), VERIFY_ATTEMPT);
    writeFileSync(attempt, "pending");
    const interrupted = await check(named.kit_dir, B200);
    expect(interrupted.data).toMatchObject({
      current: { dir: named.kit_dir }, previous: { dir: s.kit }, model_status: "unconfirmed", serve: [],
    });
    expect(interrupted.text).toContain("home still names kit " + run + "_a");
    expect(interrupted.text).toContain("kit verify");
    expect(interrupted.text).not.toContain("kit serve");
    expect(interrupted.next).toBeUndefined();
    expect(readFileSync(attempt, "utf8")).toBe("pending");
    expect(readFileSync(file, "utf8")).toBe(original);
    writeHome(s.home, { run_id: run, current: selected, previous: null });
    expect((await check(s.home, B200)).data).toMatchObject({ state: "available", previous: null });
    // The same older folder on a laptop can explain the Linux selection, never offer a local step.
    writeHome(s.home, { run_id: run, current: "kit-" + named.kit_id, previous: selected });
    const away = await check(s.kit, { ...B200, os: "darwin", gpu: null, engine: null });
    expect(away.data).toMatchObject({ runs_here: false, serve: [], current: { dir: s.kit },
      home_selection: { current: { dir: named.kit_dir }, previous: { dir: s.kit } } });
    expect(away.next).toBeUndefined();
    expect(away.text).toContain(UPDATE_ON_LINUX);
    expect(away.text).toContain("home still names kit " + named.kit_id);
    expect(away.text).not.toContain("kit serve");
  });

  test("an update downloads beside the kit in use and switches the home; --back swaps once, and again", async () => {
    const s = await served("run_upd04");
    // Each kit passed its own verify on this model folder: a switch, forward or back, needs that.
    await verifiedOffer("run_upd04", "b", s.home);
    await passed(s.kit);
    const u = await updateKit(s.kit, opts(), io, deps());
    expect(u.state).toBe("switched");
    expect(u.current.kit_id).toBe("run_upd04_b");
    expect(u.previous?.kit_id).toBe("run_upd04_a");
    expect(u.verify).toBeNull();
    expect(u.warm).toBe("no_warm_step");
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd04_b", previous: "kit-run_upd04_a" });
    expect(readdirSync(s.home).sort()).toEqual(["kit-run_upd04_a", "kit-run_upd04_b", HOME_FILE]);
    // Every kit command takes the home and opens the kit it names.
    expect((await openKit(s.home, keys)).manifest.kit_id).toBe("run_upd04_b");
    const text = updateText(u, false);
    expect(text).toContain("A service that names a kit folder stays on that kit.");
    expect(text).toContain(`rightnow kit serve ${q(s.home)} `);
    expect(text).toContain("No new verification ran (--no-verify).");
    expect(text).toContain(`rightnow update ${q(u.current.dir)} --back --expect-previous run_upd04_a`);
    expect(text).toContain("Nothing was deleted");

    const calls = runCalls("run_upd04");
    const back = await updateKit(s.home, opts({ back: true }), io, deps());
    expect(back.state).toBe("switched_back");
    expect(back.not_asked).toBe("RightNow was not asked, so a kit that was taken back is not known here.");
    expect(updateText(back, false)).toContain("A service that names a kit folder stays on that kit.");
    expect(updateText(back, false)).toContain(`rightnow kit serve ${q(s.home)} `);
    expect(updateText(back, false)).toContain(`rightnow update ${q(s.kit)} --back --expect-previous run_upd04_b`);
    expect(runCalls("run_upd04")).toBe(calls);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd04_a", previous: "kit-run_upd04_b" });
    expect((await openKit(s.home, keys)).manifest.kit_id).toBe("run_upd04_a");
    expect((await updateKit(s.home, opts({ back: true }), io, deps())).current.kit_id).toBe("run_upd04_b");

    // An unchanged server listing cannot silently undo a rollback.
    await updateKit(s.home, opts({ back: true }), io, deps());
    const pulls = api.archiveHits;
    const saved = readFileSync(join(s.home, HOME_FILE), "utf8");
    for (const dir of [s.home, s.kit, u.current.dir]) {
      const status = await updateKit(dir, opts({ check: true }), io, deps());
      expect(updateNext(status)).toEqual([]);
      expect(updateText(status, false)).toContain("previous kit");
      expect(updateText(status, false)).not.toContain("switch the kit home");
      expect(status.ready_to_take).not.toBe(true);
      expect(status.update_blocked).toBe("previous_kit");
      if (dir === u.current.dir) expect(status.serve).toEqual([]);
      await expect(updateKit(dir, opts(), io, deps())).rejects.toMatchObject({ code: "kit_not_newest", retry: false });
      const tool = await callTool(updateCommand(deps()), { dir, "no-send": true });
      expect(tool).toMatchObject({ isError: true, structuredContent: {
        error: { code: "kit_not_newest", retry_safe: false },
      } });
      expect(tool).not.toHaveProperty("structuredContent.next");
      expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(saved);
    }
    expect(api.archiveHits).toBe(pulls);
    const again = await updateKit(s.kit, opts({ back: true, expectPrevious: "run_upd04_b" }), io, deps());
    expect(again).toMatchObject({ state: "switched_back", current: { kit_id: "run_upd04_b" }, previous: { kit_id: "run_upd04_a" } });
  });

  test("an older signed update stops before download or verification regardless of the listing date", async () => {
    const run = "run_signed_time", s = await served(run);
    const pulls = api.archiveHits;
    for (const created_utc of ["2026-12-03T21:59:59Z", "2026-12-32T22:00:00Z", "2027-02-29T00:00:00Z"]) {
      offer(run, "b");
      api.kits.set(run, makeKit(run, files(), { kitId: run + "_b", signed: { created_utc } }));
      for (const verify of [false, true]) {
        await expect(updateKit(s.kit, opts({ verify, post: verify, model }), io, deps()))
          .rejects.toMatchObject({ code: "kit_not_newest", retry: false });
      }
      expect(api.archiveHits).toBe(pulls);
      expect(api.verifies.has(run)).toBe(false);
      expect(readdirSync(s.home)).toEqual(["kit-" + run + "_a"]);
    }
    // The signed list resolves to whole seconds. A distinct ID in the same second is valid.
    await verifiedOffer(run, "c", s.home);
    const next = await updateKit(s.kit, opts(), io, deps());
    expect(next).toMatchObject({ state: "switched", current: { kit_id: run + "_c" } });
  });

  test("a separately pulled child cannot use its own date to replace a newer home selection", async () => {
    const run = "run_signed_child", s = await served(run);
    const offerAt = (tag: string, created_utc: string) => {
      offer(run, tag);
      api.kits.set(run, makeKit(run, files(), { kitId: run + "_" + tag, signed: { created_utc } }));
    };
    offerAt("b", "2026-12-05T00:00:00Z");
    // A switch needs the new kit's own verify on the folder: pulled and verified beside the kit in use first.
    const verifiedAt = async () => passed((await pullKit({ session, id: run, dir: s.home, keys })).kit_dir);
    await verifiedAt();
    const active = await updateKit(s.kit, opts(), io, deps());
    const before = readFileSync(join(s.home, HOME_FILE), "utf8");
    offerAt("c", "2026-12-04T00:00:00Z");
    const pulled = await pullKit({ session, id: run, dir: s.home, keys });
    const hits = api.archiveHits;
    const check = await updateKit(pulled.kit_dir, opts({ check: true }), io, deps());
    expect(check).toMatchObject({ update_blocked: "older_kit", serve: [], home_selection: { current: active.current } });
    expect(updateText(check, false)).toContain("older than the selected kit");
    expect(updateNext(check)).toEqual([]);
    const tool = await callTool(updateCommand(deps()), { dir: pulled.kit_dir, check: true, "no-send": true });
    expect(tool).toMatchObject({ structuredContent: { ok: true, data: { update_blocked: "older_kit", serve: [] } } });
    expect(tool).not.toHaveProperty("structuredContent.next");
    for (const dir of [s.home, s.kit, active.current.dir, pulled.kit_dir]) {
      await expect(updateKit(dir, opts(), io, deps())).rejects.toMatchObject({ code: "kit_not_newest" });
      expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
    }
    expect(api.archiveHits).toBe(hits);
    offerAt("d", "2026-12-06T00:00:00Z");
    await verifiedAt();
    const next = await updateKit(pulled.kit_dir, opts(), io, deps());
    expect(next).toMatchObject({ state: "switched", current: { kit_id: run + "_d" }, previous: active.current });
  });

  test("an old child cannot replace the selected kit with different signed contents under its ID", async () => {
    const run = "run_named_recheck", s = await served(run);
    await verifiedOffer(run, "b", s.home);
    const active = await updateKit(s.kit, opts(), io, deps());
    const before = await openKit(active.current.dir, keys);
    const hits = api.archiveHits;
    const selection = readFileSync(join(s.home, HOME_FILE), "utf8");
    api.kits.set(run, makeKit(run, files("verified", true), { kitId: active.current.kit_id }));
    await expect(updateKit(s.kit, opts({ noSend: true }), io, deps()))
      .rejects.toMatchObject({ code: "kit_not_newest", retry: false });
    expect(api.archiveHits).toBe(hits);
    expect((await openKit(active.current.dir, keys)).manifest_sha256).toBe(before.manifest_sha256);
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(selection);
  });

  test.skipIf(!linux)("a kit other users read is followed by one they do not, and the update says so with the exact lines; --shared lets them", async () => {
    const readable = (path: string) => (statSync(path).mode & 0o005) === 0o005;
    const s = await served("run_upd30");
    // As a pull before kits were private left it.
    for (const path of [s.home, s.kit]) expect(Bun.spawnSync(["chmod", "-R", "a+rX", path]).exitCode).toBe(0);
    // Each new kit is switched to once its own verify passed on the folder: the update's own pull first, then that verify.
    const take = async (tag: string, o: Partial<UpdateOptions>, dir = s.home) => {
      offer("run_upd30", tag);
      expect(await refused(updateKit(dir, opts(o), io, deps()))).toEqual({ code: "start_refused", exit: "refused" });
      await passed(join(s.home, "kit-run_upd30_" + tag));
      return updateKit(dir, opts(o), io, deps());
    };
    const u = await take("b", {}, s.kit);
    expect([u.state, readable(u.current.dir)]).toEqual(["switched", false]);
    expect(u.share_lines).toEqual([`chmod -R a+rX ${q(u.current.dir)}`]);
    expect(updateText(u, false)).toContain(`If your engine runs as another user, run this before its restart:\n    ${u.share_lines![0]}`);
    // A kit only this user read before: nothing to say.
    const quiet = await take("c", {});
    expect([quiet.state, readable(quiet.current.dir), quiet.share_lines]).toEqual(["switched", false, undefined]);
    const shared = await take("d", { shared: true });
    expect([shared.state, readable(shared.current.dir), shared.share_lines]).toEqual(["switched", true, undefined]);
  });

  test("entered through the kit in use with no home read, a newer kit is still a switch: refused until its own verify", async () => {
    const s = await served("run_upd77");
    rmSync(join(s.home, HOME_FILE), { force: true }); // no earlier home to read: the kit in use is the one being replaced
    offer("run_upd77", "b");
    expect(await refused(updateKit(s.kit, opts(), io, deps()))).toEqual({ code: "start_refused", exit: "refused" });
    expect(existsSync(join(s.home, HOME_FILE)) ? readHome(s.home)?.current : null).not.toBe("kit-run_upd77_b");
    await passed(join(s.home, "kit-run_upd77_b"));
    const u = await updateKit(s.kit, opts(), io, deps());
    expect([u.state, u.current.kit_id]).toEqual(["switched", "run_upd77_b"]);
  });

  test("every GPU serves: --no-verify takes a kit with a warm step unwarmed, and says so; the verify is refused", async () => {
    const serving: Report = { ...B200, gpus: [{ index: 0, memory_used_mib: 150000, busy: true }], free_gpus: [] };
    const s = await served("run_upd12");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd12", "b", { warm: true });
    expect(await refused(updateKit(s.home, opts({ verify: true }), io, deps(serving)))).toEqual({ code: "gpu_busy", exit: "machine" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd12_a", previous: null });

    // --no-verify skips a new verify only once one of this kit already passed on the folder.
    expect(await refused(updateKit(s.home, opts(), io, deps(serving)))).toEqual({ code: "start_refused", exit: "refused" });
    await passed(join(s.home, "kit-run_upd12_b"));
    const u = await updateKit(s.home, opts(), io, deps(serving));
    expect(u).toMatchObject({ state: "switched", current: { kit_id: "run_upd12_b" }, warm: "skipped_gpu_busy" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd12_b", previous: "kit-run_upd12_a" });
    expect(existsSync(join(u.current.dir, ".rightnow-warm.log"))).toBe(false); // no engine was started beside the one serving
    const text = updateText(u, false);
    expect(text).toContain(`It was not warmed: a GPU it would run on is in use (it may be serving). Warm it once, on a GPU that is not in use: rightnow kit warm ${pathWord(u.current.dir)} --model ${pathWord(model)}`);
  });

  test("GPUs whose use was not read: nothing starts and nothing switches, with or without --no-verify, unless --allow-unread-gpus", async () => {
    const unread: Report = { ...B200, gpus: null };
    const s = await served("run_upd13");
    await updateKit(s.kit, opts(), io, deps());
    await verifiedOffer("run_upd13", "b", s.home, { warm: true });
    for (const verify of [false, true]) {
      let e: CliError | null = null;
      try {
        await updateKit(s.home, opts({ verify }), io, deps(unread));
      } catch (x) {
        e = x as CliError;
      }
      expect([e?.code, e?.exit]).toEqual(["gpu_unread", "machine"]);
      expect(e?.hint).toContain(`${verify ? "" : "--no-verify "}--no-send --allow-unread-gpus --json`);
      expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd13_a", previous: null });
    }
    // A kit with no warm step under --no-verify starts no engine: nothing to read, so it switches as before.
    const t = await served("run_upd14");
    await updateKit(t.kit, opts(), io, deps());
    await verifiedOffer("run_upd14", "b", t.home);
    expect(await updateKit(t.home, opts(), io, deps(unread))).toMatchObject({ state: "switched", current: { kit_id: "run_upd14_b" }, warm: "no_warm_step" });
    if (!linux) return;
    // With the flag the warm runs and the kit is taken (the warm and verify programs run only on Linux).
    const u = await updateKit(s.home, opts({ allowUnread: true }), io, deps(unread));
    expect(u).toMatchObject({ state: "switched", current: { kit_id: "run_upd13_b" }, warm: "warmed" });
  });

  test("a newer kit that fails its signature check is refused as kit pull refuses it, and RightNow is told its code only with --post", async () => {
    const s = await served("run_upd15");
    await updateKit(s.kit, opts(), io, deps());
    api.kits.set("run_upd15", makeKit("run_upd15", files(), { kitId: "run_upd15_b", keyId: "rn-kit-9" }));
    api.runKits.set("run_upd15", { kit_id: "run_upd15_b", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 });
    expect(await refused(updateKit(s.home, opts(), io, deps()))).toEqual({ code: "kit_key_unknown", exit: "refused" });
    expect(api.reports.filter((r) => r.id === "run_upd15")).toEqual([]);
    expect(await refused(updateKit(s.home, opts({ post: true }), io, deps()))).toEqual({ code: "kit_key_unknown", exit: "refused" });
    expect(api.reports.filter((r) => r.id === "run_upd15").map((r) => r.body)).toEqual(['{"code":"kit_key_unknown"}']);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd15_a", previous: null });
  });

  test("update keeps a refused pull local in a terminal, JSON and MCP, with --no-send or without, and reports it only with --post", async () => {
    const id = "run_upd_local";
    const s = await served(id);
    await updateKit(s.kit, opts(), io, deps());
    api.kits.set(id, makeKit(id, files(), { kitId: id + "_b", keyId: "fixture-unknown" }));
    api.runKits.set(id, { kit_id: id + "_b", state: "ready", reason: "kernels" });
    const cmd = updateCommand(deps());
    const args = { dir: s.home, "no-send": true };
    const tool = (toolList() as { name: string; inputSchema: unknown }[]).find((t) => t.name === "rightnow_update")!;
    expect(tool.inputSchema).toMatchObject({ properties: { "no-send": { type: "boolean" }, "expect-previous": { type: "string" } } });
    const call = (argv: string[], json = true) => cmd.run(parse(argv, new Set(cmd.booleans)), { ...io, json });
    for (const json of [false, true]) {
      const check = await call(["update", s.home, "--no-send", "--check"], json);
      expect(check.text).toContain("--no-send");
      expect(check.data).toMatchObject({ state: "available", ready_to_take: true });
      expect(check.next).toBeUndefined();
    }
    for (const argv of [["update", s.home], ["update", s.home, "--no-send"], ["update", s.home, "--no-verify", "--no-send"], argvOf(cmd, args)]) {
      const from = api.seen.length;
      const e = await call(argv).catch((x) => x) as CliError;
      expect(e).toMatchObject({ code: "kit_key_unknown", exit: "refused", data: { reported: false } });
      const out: string[] = [], err: string[] = [];
      for (const json of [false, true]) {
        expect(emitError({ json, out: (line) => out.push(line), err: (line) => err.push(line) }, "update", e)).toBe(3);
      }
      expect(err.join(" ")).toContain("kit_key_unknown");
      expect(out).toHaveLength(1);
      expect(JSON.parse(out[0]!)).toMatchObject({ error: { code: "kit_key_unknown", data: { reported: false } } });
      expect(api.seen.slice(from).map((r) => r.method + " " + r.path)).toEqual(["GET /optimizations/" + id, "GET /optimizations/" + id + "/kit"]);
    }
    expect(readHome(s.home)).toMatchObject({ current: "kit-" + id + "_a", previous: null });
    const beforeTool = api.seen.length;
    const reply = await callTool(cmd, args);
    expect(reply).toMatchObject({ isError: true, structuredContent: { error: { code: "kit_key_unknown", exit: 3, data: { reported: false } } } });
    expect(api.seen.slice(beforeTool).map((r) => r.method + " " + r.path)).toEqual(["GET /optimizations/" + id, "GET /optimizations/" + id + "/kit"]);
    const before = api.seen.length;
    expect(await callTool(cmd, { ...args, post: true })).toMatchObject({ isError: true, structuredContent: { error: { code: "usage", exit: 2 } } });
    await expect(call(argvOf(cmd, { ...args, post: true }))).rejects.toMatchObject({ exit: "usage" });
    expect(api.seen).toHaveLength(before);
    await expect(call(["update", s.home, "--post"])).rejects.toMatchObject({ code: "kit_key_unknown", data: { reported: true } });
    expect(api.reports.filter((r) => r.id === id).map((r) => r.body)).toEqual(['{"code":"kit_key_unknown"}']);
  });

  test("a failed check retries only the check, even after a new kit is ready", async () => {
    const id = "run_upd_missing";
    const s = await served(id);
    const cmd = updateCommand(deps());
    for (const local of [false, true]) {
      api.runKits.delete(id);
      const from = api.seen.length;
      const args = { dir: s.kit, check: true, ...(local ? { model, "no-send": true } : {}) };
      const r = await callTool(cmd, args) as unknown as { structuredContent: { error: { code: string; hint: string }; next: Next[] } };
      expect(r.structuredContent.error.code).toBe("server");
      const [step] = r.structuredContent.next;
      expect(step?.tool).toBe("rightnow_update");
      expect(step?.arguments).toEqual({ ...args, "no-send": true });
      expect(r.structuredContent.error.hint).toContain("check:true");
      if (local) expect(r.structuredContent.error.hint).toContain('"no-send":true');
      else expect(r.structuredContent.error.hint).not.toContain(model);
      offer(id, "b");
      const replay = await callTool(cmd, step!.arguments) as unknown as { structuredContent: { data: unknown; next?: Next[] } };
      expect(replay.structuredContent.data).toMatchObject({ state: "available", ready_to_take: true });
      expect(replay.structuredContent.next).toBeUndefined();
      expect(api.seen.slice(from).map(x => x.method + " " + x.path)).toEqual(Array(2).fill("GET /optimizations/" + id));
      expect(existsSync(join(s.home, HOME_FILE))).toBe(false);
    }
  });

  test("update recovery never reoffers an older post under --no-send", async () => {
    const id = "run_upd_retry";
    const s = await served(id);
    await updateKit(s.kit, opts(), io, deps());
    offer(id, "b");
    const cmd = updateCommand(deps());
    const call = () => cmd.run(parse(argvOf(cmd, { dir: s.home, model, "no-send": true }), new Set(cmd.booleans)), { ...io, waitCapS: 30 });
    const b = id + "_b";
    const work = ensureVerifyWork(b);
    const record = { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: true, kit_dir: join(s.home, "kit-" + b), by: "update" as const };
    writeDetached(work, record);
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: false, error: { code: "gpu_unread" } }), { mode: 0o600 });
    const e = await call().catch((x) => x) as CliError;
    expect(e.code).toBe("gpu_unread");
    expect(e.hint).toContain("--no-send");
    expect(e.hint).not.toContain("--post");
    expect(e.next?.[0]?.arguments).toEqual({ dir: s.home, model, "no-send": true });
    expect(e.next?.[0]?.argv).not.toContain("--post");
    // Retrying a failed background verify is a new operation. Its choices are the caller's.
    for (const post of [false, true]) {
      writeDetached(work, { ...record, post: !post });
      const again = await cmd.run(parse(argvOf(cmd, { dir: s.home, model, post }), new Set(cmd.booleans)),
        { ...io, waitCapS: 30 }).catch(x => x) as CliError;
      expect(again.code).toBe("gpu_unread");
      expect(again.next?.[0]?.arguments.post === true).toBe(post);
      expect(again.next?.[0]?.argv.includes("--post")).toBe(post);
    }
    expect(readHome(s.home)).toMatchObject({ current: "kit-" + id + "_a" });
    expect(api.reports.some((r) => r.id === id)).toBe(false);
    const checked = await updateKit(s.home, opts({ check: true, noSend: true }), io, deps());
    const pending = { ...checked, state: "verifying" as const, new_kit: { ...checked.current, dir: record.kit_dir } };
    expect(updateNext(pending, { detach: true, json: true, noSend: true })).toEqual([progress(record.kit_dir)]);
    expect(updateText(pending, true, true, true)).toContain("--no-send");
    for (const missing of [{ ...pending, serve: [] }, { ...pending, new_kit: undefined }]) {
      expect(updateNext(missing)).toEqual([]);
      expect(updateText(missing, true)).toContain("Confirm the original kit and model folders");
      expect(updateText(missing, true)).not.toContain("rightnow update");
    }
    const received = { ...checked, state: "switched" as const, previous: checked.current,
      verify: { verdict: "verified" as const, posted: true, server: "verified" as const, receipt_saved: false as const } };
    expect(updateNext(received)).toEqual([]);
    expect(updateText(received, true)).toContain("RightNow received the report");
    expect(updateText(received, true)).not.toContain("--post");
    const failed = { ...checked, state: "switched" as const, previous: checked.current,
      verify: { verdict: "verified" as const, posted: false, server: null, post_failed: true as const } };
    expect(updateNext(failed, { detach: true, json: true, noSend: true })).toEqual([]);
    expect(updateText(failed, true, true, true)).not.toContain("--post");
    const read = updateNext(failed)[0]!;
    expect(read.arguments.last).toBe(true);
    expect(read.arguments.post).toBeUndefined();
    expect(read.argv).not.toContain("--post");
    expect(updateText(failed, true)).toContain("Review the saved report");
    const digest = "d".repeat(64);
    const ready = { ...failed, serve: ["rightnow", "kit", "serve", s.home, "--model", model], verify: { ...failed.verify, sha256: digest } };
    expect(updateNext(ready)[0]?.arguments).toEqual({ dir: checked.current.dir, model, last: true, post: true, "report-sha256": digest });
    expect(updateText(ready, true)).toContain("--last --post --report-sha256 " + digest);
    const missing = { ...ready, serve: ready.serve.slice(0, 4) };
    expect(updateNext(missing)[0]?.arguments).toEqual({ dir: checked.current.dir, last: true });
    expect(updateText(missing, true)).not.toContain("--post");
  });

  test("a copied rollback can only restore the two reviewed kits and cannot toggle them twice", async () => {
    const run = "run_back_pair", s = await served(run), d = deps();
    await verifiedOffer(run, "b", s.home);
    await passed(s.kit);
    const b = await updateKit(s.kit, opts(), io, d);
    const command = updateCommand(d);
    const pair = { dir: b.current.dir, back: true, "expect-previous": run + "_a", "no-send": true };
    const restore = () => command.run(parse(argvOf(command, pair), new Set(command.booleans)), io);
    const home = () => readFileSync(join(s.home, HOME_FILE), "utf8");
    expect(updateText(b, false, false, true)).toContain(`rightnow update ${q(b.current.dir)} --back --expect-previous ${run}_a --no-send`);
    const calls = runCalls(run);
    const back = await restore();
    expect(back.data).toMatchObject({ state: "switched_back", current: { dir: s.kit }, previous: b.current });
    const kept = home();
    await expect(restore()).rejects.toMatchObject({ code: "no_previous_kit", exit: "refused" });
    expect(home()).toBe(kept);
    const reverse = { ...pair, dir: s.kit, "expect-previous": run + "_b" };
    expect(await callTool(command, reverse)).toMatchObject({ isError: false,
      structuredContent: { data: { state: "switched_back", current: b.current, previous: { dir: s.kit } } } });
    expect(runCalls(run)).toBe(calls);
    // The original current kit is selected again, now with a different previous kit.
    await verifiedOffer(run, "c", s.home);
    await updateKit(s.home, opts(), io, d);
    await updateKit(s.home, opts({ back: true }), io, d);
    const changed = home(), before = runCalls(run);
    expect(readHome(s.home)).toMatchObject({ current: "kit-" + run + "_b", previous: "kit-" + run + "_c" });
    await expect(restore()).rejects.toMatchObject({ code: "no_previous_kit", exit: "refused" });
    expect(await callTool(command, pair)).toMatchObject({ isError: true,
      structuredContent: { error: { code: "no_previous_kit", exit: 3 } } });
    expect(home()).toBe(changed);
    expect(runCalls(run)).toBe(before);
  });

  test("an incomplete rollback selection never becomes an unguarded swap or a new update", async () => {
    const run = "run_back_inputs", s = await served(run), d = deps();
    await verifiedOffer(run, "b", s.home);
    await passed(s.kit);
    const selected = await updateKit(s.kit, opts(), io, d);
    const pair = { dir: selected.current.dir, back: true, "expect-previous": run + "_a" };
    const before = readFileSync(join(s.home, HOME_FILE), "utf8"), calls = runCalls(run);
    const command = updateCommand(d);
    const away = updateCommand(deps({ ...B200, os: "darwin" }));
    const denied = await away.run(parse(argvOf(away, { ...pair, "no-send": true }), new Set(away.booleans)), io).catch(e => e) as CliError;
    expect(denied.code).toBe("kit_os");
    expect(denied.hint).toContain(`confirm kit ${run}_b is still current and kit ${run}_a is still previous`);
    expect(denied.hint).toContain(`--back --expect-previous ${run}_a --model MODEL_DIR --no-send`);
    expect(denied.next).toBeUndefined();
    await expect(command.run(parse(["update", "--back", "--expect-previous", run + "_a"], new Set(command.booleans)), io))
      .rejects.toMatchObject({ code: "usage", message: "With --expect-previous, name the exact current kit folder." });
    for (const args of [{ ...pair, back: false }, { ...pair, dir: s.home }, ...[null, "", "not an ID", true].map(v => ({ ...pair, "expect-previous": v }))]) {
      const result = await callTool(command, args);
      expect(result).toMatchObject({ isError: true, structuredContent: { error: { code: "usage", exit: 2 } } });
      expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
    }
    expect(runCalls(run)).toBe(calls);
    expect((await updateKit(s.home, opts({ back: true }), io, d)).current.dir).toBe(s.kit);
  });

  test("--back with nothing before is refused", async () => {
    const s = await served("run_upd05");
    expect(await refused(updateKit(s.kit, opts({ back: true }), io, deps()))).toEqual({ code: "no_previous_kit", exit: "refused" });
  });

  test("replaying a stopped update keeps a newer folder of the same revision and a reversible rollback", async () => {
    const run = "run_upd_retry_pair", s = await served(run);
    const cmd = updateCommand({ ...deps(), platform: "linux" });
    const runCli = (args: Record<string, unknown>) => cmd.run(parse(argvOf(cmd, args), new Set(cmd.booleans)), io);
    const home = () => readFileSync(join(s.home, HOME_FILE), "utf8");
    const pull = async (tag: string) => {
      offer(run, tag);
      const p = await pullKit({ session, id: run, dir: s.home, keys });
      return openKit(p.kit_dir, keys);
    };
    const b = await pull("b"), c = await pull("c");
    const revision = c.uk.model?.revision ?? "a".repeat(40);
    const original = join(s.home, "first", "snapshots", revision), other = join(s.home, "second", "snapshots", revision);
    for (const path of [original, other]) {
      mkdirSync(path, { recursive: true });
      writeFileSync(join(path, "config.json"), "{}");
    }
    const save = (kit: typeof c, folder: string) => {
      const work = ensureVerifyWork(kit.manifest.kit_id);
      writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 5000, {}, kit);
      copyFileSync(join(kit.dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
      return verifiedModelRef(kit, folder, { posted: false });
    };
    const select = (folder: string) => writeHome(s.home, { run_id: run, current: "kit-" + c.manifest.kit_id,
      previous: "kit-" + b.manifest.kit_id, current_model_ref: save(c, folder), previous_model_ref: save(b, original) });
    select(original);
    const work = ensureVerifyWork(c.manifest.kit_id);
    const ended = { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: c.dir, by: "update" as const };
    writeDetached(work, ended);
    writeFileSync(join(work, VERIFY_ATTEMPT), String(ended.started_ms));
    const args = { dir: s.kit, model: original, detach: true, "no-send": true };
    const stopped = await runCli(args).catch(e => e) as CliError;
    expect(stopped.code).toBe("kit_step_stopped");
    expect(stopped.next?.[0]?.arguments).toEqual(args);

    // Another terminal selected a different copy before the earlier check finished.
    rmSync(join(work, VERIFY_ATTEMPT));
    select(other);
    const kept = home();
    save(c, original);
    writeDetached(work, ended);
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { posted: false } }) + "\n");
    expect(await callTool(cmd, stopped.next![0]!.arguments)).toMatchObject({ isError: true, structuredContent: {
      error: { code: "verify_not_run", exit: 5, data: { reason: "other_model" } },
    } });
    expect(readDetached(c.manifest.kit_id)?.by).toBe("update");
    expect(home()).toBe(kept);

    // The previous saved result predates its model record, so it cannot bind the folder: nothing is switched back,
    // and the kit in use keeps serving. Back stays local.
    const file = join(ensureVerifyWork(b.manifest.kit_id), b.uk.verifyOut);
    const old = new Date(Date.now() - 60_000);
    utimesSync(file, old, old);
    const back = { dir: c.dir, back: true, model: original, "expect-previous": b.manifest.kit_id, "no-send": true };
    const calls = runCalls(run);
    expect(await callTool(cmd, { ...back, "expect-previous": null })).toMatchObject({ isError: true,
      structuredContent: { error: { code: "usage", exit: 2 } } });
    expect(home()).toBe(kept);
    const withheld = await runCli(back).catch(e => e) as CliError;
    expect(withheld).toMatchObject({ code: "start_refused", exit: "refused", data: { reason: "folder_unbound" } });
    expect(withheld.hint).toContain(`kit verify ${pathWord(b.dir)} --model ${pathWord(original)}`);
    expect(withheld.hint).toContain("then go back again");
    expect(withheld.next).toBeUndefined();
    expect(home()).toBe(kept);
    expect(runCalls(run)).toBe(calls);
    const check = await runCli({ dir: s.home, check: true, model: original, "no-send": true });
    expect(check.data).toMatchObject({ current: { dir: c.dir } });
    expect(home()).toBe(kept);
    expect(api.verifies.has(run)).toBe(false);
  });

  test("a home file that names a path, a missing folder or another run is refused; a renamed kit folder is not written in", async () => {
    const s = await served("run_upd06");
    const write = (h: Record<string, unknown>) => writeFileSync(join(s.home, HOME_FILE), JSON.stringify({ schema: "rightnow-kit-home.v1", run_id: "run_upd06", previous: null, switched_utc: "", ...h }));
    write({ current: "../run_upd01/kit-run_upd01_a" });
    expect((await refused(updateKit(s.home, opts(), io, deps()))).code).toBe("kit_home_invalid");
    expect((await refused(openKit(s.home, keys))).code).toBe("kit_home_invalid");
    write({ current: "kit-run_upd06_zz" });
    await expect(updateKit(s.home, opts(), io, deps())).rejects.toMatchObject({
      code: "kit_not_found", hint: expect.stringContaining("--refresh --no-send"),
    });
    write({ current: "kit-run_upd06_a", run_id: "run_other1" });
    expect((await refused(updateKit(s.home, opts(), io, deps()))).code).toBe("kit_home_invalid");
    writeFileSync(join(s.home, HOME_FILE), "not json");
    expect((await refused(updateKit(s.home, opts(), io, deps()))).code).toBe("kit_home_invalid");
    rmSync(join(s.home, HOME_FILE));
    expect((await refused(updateKit(join(root, "model"), opts(), io, deps()))).code).toBe("kit_not_found");

    const renamed = join(root, "renamed", "my-kit");
    mkdirSync(join(root, "renamed"));
    renameSync(s.kit, renamed);
    expect((await refused(updateKit(renamed, opts(), io, deps()))).code).toBe("kit_home_invalid");
    expect(existsSync(join(root, "renamed", HOME_FILE))).toBe(false);
  });

  test("a kit pulled beside another run's kit home is refused before anything is asked, and that run's home file stays", async () => {
    // Two runs pulled into one folder, as kit pull does with no --dir: the first one's pull made the folder its kit home,
    // and the second one's left that file alone and named its kit folder.
    const shared = join(root, "shared-home");
    for (const run of ["run_upd19", "run_upd20"]) {
      api.kits.set(run, makeKit(run, files(), { kitId: `${run}_a` }));
      api.runKits.set(run, { kit_id: `${run}_a`, state: "ready", reason: "first", created_utc: "2026-12-03T22:00:00Z", gain: 1.08 });
    }
    await pullCommand({ id: "run_upd19", dir: shared, io, session, keys });
    const second = await pullCommand({ id: "run_upd20", dir: shared, io, session, keys });
    expect((second.data as { home: string | null }).home).toBeNull();
    const before = readFileSync(join(shared, HOME_FILE), "utf8");
    const kitB = join(shared, "kit-run_upd20_a");
    const asked = runCalls("run_upd20");
    // The newest kit is the one in use (which sets a home up), --check, --back, and a newer kit with or without the verify.
    const tries = [opts(), opts({ check: true }), opts({ back: true })];
    for (const o of tries) {
      const e = (await updateKit(kitB, o, io, deps()).catch((x) => x)) as CliError;
      expect([e.code, e.exit], JSON.stringify(o)).toEqual(["kit_home_invalid", "refused"]);
      expect(e.message).toBe(`The kit home file in ${shared} belongs to run run_upd19, not to run run_upd20. Nothing was changed.`);
      expect(e.hint).toContain("Give run run_upd20 a folder of its own: rightnow kit pull run_upd20 --dir ");
      // The pulled kit is the run's newest, never warmed or verified here: the hint sends it through the kit's order, not
      // to an update there, which would find it in use and give a serve line for it.
      expect(e.hint).toContain("Check, warm and verify it there as kit pull's next lines say, then serve that folder.");
      expect(e.hint).not.toContain("rightnow update");
      if (o.check || o.back) expect(e.next).toBeUndefined();
      else {
        expect(e.next?.[0]).toMatchObject({ tool: "rightnow_kit_pull", arguments: { id: "run_upd20", refresh: true, "no-send": true } });
        expect(e.next?.[0]?.arguments.dir).not.toBe(shared);
      }
    }
    const cmd = updateCommand(deps());
    for (const check of [true, false]) {
      const r = await callTool(cmd, { dir: kitB, check, "no-send": true }) as unknown as { structuredContent: { error: { hint: string }; next?: Next[] } };
      expect(r.structuredContent.error.hint).toContain("no-send");
      expect(r.structuredContent.error.hint).not.toContain("--no-send");
      if (check) expect(r.structuredContent.next).toBeUndefined();
      else {
        expect(r.structuredContent.next?.[0]?.arguments).toMatchObject({ id: "run_upd20", refresh: true, "no-send": true });
      }
    }
    offer("run_upd20", "b");
    for (const verify of [false, true]) expect((await refused(updateKit(kitB, opts({ verify }), io, deps()))).code).toBe("kit_home_invalid");
    expect(runCalls("run_upd20")).toBe(asked);
    expect(readFileSync(join(shared, HOME_FILE), "utf8")).toBe(before);
    expect(readdirSync(shared).sort()).toEqual(["kit-run_upd19_a", "kit-run_upd20_a", HOME_FILE]);
    // The first run's home still serves its own kit, and its own update still works.
    expect((await openKit(shared, keys)).manifest.kit_id).toBe("run_upd19_a");
    expect((await updateKit(shared, opts(), io, deps())).state).toBe("up_to_date");
  });

  test("the server must send the kit it listed as the newest", async () => {
    const s = await served("run_upd07");
    offer("run_upd07", "b", { listed: "run_upd07_c" });
    const mismatch = await updateKit(s.kit, opts({ noSend: true, model }), io, deps()).then(() => { throw Error("Expected a mismatched kit"); }, (e: CliError) => e);
    expect(mismatch.code).toBe("kit_not_newest");
    expect(mismatch.hint).toContain(`rightnow update ${pathWord(s.kit)} --check --model ${pathWord(model)} --no-send`);
    expect(mismatch.next).toBeUndefined();
    expect(readHome(s.home)).toBeNull();
  });

  test("a GPU that was not read: the newer kit is not downloaded or switched to, with or without --no-verify", async () => {
    const s = await served("run_upd40");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd40", "b");
    const hits = api.archiveHits;
    for (const verify of [false, true]) {
      const e = await updateKit(s.home, opts({ verify }), io, deps({ ...B200, gpu: null, gpus: null })).then(() => null, (x: CliError) => x);
      expect([e?.code, e?.exit], String(verify)).toEqual(["no_gpu", "machine"]);
      expect(e?.hint).toContain("Nothing was downloaded or switched: kit run_upd40_a stays in use.");
      expect(e?.hint).toContain("nvidia-smi, amd-smi or rocm-smi must answer");
    }
    expect(api.archiveHits).toBe(hits);
    expect(existsSync(join(s.home, "kit-run_upd40_b"))).toBe(false);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd40_a", previous: null });
  });

  test("a home that becomes unreadable cannot supply stale recovery advice or replace the original error", async () => {
    const run = "run_lost_home";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, deps());
    offer(run, "b");
    const path = join(s.home, HOME_FILE);
    const unreadable = JSON.stringify({ ...readHome(s.home), current_model_ref: {} });
    const machine = () => {
      writeFileSync(path, unreadable);
      return { ...B200, gpu: null, gpus: null };
    };
    const d = { ...deps(), machine };
    const e = await updateKit(s.home, opts(), io, d).catch(err => err) as CliError;
    expect(e.code).toBe("no_gpu");
    expect(e.hint).toContain("selection changed");
    expect(e.next).toBeUndefined();
    expect(readFileSync(path, "utf8")).toBe(unreadable);
  });

  test("a new kit made for another GPU is kept on disk but not switched to", async () => {
    const s = await served("run_upd08");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd08", "b");
    expect(await refused(updateKit(s.home, opts(), io, deps(H100)))).toEqual({ code: "kit_does_not_fit", exit: "machine" });
    // Another engine build. The exact line comes in the hint, in data and as next, when the kit's own signed list says it.
    const image = `vllm/vllm-openai@sha256:${"e".repeat(64)}`;
    rmSync(join(s.home, "kit-run_upd08_b"), { recursive: true, force: true });
    api.kits.set("run_upd08", { ...(api.kits.get("run_upd08") as object), answer: { engine_image: image } } as never);
    const e = await updateKit(s.home, opts(), io, deps({ ...B200, engine: { name: "vllm", version: "0.10.2" } })).then(() => null, (x: CliError) => x);
    expect(e?.code).toBe("kit_does_not_fit");
    // The signed list alone says where the engine comes from: what RightNow answers beside the kit gives no line.
    expect(e?.hint).toContain("Make this machine's engine match, then run rightnow update");
    expect(JSON.stringify([e?.hint, e?.data, e?.next])).not.toContain(image);
    rmSync(join(s.home, "kit-run_upd08_b"), { recursive: true, force: true });
    api.kits.set("run_upd08", makeKit("run_upd08", files(), { kitId: "run_upd08_b", signed: { engine_image: image } }));
    const signed = await updateKit(s.home, opts(), io, deps({ ...B200, engine: { name: "vllm", version: "0.10.2" } })).then(() => null, (x: CliError) => x);
    expect(signed?.hint).toContain(`Get its engine with docker pull ${image} then run rightnow update ${pathWord(s.home)} --model ${pathWord(model)} --no-verify --no-send again where that engine runs.`);
    expect(signed?.data).toEqual({ engine_install: [`docker pull ${image}`], engine_install_signed: true });
    expect(signed?.next).toEqual([{ argv: ["docker", "pull", image], tool: null, arguments: {} }]);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd08_a", previous: null });
  });

  test("off Linux, everything but --check is refused with kit_os (exit 8) before RightNow is asked or a file is written", async () => {
    const MAC: Report = { ...B200, os: "darwin", gpu: null, engine: null };
    const s = await served("run_upd16");
    const asked = runCalls("run_upd16");
    const review = await updateKit(s.kit, opts({ model, noSend: true }), io, deps(MAC)).catch((x) => x);
    expect(review.hint).toContain(`rightnow update ${pathWord(s.kit)} --check --model ${pathWord(model)} --no-send --json`);
    for (const o of [opts(), opts({ back: true }), opts({ verify: true }), opts({ post: true, verify: true })]) {
      const e = (await updateKit(s.kit, o, io, deps(MAC)).catch((x) => x)) as CliError;
      expect([e.code, e.exit], JSON.stringify(o)).toEqual(["kit_os", "machine"]);
      expect(e.message).toBe("A kit is updated only on the Linux machine that serves it.");
      if (o.back) {
        expect(e.hint).toContain("Linux machine");
        expect(e.hint).toContain("--expect-previous");
        expect(e.hint).not.toContain("--check");
        expect(e.hint).not.toContain("KIT_HOME --back");
      } else {
        expect(e.hint).toBe(`Nothing was changed. On the Linux machine that serves the kit, run rightnow update KIT_DIR ${o.post ? "--post" : "--no-send"} --json. From this machine, --check only says whether a newer kit exists: rightnow update ${pathWord(s.kit)} --check${o.post ? "" : " --no-send"} --json`);
      }
      // A person reads the failed line and the hint within 80 columns, and the hint's lines with no --json.
      const lines: string[] = [];
      expect(emitError({ out: () => {}, err: (x) => lines.push(...x.split("\n")), json: false }, "update", e)).toBe(8);
      for (const l of lines.filter((x) => !x.includes(s.kit))) expect(l.length, l).toBeLessThanOrEqual(80);
      expect(lines.join("\n")).not.toContain("--json");
    }
    expect(runCalls("run_upd16")).toBe(asked);
    expect(existsSync(join(s.home, HOME_FILE))).toBe(false);
    // A newer kit, paid or not, is still refused off Linux before anything is downloaded.
    offer("run_upd16", "b");
    const hits = api.archiveHits;
    expect(await refused(updateKit(s.kit, opts(), io, deps(MAC)))).toEqual({ code: "kit_os", exit: "machine" });
    expect(api.archiveHits).toBe(hits);
    // --check reads the run and changes nothing, on any machine.
    const checked = await updateKit(s.kit, opts({ check: true }), io, deps(MAC));
    expect(checked).toMatchObject({ state: "available", ready_to_take: true });
    expect(existsSync(join(s.home, HOME_FILE))).toBe(false);
  });

  test("--check off Linux says what it found and that the update runs on the Linux machine: no serve line, no update line next", async () => {
    const MAC: Report = { ...B200, os: "darwin", gpu: null, engine: null };
    const s = await served("run_upd17");
    // The newest kit is the one in use: nothing to do, and no line to serve it with on this machine.
    const same = await updateKit(s.kit, opts({ check: true }), io, deps(MAC));
    expect(same).toMatchObject({ state: "up_to_date", runs_here: false, serve: [] });
    expect(same.serve_env).toBeUndefined();
    expect(updateNext(same)).toEqual([]);
    expect(updateText(same, true)).toBe(`You have the newest kit of this run.\n  ${UPDATE_ON_LINUX}`);
    // A newer kit that is ready: the same, with no update line this machine cannot run.
    offer("run_upd17", "b");
    const newer = await updateKit(s.kit, opts({ check: true }), io, deps(MAC));
    expect(newer).toMatchObject({ state: "available", ready_to_take: true, runs_here: false, serve: [] });
    expect(updateNext(newer)).toEqual([]);
    const text = updateText(newer, true);
    expect(text).toContain(UPDATE_ON_LINUX);
    expect(text).not.toContain("kit serve");
    expect(text).not.toContain("Take it");
    // On Linux nothing changes: the serve line and the update line are there, and runs_here is not said.
    const linux = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(linux.runs_here).toBeUndefined();
    expect(linux.serve[2]).toBe("serve");
    expect(updateNext(linux)).toEqual([]);
    expect(linux.take?.tool).toBe("rightnow_update");
    expect(UPDATE_ON_LINUX).toBe("rightnow update runs on the Linux machine with the GPUs, in its kit folder.");
  });

  test("rightnow update with no folder distinguishes the kit from updating the CLI itself", async () => {
    for (const argv of [["update"], ["update", "--check"], ["update", "--no-send"]]) {
      const e = (await UPDATE_COMMAND.run(parse(argv, new Set(UPDATE_COMMAND.booleans)), io).catch((x) => x)) as CliError;
      expect([e.code, e.exit, e.message], argv.join(" ")).toEqual(["usage", "usage", "Name the kit folder you serve."]);
      expect(e.hint).toBe(`Like this: rightnow update --check${argv.includes("--no-send") ? " --no-send" : ""} --model MODEL_DIR KIT_DIR\n${upgradeAdvice()}`);
      expect(e.hint).not.toMatch(/curl |irm |install\.(ps1|sh)/);
      // A person reads the same words in a terminal.
      const lines: string[] = [];
      emitError({ out: () => {}, err: (x) => lines.push(x), json: false }, "update", e);
      expect(lines.join(" ").replace(/\s+/g, " ")).toContain(upgradeAdvice());
    }
  });

  test("--check with --back, and --post or --detach without the verify, are usage errors", async () => {
    const run = (argv: string[]) => refused(UPDATE_COMMAND.run(parse(["update", ...argv], new Set(UPDATE_COMMAND.booleans)), io));
    expect((await run([root, "--check", "--back"])).exit).toBe("usage");
    expect((await run([root, "--post", "--no-verify"])).exit).toBe("usage");
    expect((await run([root, "--detach", "--no-verify"])).exit).toBe("usage");
    const e = (await UPDATE_COMMAND.run(parse(["update", root, "--detach", "--no-verify"], new Set(UPDATE_COMMAND.booleans)), io).catch((x) => x)) as CliError;
    expect(e.message).toBe("--detach runs the new kit's verify in the background, so it needs the verify (drop --no-verify).");
  });
});

describe("background kit updates in a shell and over MCP", () => {
  // The MCP server sets waitCapS: one tool call cannot wait for a verify that can take hours.
  const mcp: Io = { ...io, waitCapS: 50 };

  test("a reviewed background warm-up stays with one update, model and reporting choice", async () => {
    const id = "run_background_warm";
    const s = await served(id);
    await updateKit(s.kit, opts(), io, deps());
    const before = readHome(s.home);
    offer(id, "b", { warm: true });
    const child = join(root, id + ".ts"), release = child + ".done";
    writeFileSync(child, `import { existsSync } from "node:fs";
      if (!process.env.RIGHTNOW_DEPLOY_WARM?.startsWith("update.") || process.argv.includes("--post")) process.exit(2);
      console.log(JSON.stringify({ event: "started", step: "warm" }));
      for (let i = 0; i < 600 && !existsSync(${JSON.stringify(release)}); i++) await Bun.sleep(50);
      console.log(JSON.stringify({ ok: false, error: { code: "kit_step_failed" } }));`);
    const d = { ...deps(), platform: "linux", self: [process.execPath, "--no-env-file", child] };
    const cmd = updateCommand(d);
    const query = { dir: s.home, model, check: true, "no-send": true };
    const ask = { ...query, "background-warm": true };
    const call = async (args: Record<string, unknown>) => (await callTool(cmd, args) as unknown as {
      structuredContent: { ok: boolean; data?: { take?: Next; finish?: Next; retry_check?: Next; prior_check?: { state: string } };
        next?: Next[]; error?: { code: string; retry_safe: boolean } };
    }).structuredContent;
    const approved = (await call(ask)).data?.take;
    expect(approved?.arguments).toMatchObject({ model, dir: s.kit, "background-warm": true, detach: true, "no-send": true });
    const regular = (await call(query)).data!.take!;
    expect(regular.arguments["background-warm"]).toBeUndefined();
    expect(approved!.arguments["from-selection"]).not.toBe(regular.arguments["from-selection"]);
    const human = await cmd.run(parse(argvOf(cmd, ask), new Set(cmd.booleans)), { ...io, json: false });
    expect(human.text).toContain("--background-warm");
    expect(human.text).toContain("background");
    const n = api.seen.length;
    for (const changed of [
      { ...regular.arguments, "background-warm": true }, { ...approved!.arguments, "background-warm": false },
      { ...approved!.arguments, detach: false },
      { ...approved!.arguments, post: true }, { ...ask, back: true }, { ...ask, "no-verify": true },
    ]) expect((await call(changed)).ok).toBeFalse();
    expect(api.seen.slice(n).some(x => x.path.endsWith("/kit"))).toBeFalse();
    const folder = join(s.home, "kit-" + id + "_b");
    const another = join(root, "another folder");
    mkdirSync(another);
    let worker: Detached | null = null;
    try {
      const started = await call(approved!.arguments);
      expect(started).toMatchObject({ ok: true, data: { state: "verifying", serve: [] }, next: [watch(folder)] });
      const kit = await openKit(folder, keys);
      worker = readDetached(kit);
      expect(worker).toMatchObject({ by: "update", kit_dir: folder, post: false, limit_s: 10800 });
      expect(worker?.warm_ref).toMatch(/^update\./);
      for (let i = 0; i < 100 && local.detachedPhase(kit) !== "warming"; i++) await Bun.sleep(25);
      const progressRead = await verifyKit(folder, { model, last: true, post: false }, io, d);
      expect(progressRead.data).toMatchObject({ phase: "warming", state: "running", post: false });
      expect((await call(ask)).next).toEqual([watch(folder)]);
      expect((await call(approved!.arguments)).ok).toBeFalse();
      expect(started.data!.finish!.arguments["background-warm"]).toBeUndefined();
      expect((await call(started.data!.finish!.arguments)).ok).toBeFalse();
      expect(readDetached(kit)).toEqual(worker);
      await expect(verifyKit(folder, { model: another, last: true, post: false }, io, d)).rejects.toMatchObject({ code: "kit_busy" });
      expect(readHome(s.home)).toEqual(before);
    } finally {
      writeFileSync(release, "");
      for (let i = 0; i < 200 && worker && detachedAlive(worker); i++) await Bun.sleep(25);
    }
    expect(detachedAlive(worker!)).toBeFalse();
    const failed = await call(ask);
    expect(failed.data?.prior_check).toMatchObject({ state: "failed", code: "kit_step_failed", phase: "warming" });
    expect(failed.next).toEqual([watch(folder)]);
    expect(failed.data?.retry_check?.arguments).toMatchObject({ "background-warm": true, "retry-check": true, "no-send": true });
    expect((await call(query)).data?.retry_check).toBeUndefined();
    const failure = await cmd.run(parse(argvOf(cmd, ask), new Set(cmd.booleans)), { ...io, json: false });
    expect(failure.text).toContain("Warm-up failed");
    expect(failure.text).toContain("Verification did not start");
    expect(failure.text).not.toContain("verification program failed");
    const stopped = await call({ dir: s.home, model, "no-send": true });
    expect(stopped.error?.code).toBe("kit_step_failed");
    expect(stopped.next?.[0]?.arguments).toEqual({ ...ask, dir: s.kit });
    expect((await call(stopped.next![0]!.arguments)).data?.retry_check).toEqual(failed.data?.retry_check);
    const guarded = failed.data!.retry_check!.arguments;
    const kit = await openKit(folder, keys);
    const home = join(s.home, HOME_FILE), original = readFileSync(home);
    const hits = api.archiveHits, posts = api.reports.length;
    for (const edit of [{ model: another }, { "background-warm": false }, { post: true }]) {
      expect((await call({ ...guarded, ...edit })).ok).toBeFalse();
    }
    try {
      writeFileSync(home, JSON.stringify({ ...before, switched_utc: "2022-01-01T01:01:01Z" }));
      expect((await call(guarded)).ok).toBeFalse();
      expect((await call(ask)).data?.retry_check).toBeUndefined();
    } finally {
      writeFileSync(home, original);
    }
    expect(readDetached(kit)).toEqual(worker);
    // The second worker is interrupted during warm-up, before a final event.
    writeFileSync(child, 'console.log(JSON.stringify({event:"started",step:"warm"}));');
    const retried = await call(guarded);
    const second = readDetached(kit)!;
    for (let i = 0; i < 200 && detachedAlive(second); i++) await Bun.sleep(25);
    expect(retried).toMatchObject({ ok: true, data: { state: "verifying", serve: [] }, next: [watch(folder)] });
    expect(second).not.toEqual(worker);
    expect(second).toMatchObject({ warm_ref: worker!.warm_ref, post: false });
    expect(detachedAlive(second)).toBeFalse();
    expect((await call(guarded)).ok).toBeFalse();
    expect((await call(retried.data!.finish!.arguments)).ok).toBeFalse();
    const interrupted = await call(ask);
    expect(interrupted.data?.prior_check).toMatchObject({ state: "interrupted", phase: "warming", code: "kit_step_stopped" });
    expect(interrupted.data?.retry_check?.arguments["from-offer"]).not.toBe(guarded["from-offer"]);
    expect(interrupted.data?.retry_check?.arguments["no-send"]).toBeTrue();
    const previous = ensureVerifyWork(kit);
    // A leftover report timestamp alone must not make this worker look successful.
    copyFileSync(join(kit.dir, "verify", "out.json"), join(previous, kit.uk.verifyOut));
    await expect(verifyKit(folder, { model, last: true, post: false }, io, d)).rejects.toMatchObject({
      code: "kit_step_stopped", data: { phase: "warming" }, retry: false,
    });
    expect(readDetached(kit)).toEqual(second);
    expect(api.archiveHits).toBe(hits);
    expect(api.reports.length).toBe(posts);
    expect(api.verifies.has(id)).toBeFalse();
    expect(readHome(s.home)).toEqual(before);
  });

  for (const change of ["unchanged", "selection", "folder"]) test.skipIf(!linux)(
    "a public update runs the real warm and verify worker before a separate finish, " + change, async () => {
      const id = "run_update_bg_" + change, folder = join(root, id + " model");
      mkdirSync(folder);
      writeFileSync(join(folder, "config.json"), "{}");
      const s = await served(id);
      await updateKit(s.kit, opts(), io, deps());
      const home = readHome(s.home)!;
      offer(id, "b", { warm: true });
      const programs = files("verified", true);
      programs.find(f => f.path === "nvcache-warm.py")!.data = Buffer.from(`import os, time
from pathlib import Path
folder = Path(os.environ["MODEL"])
(folder / "warming").touch(exist_ok=False)
deadline = time.monotonic() + 20
while not (folder / "continue").exists():
    if time.monotonic() > deadline: raise TimeoutError()
    time.sleep(.02)`);
      programs.find(f => f.path === "verify/verify.py")!.data = Buffer.from(`import os, shutil
from pathlib import Path
folder = Path(os.environ["MODEL"])
assert (folder / "warming").exists() and (folder / "continue").exists()
(folder / "measured").touch(exist_ok=False)
shutil.copy("verify/out.json", "uk-verify-out.v1")`);
      api.kits.set(id, makeKit(id, programs, { kitId: id + "_b" }));
      const d = { ...deps(), env: { ...deps().env, VERIFY_CHILD_KEYS: JSON.stringify(keys) },
        self: [process.execPath, "--no-env-file", join(import.meta.dir, "verify-child.ts")] };
      const cmd = updateCommand(d);
      const check = { dir: s.home, model: folder, check: true, "no-send": true, "background-warm": true };
      const call = async (args: Record<string, unknown>) => (await callTool(cmd, args) as unknown as {
        structuredContent: { ok: boolean; data?: { take?: Next; finish?: Next; prior_check?: { state: string } }; next?: Next[] };
      }).structuredContent;
      const take = (await call(check)).data!.take!;
      const candidate = join(s.home, "kit-" + id + "_b");
      const started = await call(take.arguments);
      const worker = readDetached(id + "_b")!;
      try {
        expect(started.next).toEqual([watch(candidate, folder)]);
        for (let i = 0; i < 400 && !existsSync(join(folder, "warming")); i++) await Bun.sleep(25);
        expect(existsSync(join(folder, "warming"))).toBeTrue();
        expect(existsSync(join(folder, "measured"))).toBeFalse();
        expect(readHome(s.home)).toEqual(home);
        const poll = await verifyKit(candidate, { model: folder, last: true, post: false }, io, d);
        expect(poll.data).toMatchObject({ state: "running", phase: "warming", post: false });
        expect((await call(take.arguments)).ok).toBeFalse();
        expect(readDetached(id + "_b")).toEqual(worker);
        if (change === "selection") writeFileSync(join(s.home, HOME_FILE),
          JSON.stringify({ ...home, switched_utc: "2022-01-01T01:01:01Z" }));
        if (change === "folder") writeFileSync(join(folder, "config.json"), '{"changed":true}');
      } finally {
        writeFileSync(join(folder, "continue"), "");
        for (let i = 0; i < 600 && worker && detachedAlive(worker); i++) await Bun.sleep(25);
      }
      expect(detachedAlive(worker)).toBeFalse();
      expect(readHome(s.home)?.current).toBe(home.current);
      expect(existsSync(join(folder, "measured"))).toBe(change === "unchanged");
      const finish = started.data!.finish!.arguments;
      if (change === "unchanged") {
        const result = await verifyKit(candidate, { model: folder, last: true, post: false }, io, d);
        expect(result.data).toMatchObject({ posted: false, program: { verdict: "verified" } });
        expect(readHome(s.home)).toEqual(home);
        expect(await call(finish)).toMatchObject({ ok: true, data: { state: "switched", current: { dir: candidate } } });
        expect(readHome(s.home)?.previous).toBe(home.current);
      } else {
        expect(local.detachedEnd(id + "_b")).toMatchObject({ ok: false, code: "kit_home_invalid" });
        expect((await call(finish)).ok).toBeFalse();
        expect(readHome(s.home)?.current).toBe(home.current);
      }
      expect(api.verifies.has(id)).toBeFalse();
    }, 40_000);

  test("checking an earlier update during launch never offers an old result or a second worker", async () => {
    const id = "run_repeat_launch";
    const s = await served(id);
    await updateKit(s.kit, opts(), io, deps());
    const original = readHome(s.home);
    offer(id, "b");
    const k = await pullKit({ session, id, dir: s.home, keys });
    const kit = await openKit(k.kit_dir, keys), work = ensureVerifyWork(kit);
    const cmd = updateCommand({ ...deps(), platform: "linux" });
    const read = { dir: s.kit, model, check: true, "no-send": true };
    const call = async (args: Record<string, unknown>) => (await callTool(cmd, args) as unknown as {
      structuredContent: { ok: boolean; data?: { take?: Next; finish?: Next; retry_check?: Next; prior_check?: { state: string } };
        next?: Next[]; error?: { code: string; retry_safe: boolean } };
    }).structuredContent;
    const take = (await call(read)).data!.take!;
    expect(take).toBeDefined();
    const from = api.seen.length;
    await local.claimDetach(kit.manifest.kit_id, () => new CliError("kit_busy", "Already claimed.", "refused"), async () => {
      const pending = await call(read);
      expect(pending.data).toMatchObject({ ready_to_take: false, prior_check: { state: "starting", dir: kit.dir } });
      expect(pending.next).toMatchObject([{ tool: "rightnow_update", arguments: read }]);
      expect(pending.data?.take).toBeUndefined();
      expect(pending.data?.retry_check).toBeUndefined();
      expect(pending.data?.finish).toBeUndefined();
      const human = await cmd.run(parse(argvOf(cmd, read), new Set(cmd.booleans)), { ...io, json: false });
      expect(human.text).toContain("Verification is starting");
      expect(human.text).not.toContain("--last");
      expect((await call(take.arguments)).error).toMatchObject({ code: "kit_not_newest", data: { reason: "offer_changed" }, retry_safe: false });
      expect(readDetached(kit)).toBeNull();
    });
    writeDetached(work, { pid: process.pid, start: processStart(process.pid), kit_dir: kit.dir, started_ms: Date.now(), limit_s: 120, post: false });
    try {
      const live = await call(read);
      expect(live.data?.prior_check?.state).toBe("running");
      expect(live.data?.take).toBeUndefined();
      expect(live.next).toEqual([watch(kit.dir)]);
      expect((await call(take.arguments)).ok).toBeFalse();
      expect(api.seen.slice(from).some(x => x.path.endsWith("/kit"))).toBeFalse();
      expect(readHome(s.home)).toEqual(original);
    } finally {
      writeDetached(work, { pid: endedPid, start: "1", kit_dir: kit.dir, started_ms: Date.now(), limit_s: 120, post: false });
    }
  });

  test("checking an earlier update distinguishes a program failure, a timeout and a stopped worker", async () => {
    const id = "run_repeat_program";
    const s = await served(id);
    await updateKit(s.kit, opts(), io, deps());
    const home = readHome(s.home);
    offer(id, "b");
    const k = await pullKit({ session, id, dir: s.home, keys });
    const kit = await openKit(k.kit_dir, keys), work = ensureVerifyWork(kit);
    const stamp = Date.now() - 1000;
    writeDetached(work, { pid: endedPid, start: "1", kit_dir: kit.dir, started_ms: stamp, by: "update", limit_s: 120, post: false });
    writeVerifyModel(work, model, null, stamp + 1, {}, kit);
    writeFileSync(join(work, VERIFY_ATTEMPT), "");
    const cmd = updateCommand({ ...deps(), platform: "linux" });
    const read = { dir: s.kit, model, check: true, "no-send": true };
    const from = api.seen.length;
    let first: Next | undefined;
    for (const [code, state, message, signal] of [
      ["kit_step_failed", "failed", "signal SIGKILL", "SIGKILL"],
      ["kit_step_failed", "failed", "signal SIGTERM", "SIGTERM"],
      ["kit_step_failed", "failed", "verification program failed", "do not display this"],
      ["kit_step_failed", "failed", "verification program failed"],
      ["kit_step_timeout", "interrupted", "time limit", "SIGTERM"],
      ["kit_step_stopped", "interrupted", "was stopped"],
      ["unknown_word", "unconfirmed", "could not be confirmed"],
      [null, "unconfirmed", "could not be confirmed"],
    ] as const) {
      const raw = code ? { ok: false, error: { code, message: "do not display this", data: { signal, log_tail: ["do not display this"] } } } : { ok: true, data: { posted: false } };
      writeFileSync(join(work, DETACH_OUT), JSON.stringify(raw) + "\n", { mode: 0o600 });
      const result = (await callTool(cmd, read) as unknown as {
        structuredContent: { data: { prior_check: { state: string; code?: string; signal?: string }; retry_check?: Next }; next?: Next[] };
      }).structuredContent;
      const human = await cmd.run(parse(argvOf(cmd, read), new Set(cmd.booleans)), { ...io, json: false });
      expect(result.data.prior_check.state).toBe(state);
      expect(result.data.prior_check.code).toBe(state === "unconfirmed" ? undefined : code);
      const observed = code === "kit_step_failed" && signal?.startsWith("SIG") ? signal : undefined;
      expect(result.data.prior_check.signal).toBe(observed);
      if (code === "kit_step_failed") {
        const error = await verifyKit(kit.dir, { model, last: true, post: false }, io, deps())
          .then(() => null, (e: unknown) => e instanceof CliError ? e : null);
        expect(error?.code).toBe(code);
        expect(error?.data?.signal).toBe(observed);
        if (observed) expect(error?.message).toContain("signal " + observed);
        expect(JSON.stringify(error)).not.toContain("do not display this");
      }
      expect(result.next).toEqual([watch(kit.dir)]);
      expect(human.text).toContain(message);
      expect(JSON.stringify([human, result])).not.toMatch(/do not display this|unknown_word/);
      if (state === "unconfirmed") expect(result.data.retry_check).toBeUndefined();
      else expect(result.data.retry_check?.arguments).toMatchObject({ "no-send": true, "retry-check": true });
      if (first) {
        const refused = await callTool(cmd, first.arguments) as unknown as { structuredContent: { ok: boolean } };
        expect(refused.structuredContent.ok).toBeFalse();
      } else first = result.data.retry_check;
    }
    expect(api.seen.slice(from).some(x => x.path.endsWith("/kit"))).toBeFalse();
    expect(readHome(s.home)).toEqual(home);
  });

  test("a later file cannot turn a failed background program into a verified kit", async () => {
    const id = "run_late_program";
    const s = await served(id);
    await updateKit(s.kit, opts(), io, deps());
    const home = readHome(s.home);
    offer(id, "b");
    const k = await pullKit({ session, id, dir: s.home, keys });
    const kit = await openKit(k.kit_dir, keys), work = ensureVerifyWork(kit);
    const stamp = Date.now() - 1000;
    writeDetached(work, { pid: endedPid, start: "1", kit_dir: kit.dir, started_ms: stamp, by: "update", limit_s: 120, post: false });
    writeVerifyModel(work, model, null, stamp + 1, {}, kit);
    const out = join(work, DETACH_OUT);
    const cmd = updateCommand({ ...deps(), platform: "linux" });
    const read = { dir: s.kit, model, check: true, "no-send": true };
    const last = () => verifyKit(kit.dir, { model, last: true, post: false }, io, deps());
    const reports = api.reports.length;
    // The same fresh, passing file is legitimate only with a successful worker.
    writeFileSync(out, JSON.stringify({ ok: true, data: { posted: false } }) + "\n", { mode: 0o600 });
    copyFileSync(join(kit.dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
    expect((await last()).data).toMatchObject({ program: { verdict: "verified" } });
    for (const code of ["kit_step_timeout", "kit_step_stopped", "kit_step_failed"]) {
      const signal = code === "kit_step_failed" ? "SIGKILL" : undefined;
      writeFileSync(out, JSON.stringify({ ok: false, error: { code, data: { signal, log_tail: [] } } }) + "\n");
      await expect(last()).rejects.toMatchObject({ code, ...(signal && { data: { signal } }) });
      expect(running.newerFailure(kit, model)).toBeTrue();
      const status = await cmd.run(parse(argvOf(cmd, read), new Set(cmd.booleans)), io);
      expect(status.data).toMatchObject({ ready_to_take: false, prior_check: { state: "unconfirmed" } });
      for (const field of ["take", "finish", "retry_check"]) expect(status.data).not.toHaveProperty(field);
    }
    await expect(updateKit(s.home, opts({ verify: true, model, noSend: true }), mcp, deps()))
      .rejects.toMatchObject({ code: "kit_step_failed", data: { signal: "SIGKILL" } });
    expect(readHome(s.home)).toEqual(home);
    expect(api.reports.length).toBe(reports);
    expect(api.verifies.has(id)).toBeFalse();
  });

  for (const end of ["running", "passed", "failed", "interrupted", "wrong_model", "unknown_post", "unconfirmed_post"]) {
    test("checking an earlier update keeps the original read and binds a separate retry for " + end, async () => {
      const id = "run_repeat_" + end;
      const s = await served(id);
      await updateKit(s.kit, opts(), io, deps());
      const original = readHome(s.home);
      offer(id, "b");
      const child = join(root, id + ".ts"), done = join(root, id + ".release");
      writeFileSync(child, `import { existsSync } from "node:fs";
        for (let i = 0; i < 800 && !existsSync(${JSON.stringify(done)}); i++) await Bun.sleep(50);
        console.log(JSON.stringify({ ok: true, data: { posted: false } }));`);
      const cmd = updateCommand({ ...deps(), platform: "linux", self: [process.execPath, "--no-env-file", child] });
      const read = { dir: s.home, model, check: true, "no-send": true };
      const call = async (args: Record<string, unknown>) => (await callTool(cmd, args) as unknown as {
        structuredContent: { ok: boolean; data?: { take?: Next; finish?: Next; retry_check?: Next; prior_check?: { state: string } };
          next?: Next[]; error?: { code: string; retry_safe: boolean } };
      }).structuredContent;
      const first = (await call(read)).data!.take!;
      const k = await pullKit({ session, id, dir: s.home, keys });
      const kit = await openKit(k.kit_dir, keys), work = ensureVerifyWork(kit);
      const stamp = Date.now() - 1000;
      const worker: Detached = { pid: end === "running" ? process.pid : endedPid, start: end === "running" ? processStart(process.pid) : "1",
        kit_dir: kit.dir, started_ms: stamp, by: "update", limit_s: 120, post: end === "unconfirmed_post",
        ...(end === "unknown_post" && { post_unrecorded: true as const }) };
      const outcome = join(work, kit.uk.verifyOut);
      writeDetached(work, worker);
      const marker = join(work, VERIFY_ATTEMPT);
      writeVerifyModel(work, end === "wrong_model" ? root : model, null, stamp + 1, {}, kit);
      const saved = JSON.parse(readFileSync(join(kit.dir, "verify", "out.json"), "utf8"));
      if (end === "interrupted" || end === "running") writeFileSync(marker, "");
      else writeFileSync(outcome, JSON.stringify({ ...saved, verdict: end === "passed" ? "verified" : "below_our_measure" }));
      const hits = api.archiveHits, posts = api.reports.length, from = api.seen.length;
      const before = await call(read);
      expect(before.ok).toBeTrue();
      expect(before.data).toMatchObject({ ready_to_take: false, prior_check: { dir: kit.dir, kit_id: kit.manifest.kit_id } });
      expect(before.data?.take).toBeUndefined();
      expect(before.data?.finish).toBeUndefined();
      expect(before.next).toEqual([watch(kit.dir)]);
      const human = await cmd.run(parse(argvOf(cmd, read), new Set(cmd.booleans)), { ...io, json: false });
      expect(human.text).toContain("--last");
      expect(human.text).not.toContain("download and verify");
      expect((await call(first.arguments)).error).toMatchObject({ code: "kit_busy", retry_safe: false });
      expect(readHome(s.home)).toEqual(original);
      expect(readDetached(kit)).toEqual(worker);
      expect(api.seen.slice(from).some(x => x.path.endsWith("/kit"))).toBeFalse();
      const retry = before.data?.retry_check;
      if (end !== "failed" && end !== "interrupted") {
        if (end === "running") writeDetached(work, { ...worker, pid: endedPid, start: "1" });
        expect(retry).toBeUndefined();
        expect(human.text).not.toContain("--retry-check");
        return;
      }
      expect(before.data?.prior_check?.state).toBe(end);
      expect(retry?.arguments).toMatchObject({ dir: s.kit, model, "expect-kit": k.kit_id,
        "retry-check": true, detach: true, "no-send": true });
      expect(retry!.arguments).not.toEqual(first.arguments);
      // The tool names the call alone. The line of the same step is what the shell prints.
      expect(human.text).toContain(nextLine((human.data as { retry_check: Next }).retry_check));
      const guarded = retry!.arguments;
      const nested = updateCommand({ ...deps(), platform: "linux", env: { ...deps().env, [local.DETACHED_ENV]: "1" } });
      await expect(nested.run(parse(argvOf(nested, guarded), new Set(nested.booleans)), mcp)).rejects.toMatchObject({ code: "kit_busy" });
      expect(readDetached(kit)).toEqual(worker);
      const afterNested = api.seen.length;
      for (const edit of [{ detach: false }, { model: root }, { "retry-check": false }]) {
        expect((await call({ ...guarded, ...edit })).ok).toBeFalse();
      }
      for (const edit of [{ started_ms: stamp + 1 }, { post: true }, { start: "2" }, { kit_dir: s.kit }]) {
        writeDetached(work, { ...worker, ...edit });
        expect((await call(guarded)).ok).toBeFalse();
      }
      writeDetached(work, worker);
      if (end === "failed") {
        const prior = readFileSync(outcome);
        writeFileSync(outcome, JSON.stringify(saved));
        expect((await call(guarded)).ok).toBeFalse();
        writeFileSync(outcome, prior);
      }
      expect(api.seen.slice(afterNested).some(x => x.path.endsWith("/kit"))).toBeFalse();
      try {
        const attempts = await Promise.all([call(guarded), call(guarded)]);
        const launched = attempts.filter(x => x.ok && x.data?.finish);
        expect(launched).toHaveLength(1);
        expect(launched[0]?.next).toEqual([watch(kit.dir)]);
        expect(launched[0]?.data?.finish?.arguments["no-send"]).toBeTrue();
        expect((await call(guarded)).ok).toBeFalse();
        expect(readDetached(kit)?.post).toBeFalse();
        expect((await call(read)).data?.retry_check).toBeUndefined();
        expect(readHome(s.home)).toEqual(original);
        expect(api.archiveHits).toBe(hits);
        expect(api.reports.length).toBe(posts);
        expect(api.verifies.has(id)).toBeFalse();
      } finally {
        writeFileSync(done, "");
        const current = readDetached(kit);
        for (let i = 0; i < 150 && current && detachedAlive(current); i++) await Bun.sleep(50);
      }
      expect((await call(guarded)).ok).toBeFalse();
      expect(readHome(s.home)).toEqual(original);
    }, 30_000);
  }

  test("an update started with --post is finished by its own line, and the finish sends nothing", async () => {
    const id = "run_finish_post";
    const s = await served(id);
    await updateKit(s.kit, opts(), io, deps());
    offer(id, "b");
    const folder = join(root, "model for " + id);
    mkdirSync(folder);
    const child = join(root, "finish-" + id + ".ts");
    writeFileSync(child, `console.log(JSON.stringify({ ok: true, data: { posted: false } }));`);
    const cmd = updateCommand({ ...deps(), platform: "linux", self: [process.execPath, "--no-env-file", child] });
    const shell = (args: Record<string, unknown>) => cmd.run(parse(argvOf(cmd, args), new Set(cmd.booleans)), io);
    const started = (await shell({ dir: s.home, model: folder, detach: true, post: true })).data as { finish: Next; new_kit: { dir: string } };
    expect(started.finish.arguments).not.toHaveProperty("post");
    const kit = await openKit(started.new_kit.dir, keys);
    const worker = readDetached(kit)!;
    expect(worker.post).toBeTrue();
    for (let i = 0; i < 200 && detachedAlive(worker); i++) await Bun.sleep(50);
    const work = ensureVerifyWork(kit);
    writeVerifyModel(work, folder, null, worker.started_ms, {}, kit);
    writeFileSync(join(work, kit.uk.verifyOut), readFileSync(join(kit.dir, "verify", "out.json")));
    const done = await shell(started.finish.arguments);
    expect(done.data).toMatchObject({ state: "switched", current: { kit_id: id + "_b" }, verify: { verdict: "verified", posted: false } });
    const { gain_reached } = (done.data as { verify: { gain_reached: { percent: number; in_flight: number } } }).verify;
    expect(done.text).toContain(reachedWords(gain_reached));
    expect(api.verifies.has(id)).toBeFalse();
    expect(api.reports.some(r => r.id === id)).toBeFalse();
  }, 30_000);

  for (const mode of ["shell", "MCP", "home_alias", "reviewed_MCP"]) {
    test("a guarded finish can select only the original checked update via " + mode, async () => {
      const agent = mode.endsWith("MCP");
      const id = "run_finish_" + mode;
      const s = await served(id);
      await updateKit(s.kit, opts(), io, deps());
      const entry = mode === "home_alias" ? join(root, id + "-link") : s.home;
      const link = (dest: string) => symlinkSync(dest, entry, process.platform === "win32" ? "junction" : "dir");
      if (entry !== s.home) link(s.home);
      offer(id, "b");
      const offered = api.kits.get(id)!, listing = api.runKits.get(id)!;
      const home = join(s.home, HOME_FILE);
      const original = readFileSync(home, "utf8");
      const folder = join(root, "model for " + id);
      mkdirSync(folder);
      const go = join(root, "exit-" + id);
      const child = join(root, "finish-" + id + ".ts");
      writeFileSync(child, `import { existsSync } from "node:fs";
        for (let i = 0; i < 800 && !existsSync(${JSON.stringify(go)}); i++) await Bun.sleep(50);
        console.log(JSON.stringify({ ok: true, data: { posted: false } }));`);
      const d = { ...deps(), platform: "linux", self: [process.execPath, "--no-env-file", child] };
      const cmd = updateCommand(d);
      const shell = (args: Record<string, unknown>, command = cmd) =>
        command.run(parse(argvOf(command, args), new Set(command.booleans)), io);
      const checked = mode === "reviewed_MCP"
        ? (await callTool(cmd, { dir: entry, check: true, model: folder }) as unknown as { structuredContent: { data: { take: Next }; next?: Next[] } }).structuredContent
        : undefined;
      if (checked) {
        expect(checked.next).toBeUndefined();
        expect(checked.data.take.arguments).toMatchObject({ dir: s.kit, model: folder, "no-send": true, detach: true, "expect-kit": id + "_b" });
      }
      const input = { dir: checked ? s.kit : entry, model: folder, ...(!agent || checked ? { detach: true } : {}), "no-send": true };
      const reply = agent
        ? (await callTool(cmd, checked?.data.take.arguments ?? input) as unknown as { structuredContent: { data: unknown; next: Next[] } }).structuredContent
        : await shell(input);
      const data = reply.data as { state: string; finish: Next; new_kit: { dir: string; kit_id: string } };
      const { dir, kit_id } = data.new_kit;
      const kit = await openKit(dir, keys);
      const worker = readDetached(kit)!;
      const work = ensureVerifyWork(kit);
      const startCalls = api.seen.length;
      const archives = api.archiveHits, reports = api.reports.length;
      const finish = async (args = data.finish.arguments, command = cmd) => {
        const error = await shell(args, command).catch(e => e) as CliError;
        expect(error).toBeInstanceOf(CliError);
        expect(error.next?.every(n => n.tool === "rightnow_run" ||
          (n.tool === "rightnow_kit_verify" && n.arguments.last === true && !n.arguments.post)) ?? true).toBeTrue();
        expect(error.hint ?? "").not.toMatch(/--no-verify|--post|--allow-unread-gpus/);
        expect(readFileSync(home, "utf8")).toBe(original);
        return error;
      };
      try {
        expect(data.state).toBe("verifying");
        expect(reply.next).toEqual([agent ? watch(dir, folder) : progress(dir, folder)]);
        expect(data.finish.tool).toBe("rightnow_update");
        expect(data.finish.arguments).toEqual({ ...input, "finish-update": expect.stringMatching(new RegExp("^" + kit_id + "[.][a-f0-9]{64}$")) });
        expect(data.finish.arguments).not.toHaveProperty("post");
        if ("text" in reply) expect(reply.text).toContain(nextLine(data.finish));
        for (const change of [
          { dir: checked ? s.home : s.kit }, { model }, { detach: !input.detach }, { "finish-update": kit_id + "." + "f".repeat(64) },
        ]) expect((await finish({ ...data.finish.arguments, ...change })).code).toBe("verify_not_run");
        for (const change of [
          { "finish-update": "" }, { "finish-update": "../bad" }, { model: "" }, { check: true }, { back: true },
          { post: true, "no-send": false }, { "no-verify": true }, { shared: true }, { allow_unread_gpus: true },
        ]) expect((await finish({ ...data.finish.arguments, ...change })).code).toBe("usage");
        expect(await callTool(cmd, { ...data.finish.arguments, "finish-update": null })).toMatchObject({ isError: true });
        const live = await finish();
        expect(live.code).toBe("kit_busy");
        expect(live.next).toEqual([progress(dir, folder)]);
        expect(api.seen.length).toBe(startCalls);
      } finally {
        writeFileSync(go, "");
        for (let i = 0; i < 200 && worker && detachedAlive(worker); i++) await Bun.sleep(50);
      }
      expect(detachedAlive(worker)).toBeFalse();
      // The stand-in returned without measuring. A finish alone cannot launch a second check.
      expect((await finish()).code).toBe("verify_not_run");
      expect(readDetached(kit)).toEqual(worker);
      writeVerifyModel(work, folder, null, worker.started_ms, {}, kit);
      writeFileSync(join(work, kit.uk.verifyOut), readFileSync(join(dir, "verify", "out.json")));
      const originalWorker = readFileSync(join(work, DETACH_RECORD));
      for (const change of [{ post: true }, { by: undefined }, { started_ms: worker.started_ms - 1 }, { pid: endedPid }]) {
        writeDetached(work, { ...worker, ...change });
        expect((await finish()).code).toBe("verify_not_run");
      }
      rmSync(join(work, DETACH_RECORD));
      expect((await finish()).code).toBe("verify_not_run");
      writeFileSync(join(work, DETACH_RECORD), originalWorker);
      const other = updateCommand({ ...d, session: async () => ({ ...session, creds: {
        ...session.creds, workspace: { ...session.creds.workspace, id: "other" },
      } }) });
      expect((await finish(data.finish.arguments, other)).code).toBe("verify_not_run");
      writeFileSync(join(folder, "config.json"), "{}");
      expect((await finish()).code).toBe("verify_not_run");
      rmSync(join(folder, "config.json"));
      writeFileSync(home, JSON.stringify({ ...JSON.parse(original), previous: "kit-something_else" }));
      const moved = await shell(data.finish.arguments).catch(e => e);
      expect(moved.code).toBe("verify_not_run");
      expect(readHome(s.home)?.previous).toBe("kit-something_else");
      writeFileSync(home, original);
      expect(api.seen.length).toBe(startCalls);
      const resultPath = join(work, kit.uk.verifyOut);
      const saved = readFileSync(resultPath, "utf8");
      writeFileSync(resultPath, JSON.stringify({ ...JSON.parse(saved), verdict: "below_our_measure" }));
      expect((await finish()).code).toBe("update_not_verified");
      expect(api.seen.length).toBe(startCalls);
      writeFileSync(resultPath, saved);
      if (checked) {
        const duplicate = await callTool(cmd, checked.data.take.arguments);
        expect(duplicate).toMatchObject({ isError: true, structuredContent: {
          error: { code: "kit_busy", retry_safe: false }, next: [watch(dir, folder)],
        } });
        expect(readFileSync(home, "utf8")).toBe(original);
        expect(readDetached(kit)).toEqual(worker);
      }
      // C replaced B, or the run itself is on hold. No link may be taken.
      offer(id, "c");
      const replaced = await finish();
      expect(replaced.code).toBe("verify_not_run");
      expect(replaced.next).toEqual([progress(dir, folder)]);
      expect(existsSync(join(s.home, "kit-" + id + "_c"))).toBeFalse();
      api.runKits.set(id, { ...listing, state: "locked" });
      expect((await finish()).code).toBe("kit_not_paid");
      const links = () => api.seen.slice(startCalls).filter(r => r.path === "/optimizations/" + id + "/kit").length;
      expect(links()).toBe(0);
      if (entry !== s.home) {
        // A changed link can still have the very same two slots and dates.
        api.runKits.set(id, listing);
        api.kits.set(id, offered);
        const other = join(root, id + "-other");
        mkdirSync(other);
        mkdirSync(join(other, "kit-" + id + "_a"));
        writeFileSync(join(other, HOME_FILE), original);
        const request = sessions.authed;
        const redirect = spyOn(sessions, "authed").mockImplementation(async <T>(...args: Parameters<typeof request>) => {
          const result = await request<T>(...args);
          if (args[1].path === "/optimizations/" + id) {
            renameSync(entry, entry + "-old");
            link(other);
          }
          return result;
        });
        try {
          expect((await finish()).code).toBe("verify_not_run");
          expect(links()).toBe(0);
          expect(readFileSync(join(other, HOME_FILE), "utf8")).toBe(original);
        } finally {
          redirect.mockRestore();
          renameSync(entry, entry + "-changed");
          renameSync(entry + "-old", entry);
        }
      }
      // A signed replacement under B's old ID also cannot be selected or installed.
      api.runKits.set(id, listing);
      api.kits.set(id, makeKit(id, files("below_our_measure"), { kitId: kit_id }));
      expect((await finish()).code).toBe("verify_not_run");
      expect(links()).toBe(1);
      expect(readDetached(kit)).toEqual(worker);
      api.kits.set(id, offered);
      // Access is still valid, but the result changed during the final link request.
      const request = sessions.authed;
      const rotate = spyOn(sessions, "authed").mockImplementation(async <T>(...args: Parameters<typeof request>) => {
        const result = await request<T>(...args);
        if (args[1].path.endsWith("/kit")) writeFileSync(resultPath, saved + "\n");
        return result;
      });
      try {
        expect((await finish()).code).toBe("verify_not_run");
        expect(links()).toBe(2);
        expect(readDetached(kit)).toEqual(worker);
      } finally {
        rotate.mockRestore();
      }
      writeFileSync(resultPath, saved);
      const switched = agent
        ? (await callTool(cmd, data.finish.arguments) as unknown as { structuredContent: { data: unknown } }).structuredContent
        : await cmd.run(parse(data.finish.argv.slice(1), new Set(cmd.booleans)), io);
      expect(switched.data).toMatchObject({ state: "switched", current: { dir }, previous: { dir: s.kit }, verify: { verdict: "verified", posted: false } });
      const after = readFileSync(home, "utf8");
      expect(readHome(s.home)).toMatchObject({ current: "kit-" + kit_id, previous: "kit-" + id + "_a" });
      expect(links()).toBe(3);
      expect(readDetached(kit)?.by).toBeUndefined();
      const calls = api.seen.length;
      expect(await callTool(cmd, data.finish.arguments)).toMatchObject({ isError: true });
      expect(api.seen.length).toBe(calls);
      expect(readFileSync(home, "utf8")).toBe(after);
      expect(api.archiveHits).toBe(archives);
      expect(api.reports.length).toBe(reports);
      expect(api.verifies.has(id)).toBeFalse();
      expect(JSON.stringify(api.seen.slice(startCalls))).not.toContain(String(data.finish.arguments["finish-update"]));
    }, 60_000);
  }

  for (const post of [false, true]) {
    test("following update progress stays local when a newer kit appears, original reporting " + post, async () => {
      const id = "run_progress_" + Number(post);
      const s = await served(id);
      await updateKit(s.kit, opts(), io, deps());
      offer(id, "b");
      const { kit_dir: dir } = await pullKit({ session, id, dir: s.home, keys });
      const checked = await openKit(dir, keys);
      const worker = { pid: process.pid, start: processStart(process.pid), started_ms: Date.now() - 60_000,
        limit_s: 600, post, kit_dir: dir, by: "update" as const };
      const work = ensureVerifyWork(checked);
      writeDetached(work, worker);
      const original = readHome(s.home);
      const command = updateCommand(deps());
      const input = { dir: s.home, model, "no-send": true, detach: true };
      const shell = await command.run(parse(argvOf(command, input), new Set(command.booleans)), io);
      const agent = await callTool(command, input);
      expect(shell.next).toEqual([progress(dir)]);
      expect(shell.text).not.toContain("rightnow update ");
      expect(agent).toMatchObject({ isError: false, structuredContent: {
        data: { state: "verifying", new_kit: { dir }, serve: [] }, next: [watch(dir)],
      } });
      offer(id, "c");
      const requests = api.seen.length, archives = api.archiveHits, reports = api.reports.length;
      const verify = KIT_COMMANDS.find(c => c.words[1] === "verify")!;
      const open = local.openKit, peek = local.peekKit;
      const opened = spyOn(local, "openKit").mockImplementation(path => open(path, keys));
      const peeked = spyOn(local, "peekKit").mockImplementation(path => peek(path, keys));
      try {
        let step = shell.next![0]!;
        for (let i = 0; i < 24; i++) {
          expect(step).toMatchObject(watch(dir));
          const result = i % 2
            ? (await callTool(verify, step.arguments) as unknown as { structuredContent: { data: unknown; next: Next[] } }).structuredContent
            : await verify.run(parse(argvOf(verify, step.arguments), new Set(verify.booleans)), io);
          expect(result.data).toMatchObject({ state: "running", post, kit_dir: dir, run_id: id });
          expect(result.data).not.toHaveProperty("posted");
          expect(result.next).toEqual([i % 2 ? watch(dir) : progress(dir)]);
          step = result.next![0]!;
        }
      } finally {
        opened.mockRestore();
        peeked.mockRestore();
        writeDetached(work, { ...worker, pid: endedPid, start: null });
      }
      expect([api.seen.length, api.archiveHits, api.reports.length]).toEqual([requests, archives, reports]);
      expect(api.verifies.has(id)).toBeFalse();
      expect(existsSync(join(s.home, "kit-" + id + "_c"))).toBeFalse();
      expect(readHome(s.home)).toEqual(original);
    });
  }

  test("with no model folder given, the same update after a background verify that ended with an error runs as it is: no --model, no placeholder", async () => {
    const s = await served("run_upd23");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd23", "b");
    await pullKit({ session, id: "run_upd23", dir: s.home, keys });
    // Its verify, started by the update, ended on its own read of the GPUs. Neither --model nor MODEL was given.
    const work = ensureVerifyWork("run_upd23_b");
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: false, error: { code: "gpu_unread" } }) + "\n");
    writeDetached(work, { pid: endedPid, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: false, kit_dir: join(s.home, "kit-run_upd23_b"), by: "update" });
    const bare = { ...deps(), env: { PATH: process.env.PATH, HOME: root } };
    const e = (await updateKit(s.home, opts({ verify: true }), mcp, bare).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["gpu_unread", "machine"]);
    // Its own read may have been of GPUs the visible devices name and none read here matched: the words say both causes.
    expect(e.message).toContain("nvidia-smi, amd-smi or rocm-smi gave nothing");
    expect(e.message).toContain("CUDA_VISIBLE_DEVICES or HIP_VISIBLE_DEVICES");
    expect(e.next).toEqual([{ argv: ["rightnow", "update", s.home, "--no-send", "--json"], tool: "rightnow_update", arguments: { dir: s.home, "no-send": true } }]);
    expect(e.hint).toContain(`The same update starts a new verify: rightnow update ${pathWord(s.home)} --no-send.`);
    expect(e.hint).toContain(`start it anyway: rightnow update ${pathWord(s.home)} --no-send --allow-unread-gpus`);
    expect(e.hint).not.toContain("MODEL_DIR");
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd23_a", previous: null });
    expect(local.liveDetached("run_upd23_b")).toBeNull();
  });

  test("the first call starts it and switches nothing; a call while it runs starts no other; how it ended is read once, and only its own result", async () => {
    const s = await served("run_upd21");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd21", "b");
    // A stand-in for the CLI the verify runs as in the background: it prints the arguments it was given, and ends.
    const child = join(root, "argv-child.ts");
    writeFileSync(child, "console.log(JSON.stringify({ argv: process.argv.slice(2) }));\n");
    const d = { ...deps(), platform: "linux", self: ["bun", child] };
    const kitB = join(s.home, "kit-run_upd21_b");
    const work = ensureVerifyWork("run_upd21_b");
    // The new kit pulled by hand, as a person may have: the update finds it in place.
    await pullKit({ session, id: "run_upd21", dir: s.home, keys });
    const checkedB = await openKit(kitB, keys);
    const verifyOut = checkedB.uk.verifyOut;
    const kept = JSON.parse(readFileSync(join(kitB, "verify", "out.json"), "utf8"));
    const record = () => readDetached(checkedB);
    /** Until the stand-in started for the record now in place printed its arguments and ended. */
    const stood = async (): Promise<string[]> => {
      let out = "";
      for (let i = 0; i < 100 && !(out.includes("argv") && !detachedAlive(record()!)); i++) {
        await Bun.sleep(100);
        out = existsSync(join(work, DETACH_OUT)) ? readFileSync(join(work, DETACH_OUT), "utf8") : "";
      }
      expect(detachedAlive(record()!)).toBe(false);
      return JSON.parse(out).argv;
    };
    // A pid no process has now, for a verify that ended.
    const ended = (o: Partial<Detached> = {}): Detached => ({ pid: endedPid, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: false, kit_dir: kitB, by: "update", ...o });
    // A result kept from before any verify here started (two minutes ago).
    const older = () => utimesSync(join(work, verifyOut), new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
    const endWith = (r: Detached, lines: unknown[]) => {
      for (const f of [DETACH_RECORD, DETACH_OUT]) rmSync(join(work, f), { force: true });
      writeFileSync(join(work, DETACH_OUT), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
      writeDetached(work, r);
    };

    // A verified result kept from a verify run another way: the update never takes it.
    writeVerifyModel(work, model, null, Date.now() - 150_000, {}, checkedB);
    copyFileSync(join(kitB, "verify", "out.json"), join(work, verifyOut));
    older();

    const u = await updateKit(s.home, opts({ verify: true, post: true }), mcp, d);
    expect(u).toMatchObject({ state: "verifying", current: { kit_id: "run_upd21_a" }, new_kit: { kit_id: "run_upd21_b", dir: kitB }, verify: null });
    // Where its verify is, as kit verify --last says it: just started, so checking, at 0 s, with its own limit.
    expect(record()).toMatchObject({ by: "update", kit_dir: kitB });
    expect({ phase: u.phase, seconds: u.seconds, limit_s: u.limit_s }).toEqual({ phase: "checking", seconds: 0, limit_s: record()!.limit_s });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd21_a", previous: null });
    expect(updateNext(u)).toEqual([progress(kitB)]);
    expect(u).not.toHaveProperty("human");
    const text = updateText(u, true);
    expect(text).toContain("Nothing was switched: kit run_upd21_a stays in use.");
    expect(text).toContain("review the result");
    expect(text).toContain(`rightnow kit verify ${pathWord(kitB)} --model ${pathWord(model)} --last`);
    expect(text).not.toMatch(/[;â€“â€”`]/);
    // The verify it started is kit verify's own, of the new kit, with the person's --post, and its record is the update's.
    expect(record()).toMatchObject({ by: "update", post: true });
    expect(await stood()).toEqual(["kit", "verify", kitB, "--model", model, "--json", "--post"]);

    // It ended with no answer and no result of its own: that is said once, and nothing switches.
    const first = record()!;
    expect(existsSync(join(work, VERIFY_ATTEMPT))).toBe(true);
    const e = (await updateKit(s.home, opts({ verify: true }), mcp, d).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["kit_step_stopped", "machine"]);
    expect(e.message).toBe("The new kit's verify that ran in the background ended: A program of the kit was stopped before it finished. Nothing of it was read or sent.");
    expect(e.hint).toContain(`Nothing was switched: kit run_upd21_a stays in use. Its output: ${join(work, DETACH_OUT)}.`);
    // A new verification follows the current call's reporting choice.
    expect(e.hint).toContain(`The same update starts a new verify: rightnow update ${pathWord(s.home)} --model ${pathWord(model)} --no-send.`);
    expect(e.next).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--no-send", "--json"], tool: "rightnow_update", arguments: { dir: s.home, model, "no-send": true } }]);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd21_a", previous: null });
    expect(record()).toEqual({ ...first, by: undefined });
    expect(record()!.by).toBeUndefined();

    // Called again, it starts a new verify: an error that ended one never sticks.
    const restarted = await updateKit(s.home, opts({ verify: true, post: true }), mcp, d);
    expect(restarted.state).toBe("verifying");
    expect(record()).toMatchObject({ by: "update", post: true });
    expect(record()!.started_ms).toBeGreaterThan(first.started_ms);
    await stood();

    // Called again while one runs: still verifying, and no other verify starts.
    const running = { pid: process.pid, start: processStart(process.pid), started_ms: Date.now() - 254_600, limit_s: 600, post: true, kit_dir: kitB, by: "update" as const };
    writeDetached(work, running);
    // The read can cross a second boundary. Check the nearest second within
    // the actual read window, then require the terminal to show that number.
    const elapsed = () => Math.round((Date.now() - running.started_ms) / 1000);
    const before = elapsed();
    const still = await updateKit(s.home, opts({ verify: true }), mcp, d);
    const after = elapsed();
    expect(still).toMatchObject({ state: "verifying", new_kit: { kit_id: "run_upd21_b" }, phase: "checking", limit_s: 600 });
    expect(Number.isInteger(still.seconds)).toBe(true);
    expect(still.seconds).toBeGreaterThanOrEqual(before);
    expect(still.seconds).toBeLessThanOrEqual(after);
    expect(updateText(still, true)).toContain(`rightnow kit verify ${pathWord(kitB)} --model ${pathWord(model)} --last (it has run ${still.seconds} s)`);
    // A later --no-send leaves the existing worker's choice intact. Reading status
    // takes no further action and never proves the report was received.
    const cmd = updateCommand(d);
    const pending = await cmd.run(parse(["update", s.home, "--model", model, "--detach", "--no-send"], new Set(cmd.booleans)), io);
    expect(pending.text).toContain("This verification was set to send its report to the run.");
    expect(pending.text).toContain("--no-send cannot change that choice");
    expect(pending.data).not.toHaveProperty("reportChoice");
    expect(pending.next).toEqual([progress(kitB)]);
    const status = await verifyKit(kitB, { model, last: true, post: false }, io, d);
    expect(status.data).toMatchObject({ state: "running", post: true });
    expect(status.data).not.toHaveProperty("posted");
    expect(status.text).toContain("Delivery is unconfirmed.");
    expect(status.next?.map(n => n.arguments)).toEqual([{ dir: kitB, model, last: true }]);
    expect(record()).toEqual(running);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd21_a", previous: null });

    // Its own read of the GPUs failed: that error, once, with the line that starts it anyway for the person's yes. That
    // flag is never in next.
    endWith(ended(), [{ ok: false, error: { code: "gpu_unread" } }]);
    const unread = (await updateKit(s.home, opts({ verify: true }), mcp, d).catch((x) => x)) as CliError;
    expect([unread.code, unread.exit]).toEqual(["gpu_unread", "machine"]);
    expect(unread.hint).toContain(`If no engine serves on these GPUs, start it anyway: rightnow update ${pathWord(s.home)} --model ${pathWord(model)} --no-send --allow-unread-gpus`);
    expect(unread.next).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--no-send", "--json"], tool: "rightnow_update", arguments: { dir: s.home, model, "no-send": true } }]);
    expect(unread.hint).not.toMatch(/[;â€“â€”`]/);

    // It ended below our measure, a result it wrote: nothing switches, once. The next call measures again, and never
    // takes that result.
    endWith(ended(), [{ ok: true, data: { verdict: null, posted: false } }]);
    writeFileSync(join(work, verifyOut), JSON.stringify({ ...kept, verdict: "below_our_measure" }));
    // The child here only prints argv. Simulate runStep's clean exit after it writes a real result.
    writeVerifyModel(work, model, null, Date.now() - 5000, {}, checkedB);
    rmSync(join(work, VERIFY_ATTEMPT));
    expect(await refused(updateKit(s.home, opts({ verify: true }), mcp, d))).toEqual({ code: "update_not_verified", exit: "failed" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd21_a", previous: null });
    expect(record()!.by).toBeUndefined();
    older();
    expect((await updateKit(s.home, opts({ verify: true }), mcp, d)).state).toBe("verifying");
    expect(record()!.by).toBe("update");
    await stood();
    // A stand-in that ended without writing: the result kept from before it started is not its own.
    expect((await refused(updateKit(s.home, opts({ verify: true }), mcp, d))).code).toBe("kit_step_stopped");

    // It ended verified, started with --post, and its send failed: the switch says so, and next sends the kept numbers.
    endWith(ended({ post: true }), [{ ok: false, error: { code: "network", data: { cause: "dns" } } }]);
    copyFileSync(join(kitB, "verify", "out.json"), join(work, verifyOut));
    writeVerifyModel(work, model, null, Date.now() - 5000, {}, checkedB);
    rmSync(join(work, VERIFY_ATTEMPT)); // The measurement completed before the separate send failed.
    const done = await updateKit(s.home, opts({ verify: true }), mcp, d);
    expect(done).toMatchObject({ state: "switched", current: { kit_id: "run_upd21_b" }, previous: { kit_id: "run_upd21_a" }, verify: { verdict: "verified", posted: false, post_failed: true }, warm: "no_warm_step" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd21_b", previous: "kit-run_upd21_a" });
    const digest = done.verify!.sha256!;
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(updateNext(done)).toEqual([{ argv: ["rightnow", "kit", "verify", kitB, "--model", model, "--last", "--post", "--report-sha256", digest, "--json"], tool: "rightnow_kit_verify", arguments: { dir: kitB, model, last: true, post: true, "report-sha256": digest } }]);
    const sent = updateText(done, true);
    expect(sent).toContain(`Sending the numbers failed. To try again without measuring again, run rightnow kit verify ${pathWord(kitB)} --model ${pathWord(model)} --last --post --report-sha256 ${digest}`);
    expect(sent).not.toMatch(/[;â€“â€”`]/);
    expect(api.verifies.has("run_upd21")).toBe(false);
  }, 60_000);

  test("resuming with another MODEL never sends the saved result or switches to the new kit", async () => {
    const run = "run_upd_model";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, deps());
    offer(run, "b");
    const kit = await pullKit({ session, id: run, dir: s.home, keys });
    const opened = await openKit(kit.kit_dir, keys);
    const work = ensureVerifyWork(kit.kit_id);
    const first = join(root, "first weights");
    const second = join(root, "other weights");
    for (const path of [first, second]) {
      mkdirSync(path);
      writeFileSync(join(path, "model.safetensors"), Buffer.alloc(64, 1));
    }
    writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: kit.kit_dir, by: "update" });
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { verdict: null, posted: false } }) + "\n");
    copyFileSync(join(kit.kit_dir, "verify", "out.json"), join(work, opened.uk.verifyOut));
    // As runStep writes it: the model record when the measuring began, before its result.
    writeVerifyModel(work, first, null, Date.now() - 60_000);
    const d = { ...deps(), platform: "linux", env: { ...deps().env, MODEL: second } };
    const post = () => api.seen.filter(x => x.method === "POST" && x.path === "/optimizations/" + run + "/verify").length;
    for (const params of [{ post: true }, { model: second }, { noSend: true, detach: true }]) {
      const result = await updateKit(s.home, opts({ verify: true, ...params }), params.detach ? io : mcp, d)
        .then(u => ({ state: u.state }), (e: CliError) => ({ code: e.code, reason: e.data?.reason }));
      expect({ result, posts: post(), home: readHome(s.home)?.current }).toEqual({
        result: { code: "verify_not_run", reason: "other_model" }, posts: 0, home: "kit-" + run + "_a",
      });
      expect(readDetached(kit.kit_id)?.by).toBe("update");
    }
    const moved = { ...d, env: { ...d.env, RIGHTNOW_MODEL_DIR: second, MODEL: first } };
    await expect(updateKit(s.home, opts({ verify: true, post: true }), mcp, moved))
      .rejects.toMatchObject({ code: "verify_not_run", data: { reason: "other_model" } });
    const bare = { ...d, env: { HOME: root } };
    await expect(updateKit(s.home, opts({ verify: true, post: true }), mcp, bare)).rejects.toMatchObject({ code: "model_folder_missing" });
    expect(post()).toBe(0);
    expect(readHome(s.home)?.current).toBe("kit-" + run + "_a");
    // The caller can still name the measured folder explicitly, ahead of both settings, without measuring or posting again.
    const done = await updateKit(s.home, opts({ verify: true, model: first, noSend: true }), mcp, moved);
    expect(done.state).toBe("switched");
    expect(done.serve.slice(-2)).toEqual(["--model", first]);
    expect(done.verify?.posted).toBe(false);
    expect(post()).toBe(0);
    expect(readDetached(kit.kit_id)?.by).toBeUndefined();
  });

  test("a cached snapshot stays in the update result and recovery lines without exposing another model", async () => {
    const run = "run_upd_cache";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, deps());
    offer(run, "b");
    const revision = "a".repeat(40);
    const cache = join(root, "test cache");
    const snapshot = join(cache, "models--example--weights", "snapshots", revision);
    mkdirSync(snapshot, { recursive: true });
    writeFileSync(join(snapshot, "config.json"), "{}");
    const filesB = files();
    const manifest = filesB.find(f => f.path === "manifest.json")!;
    const meta = JSON.parse(manifest.data.toString());
    meta.fit.model = { repo: "example/weights", revision };
    manifest.data = Buffer.from(JSON.stringify(meta));
    filesB.find(f => f.path === "verify/out.json")!.data = Buffer.from(JSON.stringify(measured(sha(manifest.data))));
    api.kits.set(run, makeKit(run, filesB, { kitId: run + "_b" }));
    const kit = await pullKit({ session, id: run, dir: s.home, keys });
    const opened = await openKit(kit.kit_dir, keys);
    const work = ensureVerifyWork(kit.kit_id);
    writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: true, kit_dir: kit.kit_dir, by: "update" });
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: false, error: { code: "network", data: { cause: "dns" } } }) + "\n");
    copyFileSync(join(kit.kit_dir, "verify", "out.json"), join(work, opened.uk.verifyOut));
    // As runStep writes it: the model record when the measuring began, before its result.
    writeVerifyModel(work, snapshot, null, Date.now() - 60_000);
    const d = { ...deps(), platform: "linux", env: { HOME: root, HF_HUB_CACHE: cache } };
    const wrong = join(cache, "models--example--weights", "snapshots", "b".repeat(40));
    mkdirSync(wrong, { recursive: true });
    writeFileSync(join(wrong, "config.json"), "{}");
    const before = readFileSync(join(s.home, HOME_FILE), "utf8");
    await expect(updateKit(s.home, opts({ model: wrong, verify: false, noSend: true }), io, d))
      .rejects.toMatchObject({ code: "model_revision_differs", data: { revision } });
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
    const result = await updateKit(s.home, opts({ verify: true }), mcp, d);
    expect(result.state).toBe("switched");
    expect(result.serve_env).toBeUndefined();
    expect(result.serve.slice(-2)).toEqual(["--model", snapshot]);
    expect(updateNext(result)[0]?.arguments).toMatchObject({ dir: kit.kit_dir, model: snapshot, last: true, post: true });
    expect(updateText(result, true)).not.toContain("set RIGHTNOW_MODEL_DIR");
    expect(updateText(result, true)).toContain("--model " + pathWord(snapshot) + " --last");
    expect(api.verifies.has(run)).toBe(false);
  });

  // Use a different real home and verification cache per scenario. A failed
  // recovery must not leave the next test with a partially changed selection.
  async function restartHome(run: string) {
    const s = await served(run);
    await updateKit(s.kit, opts(), io, deps());
    const a = join(root, run + " managed a"), b = join(root, run + " managed b");
    for (const path of [a, b]) {
      mkdirSync(path);
      writeFileSync(join(path, "config.json"), '{"value":1}');
    }
    const d = { ...deps(), platform: "linux" };
    const line = (folder: string, name: "serve" | "rollback" = "serve") =>
      serverKit(name, s.home, { model: folder, io }, d);
    const text = () => readFileSync(join(s.home, HOME_FILE), "utf8");
    const take = async (tag: string, folder: string, from = s.home) => {
      offer(run, tag);
      const kit = await pullKit({ session, id: run, dir: s.home, keys });
      const work = ensureVerifyWork(kit.kit_id);
      const opened = await openKit(kit.kit_dir, keys);
      writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
        limit_s: 600, post: false, kit_dir: kit.kit_dir, by: "update" });
      writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { posted: false } }) + "\n");
      writeVerifyModel(work, folder, null, Date.now() - 5000);
      copyFileSync(join(kit.kit_dir, "verify", "out.json"), join(work, opened.uk.verifyOut));
      const changed = await updateKit(from, opts({ verify: true, model: folder, noSend: true }), mcp, d);
      expect(changed.state).toBe("switched");
      expect(changed.current.dir).toBe(kit.kit_dir);
      expect(text()).not.toContain("managed ");
      return { work, dir: kit.kit_dir };
    };
    // A home with no verified selection still accepts the explicit folder.
    expect((await line(a)).data).toMatchObject({ ran: false, env: { MODEL: a } });
    const second = await take("b", b);
    const mismatch = { code: "verify_not_run", data: { reason: "other_model" } };
    return { s, a, b, d, line, text, take, second, mismatch };
  }

  test("a verified home keeps its model on a later restart and an empty cache", async () => {
    const { s, a, b, d, line, text, second, mismatch } = await restartHome("run_upd_restart");
    // A moved model with the same layout is uncertain. A restart does not switch the selection.
    const originalHome = text();
    expect((await line(a)).data).toMatchObject({ ran: false, model_status: "unconfirmed" });
    expect((await serverKit("serve", second.dir, { io }, { ...d, env: { MODEL: a } })).data)
      .toMatchObject({ ran: false, model_status: "unconfirmed" });
    expect(text()).toBe(originalHome);
    const homeFile = join(s.home, HOME_FILE);
    const selection = JSON.parse(originalHome);
    for (const ref of ["unreadable", { ...selection.current_model_ref, newer: true }]) {
      writeFileSync(homeFile, JSON.stringify({ ...selection, current_model_ref: ref }));
      for (const dir of [s.home, second.dir]) {
        const preview = await serverKit("serve", dir, { model: b, io }, d);
        expect((preview.data as Partial<ModelNotice>).model_status).toBe(typeof ref === "string" ? "unconfirmed" : undefined);
      }
    }
    writeFileSync(homeFile, originalHome);
    writeFileSync(join(a, "config.json"), '{"value":3}');
    await expect(line(a)).rejects.toMatchObject(mismatch);
    await expect(serverKit("serve", second.dir, { model: a, io }, d)).rejects.toMatchObject(mismatch);
    expect((await serverKit("serve", second.dir, { model: b, io }, d)).data).toMatchObject({ ran: false, kit_dir: second.dir });
    await expect(serverKit("serve", s.home, { io }, { ...d, env: { MODEL: a } })).rejects.toMatchObject(mismatch);
    const beforeCheck = text();
    const checked = await updateKit(s.home, opts({ model: a, check: true }), io, d);
    expect(checked).toMatchObject({ state: "up_to_date", model_status: "different", serve: [] });
    expect(checked.verify_line).toContain("kit verify");
    expect(checked.verify_line).not.toContain("--post");
    expect(updateText(checked, true)).toContain("differs");
    expect(text()).toBe(beforeCheck);
    expect((await line(a, "rollback")).data).toMatchObject({ ran: false, kit_dir: second.dir });
    // A later check in a different folder does not retarget a process manager.
    writeVerifyModel(second.work, a);
    await expect(line(a)).rejects.toMatchObject(mismatch);
    const before = { XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA };
    try {
      process.env.XDG_CACHE_HOME = process.env.LOCALAPPDATA = join(root, "other-cache");
      expect((await line(b)).data).toMatchObject({ ran: false, kit_dir: second.dir, env: { MODEL: b } });
      await expect(line(a)).rejects.toMatchObject(mismatch);
    } finally {
      Object.assign(process.env, before);
    }
  });

  test("a verified home needs the original folder and a passing check to switch back", async () => {
    const { s, a, b, d, line, text, take, second, mismatch } = await restartHome("run_upd_recheck");
    writeFileSync(join(a, "config.json"), '{"value":3}');
    writeVerifyModel(second.work, a);
    const third = await take("c", a);
    await expect(serverKit("serve", second.dir, { model: a, io }, d)).rejects.toMatchObject(mismatch);
    expect((await serverKit("serve", second.dir, { model: b, io }, d)).data).toMatchObject({ ran: false, kit_dir: second.dir });
    const prior = text();
    // Recheck the current kit with the same model. Its previous pass cannot authorize a failed replacement.
    const opened = await openKit(third.dir, keys);
    const saved = join(third.work, opened.uk.verifyOut);
    const pass = readFileSync(saved);
    writeVerifyModel(third.work, a, modelListPaths(opened), Date.now() - 1000);
    writeFileSync(saved, JSON.stringify({ ...JSON.parse(pass.toString()), verdict: "failed" }));
    const select = (dir: string, check = false) => updateKit(dir, opts({ model: a, verify: true, check, noSend: true }), mcp, d);
    expect(await select(s.home, true)).toMatchObject({ serve: [], model_status: "unconfirmed" });
    expect((await line(a, "rollback")).data).toMatchObject({ ran: false, kit_dir: third.dir, env: { MODEL: a } });
    await expect(updateKit(s.home, opts({ back: true, model: a }), io, d)).rejects.toMatchObject(mismatch);
    expect(text()).toBe(prior);
    // The kit before served with folder b, and its newest verify measured folder a: it no longer binds b, so nothing
    // is switched back until its own verify passes on b again.
    await expect(updateKit(s.home, opts({ back: true, model: b }), io, d)).rejects.toMatchObject({ code: "start_refused", data: { reason: "other_folder" } });
    expect(text()).toBe(prior);
    await passed(second.dir, b);
    expect((await updateKit(s.home, opts({ back: true, model: b }), io, d)).current.dir).toBe(second.dir);
    await expect(line(a)).rejects.toMatchObject(mismatch);
    expect((await line(b)).data).toMatchObject({ ran: false, kit_dir: second.dir });
    // The explicit previous child is still a switch. A failed or incomplete check must keep both slots.
    const stable = text();
    await expect(select(third.dir)).rejects.toMatchObject({ code: "update_not_verified" });
    const alias = join(s.home, "previous kit");
    symlinkSync(third.dir, alias, process.platform === "win32" ? "junction" : "dir");
    expect((await select(alias, true)).serve).toEqual([]);
    await expect(select(alias)).rejects.toMatchObject({ code: "update_not_verified" });
    expect(text()).toBe(stable);
    const pending = join(third.work, VERIFY_ATTEMPT);
    writeFileSync(pending, "pending");
    writeFileSync(saved, pass);
    await expect(select(third.dir)).rejects.toMatchObject({ code: "verify_not_run" });
    expect(text()).toBe(stable);
    rmSync(pending);
    await expect(select(third.dir)).rejects.toMatchObject({ code: "kit_not_newest", retry: false });
    expect(text()).toBe(stable);
    const changed = await updateKit(s.home, opts({ back: true, model: a, verify: true, noSend: true }), io, d);
    expect(changed.state).toBe("switched_back");
    expect(changed.current.dir).toBe(third.dir);
    expect(changed.previous?.dir).toBe(second.dir);
    expect(readHome(s.home)?.previous_model_ref).toEqual(JSON.parse(stable).current_model_ref);
    expect((await updateKit(s.home, opts({ back: true, model: b, noSend: true }), io, d)).current.dir).toBe(second.dir);
    expect((await line(b)).data).toMatchObject({ ran: false, kit_dir: second.dir, env: { MODEL: b } });
  });

  test("a verified home preserves both selections when an interrupted child is replayed", async () => {
    const run = "run_upd_replay";
    const { s, a, b, d, line, text, take, second, mismatch } = await restartHome(run);
    writeFileSync(join(a, "config.json"), '{"value":3}');
    const third = await take("c", a);
    await passed(second.dir, b);
    expect((await updateKit(s.home, opts({ back: true, model: b }), io, d)).current.dir).toBe(second.dir);
    const stable = text();
    const pending = join(third.work, VERIFY_ATTEMPT);
    // A saved command still names the interrupted child. A newer kit must preserve the active slot.
    writeFileSync(pending, "pending");
    const newest = await take("e", a, third.dir);
    // Replay an older folder after the newest kit was already selected.
    // This must leave the return to B and both model references intact.
    // Give the last switch a distinct time even when a replay completes in the same second.
    writeFileSync(join(s.home, HOME_FILE), JSON.stringify({ ...readHome(s.home), switched_utc: "2020-01-01T00:00:00Z" }));
    const beforeReplay = readHome(s.home)!;
    const replay = await updateKit(third.dir, opts({ model: a, noSend: true }), io, d);
    expect(replay.state).toBe("up_to_date");
    expect(replay.verify).toBeNull();
    expect(replay.current.dir).toBe(newest.dir);
    expect(replay.previous?.dir).toBe(second.dir);
    expect(readHome(s.home)).toEqual(beforeReplay);
    // A different MODEL in the next shell must not silently retarget a refresh.
    await expect(updateKit(third.dir, opts({ verify: true, noSend: true }), mcp,
      { ...d, env: { ...d.env, MODEL: b } })).rejects.toMatchObject(mismatch);
    // A copied --model can point to another folder of the same revision.
    // The old child cannot select it for the current kit, even when a check finished there.
    const alternate = join(root, "other managed copy");
    mkdirSync(alternate);
    copyFileSync(join(a, "config.json"), join(alternate, "config.json"));
    const oldArgs = { dir: third.dir, model: alternate, detach: true, "no-send": true };
    for (const caller of [io, mcp]) {
      const error = await updateKit(third.dir, opts({ model: alternate, verify: true, noSend: true }), caller, d)
        .catch(e => e) as CliError;
      expect(error).toMatchObject(mismatch);
      expect(error.hint).toContain(q(newest.dir));
      expect(error.hint).not.toContain("run update again");
      expect(error.next?.[0]?.arguments).toMatchObject({ dir: newest.dir, model: alternate });
      expect(readHome(s.home)).toEqual(beforeReplay);
    }
    const refresh = () => updateKit(third.dir, opts({ model: a, verify: true, detach: true, noSend: true }), mcp, d);
    const running = { pid: process.pid, start: processStart(process.pid), started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: newest.dir, by: "update" as const };
    writeDetached(newest.work, running);
    const active = await refresh();
    expect(active).toMatchObject({ state: "verifying", current: { dir: newest.dir }, previous: { dir: second.dir } });
    expect(updateText(active, true, true, true)).toContain("The home still selects kit " + active.current.kit_id);
    const retry = { dir: third.dir, model: a, detach: true, "no-send": true };
    expect(updateNext(active, { detach: true, json: true, noSend: true })).toEqual([progress(newest.dir, a)]);
    // The initiating child stays the retry target. Only the checked folder appears in the local poll.
    const command = updateCommand(d);
    const poll = await command.run(parse(argvOf(command, retry), new Set(command.booleans)), io);
    expect(poll.data).toMatchObject({ state: "verifying", current: { dir: newest.dir }, previous: { dir: second.dir }, serve: [] });
    expect(poll.next).toEqual([progress(newest.dir, a)]);
    expect(poll.text).not.toContain("kit serve");
    const agent = await callTool(command, retry);
    expect(agent).toMatchObject({ isError: false, structuredContent: {
      data: { state: "verifying", serve: [] }, next: [watch(newest.dir, a)],
    } });
    expect(JSON.stringify(agent)).not.toContain("serve_env");
    // No result from this attempt. Keep the old child as the retry target, never as a rollback slot.
    const ended = { ...running, pid: 2 ** 22 + 4000, start: null };
    writeDetached(newest.work, ended);
    writeFileSync(join(newest.work, VERIFY_ATTEMPT), String(ended.started_ms));
    writeFileSync(join(newest.work, DETACH_OUT), JSON.stringify({ event: "started", step: "verify" }) + "\n");
    const interrupted = await refresh().catch(e => e) as CliError;
    expect(interrupted.code).toBe("kit_step_stopped");
    expect(interrupted.next?.[0]?.arguments).toEqual(retry);
    expect(readHome(s.home)).toEqual(beforeReplay);
    const inspect = await command.run(parse(["update", s.home, "--check", "--model", a], new Set(command.booleans)), { ...io, json: false });
    expect(inspect.text).toContain("The home still names kit " + active.current.kit_id);
    expect(inspect.text).toContain("kit " + run + "_b as the previous selection");
    expect(readHome(s.home)).toEqual(beforeReplay);
    rmSync(join(newest.work, VERIFY_ATTEMPT));
    writeDetached(newest.work, ended);
    writeFileSync(join(newest.work, DETACH_OUT), JSON.stringify({ ok: true, data: { posted: false } }) + "\n");
    expect(await callTool(command, oldArgs)).toMatchObject({
      isError: true, structuredContent: { error: { ...mismatch, exit: 5 } },
    });
    expect(readDetached(active.current.kit_id)?.by).toBe("update");
    expect(readHome(s.home)).toEqual(beforeReplay);
    const completed = await refresh();
    expect(completed).toMatchObject({ state: "up_to_date", verify: { verdict: "verified", posted: false },
      current: { dir: newest.dir }, previous: { dir: second.dir } });
    expect(updateText(completed, true, true, true)).not.toContain("No new verification ran");
    expect(updateNext(completed)).toEqual([]);
    expect(readHome(s.home)).toEqual(beforeReplay);
    expect(readHome(s.home)?.previous).toBe("kit-" + run + "_b");
    expect(readHome(s.home)?.previous_model_ref).toEqual(JSON.parse(stable).current_model_ref);
    expect((await updateKit(s.home, opts({ back: true, model: b, noSend: true }), io, d)).current.dir).toBe(second.dir);
    expect((await line(b)).data).toMatchObject({ ran: false, kit_dir: second.dir, env: { MODEL: b } });
    writeFileSync(join(b, "config.json"), '{"value":2}');
    await expect(line(b)).rejects.toMatchObject(mismatch);
    expect((await line(b, "rollback")).data).toMatchObject({ ran: false, kit_dir: second.dir });
  });

  test("a verified home with incomplete model references never switches to an unchecked folder", async () => {
    const run = "run_upd_history";
    const { s, a, b, d, line, text, second, mismatch } = await restartHome(run);
    writeFileSync(join(a, "config.json"), '{"value":3}');
    writeFileSync(join(b, "config.json"), '{"value":2}');
    // A newer kit is switched to only on its own verify on the folder: none yet, so nothing switches.
    offer(run, "d");
    await expect(updateKit(s.home, opts({ model: a }), io, d)).rejects.toMatchObject({ code: "start_refused", data: { reason: "not_verified" } });
    // Once it passed there, --no-verify takes it. Only the slot switched without a new verify is unbound in the home,
    // and a later --back must still respect the prior selection.
    await passed(join(s.home, "kit-" + run + "_d"), a);
    expect((await updateKit(s.home, opts({ model: a }), io, d)).verify).toBeNull();
    expect((await line(a)).data).toMatchObject({ ran: false, env: { MODEL: a } });
    await expect(updateKit(s.home, opts({ back: true, model: b }), io, d)).rejects.toMatchObject(mismatch);
    expect(api.verifies.has(run)).toBe(false);
    expect(text()).not.toContain("managed ");
    const original = JSON.parse(text());
    for (const ref of [null, "", "unexpected", "0".repeat(63), {}, []]) {
      writeFileSync(join(s.home, HOME_FILE), JSON.stringify({ ...original, previous_model_ref: ref }));
      expect(() => readHome(s.home)).toThrow();
      await expect(updateKit(s.home, opts({ back: true, model: b }), io, d)).rejects.toMatchObject({ code: "kit_home_invalid" });
      await expect(updateKit(second.dir, opts({ model: a }), io, d)).rejects.toMatchObject({ code: "kit_home_invalid" });
      expect((await serverKit("serve", second.dir, { model: a, io }, d)).data).toMatchObject({ model_status: "unconfirmed" });
    }
  });

  for (const history of ["report", "torn", "both", "legacy", "none"]) test(`standalone serve of a stock kit with incomplete model history (${history})`, async () => {
    const run = "run_history_" + history;
    const home = join(root, run);
    const folder = join(root, run + " model");
    mkdirSync(folder);
    const shard = join(folder, "model.safetensors");
    writeFileSync(shard, "abcd");
    // A stock kit holds no kernel of ours: it serves as before, a warning and the signed list's check where it has one.
    const entries = files("verified", false, false);
    const listed = history !== "legacy";
    if (listed) entries.push({
      path: "verify/weights.json", data: Buffer.from(JSON.stringify({
        files: [{ path: "model.safetensors", bytes: 4, sha256: sha(readFileSync(shard)) }],
      })),
    });
    api.kits.set(run, makeKit(run, entries, { kitId: run + "_a" }));
    const { kit_dir: dir, kit_id: id } = await pullKit({ session, id: run, dir: home, keys });
    const kit = await openKit(dir, keys);
    const work = ensureVerifyWork(id);
    const report = join(work, kit.uk.verifyOut);
    const record = join(work, VERIFY_MODEL);
    const torn = history === "torn" || history === "both";
    const hasReport = history !== "torn" && history !== "none";
    if (torn) writeFileSync(record, "{");
    if (hasReport) copyFileSync(join(dir, "verify", "out.json"), report);
    const before = hasReport ? readFileSync(report) : undefined;
    const d = { ...deps(), platform: "linux", attached: () => false };
    const messages: string[] = [];
    const human = { ...io, json: false, err: (s: string) => { messages.push(s); } };
    const start = (step: "serve" | "rollback") => serverKit(step, dir, { model: folder, io: human, run: true }, d);
    const runner = spyOn(local, "runStep").mockResolvedValue({ step: "serve", exit_code: 0, seconds: 0, log: "local" });
    const health = spyOn(on, "answers").mockResolvedValue(true);
    const digest = pulls.sha256File;
    const reads = spyOn(pulls, "sha256File").mockImplementation(digest);
    const scans = () => reads.mock.calls.filter(([file]) => file === shard).length;
    try {
      const preview = await serverKit("serve", dir, { model: folder, io }, d);
      expect(preview.data).toMatchObject({ ran: false });
      expect((preview.data as Partial<ModelNotice>).model_status).toBe(history === "none" ? undefined : "unconfirmed");
      expect(scans()).toBe(0);
      expect(runner).not.toHaveBeenCalled();
      expect((await start("serve")).data).toMatchObject({ ran: true });
      const mustCompare = history !== "none" && listed;
      expect(scans()).toBe(mustCompare ? 1 : 0);
      if (history !== "none") expect(messages.join("\n")).toContain("could not be confirmed");
      if (mustCompare) {
        expect(messages.join("\n")).toContain("The saved model selection is unavailable.");
        expect(messages.join("\n")).toContain("All listed files match the kit. No new verification ran.");
      }
      writeFileSync(shard, "abce");
      if (mustCompare) {
        await expect(start("serve")).rejects.toMatchObject({
          code: "start_refused", exit: "refused", data: { state: "withheld", ran: false, model_status: "unconfirmed" },
        });
        expect(runner).toHaveBeenCalledTimes(1);
        expect(scans()).toBe(2);
      }
      const priorReads = scans();
      expect((await start("rollback")).data).toMatchObject({ ran: true });
      expect(runner).toHaveBeenCalledTimes(2);
      expect(runner.mock.calls[1]![1]).toBe("rollback");
      expect(scans()).toBe(priorReads);
      expect(existsSync(record) ? readFileSync(record, "utf8") : undefined).toBe(torn ? "{" : undefined);
      expect(existsSync(report) ? readFileSync(report) : undefined).toEqual(before);
    } finally {
      reads.mockRestore();
      health.mockRestore();
      runner.mockRestore();
    }
  });

  for (const history of ["report", "torn", "both", "legacy", "none"]) test(`serve of an optimized kit with incomplete or no model history starts nothing and reads no weights (${history})`, async () => {
    const run = "run_unbound_" + history;
    const home = join(root, run);
    const folder = join(root, run + " model");
    mkdirSync(folder);
    const shard = join(folder, "model.safetensors");
    writeFileSync(shard, "abcd");
    const entries = files();
    if (history !== "legacy") entries.push({
      path: "verify/weights.json", data: Buffer.from(JSON.stringify({ files: [{ path: "model.safetensors", bytes: 4, sha256: sha(readFileSync(shard)) }] })),
    });
    api.kits.set(run, makeKit(run, entries, { kitId: run + "_a" }));
    const { kit_dir: dir, kit_id: id } = await pullKit({ session, id: run, dir: home, keys });
    const kit = await openKit(dir, keys);
    const work = ensureVerifyWork(id);
    const report = join(work, kit.uk.verifyOut);
    if (history === "torn" || history === "both") writeFileSync(join(work, VERIFY_MODEL), "{");
    if (history !== "torn" && history !== "none") copyFileSync(join(dir, "verify", "out.json"), report);
    const reason = history === "none" ? "not_verified" : "folder_unbound";
    const d = { ...deps(), platform: "linux", attached: () => false };
    const human = { ...io, json: false, err: () => {} };
    const start = (step: "serve" | "rollback") => serverKit(step, dir, { model: folder, io: human, run: true }, d);
    const runner = spyOn(local, "runStep").mockResolvedValue({ step: "serve", exit_code: 0, seconds: 0, log: "local" });
    const health = spyOn(on, "answers").mockResolvedValue(true);
    const digest = pulls.sha256File;
    const reads = spyOn(pulls, "sha256File").mockImplementation(digest);
    const scans = () => reads.mock.calls.filter(([file]) => file === shard).length;
    try {
      const preview = await serverKit("serve", dir, { model: folder, io }, d);
      expect(preview.data).toMatchObject({ ran: false, model_status: "unconfirmed", verify_needed: reason });
      // No verify of this kit binds this folder: the start reads no weights and starts nothing.
      const e = await start("serve").catch(x => x) as CliError;
      expect(e).toMatchObject({ code: "start_refused", exit: "refused", data: { state: "withheld", ran: false, reason, model_status: "unconfirmed" } });
      expect(e.next?.[0]?.arguments).toEqual({ dir: kit.dir, model: folder });
      expect(runner).not.toHaveBeenCalled();
      expect(scans()).toBe(0);
      // Stock never needs a verify.
      expect((await start("rollback")).data).toMatchObject({ ran: true });
      expect(runner.mock.calls.map(c => c[1])).toEqual(["rollback"]);
      // Once its own verify passed on this folder, it starts, with no weights read.
      writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 1000, {}, kit);
      copyFileSync(join(dir, "verify", "out.json"), report);
      expect((await start("serve")).data).toMatchObject({ ran: true });
      expect(runner.mock.calls.map(c => c[1])).toEqual(["rollback", "serve"]);
      expect(scans()).toBe(0);
    } finally {
      reads.mockRestore();
      health.mockRestore();
      runner.mockRestore();
    }
  });

  for (const source of ["home", "saved", "legacy", "partial"]) test(`serve of an optimized kit refuses a model folder changed since its verify, until it verifies again (${source})`, async () => {
    const run = "run_changed_" + source;
    const home = join(root, run);
    const folder = join(root, run + " weights");
    mkdirSync(folder);
    const shard = join(folder, "model.safetensors");
    writeFileSync(shard, "abcd");
    const list = [{ path: "model.safetensors", bytes: 4, sha256: sha(readFileSync(shard)) }];
    const entries = files();
    if (source !== "legacy") entries.push({ path: "verify/weights.json", data: Buffer.from(JSON.stringify({ files: source === "partial" ? [] : list })) });
    api.kits.set(run, makeKit(run, entries, { kitId: run + "_a" }));
    const { kit_dir, kit_id } = await pullKit({ session, id: run, dir: home, keys });
    const kit = await openKit(kit_dir, keys);
    const work = ensureVerifyWork(kit_id);
    const verified = () => {
      writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 1000, {}, kit);
      copyFileSync(join(kit_dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
    };
    verified();
    const file = join(home, HOME_FILE);
    if (source === "saved") rmSync(file, { force: true });
    else writeHome(home, { run_id: run, current: "kit-" + kit_id, previous: null, current_model_ref: verifiedModelRef(kit, folder, { posted: false }) });
    const dir = source === "saved" ? kit_dir : home;
    const d = { ...deps(), platform: "linux", attached: () => false };
    const human = { ...io, json: false, err: () => {} };
    const start = (step: "serve" | "rollback" = "serve") => serverKit(step, dir, { model: folder, io: human, run: true }, d);
    const runner = spyOn(local, "runStep").mockResolvedValue({ step: "serve", exit_code: 0, seconds: 0, log: "local" });
    const health = spyOn(on, "answers").mockResolvedValue(true);
    const digest = pulls.sha256File;
    const reads = spyOn(pulls, "sha256File").mockImplementation(digest);
    const modelsRead = () => reads.mock.calls.map(([path]) => path).filter(p => p.startsWith(folder));
    try {
      expect((await start()).data).toMatchObject({ ran: true });
      // A touch, a restore of the same bytes or other bytes: the folder is not the one its verify measured.
      for (const change of [() => utimesSync(shard, 10, 10), () => writeFileSync(shard, "abcd"), () => writeFileSync(shard, "abce")]) {
        change();
        const preview = await serverKit("serve", dir, { model: folder, io }, d);
        expect(preview.data).toMatchObject({ ran: false, model_status: "unconfirmed", verify_needed: "folder_changed" });
        const e = await start().catch(x => x) as CliError;
        expect(e).toMatchObject({ code: "start_refused", exit: "refused", data: { state: "withheld", ran: false, reason: "folder_changed" } });
        expect(e.hint).toContain("Nothing was started.");
        expect(e.hint).toContain("kit rollback");
        expect(e.hint).not.toContain("--post");
        expect(e.next?.[0]?.arguments).toEqual({ dir: kit.dir, model: folder });
        expect(modelsRead()).toEqual([]);
        expect(runner).toHaveBeenCalledTimes(1);
      }
      expect((await start("rollback")).data).toMatchObject({ ran: true });
      expect(runner.mock.calls.at(-1)?.[1]).toBe("rollback");
      // Its own verify again, on the folder as it is now, and the home's selection with it, as rightnow update keeps it:
      // it starts.
      writeFileSync(shard, "abcd");
      verified();
      if (source !== "saved") writeHome(home, { run_id: run, current: "kit-" + kit_id, previous: null, current_model_ref: verifiedModelRef(kit, folder, { posted: false }) });
      expect((await start()).data).toMatchObject({ ran: true });
      expect(runner.mock.calls.at(-1)?.[1]).toBe("serve");
      expect(modelsRead()).toEqual([]);
    } finally {
      runner.mockRestore();
      health.mockRestore();
      reads.mockRestore();
    }
  });

  for (const source of ["home", "saved", "legacy", "partial", "missing_hash", "duplicate", "incomplete"]) test(`serve of a stock kit rechecks a changed model before a real start (${source})`, async () => {
    const run = "run_restart_" + source;
    const home = join(root, run);
    const folder = join(root, run + " weights");
    mkdirSync(folder);
    const shard = join(folder, "model.safetensors");
    const metadata = join(folder, "tokenizer.json");
    writeFileSync(shard, "abcd");
    writeFileSync(metadata, "{}");
    const list = [shard, metadata].map(path => ({
      path: path === shard ? "model.safetensors" : "tokenizer.json",
      bytes: statSync(path).size, sha256: sha(readFileSync(path)),
    }));
    if (source === "partial") list.shift();
    if (source === "missing_hash") list[0]!.sha256 = "";
    if (source === "duplicate") list.push(list[0]!);
    // A stock kit holds no kernel of ours: a changed folder is checked against the signed list, as before.
    const entries = files("verified", false, false);
    if (source !== "legacy") entries.push({
      path: "verify/weights.json", data: Buffer.from(JSON.stringify({ files: source === "incomplete" ? [...list, null] : list })),
    });
    api.kits.set(run, makeKit(run, entries, { kitId: run + "_a" }));
    const { kit_dir, kit_id } = await pullKit({ session, id: run, dir: home, keys });
    const kit = await openKit(kit_dir, keys);
    const work = ensureVerifyWork(kit_id);
    writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 1000, {}, kit);
    const result = join(work, kit.uk.verifyOut);
    copyFileSync(join(kit_dir, "verify", "out.json"), result);
    const saved = readFileSync(result);
    const file = join(home, HOME_FILE);
    if (source === "saved") rmSync(file, { force: true });
    else writeHome(home, { run_id: run, current: "kit-" + kit_id, previous: null, current_model_ref: verifiedModelRef(kit, folder, { posted: false }) });
    const prior = source === "saved" ? null : readFileSync(file, "utf8");
    const dir = source === "saved" ? kit_dir : home;
    const d = { ...deps(), platform: "linux", attached: () => false };
    const messages: string[] = [];
    const human = { ...io, json: false, err: (s: string) => { messages.push(s); } };
    const start = (model = folder) => serverKit("serve", dir, { model, io: human, run: true }, d);
    const withheld = { code: "start_refused", exit: "refused", data: { state: "withheld", ran: false } };
    const runner = spyOn(local, "runStep").mockResolvedValue({ step: "serve", exit_code: 0, seconds: 0, log: "local" });
    const health = spyOn(on, "answers").mockResolvedValue(true);
    const digest = pulls.sha256File;
    const reads = spyOn(pulls, "sha256File").mockImplementation(digest);
    const modelsRead = () => reads.mock.calls.map(([path]) => path).filter(p => p.startsWith(folder));
    try {
      expect((await start()).data).toMatchObject({ ran: true });
      expect(modelsRead()).toEqual([]);
      utimesSync(shard, 10, 10);
      const preview = await serverKit("serve", dir, { model: folder, io }, d);
      expect(preview.data).toMatchObject({ ran: false, model_status: "unconfirmed" });
      expect(modelsRead()).toEqual([]);
      expect(runner).toHaveBeenCalledTimes(1);
      if (source === "legacy") {
        expect((await start()).data).toMatchObject({ ran: true, model_status: "unconfirmed" });
        expect(messages.join("\n")).toContain("could not be confirmed");
        expect(modelsRead()).toEqual([]);
      } else if (source !== "home" && source !== "saved") {
        await expect(start()).rejects.toMatchObject(withheld);
        expect(runner).toHaveBeenCalledTimes(1);
      } else {
        expect((await start()).data).toMatchObject({ ran: true });
        expect(modelsRead().sort()).toEqual([shard, metadata].sort());
        expect(messages.join("\n")).toContain("signed file list");
        const copy = join(root, run + " restored");
        mkdirSync(copy);
        copyFileSync(shard, join(copy, "model.safetensors"));
        copyFileSync(metadata, join(copy, "tokenizer.json"));
        expect((await start(copy)).data).toMatchObject({ ran: true });
        const launches = runner.mock.calls.length;
        if (prior) {
          // A selection change in another terminal during the read must not launch the old kit.
          reads.mockImplementation(async path => {
            if (path === shard) writeFileSync(file, JSON.stringify({ ...JSON.parse(prior), current: "kit-another" }));
            return digest(path);
          });
          await expect(start()).rejects.toMatchObject({ code: "kit_home_invalid", exit: "refused" });
          writeFileSync(file, prior);
          reads.mockImplementation(digest);
        }
        // A same-length replacement, an unreadable file and a partial read are not evidence of equality.
        writeFileSync(shard, "abce");
        const failure = await start().catch(e => e) as CliError;
        expect(failure).toMatchObject(withheld);
        expect(failure.hint).toContain("kit rollback");
        expect(failure.hint).toContain("idle GPU");
        expect(failure.hint).not.toContain("--post");
        expect(failure.next?.[0]?.arguments).toMatchObject({ dir: kit_dir, model: folder });
        expect((await serverKit("rollback", kit_dir, { model: folder, io }, d)).data).toMatchObject({ ran: false, line: failure.data?.stock_line });
        writeFileSync(shard, "abcd");
        reads.mockImplementation(async path => {
          if (path === metadata) throw Object.assign(new Error("read timed out"), { code: "ETIMEDOUT" });
          return digest(path);
        });
        await expect(start()).rejects.toMatchObject(withheld);
        reads.mockImplementation(async path => {
          const hash = await digest(path);
          if (path === metadata) writeFileSync(shard, "abcf");
          return hash;
        });
        await expect(start()).rejects.toMatchObject(withheld);
        reads.mockImplementation(digest);
        writeFileSync(shard, "abcde");
        await expect(start()).rejects.toMatchObject(withheld);
        rmSync(shard);
        await expect(start()).rejects.toMatchObject(withheld);
        expect(runner).toHaveBeenCalledTimes(launches);
        expect((await serverKit("rollback", dir, { model: folder, io: human, run: true }, d)).data).toMatchObject({ ran: true });
        expect(runner.mock.calls.at(-1)?.[1]).toBe("rollback");
        if (source === "saved") {
          // Same numeric report, but the replacement record describes different files.
          writeVerifyPosted(kit, "verified", verifyOutSha(kit)!);
          writeFileSync(shard, "abce");
          writeVerifyModel(work, folder, modelListPaths(kit), Date.now(), {}, kit);
          const before = modelsRead().length;
          const preview = await serverKit("serve", dir, { model: folder, io }, d);
          expect(preview.data).toMatchObject({ ran: false, model_status: "unconfirmed" });
          expect(modelsRead()).toHaveLength(before);
          await expect(start()).rejects.toMatchObject(withheld);
          expect(modelsRead().slice(before)).toContain(shard);
          expect(runner).toHaveBeenCalledTimes(launches + 1);
          expect((await serverKit("rollback", dir, { model: folder, io: human, run: true }, d)).data).toMatchObject({ ran: true });
          expect(runner.mock.calls.at(-1)?.[1]).toBe("rollback");
        }
      }
      expect(readFileSync(result)).toEqual(saved);
      expect(existsSync(file) ? readFileSync(file, "utf8") : null).toBe(prior);
      expect(api.verifies.has(run)).toBe(false);
    } finally {
      runner.mockRestore();
      health.mockRestore();
      reads.mockRestore();
    }
  });

  for (const digests of [true, false]) test(`a restored model renews the home's check, and the kit serves again only after its own new verify (signed file hashes: ${digests})`, async () => {
    const run = digests ? "run_upd_hash" : "run_upd_sizes";
    const s = await served(run);
    const d = { ...deps(), platform: "linux" };
    const folder = join(root, run + " weights");
    mkdirSync(folder);
    const weights = join(folder, "model.safetensors");
    const original = Buffer.from("sample bytes");
    writeFileSync(weights, original);
    await updateKit(s.kit, opts(), io, d);
    offer(run, "b");
    const list = { files: [{ path: "model.safetensors", bytes: original.length, ...(digests ? { sha256: sha(original) } : {}) }] };
    api.kits.set(run, makeKit(run, [...files(), { path: "verify/weights.json", data: Buffer.from(JSON.stringify(list)) }], { kitId: run + "_b" }));
    const kit = await pullKit({ session, id: run, dir: s.home, keys });
    const opened = await openKit(kit.kit_dir, keys);
    const work = ensureVerifyWork(kit.kit_id);
    const pass = () => {
      writeVerifyModel(work, folder, modelListPaths(opened), Date.now() - 1000);
      writeFileSync(join(work, opened.uk.verifyOut), readFileSync(join(kit.kit_dir, "verify", "out.json")));
    };
    pass();
    writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: kit.kit_dir, by: "update" });
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { posted: false } }) + "\n");
    const change = (check = false, back = false) => updateKit(s.home, opts({ model: folder, verify: true, noSend: true, check, back }), mcp, d);
    const serve = (dir = s.home) => serverKit("serve", dir, { model: folder, io }, d);
    const file = join(s.home, HOME_FILE);
    const text = () => readFileSync(file, "utf8");
    expect((await change()).state).toBe("switched");
    const before = text();
    utimesSync(weights, 10, 10);
    const restored = await serve();
    expect(restored.data).toMatchObject({ ran: false, kit_dir: kit.kit_dir });
    expect(restored.data).toMatchObject({ model_status: "unconfirmed" });
    expect((restored.data as ModelNotice).verify_line).not.toContain("--post");
    const preview = await serverKit("serve", s.home, { model: folder, io: { ...io, json: false } }, { ...d, attached: () => false });
    const { line, verify_line } = restored.data as ModelNotice & { line: string };
    expect(preview.data).toMatchObject({ ran: false, line, verify_line, model_status: "unconfirmed" });
    expect(preview.text).toContain("Nothing ran");
    expect(preview.text).toContain(verify_line);
    expect(preview.text!.split("\n").map(s => s.trim())).toContain(line);
    expect(preview.text).not.toContain("with no check");
    expect((await change(true)).model_status).toBe("unconfirmed");
    expect(text()).toBe(before);
    if (digests) {
      const messages: string[] = [];
      const human = { ...io, json: false, err: (line: string) => { messages.push(line); } };
      await updateKit(s.home, opts({ model: folder, noSend: true }), human, d);
      expect(messages.join(" ")).toContain("signed file list");
      // The home's saved selection follows the restored files. The kit's own verify still predates them: it must pass
      // again before the kit serves.
      expect((await serve()).data).toMatchObject({ model_status: "unconfirmed", verify_needed: "folder_changed" });
      expect(text()).not.toBe(before);
    }
    const stable = text();
    writeFileSync(weights, Buffer.alloc(original.length));
    expect((await serve()).data).toMatchObject({ model_status: "unconfirmed" });
    expect((await change(true)).model_status).toBe("unconfirmed");
    await expect(change()).rejects.toMatchObject({ code: "verify_not_run" });
    // A new selection marker alone cannot relabel the old check as a pass for these bytes.
    writeVerifyModel(work, folder, modelListPaths(opened), statSync(join(work, opened.uk.verifyOut)).mtimeMs + 5000);
    await expect(change()).rejects.toMatchObject({ code: "verify_not_run" });
    expect(text()).toBe(stable);
    writeFileSync(weights + ".restore", original);
    renameSync(weights + ".restore", weights);
    pass();
    expect((await change()).state).toBe("up_to_date");
    expect(readHome(s.home)?.current_model_ref?.print).not.toBe(JSON.parse(before).current_model_ref.print);
    expect((await serve()).data).not.toHaveProperty("model_status");
    expect(readHome(s.home)?.previous).toBe("kit-" + run + "_a");
    expect(text()).not.toContain(folder);
    // Back to the kit before only once its own verify passed on the folder too.
    await expect(change(false, true)).rejects.toMatchObject({ code: "start_refused", data: { reason: "not_verified" } });
    await passed(s.kit, folder);
    expect((await change(false, true)).current.dir).toBe(s.kit);
    const beforeBack = text();
    writeVerifyPosted(kit.kit_id, "below_our_measure", verifyOutSha(opened)!);
    await expect(change(false, true)).rejects.toMatchObject({ code: "update_not_verified" });
    utimesSync(weights, 15, 15);
    await expect(change(false, true)).rejects.toMatchObject({ code: "update_not_verified" });
    expect(text()).toBe(beforeBack);
    writeVerifyPosted(kit.kit_id, "verified", verifyOutSha(opened)!);
    utimesSync(weights, 20, 20);
    pass();
    expect((await change(false, true)).current.dir).toBe(kit.kit_dir);
    expect((await serve()).data).not.toHaveProperty("model_status");
    writeFileSync(file, "{");
    await expect(serve()).rejects.toMatchObject({ code: "kit_home_invalid" });
    expect((await serve(kit.kit_dir)).data).toMatchObject({ model_status: "unconfirmed", ran: false });
    expect(text()).toBe("{");
    expect(api.verifies.has(run)).toBe(false);
  });

  // Change the selection only once the loopback API has received the report. A change during
  // session lookup is earlier and must prevent the send itself.
  async function duringSend<T>(run: string, change: () => void, send: () => Promise<T>): Promise<T> {
    const original = api.verifies.set;
    api.verifies.set = function(id, body) {
      const result = original.call(this, id, body);
      if (id === run) change();
      return result;
    };
    try { return await send(); } finally { api.verifies.set = original; }
  }

  test("a model change during a successful send prevents switching without denying that send", async () => {
    const run = "run_upd_during";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, deps());
    offer(run, "b");
    const kit = await pullKit({ session, id: run, dir: s.home, keys });
    const work = ensureVerifyWork(kit.kit_id);
    const folder = join(root, "during send");
    mkdirSync(folder);
    writeFileSync(join(folder, "config.json"), "{}");
    writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: kit.kit_dir, by: "update" });
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { posted: false } }) + "\n");
    copyFileSync(join(kit.kit_dir, "verify", "out.json"), join(work, (await openKit(kit.kit_dir, keys)).uk.verifyOut));
    writeVerifyModel(work, folder);
    const d = { ...deps(), platform: "linux" };
    const error = await duringSend(run, () => writeFileSync(join(folder, "config.json"), '{"moved":true}'),
      () => updateKit(s.home, opts({ verify: true, post: true, model: folder }), mcp, d).catch((e: CliError) => e));
    expect(error).toMatchObject({ code: "verify_not_run", data: { reason: "other_model" } });
    expect((error as CliError).hint).toContain("The numbers were sent. Nothing was switched.");
    expect(api.verifies.has(run)).toBe(true);
    expect(readHome(s.home)?.current).toBe("kit-" + run + "_a");
  });

  test("the same kit ID in another folder cannot inherit a worker, a saved result or a receipt", async () => {
    const run = "run_upd_copy", d = { ...deps(), platform: "linux" };
    const s = await served(run);
    await updateKit(s.kit, opts(), io, d);
    offer(run, "b");
    const { kit_id: id, kit_dir: dir } = await pullKit({ session, id: run, dir: s.home, keys });
    const other = (await pullKit({ session, id: run, dir: join(root, run + "_other"), keys })).kit_dir;
    const kit = await openKit(dir, keys);
    const work = ensureVerifyWork(id);
    const child: Detached = { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: other };
    const last = (folder: string) => verifyKit(folder, { model, last: true, post: false }, io, d);
    const unexpected = async (): Promise<never> => { throw Error("Unexpected download, warm, measurement or service"); };
    const status = () => deploy({ id: run, dir: other, model, noSend: true, io }, {
      pull: unexpected, warm: unexpected, verifyStart: unexpected, line: unexpected,
      check: () => checkKit(other, { model }, d), verifyLast: () => last(other),
    }, { ...REAL_SYSTEM, platform: "linux", gpuPresent: () => true, isRoot: () => false, readRecord: () => null, portFree: async () => true });
    const before = readHome(s.home);
    const alive = spyOn(local, "detachedAlive").mockReturnValue(true);
    try {
      writeDetached(work, child);
      const busy = await callTool(updateCommand(d), { dir: s.home, model, "no-send": true });
      expect(busy).toMatchObject({ isError: true, structuredContent: { error: { code: "kit_busy", exit: 3 } } });
      expect(readHome(s.home)).toEqual(before);
      expect(readDetached(id)).toEqual(child);
      alive.mockReturnValue(false);
      writeDetached(work, { ...child, kit_dir: dir, consumed_by: "update" });
      writeVerifyModel(work, model, null, child.started_ms);
      copyFileSync(join(dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
      const verified = await last(dir);
      expect(verified.data).toMatchObject({ verification_source: "saved", verified_here: true });
      await expect(last(other)).rejects.toMatchObject({ code: "verify_not_run", exit: "not_found" });
      await expect(status()).rejects.toMatchObject({ code: "verify_not_run", exit: "not_found" });
      writeVerifyPosted(id, "verified", verifyOutSha(kit)!);
      expect((await last(dir)).data).toMatchObject({ posted: true });
      await expect(last(other)).rejects.toMatchObject({ code: "verify_not_run" });
      // The same protection survives a foreground check with no background record.
      rmSync(join(work, DETACH_RECORD));
      writeVerifyModel(work, model, null, child.started_ms, {}, kit);
      const original = await last(dir);
      expect(original.data).toMatchObject({ posted: true, verified_here: true });
      expect(JSON.stringify(original)).not.toContain(local.verifyOrigin(kit));
      await expect(last(other)).rejects.toMatchObject({ code: "verify_not_run" });
      await expect(verifyKit(other, { model, post: true, last: true, reportSha256: (verified.data as { sha256: string }).sha256 }, io, d))
        .rejects.toMatchObject({ code: "verify_not_run" });
      expect((await serverKit("serve", other, { model, io }, d)).data).toMatchObject({ ran: false, model_status: "unconfirmed" });
      expect((await serverKit("rollback", other, { model, io }, d)).data).toMatchObject({ ran: false });
      expect(api.verifies.has(run)).toBe(false);
      expect(readHome(s.home)).toEqual(before);
    } finally {
      alive.mockRestore();
    }
  });

  test("cancelling a reviewed send while the session opens leaves the saved report unsent", async () => {
    const run = "run_upd_cancel_report";
    const { kit: dir } = await served(run);
    const kit = await openKit(dir, keys);
    const work = ensureVerifyWork(kit.manifest.kit_id);
    writeVerifyModel(work, model, null, Date.now() - 60_000, {}, kit);
    copyFileSync(join(dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
    const saved = await verifyKit(dir, { model, last: true, post: false }, io, deps());
    const stop = new AbortController();
    const args = { model, last: true, post: true, reportSha256: (saved.data as { sha256: string }).sha256 };
    const from = api.seen.length;
    await expect(verifyKit(dir, args, { ...io, signal: stop.signal },
      { ...deps(), session: async () => { stop.abort(); return session; } }))
      .rejects.toMatchObject({ code: "call_cancelled", exit: "stopped" });
    expect(api.seen).toHaveLength(from);
    expect(api.verifies.has(run)).toBe(false);
    const reread = await verifyKit(dir, { model, last: true, post: false }, io, deps());
    expect(reread.data).toMatchObject({ sha256: args.reportSha256, verification_source: "saved", posted: false });
  });

  for (const point of ["pull", "selection"]) test("cancelling an update preserves the completed worker at " + point, async () => {
    const run = "run_upd_cancel_" + point, d = { ...deps(), platform: "linux" };
    const s = await served(run);
    await updateKit(s.kit, opts(), io, d);
    offer(run, "b");
    const pulled = await pullKit({ session, id: run, dir: s.home, keys });
    const kit = await openKit(pulled.kit_dir, keys);
    const work = ensureVerifyWork(pulled.kit_id);
    const child: Detached = { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: kit.dir, by: "update" };
    writeDetached(work, child);
    writeVerifyModel(work, model, null, child.started_ms, {}, kit);
    copyFileSync(join(kit.dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
    const before = readHome(s.home), command = updateCommand(d);
    const alive = spyOn(local, "detachedAlive").mockReturnValue(false);
    const lockHome = local.withHomeLock;
    let stop = new AbortController();
    const download = spyOn(pulls, "pullKit").mockImplementation(async () => {
      if (point === "pull") stop.abort();
      return { ...pulled, already: true };
    });
    const lock = spyOn(local, "withHomeLock").mockImplementation((home, fn) =>
      lockHome(home, async () => {
        if (point === "selection") stop.abort();
        return fn();
      }));
    try {
      for (const entry of ["shell", "mcp"]) {
        stop = new AbortController();
        if (entry === "shell") {
          const args = parse(["update", s.home, "--model", model, "--detach", "--no-send"], new Set(command.booleans));
          await expect(command.run(args, { ...io, signal: stop.signal })).rejects.toMatchObject({ code: "call_cancelled", exit: "stopped" });
        } else {
          const r = await callTool(command, { dir: s.home, model, "no-send": true }, { signal: stop.signal });
          expect(r).toMatchObject({ isError: true, structuredContent: { error: { code: "call_cancelled", exit: 130 } } });
        }
        expect(stop.signal.aborted).toBe(true);
        expect(readHome(s.home)).toEqual(before);
        expect(readDetached(pulled.kit_id)).toEqual(child);
        expect(api.verifies.has(run)).toBe(false);
      }
    } finally {
      download.mockRestore();
      lock.mockRestore();
      alive.mockRestore();
    }
    const resume = await updateKit(s.home, opts({ verify: true, model, noSend: true }), mcp, d);
    expect(resume.state).toBe("switched");
    expect(readDetached(pulled.kit_id)?.consumed_by).toBe("update");
  });

  for (const outcome of ["completed", "interrupted"]) test(`deploy status after update consumes a verification (${outcome})`, async () => {
    const run = "run_upd_poll_" + outcome, d = { ...deps(), platform: "linux" };
    const s = await served(run);
    await updateKit(s.kit, opts(), io, d);
    offer(run, "b");
    const { kit_id: id, kit_dir: dir } = await pullKit({ session, id: run, dir: s.home, keys });
    const work = ensureVerifyWork(id);
    const child: Detached = { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: dir, by: "update" };
    writeDetached(work, child);
    const unexpected = async (): Promise<never> => { throw Error("A status read cannot pull, warm or verify"); };
    const status = (resumeKit?: string) => deploy({ id: run, dir, model, resumeKit, noSend: true, io }, {
      pull: unexpected, warm: unexpected, verifyStart: unexpected,
      check: () => checkKit(dir, { model }, d),
      verifyLast: (_dir, _model, _io, kit) => verifyKit(dir, { model, last: true, post: false, resumeKit: kit }, io, d),
      line: (name, _dir, _model, _io, kit) => serverKit(name, dir, { model, io, resumeKit: kit }, d),
    }, { ...REAL_SYSTEM, platform: "linux", gpuPresent: () => true, isRoot: () => false, readRecord: () => null, portFree: async () => true });
    const alive = spyOn(local, "detachedAlive").mockReturnValue(true);
    try {
      const waiting = await status();
      const ref = waiting.next![0]!.arguments["resume-kit"];
      expect(ref).toMatch(/^[0-9a-f]{64}$/);
      const poll = () => status(String(ref));
      alive.mockReturnValue(false);
      const finish = () => updateKit(s.home, opts({ verify: true, model, noSend: true }), mcp, d);
      if (outcome === "interrupted") expect((await refused(finish())).code).toBe("kit_step_stopped");
      writeVerifyModel(work, model, null, child.started_ms);
      copyFileSync(join(dir, "verify", "out.json"), join(work, (await openKit(dir, keys)).uk.verifyOut));
      // A file appearing after an interruption cannot confirm the original check.
      if (outcome === "interrupted") {
        expect(await refused(poll())).toEqual({ code: "verify_not_run", exit: "not_found" });
        return;
      }
      const saved = await poll();
      expect(saved.data).toMatchObject({ state: "ready", verification_source: "saved", posted: false });
      const result = await finish();
      expect(result).toMatchObject({ state: "switched", current: { kit_id: id } });
      expect(readDetached(id)?.by).toBeUndefined();
      expect((await poll()).data).toEqual(saved.data);
      writeDetached(work, { ...child, pid: child.pid + 1, started_ms: child.started_ms + 1 });
      expect(await refused(poll())).toEqual({ code: "verify_not_run", exit: "not_found" });
      expect(api.verifies.has(run)).toBe(false);
    } finally {
      alive.mockRestore();
    }
  });

  for (const change of ["busy", "peer", "replaced", "reused_pid", "folder", "approval", "busy_post"]) test(`update keeps a completed attempt through concurrent reads (${change})`, async () => {
    const run = "run_upd_race_" + change, d = { ...deps(), platform: "linux" };
    const s = await served(run);
    await updateKit(s.kit, opts(), io, d);
    offer(run, "b");
    const { kit_id: id, kit_dir: dir } = await pullKit({ session, id: run, dir: s.home, keys });
    const work = ensureVerifyWork(id);
    const source = change === "folder" ? (await pullKit({ session, id: run, dir: join(root, run + "_other"), keys })).kit_dir : dir;
    const child: Detached = { pid: 2 ** 22 + 4000, start: "40", started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: source, by: "update" };
    const out = join(work, (await openKit(dir, keys)).uk.verifyOut);
    const complete = (record: Detached) => {
      writeDetached(work, record);
      writeVerifyModel(work, model, null, record.started_ms);
      copyFileSync(join(dir, "verify", "out.json"), out);
    };
    complete(child);
    const old = readHome(s.home);
    const post = ["replaced", "folder", "approval", "busy_post"].includes(change);
    let sessions = 0;
    const signIn = async () => {
      if (++sessions === 2 && change === "approval") {
        writeHome(s.home, { run_id: run, current: "kit-" + id, previous: "kit-" + run + "_a" });
      }
      return d.session();
    };
    const poll = (machine: () => Report | Promise<Report> = d.machine) =>
      updateKit(s.home, opts({ verify: true, model, post, noSend: !post }), mcp, { ...d, machine, session: signIn });
    const alive = spyOn(local, "detachedAlive").mockReturnValue(false);
    const guard = spyOn(local, "gpuGuard").mockImplementation(() => { throw Error("Unexpected new measurement"); });
    try {
      if (change === "busy" || change === "busy_post") {
        await withHomeLock(s.home, async () => expect((await refused(poll())).code).toBe("kit_busy"));
        expect(readDetached(id)).toEqual(child);
        expect((await poll()).state).toBe("switched");
      } else if (change === "folder" || change === "approval") {
        expect((await refused(poll())).code).toBe("verify_not_run");
        expect(readDetached(id)).toEqual(child);
        expect(readHome(s.home)?.current).toBe(change === "approval" ? "kit-" + id : old?.current);
      } else if (change === "peer") {
        let reads = 0;
        const stale = poll(async () => {
          if (++reads === 1) expect((await poll()).state).toBe("switched");
          return d.machine();
        });
        expect((await refused(stale)).code).toBe("kit_home_invalid");
        expect(readHome(s.home)?.current).toBe("kit-" + id);
      } else {
        const other = change === "replaced"
          ? { ...child, pid: child.pid + 1, start: "41", started_ms: child.started_ms + 5000 }
          : { ...child, start: "41" };
        let reads = 0;
        const stale = poll(() => {
          if (++reads === 2) complete(other);
          return d.machine();
        });
        expect((await refused(stale)).code).toBe("verify_not_run");
        expect(readDetached(id)).toEqual(other);
        expect(readHome(s.home)).toEqual(old);
      }
      expect(guard).not.toHaveBeenCalled();
      const posts = api.seen.filter(r => r.method === "POST" && r.path === `/optimizations/${run}/verify`);
      expect(posts).toHaveLength(change === "busy_post" ? 1 : 0);
    } finally {
      guard.mockRestore();
      alive.mockRestore();
    }
  });

  for (const point of ["read", "selection", "received", "changed"]) {
    test("a stopped background poll keeps its delivery status at " + point, async () => {
      const run = "run_poll_stop_" + point;
      const s = await served(run);
      await updateKit(s.kit, opts(), io, deps());
      offer(run, "b");
      const pulled = await pullKit({ session, id: run, dir: s.home, keys });
      const kit = await openKit(pulled.kit_dir, keys);
      const work = ensureVerifyWork(pulled.kit_id);
      const worker = { pid: endedPid, start: null, started_ms: Date.now() - 60_000,
        limit_s: 600, post: true, kit_dir: kit.dir, by: "update" as const };
      writeDetached(work, worker);
      writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: false, error: { code: "answer_lost", data: { retry_after_s: 73 } } }) + "\n");
      writeVerifyModel(work, model, null, worker.started_ms, {}, kit);
      copyFileSync(join(kit.dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
      const before = readHome(s.home);
      const stop = new AbortController();
      const read = running.verifyCommand, lock = local.withHomeLock;
      const mocks = [
        spyOn(local, "detachedAlive").mockReturnValue(false),
        spyOn(running, "verifyCommand").mockImplementation(async (...args) => {
          const value = await read(...args);
          if (point !== "selection") stop.abort();
          return point === "received" || point === "changed"
            ? { ...value, posted: true, report_changed: point === "changed" ? true as const : undefined } : value;
        }),
        spyOn(local, "withHomeLock").mockImplementation((home, f) => lock(home, async () => {
          if (point === "selection") stop.abort();
          return f();
        })),
      ];
      try {
        const cmd = updateCommand({ ...deps(), platform: "linux" });
        const input = parse(["update", s.home, "--model", model, "--detach", "--no-send"], new Set(cmd.booleans));
        const err = await cmd.run(input, { ...io, entry: "shell", signal: stop.signal }).catch((e: CliError) => e);
        expect(stop.signal.aborted).toBeTrue();
        expect(err).toBeInstanceOf(CliError);
        if (!(err instanceof CliError)) throw Error("Unexpected kit selection");
        expect(readHome(s.home)).toEqual(before);
        expect(api.verifies.has(run)).toBe(false);
        if (point === "changed") {
          expect(err).toMatchObject({ code: "update_not_verified", data: { posted: true, receipt_saved: false, report_changed: true } });
        } else {
          expect(err).toMatchObject({ code: "call_cancelled", exit: "stopped", retry: false });
          expect(err.hint).toContain("--no-send");
          if (point === "received") {
            expect(err.data).toEqual({ posted: true });
            expect(err.hint).toContain("received");
            expect(err.next).toBeUndefined();
          } else {
            expect(err.data).toEqual({ post_unconfirmed: true, retry_after_s: 73 });
            expect(err.hint).toContain("73 s");
            expect(err.next).toEqual([{ tool: "rightnow_run", arguments: { id: run }, argv: ["rightnow", "run", run, "--json"] }]);
          }
          expect(readDetached(pulled.kit_id)).toEqual(worker);
        }
      } finally {
        for (const m of mocks.reverse()) m.mockRestore();
      }
    });
  }

  test("a lost background reply never turns a poll into a second send", async () => {
    const cmd = updateCommand({ ...deps(), platform: "linux" });
    for (const mode of ["shell", "local", "mcp", "missing", "failed", "invalid", "confirmed"]) {
      const run = "run_lost_" + mode;
      const s = await served(run);
      await updateKit(s.kit, opts(), io, deps());
      offer(run, "b", { verdict: mode === "failed" ? "failed" : "verified" });
      const kit = await pullKit({ session, id: run, dir: s.home, keys });
      const work = ensureVerifyWork(kit.kit_id);
      writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
        limit_s: 600, post: true, kit_dir: kit.kit_dir, by: "update" });
      writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: false, error: { code: "answer_lost", data: { retry_after_s: 37 } } }) + "\n");
      if (mode !== "missing") {
        const checked = await openKit(kit.kit_dir, keys);
        copyFileSync(join(kit.kit_dir, "verify", "out.json"), join(work, checked.uk.verifyOut));
        if (mode === "invalid") writeFileSync(join(work, checked.uk.verifyOut), "{");
        // As runStep writes it: the model record when the measuring began, before its result.
        writeVerifyModel(work, model, null, Date.now() - 60_000);
        if (mode === "confirmed") writeVerifyPosted(kit.kit_id, "verified", verifyOutSha(checked)!);
      }
      const args = { dir: s.home, model, ...(mode === "local" ? { "no-send": true } : { post: true }) };
      const step = { tool: "rightnow_run", arguments: { id: run }, argv: ["rightnow", "run", run, "--json"] };
      if (mode === "shell" || mode === "local") {
        const out = await cmd.run(parse(argvOf(cmd, { ...args, detach: true }), new Set(cmd.booleans)), { ...io, json: false });
        expect(out.text).toContain("may already have received");
        expect(out.text).toContain("37 s");
        expect(out.text).not.toMatch(/--post|send the numbers failed|numbers were sent/);
        expect(out.next).toEqual([step]);
      } else {
        const reply = await callTool(cmd, args) as unknown as { structuredContent: { data?: { verify: unknown }; next?: Next[] } };
        const body = reply.structuredContent;
        if (mode === "missing" || mode === "invalid") expect(body).toMatchObject({ error: { code: "answer_lost", retry_safe: false, data: { retry_after_s: 37 } } });
        if (mode === "failed") expect(body).toMatchObject({ error: { code: "update_not_verified", hint: expect.stringContaining("foreground"), data: { post_unconfirmed: true, retry_after_s: 37 } } });
        if (mode === "mcp") expect(body.data?.verify).toEqual({ verdict: "verified", gain_reached: { percent: 98, in_flight: 1 }, posted: false, server: null, post_unconfirmed: true, retry_after_s: 37 });
        if (mode === "confirmed") expect(body.data?.verify).toEqual({ verdict: "verified", gain_reached: { percent: 98, in_flight: 1 }, posted: true, server: "verified" });
        expect(body.next).toEqual(mode === "confirmed" ? undefined : calls([step]));
        if (["missing", "failed", "invalid"].includes(mode)) {
          expect(readDetached(kit.kit_id)?.by).toBe("update");
          for (const poll of [args, { dir: s.home, model }, args]) {
            expect(await callTool(cmd, poll)).toMatchObject({ structuredContent: body });
          }
        }
      }
      expect(api.verifies.has(run)).toBe(false);
      expect(readHome(s.home)?.current).toBe("kit-" + run + (["missing", "failed", "invalid"].includes(mode) ? "_a" : "_b"));
    }
  });

  for (const mode of ["post", "local", "shell", "missing", "consumed", "conflict", "no-worker"]) {
    test("an update never replays a lost foreground report " + mode, async () => {
      const run = "run_fg_" + mode.replace("-", "_");
      const d = { ...deps(), platform: "linux" };
      const s = await served(run);
      await updateKit(s.kit, opts(), io, d);
      offer(run, "b");
      const kit = await pullKit({ session, id: run, dir: s.home, keys });
      const opened = await openKit(kit.kit_dir, keys);
      const work = ensureVerifyWork(kit.kit_id);
      const pid = endedPid, started_ms = Date.now() - 60_000;
      if (mode !== "no-worker") {
        writeDetached(work, { pid, start: null, started_ms, limit_s: 600, post: false, kit_dir: kit.kit_dir,
          ...(mode === "consumed" ? { consumed_by: "update" as const } : { by: "update" as const }) });
        writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { posted: false } }) + "\n");
      }
      const saved = join(work, opened.uk.verifyOut);
      copyFileSync(join(kit.kit_dir, "verify", "out.json"), saved);
      writeVerifyModel(work, model, null, started_ms, {}, opened);
      const fetchWas = globalThis.fetch;
      const guard = spyOn(local, "gpuGuard").mockImplementation(() => { throw Error("Unexpected new measurement"); });
      let attempts = 0;
      globalThis.fetch = (async (input: Request | string | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (init?.method === "POST" && url.pathname === "/optimizations/" + run + "/verify") {
          attempts++;
          return mode === "conflict"
            ? Response.json({ error: { code: "idempotency_key_reused" } }, { status: 422 })
            : new Response(null, { status: 503, headers: { "Retry-After": "90" } });
        }
        return fetchWas(input, init);
      }) as typeof fetch;
      try {
        const send = () => verifyKit(kit.kit_dir, { model, post: true, last: true }, { ...io, entry: "shell" }, d);
        await expect(send()).rejects.toMatchObject({ code: mode === "conflict" ? "idempotency_key_reused" : "answer_lost" });
        if (mode === "missing") rmSync(saved);
        const cmd = updateCommand(d);
        const args = { dir: s.home, model, ...(mode === "local" ? { "no-send": true } : { post: true }) };
        const step = { tool: "rightnow_run", arguments: { id: run } };
        if (mode === "shell") {
          await expect(updateKit(s.home, opts({ model, verify: true, post: true }), io, d))
            .rejects.toMatchObject({ code: "answer_lost", data: { post_unconfirmed: true }, next: [step] });
        } else {
          const reply = await callTool(cmd, args) as unknown as { structuredContent: {
            error?: { code: string; data?: { retry_after_s?: number } }; data?: { verify: { retry_after_s?: number } }; next?: Next[];
          } };
          const result = reply.structuredContent;
          expect(result.next).toEqual([expect.objectContaining(step)]);
          if (["missing", "no-worker", "consumed"].includes(mode)) {
            expect(result).toMatchObject({ ok: false, error: { code: "answer_lost", retry_safe: false, data: { post_unconfirmed: true } } });
          } else {
            expect(result).toMatchObject({ ok: true, data: { state: "switched",
              verify: { posted: false, post_unconfirmed: true, server: null } } });
            expect(result.data?.verify).not.toHaveProperty("post_failed");
          }
          const wait = result.error?.data?.retry_after_s ?? result.data?.verify.retry_after_s;
          if (mode === "conflict") expect(wait).toBeUndefined();
          else {
            expect(wait).toBeGreaterThan(0);
            expect(wait).toBeLessThanOrEqual(90);
          }
        }
        expect(guard).not.toHaveBeenCalled();
        expect(attempts).toBe(1);
        expect(readHome(s.home)?.current).toBe("kit-" + run + (["shell", "missing", "no-worker", "consumed"].includes(mode) ? "_a" : "_b"));
      } finally { globalThis.fetch = fetchWas; guard.mockRestore(); }
    });
  }

  test("a background upload with no confirmation stays local even on an older CLI reply", async () => {
    const d = { ...deps(), platform: "linux" };
    const run = "run_unsure";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, d);
    offer(run, "b");
    const kit = await pullKit({ session, id: run, dir: s.home, keys });
    const opened = await openKit(kit.kit_dir, keys);
    const work = ensureVerifyWork(kit.kit_id);
    const first = readFileSync(join(s.home, HOME_FILE), "utf8");
    for (const cause of ["answer_lost", "reset", "timeout", "server", "missing", "cut", "incomplete", "dns", "proxy"]) {
      writeFileSync(join(s.home, HOME_FILE), first);
      writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
        limit_s: 600, post: true, kit_dir: kit.kit_dir, by: "update" });
      const error = { code: cause === "server" ? "server" : "network",
        ...(cause === "missing" ? {} : { data: { cause, retry_after_s: cause === "reset" ? 1.5 : cause === "timeout" ? 3601 : 86_401 } }) };
      writeFileSync(join(work, DETACH_OUT), cause === "cut" ? '{"ok":' : JSON.stringify(cause === "incomplete" ? { ok: true } : { ok: false, error }));
      copyFileSync(join(kit.kit_dir, "verify", "out.json"), join(work, opened.uk.verifyOut));
      // As runStep writes it: the model record when the measuring began, before its result.
      writeVerifyModel(work, model, null, Date.now() - 60_000);
      // One of them as an agent's tool asks it: what sends again waits for a yes, and next holds none of it.
      const asked = cause === "proxy" ? (await callTool(updateCommand(d), { dir: s.home, model, post: true }) as any).structuredContent : null;
      const result: Updated = asked?.data ?? await updateKit(s.home, opts({ verify: true, post: true, model }), mcp, d);
      if (asked) expect([asked.next, asked.data.if_yes?.arguments]).toEqual([undefined, expect.objectContaining({ post: true, "report-sha256": result.verify!.sha256 })]);
      expect(api.verifies.has(run)).toBe(false);
      expect(result.state).toBe("switched");
      expect(readDetached(kit.kit_id)?.by).toBeUndefined();
      if (cause === "dns" || cause === "proxy") {
        expect(result.verify).toMatchObject({ posted: false, post_failed: true });
        expect(updateNext(result)[0]?.arguments).toMatchObject({ dir: kit.kit_dir, model, last: true, post: true, "report-sha256": result.verify!.sha256 });
      } else {
        expect(result.verify).toEqual({ verdict: "verified", gain_reached: { percent: 98, in_flight: 1 }, posted: false, server: null, post_unconfirmed: true,
          // A pause of up to a day is kept as RightNow named it. A longer one, or half a second, is nobody's word.
          ...(cause === "timeout" && { retry_after_s: 3601 }) });
        expect(updateNext(result).map(n => n.argv)).toEqual([["rightnow", "run", run, "--json"]]);
      }
    }
  });

  for (const change of ["report", "model", "driver", "runtime", "unfinished", "server", "engine-missing", "gpu-missing", "unchanged"]) {
    test(`the selected report stays current through the last machine check, ${change}`, async () => {
      const run = "run_late_" + change.replace("-", "_");
      const s = await served(run);
      await updateKit(s.kit, opts(), io, deps());
      const before = readHome(s.home);
      offer(run, "b");
      const kit = await pullKit({ session, id: run, dir: s.home, keys });
      const opened = await openKit(kit.kit_dir, keys);
      const work = ensureVerifyWork(kit.kit_id);
      const saved = join(work, opened.uk.verifyOut);
      writeDetached(work, { pid: endedPid, start: null, started_ms: Date.now() - 60_000,
        limit_s: 600, post: true, kit_dir: kit.kit_dir, by: "update" });
      writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: false, error: { code: "network", data: { cause: "dns" } } }));
      copyFileSync(join(kit.kit_dir, "verify", "out.json"), saved);
      const start = Date.now() - 30_000;
      const on = { driver: B200.gpu!.driver, engine: "vllm " + B200.engine!.version, gpus: "1 x " + B200.gpu!.name,
        hardware: { vendor: B200.gpu!.vendor, memory_gb: B200.gpu!.memory_gb, runtime: B200.gpu!.runtime } };
      writeVerifyModel(work, model, null, start, on, opened);
      const verify = running.verifyCommand;
      let reading = false, completed = false;
      const read = spyOn(running, "verifyCommand").mockImplementation(async (...args) => {
        reading = true;
        const v = await verify(...args);
        reading = false;
        completed = true;
        return v;
      });
      try {
        const machine = () => {
          if (reading && change === "engine-missing") return { ...B200, engine: null };
          if (reading && change === "gpu-missing") return { ...B200, gpu: null, gpus: [] };
          if (!completed) return B200;
          if (change === "driver") return { ...B200, gpu: { ...B200.gpu!, driver: "2.0" } };
          if (change === "runtime") return { ...B200, gpu: { ...B200.gpu!, runtime: "2.0" } };
          if (change === "report") writeFileSync(saved, JSON.stringify({ ...JSON.parse(readFileSync(saved, "utf8")), verdict: "failed" }));
          if (change === "model") writeVerifyModel(work, model, null, start + 1, on, opened);
          if (change === "unfinished") writeFileSync(join(work, VERIFY_ATTEMPT), "1");
          if (change === "server") writeVerifyPosted(opened, "below_our_measure", verifyOutSha(opened)!);
          return B200;
        };
        const result = await updateKit(s.home, opts({ verify: true, post: true, model }), mcp, {
          ...deps(), platform: "linux", machine,
        }).catch((e: CliError) => e);
        expect(completed).toBe(true);
        expect(api.verifies.has(run)).toBe(false);
        if (change === "unchanged") {
          expect(result).toMatchObject({ state: "switched", verify: { posted: false, post_failed: true } });
          expect(readHome(s.home)?.current).toBe("kit-" + kit.kit_id);
        } else {
          expect(readHome(s.home)).toEqual(before);
          expect(result).toBeInstanceOf(Error);
          expect((result as CliError).code).toBe(change.endsWith("missing") ? "update_not_verified" : "verify_not_run");
          expect((result as CliError).hint).not.toContain("--post");
          expect((result as CliError).next?.some(n => n.arguments?.post)).not.toBe(true);
        }
      } finally {
        read.mockRestore();
      }
    });
  }

  test("a contradictory saved pass cannot switch the kit, send it, or offer a retry of that send", async () => {
    const run = "run_upd_inconsistent";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, deps());
    const before = readHome(s.home);
    offer(run, "b");
    const kit = await pullKit({ session, id: run, dir: s.home, keys });
    const work = ensureVerifyWork(kit.kit_id);
    const saved = join(work, (await openKit(kit.kit_dir, keys)).uk.verifyOut);
    const report = JSON.parse(readFileSync(join(kit.kit_dir, "verify", "out.json"), "utf8"));
    report.loads[0].confirmed = false;
    writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: true, kit_dir: kit.kit_dir, by: "update" });
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { posted: false, verification_issue: "report_mismatch" } }) + "\n");
    writeFileSync(saved, JSON.stringify(report));
    writeVerifyModel(work, model);
    const last = await verifyKit(kit.kit_dir, { model, post: false, last: true }, io, { ...deps(), platform: "linux" });
    expect(last.exit).toBe("refused");
    expect(last.data).toMatchObject({ verification_issue: "report_mismatch", posted: false });
    expect(last.data).not.toHaveProperty("post_unconfirmed");
    expect(last.next).toBeUndefined();
    const result = await updateKit(s.home, opts({ verify: true, post: true, model }), mcp, { ...deps(), platform: "linux" })
      .catch((e: CliError) => e);
    expect(result).toMatchObject({ code: "update_not_verified", data: { posted: false, verification_issue: "report_mismatch" } });
    expect(readDetached(kit.kit_id)?.by).toBeUndefined();
    expect((result as CliError).next).toBeUndefined();
    expect(api.verifies.has(run)).toBe(false);
    expect(readHome(s.home)).toEqual(before);
  });

  test("a replaced check during an accepted send cannot switch the new kit or retry the send", async () => {
    const run = "run_upd_changed";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, deps());
    offer(run, "b");
    const kit = await pullKit({ session, id: run, dir: s.home, keys });
    const work = ensureVerifyWork(kit.kit_id);
    const saved = join(work, (await openKit(kit.kit_dir, keys)).uk.verifyOut);
    writeDetached(work, { pid: 2 ** 22 + 4000, start: null, started_ms: Date.now() - 60_000,
      limit_s: 600, post: false, kit_dir: kit.kit_dir, by: "update" });
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { posted: false } }) + "\n");
    copyFileSync(join(kit.kit_dir, "verify", "out.json"), saved);
    writeVerifyModel(work, model);
    const d = { ...deps(), platform: "linux" };
    const error = await duringSend(run, () => writeFileSync(saved, JSON.stringify({ ...JSON.parse(readFileSync(saved, "utf8")), verdict: "failed" })),
      () => updateKit(s.home, opts({ verify: true, post: true, model }), mcp, d).catch((e: CliError) => e));
    expect(error).toMatchObject({ code: "update_not_verified", data: { posted: true, receipt_saved: false, report_changed: true } });
    expect((error as CliError).next?.[0]?.arguments).toEqual({ dir: kit.kit_dir, model, last: true });
    expect(api.verifies.has(run)).toBe(true);
    expect(readHome(s.home)?.current).toBe("kit-" + run + "_a");
  });

  test("a verify that ended verified and sent its numbers switches, and says they were sent", async () => {
    const s = await served("run_upd22");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd22", "b");
    await pullKit({ session, id: "run_upd22", dir: s.home, keys });
    const kitB = join(s.home, "kit-run_upd22_b");
    const work = ensureVerifyWork("run_upd22_b");
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { verdict: "verified", posted: true } }) + "\n");
    writeDetached(work, { pid: endedPid, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: true, kit_dir: kitB, by: "update" });
    const checkedKit = await openKit(kitB, keys);
    // As runStep writes it: the model record when the measuring began, before its result.
    writeVerifyModel(work, model, null, Date.now() - 60_000);
    copyFileSync(join(kitB, "verify", "out.json"), join(work, checkedKit.uk.verifyOut));
    writeVerifyPosted(checkedKit.manifest.kit_id, "verified", verifyOutSha(checkedKit)!);
    const done = await updateKit(s.home, opts({ verify: true }), mcp, { ...deps(), platform: "linux" });
    expect(done).toMatchObject({ state: "switched", verify: { verdict: "verified", posted: true, server: "verified" } });
    expect(done.verify!.post_failed).toBeUndefined();
    expect(updateNext(done)).toEqual([]);
    expect(updateText(done, true)).toContain("passed its verify on this machine and the numbers were sent");
  });

  test("a verify whose CLI was killed hard after its program wrote a result: read once as stopped, and the same update starts a new one", async () => {
    const s = await served("run_upd24");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd24", "b");
    await pullKit({ session, id: "run_upd24", dir: s.home, keys });
    const kitB = join(s.home, "kit-run_upd24_b");
    const work = ensureVerifyWork("run_upd24_b");
    // It said it started, wrote its result, and never said it finished: its mark of a verify not finished stays.
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ event: "started", step: "verify" }) + "\n");
    writeDetached(work, { pid: endedPid, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: false, kit_dir: kitB, by: "update" });
    copyFileSync(join(kitB, "verify", "out.json"), join(work, (await openKit(kitB, keys)).uk.verifyOut));
    writeFileSync(join(work, VERIFY_ATTEMPT), String(Date.now() - 60_000));
    const d = { ...deps(), platform: "linux" };
    const e = (await updateKit(s.home, opts({ verify: true }), mcp, d).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["kit_step_stopped", "machine"]);
    expect(e.hint).toContain(`The same update starts a new verify: rightnow update ${pathWord(s.home)} --model ${pathWord(model)} --no-send.`);
    expect(e.next).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--no-send", "--json"], tool: "rightnow_update", arguments: { dir: s.home, model, "no-send": true } }]);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd24_a", previous: null });
    // Read once: the record is no longer the update's, so the next call starts a new verify instead of failing again.
    expect(readDetached("run_upd24_b")!.by).toBeUndefined();
  });
});

describe("in a shell, rightnow update --detach starts the new kit's verify in the background too", () => {
  test("--check under --json names the update with --detach; --detach answers verifying at once, and the same line again starts no other verify", async () => {
    const s = await served("run_upd31");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd31", "b");
    const kitB = join(s.home, "kit-run_upd31_b");
    // An agent's shell under --json: no MCP cap on how long one call waits.
    expect(io.waitCapS).toBeUndefined();

    // --check under --json: the update to run next starts its verify in the background. A person's line does not.
    const checked = await updateKit(s.home, opts({ check: true, model }), io, deps());
    expect(checked.state).toBe("available");
    expect(updateNext(checked, { detach: false, json: true })).toEqual([]);
    expect(checked.take?.arguments).toMatchObject({ dir: s.kit, model, detach: true, "expect-kit": "run_upd31_b" });
    expect(updateText(checked, true)).toContain(nextLine(checked.take!));

    // A stand-in for the CLI the verify runs as in the background: it runs until the test lets it end.
    const go = join(root, "go-run_upd31");
    const child = join(root, "waiting-child.ts");
    writeFileSync(child, `import { existsSync } from "node:fs";\nfor (let i = 0; i < 600 && !existsSync(${JSON.stringify(go)}); i++) await Bun.sleep(50);\nconsole.log(JSON.stringify({ argv: process.argv.slice(2) }));\n`);
    const d = { ...deps(), platform: "linux", self: ["bun", child] };
    expect(local.detachedRunning().map(r => r.kit_id)).toEqual([]);
    let started: Detached | null = null;
    try {
      const tool = updateCommand(d);
      const start = await tool.run(parse(checked.take!.argv.slice(1), new Set(tool.booleans)), io);
      const u = start.data;
      const checkedB = await openKit(kitB, keys);
      started = readDetached(checkedB);
      expect(u).toMatchObject({ state: "verifying", current: { kit_id: "run_upd31_a" }, new_kit: { kit_id: "run_upd31_b", dir: kitB }, verify: null });
      expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd31_a", previous: null });
      expect(started).toMatchObject({ by: "update", post: false, kit_dir: kitB });
      expect(detachedAlive(started!)).toBe(true);
      expect(start.next).toEqual([progress(kitB)]);
      expect(start.text).toContain(nextLine(progress(kitB)));

      // The update may target different weights. While it runs only the poll can name that model.
      const command = updateCommand(d);
      const pending = await command.run(parse(["update", s.home, "--model", model, "--detach", "--no-send"], new Set(command.booleans)), io);
      expect(pending.data).toMatchObject({ state: "verifying", new_kit: { dir: kitB }, serve: [] });
      expect(pending.next).toEqual([progress(kitB)]);
      expect(pending.text).not.toContain("kit serve");
      expect(pending.text).toContain("There is no recorded instruction to send this verification report.");
      const poll = await callTool(command, { dir: s.home, model, detach: true, "no-send": true });
      expect(poll).toMatchObject({ isError: false, structuredContent: {
        data: { state: "verifying", current: { dir: s.kit }, new_kit: { dir: kitB }, serve: [] },
        next: [watch(kitB)],
      } });
      expect(JSON.stringify(poll)).not.toContain("serve_env");

      // The same line again while it runs: still verifying, the same verify, no other started, nothing switched.
      const again = await updateKit(s.home, opts({ verify: true, detach: true, model }), io, d);
      expect(again).toMatchObject({ state: "verifying", new_kit: { kit_id: "run_upd31_b" } });
      expect(readDetached(checkedB)).toEqual(started);
      expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd31_a", previous: null });
    } finally {
      writeFileSync(go, "");
      const child = started ?? readDetached("run_upd31_b");
      for (let i = 0; i < 200 && child && detachedAlive(child); i++) await Bun.sleep(50);
    }
    expect(detachedAlive(started!)).toBe(false);
  }, 60_000);

  test("a check offers the update to a person only, and an explicit detached update answers verifying", async () => {
    const s = await served("run_upd32");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd32", "b");
    // A stand-in for the CLI the verify runs as in the background: it prints the arguments it was given, and ends.
    const child = join(root, "argv-child-upd32.ts");
    writeFileSync(child, "console.log(JSON.stringify({ argv: process.argv.slice(2) }));\n");
    const cmd = updateCommand({ ...deps(), platform: "linux", self: ["bun", child] });
    const call = (argv: string[], json: boolean) => cmd.run(parse(["update", s.home, ...argv], new Set(cmd.booleans)), { ...io, json });

    // An agent's shell: what --json prints for --check.
    const doc = resultBody(await call(["--check"], true)) as { data: { state: string }; next?: Next[] };
    expect(doc.data.state).toBe("available");
    expect(doc.next).toBeUndefined();

    // A person's shell: the same --check, with no --detach in the line it prints nor in next.
    const person = await call(["--check"], false);
    expect(person.text).toContain(`rightnow update ${pathWord(s.kit)} --model ${pathWord(model)} --expect-kit run_upd32_b`);
    expect(person.text).not.toContain("--detach");
    expect(person.next).toBeUndefined();

    // --detach starts the verification. The next line only reads it.
    let worker: Detached | null = null;
    try {
      const started = await call(["--detach"], false);
      worker = readDetached(await openKit(join(s.home, "kit-run_upd32_b"), keys));
      expect(started.data).toMatchObject({ state: "verifying", new_kit: { kit_id: "run_upd32_b" } });
      expect(worker).toMatchObject({ by: "update", kit_dir: join(s.home, "kit-run_upd32_b") });
      const status = progress(join(s.home, "kit-run_upd32_b"));
      expect(started.next).toEqual([status]);
      expect(started.text).toContain(nextLine(status));
      expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd32_a", previous: null });
    } finally {
      const record = worker ?? readDetached("run_upd32_b");
      for (let i = 0; i < 200 && record && detachedAlive(record); i++) await Bun.sleep(50);
    }
    expect(detachedAlive(worker!)).toBe(false);
  }, 60_000);
});

describe.skipIf(!linux)("rightnow update runs the new kit's verify on this machine first", () => {
  test("a kit that does not pass its verify switches nothing; a verified one switches and posts only with --post", async () => {
    const s = await served("run_upd09");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd09", "b", { verdict: "below_our_measure" });
    expect(await refused(updateKit(s.home, opts({ verify: true }), io, deps()))).toEqual({ code: "update_not_verified", exit: "failed" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd09_a", previous: null });
    expect(api.verifies.has("run_upd09")).toBe(false);

    offer("run_upd09", "c");
    const u = await updateKit(s.home, opts({ verify: true, post: true }), io, deps());
    expect(u).toMatchObject({ state: "switched", current: { kit_id: "run_upd09_c" }, previous: { kit_id: "run_upd09_a" }, verify: { verdict: "verified", posted: true, server: "verified" } });
    expect(api.verifies.has("run_upd09")).toBe(true);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd09_c", previous: "kit-run_upd09_a" });
    expect(updateText(u, true)).toContain("passed its verify on this machine and the numbers were sent");
  });

  test("a new kit priced on a load its verify did not measure switches nothing (row 4)", async () => {
    const s = await served("run_upd10");
    await updateKit(s.kit, opts(), io, deps());
    const uk = JSON.parse(ukManifest(null).toString("utf8"));
    uk.figures.priced_loads = [1, 8];
    const priced = withPlan(Buffer.from(JSON.stringify(uk))).uk;
    const kitFiles = files().map((f) => (f.path === "manifest.json" ? { ...f, data: priced } : f.path === "verify/out.json" ? { ...f, data: Buffer.from(JSON.stringify(measured(sha(priced)))) } : f));
    api.kits.set("run_upd10", makeKit("run_upd10", kitFiles, { kitId: "run_upd10_b" }));
    api.runKits.set("run_upd10", { kit_id: "run_upd10_b", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 });
    const e = await updateKit(s.home, opts({ verify: true }), io, deps()).catch((x) => x);
    expect([e.code, e.exit]).toEqual(["update_not_verified", "failed"]);
    expect(e.message).toContain("(it did not measure 8 requests at once, a load the kit was priced on)");
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd10_a", previous: null });
  });
});

describe("a kit is switched to only on its own verify that passed on the model folder", () => {
  let own = "";
  beforeAll(() => {
    own = join(root, "own model");
    mkdirSync(own);
    writeFileSync(join(own, "config.json"), "{}");
    writeFileSync(join(own, "model.safetensors"), "weights");
  });
  const mine = () => ({ ...deps(), env: { ...deps().env, MODEL: own } });

  /** That kit's verify, as it leaves its result on this machine: the folder it measured, then its passing result. */
  async function passed(dir: string, folder = own): Promise<void> {
    const kit = await openKit(dir, keys);
    const work = ensureVerifyWork(kit.manifest.kit_id);
    writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 1000, {}, kit);
    copyFileSync(join(kit.dir, "verify", "out.json"), join(work, kit.uk.verifyOut));
  }

  test("--no-verify of a public kit with a warm step: it warms, as a public kit warms before its verify, then nothing switches until its own verify passed", async () => {
    const run = "run_own_warm";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, mine());
    const before = readFileSync(join(s.home, HOME_FILE), "utf8");
    offer(run, "b", { warm: true });
    const fresh = join(s.home, `kit-${run}_b`);
    const steps: string[] = [];
    const runner = spyOn(local, "runStep").mockImplementation(async (_kit, name) => {
      steps.push(name);
      return { step: name, exit_code: 0, seconds: 0, log: "stand-in" };
    });
    try {
      const e = await updateKit(s.home, opts(), io, mine()).catch((x) => x);
      expect(e).toMatchObject({ code: "start_refused", exit: "refused", data: { reason: "not_verified" } });
      expect(e.hint).toContain("Nothing was switched. Running servers were left alone.");
      expect(steps).toEqual(["warm"]);
      expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
      await passed(fresh);
      expect(await updateKit(s.home, opts(), io, mine())).toMatchObject({ state: "switched", current: { kit_id: `${run}_b` }, warm: "warmed" });
      expect(steps).toEqual(["warm", "warm"]);
    } finally {
      runner.mockRestore();
    }
  });

  test("with no model folder named, a switch needs the new kit's own verify on the folder the kit in use can serve on", async () => {
    const run = "run_own_unnamed";
    const s = await served(run);
    const unnamed = () => ({ ...deps(), env: { PATH: process.env.PATH, HOME: root } });
    await updateKit(s.kit, opts(), io, mine());
    offer(run, "b");
    const fresh = (await pullKit({ session, id: run, dir: s.home, keys })).kit_dir;
    const other = join(root, "own other model");
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "config.json"), '{"other":true}');
    // The new kit verified on another folder than the one the kit in use serves on.
    await passed(fresh, other);
    const before = readFileSync(join(s.home, HOME_FILE), "utf8");
    // The kit in use never verified here: which folder this home serves cannot be told, so a folder must be named.
    const unknown = await updateKit(s.home, opts(), io, unnamed()).catch((x) => x);
    expect(unknown).toMatchObject({ code: "start_refused", exit: "refused", data: { reason: "folder_unnamed" } });
    expect(unknown.message).toBe("No model folder was named, and the kit in use has no verify that says which folder it serves. Nothing was switched.");
    expect(unknown.hint).toContain("--model");
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
    // The kit in use's own verify says the folder it serves: the new kit's verify measured another one.
    await passed(s.kit);
    const e = await updateKit(s.home, opts(), io, unnamed()).catch((x) => x);
    expect(e).toMatchObject({ code: "start_refused", exit: "refused", data: { reason: "other_folder" } });
    expect(e.hint).toContain(`kit verify ${pathWord(fresh)} --model ${pathWord(own)}`);
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
    // Its own verify on that folder: switched, and the restart serves it there.
    await passed(fresh);
    expect(await updateKit(s.home, opts(), io, unnamed())).toMatchObject({ state: "switched", current: { kit_id: `${run}_b` } });
  });

  test("update --no-verify to a newer kit that never verified switches nothing; after that kit's own verify it switches", async () => {
    const run = "run_own_fwd";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, mine());
    const before = readFileSync(join(s.home, HOME_FILE), "utf8");
    offer(run, "b");
    const fresh = join(s.home, `kit-${run}_b`);
    const e = await updateKit(s.home, opts(), io, mine()).catch((x) => x);
    expect(e).toMatchObject({ code: "start_refused", exit: "refused", data: { state: "withheld", ran: false, reason: "not_verified", model_status: "unconfirmed" } });
    expect(e.message).toBe("No verify of this kit is kept on this machine. Nothing was switched.");
    expect(e.hint).toContain("Nothing was switched. Running servers were left alone.");
    expect(e.hint).toContain(`kit verify ${pathWord(fresh)} --model ${pathWord(own)}`);
    expect(e.next).toEqual([{ argv: ["rightnow", "kit", "verify", fresh, "--model", own, "--json"], tool: "rightnow_kit_verify", arguments: { dir: fresh, model: own } }]);
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);
    // Over MCP, and named directly: the same.
    const tool = await callTool(updateCommand(mine()), { dir: s.home, "no-verify": true, model: own });
    expect(tool).toMatchObject({ isError: true, structuredContent: { error: { code: "start_refused", data: { reason: "not_verified" } } } });
    await expect(updateKit(fresh, opts(), io, mine())).rejects.toMatchObject({ code: "start_refused", data: { reason: "not_verified" } });
    // A verify of the kit in use never stands in for the new kit's.
    await passed(s.kit);
    await expect(updateKit(s.home, opts(), io, mine())).rejects.toMatchObject({ code: "start_refused" });
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(before);

    await passed(fresh);
    const u = await updateKit(s.home, opts(), io, mine());
    expect(u).toMatchObject({ state: "switched", current: { kit_id: `${run}_b` }, previous: { kit_id: `${run}_a` } });
    expect(readHome(s.home)).toMatchObject({ current: `kit-${run}_b`, previous: `kit-${run}_a` });
  });

  test("--back switches to the kit before only while its own verify still binds the folder; a file changed since refuses", async () => {
    const run = "run_own_back";
    const s = await served(run);
    await updateKit(s.kit, opts(), io, mine());
    offer(run, "b");
    await expect(updateKit(s.home, opts(), io, mine())).rejects.toMatchObject({ code: "start_refused" });
    const fresh = join(s.home, `kit-${run}_b`);
    await passed(fresh);
    expect((await updateKit(s.home, opts(), io, mine())).state).toBe("switched");
    const switched = readFileSync(join(s.home, HOME_FILE), "utf8");

    // The kit before served here once, and never verified: nothing is switched back.
    const e = await updateKit(s.home, opts({ back: true }), io, mine()).catch((x) => x);
    expect(e).toMatchObject({ code: "start_refused", exit: "refused", data: { reason: "not_verified" } });
    expect(e.hint).toContain("Nothing was switched. Running servers were left alone.");
    expect(e.hint).toContain(`kit verify ${pathWord(s.kit)} --model ${pathWord(own)}`);
    expect(e.hint).toContain("then go back again");
    expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(switched);

    await passed(s.kit);
    expect(await updateKit(s.home, opts({ back: true }), io, mine())).toMatchObject({ state: "switched_back", current: { kit_id: `${run}_a` } });
    expect(await updateKit(s.home, opts({ back: true }), io, mine())).toMatchObject({ state: "switched_back", current: { kit_id: `${run}_b` } });

    writeFileSync(join(own, "model.safetensors"), "other weights");
    try {
      const home = readFileSync(join(s.home, HOME_FILE), "utf8");
      // The home's own check of a changed folder answers first, as it did: nothing is switched either way.
      const changed = await updateKit(s.home, opts({ back: true }), io, mine()).catch((x) => x);
      expect(changed).toMatchObject({ code: "verify_not_run", data: { reason: "other_model" } });
      expect(changed.hint).toContain("Nothing was started or switched.");
      expect(readFileSync(join(s.home, HOME_FILE), "utf8")).toBe(home);
      // Stock stays open whatever the switch says.
      expect((await serverKit("rollback", s.home, { model: own, io }, { ...mine(), platform: "linux" })).data).toMatchObject({ ran: false });
    } finally {
      writeFileSync(join(own, "model.safetensors"), "weights");
    }
  });
});
