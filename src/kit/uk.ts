import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { CliError, forRun, writeLast } from "../core/errors.ts";
import type { KitFile, Manifest } from "./manifest.ts";
import { foldersAboveSafe, privateFolder, SELF, workUnsafe, type Owner } from "./owner.ts";

/**
 * The kit's own description of itself: `manifest.json`, rightnow-kit.v1 (uk-kit-manifest.v1 in a kit made before 2.0.0).
 * It is one of the signed files, so it is read only after the folder checked. The CLI reads the few members below to know
 * the kit's programs and what it was measured at. Its ops' names are read only to know their lines in the engine's log
 * (kit/on.ts): never shown, and nothing of the file is sent.
 *
 * The programs are fixed here, not taken from the file: `sh serve.sh` (the engine line with the kit), `sh serve-stock.sh`
 * (the same line without it, the rollback), `python3 nvcache-warm.py <kit>` (once before traffic, when the kit has a warm
 * step) and `python3 verify/verify.py` (stock beside the kit on this machine; writes the result the manifest names, rightnow-verify-out.v1 or uk-verify-out.v1,
 * in its work folder, verifyWork below).
 */

export const UK_MANIFEST = "manifest.json";
/**
 * The ids the CLI takes in a kit (the engine's public name is RightNow). 2.0.0 reads both names; the kit
 * packer writes the new ones only after 2.0.0 is the oldest release RightNow answers, so no kit names an id its CLI cannot read.
 */
export const KIT_SCHEMAS = ["rightnow-kit.v1", "uk-kit-manifest.v1"] as const;
/** The verify program's result: the file it writes, named as its schema. The manifest says which one (verify.writes). */
export const VERIFY_OUTS = ["rightnow-verify-out.v1", "uk-verify-out.v1"] as const;
export type VerifyOutName = (typeof VERIFY_OUTS)[number];

type Env = Record<string, string | undefined>;

