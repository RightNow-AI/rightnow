import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { toCredentials, type Session } from "../src/auth/session.ts";
import type { AgentEvent, Io } from "../src/core/output.ts";
import { answers, healthUrl, servePort, kitOnIn, kitOnText, OFF_WHY, STAYS_OFF, watchKit, type KitOn } from "../src/kit/on.ts";
import { openKit, writeVerifyModel } from "../src/kit/local.ts";
import { pullKit } from "../src/kit/pull.ts";
import { serverKit } from "../src/kit/run.ts";
import { ensureVerifyWork, readUkKit, type KitOp } from "../src/kit/uk.ts";
import { modelListPaths } from "../src/kit/weights.ts";
import type { Report } from "../src/machine/doctor.ts";
import type { Manifest } from "../src/kit/manifest.ts";
import { fakeApi, makeKit, measured, testKeys, ukManifest, type Fake, type KitFile } from "./fake-api.ts";
import { withPlan } from "./verify-sample.ts";

/**
 * Whether the kit is on (kit/on.ts): its loader says so in the engine's log, one line a process, and turns itself off on a
 * GPU, an engine build or a model it was not made for. kit serve says it in one sentence, before a start it knows will
 * serve stock, and once the engine answers. It never stops or refuses the serve for it.
 */

const keys = testKeys.keys;
const B200: Report = { os: "linux", gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 1, memory_gb: 180, driver: "580.65.06", runtime: "13.0" }, engine: { name: "vllm", version: "0.11.0" }, checks: [], gpus: [{ index: 0, memory_used_mib: 0, busy: false }] };
const H100: Report = { ...B200, gpu: { ...B200.gpu!, name: "NVIDIA H100" } };
const OLD: Report = { ...B200, engine: { name: "vllm", version: "0.10.2" } };

// The lines as a kit's loader writes them in an engine's log: the parent process, then each worker under its own prefix.
const WAITS = "kitops loader ON | the kit's ops wait for the model | tp -1 rank -1 pid 4919";
const ON = "\u001b[0;36m(EngineCore_DP0 pid=5037)\u001b[0;0m kitops op_0001 ON | 36 of 36 layers | tp 1 rank 0 pid 5037";
const off = (reason: string, pid = 5037) => `(EngineCore_DP0 pid=${pid}) kitops loader OFF | ${reason}: the engine runs as stock | tp 1 rank 0 pid ${pid}`;
const GPU = off("this GPU is sm_90; the kit fits sm_100");
const ENGINE = off("this engine is vllm 0.10.2; the kit fits 0.11.0");
const MODEL = off("this model's hidden_size is 4096; the kit fits 2560");
const NOISE = ["INFO 12-13 21:49:04 [api_server.py:1977] vLLM API server version 0.11.0", "INFO: Started server process [4919]", "the kitchen is ON | fire", "toolkit loader OFF | not ours"];
/** A kit's ops, as its signed manifest.json names them: a loader writes an op's entry, or its id. */
const OPS: KitOp[] = [{ loader: "kitops", names: ["op_0001", "op_a"] }, { loader: "kitops", names: ["op_0002", "op_b"] }, { loader: "kitgen", names: ["op_0001", "op_g1"] }];
const log = (...lines: string[]) => [...NOISE, ...lines, "INFO: Application startup complete."].join("\n");
/** The kit's two other ops, by their own loaders. */
const ON2 = "(EngineCore_DP0 pid=5037) kitops op_0002 ON | 36 of 36 layers | tp 1 rank 0 pid 5037";
const GEN = "kitgen op_0001 ON | launched for the calls its table holds | pid 7 | at 1796338800.400";
const PART = "The kit is on in part on this machine, so the gain here can be smaller than the one measured.";

