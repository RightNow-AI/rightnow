import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { parse } from "../src/core/args.ts";
import type { CliError } from "../src/core/errors.ts";
import type { Io } from "../src/core/output.ts";
import { HOME_FILE, readHome } from "../src/kit/home.ts";
import { openKit } from "../src/kit/local.ts";
import { pullKit } from "../src/kit/pull.ts";
import { serverKit } from "../src/kit/run.ts";
import { newestKit, UPDATE_COMMAND, updateHuman, updateKit, updateNext, updateText, type UpdateOptions } from "../src/kit/update.ts";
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
const cacheWas = process.env.XDG_CACHE_HOME;

beforeAll(async () => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  process.env.XDG_CACHE_HOME = join(root, "cache");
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
  if (cacheWas === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = cacheWas;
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
    expect(updateText(u, true)).toContain("faster kernels, same model and engine, measured 12% faster than stock on our GPU");
    // Next: take it, from the folder the serve line names, with the model's folder.
    expect(updateNext(u)).toEqual([{ argv: ["rightnow", "update", s.kit, "--model", model, "--json"], tool: "rightnow_update", arguments: { dir: s.kit, model } }]);
    expect(updateText(u, true)).toContain("Take it, on a GPU that is not serving: rightnow update ");
    // A kit ready to take is nothing for the person to do.
    expect(updateHuman(u)).toBeUndefined();
  });

  test("a newer kit that is not paid stops with the payment exit and changes nothing", async () => {
    const s = await served("run_upd03");
    offer("run_upd03", "b", { state: "payment_pending" });
    expect(await refused(updateKit(s.kit, opts(), io, deps()))).toEqual({ code: "kit_not_paid", exit: "payment" });
    expect(readdirSync(s.home)).toEqual(["kit-run_upd03_a"]);
    // The agent gets the step that is the person's: pay on the run's page, then the wait on the run.
    const e = (await updateKit(s.kit, opts(), io, deps()).catch((x) => x)) as CliError;
    expect(e.human).toMatchObject({ action: "pay", run: "run_upd03", link: "https://www.rightnowai.co/dashboard/optimizations/run_upd03", wait_command: "rightnow run run_upd03 --wait --json" });
    expect(e.next).toEqual([{ argv: ["rightnow", "run", "run_upd03", "--wait", "--json"], tool: "rightnow_run", arguments: { id: "run_upd03", wait: true } }]);
    // --check says the same, as a result: a newer kit to buy, with the same block.
    const checked = await updateKit(s.kit, opts({ check: true }), io, deps());
    expect(checked).toMatchObject({ state: "available", ready_to_take: false });
    expect(updateHuman(checked)).toEqual(e.human);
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

  test("the server must send the kit it listed as the newest", async () => {
    const s = await served("run_upd07");
    offer("run_upd07", "b", { listed: "run_upd07_c" });
    expect((await refused(updateKit(s.kit, opts(), io, deps()))).code).toBe("kit_not_newest");
    expect(readHome(s.home)).toBeNull();
  });

  test("a new kit made for another GPU is kept on disk but not switched to", async () => {
    const s = await served("run_upd08");
    await updateKit(s.kit, opts(), io, deps());
    offer("run_upd08", "b");
    expect(await refused(updateKit(s.home, opts(), io, deps(H100)))).toEqual({ code: "kit_does_not_fit", exit: "machine" });
    expect(readHome(s.home)).toMatchObject({ current: "kit-run_upd08_a", previous: null });
  });

  test("--check with --back, and --post without the verify, are usage errors", async () => {
    const run = (argv: string[]) => refused(UPDATE_COMMAND.run(parse(["update", ...argv], new Set(UPDATE_COMMAND.booleans)), io));
    expect((await run([root, "--check", "--back"])).exit).toBe("usage");
    expect((await run([root, "--post", "--no-verify"])).exit).toBe("usage");
  });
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
});