/** This user's own cache folder: XDG_CACHE_HOME when it is an absolute path, else ~/.cache; on Windows, LOCALAPPDATA. */
export function cacheRoot(env: Env = process.env): string {
  if (process.platform === "win32") return resolve(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"));
  const xdg = env.XDG_CACHE_HOME;
  return resolve(xdg && isAbsolute(xdg) ? xdg : join(homedir(), ".cache"));
}

/** A bare ID always means the shared lock directory. An opened kit identifies
 * the result cache by its canonical path and checked outer manifest. */
export type VerifyCopy = { dir: string; manifest: Pick<Manifest, "kit_id">; manifest_sha256: string };
export type VerifyRef = string | VerifyCopy;

function workChain(ref: VerifyRef, env: Env, separate = false): string[] {
  const rightnow = join(cacheRoot(env), "rightnow");
  const home = join(rightnow, "verify");
  const root = join(home, typeof ref === "string" ? ref : ref.manifest.kit_id);
  const chain = [rightnow, home, root];
  if (typeof ref === "string") return chain;
  // Older checks and the first copy keep their original paths. Only a new
  // measurement may create a private subdirectory for another copy. Once it
  // exists, even a failed or interrupted check never falls back to the root.
  const alias = createHash("sha256").update(JSON.stringify(["copy", ref.dir, ref.manifest_sha256])).digest("hex");
  const path = join(root, "copy-" + alias);
  if (!separate) {
    try {
      lstatSync(path);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return chain;
      // An unreadable entry is not evidence that it was absent. The reader or
      // writer below will check ownership, permissions and links on every level.
    }
  }
  return [...chain, path];
}

/**
 * The verify program's work folder: the engines' compile caches, the driver's cache and its result go there, and
 * the kit folder stays as shipped. It is at or below `rightnow/verify/<kit id>` in this user's
 * cache folder, private to this user (mode 0700), never beside the kit: a folder beside the kit is wherever the kit
 * is, and another account that can make it first could plant an engine cache the program loads or forge its result.
 * The CLI makes it (ensureVerifyWork) and passes it as VERIFY_WORK, so `--last` and `rightnow update` read the same
 * place. The kit id is the signed manifest's (an ID, never a path). A kit made before 2026-12-04 ignores VERIFY_WORK
 * and writes its result in the kit folder, which readVerifyOut reads second. The caches stay after the run and after
 * the kit is removed, on the home disk unless XDG_CACHE_HOME names another folder (contracts/cli-api.md).
 */
export const verifyWork = (ref: VerifyRef, env: Env = process.env): string => workChain(ref, env).at(-1)!;

/** The folder that holds every kit's verify work folder: `rightnow/verify` in this user's cache folder. */
export const verifyRoot = (env: Env = process.env): string => workChain("x", env)[1]!;

/** The cache folder and every folder above it: another account that can rename one could swap rightnow/ for its own. */
function cacheAboveSafe(env: Env, owner: Owner): boolean {
  let real: string;
  try {
    real = realpathSync(cacheRoot(env));
  } catch {
    return false;
  }
  return foldersAboveSafe(real, owner);
}

/**
 * Make the verify work folder before the program starts, and refuse any other. Each folder from rightnow/ down to the
 * kit's own is made here with mode 0700; one already there is used only when it is a real folder (not a link) that
 * this user owns and neither the group nor other users can write. The cache folder and the folders above it must be
 * this user's or root's, and writable by no other account unless sticky (kit/owner.ts foldersAboveSafe). Otherwise
 * nothing runs (kit_work_unsafe).
 */
export function ensureVerifyWork(ref: VerifyRef, env: Env = process.env, owner: Owner = SELF, separate = false): string {
  const chain = workChain(ref, env, separate);
  const work = chain.at(-1)!;
  try {
    mkdirSync(cacheRoot(env), { recursive: true, mode: 0o700 });
  } catch {
    throw workUnsafe(work);
  }
  if (!cacheAboveSafe(env, owner)) throw workUnsafe(work);
  for (const p of chain) {
    try {
      mkdirSync(p, { mode: 0o700 });
    } catch (e) {
      if ((e as { code?: string }).code !== "EEXIST") throw workUnsafe(work);
    }
    if (!privateFolder(p, owner)) throw workUnsafe(work);
  }
  return work;
}

/** The same checks on a work folder already made, for reading its result (nothing is made). */
export function verifyWorkPrivate(ref: VerifyRef, env: Env = process.env, owner: Owner = SELF, expected?: string): boolean {
  const chain = workChain(ref, env);
  return (!expected || chain.at(-1) === expected) && cacheAboveSafe(env, owner) && chain.every((p) => privateFolder(p, owner));
}

/** The loaders a kit ships, as its manifest.json and their own lines name them. An op that names none is the first's. */
export const KIT_LOADERS = ["kitops", "kitgen"] as const;

/** One op of a kit: its loader, and the names that loader may write for it (its entry, or its id). */
export interface KitOp {
  loader: (typeof KIT_LOADERS)[number];
  names: string[];
}

export interface UkKit {
  optimized: boolean;
  /**
   * The model the kit was made for, when the kit names it: its Hugging Face repo, and its pinned revision (a 40-hex
   * commit) or null. Read so `kit check` can name it and find its local snapshot; nothing of it is sent.
   */
  model: { repo: string; revision: string | null } | null;
  /** What the loads' numbers measure. The CLI reads one unit: tokens per second per user. null when the kit does not say. */
  metric: "tok_s_per_user" | null;
  /** The GPU type (sm_NN) and the engine build the kit was made on: shown, and the verify program judges by them. */
  /** gpu_memory_gb: the measured GPU's memory, when the kit names it (fit.gpu_memory_gb); null when it does not. */
  fit: { gpu: string; engine: string; gpu_memory_gb: number | null };
  /** The kit's ops as its loaders name them in an engine's log; null when they do not read. */
  ops: KitOp[] | null;
  /** health: the engine's health path (a plain path, else null), so an agent can tell when the served engine is ready. */
  serve: { port: number; ready_s: number; health: string | null };
  warm: boolean;
  /** The file the verify program writes its result to, and that result's schema (the manifest's verify.writes). */
  verifyOut: VerifyOutName;
  /** The parity grade the kit was sold at. */
  grade: "exact" | "envelope";
  /** A signed check format this CLI cannot interpret. No details leave the kit. */
  needsNewReader?: true;
  /**
   * The loads the kit was measured at, each with its measured tokens per second per user. `in_flight` (requests at
   * once) is verify's name for the load; `n` is the same number, kept for the 0.1 releases.
   */
  loads: { n: number; in_flight: number; stock: number | null; ours: number | null; gain: number | null }[];
  /**
   * The loads the kit's price was set on (the purchase spec): `figures.priced_loads`, an added member a kit
   * made before it does not carry, in order. null when the kit names none, or names them in another shape: such a kit
   * is read exactly as before. With them, a verify that did not measure one of them does not count as verified on this
   * machine (kit/run.ts pricedMissing).
   */
  priced: number[] | null;
  /** sha256 of manifest.json, as signed: the verify program reports it, so a result from another kit is refused. */
  sha256: string;
}

export const PROGRAM_FILES = { serve: "serve.sh", rollback: "serve-stock.sh", verify: "verify/verify.py", warm: "nvcache-warm.py" } as const;

function bad(field: string): CliError {
  return new CliError("kit_manifest_invalid", `The kit's own manifest.json is not one this CLI can run (${field}).`, "refused", writeLast("Nothing was run. Update rightnow with its installer, then run this again."));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const REVISION = /^[0-9a-f]{40}$/;

/** fit.model, read only when it is well formed: a kit that names no model, or names one oddly, still opens. */
function modelOf(v: unknown): UkKit["model"] {
  if (!isObj(v) || typeof v.repo !== "string" || !REPO.test(v.repo)) return null;
  return { repo: v.repo, revision: typeof v.revision === "string" && REVISION.test(v.revision) ? v.revision : null };
}
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * The loads' unit: figures.metric_id when the kit names one, else figures.metric when it is a unit's id (a kit made
 * before metric_id). A phrase in figures.metric says nothing the CLI reads. Both stay optional: a kit that names no
 * unit reads as null. A unit other than tokens per second per user is refused.
 */
function metricOf(figures: Record<string, unknown>): UkKit["metric"] {
  const id = figures.metric_id;
  if (id !== undefined && id !== null) {
    if (id !== "tok_s_per_user") throw bad("figures.metric_id");
    return "tok_s_per_user";
  }
  const m = figures.metric;
  if (m === undefined || m === null) return null;
  if (typeof m !== "string") throw bad("figures.metric");
  if (m === "tok_s_per_user") return "tok_s_per_user";
  if (/^[a-z][a-z0-9_]{0,63}$/.test(m)) throw bad("figures.metric");
  return null;
}

/**
 * figures.priced_loads: a list of 1 to 64 loads (whole numbers of requests at once, 1 to 4096), each once. It is an
 * added member: a kit that carries none, or carries it in another shape, reads as null and opens and runs as it did
 * before, offline too, so a kit already paid for never stops opening over it. A load it names that figures.loads does
 * not hold is kept: the verify measures only figures.loads, so it reads as missing and fails the check, never passes.
 */
function pricedOf(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 64) return null;
  const out: number[] = [];
  for (const n of v) {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 4096 || out.includes(n)) return null;
    out.push(n);
  }
  return out.sort((a, b) => a - b);
}

