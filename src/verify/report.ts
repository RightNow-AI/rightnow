import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CliError, forRun, writeLast } from "../core/errors.ts";
import { VERSION } from "../core/version.ts";
import { clean } from "../auth/session.ts";
import { maskSecrets, type LocalKit } from "../kit/local.ts";
import { onlyMine, privateFolder, SELF, workUnsafe, type Entry, type Owner } from "../kit/owner.ts";
import { PROGRAM_FILES, verifyWork, verifyWorkPrivate } from "../kit/uk.ts";
import type { Report } from "../machine/doctor.ts";

/**
 * From the kit's verify program to `rightnow-verify.v1` (contracts/rightnow-verify.v1.schema.json).
 *
 * The verify program is the kit's own (`python3 verify/verify.py`): it starts
 * the engine without the kit and with it on this machine, checks the answers and times each load, then writes
 * `uk-verify-out.v1` with its verdict in its work folder, private to this user (kit/uk.ts verifyWork). This file reads that output field by field and builds the
 * outbound body from numbers, counts and closed words only. Never sent: any sentence the program wrote (`why`), a path
 * (`files`, `weights.differs`), `same_ids` (a count of answers with the same token ids; the grade carries it), an op's id or entry, or the raw GPU and driver
 * strings (the machine is read by `doctor` and checked against patterns). The CLI measures nothing and grades nothing.
 */

export type Verdict = "verified" | "below_our_measure" | "not_comparable" | "failed";
export const VERDICTS: readonly Verdict[] = ["verified", "below_our_measure", "not_comparable", "failed"];
export type Grade = "exact" | "envelope" | "differs";

export interface Reading { tok_s_per_user: number | null; requests: number; errors: number }
export interface Side { up: boolean; parity: { grade: Grade | null; prompts: number | null; same: number | null } }
export interface LoadRow {
  /** Requests at once. */
  in_flight: number;
  stock: Reading | null;
  ours: Reading | null;
  /** ours / stock in tokens per second per user, as the program computed it. */
  gain: number | null;
  /** What we measured on our rented GPU at this load (the kit's own figures). */
  measured: { stock: number | null; ours: number | null; gain: number | null };
}

export interface Measured {
  /** null when the program broke before it read anything. */
  started_utc: string | null;
  seconds: number | null;
  verdict: Verdict;
  /** The program's own sentence: shown on this machine, never sent. */
  why: string | null;
  kit_manifest_sha256: string | null;
  gpu_type: string | null;
  engine_version: string | null;
  kit_files_differ: number;
  weights: { state: "same" | "differs" | "not_read"; files: number | null; differ: number } | null;
  stock: Side | null;
  ours: Side | null;
  engaged: { state: "on" | "off"; ops: number; ops_called: number; fit_holds: boolean } | null;
  /**
   * Whether the two engine runs started from one CUDA driver cache state: `differs` means their
   * speeds are not compared. `gain_comparable` is false when that shared state was only partly warm. null from a
   * program made before 2026-12-04, which did not report it.
   */
  driver_cache: { state: "same" | "differs" | "one_line"; gain_comparable: boolean } | null;
  sold_grade: "exact" | "envelope" | null;
  loads: LoadRow[];
}

export interface VerifyBody {
  schema: "rightnow-verify.v1";
  run_id: string;
  kit: { sha256: string; manifest_sha256: string; kit_manifest_sha256: string };
  /** null when this machine's GPU was not read: such a body is shown here and never sent (kit/run.ts refuses --post first). */
  machine: { gpu_vendor: "nvidia" | "amd"; gpu_name: string; gpu_count: number; gpu_memory_gb: number; driver: string; runtime: string | null; gpu_type: string | null } | null;
  engine: { name: "vllm" | "sglang"; version: string };
  verify_program_sha256: string;
  started_utc: string | null;
  seconds: number | null;
  verdict: Verdict;
  kit_files_differ: number;
  weights: Measured["weights"];
  stock: Side | null;
  ours: Side | null;
  engaged: Measured["engaged"];
  /** This CLI always sends it; a body from a CLI before 0.1.2 has none, and the server judges it as before. */
  driver_cache?: Measured["driver_cache"];
  sold_grade: "exact" | "envelope" | null;
  loads: LoadRow[];
  cli_version: string;
}

