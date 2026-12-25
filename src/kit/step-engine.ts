import { readFileSync, statSync } from "node:fs";
import { delimiter, join } from "node:path";
import { CliError, usage } from "../core/errors.ts";
import { shellQuote } from "../core/output.ts";
import { notWith, ownLineProblem, type OwnWhy } from "./step-engine-line.ts";

/**
 * A kit whose kernel works inside the engine that the person runs already. Nothing is installed and nothing of theirs is
 * changed: one variable in front of their own start line lets the engine find the kit, and leaving it out is the way back.
 * This CLI starts no engine for it. It reads what the kit fits, gives the word, and says whether the kernel is at work.
 *
 * Here is what a person gets: the word in each form, and what is said before their yes. The form of the kit is held in
 * kit/step-engine-form.ts, a start line in kit/step-engine-line.ts, and what this machine says is in kit/step-engine-here.ts.
 */

/** Closed: a kit of this kind is refused whole, and nothing of it is run. Security attacks a real one first. */
export const ENGINE_KITS = { open: false };
export const notOpen = (): CliError => new CliError("kit_not_ready", "This version of rightnow does not open this kind of kit yet.", "refused", "Nothing of it was run. Your own engine runs as before.", { retry: false });

export interface StepEngine {
  name: string;
  /** Exactly these, and no range. */
  versions: string[];
  /** Files of the engine that hold what the kernel answers for, below the folder in which its package lies. */
  files: { path: string; sha256: string }[];
  /** The kit's one zip, by its path in the kit. */
  zip: string;
  /** Words that go behind the person's own start line. The gain counts only with them. */
  adds: string[];
  /** Flags and variables of the engine that no start line may have beside the kernel: a condition, which the kit and a person's own line are held to. */
  not_with: string[];
  /** What the kernel takes of one card's memory. */
  takes_bytes: number;
  /** How many processes hold the kernel when all is well. */
  held_by: number;
  /** What the engine's image sets for PYTHONPATH by itself, or null: a container's own word replaces it. */
  image_pythonpath: string | null;
  /** The start line that the kit was judged with, which its check starts here, with {model} and {second} as places. */
  line: string[];
}

// ---- the word in front, for each way in which an engine is started.

/** Where the kit stands in a container, by the lines given here. */
const IN_CONTAINER = "/rightnow";
export interface EngineWords { shell: string; docker: string; kubernetes: string; compose: string; systemd: string; /** What goes behind the person's own line, or null. */ behind: string | null }
type Worded = Pick<StepEngine, "zip" | "adds" | "image_pythonpath">;

/** Whether Python would take the kit's folder for two. */
const cut = (dir: string): boolean => dir.includes(delimiter);
export function wordsOf(dir: string, e: Worded): EngineWords {
  if (cut(dir)) throw new CliError("start_refused", `The path of the kit's folder holds a "${delimiter}", and Python takes that for the end of one folder and the beginning of another.`, "refused", "Nothing was changed. Pull the kit into a folder whose path has none.", { data: { kit_dir: dir }, retry: false });
  const at = join(dir, e.zip), inside = `${IN_CONTAINER}/${e.zip}${e.image_pythonpath === null ? "" : `:${e.image_pythonpath}`}`, theirs = "${PYTHONPATH:+:$PYTHONPATH}";
  return {
    // The person's own list stays behind the kit's. A path that a shell would read is quoted by itself.
    shell: /^[A-Za-z0-9_@%+=,./ -]+$/.test(at) ? `env PYTHONPATH="${at}${theirs}"` : `env PYTHONPATH=${shellQuote(at)}"${theirs}"`,
    docker: `-v ${shellQuote(`${dir}:${IN_CONTAINER}:ro`)} -e PYTHONPATH=${inside}`,
    kubernetes: ["# in the engine's container", "env:", "  - name: PYTHONPATH", `    value: "${inside}"`, "volumeMounts:", "  - name: rightnow-kit", `    mountPath: ${IN_CONTAINER}`, "    readOnly: true", "# in the pod, beside containers. The claim holds a copy of the kit's folder", "volumes:", "  - name: rightnow-kit", "    persistentVolumeClaim:", "      claimName: rightnow-kit", "      readOnly: true"].join("\n"),
    compose: ["environment:", `  PYTHONPATH: "${inside}"`, "volumes:", `  - ${JSON.stringify(`${dir.replaceAll("$", "$$$$")}:${IN_CONTAINER}:ro`)}`].join("\n"),
    systemd: `Environment="PYTHONPATH=${at.replace(/["\\]/g, c => `\\${c}`).replaceAll("%", "%%")}"`,
    behind: e.adds.length ? e.adds.map(shellQuote).join(" ") : null,
  };
}

