import { closeSync, existsSync, openSync, readdirSync, readFileSync, readlinkSync, readSync } from "node:fs";
import { pathForPython } from "./mac-tools.ts";
import { cliChecks, CLI_CHECK_IDS } from "./cli-checks.ts";
import { homedir } from "node:os";
import { runChild } from "../core/child.ts";
import { closedToday, MAC_TODAY, systemHere, type Closed } from "../own/able.ts";
import { readDriverFiles, runtimeSays, sureName, type FilesRead } from "./driver-files.ts";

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

/** Every word that the driver has for it. Another one, or none, is not known. */
export const ADDRESSING_MODES = ["ATS", "HMM", "None"] as const;
export type AddressingMode = (typeof ADDRESSING_MODES)[number];

export interface Gpu {
  /** Its maker, in lower case. */
  vendor: string;
  name: string;
  count: number;
  memory_gb: number;
  driver: string;
  /**
   * The version of the driver's own module, as its own file has it (Linux). null: it names none, as one that came with the
   * system. Not there: nobody looked. A maker's tool can say another number for the driver, or the system's in its place.
   */
  module?: string | null;
  runtime: string | null;
  /**
   * The GPU type, as a kit names it: NVIDIA's compute capability ("10.0" reads sm_100). null when it was not read (AMD,
   * or a driver that does not answer compute_cap), and then a kit's fit is read by the GPU's name.
   */
  sm?: string | null;
  /** The same for a GPU that is not NVIDIA's, as its own tool says it. Not there: it was not read, or its tool has no such word. */
  type?: string;
  /**
   * Whether the chip reads this computer's own memory by itself, as its driver writes it. Not there: not known, and whoever
   * reads this later counts that like a yes. It stays on this machine: nothing that is sent carries it.
   */
  addressing_mode?: AddressingMode;
  /**
   * true when the chip has no memory of its own: memory_gb is then the computer's, which the system and every other program
   * need a part of. By what the driver says and never by a name. Not there: not known, or a memory of its own. It stays on this machine.
   */
  shared?: true;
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
/** Busy by its memory alone: no program that computes was named on it. A screen looks like that, and so does an engine in another container. In no report. */
const HELD = new WeakSet<GpuUse>();
export const heldOnly = (g: GpuUse): boolean => HELD.has(g);
const held = (g: GpuUse, active: boolean): GpuUse => { if (g.busy && !active) HELD.add(g); return g; };

export interface Report {
  os: string;
  gpu: Gpu | null;
  /** Only where no tool of a maker answered and a driver's files name GPUs: what stands there. This computer may be a container that can use none of them, so nothing starts on it. */
  gpu_by_driver?: Gpu;
  engine: { name: "vllm" | "sglang"; version: string } | null;
  checks: Check[];
  /** Only where a run on the person's own GPUs cannot happen on this computer, and this release knows it: the word and the sentences of rightnow connect. */
  own_run?: { open: false; reason: Closed["reason"] | "no_compiler"; says: string };
  /** Only where a run on the person's own GPUs is open, and their framework is not what it says or their Python has no headers: the word and the sentences of rightnow connect. */
  own_python?: { reason: "own_build" | "no_headers"; says: string };
  /** Each GPU's use. null when it was not read: then warm and verify refuse (gpu_unread) unless --allow-unread-gpus. */
  gpus?: GpuUse[] | null;
  /** Only for a chip that shares the computer's memory: what every program together can still have of it, as the system says it. Not there: no such chip, or not read. */
  available_mib?: number;
  /** The indexes of the GPUs that are not busy, or null when not read. */
  free_gpus?: number[] | null;
  /** Only where there is more than one GPU and the system numbers them: each of them, the lowest number first. `busy`: null where its use was not read. No UUID and no serial. */
  gpu_list?: (OneGpu & { busy: boolean | null })[];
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
  if (argv[0] === "python3") env.PATH = pathForPython(env.PATH!, process.env);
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

/** A type as a compiler takes it: one short word. Anything else that a tool prints there is not repeated. */
const TYPE = /^[a-z][a-z0-9_]{0,31}$/;
const typed = (said: unknown): { type?: string } => { const word = typeof said === "string" ? said.trim().toLowerCase() : ""; return TYPE.test(word) ? { type: word } : {}; };
/** What a compiler builds for on this GPU, by its driver's own word and never by its name. Null: the driver does not say it, and then nobody guesses. */
export const typeOf = (gpu: Pick<Gpu, "sm" | "type">): string | null => { const said = gpu.sm ?? gpu.type; return said !== undefined && TYPE.test(said) ? said : null; };

/** The fields of a GPU nvidia-smi is asked for, in one query: what it is, then its use. compute_cap goes last. */
const NV_FIELDS = "name,memory.total,driver_version,index,uuid,memory.used";

type Card = Pick<Gpu, "name" | "memory_gb" | "sm" | "type" | "shared"> & { index: number; /** Where it sits, if it was read with its number. */ bus?: string };
/** A driver's own word that the chip has no such number, never a number that could not be read. */
const none = (v: string | undefined): boolean => /^\[?(?:N\/A|Not Supported)\]?$/i.test(v ?? "");

/** This computer's memory as Linux says it: all of it in GiB, 0 where it says nothing, and what is available of it in MiB, null where it does not say that. */
async function computerMemory(run: Run): Promise<{ whole: number; available: number | null }> {
  const said = await ask(run, ["cat", "/proc/meminfo"], 5_000), kb = (name: string) => (said.ok ? new RegExp(`^${name}:\\s+(\\d{1,15}) kB\\s*$`, "m").exec(said.out)?.[1] : undefined), available = kb("MemAvailable");
  return { whole: capacity(kb("MemTotal"), 1024 ** 2), available: available === undefined ? null : Math.floor(Number(available) / 1024) };
}
// Local matching only. The aggregate report never includes a list of device identities.
const inventory = new WeakMap<Gpu, readonly Card[]>();

function capacity(value: unknown, unit: number): number {
  const n = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n / unit) : 0;
}

function summarize(common: Pick<Gpu, "vendor" | "driver" | "runtime" | "module">, cards: readonly Card[]): Gpu {
  const first = cards[0]!;
  const oneType = cards.every(c => c.sm === first.sm && c.type === first.type);
  const oneCapacity = cards.every(c => c.memory_gb === first.memory_gb);
  const same = oneType && oneCapacity && cards.every(c => c.name === first.name);
  const gpu: Gpu = {
    vendor: common.vendor, driver: common.driver, ...(common.module !== undefined && { module: common.module }), runtime: common.runtime,
    name: first.name, count: cards.length, memory_gb: oneCapacity ? first.memory_gb : 0, ...(cards.length === 1 && first.shared && { shared: true as const }),
    ...(common.vendor === "nvidia" ? { sm: oneType ? first.sm ?? null : null } : oneType && first.type !== undefined ? { type: first.type } : {}),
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

/** The numbers of all GPUs here, the lowest first. Undefined: this system does not number them. */
export const gpuNumbers = (gpu: Gpu): number[] | undefined => inventory.get(gpu)?.map(c => c.index).sort((a, b) => a - b);

/** One GPU as a person tells it from the others: its number, its name and its memory in GB, 0 where that was not read. */
export interface OneGpu { index: number; name: string; memory_gb: number }
/** Every GPU here, the lowest number first. Undefined: this system does not number them. */
export function gpuList(gpu: Gpu): OneGpu[] | undefined {
  const cards = inventory.get(gpu);
  return cards?.every(c => Number.isSafeInteger(c.index)) ? cards.map(({ index, name, memory_gb }) => ({ index, name, memory_gb })).sort((a, b) => a.index - b.index) : undefined;
}
/** The kinds of GPU here, by the very rule of `mixed`, each with the numbers of its GPUs: the kind with the lowest number first. Undefined: this system does not number them. */
export function gpuKinds(gpu: Gpu): { name: string; memory_gb: number; numbers: number[] }[] | undefined {
  const cards = inventory.get(gpu), kinds: { name: string; memory_gb: number; sm?: string | null; type?: string; numbers: number[] }[] = [];
  if (!cards?.every(c => Number.isSafeInteger(c.index))) return undefined;
  for (const c of [...cards].sort((a, b) => a.index - b.index)) {
    const same = kinds.find(k => k.name === c.name && k.memory_gb === c.memory_gb && k.sm === c.sm && k.type === c.type);
    if (same) same.numbers.push(c.index);
    else kinds.push({ name: c.name, memory_gb: c.memory_gb, sm: c.sm, type: c.type, numbers: [c.index] });
  }
  return kinds.map(({ name, memory_gb, numbers }) => ({ name, memory_gb, numbers }));
}
/** "GPU 2", "GPU 2 and GPU 3", "GPU 1, GPU 2 and GPU 3". */
export const numbersWords = (numbers: readonly number[]): string => numbers.map(n => `GPU ${n}`).join(", ").replace(/, ([^,]*)$/, " and $1");
/** "New Chip 9, 48 GB", and the name alone where its memory was not read. */
export const gpuNamed = (g: { name: string; memory_gb: number }): string => `${g.name}${g.memory_gb ? `, ${g.memory_gb} GB` : ""}`;

/** One line for each GPU: "GPU 0, New Chip 9, 48 GB". */
export const gpuLines = (gpus: readonly OneGpu[]): string[] => gpus.map(g => `GPU ${g.index}, ${gpuNamed(g)}`);

/** Return a single observation for the devices actually selected, without another device query. */
export function selectedGpu(gpu: Gpu, indexes: readonly number[]): Gpu | null {
  const cards = inventory.get(gpu);
  if (!cards || !indexes.length || new Set(indexes).size !== indexes.length) return null;
  const selected = cards.filter(c => indexes.includes(c.index));
  return selected.length === indexes.length ? { ...summarize(gpu, selected), ...(gpu.addressing_mode && { addressing_mode: gpu.addressing_mode }) } : null;
}

/**
 * nvidia-smi read once for every GPU field: one line per GPU, "name, memory MiB, driver, index, uuid, memory used MiB,
 * compute capability". The CUDA version (the plain header) and the compute processes are asked at the same time. A
 * driver that does not know compute_cap refuses the whole query: it is asked again without it (sm null). A query that
 * ran out of time is not asked again (a hung driver would make every step wait twice). The type is named only when
 * every GPU has the same one. Conflicting device identities cannot establish a GPU count. The use is null when
 * a line's index, uuid or memory used does not read, as it was when they were asked apart.
 */
async function readNvidiaAll(run: Run, platform: string): Promise<{ gpu: Gpu; gpus: GpuUse[] | null; available_mib?: number } | null> {
  const query = (fields: string) => ask(run, ["nvidia-smi", `--query-gpu=${fields}`, "--format=csv,noheader,nounits"], 20_000);
  const head = ask(run, ["nvidia-smi"], 20_000);
  const apps = ask(run, ["nvidia-smi", `--query-compute-apps=gpu_uuid,pid${platform === "win32" ? ",used_memory" : ""}`, "--format=csv,noheader"], 20_000);
  let q = await query(`${NV_FIELDS},compute_cap`);
  if (!q.ok && q.timedOut !== true) q = await query(NV_FIELDS);
  if (!q.ok) return null;
  const lines = rows(q.out).map((l) => l.split(",").map((s) => s.trim()));
  if (lines.length === 0) return null;
  const indexes = new Set<number>(), ids = new Set<string>();
  const cards: Card[] = [];
  // Several chips on one memory would each be said to have all of it, so only a single one is read so.
  const { whole, available } = lines.length === 1 && none(lines[0]![1]) ? await computerMemory(run) : { whole: 0, available: null };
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
    cards.push({ index, name: clean(name ?? ""), memory_gb: whole || capacity(mem, 1024), sm: smOf(cap), ...(whole > 0 && { shared: true as const }) });
  }
  const cuda = /CUDA Version:\s*([0-9.]+)/.exec((await head).out)?.[1] ?? null;
  const gpu = summarize({ vendor: "nvidia", driver: version(lines[0]![2]) ?? "unknown", runtime: version(cuda ?? undefined) }, cards);
  // The driver counts no used memory on such a chip, but it knows what each program holds.
  if (whole && none(lines[0]![5])) {
    const held = await ask(run, ["nvidia-smi", "--query-compute-apps=used_memory", "--format=csv,noheader,nounits"], 20_000), each = held.ok ? rows(held.out).map(Number) : [NaN];
    lines[0]![5] = each.every(n => Number.isFinite(n) && n >= 0) ? String(each.reduce((a, b) => a + b, 0)) : "";
  }
  const left = whole > 0 && available !== null ? { available_mib: available } : {};
  const seen: { index: number; uuid: string; mib: number }[] = [];
  for (const l of lines) {
    const index = Number(l[3]);
    const mib = Number(l[5]);
    if (!Number.isSafeInteger(index) || !l[3] || index < 0 || !l[4] || !l[5] || !Number.isFinite(mib) || mib < 0) return { gpu, gpus: null, ...left };
    seen.push({ index, uuid: l[4], mib });
  }
  const a = await apps;
  return { gpu, gpus: used(seen, a.ok ? rows(a.out).map(l => l.split(",").map(s => s.trim())) : [], platform), ...left };
}

/** Each GPU's use, by its own memory and by the programs that compute, one row each: the GPU's UUID, the process, and on Windows its memory. */
function used(seen: readonly { index: number; uuid: string; mib: number }[], apps: readonly string[][], platform: string): GpuUse[] {
  // Under Windows the driver names every program that draws, the desktop too, and says no memory of any. Such a row is no sign
  // that something computes: the card's own memory is, and what a person says of it.
  const on = new Set(apps.filter(a => platform !== "win32" || !none(a[2])).map(a => a[0]!));
  return seen.map((g) => {
    const use: GpuUse = { index: g.index, memory_used_mib: Math.round(g.mib), busy: on.has(g.uuid) || g.mib > BUSY_MIB };
    UUIDS.set(use, g.uuid);
    held(use, on.has(g.uuid));
    return use;
  });
}

/**
 * How the chips reach this computer's own memory, by the driver's own word: on Linux alone, since it says it nowhere else, and
 * only where each GPU says the same one. Asked by itself: a driver that does not know a field refuses the whole question.
 */
export async function readAddressing(run: Run, platform: string): Promise<AddressingMode | undefined> {
  if (platform !== "linux") return undefined;
  const q = await ask(run, ["nvidia-smi", "--query-gpu=addressing_mode", "--format=csv,noheader"], 20_000), said = q.ok ? rows(q.out) : [];
  return said.every(w => w === said[0]) ? ADDRESSING_MODES.find(w => w === said[0]) : undefined;
}

/** This machine's NVIDIA GPUs, as readNvidiaAll reads them. null when nvidia-smi gave nothing. */
export async function readNvidia(run: Run): Promise<Gpu | null> {
  return (await readNvidiaAll(run, process.platform))?.gpu ?? null;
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
    usage.push(held({ index, memory_used_mib: used, busy: active || used > BUSY_MIB }, active));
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
    cards.push({ index, name, memory_gb: capacity(amdMiB(amdObject(row.vram).size), 1024), ...typed(asic.target_graphics_version) });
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
    cards.push({ index, name: clean(typeof name === "string" ? name : ""), memory_gb: capacity(item?.["VRAM Total Memory (B)"], 1024 ** 3), ...typed(item?.["GFX Version"]) });
  }
  if (!cards.length) return null;
  const driver = j.system?.["Driver version"];
  return summarize({ vendor: "amd", driver: version(driver) ?? "unknown", runtime: rocm.ok ? version(rocm.out.trim()) : null }, cards);
}

/** Over this much memory in use, a GPU is busy: an engine in another container shows no process here. */
export const BUSY_MIB = 1024;

const rows = (out: string) => out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** The GPUs as the driver's own files have them. They number no card, so the numbers here are those of their order there. */
function ofFiles(read: FilesRead): { gpu: Gpu; gpus: GpuUse[] | null } {
  const cards = read.cards.map((c, index): Card => ({ index, name: clean(c.name ?? sureName(read.maker, c.target) ?? ""), memory_gb: capacity(c.memory, 1024 ** 3), ...typed(c.target), ...(c.bus !== null && BUS.test(c.bus) && { bus: c.bus }) }));
  const gpu = summarize({ vendor: read.maker, driver: version(read.module ?? undefined) ?? "unknown", module: version(read.module ?? undefined), runtime: version(read.runtime ?? undefined) }, cards);
  const use = read.cards.map((c, index) => { const mib = c.used === null || (c.memory !== null && c.used > c.memory) ? null : c.used / 1024 ** 2; return mib === null ? null : held({ index, memory_used_mib: Math.round(mib), busy: c.active || mib > BUSY_MIB }, c.active); });
  return { gpu, gpus: use.every(u => u !== null) ? use : null };
}
/**
 * What a maker's tool left open, from its driver's files. The tool's own word stands wherever it said one. The two may number
 * the cards in another order, so a word is taken only where there are as many cards and each one of them has the same.
 */
function filledIn(gpu: Gpu, read: FilesRead | null): Gpu {
  const cards = inventory.get(gpu);
  if (!cards || !read) return gpu;
  const other = ofFiles(read).gpu, all = other.count === gpu.count && !other.mixed ? other : null, named = version(read.module ?? undefined);
  return summarize({ vendor: gpu.vendor, driver: gpu.driver === "unknown" ? named ?? gpu.driver : gpu.driver, module: named, runtime: gpu.runtime ?? version(read.runtime ?? undefined) }, all === null ? cards : cards.map(c => ({
    ...c, ...(c.name === "unknown" && { name: all.name }), ...(!c.memory_gb && { memory_gb: all.memory_gb }), ...(!c.sm && c.type === undefined && typed(all.type)) })));
}

/**
 * This machine's GPUs and which of them are in use, read with the vendor's own tool, and with the files of its driver for a
 * word that the tool left open. The files alone are no GPU here (byDriverAlone): what `check --gpu here` and the GPU guard of a kit start need. A GPU's UUID and the process ids are read to put a process on its GPU,
 * and the UUID is kept beside its GpuUse for the kit's GPU guard (gpuUuid), in memory only: neither reaches the report.
 * gpu null when no GPU was read, gpus null when their use was not.
 */
export async function readGpus(run: Run = runLocal, platform: string = process.platform, files: string | null = run === runLocal ? "" : null): Promise<{ gpu: Gpu | null; gpus: GpuUse[] | null; available_mib?: number }> {
  // A Mac's own GPU shares the machine's memory. macOS does not say what uses it.
  if (platform === "darwin") return { gpu: await readApple(run), gpus: null };
  const said = await readTools(run, platform), root = platform === "linux" ? files : null;
  if (root === null) return said;
  return said.gpu ? { ...said, gpu: filledIn(said.gpu, readDriverFiles(root, said.gpu.vendor)) } : said;
}
/**
 * The GPUs that a driver's files name where no tool of their maker answered. A container shows the files of the whole computer,
 * also one that may use none of its GPUs or one of eight. So this is said in a report and nowhere taken for a GPU that a check,
 * a lend or a kit could use.
 */
export function byDriverAlone(platform: string = process.platform, files: string | null = ""): { gpu: Gpu; gpus: GpuUse[] | null } | null {
  const read = platform === "linux" && files !== null ? readDriverFiles(files) : null;
  return read && ofFiles(read);
}
/** The same by the makers' tools alone. */
async function readTools(run: Run, platform: string): Promise<{ gpu: Gpu | null; gpus: GpuUse[] | null; available_mib?: number }> {
  const nvidia = await readNvidiaAll(run, platform);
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

/** An address on the bus as both makers' tools write it: domain, bus, device, function. */
const BUS = /^[0-9a-f]{4,8}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]$/;
/** Where each of these GPUs sits on the bus, in the order asked for, or null when the tool does not name every one of them by an address of its own. Asked only where a person chose some GPUs of many. */
export async function busAddresses(gpu: Gpu | null, indexes: readonly number[], run: Run = runLocal): Promise<string[] | null> {
  // Whoever numbered the cards said where each of them sits. Another reader may number them otherwise.
  const own = (gpu && inventory.get(gpu)) ?? [];
  if (own.some(c => c.bus !== undefined)) {
    const each = indexes.flatMap(i => own.find(c => c.index === i)?.bus ?? []);
    return each.length === indexes.length && own.every(c => c.bus !== undefined) && new Set(own.map(c => c.bus)).size === own.length ? each : null;
  }
  const at = new Map<number, string>(), add = (index: number, said: unknown): void => {
    const id = typeof said === "string" ? said.toLowerCase() : "";
    if (BUS.test(id)) at.set(index, id);
  };
  if (gpu?.vendor === "nvidia") {
    const cards = await ask(run, ["nvidia-smi", "--query-gpu=index,pci.bus_id", "--format=csv,noheader"], 20_000);
    for (const l of cards.ok ? rows(cards.out) : []) {
      const [index = "", id] = l.split(",").map(s => s.trim());
      if (/^\d+$/.test(index)) add(Number(index), id);
    }
  } else if (gpu?.vendor === "amd") {
    for (const [index, row] of amdRows(await ask(run, ["amd-smi", "static", "--bus", "--json"], 20_000)) ?? []) add(index, amdObject(row.bus).bdf);
  }
  const found = indexes.flatMap(i => at.get(i) ?? []);
  return found.length === indexes.length && new Set(at.values()).size === at.size ? found : null;
}

/** An address as the kernel and both makers' tools mean the same one: some write the domain with four digits, some with eight. */
const busKey = (id: string): string => id.toLowerCase().replace(/^0*(?=[0-9a-f]+:)/, "");
/**
 * The addresses of the GPUs that a screen is plugged into, as the Linux kernel lists its plugs. Empty where it lists none: a
 * server, another system, or a driver that does not tell the kernel. So a GPU that is not named here can still draw one.
 */
export function screenBuses(root = "/sys/class/drm"): Set<string> {
  const found = new Set<string>();
  let names: string[];
  try { names = readdirSync(root); } catch { return found; }
  for (const name of names) {
    const card = /^(card\d+)-./.exec(name)?.[1];
    if (!card) continue;
    try { if (readFileSync(`${root}/${name}/status`, "utf8").trim() === "connected") found.add(busKey(readlinkSync(`${root}/${card}/device`).split("/").at(-1)!)); } catch { /* A plug that went away meanwhile. */ }
  }
  return found;
}
/** The numbers of those GPUs here that a screen is plugged into. */
export async function screenGpus(gpu: Gpu, buses: typeof busAddresses = busAddresses, plugs: () => ReadonlySet<string> = screenBuses): Promise<ReadonlySet<number>> {
  const on = plugs(), numbers = on.size > 0 ? gpuNumbers(gpu) : undefined, at = numbers && await buses(gpu, numbers);
  return new Set(at ? numbers!.filter((_, i) => on.has(busKey(at[i]!))) : []);
}

/**
 * The use of some NVIDIA GPUs, each named to the tool by its address, so that it opens no other: whose computer it is may work on
 * those. In the order asked for. Null where the answer is not whole or not of exactly these: one more, one less, another address,
 * or a program on a GPU that nobody asked about.
 */
export async function nvidiaUseAt(at: { numbers: readonly number[]; cards: readonly string[] }, run: Run = runLocal, platform: string = process.platform): Promise<GpuUse[] | null> {
  // The address in the letters that the tool itself writes.
  const only = ["nvidia-smi", "-i", at.cards.join(",").toUpperCase()];
  const [cards, apps] = await Promise.all([
    ask(run, [...only, "--query-gpu=pci.bus_id,uuid,memory.used", "--format=csv,noheader,nounits"], 20_000),
    ask(run, [...only, `--query-compute-apps=gpu_uuid,pid${platform === "win32" ? ",used_memory" : ""}`, "--format=csv,noheader"], 20_000),
  ]);
  const seen = new Map<string, { uuid: string; mib: number }>(), lines = cards.ok ? rows(cards.out) : [];
  for (const l of lines) {
    const [bus = "", uuid = "", held = ""] = l.split(",").map(s => s.trim()), mib = held === "" ? NaN : Number(held);
    if (!uuid || !Number.isFinite(mib) || mib < 0) return null;
    seen.set(bus.toLowerCase(), { uuid, mib });
  }
  const each = at.cards.flatMap(c => seen.get(c) ?? []), ids = new Set(each.map(c => c.uuid));
  if (each.length !== at.cards.length || lines.length !== each.length || ids.size !== each.length) return null;
  const on = apps.ok ? rows(apps.out).map(l => l.split(",").map(s => s.trim())) : [];
  if (on.some(([uuid]) => !ids.has(uuid!))) return null;
  return used(each.map((c, n) => ({ index: at.numbers[n]!, ...c })), on, platform);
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

/** A Mac's own chip as macOS names it: its maker's word first, on one line, and no longer than a GPU's name. An Intel Mac has another maker's word there. */
const APPLE_CHIP = /^Apple [A-Za-z0-9][A-Za-z0-9 ._()+-]{0,57}$/;

/** The GPU is a part of that chip and has no memory of its own, so two facts of the machine say all of it. No screen and no program is read. */
async function readApple(run: Run): Promise<Gpu | null> {
  const fact = async (key: string): Promise<string> => { const said = await ask(run, ["/usr/sbin/sysctl", "-n", key], 5_000); return said.ok ? said.out.trim() : ""; };
  const [name, bytes] = await Promise.all([fact("machdep.cpu.brand_string"), fact("hw.memsize")]);
  if (!APPLE_CHIP.test(name)) return null;
  const memory_gb = /^[0-9]{1,15}$/.test(bytes) ? capacity(bytes, 1024 ** 3) : 0;
  return summarize({ vendor: "apple", driver: "unknown", runtime: null }, [{ index: 0, name, memory_gb, ...(memory_gb > 0 && { shared: true as const }) }]);
}

/** A Mac whose own chip was read. */
export const onMacChip = (r: Pick<Report, "os" | "gpu">): boolean => r.os === "darwin" && r.gpu !== null;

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
    gpus.push(held({ index: Number(index), memory_used_mib: Math.round(mib), busy: mib > BUSY_MIB }, false));
  }
  return gpus.length ? gpus.sort((a, b) => a.index - b.index) : null;
}

