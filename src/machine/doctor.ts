import { existsSync } from "node:fs";
import { cliChecks, CLI_CHECK_IDS } from "./cli-checks.ts";
import { homedir } from "node:os";
import { runChild } from "../core/child.ts";

/**
 * `rightnow doctor`: what this machine is, read locally with the vendor's own tools. Nothing is sent anywhere. Every
 * check is true, false or unknown with a reason, and no value of the environment is printed. Each also reads pass, warn
 * or fail (`result`): fail stops a kit on this machine, warn is worth a look, pass needs nothing.
 */

/** A preliminary check only. The kit and model can live on other disks. */
export const DISK_RULE_GB = 50;
export const DISK_GUIDE = `${DISK_RULE_GB} GB is a rough guide. Check free space on the drives for your kit and model.`;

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
 * A check's grade. A false state fails, except systemd (serve never needs it), the home disk guide and the checks
 * on rightnow itself. An unknown state warns, and so do a reachable GPU whose use was not
 * read or that is in use (warm and verify need a GPU that is not), and running as root.
 */
export function gradeOf(c: Omit<Check, "result">, gpusRead: boolean, busy: number): Grade {
  if (c.id === "systemd") return "pass";
  if (c.state === "unknown") return "warn";
  if (c.state === "false") return c.id === "disk" || CLI_CHECK_IDS.has(c.id) ? "warn" : "fail";
  if (c.id === "gpu" && (!gpusRead || busy > 0)) return "warn";
  if (c.id === "user" && c.value === "root") return "warn";
  return "pass";
}

export interface Gpu {
  /** Its maker, in lower case. */
  vendor: string;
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

/** The static inventory can still rule out a device when its usage could not be read. */
export function inventoryIncludes(gpu: Gpu, indexes: readonly number[]): boolean | undefined {
  const cards = inventory.get(gpu);
  return cards && indexes.every(i => cards.some(c => c.index === i));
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

type AmdRow = Record<string, unknown>;
const amdObject = (v: unknown): AmdRow =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as AmdRow : {};

/** AMD SMI CLI 6.4.3 prints an array. 7.1.1 puts it under gpu_data. Match gpu IDs, never row positions. */
function amdRows(reply: RunOut): Map<number, AmdRow> | null {
  if (!reply.ok || reply.timedOut) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(reply.out);
  } catch {
    return null;
  }
  const list = Array.isArray(raw) ? raw : amdObject(raw).gpu_data;
  if (!Array.isArray(list) || !list.length) return null;
  const result = new Map<number, AmdRow>();
  for (const entry of list) {
    const row = amdObject(entry);
    const index = row.gpu;
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || result.has(index)) return null;
    result.set(index, row);
  }
  return result;
}

/** AMD SMI divides VRAM bytes by 1024 ** 2 and labels the resulting whole MiB as MB. */
function amdMiB(field: unknown): number | null {
  const { unit, value } = amdObject(field);
  return unit === "MB" && typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * ROCm/amdsmi 6.4.3 and 7.1.1, amdsmi_commands.py process(): an unfiltered empty result is one
 * explicit marker, never an empty list. Keep only the busy bit. Process details stay out of the report.
 */
function amdProcessBusy(row: AmdRow | undefined): boolean | null {
  const list = row?.process_list;
  if (!Array.isArray(list) || !list.length) return null;
  if (list.length === 1 && amdObject(list[0]).process_info === "No running processes detected") return false;
  for (const entry of list) {
    const pid = amdObject(amdObject(entry).process_info).pid;
    if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) return null;
  }
  return true;
}

function amdUsage(devices: Map<number, AmdRow>, reply: RunOut, apps: RunOut): GpuUse[] | null {
  const metrics = amdRows(reply);
  const processes = amdRows(apps);
  if (!metrics || metrics.size !== devices.size || !processes || processes.size !== devices.size) return null;
  const usage: GpuUse[] = [];
  for (const [index, card] of devices) {
    const active = amdProcessBusy(processes.get(index));
    if (active === null) return null;
    const memory = amdObject(metrics.get(index)?.mem_usage);
    const total = amdMiB(amdObject(card.vram).size);
    const used = amdMiB(memory.used_vram);
    if (!total || amdMiB(memory.total_vram) !== total || used === null || used > total) return null;
    // A whole MiB at the cutoff may have lost a fraction above it. Never report that card as idle.
    if (!active && used === BUSY_MIB) return null;
    usage.push({ index, memory_used_mib: used, busy: active || used > BUSY_MIB });
  }
  return usage.sort((a, b) => a.index - b.index);
}

