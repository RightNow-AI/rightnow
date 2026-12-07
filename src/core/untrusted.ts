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
  "gpu.driver",
  "gpu.runtime",
  "engine.version",
  "engine_version",
  "gpu_type",
  "gpu_name",
  "gpus.name",
  "checks.value",
  "checks.why",
  "model.repo",
  "data.model",
  "runs.model",
  // The name an engine serves the model under (rightnow detect): the engine's own label for it.
  "served_name",
  // The Hugging Face id an engine reports it was started with (rightnow detect). Named by its parent too, so a catalog's
  // measured[].hf_repo (RightNow's own) is not listed.
  "data.hf_repo",
  // A workspace's name: a person typed it in the console.
  "workspace.name",
];

const SUFFIXES = OUTSIDE_TEXT.map((s) => s.split("."));

/** At most this many paths, and this deep: a result is small, and the walk never runs away on an odd one. */
const MAX_PATHS = 64;
const MAX_DEPTH = 12;

function holdsText(v: unknown): boolean {
  if (typeof v === "string") return v !== "";
  return Array.isArray(v) && v.some((x) => typeof x === "string" && x !== "");
}

function endsWith(keys: readonly string[], suffix: readonly string[]): boolean {
  if (suffix.length > keys.length) return false;
  return suffix.every((s, i) => keys[keys.length - suffix.length + i] === s);
}

/** The paths (`data.program.why`, `error.data.log_tail`, `data.runs[2].model`) of every field that holds text from outside. */
export function untrustedPaths(root: Record<string, unknown>): string[] {
  const found: string[] = [];
  const walk = (v: unknown, keys: string[], shown: string, depth: number): void => {
    if (found.length >= MAX_PATHS || depth > MAX_DEPTH || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, keys, `${shown}[${i}]`, depth + 1));
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      const next = [...keys, k];
      const path = shown ? `${shown}.${k}` : k;
      if (holdsText(x) && SUFFIXES.some((s) => endsWith(next, s))) {
        if (found.length < MAX_PATHS) found.push(path);
      } else {
        walk(x, next, path, depth + 1);
      }
    }
  };
  walk(root, [], "", 0);
  return found;
}