describe("the loader's lines in an engine's log", () => {
  const cases: [string, string, KitOn, string][] = [
    // The whole kit is on only when every op its signed manifest names said ON by its own loader, on every rank its line
    // names: one op of three is on in part.
    ["an op on, the others silent", log(WAITS, ON), { on: true, why: null, part: true }, PART],
    ["every op on, by its own loader", log(WAITS, ON, ON2, GEN), { on: true, why: null }, "The kit is on."],
    ["every op on, one of them on one of its two ranks only", log(WAITS, ON, ON2.replace("tp 1 rank 0", "tp 2 rank 0"), GEN), { on: true, why: null, part: true }, PART],
    ["every op on, on both ranks", log(WAITS, ON, ON2.replace("tp 1 rank 0", "tp 2 rank 0"), ON2.replace("tp 1 rank 0", "tp 2 rank 1"), GEN), { on: true, why: null }, "The kit is on."],
    ["an op named by its loader's other name", log(WAITS, ON, ON2, GEN.replace("kitgen op_0001", "kitgen op_g1")), { on: true, why: null }, "The kit is on."],
    ["kitgen's op_0001 said by kitops does not count for it", log(WAITS, ON, ON2), { on: true, why: null, part: true }, PART],
    ["off for the GPU", log(WAITS, GPU), { on: false, why: "the GPU" }, "The kit is OFF on this machine, so stock is serving: the GPU."],
    ["off for the engine build", log(ENGINE), { on: false, why: "the engine build" }, "The kit is OFF on this machine, so stock is serving: the engine build."],
    ["off for how the engine was started: its GPUs a model, which another build would not mend", log(WAITS, off("this engine runs 2 GPUs a model; the kit fits 1")), { on: false, why: "this machine" }, "The kit is OFF on this machine, so stock is serving."],
    ["off for how the engine was started: its cache's type", log(WAITS, off("this engine's KV cache is float16; the kit fits auto|bfloat16")), { on: false, why: "this machine" }, "The kit is OFF on this machine, so stock is serving."],
    ["off for the model", log(WAITS, MODEL), { on: false, why: "the model" }, "The kit is OFF on this machine, so stock is serving: the model."],
    ["off for a reason it does not know", log(off("KITOPS_OFF=1")), { on: false, why: "this machine" }, "The kit is OFF on this machine, so stock is serving."],
    ["an op on in one process and off in another", log(WAITS, ON, GPU), { on: false, why: "the GPU" }, "The kit is OFF on this machine, so stock is serving: the GPU."],
    ["one op on and another off", log(WAITS, ON, "kitops op_0002 OFF | 0 of 36 layers | tp 1 rank 0 pid 5037"), { on: true, why: null, part: true }, "The kit is on in part on this machine, so the gain here can be smaller than the one measured."],
    ["one op on and another off for the GPU, which is the whole process's", log(WAITS, ON, "kitops op_0002 OFF | this GPU is sm_90"), { on: false, why: "the GPU" }, "The kit is OFF on this machine, so stock is serving: the GPU."],
    ["one op on, another off, and a loader off in another process", log(WAITS, ON, "kitops op_0002 OFF | 0 of 36 layers", off("KITOPS_OFF=1", 5038)), { on: false, why: "this machine" }, "The kit is OFF on this machine, so stock is serving."],
    ["every op off", log(WAITS, "kitops op_0002 OFF | 0 of 36 layers | tp 1 rank 0 pid 5037"), { on: false, why: "this machine" }, "The kit is OFF on this machine, so stock is serving."],
    ["a known reason after an unknown one", log("kitops op_0002 OFF | 0 of 36 layers | tp 2 rank 1 pid 2", MODEL), { on: false, why: "the model" }, "The kit is OFF on this machine, so stock is serving: the model."],
    ["the loader's own ON line alone, which is no proof", log(WAITS), { on: null, why: null }, "Whether the kit is on could not be read from the engine's log."],
    ["no line", log(), { on: null, why: null }, "Whether the kit is on could not be read from the engine's log."],
    ["a generated kernel's loader, one op of three", log(GEN), { on: true, why: null, part: true }, PART],
  ];
  for (const [name, text, want, sentence] of cases) {
    test(`${name} reads ${want.on === null ? "not known" : want.on ? "on" : "off"}`, () => {
      expect(kitOnIn(text, OPS)).toEqual(want);
      expect(kitOnIn(text.replace(/\n/g, "\r\n"), OPS)).toEqual(want);
      expect(kitOnText(want)).toBe(sentence);
      // Never an op's name, nor a word of the reason.
      expect(kitOnText(want)).not.toMatch(/op_|sm_|layers|hidden_size|0\.10\.2/);
    });
  }

  test("an OFF line that does not stand alone reads off all the same: after unfinished text, joined to another, or after a move of the cursor", () => {
    const loaderOff = "kitops loader OFF | this GPU is sm_90; the kit fits sm_100: the engine runs as stock";
    for (const text of [`kitops op_0001 ON | ${loaderOff}`, `${ON}${loaderOff}`, `Loading 40%\u001b[A${loaderOff}`, `Loading 40%\u001b[K${loaderOff}`, `\u001b[2K\u001b[1;31m${loaderOff}`, `done${loaderOff}`]) {
      expect(kitOnIn(log(WAITS, ON, text), OPS), JSON.stringify(text)).toEqual({ on: false, why: "the GPU" });
    }
    // The other way round it is never more than was said: an ON joined to a word is no line of a loader.
    expect(kitOnIn(log(WAITS, "xkitops op_0001 ON | 36 of 36 layers"), OPS)).toEqual({ on: null, why: null });
  });

  test("only a kit's own loaders count, and on only for an op its signed manifest names", () => {
    expect(kitOnIn(log("INFO model says: kitten x ON | hello"), OPS)).toEqual({ on: null, why: null });
    expect(kitOnIn(log(WAITS, ON, ON2, GEN, "kitxyz a OFF | this GPU is sm_90"), OPS)).toEqual({ on: true, why: null });
    for (const other of ["kitops op_0009 ON | 1 of 1 layers", "kitgen op_0002 ON | launched", "kitops op_g1 ON | x"]) {
      expect(kitOnIn(log(WAITS, other), OPS), other).toEqual({ on: null, why: null });
      // A log cannot identify all the operations in an unreadable list.
      expect(kitOnIn(log(other), null), other).toEqual({ on: null, why: null });
    }
    expect(kitOnIn(log(WAITS, "kitops op_0009 ON | 1 of 1 layers"), null)).toEqual({ on: null, why: null });
    expect(kitOnIn(log(WAITS, "kitgen op_0009 ON | launched"), null)).toEqual({ on: null, why: null });
  });

  test("the measured GPU's memory is read from the kit's fit when it names it; any other shape refuses the kit", () => {
    const memoryIn = (gpu_memory_gb: unknown): unknown => {
      const dir = mkdtempSync(join(root, "mem-"));
      const fit = { model: { repo: "Qwen/Qwen3-4B", revision: "abc123", architecture: "Qwen3ForCausalLM", numbers: "bf16" }, gpu: "sm_100", engine: "0.11.0", kv_cache_dtype: "auto", ...(gpu_memory_gb === undefined ? {} : { gpu_memory_gb }) };
      writeFileSync(join(dir, "manifest.json"), ukManifest(null, { more: { fit } }));
      const paths = ["manifest.json", "serve.sh", "serve-stock.sh", "verify/verify.py"];
      try {
        return readUkKit(dir, { run_id: "run_mem001", files: paths.map((path) => ({ path, sha256: "a".repeat(64), bytes: 1, executable: false })) }).fit.gpu_memory_gb;
      } catch (e) {
        return (e as { code?: string }).code;
      }
    };
    expect([memoryIn(undefined), memoryIn(null), memoryIn(180), memoryIn(79.5)]).toEqual([null, null, 180, 79.5]);
    for (const no of [0, -1, 5000, "180", true]) expect(memoryIn(no), String(no)).toBe("kit_manifest_invalid");
  });

  test("a kit's GPU target is any maker's lowercase token, a chip no list knows included; any other shape refuses the kit", () => {
    const gpuIn = (gpu: unknown, gpu_vendor?: string): unknown => {
      const dir = mkdtempSync(join(root, "gpu-"));
      const fit = { model: { repo: "org/model", revision: "abc123", architecture: "SomeForCausalLM", numbers: "bf16" }, gpu, engine: "0.11.0", kv_cache_dtype: "auto" };
      writeFileSync(join(dir, "manifest.json"), ukManifest(null, { more: { fit } }));
      const paths = ["manifest.json", "serve.sh", "serve-stock.sh", "verify/verify.py"];
      try {
        const files = paths.map((path) => ({ path, sha256: "a".repeat(64), bytes: 1, executable: false }));
        return readUkKit(dir, { run_id: "run_gpu001", files, ...(gpu_vendor === undefined ? {} : { order: { gpu_vendor } as Manifest["order"] }) }).fit.gpu;
      } catch (e) {
        return (e as { code?: string }).code;
      }
    };
    for (const yes of ["sm_100", "sm_100a", "gfx950", "xa77", "tgt_9_x"]) expect(gpuIn(yes), yes).toBe(yes);
    for (const no of ["", "x", "SM_100", "sm 100", "sm-100", "../sm_100", "9xa", "a".repeat(33), 100, null, "sm_9", "sm_1000", "sm_100ab", "sm_"]) {
      expect(gpuIn(no), String(no)).toBe("kit_manifest_invalid");
    }
    // NVIDIA's form only on an NVIDIA order; another maker's token on any order the vendor check leaves to gpuFit.
    expect([gpuIn("sm_100", "nvidia"), gpuIn("sm_100", "amd"), gpuIn("xa77", "amd"), gpuIn("xa77", "nvidia")])
      .toEqual(["sm_100", "kit_manifest_invalid", "xa77", "xa77"]);
  });

  test("the ops are read from the kit's manifest.json: an op with no loader named is kitops', and a list with one it does not know is not read", () => {
    const opsIn = (ops: unknown): unknown => {
      const dir = mkdtempSync(join(root, "ops-"));
      writeFileSync(join(dir, "manifest.json"), ukManifest(null, { more: { ops } }));
      const paths = ["manifest.json", "serve.sh", "serve-stock.sh", "verify/verify.py"];
      return readUkKit(dir, { run_id: "run_ops001", files: paths.map((path) => ({ path, sha256: "a".repeat(64), bytes: 1, executable: false })) }).ops;
    };
    expect(opsIn([{ id: "op_b", entry: "op_0002" }, { id: "op_g1", entry: null, loader: "kitgen" }])).toEqual([{ loader: "kitops", names: ["op_0002", "op_b"] }, { loader: "kitgen", names: ["op_g1"] }]);
    for (const no of [undefined, null, [], {}, "op_b", [{ id: "op_b", loader: "kitnew" }], [{ id: "op b" }], [{ id: "op_b" }, 3]]) expect(opsIn(no), JSON.stringify(no)).toBeNull();
  });

  test("an op off beside one on is never read as on in part from a log that goes on past what was read", () => {
    const text = log(WAITS, ON, "kitops op_0002 OFF | 0 of 36 layers");
    expect(kitOnIn(text, OPS, false)).toEqual({ on: null, why: null });
    expect(kitOnIn(text, OPS, true)).toEqual({ on: true, why: null, part: true });
  });

  test("the reasons are closed words", () => {
    expect(OFF_WHY).toEqual(["the GPU", "the engine build", "the model", "this machine"]);
  });
});