async function readAmdSmi(run: Run, usage: boolean): Promise<{ gpu: Gpu; gpus: GpuUse[] | null } | null> {
  const devices = amdRows(await ask(run, ["amd-smi", "static", "--asic", "--driver", "--vram", "--json"], 20_000));
  if (!devices) return null;
  const cards: Card[] = [];
  const drivers = new Set<string>();
  for (const [index, row] of devices) {
    const asic = amdObject(row.asic);
    // AMD's PCI vendor ID. No family or model lookup is needed.
    if (asic.vendor_id !== "0x1002") return null;
    const label = asic.market_name;
    const name = typeof label === "string" && !/^N\/A$/i.test(label.trim()) ? clean(label) : "unknown";
    const driver = amdObject(row.driver).version;
    drivers.add(typeof driver === "string" ? version(driver) ?? "unknown" : "unknown");
    cards.push({ index, name, memory_gb: capacity(amdMiB(amdObject(row.vram).size), 1024) });
  }
  const [rocm, metrics, apps] = await Promise.all([
    ask(run, ["cat", "/opt/rocm/.info/version"], 5_000),
    usage ? ask(run, ["amd-smi", "metric", "--mem-usage", "--json"], 20_000) : null,
    usage ? ask(run, ["amd-smi", "process", "--json"], 20_000) : null,
  ]);
  const driver = drivers.size === 1 ? [...drivers][0]! : "unknown";
  const gpu = summarize({ vendor: "amd", driver, runtime: rocm.ok ? version(rocm.out.trim()) : null }, cards);
  return { gpu, gpus: metrics && apps ? amdUsage(devices, metrics, apps) : null };
}

/** Prefer a complete AMD SMI inventory. Never combine indexes from different tools. */
export async function readAmd(run: Run): Promise<Gpu | null> {
  return (await readAmdSmi(run, false))?.gpu ?? readRocm(run);
}

