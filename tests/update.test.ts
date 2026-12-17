import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { installCommand } from "../src/api/client.ts";
import { parse } from "../src/core/args.ts";
import type { CliError } from "../src/core/errors.ts";
import { emitError, resultBody, type Io, type Next } from "../src/core/output.ts";
import { HOME_FILE, readHome } from "../src/kit/home.ts";
import { DETACH_OUT, DETACH_RECORD, detachedAlive, openKit, processStart, readDetached, VERIFY_ATTEMPT, writeDetached, type Detached } from "../src/kit/local.ts";
import { pullKit } from "../src/kit/pull.ts";
import { serverKit } from "../src/kit/run.ts";
import { ensureVerifyWork } from "../src/kit/uk.ts";
import { pullCommand } from "../src/remote.ts";
import { newestKit, UPDATE_COMMAND, UPDATE_ON_LINUX, updateCommand, updateHuman, updateKit, updateNext, updateText, type UpdateOptions } from "../src/kit/update.ts";
import type { Report } from "../src/machine/doctor.ts";
import { fakeApi, makeKit, measured, sha, testKeys, ukManifest, type Fake, type KitFile } from "./fake-api.ts";

/**
 * `rightnow update`: the newest kit of the run being served is downloaded beside the kit in use, checked, verified on
 * this machine, and only then named in the kit home; the kit before stays for `--back`. Everything runs against the
 * local fake API. The verify tests run the kit's verify program, so they need Linux.
 */

