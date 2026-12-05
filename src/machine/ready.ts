import { statfsSync } from "node:fs";
import { homedir } from "node:os";
import { freeBytes, hfLocal, hfRoots, type HfRootFrom, type StatFs } from "./hf.ts";
import type { Report } from "./doctor.ts";

/**
 * `rightnow doctor --for <org/name>`: is this machine ready to run a kit of that model, read here alone. No network:
 * the weights are looked for in the Hugging Face cache on this disk, never on the hub. The answer is a closed word
 * (ready, fix_first) and, when not ready, the one thing to fix first.
 */

type Env = Record<string, string | undefined>;

/** The disk rule: at least this much free on the disk of the Hugging Face cache and on the home folder's disk. */
export const DISK_RULE_GB = 50;
export const DISK_RULE = `At least ${DISK_RULE_GB} GB free on the disk of the Hugging Face cache and on the disk of the home folder.`;

export const VERDICTS = ["ready", "fix_first"] as const;
export type ReadyVerdict = (typeof VERDICTS)[number];

/** What to fix first, in the order it is fixed: each one only once the ones before it hold. */
export const FIXES = ["not_linux", "no_gpu", "weights_missing", "weights_incomplete", "no_engine", "disk_low", "no_free_gpu"] as const;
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
  disk: { rule_gb: number; cache_free_gb: number | null; home_free_gb: number | null; ok: boolean | null };
  gpus: { name: string | null; count: number; free: number | null };
  engine: { name: string; version: string } | null;
}

export interface ReadyDeps {
  env?: Env;
  /** Tests only: the free space of a folder's disk. */
  statfs?: StatFs;
  home?: string;
}

const gb = (bytes: number | null) => (bytes === null ? null : Math.round((bytes / 1024 ** 3) * 10) / 10);

function sayFor(fix: Fix, id: string): string {
  switch (fix) {
    case "not_linux":
      return "Run this on the Linux machine with the GPUs. A kit runs only there.";
    case "no_gpu":
      return "No NVIDIA or AMD GPU was read here. Check that nvidia-smi or rocm-smi runs on this machine.";
    case "weights_missing":
      return `The weights of ${id} are not in the Hugging Face cache on this machine. Download them here first, for example with: hf download ${id}`;
    case "weights_incomplete":
      return `The weights of ${id} in the Hugging Face cache are not complete. Run the same download again to finish them.`;
    case "no_engine":
      return "No vllm or sglang runs from PATH here. Install the engine and version the run's order names.";
    case "disk_low":
      return `Free some disk room first. ${DISK_RULE}`;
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
  const cacheFree = gb(freeBytes(cacheFolder, statfs));
  const homeFree = gb(freeBytes(d.home ?? homedir(), statfs));
  const read = [cacheFree, homeFree].filter((x): x is number => x !== null);
  const diskOk = read.length === 0 ? null : read.every((x) => x >= DISK_RULE_GB);
  const fixes: Fix[] = [];
  if (r.os !== "linux") fixes.push("not_linux");
  if (!r.gpu) fixes.push("no_gpu");
  if (!w.found || (!w.config && w.safetensors === 0)) fixes.push("weights_missing");
  else if (!w.config || w.safetensors === 0 || w.missing_shards > 0 || w.dangling > 0 || w.incomplete) fixes.push("weights_incomplete");
  if (!r.engine) fixes.push("no_engine");
  if (diskOk === false) fixes.push("disk_low");
  if (r.gpu && Array.isArray(r.free_gpus) && r.free_gpus.length === 0) fixes.push("no_free_gpu");
  const fix = fixes[0] ?? null;
  return {
    model: id,
    verdict: fix ? "fix_first" : "ready",
    fix_first: fix,
    say: fix ? sayFor(fix, id) : null,
    weights: { found: w.found, cache: w.from, revision: w.revision, config: w.config, safetensors: w.safetensors, missing_shards: w.missing_shards, dangling: w.dangling, incomplete: w.incomplete, gb: gb(w.bytes) ?? 0 },
    disk: { rule_gb: DISK_RULE_GB, cache_free_gb: cacheFree, home_free_gb: homeFree, ok: diskOk },
    gpus: { name: r.gpu?.name ?? null, count: r.gpu?.count ?? 0, free: Array.isArray(r.free_gpus) ? r.free_gpus.length : null },
    engine: r.engine ? { name: r.engine.name, version: r.engine.version } : null,
  };
}

/** The --for lines as a person reads them, after doctor's table. */
export function readyText(f: ReadyFor): string {
  const cache = f.weights.cache === null ? "" : f.weights.cache === "default" ? " (in ~/.cache/huggingface/hub)" : ` (in the folder ${f.weights.cache} names)`;
  const weights = !f.weights.found
    ? "not in the Hugging Face cache here"
    : `in the Hugging Face cache${cache}: ${f.weights.safetensors} safetensors file${f.weights.safetensors === 1 ? "" : "s"}, ${f.weights.gb} GB, config.json ${f.weights.config ? "present" : "missing"}${f.weights.missing_shards ? `, ${f.weights.missing_shards} listed file${f.weights.missing_shards === 1 ? "" : "s"} missing` : ""}${f.weights.incomplete ? ", a download not finished" : ""}`;
  const free = (v: number | null) => (v === null ? "not read" : `${v} GB free`);
  return [
    f.verdict === "ready" ? `For ${f.model}: ready.` : `For ${f.model}: fix this first. ${f.say}`,
    `  weights: ${weights}`,
    `  disk: ${free(f.disk.cache_free_gb)} for the cache, ${free(f.disk.home_free_gb)} for the home folder. The rule: ${DISK_RULE}`,
    `  GPUs: ${f.gpus.name ? `${f.gpus.count} x ${f.gpus.name}${f.gpus.free === null ? "" : `, ${f.gpus.free} free`}` : "none read"}`,
    `  engine: ${f.engine ? `${f.engine.name} ${f.engine.version}` : "none found"}`,
  ].join("\n");
}