describe("the address asked", () => {
  const serve = { port: 8000, ready_s: 1800, health: "/health" };
  test("the kit's own, with the port and host given to the engine; nothing is asked when one is not a word the CLI reads", () => {
    expect(healthUrl(serve)).toBe("http://127.0.0.1:8000/health");
    expect(healthUrl(serve, ["--max-model-len", "8192", "--port", "8001"])).toBe("http://127.0.0.1:8001/health");
    expect(healthUrl(serve, ["--port=8001", "--port=8002", "--host=0.0.0.0"])).toBe("http://127.0.0.1:8002/health");
    expect(healthUrl(serve, ["--host", "192.0.2.7"])).toBe("http://192.0.2.7:8000/health");
    for (const extra of [["--port"], ["--port", "x"], ["--port", "0"], ["--port=8123", "--port"], ["--port="],
      ["--port", "65536"], ["--port", "8e3"], ["--port=0x1f40"], ["--port=8000.0"], ["--port", " 8000"]]) {
      expect(servePort(serve, extra), extra.join(" ")).toBeNull();
      expect(healthUrl(serve, extra), extra.join(" ")).toBeNull();
    }
    for (const extra of [["--host"], ["--host", "evil.example/x?"], ["--host", "256.0.0.1"], ["--host=127.00.0.1"],
      ["--host=192.0.2.7", "--host"], ["--host="], ["--host", "127.0.0.1", "--host=1.0.0.256"]]) {
      expect(servePort(serve, extra)).toBe(8000);
      expect(healthUrl(serve, extra), extra.join(" ")).toBeNull();
    }
    expect(healthUrl(serve, ["--host=localhost", "--port=1"])).toBe("http://127.0.0.1:1/health");
    expect(healthUrl(serve, ["--port=65535", "--host", "::"])).toBe("http://127.0.0.1:65535/health");
    expect(healthUrl({ ...serve, health: null })).toBeNull();
  });

  test("only a 200 is an answer: not a redirect, an error, a body that never ends, a closed port or an address no machine has", async () => {
    let answer = (): Response => new Response("ok");
    const engine = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => answer() });
    const url = `http://127.0.0.1:${engine.port}/health`;
    try {
      expect(await answers(url)).toBe(true);
      answer = () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode("ok")) }));
      expect(await answers(url)).toBe(true);
      for (const status of [302, 404, 503]) {
        answer = () => new Response("", { status, headers: { location: "/" } });
        expect(await answers(url), String(status)).toBe(false);
      }
    } finally {
      engine.stop(true);
    }
    expect(await answers(url)).toBe(false);
    expect(await answers("http://999.1.1.1:8000/health")).toBe(false);
  }, 20_000);

  test("it is asked of this machine itself, never of the proxy the environment names", async () => {
    const asked: string[] = [];
    // A proxy that answers 200 to whatever it is sent. The look runs in a process of its own: a proxy set here would stay.
    const proxy = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (q) => (asked.push(q.url), new Response("ok")) });
    const engine = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("ok") });
    const gone = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("ok") });
    gone.stop(true);
    const via = `http://127.0.0.1:${proxy.port}`;
    const { NO_PROXY: _upper, no_proxy: _lower, ...env } = process.env;
    const code = `const { answers } = await import(${JSON.stringify(pathToFileURL(join(import.meta.dir, "../src/kit/on.ts")).href)}); console.log(await answers(process.env.UP), await answers(process.env.GONE));`;
    try {
      const child = Bun.spawn([process.execPath, "-e", code], { env: { ...env, HTTP_PROXY: via, http_proxy: via, UP: `http://127.0.0.1:${engine.port}/health`, GONE: `http://127.0.0.1:${gone.port}/health` }, stdout: "pipe", stderr: "inherit" });
      expect((await new Response(child.stdout).text()).trim()).toBe("true false");
      expect(asked).toEqual([]);
    } finally {
      engine.stop(true);
      proxy.stop(true);
    }
  }, 30_000);
});

