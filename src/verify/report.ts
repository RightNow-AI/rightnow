import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, type BigIntStats } from "node:fs";
import { join } from "node:path";
import { CliError, forRun, writeLast } from "../core/errors.ts";
import { VERSION } from "../core/version.ts";
import { upgradeAdvice, upgradeExample } from "../api/client.ts";
import { clean } from "../auth/session.ts";
import { maskSecrets, readVerifyModel, verifyOrigin, type LocalKit } from "../kit/local.ts";
import { canonical, readContract, uniqueNames, type Metric } from "../kit/contract.ts";
import { onlyMine, privateFolder, SELF, workUnsafe, type Entry, type Owner } from "../kit/owner.ts";
import { isRecordKit, PROGRAM_FILES, VERIFY_OUT_V2, verifyWork, verifyWorkPrivate } from "../kit/uk.ts";
import type { Report } from "../machine/doctor.ts";
import { resultMatches } from "./evidence.ts";

/**
 * From the kit's verify program to `rightnow-verify.v1` (contracts/rightnow-verify.v1.schema.json), or to v2 where the program
 * says whether its check ran whole (`stopped`).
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

/** Why a check ended before it had run whole: out of time, the engine's cache not confirmed, or an engine that did not start. */
export const STOPS = ["time", "cache", "start"] as const;
export type Stopped = (typeof STOPS)[number];

export interface Reading { tok_s_per_user: number | null; requests: number; errors: number }

/**
 * A reading's figure in a first version kit's result: tokens per second per user, the one member its verify program
 * writes figures in. Every reader of such a result's figures reads them here. A second version kit's result is never read
 * so (readOut refuses it): its figures are in its own record's metric, read by readRecordResult.
 */
export const readingFigure = (r: Reading | null): number | null => r?.tok_s_per_user ?? null;
export interface Side {
  up: boolean;
  parity: { grade: Grade | null; prompts: number | null; same: number | null };
  /** v2: answers at the scheduled loads, including a single request. null: incomplete. Absent in v1. */
  under_load?: "same" | "changed" | null;
}
export interface LoadRow {
  /** Requests at once. */
  in_flight: number;
  stock: Reading | null;
  ours: Reading | null;
  /** ours / stock in tokens per second per user, as the program computed it. */
  gain: number | null;
  /** What we measured on our rented GPU at this load (the kit's own figures). */
  measured: { stock: number | null; ours: number | null; gain: number | null };
  /** v2: whether the program confirmed this load's reading on both sides. Absent in v1. */
  confirmed?: boolean;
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
  /** null: the check ran whole. undefined: a program that does not say (every kit made before it), and the body is v1. */
  stopped: Stopped | null | undefined;
}

export interface VerifyBody {
  schema: "rightnow-verify.v1" | "rightnow-verify.v2";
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
  weights: Pick<NonNullable<Measured["weights"]>, "state" | "files" | "differ"> | null;
  stock: Side | null;
  ours: Side | null;
  engaged: Measured["engaged"];
  /** This CLI always sends it; a body from a CLI before 0.1.2 has none, and the server judges it as before. */
  driver_cache?: Measured["driver_cache"];
  sold_grade: "exact" | "envelope" | null;
  loads: LoadRow[];
  cli_version: string;
  /** v2 only, both. `closeness` is always null in this version. */
  stopped?: Stopped | null;
  closeness?: null;
}

/** Said where this CLI cannot read a kit's check: a first version kit's signed check format is one it does not know. */
export const NEW_READER = "This version of rightnow cannot read this kit's check.";

/** The one refusal for a check this CLI cannot read (cli_outdated): nothing is started, read as a result or sent. */
export const newReaderNeeded = (): CliError => new CliError("cli_outdated", NEW_READER, "refused",
  `No check was started or sent. Any saved result is unchanged. ${upgradeAdvice()} Read an existing result with --last before measuring again.`, { data: { install: upgradeExample().line } });

const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}$/;
const GPU_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,63}$/;
const GPU_TYPE = /^sm_[0-9]{2,3}[a-z]?$/;
const SHA = /^[0-9a-f]{64}$/;
const MAX_OUT = 16 * 1024 * 1024;

