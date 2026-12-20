import { withBackground } from "./deploy-background.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toCredentials, type Session } from "../src/auth/session.ts";
import { CliError } from "../src/core/errors.ts";
import { emitError, errorBody, personHint, resultBody, type Io } from "../src/core/output.ts";
import { pathWord } from "./path-word.ts";
import { deploy, type DeploySteps } from "../src/kit/deploy.ts";
import { REAL_SYSTEM, type StartSystem } from "../src/kit/deploy-start.ts";
import { ANSWERED_REPOS, ENGINE_FILE, engineInstall, isEngineImage, isEngineWheels, keptEngine, signedEngine } from "../src/kit/engine.ts";
import { openKit, writeDetached, writeVerifyModel } from "../src/kit/local.ts";
import { pullKit } from "../src/kit/pull.ts";
import { checkKit, serverKit, verifyCommand, verifyKit } from "../src/kit/run.ts";
import { ensureVerifyWork } from "../src/kit/uk.ts";
import type { Report } from "../src/machine/doctor.ts";
import { fakeApi, makeKit, measured, sha, testKeys, ukManifest, type Fake, type KitFile, type KitFixture } from "./fake-api.ts";
import { withPlan } from "./verify-sample.ts";

/**
 * Where the engine a kit was made for comes from (kit/engine.ts): two optional members in one exact shape each, read in
 * the outer signed list or RightNow's answer beside the kit. The unsigned answer is read
 * only when the signed list says nothing. All images must come from an approved repository. Unsigned lines are
 * never a next step. When this machine's engine is another build, every kit step that says so gives the exact line. On the
 * right build nothing of it is printed.
 */

const keys = testKeys.keys;
const io: Io = { out: () => {}, err: () => {}, json: true };
const IMAGE = `vllm/vllm-openai@sha256:${"e".repeat(64)}`;
const OTHER_IMAGE = `ghcr.io/acme/engine_a/vllm.b@sha256:${"0".repeat(64)}`;
const NEWER_IMAGE = `vllm/vllm-openai@sha256:${"f".repeat(64)}`;
const WHEELS = `https://wheels.vllm.ai/${"a".repeat(40)}/`;
const PULL = `docker pull ${IMAGE}`;
const PIP = `pip install "vllm==0.11.0" --extra-index-url ${WHEELS}`;
const STEPS = [
  { argv: ["docker", "pull", IMAGE], tool: null, arguments: {} },
  { argv: ["pip", "install", "vllm==0.11.0", "--extra-index-url", WHEELS], tool: null, arguments: {} },
];
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [{ index: 0, memory_used_mib: 0, busy: false }] };
const OLD: Report = { ...B200, engine: { name: "vllm", version: "0.10.2" } };
const NONE: Report = { ...B200, engine: null };
const LINUX: StartSystem = { ...REAL_SYSTEM, platform: "linux", gpuPresent: () => true };

let root = "";
let model = "";
let api: Fake;
let session: Session;
const cacheWas = { XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA };

