import { systemHere } from "../src/own/able.ts";
import { ANY_MAKER, OWN_ROAD, ownRunsOpen } from "../src/own/ship.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bunEnvSet, cliChecks } from "../src/machine/cli-checks.ts";
import { doctor, gradeOf, heldOnly, libraryOf, readGpus, readLibrary, selectedGpu, typeOf, type Check, type Report, type Run, type RunOut } from "../src/machine/doctor.ts";
import { HF_FROM } from "../src/hf-line.ts";
import { freeBytes, hfLocal, hfRoots, isModelId } from "../src/machine/hf.ts";
import { gpuFit } from "../src/kit/run.ts";
import { DISK_RULE_GB, doctorText, FIXES, readyFor, readyText, type Fix } from "../src/machine/ready.ts";
import { commandLine, lineShell } from "../src/core/output.ts";
import { marks } from "../src/core/style.ts";
import { VERSION } from "../src/core/version.ts";
import { skillBody } from "../src/setup/agent.ts";
import { fakeApi, type Fake } from "./fake-api.ts";

/**
 * `rightnow doctor --for <org/name>`: is this machine ready for that model, read here alone. The weights are looked for
 * in a Hugging Face cache the test lays out on disk, the disk's free space comes from a stand-in, and the binary is run
 * against a stand-in API that must see no call at all.
 */

const MAIN = join(import.meta.dir, "../src/main.ts");
const REV = "0123456789abcdef0123456789abcdef01234567";
let dir = "";
let api: Fake;

const B200: Report = {
  os: "linux",
  gpu: { vendor: "nvidia", name: "NVIDIA B200", count: 8, memory_gb: 180, driver: "580.65.06", runtime: "13.0" },
  engine: { name: "vllm", version: "0.11.0" },
  checks: [{ id: "python3", state: "true", result: "pass", value: "3.12.7", why: "Python 3 runs on PATH." }],
  gpus: Array.from({ length: 8 }, (_, index) => ({ index, memory_used_mib: 0, busy: false })),
  free_gpus: [0, 1, 2, 3, 4, 5, 6, 7],
};
const roomy = () => ({ bavail: 4096, bsize: 1e9 });
const full = () => ({ bavail: 0, bsize: 4096 });

/** A model in a cache under `hub`, as the hub's own download lays it out: refs/main, one snapshot, its files. */
function lay(hub: string, id: string, files: Record<string, string>, opts: { index?: string[]; incomplete?: boolean } = {}): string {
  const folder = join(hub, `models--${id.replace("/", "--")}`);
  const snap = join(folder, "snapshots", REV);
  mkdirSync(join(folder, "refs"), { recursive: true });
  mkdirSync(join(folder, "blobs"), { recursive: true });
  mkdirSync(snap, { recursive: true });
  writeFileSync(join(folder, "refs", "main"), REV);
  for (const [name, body] of Object.entries(files)) writeFileSync(join(snap, name), body);
  if (opts.index) writeFileSync(join(snap, "model.safetensors.index.json"), JSON.stringify({ metadata: {}, weight_map: Object.fromEntries(opts.index.map((s, i) => [`layer.${i}`, s])) }));
  if (opts.incomplete) writeFileSync(join(folder, "blobs", "abc.incomplete"), "x");
  return snap;
}

