import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Report } from "../src/machine/doctor.ts";
import { hfLocal, hfRoots, isModelId } from "../src/machine/hf.ts";
import { DISK_RULE_GB, FIXES, readyFor, readyText, type Fix } from "../src/machine/ready.ts";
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
  checks: [],
  gpus: Array.from({ length: 8 }, (_, index) => ({ index, memory_used_mib: 0, busy: false })),
  free_gpus: [0, 1, 2, 3, 4, 5, 6, 7],
};
const roomy = () => ({ bavail: 1024 * 1024 * 1024, bsize: 4096 });
const tight = () => ({ bavail: 1024, bsize: 4096 });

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

describe("ready or the one thing to fix first", () => {
  const home = join(import.meta.dir, "..");

  test("a Linux machine with free GPUs, the engine, the whole weights and room on disk is ready", () => {
    const hf = join(dir, "hf-ready");
    lay(join(hf, "hub"), "org/ready", { "config.json": "{}", "model.safetensors": "w" });
    const f = readyFor("org/ready", B200, { env: { HF_HOME: hf }, statfs: roomy, home });
    expect(f).toMatchObject({ model: "org/ready", verdict: "ready", fix_first: null, say: null, gpus: { name: "NVIDIA B200", count: 8, free: 8 }, engine: { name: "vllm", version: "0.11.0" }, disk: { rule_gb: DISK_RULE_GB, ok: true } });
    expect(f.weights).toMatchObject({ found: true, cache: "HF_HOME", config: true, safetensors: 1 });
    // The folder a variable names is said by the variable's name, never its value.
    expect(JSON.stringify(f)).not.toContain(hf.replace(/\\/g, "\\\\"));
    expect(readyText(f)).toContain("For org/ready: ready.");
    expect(readyText(f)).not.toContain(hf);
  });

  test("each thing to fix comes in its order, one at a time, as one plain sentence", () => {
    const hf = join(dir, "hf-fix");
    lay(join(hf, "hub"), "org/whole", { "config.json": "{}", "model.safetensors": "w" });
    lay(join(hf, "hub"), "org/part", { "config.json": "{}", "model-00001-of-00002.safetensors": "a" }, { index: ["model-00001-of-00002.safetensors", "model-00002-of-00002.safetensors"] });
    const env = { HF_HOME: hf };
    const cases: [string, Report, typeof roomy, Fix][] = [
      ["org/whole", { ...B200, os: "win32" }, roomy, "not_linux"],
      ["org/whole", { ...B200, gpu: null, gpus: null, free_gpus: null }, roomy, "no_gpu"],
      ["org/absent", B200, roomy, "weights_missing"],
      ["org/part", B200, roomy, "weights_incomplete"],
      ["org/whole", { ...B200, engine: null }, roomy, "no_engine"],
      ["org/whole", B200, tight, "disk_low"],
      ["org/whole", { ...B200, free_gpus: [] }, roomy, "no_free_gpu"],
    ];
    for (const [id, report, statfs, fix] of cases) {
      const f = readyFor(id, report, { env, statfs, home });
      expect(f.verdict, fix).toBe("fix_first");
      expect(f.fix_first, fix).toBe(fix);
      expect(f.say, fix).toBeTruthy();
      expect(f.say!, fix).not.toMatch(/[;–—]|--json|data\./);
      expect(readyText(f), fix).toContain(`For ${id}: fix this first. ${f.say}`);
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

describe("rightnow doctor --for through the binary", () => {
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
    expect(text.out).toMatch(/For org\/bin: (ready\.|fix this first\. )/);
    expect(text.out).toContain("The rule: At least 50 GB free on the disk of the Hugging Face cache and on the disk of the home folder.");
  }, 60_000);

  test("without --for the report is the same as before: no for member", async () => {
    const r = await cli(["doctor", "--json"]);
    expect(r.code).toBe(0);
    expect(r.doc.data.for).toBeUndefined();
    expect(Object.keys(r.doc.data).sort()).toEqual(["checks", "engine", "free_gpus", "gpu", "gpus", "os"]);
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
