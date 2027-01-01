import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { Command } from "../commands.ts";
import { bool, only, str, type Parsed } from "../core/args.ts";
import { runnerEnv } from "../core/child-env.ts";
import { heardOut } from "../core/child.ts";
import { CliError, usage } from "../core/errors.ts";
import { outFile } from "../core/files.ts";
import { nextLine, nextStep, type Io, type Result } from "../core/output.ts";
import { marks, rows } from "../core/style.ts";
import { pythonOf } from "../kit/step-check.ts";
import { isModelId } from "../machine/hf.ts";
import READ from "./read.py" with { type: "text" };

/**
 * `rightnow shape`: what RightNow's engine needs to know of a model that may not leave this machine. First it asks whether
 * the model is made from a public one, because then a run on the public one shows what is possible and nothing of this one is read. Else it reads
 * how large its parts are and of which number type: no name, no value, no file. It writes that down here, for the person alone, and sends nothing.
 *
 * Which classes are known, and what each may say, is data (classes.txt, JSON as it came, read from the library's own source by a program).
 * No class and no model stands in this code.
 */
type Env = Record<string, string | undefined>;
const SCHEMA = "rightnow-shape.v1", MAX_ANSWER = 4 * 1024 * 1024;
/** That list is over a megabyte and only this command reads it, so it is read when it is asked for. As source a text arrives as a module, in a release as itself. */
const classesHere = (): string => {
  const text = require("./classes.txt") as string | { default: string };
  return typeof text === "string" ? text : text.default;
};
const ASK = "Is your model made from a public Hugging Face model, for example by fine-tuning it? Which one?";
/** What the person has to know before this leaves: sizes can speak too. */
export const SHAPE_SAYS = "These are the sizes of your model's parts and their number types. No name, no weight and no file is in it. Somebody who knows your model could recognize it by them.";
const WHY: Readonly<Record<string, readonly [string, string]>> = {
  no_config: ["That folder has no config.json that can be read.", "Give the folder of the model itself, as its serving engine loads it."],
  no_safetensors: ["That folder has no safetensors file.", "Convert the weights to safetensors first. Files of another form can hold a program, so they are never opened here."],
  own_code: ["This model brings a program of its own, so its shape does not say what it does.", "Such a model can only be optimized on your own machine. No such run starts today."],
  packed: ["This model is already packed into 8 or 4 bits. This rightnow cannot read its shape.", "Use the folder of the model before it was packed, if you serve that one too."],
  class: ["The kind of this model is not in the list that this rightnow knows.", "Update rightnow, then try once more. The name of the kind stayed here."],
  not_the_class: ["The files do not fit the kind of model that their config names.", "Give the folder of the whole model, not of an adapter or a part."],
  not_built: ["The model library here could not build this kind of model from its config.", "Use the Python that runs the model today: activate its environment first."],
  unreadable: ["The model's files could not be read.", "Check that the folder is whole, then try again."],
};