/** Where the engine's version was read: the package that its own command on PATH loads, that command started, or the python3 on PATH. */
export type EngineFrom = "package" | "command" | "python";
type EngineName = NonNullable<Report["engine"]>["name"];

/** The last version-shaped word an engine's own command printed (it may print log lines before it). */
function lastVersion(out: string): string | null {
  const last = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1) ?? "";
  const word = /([0-9]+\.[0-9]+[0-9A-Za-z.+_-]*)$/.exec(last)?.[1];
  return version(word);
}

/** What the installer of a package wrote about it (d), in the Python that runs this. Nothing of the package is imported. */
// -I leaves out the user's own folder, and a package can be installed there. An environment does not look there.
const PAPERS = "import site,sys;from importlib import metadata as m;p=list(sys.path)+([site.getusersitepackages()] if sys.prefix==sys.base_prefix else []);d=next(iter(m.distributions(name=sys.argv[1],path=p)),None);";
const PACKAGE_VERSION = PAPERS + "sys.stdout.write(d and d.version or '')";

/** The Python in a start script's head: its first line, or the second where the path is too long or has a space (then the first is sh's). */
const PYTHON_LINES = [/^#!\s*(\/[^\s"']*\/python[0-9.]*)[ \t]*\r?\n/, /^#!\s*\/usr\/bin\/env (python[0-9.]*)[ \t]*\r?\n/, /^#!\s*\/bin\/sh\r?\n'''exec' ["']?(\/[^"'$`\\\r\n]*\/python[0-9.]*)["']? "\$0" "\$@"\r?\n/];
/**
 * The Python that a command on PATH starts, read from its file and never run: only a start script as an installer writes it,
 * which names its Python and loads the package of that name. Null: another kind of program, which says its version only when it is started.
 */
export function pythonOf(name: string, path = process.env.PATH ?? "/usr/bin:/bin"): string | null {
  const file = Bun.which(name, { PATH: path });
  if (file === null) return null;
  let head: string;
  try {
    const fd = openSync(file, "r");
    try { const b = Buffer.alloc(4096); head = b.toString("latin1", 0, readSync(fd, b, 0, b.length, 0)); } finally { closeSync(fd); }
  } catch { return null; }
  return new RegExp(`^(?:from|import) ${name}\\b`, "m").test(head) ? PYTHON_LINES.map(l => l.exec(head)?.[1]).find(p => p !== undefined) ?? null : null;
}

/** The engines whose commands are looked for. */
const ENGINES = ["vllm", "sglang"] as const;
/** The Pythons that the commands of these engines start, as pythonOf reads them. */
export const enginePythons = (path?: string): string[] => ENGINES.map(name => pythonOf(name, path)).filter(p => p !== null);

/** An engine that says its version only when it is started loads all of itself for it. A kit's own engine decides whether the kit is served, so that one gets longer. */
const ENGINE_START_MS = 20_000, KIT_ENGINE_START_MS = 60_000;

/**
 * The engine on this machine: first its own command on PATH, which is what a kit's serve.sh starts, then the python3 on
 * PATH. Either may be the one a kit runs, so both are read. An engine takes many seconds to start, so its version comes
 * from what its installer wrote, in the Python that its command starts: the same words as `--version` prints. The engine
 * itself is started only where that says nothing. `late`: the commands that did not answer in time.
 */
export async function readEngineFrom(run: Run, preferred?: EngineName, late: EngineName[] = [], starts: (name: string) => string | null = run === runLocal ? pythonOf : () => null): Promise<{ engine: NonNullable<Report["engine"]>; from: EngineFrom } | null> {
  // A kit can reorder existing probes only. Never turn a manifest value into a command or an import.
  // Keep PATH ahead of Python. A different build on PATH must remain visible to the exact version check.
  const names = ENGINES.toSorted((a, b) => Number(b === preferred) - Number(a === preferred));
  const bound = preferred === undefined ? ENGINE_START_MS : KIT_ENGINE_START_MS;
  const said = async (argv: string[]): Promise<{ v: string | null; late: boolean }> => { const q = await ask(run, argv, bound); return { v: q.ok ? lastVersion(q.out) : null, late: q.timedOut === true }; };
  for (const name of names) {
    const python = starts(name), read = python === null ? null : (await said([python, "-I", "-c", PACKAGE_VERSION, name])).v;
    if (read) return { engine: { name, version: read }, from: "package" };
    const started = await said([name, "--version"]);
    if (started.v) return { engine: { name, version: started.v }, from: "command" };
    if (started.late) late.push(name);
  }
  // A command that is there and did not answer may be another build than the python3 has: that one says nothing about it.
  for (const name of names.filter(n => !late.includes(n))) {
    const { v } = await said(["python3", "-I", "-c", PAPERS + "sys.stdout.write(d and d.version or __import__(sys.argv[1]).__version__)", name]);
    if (v) return { engine: { name, version: v }, from: "python" };
  }
  return null;
}

/** Libraries that a person's own Python calls a model with, each by the member that it writes into the model's config.json. Data: another one is one more line. */
const LIBRARIES = [["transformers_version", "transformers"], ["_diffusers_version", "diffusers"]] as const;
/** Which of them wrote this config, or null: it does not say. */
export const libraryOf = (config: Record<string, unknown> | null): string | null => LIBRARIES.find(([key]) => typeof config?.[key] === "string")?.[1] ?? null;
/** The version of such a library in the python3 on PATH, by what its installer wrote. Nothing of it is imported. Null: that Python has none. */
export async function readLibrary(name: string, run: Run = runLocal): Promise<string | null> {
  const q = await ask(run, ["python3", "-I", "-c", PACKAGE_VERSION, name], 20_000);
  return q.ok ? version(q.out) : null;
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
 * takes as long as the slowest one, not their sum.
 */
export async function doctor(run: Run = runLocal, booted: () => boolean = systemdRunning, preferred?: EngineName,
  platform = process.platform, files: string | null = run === runLocal ? "" : null): Promise<Report> {
  const checks: Omit<Check, "result">[] = [];
  const linux = platform === "linux", late: EngineName[] = [];
  const [{ gpu, gpus, available_mib }, addressing, found, sd, df, python] = await Promise.all([
    readGpus(run, platform, files),
    readAddressing(run, platform),
    readEngineFrom(run, preferred, late),
    ask(run, ["systemctl", "--version"], 5_000),
    ask(run, ["df", "-Pk", homedir()], 5_000),
    // A named engine means a kit is inspecting its own runtime. Keep restarts and rollback unchanged.
    linux && preferred === undefined ? ask(run, ["python3", "--version"], 5_000) : null,
  ]);
  if (gpu?.vendor === "nvidia" && addressing) gpu.addressing_mode = addressing;
  checks.push({ id: "os", state: linux ? "true" : "false", value: platform, why: linux ? "Linux." : "Serving a kit needs Linux. Traces and status work here." });
  const alone = gpu ? null : byDriverAlone(platform, files)?.gpu ?? null;
  const busy = gpus?.filter((g) => g.busy).map((g) => g.index) ?? [];
  const closed = closedToday(systemHere(platform), gpu?.vendor), said = closed ? closed.says.join(" ") : "", also = closed && closed.reason !== "root_user" ? ` ${said}` : "";
  const use = !gpus ? "" : busy.length ? ` In use (it may be serving): GPU ${busy.join(", ")}.` : " None is in use.";
  const memory = gpu?.memory_gb ? `${gpu.memory_gb} GB ${gpu.shared ? "shared with the computer" : "each"}` : "Memory unread";
  checks.push(alone ? { id: "gpu", state: "false", value: null, why: `The driver's files name ${alone.mixed ? `${alone.count} GPUs` : `${alone.count}x ${alone.name}`}, and no tool of their maker answered. In a container these can be GPUs that it may not use, so no run and no kit starts here. Install nvidia-smi, amd-smi or rocm-smi, or give the container its GPUs.` }
    : !gpu ? { id: "gpu", state: "false", value: null, why: `${platform === "darwin" ? "No Apple chip was read on this Mac. Checks and orders work from it." : `No GPU was read, neither by its maker's tool${linux ? " nor in the files of its driver" : ""}. Check that its driver is installed. On Linux and Windows, check nvidia-smi, amd-smi or rocm-smi.`} This kit check does not block a benchmark on a running endpoint.` }
    : onMacChip({ os: platform, gpu }) ? { id: "gpu", state: "true", value: `${gpu.count}x ${gpu.name}`, why: `${memory}. ${said || MAC_TODAY}` }
    : gpu.mixed ? { id: "gpu", state: "true", value: `${gpu.count} GPUs`, why: `GPU types or memory differ. Check the GPUs selected for the kit.${use}${also}` }
    : { id: "gpu", state: "true", value: `${gpu.count}x ${gpu.name}`, why: `${memory}, driver ${gpu.driver}${gpu.runtime ? `, ${runtimeSays(gpu.vendor) ?? "runtime"} ${gpu.runtime}` : ""}${typeOf(gpu) ? `, type ${typeOf(gpu)}` : ""}.${use}${also}` });
  const engine = found?.engine ?? null;
  checks.push(
    found
      ? { id: "engine", state: "true", value: `${found.engine.name} ${found.engine.version}`, why: found.from === "package" ? `Read from the package that the ${found.engine.name} command on PATH loads, the command a kit's serve.sh runs. It was not started.`
        : found.from === "command" ? `Read from \`${found.engine.name} --version\` on PATH, the command a kit's serve.sh runs.` : "Read from the python3 on PATH. No command of its own on PATH says a version." }
      : late.length ? { id: "engine", state: "unknown", value: late[0]!, why: `The ${late[0]} command is on PATH but did not say its version in time. Install nothing for this. Run ${late[0]} --version to see it.` }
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
  const list = gpu && gpu.count > 1 ? gpuList(gpu) : undefined;
  return { os: platform, gpu, ...(alone && { gpu_by_driver: alone }), engine, checks: graded, ...(closed && { own_run: { open: false as const, reason: closed.reason, says: said } }), gpus, ...(available_mib !== undefined && { available_mib }), free_gpus: gpus ? gpus.filter((g) => !g.busy).map((g) => g.index) : null,
    ...(list && { gpu_list: list.map(g => ({ ...g, busy: gpus?.find(u => u.index === g.index)?.busy ?? null })) }) };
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
