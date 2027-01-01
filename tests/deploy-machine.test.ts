import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { parse } from "../src/core/args.ts";
import { CliError } from "../src/core/errors.ts";
import { errorBody, type Io } from "../src/core/output.ts";
import { deploy, type DeploySteps } from "../src/kit/deploy.ts";
import { REAL_SYSTEM, type StartSystem } from "../src/kit/deploy-start.ts";
import { checkKit } from "../src/kit/run.ts";
import type { Report } from "../src/machine/doctor.ts";
import { kitPullCommand } from "../src/remote.ts";
import { fakeApi, makeKit, signKit, stdFiles, testKeys, type Fake } from "./fake-api.ts";

// `rightnow deploy RUN` on a machine that cannot serve the kit, with the real kit pull (the test key only) and the real
// kit check, against the local fake API. An agent runs the same line again while the deploy moves on, so a machine that
// can never serve the kit must end the loop: exit 8, before anything is downloaded when the machine is not Linux.

const keys = testKeys.keys;
const io: Io = { out: () => {}, err: () => {}, json: true };
const LINUX: StartSystem = { ...REAL_SYSTEM, platform: "linux", gpuPresent: () => true };
const WINDOWS: StartSystem = { ...REAL_SYSTEM, platform: "win32" };
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [{ index: 0, memory_used_mib: 0, busy: false }] };
const H100: Report = { ...B200, gpu: { vendor: "nvidia", name: "NVIDIA H100 80GB HBM3", count: 1, memory_gb: 80, driver: "580.65.06", runtime: "13.0" } };
const OLD_ENGINE: Report = { ...B200, engine: { name: "vllm", version: "0.10.2" } };
const WIN: Report = { ...B200, os: "win32", gpu: null, engine: null };

let root = "";
let api: Fake;
let session: Session;

beforeAll(async () => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-deploy-machine-"));
  api = fakeApi();
  const env = { RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(root, "config"), RIGHTNOW_KEYCHAIN: "off" };
  await fetch(api.url + "/device/code", { method: "POST", body: "{}", headers: { "content-type": "application/json" } });
  api.approve();
  const t = await (await fetch(api.url + "/device/token", { method: "POST", body: JSON.stringify({ device_code: "x" }), headers: { "content-type": "application/json" } })).json();
  session = { base: api.url, creds: toCredentials(api.url, t), env, fixed: false };
});
afterAll(() => {
  api.stop();
  rmSync(root, { recursive: true, force: true });
});

/** deploy's steps as the CLI runs them: the kit pull command itself (its --gpu check included) and kit check, on `machine`. */
function real(machine: Report, calls: string[]): DeploySteps {
  const pull = kitPullCommand({ keys, session: async () => session });
  const never = (name: string) => async () => {
    calls.push(name);
    throw new Error(`${name} must not run on a machine that cannot serve the kit`);
  };
  return {
    pull: async (id, dir, io, gpu) => {
      calls.push(gpu === undefined ? "pull" : `pull --gpu ${gpu}`);
      return pull.run(parse(["kit", "pull", id, "--dir", dir, ...(gpu === undefined ? [] : ["--gpu", gpu])]), io);
    },
    check: async (dir, model) => {
      calls.push("check");
      return checkKit(dir, { model }, { keys, machine: () => machine, env: {} });
    },
    warm: never("warm"),
    verifyLast: never("verifyLast"),
    verifyStart: never("verifyStart"),
    line: never("line"),
  };
}

const refusal = async (p: Promise<unknown>): Promise<CliError> => {
  const e = await p.catch((x) => x);
  expect(e).toBeInstanceOf(CliError);
  return e as CliError;
};

