import { closeSync, existsSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, statfsSync } from "node:fs";
import { pathForPython } from "./mac-tools.ts";
import { chipSaid, chipWord } from "./chip-word.ts";
import { cliChecks, CLI_CHECK_IDS } from "./cli-checks.ts";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute } from "node:path";
import { runChild } from "../core/child.ts";
import { firstOnPath, isSystemProgram, outsideProject, personsOwn, personsProgram, systemHome, systemPath, systemProgram, type Look } from "../core/programs.ts";
import { homeMask } from "../core/files.ts";
import { GB } from "../core/size.ts";
import { ALL_GPUS, anyMaker, closedToday, containerShare, insideHere, insideWindows, IN_WINDOWS, kitsOn, MAC_TODAY, macToday, nameOf, RENT_GPU, sharedGpuFile, notHeard, systemHere, unheardSays, WINDOWS_DRIVE, WSL_UNREAD, WSL_USE } from "../own/able.ts";
import { homeSpace, ownCommand } from "../own/road.ts";
import { AMD_PICKS, NVIDIA_PICKS } from "./gpu-languages.ts";
import { readDriverFiles, runtimeSays, sureName, type FilesRead } from "./driver-files.ts";
import { personsScreen } from "../core/screen.ts";
import { pythonFiles } from "./python-files.ts";
import { acceleratorRows, devices, systemDevices, type SystemDevices } from "./setup-devices.ts";
import { amount, checkedSpace, diskSpace, numberRead, Reads } from "./setup-read.ts";
import type { DisplayRead } from "./setup.ts";

/**
 * `rightnow doctor`: what this machine is, read locally with the vendor's own tools. Nothing is sent anywhere. Every
 * check is true, false or unknown with a reason, and no value of the environment is printed. Each also reads pass, warn
 * or fail (`result`): fail stops a kit on this machine, warn is worth a look, pass needs nothing.
 */

/** A preliminary check only. The kit and model can live on other disks. */
export const DISK_RULE_GB = 50;
export const ROOT_CHECK = "You are root. A kit that your program loads is checked as an ordinary user, which RightNow creates for that. --as-root is only for a person at their own terminal.";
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
 * A check's grade. A false state fails, except systemd (serve never needs it), the home disk guide, the compiler and the checks
 * on rightnow itself. An unknown state warns, and so do a reachable GPU whose use was not
 * read or that is in use (warm and verify need a GPU that is not), and running as root.
 */
export function gradeOf(c: Omit<Check, "result">, gpusRead: boolean, busy: number): Grade {
  if (c.id === "systemd") return "pass";
  if (c.state === "unknown") return "warn";
  if (c.state === "false") return c.id === "disk" || c.id === "compiler" || CLI_CHECK_IDS.has(c.id) ? "warn" : "fail";
  if (c.id === "gpu" && (!gpusRead || busy > 0)) return "warn";
  if (c.id === "user" && c.value === "root") return "warn";
  return "pass";
}

/** Every word that the driver has for it. Another one, or none, is not known. */
export const ADDRESSING_MODES = ["ATS", "HMM", "None"] as const;
export type AddressingMode = (typeof ADDRESSING_MODES)[number];

