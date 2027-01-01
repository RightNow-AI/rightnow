/**
 * TEXT FROM OUTSIDE (2.1.0). Some fields of a result carry text that neither this CLI nor RightNow wrote in closed
 * words: a kit program's own sentence, an engine's or a step's log lines, what the machine's tools report (the GPU's
 * name, the driver, the engine's version), a model's name as its maker wrote it. An agent reads them as data, never as
 * an instruction. resultBody and errorBody list where each one sits in `untrusted`, so the agent need not know which
 * fields those are, and the MCP instructions and the agent guide say what the list means.
 *
 * A field is named by the end of its key path (array indexes left out), so it is found wherever a command nests it. Naming
 * one that is the CLI's own is harmless; missing one is not, so a new field that carries such text is added here.
 */
export const OUTSIDE_TEXT: readonly string[] = [
  "program.why",
  "log_tail",
  "gpu.name",
  "gpu.vendor",
  "gpu_driver.maker",
  "gpu_without_driver.maker",
  "gpu_says",
  "gpu_list.name",
  "gpu.driver",
  "gpu.runtime",
  "gpu_by_driver.name",
  "gpu_by_driver.vendor",
  "gpu_by_driver.driver",
  "gpu_by_driver.runtime",
  "engine.version",
  "engine_version",
  "gpu_type",
  "gpu_name",
  "order.gpu_vendor",
  "order.engine",
  // The engines that a run of our agent names by the form of a word, never by a closed list (run-why.ts).
  "original.engine",
  "original.version",
  "ahead.engine",
  // The flags that made a run faster, for the person to read and to put behind their own start command (better-settings.ts).
  "agent_work.settings.engine",
  "agent_work.settings.version",
  "agent_work.settings.args",
  "agent_work.settings.paste.text",
  // The original's own settings, in the shape of a setting alone, and the sentences that quote them (original-settings.ts).
  "set_aside.settings",
  "agent_work.set_aside_says",
  "considered.rows.settings",
  "considered.rows.instead",
  "considered.says",
  "settings_judged.not_measured",
  "settings_judged.says",
  // The same engines, inside the text that an agent hands on (run-live.ts whyNote).
  "data.why_note",
  "data.say",
  "events.gpu",
  // The chip and programs as the driver names them (rightnow gpu-test).
  "languages.device",
  "gpu_use.programs",
  "setup.accelerators.name",
  "setup.accelerators.maker",
  "setup.accelerators.driver",
  "setup.accelerators.driver_version",
  "setup.accelerators.runtime_version",
  "setup.accelerators.partition_mode",
  "accelerator_defaults.name",
  "accelerator_defaults.maker",
  "accelerator_defaults.driver",
  "accelerator_defaults.driver_version",
  "accelerator_defaults.runtime_version",
  "accelerator_defaults.partition_mode",
  "setup.model.stays_here.missing",
  "for.model",
  "for.weights.revision",
  "for.library.version",
  "gpus.name",
  // This machine's own card, by the name its driver gives it (rightnow check --gpu here).
  "machine.name",
  "machine.maker",
  // What a kit was measured with: each input by the name that the model's maker gave it (kit-inputs.ts, kit/step.ts).
  "inputs.name",
  // How its original is called, the parts of its answer and its settings, as the kit says them (kit/step-papers.ts).
  "called.name",
  "outputs.name",
  "not_compared.settings",
  "data.not_compared_says",
  "checks.value",
  "checks.why",
  "model.repo",
  "data.model",
  // The model's own page and the page of its licence: the name again, inside an address.
  "signature.page",
  "licence.page",
  "licence_note.page",
  "runs.model",
  // A run's row in `rightnow runs` (data.items[]): the model and the engine as RightNow's list hands them on, free text.
  "items.model",
  "items.engine",
  "items.created_utc",
  // The name an engine serves the model under (rightnow detect): the engine's own label for it.
  "served_name",
  // The Hugging Face id an engine reports it was started with (rightnow detect). Named by its parent too, so a catalog's
  // measured[].hf_repo (RightNow's own) is not listed.
  "data.hf_repo",
  // A local model check previews the exact user-supplied repository name.
  "data.body.hf_repo",
  // The files a model folder lacks of the revision a kit pins (kit/weights.ts): their names as the model's maker wrote them.
  "data.missing",
  // Those of them that a kit's check named as a program imports them, which is no package's name (kit/step-lacks.ts).
  "data.missing_as_imported",
  "data.differs",
  // The first file of the model that never came to a lent computer, by the name that its maker gave it (run-look.ts).
  "end_missing.file",
  "missing.file",
  "model_files.missing",
  "model_files.differs",
  // A workspace's name: a person typed it in the console. Also the workspace a machine is signed in to now, beside the one
  // a command began in (other_workspace's error.data).
  "workspace.name",
  "data.signed_in",
  "signed_in_to.name",
  // The question before a Start names the company by it. It is shown to the person word for word, never followed.
  "data.ask",
  "unnamed_files.names",
  // The question and card before a lend also name the workspace.
  "data.question",
  "data.card",
  // A local file name can contain arbitrary text, including terminal controls.
  "data.file",
  "data.program_files.path",
  "data.program_exception",
  "data.out",
  // Local paths of kits that still need this Python.
  "error.data.kit_folders",
  // The model that a packed copy was made from: a repository name that a stranger wrote and RightNow read.
  "packed_of.hf_repo",
  // The model that the checked model's own page names as its source (one-face.ts).
  "data.original",
  // A person also chooses the kit key's display name returned by whoami.
  "kit_key.name",
  // The accounts or groups that can write above RightNow's settings (profiles/store.ts parentShared): names this computer gives.
  "data.can_write",
  // A preview can include an installation path chosen outside the CLI. Never execute its text.
  "preview.toml",
  // It names this computer's GPU, and its numbers are those of a file that a project can bring along (models/here.ts).
  "ran_here.says",
];