function bad(field: string): CliError {
  // The field is ours (a name from this file), never a value the program wrote.
  return new CliError("verify_output_invalid", `The kit's verify program wrote a result this CLI cannot read (${field}).`, "machine",
    writeLast("Nothing was sent. The result is kept on this machine, at or below rightnow/verify/KIT_ID in your cache folder. Update rightnow with its installer, then read it again with rightnow kit verify KIT_DIR --model MODEL_DIR --last."));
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

function side(v: unknown, field: string, v2: boolean): Side | null {
  if (absent(v)) return null;
  if (!isObj(v) || typeof v.up !== "boolean") throw bad(field);
  // A program that says whether its check ran whole says this too: one that does not is no result.
  if (v2 && v.under_load === undefined) throw bad(`${field}.under_load`);
  const said = v2 ? { under_load: v.under_load === null ? null : oneOf(v.under_load, ["same", "changed"] as const, `${field}.under_load`) } : {};
  const p = v.parity;
  if (absent(p) || (isObj(p) && Object.keys(p).length === 0)) return { up: v.up, parity: { grade: null, prompts: null, same: null }, ...said };
  if (!isObj(p)) throw bad(`${field}.parity`);
  // "exact" is every check prompt asked and the same, and any other grade is fewer. Counts that contradict their word are no result:
  // they neither verify a kit nor fail it.
  if (!absent(p.grade)) {
    const prompts = count(p.prompts, `${field}.parity.prompts`);
    const same = count(p.same, `${field}.parity.same`);
    if (prompts < 1 || (p.grade === "exact" ? same !== prompts : same >= prompts)) throw bad(`${field}.parity.same`);
    if (p.grade === "exact" && !absent(p.same_ids) && p.same_ids !== prompts) throw bad(`${field}.parity.same_ids`);
  }
  return {
    up: v.up,
    parity: {
      grade: absent(p.grade) ? null : oneOf(p.grade, ["exact", "envelope", "differs"] as const, `${field}.parity.grade`),
      prompts: countOrNull(p.prompts, `${field}.parity.prompts`),
      same: countOrNull(p.same, `${field}.parity.same`),
    },
    ...said,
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
  return readVerifySnapshot(kit, env, owner).measured;
}

interface VerifySnapshot {
  measured: Measured;
  matches: boolean;
  /** Local guidance only. Never put a folder identifier in Measured or the report. */
  bindingMissing?: true;
  resultSha: string;
  unchanged: () => boolean;
}

/** Compute the local verdict's file hash from the very bytes parsed below. */
export function readVerifySnapshot(kit: LocalKit, env: Record<string, string | undefined> = process.env, owner: Owner = SELF): VerifySnapshot {
  try {
    return readOut(kit, env, owner);
  } catch (e) {
    throw forRun(e, kit.manifest.run_id);
  }
}

function readOut(kit: LocalKit, env: Record<string, string | undefined>, owner: Owner): VerifySnapshot {
  // A second version kit's result holds its numbers in its own record, and no verdict of it is taken here: it is never
  // read as a first version result, whose figures are tokens per second per user. Refused before a byte of it is read.
  if (isRecordKit(kit.uk)) throw notJudged();
  const { v, text, bytes, unchanged } = readKept(kit, env, owner, bad);
  const measured = measuredFrom(kit, v);
  // This is a saved observation. Do not follow a folder from a saved file or put its identity into Measured.
  const kept = kit.uk.private_model && process.platform === "linux" ? readVerifyModel(kit, env, owner) : null;
  const binding = kept && kept.kit_origin === verifyOrigin(kit) ? kept.print : null;
  const matches = resultMatches(kit, measured, v, text, binding);
  const bindingMissing = !matches && kit.uk.private_model && measured.verdict === "verified" &&
    (!binding || !isObj(v) || !isObj(v.weights) || v.weights.local_binding_sha256 !== binding);
  return { measured, matches, ...(bindingMissing && { bindingMissing: true }), resultSha: createHash("sha256").update(bytes).digest("hex"), unchanged };
}

/**
 * The kept result's bytes, read once from one open file this user's own run wrote, in a folder only this user can change,
 * and parsed: the same checks for every result a kit names. `bad` says a fault in the reader's own words.
 */
function readKept(kit: LocalKit, env: Record<string, string | undefined>, owner: Owner, bad: (field: string) => CliError):
  { v: unknown; text: string; bytes: Buffer; unchanged: () => boolean } {
  const work = verifyWork(kit, env);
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
    if (!verifyWorkPrivate(kit, env, owner, work)) throw workUnsafe(work);
  } else {
    // The kit folder (0755) lets others in: a result its group or others can write could be rewritten in place.
    if (!onlyMine(st, owner)) throw bad("it belongs to another user or other users can change it");
    if (!privateFolder(folder, owner)) throw bad("its folder can be changed by other users");
  }
  if (st.size > MAX_OUT) throw bad("too large");
  // One bounded read of one open file. A replacement cannot attach a verdict to
  // bytes from a separate read. Refuse a concurrent edit even when sizes match.
  let fd: number | undefined;
  let opened: BigIntStats, bytes: Buffer;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile()) throw bad("not a file");
    if (opened.size > BigInt(MAX_OUT)) throw bad("too large");
    // The directory entry may have changed before open. Apply the same ownership
    // checks to the actual file. A test owner describes simulated POSIX metadata.
    if (owner === SELF && owner.uid !== null) {
      if (opened.uid !== BigInt(owner.uid)) throw bad("it belongs to another user");
      if (folder !== work && (opened.mode & 0o022n) !== 0n) throw bad("other users can change it");
    }
    bytes = Buffer.alloc(Number(opened.size));
    for (let at = 0; at < bytes.length;) {
      const n = readSync(fd, bytes, at, bytes.length - at, at);
      if (!n) throw bad("incomplete file");
      at += n;
    }
  } catch (e) {
    if (e instanceof CliError) throw e;
    throw bad("not JSON");
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  let v: unknown, text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    v = JSON.parse(text);
  } catch {
    throw bad("not JSON");
  }
  const unchanged = () => {
    try {
      // An older kit can leave a result beside the kit. A fresh result in the
      // shared work folder takes precedence even if that old file is unchanged.
      if (verifyWork(kit, env) !== work || (folder !== work && lstatSync(join(work, kit.uk.verifyOut), { throwIfNoEntry: false }))) return false;
      const now = lstatSync(path, { bigint: true });
      return now.isFile() && now.dev === opened.dev && now.ino === opened.ino && now.size === opened.size &&
        now.mtimeNs === opened.mtimeNs && now.ctimeNs === opened.ctimeNs;
    } catch {
      return false;
    }
  };
  return { v, text, bytes, unchanged };
}