beforeAll(async () => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-engine-"));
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

interface Where { signed?: Record<string, unknown>; own?: Record<string, unknown>; answer?: Record<string, unknown>; run?: Record<string, unknown> }

/** A kit pulled as `rightnow kit pull` pulls it, with the two members in the places `w` names. */
async function pulled(run: string, w: Where = {}): Promise<string> {
  const { uk, plan } = withPlan(ukManifest(null, { more: w.own }));
  const files: KitFile[] = [
    { path: "manifest.json", data: uk },
    plan,
    { path: "serve.sh", data: Buffer.from("#!/bin/sh\necho serve\n"), executable: true },
    { path: "serve-stock.sh", data: Buffer.from("#!/bin/sh\necho stock\n") },
    { path: "verify/verify.py", data: Buffer.from('import shutil; shutil.copy("verify/out.json", "uk-verify-out.v1")\n') },
    { path: "verify/out.json", data: Buffer.from(JSON.stringify(measured(sha(uk)))) },
  ];
  api.kits.set(run, { ...makeKit(run, files, { signed: w.signed }), ...(w.answer ? { answer: w.answer } : {}) });
  if (w.run) api.runKits.set(run, w.run);
  return (await pullKit({ session, id: run, dir: join(root, run), keys })).kit_dir;
}

const refused = async (p: Promise<unknown>): Promise<CliError> => {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(CliError);
  return e as CliError;
};

describe("the two members, each in one exact shape", () => {
  test("an image is a repository by its digest, and the wheels are vLLM's own folder of one commit: anything else is not one", () => {
    for (const ok of [IMAGE, OTHER_IMAGE, `vllm@sha256:${"1".repeat(64)}`]) expect(isEngineImage(ok), ok).toBe(true);
    const digest = `@sha256:${"e".repeat(64)}`;
    for (const no of ["vllm/vllm-openai:nightly", `vllm/vllm-openai:v1${digest}`, `VLLM/x${digest}`, `https://x/y${digest}`, `-v/etc:/x${digest}`, `a b${digest}`, `a;rm${digest}`, `/a${digest}`, `a//b${digest}`,
      `host:5000/a${digest}`, `${IMAGE} --privileged`, `${IMAGE}\n`, `vllm@sha256:${"e".repeat(63)}`, `vllm@sha256:${"E".repeat(64)}`, "", null, 1, [IMAGE]]) expect(isEngineImage(no), String(no)).toBe(false);
    expect(isEngineWheels(WHEELS)).toBe(true);
    for (const no of [WHEELS.slice(0, -1), WHEELS.replace("https", "http"), `https://wheels.vllm.ai.evil.example/${"a".repeat(40)}/`, `https://wheels.vllm.ai/${"a".repeat(39)}/`, "https://wheels.vllm.ai/nightly/", `${WHEELS}x`, `${WHEELS} `, "", null]) {
      expect(isEngineWheels(no), String(no)).toBe(false);
    }
  });

  test("the contract's schema takes exactly what the CLI takes, and stays closed", () => {
    const schema = JSON.parse(readFileSync(join(import.meta.dir, "../contracts/rightnow-kit-manifest.v1.schema.json"), "utf8"));
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).not.toContain("engine_image");
    expect(schema.required).not.toContain("engine_wheels");
    for (const v of [IMAGE, OTHER_IMAGE, "vllm:latest", `-a@sha256:${"e".repeat(64)}`, `a/b/c/d/e@sha256:${"e".repeat(64)}`]) expect(new RegExp(schema.properties.engine_image.pattern).test(v), v).toBe(isEngineImage(v));
    for (const v of [WHEELS, WHEELS.replace(/\./g, "x"), `${WHEELS}simple/`]) expect(new RegExp(schema.properties.engine_wheels.pattern).test(v), v).toBe(isEngineWheels(v));
  });

  test("one line for each member present, the image first, and the wheels only for a kit made on vLLM", () => {
    const vllm = { engine: "vllm", engine_version: "0.34.1rc1.dev254+gde7cf7f8c" } as const;
    expect(engineInstall(vllm, { image: null, wheels: null })).toBeNull();
    expect(engineInstall(vllm, { image: IMAGE, wheels: null })).toEqual([PULL]);
    expect(engineInstall(vllm, { image: null, wheels: WHEELS })).toEqual([`pip install "vllm==0.34.1rc1.dev254+gde7cf7f8c" --extra-index-url ${WHEELS}`]);
    expect(engineInstall(vllm, { image: IMAGE, wheels: WHEELS })).toHaveLength(2);
    expect(engineInstall({ engine: "sglang", engine_version: "0.5.0" }, { image: IMAGE, wheels: WHEELS })).toEqual([PULL]);
  });

  test("the signed list takes them, refuses a malformed one, and still refuses any other member it does not know", async () => {
    const k = await openKit(await pulled("run_eng001", { signed: { engine_image: IMAGE, engine_wheels: WHEELS } }), keys);
    expect(k.engine).toEqual({ image: IMAGE, wheels: WHEELS, signed: true });
    const bad: Record<string, unknown>[] = [{ engine_image: "vllm/vllm-openai:latest" }, { engine_image: null }, { engine_wheels: "https://pypi.org/simple/" }, { engine_wheels: WHEELS, engine_index: WHEELS }, { engine: IMAGE }];
    for (const [i, signed] of bad.entries()) {
      const e = await refused(pulled(`run_engbad${i}`, { signed }));
      expect(e.code, JSON.stringify(signed)).toBe("kit_manifest_invalid");
      // The value itself is never said.
      expect(`${e.message} ${e.hint}`).not.toMatch(/latest|pypi\.org|wheels\.vllm/);
    }
  });

  test("an older inner manifest never supplies an installation source, even for a known repository", async () => {
    for (const [i, own] of [
      { engine_image: IMAGE, engine_wheels: WHEELS }, { engine_image: null }, { engine_image: OTHER_IMAGE },
      { engine_image: "vllm:latest" }, { engine_wheels: "http://wheels.vllm.ai/" },
    ].entries()) {
      const dir = await pulled(`run_engown${i}`, { own });
      expect((await openKit(dir, keys)).engine).toEqual({ image: null, wheels: null, signed: false });
      const check = await checkKit(dir, { model }, { keys, machine: () => OLD, env: {}, platform: "linux" });
      expect(check.data).not.toHaveProperty("engine_install");
      expect(JSON.stringify(resultBody(check)) + check.text).not.toMatch(/docker pull|pip install|wheels\.vllm|vllm:latest/);
    }
  });

  test("inner values cannot suppress a checked answer or turn it into a signed next step", async () => {
    for (const [i, own] of [
      { engine_image: IMAGE, engine_wheels: WHEELS }, { engine_image: null, engine_wheels: null },
      { engine_image: OTHER_IMAGE }, { engine_wheels: "invalid" },
    ].entries()) {
      const dir = await pulled(`run_engreply${i}`, { own, answer: { engine_image: NEWER_IMAGE } });
      expect(JSON.parse(readFileSync(join(dir, ENGINE_FILE), "utf8"))).toEqual({ engine_image: NEWER_IMAGE });
      expect((await openKit(dir, keys)).engine).toEqual({ image: NEWER_IMAGE, wheels: null, signed: false });
      const check = await checkKit(dir, { model }, { keys, machine: () => OLD, env: {}, platform: "linux" });
      expect(check.data).toMatchObject({ engine_install: [`docker pull ${NEWER_IMAGE}`], engine_install_signed: false });
      expect(resultBody(check).next).toBeUndefined();
    }
  });

  test("the run's reply for the same kit stays unsigned regardless of the inner file", async () => {
    const id = "run_engsame";
    const dir = await pulled(id, {
      own: { engine_image: IMAGE, engine_wheels: WHEELS },
      run: { kit_id: "kit_" + id, state: "ready", engine_image: NEWER_IMAGE },
    });
    expect((await openKit(dir, keys)).engine).toEqual({ image: NEWER_IMAGE, wheels: null, signed: false });
    const other = await pulled("run_engdiff", {
      own: { engine_image: IMAGE },
      run: { kit_id: "kit_" + id, state: "ready", engine_image: NEWER_IMAGE },
    });
    expect((await openKit(other, keys)).engine).toEqual({ image: null, wheels: null, signed: false });
  });
});