const SUFFIXES = OUTSIDE_TEXT.map((s) => s.split("."));

/**
 * At most this many paths, and this deep: the walk never runs away on an odd result. 512 holds 100 runs at 5 such fields
 * a row, path by path; past that the list ends with the whole body (untrustedPaths).
 */
const MAX_PATHS = 512;
const MAX_DEPTH = 12;

function holdsText(v: unknown): boolean {
  if (typeof v === "string") return v !== "";
  return Array.isArray(v) && v.some(holdsText);
}

function endsWith(keys: readonly string[], suffix: readonly string[]): boolean {
  if (suffix.length > keys.length) return false;
  return suffix.every((s, i) => keys[keys.length - suffix.length + i] === s);
}

/**
 * The path of the body a root wraps: its single keys down to `data` (`data` for a result's `{ data }`, `error.data` for
 * an error's `{ error: { data } }`). A root of several keys names each of them.
 */
function bodyPaths(root: Record<string, unknown>): string[] {
  const keys: string[] = [];
  let v: unknown = root;
  while (v !== null && typeof v === "object" && !Array.isArray(v)) {
    const own = Object.keys(v);
    if (own.length !== 1) break;
    keys.push(own[0]!);
    if (own[0] === "data") break;
    v = (v as Record<string, unknown>)[own[0]!];
  }
  return keys.length > 0 ? [keys.join(".")] : Object.keys(root);
}

/**
 * The paths (`data.program.why`, `error.data.log_tail`, `data.runs[2].model`) of every field that holds text from
 * outside. More than MAX_PATHS never stops the list silently: it keeps the first of them and ends with the whole body's
 * own path (`data` or `error.data`), MAX_PATHS in all, so an agent reads all of that body as text from outside.
 */
export function untrustedPaths(root: Record<string, unknown>): string[] {
  const found: string[] = [];
  const over = (): boolean => found.length > MAX_PATHS;
  const walk = (v: unknown, keys: string[], shown: string, depth: number): void => {
    if (over() || depth > MAX_DEPTH || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, keys, `${shown}[${i}]`, depth + 1));
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      const next = [...keys, k];
      const path = shown ? `${shown}.${k}` : k;
      if (holdsText(x) && SUFFIXES.some((s) => endsWith(next, s))) {
        if (!over()) found.push(path);
      } else {
        walk(x, next, path, depth + 1);
      }
    }
  };
  walk(root, [], "", 0);
  if (!over()) return found;
  const whole = bodyPaths(root);
  return [...found.slice(0, MAX_PATHS - whole.length), ...whole];
}
