import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import type { Io } from "../src/core/output.ts";
import { readHome } from "../src/kit/home.ts";
import { openKit } from "../src/kit/local.ts";
import { pullKit } from "../src/kit/pull.ts";
import { serverKit, stepCommand, verifyCommand, verifyKit } from "../src/kit/run.ts";
import { updateKit, type UpdateOptions } from "../src/kit/update.ts";
import type { Report } from "../src/machine/doctor.ts";
import { fakeApi, makeKit, sampleOp, sha, testKeys, ukManifest, type Fake, type KitFile } from "./fake-api.ts";
import { withPlan } from "./verify-sample.ts";

/**
 * The whole customer road after the run, chained in one test against the fake API: pull the paid kit, check it, verify
 * it and post the numbers (it serves only after that), serve it, roll it back, then take the run's next kit with
 * `rightnow update` (verified here and posted before it is switched to), serve it through the kit home, and go back
 * with `--back`. tests/road.test.ts
 * runs the road before the kit (sign-in, runs, trace) through the CLI's own entry. Each piece has its own tests; this
 * one proves the pieces fit
 * (the folder pull leaves is the folder the programs accept, the posted body is what the server stores). The kit is in
 * The customer kit's shape. A kit's programs run only on Linux, so the chain
 * past `check` runs there.
 */

const linux = process.platform === "linux";
const io: Io = { out: () => {}, err: () => {}, json: true };
const terminal: Io = { ...io, json: false };
const keys = testKeys.keys;
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [{ index: 0, memory_used_mib: 0, busy: false }] };
const { uk: UK, plan } = withPlan(ukManifest("run_flow01", { more: { loads: [32] } }));
const OUT = {
  schema: "uk-verify-out.v1",
  kit: { run: "run_flow01", manifest_sha256: sha(UK) },
  started_epoch: 1796338800,
  seconds: 1200,
  machine: { gpu: "NVIDIA B200", gpu_type: "sm_100", driver: "580.65.06", engine: "0.11.0" },
  files: [],
  weights: { state: "same", files: 3, differs: [] },
  stock: { up: true, engine: "0.11.0", parity: { grade: "exact", prompts: 8, same: 8, same_ids: 8 }, loads: { "32": { tok_s_per_user: 80, requests: 640, errors: 0 } } },
  ours: { up: true, engine: "0.11.0", parity: { grade: "exact", prompts: 8, same: 8, same_ids: 8 }, loads: { "32": { tok_s_per_user: 98, requests: 640, errors: 0 } } },
  engaged: { state: "on", why: "", ops: [{ ...sampleOp, calls_in_compiled_code: 4 }] },
  loads: [{ load: 32, stock: 80, ours: 98, gain: 1.225, measured: { stock: 80, ours: 86, gain: 1.075 } }],
  parity: { stock: { grade: "exact" }, ours: { grade: "exact" }, sold: "exact" },
  verdict: "verified",
  why: "the answers are exact",
};

const sh = (s: string) => Buffer.from(`#!/bin/sh\n${s}\n`);
const FILES: KitFile[] = [
  { path: "manifest.json", data: UK },
  plan,
  { path: "serve.sh", data: sh('echo serving "$RIGHTNOW_KIT_ID" > "$RIGHTNOW_KIT_DIR/../state"; exec sleep 30') },
  { path: "serve-stock.sh", data: sh('echo stock > "$RIGHTNOW_KIT_DIR/../state"; exec sleep 30') },
  { path: "verify/verify.py", data: Buffer.from('import shutil; shutil.copy("verify/out.json", "uk-verify-out.v1")\n') },
  { path: "verify/out.json", data: Buffer.from(JSON.stringify(OUT)) },
];

let dir = "";
let api: Fake;
let session: Session;

// verify's work folder is in this user's cache folder (kit/uk.ts): the tests keep theirs in their own temp folder.
const cacheWas = process.env.XDG_CACHE_HOME;

