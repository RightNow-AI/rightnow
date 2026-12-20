import type { Candidate, Target } from "./one-job.ts";
import { gpuNamed } from "./kit/pull.ts";
import { resolvedRevision } from "./core/read-workspace.ts";

/** Only closed field names cross the handoff. Never echo a different model or a runtime from a status reply. */
type Field = "model" | "hf_revision" | "hardware" | "alternatives" | "target" | "load" | "preference" | "engine" | "engine_version" | "baseline" | "run";
type Review = { different: Field[]; unconfirmed: Field[] };
type Request = {
  model: string;
  body: Record<string, unknown>;
  ask: { candidates: readonly Candidate[]; target: Target | null; yoursToday: unknown };
};
type Check = { model: string | null; model_public?: boolean; gpu: string | null; count: number | null };
type Readback = {
  model?: string;
  hf_revision?: string;
  order: { gpu_name: string | null; gpu_count: number | null; engine: string | null; engine_version: string | null };
  one_job?: { target: Target | null };
};
const names: Record<Field, string> = {
  model: "model", hf_revision: "model revision", hardware: "GPU type and count", alternatives: "other GPU choices", target: "latency target",
  load: "simultaneous requests", preference: "optimization preference", engine: "runtime", engine_version: "runtime version",
  baseline: "current measurements", run: "run details",
};
const fields = (items: Field[]) => items.map((k) => names[k]).join(", ");

function compare(r: Review, key: Field, want: unknown, have: unknown): void {
  if (want == null) return;
  if (have == null || have === "") r.unconfirmed.push(key);
  else if (want !== have) r.different.push(key);
}

/** The kind and count must belong to the same requested candidate. A single choice says nothing about the others. */
function settings(o: Request, model: string | null, kind: string | null, count: number | null, engine?: string | null, version?: string | null): Review {
  const r: Review = { different: [], unconfirmed: [] };
  // The Hub may restore the publisher's capitalization. A renamed repository is still different.
  compare(r, "model", o.model.toLowerCase(), model?.toLowerCase());
  // A catalog kind must match exactly. A display name can also include a vendor, series or memory size.
  const sameGpu = (want: string) => !kind || (kind.includes(" ") ? gpuNamed(kind, want) : kind.toLowerCase() === want);
  const matches = o.ask.candidates.some((c) => sameGpu(c.gpu_kind) && (count === null || c.gpu_count === count));
  if (!matches) r.different.push("hardware");
  else if (!kind || count === null) r.unconfirmed.push("hardware");
  if (o.ask.candidates.length > 1) r.unconfirmed.push("alternatives");
  compare(r, "engine", o.body.engine, engine);
  compare(r, "engine_version", o.body.engine_version, version);
  if (o.body.preference !== "speed_per_user") compare(r, "preference", o.body.preference, null);
  if (o.ask.yoursToday != null) r.unconfirmed.push("baseline");
  return r;
}

export function linkReview(o: Request, check: Check | null): Review {
  return settings(o, check?.model_public === true ? check.model : null, check?.gpu ?? null, check?.count ?? null);
}

export function linkNotice(r: Review, compact = false): string {
  const missing = [...r.different, ...r.unconfirmed];
  if (compact && missing.length) return "Check what the link leaves out\n  " + fields(missing);
  return missing.length ? "Check these settings on the Start page before you press Start. The link leaves out " + fields(missing) + "." : "";
}

/** Compare only the order acknowledged for the submitted request, never a model's open run. */
export function runReview(o: Request, d: Readback | null, gpuName: (name: string) => string, choices?: readonly Candidate[]): Review {
  if (d === null) return { different: [], unconfirmed: ["run"] };
  const a = d.order;
  const first = choices?.[0];
  const r = settings(o, d.model ?? null, first?.gpu_kind ?? (a.gpu_name ? gpuName(a.gpu_name) : null),
    first?.gpu_count ?? a.gpu_count, a.engine, a.engine_version);
  if (first) {
    // Only the first row identifies the order. A later alternative cannot
    // stand in for it, even when its count and display name match.
    const matches = (c: Candidate, i: number) => c.gpu_kind === o.ask.candidates[i]?.gpu_kind && c.gpu_count === o.ask.candidates[i]?.gpu_count;
    if ((!matches(first, 0) || (a.gpu_count !== null && a.gpu_count !== first.gpu_count)) && !r.different.includes("hardware")) {
      r.different.push("hardware");
    }
    if (o.ask.candidates.length > 1 || choices.length > 1) {
      r.unconfirmed = r.unconfirmed.filter(k => k !== "alternatives");
      if (choices.length !== o.ask.candidates.length || !choices.every((c, i) => !i || matches(c, i))) r.different.push("alternatives");
    }
  }
  compare(r, "hf_revision", o.body.hf_revision, resolvedRevision(d.hf_revision));
  compare(r, "target", o.ask.target?.value, d.one_job?.target?.value);
  compare(r, "load", o.ask.target?.at_load, d.one_job?.target?.at_load);
  return r;
}

export function runNotice(r: Review, width = 80): string {
  const warning = "The run details do not confirm " + fields(r.unconfirmed) + ".";
  if (width < warning.length && !r.different.length && r.unconfirmed.length &&
      r.unconfirmed.every(k => k === "engine" || k === "engine_version")) {
    const subject = r.unconfirmed.length === 2 ? "Runtime and version" : r.unconfirmed[0] === "engine" ? "Runtime" : "Runtime version";
    return subject + " unconfirmed.";
  }
  return [
    ...(r.different.length ? ["This run differs from your request for " + fields(r.different) + "."] : []),
    ...(r.unconfirmed.length ? [warning] : []),
    ...(r.different.length ? ["Check the existing run page. Do not submit again."] : []),
  ].join(" ");
}
