import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { clean } from "../auth/session.ts";
import { CliError } from "../core/errors.ts";
import type { LocalKit } from "./local.ts";
import type { UkKit } from "./uk.ts";

/**
 * The model's folder beside the kit's own list of the pinned revision's files, read before an engine starts. The kit's
 * verify compares every file of that list, the model's documents included, only once it has measured for many minutes: a
 * folder with one file left out then reads not comparable. Names and sizes only: no file of the model is opened, so the
 * check takes no time on any size of weights, and the verify program still compares the bytes.
 */

/** The kit's list: one of its signed files. A kit that carries none is not checked here. */
export const MODEL_LIST = "verify/weights.json";

/** A file of the pinned revision, with its size when the list names one. */
interface Listed {
  path: string;
  bytes: number | null;
}

/** A path inside the folder: never one that leaves it. */
const inside = (p: unknown): p is string =>
  typeof p === "string" && p.length > 0 && p.length <= 1024 && !/[\u0000-\u001f\u007f\\]/.test(p) && p.split("/").every((x) => x !== "" && x !== "." && x !== "..");

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function listed(path: unknown, entry: unknown): Listed[] {
  if (!inside(path)) return [];
  const e = isObj(entry) ? entry : {};
  const size = e.bytes ?? e.size;
  return [{ path, bytes: typeof size === "number" && Number.isSafeInteger(size) && size >= 0 ? size : null }];
}

/**
 * The files under `files`, as a list of entries (`path`, or `name`, with `bytes`, or `size`) or as an object keyed by the
 * file's name. null when there is no such member or it holds no file: then nothing is checked.
 */
export function modelList(doc: unknown): Listed[] | null {
  const files = isObj(doc) ? doc.files : undefined;
  const out = Array.isArray(files) ? files.flatMap((f) => (isObj(f) ? listed(f.path ?? f.name, f) : listed(f, null)))
    : isObj(files) ? Object.entries(files).flatMap(([name, f]) => listed(name, f)) : [];
  return out.length > 0 ? out : null;
}

/**
 * A file's name as it is handed on, whole: its maker wrote it, so no control character is left in it, nor one that turns the
 * direction of the text around it (U+061C, U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069) or ends a line (U+2028, U+2029).
 */
const shownName = (path: string): string => clean(path, 1024).replace(/[\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, "?");

/** What a model folder lacks of the pinned revision: names not there, and names there in another size, as shownName gives them. */
export interface ModelFiles {
  missing: string[];
  differs: string[];
}

/** The kit's list as this CLI reads it; null when the kit carries none, or one that does not read. */
function kitList(kit: Pick<LocalKit, "dir" | "manifest">): Listed[] | null {
  if (!kit.manifest.files.some((f) => f.path === MODEL_LIST)) return null;
  try {
    return modelList(JSON.parse(readFileSync(join(kit.dir, MODEL_LIST), "utf8")));
  } catch {
    return null;
  }
}

/**
 * The paths of the files the kit's list names, inside the model's folder: what a kept verify's print of the weights is
 * built on (kit/local.ts modelPrint). null when the kit carries no list this CLI reads.
 */
export function modelListPaths(kit: Pick<LocalKit, "dir" | "manifest">): string[] | null {
  return kitList(kit)?.map((f) => f.path) ?? null;
}

/** The files `folder` lacks of the kit's list; null when it holds them all, or the kit carries no list this CLI reads. */
export function modelFilesShort(kit: Pick<LocalKit, "dir" | "manifest">, folder: string): ModelFiles | null {
  const list = kitList(kit);
  const missing: string[] = [];
  const differs: string[] = [];
  for (const f of list ?? []) {
    let size: number | null = null;
    try {
      // Read through a link: a Hugging Face snapshot's files are links, and one that points nowhere is not there.
      const st = statSync(join(folder, f.path));
      if (st.isFile()) size = st.size;
    } catch {
      // not there
    }
    if (size === null) missing.push(shownName(f.path));
    else if (f.bytes !== null && size !== f.bytes) differs.push(shownName(f.path));
  }
  return missing.length + differs.length > 0 ? { missing, differs } : null;
}

/** The exact line that downloads the revision the kit pins, whole; null when the kit names no model or pins none. */
export const downloadLine = (model: UkKit["model"]): string | null => (model?.revision ? `hf download ${model.repo} --revision ${model.revision}` : null);

/** How many names a sentence holds, and which names it may hold: one plain word each. error.data holds them all. */
const SHOWN = 10;
const PLAIN = /^[A-Za-z0-9._/+@=-]{1,200}$/;

function names(files: readonly string[]): string {
  const shown = files.filter((f) => PLAIN.test(f)).slice(0, SHOWN);
  const more = files.length - shown.length;
  return `${shown.join(", ")}${more > 0 ? `${shown.length > 0 ? " and " : ""}${more} more` : ""}`;
}

/** What the folder lacks, as the words after its name: "lacks 3 files of the revision the kit pins". */
export function shortWords({ missing, differs }: ModelFiles): string {
  const n = missing.length || differs.length;
  const some = `${n} file${n === 1 ? "" : "s"}`;
  return missing.length > 0 ? `lacks ${some} of the revision the kit pins` : `holds ${some} in another size than the kit's list`;
}

/**
 * The stop before anything starts: which files the folder lacks, and the line that gets the pinned revision whole. `then`
 * is what to run once they are there (the same command, unless the caller says another). `first` is a sentence to read
 * before the files: what else keeps this machine from measuring the kit, that those files would not mend.
 */
export function modelFilesMissing(o: { model: UkKit["model"]; folder: string; files: ModelFiles; then?: string; first?: string; data?: Record<string, unknown> }): CliError {
  const { missing, differs } = o.files;
  const line = downloadLine(o.model);
  const get = line === null ? "Give the folder that holds the kit's model revision whole with --model" : `Get that revision whole with ${line} (it prints the folder to give with --model)`;
  const hint = [
    "Nothing was started.",
    ...(o.first ? [o.first] : []),
    ...(missing.length > 0 ? [`Missing: ${names(missing)}.`] : []),
    ...(differs.length > 0 ? [`In another size: ${names(differs)}.`] : []),
    `${get}, then ${o.then ?? "run the same command again"}.`,
  ].join(" ");
  return new CliError("model_files_missing", `The model folder ${shortWords(o.files)}.`, "usage", hint, {
    data: { ...o.data, model_dir: o.folder, revision: o.model?.revision ?? null, missing, differs, download_line: line },
  });
}

/** Refuse a model folder that lacks files of the kit's list, before a program of the kit starts on it. `also` as modelFilesMissing reads it. */
export function requireModelFiles(kit: LocalKit, folder: string, also: { first?: string; data?: Record<string, unknown> } = {}): void {
  const files = modelFilesShort(kit, folder);
  if (files !== null) throw modelFilesMissing({ model: kit.uk.model, folder, files, ...also });
}