/** The manifest's ops, whole or not at all: one this CLI does not know makes the list not read (null), and the kit opens all the same. */
function opsOf(v: unknown): KitOp[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 1024) return null;
  const out: KitOp[] = [];
  for (const x of v) {
    const loader = isObj(x) ? KIT_LOADERS.find((l) => l === (x.loader ?? KIT_LOADERS[0])) : undefined;
    const names = isObj(x) ? [x.entry, x.id].filter((n): n is string => typeof n === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(n)) : [];
    if (loader === undefined || names.length === 0) return null;
    out.push({ loader, names });
  }
  return out;
}

/** Read the kit's manifest.json; `files` is the signed list, already checked against the folder. */
export function readUkKit(dir: string, manifest: Pick<Manifest, "run_id" | "files">): UkKit {
  try {
    return readUk(dir, manifest);
  } catch (e) {
    // The signed list was checked before this: its run id goes into the report.
    throw forRun(e, manifest.run_id);
  }
}

function readUk(dir: string, manifest: Pick<Manifest, "run_id" | "files">): UkKit {
  const byPath = new Map<string, KitFile>(manifest.files.map((f) => [f.path, f]));
  const own = byPath.get(UK_MANIFEST);
  if (!own) throw bad("the kit has no manifest.json");
  let m: unknown;
  try {
    m = JSON.parse(readFileSync(join(dir, UK_MANIFEST), "utf8"));
  } catch {
    throw bad("not JSON");
  }
  if (!isObj(m) || !(KIT_SCHEMAS as readonly unknown[]).includes(m.schema)) throw bad("schema");
  if (m.run !== null && m.run !== undefined && m.run !== manifest.run_id) throw bad("run");
  if (typeof m.optimized !== "boolean") throw bad("optimized");
  const fit = m.fit;
  if (!isObj(fit) || typeof fit.gpu !== "string" || !/^sm_[0-9]{2,3}[a-z]?$/.test(fit.gpu) || typeof fit.engine !== "string" || !/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/.test(fit.engine)) throw bad("fit");
  // The inner file has no engine_image or engine_wheels. Ignore either in an older kit.
  // Only the outer signed list and the checked answer can supply installation advice.
  // The measured GPU's memory, when the packer names it: a whole or half GB from 1 to 4096. Absent or null: not said.
  const memory = fit.gpu_memory_gb;
  if (memory !== undefined && memory !== null && !(typeof memory === "number" && Number.isFinite(memory) && memory >= 1 && memory <= 4096)) throw bad("fit");
  const serve = m.serve;
  if (!isObj(serve)) throw bad("serve");
  const port = typeof serve.port === "string" && /^[0-9]{1,5}$/.test(serve.port) ? Number(serve.port) : serve.port;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) throw bad("serve.port");
  if (typeof serve.ready_s !== "number" || !Number.isFinite(serve.ready_s) || serve.ready_s < 1 || serve.ready_s > 86_400) throw bad("serve.ready_s");
  const health = typeof serve.health === "string" && /^\/[A-Za-z0-9_.\/-]{0,63}$/.test(serve.health) ? serve.health : null;
  const v = m.verify;
  const verifyOut = isObj(v) ? VERIFY_OUTS.find((name) => name === v.contract) : undefined;
  if (!isObj(v) || verifyOut === undefined || v.runner !== PROGRAM_FILES.verify || v.writes !== verifyOut) throw bad("verify");
  const figures = m.figures;
  if (!isObj(figures) || (figures.grade !== "exact" && figures.grade !== "envelope") || !isObj(figures.loads)) throw bad("figures");
  // The loads' numbers are read as tokens per second per user (verify reads the same unit): a kit that measured
  // something else is not one this CLI can show or verify. figures.metric_id names the unit, and
  // figures.metric is then a phrase for people, never read. A kit made before metric_id names the unit in figures.metric.
  const unit = metricOf(figures);
  const loads: UkKit["loads"] = [];
  for (const [k, row] of Object.entries(figures.loads)) {
    if (!/^[0-9]{1,4}$/.test(k) || !isObj(row)) throw bad("figures.loads");
    loads.push({ n: Number(k), in_flight: Number(k), stock: num(row.stock), ours: num(row.ours), gain: num(row.gain) });
  }
  if (loads.length > 64) throw bad("figures.loads");
  loads.sort((a, b) => a.n - b.n);
  const priced = pricedOf(figures.priced_loads);
  const warm = m.warm !== null && m.warm !== undefined;
  for (const path of [PROGRAM_FILES.serve, PROGRAM_FILES.rollback, PROGRAM_FILES.verify, ...(warm ? [PROGRAM_FILES.warm] : [])]) {
    if (!byPath.has(path)) throw bad(`the kit has no ${path}`);
  }
  return {
    optimized: m.optimized, model: modelOf(fit.model), metric: unit,
    fit: { gpu: fit.gpu, engine: fit.engine, gpu_memory_gb: typeof memory === "number" ? memory : null },
    ops: opsOf(m.ops), serve: { port, ready_s: serve.ready_s, health }, warm, grade: figures.grade,
    ...(Object.hasOwn(figures, "closeness") ? { needsNewReader: true as const } : {}),
    loads, priced, verifyOut, sha256: own.sha256,
  };
}
