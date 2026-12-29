import { measuredCopy, type MeasuredCopy } from "../converted-copy.ts";
import { createHash } from "node:crypto";
import { activeProfile } from "../profiles/context.ts";
import { lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { CliError, forRun, writeLast } from "../core/errors.ts";
import { canonical, readContract, uniqueNames, type Contract, type Metric } from "./contract.ts";
import type { KitFile, Manifest } from "./manifest.ts";
import { foldersAboveSafe, privateFolder, SELF, workUnsafe, type Owner } from "./owner.ts";

/**
 * The kit's own description of itself: `manifest.json`, rightnow-kit.v1 (uk-kit-manifest.v1 in a kit made before 2.0.0),
 * or uk-kit-manifest.v2, which carries the kit's own record of what its numbers measure (KIT_SCHEMA_V2).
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
/**
 * The kit's own manifest.json in its second version (agreed with the engine, 2026-12-20): the members of the first, and
 * figures.measure, the kit's own signed record of what its numbers measure (kit/contract.ts). Only this version carries
 * that record, and it always does. A kit of the first version reads exactly as before, and one that carries the record is
 * not of the first version, so it is refused.
 */
export const KIT_SCHEMA_V2 = "uk-kit-manifest.v2";
/** The verify program's result: the file it writes, named as its schema. The manifest says which one (verify.writes). */
export const VERIFY_OUTS = ["rightnow-verify-out.v1", "uk-verify-out.v1"] as const;
/** The result a second version kit's verify writes, and the only one it may name: its numbers in the kit's own record. */
export const VERIFY_OUT_V2 = "uk-verify-out.v2";
/** Every result a verify program may leave: each is cleared before a verify runs, and after one that did not finish. */
export const RESULT_NAMES = [...VERIFY_OUTS, VERIFY_OUT_V2] as const;
export type VerifyOutName = (typeof RESULT_NAMES)[number];

type Env = Record<string, string | undefined>;

/** This user's own cache folder: XDG_CACHE_HOME when it is an absolute path, else ~/.cache; on Windows, LOCALAPPDATA. */
export function cacheRoot(env: Env = process.env): string {
  const profile = activeProfile();
  if (profile) return profile.cacheDir;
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
  return ensureChain(workChain(ref, env, separate), env, owner, workUnsafe);
}

/** Make each folder of `chain` with mode 0700, or use one only when it is a real folder of this user's alone. */
function ensureChain(chain: readonly string[], env: Env, owner: Owner, unsafe: (at: string) => CliError): string {
  const at = chain.at(-1)!;
  try {
    mkdirSync(cacheRoot(env), { recursive: true, mode: 0o700 });
  } catch {
    throw unsafe(at);
  }
  if (!cacheAboveSafe(env, owner)) throw unsafe(at);
  for (const p of chain) {
    try {
      mkdirSync(p, { mode: 0o700 });
    } catch (e) {
      if ((e as { code?: string }).code !== "EEXIST") throw unsafe(at);
    }
    if (!privateFolder(p, owner)) throw unsafe(at);
  }
  return at;
}

/**
 * A private kit's caches, in this user's cache folder under `rightnow/serve/<kit id>/`: the engine's for serve and its
 * warm step (KIT_CACHE, `serve-cache`), the engine's for rollback (`stock-cache`), and the GPU driver's of a kit with a
 * warm step (KIT_NVCACHE and CUDA_CACHE_PATH, `nvcache`, one folder for the warm step and both engines, as the kit's
 * README says). Without them the kit's own serve.sh writes each beside the kit folder (kit-<id>-cache, kit-<id>-nvcache),
 * where a kit home reads it as another copy of the kit. Made as the verify work folder is, private to this user, by
 * ensureServeCache before the engine starts. The kit id is the signed manifest's.
 */
export const SERVE_CACHES = { serve: "serve-cache", rollback: "stock-cache", nvcache: "nvcache" } as const;
export type ServeCache = keyof typeof SERVE_CACHES;

function serveChain(kitId: string, step: ServeCache, env: Env): string[] {
  const rightnow = join(cacheRoot(env), "rightnow");
  const serve = join(rightnow, "serve");
  const kit = join(serve, kitId);
  return [rightnow, serve, kit, join(kit, SERVE_CACHES[step])];
}

export const serveCache = (kitId: string, step: ServeCache, env: Env = process.env): string => serveChain(kitId, step, env).at(-1)!;

const cacheUnsafe = (at: string): CliError => new CliError("kit_work_unsafe", "The kit's engine cache folder could not be made private to you, so nothing was run.", "refused",
  `It is ${at}. If it is there, remove it; on a shared machine, set XDG_CACHE_HOME to a folder only you can write to. Then run this again.`);

/** Make a private kit's engine cache before its engine starts, and refuse any other (kit_work_unsafe), as ensureVerifyWork. */
export function ensureServeCache(kitId: string, step: ServeCache, env: Env = process.env, owner: Owner = SELF): string {
  return ensureChain(serveChain(kitId, step, env), env, owner, cacheUnsafe);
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

/** The one unit a kit of today's format names, by its id: tokens per second per user. */
export type TodaysMetric = "tok_s_per_user";

/**
 * A second version kit's own record (figures.measure), as signed: the record as kit/contract.ts readContract reads it, and
 * the whole of it in one spelling (canonical), so a verify result's copy of it is held equal to all of it, label too.
 */
export interface KitMeasure {
  contract: Contract;
  signed: string;
}

/** A kit of the second version: its numbers are in its own record's metric, whatever that is (UkKit.measure). */
export type RecordKit = UkKit & { metric: Metric; measure: KitMeasure };

/**
 * Whether the kit is of the second version, read by its own record and by nothing it names: no id, unit, runtime or card
 * decides it. Such a kit's verify, warm and serve read its result in that record (verify/report.ts readRecordResult), and
 * never as tokens per second per user.
 */
export const isRecordKit = (u: UkKit): u is RecordKit => u.measure !== undefined;

export interface UkKit {
  converted_copy?: MeasuredCopy;
  optimized: boolean;
  /**
   * The model the kit was made for, when the kit names it: its Hugging Face repo, and its pinned revision (a 40-hex
   * commit) or null. Read so `kit check` can name it and find its local snapshot; nothing of it is sent.
   */
  model: { repo: string; revision: string | null } | null;
  /**
   * What the loads' numbers measure. A kit of today's format names its unit by an id, and the one it can name is tokens
   * per second per user; null when it does not say. A second version kit names its metric in its own record, whatever it
   * is: this is that record's metric, as written (isRecordKit). kit/contract.ts kitMetric gives the words of either.
   */
  metric: TodaysMetric | Metric | null;
  /** A second version kit's own record, as signed (KitMeasure). Absent on every kit of the first version. */
  measure?: KitMeasure;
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
  /** A signed check format this CLI cannot interpret. No details leave the kit. Never on a second version kit. */
  needsNewReader?: true;
  /**
   * The loads the kit was measured at, each with its figures in the kit's metric (stock's, the kit's) and the gain the kit
   * wrote. `in_flight` (requests at once) is verify's name for the load; `n` is the same number, kept for the 0.1
   * releases. On a second version kit each load is a value of its record's load kind (metric.load.kind), whatever that
   * is, and its figures are as written, a negative one too; a figure the kit does not give is null.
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
  /**
   * A private kit's selection: the kit names no repository and no revision, only an alias (the first 8 characters of
   * its run id, the name the engine serves it as) and the sha256 of the files the order selected. Present only on a
   * kit whose fit.model says so (privateOf): a public kit never carries the key. Read on this machine, never sent.
   */
  private_model?: { alias: string; files_sha256: string };
}

/**
 * A private kit's selection as data shows it (kit check's data.private_model, kit status and its history's model): the
 * alias and the first 12 hex digits of files_sha256, never the whole digest, which no flow needs and which would read as
 * a fingerprint of the person's files.
 */
export const shownSelection = (p: NonNullable<UkKit["private_model"]>): { alias: string; files_sha256_prefix: string } =>
  ({ alias: p.alias, files_sha256_prefix: p.files_sha256.slice(0, 12) });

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

/** The kit's own check of a private model folder: one of its signed files on every private kit. */
export const PRIVATE_FOLDER = "verify/private_folder.py";
/** A public kit's list of its pinned revision's files (kit/weights.ts). Never one of a private kit's signed files. */
export const MODEL_LIST = "verify/weights.json";
const PRIVATE_KEYS = ["alias", "files_sha256"] as const;
const RUN_UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DIGEST = /^[0-9a-f]{64}$/;

/**
 * A private kit's selection, as the engine's own verify reads it: fit.model holds exactly an alias and files_sha256, the
 * inner run is the signed run id in lowercase UUID form, the alias is that run's first 8 characters, and the digest is
 * 64 lowercase hex and not all zeros. The signed list must hold the kit's own folder check. undefined on a kit whose
 * fit.model names neither key: the public path is read as before. Any other shape is refused, naming the field and
 * never a value.
 */
function privateOf(model: unknown, run: unknown, runId: string, byPath: ReadonlyMap<string, KitFile>): UkKit["private_model"] {
  if (!isObj(model) || !(Object.hasOwn(model, "alias") || Object.hasOwn(model, "files_sha256"))) return undefined;
  const keys = Object.keys(model);
  if (keys.length !== PRIVATE_KEYS.length || !PRIVATE_KEYS.every((k) => keys.includes(k))) throw bad("fit.model");
  if (typeof run !== "string" || run !== runId || !RUN_UUID.test(run)) throw bad("fit.model");
  const { alias, files_sha256: digest } = model;
  if (typeof alias !== "string" || alias !== run.slice(0, 8)) throw bad("fit.model");
  if (typeof digest !== "string" || !DIGEST.test(digest) || digest === "0".repeat(64)) throw bad("fit.model");
  if (!byPath.has(PRIVATE_FOLDER)) throw bad("fit.model");
  return { alias, files_sha256: digest };
}

/**
 * The loads' unit: figures.metric_id when the kit names one, else figures.metric when it is a unit's id (a kit made
 * before metric_id). A phrase in figures.metric says nothing the CLI reads. Both stay optional: a kit that names no
 * unit reads as null. A unit other than tokens per second per user is refused.
 */
function metricOf(figures: Record<string, unknown>): TodaysMetric | null {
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

/** What readUk is given of the signed list. kit_id and order are read only for a second version kit's record (measureOf). */
type SignedFor = Pick<Manifest, "run_id" | "files"> & { kit_id?: string; order?: Pick<Manifest["order"], "gpu_vendor"> & Partial<Pick<Manifest["order"], "gpu_count">> };

/**
 * figures.measure of a second version kit, its own record of what its numbers measure (kit/contract.ts readContract): read
 * whole, or the kit is refused, naming the member and never a value. Its metric is the kit's, whatever it is: no id, unit,
 * runtime or card in it is looked up, only held equal to what the kit signs elsewhere. Its scope names this run, this kit
 * and the order's count of devices, and the target the kit's fit names; its runtime's version is the build the fit names
 * (fit.engine spells a version and no name, so the runtime's name has nothing in the fit to be held to). A figures.metric_id
 * beside it names that same metric. The text it stands in must name each member once, since JSON.parse keeps only the last
 * of two. Without the signed list's kit id and order the record cannot be held to them, so it is refused.
 */
function measureOf(figures: Record<string, unknown>, text: string, signed: SignedFor, fit: { gpu: string; engine: string }): KitMeasure {
  const read = readContract(figures.measure);
  if (!read.ok || !uniqueNames(text)) throw bad("figures.measure");
  const { scope, runtime, metric } = read.contract;
  if (scope.run !== signed.run_id || signed.kit_id === undefined || scope.build !== signed.kit_id) throw bad("figures.measure");
  if (signed.order?.gpu_count === undefined || scope.hardware.count !== signed.order.gpu_count) throw bad("figures.measure");
  if (scope.hardware.target !== fit.gpu || runtime.version !== fit.engine) throw bad("figures.measure");
  const named = figures.metric_id;
  if (named !== undefined && named !== null && named !== metric.id) throw bad("figures.metric_id");
  return { contract: read.contract, signed: canonical(figures.measure) };
}

/** A second version kit's figure: absent or null where the kit gives none, else a finite number as written, a negative one too. */
function asWritten(v: unknown): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v)) throw bad("figures.loads");
  return v;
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

/**
 * Read the kit's manifest.json; `files` is the signed list, already checked against the folder. A second version kit's
 * record is held to the list's kit id and order too: both callers pass the whole signed list.
 */
export function readUkKit(dir: string, manifest: SignedFor): UkKit {
  try {
    return readUk(dir, manifest);
  } catch (e) {
    // The signed list was checked before this: its run id goes into the report.
    throw forRun(e, manifest.run_id);
  }
}

function readUk(dir: string, manifest: SignedFor): UkKit {
  const byPath = new Map<string, KitFile>(manifest.files.map((f) => [f.path, f]));
  const own = byPath.get(UK_MANIFEST);
  if (!own) throw bad("the kit has no manifest.json");
  let m: unknown, text: string;
  try {
    text = readFileSync(join(dir, UK_MANIFEST), "utf8");
    m = JSON.parse(text);
  } catch {
    throw bad("not JSON");
  }
  if (!isObj(m) || !([...KIT_SCHEMAS, KIT_SCHEMA_V2] as readonly unknown[]).includes(m.schema)) throw bad("schema");
  // The version decides which members are read, and nothing the kit names does: a first version kit reads as before.
  const second = m.schema === KIT_SCHEMA_V2;
  if (m.run !== null && m.run !== undefined && m.run !== manifest.run_id) throw bad("run");
  if (typeof m.optimized !== "boolean") throw bad("optimized");
  const fit = m.fit;
  // fit.gpu is the GPU target as its maker's compiler names it (sm_100a, gfx950, or a chip no list here knows): lowercase
  // letters, digits and underscores. run.ts compares it by type only where both sides read NVIDIA's sm digits, else by name.
  if (!isObj(fit) || typeof fit.gpu !== "string" || !/^[a-z][a-z0-9_]{1,31}$/.test(fit.gpu) || typeof fit.engine !== "string" || !/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/.test(fit.engine)) throw bad("fit");
  // NVIDIA's own form stays exact (sm_ and 2 or 3 digits, one letter at most), and only on an NVIDIA order: a target and a
  // signed vendor that disagree refuse the kit. Both callers pass the whole signed manifest.
  if (fit.gpu.startsWith("sm_") && (!/^sm_[0-9]{2,3}[a-z]?$/.test(fit.gpu) || (manifest.order !== undefined && manifest.order.gpu_vendor !== "nvidia"))) {
    throw bad("fit");
  }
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
  // A second version kit's verify writes its numbers in the kit's own record (VERIFY_OUT_V2), and names no other result.
  const verifyOut = !isObj(v) ? undefined : second ? (v.contract === VERIFY_OUT_V2 ? VERIFY_OUT_V2 : undefined) : VERIFY_OUTS.find((name) => name === v.contract);
  if (!isObj(v) || verifyOut === undefined || v.runner !== PROGRAM_FILES.verify || v.writes !== verifyOut) throw bad("verify");
  const figures = m.figures;
  if (!isObj(figures) || (figures.grade !== "exact" && figures.grade !== "envelope") || !isObj(figures.loads)) throw bad("figures");
  // A second version kit names its metric in its own record (figures.measure), always, and its loads' numbers are read in
  // it. A first version kit carries no record: one that does is not of that version. Its numbers are read as tokens per
  // second per user (verify reads the same unit), and one that names another unit is refused, as before.
  // figures.metric_id names the unit, and
  // figures.metric is then a phrase for people, never read. A kit made before metric_id names the unit in figures.metric.
  if (second ? figures.measure === undefined || figures.measure === null : Object.hasOwn(figures, "measure")) throw bad("figures.measure");
  const measure = second ? measureOf(figures, text, manifest, { gpu: fit.gpu, engine: fit.engine }) : undefined;
  const unit = measure?.contract.metric ?? metricOf(figures);
  const loads: UkKit["loads"] = [];
  for (const [k, row] of Object.entries(figures.loads)) {
    if (!/^[0-9]{1,4}$/.test(k) || !isObj(row)) throw bad("figures.loads");
    const n = Number(k);
    // A second version kit's load is one value, written one way: 8, never 08, so its record names exactly one key.
    if (second && String(n) !== k) throw bad("figures.loads");
    loads.push(second ? { n, in_flight: n, stock: asWritten(row.stock), ours: asWritten(row.ours), gain: asWritten(row.gain) }
      : { n, in_flight: n, stock: num(row.stock), ours: num(row.ours), gain: num(row.gain) });
  }
  if (loads.length > 64) throw bad("figures.loads");
  loads.sort((a, b) => a.n - b.n);
  // The record names the one load its figure was taken at: it is one the kit measured, or the record speaks of another.
  if (measure && !loads.some((l) => l.n === measure.contract.metric.load.value)) throw bad("figures.measure");
  const priced = pricedOf(figures.priced_loads);
  const warm = m.warm !== null && m.warm !== undefined;
  for (const path of [PROGRAM_FILES.serve, PROGRAM_FILES.rollback, PROGRAM_FILES.verify, ...(warm ? [PROGRAM_FILES.warm] : [])]) {
    if (!byPath.has(path)) throw bad(`the kit has no ${path}`);
  }
  const priv = privateOf(fit.model, m.run, manifest.run_id, byPath);
  // A kit that signs the private folder check is a private kit, whatever its fit.model says: one that names no private
  // selection is refused (the kit's own verify refuses it too), never read as a public kit. Any case of the name counts.
  if (!priv && [...byPath.keys()].some((p) => p.toLowerCase() === PRIVATE_FOLDER)) throw bad("fit.model");
  // A private kit never carries the public weights list, under any case of its name: its names are the buyer's own files,
  // and the CLI would show them (model_files) as a public kit's.
  if (priv && [...byPath.keys()].some((p) => p.toLowerCase() === MODEL_LIST)) throw bad("verify");
  // A private kit's figures as its verify takes them: a stock kit is exact, and an envelope, and only an envelope, holds
  // its closeness as an object.
  const near = Object.hasOwn(figures, "closeness");
  if (priv && ((!m.optimized && figures.grade !== "exact") || ((near || figures.grade === "envelope") && !(figures.grade === "envelope" && isObj(figures.closeness))))) {
    throw bad("figures");
  }
  const converted_copy = measuredCopy(m.converted_copy);
  return {
    ...(converted_copy && { converted_copy }),
    optimized: m.optimized, model: priv ? null : modelOf(fit.model), metric: unit,
    fit: { gpu: fit.gpu, engine: fit.engine, gpu_memory_gb: typeof memory === "number" ? memory : null },
    ops: opsOf(m.ops), serve: { port, ready_s: serve.ready_s, health }, warm, grade: figures.grade,
    // A first version kit's closeness is a check format this CLI cannot read. A second version kit's check is read in its
    // own record (verify/report.ts readRecordResult), whatever it measures, so this CLI never calls itself too old for one.
    ...(!second && Object.hasOwn(figures, "closeness") ? { needsNewReader: true as const } : {}),
    loads, priced, verifyOut, sha256: own.sha256,
    ...(priv ? { private_model: priv } : {}),
    ...(measure ? { measure } : {}),
  };
}
