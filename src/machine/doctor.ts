import { existsSync } from "node:fs";
import { homedir } from "node:os";

/**
 * `rightnow doctor`: what this machine is, read locally with the vendor's own tools. Nothing is sent anywhere. Every
 * check is true, false or unknown with a reason, and no value of the environment is printed.
 */

export type State = "true" | "false" | "unknown";

export interface Check {
  id: string;
  state: State;
  value: string | number | null;
  why: string;
}

export interface Gpu {
  vendor: "nvidia" | "amd";
  name: string;
  count: number;
  memory_gb: number;
  driver: string;
  runtime: string | null;
}

/** One GPU's use, by its index. Busy when a compute process is on it or over BUSY_MIB of its memory is in use. */
export interface GpuUse {
  index: number;
  memory_used_mib: number;
  busy: boolean;
}

export interface Report {
  os: string;
  gpu: Gpu | null;
  engine: { name: "vllm" | "sglang"; version: string } | null;
  checks: Check[];
  /** Each GPU's use. null when it was not read: then nothing is refused for it. */
  gpus?: GpuUse[] | null;
  /** The indexes of the GPUs that are not busy, or null when not read. */
  free_gpus?: number[] | null;
}

type Run = (argv: string[], timeoutMs: number) => { ok: boolean; out: string };

/**
 * On Windows, nvidia-smi finds its NVML library through these (without ProgramFiles it exits 255, "Failed to initialize
 * NVML"). Passed to the vendor's tool only, never printed.
 */
const WINDOWS_ENV = ["ProgramFiles", "ProgramW6432", "SystemRoot"] as const;

export function runLocal(argv: string[], timeoutMs: number): { ok: boolean; out: string } {
  const env: Record<string, string> = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: homedir(), LANG: "C" };
  if (process.platform === "win32") {
    for (const k of WINDOWS_ENV) {
      const v = process.env[k];
      if (typeof v === "string") env[k] = v;
    }
  }
  try {
    const p = Bun.spawnSync(argv, { stdout: "pipe", stderr: "ignore", timeout: timeoutMs, env });
    return { ok: p.exitCode === 0, out: p.stdout.toString() };
  } catch {
    return { ok: false, out: "" };
  }
}

