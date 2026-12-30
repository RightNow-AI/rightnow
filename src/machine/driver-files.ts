import { readdirSync, readFileSync, statSync } from "node:fs";
import ROWS from "./driver-files.json" with { type: "json" };

/**
 * What a GPU's own driver says of it in files that every user of a Linux computer may read. A computer can have the driver
 * and no tool of its maker beside it. Which file, which line in it and which unit stands in a row for each maker
 * (driver-files.json), and one reader reads every row alike. Nothing is started, opened for writing or sent.
 *
 * What a file does not say is not known, and nobody guesses it. A number that stands for several cards gives no name.
 */
export interface Place {
  /** With {each} for the folder of one GPU, and {word} for another word of the same card that was read before. */
  file: string;
  /** What the line begins with. Not there: the first line is the word. */
  line?: string;
  /** Lines set in below it would say another word for some of the cards that it stands for: then it says nothing. */
  alone?: boolean;
  /** What stands in front of the word and is not a part of it. */
  after?: string;
  /** How many bytes one of the number is. */
  unit?: number;
  /** A type written as one number: each part of it is so many of the first figure, written in the base of the second one, behind `word`. */
  word?: string; parts?: readonly (readonly number[])[];
}
export interface FilesRow {
  maker: string;
  /** Its everyday name, and that of its own runtime. */
  says: string; runtime: string;
  /** The folder that has a folder for each GPU, and the word that tells one from anything else there. */
  each: string; only?: Place & ({ is: string } | { positive: true });
  /** Of each GPU, in this order: a later one may name an earlier one. The first place that says something is taken. */
  card: Readonly<Record<string, readonly Place[]>>;
  /** Of every program that computes: a file for each GPU, with what it holds there. */
  programs?: { each: string; file: string };
  /** Of the driver as a whole. */
  whole: Readonly<Record<string, readonly Place[]>>;
}
export interface FilesCard { name: string | null; target: string | null; memory: number | null; used: number | null; bus: string | null; /** A program computes on it. */ active: boolean }
export interface FilesRead { maker: string; cards: readonly FilesCard[]; /** The version of the driver's own module. Null: it names none. */ module: string | null; runtime: string | null }

const MOST = 1024, MOST_BYTES = 1 << 20;
const FOLDER = /^[0-9A-Za-z][0-9A-Za-z:.]{0,31}$/, PART = /^[0-9A-Za-z]{1,32}$/, NUMBER = /^\d{1,15}$/;
const literal = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function textOf(path: string): string | null {
  // One driver answers a file of a GPU that this user may not use with a refusal: such a file says nothing, and the next one is read.
  try { return statSync(path).size > MOST_BYTES ? null : readFileSync(path, "utf8"); } catch { return null; }
}
/** The folders of a folder, in the order of their numbers. */
function foldersIn(path: string): string[] {
  const at = (n: string): number => /^\d+$/.test(n) ? Number(n) : 0;
  try { return readdirSync(path).filter(n => FOLDER.test(n) && !n.includes("..")).sort((a, b) => at(a) - at(b) || (a < b ? -1 : 1)).slice(0, MOST); } catch { return []; }
}
/** The words that a path or a line names, put in. Null: one of them was not read, or it is none that belongs into a path. */
function filled(text: string, words: Readonly<Record<string, string | null>>): string | null {
  let whole = true;
  const out = text.replace(/\{([a-z]+)\}/g, (_, name: string) => { const w = words[name]; if (w == null || (name !== "each" && !PART.test(w))) { whole = false; return ""; } return w; });
  return whole ? out : null;
}
function wordAt(root: string, p: Place, words: Readonly<Record<string, string | null>>): string | null {
  const file = filled(p.file, words), line = p.line === undefined ? undefined : filled(p.line, words), text = file === null || line === null ? null : textOf(root + file);
  if (text === null) return null;
  const said = line === undefined ? text.split(/\r?\n/)[0]!.trim() : new RegExp(`^${line!.trim().split(/\s+/).map(literal).join("[ \\t]*")}(?:[ \\t]*[:=]|[ \\t])[ \\t]*(\\S.*?)[ \\t]*\\r?$${p.alone ? "(?!\\n[ \\t]+\\S)" : ""}`, "im").exec(text)?.[1] ?? "";
  const word = p.after !== undefined && said.toLowerCase().startsWith(p.after.toLowerCase()) ? said.slice(p.after.length) : said;
  if (word === "") return null;
  if (p.unit !== undefined) return NUMBER.test(word) ? String(Number(word) * p.unit) : null;
  if (p.parts === undefined) return word;
  // Nought is what a driver writes for a chip without one.
  if (!NUMBER.test(word) || Number(word) === 0) return null;
  let left = Number(word);
  return p.word! + p.parts.map(([size, base]) => { const n = Math.floor(left / size!); left %= size!; return n.toString(base); }).join("");
}
const first = (root: string, places: readonly Place[] | undefined, words: Readonly<Record<string, string | null>>): string | null => {
  for (const p of places ?? []) { const w = wordAt(root, p, words); if (w !== null) return w; }
  return null;
};
/** A name for one card alone. A driver's list writes several into one line, and then nobody knows which one it is. */
const oneName = (said: string | null): string | null => said === null || /[/,|[\]]|\bor\b/i.test(said) || /^(?:unknown|n\/a|none)$/i.test(said) ? null : said;
const numberOf = (said: string | null): number | null => said !== null && NUMBER.test(said) ? Number(said) : null;