describe("RightNow's answer beside the kit, kept for a check with no network", () => {
  test("the kit's answer, else the run's newest kit when it is this one: kept in the kit folder, and a malformed member is dropped", async () => {
    const a = await pulled("run_eng010", { answer: { engine_image: IMAGE, engine_wheels: "https://pypi.org/simple/" } });
    expect(JSON.parse(readFileSync(join(a, ENGINE_FILE), "utf8"))).toEqual({ engine_image: IMAGE });
    expect((await openKit(a, keys)).engine).toEqual({ image: IMAGE, wheels: null, signed: false });
    const b = await pulled("run_eng011", { run: { kit_id: "kit_run_eng011", state: "ready", reason: "first", engine_image: IMAGE, engine_wheels: WHEELS } });
    expect((await openKit(b, keys)).engine).toEqual({ image: IMAGE, wheels: WHEELS, signed: false });
    // Another kit of the run, and an answer that says nothing (today's): nothing is kept.
    const c = await pulled("run_eng012", { run: { kit_id: "kit_another1", state: "ready", engine_image: IMAGE } });
    expect(existsSync(join(c, ENGINE_FILE))).toBe(false);
    const d = await pulled("run_eng013", { answer: { engine_image: null }, run: { kit_id: "kit_run_eng013", state: "ready", engine_image: null } });
    expect(existsSync(join(d, ENGINE_FILE))).toBe(false);
  });

  test("a signed list never borrows a missing or withheld member from the inner file or the answer", async () => {
    const d = await pulled("run_eng020", { signed: { engine_image: OTHER_IMAGE }, own: { engine_image: IMAGE, engine_wheels: WHEELS }, answer: { engine_image: IMAGE, engine_wheels: `https://wheels.vllm.ai/${"b".repeat(40)}/` } });
    expect((await openKit(d, keys)).engine).toEqual({ image: null, wheels: null, signed: true });
    const allowed = await pulled("run_eng020a", { signed: { engine_image: NEWER_IMAGE }, own: { engine_image: IMAGE } });
    expect((await openKit(allowed, keys)).engine).toEqual({ image: NEWER_IMAGE, wheels: null, signed: true });
    // One outer member is authoritative for both. An answer adds nothing beside it.
    for (const [i, [w, want]] of ([
      [{ signed: { engine_wheels: WHEELS } }, { image: null, wheels: WHEELS }],
      [{ signed: { engine_wheels: WHEELS }, own: { engine_image: IMAGE } }, { image: null, wheels: WHEELS }],
      [{ signed: { engine_image: NEWER_IMAGE }, own: { engine_wheels: WHEELS } }, { image: NEWER_IMAGE, wheels: null }],
    ] as [Where, { image: string | null; wheels: string | null }][]).entries()) {
      const run = `run_eng02${i + 1}`;
      const dir = await pulled(run, { ...w, answer: { engine_image: IMAGE } });
      // Nothing is kept or asked for such a kit, and a file put there by hand is not read either.
      expect(existsSync(join(dir, ENGINE_FILE)), run).toBe(false);
      expect(api.seen.some((x) => x.path === `/optimizations/${run}`), run).toBe(false);
      writeFileSync(join(dir, ENGINE_FILE), JSON.stringify({ engine_image: IMAGE, engine_wheels: WHEELS }), { mode: 0o600 });
      expect((await openKit(dir, keys)).engine, run).toEqual({ ...want, signed: true });
    }
  });

  test("a copied folder and the outer signed list give install steps only for the approved repositories", async () => {
    const digest = `@sha256:${"e".repeat(64)}`;
    const others = ["docker.io.evil.example/vllm/vllm-openai", "192.0.2.7/vllm/vllm-openai", "localhost/vllm/vllm-openai", "vllm/vllm-openai/x", "x/vllm/vllm-openai", "vllm", "ghcr.io/acme/vllm"].map((r) => r + digest);
    const copied = await pulled("run_eng025");
    for (const [i, image] of others.entries()) {
      const d = await pulled(`run_eng03x${i}`, { answer: { engine_image: image } });
      expect(existsSync(join(d, ENGINE_FILE)), image).toBe(false);
      writeFileSync(join(copied, ENGINE_FILE), JSON.stringify({ engine_image: image }), { mode: 0o600 });
      for (const dir of [d, copied]) {
        const r = await checkKit(dir, { model }, { keys, machine: () => OLD, env: {}, platform: "linux" });
        expect("engine_install" in (r.data as object), image).toBe(false);
        expect(JSON.stringify(resultBody(r)) + r.text, image).not.toMatch(/docker|sha256:/);
      }
    }
    for (const repo of ["vllm/vllm-openai", "lmsysorg/sglang"]) {
      writeFileSync(join(copied, ENGINE_FILE), JSON.stringify({ engine_image: repo + digest }), { mode: 0o600 });
      expect((await openKit(copied, keys)).engine).toEqual({ image: repo + digest, wheels: null, signed: false });
    }
    for (const [i, own] of [undefined, { engine_image: IMAGE }].entries()) {
      const dir = await pulled("run_eng026" + i, { signed: { engine_image: OTHER_IMAGE }, own, answer: { engine_image: IMAGE } });
      const opened = await openKit(dir, keys);
      expect(opened.engine).toEqual({ image: null, wheels: null, signed: true });
      const check = await checkKit(dir, { model }, { keys, machine: () => OLD, env: {}, platform: "linux" });
      expect(check.data).not.toHaveProperty("engine_install");
      expect(JSON.stringify(resultBody(check)) + check.text).not.toContain(OTHER_IMAGE);
      expect(JSON.stringify(resultBody(check)) + check.text).not.toContain("docker pull");
    }
  });

  test("installer suggestions keep each authorized digest intact and do not substitute another image", () => {
    const order = { engine: "vllm", engine_version: "0.11.0" } as const;
    for (const repo of ANSWERED_REPOS) {
      const image = repo + "@sha256:" + "b".repeat(64);
      expect(signedEngine({ engine_image: image })?.image).toBe(image);
      expect(engineInstall(order, { image, wheels: null })).toEqual(["docker pull " + image]);
    }
    expect(signedEngine({ engine_image: OTHER_IMAGE })?.image).toBeNull();
    expect(engineInstall(order, { image: OTHER_IMAGE, wheels: null })).toBeNull();
    expect(engineInstall(order, { image: OTHER_IMAGE, wheels: WHEELS })).toEqual([PIP]);
    expect(engineInstall(order, { image: IMAGE, wheels: WHEELS + "extra/" })).toEqual([PULL]);
  });

  test("a kit pulled before RightNow said it takes the answer on the next pull; the pull never fails for it", async () => {
    const d = await pulled("run_eng030");
    expect(existsSync(join(d, ENGINE_FILE))).toBe(false);
    api.runAnswers.set("run_eng030", { kit: { kit_id: "kit_run_eng030", engine_image: IMAGE } });
    const again = await pullKit({ session, id: "run_eng030", dir: join(root, "run_eng030"), keys });
    expect(again.already).toBe(true);
    expect((await openKit(d, keys)).engine.image).toBe(IMAGE);
  });

  test("every pull that gets an answer keeps that one: a corrected image replaces the first, none leaves no line, and a read that failed changes nothing", async () => {
    const run = "run_eng032";
    const d = await pulled(run, { run: { kit_id: `kit_${run}`, engine_image: IMAGE } });
    const pull = async (): Promise<string | null> => {
      expect((await pullKit({ session, id: run, dir: join(root, run), keys })).already).toBe(true);
      return (await openKit(d, keys)).engine.image;
    };
    expect((await openKit(d, keys)).engine.image).toBe(IMAGE);
    api.runKits.set(run, { kit_id: `kit_${run}`, engine_image: NEWER_IMAGE });
    expect(await pull()).toBe(NEWER_IMAGE);
    // An empty or damaged file is no answer: the good one takes its place.
    for (const text of ["", "{"]) {
      writeFileSync(join(d, ENGINE_FILE), text);
      expect(await pull()).toBe(NEWER_IMAGE);
    }
    // The run's newest kit is another one, which says nothing of this kit: what was kept stays.
    api.runKits.set(run, { kit_id: "kit_another2", engine_image: IMAGE });
    expect(await pull()).toBe(NEWER_IMAGE);
    for (const none of [null, undefined, "docker.io.evil.example/vllm/vllm-openai@sha256:" + "e".repeat(64)]) {
      writeFileSync(join(d, ENGINE_FILE), JSON.stringify({ engine_image: IMAGE }), { mode: 0o600 });
      api.runKits.set(run, { kit_id: `kit_${run}`, engine_image: none });
      expect(await pull(), String(none)).toBeNull();
      expect(existsSync(join(d, ENGINE_FILE)), String(none)).toBe(false);
    }
  }, 20_000);

  test("a run read that never answers holds a pull for one wait at most, is asked once, and changes nothing kept; a kit answer that says anything of the engine asks for none", async () => {
    const run = "run_eng033";
    let reads = 0;
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: (q) => {
      const u = new URL(q.url);
      if (u.pathname === `/optimizations/${run}`) {
        reads++;
        return new Promise<Response>(() => {});
      }
      return fetch(api.url + u.pathname, { headers: q.headers });
    } });
    const base = `http://127.0.0.1:${slow.port}`;
    const there: Session = { ...session, base, creds: { ...session.creds, api: base } };
    try {
      const d = await pulled(run);
      for (const first of [true, false]) {
        if (first) rmSync(d, { recursive: true, force: true });
        else writeFileSync(join(d, ENGINE_FILE), JSON.stringify({ engine_image: IMAGE }), { mode: 0o600 });
        reads = 0;
        const at = Date.now();
        expect((await pullKit({ session: there, id: run, dir: join(root, run), keys })).already).toBe(!first);
        // One wait is 5 s and a second would pass 10: a busy runner needed 6,009 ms for one.
        expect(Date.now() - at).toBeLessThan(9_000);
        expect(reads).toBe(1);
        expect((await openKit(d, keys)).engine.image).toBe(first ? null : IMAGE);
      }
      reads = 0;
      api.kits.set(run, { ...(api.kits.get(run) as KitFixture), answer: { engine_image: null } });
      await pullKit({ session: there, id: run, dir: join(root, run), keys });
      expect(reads).toBe(0);
    } finally {
      slow.stop(true);
    }
  }, 30_000);

  test("the kept file counts only in its exact shape: edited by hand into another line, it says nothing", async () => {
    const d = await pulled("run_eng031", { answer: { engine_image: IMAGE } });
    for (const text of ["not json", "[]", JSON.stringify({ engine_image: `${IMAGE}; rm -rf /` }), " ".repeat(5000)]) {
      writeFileSync(join(d, ENGINE_FILE), text);
      expect(keptEngine(d)).toEqual({ image: null, wheels: null });
      expect((await openKit(d, keys)).engine.image).toBeNull();
    }
  });
});

