import { existsSync } from "node:fs";
import { cliChecks, CLI_CHECK_IDS } from "./cli-checks.ts";
import { homedir } from "node:os";
import { runChild } from "../core/child.ts";

/**
 * `rightnow doctor`: what this machine is, read locally with the vendor's own tools. Nothing is sent anywhere. Every
 * check is true, false or unknown with a reason, and no value of the environment is printed. Each also reads pass, warn
 * or fail (`result`): fail stops a kit on this machine, warn is worth a look, pass needs nothing.
 */

export type State = "true" | "false" | "unknown";
export type Grade = "pass" | "warn" | "fail";

export interface Check {
  id: string;
  state: State;
  /** pass, warn or fail, from the state and what it means for a kit on this machine (gradeOf). */
  result: Grade;
  value: string | number | null;
  why: string;
}

/**
 * A check's grade. A false state fails, except systemd (serve never needs it) and the checks on rightnow itself
 * (cli-checks.ts), which warn: neither stops a kit. An unknown state warns, and so do a reachable GPU whose use was not
 * read or that is in use (warm and verify need a GPU that is not), and running as root.
 */
export function gradeOf(c: Omit<Check, "result">, gpusRead: boolean, busy: number): Grade {
  if (c.id === "systemd") return "pass";
  if (c.state === "unknown") return "warn";
  if (c.state === "false") return CLI_CHECK_IDS.has(c.id) ? "warn" : "fail";
  if (c.id === "gpu" && (!gpusRead || busy > 0)) return "warn";
  if (c.id === "user" && c.value === "root") return "warn";
  return "pass";
}

export interface Gpu {
  vendor: "nvidia" | "amd";
  name: string;
  count: number;
  memory_gb: number;
  driver: string;
  runtime: string | null;
  /**
   * The GPU type, as a kit names it: NVIDIA's compute capability ("10.0" reads sm_100). null when it was not read (AMD,
   * or a driver that does not answer compute_cap), and then a kit's fit is read by the GPU's name.
   */
  sm?: string | null;
  /** true when the GPUs differ in name, compute capability or capacity. Never infer all cards from the first. */
  mixed?: boolean;
}

/** One GPU's use, by its index. Busy when a compute process is on it or over BUSY_MIB of its memory is in use. */
export interface GpuUse {
  index: number;
  memory_used_mib: number;
  busy: boolean;
}

/**
 * Each GPU's UUID, as the vendor's tool read it with the GPU's use: held in memory beside that GpuUse, never in it, so it
 * never reaches the report, its JSON or a copy of it. The kit's GPU guard reads it to tell which card a step is given when
 * CUDA_VISIBLE_DEVICES names cards by UUID.
 */
const UUIDS = new WeakMap<GpuUse, string>();

/** The UUID read with this GPU's use; null when none was (AMD, or a GpuUse not made by readGpus). */
export const gpuUuid = (g: GpuUse): string | null => UUIDS.get(g) ?? null;

export interface Report {
  os: string;
  gpu: Gpu | null;
  engine: { name: "vllm" | "sglang"; version: string } | null;
  checks: Check[];
  /** Each GPU's use. null when it was not read: then warm and verify refuse (gpu_unread) unless --allow-unread-gpus. */
  gpus?: GpuUse[] | null;
  /** The indexes of the GPUs that are not busy, or null when not read. */
  free_gpus?: number[] | null;
}

/** What one of the vendor's tools answered: ok when it exited 0. timedOut: it ran past its time limit and was stopped. */
export interface RunOut {
  ok: boolean;
  out: string;
  timedOut?: boolean;
}

/**
 * Runs one of the vendor's tools. runLocal waits without holding this process, so the MCP server answers other calls
 * while a tool runs. A test may answer at once.
 */
export type Run = (argv: string[], timeoutMs: number) => RunOut | Promise<RunOut>;

/**
 * On Windows, nvidia-smi finds its NVML library through these (without ProgramFiles it exits 255, "Failed to initialize
 * NVML"). Passed to the vendor's tool only, never printed.
 */
