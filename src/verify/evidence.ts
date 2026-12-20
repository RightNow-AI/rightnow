import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { LocalKit } from "../kit/local.ts";
import { onlyMine, privateFolder, SELF } from "../kit/owner.ts";
import { UK_MANIFEST } from "../kit/uk.ts";
import type { Measured } from "./report.ts";

const PLAN = "verify/loads.json";
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const ordered = (v: unknown, loads: number[]) =>
  Array.isArray(v) && v.length === loads.length && v.every((n, i) => n === loads[i]);

/** JSON.parse keeps only the last value for a repeated key. Check the original, already parsed
 * text too. Ignore braces in strings and compare the decoded names, including escaped ones. */
function uniqueNames(text: string): boolean {
  const objects: Set<string>[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") {
      if (objects.length >= 128) return false;
      objects.push(new Set());
    } else if (text[i] === "}") objects.pop();
    else if (text[i] === '"') {
      const begin = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
      let next = i + 1;
      while (next < text.length && " \t\r\n".includes(text[next]!)) next++;
      if (text[next] !== ":") continue;
      const key = JSON.parse(text.slice(begin, i + 1));
      const seen = objects.at(-1);
      if (!seen || seen.has(key)) return false;
      seen.add(key);
    }
  }
  return true;
}

type Source = Pick<LocalKit, "dir" | "manifest">;

/** Bind the bytes we parse to the signed list, both before running a program
 * and after a long measurement. A changed member supplies no evidence. */
function member(kit: Source, name: typeof PLAN | typeof UK_MANIFEST): Record<string, unknown> | null {
  const files = kit.manifest.files.filter(f => f.path === name);
  const file = files[0];
  if (files.length !== 1 || !file || file.bytes > 64 * 1024 * 1024) return null;
  const path = join(kit.dir, name);
  if (!privateFolder(dirname(path), SELF) || realpathSync(path) !== path) return null;
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || !onlyMine(st, SELF) || st.size !== file.bytes) return null;
    const bytes = Buffer.alloc(st.size);
    for (let at = 0; at < bytes.length;) {
      const n = readSync(fd, bytes, at, bytes.length - at, at);
      if (!n) return null;
      at += n;
    }
    if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) return null;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const value: unknown = JSON.parse(text);
    return object(value) && uniqueNames(text) ? value : null;
  } finally {
    closeSync(fd);
  }
}

/** A legacy plan is a complete signed member, never a missing or unreadable one. */
function readPlan(kit: Source) {
  const signed = kit.manifest.files.find(f => f.path === PLAN);
  if (!signed) return null;
  const plan = member(kit, PLAN);
  const manifest = member(kit, UK_MANIFEST);
  if (!plan || !manifest) return null;
  const loads = manifest.loads;
  if (!Array.isArray(loads) || !loads.length || loads.length > 64 || !loads.every(n => positive(n) && n <= 4096) ||
    new Set(loads).size !== loads.length || !ordered(plan.loads, loads)) return null;
  const listed = Array.isArray(manifest.files) ? manifest.files.filter(f => object(f) && f.path === PLAN) : [];
  if (listed.length !== 1 || Object.keys(listed[0]).length !== 3 ||
    listed[0].bytes !== signed.bytes || listed[0].sha256 !== signed.sha256) return null;
  return { manifest, plan, loads };
}

export function legacyPlan(kit: Source): boolean {
  try {
    const bound = readPlan(kit);
    return !!bound && !Object.hasOwn(bound.plan, "replay") && object(bound.manifest.figures) &&
      bound.manifest.figures.grade === "envelope" && !Object.hasOwn(bound.manifest.figures, "closeness");
  } catch {
    return false;
  }
}

