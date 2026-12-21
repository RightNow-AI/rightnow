import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bunEnvSet, cliChecks } from "../src/machine/cli-checks.ts";
import { doctor, gradeOf, type Check, type Report, type Run, type RunOut } from "../src/machine/doctor.ts";
import { freeBytes, hfLocal, hfRoots, isModelId } from "../src/machine/hf.ts";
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
const roomy = () => ({ bavail: 1024 * 1024 * 1024, bsize: 4096 });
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
  no_engine: ["no vllm or sglang runs from PATH", "install the engine and version the run's order names"],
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
    lay(join(hf, "hub"), "org/whole", { "config.json": "{}", "model.safetensors": "w" });
    lay(join(hf, "hub"), "org/part", { "config.json": "{}", "model-00001-of-00002.safetensors": "a" }, { index: ["model-00001-of-00002.safetensors", "model-00002-of-00002.safetensors"] });
    const env = { HF_HOME: hf };
    const cases: [string, Report, typeof roomy, Fix][] = [
      ["org/whole", { ...B200, os: "win32" }, roomy, "not_linux"],
      ["org/whole", { ...B200, gpu: null, gpus: null, free_gpus: null }, roomy, "no_gpu"],
      ["org/absent", B200, roomy, "weights_missing"],
      ["org/part", B200, roomy, "weights_incomplete"],
      ["org/whole", { ...B200, checks: [] }, roomy, "no_python"],
      ["org/whole", { ...B200, engine: null }, roomy, "no_engine"],
      ["org/whole", B200, full, "disk_low"],
      ["org/whole", { ...B200, free_gpus: [] }, roomy, "no_free_gpu"],
    ];
    for (const [id, report, statfs, fix] of cases) {
      const f = readyFor(id, report, { env, statfs, home });
      expect(f.verdict, fix).toBe("fix_first");
      expect(f.fix_first, fix).toBe(fix);
      expect(f.say, fix).toBeTruthy();
      expect(f.say!, fix).not.toMatch(/[;–—]|--json|data\./);
      // A person reads the short form: the verdict with what is wrong, the rows, and the one step that fixes it.
      const lines = readyText(f).split("\n");
      expect(lines[0], fix).toBe(`${marks().wait} Not ready for ${id}: ${FIX_WORDS[fix][0]}.`);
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
    const esc = (m: string) => m.replace(/[*+]/g, (c) => "\\" + c);
    expect(text.out).toContain("This machine  (read here, nothing sent)\n");
    expect(text.out).toMatch(new RegExp(`^(?:${esc(marks().done)} Ready for org/bin|${esc(marks().wait)} Not ready for org/bin: [a-zA-Z0-9 ,]+\\.)$`, "m"));
    expect(text.out).toMatch(/^  disk      .+ \(50 GB guide\)$/m);
  }, 60_000);

  test("without --for the report is the same as before: no for member", async () => {
    const r = await cli(["doctor", "--json"]);
    expect(r.code).toBe(0);
    expect(r.doc.data.for).toBeUndefined();
    expect(Object.keys(r.doc.data).sort()).toEqual(["checks", "engine", "free_gpus", "gpu", "gpus", "os"]);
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
      [49.6, "false", "warn", 50], [null, "unknown", "warn", null],
    ];
    for (const [gb, state, result, value] of cases) {
      const run: Run = ([command]) => command === "df" && gb !== null
        ? { ok: true, out: `header\nfixture 0 0 ${Math.floor(gb * 1024 ** 2)} 0% /private-path\n` }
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
        { id: "engine", state: "true", result: "pass", value: "vllm 0.11.0", why: "Read from `vllm --version` on PATH, the command a kit's serve.sh runs." },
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
    // A Mac with no GPU, an engine only python3 imports, a full disk and root: each says what it means in a few words.
    const bare: Report = {
      os: "darwin",
      gpu: null,
      engine: { name: "sglang", version: "0.4.10" },
      checks: [
        { id: "os", state: "false", result: "fail", value: "darwin", why: "Serving a kit needs Linux." },
        { id: "gpu", state: "false", result: "fail", value: null, why: "No NVIDIA or AMD GPU was read." },
        { id: "engine", state: "true", result: "pass", value: "sglang 0.4.10", why: "Read from the python3 on PATH. Its own command is not on PATH." },
        { id: "systemd", state: "false", result: "pass", value: null, why: "systemd does not run this machine." },
        { id: "disk", state: "false", result: "warn", value: 12, why: "GB free in the home folder." },
        { id: "user", state: "true", result: "warn", value: "root", why: "Running as root." },
      ],
      gpus: null,
      free_gpus: null,
    };
    expect(doctorText(bare).split("\n")).toEqual([
      "This machine  (read here, nothing sent)",
      `  ${m.failed} os        macOS          a kit runs on Linux, ordering works here`,
      `  ${m.failed} gpu       -              no NVIDIA or AMD GPU read`,
      `  ${m.done} engine    sglang 0.4.10  from python3, its command is not on PATH`,
      `  ${m.done} systemd   -              not needed`,
      `  ${m.wait} disk      12 GB free     home disk only`,
      `  ${m.wait} user      root           the kit runs as root too`,
      "50 GB is a rough guide. Check free space on the drives for your kit and model.",
      "These kit checks do not block a benchmark on a running endpoint.",
      "With permission, inspect it with rightnow detect --url URL.",
      "2 pass, 2 warn, 2 fail",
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
      `  ${m.failed} os     Windows   a kit runs on Linux, ordering works here`,
      `  ${m.wait} gpu    -         no NVIDIA or AMD GPU read`,
      `  ${m.done} user   not root`,
    ]);
    // A platform with no plain name shows as it is read.
    expect(doctorText({ ...laptop, os: "freebsd", checks: [{ ...laptop.checks[0]!, value: "freebsd" }] }).split("\n")[1]).toBe(`  ${m.failed} os   freebsd  a kit runs on Linux, ordering works here`);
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
    expect(b200[3]).toBe(`  ${m.wait} engine    -               no vllm or sglang on PATH`);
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
      `  ${m.wait} engine    -              no vllm or sglang on PATH`,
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
    expect(one[3]).toBe(`  ${m.wait} engine    -                                      no vllm or sglang on PATH`);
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
    for (const left of [0, 1, 4096, Math.floor(1024 ** 3 / 10), Math.ceil(1024 ** 3 / 10), null]) {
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
        expect(row).toContain(left < 1024 ** 3 / 10 ? "under 0.1 GB free for the cache and the home folder" : "home folder 0.1 GB free");
      }
    }
  });

  test("49.6 GB reads 49.6, not 50, and the guide alone cannot establish that a kit will not fit", () => {
    const m = marks();
    const hf = join(dir, "hf-disk");
    lay(join(hf, "hub"), "org/whole", { "config.json": "{}", "model.safetensors": "w" });
    const home = join(import.meta.dir, "..");
    const free = (gb: number) => () => ({ bavail: Math.floor((gb * 1024 ** 3) / 4096), bsize: 4096 });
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
    for (const space of [null, 0, 1, 3 * 1024 ** 3, 1024 ** 4]) {
      const seen: string[] = [];
      const f = readyFor("org/local", B200, { env: { HF_HOME: hf }, home, kitDir: kit, statfs(p) {
        seen.push(p);
        if (p === kit) {
          if (space === null) throw new Error("unavailable");
          return { bavail: space, bsize: 1 };
        }
        return p === home ? { bavail: 10, bsize: 1024 ** 3 } : roomy();
      } });
      expect(seen.filter(p => p === kit)).toHaveLength(1);
      expect(f.disk).toMatchObject({ home_free_gb: 10, cache_free_gb: 4096, kit_free_bytes: space,
        kit_free_gb: space === null ? null : space / 1024 ** 3 });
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