let root = "";
let api: Fake;
let session: Session;
// A kit's verify keeps its result in this user's cache folder (kit/uk.ts): the tests keep theirs under their own folder.
const cacheWas = { XDG_CACHE_HOME: process.env.XDG_CACHE_HOME, LOCALAPPDATA: process.env.LOCALAPPDATA };

beforeAll(async () => {
  root = mkdtempSync(join(import.meta.dir, "../tmp-test-on-"));
  process.env.XDG_CACHE_HOME = process.env.LOCALAPPDATA = join(root, "cache");
  mkdirSync(join(root, "model"));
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

const until = async (ok: () => boolean, ms = 5_000): Promise<void> => {
  for (const by = Date.now() + ms; !ok() && Date.now() < by; ) await Bun.sleep(5);
};

describe("a watch of one start", () => {
  test("it waits until the engine answers, says what the log held by then, once, and never reads it again", async () => {
    let status = 503;
    const engine = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("x", { status }) });
    const path = join(root, "serve.log");
    writeFileSync(path, log(WAITS));
    const said: KitOn[] = [];
    const w = watchKit(`http://127.0.0.1:${engine.port}/health`, path, (k) => said.push(k), { ops: OPS, limitMs: 60_000, everyMs: 10 });
    try {
      await Bun.sleep(80);
      expect([said, w.read()]).toEqual([[], null]);
      appendFileSync(path, `\n${ON}\n${ON2}\n${GEN}\n`);
      status = 200;
      await until(() => said.length > 0);
      expect(said).toEqual([{ on: true, why: null }]);
      expect(w.read()).toEqual({ on: true, why: null });
      // What a request could put in the log later is never read.
      appendFileSync(path, `${GPU}\n`);
      await Bun.sleep(60);
      expect(said).toHaveLength(1);
      expect(w.read()?.on).toBe(true);
    } finally {
      w.stop();
      engine.stop(true);
    }
  });

  test("stopped before the engine answers it says nothing, and a log that does not read says it is not known", async () => {
    const engine = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("ok") });
    const url = `http://127.0.0.1:${engine.port}/health`;
    const said: KitOn[] = [];
    try {
      watchKit(url, join(root, "none.log"), (k) => said.push(k), { ops: OPS, limitMs: 60_000, everyMs: 10 }).stop();
      await Bun.sleep(60);
      expect(said).toEqual([]);
      const w = watchKit(url, join(root, "none.log"), (k) => said.push(k), { ops: OPS, limitMs: 60_000, everyMs: 10 });
      await until(() => said.length > 0);
      expect(said).toEqual([{ on: null, why: null }]);
      w.stop();
    } finally {
      engine.stop(true);
    }
  });

  test("a log longer than what is read can say off, and never on", async () => {
    const engine = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("ok") });
    const path = join(root, "long.log");
    const read = async (text: string, lost = false): Promise<KitOn> => {
      writeFileSync(path, text);
      const said: KitOn[] = [];
      const w = watchKit(`http://127.0.0.1:${engine.port}/health`, path, (k) => said.push(k), { ops: OPS, limitMs: 60_000, everyMs: 10 });
      if (lost) w.lostLog();
      await until(() => said.length > 0);
      w.stop();
      return said[0]!;
    };
    const filler = "INFO: a line of the engine\n".repeat(Math.ceil((16 * 1024 * 1024) / 27));
    try {
      expect(await read(log(ON, ON2, GEN), true)).toEqual({ on: null, why: null });
      expect(await read(log(ON, GPU), true)).toEqual({ on: false, why: "the GPU" });
      expect(await read(`${ON}\n${filler}${GPU}\n`)).toEqual({ on: null, why: null });
      expect(await read(`${GPU}\n${filler}`)).toEqual({ on: false, why: "the GPU" });
      expect(await read(`${ON}\n${ON2}\n${GEN}\n${filler.slice(0, 1024 * 1024)}`)).toEqual({ on: true, why: null });
    } finally {
      engine.stop(true);
    }
  }, 20_000);

  test("past its limit it says once that nothing was read, whatever the log holds, and asks no more", async () => {
    let looks = 0;
    const engine = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => (looks++, new Response("x", { status: 503 })) });
    const path = join(root, "late.log");
    writeFileSync(path, log(WAITS, ON));
    const said: [KitOn, boolean][] = [];
    const w = watchKit(`http://127.0.0.1:${engine.port}/health`, path, (k, answered) => said.push([k, answered]), { ops: OPS, limitMs: 150, everyMs: 10 });
    try {
      await until(() => said.length > 0);
      expect(said).toEqual([[{ on: null, why: null }, false]]);
      expect(w.read()).toEqual({ on: null, why: null });
      expect(kitOnText(...said[0]!)).toBe("Whether the kit is on could not be read: the engine's health address did not answer.");
      const then = looks;
      expect(then).toBeGreaterThan(1);
      await Bun.sleep(80);
      expect([looks, said.length]).toEqual([then, 1]);
    } finally {
      w.stop();
      engine.stop(true);
    }
  });
});