function validPlan(plan: Record<string, unknown>, loads: number[], report: Record<string, unknown>): boolean {
  const r = plan.replay;
  const seconds = plan.seconds;
  if (!object(r) || Object.keys(r).length !== 5 || r.v !== 2 || !positive(seconds) ||
    !positive(r.check_seconds) || !positive(r.reserve_seconds)) return false;
  const u = r.reuse;
  if (!Array.isArray(u) || u.length !== 6 || u[0] !== 1 || !positive(u[1]) || u[2] !== 1 ||
    !positive(u[3]) || !Number.isSafeInteger(u[4]) || u[4] < 0 || u[4] > u[3] ||
    typeof u[5] !== "string" || !/^[0-9a-f]{64}$/.test(u[5]) || /^0+$/.test(u[5])) return false;
  const seen = report.reuse;
  if (!object(seen) || Object.keys(seen).length !== 2 || seen.total !== u[3] || seen.checked !== u[4] ||
    !object(report.stock) || !object(report.stock.parity) || report.stock.parity.prompts !== u[3] ||
    !object(report.ours) || !object(report.ours.parity) || report.ours.parity.prompts !== u[3]) return false;
  return Array.isArray(r.windows) && r.windows.length === loads.length &&
    r.windows.every((pair, i) => Array.isArray(pair) && pair.length === 2 && pair[0] === loads[i] &&
      positive(pair[1]) && pair[1] >= seconds);
}

function completeSide(raw: Record<string, unknown>, side: "stock" | "ours", rows: unknown[]): boolean {
  const v = raw[side];
  if (!object(v) || v.up !== true || v.under_load !== "same" || !object(raw.parity)) return false;
  const answers = v.parity, summary = raw.parity[side];
  if (!object(answers) || !object(summary) || answers.grade !== "exact" || answers.same_ids !== answers.prompts ||
    Object.keys(answers).length !== 4 || Object.keys(summary).length !== 4 ||
    !Object.keys(answers).every(k => answers[k] === summary[k])) return false;
  const readings = v.loads;
  return object(readings) && rows.every(row => {
    if (!object(row) || !positive(row.load) || !object(row.requests) || !object(row.errors)) return false;
    const r = readings[String(row.load)];
    return object(r) && positive(r.requests) && r.requests >= row.load && r.errors === 0 &&
      row.requests[side] === r.requests && row.errors[side] === r.errors &&
      typeof r.tok_s_per_user === "number" && r.tok_s_per_user > 0;
  });
}

/** A total of calls is not an inventory. Corroborate every signed operation locally.
 * Both generations use the same report schema. Missing worker readings cannot
 * prove that no generated operation fell back. Never put names into the report. */
function completeEngagement(ops: unknown, raw: unknown, summary: Measured["engaged"]): boolean {
  if (!Array.isArray(ops) || !ops.length || !object(raw) || raw.state !== "on" || raw.why !== "" ||
      !Array.isArray(raw.ops) || raw.ops.length !== ops.length || summary?.state !== "on" ||
      summary.ops !== ops.length || summary.ops_called !== ops.length) return false;
  const ids = new Set<string>();
  for (const [i, op] of ops.entries()) {
    const seen = raw.ops[i];
    if (!object(op) || !object(seen) || typeof op.id !== "string" || !op.id.trim() || ids.has(op.id) ||
        typeof op.entry !== "string" || !op.entry.trim() || seen.id !== op.id || seen.entry !== op.entry) return false;
    ids.add(op.id);
    const loader = Object.hasOwn(op, "loader") ? op.loader : "kitops";
    if (loader === "kitops") {
      if (!positive(seen.calls_in_compiled_code) || Object.hasOwn(seen, "calls_served") ||
          Object.hasOwn(seen, "calls_by_worker") || Object.hasOwn(seen, "calls_fallback")) return false;
      continue;
    }
    if (loader !== "kitgen" || Object.hasOwn(seen, "calls_in_compiled_code") ||
        !positive(seen.calls_served) || seen.calls_fallback !== 0 || !Array.isArray(seen.calls_by_worker) ||
        !seen.calls_by_worker.length) return false;
    let remaining = seen.calls_served;
    for (const worker of seen.calls_by_worker) {
      if (!Array.isArray(worker) || worker.length !== 2 || !positive(worker[0]) || worker[1] !== 0 ||
          worker[0] > remaining) return false;
      remaining -= worker[0];
    }
    if (remaining !== 0) return false;
  }
  return true;
}

/** Consistency only. Do not grade the timings, alter the program's verdict, or project any
 * additional member of the local files into a report, message or machine response. */
