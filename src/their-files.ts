import { statSync } from "node:fs";
import { join } from "node:path";
import { wordShown } from "./core/args.ts";
import { homeFolder } from "./core/files.ts";
import { foldersOpen, programRoad } from "./own/road.ts";
import { seenList } from "./known-words.ts";
import { hubName } from "./model-check.ts";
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
  if (!given || pinned && hubName(given) || given.includes("://")) return null;
  return nameHereOnDisk(given);
}

/** What a run takes, said to someone who came with one file, one kernel or a folder of code. */
export const TAKES = "A run takes a whole model and writes its kernels itself.";
/** The step that is open to them today: their own running program where this release starts from one, else the public model. */
export const takesInstead = (): string => programRoad()?.FROM_YOURS
  ?? `${TAKES} If the model is public on Hugging Face, check it by its name: rightnow check ORG/NAME --gpu here`;

/** Whether a run takes a model from its folder today, as the list that this process read last says it. */
export const foldersTaken = (): boolean => foldersOpen() && !!seenList()?.list.takesOwnFiles;
/** Where a folder starts no run: their own running program where this release starts from one, else the public model that theirs was made from, and whose kit that brings. */
export const shutStep = (): string => programRoad()?.FROM_YOURS
  ?? "If it was made from a public model, check that one: rightnow check ORG/NAME --gpu here says whether a run can start.";
const byFolder = (check: string): string => `${check} it by its folder: rightnow check DIR --made-from ORG/NAME --gpu here says whether a run on it can start.`;
/** The way on for a private model, from the same word: nobody is sent to a check that is shut. */
export const privateStep = (): string => foldersTaken() ? byFolder("Check") : shutStep();
/** The same way behind a name that was not found, for Hugging Face answers alike for a private model and for one that is not there. So it is said as an if, and nobody is told that such a model exists. Empty where folders are shut. */
export const ifPrivate = (): string => foldersTaken() ? byFolder("If the model is private, check") : "";
privateSaidBy(ifPrivate);

/** The ending alone, as far as it reads as one. The rest of the name may say what they work on and is never said again. */
const ending = (path: string): string => { const end = /[^\\/.][^\\/]*\.([a-z][a-z0-9]{0,11})$/i.exec(path)?.[1]; return end && wordShown(end) ? ` .${end}` : ""; };

/** One word that names a file by its ending, whether it lies here or not. */
export const namesFile = (word: string): boolean => ending(word) !== "";

/** What lies at a path that was given in place of a model, as far as its name and one look at it tell. null: a model's own folder, or nobody can look. */
export function noModelThere(given: string): string | null {
  // The address of a file or of another computer is not looked at: that look would go out to it.
  const path = given.trim(), looks = !ADDRESS.test(path) && !/^[\\/]{2}/.test(path);
  const at = path === "~" ? homeFolder() : /^~[\\/]/.test(path) ? join(homeFolder(), path.slice(2)) : path;
  const there = looks ? nameHereOnDisk(at) : null, end = ending(path);
  if (there === "unread") return null;
  if (there === "file" || there === null && end) return `That is one${end} file, not a model's name.`;
  if (there === null) return `That is a path, not a model's name${looks ? ", and nothing lies there on this computer" : ""}.`;
  // A model's folder has its own config at its top, or the list of its parts.
  const has = (name: string): boolean => nameHereOnDisk(join(at, name)) !== null;
  return has("config.json") || has("model_index.json") ? null
    : has("adapter_config.json") ? "That folder holds an adapter, not a whole model." : "That is a folder without a model's config.json at its top.";
}
