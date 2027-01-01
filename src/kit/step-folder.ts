import { lstatSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { Result } from "../core/output.ts";
import { onlyMine, SELF } from "./owner.ts";
import { replaceKitFile } from "./record.ts";

/** Which folder of the model a check here was held against. A path of this computer: it is read here alone and never sent. */
const NOTE = "step-model.json", MOST = 4096;

/** Called once the folder was held against the kit. A note that cannot be written stops no check. */
export function keepFolder(work: string, folder: string): void {
  try { replaceKitFile(join(work, NOTE), JSON.stringify({ folder })); } catch { /* The next line then asks for the folder, as before. */ }
}

/** `there`: it still holds the kit's files, as far as names and sizes say. */
export interface CheckedFolder { folder: string; state: "there" | "gone" | "changed" }

/** The folder of the last check here, or null where none is kept. `holds` ends without a word where the folder is still the kit's. */
export async function folderOfCheck(work: string, holds: (folder: string) => Promise<unknown>): Promise<CheckedFolder | null> {
  let folder: unknown;
  try {
    const path = join(work, NOTE), file = lstatSync(path);
    if (!file.isFile() || !onlyMine(file, SELF) || file.size > 4 * MOST) return null;
    folder = (JSON.parse(readFileSync(path, "utf8")) as { folder?: unknown } | null)?.folder;
  } catch { return null; }
  if (typeof folder !== "string" || folder.length > MOST || !isAbsolute(folder) || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(folder)) return null;
  try { if (!statSync(folder).isDirectory()) return { folder, state: "gone" }; } catch { return { folder, state: "gone" }; }
  try { await holds(folder); } catch { return { folder, state: "changed" }; }
  return { folder, state: "there" };
}

/** A saved result whose folder is not there any more says so, beside the line that asks for one. */
export function withFolder(r: Result, was: CheckedFolder | null): Result {
  if (was === null || was.state === "there") return r;
  const note = `${was.state === "gone" ? "The model's folder of this check is gone" : "The model's folder of this check holds other files now"}: ${was.folder}\nName the one it has now with --model.`;
  return { ...r, ...(r.text !== undefined && { text: `${r.text}\n${note}` }), data: { ...r.data as object, model_note: note.replace("\n", ". ") } };
}