/** An engine that writes `lines` to stderr as a kit's loader does, answers /health on --port, and ends a moment after. */
const engineOf = (lines: readonly string[]) => Buffer.from(`import http.server, os, sys, threading
for line in ${JSON.stringify(lines)}:
    print(line, file=sys.stderr, flush=True)
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        threading.Timer(1.0, lambda: os._exit(0)).start()
    def log_message(self, *a):
        pass
http.server.HTTPServer(("127.0.0.1", int(sys.argv[sys.argv.index("--port") + 1])), H).serve_forever()
`);

/** The kit's one op, as its signed manifest.json names it. */
const KIT_OP = { id: "op_a", entry: "op_0001" };

/** A pulled kit whose serve.sh starts that engine. */
async function pulled(run: string, lines: readonly string[] = [], optimized = true): Promise<string> {
  const { uk, plan } = withPlan(ukManifest(null, { optimized, more: { ops: [KIT_OP] } }));
  const files: KitFile[] = [
    { path: "manifest.json", data: uk },
    plan,
    { path: "serve.sh", data: Buffer.from('#!/bin/sh\nexec python3 engine.py "$@"\n') },
    { path: "serve-stock.sh", data: Buffer.from("#!/bin/sh\necho stock\n") },
    { path: "engine.py", data: engineOf(lines) },
    { path: "verify/verify.py", data: Buffer.from("pass\n") },
  ];
  api.kits.set(run, makeKit(run, files));
  return (await pullKit({ session, id: run, dir: join(root, run), keys })).kit_dir;
}