async function cli(args: string[], extra: Record<string, string> = {}) {
  const p = Bun.spawn(["bun", MAIN, ...args], { cwd: dir, env: { ...process.env, RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "", ...extra }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  return { code, out, err, doc: args.includes("--json") ? JSON.parse(out.trim()) : null };
}

beforeAll(() => {
  dir = mkdtempSync(join(import.meta.dir, "../tmp-test-"));
  api = fakeApi();
});
afterAll(() => {
  api.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("a Hugging Face model id", () => {
  test("is org/name in the hub's own characters, and nothing else", () => {
    for (const ok of ["Qwen/Qwen3-8B", "meta-llama/Llama-3.1-8B-Instruct", "a/b", "org_1/name.v2", "x".repeat(96) + "/y"]) expect(isModelId(ok), ok).toBe(true);
    for (const bad of ["", "org", "a/b/c", "../x", "org/..", "org/../x", "/name", "org/", "-org/x", "org/x-", "org/na--me", "org/name.git", "org/x;rm", "org/x y", "org\\x", "x".repeat(97) + "/y", "org/x\u0000"]) {
      expect(isModelId(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  test("the cache folders, in the hub's order, each named by its variable", () => {
    const roots = hfRoots({ HF_HUB_CACHE: join(dir, "a"), HF_HOME: join(dir, "b"), XDG_CACHE_HOME: join(dir, "c") });
    expect(roots.map((r) => r.from)).toEqual(["HF_HUB_CACHE", "HF_HOME", "XDG_CACHE_HOME", "default"]);
    expect(roots[1]!.path).toBe(join(dir, "b", "hub"));
  });
});

describe("the weights in the local cache", () => {
  test("found by refs/main: config.json, the safetensors files and their size, each file once", () => {
    const home = join(dir, "hf-found");
    lay(join(home, "hub"), "org/found", { "config.json": "{}", "model-00001-of-00002.safetensors": "a".repeat(1000), "model-00002-of-00002.safetensors": "b".repeat(1000) }, { index: ["model-00001-of-00002.safetensors", "model-00002-of-00002.safetensors"] });
    const w = hfLocal("org/found", { HF_HOME: home });
    expect(w).toMatchObject({ found: true, from: "HF_HOME", revision: REV, config: true, safetensors: 2, missing_shards: 0, dangling: 0, incomplete: false });
    expect(w.bytes).toBeGreaterThanOrEqual(2000);
  });

  test("a shard the index names that is not there, or a download left unfinished, is incomplete", () => {
    const home = join(dir, "hf-part");
    lay(join(home, "hub"), "org/part", { "config.json": "{}", "model-00001-of-00002.safetensors": "a" }, { index: ["model-00001-of-00002.safetensors", "model-00002-of-00002.safetensors"], incomplete: true });
    const w = hfLocal("org/part", { HF_HOME: home });
    expect(w).toMatchObject({ found: true, missing_shards: 1, incomplete: true });
  });

  test("a link whose file is gone is counted, never followed into an error", () => {
    const home = join(dir, "hf-link");
    const snap = lay(join(home, "hub"), "org/link", { "config.json": "{}" });
    try {
      symlinkSync(join(home, "nowhere.safetensors"), join(snap, "model.safetensors"));
    } catch {
      return; // this machine makes no links for this user (Windows without the right): nothing to read
    }
    expect(hfLocal("org/link", { HF_HOME: home })).toMatchObject({ found: true, dangling: 1, safetensors: 0 });
  });
});

/** What each fix reads in a terminal: the end of the verdict line, and its Next line. */
const FIX_WORDS: Record<Fix, [string, string]> = {
  not_linux: ["a kit runs on Linux only", "run rightnow doctor --for <id> on the Linux machine with the GPUs"],
  no_gpu: ["no NVIDIA or AMD GPU was read", "check that nvidia-smi, amd-smi or rocm-smi runs on this machine"],
  weights_missing: ["its weights are not on this machine", "hf download <id>"],
  weights_incomplete: ["its weights here are not complete", "hf download <id>"],
  no_python: ["Python 3 could not be confirmed", "check that python3 --version runs in the kit environment"],
  no_runtime: ["nothing that calls it was found", "install the engine that serves it for you, or activate the Python that calls it"],
  kit_not_writable: ["you cannot write to the kit folder", "choose a writable kit folder"],
  disk_low: ["a checked disk reports no free space", "check free space on the drives for your kit and model"],
  no_free_gpu: ["every GPU here is in use", "free the GPUs a kit step needs, then run this again"],
};

describe("ready or the one thing to fix first", () => {
  const home = join(import.meta.dir, "..");

  test("a kit needs its hardware but a running endpoint can still be measured", async () => {
    const probes: string[] = [];
    const r = await doctor(args => {
      probes.push(args[0]!);
      return { ok: false, out: "" };
    }, () => false, undefined, "linux");
    const gpu = r.checks.find(c => c.id === "gpu")!;
    const engine = r.checks.find(c => c.id === "engine")!;
    expect(gpu).toMatchObject({ state: "false", value: null, result: "fail" });
    expect(engine).toMatchObject({ state: "unknown", value: null, result: "warn" });
    expect(gpu.why).toContain("bench");
    expect(engine.why).toContain("detect");
    expect(r.gpu).toBeNull();
    expect(r.engine).toBeNull();
    const text = doctorText(r);
    expect(text).toContain("rightnow detect --url URL");
    expect(text).toContain("benchmark");
    expect(text.split("\n").every(line => line.length <= 80)).toBe(true);
    expect(probes.every(name => ["nvidia-smi", "amd-smi", "rocm-smi", "cat", "vllm", "sglang",
      "python3", "systemctl", "df"].includes(name))).toBe(true);
  });

  test("a working engine command cannot stand in for python3 on the kit machine", async () => {
    const hf = join(dir, "hf-python");
    lay(join(hf, "hub"), "org/sample", { "config.json": "{}", "model.safetensors": "w" });
    const opts = { env: { HF_HOME: hf }, statfs: roomy, home };
    const cases: [RunOut | Error, Check["state"], string | null][] = [
      [{ ok: true, out: "Python 3.12.7\n" }, "true", "3.12.7"],
      [{ ok: true, out: "Python 3.14.0rc1\r\n" }, "true", "3.14.0rc1"],
      [new Error("private filename"), "false", null],
      [{ ok: false, out: "Python 3.12.7" }, "false", null],
      [{ ok: true, out: "Python 2.7.18" }, "false", "2.7.18"],
      [{ ok: false, out: "", timedOut: true }, "unknown", null],
      [{ ok: true, out: "private filename\nPython 3.12.7" }, "unknown", null],
    ];
    for (const [answer, state, value] of cases) {
      const probes: [string[], number][] = [];
      const run: Run = (args, timeout) => {
        if (args[0] === "python3") {
          probes.push([args, timeout]);
          if (answer instanceof Error) throw answer;
          return answer;
        }
        return args[0] === B200.engine!.name ? { ok: true, out: B200.engine!.version } : { ok: false, out: "" };
      };
      const r = await doctor(run, () => false, undefined, "linux");
      expect(r.engine).toEqual(B200.engine);
      expect(probes).toEqual([[["python3", "--version"], 5000]]);
      const python = r.checks.find(c => c.id === "python3")!;
      expect(python).toMatchObject({ state, result: state === "true" ? "pass" : state === "false" ? "fail" : "warn", value });
      expect(JSON.stringify(r)).not.toContain("private filename");
      const text = doctorText(r);
      expect(text).toContain("python3");
      expect(text).not.toContain("private filename");
      for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(80);
      const f = readyFor("org/sample", { ...B200, checks: r.checks, engine: r.engine }, opts);
      if (state === "true") expect(f.verdict).toBe("ready");
      else {
        expect(f).toMatchObject({ verdict: "fix_first", fix_first: "no_python" });
        expect(f.say).toContain("python3");
        expect(readyText(f)).toContain("python3 --version");
      }
    }
  });

  test("a non-Linux terminal and a kit runtime lookup need no extra Python probe", async () => {
    const calls: string[] = [];
    const run: Run = args => {
      calls.push(args.join(" "));
      return args[0] === B200.engine!.name ? { ok: true, out: B200.engine!.version } : { ok: false, out: "" };
    };
    for (const os of ["win32", "darwin", "linux"] as const) {
      const r = await doctor(run, () => false, os === "linux" ? B200.engine!.name : undefined, os);
      expect(r.checks.some(c => c.id === "python3")).toBe(false);
    }
    expect(calls).not.toContain("python3 --version");
  });

  test("a Linux machine with free GPUs, the engine, the whole weights and room on disk is ready", () => {
    const hf = join(dir, "hf-ready");
    lay(join(hf, "hub"), "org/ready", { "config.json": "{}", "model.safetensors": "w" });
    const f = readyFor("org/ready", B200, { env: { HF_HOME: hf }, statfs: roomy, home });
    expect(f).toMatchObject({ model: "org/ready", verdict: "ready", fix_first: null, say: null, gpus: { name: "NVIDIA B200", count: 8, free: 8 }, engine: { name: "vllm", version: "0.11.0" }, disk: { rule_gb: DISK_RULE_GB, ok: true } });
    expect(f.weights).toMatchObject({ found: true, cache: "HF_HOME", config: true, safetensors: 1 });
    // The folder a variable names is said by the variable's name, never its value.
    expect(JSON.stringify(f)).not.toContain(hf.replace(/\\/g, "\\\\"));
    expect(readyText(f).split("\n")).toEqual([
      `${marks().done} Ready for org/ready`,
      "  weights   1 safetensors file, 0 GB, in the folder HF_HOME names",
      "  disk      4,096 GB free for the cache and the home folder (50 GB guide)",
      "  GPUs      8x NVIDIA B200, 8 free",
      "  engine    vllm 0.11.0",
    ]);
    expect(readyText(f)).not.toContain(hf);
  });

  test("each thing to fix comes in its order, one at a time, as one plain sentence", () => {
    const hf = join(dir, "hf-fix");
    lay(join(hf, "hub"), "org/whole", { "config.json": '{"architectures": ["AnyForCausalLM"]}', "model.safetensors": "w" });
    lay(join(hf, "hub"), "org/called", { "config.json": '{"architectures": ["AnyForSpeechSeq2Seq"], "transformers_version": "9.9.9"}', "model.safetensors": "w" });
    lay(join(hf, "hub"), "org/part", { "config.json": "{}", "model-00001-of-00002.safetensors": "a" }, { index: ["model-00001-of-00002.safetensors", "model-00002-of-00002.safetensors"] });
    const env = { HF_HOME: hf };
    const cases: [string, Report, typeof roomy, Fix, string?][] = [
      ["org/whole", { ...B200, os: "win32" }, roomy, "not_linux"],
      ["org/whole", { ...B200, gpu: null, gpus: null, free_gpus: null }, roomy, "no_gpu"],
      ["org/absent", B200, roomy, "weights_missing"],
      ["org/part", B200, roomy, "weights_incomplete"],
      ["org/whole", { ...B200, checks: [] }, roomy, "no_python"],
      ["org/called", { ...B200, engine: null }, roomy, "no_runtime"],
      ["org/whole", B200, roomy, "kit_not_writable", join(dir, "missing destination")],
      ["org/whole", B200, full, "disk_low"],
      ["org/whole", { ...B200, free_gpus: [] }, roomy, "no_free_gpu"],
    ];
    for (const [id, report, statfs, fix, kitDir] of cases) {
      const f = readyFor(id, report, { env, statfs, home, kitDir });
      expect(f.verdict, fix).toBe("fix_first");
      expect(f.fix_first, fix).toBe(fix);
      expect(f.say, fix).toBeTruthy();
      expect(f.say!, fix).not.toMatch(/[;–—]|--json|data\./);
      // A person reads the short form: the verdict with what is wrong, the rows, and the one step that fixes it.
      const lines = readyText(f).split("\n");
      expect(lines[0], fix).toBe(`${marks().wait} Not ready for ${id}: ${FIX_WORDS[fix][0]}.`);
      // The line that gets the weights is the last but one where nobody looked whether hf is here: the last says where it comes from.
      if (f.download_help) expect(lines.pop(), fix).toBe(HF_FROM);
      expect(lines.at(-1), fix).toBe(`Next: ${FIX_WORDS[fix][1].replace("<id>", id)}`);
      expect(readyText(f), fix).not.toMatch(/[;–—`]/);
    }
    expect(cases.map((c) => c[3])).toEqual([...FIXES]);
    // Two things wrong: the earlier one in the order is the one named.
    expect(readyFor("org/absent", { ...B200, engine: null }, { env, statfs: roomy, home }).fix_first).toBe("weights_missing");
    // GPUs whose use was not read refuse nothing.
    expect(readyFor("org/whole", { ...B200, gpus: null, free_gpus: null }, { env, statfs: roomy, home }).verdict).toBe("ready");
    // A disk whose room was not read refuses nothing either.
    expect(readyFor("org/whole", B200, { env, statfs: () => { throw new Error("no statfs"); }, home }).disk).toMatchObject({ ok: null, cache_free_gb: null });
  });
});

describe("what calls the model", () => {
  const home = join(import.meta.dir, "..");
  test("only explicit package metadata names the library", () => {
    expect([libraryOf({ transformers_version: "4.1" }), libraryOf({ _diffusers_version: "0.3" }), libraryOf({ transformers_version: 4 }), libraryOf({}), libraryOf(null)]).toEqual(["transformers", "diffusers", null, null, null]);
  });

  test("a machine whose own Python can call it is not held up for an engine, and both ways are named", () => {
    const hf = join(dir, "hf-called"), env = { HF_HOME: hf };
    lay(join(hf, "hub"), "org/speech", { "config.json": '{"architectures": ["AnyForSpeechSeq2Seq"]}', "model.safetensors": "w" });
    lay(join(hf, "hub"), "org/text", { "config.json": '{"architectures": ["AnyForCausalLM"]}', "model.safetensors": "w" });
    const bare = { ...B200, engine: null }, library = { name: "transformers", version: "4.57.1" }, ready = (id: string, r: Report, more: object = {}) => readyFor(id, r, { env, statfs: roomy, home, ...more });
    const f = ready("org/speech", bare, { library });
    expect(f).toMatchObject({ verdict: "ready", fix_first: null, called_by: "not_known", library, engine: null });
    for (const part of ["The python3 here has transformers", "needs no serving engine", "If vllm or sglang serves it for you, install the engine"]) { expect(f.ways).toContain(part); expect(readyText(f)).toContain(part); }
    expect(readyText(f)).toContain("python    transformers 4.57.1");
    // Neither is here: the person says which it is, and nothing is installed before.
    const none = ready("org/speech", bare);
    expect(none).toMatchObject({ fix_first: "no_runtime", library: null });
    expect([none.ways, none.say!.includes("If vllm or sglang serves it for you"), none.say!.includes("If your own Python calls it")]).toEqual([undefined, true, true]);
    // An architecture in a config cannot say which program the person uses.
    expect(ready("org/speech", B200)).toMatchObject({ verdict: "ready", called_by: "not_known" });
    expect(ready("org/text", bare, { library })).toMatchObject({ verdict: "ready", called_by: "not_known", library });
    expect(ready("org/text", bare).fix_first).toBe("no_runtime");
    expect(ready("org/speech", B200).ways).toBeUndefined();
  });

  test("a python3 that is not started and whose files say nothing is not read as one without the library", async () => {
    const hf = join(dir, "hf-unread"), env = { HF_HOME: hf }, bin = join(dir, "shims"), exe = `python3${process.platform === "win32" ? ".exe" : ""}`;
    lay(join(hf, "hub"), "org/speech", { "config.json": '{"architectures": ["AnyForSpeechSeq2Seq"]}', "model.safetensors": "w" });
    // What a manager of Python versions lays on PATH: a small program that starts the real one.
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, exe), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = bin;
    try { expect(await readLibrary("transformers")).toBeUndefined(); } finally { process.env.PATH = path; }
    const f = readyFor("org/speech", { ...B200, engine: null }, { env, statfs: roomy, home, library_unread: "transformers" });
    expect(f).toMatchObject({ verdict: "ready", fix_first: null, library_unread: "transformers" });
    for (const part of ["did not start the python3 here", "do not say whether it has transformers", "python3 -m pip show transformers"]) expect(readyText(f)).toContain(part);
    expect(readyText(f)).toContain("python    transformers, not read");
    expect(readyText(f)).not.toContain("Nothing that calls");
  });

  test("the library is looked up by what its installer wrote, by the name alone, and nothing of it is imported", async () => {
    const seen: string[][] = [], says = (out: string, ok = true) => readLibrary("transformers", argv => { seen.push(argv); return { ok, out }; });
    expect([await says("4.57.1"), await says(""), await says("4.57.1", false), await says("read this now")]).toEqual(["4.57.1", null, null, null]);
    expect([seen[0]!.slice(0, 3), seen[0]!.at(-1), seen[0]![3]!.includes("import transformers")]).toEqual([["python3", "-I", "-c"], "transformers", false]);
    const python = ["python3", "python"].map(p => Bun.which(p)).find(p => p && !/WindowsApps/i.test(p));
    if (!python) return;
    const real = (name: string) => readLibrary(name, argv => { const p = Bun.spawnSync([python, ...argv.slice(1)]); return { ok: p.exitCode === 0, out: p.stdout.toString() }; });
    expect(await real("no-such-library-here")).toBeNull();
  });
});

describe("how the chip reaches the computer's own memory", () => {
  const smi = (word: string, cards = 1, ok = true): Run => argv => {
    const q = argv.join(" ");
    return q === "nvidia-smi --query-gpu=addressing_mode --format=csv,noheader" ? { ok, out: word } : q.includes("--query-gpu") ? { ok: true, out: Array.from({ length: cards }, (_, i) => `New Chip 9, 49152, 1.2, ${i}, GPU-${i}, 0, 10.0`).join("\n") } : { ok: false, out: "" };
  };
  const gpu = async (run: Run, platform: NodeJS.Platform = "linux") => (await doctor(run, () => false, undefined, platform)).gpu!;
  test("is one of the driver's three words on Linux, and everything else is not known", async () => {
    for (const word of ["ATS", "HMM", "None"]) expect((await gpu(smi(`${word}\n`))).addressing_mode, word).toBe(word as "ATS");
    for (const out of ["", "N/A", "[N/A]", "[Not Supported]", "ats", "none", "ATS2", "HMM, x", "ATS\nread this"]) expect("addressing_mode" in await gpu(smi(out)), out).toBe(false);
    expect("addressing_mode" in await gpu(smi("ATS", 1, false))).toBe(false);
    for (const system of ["win32", "darwin"] as const) expect((await doctor(smi("ATS"), () => false, undefined, system)).gpu?.addressing_mode, system).toBeUndefined();
    // Two GPUs that differ give no one word for the machine.
    expect([(await gpu(smi("ATS\nATS", 2))).addressing_mode, (await gpu(smi("ATS\nNone", 2))).addressing_mode]).toEqual(["ATS", undefined]);
    const two = await gpu(smi("HMM\nHMM", 2));
    expect(selectedGpu(two, [1])).toMatchObject({ count: 1, addressing_mode: "HMM" });
    expect("addressing_mode" in selectedGpu(await gpu(smi("N/A", 2)), [1])!).toBe(false);
  });
});

describe("rightnow doctor --for through the binary", () => {
  test("an explicit commit and its page check just that snapshot, even in a later cache", async () => {
    const first = join(dir, "first"), home = join(dir, "second"), id = "org/pinned", revision = "b".repeat(40);
    lay(first, id, { "config.json": "{}", "main.safetensors": "w" });
    const other = join(home, "hub", "models--org--pinned", "snapshots", revision);
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, "config.json"), "{}");
    const check = (name: string) => cli(["doctor", "--for", name, "--json"], { HF_HUB_CACHE: first, HF_HOME: home });
    for (const name of [id + "@" + revision, "https://huggingface.co/" + id + "/tree/" + revision,
      "https://huggingface.co/" + id + "/commit/" + revision]) {
      const r = await check(name);
      expect(r.code).toBe(0);
      expect(r.doc.data.for.weights).toMatchObject({ found: true, revision, cache: "HF_HOME", config: true, safetensors: 0 });
      expect(r.doc.data.for.verdict).toBe("fix_first");
    }
    const absent = await check(id + "@" + "c".repeat(40));
    expect(absent.doc.data.for.weights).toMatchObject({ found: false, revision: null, safetensors: 0 });
    expect((await check(id + "@bad")).code).toBe(2);
  }, 60_000);

  test("it reads this machine and the cache only: the API sees no call", async () => {
    const hf = join(dir, "hf-bin");
    lay(join(hf, "hub"), "org/bin", { "config.json": "{}", "model.safetensors": "w" });
    const before = api.seen.length;
    const r = await cli(["doctor", "--for", "org/bin", "--json"], { HF_HOME: hf });
    expect(r.code).toBe(0);
    expect(api.seen.length).toBe(before);
    expect(r.doc.data.for).toMatchObject({ model: "org/bin", weights: { found: true, cache: "HF_HOME", config: true, safetensors: 1 }, disk: { rule_gb: 50 } });
    expect(["ready", "fix_first"]).toContain(r.doc.data.for.verdict);
    expect(r.out).not.toContain(hf.replace(/\\/g, "\\\\"));
    const text = await cli(["doctor", "--for", "org/bin"], { HF_HOME: hf });
    const esc = (m: string) => m.replace(/[*+]/g, (c) => "\\" + c);
    expect(text.out).toContain("This machine  (read here, nothing sent)\n");
    expect(text.out).toMatch(new RegExp(`^(?:${esc(marks().done)} Ready for org/bin|${esc(marks().wait)} Not ready for org/bin: [a-zA-Z0-9 ,]+\\.)$`, "m"));
    expect(text.out).toMatch(/^Disk \d+  (?:.+ free|free space not known)/m);
    expect(text.out).toMatch(/^Files 2, .+ here, missing not known$/m);
  }, 60_000);

  test("without --for the local setup leaves the model alone and keeps the machine fields", async () => {
    const r = await cli(["doctor", "--json"]);
    expect(r.code).toBe(0);
    expect(r.doc.data.for).toBeUndefined();
    // Where runs on a person's own computer are open, a system that cannot be lent says so beside it.
    expect(r.doc.data.setup).toMatchObject({ privacy: "stays here", model: null });
    // A machine without a GPU of its own can have a screen device that the system lists. What is said of it has a closed form of its own.
    const { gpu_driver, gpu_without_driver, gpu_by_driver, gpu_tool, ...always } = r.doc.data, MAKER = /^[a-z0-9][a-z0-9 ._:+-]{0,63}$/;
    if (gpu_driver !== undefined) expect(gpu_driver).toEqual({ maker: expect.stringMatching(MAKER), state: expect.stringMatching(/^[a-z]+(?:_[a-z]+)*$/) });
    if (gpu_without_driver !== undefined) expect(gpu_without_driver).toEqual({ maker: expect.stringMatching(MAKER), count: expect.any(Number) });
    if (gpu_by_driver !== undefined) expect(gpu_by_driver).toMatchObject({ vendor: expect.stringMatching(MAKER), name: expect.any(String), count: expect.any(Number) });
    if (gpu_tool !== undefined) expect(gpu_tool).toEqual({ name: expect.any(String), state: expect.any(String) });
    if (always.gpu === null) expect(always.gpus).toBeNull();
    expect(Object.keys(always).filter(k => !(k === "own_run" && ownRunsOpen())).sort()).toEqual(["checks", "engine", "free_gpus", "gpu", "gpus", "os", "setup", "signed_in", "today"]);
    // The platform id stays as it is read: only the person's row names the system.
    expect(r.doc.data.os).toBe(process.platform);
    expect(r.doc.data.checks.find((c: { id: string }) => c.id === "os").value).toBe(process.platform);
  }, 60_000);

  test("an id that is not one is refused before anything is read, and never echoed", async () => {
    for (const bad of ["../../etc", "org/name;rm", "justone", "org/x--y"]) {
      const r = await cli(["doctor", "--for", bad, "--json"]);
      expect(r.code, bad).toBe(2);
      expect(r.doc.error.code).toBe("usage");
      expect(r.doc.error.message).toBe("--for takes a Hugging Face model id like org/name.");
      expect(r.out, bad).not.toContain(bad);
    }
  }, 60_000);
});

describe("rightnow doctor as a person reads it", () => {
  test("the home disk check accepts the threshold and explains what was measured", async () => {
    const cases: [number | null, Check["state"], Check["result"], number | null][] = [
      [51, "true", "pass", 51], [50, "true", "pass", 50],
      [49.6, "false", "warn", 49], [null, "unknown", "warn", null],
    ];
    for (const [gb, state, result, value] of cases) {
      const run: Run = ([command]) => command === "df" && gb !== null
        ? { ok: true, out: `header\nfixture 100000000 0 ${Math.ceil(gb * 1e9 / 1024)} 0% /private-path\n` }
        : { ok: false, out: "header\nfixture 0 0 999999999 0% /private-path\n" };
      const report = await doctor(run, () => false, undefined, "linux");
      const disk = report.checks.find(c => c.id === "disk")!;
      expect(disk).toMatchObject({ state, result, value });
      expect(disk.why).toContain("home disk");
      const text = doctorText(report);
      expect(text).toContain(gb === null ? "home disk not read" : "home disk only");
      for (const output of [text, disk.why]) {
        expect(output).toContain("50 GB is a rough guide");
        expect(output).toContain("drives for your kit and model");
        expect(output).not.toContain("/private-path");
      }
      for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(80);
    }
  });

  test("one row a check: its mark, the value and a short note in their own columns, then the count", () => {
    const m = marks();
    const linux: Report = {
      ...B200,
      gpu: { ...B200.gpu!, memory_gb: 179, sm: "sm_100" },
      checks: [
        { id: "os", state: "true", result: "pass", value: "linux", why: "Linux." },
        { id: "gpu", state: "true", result: "warn", value: "8 x NVIDIA B200", why: "179 GB each." },
        { id: "engine", state: "true", result: "pass", value: "vllm 0.11.0", why: "Read from the package that the vllm command on PATH loads, the command a kit's serve.sh runs. It was not started." },
        { id: "systemd", state: "true", result: "pass", value: 255, why: "systemd runs this machine." },
        { id: "disk", state: "true", result: "pass", value: 2766, why: "GB free in the home folder." },
        { id: "user", state: "true", result: "pass", value: "not root", why: "Not root." },
      ],
      gpus: Array.from({ length: 8 }, (_, index) => ({ index, memory_used_mib: index < 2 ? 160000 : 3, busy: index < 2 })),
      free_gpus: [2, 3, 4, 5, 6, 7],
    };
    expect(doctorText(linux).split("\n")).toEqual([
      "This machine  (read here, nothing sent)",
      `  ${m.done} os        Linux`,
      `  ${m.wait} gpu       8x NVIDIA B200  179 GB each, sm_100, GPU 0, 1 in use`,
      `  ${m.done} engine    vllm 0.11.0`,
      `  ${m.done} systemd   running`,
      `  ${m.done} disk      2,766 GB free   home disk only`,
      `  ${m.done} user      not root`,
      "50 GB is a rough guide. Check free space on the drives for your kit and model.",
      "5 pass, 1 warn, 0 fail",
    ]);
    // A Mac without a chip of Apple's, an engine only python3 imports, a full disk and root: each says what it means in a few words.
    const bare: Report = {
      os: "darwin",
      gpu: null,
      engine: { name: "sglang", version: "0.4.10" },
      checks: [
        { id: "os", state: "false", result: "fail", value: "darwin", why: "Serving a kit needs Linux." },
        { id: "gpu", state: "false", result: "fail", value: null, why: "No NVIDIA or AMD GPU was read." },
        { id: "engine", state: "true", result: "pass", value: "sglang 0.4.10", why: "Read from the python3 on PATH. No command of its own on PATH says a version." },
        { id: "systemd", state: "false", result: "pass", value: null, why: "systemd does not run this machine." },
        { id: "disk", state: "false", result: "warn", value: 12, why: "GB free in the home folder." },
        { id: "user", state: "true", result: "warn", value: "root", why: "Running as root." },
      ],
      gpus: null,
      free_gpus: null,
    };
    expect(doctorText(bare).split("\n")).toEqual([
      "This machine  (read here, nothing sent)",
      `  ${m.going} os        macOS          a kit runs on Linux, ordering works here`,
      `  ${m.going} gpu       -              no Apple chip read`,
      `  ${m.done} engine    sglang 0.4.10  from the python3 on PATH`,
      `  ${m.done} systemd   -              not needed`,
      `  ${m.wait} disk      12 GB free     home disk only`,
      `  ${m.wait} user      root           checks use an ordinary user`,
      "50 GB is a rough guide. Check free space on the drives for your kit and model.",
      "These kit checks do not block a benchmark on a running endpoint.",
      "With permission, inspect it with rightnow detect --url URL.",
      "2 pass, 2 warn, 0 fail",
    ]);
    for (const l of [...doctorText(linux).split("\n"), ...doctorText(bare).split("\n")]) expect(l.length).toBeLessThanOrEqual(80);
  });

  // The data keeping the platform id is read through the binary, above: doctorText never changes its report.
  test("a Windows laptop: the os row names Windows and says ordering works here", () => {
    const m = marks();
    const laptop: Report = {
      os: "win32",
      gpu: null,
      engine: null,
      checks: [
        { id: "os", state: "false", result: "fail", value: "win32", why: "Serving a kit needs Linux. Traces and status work here." },
        { id: "gpu", state: "false", result: "warn", value: null, why: "No NVIDIA or AMD GPU was read." },
        { id: "user", state: "true", result: "pass", value: "not root", why: "Not root." },
      ],
      gpus: null,
      free_gpus: null,
    };
    expect(doctorText(laptop).split("\n").slice(1, 4)).toEqual([
      `  ${m.going} os     Windows   a kit runs on Linux, ordering works here`,
      `  ${m.going} gpu    -         no GPU read`,
      `  ${m.done} user   not root`,
    ]);
    // A platform with no plain name shows as it is read.
    expect(doctorText({ ...laptop, os: "freebsd", checks: [{ ...laptop.checks[0]!, value: "freebsd" }] }).split("\n")[1]).toBe(`  ${m.going} os   freebsd  a kit runs on Linux, ordering works here`);
  });

  test("the red cross is for what is broken and can be mended here: a GPU whose driver does not answer, never another system or no GPU", () => {
    const m = marks();
    const gpu = { id: "gpu", state: "false", result: "fail", value: null, why: "No GPU was read." } as const, engine = { id: "engine", state: "unknown", result: "warn", value: null, why: "None." } as const;
    const python = { id: "python3", state: "false", result: "fail", value: null, why: "python3 --version failed." } as const;
    const at = (more: Partial<Report>, ...checks: Report["checks"]): string[] => doctorText({ os: "linux", gpu: null, engine: null, gpus: null, free_gpus: null, checks, ...more }).split("\n");
    // Nothing is broken on a computer without a GPU and an engine: no row is an error, and none is counted as one.
    const none = at({}, gpu, engine);
    expect(none.slice(1, 3).map(l => l.trim()[0])).toEqual([m.going, m.going]);
    expect(none.at(-1)).toBe("0 pass, 0 warn, 0 fail");
    // The card is there and nothing answers for it, or a program that a kit starts with is missing: that is mended here.
    expect(at({ gpu_without_driver: { maker: "newmaker", count: 2 } } as unknown as Partial<Report>, gpu)[1]!.trim()[0]).toBe(m.failed);
    expect(at({}, python)[1]!.trim()[0]).toBe(m.failed);
    // An engine that is there and did not say its version is a warning, as before.
    expect(at({}, { ...engine, value: "vllm" })[1]!.trim()[0]).toBe(m.wait);
  });

  /** A Linux box of 8 GPUs of one name, `busy` of them serving, the engine not on PATH and root: the widest rows doctor draws. */
  const box = (name: string, memory_gb: number, sm: string, busy: number): Report => ({
    os: "linux",
    gpu: { vendor: "nvidia", name, count: 8, memory_gb, driver: "580.65.06", runtime: "13.0", sm },
    engine: null,
    checks: [
      { id: "os", state: "true", result: "pass", value: "linux", why: "Linux." },
      { id: "gpu", state: "true", result: busy ? "warn" : "pass", value: `8 x ${name}`, why: "" },
      { id: "engine", state: "unknown", result: "warn", value: null, why: "" },
      { id: "systemd", state: "false", result: "pass", value: null, why: "" },
      { id: "disk", state: "true", result: "pass", value: 2766, why: "" },
      { id: "user", state: "true", result: "warn", value: "root", why: "" },
    ],
    gpus: Array.from({ length: 8 }, (_, index) => ({ index, memory_used_mib: index < busy ? 160000 : 3, busy: index < busy })),
    free_gpus: Array.from({ length: 8 - busy }, (_, i) => busy + i),
  });

  test("8 busy GPUs stay one short row within 80 columns, and a long GPU name puts its note on the line below", () => {
    const m = marks();
    const b200 = doctorText(box("NVIDIA B200", 179, "sm_100", 8)).split("\n");
    expect(b200[2]).toBe(`  ${m.wait} gpu       8x NVIDIA B200  179 GB each, sm_100, all 8 in use`);
    expect(b200[3]).toBe(`  ${m.going} engine    -               no vllm or sglang on PATH`);
    const h100 = doctorText(box("NVIDIA H100 80GB HBM3", 80, "sm_90", 8)).split("\n");
    expect(h100[2]).toBe(`  ${m.wait} gpu       8x NVIDIA H100 80GB HBM3  80 GB each, sm_90, all 8 in use`);
    // More than two busy and not all of them: a count, never the whole list.
    expect(doctorText(box("NVIDIA H100 80GB HBM3", 80, "sm_90", 7)).split("\n")[2]).toBe(`  ${m.wait} gpu       8x NVIDIA H100 80GB HBM3  80 GB each, sm_90, 7 of 8 in use`);
    const rtx = doctorText(box("NVIDIA RTX PRO 6000 Blackwell Server Edition", 96, "sm_120", 8)).split("\n");
    expect(rtx.slice(1, 5)).toEqual([
      `  ${m.done} os        Linux`,
      `  ${m.wait} gpu       8x NVIDIA RTX PRO 6000 Blackwell Server Edition`,
      "              96 GB each, sm_120, all 8 in use",
      // The other rows keep their own short value column: the long name does not push them along.
      `  ${m.going} engine    -              no vllm or sglang on PATH`,
    ]);
    // A name at the 64 characters doctor keeps is cut to fit, its end shown as "...". The whole name stays in the data.
    const longest = box("X".repeat(64), 96, "sm_120", 2);
    const cut = doctorText(longest).split("\n");
    expect(cut[2]).toBe(`  ${m.wait} gpu       8x ${"X".repeat(60)}...`);
    expect(longest.checks[1]!.value).toBe(`8 x ${"X".repeat(64)}`);
    // A name that fits keeps its note on its own row: only what would pass 80 columns moves to the line below.
    const laptop: Report = { ...box("NVIDIA GeForce RTX 5090 Laptop GPU", 24, "sm_120", 1), gpus: [{ index: 0, memory_used_mib: 9000, busy: true }], free_gpus: [] };
    laptop.gpu = { ...laptop.gpu!, count: 1 };
    const one = doctorText(laptop).split("\n");
    expect(one[2]).toBe(`  ${m.wait} gpu       1x NVIDIA GeForce RTX 5090 Laptop GPU  24 GB, sm_120, GPU 0 in use`);
    expect(one[3]).toBe(`  ${m.going} engine    -                                      no vllm or sglang on PATH`);
    for (const l of [...b200, ...h100, ...rtx, ...cut, ...one]) expect([...l].length).toBeLessThanOrEqual(80);
  });

  test("a rounded 50 GB keeps the difference between a pass and a warning", () => {
    const m = marks();
    // doctor keeps free space in whole GB. A rounded 49.6 still warns.
    const r = box("NVIDIA B200", 179, "sm_100", 0);
    r.checks[4] = { id: "disk", state: "false", result: "warn", value: 50, why: "" };
    expect(doctorText(r).split("\n")[5]).toBe(`  ${m.wait} disk      under 50 GB free  home disk only`);
    // A disk that passed with 50 GB kept reads as it is.
    r.checks[4] = { id: "disk", state: "true", result: "pass", value: 50, why: "" };
    expect(doctorText(r).split("\n")[5]).toBe(`  ${m.done} disk      50 GB free      home disk only`);
    // The summary has whole GB only. Zero there may include a small positive amount.
    r.checks[4] = { id: "disk", state: "false", result: "warn", value: 0, why: "" };
    expect(doctorText(r).split("\n")[5]).toContain("under 1 GB free");
  });
});

describe("free disk as doctor --for reads it", () => {
  test("positive space below a tenth of a GB is distinct from a full or unread disk", () => {
    const hf = join(dir, "hf-tiny-disk"), home = join(dir, "tiny-home");
    mkdirSync(home);
    lay(join(hf, "hub"), "org/tiny-disk", { "config.json": "{}", "model.safetensors": "w" });
    for (const left of [0, 1, 4096, 1e8 - 1, 1e8, null]) {
      const f = readyFor("org/tiny-disk", B200, { env: { HF_HOME: hf }, home, statfs(p) {
        if (p !== home) return { bavail: 1, bsize: 4096 };
        if (left === null) throw new Error("unavailable");
        return { bavail: left, bsize: 1 };
      } });
      expect(f.fix_first).toBe(left === 0 ? "disk_low" : null);
      expect(f.disk.cache_free_gb).toBeGreaterThan(0);
      const row = readyText(f).split("\n")[2]!;
      if (left === null) {
        expect(f.disk.home_free_gb).toBeNull();
        expect(row).toContain("home folder not read");
      } else if (left === 0) {
        expect(f.disk.home_free_gb).toBe(0);
        expect(row).toContain("cache under 0.1 GB free, home folder 0 GB free");
      } else {
        expect(f.disk.home_free_gb).toBeGreaterThan(0);
        expect(row).toContain(left < 1e8 ? "under 0.1 GB free for the cache and the home folder" : "home folder 0.1 GB free");
      }
    }
  });

  test("49.6 GB reads 49.6, not 50, and the guide alone cannot establish that a kit will not fit", () => {
    const m = marks();
    const hf = join(dir, "hf-disk");
    lay(join(hf, "hub"), "org/whole", { "config.json": "{}", "model.safetensors": "w" });
    const home = join(import.meta.dir, "..");
    const free = (gb: number) => () => ({ bavail: Math.floor(gb * 1e6), bsize: 1000 });
    const f = readyFor("org/whole", B200, { env: { HF_HOME: hf }, statfs: free(49.625), home });
    expect(f.disk).toEqual({ rule_gb: 50, cache_free_gb: 49.6, home_free_gb: 49.6, ok: false });
    expect(f.fix_first).toBeNull();
    expect(readyText(f)).toContain("Kit space is unconfirmed");
    expect(readyText(f).split("\n").slice(0, 3)).toEqual([
      `${m.done} Ready for org/whole`,
      "  weights   1 safetensors file, 0 GB, in the folder HF_HOME names",
      "  disk      49.6 GB free for the cache and the home folder (50 GB guide)",
    ]);
    // Each disk read on its own, and a large one whole and grouped, rounded down too.
    const apart = readyFor("org/whole", B200, { env: { HF_HOME: hf }, statfs: (p: string) => (p.startsWith(hf) ? free(49.96)() : free(2861.9375)()), home });
    expect(apart.disk).toMatchObject({ cache_free_gb: 49.9, home_free_gb: 2861.9, ok: false });
    expect(readyText(apart).split("\n")[2]).toBe("  disk      cache 49.9 GB free, home folder 2,861 GB free (50 GB guide)");
    const both = readyFor("org/whole", B200, { env: { HF_HOME: hf }, statfs: free(50), home });
    expect(both.disk).toEqual({ cache_free_gb: 50, home_free_gb: 50, rule_gb: 50, ok: true });
    for (const missing of [home, hf]) for (const remaining of [49.99, 50]) {
      const partial = readyFor("org/whole", B200, { env: { HF_HOME: hf }, home, statfs(p) {
        if (missing === home ? p === home : p.startsWith(hf)) throw new Error("Unavailable");
        return free(remaining)();
      } });
      expect(partial.disk.ok).toBe(remaining < 50 ? false : null);
      expect(partial.fix_first).toBeNull();
      expect(readyText(partial)).toContain("Kit space is unconfirmed");
    }
  });
  test("inspect only the approved kit destination alongside the home and model disks", () => {
    const hf = join(dir, "hf-separate"), home = join(dir, "small-home"), kit = join(dir, "kit destination");
    for (const folder of [home, kit]) mkdirSync(folder);
    lay(join(hf, "hub"), "org/local", { "config.json": "{}", "model.safetensors": "w" });
    for (const space of [null, 0, 1, 3e9, 1e12]) {
      const seen: string[] = [];
      const f = readyFor("org/local", B200, { env: { HF_HOME: hf }, home, kitDir: kit, statfs(p) {
        seen.push(p);
        if (p === kit) {
          if (space === null) throw new Error("unavailable");
          return { bavail: space, bsize: 1 };
        }
        return p === home ? { bavail: 10, bsize: 1e9 } : roomy();
      } });
      expect(seen.filter(p => p === kit)).toHaveLength(1);
      expect(f.disk).toMatchObject({ home_free_gb: 10, cache_free_gb: 4096, kit_free_bytes: space,
        kit_free_gb: space === null ? null : space / 1e9 });
      expect(f.fix_first).toBe(space === 0 ? "disk_low" : null);
      expect(readyText(f)).toContain("kit disk");
      if (space === null) expect(readyText(f)).toContain("not read");
      if (space === 1) expect(readyText(f)).toContain("under 0.1 GB");
      expect(JSON.stringify(f) + readyText(f)).not.toContain("kit destination");
    }
  });

  test("a missing destination cannot inherit free space from a parent folder or a bad reading", () => {
    const gone = join(dir, "gone");
    const statfs = (path: string) => {
      if (path === gone) throw new Error("unavailable");
      return roomy();
    };
    expect(freeBytes(gone, statfs, true)).toBeNull();
    expect(freeBytes(gone, statfs)).toBeGreaterThan(0);
    for (const [bavail, bsize] of [[-1, 1], [1, 0], [Number.NaN, 1024], [Number.MAX_SAFE_INTEGER, 2]] as const) {
      expect(freeBytes(dir, () => ({ bavail, bsize }), true)).toBeNull();
    }
  });

  test("doctor --kit-dir reads an existing absolute folder only, with --for, and never echoes it", async () => {
    const target = join(dir, "approved location");
    mkdirSync(target);
    const before = api.seen.length;
    const checked = await cli(["doctor", "--for", "org/local", "--kit-dir", target, "--json"]);
    expect(checked.code).toBe(0);
    expect(checked.doc.data.for.disk).toHaveProperty("kit_free_gb");
    expect(checked.out + checked.err).not.toContain("approved location");
    for (const invalid of [["--kit-dir", target], ...["approved location", join(target, "missing"), MAIN].map(p =>
      ["--for", "org/local", "--kit-dir", p])]) {
      const response = await cli(["doctor", ...invalid, "--json"]);
      expect(response.code).toBe(2);
      expect(response.out + response.err).not.toContain("approved location");
    }
    expect(api.seen.length).toBe(before);
  }, 30_000);
});

// doctor's rows on rightnow itself, beside the machine's: the skill a coding agent reads, and the variables Bun reads
// before rightnow starts. Each only when it has something to say, each a warn at most: neither stops a kit.
describe("doctor's rows on rightnow itself", () => {
  const graded = (c: Omit<Check, "result">): Check => ({ ...c, result: gradeOf(c, true, 0) });
  const none = () => null;

  test("a missing compiler warns alongside passing checks and keeps the install line once", () => {
    const why = "Your model's fastest settings need a C compiler, and none works on this computer. On Ubuntu: sudo apt update && sudo apt install build-essential.";
    const compiler = graded({ id: "compiler", state: "false", value: "missing", why });
    const os = graded({ id: "os", state: "true", value: "linux", why: "Linux." });
    // The same line where it refuses nothing, and where a reason that ends a run says it already.
    for (const own_run of [undefined, { open: false as const, reason: "no_compiler", says: why }]) {
      const text = doctorText({ os: "linux", gpu: null, engine: null, free_gpus: null, checks: [os, compiler], ...(own_run && { own_run }) });
      expect(text).toContain(`${marks().wait} compiler`);
      expect(text.split("sudo apt update && sudo apt install build-essential.")).toHaveLength(2);
      expect(text).toEndWith("1 pass, 1 warn, 0 fail");
    }
  });

  test("a skill an older rightnow wrote warns and names setup agent; this version's passes; none, or the person's own, has no row", () => {
    const [old] = cliChecks({}, "linux", () => ({ from: "2.4.0" }));
    expect(old).toMatchObject({ id: "agent_skill", state: "false", value: "2.4.0" });
    expect(old!.why).toBe(`The RightNow skill in Claude Code's folder was written by rightnow 2.4.0, and this is ${VERSION}: it may not name what this version does. To bring it up to date, in your own terminal: rightnow setup agent.`);
    expect(graded(old!).result).toBe("warn");
    const [current] = cliChecks({}, "linux", () => ({ from: VERSION }));
    expect(graded(current!)).toMatchObject({ id: "agent_skill", state: "true", value: VERSION, result: "pass" });
    expect(cliChecks({}, "linux", none)).toEqual([]);
    expect(cliChecks({}, "linux", () => ({ from: null }))).toEqual([]);
  });

  test("a Bun variable that holds a value warns by its name, never its value, and an empty one is not named", () => {
    const secret = "--preload ./absent-preload.ts";
    const [one] = cliChecks({ BUN_OPTIONS: secret }, "linux", none);
    expect(graded(one!)).toMatchObject({ id: "bun_env", state: "false", value: "BUN_OPTIONS", result: "warn" });
    expect(one!.why).toBe("rightnow is built with Bun, which reads BUN_OPTIONS before rightnow starts. A preload BUN_OPTIONS names runs inside rightnow, and one that is not there stops every command. Unset it where you run rightnow.");
    const [both] = cliChecks({ BUN_OPTIONS: secret, BUN_BE_BUN: "1" }, "linux", none);
    expect(both).toMatchObject({ id: "bun_env", value: "BUN_OPTIONS BUN_BE_BUN" });
    expect(both!.why).toContain("BUN_BE_BUN starts the rightnow binary as Bun itself. Unset them where you run rightnow.");
    expect(JSON.stringify([one, both])).not.toContain("absent-preload");
    // An empty BUN_OPTIONS does nothing, and Bun reads these BUN_BE_BUN values as off.
    for (const off of ["", "0", "false", "FALSE", "no", "Off"]) expect(cliChecks({ BUN_OPTIONS: "", BUN_BE_BUN: off }, "linux", none), off).toEqual([]);
    expect(bunEnvSet({ BUN_BE_BUN: "true" }, "linux")).toEqual(["BUN_BE_BUN"]);
    // Windows reads a variable's name in any case, as Bun does there; elsewhere only the name as it is.
    expect(bunEnvSet({ bun_options: "--smol" }, "win32")).toEqual(["BUN_OPTIONS"]);
    expect(bunEnvSet({ bun_options: "--smol" }, "linux")).toEqual([]);
  });

  test("as a person reads them: the version or the names, and a short note, within 80 columns", () => {
    const m = marks();
    const checks = [
      graded({ id: "os", state: "true", value: "linux", why: "Linux." }),
      graded({ id: "user", state: "true", value: "not root", why: "Not root." }),
      ...cliChecks({ BUN_OPTIONS: "--smol", BUN_BE_BUN: "1" }, "linux", () => ({ from: "2.4.0" })).map(graded),
    ];
    const lines = doctorText({ os: "linux", gpu: null, engine: null, checks, gpus: null, free_gpus: null }).split("\n");
    // Both names are wider than the value column: the note goes on the line below, under the value.
    expect(lines.slice(3, 6)).toEqual([
      `  ${m.wait} agent_skill   2.4.0     this is ${VERSION}, run rightnow setup agent`,
      `  ${m.wait} bun_env       BUN_OPTIONS BUN_BE_BUN`,
      "                  Bun reads them first, unset them",
    ]);
    expect(lines.at(-1)).toBe("2 pass, 2 warn, 0 fail");
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(80);
  });

  test("through the binary: BUN_OPTIONS set where it runs, and the skill an older rightnow wrote, each read as a warn", async () => {
    const claude = join(dir, "claude-config");
    mkdirSync(join(claude, "skills", "rightnow"), { recursive: true });
    writeFileSync(join(claude, "skills", "rightnow", "SKILL.md"), skillBody("2.4.0"));
    // --smol changes nothing a test reads: the dev runtime here reads it too.
    const r = await cli(["doctor", "--json"], { BUN_OPTIONS: "--smol", CLAUDE_CONFIG_DIR: claude });
    expect(r.code).toBe(0);
    const rows = r.doc.data.checks as Check[];
    expect(rows.find((c) => c.id === "agent_skill")).toMatchObject({ state: "false", value: "2.4.0", result: "warn" });
    expect(rows.find((c) => c.id === "bun_env")).toMatchObject({ state: "false", value: "BUN_OPTIONS", result: "warn" });
    expect(r.out).not.toContain("--smol");
    // Without either, neither row is there.
    const clean = await cli(["doctor", "--json"], { BUN_OPTIONS: "", CLAUDE_CONFIG_DIR: join(dir, "claude-none") });
    expect((clean.doc.data.checks as Check[]).filter((c) => c.id === "agent_skill" || c.id === "bun_env")).toEqual([]);
  }, 60_000);

  // The installers put the binary in a folder that may not be on PATH. The reason names setup agent by the line a
  // finished sign-in prints: this binary's full path, in the form this machine's shell runs. This bun, under rightnow's
  // name, stands in for the installed binary.
  test("an installed binary names setup agent in the reason by its own path, so it runs where its folder is not on PATH", async () => {
    const bin = join(dir, "installed", process.platform === "win32" ? "rightnow.exe" : "rightnow");
    mkdirSync(join(dir, "installed"), { recursive: true });
    try {
      linkSync(process.execPath, bin);
    } catch {
      copyFileSync(process.execPath, bin);
    }
    const claude = join(dir, "claude-installed");
    mkdirSync(join(claude, "skills", "rightnow"), { recursive: true });
    writeFileSync(join(claude, "skills", "rightnow", "SKILL.md"), skillBody("2.4.0"));
    const env = { ...process.env, RIGHTNOW_API_URL: api.url, RIGHTNOW_CONFIG_DIR: join(dir, "config"), RIGHTNOW_KEYCHAIN: "off", RIGHTNOW_TOKEN: "", BUN_OPTIONS: "", CLAUDE_CONFIG_DIR: claude };
    const p = Bun.spawn([bin, MAIN, "doctor", "--json"], { cwd: dir, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const out = await new Response(p.stdout).text();
    expect(await p.exited).toBe(0);
    const row = (JSON.parse(out.trim()).data.checks as Check[]).find((c) => c.id === "agent_skill");
    const line = commandLine([bin, "setup", "agent"], lineShell(process.platform, env));
    expect(line).not.toBe("rightnow setup agent");
    expect(row?.why).toEndWith(`To bring it up to date, in your own terminal: ${line}.`);
  }, 60_000);
});

describe("a chip without a memory of its own", () => {
  /** nvidia-smi and /proc/meminfo of such a computer, as they answer: no size, no use, but what each program holds. */
  const one = (o: { total?: string; used?: string; cards?: number; meminfo?: string; held?: string; ok?: boolean } = {}): Run => argv => {
    const q = argv.join(" ");
    if (q === "cat /proc/meminfo") return { ok: o.meminfo !== "", out: o.meminfo ?? "MemTotal:       125600000 kB\nMemFree:        90000000 kB\n" };
    if (q.includes("--query-compute-apps=used_memory")) return { ok: o.ok ?? true, out: o.held ?? "" };
    if (q.includes("--query-compute-apps")) return { ok: true, out: o.held ? o.held.split("\n").map((_, i) => `GPU-0, ${100 + i}`).join("\n") : "" };
    if (q.includes("--query-gpu=addressing_mode")) return { ok: true, out: "ATS\n" };
    if (q.includes("--query-gpu")) return { ok: true, out: Array.from({ length: o.cards ?? 1 }, (_, i) => `New Chip 10, ${o.total ?? "[N/A]"}, 1.2, ${i}, GPU-${i}, ${o.used ?? "[N/A]"}, 12.1`).join("\n") };
    return { ok: false, out: "" };
  };
  const read = async (o?: Parameters<typeof one>[0]) => { const r = await doctor(one(o), () => false, undefined, "linux"); return { gpu: r.gpu!, gpus: r.gpus, says: r.checks.find(c => c.id === "gpu")! }; };

  test("has the computer's, said as shared, and what the programs on it hold is its use", async () => {
    const free = await read();
    expect(free.gpu).toMatchObject({ count: 1, memory_gb: 120, shared: true });
    expect(free.gpus).toEqual([{ index: 0, memory_used_mib: 0, busy: false }]);
    expect(free.says.why).toContain("120 GB shared with the computer");
    expect((await read({ held: "8192\n512" })).gpus).toEqual([{ index: 0, memory_used_mib: 8704, busy: true }]);
    // A program on it whose memory the driver does not say: the use is not known, and is never said to be nothing.
    expect((await read({ held: "[N/A]" })).gpus).toBeNull();
    expect((await read({ ok: false })).gpus).toBeNull();
    expect((await read({ total: "[Not Supported]" })).gpu.memory_gb).toBe(120);
  });

  test("the answers of a real one, a DGX Spark on 23 December 2026, free and with one program that holds 1 GB", async () => {
    const meminfo = "MemTotal:       127533360 kB\nMemAvailable:   122410952 kB\n";
    expect(await read({ meminfo })).toMatchObject({ gpu: { memory_gb: 122, shared: true }, gpus: [{ memory_used_mib: 0, busy: false }] });
    expect(await read({ meminfo, held: "1197" })).toMatchObject({ gpu: { memory_gb: 122, shared: true }, gpus: [{ memory_used_mib: 1197, busy: true }] });
    // The other kind, an RTX card under Windows: the card says its size and its use, and no program does. Only the card counts there.
    expect(await read({ total: "24463", used: "3229", held: "[N/A]" })).toMatchObject({ gpu: { memory_gb: 24 }, gpus: [{ memory_used_mib: 3229 }] });
  });

  test("says what the system calls available of it, and only for such a chip", async () => {
    const left = async (o?: Parameters<typeof one>[0]) => (await doctor(one(o), () => false, undefined, "linux")).available_mib, meminfo = "MemTotal:       127533360 kB\nMemFree:          1000000 kB\nMemAvailable:   122410952 kB\n";
    expect(await left({ meminfo })).toBe(119_541);
    // Known also where the driver does not say what a program on it holds.
    expect(await left({ meminfo, held: "[N/A]" })).toBe(119_541);
    // Not said is not known, and what is free counts no less than what is available: it is never taken for it.
    for (const o of [{}, { meminfo: meminfo.replace("122410952", "much") }, { meminfo, total: "24564", used: "3" }]) expect(await left(o), JSON.stringify(o)).toBeUndefined();
  });

  test("is known by the driver's own word alone: a size, an unread one or several chips stay as they were", async () => {
    const own = await read({ total: "24564", used: "3" });
    expect([own.gpu.memory_gb, own.gpu.shared, own.says.why.includes("24 GB each")]).toEqual([24, undefined, true]);
    for (const o of [{ total: "" }, { total: "unknown" }, { cards: 2 }, { meminfo: "" }, { meminfo: "MemTotal: many kB\n" }]) {
      const r = await read(o);
      expect([r.gpu.memory_gb, r.gpu.shared], JSON.stringify(o)).toEqual([null, undefined]);
    }
  });
});

describe("a Mac", () => {
  /** The two facts as a real one gave them on 23 December 2026, an M2 Pro that a cloud lends out. */
  const mac = (chip: string | null = "Apple M2 Pro (Virtual)\n", bytes: string | null = "15032385536\n", asked: string[][] = []): Run => argv => {
    asked.push(argv);
    const said = argv.at(-1) === "machdep.cpu.brand_string" ? chip : argv.at(-1) === "hw.memsize" ? bytes : null;
    return { ok: said !== null, out: said ?? "" };
  };
  const fallback = "Check this computer's GPU with rightnow check ORG/NAME --gpu here.";
  // Where a trial on the GPU decides, no maker is named.
  const elsewhere = `On Linux with ${ANY_MAKER.open ? "a" : "an NVIDIA"} GPU, run rightnow prepare ORG/NAME --gpu here.`;
  const today = ownRunsOpen() ? `This computer runs macOS. RightNow has no closed space for a run there yet. ${elsewhere}` : fallback;
  const read = (run: Run) => doctor(run, () => false, undefined, "darwin");
  const gpuOf = (r: Report) => r.checks.find(c => c.id === "gpu")!;

  test("is named with its chip and the memory it shares, and says what is open there today", async () => {
    const asked: string[][] = [], r = await read(mac(undefined, undefined, asked)), m = marks();
    expect(r.gpu).toEqual({ vendor: "apple", name: "Apple M2 Pro (Virtual)", count: 1, memory_gb: 14, driver: "unknown", runtime: null, shared: true });
    expect([r.gpus, r.free_gpus]).toEqual([null, null]);
    expect(gpuOf(r)).toEqual({ id: "gpu", state: "true", result: "warn", value: "1x Apple M2 Pro (Virtual)", why: `14 GB shared with the computer. ${today}` });
    // An agent reads this one before a kit's step, so it stays as it is.
    expect(r.checks.find(c => c.id === "os")).toMatchObject({ state: "false", result: "fail" });
    // On a desk: the same chip, whose name has no word of a cloud behind it.
    const own = await read(mac("Apple M2 Pro\n", "34359738368\n")), lines = doctorText({ ...own, checks: own.checks.filter(c => ["os", "gpu", "engine", "systemd"].includes(c.id)) }).split("\n");
    expect(lines).toEqual([
      "This machine  (read here, nothing sent)",
      `  ${m.going} os        macOS            a kit runs on Linux, ordering works here`,
      `  ${m.wait} gpu       1x Apple M2 Pro  32 GB shared with the computer`,
      `  ${m.going} engine    -                no vllm or sglang on PATH`,
      `  ${m.done} systemd   -                not needed`,
      ...today.split(/(?<=\.) /),
      "These kit checks do not block a benchmark on a running endpoint.",
      "With permission, inspect it with rightnow detect --url URL.",
      "1 pass, 1 warn, 0 fail",
    ]);
    expect(doctorText(r)).toContain("gpu       1x Apple M2 Pro (Virtual)\n              14 GB shared with the computer\n");
    for (const l of [r, own].flatMap(x => doctorText(x).split("\n"))) expect(l.length, l).toBeLessThanOrEqual(80);
    // By its full path, and no list of the screens.
    expect(asked.filter(a => a[0]!.startsWith("/"))).toEqual([["/usr/sbin/sysctl", "-n", "machdep.cpu.brand_string"], ["/usr/sbin/sysctl", "-n", "hw.memsize"]]);
  });

  test("says its driver's own word for the chip, or that the chip is a virtual one, and nothing else that it was told", async () => {
    const at = async (word: string | null) => { const r = await doctor(mac("Apple X77 Max\n", "137438953472\n"), () => false, undefined, "darwin", null, () => word); return { r, note: doctorText(r).split("\n").map(l => l.trim()).join(" ") }; };
    for (const word of ["newgpu_z9q", "chip9"]) {
      const { r, note } = await at(word);
      expect([r.gpu!.chip_word, r.gpu!.virtual, gpuOf(r).why]).toEqual([word, undefined, `128 GB shared with the computer, type ${word}. ${today}`]);
      expect(note).toContain(`128 GB shared with the computer, type ${word}`);
      // What is sent of a GPU's type is no word of this one: it stays on this machine.
      expect([r.gpu!.sm, r.gpu!.type, typeOf(r.gpu!)]).toEqual([undefined, undefined, null]);
    }
    for (const word of ["air64_v27", "air64-apple-macosx15.0.0", "air"]) {
      const { r, note } = await at(word);
      expect([r.gpu!.chip_word, r.gpu!.virtual, gpuOf(r).why]).toEqual([undefined, true, `128 GB shared with the computer, a virtual chip. ${today}`]);
      expect(note).toContain("128 GB shared with the computer, a virtual chip");
      expect(JSON.stringify(r) + note).not.toContain(word === "air" ? "type air" : word);
    }
    for (const word of [null, "", "two words", "x\u001b[31m", "x\ny", "X9", "9x", "x".repeat(25)]) {
      const { r, note } = await at(word);
      expect([word, r.gpu!.chip_word, r.gpu!.virtual, gpuOf(r).why]).toEqual([word, undefined, undefined, `128 GB shared with the computer. ${today}`]);
      expect(note).not.toContain("type");
    }
    for (const word of ["newgpu_z9q", "air64_v27", "x".repeat(24)]) for (const l of doctorText((await at(word)).r).split("\n")) expect(l.length, l).toBeLessThanOrEqual(80);
    // Also where the memory was not read.
    expect(gpuOf(await doctor(mac("Apple X77\n", null), () => false, undefined, "darwin", null, () => "newgpu_z9q")).why).toBe(`Memory not known, type newgpu_z9q. ${today}`);
    // A stand-in for this computer's programs is never answered by this computer's own chip.
    expect((await read(mac("Apple X77\n"))).gpu).not.toHaveProperty("chip_word");
  });

  test("a row for it alone takes today's sentence away, and a row for another computer leaves it", async () => {
    const here = systemHere("darwin"), roads = OWN_ROAD.roads, open = OWN_ROAD.open, mine = { system: here.system, arch: here.arch, maker: "apple" }, others = [{ system: "linux", arch: "x86_64", maker: "nvidia" }];
    const at = async (rows: unknown) => { OWN_ROAD.roads = rows; const r = await read(mac("Apple X77\n", "34359738368\n")); return { r, says: doctorText(r).split("\n") }; };
    try {
      for (const on of [false, true]) {
        OWN_ROAD.open = on;
        const yes = await at([...others, mine]);
        expect([yes.r.own_run, gpuOf(yes.r).why]).toEqual([undefined, "32 GB shared with the computer."]);
        expect(yes.says.join("\n") + JSON.stringify(yes.r)).not.toContain("no run starts");
        for (const no of [others, [...others, { ...mine, maker: "newmaker" }], [...others, { ...mine, arch: "riscv" }], [...others, { ...mine, kernel: "999.0", since: "macOS 99" }]]) {
          const { r, says } = await at(no);
          // Only a kernel that is too old for this release is a no that RightNow's answer could take away, and nobody was asked here.
          expect([r.own_run?.open, gpuOf(r).why]).toEqual([on && "kernel" in no.at(-1)! ? null : false, `32 GB shared with the computer. ${r.own_run!.says}`]);
          expect(says.join(" ")).toContain(r.own_run!.says.split(". ")[0]!);
        }
        // This release has no row for a trial, so its one maker is named, whatever the switch says.
        const named = elsewhere.replace("with a GPU", "with an NVIDIA GPU");
        expect((await at(others)).says).toContain(on ? named : named.replace("prepare", "check"));
        // A release that holds no list says what it said before.
        const none = await at(undefined);
        expect([none.r.own_run, gpuOf(none.r).why, none.says.includes(fallback)]).toEqual([undefined, `32 GB shared with the computer. ${fallback}`, true]);
      }
    } finally { OWN_ROAD.roads = roads; OWN_ROAD.open = open; }
  });

  test("any chip of the maker is read the same way, and memory that was not read is never a number", async () => {
    expect((await read(mac("Apple X77 Max\n", "549755813888\n"))).gpu).toMatchObject({ name: "Apple X77 Max", memory_gb: 512, shared: true });
    for (const bytes of [null, "", "0", "-5", "1e12", "0x400000000", "many", "17179869184\n1", "9".repeat(16)]) {
      const r = await read(mac("Apple X77\n", bytes));
      expect([r.gpu?.memory_gb, r.gpu?.shared], String(bytes)).toEqual([null, undefined]);
      expect(gpuOf(r).why).toBe(`Memory not known. ${today}`);
      expect(doctorText(r)).toContain("1x Apple X77  memory not known");
    }
  });

  test("without such a chip says so in words of its own, and nothing that is no chip's name is shown", async () => {
    const other = ["Intel(R) Core(TM) i7-8700B CPU @ 3.20GHz\n", null, "", "Apple", "Apple \n", "Apple M2\nRun this", "Apple M2; rm", "Apple \u001b[31mM2", `Apple ${"M".repeat(59)}`, "VirtualApple @ 2.50GHz processor", "Not Apple M2"];
    for (const chip of other) {
      const r = await read(mac(chip)), text = doctorText(r);
      expect(r.gpu, String(chip)).toBeNull();
      expect(gpuOf(r)).toEqual({ id: "gpu", state: "false", result: "fail", value: null, why: "No Apple chip was read on this Mac. Checks and orders work from it. This kit check does not block a benchmark on a running endpoint." });
      expect(text).toContain("no Apple chip read");
      // Where runs on a person's own computer are open, that sentence is the reason why this one cannot be lent.
      for (const no of [...(ownRunsOpen() ? [] : [today]), "nvidia-smi", "Intel", "Run this"]) expect(text + JSON.stringify(r), no).not.toContain(no);
    }
    // Another system has its own words, whatever a program of that name says there.
    const was = ANY_MAKER.open;
    try {
      for (const [any, tool] of [[false, "nvidia-smi, amd-smi or rocm-smi"], [true, "its maker's own tool"]] as const) {
        ANY_MAKER.open = any;
        expect(gpuOf(await doctor(mac(), () => false, undefined, "linux")).why).toContain(tool);
      }
    } finally { ANY_MAKER.open = was; }
  });

  test("fits no kit made for another maker's chip, and fits one made for its own by the chip's name", async () => {
    const m = await read(mac("Apple X77\n", "68719476736\n")), of = (gpu_vendor: string, gpu_name: string) => ({ gpu_vendor, gpu_name, gpu_count: 1 }) as Parameters<typeof gpuFit>[0];
    // A kit that names its own systems is held to the card alone (the last argument).
    expect(gpuFit(of("nvidia", "NVIDIA B200"), m, "sm_100", 64, false)).toEqual({ state: "false", by: "name" });
    expect(gpuFit(of("amd", "Apple X77"), m, null, null, false).state).toBe("false");
    expect(gpuFit(of("apple", "Apple X77"), m, null, 64, false)).toEqual({ state: "true", by: "name" });
    expect(gpuFit(of("apple", "Apple X77"), m, null, 128, false).state).toBe("false");
    expect(gpuFit(of("apple", "Apple X78"), m, null, null, false).state).toBe("false");
    // Every other kit runs on Linux alone.
    expect(gpuFit(of("apple", "Apple X77"), m).state).toBe("false");
  });
});

describe("a card at home under Windows", () => {
  /** What the driver says on one such laptop: every program that draws is named, and none with its memory. */
  const smi = (used: string, programs: string[]): Run => argv => {
    const q = argv.join(" ");
    if (q.includes("--query-compute-apps")) return { ok: true, out: programs.map((mib, i) => `GPU-0, ${200 + i}${q.includes("used_memory") ? `, ${mib}` : ""}`).join("\n") };
    return q.includes("--query-gpu=name") ? { ok: true, out: `New Chip 9, 24463, 1.2, 0, GPU-0, ${used}, 12.0` } : { ok: false, out: "" };
  };
  const at = async (used: string, programs: string[], platform = "win32") => (await readGpus(smi(used, programs), platform)).gpus![0]!;
  test("is not computing because its desktop draws, and what it holds is the person's to judge", async () => {
    const desk = await at("2155", Array(20).fill("[N/A]"));
    expect([desk.busy, heldOnly(desk)]).toEqual([true, true]);
    expect((await at("300", Array(20).fill("[N/A]"))).busy).toBe(false);
    // A program whose memory the driver does say computes there, and nobody's word opens that card.
    const works = await at("9000", ["[N/A]", "7000 MiB"]);
    expect([works.busy, heldOnly(works)]).toEqual([true, false]);
    // On Linux a named program is one that computes, whatever is said of its memory.
    expect(heldOnly(await at("2155", ["[N/A]"], "linux"))).toBe(false);
  });
});