const indent = (s: string): string[] => s.split("\n").map(l => `  ${l}`);
/** The forms for a container, where the kit's folder is mounted and never copied into the image. */
export const containerLines = (w: EngineWords, e: Worded): string[] => ["Docker, before the image's name:", ...indent(w.docker), "Kubernetes:", ...indent(w.kubernetes), "Compose, in the engine's service:", ...indent(w.compose),
  e.image_pythonpath === null ? "A container's word replaces a PYTHONPATH that your image sets by itself. Where it sets one, put that behind the kit's with a colon."
    : `The image that the kit was judged in sets PYTHONPATH to ${e.image_pythonpath}. It stands behind the kit's in these lines, since a container's word replaces it. Where yours sets another one, put that there.`];
export const wordLines = (w: EngineWords, e: Worded): string[] => ["In a shell, in front of your own start line:", ...indent(w.shell), ...containerLines(w, e),
  "systemd, in the engine's unit. Where the unit sets a PYTHONPATH already, put that one behind it with a colon:", ...indent(w.systemd)];
/** Said before the person's yes, and with the word: whom they let into their engine, and what that can cost. */
export const INSIDE_SAYS = "The kernel works inside your engine and sees what passes through the one call that it answers. A launch on the GPU that never ends stops the engine: a wrong answer would be worse.";
/**
 * What the check does to the person's own engine, and the very line that it starts: theirs to read before the yes. A folder
 * that is not known yet is said as one.
 */
export function startsTwice(e: Pick<StepEngine, "name" | "line">, at: { model: string | null; second: string }): string {
  const is: Readonly<Record<string, string>> = { model: at.model ?? "<model folder>", second: at.second };
  return `It starts your own ${e.name} twice, once as it is and once with the kernel, so one that uses the GPU now has to be stopped first. The line that it starts:\n  ${e.line.map(w => shellQuote(w.replace(/^\{(model|second)\}$/, (_, k: string) => is[k]!))).join(" ")}\n${INSIDE_SAYS}`;
}
/** What holds for each of the forms. */
export const wordNotes = (w: EngineWords, e: Pick<StepEngine, "name" | "takes_bytes" | "not_with">, env: Record<string, string | undefined>): string[] => [
  ...(w.behind === null ? [] : [`Behind your own line these words, or the gain does not count: ${w.behind}`]),
  ...(e.not_with.length ? [`Only for a start without ${e.not_with.join(", ")}: with one of these the kernel stays out, or was not judged.`] : []),
  ...(set => set.length ? [`${set.join(", ")} ${set.length === 1 ? "is" : "are"} set in this shell. Take ${set.length === 1 ? "it" : "them"} out before you start your engine with the word.`] : [])(notWith([], e, env)),
  ...(e.takes_bytes > 0 ? [`The kernel takes ${e.takes_bytes >= 1e9 ? `${(Math.ceil(e.takes_bytes / 1e8) / 10).toFixed(1)} GB` : `${Math.ceil(e.takes_bytes / 1e6)} MB`} of each GPU.`] : []),
  INSIDE_SAYS,
  ...(p => (p === null ? [] : [p]))(pluginsNote(e.name, env)),
  "The user that runs your engine has to be able to read the kit's folder. For another user than you, pull the kit with --shared.",
  "An engine that is started by python3 -I or -E reads no variable, so there the word does nothing.",
  `${e.name} can keep compiled code in a cache of its own. A start with the word makes one more entry there, which is not used without it. rightnow deletes nothing there.`,
];