/** The kit's own verify that passed on `folder`, as it leaves its result here: an optimized kit serves only after one. */
async function verifiedHere(dir: string, folder: string): Promise<void> {
  const kit = await openKit(dir, keys);
  const work = ensureVerifyWork(kit.manifest.kit_id);
  writeVerifyModel(work, folder, modelListPaths(kit), Date.now() - 1000, {}, kit);
  const engaged = { state: "on", why: "", ops: [{ ...KIT_OP, calls_in_compiled_code: 36 }] };
  writeFileSync(join(work, kit.uk.verifyOut), JSON.stringify(measured(kit.uk.sha256, { engaged })));
}

describe("kit serve says it", () => {
  const quiet: Io = { out: () => {}, err: () => {}, json: true };
  const at = (machine: Report) => ({ keys, machine: () => machine, env: {}, platform: "linux" });
  const model = () => join(root, "model");

  test("on another GPU or engine build an optimized kit is not served at all: kit_does_not_fit, with what it was made for", async () => {
    const d = await pulled("run_on0001");
    for (const [machine, what] of [[H100, "GPU"], [OLD, "engine build"]] as const) {
      const e = await serverKit("serve", d, { model: model(), io: quiet }, at(machine)).catch((x) => x);
      expect([e.code, e.message]).toEqual(["kit_does_not_fit", expect.stringContaining(`this machine's ${what} is another one, so it was not served`)]);
      expect(e.hint).toContain("Stock still serves with kit rollback.");
    }
    expect(STAYS_OFF).toBe("The kit will not turn on here: stock will serve.");
    // It fits, or the GPU was not read: not known before it serves, so nothing is said. It serves only after its own
    // verify passed on the model folder, and the line says so until then.
    expect((await serverKit("serve", d, { model: model(), io: quiet }, at(B200))).data).toMatchObject({ verify_needed: "not_verified" });
    await verifiedHere(d, model());
    for (const machine of [B200, { ...B200, gpu: null, engine: null }]) {
      const r = await serverKit("serve", d, { model: model(), io: quiet }, at(machine));
      expect(r.data).toMatchObject({ kit_on: null, kit_off_why: null });
      expect(r.data).not.toHaveProperty("verify_needed");
      expect(r.text).not.toContain("turn on");
    }
    // A stock kit has nothing to turn on, and a rollback serves stock by its own word.
    const stock = await serverKit("serve", await pulled("run_on0002", [], false), { model: model(), io: quiet }, at(H100));
    expect(stock.text).not.toContain("turn on");
    const back = await serverKit("rollback", d, { model: model(), io: quiet }, at(H100));
    expect(back.text).not.toContain("turn on");
    expect("kit_on" in (back.data as object)).toBe(false);
  });

  test.skipIf(process.platform !== "linux")("--run: once the engine answers, one sentence, one event and the same word in data; the serve is never stopped for it", async () => {
    const cases: [string, string[], Report, boolean | null, string | null, string][] = [
      ["run_on0010", [WAITS, ON], B200, true, null, "The kit is on."],
      ["run_on0011", [WAITS, GPU], B200, false, "the GPU", "The kit is OFF on this machine, so stock is serving: the GPU."],
      // The engine build reads as this one, and the engine still turns the kit off: its own log says why.
      ["run_on0012", [ENGINE], B200, false, "the engine build", "The kit is OFF on this machine, so stock is serving: the engine build."],
      ["run_on0013", [], B200, null, null, "Whether the kit is on could not be read from the engine's log."],
    ];
    for (const [run, lines, machine, on, why, sentence] of cases) {
      const d = await pulled(run, lines);
      await verifiedHere(d, model());
      const free = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
      const port = String(free.port);
      free.stop(true);
      const errs: string[] = [];
      const events: AgentEvent[] = [];
      const io: Io = { out: () => {}, err: (s) => errs.push(s), json: false, onEvent: (e) => void events.push(e) };
      const r = await serverKit("serve", d, { model: model(), io, run: true, extra: ["--port", port] }, { keys, machine: () => machine, env: { PATH: process.env.PATH }, healthMs: 50 });
      expect(events.filter((e) => e.event === "kit"), run).toEqual([{ event: "kit", step: "serve", kit_on: on, kit_off_why: why, kit_part_off: false }]);
      expect(errs.filter((l) => l.includes(sentence)), run).toHaveLength(1);
      // Another GPU or engine build never gets here: kit serve refuses it first (the test above).
      expect(errs.some((l) => l.includes(STAYS_OFF)), run).toBe(false);
      expect(r.data, run).toMatchObject({ ran: true, kit_on: on, kit_off_why: why, step: { exit_code: 0 }, way_back: "Back to the original: start your own server as you did before the kit." });
      expect(r.text).toEndWith((r.data as { way_back: string }).way_back);
      expect(errs.filter(l => l === "Back to the original: stop the kit, then start your own server as before."), run).toHaveLength(1);
      // The engine's own log is whole, and nothing of it is in what the CLI says.
      expect(readFileSync(join(d, ".rightnow-serve.log"), "utf8")).toContain(lines.at(-1) ?? "");
      expect(errs.join("\n")).not.toMatch(/op_0001|sm_90/);
    }
  }, 60_000);
});
