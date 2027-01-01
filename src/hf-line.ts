import { existsSync, readdirSync } from "node:fs";
import { delimiter, join } from "node:path";
import { childEnv, runChild } from "./core/child.ts";
import { homeFolder } from "./core/files.ts";
import { commandLine } from "./core/output.ts";
import { isSystemProgram } from "./core/programs.ts";
import { enginePythons } from "./machine/doctor.ts";
import { pythonFiles } from "./machine/python-files.ts";
import { keepsRoot } from "./own/road.ts";

/**
 * How the line that gets a model (hfLine, core/packages.ts) starts here. RightNow fetches no weights: the person does, with Hugging Face's own
 * command. A fresh computer has no `hf` by its name, but a Python that a kit or a run goes with often holds that command.
 * So a line for this very computer starts it by that Python, and every other line says once where `hf` comes from.
 */
type Env = Record<string, string | undefined>;

/** Exit 0 where this Python holds Hugging Face's own command. It is looked for and not started. */
export const HF_IN = "import importlib.util as u, sys\ntry: found = u.find_spec('huggingface_hub.cli.hf') is not None\nexcept Exception: found = False\nsys.exit(0 if found else 3)";
/**
 * Hugging Face's own command as this very computer can start it: by a Python that holds it, wherever a shell stands and
 * whatever it finds by a name. Null: that Python has none, or gave no answer.
 */
export async function hfHere(o: { python: string; env: Env; signal?: AbortSignal }): Promise<string | null> {
  const found = await runChild([o.python, "-I", "-B", "-c", HF_IN], { timeoutMs: 20_000, env: childEnv(o.env), signal: o.signal }).then(r => r.code === 0, () => false);
  return found ? hfLineOf(o.python) : null;
}

/** The same for a look by itself, which starts no Python outside the system's own folders: there the packages of that Python are read. */
export const hfSeen: typeof hfHere = async o => isSystemProgram(o.python, { env: o.env }) ? hfHere(o)
  : pythonFiles(o.python).holds("huggingface_hub/cli/hf.py") ? hfLineOf(o.python) : null;
const hfLineOf = (python: string): string => commandLine([python, "-I", "-m", "huggingface_hub.cli.hf"]);

/** Where the hf command comes from, for a computer that has none yet. */
const PIP = `${process.platform === "win32" ? "py" : "python3"} -m pip install`;
export const HF_FROM = `If hf is not here yet: ${PIP} huggingface_hub`;
/** For one that is here and too old. */
export const HF_UPDATE = `Update Hugging Face's tool: ${PIP} -U huggingface_hub`;

/** How a line starts Hugging Face's command, and the one sentence that stands beside it where nobody knows that it is there. */
export interface HfStart { start: string; help: string | null }
/** For a line that goes to another computer, or where nothing was looked for. */
export const HF_ELSEWHERE: HfStart = { start: "hf", help: HF_FROM };

/** Windows keeps stand-ins of its own for python in the folder of its store: they open the store and are no Python. */
const ofStore = (folder: string): boolean => /[\\/]Microsoft[\\/]WindowsApps[\\/]?$/i.test(folder);
/** The machine's Python, as a kit's check and its server start it. A real one comes before the store's, by whichever of the two names it goes. */
export function pythonOf(env: Env): string | null {
  const folders = (env.PATH ?? "").split(delimiter);
  for (const some of [folders.filter(f => !ofStore(f)), folders.filter(ofStore)]) {
    // A Windows environment usually has only python.exe. A later python3.exe must not take its place.
    for (const PATH of process.platform === "win32" ? some : [some.join(delimiter)]) {
      if (!PATH) continue;
      const found = Bun.which("python3", { PATH }) ?? Bun.which("python", { PATH });
      if (found !== null) return found;
    }
  }
  return null;
}
/** The Python that rightnow connect laid here last: the one that hfThere starts too. A computer without a home has none. */
export function laidPython(env: Env, home: (env: Env) => string = homeFolder): string | null {
  try { const root = join(home(env), ".rightnow", "python"); return readdirSync(root).toSorted().map(name => join(root, name, "python", "bin", "python3")).findLast(p => existsSync(p)) ?? null; } catch { return null; }
}
/** The first Python here that holds the command: the one that a kit's programs start with, then the ones behind the engines on PATH. Where neither does and no `hf` is here by its name, the one that a run of theirs left here. */
export async function hfStart(env: Env, signal?: AbortSignal, holds: typeof hfHere = hfHere, keeps: typeof keepsRoot = keepsRoot): Promise<HfStart> {
  for (const python of new Set([pythonOf(env), ...enginePythons(env.PATH ?? "")])) {
    const start = python === null ? null : await holds({ python, env, signal });
    if (start !== null) return { start, help: null };
  }
  if (Bun.which("hf", { PATH: env.PATH ?? "" })) return { start: "hf", help: null };
  const laid = laidPython(env), kept = laid === null ? null : keeps(env);
  // Root neither starts that one nor reads a line that would. It reads why, with the step, and the other way to the command.
  if (kept) return { start: HF_ELSEWHERE.start, help: `${kept.message} ${kept.hint!.replace(/^Nothing was started\. /, "")}\n${HF_FROM}` };
  const start = laid === null ? null : await holds({ python: laid, env, signal });
  return start === null ? HF_ELSEWHERE : { start, help: null };
}

/** What stands after a line in a hint: the sentence where one is needed, else nothing. */
export const hfHelp = (how: HfStart, before = " "): string => how.help === null ? "" : `${before}${how.help}`;