/** One maker's GPUs as its driver's files have them, the lowest number first. Null: this computer has none of them, or none that this user may read of. */
export function readRow(row: FilesRow, root = ""): FilesRead | null {
  const cards: FilesCard[] = [], programs = row.programs ? foldersIn(root + row.programs.each) : [];
  for (const name of foldersIn(root + row.each)) {
    const words: Record<string, string | null> = { each: `${row.each}/${name}` };
    if (row.only) {
      const value = wordAt(root, row.only, words);
      if ("is" in row.only ? value !== row.only.is : !numberOf(value)) continue;
    } else if (!Object.values(row.card).flat().some(p => p.file.startsWith("{each}/") && textOf(root + filled(p.file, words)!) !== null)) continue;
    for (const [word, places] of Object.entries(row.card)) words[word] = first(root, places, words);
    const holds = programs.map(p => numberOf(wordAt(root, { file: row.programs!.file }, { ...words, each: `${row.programs!.each}/${p}` })));
    cards.push({ name: oneName(words.name ?? null), target: words.target ?? null, memory: numberOf(words.memory ?? null) || null, used: numberOf(words.used ?? null), bus: words.bus?.toLowerCase() ?? null, active: holds.some(n => n !== null && n > 0) });
  }
  return cards.length ? { maker: row.maker, cards, module: first(root, row.whole.module, {}), runtime: first(root, row.whole.runtime, {}) } : null;
}

export const FILES = ROWS as readonly unknown[] as readonly FilesRow[];
/** The GPUs of the first maker of the list that has any here, or those of one maker. Two makers' cards are never one count. */
export function readDriverFiles(root = "", maker?: string, rows: readonly FilesRow[] = FILES): FilesRead | null {
  for (const row of rows) { const read = maker === undefined || row.maker === maker ? readRow(row, root) : null; if (read) return read; }
  return null;
}
/** What is sure of a card whose name nobody says: its maker and what is compiled for it. */
export const sureName = (maker: string, target: string | null, rows: readonly FilesRow[] = FILES): string | null => target === null ? null : `${rows.find(r => r.maker === maker)?.says ?? maker} ${target}`;
/** The everyday name of a maker's own runtime. Null: no row has the maker. */
export const runtimeSays = (maker: string, rows: readonly FilesRow[] = FILES): string | null => rows.find(r => r.maker === maker)?.runtime ?? null;