beforeAll(async () => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  process.env.XDG_CACHE_HOME = join(dir, "cache");
  api = fakeApi();
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
  api.kits.set("run_flow01", makeKit("run_flow01", FILES));
});
afterAll(() => {
  api.stop();
  if (cacheWas === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = cacheWas;
  rmSync(dir, { recursive: true, force: true });
});

// The whole road in one test: many steps and processes, so the 5 s default is too short on a busy CI runner.
test("pull, check, verify --post, serve, rollback, update, serve the new kit, --back", async () => {
  const pulled = await pullKit({ session, id: "run_flow01", dir: join(dir, "kits"), keys });
  const kit = await openKit(pulled.kit_dir, keys);
  expect(kit.manifest.run_id).toBe("run_flow01");
  expect(kit.uk.optimized).toBe(true);
  if (!linux) return;
  const model = join(dir, "model");
  mkdirSync(model);
  const deps = { keys, machine: () => B200, session: async () => session, stopAfterMs: 700 };
  // Upgrade day is only an upgrade away from a kit that ran here: a first --run on a machine with another vllm refuses,
  // with the install lines, as before (the buyer paid for the kit, never for stock).
  const upgraded: Report = { ...B200, engine: { name: "vllm", version: "0.12.0" } };
  await expect(stepCommand(pulled.kit_dir, "serve", { io: terminal, model, run: true }, { ...deps, machine: () => upgraded })).rejects.toMatchObject({ code: "kit_does_not_fit" });
  // A first use starts nothing: an optimized kit serves only after its own verify passed on this model folder.
  await expect(stepCommand(pulled.kit_dir, "serve", { io: terminal, model }, deps)).rejects.toMatchObject({ code: "start_refused", data: { reason: "not_verified" } });
  expect(existsSync(join(pulled.kit_dir, "../state"))).toBe(false);
  const v = await verifyCommand(pulled.kit_dir, { model, post: true, last: false }, io, deps);
  expect(v.verdict).toBe("verified");
  const served = await stepCommand(pulled.kit_dir, "serve", { io: terminal, model }, deps);
  expect(served.run?.stopped).toBe(true);
  const state = () => readFileSync(join(pulled.kit_dir, "../state"), "utf8").trim();
  expect(state()).toBe("serving kit_run_flow01");
  const stored = api.verifies.get("run_flow01") as { kit: { sha256: string; kit_manifest_sha256: string }; loads: { ours: { tok_s_per_user: number } }[] };
  expect(stored.kit.sha256).toBe(kit.manifest.archive.sha256);
  expect(stored.kit.kit_manifest_sha256).toBe(sha(UK));
  expect(stored.loads[0]!.ours.tok_s_per_user).toBe(98);
  await stepCommand(pulled.kit_dir, "rollback", { io: terminal, model }, deps);
  expect(state()).toBe("stock");

  // Upgrade day: this machine's vLLM moved on, after the kit was verified here. The person's own line (--run, their
  // process manager's) keeps their server up as stock and says so, with the way back to the kit; asked only for the
  // line, serve still refuses with it, and another engine altogether (its stock program cannot run there) refuses too.
  const said: string[] = [];
  writeFileSync(join(pulled.kit_dir, "../state"), "none");
  const kept = await stepCommand(pulled.kit_dir, "serve", { io: { ...terminal, err: (s) => void said.push(s) }, model, run: true }, { ...deps, machine: () => upgraded });
  expect(state()).toBe("stock");
  expect(kept.stock).toBe(true);
  expect(kept.kitOn).toEqual({ on: false, why: "the engine build" });
  expect(said.join("\n")).toContain("The kit is OFF on this machine: its engine is now vllm 0.12.0, and the kit runs only on vllm 0.11.0. Stock serves on this same line, at stock's speed.");
  expect(said.join("\n")).toContain("To turn the kit on again, get vllm 0.11.0 back, then restart this line");
  // The process manager restarts the line again: the record the kit ran here is still there, so stock serves again.
  writeFileSync(join(pulled.kit_dir, "../state"), "none");
  const again = await stepCommand(pulled.kit_dir, "serve", { io: terminal, model, run: true }, { ...deps, machine: () => upgraded });
  expect(state()).toBe("stock");
  expect(again.stock).toBe(true);
  await expect(stepCommand(pulled.kit_dir, "serve", { io: terminal, model, run: false }, { ...deps, machine: () => upgraded })).rejects.toMatchObject({ code: "kit_does_not_fit" });
  const sglang: Report = { ...B200, engine: { name: "sglang", version: "0.5.0" } };
  await expect(stepCommand(pulled.kit_dir, "serve", { io: terminal, model, run: true }, { ...deps, machine: () => sglang })).rejects.toMatchObject({ code: "kit_does_not_fit" });

  // The run's next kit. `rightnow update` sets up the kit home on the kit in use, then takes the newer one beside it,
  // verifies it on this machine and posts the numbers before it names it; serving the home serves the new kit.
  const home = join(dir, "kits");
  const upd = (o: Partial<UpdateOptions>): UpdateOptions => ({ check: false, back: false, verify: false, post: false, model, ...o });
  api.runKits.set("run_flow01", { kit_id: "kit_run_flow01", state: "ready", reason: "first", created_utc: "2026-12-03T22:00:00Z", gain: 1.225 });
  expect((await updateKit(pulled.kit_dir, upd({}), io, deps)).state).toBe("up_to_date");
  const saved = await verifyKit(home, { last: true, post: false, model }, io, deps);
  const checked = saved.next?.find((n) => n.tool === "rightnow_kit_serve")?.argv[3];
  expect(checked).toBe(pulled.kit_dir);
  const pinned = ((await serverKit("serve", checked!, { model, io }, deps)).data as { line: string }).line.split(" ");
  expect(pinned.slice(0, 4)).toEqual(["rightnow", "kit", "serve", pulled.kit_dir]);
  api.verifies.delete("run_flow01");
  api.kits.set("run_flow01", makeKit("run_flow01", FILES, { kitId: "kit_run_flow01_b" }));
  api.runKits.set("run_flow01", { kit_id: "kit_run_flow01_b", state: "ready", reason: "kernels", created_utc: "2026-12-04T01:00:00Z", gain: 1.3 });
  expect((await updateKit(home, upd({ check: true }), io, deps)).state).toBe("available");
  const up = await updateKit(home, upd({ verify: true, post: true }), io, deps);
  expect(up).toMatchObject({ state: "switched", current: { kit_id: "kit_run_flow01_b" }, previous: { kit_id: "kit_run_flow01" }, verify: { verdict: "verified", posted: true, server: "verified" } });
  expect(readHome(home)).toMatchObject({ current: "kit-kit_run_flow01_b", previous: "kit-kit_run_flow01" });
  expect(api.verifies.has("run_flow01")).toBe(true);
  // A command taken from the explicit verified kit stays on it even after the home switches.
  await stepCommand(pinned[3]!, "serve", { io: terminal, model: pinned[5] }, deps);
  expect(state()).toBe("serving kit_run_flow01");
  // A process manager set up to follow the home still serves the new kit.
  const line = ((await serverKit("serve", home, { model, io }, deps)).data as { line: string }).line.split(" ");
  expect(line.slice(0, 4)).toEqual(["rightnow", "kit", "serve", home]);
  await stepCommand(line[3]!, "serve", { io: terminal, model: line[5] }, deps);
  expect(state()).toBe("serving kit_run_flow01_b");

  // --back names the kit before again, without asking the server; serving the home serves it.
  const calls = api.seen.length;
  expect((await updateKit(home, upd({ back: true }), io, deps)).state).toBe("switched_back");
  expect(api.seen.length).toBe(calls);
  expect(readHome(home)).toMatchObject({ current: "kit-kit_run_flow01", previous: "kit-kit_run_flow01_b" });
  await stepCommand(home, "serve", { io: terminal, model }, deps);
  expect(state()).toBe("serving kit_run_flow01");
}, 60_000);
