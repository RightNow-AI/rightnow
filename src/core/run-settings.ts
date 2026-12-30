import { createHash } from "node:crypto";
import type { RunData } from "../remote.ts";
import type { Candidate } from "../one-job.ts";
import { CliError } from "./errors.ts";

// For copies of a run command only. No stored state, authorization, or claim that
// the buyer selected any of these values. A digest does not hide guessable inputs.
const legacy = /^v1\.[0-7][0-9a-f]\.[A-Za-z0-9_-]{43}(?:\.[A-Za-z0-9_-]{43})?$/;
// V2 includes the ordered hardware choices from detail instead of two display
// labels. Neither label bit (4 or 8) belongs in the summary mask.
const stable = /^v2\.[0-7][0-3]\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}(?:\.[A-Za-z0-9_-]{43})?$/;
const digest = (values: unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("base64url");
// A registered Start already binds the approved list to its order. Keep both
// checks on a retry, including when the status omits the list or changes its alias.
const filesPart = /^f1\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}(?=\.|$)/;
export const fileSelection = (id: string, files: string): string =>
  `f1.${digest(["rightnow.order.v1", id])}.${digest(["rightnow.files.v1", id, files])}`;
export const selectedFiles = (settings?: string): string | undefined => settings?.match(filesPart)?.[0];
function observedFields(settings: string): string {
  const files = selectedFiles(settings);
  return files ? settings.slice(files.length + 1) : settings;
}
export function checkedRunSettings(v: unknown): string | undefined {
  if (typeof v !== "string") return;
  const other = observedFields(v);
  return selectedFiles(v) === v || legacy.test(other) || stable.test(other) ? v : undefined;
}
export const hasRunDetail = (settings?: string): boolean => !!settings && observedFields(settings).split(".").length >= 4;

function different(id: string, what: string): never {
  throw new CliError("run_identity_mismatch", "Run " + id + " could not confirm the original " + what + ".", "failed",
    "Check the same run and workspace in the console. Do not submit again.", { data: { id } });
}

export function checkRunFiles(id: string, settings: string | undefined, reported: string | boolean | null | undefined): void {
  const selected = selectedFiles(settings);
  if (selected && (selected.split(".")[1] !== digest(["rightnow.order.v1", id]) || reported === false || reported === null ||
      (typeof reported === "string" && fileSelection(id, reported) !== selected))) different(id, "file list");
}

/** Compare only order fields present on the previous read. New facts can fill
 * gaps. Best fit, chosen kit, progress, and measured results are independent.
 * Keep the choices and target separate so a summary poll need not refetch detail. */
export function runSettings(d: RunData, previous?: string, requireDetail = false, goal = d.one_job?.target, choices?: readonly Candidate[], files?: string | boolean | null): string | undefined {
  checkRunFiles(d.id, previous, files);
  const selection = selectedFiles(previous) ?? (typeof files === "string" ? fileSelection(d.id, files) : undefined);
  const order = d.order;
  const label = (s?: string | null) => s?.trim().replace(/\s+/g, " ").toLowerCase() || null;
  // This tuple and the mask order belong to v1. Never reuse an observation
  // as --revision, --run-model-sha256 or any argument of an order.
  const fields = [d.model?.toLowerCase(), d.hf_revision, label(order?.gpu_vendor), label(order?.gpu_name),
    order?.gpu_count, order?.engine, order?.engine_version];
  const [version, priorMask, priorHash, fourth, fifth] = previous ? observedFields(previous).split(".") : [];
  const priorChoices = version === "v2" ? fourth : undefined;
  const priorTarget = version === "v2" ? fifth : fourth;
  const hash = (mask: number, target?: string, hardware?: string) => digest([
    ...(hardware ? ["rightnow.run-settings.v2", hardware] : ["rightnow.run-settings.v1"]),
    d.id, mask, target, ...fields.map((field, i) => mask & (1 << i) ? field : null)]);
  if (priorMask && hash(parseInt(priorMask, 16), priorTarget, priorChoices) !== priorHash) {
    different(d.id, "model, hardware or runtime");
  }
  const observedChoices = choices?.length ? digest(["rightnow.run-hardware.v1", d.id,
    ...choices.map(c => [c.gpu_kind, c.gpu_count])]) : undefined;
  if (priorChoices && (observedChoices || requireDetail) && observedChoices !== priorChoices) different(d.id, "GPU types and counts");
  const observed = goal ? digest(["rightnow.run-target.v1", d.id, goal.metric, goal.value, goal.at_load]) : undefined;
  if (priorTarget && (observed || requireDetail) && observed !== priorTarget) different(d.id, "target and load");
  const hardware = observedChoices ?? priorChoices;
  const target = observed ?? priorTarget;
  // Detail can be the first reply that identifies the list. From then on, omit both public identity fields.
  const known = fields.reduce<number>((mask, field, i) => field == null || (i < 2 && (selection || files === true)) ? mask : mask | (1 << i), 0);
  const mask = hardware ? known & ~0b1100 : known;
  if (!mask && !target && !hardware) return selection;
  return [...(selection ? [selection] : []), hardware ? "v2" : "v1", mask.toString(16).padStart(2, "0"), hash(mask, target, hardware),
    ...(hardware ? [hardware] : []), ...(target ? [target] : [])].join(".");
}
