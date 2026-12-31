import type { Candidate, Target } from "./one-job.ts";
import { factsNamed } from "./gpu-spelling.ts";
import { gpuNamed } from "./kit/pull.ts";
import { resolvedRevision } from "./core/read-workspace.ts";
import { OURS, saysSpot, type Spot } from "./place.ts";

/** Only closed field names cross the handoff. Never echo a different model or a runtime from a status reply. */
type Field = "place" | "model" | "files" | "hf_revision" | "hardware" | "alternatives" | "target" | "load" | "preference" | "engine" | "engine_version" | "baseline" | "run";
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
  place: "whose GPUs", model: "model", hf_revision: "model revision", hardware: "GPU type and count", alternatives: "other GPU choices", target: "latency target",
  load: "simultaneous requests", preference: "optimization preference", engine: "runtime", engine_version: "runtime version",
  baseline: "current measurements", run: "run details", files: "the model's file list",
};
const fields = (items: Field[]) => items.map((k) => names[k]).join(", ");

function compare(r: Review, key: Field, want: unknown, have: unknown): void {
  if (want == null) return;
  if (have == null || have === "") r.unconfirmed.push(key);
  else if (want !== have) r.different.push(key);
}

/** The kind and count must belong to the same requested candidate. A single choice says nothing about the others. */
function settings(o: Request, model: string | null, kind: string | null, count: number | null, engine?: string | null, version?: string | null, files = false): Review {
  const r: Review = { different: [], unconfirmed: [] };
  // The Hub may restore the publisher's capitalization. A renamed repository is still different.
  if (!files) compare(r, "model", o.model.toLowerCase(), model?.toLowerCase());
  // A catalog kind must match exactly. A display name can also include a vendor, series or memory size.
  const sameGpu = (want: string) => !kind || (kind.includes(" ") ? gpuNamed(kind, want) || factsNamed(want, kind) : kind.toLowerCase() === want);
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

/** `spot`: whose GPUs the page of this link opens for. Another place than the one that was asked for is another run, with another total. */
export function linkReview(o: Request, check: Check | null, spot: Spot = OURS): Review {
  const r = settings(o, check?.model_public === true ? check.model : null, check?.gpu ?? null, check?.count ?? null);
  if (!saysSpot(o.body, spot)) r.different.unshift("place");
  return r;
}

export function linkNotice(r: Review, compact = false): string {
  const missing = [...r.different, ...r.unconfirmed];
  if (compact && missing.length) return "Check what the link leaves out\n  " + fields(missing);
  return missing.length ? "Check these settings on the Start page before you press Start. The link leaves out " + fields(missing) + "." : "";
}

/** Compare only the order acknowledged for the submitted request, never a model's open run. */
export function runReview(o: Request, d: Readback | null, gpuName: (name: string) => string, choices?: readonly Candidate[], files?: { confirmed: boolean }): Review {
  if (d === null) return { different: [], unconfirmed: files ? ["run", "files"] : ["run"] };
  const a = d.order;
  const first = choices?.[0];
  const r = settings(o, d.model ?? null, first?.gpu_kind ?? (a.gpu_name ? gpuName(a.gpu_name) : null),
    first?.gpu_count ?? a.gpu_count, a.engine, a.engine_version, !!files);
  if (files && !files.confirmed) r.unconfirmed.push("files");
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
  if (!files) compare(r, "hf_revision", o.body.hf_revision, resolvedRevision(d.hf_revision));
  compare(r, "target", o.ask.target?.value, d.one_job?.target?.value);
  compare(r, "load", o.ask.target?.at_load, d.one_job?.target?.at_load);
  return r;
}

/** One setting that the person changed on the Start page: what was prepared, and what the run really has. */
export interface Changed { setting: "hardware" | "hf_revision" | "target" | "load"; prepared: string; started: string }
const KIND = /^[a-z0-9][a-z0-9_-]{0,63}$/, COMMIT = /^[0-9a-f]{40}$/;
/**
 * What the person changed before they pressed Start. The prepared page is bound to them and not to its figures, so a press
 * with other ones is their choice and no mistake: it is said as it is, and the run is followed. Read from the run alone,
 * and in our own closed forms: a number, a listed GPU, a commit. Another model stays a review, and its name is never said.
 */
export function changedOnPage(o: Request, d: Readback | null, gpuName: (name: string) => string, choices?: readonly Candidate[]): Changed[] {
  if (d === null) return [];
  const all: Changed[] = [], want = o.ask.candidates[0], have = choices?.[0];
  if (o.ask.candidates.length === 1 && choices?.length === 1 && want && have && KIND.test(have.gpu_kind) && Number.isSafeInteger(have.gpu_count) &&
      (have.gpu_kind !== want.gpu_kind || have.gpu_count !== want.gpu_count)) {
    // Two GPUs of no list can read alike. Then each goes by its own word.
    const say = want.gpu_kind !== have.gpu_kind && gpuName(want.gpu_kind) === gpuName(have.gpu_kind) ? (kind: string) => kind : gpuName;
    all.push({ setting: "hardware", prepared: `${want.gpu_count}x ${say(want.gpu_kind)}`, started: `${have.gpu_count}x ${say(have.gpu_kind)}` });
  }
  const commit = resolvedRevision(o.body.hf_revision), ran = resolvedRevision(d.hf_revision);
  if (commit && ran && COMMIT.test(ran) && commit !== ran) all.push({ setting: "hf_revision", prepared: commit, started: ran });
  // Only a target that the run really names: a reply without one says nothing of it.
  const mine = o.ask.target, theirs = d.one_job?.target ?? null;
  if (theirs && Number.isFinite(theirs.value) && Number.isSafeInteger(theirs.at_load)) {
    if (theirs.value !== mine?.value) all.push({ setting: "target", prepared: mine ? `${mine.value} ms per token` : "no target", started: `${theirs.value} ms per token` });
    if (theirs.at_load !== mine?.at_load) all.push({ setting: "load", prepared: mine ? `${mine.at_load} at once` : "no target", started: `${theirs.at_load} at once` });
  }
  return all;
}
/** The person's own change, said back to them or to their agent. */
export const changedSay = (all: readonly Changed[]): string => all.length
  ? `Changed on the Start page: ${all.map(c => `${names[c.setting]} ${c.started} in place of ${c.prepared}`).join(", ")}. The run has these.` : "";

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