const WINDOWS_ENV = ["ProgramFiles", "ProgramW6432", "SystemRoot"] as const;

export async function runLocal(argv: string[], timeoutMs: number): Promise<RunOut> {
  const env: Record<string, string> = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: homedir(), LANG: "C" };
  if (process.platform === "win32") {
    for (const k of WINDOWS_ENV) {
      const v = process.env[k];
      if (typeof v === "string") env[k] = v;
    }
  }
  const p = await runChild(argv, { timeoutMs, env });
  return { ok: p.code === 0, out: p.out, timedOut: p.timedOut };
}

/** A tool that could not be asked (one that throws) reads as one that answered nothing. */
async function ask(run: Run, argv: string[], timeoutMs: number): Promise<RunOut> {
  try {
    return await run(argv, timeoutMs);
  } catch {
    return { ok: false, out: "" };
  }
}

/** A compute capability as nvidia-smi gives it ("10.0", "9.0", "12.1"), as the GPU type a kit names (sm_100, sm_90). */
export function smOf(cap: string | undefined): string | null {
  const m = /^([0-9]{1,2})\.([0-9])$/.exec(cap?.trim() ?? "");
  return m ? `sm_${Number(m[1])}${m[2]}` : null;
}

/** The fields of a GPU nvidia-smi is asked for, in one query: what it is, then its use. compute_cap goes last. */
const NV_FIELDS = "name,memory.total,driver_version,index,uuid,memory.used";

type Card = Pick<Gpu, "name" | "memory_gb" | "sm"> & { index: number };
// Local matching only. The aggregate report never includes a list of device identities.
const inventory = new WeakMap<Gpu, readonly Card[]>();

function capacity(value: unknown, unit: number): number {
  const n = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n / unit) : 0;
}

function summarize(common: Pick<Gpu, "vendor" | "driver" | "runtime">, cards: readonly Card[]): Gpu {
  const first = cards[0]!;
  const oneType = cards.every(c => c.sm === first.sm);
  const oneCapacity = cards.every(c => c.memory_gb === first.memory_gb);
  const same = oneType && oneCapacity && cards.every(c => c.name === first.name);
  const gpu: Gpu = {
    vendor: common.vendor, driver: common.driver, runtime: common.runtime,
    name: first.name, count: cards.length, memory_gb: oneCapacity ? first.memory_gb : 0,
    ...(common.vendor === "nvidia" ? { sm: oneType ? first.sm ?? null : null } : {}),
    ...(same ? {} : { mixed: true }),
  };
  inventory.set(gpu, cards);
  return gpu;
}

/** Return a single observation for the devices actually selected, without another device query. */
export function selectedGpu(gpu: Gpu, indexes: readonly number[]): Gpu | null {
  const cards = inventory.get(gpu);
  if (!cards || !indexes.length || new Set(indexes).size !== indexes.length) return null;
  const selected = cards.filter(c => indexes.includes(c.index));
  return selected.length === indexes.length ? summarize(gpu, selected) : null;
}

/**
 * nvidia-smi read once for every GPU field: one line per GPU, "name, memory MiB, driver, index, uuid, memory used MiB,
 * compute capability". The CUDA version (the plain header) and the compute processes are asked at the same time. A
 * driver that does not know compute_cap refuses the whole query: it is asked again without it (sm null). A query that
 * ran out of time is not asked again (a hung driver would make every step wait twice). The type is named only when
 * every GPU has the same one. Conflicting device identities cannot establish a GPU count. The use is null when
 * a line's index, uuid or memory used does not read, as it was when they were asked apart.
 */
