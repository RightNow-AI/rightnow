import { statfsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import { usage } from "../core/errors.ts";
import { fmt } from "../core/output.ts";
import { marks, rows } from "../core/style.ts";
import { VERSION } from "../core/version.ts";
import { skillNewer, SKILL_DIFF } from "../setup/agent.ts";
import { freeBytes, hfLocal, hfRoots, type HfRootFrom, type StatFs } from "./hf.ts";
import { DISK_GUIDE, DISK_RULE_GB, type Check, type Report } from "./doctor.ts";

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
export const FIXES = ["not_linux", "no_gpu", "weights_missing", "weights_incomplete", "no_python", "no_engine", "disk_low", "no_free_gpu"] as const;
export type Fix = (typeof FIXES)[number];

export interface ReadyFor {
  model: string;
  verdict: ReadyVerdict;
  /** The one thing to fix first, null when ready. */
  fix_first: Fix | null;
  /** That thing as one plain sentence for a person, null when ready. */
  say: string | null;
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
}

export interface ReadyDeps {
  env?: Env;
  /** Tests only: the free space of a folder's disk. */
  statfs?: StatFs;
  home?: string;
  kitDir?: string;
}

/** Only inspect a folder the person named. Do not walk its contents or return its name. */
export function kitDestination(path: string): string {
  const absolute = process.platform === "win32" ? /^[A-Za-z]:[\\/]/.test(path) : isAbsolute(path);
  if (absolute && !/^[\\/]{2}/.test(path) && !/[\x00-\x1f\x7f]/.test(path)) {
    try {
      if (statSync(path).isDirectory()) return path;
    } catch { /* Do not include the local path in errors. */ }
  }
  throw usage("--kit-dir needs the absolute path of an existing local folder.");
}

const gb = (bytes: number | null) => (bytes === null ? null : Math.round((bytes / 1024 ** 3) * 10) / 10);
// Keep zero for a full disk, even below display precision. Never round up to the guide.
function freeGb(bytes: number | null): number | null {
  if (bytes === null) return null;
  const value = bytes / 1024 ** 3;
  return value < 0.1 ? value : Math.floor(value * 10) / 10;
}

function sayFor(fix: Fix, id: string): string {
  switch (fix) {
    case "not_linux":
      return "Run this on the Linux machine with the GPUs. A kit runs only there.";
    case "no_gpu":
      return "No NVIDIA or AMD GPU was read here. Check that nvidia-smi, amd-smi or rocm-smi runs on this machine.";
    case "weights_missing":
      return `The weights of ${id} are not in the Hugging Face cache on this machine. Download them here first, for example with: hf download ${id}`;
    case "weights_incomplete":
      return `The weights of ${id} in the Hugging Face cache are not complete. Run the same download again to finish them.`;
    case "no_python":
      return "Kit warm and verify need Python 3. Check that python3 --version runs in the kit environment.";
    case "no_engine":
      return "No vllm or sglang runs from PATH here. Install the engine and version the run's order names.";
    case "disk_low":
      return "A checked disk reports no free space. Check the drives for your kit and model.";
    case "no_free_gpu":
      return "Every GPU here is in use. Free the GPUs a kit step needs, then run this again.";
  }
}

/** Is this machine ready for the model `id` (checked by the caller as a Hugging Face id), from `r` (doctor's report)? */
export function readyFor(id: string, r: Report, d: ReadyDeps = {}): ReadyFor {
  const env = d.env ?? process.env;
  const statfs = d.statfs ?? ((p: string) => statfsSync(p));
  const w = hfLocal(id, env);
  const cacheFolder = hfRoots(env).find((x) => x.from === w.from)?.path ?? hfRoots(env)[0]!.path;
  const cache = freeBytes(cacheFolder, statfs);
  const home = freeBytes(d.home ?? homedir(), statfs);
  const kit = d.kitDir === undefined ? undefined : freeBytes(d.kitDir, statfs, true);
  const disks = kit === undefined ? [cache, home] : [cache, home, kit];
  const low = disks.some(bytes => bytes !== null && bytes < DISK_RULE_GB * 1024 ** 3);
  const diskOk = low ? false : disks.includes(null) ? null : true;
  const fixes: Fix[] = [];
  if (r.os !== "linux") fixes.push("not_linux");
  if (!r.gpu) fixes.push("no_gpu");
  if (!w.found || (!w.config && w.safetensors === 0)) fixes.push("weights_missing");
  else if (!w.config || w.safetensors === 0 || w.missing_shards > 0 || w.dangling > 0 || w.incomplete) fixes.push("weights_incomplete");
  if (r.os === "linux" && !r.checks.some(c => c.id === "python3" && c.state === "true")) fixes.push("no_python");
  if (!r.engine) fixes.push("no_engine");
  // A guide cannot establish an archive's size. Pull checks the remaining download and unpack bytes.
  if (disks.includes(0)) fixes.push("disk_low");
  if (r.gpu && Array.isArray(r.free_gpus) && r.free_gpus.length === 0) fixes.push("no_free_gpu");
  const fix = fixes[0] ?? null;
  return {
    model: id,
    verdict: fix ? "fix_first" : "ready",
    fix_first: fix,
    say: fix ? sayFor(fix, id) : null,
    weights: { found: w.found, cache: w.from, revision: w.revision, config: w.config, safetensors: w.safetensors, missing_shards: w.missing_shards, dangling: w.dangling, incomplete: w.incomplete, gb: gb(w.bytes) ?? 0 },
    disk: { rule_gb: DISK_RULE_GB, cache_free_gb: freeGb(cache), home_free_gb: freeGb(home), ok: diskOk,
      ...(kit !== undefined && { kit_free_gb: freeGb(kit), kit_free_bytes: kit }) },
    gpus: { name: r.gpu?.name ?? null, count: r.gpu?.count ?? 0, free: Array.isArray(r.free_gpus) ? r.free_gpus.length : null },
    engine: r.engine ? { name: r.engine.name, version: r.engine.version } : null,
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
function fixWords(fix: Fix, id: string): { why: string; next: string } {
  switch (fix) {
    case "not_linux":
      return { why: "a kit runs on Linux only", next: `run rightnow doctor --for ${id} on the Linux machine with the GPUs` };
    case "no_gpu":
      return { why: "no NVIDIA or AMD GPU was read", next: "check that nvidia-smi, amd-smi or rocm-smi runs on this machine" };
    case "weights_missing":
      return { why: "its weights are not on this machine", next: `hf download ${id}` };
    case "weights_incomplete":
      return { why: "its weights here are not complete", next: `hf download ${id}` };
    case "no_python":
      return { why: "Python 3 could not be confirmed", next: "check that python3 --version runs in the kit environment" };
    case "no_engine":
      return { why: "no vllm or sglang runs from PATH", next: "install the engine and version the run's order names" };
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
  const fix = f.fix_first === null ? null : fixWords(f.fix_first, f.model);
  return [
    fix === null ? `${m.done} Ready for ${f.model}` : `${m.wait} Not ready for ${f.model}: ${fix.why}.`,
    ...rows([
      ["weights", weights],
      ["disk", disk],
      ...(kit === undefined ? [] : [["kit disk", kitSpace] as [string, string]]),
      ["GPUs", f.gpus.name ? `${f.gpus.count}x ${f.gpus.name}${f.gpus.free === null ? "" : `, ${f.gpus.free} free`}` : "none read"],
      ["engine", f.engine ? `${f.engine.name} ${f.engine.version}` : "none found"],
    ]),
    ...(f.disk.ok === true && kit === undefined ? [] : ["Kit space is unconfirmed. Pull checks space for download and unpacking."]),
    ...(fix === null ? [] : [`Next: ${fix.next}`]),
  ].join("\n");
}

/** The note beside a doctor check: what a person needs from it, in a few words. The whole reason stays in data.checks[].why. */
function checkNote(c: Check, r: Report): string {
  switch (c.id) {
    case "os":
      return c.state === "true" ? "" : "a kit runs on Linux, ordering works here";
    case "gpu": {
      if (!r.gpu) return "no NVIDIA or AMD GPU read";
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
              : `GPU ${busy.join(", ")} in use`;
      return [`${r.gpu.memory_gb} GB${r.gpu.count > 1 ? " each" : ""}`, ...(r.gpu.sm ? [r.gpu.sm] : []), use].join(", ");
    }
    case "engine":
      if (c.state !== "true") return "no vllm or sglang on PATH";
      return c.why.startsWith("Read from the python3") ? "from python3, its command is not on PATH" : "";
    case "python3":
      return c.state === "true" ? "" : c.state === "false" ? "kit warm and verify need Python 3 on PATH" : "check python3 --version";
    case "systemd":
      return c.state === "true" ? "" : "not needed";
    case "disk":
      return c.state === "unknown" ? "home disk not read" : "home disk only";
    case "user":
      return c.value === "root" ? "the kit runs as root too" : "";
    case "agent_skill":
      if (c.state === "false" && c.value === VERSION) return SKILL_DIFF;
      if (typeof c.value === "string" && skillNewer(c.value)) return `CLI ${VERSION}. Check --version with the newer CLI's full path.`;
      return c.state === "false" ? `this is ${VERSION}, run rightnow setup agent` : "";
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
  if (c.id === "gpu" && r.gpu) {
    const count = `${r.gpu.count}x `;
    return count.length + r.gpu.name.length <= room ? `${count}${r.gpu.name}` : `${count}${r.gpu.name.slice(0, Math.max(1, room - count.length - 3))}...`;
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

/**
 * `rightnow doctor` as a person reads it: one row a check, its mark first (done for pass, the person's step for warn,
 * failed for fail), the value and a short note in their own columns, then the count. Every row stays within 80
 * columns: the value column is as wide as it can be with every row in it fitting, and a value wider than that (a long
 * GPU name) puts its note on the line below, under the value.
 */
export function doctorText(r: Report): string {
  const m = marks();
  const mark = { pass: m.done, warn: m.wait, fail: m.failed } as const;
  const keys = r.checks.map((c) => `${mark[c.result]} ${c.id}`);
  // rows() writes two spaces, the key column and three spaces before each value.
  const lead = 2 + Math.max(0, ...keys.map((k) => k.length)) + 3;
  const values = r.checks.map((c) => checkValue(c, r, DOCTOR_LINE - lead));
  const notes = r.checks.map((c) => checkNote(c, r));
  const inline = (value: string, note: string, w: number): boolean => value.length <= w && (note === "" || lead + w + 2 + note.length <= DOCTOR_LINE);
  const fits = (w: number): boolean => values.every((v, i) => v.length > w || inline(v, notes[i]!, w));
  const width = [...new Set(values.map((v) => v.length))].sort((a, b) => b - a).find(fits) ?? 0;
  const pairs: [string, string][] = [];
  r.checks.forEach((_, i) => {
    const value = values[i]!;
    const note = notes[i]!;
    if (inline(value, note, width)) pairs.push([keys[i]!, `${value.padEnd(width)}  ${note}`.trimEnd()]);
    else pairs.push([keys[i]!, value], ["", note]);
  });
  const count = (g: Check["result"]) => r.checks.filter((c) => c.result === g).length;
  const guide = r.checks.some(c => c.id === "disk") ? [DISK_GUIDE] : [];
  const endpoint = r.checks.some(c => (c.id === "engine" || c.id === "gpu") && c.state !== "true") ? [
    "These kit checks do not block a benchmark on a running endpoint.",
    "With permission, inspect it with rightnow detect --url URL.",
  ] : [];
  return ["This machine  (read here, nothing sent)", ...rows(pairs), ...guide, ...endpoint,
    `${count("pass")} pass, ${count("warn")} warn, ${count("fail")} fail`].join("\n");
}
