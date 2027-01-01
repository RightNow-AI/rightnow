import { accessSync, constants, statfsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import { usage } from "../core/errors.ts";
import { hfLine } from "../core/packages.ts";
import { HF_ELSEWHERE, type HfStart } from "../hf-line.ts";
import { fitHint, fmt } from "../core/output.ts";
import { GB } from "../core/size.ts";
import { marks, rows } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import { skillNewer, SKILL_DIFF } from "../setup/agent.ts";
import { freeBytes, hfLocal, hfRoots, type HfLocal, type HfRootFrom, type StatFs } from "./hf.ts";
import { hostFree } from "../own/road.ts";
import { IN_WINDOWS, insideHere, macToday, systemHere, WINDOWS_DRIVE, WSL_UNREAD, WSL_USE } from "../own/able.ts";
import { DISK_GUIDE, DISK_RULE_GB, generalGpuAdvice, gpuNamed, hidesSays, onMacChip, type Check, type Report } from "./doctor.ts";

/**
 * `rightnow doctor --for <org/name>`: is this machine ready to run a kit of that model, read here alone. No network:
 * the weights are looked for in the Hugging Face cache on this disk, never on the hub. The answer is a closed word
 * (ready, fix_first) and, when not ready, the one thing to fix first.
 */

type Env = Record<string, string | undefined>;

export { DISK_RULE_GB };

export const VERDICTS = ["ready", "fix_first"] as const;
export type ReadyVerdict = (typeof VERDICTS)[number];

/** What to fix first, in the order it is fixed: each one only once the ones before it hold. */
export const FIXES = ["not_linux", "no_gpu", "weights_missing", "weights_incomplete", "no_python", "no_runtime", "kit_not_writable", "disk_low", "no_free_gpu"] as const;
export type Fix = (typeof FIXES)[number];

export interface ReadyFor {
  model: string;
  verdict: ReadyVerdict;
  /** The one thing to fix first, null when ready. */
  fix_first: Fix | null;
  /** That thing as one plain sentence for a person, null when ready. */
  say: string | null;
  /** Where the model's weights are what to fix: the line that gets them here, and what helps where hf is not here yet. */
  download_line?: string;
  download_help?: string;
  weights: {
    found: boolean;
    /** Which cache folder holds it, by the variable that names it ("default": ~/.cache/huggingface/hub). */
    cache: HfRootFrom | null;
    revision: string | null;
    config: boolean;
    safetensors: number;
    missing_shards: number;
    dangling: number;
    incomplete: boolean;
    gb: number;
  };
  /** ok refers to the rough guide. No kit bytes are known until the actual pull. */
  disk: { rule_gb: number; cache_free_gb: number | null; home_free_gb: number | null; ok: boolean | null;
    kit_free_gb?: number | null; kit_free_bytes?: number | null };
  gpus: { name: string | null; count: number; free: number | null };
  engine: { name: string; version: string } | null;
  /** Only where engine is null: the engine whose command is on PATH and did not say its version in time. */
  engine_unread?: string;
  /** The files alone do not say whether the person uses an engine or their own Python. */
  called_by: "engine" | "not_known";
  /** Only where that is not known: the library in the python3 on PATH that the model's config.json was written with, or null. */
  library?: { name: string; version: string } | null;
  /** When the library's presence could not be confirmed, including a timed out reading. */
  library_unread?: string;
  /** Only where both are possible and this machine has the library alone: both ways, in plain words. */
  ways?: string;
}

export interface ReadyDeps {
  /** The bounded local look has already read these. Do not open those disks again. */
  observed?: { weights: HfLocal; indexed: boolean; partial: boolean; disk: { cache: number | null; home: number | null; kit: number | null; kitWritable?: boolean | null } };
  revision?: string;
  env?: Env;
  /** Tests only: the free space of a folder's disk. */
  statfs?: StatFs;
  home?: string;
  kitDir?: string;
  /** The library that the model's config.json names, as the python3 on PATH has it. */
  library?: { name: string; version: string } | null;
  /** The name of that library, where nobody knows whether that Python has it. */
  library_unread?: string;
  /** How this computer starts Hugging Face's command. Null means the reading did not finish. */
  hf?: HfStart | null;
}

/** Only inspect a folder the person named. Do not walk its contents or return its name. */
export function kitDestination(path: string, directory = () => statSync(path).isDirectory()): string {
  const absolute = process.platform === "win32" ? /^[A-Za-z]:[\\/]/.test(path) : isAbsolute(path);
  if (absolute && !/^[\\/]{2}/.test(path) && !/[\x00-\x1f\x7f]/.test(path)) {
    try {
      if (directory()) return path;
    } catch { /* Do not include the local path in errors. */ }
  }
  throw usage("--kit-dir needs the absolute path of an existing local folder.");
}

const gb = (bytes: number | null) => (bytes === null ? null : Math.round((bytes / GB) * 10) / 10);
// Keep zero for a full disk, even below display precision. Never round up to the guide.
function freeGb(bytes: number | null): number | null {
  if (bytes === null) return null;
  const value = bytes / GB;
  return value < 0.1 ? value : Math.floor(value * 10) / 10;
}

const SEE_GPU = "Follow the GPU check above.";
function sayFor(fix: Fix, id: string, hf: HfStart, revision?: string): string {
  switch (fix) {
    case "not_linux":
      return "Run this on the Linux machine with the GPUs. A kit runs only there.";
    case "no_gpu":
      return "No NVIDIA or AMD GPU was read here. Check that nvidia-smi, amd-smi or rocm-smi runs on this machine.";
    case "weights_missing":
      return `The weights of ${id} are not in the Hugging Face cache on this machine. Download them here first with ${hfLine(id, revision, hf.start)}`;
    case "weights_incomplete":
      return `The weights of ${id} in the Hugging Face cache are not complete. Run the same download again to finish them.`;
    case "no_python":
      return "Kit warm and verify need Python 3. Check that python3 --version runs in the kit environment.";
    case "no_runtime":
      return `Nothing that calls ${id} was found here. If vllm or sglang serves it for you, install the engine and version the run's order names. If your own Python calls it, activate the environment that does: a kit for that needs no serving engine.`;
    case "kit_not_writable":
      return "Choose a kit folder you can write to.";
    case "disk_low":
      return "A checked disk reports no free space. Check the drives for your kit and model.";
    case "no_free_gpu":
      return "Every GPU here is in use. Free the GPUs a kit step needs, then run this again.";
  }
}

/** Is this machine ready for the model `id` (checked by the caller as a Hugging Face id), from `r` (doctor's report)? */
function localDisks(r: Report, d: ReadyDeps, w: HfLocal) {
  const env = d.env ?? process.env;
  const statfs = d.statfs ?? ((p: string) => statfsSync(p));
  const cacheFolder = hfRoots(env).find((x) => x.from === w.from)?.path ?? hfRoots(env)[0]!.path;
  const inside = insideHere(systemHere(r.os, env));
  const host = inside ? hostFree(env) : undefined;
  const room = (path: string, exact = false) => {
    const bytes = freeBytes(path, statfs, exact);
    return host === undefined || bytes === null ? bytes : host === null ? null : Math.min(bytes, host);
  };
  const cache = room(cacheFolder);
  const home = room(d.home ?? homedir());
  let kitWritable = true;
  if (d.kitDir !== undefined) {
    try { accessSync(d.kitDir, constants.W_OK | constants.X_OK); } catch { kitWritable = false; }
  }
  return { cache, home, kit: d.kitDir === undefined ? null : room(d.kitDir, true), kitWritable };
}

export function readyFor(id: string, r: Report, d: ReadyDeps = {}): ReadyFor {
  const w = d.observed?.weights ?? hfLocal(id, d.env ?? process.env, undefined, d.revision);
  const { cache, home, kit: destination, kitWritable } = d.observed?.disk ?? localDisks(r, d, w);
  const kit = d.kitDir === undefined ? undefined : destination;
  const disks = kit === undefined ? [cache, home] : [cache, home, kit];
  const low = disks.some(bytes => bytes !== null && bytes < DISK_RULE_GB * GB);
  // A network folder is not tried here, so its right to write stays unknown. Only a folder that refuses is in the way.
  const blocked = kitWritable === false;
  const diskOk = low || blocked ? false : (kit !== undefined && kitWritable !== true) || disks.includes(null) ? null : true;
  const fixes: Fix[] = [];
  // doctor's own check says whether a kit can be for this system, and Linux is one without it.
  if (r.os !== "linux" && !r.checks.some(c => c.id === "os" && c.state === "true")) fixes.push("not_linux");
  if (!r.gpu) fixes.push("no_gpu");
  const files = w.safetensors > 0 || d.observed?.indexed;
  if (d.observed?.partial) fixes.push("weights_incomplete");
  else if (!w.found || (!w.config && !files)) fixes.push("weights_missing");
  else if (!w.config || !files || w.missing_shards > 0 || w.dangling > 0 || w.incomplete) fixes.push("weights_incomplete");
  // One that is there and was not started is no missing Python either.
  if (r.os === "linux" && !r.checks.some(c => c.id === "python3" && (c.state === "true" || (c.state === "unknown" && typeof c.value === "string")))) fixes.push("no_python");
  const library = d.library ?? null, unread = library === null && !r.engine ? d.library_unread : undefined;
  // A command that is there and did not say its version, in time or at all, is no missing engine.
  const slow = r.checks.find(c => c.id === "engine" && c.state === "unknown" && typeof c.value === "string")?.value as string | undefined;
  // Nor is a library that nobody could read a missing one.
  if (!r.engine && !slow && !library && !unread) fixes.push("no_runtime");
  // A guide cannot establish an archive's size. Pull checks the remaining download and unpack bytes.
  if (blocked) fixes.push("kit_not_writable");
  if (disks.includes(0)) fixes.push("disk_low");
  const other = r.other_gpus;
  const free = !Array.isArray(r.free_gpus) || other?.gpus === null ? null : r.free_gpus.length + (other?.gpus?.filter(g => !g.busy).length ?? 0);
  if (r.gpu && free === 0) fixes.push("no_free_gpu");
  const fix = fixes[0] ?? null, hf = d.hf ?? HF_ELSEWHERE, gets = fix === "weights_missing" || (fix === "weights_incomplete" && !d.observed?.partial);
  return {
    model: id,
    verdict: fix ? "fix_first" : "ready",
    fix_first: fix,
    say: gets && d.hf === null ? "The model files are missing or incomplete. The download command is not known."
      : fix === "weights_incomplete" && d.observed?.partial ? "Some model files could not be checked. Check the local snapshot and its index."
      : fix === "no_gpu" && (d.observed || r.gpu_without_driver || r.gpu_driver || (r.gpu_tool && r.gpu_tool.state !== "no_answer") || insideHere(systemHere(r.os, d.env))) ? SEE_GPU : fix ? sayFor(fix, id, hf, d.revision) : null,
    ...(gets && (d.hf === null ? { download_help: "The download command is not known." }
      : { download_line: hfLine(id, d.revision, hf.start), ...(hf.help !== null && { download_help: hf.help }) })),
    weights: { found: w.found, cache: w.from, revision: w.revision, config: w.config, safetensors: w.safetensors, missing_shards: w.missing_shards, dangling: w.dangling, incomplete: w.incomplete, gb: gb(w.bytes) ?? 0 },
    disk: { rule_gb: DISK_RULE_GB, cache_free_gb: freeGb(cache), home_free_gb: freeGb(home), ok: diskOk,
      ...(kit !== undefined && { kit_free_gb: freeGb(kit), kit_free_bytes: kit }) },
    gpus: { name: other ? "mixed" : r.gpu?.name ?? null, count: (r.gpu?.count ?? 0) + (other?.gpu.count ?? 0), free },
    engine: r.engine ? { name: r.engine.name, version: r.engine.version } : null,
    called_by: "not_known", ...(slow !== undefined && { engine_unread: slow }), library, ...(unread !== undefined && { library_unread: unread }),
    ...(library && !r.engine && { ways: `The python3 here has ${library.name}, so your own code can call the model, and a kit for that needs no serving engine. If vllm or sglang serves it for you, install the engine and version the run's order names first.` }),
    ...(unread !== undefined && { ways: (d.observed ? `Whether python3 has ${unread} is not known.`
      : `rightnow doctor did not start the python3 here, and its files do not say whether it has ${unread}.`) +
      ` To see it: python3 -m pip show ${unread}. With it your own code can call the model, and a kit for that needs no serving engine.` }),
  };
}

/** A count and its word: "1 file", "5 files". */
const counted = (n: number, word: string): string => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;

/**
 * Free gigabytes as a person reads them, always rounded down, so a disk under the rule never reads as meeting it
 * (49.6 GB reads "49.6", never "50"): one decimal under 100 GB, whole and grouped above ("2,861").
 */
const gbText = (v: number): string => {
  if (v > 0 && v < 0.1) return "under 0.1";
  if (v >= 100) return fmt(Math.floor(v));
  const tenths = Math.floor(v * 10 + 1e-9) / 10;
  return Number.isInteger(tenths) ? fmt(tenths) : tenths.toFixed(1);
};

/**
 * Each thing to fix as the --for line names it (the end of "Not ready for <id>: ..."), and the one step that fixes it
 * as its Next line. data.for.say keeps the whole sentence: these are a person's short form of it.
 */
export function fixWords(fix: Fix, id: string, line = hfLine(id)): { why: string; next: string } {
  switch (fix) {
    case "not_linux":
      return { why: "a kit runs on Linux only", next: `run rightnow doctor --for ${id} on the Linux machine with the GPUs` };
    case "no_gpu":
      return { why: "no NVIDIA or AMD GPU was read", next: "check that nvidia-smi, amd-smi or rocm-smi runs on this machine" };
    case "weights_missing":
      return { why: "its weights are not on this machine", next: line };
    case "weights_incomplete":
      return { why: "its weights here are not complete", next: line };
    case "no_python":
      return { why: "Python 3 could not be confirmed", next: "check that python3 --version runs in the kit environment" };
    case "no_runtime":
      return { why: "nothing that calls it was found", next: "install the engine that serves it for you, or activate the Python that calls it" };
    case "kit_not_writable":
      return { why: "you cannot write to the kit folder", next: "choose a writable kit folder" };
    case "disk_low":
      return { why: "a checked disk reports no free space", next: "check free space on the drives for your kit and model" };
    case "no_free_gpu":
      return { why: "every GPU here is in use", next: "free the GPUs a kit step needs, then run this again" };
  }
}

/** The --for lines as a person reads them, after doctor's lines: the verdict with its mark, the rows, and the fix. */
export function readyText(f: ReadyFor): string {
  const m = marks();
  const where = f.weights.cache === null ? null : f.weights.cache === "default" ? "~/.cache/huggingface/hub" : `the folder ${f.weights.cache} names`;
  const weights = !f.weights.found
    ? "not in the Hugging Face cache here"
    : [
        counted(f.weights.safetensors, "safetensors file"),
        `${f.weights.gb} GB`,
        ...(where === null ? [] : [`in ${where}`]),
        ...(f.weights.config ? [] : ["config.json missing"]),
        ...(f.weights.missing_shards ? [`${counted(f.weights.missing_shards, "listed file")} missing`] : []),
        ...(f.weights.incomplete ? ["a download not finished"] : []),
      ].join(", ");
  const { cache_free_gb: cache, home_free_gb: home } = f.disk;
  const disk =
    cache === null && home === null
      ? "not read"
      : cache !== null && home !== null && gbText(cache) === gbText(home)
        ? `${gbText(cache)} GB free for the cache and the home folder (${DISK_RULE_GB} GB guide)`
        : `cache ${cache === null ? "not read" : `${gbText(cache)} GB free`}, home folder ${home === null ? "not read" : `${gbText(home)} GB free`} (${DISK_RULE_GB} GB guide)`;
  const kit = f.disk.kit_free_gb;
  const kitSpace = kit == null ? "not read" : `${gbText(kit)} GB free`;
  const unavailable = f.fix_first === "no_gpu" && f.say === SEE_GPU;
  const fix = f.fix_first === null ? null : unavailable ? { why: "the GPU is unavailable", next: SEE_GPU } : fixWords(f.fix_first, f.model, f.download_line);
  return [
    fix === null ? `${m.done} Ready for ${f.model}` : `${m.wait} Not ready for ${f.model}: ${fix.why}.`,
    ...rows([
      ["weights", weights],
      ["disk", disk],
      ...(kit === undefined ? [] : [["kit disk", kitSpace] as [string, string]]),
      ["GPUs", f.gpus.name ? `${f.gpus.count}x ${f.gpus.name}${f.gpus.free === null ? "" : `, ${f.gpus.free} free`}` : unavailable ? "none available" : "none read"],
      ["engine", f.engine ? `${f.engine.name} ${f.engine.version}` : f.engine_unread ? `${f.engine_unread}, version not read` : "none found"],
      ...(f.library ? [["python", `${f.library.name} ${f.library.version}`] as [string, string]] : f.library_unread ? [["python", `${f.library_unread}, not read`] as [string, string]] : []),
    ]),
    ...(f.disk.ok === true && kit === undefined ? [] : ["Kit space is unconfirmed. Pull checks space for download and unpacking."]),
    ...(f.ways ? [f.ways] : []),
    ...(fix === null ? [] : [`Next: ${fix.next}`]),
    ...(f.download_help ? [f.download_help] : []),
  ].join("\n");
}

/** The same in one row: where the maker's tool is here and named no GPU. The sentence with its next step stands under the rows. */
const DRIVER_NOTE: Record<NonNullable<Report["gpu_driver"]>["state"], string> = {
  needs_reset: "needs a reset", did_not_answer: "did not answer",
  no_access: "cannot open the device", compute_unknown: "compute access not known", no_tool: "use not read",
  versions_differ: "driver versions differ", not_running: "its driver does not run", no_right: "this user may not use it", gpu_lost: "the driver lost a GPU", no_answer: "the driver's tool names none",
};

/** What a person reads of this machine's GPUs behind their name, or that none was read. `rightnow doctor` and `rightnow` alone (home.ts) say the same. */
/** `row`: for one row of the first screen, where a long name of a card stands before it. */
export function gpuNote(r: Pick<Report, "os" | "gpu" | "gpus" | "gpu_by_driver" | "gpu_without_driver" | "gpu_driver" | "gpu_tool" | "other_gpus">, row = false): string {
  if (!r.gpu && r.gpu_driver) return DRIVER_NOTE[r.gpu_driver.state];
  if (!r.gpu && r.gpu_tool && r.gpu_tool.state !== "no_answer") return `${r.gpu_tool.name} is here and was not asked`;
  if (r.gpu_without_driver) {
    const { count, maker } = r.gpu_without_driver;
    return `${count}x ${maker === "unknown" ? "accelerator" : generalGpuAdvice(r) ? maker : maker.toUpperCase() + " on PCI"}`;
  }
  if (!r.gpu && r.gpu_by_driver) return "a driver, but no tool of its maker answers";
  if (!r.gpu) return r.os === "darwin" ? "no Apple chip read" : "no GPU read";
  if (r.other_gpus) return [{ gpu: r.gpu, gpus: r.gpus }, r.other_gpus].map(({ gpu, gpus }) =>
    `${gpu.vendor} ${gpus ? gpus.filter(g => g.busy).length + " in use" : "use not read"}`).join(", ");
  // A short list names the GPUs in use. More than two read as a count, so 8 busy GPUs stay one short row.
  const all = r.gpus ?? [];
  const busy = all.filter((g) => g.busy).map((g) => g.index);
  const use = !r.gpus
    ? "use not read"
    : busy.length === 0
      ? "none in use"
      : busy.length === all.length && all.length > 1
        ? `all ${all.length} in use`
        : busy.length > 2
          ? `${busy.length} of ${all.length} in use`
          : row && all.length === 1 ? "in use" : `GPU ${busy.join(", ")} in use`;
  const memory = r.gpu.mixed ? "of different kinds" : !r.gpu.memory_gb ? "memory not known" : r.gpu.shared ? `${r.gpu.memory_gb} GB shared with the computer` : `${r.gpu.memory_gb} GB${r.gpu.count > 1 ? " each" : ""}`;
  // macOS has no word for what uses its chip, so nothing is missing where none is said.
  if (onMacChip(r)) return [memory, ...(row ? [] : r.gpu.virtual ? ["a virtual chip"] : r.gpu.chip_word ? [`type ${r.gpu.chip_word}`] : [])].join(", ");
  return [memory, ...(r.gpu.sm && !row ? [r.gpu.sm] : []), use].join(", ");
}

/** The note beside a doctor check: what a person needs from it, in a few words. The whole reason stays in data.checks[].why. */
export function checkNote(c: Check, r: Report): string {
  switch (c.id) {
    case "os":
      return c.state !== "true" ? "a kit runs on Linux, ordering works here" : c.why === `${IN_WINDOWS}.` ? "inside Windows (WSL)" : "";
    case "gpu":
      return gpuNote(r);
    case "engine":
      if (c.state !== "true") return c.value === null ? "no vllm or sglang on PATH" : / did not start it\./.test(c.why) ? `not started here, run ${c.value} --version` : "its version did not come in time";
      return c.why.startsWith("Read from the python3") ? "from the python3 on PATH" : "";
    case "python3":
      return c.state === "true" ? "" : c.state === "false" ? "kit warm and verify need Python 3 on PATH" : c.value !== null ? "not started here, run python3 --version" : "check python3 --version";
    case "systemd":
      return c.state === "true" ? "" : "not needed";
    case "disk":
      return `${c.why.includes(WINDOWS_DRIVE) ? "Windows drive" : "home disk"} ${c.state === "unknown" ? "not read" : "only"}`;
    case "user":
      return c.value === "root" ? "checks use an ordinary user" : "";
    case "agent_skill":
      if (c.state === "false" && c.value === VERSION) return SKILL_DIFF;
      if (typeof c.value === "string" && skillNewer(c.value)) return `CLI ${VERSION}. Check --version with the newer CLI's full path.`;
      return c.state === "false" ? `this is ${VERSION}, run rightnow setup agent` : "";
    case "tools_entry":
      return "opens a window, run rightnow setup";
    case "bun_env": {
      const them = String(c.value).includes(" ") ? "them" : "it";
      return `Bun reads ${them} first, unset ${them}`;
    }
    default:
      return "";
  }
}

/** A platform id as a person names it. data.os and data.checks[].value keep the id. */
const OS_NAMES: ReadonlyMap<string, string> = new Map([
  ["win32", "Windows"],
  ["darwin", "macOS"],
  ["linux", "Linux"],
]);

/**
 * A doctor check's value as a person reads it, within `room` columns: only a GPU name too long for its row is cut, its
 * end shown as "...". The os row names the system (Windows, not win32). data.checks[].value keeps the raw value.
 */
function checkValue(c: Check, r: Report, room: number): string {
  // The name of the first one would stand for all of them. Each has its own line below.
  if (c.id === "gpu" && r.other_gpus && r.gpu) return `${r.gpu.count + r.other_gpus.gpu.count} GPUs`;
  const card = r.gpu ?? (r.gpu_driver?.state === "compute_unknown" ? r.gpu_by_driver : null);
  if (c.id === "gpu" && card?.mixed) return `${card.count} GPUs`;
  if (c.id === "gpu" && card) {
    const count = `${card.count}x `;
    return count.length + card.name.length <= room ? `${count}${card.name}` : `${count}${card.name.slice(0, Math.max(1, room - count.length - 3))}...`;
  }
  // A rounded 50 alone cannot distinguish 49.6 from 50.
  if (c.id === "disk" && typeof c.value === "number") {
    if (c.value === 0) return "under 1 GB free";
    return c.state === "false" && c.value >= DISK_RULE_GB ? `under ${DISK_RULE_GB} GB free` : `${fmt(c.value)} GB free`;
  }
  if (c.id === "systemd") return c.state === "true" ? "running" : "-";
  if (c.id === "os" && typeof c.value === "string") return OS_NAMES.get(c.value) ?? c.value;
  return c.value === null ? "-" : String(c.value);
}

/** A doctor row's widest line. */
const DOCTOR_LINE = 80;

/** One GPU of several, within `room` columns: "GPU 0  New Chip 9, 48 GB, free". Only a name too long for the line is cut. */
function gpuLine(g: NonNullable<Report["gpu_list"]>[number], room: number): string {
  const head = `GPU ${g.index}  `, tail = `${gpuNamed({ name: "", memory_gb: g.memory_gb })}${g.busy === null ? "" : g.busy ? ", in use" : ", free"}`, left = room - head.length - tail.length;
  return `${head}${g.name.length <= left ? g.name : `${g.name.slice(0, Math.max(1, left - 3))}...`}${tail}`;
}
/**
 * How a row looks to a person. The red cross is only for what is broken and can be mended on this very computer, such as a
 * driver that does not answer. Another system, no GPU and no engine yet are how this computer is: a kit names what it needs.
 * Linux inside Windows cannot tell a missing GPU from an old driver, so that row is a step to take and no fault.
 * The data keeps every grade, which an agent reads before a kit's step.
 */
export function shownAs(c: Check, r: Report): Check["result"] | "plain" {
  if (c.id === "gpu" && c.why.includes(WSL_UNREAD)) return "warn";
  const broken = !!(r.gpu_driver || r.gpu_without_driver || r.gpu_by_driver);
  return (c.id === "os" && c.state !== "true") || (c.id === "gpu" && c.state === "false" && !broken) || (c.id === "engine" && c.state === "unknown" && c.value === null) ? "plain" : c.result;
}
/** One sentence a line, and one that is longer than a line goes on in the next. */
const inLines = (says: string): string[] => says.split(/(?<=\.) /).flatMap(line => fitHint(line, 80).split("\n"));
/**
 * `rightnow doctor` as a person reads it: one row a check, its mark first (done for pass, the person's step for warn,
 * failed for fail, an empty one for a row that asks for nothing), the value and a short note in their own columns, then the count. Every row stays within 80
 * columns: the value column is as wide as it can be with every row in it fitting, and a value wider than that (a long
 * GPU name) puts its note on the line below, under the value.
 */
export function doctorText(r: Report): string {
  const m = marks();
  const mark = { pass: m.done, warn: m.wait, fail: m.failed, plain: m.going } as const;
  const mac = onMacChip(r), grades = r.checks.map(c => shownAs(c, r));
  const keys = r.checks.map((c, i) => `${mark[grades[i]!]} ${c.id}`);
  // rows() writes two spaces, the key column and three spaces before each value.
  const lead = 2 + Math.max(0, ...keys.map((k) => k.length)) + 3;
  const values = r.checks.map((c) => checkValue(c, r, DOCTOR_LINE - lead));
  const notes = r.checks.map((c) => checkNote(c, r));
  const inline = (value: string, note: string, w: number): boolean => value.length <= w && (note === "" || lead + w + 2 + note.length <= DOCTOR_LINE);
  const fits = (w: number): boolean => values.every((v, i) => v.length > w || inline(v, notes[i]!, w));
  const width = [...new Set(values.map((v) => v.length))].sort((a, b) => b - a).find(fits) ?? 0;
  const pairs: [string, string][] = [];
  r.checks.forEach((c, i) => {
    const value = values[i]!;
    const note = notes[i]!;
    if (inline(value, note, width)) pairs.push([keys[i]!, `${value.padEnd(width)}  ${note}`.trimEnd()]);
    else pairs.push([keys[i]!, value], ["", note]);
    if (c.id === "gpu") pairs.push(...(r.gpu_list ?? []).map((g): [string, string] => ["", gpuLine(g, DOCTOR_LINE - lead)]));
  });
  const count = (g: Check["result"]) => grades.filter((x) => x === g).length;
  const guide = r.checks.some(c => c.id === "disk") ? [DISK_GUIDE] : [];
  const endpoint = r.checks.some(c => (c.id === "engine" || c.id === "gpu") && c.state !== "true") ? [
    "These kit checks do not block a benchmark on a running endpoint.",
    "With permission, inspect it with rightnow detect --url URL.",
  ] : [];
  const gpuCheck = r.checks.find(c => c.id === "gpu");
  const driver = (r.gpu_without_driver || r.gpu_driver || gpuCheck?.why.includes(WSL_UNREAD)) && gpuCheck;
  const caution = [...(r.gpu_notice ? [r.gpu_notice] : []), ...(gpuCheck?.why.includes(WSL_USE) ? [WSL_USE] : [])];
  return ["This machine  (read here, nothing sent)", ...rows(pairs), ...(driver ? inLines(driver.why) : caution), ...(r.gpu_setting ? [hidesSays(r.gpu_setting, r.gpu?.count, !!r.own_run || r.gpu?.count === 1)] : []), ...(r.own_run ? inLines(r.own_run.says) : mac && macToday() ? [macToday()] : []), ...r.checks.filter(c => c.id === "compiler" && !r.own_run?.says.includes(c.why)).flatMap(c => inLines(c.why)), ...(r.own_python ? inLines(r.own_python.says) : []), ...guide, ...endpoint,
    `${count("pass")} pass, ${count("warn")} warn, ${count("fail")} fail`].join("\n");
}