export function resultMatches(kit: LocalKit, m: Measured, raw: unknown, text: string, binding: string | null): boolean {
  if (m.verdict !== "verified" || (!kit.uk.optimized && !kit.uk.private_model)) return true;
  try {
    if (!object(raw) || !uniqueNames(text) || (m.sold_grade !== null && m.sold_grade !== kit.uk.grade)) return false;
    if (object(raw.kit) && raw.kit.run != null && raw.kit.run !== kit.manifest.run_id) return false;
    // A private verifier matched the signed file contents and observed the very tree the CLI recorded.
    // The optional local field is consumed here only. A public kit still needs no local binding.
    if (kit.uk.private_model) {
      if (!binding || !/^[0-9a-f]{64}$/.test(binding) || /^0+$/.test(binding) ||
          !object(raw.weights) || Object.keys(raw.weights).length !== 2 ||
          raw.weights.state !== "same" || raw.weights.local_binding_sha256 !== binding) return false;
      if (!kit.uk.optimized) return true;
    }
    const old = !Object.hasOwn(raw, "stopped") && !Object.hasOwn(raw, "reuse") && !Object.hasOwn(raw, "closeness") &&
      [raw.stock, raw.ours].every(side => !object(side) || !Object.hasOwn(side, "under_load")) &&
      (!Array.isArray(raw.loads) || raw.loads.every(row => object(row) && !Object.hasOwn(row, "confirmed")));
    const bound = readPlan(kit);
    if (!bound || !completeEngagement(bound.manifest.ops, raw.engaged, m.engaged)) return false;
    const { manifest, plan, loads } = bound;
    const fit = manifest.fit;
    if (!object(fit) || typeof fit.gpu !== "string" || typeof fit.engine !== "string" ||
      kit.manifest.order.engine_version !== fit.engine) return false;
    if (!Object.hasOwn(plan, "replay")) {
      // Older checks omit some fields. A supplied observation still has to agree
      // with the signed build on both sides, even when the other side is absent.
      const machine = raw.machine;
      if (machine != null && (!object(machine) || (machine.gpu_type != null && machine.gpu_type !== fit.gpu))) return false;
      for (const observation of [machine, raw.stock, raw.ours]) {
        if (object(observation) && observation.engine != null && observation.engine !== fit.engine) return false;
      }
      return old && m.loads.length === loads.length && m.loads.every((row, i) =>
        row.in_flight === loads[i] && (row.gain ?? 0) > 0 &&
        [row.stock, row.ours].every(r => r && r.errors === 0 && r.requests > 0 && (r.tok_s_per_user ?? 0) > 0));
    }
    if (manifest.run !== kit.manifest.run_id || !object(raw.kit) || raw.kit.run !== manifest.run) return false;
    if (m.engine_version !== fit.engine ||
      !object(raw.machine) || raw.machine.gpu_type !== fit.gpu || raw.machine.engine !== fit.engine ||
      !object(raw.stock) || raw.stock.engine !== fit.engine || !object(raw.ours) || raw.ours.engine !== fit.engine) return false;
    if (kit.uk.grade !== "exact" || m.sold_grade !== "exact" || !validPlan(plan, loads, raw) ||
      m.seconds === null || m.seconds <= 0 ||
      m.kit_files_differ !== 0 || m.weights?.state !== "same" || m.weights.differ !== 0 ||
      m.driver_cache?.state !== "same" || m.driver_cache.gain_comparable !== true ||
      raw.stopped !== null || raw.closeness !== null || !Array.isArray(raw.loads) || raw.loads.length !== loads.length) return false;
    // The reference is copied verbatim. Live rates in the summary are rounded for
    // display. Comparing them to raw rates or regrading gain belongs to the verifier.
    const references = object(manifest.figures) ? manifest.figures.loads : null;
    if (!object(references)) return false;
    return raw.loads.every((row, i) => {
      if (!object(row) || row.load !== loads[i] || row.confirmed !== true || row.gain_comparable !== true ||
        row.why !== "" || typeof row.gain !== "number" || row.gain <= 0) return false;
      const reference = references[String(row.load)], copy = row.measured;
      return object(reference) && object(copy) && ["stock", "ours", "gain"].every(k =>
        typeof reference[k] === "number" && copy[k] === reference[k]);
    }) && completeSide(raw, "stock", raw.loads) && completeSide(raw, "ours", raw.loads);
  } catch {
    return false;
  }
}