/** nvidia-smi's CSV: one line per GPU, "name, memory MiB, driver". The CUDA version is in the plain header. */
export function readNvidia(run: Run): Gpu | null {
  const q = run(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"], 20_000);
  if (!q.ok) return null;
  const lines = q.out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  const [name, mem, driver] = lines[0]!.split(",").map((s) => s.trim());
  const head = run(["nvidia-smi"], 20_000);
  const cuda = /CUDA Version:\s*([0-9.]+)/.exec(head.out)?.[1] ?? null;
  return {
    vendor: "nvidia",
    name: clean(name ?? "unknown"),
    count: lines.length,
    memory_gb: Math.round(Number(mem ?? 0) / 1024),
    driver: version(driver) ?? "unknown",
    runtime: version(cuda ?? undefined),
  };
}

/** amd-smi when present, else rocm-smi; both read best-effort (their JSON shapes change between releases). */
export function readAmd(run: Run): Gpu | null {
  const q = run(["rocm-smi", "--showproductname", "--showmeminfo", "vram", "--showdriverversion", "--json"], 20_000);
  if (!q.ok) return null;
  let j: Record<string, Record<string, string>>;
  try {
    j = JSON.parse(q.out);
  } catch {
    return null;
  }
  const cards = Object.entries(j).filter(([k]) => /^card[0-9]+$/.test(k));
  if (cards.length === 0) return null;
  const first = cards[0]![1];
  const name = first["Card Series"] ?? first["Card series"] ?? first["Card SKU"] ?? "AMD GPU";
  const bytes = Number(first["VRAM Total Memory (B)"] ?? 0);
  const driver = j.system?.["Driver version"] ?? "unknown";
  const rocm = run(["cat", "/opt/rocm/.info/version"], 5_000);
  return { vendor: "amd", name: clean(name), count: cards.length, memory_gb: Math.round(bytes / 1024 ** 3), driver: version(driver) ?? "unknown", runtime: rocm.ok ? version(rocm.out.trim()) : null };
}

/** Over this much memory in use, a GPU is busy: an engine in another container shows no process here. */
export const BUSY_MIB = 1024;

const rows = (out: string) => out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/**
 * Which GPUs are in use, read with the vendor's own tool. A GPU's UUID and the process ids are read only to put a
 * process on its GPU, here in memory: neither reaches the report. null when nothing was read.
 */
export function readGpuUse(run: Run, vendor: Gpu["vendor"]): GpuUse[] | null {
  return vendor === "nvidia" ? readNvidiaUse(run) : readAmdUse(run);
}

function readNvidiaUse(run: Run): GpuUse[] | null {
  const q = run(["nvidia-smi", "--query-gpu=index,uuid,memory.used", "--format=csv,noheader,nounits"], 20_000);
  if (!q.ok) return null;
  const gpus: { index: number; uuid: string; mib: number }[] = [];
  for (const line of rows(q.out)) {
    const [i, uuid, mem] = line.split(",").map((s) => s.trim());
    const index = Number(i);
    const mib = Number(mem);
    if (!Number.isInteger(index) || index < 0 || !uuid || !Number.isFinite(mib)) return null;
    gpus.push({ index, uuid, mib });
  }
  if (gpus.length === 0) return null;
  const apps = run(["nvidia-smi", "--query-compute-apps=gpu_uuid,pid", "--format=csv,noheader"], 20_000);
  const used = new Set(apps.ok ? rows(apps.out).map((l) => l.split(",")[0]!.trim()) : []);
  return gpus.map((g) => ({ index: g.index, memory_used_mib: Math.round(g.mib), busy: used.has(g.uuid) || g.mib > BUSY_MIB }));
}

/** rocm-smi's VRAM in use per card: its process list does not say which GPU a process is on, so memory decides. */
function readAmdUse(run: Run): GpuUse[] | null {
  const q = run(["rocm-smi", "--showmeminfo", "vram", "--json"], 20_000);
  if (!q.ok) return null;
  let j: Record<string, Record<string, string>>;
  try {
    j = JSON.parse(q.out);
  } catch {
    return null;
  }
  const gpus: GpuUse[] = [];
  for (const [k, v] of Object.entries(j)) {
    const index = /^card([0-9]+)$/.exec(k)?.[1];
    if (index === undefined) continue;
    const mib = Number(v?.["VRAM Total Used Memory (B)"]) / 1024 ** 2;
    if (!Number.isFinite(mib)) return null;
    gpus.push({ index: Number(index), memory_used_mib: Math.round(mib), busy: mib > BUSY_MIB });
  }
  return gpus.length ? gpus.sort((a, b) => a.index - b.index) : null;
}

/** Where the engine's version was read: its own command on PATH (what a kit's serve.sh runs), or the python3 import. */
export type EngineFrom = "command" | "python";

/** The last version-shaped word an engine's own command printed (it may print log lines before it). */
function lastVersion(out: string): string | null {
  const last = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? "";
  const word = /([0-9]+\.[0-9]+[0-9A-Za-z.+_-]*)$/.exec(last)?.[1];
  return version(word);
}

/**
 * The engine on this machine: first its own command on PATH (`vllm --version`, `sglang --version`), which is what a
 * kit's serve.sh starts, then the python3 on PATH importing it. Either may be the one a kit runs, so both are read.
 */
export function readEngineFrom(run: Run): { engine: NonNullable<Report["engine"]>; from: EngineFrom } | null {
  for (const name of ["vllm", "sglang"] as const) {
    const q = run([name, "--version"], 60_000);
    const v = q.ok ? lastVersion(q.out) : null;
    if (v) return { engine: { name, version: v }, from: "command" };
  }
  for (const name of ["vllm", "sglang"] as const) {
    const q = run(["python3", "-I", "-c", `import ${name},sys;sys.stdout.write(${name}.__version__)`], 60_000);
    const v = version(q.out.trim());
    if (q.ok && v) return { engine: { name, version: v }, from: "python" };
  }
  return null;
}

export function readEngine(run: Run): Report["engine"] {
  return readEngineFrom(run)?.engine ?? null;
}

/** systemd runs this machine (sd_booted): installed alone, as in most containers, it runs nothing. */
export const systemdRunning = (): boolean => existsSync("/run/systemd/system");

export function doctor(run: Run = runLocal, booted: () => boolean = systemdRunning): Report {
  const checks: Check[] = [];
  const linux = process.platform === "linux";
  checks.push({ id: "os", state: linux ? "true" : "false", value: process.platform, why: linux ? "Linux." : "Serving a kit needs Linux. Traces and status work here." });
  const gpu = readNvidia(run) ?? readAmd(run);
  const gpus = gpu ? readGpuUse(run, gpu.vendor) : null;
  const busy = gpus?.filter((g) => g.busy).map((g) => g.index) ?? [];
  const use = !gpus ? "" : busy.length ? ` In use (it may be serving): GPU ${busy.join(", ")}.` : " None is in use.";
  checks.push(gpu ? { id: "gpu", state: "true", value: `${gpu.count} x ${gpu.name}`, why: `${gpu.memory_gb} GB each, driver ${gpu.driver}${gpu.runtime ? `, ${gpu.vendor === "nvidia" ? "CUDA" : "ROCm"} ${gpu.runtime}` : ""}.${use}` } : { id: "gpu", state: "false", value: null, why: "No NVIDIA or AMD GPU was read (nvidia-smi and rocm-smi gave nothing)." });
  const found = readEngineFrom(run);
  const engine = found?.engine ?? null;
  checks.push(
    found
      ? { id: "engine", state: "true", value: `${found.engine.name} ${found.engine.version}`, why: found.from === "command" ? `Read from \`${found.engine.name} --version\` on PATH, the command a kit's serve.sh runs.` : "Read from the python3 on PATH. Its own command is not on PATH." }
      : { id: "engine", state: "unknown", value: null, why: "Neither vllm nor sglang runs from PATH or imports with the python3 on PATH. A kit names the engine it needs." },
  );
  const sd = run(["systemctl", "--version"], 5_000);
  const sdv = /systemd\s+([0-9]+)/.exec(sd.out)?.[1];
  const running = linux && booted();
  const notNeeded = "Not needed: serve runs without it. Run the line `rightnow kit serve <kit folder> --json` gives in the foreground, or under your own process manager (a container entrypoint, supervisord, tmux).";
  checks.push(
    running
      ? { id: "systemd", state: "true", value: sd.ok && sdv ? Number(sdv) : null, why: "systemd runs this machine. It can keep the line `rightnow kit serve <kit folder> --json` gives running as a service. Serve never needs it." }
      : { id: "systemd", state: "false", value: null, why: `systemd does not run this machine${sd.ok && sdv ? " (it is installed, as in most containers)" : ""}. ${notNeeded}` },
  );
  const df = run(["df", "-Pk", homedir()], 5_000);
  const free = Number(df.out.split(/\r?\n/)[1]?.trim().split(/\s+/)[3] ?? NaN);
  checks.push(Number.isFinite(free) ? { id: "disk", state: free > 50 * 1024 * 1024 ? "true" : "false", value: Math.round(free / 1024 / 1024), why: "GB free in the home folder (a kit needs room for its files. The weights are yours and stay where they are)." } : { id: "disk", state: "unknown", value: null, why: "df gave nothing." });
  const root = typeof process.getuid === "function" && process.getuid() === 0;
  checks.push({ id: "user", state: "true", value: root ? "root" : "not root", why: root ? "Running as root: the kit's programs run as root too. That works (containers usually run so). A named user is safer where you have one." : "Not root." });
  return { os: process.platform, gpu, engine, checks, gpus, free_gpus: gpus ? gpus.filter((g) => !g.busy).map((g) => g.index) : null };
}

function clean(s: string): string {
  const t = s.replace(/[^A-Za-z0-9 ._()-]/g, "").trim().slice(0, 64);
  return t === "" ? "unknown" : t;
}

function version(s: string | undefined): string | null {
  if (!s) return null;
  const m = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/.exec(s.trim());
  return m ? m[0] : null;
}