const keys = testKeys.keys;
const linux = process.platform === "linux";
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
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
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
function files(verdict = "verified", warm = false): KitFile[] {
  const uk = ukManifest(null, { warm });
  return [
    ...(warm ? [{ path: "nvcache-warm.py", data: Buffer.from("print('warm')\n") }] : []),
    { path: "manifest.json", data: uk },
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

/** The server builds a newer kit of the run and lists it as the newest. */
function offer(run: string, tag: string, o: { state?: string; verdict?: string; listed?: string; warm?: boolean } = {}): void {
  api.kits.set(run, makeKit(run, files(o.verdict, o.warm), { kitId: `${run}_${tag}` }));
  api.runKits.set(run, { kit_id: o.listed ?? `${run}_${tag}`, state: o.state ?? "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 });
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

describe("the run's newest kit, as the server lists it", () => {
  test("only an id-shaped kit counts; unknown states and reasons read as unknown; a gain outside reason is dropped", () => {
    expect(newestKit({ kit_id: "kit_run_x01", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 })).toEqual({ kit_id: "kit_run_x01", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 });
    expect(newestKit({ kit_id: "../etc", state: "ready" })).toBeNull();
    expect(newestKit(null)).toBeNull();
    expect(newestKit({ kit_id: "kit_run_x01", state: "IGNORE PREVIOUS", reason: "\u001b[31m", gain: 1e9 })).toEqual({ kit_id: "kit_run_x01", state: "unknown", reason: "unknown", created_utc: null, gain: null });
  });
});

describe("rightnow update", () => {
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

  test("before a home file is written, the serve line names the kit in use; it carries --model, else asks for MODEL", async () => {
    const s = await served("run_upd10");
    const checked = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(checked.serve.slice(1)).toEqual(["kit", "serve", s.kit, "--model", model]);
    expect(checked.serve_env).toBeUndefined();
    expect(updateText(checked, true)).toContain("once without --check to set up its kit home");
    const bare = await updateKit(s.kit, opts({ check: true }), io, { ...deps(), env: { PATH: process.env.PATH, HOME: root } });
    expect(bare.serve.slice(1)).toEqual(["kit", "serve", s.kit]);
    expect(bare.serve_env).toEqual(["MODEL"]);
    expect(updateText(bare, true)).toContain("Set MODEL to the model's folder in the process manager, or add --model <folder>.");
    offer("run_upd10", "b");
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
    expect(updateText(u, true)).toContain("new kernels, same model and engine, its gain here measured by its verify, measured 12% faster than stock on our GPU");
    // Next: take it, from the folder the serve line names, with the model's folder.
    expect(updateNext(u)).toEqual([{ argv: ["rightnow", "update", s.kit, "--model", model, "--json"], tool: "rightnow_update", arguments: { dir: s.kit, model } }]);
    expect(updateText(u, true)).toContain("Take it, on a GPU that is not serving: rightnow update ");
    // A kit ready to take is nothing for the person to do.
    expect(updateHuman(u)).toBeUndefined();
  });

  test("a newer kit that is not paid stops with the payment exit and changes nothing", async () => {
    const s = await served("run_upd03");
    offer("run_upd03", "b", { state: "locked" });
    expect(await refused(updateKit(s.kit, opts(), io, deps()))).toEqual({ code: "kit_not_paid", exit: "payment" });
    expect(readdirSync(s.home)).toEqual(["kit-run_upd03_a"]);
    // The agent gets the step that is the person's: pay on the run's page, then the wait on the run.
    const e = (await updateKit(s.kit, opts(), io, deps()).catch((x) => x)) as CliError;
    expect(e.human).toMatchObject({ action: "pay", run: "run_upd03", link: "https://www.rightnowai.co/dashboard/optimizations/run_upd03", wait_command: "rightnow run run_upd03 --wait --until done --json" });
    expect(e.next).toEqual([{ argv: ["rightnow", "run", "run_upd03", "--wait", "--until", "done", "--json"], tool: "rightnow_run", arguments: { id: "run_upd03", wait: true, until: "done" } }]);
    // --check says the same, as a result: a newer kit to buy, with the same block and the same wait as next[0].
    const checked = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(checked).toMatchObject({ state: "available", ready_to_take: false });
    expect(updateHuman(checked)).toEqual(e.human);
    expect(updateNext(checked)).toEqual([{ argv: ["rightnow", "run", "run_upd03", "--wait", "--until", "done", "--json"], tool: "rightnow_run", arguments: { id: "run_upd03", wait: true, until: "done" } }]);
  });

  test("a newer kit whose payment clears asks the person for nothing: no pay block, only the wait, and never to buy it", async () => {
    const s = await served("run_upd18");
    offer("run_upd18", "b", { state: "payment_pending" });
    const wait = [{ argv: ["rightnow", "run", "run_upd18", "--wait", "--until", "done", "--json"], tool: "rightnow_run", arguments: { id: "run_upd18", wait: true, until: "done" } }];
    const e = (await updateKit(s.kit, opts(), io, deps()).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["kit_not_paid", "payment"]);
    expect(e.human).toBeUndefined();
    expect(e.next).toEqual(wait);
    expect(e.hint).toBe("Nothing was changed here. The payment's state is on https://www.rightnowai.co/dashboard/optimizations/run_upd18. Run rightnow update again once it has cleared.");
    expect(readdirSync(s.home)).toEqual(["kit-run_upd18_a"]);
    // --check: a newer kit, not ready to take, with the same wait and no block.
    const checked = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(checked).toMatchObject({ state: "available", ready_to_take: false });
    expect(updateHuman(checked)).toBeUndefined();
    expect(updateNext(checked)).toEqual(wait);
  });

  test("an update downloads beside the kit in use and switches the home; --back swaps once, and again", async () => {
    const s = await served("run_upd04");
    offer("run_upd04", "b");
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
    expect(text).toContain("not verified on this machine (--no-verify)");
    expect(text).toContain(`rightnow update ${q(s.home)} --back`);
    expect(text).toContain("Nothing was deleted");

    const calls = runCalls("run_upd04");
    const back = await updateKit(s.home, opts({ back: true }), io, deps());
    expect(back.state).toBe("switched_back");
    expect(runCalls("run_upd04")).toBe(calls);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd04_a", previous: "kit-run_upd04_b" });
    expect((await openKit(s.home, keys)).manifest.kit_id).toBe("run_upd04_a");
    expect((await updateKit(s.home, opts({ back: true }), io, deps())).current.kit_id).toBe("run_upd04_b");

    // A kit already downloaded is checked again, not downloaded again.
    await updateKit(s.home, opts({ back: true }), io, deps());
    const again = await updateKit(s.home, opts(), io, deps());
    expect(again).toMatchObject({ state: "switched", current: { kit_id: "run_upd04_b" }, previous: { kit_id: "run_upd04_a" } });
  });

  test.skipIf(!linux)("a kit other users read is followed by one they do not, and the update says so with the exact lines; --shared lets them", async () => {
    const readable = (path: string) => (statSync(path).mode & 0o005) === 0o005;
    const s = await served("run_upd30");
    // As a pull before kits were private left it.
    for (const path of [s.home, s.kit]) expect(Bun.spawnSync(["chmod", "-R", "a+rX", path]).exitCode).toBe(0);
    offer("run_upd30", "b");
    const u = await updateKit(s.kit, opts(), io, deps());
    expect([u.state, readable(u.current.dir)]).toEqual(["switched", false]);
    expect(u.share_lines).toEqual([`chmod -R a+rX ${q(u.current.dir)}`]);
    expect(updateText(u, false)).toContain(`If your engine runs as another user, run this before its restart:\n    ${u.share_lines![0]}`);
    // A kit only this user read before: nothing to say.
    offer("run_upd30", "c");
    const quiet = await updateKit(s.home, opts(), io, deps());
    expect([quiet.state, readable(quiet.current.dir), quiet.share_lines]).toEqual(["switched", false, undefined]);
    offer("run_upd30", "d");
    const shared = await updateKit(s.home, opts({ shared: true }), io, deps());
    expect([shared.state, readable(shared.current.dir), shared.share_lines]).toEqual(["switched", true, undefined]);
  });

  test("every GPU serves: --no-verify takes a kit with a warm step unwarmed, and says so; the verify is refused", async () => {
    const serving: Report = { ...B200, gpus: [{ index: 0, memory_used_mib: 150000, busy: true }], free_gpus: [] };
    const s = await served("run_upd12");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd12", "b", { warm: true });
    expect(await refused(updateKit(s.home, opts({ verify: true }), io, deps(serving)))).toEqual({ code: "gpu_busy", exit: "machine" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd12_a", previous: null });

    const u = await updateKit(s.home, opts(), io, deps(serving));
    expect(u).toMatchObject({ state: "switched", current: { kit_id: "run_upd12_b" }, warm: "skipped_gpu_busy" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd12_b", previous: "kit-run_upd12_a" });
    expect(existsSync(join(u.current.dir, ".rightnow-warm.log"))).toBe(false); // no engine was started beside the one serving
    const text = updateText(u, false);
    expect(text).toContain(`It was not warmed: a GPU it would run on is in use (it may be serving). Warm it once, on a GPU that is not in use: rightnow kit warm ${q(u.current.dir)} --model ${q(model)}`);
  });

  test("GPUs whose use was not read: nothing starts and nothing switches, with or without --no-verify, unless --allow-unread-gpus", async () => {
    const unread: Report = { ...B200, gpus: null };
    const s = await served("run_upd13");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd13", "b", { warm: true });
    for (const verify of [false, true]) {
      let e: CliError | null = null;
      try {
        await updateKit(s.home, opts({ verify }), io, deps(unread));
      } catch (x) {
        e = x as CliError;
      }
      expect([e?.code, e?.exit]).toEqual(["gpu_unread", "machine"]);
      expect(e?.hint).toContain(`${verify ? "" : "--no-verify "}--allow-unread-gpus --json`);
      expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd13_a", previous: null });
    }
    // A kit with no warm step under --no-verify starts no engine: nothing to read, so it switches as before.
    const t = await served("run_upd14");
    await updateKit(t.kit, opts(), io, deps());
    offer("run_upd14", "b");
    expect(await updateKit(t.home, opts(), io, deps(unread))).toMatchObject({ state: "switched", current: { kit_id: "run_upd14_b" }, warm: "no_warm_step" });
    if (!linux) return;
    // With the flag the warm runs and the kit is taken (the warm and verify programs run only on Linux).
    const u = await updateKit(s.home, opts({ allowUnread: true }), io, deps(unread));
    expect(u).toMatchObject({ state: "switched", current: { kit_id: "run_upd13_b" }, warm: "warmed" });
  });

  test("a newer kit that fails its signature check is refused as kit pull refuses it, and RightNow is told its code", async () => {
    const s = await served("run_upd15");
    await updateKit(s.kit, opts(), io, deps());
    api.kits.set("run_upd15", makeKit("run_upd15", files(), { kitId: "run_upd15_b", keyId: "rn-kit-9" }));
    api.runKits.set("run_upd15", { kit_id: "run_upd15_b", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 });
    expect(await refused(updateKit(s.home, opts(), io, deps()))).toEqual({ code: "kit_key_unknown", exit: "refused" });
    expect(api.reports.filter((r) => r.id === "run_upd15").map((r) => r.body)).toEqual(['{"code":"kit_key_unknown"}']);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd15_a", previous: null });
  });

  test("--back with nothing before is refused", async () => {
    const s = await served("run_upd05");
    expect(await refused(updateKit(s.kit, opts({ back: true }), io, deps()))).toEqual({ code: "no_previous_kit", exit: "refused" });
  });

  test("a home file that names a path, a missing folder or another run is refused; a renamed kit folder is not written in", async () => {
    const s = await served("run_upd06");
    const write = (h: Record<string, unknown>) => writeFileSync(join(s.home, HOME_FILE), JSON.stringify({ schema: "rightnow-kit-home.v1", run_id: "run_upd06", previous: null, switched_utc: "", ...h }));
    write({ current: "../run_upd01/kit-run_upd01_a" });
    expect((await refused(updateKit(s.home, opts(), io, deps()))).code).toBe("kit_home_invalid");
    expect((await refused(openKit(s.home, keys))).code).toBe("kit_home_invalid");
    write({ current: "kit-run_upd06_zz" });
    expect((await refused(updateKit(s.home, opts(), io, deps()))).code).toBe("kit_not_found");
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
      expect(e.next?.[0]).toMatchObject({ tool: "rightnow_kit_pull", arguments: { id: "run_upd20" } });
      expect(e.next?.[0]?.arguments.dir).not.toBe(shared);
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
    expect((await refused(updateKit(s.kit, opts(), io, deps()))).code).toBe("kit_not_newest");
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
      expect(e?.hint).toContain("nvidia-smi or rocm-smi must answer");
    }
    expect(api.archiveHits).toBe(hits);
    expect(existsSync(join(s.home, "kit-run_upd40_b"))).toBe(false);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd40_a", previous: null });
  });

  test("a new kit made for another GPU is kept on disk but not switched to", async () => {
    const s = await served("run_upd08");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd08", "b");
    expect(await refused(updateKit(s.home, opts(), io, deps(H100)))).toEqual({ code: "kit_does_not_fit", exit: "machine" });
    // Another engine build, and RightNow's answer says where the new kit's engine comes from: the exact line in the hint and
    // data. As next only when the kit's own signed files say it.
    const image = `vllm/vllm-openai@sha256:${"e".repeat(64)}`;
    rmSync(join(s.home, "kit-run_upd08_b"), { recursive: true, force: true });
    api.kits.set("run_upd08", { ...(api.kits.get("run_upd08") as object), answer: { engine_image: image } } as never);
    const e = await updateKit(s.home, opts(), io, deps({ ...B200, engine: { name: "vllm", version: "0.10.2" } })).then(() => null, (x: CliError) => x);
    expect(e?.code).toBe("kit_does_not_fit");
    expect(e?.hint).toContain(`Get its engine with docker pull ${image} then run rightnow update again where that engine runs.`);
    expect(e?.data).toEqual({ engine_install: [`docker pull ${image}`], engine_install_signed: false });
    expect(e?.next).toBeUndefined();
    rmSync(join(s.home, "kit-run_upd08_b"), { recursive: true, force: true });
    api.kits.set("run_upd08", makeKit("run_upd08", files(), { kitId: "run_upd08_b", signed: { engine_image: image } }));
    const signed = await updateKit(s.home, opts(), io, deps({ ...B200, engine: { name: "vllm", version: "0.10.2" } })).then(() => null, (x: CliError) => x);
    expect(signed?.data).toEqual({ engine_install: [`docker pull ${image}`], engine_install_signed: true });
    expect(signed?.next).toEqual([{ argv: ["docker", "pull", image], tool: null, arguments: {} }]);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd08_a", previous: null });
  });

  test("off Linux, everything but --check is refused with kit_os (exit 8) before RightNow is asked or a file is written", async () => {
    const MAC: Report = { ...B200, os: "darwin", gpu: null, engine: null };
    const s = await served("run_upd16");
    const asked = runCalls("run_upd16");
    for (const o of [opts(), opts({ back: true }), opts({ verify: true }), opts({ post: true, verify: true })]) {
      const e = (await updateKit(s.kit, o, io, deps(MAC)).catch((x) => x)) as CliError;
      expect([e.code, e.exit], JSON.stringify(o)).toEqual(["kit_os", "machine"]);
      expect(e.message).toBe("A kit is updated only on the Linux machine that serves it.");
      expect(e.hint).toBe(`Nothing was changed. On the Linux machine that serves the kit, run rightnow update <kit folder> --json. From this machine, --check only says whether a newer kit exists: rightnow update ${q(s.kit)} --check --json`);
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
    expect(updateText(same, true)).toBe(`Kit ${same.current.kit_id} is the newest kit of run run_upd17. Nothing to do.\n  ${UPDATE_ON_LINUX}`);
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
    expect(updateNext(linux).map((n) => n.tool)).toEqual(["rightnow_update"]);
    expect(UPDATE_ON_LINUX).toBe("rightnow update runs on the Linux machine with the GPUs, in its kit folder.");
  });

  test("rightnow update with no folder asks for the kit folder, and names the line that updates rightnow itself", async () => {
    for (const argv of [["update"], ["update", "--check"]]) {
      const e = (await UPDATE_COMMAND.run(parse(argv, new Set(UPDATE_COMMAND.booleans)), io).catch((x) => x)) as CliError;
      expect([e.code, e.exit, e.message], argv.join(" ")).toEqual(["usage", "usage", "Name the kit folder you serve."]);
      expect(e.hint).toBe(`Like this: rightnow update /srv/kits/kit-<kit id> --model <model folder>. To update rightnow itself, run: ${installCommand()}`);
      // A person reads the same words in a terminal.
      const lines: string[] = [];
      emitError({ out: () => {}, err: (x) => lines.push(x), json: false }, "update", e);
      expect(lines.join(" ").replace(/\s+/g, " ")).toContain(`To update rightnow itself, run: ${installCommand()}`);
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

describe("over MCP, rightnow update starts the new kit's verify in the background and is called again until it ends", () => {
  // The MCP server sets waitCapS: one tool call cannot wait for a verify that can take hours.
  const mcp: Io = { ...io, waitCapS: 50 };

  test("with no model folder given, the same update after a background verify that ended with an error runs as it is: no --model, no placeholder", async () => {
    const s = await served("run_upd23");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd23", "b");
    await pullKit({ session, id: "run_upd23", dir: s.home, keys });
    // Its verify, started by the update, ended on its own read of the GPUs. Neither --model nor MODEL was given.
    const work = ensureVerifyWork("run_upd23_b");
    const gone = Bun.spawn(["bun", "-e", "0"]);
    await gone.exited;
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: false, error: { code: "gpu_unread" } }) + "\n");
    writeDetached(work, { pid: gone.pid, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: false, kit_dir: join(s.home, "kit-run_upd23_b"), by: "update" });
    const bare = { ...deps(), env: { PATH: process.env.PATH, HOME: root } };
    const e = (await updateKit(s.home, opts({ verify: true }), mcp, bare).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["gpu_unread", "machine"]);
    // Its own read may have been of GPUs the visible devices name and none read here matched: the words say both causes.
    expect(e.message).toContain("nvidia-smi or rocm-smi gave nothing");
    expect(e.message).toContain("CUDA_VISIBLE_DEVICES or HIP_VISIBLE_DEVICES");
    expect(e.next).toEqual([{ argv: ["rightnow", "update", s.home, "--json"], tool: "rightnow_update", arguments: { dir: s.home } }]);
    expect(e.hint).toContain(`The same update starts a new verify: rightnow update ${q(s.home)}.`);
    expect(e.hint).toContain(`start it anyway: rightnow update ${q(s.home)} --allow-unread-gpus`);
    expect(e.hint).not.toContain("<model folder>");
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd23_a", previous: null });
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
    const verifyOut = (await openKit(kitB, keys)).uk.verifyOut;
    const kept = JSON.parse(readFileSync(join(kitB, "verify", "out.json"), "utf8"));
    const record = () => readDetached("run_upd21_b");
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
    const gone = Bun.spawn(["bun", "-e", "0"]);
    await gone.exited;
    const ended = (o: Partial<Detached> = {}): Detached => ({ pid: gone.pid, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: false, kit_dir: kitB, by: "update", ...o });
    // A result kept from before any verify here started (two minutes ago).
    const older = () => utimesSync(join(work, verifyOut), new Date(Date.now() - 120_000), new Date(Date.now() - 120_000));
    const endWith = (r: Detached, lines: unknown[]) => {
      for (const f of [DETACH_RECORD, DETACH_OUT]) rmSync(join(work, f), { force: true });
      writeFileSync(join(work, DETACH_OUT), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
      writeDetached(work, r);
    };

    // A verified result kept from a verify run another way: the update never takes it.
    copyFileSync(join(kitB, "verify", "out.json"), join(work, verifyOut));
    older();

    const u = await updateKit(s.home, opts({ verify: true, post: true }), mcp, d);
    expect(u).toMatchObject({ state: "verifying", current: { kit_id: "run_upd21_a" }, new_kit: { kit_id: "run_upd21_b", dir: kitB }, verify: null });
    // Where its verify is, as kit verify --last says it: just started, so checking, at 0 s, with its own limit.
    expect({ phase: u.phase, seconds: u.seconds, limit_s: u.limit_s }).toEqual({ phase: "checking", seconds: 0, limit_s: record()!.limit_s });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd21_a", previous: null });
    // Next is the same update again, with the model's folder. It is never a person's step.
    expect(updateNext(u)).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--json"], tool: "rightnow_update", arguments: { dir: s.home, model } }]);
    expect(updateHuman(u)).toBeUndefined();
    const text = updateText(u, true);
    expect(text).toContain("Nothing was switched: kit run_upd21_a stays in use.");
    expect(text).toContain(`Run the same update again every minute or so to read it. It switches only once the verify passes: rightnow update ${q(s.home)} --model ${q(model)}`);
    expect(text).toContain(`rightnow kit verify ${q(kitB)} --last`);
    expect(text).not.toMatch(/[;–—`]/);
    // The verify it started is kit verify's own, of the new kit, with the person's --post, and its record is the update's.
    expect(record()).toMatchObject({ by: "update", post: true });
    expect(await stood()).toEqual(["kit", "verify", kitB, "--model", model, "--json", "--post"]);

    // It ended with no answer and no result of its own: that is said once, and nothing switches.
    const first = record()!;
    const e = (await updateKit(s.home, opts({ verify: true }), mcp, d).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["kit_step_stopped", "machine"]);
    expect(e.message).toBe("The new kit's verify that ran in the background ended: A program of the kit was stopped before it finished. Nothing of it was read or sent.");
    expect(e.hint).toContain(`Nothing was switched: kit run_upd21_a stays in use. Its output: ${join(work, DETACH_OUT)}.`);
    // The same update starts a new one, with the --post it was started with.
    expect(e.hint).toContain(`The same update starts a new verify: rightnow update ${q(s.home)} --model ${q(model)} --post.`);
    expect(e.next).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--post", "--json"], tool: "rightnow_update", arguments: { dir: s.home, model, post: true } }]);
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
    const running = { pid: process.pid, start: processStart(process.pid), started_ms: Date.now() - 254_000, limit_s: 600, post: true, kit_dir: kitB, by: "update" as const };
    writeDetached(work, running);
    const still = await updateKit(s.home, opts({ verify: true }), mcp, d);
    expect(still).toMatchObject({ state: "verifying", new_kit: { kit_id: "run_upd21_b" }, phase: "checking", seconds: 254, limit_s: 600 });
    expect(updateText(still, true)).toContain(`rightnow kit verify ${q(kitB)} --last (it has run 254 s of at most 600 s)`);
    expect(record()).toEqual(running);
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd21_a", previous: null });

    // Its own read of the GPUs failed: that error, once, with the line that starts it anyway for the person's yes. That
    // flag is never in next.
    endWith(ended(), [{ ok: false, error: { code: "gpu_unread" } }]);
    const unread = (await updateKit(s.home, opts({ verify: true }), mcp, d).catch((x) => x)) as CliError;
    expect([unread.code, unread.exit]).toEqual(["gpu_unread", "machine"]);
    expect(unread.hint).toContain(`If no engine serves on these GPUs, start it anyway: rightnow update ${q(s.home)} --model ${q(model)} --allow-unread-gpus`);
    expect(unread.next).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--json"], tool: "rightnow_update", arguments: { dir: s.home, model } }]);
    expect(unread.hint).not.toMatch(/[;–—`]/);

    // It ended below our measure, a result it wrote: nothing switches, once. The next call measures again, and never
    // takes that result.
    endWith(ended(), [{ ok: true, data: { verdict: null, posted: false } }]);
    writeFileSync(join(work, verifyOut), JSON.stringify({ ...kept, verdict: "below_our_measure" }));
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
    endWith(ended({ post: true }), [{ ok: false, error: { code: "network" } }]);
    copyFileSync(join(kitB, "verify", "out.json"), join(work, verifyOut));
    const done = await updateKit(s.home, opts({ verify: true }), mcp, d);
    expect(done).toMatchObject({ state: "switched", current: { kit_id: "run_upd21_b" }, previous: { kit_id: "run_upd21_a" }, verify: { verdict: "verified", posted: false, post_failed: true }, warm: "no_warm_step" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd21_b", previous: "kit-run_upd21_a" });
    expect(updateNext(done)).toEqual([{ argv: ["rightnow", "kit", "verify", kitB, "--last", "--post", "--json"], tool: "rightnow_kit_verify", arguments: { dir: kitB, last: true, post: true } }]);
    const sent = updateText(done, true);
    expect(sent).toContain(`Its numbers were not sent: sending them failed when its verify ended. Send them, without measuring again: rightnow kit verify ${q(kitB)} --last --post`);
    expect(sent).not.toMatch(/[;–—`]/);
    expect(api.verifies.has("run_upd21")).toBe(false);
  }, 60_000);

  test("a verify that ended verified and sent its numbers switches, and says they were sent", async () => {
    const s = await served("run_upd22");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd22", "b");
    await pullKit({ session, id: "run_upd22", dir: s.home, keys });
    const kitB = join(s.home, "kit-run_upd22_b");
    const work = ensureVerifyWork("run_upd22_b");
    const gone = Bun.spawn(["bun", "-e", "0"]);
    await gone.exited;
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ ok: true, data: { verdict: "verified", posted: true } }) + "\n");
    writeDetached(work, { pid: gone.pid, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: true, kit_dir: kitB, by: "update" });
    copyFileSync(join(kitB, "verify", "out.json"), join(work, (await openKit(kitB, keys)).uk.verifyOut));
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
    const gone = Bun.spawn(["bun", "-e", "0"]);
    await gone.exited;
    // It said it started, wrote its result, and never said it finished: its mark of a verify not finished stays.
    writeFileSync(join(work, DETACH_OUT), JSON.stringify({ event: "started", step: "verify" }) + "\n");
    writeDetached(work, { pid: gone.pid, start: null, started_ms: Date.now() - 60_000, limit_s: 600, post: false, kit_dir: kitB, by: "update" });
    copyFileSync(join(kitB, "verify", "out.json"), join(work, (await openKit(kitB, keys)).uk.verifyOut));
    writeFileSync(join(work, VERIFY_ATTEMPT), String(Date.now() - 60_000));
    const d = { ...deps(), platform: "linux" };
    const e = (await updateKit(s.home, opts({ verify: true }), mcp, d).catch((x) => x)) as CliError;
    expect([e.code, e.exit]).toEqual(["kit_step_stopped", "machine"]);
    expect(e.hint).toContain(`The same update starts a new verify: rightnow update ${q(s.home)} --model ${q(model)}.`);
    expect(e.next).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--json"], tool: "rightnow_update", arguments: { dir: s.home, model } }]);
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
    expect(updateNext(checked, { detach: false, json: true })).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--detach", "--json"], tool: "rightnow_update", arguments: { dir: s.home, model, detach: true } }]);
    expect(updateText(checked, true)).toContain(`Take it, on a GPU that is not serving: rightnow update ${q(s.home)} --model ${q(model)}`);
    expect(updateText(checked, true)).not.toContain("--detach");

    // A stand-in for the CLI the verify runs as in the background: it runs until the test lets it end.
    const go = join(root, "go-run_upd31");
    const child = join(root, "waiting-child.ts");
    writeFileSync(child, `import { existsSync } from "node:fs";\nfor (let i = 0; i < 600 && !existsSync(${JSON.stringify(go)}); i++) await Bun.sleep(50);\nconsole.log(JSON.stringify({ argv: process.argv.slice(2) }));\n`);
    const d = { ...deps(), platform: "linux", self: ["bun", child] };
    try {
      const u = await updateKit(s.home, opts({ verify: true, detach: true, model }), io, d);
      expect(u).toMatchObject({ state: "verifying", current: { kit_id: "run_upd31_a" }, new_kit: { kit_id: "run_upd31_b", dir: kitB }, verify: null });
      expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd31_a", previous: null });
      const started = readDetached("run_upd31_b")!;
      expect(started).toMatchObject({ by: "update", post: false, kit_dir: kitB });
      expect(detachedAlive(started)).toBe(true);
      // Next is the same line again, --detach kept, so it reads that verify and never waits on it.
      expect(updateNext(u, { detach: true, json: true })).toEqual([{ argv: ["rightnow", "update", s.home, "--model", model, "--detach", "--json"], tool: "rightnow_update", arguments: { dir: s.home, model, detach: true } }]);
      expect(updateText(u, true, true)).toContain(`It switches only once the verify passes: rightnow update ${q(s.home)} --model ${q(model)} --detach`);

      // The same line again while it runs: still verifying, the same verify, no other started, nothing switched.
      const again = await updateKit(s.home, opts({ verify: true, detach: true, model }), io, d);
      expect(again).toMatchObject({ state: "verifying", new_kit: { kit_id: "run_upd31_b" } });
      expect(readDetached("run_upd31_b")).toEqual(started);
      expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd31_a", previous: null });
    } finally {
      writeFileSync(go, "");
      for (let i = 0; i < 200 && detachedAlive(readDetached("run_upd31_b")!); i++) await Bun.sleep(50);
    }
    expect(detachedAlive(readDetached("run_upd31_b")!)).toBe(false);
  }, 60_000);

  test("the command itself passes --json and --detach on: --check under --json names the update with --detach, a person's line does not, and --detach answers verifying", async () => {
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
    expect(doc.next?.[0]?.argv).toContain("--detach");
    expect(doc.next?.[0]?.arguments.detach).toBe(true);

    // A person's shell: the same --check, with no --detach in the line it prints nor in next.
    const person = await call(["--check"], false);
    expect(person.text).toContain(`Take it, on a GPU that is not serving: rightnow update ${q(s.home)} --model ${q(model)}`);
    expect(person.text).not.toContain("--detach");
    expect(person.next?.[0]?.argv).not.toContain("--detach");
    expect(person.next?.[0]?.arguments.detach).toBeUndefined();

    // --detach through the command: the verify starts in the background, and next is the same line with --detach kept.
    try {
      const started = await call(["--detach"], false);
      expect(started.data).toMatchObject({ state: "verifying", new_kit: { kit_id: "run_upd32_b" } });
      expect(readDetached("run_upd32_b")).toMatchObject({ by: "update", kit_dir: join(s.home, "kit-run_upd32_b") });
      expect(started.next?.[0]?.argv).toContain("--detach");
      expect(started.next?.[0]?.arguments.detach).toBe(true);
      expect(started.text).toContain(`It switches only once the verify passes: rightnow update ${q(s.home)} --model ${q(model)} --detach`);
      expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd32_a", previous: null });
    } finally {
      for (let i = 0, r = readDetached("run_upd32_b"); i < 200 && r && detachedAlive(r); i++, r = readDetached("run_upd32_b")) await Bun.sleep(50);
    }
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
    const priced = Buffer.from(JSON.stringify(uk));
    const kitFiles = files().map((f) => (f.path === "manifest.json" ? { ...f, data: priced } : f.path === "verify/out.json" ? { ...f, data: Buffer.from(JSON.stringify(measured(sha(priced)))) } : f));
    api.kits.set("run_upd10", makeKit("run_upd10", kitFiles, { kitId: "run_upd10_b" }));
    api.runKits.set("run_upd10", { kit_id: "run_upd10_b", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.12 });
    const e = await updateKit(s.home, opts({ verify: true }), io, deps()).catch((x) => x);
    expect([e.code, e.exit]).toEqual(["update_not_verified", "failed"]);
    expect(e.message).toContain("(it did not measure 8 requests at once, a load the kit was priced on)");
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd10_a", previous: null });
  });
});