/** Why a second version kit's verify result gives no verdict here. Closed words, shown and kept in data.not_judged. */
export const NOT_JUDGED = ["numbers_only", "direction_unsaid"] as const;
export type NotJudged = (typeof NOT_JUDGED)[number];

/** One load's figures in a second version kit's result: the load, its metric's id, stock's figure and the kit's, as written. */
export interface RecordReading {
  load: number;
  metric_id: string;
  stock: number;
  ours: number;
}

/** A second version kit's kept verify result: its record's metric, its readings in load order, and why no verdict is given. */
export interface RecordSnapshot {
  metric: Metric;
  readings: RecordReading[];
  not_judged: NotJudged;
  resultSha: string;
  unchanged: () => boolean;
}

/**
 * Said where a second version kit's verify result would have to be judged: by serve, by a switch to it, by a report. Its
 * result is read in its own record (readRecordResult) and shows its numbers, and this CLI takes no verdict from it, so it
 * counts for nothing that needs one. Not an update: no version of this CLI judges it yet.
 */
export const notJudged = (): CliError => new CliError("start_refused",
  "This kit's verify result is read in its own measure record and is not judged here, so it does not count as verified.", "refused",
  "Nothing was started, switched or sent. Read its numbers with rightnow kit verify KIT_DIR --model MODEL_DIR --last. Stock keeps serving.",
  { data: { state: "withheld", ran: false, reason: "not_judged" } });