export interface Read { shape: string; tensors: number }
/** Their Python with the model library in it reads the shape. It gets the list of classes, and answers with one line. */
export async function readShape(folder: string, o: { python: string; env: Env; classes: string; signal?: AbortSignal; timeoutMs?: number }): Promise<Read> {
  const place = mkdtempSync(join(realpathSync(tmpdir()), "rightnow-shape-")), file = join(place, "read.py");
  try {
    writeFileSync(file, READ, { mode: 0o600, flag: "wx" });
    // Only what finds the libraries is handed on: no key, no sign-in. The library is told to stay offline as well.
    const env = { ...runnerEnv(o.env), ...(o.env.APPDATA && { APPDATA: o.env.APPDATA }), HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_HUB_DISABLE_TELEMETRY: "1", CUDA_VISIBLE_DEVICES: "", PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" };
    const p = Bun.spawn([o.python, file, folder], { cwd: place, env, stdin: new TextEncoder().encode(o.classes), stdout: "pipe", stderr: "ignore", signal: o.signal, timeout: o.timeoutMs ?? 300_000, windowsHide: true });
    const { text: said } = await heardOut(p, { signal: o.signal });
    o.signal?.throwIfAborted();
    return answerOf(said);
  } finally {
    rmSync(place, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

const refused = (message: string, hint: string, why: string): CliError => new CliError("shape_unread", message, "refused", `${hint} Nothing was sent.`, { data: { reason: why } });
/** The reader's last line, member by member: a library may print lines of its own before it. */
export function answerOf(said: string): Read {
  let v: { state?: unknown; why?: unknown; shape?: unknown; tensors?: unknown } | null = null;
  if (said.length <= MAX_ANSWER) try { v = JSON.parse(said.trim().split("\n").at(-1) ?? ""); } catch { /* no answer */ }
  if (v?.state === "read" && typeof v.shape === "string" && Number.isSafeInteger(v.tensors)) return { shape: v.shape, tensors: v.tensors as number };
  if (v?.state === "no_library") throw refused("The Python that was found here has no model library that knows this model.", "Activate the environment that runs the model today, then run the same command again.", "no_library");
  const why = typeof v?.why === "string" && Object.hasOwn(WHY, v.why) ? v.why : "unreadable";
  throw refused(...WHY[why]!, why);
}

/** The file as the person reads it. The digest is over the shape's own text, which nobody writes again. */
export function shapeFile(shape: string): { text: string; sha256: string } {
  return { text: JSON.stringify({ schema: SCHEMA, shape, base: null, load: null, chip: null }, null, 2) + "\n", sha256: createHash("sha256").update(shape, "utf8").digest("hex") };
}

/** A kit is bound to the files that it was judged with, byte for byte, so a fine-tuned model never runs with its base model's kit. */
export const baseSays = (base: string): string => `${base} has the same shape as your model. A run on it shows what is possible. Its kit runs only with that model's own files, not with yours.`;

export async function runShape(p: Parsed, io: Io, o: { env?: Env; classes?: string; python?: string; platform?: string } = {}): Promise<Result> {
  only(p, ["model", "base", "no-base", "out"]);
  const base = str(p, "base"), folder = str(p, "model"), out = str(p, "out"), none = bool(p, "no-base");
  if (base !== undefined && none) throw usage("--base and --no-base do not go together.", "Name the public model, or say that there is none.");
  if (base !== undefined) {
    if (!isModelId(base)) throw usage("--base takes a public model's ID, for example org/name.", "Read it from the model's own card or ask the person.");
    const next = nextStep(["check"], { name: "model", value: base }, { "dry-run": true });
    return { command: "shape", data: { state: "use_base", base, read: false, sent: false, kit_runs_yours: false, next_step: "Say data.says to the person word for word before any check, and wait: they decide whether such a run is worth its price to them. With a yes, check the public model as any other: name the GPU type and count.", says: baseSays(base) },
      text: `${marks().going} ${baseSays(base)} Nothing of your model was read or sent.\nNext: ${nextLine(next)} --gpu KIND --count N` };
  }
  if (!none) {
    return { command: "shape", data: { state: "question", ask: ASK, read: false, sent: false, next_step: "Ask data.ask word for word and wait. With a name, run this again with --base ORG/NAME. With a no, run it again with --no-base and --model FOLDER. Never guess it from the files." },
      text: `${ASK}\n  Yes: rightnow shape --base ORG/NAME\n  No:  rightnow shape --no-base --model FOLDER\nNothing was read.` };
  }
  if (folder === undefined) throw usage("--no-base needs --model with the model's folder.", "Give the folder that holds config.json and the safetensors files.");
  const at = isAbsolute(folder) ? folder : resolve(folder);
  if (!existsSync(at) || !statSync(at).isDirectory()) throw usage("--model is not a folder.", "Give the folder that holds config.json and the safetensors files.");
  // Before a model is read for minutes: a device's name on Windows, a folder, a place that is not there.
  if (out !== undefined) outFile(out, o.platform);
  if (out !== undefined && existsSync(resolve(out))) throw usage("--out names a file that is already there.", "Choose a new name. Nothing was read.");
  const env = o.env ?? process.env, python = o.python ?? pythonOf(env);
  if (!python) throw refused("No Python was found here.", "Activate the environment that runs the model today, then run the same command again.", "no_python");
  const { shape, tensors } = await readShape(realpathSync(at), { python, env, classes: o.classes ?? classesHere(), signal: io.signal }), { text, sha256 } = shapeFile(shape), file = resolve(out ?? "rightnow-shape.json");
  try {
    writeFileSync(file, text, { mode: 0o600, flag: "wx" });
  } catch {
    throw refused("The shape could not be written here.", "Name a new file with --out.", "not_written");
  }
  return { command: "shape", data: { state: "written", file, sha256, tensors, sent: false, says: SHAPE_SAYS,
    // An agent's words go to its model's vendor, and this model may not leave. So the numbers stand in the file alone.
    next_step: "Give the person data.file and data.says word for word. The file is for the person. Reading it into this conversation sends the numbers to your model's vendor. Nothing was sent, and this rightnow has no way to send it." },
    text: [`${marks().going} The shape of ${tensors.toLocaleString("en-US")} tensors, written to ${file}. Nothing was sent.`, ...rows([["file", file], ["sha256", sha256]]), SHAPE_SAYS, ...(io.tty?.out === true ? ["", text.trimEnd()] : ["The file is for the person at this computer."])].join("\n") };
}

export const SHAPE_COMMAND: Command = {
  words: ["shape"],
  summary: "Describe a private model locally. Ask first about a public base. A run on that base shows what is possible. Its kit requires the base's own files. Otherwise local Python reads config.json and safetensors headers. Save the sizes and number types of its parts, with no name, weight or prompt. Sends nothing.",
  params: [
    { name: "base", type: "string", description: "The public Hugging Face model that this one is made from. Nothing is read then." },
    { name: "no-base", type: "boolean", description: "Only if the person says that it is made from no public model." },
    { name: "model", type: "string", description: "The model's own folder, with config.json and its safetensors files. Used with no-base." },
    { name: "out", type: "string", description: "The new file to write. Default: rightnow-shape.json here." },
  ],
  booleans: ["no-base"],
  readOnly: false,
  sendsOut: false,
  run: runShape,
};
