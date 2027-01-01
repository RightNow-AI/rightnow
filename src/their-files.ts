import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { wordShown } from "./core/args.ts";
import { homeFolder } from "./core/files.ts";
import { foldersOpen, programRoad } from "./own/road.ts";
import { seenList } from "./known-words.ts";
import { hubName } from "./model-check.ts";
import { wayOpen } from "./their-way.ts";
import { storeOf } from "./stores.ts";
import { privateSaidBy } from "./why-exact.ts";

/** A folder or a file of theirs that is written like a model's name, such as out/checkpoint. Its name may say what they work on, so it goes to nobody. Where nobody can look, it may be one. */
export function nameHereOnDisk(name: string): "folder" | "file" | "unread" | null {
  try { const s = statSync(name, { throwIfNoEntry: false }); return s === undefined ? null : s.isDirectory() ? "folder" : "file"; }
  catch (e) { return ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "") ? null : "unread"; }
}

const ADDRESS = /^file:\/\//i;
/** A path can belong to another computer. A full commit or page link resolves
 * the ambiguity of a public name that also exists here. */
export function modelPath(given: string, pinned: boolean) {
  if (ADDRESS.test(given)) return "folder";
  if (/^(?:\.{1,2}$|~$|(?:\.{0,2}|~)[\\/]|[a-z]:[\\/])/i.test(given) || given.includes("\\")) return "folder";
  // An address of a store of theirs leads to the same check, and it is no place on this computer.
  if (storeOf(given) !== null) return "store";
  if (!given || pinned && hubName(given) || given.includes("://")) return null;
  return nameHereOnDisk(given);
}

/** What a run takes, said to someone who came with one file, one kernel or a folder of code. */
export const TAKES = "A run takes a whole model and writes its kernels itself.";
/** The step that is open to them today: their own running program where this release starts from one, else the public model. */
export const takesInstead = (): string => programRoad()?.FROM_YOURS
  ?? `${TAKES} If the model is public on Hugging Face, check it by its name: rightnow check ORG/NAME --gpu here`;

/** Whether a run takes a model from its folder today, as the list that this process read last says it, or the answer about the model itself. */
export const foldersTaken = (): boolean => foldersOpen() && (!!seenList()?.list.takesOwnFiles || wayOpen());
/** Where a folder starts no run: their own running program where this release starts from one, else the public model that theirs was made from, and whose kit that brings. */
export const shutStep = (): string => programRoad()?.FROM_YOURS
  ?? "If it was made from a public model, check that one: rightnow check ORG/NAME --gpu here says whether a run can start.";
/** The one way for a model that only its owner may read. Their own computer gets it (own/from-hub.ts), or its folder lies there already. */
export const byTheirs = (check: string): string => `${check} it on the computer with your GPU: rightnow check ORG/PRIVATE --made-from ORG/PUBLIC --gpu here. After your yes that computer downloads it with your own Hugging Face sign-in. ORG/PUBLIC is the public model that it was made from. For a model in a folder give its path in place of ORG/PRIVATE.`;
/** The way on for a private model, from the same word: nobody is sent to a check that is shut. */
export const privateStep = (): string => foldersTaken() ? byTheirs("Check") : shutStep();
/** The same way behind a name that was not found, for Hugging Face answers alike for a private model and for one that is not there. So it is said as an if, and nobody is told that such a model exists. Empty where folders are shut. */
export const ifPrivate = (): string => foldersTaken() ? byTheirs("If the model is private, check") : "";
/** The way for a model whose owner wants an approval, from the same word. The person signs at Hugging Face and their own computer gets the files. RightNow reads the settings of the open one without anybody's access, so that one has to be open. Empty where folders are shut. */
export const gatedStep = (): string => foldersTaken() ? "Sign for it on its Hugging Face page. Then check it on the computer with your GPU: rightnow check ORG/GATED --made-from ORG/PUBLIC --gpu here. After your yes that computer downloads it with your own Hugging Face sign-in. ORG/PUBLIC is the open model that it was made from, or an open copy of it." : "";
privateSaidBy(ifPrivate, () => foldersTaken() ? byTheirs("Check") : "", gatedStep);
/** Behind a run that ended because its model could not be opened, where RightNow's own word for this way stands beside that end. */
export const OPENED_BY_THEIRS = "Check the revision, or check a private model on the computer with your GPU: rightnow check ORG/PRIVATE --made-from ORG/PUBLIC --gpu here";

/** The ending alone, as far as it reads as one. The rest of the name may say what they work on and is never said again. */
const ending = (path: string): string => { const end = /[^\\/.][^\\/]*\.([a-z][a-z0-9]{0,11})$/i.exec(path)?.[1]; return end && wordShown(end) ? ` .${end}` : ""; };

/** One word that names a file by its ending, whether it lies here or not. */
export const namesFile = (word: string): boolean => ending(word) !== "";

/** What lies at a path of theirs on this computer. The address of a file or of another computer is not looked at: that look would go out to it. */
function liesHere(given: string) {
  const path = given.trim(), looks = !ADDRESS.test(path) && !/^[\\/]{2}/.test(path);
  const at = path === "~" ? homeFolder() : /^~[\\/]/.test(path) ? join(homeFolder(), path.slice(2)) : path;
  return { at, looks, there: looks ? nameHereOnDisk(at) : null };
}

/** What lies at a path that was given in place of a model, as far as its name and one look at it tell. null: a model's own folder, or nobody can look. */
export function noModelThere(given: string): string | null {
  if (storeOf(given) !== null) return null;
  const { at, looks, there } = liesHere(given), end = ending(given.trim());
  if (there === "unread") return null;
  if (there === "file" || there === null && end) return `That is one${end} file, not a model's name.`;
  if (there === null) return `That is a path, not a model's name${looks ? ", and nothing lies there on this computer" : ""}.`;
  // A model's folder has its own config at its top, or the list of its parts.
  const has = (name: string): boolean => nameHereOnDisk(join(at, name)) !== null;
  return has("config.json") || has("model_index.json") ? null
    : has("adapter_config.json") ? "That folder holds an adapter, not a whole model." : "That is a folder without a model's config.json at its top.";
}

/** The same, where this computer sees it whatever RightNow takes: a folder that lies here without a model in it, or a file here with no model around it. */
export function noModelHere(given: string): string | null {
  const { there } = liesHere(given);
  return there === "folder" && !weightsAlone(given) || there === "file" && noModelThere(dirname(given.trim())) && !weightsAlone(dirname(given.trim())) ? noModelThere(given) : null;
}
/** Weights without a config are still a model's own folder: its check says what it lacks. An adapter is none. */
function weightsAlone(given: string): boolean {
  const { at } = liesHere(given);
  try { return nameHereOnDisk(join(at, "adapter_config.json")) === null && readdirSync(at).some(name => name.endsWith(".safetensors")); } catch { return false; }
}