/** A second version kit's result that does not read, or does not hold to the kit: named by the member, never by a value. */
function badRecord(field: string): CliError {
  return new CliError("verify_not_run", `The kit's verify result does not hold to the kit's own measure record (${field}), so it does not count.`, "not_found",
    "Nothing was sent. The result is kept on this machine, at or below rightnow/verify/KIT_ID in your cache folder. Run the verify again on a GPU that is not serving, only with the person's permission. Stock keeps serving.");
}

const RECORD_READING = ["load", "metric_id", "stock", "ours"];

/**
 * Read a second version kit's kept verify result (uk-verify-out.v2), from the same place and with the same checks as any
 * result (readKept). Its measure is the kit's signed record, the whole of it in any member order; its readings are a list
 * in rising order of load, each a load the kit measured, once, its metric's id that record's, and stock's figure and the
 * kit's as finite numbers, as written. What else the result holds is not read: no verdict is taken from it, so none is
 * given (not_judged). It decides nothing by any id, unit or load kind the record names.
 */
export function readRecordResult(kit: LocalKit, env: Record<string, string | undefined> = process.env, owner: Owner = SELF): RecordSnapshot {
  try {
    if (!isRecordKit(kit.uk)) throw badRecord("schema");
    const { v, text, bytes, unchanged } = readKept(kit, env, owner, badRecord);
    return { ...recordFrom(kit.uk, v, text), resultSha: createHash("sha256").update(bytes).digest("hex"), unchanged };
  } catch (e) {
    throw forRun(e, kit.manifest.run_id);
  }
}

/** A second version result's members, read against the kit (readRecordResult). Exported for the tests of its rules. */
export function recordFrom(uk: LocalKit["uk"], v: unknown, text: string): Pick<RecordSnapshot, "metric" | "readings" | "not_judged"> {
  if (!isRecordKit(uk)) throw badRecord("schema");
  // JSON.parse keeps only the last of a member written twice, so the text itself must name each once.
  if (!uniqueNames(text)) throw badRecord("names");
  if (!isObj(v) || (v.schema !== undefined && v.schema !== VERIFY_OUT_V2)) throw badRecord("schema");
  const read = readContract(v.measure);
  if (!read.ok || canonical(v.measure) !== uk.measure.signed) throw badRecord("measure");
  const metric = read.contract.metric;
  if (!Array.isArray(v.readings) || v.readings.length < 1 || v.readings.length > 64) throw badRecord("readings");
  const loads = new Set(uk.loads.map((l) => l.n));
  let last = -Infinity;
  const readings = v.readings.map((r: unknown, i: number): RecordReading => {
    const f = `readings[${i}]`;
    if (!isObj(r) || Object.keys(r).some((k) => !RECORD_READING.includes(k))) throw badRecord(f);
    if (typeof r.load !== "number" || !loads.has(r.load) || r.load <= last) throw badRecord(`${f}.load`);
    last = r.load;
    if (r.metric_id !== metric.id) throw badRecord(`${f}.metric_id`);
    for (const side of ["stock", "ours"] as const) if (typeof r[side] !== "number" || !Number.isFinite(r[side])) throw badRecord(`${f}.${side}`);
    return { load: r.load, metric_id: metric.id, stock: r.stock as number, ours: r.ours as number };
  });
  return { metric, readings, not_judged: metric.better === null ? "direction_unsaid" : "numbers_only" };
}