/** The variable with which a person names the plug-ins that their engine may load, by the engine's own name. */
const pluginsVar = (name: string): string => `${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_PLUGINS`;
/** Said where that list is set in this shell and leaves the kit out. Its value is never repeated. */
export function pluginsNote(name: string, env: Record<string, string | undefined>): string | null {
  const key = pluginsVar(name), set = env[key];
  return set === undefined || set.split(",").some(p => p.trim() === "rightnow") ? null : `${key} is set in this shell and does not name rightnow, so the engine would leave the kernel out. Add rightnow to that list.`;
}

// ---- the person's own start line, for the check alone.

/** What holds a secret, by the parts of a flag's name: some words anywhere, the others only at its end, since an engine has flags like --long-prefill-token-threshold. */
const SECRET = /(?:^|[_-])(?:secrets?|password|passwd|passphrase|credentials?)(?:[_-]|$)|(?:^|[_-])(?:key|token|auth|pass)(?:[_-]?\d+)?$/i;
/** A variable that can hold one, whatever stands around that word in its name. */
const SECRET_NAME = /TOKEN|KEY|SECRET|PASSWORD/i;
/** A variable of a common library with that word in its name, which holds a yes or a no and nothing else. */
const NO_SECRET: Readonly<Record<string, readonly string[]>> = { TOKENIZERS_PARALLELISM: ["true", "false", "0", "1"] };
/** Values that are one, whatever they are called: a sign-in in an address, and what well-known keys begin with. */
const SECRET_VALUE = /:\/\/[^/\s:@]*:[^/\s@]+@|(?:^|[^A-Za-z0-9])(?:hf_|sk-|ghp_|github_pat_|xox[abp]-|AKIA)[A-Za-z0-9_-]{12,}/;
/** The variables that such a line may name, without a value. */
const NAMES: readonly string[] = ["HF_TOKEN"];
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/, LINE_MAX = 1024 * 1024;
/** What of a start line is a secret, by its name or its place, and never by its value. */
function secretsIn(words: readonly string[], env: Readonly<Record<string, string>>): string[] {
  const held = Object.entries(env).filter(([k, x]) => (SECRET_NAME.test(k) && !(Object.hasOwn(NO_SECRET, k) && NO_SECRET[k]!.includes(x))) || SECRET_VALUE.test(x)).map(([k]) => k);
  for (const [i, w] of words.entries()) {
    const flag = /^--?[A-Za-z][A-Za-z0-9_.-]{0,127}(?==|$)/.exec(w)?.[0];
    if (flag !== undefined && SECRET.test(flag) && (w.length > flag.length || (words[i + 1] !== undefined && !words[i + 1]!.startsWith("-")))) held.push(flag);
    else if (SECRET_VALUE.test(w)) held.push(`word ${i + 1}`);
  }
  return held;
}