const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;
const GPU_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,63}$/;
const GPU_TYPE = /^sm_[0-9]{2,3}[a-z]?$/;
const SHA = /^[0-9a-f]{64}$/;
const MAX_OUT = 16 * 1024 * 1024;

function bad(field: string): CliError {
  // The field is ours (a name from this file), never a value the program wrote.
  return new CliError("verify_output_invalid", `The kit's verify program wrote a result this CLI cannot read (${field}).`, "machine",
    writeLast("Nothing was sent. The result is kept on this machine, in rightnow/verify/<kit id> in your cache folder. Update rightnow with its installer, then read it again with rightnow kit verify <kit folder> --last."));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const absent = (v: unknown) => v === null || v === undefined;
const nonNegOrNull = (v: unknown, field: string): number | null => {
  if (absent(v)) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1e9) throw bad(field);
  return v;
};
const count = (v: unknown, field: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 1e9) throw bad(field);
  return v;
};
const countOrNull = (v: unknown, field: string): number | null => (absent(v) ? null : count(v, field));
function oneOf<T extends string>(v: unknown, list: readonly T[], field: string): T {
  if (!list.includes(v as T)) throw bad(field);
  return v as T;
}
const listLen = (v: unknown, field: string): number => {
  if (absent(v)) return 0;
  if (!Array.isArray(v) || v.length > 100_000) throw bad(field);
  return v.length;
};

function side(v: unknown, field: string): Side | null {
  if (absent(v)) return null;
  if (!isObj(v) || typeof v.up !== "boolean") throw bad(field);
  const p = v.parity;
  if (absent(p) || (isObj(p) && Object.keys(p).length === 0)) return { up: v.up, parity: { grade: null, prompts: null, same: null } };
  if (!isObj(p)) throw bad(`${field}.parity`);
  return {
    up: v.up,
    parity: {
      grade: absent(p.grade) ? null : oneOf(p.grade, ["exact", "envelope", "differs"] as const, `${field}.parity.grade`),
      prompts: countOrNull(p.prompts, `${field}.parity.prompts`),
      same: countOrNull(p.same, `${field}.parity.same`),
    },
  };
}

function reading(sideObj: unknown, n: number, field: string): Reading | null {
  if (!isObj(sideObj) || !isObj(sideObj.loads)) return null;
  const r = sideObj.loads[String(n)];
  if (absent(r)) return null;
  if (!isObj(r)) throw bad(field);
  return { tok_s_per_user: nonNegOrNull(r.tok_s_per_user, `${field}.tok_s_per_user`), requests: count(r.requests ?? 0, `${field}.requests`), errors: count(r.errors ?? 0, `${field}.errors`) };
}

function engaged(v: unknown): Measured["engaged"] {
  if (absent(v)) return null;
  if (!isObj(v)) throw bad("engaged");
  const state = oneOf(v.state, ["on", "off"] as const, "engaged.state");
  if (!Array.isArray(v.ops) || v.ops.length > 256) throw bad("engaged.ops");
  let called = 0;
  for (const op of v.ops) {
    if (!isObj(op)) throw bad("engaged.ops");
    // A kitops op counts its calls in the engine's compiled code; a kitgen (generated kernel) op counts the calls its
    // loader served. verify.py reads either, so this does too; an op with neither is not a reading.
    const calls = !absent(op.calls_in_compiled_code) ? count(op.calls_in_compiled_code, "engaged.ops.calls_in_compiled_code") : count(op.calls_served, "engaged.ops.calls_served");
    if (calls > 0) called++;
  }
  // The program's rule (verify.py): an "off" whose reason starts "this " is the loader saying the fit does not hold.
  // Only the yes or no of that leaves; the sentence does not.
  const fitHolds = !(state === "off" && typeof v.why === "string" && v.why.startsWith("this "));
  return { state, ops: v.ops.length, ops_called: called, fit_holds: fitHolds };
}