async function readNvidiaAll(run: Run): Promise<{ gpu: Gpu; gpus: GpuUse[] | null } | null> {
  const query = (fields: string) => ask(run, ["nvidia-smi", `--query-gpu=${fields}`, "--format=csv,noheader,nounits"], 20_000);
  const head = ask(run, ["nvidia-smi"], 20_000);
  const apps = ask(run, ["nvidia-smi", "--query-compute-apps=gpu_uuid,pid", "--format=csv,noheader"], 20_000);
  let q = await query(`${NV_FIELDS},compute_cap`);
  if (!q.ok && q.timedOut !== true) q = await query(NV_FIELDS);
  if (!q.ok) return null;
  const lines = rows(q.out).map((l) => l.split(",").map((s) => s.trim()));
  if (lines.length === 0) return null;
  const indexes = new Set<number>(), ids = new Set<string>();
  const cards: Card[] = [];
  for (const [name, mem, , rawIndex, id, , cap] of lines) {
    const index = rawIndex && /^\d+$/.test(rawIndex) ? Number(rawIndex) : NaN;
    if (Number.isSafeInteger(index)) {
      if (indexes.has(index)) return null;
      indexes.add(index);
    }
    if (id && /^GPU-/i.test(id)) {
      if (ids.has(id.toLowerCase())) return null;
      ids.add(id.toLowerCase());
    }
    cards.push({ index, name: clean(name ?? ""), memory_gb: capacity(mem, 1024), sm: smOf(cap) });
  }
  const cuda = /CUDA Version:\s*([0-9.]+)/.exec((await head).out)?.[1] ?? null;
  const gpu = summarize({ vendor: "nvidia", driver: version(lines[0]![2]) ?? "unknown", runtime: version(cuda ?? undefined) }, cards);
  const seen: { index: number; uuid: string; mib: number }[] = [];
  for (const l of lines) {
    const index = Number(l[3]);
    const mib = Number(l[5]);
    if (!Number.isSafeInteger(index) || !l[3] || index < 0 || !l[4] || !l[5] || !Number.isFinite(mib) || mib < 0) return { gpu, gpus: null };
    seen.push({ index, uuid: l[4], mib });
  }
  const a = await apps;
  const used = new Set(a.ok ? rows(a.out).map((l) => l.split(",")[0]!.trim()) : []);
  const gpus = seen.map((g) => {
    const use: GpuUse = { index: g.index, memory_used_mib: Math.round(g.mib), busy: used.has(g.uuid) || g.mib > BUSY_MIB };
    UUIDS.set(use, g.uuid);
    return use;
  });
  return { gpu, gpus };
}

/** This machine's NVIDIA GPUs, as readNvidiaAll reads them. null when nvidia-smi gave nothing. */
export async function readNvidia(run: Run): Promise<Gpu | null> {
  return (await readNvidiaAll(run))?.gpu ?? null;
}