/** Why the person's own line, or this shell, starts nothing. One word each, the same as the kit's check has. */
export type LineWhy = "form" | "names" | "secret" | "pythonpath" | OwnWhy;
const refused = (why: LineWhy, message: string, hint: string, has: readonly string[] = []): CliError => new CliError("start_refused", message, "refused", `Nothing was started. ${hint}`, { data: { why, ...(has.length && { has }) }, retry: false });
/** Their own PYTHONPATH is never lost in silence: where this shell, or the image that it is in, sets another one than the kit was judged with, its check starts nothing. */
export function holdPath(e: Pick<StepEngine, "name" | "image_pythonpath">, env: Record<string, string | undefined>): void {
  if (env.PYTHONPATH && env.PYTHONPATH !== e.image_pythonpath) {
    throw refused("pythonpath", `PYTHONPATH is set here, and the kit was judged with ${e.image_pythonpath === null ? "none" : e.image_pythonpath}. Its check would start your ${e.name} without yours.`,
      `Take it out of this shell for the check. Where your ${e.name} needs it, the kit was not judged for ${e.name} as you run it.`, ["PYTHONPATH"]);
  }
}
/**
 * The person's own start line from a file: `{"words": [...], "env": {"NAME": "value"}, "names": ["HF_TOKEN"]}`. It goes to
 * the kit's check and nowhere else. The check refuses the same lines. Said here, it costs nobody a free GPU. This CLI never
 * takes the value of a named one from the surrounding: no value of a secret is repeated or handed on anywhere.
 */
export function readLine(path: string, e: Pick<StepEngine, "name" | "adds" | "not_with">): { text: string; named: string[] } {
  const no = (what: string): CliError => usage(`The file for --line ${what}.`, 'Nothing was started. It holds one object: {"words": ["each word of your own start line"], "env": {"NAME": "value"}, "names": ["HF_TOKEN"]}. env and names can be left out.');
  let v: unknown;
  try {
    if (statSync(path).size > LINE_MAX) throw no("is too large");
    v = JSON.parse(readFileSync(path, "utf8"));
  } catch (x) { throw x instanceof CliError ? x : no("could not be read as JSON"); }
  const o = v as { words?: unknown; env?: unknown; names?: unknown } | null, words = o?.words, env = o?.env ?? {}, names = o?.names ?? [];
  if (typeof o !== "object" || o === null || Array.isArray(o) || !Object.keys(o).every(k => ["words", "env", "names"].includes(k)) || !Array.isArray(words) || words.length < 1 || words.length > 256 || !words.every(w => typeof w === "string" && /^\P{Cc}{1,2000}$/u.test(w))
    || typeof env !== "object" || Array.isArray(env) || Object.keys(env as object).length > 64 || !Object.entries(env as object).every(([k, x]) => VARIABLE.test(k) && typeof x === "string" && /^\P{Cc}{0,2000}$/u.test(x)) || !Array.isArray(names)) throw no("is not in its form");
  if (!names.every(k => NAMES.includes(k as string)) || new Set(names).size !== names.length) throw refused("names", `The file for --line names a variable that a check never needs, or one twice. Only ${NAMES.join(", ")} can stand under names.`, "Leave the others out of the file.");
  const said = env as Record<string, string>, held = secretsIn(words as string[], said);
  if (held.length) throw refused("secret", `The file for --line holds what can be a secret: ${held.join(", ")}.`, `No value of it was repeated. This file is kept on your disk, so it is no place for one. ${NAMES.join(", ")} goes under names, without a value. Leave out the others: a check needs none.`, held);
  if (Object.hasOwn(said, "PYTHONPATH")) throw refused("pythonpath", "The file for --line sets PYTHONPATH. That variable is the kit's one word, so yours would be lost.", "Leave it out of the file.", ["PYTHONPATH"]);
  const p = ownLineProblem(words as string[], said, e), has = p?.has.join(", ") ?? "";
  if (p) {
    throw refused(p.why, `The line in the file for --line ${{ start: `does not begin as ${e.name} is started`, ours: `has ${has}, which the check sets by itself`, config: `has ${has}, a file with more flags that nobody would see`, not_with: `has ${has}, and the kit works only without` }[p.why]}.`,
      { start: `Begin it in one of these ways, with your model in its place:\n${p.ways.map(w => `  ${w.join(" ").replace("{model}", "<model>")}`).join("\n")}`, ours: "Leave it out of the file. Your own engine keeps it.", config: "Put the flags of that file on the line itself.", not_with: `Take it out of your line, or run your ${e.name} without the kit.` }[p.why], p.has);
  }
  return { text: JSON.stringify({ words, env, names }), named: names as string[] };
}