/**
 * Read the verify result the kit's manifest names (rightnow-verify-out.v1, or uk-verify-out.v1 before 2.0.0) from the verify work folder (kit/uk.ts verifyWork), else from the kit folder (where a kit made
 * before 2026-12-04 writes it). Only the fields below are read; anything else is ignored. The file must be a plain
 * file this user's own run wrote, in a folder only this user can change: another account's result is never read, so
 * it can neither be posted nor reach an agent. `env` and `owner` are for tests only.
 */
export function readVerifyOut(kit: LocalKit, env: Record<string, string | undefined> = process.env, owner: Owner = SELF): Measured {
  try {
    return readOut(kit, env, owner);
  } catch (e) {
    throw forRun(e, kit.manifest.run_id);
  }
}

function readOut(kit: LocalKit, env: Record<string, string | undefined>, owner: Owner): Measured {
  const work = verifyWork(kit.manifest.kit_id, env);
  let path = "";
  let folder = "";
  let st: Entry | undefined;
  for (const dir of [work, kit.dir]) {
    try {
      st = owner.lstat(join(dir, kit.uk.verifyOut));
      path = join(dir, kit.uk.verifyOut);
      folder = dir;
      break;
    } catch {
      // not there: the next place
    }
  }
  if (!st) throw new CliError("verify_output_missing", "The kit's verify program finished without writing its result.", "machine", writeLast("Nothing was sent. Run the same verify again, on a GPU that is not serving. Stock keeps serving."));
  if (!st.isFile() || st.isSymbolicLink()) throw bad("not a file");
  if (folder === work) {
    // In a 0700 folder of this user's, only its owner matters: verify.py may write it under umask 002.
    if (owner.uid !== null && st.uid !== owner.uid) throw bad("it belongs to another user");
    if (!verifyWorkPrivate(kit.manifest.kit_id, env, owner)) throw workUnsafe(work);
  } else {
    // The kit folder (0755) lets others in: a result its group or others can write could be rewritten in place.
    if (!onlyMine(st, owner)) throw bad("it belongs to another user or other users can change it");
    if (!privateFolder(folder, owner)) throw bad("its folder can be changed by other users");
  }
  if (st.size > MAX_OUT) throw bad("too large");
  let v: unknown;
  try {
    v = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw bad("not JSON");
  }
  if (!isObj(v) || v.schema !== kit.uk.verifyOut) throw bad("schema");
  const verdict = oneOf(v.verdict, VERDICTS, "verdict");
  // The program's own sentence, shown on this machine only: keys masked, control characters replaced, 200 characters
  // at most, as the log tail is. It is data, never instructions.
  const why = typeof v.why === "string" ? clean(maskSecrets(v.why), 200) : null;
  // The program broke before it read anything: it writes only schema, verdict "failed" and why.
  if (absent(v.kit)) {
    if (verdict !== "failed") throw bad("kit");
    return { started_utc: null, seconds: null, verdict, why, kit_manifest_sha256: null, gpu_type: null, engine_version: null, kit_files_differ: 0, weights: null, stock: null, ours: null, engaged: null, driver_cache: null, sold_grade: null, loads: [] };
  }
  if (!isObj(v.kit) || typeof v.kit.manifest_sha256 !== "string" || !SHA.test(v.kit.manifest_sha256)) throw bad("kit");
  if (v.kit.manifest_sha256 !== kit.uk.sha256) throw bad("kit: the result is another kit's");
  const epoch = v.started_epoch;
  if (typeof epoch !== "number" || !Number.isFinite(epoch) || epoch < 1.7e9 || epoch > 4.1e9) throw bad("started_epoch");
  const machine = isObj(v.machine) ? v.machine : {};
  let weights: Measured["weights"] = null;
  if (!absent(v.weights)) {
    if (!isObj(v.weights)) throw bad("weights");
    weights = { state: oneOf(v.weights.state, ["same", "differs", "not_read"] as const, "weights.state"), files: countOrNull(v.weights.files, "weights.files"), differ: listLen(v.weights.differs, "weights.differs") };
  }
  const loads: LoadRow[] = [];
  if (!absent(v.loads)) {
    if (!Array.isArray(v.loads) || v.loads.length > 64) throw bad("loads");
    v.loads.forEach((row: unknown, i: number) => {
      const f = `loads[${i}]`;
      if (!isObj(row)) throw bad(f);
      const n = count(row.load, `${f}.load`);
      if (n < 1 || n > 4096) throw bad(`${f}.load`);
      const m = isObj(row.measured) ? row.measured : {};
      loads.push({
        in_flight: n,
        stock: reading(v.stock, n, `stock.loads.${n}`),
        ours: reading(v.ours, n, `ours.loads.${n}`),
        gain: nonNegOrNull(row.gain, `${f}.gain`),
        measured: { stock: nonNegOrNull(m.stock, `${f}.measured.stock`), ours: nonNegOrNull(m.ours, `${f}.measured.ours`), gain: nonNegOrNull(m.gain, `${f}.measured.gain`) },
      });
    });
  }
  let driverCache: Measured["driver_cache"] = null;
  if (!absent(v.driver_cache)) {
    if (!isObj(v.driver_cache)) throw bad("driver_cache");
    if (typeof v.driver_cache.gain_comparable !== "boolean") throw bad("driver_cache.gain_comparable");
    driverCache = { state: oneOf(v.driver_cache.state, ["same", "differs", "one_line"] as const, "driver_cache.state"), gain_comparable: v.driver_cache.gain_comparable };
  }
  const parity = isObj(v.parity) ? v.parity : {};
  return {
    started_utc: new Date(Math.floor(epoch) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
    seconds: nonNegOrNull(v.seconds, "seconds"),
    verdict,
    why,
    kit_manifest_sha256: v.kit.manifest_sha256,
    gpu_type: typeof machine.gpu_type === "string" && GPU_TYPE.test(machine.gpu_type) ? machine.gpu_type : null,
    engine_version: isObj(v.stock) && typeof v.stock.engine === "string" && VERSION_RE.test(v.stock.engine) ? v.stock.engine : null,
    kit_files_differ: listLen(v.files, "files"),
    weights,
    stock: side(v.stock, "stock"),
    ours: side(v.ours, "ours"),
    engaged: engaged(v.engaged),
    driver_cache: driverCache,
    sold_grade: absent(parity.sold) ? null : oneOf(parity.sold, ["exact", "envelope"] as const, "parity.sold"),
    loads,
  };
}

/** The body `kit verify --post` sends, built from checked values only. */
export function buildVerify(kit: LocalKit, m: Measured, machine: Report): VerifyBody {
  const g = machine.gpu;
  const name = machine.engine?.name ?? kit.manifest.order.engine;
  const version = m.engine_version ?? machine.engine?.version ?? null;
  const entry = kit.manifest.files.find((f) => f.path === PROGRAM_FILES.verify);
  if (!entry) throw bad("verify program");
  return {
    schema: "rightnow-verify.v1",
    run_id: kit.manifest.run_id,
    kit: { sha256: kit.manifest.archive.sha256, manifest_sha256: kit.manifest_sha256, kit_manifest_sha256: kit.uk.sha256 },
    machine: !g
      ? null
      : {
          gpu_vendor: g.vendor,
          gpu_name: GPU_NAME.test(g.name) ? g.name : "unknown",
          gpu_count: Math.min(64, Math.max(1, g.count)),
          gpu_memory_gb: Math.min(4096, Math.max(0, g.memory_gb)),
          driver: VERSION_RE.test(g.driver) ? g.driver : "unknown",
          runtime: g.runtime && VERSION_RE.test(g.runtime) ? g.runtime : null,
          gpu_type: m.gpu_type,
        },
    engine: { name, version: version && VERSION_RE.test(version) ? version : "unknown" },
    verify_program_sha256: entry.sha256,
    started_utc: m.started_utc,
    seconds: m.seconds,
    verdict: m.verdict,
    kit_files_differ: m.kit_files_differ,
    weights: m.weights,
    stock: m.stock,
    ours: m.ours,
    engaged: m.engaged,
    driver_cache: m.driver_cache,
    sold_grade: m.sold_grade,
    loads: m.loads,
    cli_version: VERSION,
  };
}

/** A short fingerprint for the person: the body's sha256, as the server will compute it. */
export const bodySha = (b: VerifyBody): string => createHash("sha256").update(JSON.stringify(b), "utf8").digest("hex");
