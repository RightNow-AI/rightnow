import { lstatSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isLoopback } from "./api/client.ts";
import { configDir } from "./auth/store.ts";
import { personsScreen } from "./core/screen.ts";

/**
 * The GPU types of the list that RightNow answered last: the Tab key offers for `--gpu` what a person read a short while ago,
 * and a command that asks nobody reads there what RightNow calls a card. The program names no type of its own, asks nobody for
 * them, and has none once the list is old. Only a person's own terminal keeps them, in the folder of the sign-in where there is
 * one. A sign-in and a sign-out drop them.
 */
/** Stands in a flag's `completes` (commands.ts) for those types. */
export const GPU_WORDS = "@gpu";
const KEPT_MS = 60 * 60_000;
/** GPU names are good for a day from the catalog read. This file keeps no orders. */
export const NAMES_MS = 24 * 60 * 60_000;
/** The same shape that the completion scripts let through: nothing in it can end a word or a line of a shell. */
const WORD = /^[a-z0-9][a-z0-9._-]{0,47}$/;
const file = (): string => join(configDir(), "list-words.json");
const from = (): string => process.env.RIGHTNOW_API_URL ?? "";
/** A server on this very computer is a stand-in, so what it lists is not kept and takes nothing away. */
const standIn = (): boolean => { try { return isLoopback(new URL(from()).hostname); } catch { return false; } };

/** A longer file is none of this program's. The names of the cards on people's own computers make it as long as it gets. */
const MOST_BYTES = 262_144, MOST_WORDS = 64;
/** What of the list says how it calls a GPU, in the list's own members: its types, and the cards that it knows on a person's own computer. */
export interface GpuNames { gpus: readonly object[]; own_cards?: readonly object[]; any_own_card?: true; starts_today_gpus?: object; lend_one?: true }

export function keepListWords(gpus: readonly { kind: string; open_counts?: readonly number[] | null | undefined }[], now = Date.now(), names?: GpuNames): void {
  if (!personsScreen() || standIn()) return;
  try {
    const path = file(), whole = `${path}.${process.pid}.tmp`;
    // A folder that is not there means that nobody signed in here. It is not made for this.
    if (!statSync(configDir()).isDirectory()) return;
    const gpu = [...new Set(gpus.filter(g => g.open_counts?.length !== 0).map(g => g.kind).filter(kind => WORD.test(kind)))].slice(0, MOST_WORDS);
    const text = JSON.stringify({ at: now, from: from(), gpu, ...(names && { names }) }) + "\n";
    writeFileSync(whole, Buffer.byteLength(text) > MOST_BYTES ? JSON.stringify({ at: now, from: from(), gpu }) + "\n" : text, { mode: 0o600 });
    try { renameSync(whole, path); } catch { rmSync(whole, { force: true }); }
  } catch { /* The Tab key offers fewer words then. The command that read the list goes on. */ }
}

/** The name of this file, and of one half written. */
export const LIST_FILE = /^list-words\.json(?:\.\d+\.tmp)?$/;
/** Whether what stands at `path` is this list. In a folder that other programs use too its name alone does not say so (leave.ts). */
export function isListFile(path: string): boolean {
  try {
    const st = lstatSync(path);
    if (!st.isFile() || st.size > MOST_BYTES) return false;
    const read = JSON.parse(readFileSync(path, "utf8")) as { at?: unknown; from?: unknown; gpu?: unknown } | null;
    return typeof read?.at === "number" && typeof read.from === "string" && Array.isArray(read.gpu);
  } catch { return false; }
}

export function dropListWords(): void {
  if (standIn()) return;
  try { rmSync(file(), { force: true }); } catch { /* It is old within the hour. */ }
}

/** What is kept, or null: no list was read here, it is older than `most`, or it came from another address. */
function kept(now: number, most = KEPT_MS): { gpu?: unknown; names?: unknown } | null {
  try {
    if (statSync(file()).size > MOST_BYTES) return null;
    const read = JSON.parse(readFileSync(file(), "utf8")) as { at?: unknown; from?: unknown; gpu?: unknown; names?: unknown } | null;
    return typeof read?.at !== "number" || now - read.at < 0 || now - read.at >= most || read.from !== from() ? null : read;
  } catch { return null; }
}
/** The words for one flag, or none. */
export function listWords(flag: string, now = Date.now()): string[] {
  const gpu = flag === "gpu" ? kept(now)?.gpu : undefined;
  return !Array.isArray(gpu) || gpu.length > MOST_WORDS ? [] : gpu.filter((word): word is string => typeof word === "string" && WORD.test(word));
}
/** The GpuNames of that list as they stand in the file, for the reader that reads RightNow's own answer (remote.ts). */
export const listNames = (most?: number, now = Date.now()): unknown => kept(now, most)?.names ?? null;