export interface Gpu {
  /** Its maker in lower case, a PCI vendor ID where the system has no name, or "unknown". */
  vendor: string;
  name: string;
  count: number;
  memory_gb: number | null;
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
  /**
   * The word that the driver of a Mac's own chip has for it, as a compiler for that chip is told it (chip-word.ts). Not there: it
   * said none. It stays on this machine, and no kit and no run is picked by it.
   */
  chip_word?: string;
  /** true when that driver names no chip: it says the language that it takes, as on a Mac that is a virtual one. */
  virtual?: true;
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

/** Driver identity is local only, never a field of a report. */
export const gpuUuid = (g: GpuUse): string | null => UUIDS.get(g) ?? null;
const buses = new WeakMap<GpuUse, string>(), ordinals = new WeakMap<GpuUse, number>();
function identify(g: GpuUse, uuid: unknown, bus: unknown, ordinal?: unknown): GpuUse {
  if (typeof uuid === "string" && /^GPU-[a-z0-9-]+$/i.test(uuid)) UUIDS.set(g, uuid);
  if (typeof bus === "string" && BUS.test(bus.toLowerCase())) buses.set(g, bus.toLowerCase().padStart(16, "0"));
  if (typeof ordinal === "string" && /^(?:0|[1-9][0-9]*)$/.test(ordinal)) ordinal = Number(ordinal);
  if (typeof ordinal === "number" && Number.isSafeInteger(ordinal) && ordinal >= 0) ordinals.set(g, ordinal);
  return g;
}
export const gpuIdentity = (g: GpuUse) => gpuUuid(g)?.toLowerCase() ?? buses.get(g) ?? null;
export const runtimeOrderRead = (cards: readonly GpuUse[], pci: boolean) => cards.length > 0 && cards.every(g => pci ? buses.has(g) : ordinals.has(g));

/** Map launch numbers to driver rows. Older tools can give sparse indexes and no runtime order. */
export function runtimeCards(cards: readonly GpuUse[], pci: boolean): Map<number, GpuUse> | null {
  const byIndex = new Map(cards.map(g => [g.index, g]));
  const known = cards.map(g => pci ? buses.get(g) : ordinals.get(g)).filter(n => n !== undefined);
  if (byIndex.size !== cards.length || new Set(known).size !== known.length) return null;
  if (known.length !== cards.length) return byIndex;
  if (!pci) return new Map(cards.map(g => [ordinals.get(g)!, g]));
  const ordered = [...cards].sort((a, b) => buses.get(a)!.localeCompare(buses.get(b)!));
  return new Map(ordered.map((g, i) => [i, g]));
}
/** Busy by its memory alone: no program that computes was named on it. A screen looks like that, and so does an engine in another container. In no report. */
const HELD = new WeakSet<GpuUse>();
export const heldOnly = (g: GpuUse): boolean => HELD.has(g);
const held = (g: GpuUse, active: boolean): GpuUse => { if (g.busy && !active) HELD.add(g); return g; };
// Memory still decides busy as before. Remember separately when it was all we could read.
const memoryAlone = new WeakSet<GpuUse>();
export const programsUnread = (g: GpuUse): boolean => memoryAlone.has(g);
function usageRead(g: GpuUse, memoryOnly: boolean): GpuUse {
  if (memoryOnly) memoryAlone.add(g);
  return g;
}

/** A system sighting alone cannot select a GPU. */
export interface GpuWithoutDriver { maker: string; count: number }

/** A diagnosis from the tool or the system. The text they supplied stays here. */
export interface DriverSays { maker: string; state: "versions_differ" | "not_running" | "no_right" | "gpu_lost" | "no_answer" | "no_access" | "compute_unknown" | "no_tool" | "needs_reset" | "did_not_answer" }
/** What NVIDIA's tool ends with, and what it prints, for each state that has a known way out. Anything else is `no_answer`: no reason is guessed. */
const TOOL_SAYS: readonly { state: DriverSays["state"]; code?: number; words: RegExp }[] = [
  { state: "versions_differ", code: 18, words: /driver\/library version mismatch/i },
  { state: "not_running", code: 9, words: /couldn't communicate with the NVIDIA driver|driver not loaded/i },
  { state: "no_right", code: 4, words: /insufficient permissions/i },
  { state: "gpu_lost", code: 15, words: /GPU is lost/i },
  { state: "needs_reset", code: 16, words: /GPU requires (?:a )?reset/i },
  // It names a GPU that it could not open, for a reason that it does not know either.
  { state: "did_not_answer", words: /unable to determine the device handle/i },
];
/** Undefined: the tool did not start, so it is not here. Its number is read first: it is that of NVIDIA's own list of errors, and older tools print the words with another one. */
function stateSaid(q: RunOut): DriverSays["state"] | undefined {
  if (q.timedOut !== true && q.ok === false && typeof q.code !== "number") return undefined;
  return (TOOL_SAYS.find(s => s.code !== undefined && s.code === q.code) ?? TOOL_SAYS.find(s => s.words.test(q.out)))?.state ?? "no_answer";
}

/**
 * Only where no GPU was read: a tool of a GPU's maker that is on this computer, and what became of it. `in_project`: PATH names it
 * in the project that this is called in, and nothing starts that. `not_asked`: it lies outside the system's own folders, and this look
 * asks the system's own alone. `no_answer`: it was asked and named no GPU. Where it lies stands in the sentence (toolPlace).
 */
export interface GpuTool { name: string; state: "in_project" | "not_asked" | "no_answer" }
/** The tools that readTools asks, and whose GPUs each of them names. */
const GPU_TOOLS = new Map([["nvidia-smi", "nvidia"], ["amd-smi", "amd"], ["rocm-smi", "amd"]]);
const toolOf = (maker: string | undefined) => [...GPU_TOOLS].find(([, whose]) => whose === maker)?.[0];
export const gpuToolName = (tool: string | null) => tool && GPU_TOOLS.has(tool) ? tool : null;
const TOOL_AT = new WeakMap<GpuTool, string>();
/** Its whole path with the home folder as `~`, or null where that is no plain path: a folder's name can hold a sentence. */
function toolPlace(tool: GpuTool): string | null {
  const at = homeMask([homedir()])(TOOL_AT.get(tool) ?? "");
  return /^[\p{L}\p{N}\\/.:~+@_-]{1,200}$/u.test(at) ? at : null;
}
/** Such a tool, by a look at the folders alone. `named`: this look asks the person's own too. `maker`: of the GPU that something else here names. */
export function gpuToolHere(named: boolean, maker?: string, look: Look = {}): GpuTool | undefined {
  const asked = new Map<string, GpuTool>(), left: { maker: string; tool: GpuTool }[] = [];
  const as = (name: string, state: GpuTool["state"], file: string): GpuTool => { const tool = { name, state }; TOOL_AT.set(tool, file); return tool; };
  for (const [name, whose] of GPU_TOOLS) {
    if (maker !== undefined && whose !== maker) continue;
    const theirs = personsProgram(name, look), started = systemProgram(name, look) ?? (named && theirs?.project === false ? theirs.file : null);
    if (started !== null) { if (!asked.has(whose)) asked.set(whose, as(name, "no_answer", started)); }
    else if (theirs) left.push({ maker: whose, tool: as(name, theirs.project ? "in_project" : "not_asked", theirs.file) });
  }
  return left.find(l => !asked.has(l.maker))?.tool ?? (maker === undefined ? undefined : asked.get(maker));
}

export interface Report {
  os: string;
  gpu: Gpu | null;
  /** A driver names a device but its compute interface could not be confirmed. Nothing starts on this evidence. */
  gpu_by_driver?: Gpu;
  gpu_without_driver?: GpuWithoutDriver;
  gpu_driver?: DriverSays;
  gpu_notice?: string;
  gpu_tool?: GpuTool;
  /** Only where a setting that hides GPUs from programs may hide some of these: its name, never its value. */
  gpu_setting?: string;
  engine: { name: "vllm" | "sglang"; version: string } | null;
  checks: Check[];
  /** Only where a run on the person's own GPUs cannot happen on this computer, and this release knows it: the word and the sentences of rightnow connect. */
  /** `open` null: a word of RightNow's could open this computer, and doctor asks nobody. */
  own_run?: { open: false | null; /** An own word of this release for it: Closed["reason"], or one that rightnow connect gives (own/command.ts refusesHere). */ reason: string; says: string };
  /** Only where a run on the person's own GPUs is open, and their framework is not what it says or their Python has no headers: the word and the sentences of rightnow connect. */
  own_python?: { reason: "own_build" | "no_headers"; says: string; /** RightNow may take it as it is, and doctor asks nobody. */ unheard?: true };
  /** Each GPU's use. null when it was not read: then warm and verify refuse (gpu_unread) unless --allow-unread-gpus. */
  gpus?: GpuUse[] | null;
  /** Another driver has its own device numbers, including its own GPU zero. */
  other_gpus?: { gpu: Gpu; gpus: GpuUse[] | null };
  /** Only for a chip that shares the computer's memory: what every program together can still have of it, as the system says it. Not there: no such chip, or not read. */
  available_mib?: number;
  /** The indexes of the GPUs that are not busy, or null when not read. */
  free_gpus?: number[] | null;
  /** Only where there is more than one GPU and the system numbers them: each of them, the lowest number first. `busy`: null where its use was not read. No UUID and no serial. */
  gpu_list?: (OneGpu & { busy: boolean | null })[];
}

/** A specific diagnosis from the driver or the OS takes precedence over a generic inventory note. */
export function driverNotice(r: Report): string | undefined {
  if (r.gpu_notice) return r.gpu_notice;
  const why = r.checks.find(c => c.id === "gpu")?.why;
  if (r.gpu_driver || r.gpu_without_driver || r.gpu_by_driver || (r.gpu_tool && r.gpu_tool.state !== "no_answer") ||
    why?.includes(WSL_UNREAD)) return why;
  return why?.includes(WSL_USE) ? WSL_USE : undefined;
}

/** Use the general device wording only where there is no tool-specific diagnosis. */
export function generalGpuAdvice(r: Pick<Report, "gpu_driver" | "gpu_without_driver">): boolean {
  const state = r.gpu_driver?.state;
  return state === "no_access" || state === "compute_unknown" || state === "no_tool" ||
    (!!r.gpu_without_driver && !toolOf(r.gpu_without_driver.maker));
}

/** A GPU stands in this very computer and does not answer, so no line may send its person to another one. In a container a tool that finds no driver says nothing of a GPU, and the driver's files can name those of the whole computer. */
export function gpuStandsHere(r: Pick<Report, "gpu_driver" | "gpu_without_driver" | "gpu_by_driver">, container = !!systemHere().container): boolean {
  const state = r.gpu_driver?.state;
  return !!r.gpu_without_driver || state === "versions_differ" || state === "gpu_lost" || state === "needs_reset" || state === "did_not_answer" ||
    (!container && (state === "not_running" || state === "no_right" || (state === undefined && !!r.gpu_by_driver)));
}

/** What one of the vendor's tools answered: ok when it exited 0. timedOut: it ran past its time limit and was stopped. code: what it exited with, null when it did not start or was stopped. */
export interface RunOut {
  ok: boolean;
  out: string;
  code?: number | null;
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

/**
 * Each tool by its name comes from the system's own folders alone, with a PATH of those (core/programs.ts), so a folder of
 * the project that this is called in is never looked at. One that is not there answers as a tool that did not start.
 */
export async function runLocal(argv: string[], timeoutMs: number, checkTarget = false): Promise<RunOut> {
  const look = argv[0] === "nvidia-smi" && insideHere() ? { also: ["/usr/lib/wsl/lib"] } : {};
  const file = isAbsolute(argv[0]!) ? argv[0]! : systemProgram(argv[0]!, look);
  if (file === null || (checkTarget && !isSystemProgram(realpathSync(file), look))) return { ok: false, out: "", code: null, timedOut: false };
  return start([file, ...argv.slice(1)], timeoutMs, systemPath(look), systemHome());
}
/**
 * For what the person runs by name: doctor, connect, a kit's own step, --gpu here. Everything as runLocal, and a tool of a GPU's maker
 * also where only their PATH names it, as on a cluster or in an environment: asked where the system has none of that name or its
 * own gave nothing, by its whole path, from no folder of theirs, and never the one of the project that this is called in.
 */
export const runNamedBy = (look: Look = {}, own: Run = runLocal, starts: typeof start = start): Run => async (argv, timeoutMs) => {
  const said = await own(argv, timeoutMs);
  if (said.ok || said.timedOut || !GPU_TOOLS.has(argv[0]!)) return said;
  const theirs = personsProgram(argv[0]!, look);
  if (theirs === null || theirs.project) return said;
  const other = await starts([theirs.file, ...argv.slice(1)], timeoutMs, theirs.path, systemHome(look));
  return other.ok || typeof said.code !== "number" ? other : said;
};
export const runNamed: Run = runNamedBy();
// A single look can ask several interfaces for the same reading. Share replies only within that look.
const looks = new WeakMap<Run, Run>();
const observations = new WeakMap<Run, Promise<SystemDevices>>();
export function doctorReader(run: Run, until: number, timedOut: () => void, hardware?: Promise<SystemDevices>): Run {
  const asked = new Map<string, Promise<RunOut>>();
  // Report workers check the target too, including absolute paths and links out of system folders.
  const read: Run = run === runLocal ? (args, ms) => runLocal(args, ms, true) : run;
  const once: Run = (argv, timeout) => {
    const key = JSON.stringify(argv), ms = Math.min(timeout, Math.floor(until - Date.now()));
    const previous = asked.get(key);
    if (previous) return previous;
    if (ms <= 0) { timedOut(); return { ok: false, out: "", timedOut: true }; }
    const answer = ask(read, argv, ms).then(reply => {
      if (reply.timedOut) { timedOut(); return { ok: false, out: "", timedOut: true }; }
      return reply;
    });
    asked.set(key, answer);
    return answer;
  };
  if (run === runNamed || run === runVersion || run === runLocal) looks.set(once, run);
  if (hardware) observations.set(once, hardware);
  return once;
}
/** This computer itself is asked, and not a test's stand-in for it. */
const ofHere = (run: Run): boolean => run === runLocal || run === runNamed || looks.has(run);

// A Windows worker can receive Path with the spelling of the parent shell.
function commandPath(env: Readonly<Record<string, string | undefined>> = process.env): string {
  if (process.platform !== "win32") return env.PATH ?? "/usr/bin:/bin";
  return env.PATH ?? env[Object.keys(env).find(k => k.toUpperCase() === "PATH") ?? "PATH"] ?? "";
}

/**
 * For a kit's own steps: the engine and the Python that PATH names first, as the kit's programs start
 * them, in an environment of their project too. Each by its whole path. A folder of PATH that is not a whole path names none.
 */
const runPersons: Run = async (argv, timeoutMs) => {
  const said = commandPath(), path = argv[0] === "python3" ? pathForPython(said, process.env) : said;
  const whole = path.split(delimiter).filter(isAbsolute).join(delimiter);
  const file = isAbsolute(argv[0]!) ? argv[0]! : firstOnPath(argv[0]!, { env: { ...process.env, PATH: whole } })?.file;
  return file === undefined ? { ok: false, out: "", code: null, timedOut: false } : await start([file, ...argv.slice(1)], timeoutMs, path);
};

// A diagnostic may read a project's installed versions, but must never run its
// launchers or silently report a different installation later on PATH.
function versionCommand(name: string) {
  const path = name === "python3" ? pathForPython(commandPath(), process.env) : commandPath();
  return personsOwn(name, { env: { ...process.env, PATH: path.split(delimiter).filter(isAbsolute).join(delimiter) } });
}
const runVersion: Run = (argv, ms) => {
  if (argv[1] !== "--version") return runLocal(argv, ms);
  const file = versionCommand(argv[0]!);
  if (typeof file !== "string") return { ok: false, out: "", code: null, timedOut: false };
  const path = commandPath().split(delimiter).filter(folder => outsideProject(folder)).join(delimiter);
  return start([file, ...argv.slice(1)], ms, path, systemHome());
};

async function start(argv: string[], timeoutMs: number, path: string, cwd?: string): Promise<RunOut> {
  const env: Record<string, string> = { PATH: path, HOME: homedir(), LANG: "C", PYTHONDONTWRITEBYTECODE: "1" };
  if (process.platform === "win32") {
    for (const k of WINDOWS_ENV) {
      const v = process.env[k];
      if (typeof v === "string") env[k] = v;
    }
  }
  const p = await runChild(argv, { timeoutMs, env, cwd });
  return { ok: p.code === 0, out: p.out, code: p.code, timedOut: p.timedOut };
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

/** A type as a compiler takes it: one short word, as its maker writes it, dots and hyphens too. A bound and no list. Anything else that a tool prints there is not repeated. */
const TYPE = /^[a-z][a-z0-9_.-]{0,31}$/;
const typed = (said: unknown): { type?: string } => {
  const word = typeof said === "string" ? said.trim().toLowerCase() : "";
  if (!TYPE.test(word) || /^(?:unknown|none|na|notsupported)$/.test(word.replace(/[_.-]/g, ""))) return {};
  return { type: word };
};
/** What a compiler builds for on this GPU, by its driver's own word and never by its name. Null: the driver does not say it, and then nobody guesses. */
export const typeOf = (gpu: Pick<Gpu, "sm" | "type">): string | null => typed(gpu.sm ?? gpu.type).type ?? null;

/** The common fields of a GPU, before the optional compute capability and bus address. */
const NV_FIELDS = "name,memory.total,driver_version,index,uuid,memory.used";
const NV_COLUMNS = NV_FIELDS.split(",").length;

type Card = Pick<Gpu, "name" | "memory_gb" | "sm" | "type" | "shared"> & { index: number; total_mib?: number; slices?: number; /** Where it sits, if it was read with its number. */ bus?: string };
/** A driver's own word that the chip has no such number, never a number that could not be read. */
/** What the tool prints in place of a number when the GPU itself is at fault. Any other word in brackets is a number that this user may not read or that this GPU does not have, and the GPU is as good as it was. */
const BROKEN = /^\[?(?:ERR!|ERROR|UNKNOWN ERROR|GPU IS LOST|(?:GPU )?(?:(?:NEEDS|REQUIRES)(?: A)? RESET|RESET(?: REQUIRED| NEEDED)?))\]?$/i;
const none = (v: string | undefined): boolean => /^\[?(?:N\/A|Not Supported)\]?$/i.test(v ?? "");

/** Check the host's own figures before applying a container limit or converting units. */
async function computerMemory(run: Run) {
  const said = await ask(run, ["cat", "/proc/meminfo"], 5_000);
  const bytes = (name: string) => {
    const kb = numberRead(said.ok ? new RegExp(`^${name}:\\s+(\\d{1,15}) kB\\s*$`, "m").exec(said.out)?.[1] : null);
    return kb === null ? null : kb * 1024;
  };
  const host = checkedSpace(bytes("MemTotal"), bytes("MemAvailable")), share = containerShare();
  // Such a GPU takes its memory from the computer, and in a container no more of it than the container may have.
  const whole = host.total_bytes === null ? null : Math.min(host.total_bytes, share?.memory ?? Infinity);
  const free = host.free_bytes === null || (share?.memory != null && share.free == null) ? null : Math.min(host.free_bytes, share?.free ?? Infinity);
  return checkedSpace(whole, free);
}
// Local matching only. The aggregate report never includes a list of device identities.
const inventory = new WeakMap<Gpu, readonly Card[]>();
const omitted = new WeakMap<Gpu, number[]>();
export const gpuReportedError = (gpu: Gpu, index: number): boolean => omitted.get(gpu)?.includes(index) ?? false;
export function gpuNotice(gpu: Gpu): string {
  const left = omitted.get(gpu);
  if (!left?.length) return "";
  const n = left.length, all = gpu.count + n, named = left.every(Number.isSafeInteger);
  if (n === 1) return `${named ? `GPU ${left[0]}` : "One"} of the ${all} GPUs reports an error and is left out.`;
  return `${named ? `GPUs ${left.slice(0, -1).join(", ")} and ${left.at(-1)}` : n} of the ${all} GPUs report errors and are left out.`;
}

/** Keep the driver's exact capacity beside the whole GiB used for matching a kit. */
function capacity(bytes: number | null): Pick<Card, "memory_gb" | "total_mib"> {
  if (!amount(bytes) || !bytes) return { memory_gb: null };
  const gib = bytes / 2 ** 30;
  return { memory_gb: Math.round(gib) || gib, total_mib: bytes / 2 ** 20 };
}

function summarize(common: Pick<Gpu, "vendor" | "driver" | "runtime" | "module">, cards: readonly (Omit<Card, "index"> & { index?: number })[]): Gpu {
  const first = cards[0]!;
  const oneType = cards.every(c => c.sm === first.sm && c.type === first.type);
  const oneCapacity = cards.every(c => c.memory_gb === first.memory_gb);
  const same = oneType && oneCapacity && cards.every(c => c.name === first.name);
  const gpu: Gpu = {
    vendor: common.vendor, driver: common.driver, ...(common.module !== undefined && { module: common.module }), runtime: common.runtime,
    name: first.name, count: cards.length, memory_gb: oneCapacity ? first.memory_gb : null, ...(cards.length === 1 && first.shared && { shared: true as const }),
    ...(first.sm !== undefined ? { sm: oneType ? first.sm : null } : oneType && first.type !== undefined ? { type: first.type } : {}),
    ...(same ? {} : { mixed: true }),
  };
  // A sysfs enumeration order is not a driver's numbering.
  if (cards.every((c): c is Card => c.index !== undefined)) inventory.set(gpu, cards);
  return gpu;
}

/** The static inventory can still rule out a device when its usage could not be read. */
export function inventoryIncludes(gpu: Gpu, indexes: readonly number[]): boolean | undefined {
  const cards = inventory.get(gpu);
  return cards && indexes.every(i => cards.some(c => c.index === i));
}

/** Local capacity before display rounding. */
export const totalMiB = (gpu: Gpu, index: number): number | undefined => inventory.get(gpu)?.find(c => c.index === index)?.total_mib;
export const slicesAt = (gpu: Gpu, index: number) => inventory.get(gpu)?.find(c => c.index === index)?.slices;
export const typeAt = (gpu: Gpu, index: number) => typeOf(inventory.get(gpu)?.find(c => c.index === index) ?? gpu);

/** Only the local display sees slices. The GPU numbers used to check and lend are the physical ones. */
export function migNotice(read: Gpu | readonly { tool_index: number | null; partitions: number | null }[]): string {
  const cards = "count" in read ? (inventory.get(read) ?? []).map(c => ({ tool_index: c.index, partitions: c.slices })) : read;
  const empty = cards.filter(c => c.partitions === 0 && Number.isSafeInteger(c.tool_index));
  const step = empty.length ? `Show this to whoever runs this computer. ${empty.map(c => `GPU ${c.tool_index} has MIG on and no slice.`).join(" ")} Switch MIG off to use the whole GPU.` : "";
  const split = cards.filter(c => c.partitions && Number.isSafeInteger(c.tool_index));
  if (!split.length) return step;
  const count = split.reduce((n, c) => n + c.partitions!, 0);
  const who = split.length === 1 ? `GPU ${split[0]!.tool_index} is` : `${split.length} GPUs are`;
  return [`${who} split into ${count} MIG slice${count === 1 ? "" : "s"}. A run takes whole GPUs, never one slice.`, step].filter(Boolean).join(" ");
}

// A worker's copy loses the private inventory. Restore just the numbers it actually listed for lending.
const displayed = new WeakMap<Gpu, number[]>();
export function rememberGpuNumbers({ gpu, gpu_list }: Report) {
  if (!gpu || !gpu_list || gpu_list.length !== gpu.count || inventory.has(gpu)) return;
  const ids = gpu_list.map(c => c.index);
  if (ids.every(i => Number.isSafeInteger(i) && i >= 0) && new Set(ids).size === ids.length) displayed.set(gpu, ids);
}

/** The numbers of all GPUs here, the lowest first. Undefined: this system does not number them. */
export const gpuNumbers = (gpu: Gpu): number[] | undefined => (inventory.get(gpu)?.map(c => c.index) ?? displayed.get(gpu)?.slice())?.sort((a, b) => a - b);

/** One GPU as a person tells it from the others. Memory is null where it was not read. */
export interface OneGpu { index: number; name: string; memory_gb: number | null }
/** Every GPU here, the lowest number first. Undefined: this system does not number them. */
export function gpuList(gpu: Gpu): OneGpu[] | undefined {
  const cards = inventory.get(gpu);
  return cards?.every(c => Number.isSafeInteger(c.index)) ? cards.map(({ index, name, memory_gb }) => ({ index, name, memory_gb })).sort((a, b) => a.index - b.index) : undefined;
}
/** The kinds of GPU here, by the very rule of `mixed`, each with the numbers of its GPUs: the kind with the lowest number first. Undefined: this system does not number them. */
export function gpuKinds(gpu: Gpu): { name: string; memory_gb: number | null; numbers: number[] }[] | undefined {
  const cards = inventory.get(gpu), kinds: { name: string; memory_gb: number | null; sm?: string | null; type?: string; numbers: number[] }[] = [];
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
/** Use only the driver's numbers. Memory alone may belong to a screen. */
export function freeNumbers(use: readonly GpuUse[]): number[] {
  return use.filter(g => !g.busy).map(g => g.index).sort((a, b) => a - b);
}
export const allWorking = (gpu: Gpu, use: readonly GpuUse[] | null): boolean =>
  gpu.count > 1 && use?.length === gpu.count && use.every(g => g.busy && !heldOnly(g));
export const NONE_FREE = "No GPU is free on this computer right now.";
/** "New Chip 9, 48 GB", and the name alone where its memory was not read. */
export const gpuNamed = (g: Pick<Gpu, "name" | "memory_gb">): string => `${g.name}${g.memory_gb ? `, ${g.memory_gb} GB` : ""}`;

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
 * compute capability, bus address". The CUDA version (the plain header) and the compute processes are asked at the same time. A
 * driver that does not know compute_cap refuses the whole query: it is asked again without it (sm null). A query that
 * ran out of time is not asked again (a hung driver would make every step wait twice). The type is named only when
 * every GPU has the same one. Conflicting device identities cannot establish a GPU count. The use is null when
 * a line's index or memory used does not read.
 */
async function readNvidiaAll(run: Run, platform: string, unread?: (q: RunOut) => void, inside = false): Promise<{ gpu: Gpu; gpus: GpuUse[] | null; available_mib?: number } | { gpu: null; gpus: null; gpu_driver: DriverSays } | null> {
  const query = (fields: string) => ask(run, ["nvidia-smi", `--query-gpu=${fields}`, "--format=csv,noheader,nounits"], 20_000);
  const head = ask(run, ["nvidia-smi"], 20_000);
  const desktop = platform === "win32" || inside;
  const apps = ask(run, ["nvidia-smi", `--query-compute-apps=gpu_uuid,pid${desktop ? ",used_memory" : ""}`, "--format=csv,noheader"], 20_000);
  let q = await query(`${NV_FIELDS},compute_cap,pci.bus_id`);
  if (!q.ok && q.timedOut !== true) q = await query(`${NV_FIELDS},pci.bus_id`);
  // Some drivers reject the bus field or return just indexes and addresses. Neither is an inventory.
  if (!q.timedOut && (!q.ok || !q.out.trim() || rows(q.out).some(l => l.split(",").length < NV_COLUMNS))) q = await query(`${NV_FIELDS},compute_cap`);
  if (!q.ok && q.timedOut !== true) q = await query(NV_FIELDS);
  const lines = q.ok ? rows(q.out).map((l) => l.split(",").map((s) => s.trim())) : [];
  if (lines.length === 0) { unread?.(q); return null; }
  const indexes = new Set<number>(), ids = new Set<string>();
  const cards: Card[] = [];
  // Several chips on one memory would each be said to have all of it, so only a single one is read so.
  const { total_bytes: whole, free_bytes: available } = lines.length === 1 && none(lines[0]![1]) ? await computerMemory(run) : checkedSpace(null, null);
  const usable: string[][] = [];
  let state: DriverSays["state"] = "no_answer";
  for (const line of lines) {
    const [, mem, , rawIndex, id, used, cap] = line;
    const index = rawIndex && /^\d+$/.test(rawIndex) ? Number(rawIndex) : NaN;
    if (Number.isSafeInteger(index)) {
      if (indexes.has(index)) return null;
      indexes.add(index);
    }
    if (id && /^GPU-/i.test(id)) {
      if (ids.has(id.toLowerCase())) return null;
      ids.add(id.toLowerCase());
    }
    const error = [mem, rawIndex, used, cap].find(v => v && BROKEN.test(v));
    if (!error) usable.push(line);
    else if (/^\[(?:GPU )?(?:(?:needs|requires)(?: a)? reset|reset(?: required| needed)?)\]$/i.test(error)) state = "needs_reset";
    else if (state === "no_answer" && !/^\[?(?:ERR!|ERROR)\]?$/i.test(error)) state = "did_not_answer";
  }
  if (!usable.length) return { gpu: null, gpus: null, gpu_driver: { maker: "nvidia", state } };
  const addressed = usable.every(l => l.length > NV_COLUMNS && BUS.test(l.at(-1)!.toLowerCase()));
  if (usable.length !== lines.length && addressed) {
    const buses = lines.map(l => l.at(-1)!.toLowerCase()).filter(bus => BUS.test(bus));
    if (new Set(buses).size !== buses.length) return null;
  }
  for (const line of usable) {
    const [name, mem, , rawIndex, , , cap] = line;
    const index = rawIndex && /^\d+$/.test(rawIndex) ? Number(rawIndex) : NaN;
    const mib = numberRead(mem);
    cards.push({ index, name: clean(name ?? ""), ...capacity(whole ?? (mib === null ? null : mib * 2 ** 20)), sm: smOf(cap),
      ...(addressed && { bus: line.at(-1)!.toLowerCase() }), ...(whole && { shared: true as const }) });
  }
  const summary = await head, cuda = /CUDA Version:\s*([0-9.]+)/.exec(summary.out)?.[1] ?? null;
  // Only the MIG devices table lists GPU, GI, CI and device. The process table can repeat the same device.
  if (summary.ok && !summary.timedOut) {
    const [status, table] = summary.out.split(/^\s*\|\s*Processes:/im, 1)[0]!.split(/^\s*\|\s*MIG devices:/im, 2);
    // The last column of the physical GPU's row says whether MIG is on, even with no devices table.
    if (/\bMIG M(?:\.|ode\b)/i.test(status!)) {
      let index: number | undefined;
      for (const line of status!.split(/\r?\n/)) {
        const row = /^\s*\|\s*(\d+)\s+\S/.exec(line);
        if (row) index = Number(row[1]);
        if (index !== undefined && /\|\s*Enabled\s*\|\s*$/i.test(line)) {
          const card = cards.find(c => c.index === index);
          if (card) card.slices = 0;
        }
      }
    }
    if (table) {
      const slices = new Map<number, Set<string>>();
      for (const row of table.matchAll(/^\s*\|\s*(\d+)\s+\d+\s+\d+\s+(\d+)\s*\|/gm)) {
        const index = Number(row[1]);
        if (!slices.has(index)) slices.set(index, new Set());
        slices.get(index)!.add(row[2]!);
      }
      for (const card of cards) card.slices = slices.get(card.index)?.size ?? card.slices;
    }
  }
  const gpu = summarize({ vendor: "nvidia", driver: version(usable[0]![2]) ?? "unknown", runtime: version(cuda ?? undefined) }, cards);
  if (usable.length !== lines.length) omitted.set(gpu, lines.filter(l => !usable.includes(l)).map(l => /^\d+$/.test(l[3] ?? "") ? Number(l[3]) : NaN));
  // The driver counts no used memory on such a chip, but it knows what each program holds.
  if (whole && none(lines[0]![5])) {
    const held = await ask(run, ["nvidia-smi", "--query-compute-apps=used_memory", "--format=csv,noheader,nounits"], 20_000), each = held.ok && !held.timedOut ? rows(held.out).map(Number) : [NaN];
    lines[0]![5] = each.every(n => Number.isFinite(n) && n >= 0) ? String(each.reduce((a, b) => a + b, 0)) : "";
  }
  const left = whole && available !== null ? { available_mib: Math.floor(available / 2 ** 20) } : {};
  const seen: { index: number; uuid: string; mib: number; bus?: string }[] = [];
  for (const l of usable) {
    const index = Number(l[3]);
    const mib = Number(l[5]);
    const bus = l.at(-1)?.toLowerCase();
    if (!Number.isSafeInteger(index) || !l[3] || index < 0 || !l[5] || !Number.isFinite(mib) || mib < 0) return { gpu, gpus: null, ...left };
    seen.push({ index, uuid: l[4] ?? "", mib, bus });
  }
  // Where the driver cannot list programs, use each card's own memory. WSL still asks.
  const on = runningApps(await apps);
  return { gpu, gpus: used(seen, on, desktop, inside), ...left };
}

/** The programs that compute, as far as the tool names them. */
function runningApps(reply: RunOut) {
  const lines = reply.ok ? rows(reply.out) : [], unavailable = !reply.ok || !!reply.timedOut;
  const apps = lines.filter(l => !none(l)).map(l => l.split(",").map(s => s.trim()));
  const memoryOnly = unavailable || lines.some(none) ||
    apps.some(([id, pid]) => !id || none(id) || !/^[1-9][0-9]*$/.test(pid ?? ""));
  return { apps, unavailable, memoryOnly };
}

/** Each GPU's use, by its own memory and by the programs that compute, one row each: the GPU's UUID, the process, and on Windows its memory. */
function used(seen: readonly { index: number; uuid: string; mib: number; bus?: string }[], { apps, unavailable, memoryOnly }: ReturnType<typeof runningApps>, desktop: boolean, inside: boolean): GpuUse[] {
  // Under Windows the driver names every program that draws, the desktop too, and says no memory of any. Such a row is no sign
  // that something computes: the card's own memory is, and what a person says of it.
  const on = new Set(apps.filter(a => !desktop || !none(a[2])).map(a => a[0]!.toLowerCase()));
  return seen.map((g) => {
    const active = !!g.uuid && !none(g.uuid) && on.has(g.uuid.toLowerCase());
    const use: GpuUse = { index: g.index, memory_used_mib: Math.floor(g.mib), busy: (inside && unavailable) || active || g.mib > BUSY_MIB };
    identify(use, g.uuid, g.bus);
    held(use, active);
    return usageRead(use, memoryOnly || !gpuUuid(use) || (desktop && apps.some(a => a[0]?.toLowerCase() === g.uuid.toLowerCase() && (!a[2] || none(a[2])))));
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

function amdUsage(devices: Map<number, AmdRow>, reply: RunOut, apps: RunOut, linux: boolean): GpuUse[] | null {
  const metrics = amdRows(reply);
  // A container may be unable to ask for processes at all. A conflicting inventory is a different case.
  const memoryOnly = linux && (!apps.ok || apps.timedOut || !apps.out.trim() || none(apps.out.trim()));
  const processes = amdRows(apps);
  if (!metrics || metrics.size !== devices.size || (!memoryOnly && processes?.size !== devices.size)) return null;
  const usage: GpuUse[] = [];
  for (const [index, card] of devices) {
    const active = memoryOnly ? false : amdProcessBusy(processes?.get(index));
    if (active === null) return null;
    const memory = amdObject(metrics.get(index)?.mem_usage);
    const total = amdMiB(amdObject(card.vram).size);
    const used = amdMiB(memory.used_vram);
    if (!total || amdMiB(memory.total_vram) !== total || used === null || used > total) return null;
    // A whole MiB at the cutoff may have lost a fraction above it. Never report that card as idle.
    if (!active && used === BUSY_MIB) return null;
    usage.push(usageRead(identify(held({ index, memory_used_mib: used, busy: active || used > BUSY_MIB }, active),
      card.uuid, amdObject(card.bus).bdf ?? card.bdf, card.hip_id), memoryOnly));
  }
  return usage.sort((a, b) => a.index - b.index);
}

async function readAmdSmi(run: Run, usage: boolean, linux = false): Promise<{ gpu: Gpu; gpus: GpuUse[] | null } | null> {
  const devices = amdRows(await ask(run, ["amd-smi", "static", "--asic", "--driver", "--vram", "--json"], 20_000));
  if (!devices) return null;
  const cards: Card[] = [];
  const drivers = new Set<string>();
  for (const [index, row] of devices) {
    const asic = amdObject(row.asic);
    // Require an ASIC reading from this tool. A vendor number alone identifies no GPU.
    if (typeof asic.market_name !== "string" && typeof asic.target_graphics_version !== "string") return null;
    const label = asic.market_name;
    const name = typeof label === "string" && !/^N\/A$/i.test(label.trim()) ? clean(label) : "unknown";
    const driver = amdObject(row.driver).version;
    drivers.add(typeof driver === "string" ? version(driver) ?? "unknown" : "unknown");
    const total = amdMiB(amdObject(row.vram).size);
    cards.push({ index, name, ...capacity(total === null ? null : total * 2 ** 20), ...typed(asic.target_graphics_version) });
  }
  const [rocm, metrics, apps] = await Promise.all([
    ask(run, ["cat", "/opt/rocm/.info/version"], 5_000),
    usage ? ask(run, ["amd-smi", "metric", "--mem-usage", "--json"], 20_000) : null,
    usage ? ask(run, ["amd-smi", "process", "--json"], 20_000) : null,
  ]);
  const driver = drivers.size === 1 ? [...drivers][0]! : "unknown";
  const gpu = summarize({ vendor: "amd", driver, runtime: rocm.ok ? version(rocm.out.trim()) : null }, cards);
  const gpus = metrics && apps ? amdUsage(devices, metrics, apps, linux) : null;
  if (gpus?.some(g => !gpuIdentity(g))) {
    const list = amdRows(await ask(run, ["amd-smi", "list", "--json"], 20_000));
    if (list?.size === gpus.length && gpus.every(g => list.has(g.index))) for (const g of gpus) {
      const row = list.get(g.index)!;
      identify(g, row.uuid, row.bdf, row.hip_id);
    }
  }
  return { gpu, gpus };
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
    const bytes = numberRead(item?.["VRAM Total Memory (B)"]);
    cards.push({ index, name: clean(typeof name === "string" ? name : ""), ...capacity(bytes), ...typed(item?.["GFX Version"]) });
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
  const cards = read.cards.map((c, index): Card => {
    const target = typed(c.target);
    return { index, name: clean(c.name ?? sureName(read.maker, target.type ?? null) ?? ""), ...capacity(c.memory), ...target,
      ...(toolOf(read.maker) === "nvidia-smi" && { sm: null }), ...(c.bus !== null && BUS.test(c.bus) && { bus: c.bus }) };
  });
  const gpu = summarize({ vendor: read.maker, driver: version(read.module ?? undefined) ?? "unknown", module: version(read.module ?? undefined), runtime: version(read.runtime ?? undefined) }, cards);
  const use = read.cards.map((c, index) => { const mib = c.used === null || (c.memory !== null && c.used > c.memory) ? null : c.used / 1024 ** 2; return mib === null ? null : held({ index, memory_used_mib: Math.floor(mib), busy: c.active || mib > BUSY_MIB }, c.active); });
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
  const filled = summarize({ vendor: gpu.vendor, driver: gpu.driver === "unknown" ? named ?? gpu.driver : gpu.driver, module: named, runtime: gpu.runtime ?? version(read.runtime ?? undefined) }, all === null ? cards : cards.map(c => ({
    ...c, ...(c.name === "unknown" && { name: all.name }), ...(!c.memory_gb && { memory_gb: all.memory_gb, total_mib: totalMiB(all, 0) }), ...(!c.sm && c.type === undefined && typed(all.type)) })));
  if (omitted.has(gpu)) omitted.set(filled, omitted.get(gpu)!);
  return filled;
}

/** For advice only. The class and device interface establish what was seen. */
export const pciMaker = (vendor: string | null) => vendor === "0x10de" ? "nvidia" : vendor === "0x1002" ? "amd" : null;

/** Discovery selected by class. A mixed count cannot be attributed to a single maker. */
export function gpuWithoutDriver(system: SystemDevices): GpuWithoutDriver | undefined {
  if (system.incomplete || system.timedOut) return;
  const missing = acceleratorRows(system).filter(r => r.device.driver_loaded !== true);
  const first = missing[0]?.device;
  if (!first) return;
  const same = missing.every(r => r.device.maker === first.maker && r.device.vendor_id === first.vendor_id);
  return { maker: same ? pciMaker(first.vendor_id) ?? first.maker ?? "unknown" : "unknown", count: missing.length };
}

async function linuxDevices(root: string) {
  const f = new Reads(root, 1600);
  try { return await systemDevices(f); } finally { f.stop(); }
}

/** Only an open compute interface can establish a local GPU. The host may list many more. */
function fromSystem(system: SystemDevices): Pick<Report, "gpu" | "gpu_driver" | "gpu_by_driver" | "gpu_without_driver"> | null {
  // A deadline can leave just the first few devices open. That is not a complete inventory.
  const rows = acceleratorRows(system);
  if (system.timedOut && rows.length) return { gpu: null, gpu_driver: { maker: "unknown", state: "compute_unknown" } };
  const cards = devices(rows, []);
  const usable = cards.filter(d => rows[d.id]!.compute === true);
  if (!usable.length) {
    const denied = cards.find(d => rows[d.id]!.compute === false);
    if (denied) return { gpu: null, gpu_driver: { maker: pciMaker(denied.vendor_id) ?? denied.maker ?? "unknown", state: "no_access" } };
    // A screen driver can leave a whole maker's devices without compute. Count just those devices, in tool order.
    for (const maker of new Set(GPU_TOOLS.values())) {
      // A driver that tells its device's memory works with it: such a one is the maker's own, and no word of a missing driver fits it.
      const ofMaker = cards.filter(d => d.driver_loaded && d.memory_bytes === null && (pciMaker(d.vendor_id) ?? d.maker) === maker);
      if (ofMaker.some(d => d.reachable !== false)) return { gpu: null, gpu_without_driver: { maker, count: ofMaker.length } };
    }
    const gpu_without_driver = gpuWithoutDriver(system);
    if (gpu_without_driver) return { gpu: null, gpu_without_driver };
  }
  // An unconfirmed display is visible in the report, never in the count of usable devices.
  const group = usable.length ? usable : cards.filter(d => d.driver_loaded);
  const first = group[0];
  if (!first) return null;
  const same = group.every(d => d.maker === first.maker && d.vendor_id === first.vendor_id);
  const vendor = same ? first.maker ?? "unknown" : "unknown";
  const maker = same ? pciMaker(first.vendor_id) ?? vendor : vendor;
  if (!usable.length && group.every(d => d.reachable === false)) return { gpu: null, gpu_driver: { maker, state: "no_access" } };
  const driver = group.every(d => d.driver_version === first.driver_version) && /^\d{1,6}(?:\.\d{1,6}){0,2}$/.test(first.driver_version ?? "")
    ? first.driver_version! : "unknown";
  const gpu = summarize({ vendor, driver, runtime: null }, group.map(d => ({ name: d.name ?? "unknown", ...capacity(d.memory_bytes) })));
  if (!same || group.some(d => d.device_id !== first.device_id)) gpu.mixed = true;
  return usable.length ? { gpu, gpu_driver: { maker: vendor, state: "no_tool" } }
    : { gpu: null, gpu_by_driver: gpu, gpu_driver: { maker, state: "compute_unknown" } };
}

/** A driver and a restart are the person's to decide. Whoever reads this for them hears that first. */
export const ASK_FIRST = "Ask the person before you change or restart their computer. With their yes: ";
const asksFirst = (step: string): string => personsScreen() ? step : `${ASK_FIRST}${step[0]!.toLowerCase()}${step.slice(1)}`;

/**
 * Given by the word alone, a container loses its GPU when the computer outside reloads its services. Named as well, the same files stay (own/gpu-right.ts), and it
 * may do no more by it. Which of them stand there only that computer knows: each GPU has one, and a file that isn't there yet keeps the container from starting.
 */
const GIVE_GPU = "Start it with docker run --gpus all, and one --device for each of these files that stands on that computer, so that it keeps the GPU: /dev/nvidia0 and the one of each further GPU, /dev/nvidiactl, /dev/nvidia-uvm, /dev/nvidia-uvm-tools.";
const GIVE_FILES = "Start it with the GPU's device files by name, each with --device.";

export function driverAdvice(gpu: GpuWithoutDriver, container = !!systemHere().container, path = process.env.PATH): [string, string] {
  const tool = toolOf(gpu.maker);
  if (!tool) return ["The system sees an accelerator, but no driver answers.", "Check its driver, then run rightnow doctor again."];
  if (container) return ["This container cannot see the GPU of its computer.", tool === "nvidia-smi" ? GIVE_GPU : GIVE_FILES];
  const nvidia = tool === "nvidia-smi";
  const install = !nvidia ? "Install its driver" : path && systemProgram("ubuntu-drivers", { env: { PATH: path } }) ? "Run sudo ubuntu-drivers install" : "Install NVIDIA's driver";
  return [`An ${nvidia ? "NVIDIA" : "AMD"} GPU is in this computer, but its driver does not answer.`, asksFirst(`${install}, restart this computer, then run rightnow doctor again.`)];
}

/** A paid run belongs to this computer even when compute access could not be confirmed. */
export const LOCAL_COMPUTE = "Compute access is not known. Check the GPU driver and device access on this computer.";

/** What the maker's tool said, and the one step that usually mends it. */
function driverSays(s: DriverSays, container: boolean): [string, string] {
  const again = "then run rightnow doctor again.", restart = asksFirst(`Restart ${container ? "the computer that runs this container" : "this computer"}, ${again}`);
  const given: [string, string] = ["NVIDIA's tool is in this container, but the container may not use the GPU.", GIVE_GPU];
  switch (s.state) {
    case "no_access": return ["The accelerator has a driver, but this user cannot open its device file.", "Check access to the device, then run rightnow doctor again."];
    case "compute_unknown": return ["The system sees an accelerator, but whether programs can compute on it is not known.", `Run the same line on the computer that has it. ${RENT_GPU}`];
    case "no_tool": return ["The system read this accelerator, but its maker's tool is not known here.", "Its use is not known."];
    case "versions_differ": return ["Two parts of NVIDIA's driver have different versions here, as after an update.", restart];
    case "gpu_lost": return ["NVIDIA's driver has lost a GPU of this computer.", restart];
    case "needs_reset": return ["The GPU needs a reset.", restart];
    case "did_not_answer": return ["The GPU did not answer.", "Check the GPU with its maker's tool."];
    case "not_running": return container ? given : ["An NVIDIA GPU is in this computer, but its driver does not run. Its tool does not say why.", `${restart} If it says the same, install NVIDIA's driver again.`];
    case "no_right": return container ? given : ["NVIDIA's driver does not let this user use the GPU.", `Ask whoever runs this computer for access to it, ${again}`];
    case "no_answer": return ["NVIDIA's tool is here, but it names no GPU. The reason is not known.", `Read what nvidia-smi says, ${again}`];
  }
}
/** Why this computer has no GPU that rightnow can use, and the next step: a sentence of ours for each. Null: nothing here says why. `named`: with the GPUs that the driver's files name. */
export function unreadAdvice(r: Pick<Report, "gpu_driver" | "gpu_without_driver" | "gpu_by_driver" | "gpu_tool">, named = false, container = !!systemHere().container, path = process.env.PATH, inside = insideHere()): [string, string] | null {
  if (inside) return ["Linux inside Windows could not read a GPU.", WSL_UNREAD];
  return r.gpu_driver ? driverSays(r.gpu_driver, container) : toolLeft(r.gpu_tool) ?? (r.gpu_without_driver ? driverAdvice(r.gpu_without_driver, container, path) : r.gpu_by_driver ? toolAdvice(named ? r.gpu_by_driver : undefined, r.gpu_tool) : null);
}
/** A tool that is here and was not asked: that it is, where, and what gets it asked. Null: there is none. */
export function toolLeft(tool: GpuTool | undefined): [string, string] | null {
  if (!tool || tool.state === "no_answer") return null;
  const at = toolPlace(tool), { name } = tool;
  return tool.state === "in_project"
    ? [`${name} lies in the project that you are in${at ? ` (${at})` : ""}, so rightnow does not start it.`, `Run the same command from a folder outside this project, or install ${name} outside it.`]
    : [`${name} is ${at ? `here (${at})` : "on PATH"}, outside the system's own folders, so it was not asked yet.`, "Run rightnow doctor. It asks that one."];
}
/**
 * The setting that may hide some of these GPUs from other programs. The makers' tools don't look at it. One GPU that it names is no news.
 * Before a lend any value but the first number counts, and so does a maker that is not known here: nobody can say what its programs read.
 */
export function hidesGpus(gpu: Gpu | null, env: Readonly<Record<string, string | undefined>> = process.env, lending = false): string | undefined {
  const tool = toolOf(gpu?.vendor);
  const picks = tool === "nvidia-smi" ? NVIDIA_PICKS : tool === "amd-smi" || (gpu && lending) ? AMD_PICKS : [];
  return picks.find(name => env[name] !== undefined && (gpu!.count > 1 || (lending && env[name]!.trim() !== "0") || /^\s*(?:-\d+)?\s*(?:,|$)/.test(env[name]!)));
}
/** Where nothing can be lent (shut), it names no lending. It gives no number of its own: which GPU the setting hides is not known here, and the one it named could be that very one. One GPU beside WALL_CHECK is shut too: that line says the lending with its condition. */
export const hidesSays = (name: string, count?: number, shut = false): string => count === 1 ? `We see this GPU despite ${name}.${shut ? "" : " connect can lend it."}` : `We see all GPUs despite ${name}.${shut ? "" : " Lend one: connect --gpus NUMBER."}`;
/** The same for a program: closed words and a number, nothing that a tool printed. */
export const unreadData = (r: Pick<Report, "gpu_driver" | "gpu_without_driver" | "gpu_tool">): object => ({ ...(r.gpu_without_driver && { gpu_without_driver: r.gpu_without_driver }), ...(r.gpu_driver && { gpu_driver: r.gpu_driver }), ...(r.gpu_tool && { gpu_tool: r.gpu_tool }) });

/** Only doctor's marked check names the GPUs. A refusal keeps the driver's text out of its message. */
export function toolAdvice(gpu?: Gpu, tool?: GpuTool): [string, string] {
  const at = tool && toolPlace(tool), has = tool && `${tool.name} is ${at ? `here (${at})` : "on this computer"}. Run it to see what it says`;
  const cards = !gpu ? "GPUs" : gpu.mixed ? `${gpu.count} GPUs` : `${gpu.count}x ${gpu.name}`;
  return [`The driver's files name ${cards}, and no tool of their maker answered.`, `In a container these can be GPUs that it may not use, so no run and no kit starts here. ${has ?? "Install nvidia-smi, amd-smi or rocm-smi"}, or give the container its GPUs.`];
}

/**
 * This machine's GPUs and which of them are in use, read with the vendor's own tool, and with the files of its driver for a
 * word that the tool left open. The files alone are no GPU here (byDriverAlone): what `check --gpu here` and the GPU guard of a kit start need. A GPU's UUID and the process ids are read to put a process on its GPU,
 * and the UUID is kept beside its GpuUse for the kit's GPU guard (gpuUuid), in memory only: neither reaches the report.
 * gpu null when no GPU was read, gpus null when their use was not.
 */
export async function readGpus(run: Run = runLocal, platform: string = process.platform, files: string | null = ofHere(run) ? "" : null, word: () => string | null = ofHere(run) ? chipWord : () => null, explain = false, inside = insideHere(systemHere(platform))): Promise<{ gpu: Gpu | null; gpus: GpuUse[] | null; available_mib?: number; other_gpus?: Report["other_gpus"]; gpu_without_driver?: GpuWithoutDriver; gpu_driver?: DriverSays; gpu_by_driver?: Gpu; gpu_tool?: GpuTool }> {
  // A Mac's own GPU shares the machine's memory. macOS does not say what uses it.
  if (platform === "darwin") return { gpu: await readApple(run, word), gpus: null };
  let state: DriverSays["state"] | undefined;
  // The Windows driver can list desktop processes without a memory reading, and omit other processes.
  const said = await readTools(run, platform, q => { state = stateSaid(q); }, inside), root = platform === "linux" ? files : null;
  if (said.gpu_driver) return said;
  // Only a driver that is here has two versions, a right to ask for or a GPU to lose. The other two words need a GPU of this maker that something else here names.
  const why = (maker?: string): { gpu_driver?: DriverSays } => explain && !said.gpu && state &&
    (maker ? toolOf(maker) === "nvidia-smi" : state !== "not_running" && state !== "no_answer") ? { gpu_driver: { maker: "nvidia", state } } : {};
  // One that answered nothing explains only a GPU that something else here names.
  const tool = (maker?: string): { gpu_tool?: GpuTool } => { const seen = said.gpu || !ofHere(run) ? undefined : gpuToolHere(run === runNamed || looks.get(run) === runNamed, maker); return seen && (explain || seen.state !== "no_answer") ? { gpu_tool: seen } : {}; };
  if (root === null) return { ...said, ...why(), ...tool() };
  if (said.other_gpus) said.other_gpus.gpu = filledIn(said.other_gpus.gpu, readDriverFiles(root, said.other_gpus.gpu.vendor));
  if (said.gpu) return { ...said, gpu: filledIn(said.gpu, readDriverFiles(root, said.gpu.vendor)) };
  const alone = byDriverAlone(platform, root);
  if (alone) return explain ? { ...said, ...why(alone.gpu.vendor), ...tool(alone.gpu.vendor), gpu_by_driver: alone.gpu } : said;
  const system = await (observations.get(run) ?? linuxDevices(root));
  const local = fromSystem(system);
  if (local?.gpu_driver) {
    if (!explain) return { gpu: local.gpu, gpus: null };
    return local.gpu ? { ...said, ...local } : { ...said, ...local, ...why(local.gpu_driver.maker) };
  }
  const maker = local?.gpu_without_driver?.maker;
  return { ...said, ...local, ...why(maker), ...tool(maker) };
}
/** The same look for what the person runs by name (runNamed): connect, a kit's own step, --gpu here. */
export const gpusNamed: typeof readGpus = (run = runNamed, ...more) => readGpus(run, ...more);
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
async function readTools(run: Run, platform: string, unread?: (q: RunOut) => void, inside = false): Promise<{ gpu: Gpu | null; gpus: GpuUse[] | null; available_mib?: number; other_gpus?: Report["other_gpus"]; gpu_driver?: DriverSays }> {
  const [first, second] = await Promise.all([readNvidiaAll(run, platform, unread, inside), readRocmAll(run, platform === "linux" && !inside)]);
  if (!first) return second;
  if (!first.gpu) return second.gpu ? second : first;
  return second.gpu ? { ...first, other_gpus: { gpu: second.gpu, gpus: second.gpus } } : first;
}

async function readRocmAll(run: Run, linux: boolean) {
  const amd = await readAmdSmi(run, true, linux);
  if (amd) return amd;
  const [gpu, gpus] = await Promise.all([readRocm(run), readAmdUse(run)]);
  // The two ROCm queries may describe different sets. Never assume a missing usage row is idle.
  const sameCards = gpu && gpus && gpus.length === gpu.count && selectedGpu(gpu, gpus.map(g => g.index)) !== null;
  return { gpu, gpus: sameCards ? gpus : null };
}

/** A kit uses exactly one driver's inventory, including that driver's utilization reading. */
export function gpuReport(report: Report, vendor: string): Report {
  const { other_gpus, ...primary } = report;
  if (!other_gpus) return report;
  if (other_gpus.gpu.vendor !== vendor) return primary;
  const { available_mib, gpu_setting, gpu_list, ...base } = primary;
  const { gpu, gpus } = other_gpus;
  const list = gpu.count > 1 ? gpuList(gpu) : undefined;
  return { ...base, gpu, gpus, free_gpus: gpus ? freeNumbers(gpus) : null,
    ...(list && { gpu_list: list.map(g => ({ ...g, busy: gpus?.find(u => u.index === g.index)?.busy ?? null })) }) };
}

/** What else is on one GPU: the memory that is free there, null when it was not read, how many programs its tool lists, and their names. */
export interface Beside { free_mib: number | null; count: number | null; programs: string[] }

/** A program by the last part of its path, in characters that hold no sentence. Null where the tool names none. */
function programName(path: string): string | null {
  const own = /^[A-Za-z]:\\/.test(path) ? path : path.trim().split(" ")[0]!;
  return /^(?:\[|N\/A$|$)/.test(own) ? null : own.split(/[\\/]/).at(-1)!.replace(/[^A-Za-z0-9._+-]/g, "_").slice(0, 40) || null;
}

/** An address on the bus as both makers' tools write it: domain, bus, device, function. */
const BUS = /^[0-9a-f]{4,8}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]$/;
/** Where each of these GPUs sits on the bus, in the order asked for, or null when the tool does not name every one of them by an address of its own. Asked only where a person chose some GPUs of many. */
export async function busAddresses(gpu: Gpu | null, indexes: readonly number[], run: Run = runNamed): Promise<string[] | null> {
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
  const tool = toolOf(gpu?.vendor);
  if (tool === "nvidia-smi") {
    const cards = await ask(run, ["nvidia-smi", "--query-gpu=index,pci.bus_id", "--format=csv,noheader"], 20_000);
    for (const l of cards.ok ? rows(cards.out) : []) {
      const [index = "", id] = l.split(",").map(s => s.trim());
      if (/^\d+$/.test(index)) add(Number(index), id);
    }
  } else if (tool === "amd-smi") {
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
export async function screenGpus(gpu: Gpu, buses: typeof busAddresses = busAddresses, plugs: () => ReadonlySet<string> = screenBuses, inside = insideHere()): Promise<ReadonlySet<number>> {
  if (inside) return new Set(gpuNumbers(gpu));
  const on = plugs(), numbers = on.size > 0 ? gpuNumbers(gpu) : undefined, at = numbers && await buses(gpu, numbers);
  return new Set(at ? numbers!.filter((_, i) => on.has(busKey(at[i]!))) : []);
}

/**
 * The use of some NVIDIA GPUs, each named to the tool by its address, so that it opens no other: whose computer it is may work on
 * those. In the order asked for. Null where the answer is not whole or not of exactly these: one more, one less, another address,
 * or a program on a GPU that nobody asked about.
 */
export async function nvidiaUseAt(at: { numbers: readonly number[]; cards: readonly string[] }, run: Run = runNamed, platform: string = process.platform, inside = insideHere(systemHere(platform))): Promise<GpuUse[] | null> {
  const desktop = platform === "win32" || inside;
  // The address in the letters that the tool itself writes.
  const only = ["nvidia-smi", "-i", at.cards.join(",").toUpperCase()];
  const [cards, apps] = await Promise.all([
    ask(run, [...only, "--query-gpu=pci.bus_id,uuid,memory.used", "--format=csv,noheader,nounits"], 20_000),
    ask(run, [...only, `--query-compute-apps=gpu_uuid,pid${desktop ? ",used_memory" : ""}`, "--format=csv,noheader"], 20_000),
  ]);
  const seen = new Map<string, { uuid: string; mib: number }>(), lines = cards.ok ? rows(cards.out) : [];
  for (const l of lines) {
    const [bus = "", uuid = "", held = ""] = l.split(",").map(s => s.trim()), mib = held === "" ? NaN : Number(held);
    if (!uuid || !Number.isFinite(mib) || mib < 0) return null;
    seen.set(bus.toLowerCase(), { uuid, mib });
  }
  const each = at.cards.flatMap(c => seen.get(c) ?? []), ids = new Set(each.map(c => c.uuid));
  if (each.length !== at.cards.length || lines.length !== each.length || ids.size !== each.length) return null;
  const on = runningApps(apps);
  if (on.apps.some(([uuid]) => !ids.has(uuid!))) return null;
  return used(each.map((c, n) => ({ index: at.numbers[n]!, bus: at.cards[n], ...c })), on, desktop, inside);
}

/** Driver free bytes on the least free lent GPU. Never infer free from rounded capacity or read process names. */
export async function leastFreeGpu(gpu: Gpu, chosen?: { numbers: readonly number[]; cards: readonly string[] }, run: Run = runNamed): Promise<number | null> {
  if (gpu.shared) return null;
  const free: number[] = [];
  const tool = toolOf(gpu.vendor);
  if (tool === "nvidia-smi") {
    const only = chosen ? ["-i", chosen.cards.join(",").toUpperCase()] : [];
    const reply = await ask(run, ["nvidia-smi", ...only, "--query-gpu=pci.bus_id,memory.free", "--format=csv,noheader,nounits"], 5_000);
    if (!reply.ok || reply.timedOut) return null;
    const seen = new Set<string>(), lent = chosen && new Set(chosen.cards.map(busKey));
    for (const line of rows(reply.out)) {
      const [bus = "", mib = "", extra] = line.toLowerCase().split(",").map(s => s.trim());
      const id = busKey(bus);
      if (!BUS.test(bus) || seen.has(id) || (lent && !lent.has(id)) || !/^\d+$/.test(mib) || extra !== undefined) return null;
      seen.add(id);
      free.push(Number(mib));
    }
  } else if (tool === "amd-smi") {
    const metrics = amdRows(await ask(run, ["amd-smi", "metric", "--mem-usage", "--json"], 5_000));
    if (!metrics) return null;
    for (const [index, row] of metrics) {
      if (chosen && !chosen.numbers.includes(index)) continue;
      const mib = amdMiB(amdObject(row.mem_usage).free_vram);
      if (mib === null) return null;
      free.push(mib);
    }
  }
  if (free.length !== gpu.count || !free.every(n => Number.isSafeInteger(n * 2 ** 20))) return null;
  return free.length ? Math.min(...free) * 2 ** 20 : null;
}

/**
 * Only for `rightnow gpu-test`, which tells the person what it will run beside. By the GPU's index, as readGpus has it.
 * The free memory is the tool's own figure: what a driver keeps for itself is neither used nor free.
 */
export async function readBeside(gpu: Gpu | null, run: Run = runLocal): Promise<Map<number, Beside>> {
  const all = new Map<number, Beside>();
  // A program that the tool does not name is counted all the same.
  const add = (index: number, free_mib: number | null, paths: readonly unknown[] | null): void => {
    all.set(index, { free_mib, count: paths?.length ?? null, programs: [...new Set((paths ?? []).flatMap(p => typeof p === "string" ? programName(p) ?? [] : []))] });
  };
  const tool = toolOf(gpu?.vendor);
  if (tool === "nvidia-smi") {
    const [cards, apps] = await Promise.all([
      ask(run, ["nvidia-smi", "--query-gpu=index,uuid,memory.free", "--format=csv,noheader,nounits"], 20_000),
      ask(run, ["nvidia-smi", "--query-compute-apps=gpu_uuid,process_name", "--format=csv,noheader"], 20_000),
    ]);
    const on = apps.ok && !apps.timedOut ? rows(apps.out).map(l => [l.slice(0, l.indexOf(",")).trim(), l.slice(l.indexOf(",") + 1).trim()] as const) : null;
    for (const l of cards.ok ? rows(cards.out) : []) {
      const [index = "", id, free = ""] = l.split(",").map(s => s.trim());
      if (/^\d+$/.test(index)) add(Number(index), /^\d+$/.test(free) ? Number(free) : null, on?.filter(([of]) => of === id).map(([, path]) => path) ?? null);
    }
  } else if (tool === "amd-smi") {
    const [metric, apps] = await Promise.all([ask(run, ["amd-smi", "metric", "--mem-usage", "--json"], 20_000), ask(run, ["amd-smi", "process", "--json"], 20_000)]);
    const on = amdRows(apps);
    for (const [index, row] of amdRows(metric) ?? []) {
      const list = on?.get(index)?.process_list;
      add(index, amdMiB(amdObject(row.mem_usage).free_vram), Array.isArray(list) ? list.map(p => amdObject(amdObject(p).process_info)).filter(p => p.pid !== undefined).map(p => p.name) : null);
    }
  }
  return all;
}

/** A Mac's own chip as macOS names it: its maker's word first, on one line, and no longer than a GPU's name. An Intel Mac has another maker's word there. */
const APPLE_CHIP = /^Apple [A-Za-z0-9][A-Za-z0-9 ._()+-]{0,57}$/;

/** The GPU is a part of that chip and has no memory of its own, so two facts of the machine say all of it. No screen and no program is read. */
async function readApple(run: Run, word: () => string | null): Promise<Gpu | null> {
  const fact = async (key: string): Promise<string> => { const said = await ask(run, ["/usr/sbin/sysctl", "-n", key], 5_000); return said.ok ? said.out.trim() : ""; };
  const [name, bytes] = await Promise.all([fact("machdep.cpu.brand_string"), fact("hw.memsize")]);
  if (!APPLE_CHIP.test(name)) return null;
  const memory = capacity(/^[0-9]{1,15}$/.test(bytes) ? Number(bytes) : null);
  const gpu = summarize({ vendor: "apple", driver: "unknown", runtime: null }, [{ index: 0, name, ...memory, ...(memory.memory_gb && { shared: true as const }) }]);
  return Object.assign(gpu, chipSaid(word()));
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
    gpus.push(usageRead(identify(held({ index: Number(index), memory_used_mib: Math.floor(mib), busy: mib > BUSY_MIB }, false),
      v.UUID, v["PCI Bus"], v.hip_id), true));
  }
  if (gpus.some(g => !gpuIdentity(g))) {
    const buses = await ask(run, ["rocm-smi", "--showbus", "--json"], 20_000);
    if (buses.ok && !buses.timedOut) {
      try {
        const rows = JSON.parse(buses.out);
        for (const g of gpus) {
          const row = rows?.["card" + g.index];
          if (!gpuIdentity(g)) identify(g, row?.UUID, row?.["PCI Bus"], row?.hip_id);
        }
      } catch { /* An unread bus leaves its number unconfirmed. */ }
    }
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
 * which names its Python and loads the package of that name, or of the name that `holds` says. Null: another kind of program, which says its version only when it is started.
 */
export function pythonOf(name: string, path = commandPath(), holds = name): string | null {
  const file = Bun.which(name, { PATH: path });
  if (file === null) return null;
  let head: string;
  try {
    const fd = openSync(file, "r");
    try { const b = Buffer.alloc(4096); head = b.toString("latin1", 0, readSync(fd, b, 0, b.length, 0)); } finally { closeSync(fd); }
  } catch { return null; }
  return new RegExp(`^(?:from|import) ${holds}\\b`, "m").test(head) ? PYTHON_LINES.map(l => l.exec(head)?.[1]).find(p => p !== undefined) ?? null : null;
}

/** The python3 that PATH names first, or a Python that such a script names. `system`: it lies in the system's own folders, so a look may start it. */
export function pythonHere(name = "python3", env: Readonly<Record<string, string | undefined>> = process.env): { file: string; system: boolean } | null {
  return isAbsolute(name) ? { file: name, system: isSystemProgram(name, { env }) } : firstOnPath(name, { env: { ...env, PATH: pathForPython(commandPath(env), env) } });
}

/** The engines whose commands are looked for. */
const ENGINES = ["vllm", "sglang"] as const;
/** The Pythons that the commands of these engines start, as pythonOf reads them. */
export const enginePythons = (path?: string): string[] => ENGINES.map(name => pythonOf(name, path)).filter(p => p !== null);

/** An engine that says its version only when it is started loads all of itself for it. A kit's own engine decides whether the kit is served, so that one gets longer. */
export const ENGINE_START_MS = 20_000;
const KIT_ENGINE_START_MS = 60_000;

/**
 * The engine on this machine: first its own command on PATH, which is what a kit's serve.sh starts, then the python3 on
 * PATH. Either may be the one a kit runs, so both are read. An engine takes many seconds to start, so its version comes
 * from what its installer wrote, in the Python that its command starts: the same words as `--version` prints. The engine
 * itself is started only where that says nothing. `late`: the commands that did not answer in time.
 *
 * An automatic check starts programs only from the system's own folders. Other commands whose files say
 * nothing go into `left`. An explicit doctor can ask PATH for --version. A kit names its preferred engine.
 */
export async function readEngineFrom(run: Run, preferred?: EngineName, late: EngineName[] = [], starts: (name: string) => string | null = ofHere(run) ? pythonOf : () => null, left: EngineName[] = []): Promise<{ engine: NonNullable<Report["engine"]>; from: EngineFrom } | null> {
  // A kit can reorder existing probes only. Never turn a manifest value into a command or an import.
  // Keep PATH ahead of Python. A different build on PATH must remain visible to the exact version check.
  const names = ENGINES.toSorted((a, b) => Number(b === preferred) - Number(a === preferred)), alone = ofHere(run) && preferred === undefined;
  if (ofHere(run) && !alone) run = runPersons;
  const bound = preferred === undefined ? ENGINE_START_MS : KIT_ENGINE_START_MS;
  const systemOnly = alone && looks.get(run) !== runVersion;
  const said = async (argv: string[]): Promise<{ v: string | null; late: boolean }> => { const q = await ask(run, argv, bound); return { v: q.ok ? lastVersion(q.out) : null, late: q.timedOut === true }; };
  /** What the installer wrote, asked in that Python or read from its files. */
  const papers = async (python: string, name: EngineName, code: string): Promise<string | null> => {
    const at = alone ? pythonHere(python) : { file: python, system: true };
    if (!at) return null;
    if (!at.system || looks.has(run)) {
      const found = version(pythonFiles(at.file).package(name) ?? undefined);
      if (found || !at.system) return found;
    }
    return (await said([at.file, "-I", "-c", looks.has(run) ? PACKAGE_VERSION : code, name])).v;
  };
  const commandVersion = async (name: EngineName) => {
    const python = starts(name), read = python === null ? null : await papers(python, name, PACKAGE_VERSION);
    if (read) return { engine: { name, version: read }, from: "package" as const };
    if (alone && !systemOnly) {
      const file = versionCommand(name);
      const interpreter = python && pythonHere(python);
      if ((file && typeof file !== "string") || (interpreter && !outsideProject(dirname(interpreter.file)))) {
        left.push(name);
        return null;
      }
    }
    const command = systemOnly ? firstOnPath(name) : null;
    // A command of the system's can start a Python that is not.
    if (command && !(command.system && (python === null || pythonHere(python)?.system))) { left.push(name); return null; }
    if (systemOnly && !command) return null;
    const started = await said([command?.file ?? name, "--version"]);
    if (started.v) return { engine: { name, version: started.v }, from: "command" as const };
    if (started.late) late.push(name);
    return null;
  };
  // Ask both together, but choose in the same order regardless of which answered first.
  const commands = preferred === undefined ? await Promise.all(names.map(commandVersion)) : null;
  for (const [i, name] of names.entries()) {
    const found = commands ? commands[i] : await commandVersion(name);
    if (found) return found;
  }
  // A command that is there and did not answer may be another build than the python3 has: that one says nothing about it.
  // For a kit one engine is meant, so it is asked first and alone. Otherwise the two questions need nothing of each other and go at the same time.
  const ofPython = (name: EngineName) => papers("python3", name, PAPERS + "sys.stdout.write(d and d.version or __import__(sys.argv[1]).__version__)");
  const rest = names.filter(n => !late.includes(n) && !left.includes(n)), both = preferred === undefined ? await Promise.all(rest.map(ofPython)) : null;
  for (const [i, name] of rest.entries()) {
    const v = both ? both[i]! : await ofPython(name);
    if (v) return { engine: { name, version: v }, from: "python" };
  }
  return null;
}

/** Libraries that a person's own Python calls a model with, each by the member that it writes into the model's config.json. Data: another one is one more line. */
const LIBRARIES = [["transformers_version", "transformers"], ["_diffusers_version", "diffusers"]] as const;
/** Which of them wrote this config, or null: it does not say. */
export const libraryOf = (config: Record<string, unknown> | null): string | null => LIBRARIES.find(([key]) => typeof config?.[key] === "string")?.[1] ?? null;
/** The installed version, without importing the library or starting a Python outside the system's folders.
 * Null means none was found. Undefined means the reading was unavailable or timed out. */
export async function readLibrary(name: string, run: Run = runLocal): Promise<string | null | undefined> {
  const at = ofHere(run) ? pythonHere() : null;
  if (ofHere(run) && (!at?.system || looks.has(run))) {
    if (!at) return null;
    const files = pythonFiles(at.file), found = version(files.package(name) ?? undefined);
    if (found || !at.system) return found ?? (files.version === null ? undefined : null);
  }
  const q = await ask(run, [at?.file ?? "python3", "-I", "-c", PACKAGE_VERSION, name], 20_000);
  return q.timedOut ? undefined : q.ok ? version(q.out) : null;
}

/** systemd runs this machine (sd_booted): installed alone, as in most containers, it runs nothing. */
export const systemdRunning = (): boolean => existsSync("/run/systemd/system");

/** Automatic checks read a non-system Python from its files. */
async function readPython(run: Run): Promise<Omit<Check, "result">> {
  const at = ofHere(run) ? pythonHere() : null;
  if (!ofHere(run) || at?.system) return pythonCheck(await ask(run, [at?.file ?? "python3", "--version"], 5_000));
  if (!at) return pythonCheck({ ok: false, out: "", code: null });
  const value = pythonFiles(at.file).version;
  return value ? { id: "python3", state: "true", value, why: "Python 3 is on PATH. Its version was read from its files, and it was not started." }
    : { id: "python3", state: "unknown", value: "python3", why: `python3 is on PATH ${NOT_STARTED} Run python3 --version to see its version.` };
}
const NOT_STARTED = "outside the system's own folders, so rightnow doctor did not start it.";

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

export type VersionRead = { check: Omit<Check, "result">; engine?: Report["engine"] };

async function readEngineCheck(run: Run, preferred?: EngineName): Promise<VersionRead> {
  const late: EngineName[] = [], left: EngineName[] = [];
  const found = await readEngineFrom(run, preferred, late, undefined, left);
  const slow = preferred ? late[0] : ENGINES.find(n => late.includes(n)), skipped = ENGINES.find(n => left.includes(n));
  const check: VersionRead["check"] = found
    ? { id: "engine", state: "true", value: `${found.engine.name} ${found.engine.version}`, why: found.from === "package" ? `Read from the package that the ${found.engine.name} command on PATH loads, the command a kit's serve.sh runs. It was not started.`
      : found.from === "command" ? `Read from \`${found.engine.name} --version\` on PATH, the command a kit's serve.sh runs.` : "Read from the python3 on PATH. No command of its own on PATH says a version." }
    : slow ? { id: "engine", state: "unknown", value: slow, why: `The ${slow} command is on PATH but did not say its version in time. Install nothing for this. Run ${slow} --version to see it.` }
    : skipped ? { id: "engine", state: "unknown", value: skipped, why: `The ${skipped} command is on PATH ${NOT_STARTED} Its files do not say its version. Install nothing for this. Run ${skipped} --version to see it.` }
    : { id: "engine", state: "unknown", value: null, why: "Neither vllm nor sglang runs from PATH or imports with the python3 on PATH. A kit names the engine it needs. With permission, use detect to inspect a running endpoint." };
  return { engine: found?.engine ?? null, check };
}

/** A support report reads non-system versions from metadata alone. */
export async function doctorVersions(until: number, send: (reading: VersionRead) => void, systemOnly = false) {
  let engineLate = false, pythonLate = false;
  const run = systemOnly ? runLocal : runVersion;
  const engine = doctorReader(run, until, () => { engineLate = true; });
  const launcher = !systemOnly && versionCommand("python3");
  const metadataOnly = systemOnly || !!(launcher && typeof launcher !== "string");
  const python = doctorReader(metadataOnly ? runLocal : run, until, () => { pythonLate = true; });
  await Promise.all([
    readEngineCheck(engine).then(reading => {
      if (engineLate && !reading.engine) reading.check.why = "The engine version is not known. The check timed out.";
      send(reading);
    }),
    metadataOnly ? readPython(python).then(check => send({ check })) : ask(python, ["python3", "--version"], ENGINE_START_MS).then(reply => {
      const check = pythonCheck(reply);
      if (reply.timedOut) check.why = "The Python version is not known. python3 --version timed out.";
      send({ check });
    }),
  ]);
  return engineLate || pythonLate;
}

/** An unread host disk cannot substantiate the space a check would send. */
export function homeFreeBytes(): number {
  const { free_bytes } = diskSpace(statfsSync(homedir()));
  if (free_bytes === null) return NaN;
  const room = homeSpace(free_bytes, insideHere(), process.env);
  return room.windowsUnknown ? NaN : room.free;
}
function homeDriveBytes(): number {
  try { return homeFreeBytes(); } catch { return NaN; }
}

/**
 * The whole report. Its reads stand alone (the GPUs, the engine, systemd, the disk, Python), so they run at the same time: it
 * takes as long as the slowest one, not their sum.
 */
export async function doctor(run: Run | DisplayRead = runNamed, booted: () => boolean = systemdRunning, preferred?: EngineName,
  platform = process.platform, files: string | null = typeof run === "function" && ofHere(run) ? "" : null, word?: () => string | null, env: Readonly<Record<string, string | undefined>> = process.env): Promise<Report> {
  if (typeof run !== "function") return (await import("./setup.ts")).displayReport(run);
  const checks: Omit<Check, "result">[] = [];
  const linux = platform === "linux", inventory = looks.get(run) === runNamed || looks.get(run) === runLocal;
  const system = systemHere(platform, insideWindows() ? env : undefined), inside = insideHere(system);
  const [{ gpu, gpus: measured, available_mib, ...unread }, addressing, found, sd, df, python] = await Promise.all([
    readGpus(run, platform, files, word, true, inside),
    readAddressing(run, platform),
    inventory ? null : readEngineCheck(run, preferred),
    ask(run, ["systemctl", "--version"], 5_000),
    // Windows has no df: there the drive is read directly.
    platform === "win32" ? null : ask(run, ["df", "-Pk", homedir()], 5_000),
    // A named engine means a kit is inspecting its own runtime. Keep restarts and rollback unchanged.
    !inventory && linux && preferred === undefined ? readPython(run) : null,
  ]);
  if (gpu?.sm !== undefined && addressing) gpu.addressing_mode = addressing;
  const kits = linux || kitsOn(system.system, system.arch);
  checks.push({ id: "os", state: kits ? "true" : "false", value: platform, why: kits ? `${inside ? IN_WINDOWS : nameOf(linux ? "linux" : system.system)}.` : "Serving a kit needs Linux. Traces and status work here." });
  const gpus = measured, busy = gpus?.filter((g) => g.busy).map((g) => g.index) ?? [];
  const other = unread.other_gpus, allRead = gpus !== null && other?.gpus !== null;
  const inUse = busy.length + (other?.gpus?.filter(g => g.busy).length ?? 0);
  const closed = closedToday(system, gpu?.vendor), unheard = !!closed && notHeard(closed, system), said = !closed ? "" : unheard ? unheardSays(closed, system) : closed.says.join(" "), also = closed && !closed.reason.startsWith("root_") ? ` ${said}` : "";
  const setting = hidesGpus(gpu, env), ofRight = system.container ? ownCommand()?.gpuForDoctor(env, !!gpu) : null;
  const use = `${!gpus ? "" : busy.length ? ` In use (it may be serving): GPU ${busy.join(", ")}.` : " None is in use."}${inside ? ` ${WSL_USE}` : ""}${setting ? ` ${hidesSays(setting, gpu?.count, !!closed || gpu?.count === 1)}` : ""}` +
    (gpu && gpu.count > 1 && files !== null && sharedGpuFile(`${files}/dev`) ? ` ${ALL_GPUS}` : "") + (ofRight ? ` ${ofRight}` : "");
  const memory = `${gpu?.memory_gb ? `${gpu.memory_gb} GB ${gpu.shared ? "shared with the computer" : "each"}` : "Memory not known"}${gpu?.virtual ? ", a virtual chip" : gpu?.chip_word ? `, type ${gpu.chip_word}` : ""}`;
  const advice = gpu ? null : ofRight ? [ofRight] : unreadAdvice(unread, true, !!system.container, env.PATH, inside);
  // The setup worker joins the lending record to this check when it assembles the report.
  const lending = !inventory && !gpu && unread.gpu_driver?.state === "compute_unknown" && ownCommand()?.lendingForDoctor(env);
  checks.push(advice ? { id: "gpu", state: "false", value: null, why: !ofRight && lending && "run_id" in lending ? LOCAL_COMPUTE : advice.join(" ") }
    : !gpu ? { id: "gpu", state: "false", value: null, why: `${platform === "darwin" ? "No Apple chip was read on this Mac. Checks and orders work from it." : `No GPU was read${linux ? ", neither by its maker's tool nor in the files of its driver" : " by its maker's tool"}. ${anyMaker() ? "Check that its driver is installed and that its maker's own tool lists it." : "Check that its driver is installed. On Linux and Windows, check nvidia-smi, amd-smi or rocm-smi."}`} This kit check does not block a benchmark on a running endpoint.` }
    : unread.gpu_driver ? { id: "gpu", state: "true", value: gpu.mixed ? `${gpu.count} GPUs` : `${gpu.count}x ${gpu.name}`,
        why: driverSays(unread.gpu_driver, !!system.container).join(" ") }
    : other ? { id: "gpu", state: "true", value: `${gpu.count + other.gpu.count} GPUs`, why: [{ gpu, gpus }, other].map(r => {
      const active = r.gpus?.filter(g => g.busy).map(g => g.index);
      return `${r.gpu.vendor} (${r.gpu.count}) ${active === undefined ? "use not read" : active.length ? "in use on GPU " + active.join(", ") : "idle"}.`;
    }).join(" ") + also }
    : onMacChip({ os: platform, gpu }) ? { id: "gpu", state: "true", value: `${gpu.count}x ${gpu.name}`, why: `${memory}. ${said || MAC_TODAY}` }
    : gpu.mixed ? { id: "gpu", state: "true", value: `${gpu.count} GPUs`, why: `GPU types or memory differ. Check the GPUs selected for the kit.${use}${also}` }
    : { id: "gpu", state: "true", value: `${gpu.count}x ${gpu.name}`, why: `${memory}, driver ${gpu.driver}${gpu.runtime ? `, ${runtimeSays(gpu.vendor) ?? "runtime"} ${gpu.runtime}` : ""}${typeOf(gpu) ? `, type ${typeOf(gpu)}` : ""}.${use}${also}` });
  // A row of this release opened this Mac's own chip, so nothing speaks against it behind what was read.
  if (onMacChip({ os: platform, gpu }) && !said && !macToday()) checks.at(-1)!.why = `${memory}.`;
  const engine = found?.engine ?? null;
  // The display worker can finish even while the separate version worker is still running.
  if (inventory) for (const id of ["engine", "python3"]) checks.push({ id, state: "unknown", value: null, why: "This reading is not known." });
  if (found) checks.push(found.check);
  if (python) checks.push(python);
  const sdv = /systemd\s+([0-9]+)/.exec(sd.out)?.[1];
  const running = linux && booted();
  const service = "After verification and approval, use data.line from `rightnow kit serve KIT_DIR --model MODEL_DIR --json` with your process manager. RightNow checks the kit at each restart.";
  checks.push(
    running
      ? { id: "systemd", state: "true", value: sd.ok && sdv ? Number(sdv) : null, why: "systemd runs this machine. Serve can run without it. " + service }
      : { id: "systemd", state: "false", value: null, why: `systemd does not run this machine${sd.ok && sdv ? " (it is installed, as in most containers)" : ""}. Not needed to serve a kit. ${service}` },
  );
  const fields = df?.ok ? df.out.split(/\r?\n/)[1]?.trim().split(/\s+/) : undefined;
  // df reports KiB. Filesystem and host drive reads already report bytes.
  let free = df ? (checkedSpace(numberRead(fields?.[1]), numberRead(fields?.[3])).free_bytes ?? NaN) * 1024 : homeDriveBytes();
  let drive = "the home disk";
  if (inside && Number.isSafeInteger(free)) {
    const room = homeSpace(free, inside, env);
    if (room.windowsUnknown || room.windows) drive = WINDOWS_DRIVE;
    free = room.windowsUnknown ? NaN : room.free;
  }
  checks.push(Number.isSafeInteger(free)
    ? { id: "disk", state: free >= DISK_RULE_GB * GB ? "true" : "false", value: Math.floor(free / GB),
        why: `Free GB on ${drive} only, rounded down to whole GB. ${DISK_GUIDE}` }
    : { id: "disk", state: "unknown", value: null, why: `Could not read free space on ${drive}. ${DISK_GUIDE}` });
  const root = typeof process.getuid === "function" && process.getuid() === 0;
  checks.push({ id: "user", state: "true", value: root ? "root" : "not root", why: root ? ROOT_CHECK : "Not root." });
  // Then rightnow itself: the skill a coding agent reads, and what Bun reads before rightnow starts. Only when either has something to say.
  checks.push(...cliChecks());
  const graded = checks.map((c) => ({ ...c, result: gradeOf(c, allRead, inUse) }));
  const notice = gpu && gpuNotice(gpu);
  const list = gpu && (gpu.count > 1 || notice) ? gpuList(gpu) : undefined;
  return { os: platform, gpu, ...unread, ...(notice && { gpu_notice: notice }), ...(setting && { gpu_setting: setting }), engine, checks: graded, ...(closed && { own_run: { open: unheard ? null : false as const, reason: closed.reason, says: said } }), gpus, ...(available_mib !== undefined && { available_mib }), free_gpus: gpus ? gpus.filter((g) => !g.busy).map((g) => g.index) : null,
    ...(list && { gpu_list: list.map(g => ({ ...g, busy: gpus?.find(u => u.index === g.index)?.busy ?? null })) }) };
}

function clean(s: string): string {
  // Do not convert a clipped label or a joined word into another model name.
  const t = s.trim();
  return /^[A-Za-z0-9 ._()+-]{1,64}$/.test(t) ? t : "unknown";
}

function version(s: string | undefined): string | null {
  if (!s || typeof s !== "string") return null;
  const m = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/.exec(s.trim());
  return m ? m[0] : null;
}
