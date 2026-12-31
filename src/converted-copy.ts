import { resolvedRevision } from "./core/read-workspace.ts";
import { usage } from "./core/errors.ts";
import { nextStep, type Next, type Result } from "./core/output.ts";

export const COPY_QUESTION = "This model has only older files. Hugging Face holds a converted copy that its author has not confirmed. Use it?";
export const COPY_NOTICE = 'Measured on Hugging Face\'s converted copy. Its author has not confirmed it. "The original" means that copy.';
/** Where a mark is there and this version cannot read it. */
export const COPY_UNREAD = "This version cannot read whose model files were measured. Run rightnow upgrade, then look again.";
export const MAKE_COPY = "Hugging Face can make one: https://huggingface.co/spaces/safetensors/convert. Then check again.";

/** The yes was for a pair of commits that no longer stands, and no other copy is offered in its place. */
export const COPY_ENDED = "That converted copy is no longer offered, so the yes to it has ended.";
export const COPY_GONE = `${COPY_ENDED} Check the model itself again without it.`;
export const copyIsGone = (r: Result): boolean => String((r.data as { next_step?: unknown } | null)?.next_step ?? "").includes(COPY_GONE);

/** What a question about the check or about Start says of the commit that it names: nobody says yes to a copy without reading that it is one. */
export const COPY_IS = "Hugging Face's converted copy that its author has not confirmed";
export const copySends = (copy: CopyCommits) => `that this commit is ${COPY_IS}, in place of the model's own commit ${copy.model_commit}`;

export interface CopyCommits { model_commit: string; copy_commit: string }
export interface ConvertedCopy extends CopyCommits { files: number; bytes: number }
/** Without the two commits: a mark is there that this version cannot read, and `says` says so. */
export interface MeasuredCopy extends Partial<CopyCommits> { says: string }

export function chosenCopy(model_commit: string | undefined, revision: string | undefined): CopyCommits | undefined {
  if (model_commit === undefined) return;
  if (!resolvedRevision(model_commit) || !revision || !resolvedRevision(revision))
    throw usage("--converted-copy-of needs --revision and two full commits.", "Use exactly 40 lowercase hexadecimal characters for each commit.");
  return { model_commit, copy_commit: revision };
}

export function copyFlags(copy: CopyCommits) {
  return { revision: copy.copy_commit, "converted-copy-of": copy.model_commit };
}

/** What a person's yes to the copy is for: these two and no others. */
export const copyPair = (copy: CopyCommits) => `The model's own commit: ${copy.model_commit}\nIts converted copy:     ${copy.copy_commit}`;

// Read only the closed form for this answer. No sentence from the service crosses this boundary.
function fields(value: unknown, count: number) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== count) return;
  const raw = value as Record<string, unknown>;
  const model_commit = resolvedRevision(raw.model_commit), copy_commit = resolvedRevision(raw.copy_commit);
  if (model_commit && copy_commit) return { raw, commits: { model_commit, copy_commit } };
}

const positive = (n: unknown, max: number): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= max;
const sentence = (s: unknown) => typeof s === "string" && s.length <= 4096 && !!s.trim();

export function readCopy(value: unknown, offer: boolean): ConvertedCopy | undefined {
  const parts = fields(value, offer ? 5 : 4);
  if (!parts) return;
  const { files, bytes, question } = parts.raw;
  if ((offer && !sentence(question)) || !positive(files, 1_000_000) || !positive(bytes, 1_000_000_000_000_000)) return;
  return { ...parts.commits, files, bytes };
}

/** The first mark that reads, of all the places where one can stand. One that is there and does not read is said, and never passed over in silence. */
export function measuredCopy(...values: readonly unknown[]): MeasuredCopy | undefined {
  for (const value of values) {
    const parts = fields(value, 3);
    if (parts && sentence(parts.raw.says)) return { ...parts.commits, says: COPY_NOTICE };
  }
  return values.some(v => v !== undefined && v !== null) ? { says: COPY_UNREAD } : undefined;
}

export function olderFiles(raw: Record<string, unknown>): boolean {
  return [raw.not_yet, raw.why, raw.cannot_start].includes("weights_pickle_only");
}

/** RightNow's own word that it takes a converted copy of such a model. Only exactly true counts, and only beside that reason. */
export function takesCopy(raw: Record<string, unknown>): { takes_converted_copy?: true } {
  return raw.takes_converted_copy === true && (olderFiles(raw) || raw.why_exact === "weights_pickle_only") ? { takes_converted_copy: true } : {};
}

/** A copy can lead on from this answer. Without that word and without an offer nothing of a copy is read or said. */
export function copyLeads(raw: Record<string, unknown>): boolean {
  return takesCopy(raw).takes_converted_copy === true || (olderFiles(raw) && readCopy(raw.converted_copy, true) !== undefined);
}

/** A later question about Start may also have ifYes and converted_copy. */
export function copyOffered(r: Result): ConvertedCopy | undefined {
  const data = r.data as { ask?: unknown; converted_copy?: unknown } | undefined;
  if (r.ifYes && data?.ask === COPY_QUESTION) return readCopy(data.converted_copy, false);
}

export const recordCopy = (commit: string) => `Record the call again with the converted copy's commit ${commit}.`;
/** That recording, in the place of the one of the other commit. It carries both commits, or the check after it would leave out that the model is a copy. */
export const recordCopyStep = (model: string, copy: CopyCommits, path: string, whose: "theirs" | "example", choices?: string): Next =>
  nextStep(["models"], { name: "model", value: `${model}@${copy.copy_commit}` }, { new: path, program: whose, force: true, "converted-copy-of": copy.model_commit, "check-with": choices });