/** amd-smi when present, else rocm-smi; both read best-effort (their JSON shapes change between releases). */
export async function readAmd(run: Run): Promise<Gpu | null> {
  const [q, rocm] = await Promise.all([
    ask(run, ["rocm-smi", "--showproductname", "--showmeminfo", "vram", "--showdriverversion", "--json"], 20_000),
    ask(run, ["cat", "/opt/rocm/.info/version"], 5_000),
  ]);
  if (!q.ok) return null;
  let j: Record<string, Record<string, string>>;
  try {
    j = JSON.parse(q.out);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const cards: Card[] = [];
  for (const [key, item] of Object.entries(j)) {
    if (!/^card[0-9]+$/.test(key)) continue;
    const index = Number(key.slice(4));
    if (!Number.isSafeInteger(index) || cards.some(c => c.index === index)) return null;
    const name = item?.["Card Series"] ?? item?.["Card series"] ?? item?.["Card SKU"];
    cards.push({ index, name: clean(typeof name === "string" ? name : ""), memory_gb: capacity(item?.["VRAM Total Memory (B)"], 1024 ** 3) });
  }
  if (!cards.length) return null;
  const driver = j.system?.["Driver version"];
  return summarize({ vendor: "amd", driver: version(driver) ?? "unknown", runtime: rocm.ok ? version(rocm.out.trim()) : null }, cards);
}

/** Over this much memory in use, a GPU is busy: an engine in another container shows no process here. */
export const BUSY_MIB = 1024;

const rows = (out: string) => out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/**
 * This machine's GPUs and which of them are in use, read with the vendor's own tool and nothing else: what `check --gpu
 * here` and the GPU guard of a kit start need. A GPU's UUID and the process ids are read to put a process on its GPU,
 * and the UUID is kept beside its GpuUse for the kit's GPU guard (gpuUuid), in memory only: neither reaches the report.
 * gpu null when no GPU was read, gpus null when their use was not.
 */
export async function readGpus(run: Run = runLocal): Promise<{ gpu: Gpu | null; gpus: GpuUse[] | null }> {
  const nvidia = await readNvidiaAll(run);
  if (nvidia) return nvidia;
  const [gpu, gpus] = await Promise.all([readAmd(run), readAmdUse(run)]);
  // The two ROCm queries may describe different sets. Never assume a missing usage row is idle.
  const sameCards = gpu && gpus && gpus.length === gpu.count && selectedGpu(gpu, gpus.map(g => g.index)) !== null;
  return { gpu, gpus: sameCards ? gpus : null };
}

/** rocm-smi's VRAM in use per card: its process list does not say which GPU a process is on, so memory decides. */
async function readAmdUse(run: Run): Promise<GpuUse[] | null> {
  const q = await ask(run, ["rocm-smi", "--showmeminfo", "vram", "--json"], 20_000);
  if (!q.ok) return null;
  let j: Record<string, Record<string, string>>;
  try {
    j = JSON.parse(q.out);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const gpus: GpuUse[] = [];
  for (const [k, v] of Object.entries(j)) {
    const index = /^card([0-9]+)$/.exec(k)?.[1];
    if (index === undefined) continue;
    const raw = v?.["VRAM Total Used Memory (B)"];
    const mib = Number(raw) / 1024 ** 2;
    if (raw == null || String(raw).trim() === "" || !Number.isFinite(mib) || mib < 0) return null;
    gpus.push({ index: Number(index), memory_used_mib: Math.round(mib), busy: mib > BUSY_MIB });
  }
  return gpus.length ? gpus.sort((a, b) => a.index - b.index) : null;
}

/** Where the engine's version was read: its own command on PATH (what a kit's serve.sh runs), or the python3 import. */
export type EngineFrom = "command" | "python";
type EngineName = NonNullable<Report["engine"]>["name"];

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
export async function readEngineFrom(run: Run, preferred?: EngineName): Promise<{ engine: NonNullable<Report["engine"]>; from: EngineFrom } | null> {
  // A kit can reorder existing probes only. Never turn a manifest value into a command or an import.
  // Keep PATH ahead of Python. A different build on PATH must remain visible to the exact version check.
  const names = (["vllm", "sglang"] as const).toSorted((a, b) => Number(b === preferred) - Number(a === preferred));
  for (const name of names) {
    const q = await ask(run, [name, "--version"], 60_000);
    const v = q.ok ? lastVersion(q.out) : null;
    if (v) return { engine: { name, version: v }, from: "command" };
  }
  for (const name of names) {
    const q = await ask(run, ["python3", "-I", "-c", `import ${name},sys;sys.stdout.write(${name}.__version__)`], 60_000);
    const v = version(q.out.trim());
    if (q.ok && v) return { engine: { name, version: v }, from: "python" };
  }
  return null;
}

/** systemd runs this machine (sd_booted): installed alone, as in most containers, it runs nothing. */
export const systemdRunning = (): boolean => existsSync("/run/systemd/system");

/**
 * The whole report. Its reads stand alone (the GPUs, the engine, systemd, the disk), so they run at the same time: it
 * takes as long as the slowest one, `vllm --version` on a GPU box, not their sum.
 */
export async function doctor(run: Run = runLocal, booted: () => boolean = systemdRunning, preferred?: EngineName): Promise<Report> {
  const checks: Omit<Check, "result">[] = [];
  const linux = process.platform === "linux";
  const [{ gpu, gpus }, found, sd, df] = await Promise.all([
    readGpus(run),
    readEngineFrom(run, preferred),
    ask(run, ["systemctl", "--version"], 5_000),
    ask(run, ["df", "-Pk", homedir()], 5_000),
  ]);
  checks.push({ id: "os", state: linux ? "true" : "false", value: process.platform, why: linux ? "Linux." : "Serving a kit needs Linux. Traces and status work here." });
  const busy = gpus?.filter((g) => g.busy).map((g) => g.index) ?? [];
  const use = !gpus ? "" : busy.length ? ` In use (it may be serving): GPU ${busy.join(", ")}.` : " None is in use.";
  checks.push(!gpu ? { id: "gpu", state: "false", value: null, why: "No NVIDIA or AMD GPU was read (nvidia-smi and rocm-smi gave nothing)." }
    : gpu.mixed ? { id: "gpu", state: "true", value: `${gpu.count} GPUs`, why: `GPU types or memory differ. Check the GPUs selected for the kit.${use}` }
    : { id: "gpu", state: "true", value: `${gpu.count} x ${gpu.name}`, why: `${gpu.memory_gb ? `${gpu.memory_gb} GB each` : "Memory unread"}, driver ${gpu.driver}${gpu.runtime ? `, ${gpu.vendor === "nvidia" ? "CUDA" : "ROCm"} ${gpu.runtime}` : ""}${gpu.sm ? `, type ${gpu.sm}` : ""}.${use}` });
  const engine = found?.engine ?? null;
  checks.push(
    found
      ? { id: "engine", state: "true", value: `${found.engine.name} ${found.engine.version}`, why: found.from === "command" ? `Read from \`${found.engine.name} --version\` on PATH, the command a kit's serve.sh runs.` : "Read from the python3 on PATH. Its own command is not on PATH." }
      : { id: "engine", state: "unknown", value: null, why: "Neither vllm nor sglang runs from PATH or imports with the python3 on PATH. A kit names the engine it needs." },
  );
  const sdv = /systemd\s+([0-9]+)/.exec(sd.out)?.[1];
  const running = linux && booted();
  const notNeeded = "Not needed: serve runs without it. Run the line `rightnow kit serve KIT_DIR --json` gives in the foreground, or under your own process manager (a container entrypoint, supervisord, tmux).";
  checks.push(
    running
      ? { id: "systemd", state: "true", value: sd.ok && sdv ? Number(sdv) : null, why: "systemd runs this machine. It can keep the line `rightnow kit serve KIT_DIR --json` gives running as a service. Serve never needs it." }
      : { id: "systemd", state: "false", value: null, why: `systemd does not run this machine${sd.ok && sdv ? " (it is installed, as in most containers)" : ""}. ${notNeeded}` },
  );
  const free = Number(df.out.split(/\r?\n/)[1]?.trim().split(/\s+/)[3] ?? NaN);
  checks.push(Number.isFinite(free) ? { id: "disk", state: free > 50 * 1024 * 1024 ? "true" : "false", value: Math.round(free / 1024 / 1024), why: "GB free in the home folder (a kit needs room for its files. The weights are yours and stay where they are)." } : { id: "disk", state: "unknown", value: null, why: "df gave nothing." });
  const root = typeof process.getuid === "function" && process.getuid() === 0;
  checks.push({ id: "user", state: "true", value: root ? "root" : "not root", why: root ? "Running as root: the kit's programs run as root too. That works (containers usually run so). A named user is safer where you have one." : "Not root." });
  // Then rightnow itself: the skill a coding agent reads, and what Bun reads before rightnow starts. Only when either has something to say.
  checks.push(...cliChecks());
  const graded = checks.map((c) => ({ ...c, result: gradeOf(c, gpus !== null, busy.length) }));
  return { os: process.platform, gpu, engine, checks: graded, gpus, free_gpus: gpus ? gpus.filter((g) => !g.busy).map((g) => g.index) : null };
}

function clean(s: string): string {
  // Do not convert a clipped label or a joined word into another model name.
  const t = s.replace(/[^A-Za-z0-9 ._()-]+/g, " ").trim();
  return t === "" || t.length > 64 ? "unknown" : t;
}

function version(s: string | undefined): string | null {
  if (!s || typeof s !== "string") return null;
  const m = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/.exec(s.trim());
  return m ? m[0] : null;
}
