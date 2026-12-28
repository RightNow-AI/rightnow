import type { CliError } from "./core/errors.ts";

/** A yes says exactly what was checked. A no only names the check. The refusal supplies the reason. */
const WORDS = {
  model_found: ["Model and version", "We read the model and its commit at the source."],
  model_access: ["Access to the model", "We can access the model."],
  model_files: ["Model files", "The model has weights and lists every file the run loads."],
  gpu_memory: ["GPU memory for the weights", "The weights fit in GPU memory by size."],
  setup_open: ["Model and GPU", "A run can start with this model on this GPU."],
  computer_ready: ["Computer on loan", "Your computer is connected and lent for the run."],
  computer_gpu: ["GPUs on your computer", "Your computer has the right GPU type and count."],
  computer_space: ["Separate space for the run", "We tested and accepted the separate space when you lent the computer."],
  computer_hours: ["Time on loan", "You lent the computer for longer than the run can take."],
  free_place: ["Free place", "A place is free now."],
  computer_download: ["Model download", "Your computer can get the model files from their source."],
  computer_disk: ["Disk space", "Your computer has room for the model files on disk."],
  computer_memory: ["Free memory", "Your computer has enough free memory now."],
  original_runs: ["Original model", "The original model started on your computer once."],
} as const;

export const CHECK_IDS = Object.keys(WORDS) as (keyof typeof WORDS)[];
export const CHECK_LIMIT = 20;
export interface CheckedRow { id: keyof typeof WORDS; said: "yes" | "no" | "not_tried"; says: string }

/** Validate the whole wire list, including rows we won't show. No server sentence crosses this boundary. */
export function readChecks(value: unknown): CheckedRow[] | undefined {
  if (!Array.isArray(value) || value.length > CHECK_LIMIT) return;
  const rows: CheckedRow[] = [], seen = new Set<string>();
  let stopped = false;
  for (const row of value) {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 2 ||
        !Object.hasOwn(row, "id") || !Object.hasOwn(row, "said")) return;
    const { id, said } = row as Record<string, unknown>;
    if (typeof id !== "string" || typeof said !== "string") return;
    if (said === "no") {
      if (stopped) return;
      stopped = true;
    }
    if (!Object.hasOwn(WORDS, id) || seen.has(id)) continue;
    seen.add(id);
    const known = id as CheckedRow["id"], [name, yes] = WORDS[known];
    rows.push({ id: known, said: said === "yes" || said === "no" ? said : "not_tried",
      says: said === "yes" ? yes : said === "no" ? name : `${name}, not tried yet.` });
  }
  return rows.length ? rows : undefined;
}

export const hasNo = (rows?: readonly CheckedRow[]) => rows?.some(row => row.said === "no") === true;
export const hasMemory = (rows?: readonly CheckedRow[]) => rows?.some(row => row.id === "gpu_memory") === true;
/** A limit on the size of a request says more than the size of the weights. */
export const specificFit = (candidate?: { room?: { word?: string } | null }) =>
  candidate?.room?.word === "may_fit" || candidate?.room?.word === "fits_smaller";
export const CHECKED_TITLE = "Checked before you pay";
export const CHECKED_STEP = `Show the person "${CHECKED_TITLE}" with each data.checked[].says word for word, once, before the Start page link: a no first, with its reason and next step. A not_tried stops nothing. Skip a fit sentence that it covers.`;

/** Only for CLI data, after readChecks. Other commands can use the word for a different fact. */
export function checkedOf(data: unknown): CheckedRow[] | undefined {
  const rows = (data as { checked?: CheckedRow[] } | null)?.checked;
  return Array.isArray(rows) ? rows : undefined;
}

/** Preserve the refusal's code, hint, retry rules and any terminal wording when adding its checks. */
export function checkedError(error: CliError, checked: CheckedRow[] | undefined): CliError {
  if (checked && checked !== error.data?.checked) {
    const step = CHECKED_STEP.replace("data.checked", "error.data.checked");
    Object.assign(error, { data: { ...error.data, checked, next_step: [step, error.data?.next_step].filter(Boolean).join(" ") } });
  }
  return error;
}