async function readRocm(run: Run): Promise<Gpu | null> {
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
export async function readGpus(run: Run = runLocal, platform: string = process.platform): Promise<{ gpu: Gpu | null; gpus: GpuUse[] | null }> {
  // A Mac's own GPU shares the machine's memory. macOS does not say what uses it.
  if (platform === "darwin") return { gpu: await readApple(run), gpus: null };
  const nvidia = await readNvidiaAll(run);
  if (nvidia) return nvidia;
  const amd = await readAmdSmi(run, true);
  if (amd) return amd;
  const [gpu, gpus] = await Promise.all([readRocm(run), readAmdUse(run)]);
  // The two ROCm queries may describe different sets. Never assume a missing usage row is idle.
  const sameCards = gpu && gpus && gpus.length === gpu.count && selectedGpu(gpu, gpus.map(g => g.index)) !== null;
  return { gpu, gpus: sameCards ? gpus : null };
}

/** What else is on one GPU: the memory that is free there, null when it was not read, how many programs its tool lists, and their names. */
export interface Beside { free_mib: number | null; count: number; programs: string[] }

/** A program by the last part of its path, in characters that hold no sentence. Null where the tool names none. */
function programName(path: string): string | null {
  const own = /^[A-Za-z]:\\/.test(path) ? path : path.trim().split(" ")[0]!;
  return /^(?:\[|N\/A$|$)/.test(own) ? null : own.split(/[\\/]/).at(-1)!.replace(/[^A-Za-z0-9._+-]/g, "_").slice(0, 40) || null;
}

/**
 * Only for `rightnow gpu-test`, which tells the person what it will run beside. By the GPU's index, as readGpus has it.
 * The free memory is the tool's own figure: what a driver keeps for itself is neither used nor free.
 */
export async function readBeside(gpu: Gpu | null, run: Run = runLocal): Promise<Map<number, Beside>> {
  const all = new Map<number, Beside>();
  // A program that the tool does not name is counted all the same.
  const add = (index: number, free_mib: number | null, paths: readonly unknown[]): void => {
    all.set(index, { free_mib, count: paths.length, programs: [...new Set(paths.flatMap(p => typeof p === "string" ? programName(p) ?? [] : []))] });
  };
  if (gpu?.vendor === "nvidia") {
    const [cards, apps] = await Promise.all([
      ask(run, ["nvidia-smi", "--query-gpu=index,uuid,memory.free", "--format=csv,noheader,nounits"], 20_000),
      ask(run, ["nvidia-smi", "--query-compute-apps=gpu_uuid,process_name", "--format=csv,noheader"], 20_000),
    ]);
    const on = apps.ok ? rows(apps.out).map(l => [l.slice(0, l.indexOf(",")).trim(), l.slice(l.indexOf(",") + 1).trim()] as const) : [];
    for (const l of cards.ok ? rows(cards.out) : []) {
      const [index = "", id, free = ""] = l.split(",").map(s => s.trim());
      if (/^\d+$/.test(index)) add(Number(index), /^\d+$/.test(free) ? Number(free) : null, on.filter(([of]) => of === id).map(([, path]) => path));
    }
  } else if (gpu?.vendor === "amd") {
    const [metric, apps] = await Promise.all([ask(run, ["amd-smi", "metric", "--mem-usage", "--json"], 20_000), ask(run, ["amd-smi", "process", "--json"], 20_000)]);
    const on = amdRows(apps);
    for (const [index, row] of amdRows(metric) ?? []) {
      const list = on?.get(index)?.process_list;
      add(index, amdMiB(amdObject(row.mem_usage).free_vram), Array.isArray(list) ? list.map(p => amdObject(amdObject(p).process_info)).filter(p => p.pid !== undefined).map(p => p.name) : []);
    }
  }
  return all;
}

async function readApple(run: Run): Promise<Gpu | null> {
  const [shown, memory] = await Promise.all([ask(run, ["/usr/sbin/system_profiler", "SPDisplaysDataType", "-json"], 20_000), ask(run, ["/usr/sbin/sysctl", "-n", "hw.memsize"], 5_000)]);
  if (!shown.ok) return null;
  let list: unknown;
  try { list = (JSON.parse(shown.out) as { SPDisplaysDataType?: unknown }).SPDisplaysDataType; } catch { return null; }
  const own = (Array.isArray(list) ? list as Record<string, unknown>[] : []).find(g => /apple/i.test(String(g?.sppci_vendor ?? g?.spdisplays_vendor ?? "")));
  const name = typeof own?.sppci_model === "string" ? own.sppci_model.replace(/[^A-Za-z0-9 ._+-]/g, " ").replace(/ +/g, " ").trim().slice(0, 64) : "";
  if (!name) return null;
  const gb = memory.ok ? Math.round(Number(memory.out.trim()) / 1024 ** 3) : 0;
  return { vendor: "apple", name, count: 1, memory_gb: Number.isFinite(gb) && gb > 0 ? gb : 0, driver: "unknown", runtime: null };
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

/** A working engine command may use its own environment. Warm and verify need python3 on PATH. */
function pythonCheck(reply: RunOut): Omit<Check, "result"> {
  const id = "python3";
  if (reply.timedOut) return { id, state: "unknown", value: null, why: "python3 --version timed out." };
  if (!reply.ok) return { id, state: "false", value: null, why: "python3 --version failed. Make Python 3 available on PATH for kit warm and verify." };
  // Never print a wrapper's output, a local path or text appended to a version.
  const v = /^Python ([0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,4}(?:(?:a|b|rc)[0-9]{1,3})?)$/.exec(reply.out.trim())?.[1];
  if (!v) return { id, state: "unknown", value: null, why: "python3 ran but its version could not be read." };
  if (!v.startsWith("3.")) return { id, state: "false", value: v, why: "Kit warm and verify need Python 3 on PATH." };
  return { id, state: "true", value: v, why: "Python 3 runs on PATH." };
}

/**
 * The whole report. Its reads stand alone (the GPUs, the engine, systemd, the disk, Python), so they run at the same time: it
 * takes as long as the slowest one, `vllm --version` on a GPU box, not their sum.
 */
export async function doctor(run: Run = runLocal, booted: () => boolean = systemdRunning, preferred?: EngineName,
  platform = process.platform): Promise<Report> {
  const checks: Omit<Check, "result">[] = [];
  const linux = platform === "linux";
  const [{ gpu, gpus }, found, sd, df, python] = await Promise.all([
    readGpus(run, platform),
    readEngineFrom(run, preferred),
    ask(run, ["systemctl", "--version"], 5_000),
    ask(run, ["df", "-Pk", homedir()], 5_000),
    // A named engine means a kit is inspecting its own runtime. Keep restarts and rollback unchanged.
    linux && preferred === undefined ? ask(run, ["python3", "--version"], 5_000) : null,
  ]);
  checks.push({ id: "os", state: linux ? "true" : "false", value: platform, why: linux ? "Linux." : "Serving a kit needs Linux. Traces and status work here." });
  const busy = gpus?.filter((g) => g.busy).map((g) => g.index) ?? [];
  const use = !gpus ? "" : busy.length ? ` In use (it may be serving): GPU ${busy.join(", ")}.` : " None is in use.";
  checks.push(!gpu ? { id: "gpu", state: "false", value: null, why: "No GPU was read. On Linux and Windows, check nvidia-smi, amd-smi or rocm-smi. This kit check does not block a benchmark on a running endpoint." }
    : gpu.mixed ? { id: "gpu", state: "true", value: `${gpu.count} GPUs`, why: `GPU types or memory differ. Check the GPUs selected for the kit.${use}` }
    : { id: "gpu", state: "true", value: `${gpu.count} x ${gpu.name}`, why: `${gpu.memory_gb ? `${gpu.memory_gb} GB each` : "Memory unread"}, driver ${gpu.driver}${gpu.runtime ? `, ${gpu.vendor === "nvidia" ? "CUDA" : "ROCm"} ${gpu.runtime}` : ""}${gpu.sm ? `, type ${gpu.sm}` : ""}.${use}` });
  const engine = found?.engine ?? null;
  checks.push(
    found
      ? { id: "engine", state: "true", value: `${found.engine.name} ${found.engine.version}`, why: found.from === "command" ? `Read from \`${found.engine.name} --version\` on PATH, the command a kit's serve.sh runs.` : "Read from the python3 on PATH. Its own command is not on PATH." }
      : { id: "engine", state: "unknown", value: null, why: "Neither vllm nor sglang runs from PATH or imports with the python3 on PATH. A kit names the engine it needs. With permission, use detect to inspect a running endpoint." },
  );
  if (python) checks.push(pythonCheck(python));
  const sdv = /systemd\s+([0-9]+)/.exec(sd.out)?.[1];
  const running = linux && booted();
  const service = "After verification and approval, use data.line from `rightnow kit serve KIT_DIR --model MODEL_DIR --json` with your process manager. RightNow checks the kit at each restart.";
  checks.push(
    running
      ? { id: "systemd", state: "true", value: sd.ok && sdv ? Number(sdv) : null, why: "systemd runs this machine. Serve can run without it. " + service }
      : { id: "systemd", state: "false", value: null, why: `systemd does not run this machine${sd.ok && sdv ? " (it is installed, as in most containers)" : ""}. Not needed to serve a kit. ${service}` },
  );
  const free = Number(df.out.split(/\r?\n/)[1]?.trim().split(/\s+/)[3] ?? NaN);
  checks.push(df.ok && Number.isSafeInteger(free)
    ? { id: "disk", state: free >= DISK_RULE_GB * 1024 ** 2 ? "true" : "false", value: Math.round(free / 1024 ** 2),
        why: `Free GB on the home disk only, rounded to whole GB. ${DISK_GUIDE}` }
    : { id: "disk", state: "unknown", value: null, why: `Could not read free space on the home disk. ${DISK_GUIDE}` });
  const root = typeof process.getuid === "function" && process.getuid() === 0;
  checks.push({ id: "user", state: "true", value: root ? "root" : "not root", why: root ? "Running as root: the kit's programs run as root too. That works (containers usually run so). A named user is safer where you have one." : "Not root." });
  // Then rightnow itself: the skill a coding agent reads, and what Bun reads before rightnow starts. Only when either has something to say.
  checks.push(...cliChecks());
  const graded = checks.map((c) => ({ ...c, result: gradeOf(c, gpus !== null, busy.length) }));
  return { os: platform, gpu, engine, checks: graded, gpus, free_gpus: gpus ? gpus.filter((g) => !g.busy).map((g) => g.index) : null };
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