describe("when the engine here is another build, each step gives the exact line", () => {
  const both = { signed: { engine_image: IMAGE, engine_wheels: WHEELS } };
  const deps = (machine: Report) => ({ keys, machine: () => machine, env: {}, platform: "linux" });

  test("kit check: each line in the rows, engine_install and next, then the same check again", async () => {
    const d = await pulled("run_eng100", both);
    const r = await checkKit(d, { model }, deps(OLD));
    expect((r.data as { engine_install?: unknown }).engine_install).toEqual([PULL, PIP]);
    const lines = r.text!.split("\n").map((l) => l.trim());
    expect(lines).toContain(PULL);
    expect(lines).toContain(PIP);
    expect(lines.at(-1)).toBe(`Next: once that engine is here, rightnow kit check ${pathWord(d)} --model ${pathWord((r.data as { model_folder: string }).model_folder)}`);
    const next = resultBody(r).next as { argv: string[] }[];
    expect(next.slice(0, 2)).toEqual(STEPS);
    expect(next[2]!.argv.slice(1, 4)).toEqual(["kit", "check", d]);
    expect((r.data as { engine_install_signed?: unknown }).engine_install_signed).toBe(true);
  });

  test("lines only RightNow's answer names are given in text and data, marked as not signed, and are never a next step", async () => {
    const d = await pulled("run_eng109", { answer: { engine_image: IMAGE, engine_wheels: WHEELS } });
    const given = { engine_install: [PULL, PIP], engine_install_signed: false };
    const r = await checkKit(d, { model }, deps(OLD));
    expect(r.data).toMatchObject(given);
    expect(r.text).toContain(PULL);
    expect(r.text!.split("\n").at(-1)).toStartWith("Next: once that engine is here, rightnow kit check ");
    expect(resultBody(r).next).toBeUndefined();
    // Another engine build: the kit is not served, and the refusal carries the same lines, never as a next step.
    const serve = await serverKit("serve", d, { model, io }, deps(OLD)).catch((x) => x);
    expect(serve.code).toBe("kit_does_not_fit");
    expect(serve.data).toMatchObject(given);
    expect(errorBody("kit serve", serve).next).toBeUndefined();
    const k = await openKit(d, keys);
    const work = ensureVerifyWork(k.manifest.kit_id);
    // Keep the copy known but the model unknown. History alone would also suppress every step.
    writeDetached(work, { pid: 2 ** 22 + 4100, start: null, started_ms: Date.now() - 60_000, limit_s: 3600, post: false, kit_dir: k.dir });
    copyFileSync(join(k.dir, "verify", "out.json"), join(work, k.uk.verifyOut));
    const last = await verifyKit(d, { post: false, last: true }, io, deps(OLD));
    expect(last.data).toMatchObject(given);
    expect(last.text).toContain(PULL);
    // No known model folder. Neither installation nor Send is an executable step.
    expect(resultBody(last).next).toBeUndefined();
    const never = async (): Promise<never> => {
      throw new Error("nothing runs on another engine build");
    };
    const steps: DeploySteps = { pull: never, warm: never, verifyLast: never, verifyStart: never, line: never, check: (dir, m) => checkKit(dir, { model: m, tell: true }, deps(OLD)) };
    const e = await refused(deploy({ id: "run_eng109", dir: d, model, io }, steps, LINUX));
    expect(e.code).toBe("kit_does_not_fit");
    expect(e.hint).toContain(`Get vllm 0.11.0 with ${PULL} or ${PIP} then run the same line again`);
    expect(e.data).toMatchObject(given);
    expect(errorBody("deploy", e).next).toBeUndefined();
  }, 20_000);

  test("kit check with no engine read gives the lines too, and its next stays the kit's own step", async () => {
    const d = await pulled("run_eng101", { signed: { engine_image: IMAGE } });
    const r = await checkKit(d, { model }, deps(NONE));
    expect((r.data as { engine_install?: unknown }).engine_install).toEqual([PULL]);
    expect(r.text).toContain("if none is installed here, get it with:");
    expect(r.text).toContain("container or virtual environment");
    const preview = await serverKit("rollback", d, { model, io }, deps(NONE));
    expect(preview.text).toContain("The engine on this machine could not be read.");
    expect(preview.text).not.toContain("and the engine build.");
    expect(r.next!.map((n) => n.tool)).toEqual(["rightnow_kit_verify"]);
  });

  test("on the kit's own build, on another GPU, off Linux, and for a kit that names no engine, nothing of it is printed", async () => {
    const d = await pulled("run_eng102", both);
    const plain = await pulled("run_eng103");
    const h100: Report = { ...OLD, gpu: { ...B200.gpu!, name: "NVIDIA H100" } };
    for (const [dir, machine] of [[d, B200], [d, h100], [d, { ...OLD, os: "darwin" }], [plain, OLD]] as const) {
      const r = await checkKit(dir, { model }, deps(machine));
      expect("engine_install" in (r.data as object)).toBe(false);
      expect(JSON.stringify(resultBody(r)) + r.text).not.toMatch(/docker pull|pip install|"docker"/);
    }
  });

  test("kit serve on another engine build refuses, with the engine's lines in its hint, data and next; kit rollback, which runs stock, says none", async () => {
    const d = await pulled("run_eng104", both);
    const e = await serverKit("serve", d, { model, io }, deps(OLD)).catch((x) => x);
    expect(e.code).toBe("kit_does_not_fit");
    expect(e.data.engine_install).toEqual([PULL, PIP]);
    expect(e.hint).toContain(`Get its engine with ${PULL} or ${PIP}`);
    expect(errorBody("kit serve", e).next).toEqual(STEPS);
    expect(JSON.stringify(resultBody(await serverKit("serve", d, { model, io }, deps(B200))))).not.toContain("engine_install");
    expect(JSON.stringify(resultBody(await serverKit("rollback", d, { model, io }, deps(OLD))))).not.toContain("engine_install");
  });

  test("kit verify: before it measures for a person, and beside its numbers", async () => {
    const d = await pulled("run_eng105", both);
    const k = await openKit(d, keys);
    const work = ensureVerifyWork(k.manifest.kit_id);
    copyFileSync(join(k.dir, "verify", "out.json"), join(work, k.uk.verifyOut));
    // An old result without a kit folder is history. It cannot recommend installing or serving.
    const history = await verifyKit(d, { post: false, last: true }, io, deps(OLD));
    expect(history.exit).toBe("refused");
    expect(history.data).toMatchObject({ verification_issue: "copy_unconfirmed", verified_here: false });
    expect(history.text).not.toMatch(/docker pull|pip install/);
    expect(resultBody(history).next).toBeUndefined();

    writeVerifyModel(work, realpathSync(model), null, Date.now() - 5000, {}, k);
    const last = await verifyKit(d, { post: false, last: true }, io, deps(OLD));
    expect((last.data as { engine_install?: unknown }).engine_install).toEqual([PULL, PIP]);
    expect(last.text).toContain(`  ${PULL}\n  ${PIP}`);
    expect((resultBody(last).next as unknown[]).slice(0, 2)).toEqual(STEPS);
    expect("engine_install" in ((await verifyKit(d, { post: false, last: true }, io, deps(B200))).data as object)).toBe(false);
    const said: string[] = [];
    // Off Linux its program does not start: what is said before it is read all the same.
    await verifyCommand(d, { model, post: false, last: false }, { out: () => {}, err: (s) => said.push(s), json: false }, { ...deps(OLD), timeoutMs: 10_000 }).catch(() => {});
    expect(said.slice(1, 3)).toEqual([`  ${PULL}`, `  ${PIP}`]);
  }, 20_000);

  test("deploy: kit_does_not_fit carries the lines in its hint, error.data and next, and a terminal prints each whole on one line", async () => {
    const d = await pulled("run_eng106", both);
    const never = async (): Promise<never> => {
      throw new Error("nothing runs on another engine build");
    };
    const steps: DeploySteps = { pull: never, warm: never, verifyLast: never, verifyStart: never, line: never, check: (dir, m) => checkKit(dir, { model: m, tell: true }, deps(OLD)) };
    const e = await refused(deploy({ id: "run_eng106", dir: d, model, io }, steps, LINUX));
    expect([e.code, e.exit]).toEqual(["kit_does_not_fit", "machine"]);
    expect(e.hint).toContain(`Get vllm 0.11.0 with ${PULL} or ${PIP} then run the same line again where that engine runs: rightnow deploy run_eng106`);
    const body = errorBody("deploy", e) as { error: { data: Record<string, unknown> }; next: { argv: string[] }[] };
    expect(body.error.data.engine_install).toEqual([PULL, PIP]);
    expect(body.next.slice(0, 2)).toEqual(STEPS);
    expect(body.next[2]!.argv.slice(1, 3)).toEqual(["deploy", "run_eng106"]);
    const printed: string[] = [];
    emitError({ out: () => {}, err: (s) => printed.push(s), json: false }, "deploy", e);
    const lines = printed.join("\n").split("\n").map((l) => l.trim());
    expect(lines.some((l) => l.includes(PULL))).toBe(true);
    expect(lines.some((l) => l.includes(PIP))).toBe(true);
    expect(personHint(e)).not.toContain("--json");
    // On a kit that names no engine the hint is as it was.
    const plain = await pulled("run_eng107");
    const old = await refused(deploy({ id: "run_eng107", dir: plain, model, io }, steps, LINUX));
    expect(old.hint).toContain("Install vllm 0.11.0 on this machine, then run the same line again: rightnow deploy run_eng107");
    expect(errorBody("deploy", old).next).toBeUndefined();
  });

  test("deploy where no engine was read: the lines come with the verify it starts, and first in the hint of a step that failed", async () => {
    const d = await pulled("run_eng108", { signed: { engine_image: IMAGE } });
    const base: DeploySteps = {
      pull: async () => { throw new Error("the kit is here"); },
      check: (dir, m) => checkKit(dir, { model: m, tell: true }, deps(NONE)),
      warm: async () => { throw new Error("no warm step"); },
      verifyLast: async () => { throw new CliError("verify_not_run", "None is kept.", "not_found"); },
      verifyStart: async () => ({ command: "kit verify", data: { state: "running" }, text: "" }),
      line: async () => { throw new Error("not asked"); },
    };
    const r = await deploy({ id: "run_eng108", dir: d, model, io }, withBackground(base), LINUX);
    expect(r.data).toMatchObject({ state: "verifying", engine_install: [PULL] });
    expect(r.text).toContain(`  ${PULL}\n`);
    expect(r.next!.map((n) => n.tool)).toEqual(["rightnow_deploy"]);
    const failed = new CliError("kit_step_failed", "The kit's verify program stopped with code 127.", "machine", "Its log: /k/log", { data: { log: "/k/log", log_tail: ["sh: vllm: not found"] } });
    const e = await refused(deploy({ id: "run_eng108", dir: d, model, io }, { ...base, verifyStart: async () => { throw failed; } }, LINUX));
    expect(e.hint).toBe(`No engine was read on this machine. If none is installed, get vllm 0.11.0 with ${PULL} then run this again. Its log: /k/log`);
    expect(e.data).toMatchObject({ log: "/k/log", engine_install: [PULL] });
  });
});