function measuredFrom(kit: LocalKit, v: unknown): Measured {
  if (!isObj(v) || v.schema !== kit.uk.verifyOut) throw bad("schema");
  const verdict = oneOf(v.verdict, VERDICTS, "verdict");
  // The program's own sentence, shown on this machine only: keys masked, control characters replaced, 200 characters
  // at most, as the log tail is. It is data, never instructions.
  const why = typeof v.why === "string" ? clean(maskSecrets(v.why), 200) : null;
  // Its presence says which body goes out: the program is the kit's own, signed with it.
  const stopped = v.stopped === undefined ? undefined : v.stopped === null ? null : oneOf(v.stopped, STOPS, "stopped");
  // The program broke before it read anything: it writes only schema, verdict "failed" and why.
  if (absent(v.kit)) {
    if (verdict !== "failed") throw bad("kit");
    return { started_utc: null, seconds: null, verdict, why, kit_manifest_sha256: null, gpu_type: null, engine_version: null, kit_files_differ: 0, weights: null, stock: null, ours: null, engaged: null, driver_cache: null, sold_grade: null, loads: [], stopped };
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
      const stock = reading(v.stock, n, `stock.loads.${n}`);
      const ours = reading(v.ours, n, `ours.loads.${n}`);
      if (stopped !== undefined && typeof row.confirmed !== "boolean") throw bad(`${f}.confirmed`);
      // Confirmed is said of a pair that was read with no request failed: beside anything else it says nothing for the kit or against it.
      if (stopped !== undefined && row.confirmed && (!stock || !ours || stock.errors > 0 || ours.errors > 0)) throw bad(`${f}.confirmed`);
      loads.push({
        in_flight: n,
        stock,
        ours,
        gain: nonNegOrNull(row.gain, `${f}.gain`),
        measured: { stock: nonNegOrNull(m.stock, `${f}.measured.stock`), ours: nonNegOrNull(m.ours, `${f}.measured.ours`), gain: nonNegOrNull(m.gain, `${f}.measured.gain`) },
        ...(stopped !== undefined ? { confirmed: row.confirmed === true } : {}),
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
    stock: side(v.stock, "stock", stopped !== undefined),
    ours: side(v.ours, "ours", stopped !== undefined),
    engaged: engaged(v.engaged),
    driver_cache: driverCache,
    sold_grade: absent(parity.sold) ? null : oneOf(parity.sold, ["exact", "envelope"] as const, "parity.sold"),
    loads,
    stopped,
  };
}

/** The body `kit verify --post` sends, built from checked values only. */
export function buildVerify(kit: LocalKit, m: Measured, machine: Report): VerifyBody {
  const g = machine.gpu;
  const name = machine.engine?.name ?? kit.manifest.order.engine;
  // A completed, scheduled check identifies its measured build. Never substitute a
  // different local build when that version is missing or outside the report format.
  const scheduledPositive = kit.uk.optimized && m.stopped !== undefined && m.verdict === "verified";
  // Stock supplies a build without a name. The schema requires a name even
  // when the installation is unknown. Never confirm that fallback with a build.
  const version = !machine.engine || name !== kit.manifest.order.engine ? null
    : m.engine_version ?? (scheduledPositive ? null : machine.engine?.version ?? null);
  const entry = kit.manifest.files.find((f) => f.path === PROGRAM_FILES.verify);
  if (!entry) throw bad("verify program");
  return {
    schema: m.stopped === undefined ? "rightnow-verify.v1" : "rightnow-verify.v2",
    run_id: kit.manifest.run_id,
    kit: { sha256: kit.manifest.archive.sha256, manifest_sha256: kit.manifest_sha256, kit_manifest_sha256: kit.uk.sha256 },
    machine: !g || g.memory_gb === null
      ? null
      : {
          // A kit that this report is about fits only these two makers: its own check refused every other machine before.
          gpu_vendor: g.vendor as "nvidia" | "amd",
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
    // Local evidence about the folder must never become part of a report or its approval digest.
    weights: m.weights === null ? null : { state: m.weights.state, files: m.weights.files, differ: m.weights.differ },
    stock: m.stock,
    ours: m.ours,
    engaged: m.engaged,
    driver_cache: m.driver_cache,
    sold_grade: m.sold_grade,
    loads: m.loads,
    cli_version: VERSION,
    ...(m.stopped === undefined ? {} : { stopped: m.stopped, closeness: null }),
  };
}

/** A short fingerprint for the person: the body's sha256, as the server will compute it. */
export const bodySha = (b: VerifyBody): string => createHash("sha256").update(JSON.stringify(b), "utf8").digest("hex");
