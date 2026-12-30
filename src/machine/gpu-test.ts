import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import type { Command } from "../commands.ts";
import { bool, only, str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { outsideProject } from "../core/programs.ts";
import { commandLine, event, fmt, nextLine, nextStep, type Io, type Next, type Result } from "../core/output.ts";
import { marks, rows } from "../core/style.ts";
import { BY_BUS, gpuEnv, markGone, processMark, visibleCards } from "../kit/local.ts";
import { STEP_MARK, stepMark, StepProcesses } from "../kit/started.ts";
import { readAddressing, readBeside, readGpus, runNamed, unreadAdvice, unreadData, type GpuUse, type Run } from "./doctor.ts";
import { toolsOfMac } from "./mac-tools.ts";
import { ANSWERS, LANGUAGES, type Row, type Tool } from "./gpu-languages.ts";

/**
 * `rightnow gpu-test`: can this chip do it, answered by the chip itself before anybody pays. For each language of
 * gpu-languages.ts it looks for the compiler or the framework, builds one tiny kernel, starts it on the accelerator and
 * compares every answer here. It says what was seen and nothing more: a language that computed on the processor, or that
 * does not say where it computed, is not right.
 *
 * Nothing is sent and nothing is installed. The programs run in a private folder that is taken away at the end, with a
 * closed list of environment names, each under a time limit, and everything they started ends with them. A kernel takes
 * milliseconds, so other programs on the GPU are no reason to refuse: the person hears how many there are. The process
 * around a kernel takes some hundreds of megabytes of the GPU's memory, so it stops where less than ROOM_MIB is free.
 */

type Env = Record<string, string | undefined>;

/**
 * What a compiler, a driver or a framework needs to find itself, and nothing else of this machine's environment: folders,
 * the choice of a GPU and the words of a language. No key, no token and no proxy is ever among them.
 */
export const PASSED: readonly string[] = [
  "PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "LC_CTYPE", "LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH", "XDG_RUNTIME_DIR",
  "CUDA_VISIBLE_DEVICES", "NVIDIA_VISIBLE_DEVICES", "HIP_VISIBLE_DEVICES", "ROCR_VISIBLE_DEVICES", "ONEAPI_DEVICE_SELECTOR", "ZE_AFFINITY_MASK",
  "CUDA_HOME", "CUDA_PATH", "ROCM_PATH", "HIP_PATH", "ONEAPI_ROOT", "VULKAN_SDK", "DEVELOPER_DIR", "SDKROOT", "VIRTUAL_ENV", "CONDA_PREFIX",
  "CPATH", "C_INCLUDE_PATH", "CPLUS_INCLUDE_PATH", "LIBRARY_PATH", "OCL_ICD_VENDORS", "OCL_ICD_FILENAMES", "VK_DRIVER_FILES", "VK_ICD_FILENAMES",
  // Windows starts no compiler without these.
  "SystemRoot", "SystemDrive", "WINDIR", "ComSpec", "PATHEXT", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
  "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "INCLUDE", "LIB", "LIBPATH", "VCINSTALLDIR", "VCToolsInstallDir", "VSINSTALLDIR", "WindowsSdkDir", "WindowsSDKVersion",
];
/** Where the test's programs put what they would keep: in the test's own folder, which is taken away. */
const KEPT_HERE = ["TMPDIR", "TMP", "TEMP", "XDG_CACHE_HOME", "CUDA_CACHE_PATH", "TRITON_CACHE_DIR", "ACPP_APPDB_DIR"] as const;
/** The GPUs in the order the GPU's own tool counts them, no memory taken ahead, and no usage report to a maker. */
const [order, byBus] = BY_BUS.CUDA_VISIBLE_DEVICES!;
const FIXED = { [order]: byBus, XLA_PYTHON_CLIENT_PREALLOCATE: "false", PYTHONDONTWRITEBYTECODE: "1", DO_NOT_TRACK: "1" } as const;

/** The person's own folders and the system's, which stay as they are said. */
const KEPT_AS_SAID: ReadonlySet<string> = new Set(["HOME", "XDG_RUNTIME_DIR", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "SystemRoot", "WINDIR", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"]);

/** A folder of the project that this is called in is in no name of it: a compiler and a driver look for more programs and libraries there. */
export function testEnv(env: Env, folder: string, mark: string, libs: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of PASSED) {
    if (typeof env[k] !== "string") continue;
    const all = env[k]!.split(delimiter), kept = KEPT_AS_SAID.has(k) ? all : all.filter(at => !isAbsolute(at) || outsideProject(at, { env }));
    if (kept.length) out[k] = kept.join(delimiter);
  }
  out.PATH = pathFolders(env).filter(at => outsideProject(at, { env })).join(delimiter);
  if (libs.length) out.LD_LIBRARY_PATH = [...libs, ...(out.LD_LIBRARY_PATH ? [out.LD_LIBRARY_PATH] : [])].join(delimiter);
  for (const k of KEPT_HERE) out[k] = folder;
  return { ...out, ...FIXED, [STEP_MARK]: mark };
}

/** The folders of PATH that name one place. A relative one would find a program in whatever folder this shell stands in. */
const pathFolders = (env: Env): string[] => (env.PATH ?? env.Path ?? "").split(delimiter).filter(isAbsolute);

const placeOf = (path: string, env: Env): string | null => {
  const m = /^\$([A-Z_]+)(.*)$/.exec(path);
  if (!m) return path;
  const at = env[m[1]!];
  return at && isAbsolute(at) ? join(at, m[2]!) : null;
};

/**
 * A tool of this machine by its whole path: the person's own compilers and Python too, wherever they keep them, and none of
 * the project that this is called in. `passed`: one is there and was not taken. For a Python that ends the look: its
 * packages are what is asked for, and another Python says nothing about them.
 */
function lookForTool(tool: Tool, env: Env, platform: string, exists: (path: string) => boolean): { file: string | null; passed: boolean } {
  let passed = false;
  const standIns = platform === "darwin" && !toolsOfMac(env, exists);
  const usual = (tool.folders ?? []).map(f => placeOf(f, env)).filter(f => f !== null), path = pathFolders(env);
  // Windows keeps stand-ins of its own for python in the folder of its store. A real one comes first.
  const ofStore = (f: string): boolean => /[\\/]Microsoft[\\/]WindowsApps[\\/]?$/i.test(f);
  for (const folders of [path.filter(f => !ofStore(f)), usual, path.filter(ofStore)]) {
    const all = folders.filter(f => !(standIns && resolve(f) === "/usr/bin")), taken = all.filter(f => outsideProject(f, { env }));
    const which = (name: string, some: readonly string[]): string | null => some.length ? Bun.which(name, { PATH: some.join(delimiter) }) : null;
    for (const name of tool.names) {
      const hit = which(name, taken);
      if (taken.length < all.length && which(name, all) !== hit) {
        passed = true;
        if (tool.packages) return { file: null, passed };
      }
      if (hit) return { file: hit, passed };
    }
  }
  return { file: null, passed };
}
export const findTool = (tool: Tool, env: Env, platform: string = process.platform, exists: (path: string) => boolean = existsSync): string | null => lookForTool(tool, env, platform, exists).file;

/** A language on this machine: the programs it was found by, or the names of what is missing. `passed`: those of them that lie in the project. */
interface Plan { row: Row; tools: string[]; root: string; missing: string[]; passed: string[] }

function planOf(row: Row, env: Env, platform: string): Plan {
  const looks = row.tools.map(t => lookForTool(t, env, platform, existsSync)), found = looks.map(l => l.file);
  const missing = row.tools.filter((_, i) => found[i] === null).map(t => t.names[0]!), passed = row.tools.filter((_, i) => found[i] === null && looks[i]!.passed).map(t => t.names[0]!);
  const root = row.header?.roots.map(r => placeOf(r, env)).find(r => r !== null && existsSync(join(r, row.header!.file)) && outsideProject(r, { env })) ?? "";
  if (row.header && root === "") missing.push(row.header.file.replace(/^include\//, ""));
  return { row, tools: found.map(f => f ?? ""), root, missing, passed };
}

/** A command of a row with this machine's paths in it. `at` is the test's folder. */
const fill = (words: readonly string[], plan: Plan, at: string): string[] => words.map(w =>
  w.replace("{out}", () => join(at, process.platform === "win32" ? "gpu_test.exe" : "gpu_test")).replace("{root}", () => plan.root).replace(/^\{(\d)\}$/, (_, i) => plan.tools[Number(i)]!));
/** Every command of a language, in the order they start. */
const commandsOf = (plan: Plan, at: string): string[][] => [...(plan.row.version ? [plan.row.version] : []), ...plan.row.build, plan.row.start].map(w => fill(w, plan, at));
/** What stands for the test's folder where a command is only shown: its name is made when the test starts. */
const FOLDER = "FOLDER";

export type LanguageState = "right" | "wrong_answers" | "does_not_start" | "does_not_build" | "no_device" | "processor" | "unnamed_device" | "left_alone" | "not_found";
type Why = "time_limit" | "call_limit" | "not_allowed" | "incomplete" | null;

export interface Language {
  id: string;
  language: string;
  state: LanguageState;
  why: Why;
  version: string | null;
  /** As the driver or the framework names it. */
  device: string | null;
  seconds: number | null;
  answers: number;
  wrong: number;
  /** A kernel was built from its source just now and gave every answer right. false with right: an operation that the framework brings along. */
  new_kernel: boolean;
  /** What is not here, for a language that was not found. */
  missing?: string[];
  /** What of it lies in the project that this was called in. It was not started. */
  in_project?: string[];
  /** What the tool reported, in our own words. */
  tool_said?: keyof typeof TOOL;
}

interface Ran { code: number | null; killed: boolean; late: boolean; refused: boolean; out: string; err: string; left: number[] }

const MOST = 1_000_000;
function readText(path: string): string {
  const fd = openSync(path, "r");
  try {
    const piece = Buffer.alloc(MOST);
    return piece.subarray(0, readSync(fd, piece, 0, MOST, 0)).toString("utf8");
  } finally { closeSync(fd); }
}

/** End a program and all it started that still shares its group. On Windows, its tree. */
async function endGroup(child: ChildProcess): Promise<void> {
  if (!child.pid) return;
  if (process.platform !== "win32") {
    try { process.kill(-child.pid, "SIGKILL"); } catch { /* none left */ }
  } else if (child.exitCode === null && child.signalCode === null) {
    const killer = spawn(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    await new Promise<void>(done => { killer.once("exit", () => done()); killer.once("error", () => { child.kill("SIGKILL"); done(); }); });
  }
}

/** Start one program in the test's folder and wait for its end. Nothing it started runs when this returns, or it is named. */
async function start(words: readonly string[], at: string, env: Record<string, string>, limitMs: number, stop: AbortSignal): Promise<Ran> {
  const files = [join(at, "out.txt"), join(at, "err.txt")] as const, fds = files.map(f => openSync(f, "w", 0o600));
  let code: number | null = null, late = false, refused = false, left: number[] = [];
  let child: ChildProcess | undefined, timer: ReturnType<typeof setTimeout> | undefined, watch: ReturnType<typeof setInterval> | undefined;
  const end = (): void => { if (child) void endGroup(child); };
  try {
    const own = child = spawn(words[0]!, words.slice(1), { cwd: at, env, stdio: ["ignore", fds[0]!, fds[1]!], detached: process.platform !== "win32", windowsHide: true });
    const ended = new Promise<number | null>((done, fail) => { own.once("exit", c => done(c)); own.once("error", fail); });
    const all = process.platform === "linux" && own.pid ? StepProcesses.of(own.pid, env[STEP_MARK]!) : null;
    if (all) watch = setInterval(() => all.look(), 1000);
    timer = setTimeout(() => { late = true; end(); }, limitMs);
    stop.addEventListener("abort", end, { once: true });
    if (stop.aborted) end();
    code = await ended;
    await endGroup(own);
    clearInterval(watch);
    if (all) left = await all.end(0, 1000);
  } catch {
    refused = true;
  } finally {
    clearTimeout(timer);
    clearInterval(watch);
    stop.removeEventListener("abort", end);
    for (const fd of fds) closeSync(fd);
  }
  return { code, killed: child?.signalCode === "SIGKILL" || code === 137, late, refused, out: readText(files[0]), err: readText(files[1]), left };
}

interface Said { absent: string | null; version: string | null; device: { kind: string; name: string } | "none" | null; building: boolean; answers: number[] }

/** The lines a row's program prints (gpu-languages.ts). Any other line is not read. */
function readSaid(out: string): Said {
  const said: Said = { absent: null, version: null, device: null, building: false, answers: [] };
  const lines = out.split(/\r?\n/), first = lines.indexOf("rightnow 1");
  if (first === -1) return said;
  for (const line of lines.slice(first + 1)) {
    const at = line.indexOf(" "), word = at === -1 ? line : line.slice(0, at), rest = at === -1 ? "" : line.slice(at + 1).trim();
    if (word === "y") said.answers.push(rest === "" ? NaN : Number(rest));
    else if (word === "absent") said.absent = shown(rest, 40);
    else if (word === "version") said.version = versionIn(rest);
    else if (word === "building" || word === "built") said.building = word === "building";
    else if (word === "device") {
      const [kind = "", ...name] = rest.split(" ");
      said.device = kind === "none" ? "none" : { kind, name: shown(name.join(" "), 64) };
    }
  }
  return said;
}

const versionIn = (text: string): string | null => /\d{1,5}(?:\.\d{1,8}){1,4}/.exec(text)?.[0] ?? null;
/** Text from a driver or a compiler as this CLI repeats it: plain characters, one line, cut. */
const shown = (text: string, most: number): string => text.replace(/[^\x20-\x7e]+/g, " ").replace(/ +/g, " ").trim().slice(0, most);

const TOOL = {
  no_target: "The compiler does not recognize the target",
  no_headers: "The compiler could not find a header file",
  no_space: "There was no space left on the disk",
  killed: "The program was killed",
  other: "The tool reported another error",
};

function toolReason(ran: Ran, build: boolean): Language["tool_said"] {
  if (ran.late || ran.refused) return undefined;
  const text = build ? ran.err + "\n" + ran.out : ran.err;
  if (ran.killed || /\b(?:killed|SIGKILL)\b/i.test(text)) return "killed";
  if (/\b(?:no space|disk (?:is )?full|disk quota exceeded|ENOSPC)\b/i.test(text)) return "no_space";
  if (/\b(?:unsupported|unknown|invalid|unrecognized|no such) (?:gpu )?(?:target|architecture|chip|processor)\b|\btarget .{1,80}not supported\b/i.test(text)) return "no_target";
  if (/\b(?:no headers?|missing headers?|headers? (?:file )?not found|cannot open include file|cannot find (?:a )?header)\b|\.(?:h|hpp|hxx|cuh)\b.{0,80}(?:not found|no such file)/i.test(text)) return "no_headers";
  return ran.code !== 0 || text.trim() ? "other" : undefined;
}

export interface Limits { version: number; build: number; start: number }
const LIMITS: Limits = { version: 20_000, build: 180_000, start: 180_000 };

interface Test { env: Env; folder: string; limits: Limits; until: number; stop: AbortSignal; left: number[] }

/** One language, from its version to its answers. `cut`: the call's own time ended it, never a limit of the test. */
async function testLanguage(plan: Plan, t: Test): Promise<Language & { cut: boolean }> {
  const { row } = plan, at = join(t.folder, row.id), began = performance.now();
  const r: Language & { cut: boolean } = { id: row.id, language: row.language, state: "not_found", why: null, version: null, device: null, seconds: null, answers: 0, wrong: 0, new_kernel: false, cut: false };
  mkdirSync(at, { mode: 0o700 });
  for (const [name, text] of Object.entries(row.files)) writeFileSync(join(at, name), text, { mode: 0o600 });
  const libs = row.libs ? [join(dirname(plan.tools[0]!), "..", "lib")].filter(existsSync) : [];
  const env = testEnv(t.env, at, stepMark(), libs);
  const go = async (words: readonly string[], limit: number): Promise<Ran> => {
    const room = Math.max(0, t.until - performance.now()), ran = await start(fill(words, plan, at), at, env, Math.min(limit, room), t.stop);
    if (t.stop.aborted) throw stopped();
    t.left.push(...ran.left);
    r.cut = ran.late && room < limit;
    return ran;
  };
  const end = (state: LanguageState, ran?: Ran): typeof r => {
    r.state = state;
    r.seconds = Math.round((performance.now() - began) / 100) / 10;
    if (ran && state !== "right") {
      r.why = r.cut ? "call_limit" : ran.late ? "time_limit" : ran.refused ? "not_allowed" : r.why;
      const reason = toolReason(ran, state === "does_not_build");
      if (reason) r.tool_said = reason;
    }
    return r;
  };
  if (row.version) {
    const v = await go(row.version, t.limits.version);
    r.version = versionIn(v.out + "\n" + v.err);
    if (r.cut) return end("does_not_start", v);
  }
  for (const words of row.build) {
    const built = await go(words, t.limits.build);
    if (built.code !== 0) return end("does_not_build", built);
  }
  const ran = await go(row.start, t.limits.start), said = readSaid(ran.out);
  r.version = said.version ?? r.version;
  if (said.absent !== null) { r.missing = [said.absent]; return end("not_found"); }
  if (said.device === "none") return end("no_device");
  r.device = said.device?.name || null;
  if (ran.code !== 0 || said.answers.length !== ANSWERS) {
    if (ran.code === 0) r.why = "incomplete";
    return end(said.building ? "does_not_build" : "does_not_start", ran);
  }
  r.answers = said.answers.length;
  r.wrong = said.answers.filter((y, x) => y !== 2 * x + 1).length;
  const kind = said.device?.kind;
  if (kind === "cpu") return end("processor");
  if (kind !== "gpu" && kind !== "accelerator") return end("unnamed_device");
  if (r.wrong > 0) return end("wrong_answers");
  r.new_kernel = row.readyMade !== true;
  return end("right");
}

const stopped = (): CliError => new CliError("call_cancelled", "Stopped the test before it finished.", "stopped",
  "What it had started was ended, and its folder was taken away. Nothing was sent. Run it again when nothing will stop it.", { retry: false });

/**
 * With less than this free on the GPU nothing is started: a server there could ask for memory a second later and get none.
 * Not a kernel's need but that of the whole process around it, a framework's too. Twice the most that a row was seen to
 * take, and never under 2,048.
 */
const ROOM_MIB = 2048, ROOM = `${fmt(ROOM_MIB)} MB`;

/** `says` holds no name: an agent repeats it word for word, and anybody on this machine can name a program. */
interface Use { others: boolean | null; count: number | null; programs: string[]; free_memory_mib: number | null; says: string }
interface Site { gpu: Awaited<ReturnType<typeof readGpus>>["gpu"]; /** Where none was read and something here says why: the sentence and the step, and the same in closed words. */ unread: [string, string] | null; said: object; use: Use; full: boolean; /** The first GPU is full, and only a choice in this shell leads past it. */ firstFull: boolean; other: string | null }

/** This machine's GPU, and what else is on the one that the test will take: the first that this shell shows a program. */
async function readSite(run: Run, env: Env, platform: string): Promise<Site> {
  const [machine, addressing] = await Promise.all([readGpus(run, platform, undefined, undefined, true), readAddressing(run, platform)]), beside = await readBeside(machine.gpu, run);
  if (machine.gpu?.vendor === "nvidia" && addressing) machine.gpu.addressing_mode = addressing;
  const all = [...machine.gpus ?? []].sort((a, b) => a.index - b.index), { name, chosen, unmapped } = visibleCards(machine, gpuEnv(machine, env));
  // Its memory can be read where its use was not. -1: this shell chose one that was not read.
  const first = all[0]?.index ?? Math.min(...beside.keys()), index = unmapped ? -1 : chosen ? chosen.cards[0]?.index ?? -1 : first;
  const card: GpuUse | undefined = all.find(g => g.index === index), own = beside.get(index);
  const isFull = (at: number): boolean => (beside.get(at)?.free_mib ?? ROOM_MIB) < ROOM_MIB;
  const programs = own?.programs ?? [], count = own?.count ?? 0, others = card?.busy || count > 0 ? true : card ? false : null;
  const says = others === null ? "Whether other programs use this GPU could not be read."
    : !others ? "No other program was seen on this GPU."
    : `${count === 0 ? "Other programs use" : count === 1 ? "1 other program uses" : `${fmt(count)} other programs use`} this GPU. This test adds a few milliseconds of work beside ${count === 1 ? "it" : "them"}.`;
  const free = chosen ? undefined : all.find(g => (beside.get(g.index)?.free_mib ?? 0) >= ROOM_MIB);
  return { gpu: machine.gpu, unread: machine.gpu ? null : unreadAdvice(machine), said: machine.gpu ? {} : unreadData(machine), use: { others, count: own?.count ?? null, programs, free_memory_mib: own?.free_mib ?? null, says }, full: isFull(index),
    firstFull: chosen !== null && isFull(first), other: free ? `${name}=${free.index}` : null };
}

/** The same for a person in their own terminal, who also reads the names. In a pipe or an agent's shell they stay in data. */
const useText = (use: Use, terminal: boolean | undefined): string => {
  const more = use.programs.length - 4;
  return terminal !== true || use.programs.length === 0 ? use.says : `${use.says} On it: ${more > 0 ? `${use.programs.slice(0, 4).join(", ")} and ${more} more` : list(use.programs)}.`;
};

const noRoom = (site: Site, again: Next): CliError => new CliError("gpu_busy", `Less than ${ROOM} of this GPU's memory is free, so no kernel was started.`, "machine",
  `Nothing was started. ${site.other ? `Test another GPU: ${site.other} ${nextLine(again, true)}` : "Run the same command again when more is free. Only the person stops what runs there."}`,
  { data: { gpu_use: site.use } });

const PLACE = "rightnow-gpu-test-", OWNER = "owner", DAY_MS = 86_400_000;
/**
 * Take away what a test left here whose command was killed outright: only where that command has ended. Where a process
 * number says nothing about that (kit/local.ts processMark), a folder is left behind once it is a day old.
 */
function sweepPlaces(): void {
  let all: string[];
  try { all = readdirSync(tmpdir()).filter(n => n.startsWith(PLACE)).map(n => join(tmpdir(), n)); } catch { return; }
  for (const place of all) {
    try {
      const s = lstatSync(place);
      if (!s.isDirectory() || (process.getuid && s.uid !== process.getuid())) continue;
      let mark = "";
      try { mark = readFileSync(join(place, OWNER), "utf8"); } catch { /* killed before it was written */ }
      if (mark === "" ? Date.now() - s.mtimeMs > DAY_MS : markGone(mark)) rmSync(place, { recursive: true, force: true });
    } catch { /* gone, or still held by a program */ }
  }
}

const list = (names: readonly string[]): string => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** What lies in the project and was not started, and how the person has it tested. */
function passedText(plans: readonly Plan[]): string | null {
  const names = [...new Set(plans.flatMap(p => p.passed))], one = names.length === 1;
  return names.length ? `${list(names)} ${one ? "lies" : "lie"} in the project that you are in, so this test does not start ${one ? "it" : "them"}. To test with ${one ? "it" : "them"}, run the same command from a folder outside this project.` : null;
}

const NO_GPU_READ = "No GPU was read here. If this computer has one, check its driver, then test again.";
/** On Windows the compilers of the chips' makers build with Microsoft's own. */
const HOST = "On Windows they need Microsoft's C++ compiler too, and this shell finds no cl.exe. Install Visual Studio Build Tools with its C++ part, open its developer prompt and run this test there.";

/** What the whole test says of this chip, from what was seen here and nothing else. `noHost`: Windows, and no compiler of Microsoft's on the path. */
function verdict(all: readonly Language[], left: readonly Row[], noHost: boolean, site: Pick<Site, "gpu" | "unread">, passed: string | null): { chip: "new_kernels" | "ready_made_only" | "none"; says: string } {
  const right = all.filter(l => l.state === "right"), unbuilt = all.filter(l => l.state === "does_not_build"), own = right.filter(l => l.new_kernel), wrong = all.filter(l => l.state === "wrong_answers");
  const names = (some: readonly { language: string }[]): string => list(some.map(l => l.language));
  const chip = own.length ? "new_kernels" : right.length ? "ready_made_only" : "none";
  const says = [
    own.length ? `This chip runs new kernels written in ${names(own)}: ${own.length === 1 ? "one was" : "one in each was"} built here just now, and every answer was right.`
      : right.length ? `This chip computes with ${names(right)}, but no new kernel ran on it here.`
      : all.some(l => l.state !== "not_found") ? "No kernel ran on this chip here with every answer right. Each language says why."
      : "No language for a GPU was found here.",
    ...(wrong.length ? [`Do not rely on ${names(wrong)} here: answers were wrong.`] : []),
    ...(left.length ? [`Not tested yet: ${names(left)}.`] : own.length ? [] : unbuilt.length ? [`${names(unbuilt)} ${unbuilt.length === 1 ? "is" : "are"} here and could not build a kernel.`, ...(!site.gpu ? [site.unread?.join(" ") ?? NO_GPU_READ] : noHost ? [HOST] : [])]
      : site.unread ? [site.unread.join(" ")]
      : passed ? []
      : !site.gpu ? [NO_GPU_READ]
      : ["Before another test, install the compiler of the chip's maker."]),
    ...(own.length ? ["That is what an optimization needs from a chip. It says nothing about how much faster a model gets."] : []),
    ...(passed ? [passed] : []),
    // The languages reach the chip without its maker's tool. A check and a run do not.
    ...(own.length && site.unread ? [`A check and a run read the GPU by its maker's tool, and that named none. ${site.unread.join(" ")}`] : []),
  ].join(" ");
  return { chip, says };
}

const WHY: Record<Exclude<Why, null>, string> = {
  time_limit: "it ran past its time limit", call_limit: "one tool call was too short for it. Test it in a shell",
  not_allowed: "this system did not let the program start. TMPDIR can name a folder where programs may run", incomplete: "it ended without all its answers",
};
function languageText(l: Language): string {
  const by = [l.version, l.seconds === null ? null : `${l.seconds} s`].filter(Boolean).join(", "), on = l.device ? ` on ${l.device}` : "";
  const what: Record<LanguageState, string> = {
    right: `right${on}, ${fmt(l.answers)} answers${l.new_kernel ? "" : " of the framework's own operation, no new kernel"}`,
    wrong_answers: `wrong${on}, ${fmt(l.wrong)} of ${fmt(l.answers)} answers`,
    does_not_start: "builds, but does not run to its end", does_not_build: "found, but does not build",
    no_device: "found, but it sees no GPU here", processor: "computed on the processor, not on the GPU",
    unnamed_device: "computed, but did not say on which device", left_alone: `not started. The GPU it would take has less than ${ROOM} free`,
    not_found: `not found${l.missing ? ` (${l.missing.join(", ")})` : ""}`,
  };
  const more = l.why ? WHY[l.why] : null;
  return [what[l.state] + (by ? ` (${by})` : ""), more, l.tool_said && TOOL[l.tool_said]].filter(Boolean).join(". ");
}

function planText(plans: readonly Plan[]): string[] {
  const here = plans.filter(p => !p.missing.length), gone = plans.filter(p => p.missing.length);
  return [
    ...here.flatMap(p => [`  ${p.row.language}`, ...commandsOf(p, FOLDER).map(c => `    ${commandLine(c)}`)]),
    ...(gone.length ? [`  Not found here: ${list(gone.map(p => p.row.language))}.`] : []),
    ...[passedText(plans)].filter(t => t !== null).map(t => `  ${t}`),
    `  ${FOLDER} is a private folder that is taken away at the end. Nothing is sent and nothing is installed.`,
  ];
}

/** What an agent asks the person, word for word: what will run, the memory it can take, and how many programs are there already. */
function question(here: readonly Plan[], use: Use): string {
  const built = here.filter(p => p.row.build.length).map(p => p.row.language), frames = here.filter(p => !p.row.build.length).map(p => p.row.language);
  const names = [...(built.length ? [list(built)] : []), ...(frames.length ? [`${built.length ? "and " : ""}${list(frames)} if Python has ${frames.length === 1 ? "it" : "them"}`] : [])].join(", ");
  return `May I test what this computer's GPU can do? The test builds and starts one tiny program in each GPU language it finds here (${names}). It computes on the GPU, and the answers are compared. For some seconds it uses some of the GPU's memory, so it starts only where ${ROOM} is free. Nothing is sent and nothing is installed. ${use.says}`;
}

/** What a test hands in: made-up languages, what the GPU's tools answer, shorter limits. */
export interface GpuTestDeps { languages?: readonly Row[]; env?: Env; platform?: string; limits?: Partial<Limits>; read?: Run }

export async function runGpuTest(p: Parsed, io: Io, d: GpuTestDeps = {}): Promise<Result> {
  only(p, ["dry-run", "only"]);
  const env = d.env ?? process.env, platform = d.platform ?? process.platform;
  const known = (d.languages ?? LANGUAGES).filter(r => r.on.includes(platform)), asked = str(p, "only")?.split(",").map(s => s.trim());
  if (asked?.some(id => !known.some(r => r.id === id))) throw usage("--only names a language that this system has no test for.", `Choose from ${known.map(r => r.id).join(",")}.`);
  const wanted = known.filter(r => !asked || asked.includes(r.id)), plans = wanted.map(r => planOf(r, env, platform));
  const again = (more: Record<string, string | true | undefined> = {}): Next => nextStep(["gpu-test"], null, { only: asked?.join(","), ...more });
  const began = performance.now(), here = plans.filter(q => !q.missing.length), site = await readSite(d.read ?? runNamed, env, platform);
  if (here.length && site.full) throw noRoom(site, again());

  if (bool(p, "dry-run")) {
    const languages = plans.map(q => ({ id: q.row.id, language: q.row.language,
      // A framework is known to be there only once its Python has started.
      state: q.missing.length ? "not_found" : q.row.build.length ? "found" : "known_at_start", ...(q.missing.length ? { missing: q.missing } : {}), ...(q.passed.length ? { in_project: q.passed } : {}),
      commands: q.missing.length ? [] : commandsOf(q, FOLDER) }));
    return { command: "gpu-test", data: { schema: "rightnow-gpu-test.v1", dry_run: true, started: false, ...site.said, gpu_use: site.use, languages, ...(here.length ? { ask: question(here, site.use) } : {}) },
      text: ["Nothing was started. The GPU was only read. The test would start, one after the other:", ...planText(plans), useText(site.use, io.tty?.out)].join("\n"),
      ...(here.length ? { next: [again()], ifYes: again() } : {}) };
  }

  const none = (row: Row, state: LanguageState, missing?: string[], passed: string[] = []): Language =>
    ({ id: row.id, language: row.language, state, why: null, version: null, device: null, seconds: null, answers: 0, wrong: 0, new_kernel: false, ...(missing ? { missing } : {}), ...(passed.length ? { in_project: passed } : {}) });
  if (!io.json && here.length) io.err(["This starts, one after the other, on this machine:", ...planText(plans), useText(site.use, io.tty?.err)].join("\n"));
  const all: Language[] = plans.filter(q => q.missing.length).map(q => none(q.row, "not_found", q.missing, q.passed));
  let later: Row[] = [];
  const running: number[] = [];
  if (here.length) {
    sweepPlaces();
    const stop = new AbortController(), press = (): void => stop.abort();
    // The MCP server keeps the process's own signals: there a cancelled call is the stop.
    const signals = io.entry === "mcp" ? [] : (["SIGINT", "SIGTERM", "SIGHUP"] as const);
    for (const s of signals) process.on(s, press);
    io.signal?.addEventListener("abort", press, { once: true });
    if (io.signal?.aborted) press();
    let folder: string | undefined;
    try {
      folder = mkdtempSync(join(tmpdir(), PLACE));
      writeFileSync(join(folder, OWNER), processMark() ?? "", { mode: 0o600 });
      // One tool call waits only so long. What does not fit into this one is named, and the next call takes it.
      const until = io.waitCapS === undefined ? Infinity : began + io.waitCapS * 1000 - 3000;
      let tested = 0;
      for (const [i, plan] of here.entries()) {
        if (stop.signal.aborted) throw stopped();
        if (site.firstFull && !plan.row.picks.some(name => env[name] !== undefined)) { all.push(none(plan.row, "left_alone")); continue; }
        if (tested > 0 && until - performance.now() < (until - began) / 2) { later = here.slice(i).map(q => q.row); break; }
        event(io, { event: "started", step: "gpu-test", language: plan.row.id });
        const { cut, ...result } = await testLanguage(plan, { env, folder, limits: { ...LIMITS, ...d.limits }, until, stop: stop.signal, left: running });
        if (cut && tested > 0) { later = here.slice(i).map(q => q.row); break; }
        tested++;
        all.push(result);
        if (!io.json) io.err(`${result.state === "right" ? marks().done : marks().failed} ${result.language}: ${languageText(result)}`);
      }
    } finally {
      for (const s of signals) process.off(s, press);
      io.signal?.removeEventListener("abort", press);
      if (folder) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
  const order = (l: Language): number => wanted.findIndex(r => r.id === l.id);
  all.sort((a, b) => order(a) - order(b));
  const { chip, says } = verdict(all, later, platform === "win32" && findTool({ names: ["cl"] }, env, platform) === null, site, passedText(plans)), { gpu, use } = site;
  const data = { schema: "rightnow-gpu-test.v1", dry_run: false, chip, says, gpu: gpu && { vendor: gpu.vendor, name: gpu.name, count: gpu.count, memory_gb: gpu.memory_gb, ...(gpu.addressing_mode && { addressing_mode: gpu.addressing_mode }) }, ...site.said, gpu_use: use,
    languages: all, left: later.map(r => r.id), ...(running.length ? { still_running: running } : {}) };
  const seen = all.filter(l => l.state !== "not_found"), gone = all.filter(l => l.state === "not_found");
  return { command: "gpu-test", data, ...(later.length ? { next: [again({ only: later.map(r => r.id).join(",") })] } : {}),
    text: [`${chip === "new_kernels" ? marks().done : marks().wait} ${says}`,
      ...rows([["GPU", gpu ? `${gpu.count}x ${gpu.name}` : "not read by its maker's tool"], ["GPU use", useText(use, io.tty?.out)], ...seen.map(l => [l.language, languageText(l)] as const), ["not found", gone.map(l => l.language).join(", ")]]),
      ...(running.length ? [`Still running: ${running.join(", ")}. To end them: kill -9 ${running.join(" ")}`] : [])].join("\n") };
}

export const GPU_TEST_COMMAND: Command = {
  words: ["gpu-test"],
  summary: `Test this machine's GPU or accelerator. Build and run one tiny kernel per GPU language. Compare ${fmt(ANSWERS)} answers. Ask before running compilers or programs. --dry-run reads the GPU as rightnow doctor does. It lists commands and gives data.ask. Ask it word for word. Sends nothing and installs nothing. data.gpu_use lists other programs and counts them. They keep running. Stops below ${ROOM} free GPU memory. Report data.says without promising a gain. See data.languages for each state. Results include right, wrong_answers, does_not_start, does_not_build and no_device. Other states are processor (CPU), unnamed_device, left_alone and not_found.`,
  params: [
    { name: "dry-run", type: "boolean", description: "Show planned commands and current GPU use. Start nothing." },
    { name: "only", type: "string", description: `Only these languages, comma separated: ${LANGUAGES.map(r => r.id).join(", ")}.` },
  ],
  booleans: ["dry-run"],
  readOnly: false,
  changesMachine: true,
  run: (p, io) => runGpuTest(p, io),
};