describe("rightnow deploy on a machine that cannot serve the kit", () => {
  test("Windows: kit_os with exit 8 on every call, and nothing is downloaded", async () => {
    api.kits.set("run_dmwin1", makeKit("run_dmwin1", stdFiles()));
    const dir = join(root, "run_dmwin1");
    const hits = api.archiveHits;
    const asked = api.seen.length;
    const calls: string[] = [];
    for (let i = 0; i < 3; i++) {
      const e = await refusal(deploy({ id: "run_dmwin1", dir, io }, real(WIN, calls), WINDOWS));
      const doc = errorBody("deploy", e) as { ok: boolean; error: { code: string; exit: number; retry_safe: boolean; hint: string } };
      expect([doc.ok, doc.error.code, doc.error.exit, doc.error.retry_safe]).toEqual([false, "kit_os", 8, false]);
      expect(doc.error.hint).toContain("then run rightnow deploy run_dmwin1 --no-send --json.");
    }
    expect(calls).toEqual([]);
    expect(api.archiveHits).toBe(hits);
    expect(api.seen.length).toBe(asked);
    expect(existsSync(dir)).toBe(false);
  });

  test("Linux with another GPU: the kit is pulled and checked once, then kit_does_not_fit with exit 8 on every call", async () => {
    api.kits.set("run_dmh100", makeKit("run_dmh100", stdFiles()));
    const dir = join(root, "run_dmh100");
    const calls: string[] = [];
    const first = await refusal(deploy({ id: "run_dmh100", dir, io }, real(H100, calls), LINUX));
    expect([first.code, first.exit]).toEqual(["kit_does_not_fit", "machine"]);
    expect(first.message).toBe("The kit was made for 1x NVIDIA B200 with vllm 0.11.0.");
    expect(first.data).toMatchObject({ state: "does_not_fit", run: "run_dmh100", kit_dir: join(dir, "kit-kit_run_dmh100"), fits: { gpu: "false", engine: "true" }, made_for: { gpu: "sm_100", engine: "0.11.0" } });
    expect(first.data?.steps).toEqual([{ step: "pull", result: "done" }, { step: "check", result: "done" }]);
    const again = await refusal(deploy({ id: "run_dmh100", dir, io }, real(H100, calls), LINUX));
    expect([again.code, again.exit]).toEqual(["kit_does_not_fit", "machine"]);
    expect(again.data?.kit_dir).toBe(first.data?.kit_dir);
    expect(again.data?.steps).toEqual([{ step: "pull", result: "skipped" }, { step: "check", result: "done" }]);
    expect(calls).toEqual(["pull", "check", "check"]);
  });

  test("--gpu for a GPU type the run made no kit for: the folder holding the other kit is pulled for it, and refused", async () => {
    const dir = join(root, "run_dmh100");
    const calls: string[] = [];
    const e = await refusal(deploy({ id: "run_dmh100", dir, gpu: "h200", io }, real(H100, calls), LINUX));
    expect([e.code, e.exit]).toEqual(["kit_not_offered", "refused"]);
    expect(calls).toEqual(["pull --gpu h200"]);
  });

  test("a signed GPU mismatch names the intended machine and asks for review without retrying a different selection", async () => {
    api.kits.set("run_dmgpu2", makeKit("run_dmgpu2", stdFiles()));
    // The run lists a kit for this machine's GPU type too, as the detail of a one-job run does.
    api.detailAnswers.set("run_dmgpu2", { kits: [{ gpu_kind: "b200", state: "ready" }, { gpu_kind: "h100", state: "ready" }] });
    const dir = join(root, "run_dmgpu2");
    const calls: string[] = [];
    const first = await refusal(deploy({ id: "run_dmgpu2", dir, io }, real(H100, calls), LINUX));
    expect(first.code).toBe("kit_does_not_fit");
    expect(first.hint).toBe("Nothing was started. This machine's GPU is not the one the kit was made for, so running it again here changes nothing. Run rightnow deploy run_dmgpu2 --no-send --json on a Linux machine with 1x NVIDIA B200.");
    // This machine's own type given anyway: RightNow still sends the run's one kit, signed for a B200, so the pull refuses
    // it for h100 before anything is used, and names the machine the kit is for.
    const typed = await refusal(deploy({ id: "run_dmgpu2", dir, gpu: "h100", io }, real(H100, calls), LINUX));
    expect([typed.code, typed.exit]).toEqual(["kit_not_offered", "refused"]);
    expect(typed.hint).toContain("1x NVIDIA B200");
    expect(typed.hint).toContain("--gpu");
    expect(typed.hint).toContain("--dir");
    expect(typed.hint).not.toMatch(/rightnow (kit pull|deploy)/);
    expect(typed.next).toBeUndefined();
    expect(typed.data).toMatchObject({ gpu: "h100", kit_gpu: "NVIDIA B200", kit_gpu_count: 1 });
    expect(calls).toEqual(["pull", "check", "pull --gpu h100"]);
  });

  test("a kit folder and a --gpu that is only a part of its GPU's name: this computer's own GPU decides, and with none read the kit's name is said", async () => {
    const run = "run_dmsis1", k = makeKit(run, stdFiles()), list = JSON.parse(k.manifest);
    list.order.gpu_name = "NVIDIA B200 Ti";
    const manifest = JSON.stringify(list);
    api.kits.set(run, { ...k, manifest, signature: signKit(manifest, k.key_id) });
    const home = join(root, run), calls: string[] = [];
    const pull = kitPullCommand({ keys, session: async () => session });
    await pull.run(parse(["kit", "pull", run, "--dir", home]), io);
    const dir = join(home, `kit-kit_${run}`);
    const e = await refusal(deploy({ id: run, dir, gpu: "b200", io }, real({ ...B200, gpu: null, gpus: null }, calls), LINUX));
    expect([e.code, e.message]).toEqual(["kit_not_offered", "The kit in this folder is for NVIDIA B200 Ti."]);
    expect(e.hint).toBe("Nothing was started. b200 can be another GPU, and the GPU here could not be held against the kit's. If the kit's GPU is the one you mean, run the same line without --gpu.");
    // The sister card itself, read here: the kit was made for another GPU, and no line sends anybody on with the word that was typed.
    const other = await refusal(deploy({ id: run, dir, gpu: "b200", io }, real(B200, calls), LINUX));
    expect(other.code).toBe("kit_does_not_fit");
    expect(other.hint).toContain("with 1x NVIDIA B200 Ti");
    expect(other.hint).not.toContain("--gpu");
    expect(calls).toEqual(["check", "check"]);
  });

  test("Linux with another engine build: kit_does_not_fit, and the hint names the engine to install", async () => {
    api.kits.set("run_dmeng1", makeKit("run_dmeng1", stdFiles()));
    const dir = join(root, "run_dmeng1");
    const e = await refusal(deploy({ id: "run_dmeng1", dir, io }, real(OLD_ENGINE, []), LINUX));
    expect([e.code, e.exit]).toEqual(["kit_does_not_fit", "machine"]);
    expect(e.hint).toStartWith("Nothing was started. This machine's engine is not the one the kit was made for. Install vllm 0.11.0 on this machine, then run the same line again: rightnow deploy run_dmeng1 --dir ");
  });
});
