import { closeSync, existsSync, mkdirSync, openSync, renameSync, rmdirSync, rmSync, statSync, writeSync } from "node:fs";
import { join, resolve } from "node:path";
import { CliError } from "../core/errors.ts";
import { freshOut, pathArg, pathText, writeOutFile } from "../core/files.ts";
import { VERSION } from "../core/version.ts";
import { LATE_MS, leastFor, NTH, PERCENTS, type BenchRow, type Figures } from "./figures.ts";

/**
 * `--save FOLDER`: results.jsonl with one row for each counted request, and summary.json with the figures reckoned from
 * those rows. Both stay on this computer. They hold numbers, fixed words and the name the engine serves the model under:
 * no text of a request or of an answer, and no address.
 */
export const SUMMARY = "summary.json", ROWS = "results.jsonl";

/** What was asked of the engine. Two measurements are compared only where this is the same. */
export type Work =
  | { of: "loads"; input_words: number; output_tokens: number; loads: number[] }
  | { of: "traffic"; trace_sha256: string; from_ms: number; requests: number; seconds: number; more_load_percent: number }
  | { of: "request"; body_bytes: number; loads: number[] };
export interface Quality { steady: boolean; enough: boolean; failed: boolean; asker_percent: number | null; held_back?: boolean; warm_requests: number }
export interface Summary {
  schema: "rightnow-bench-summary.v1";
  version: string;
  model: string | null;
  endpoint: string;
  started_utc: string;
  gpus: number | null;
  exact_length: boolean | null;
  work: Work;
  loads: (Figures & Quality)[];
  notes: string[];
  how: Record<string, string>;
}

/** So that an engineer can reckon each figure again from the rows, and knows what it can't say. */
const HOW = {
  rows: `One line of ${ROWS} is one counted request. Warmup is not in it. Times are ms after the request was sent. sent_ms counts from the start of its load.`,
  percentiles: `Nearest rank. Said only from ${PERCENTS.map(p => `${leastFor(p)} values for p${p}`).join(", ")}. count is how many values there were.`,
  first_token_ms: "The first of pieces_ms.",
  token_ms: "The last of pieces_ms less the first, divided by output_tokens less the first of piece_tokens. Where that is left out, less one: with several tokens in the first piece the time then reads too short. Left out where the row has untimed.",
  gap_ms: "Each of pieces_ms less the one before. Parts that arrived with one read are one piece. Left out where the row has untimed.",
  nth_token_ms: `The first piece at which piece_tokens is ${NTH} or more.`,
  request_ms: "end_ms.",
  seconds: "From the first sent_ms to the last end of a request.",
  rates: "Answers, or their output_tokens, divided by seconds.",
  full_load: "The same rates from the first sent_ms to the last sent_ms, while no place stood empty. An answer counts once it ended in there, and its tokens from its first one on as if written evenly. Left out where that is shorter than the middle answer.",
  prefix_cache: "cached_tokens divided by input_tokens, over the rows that have both, as the engine told them.",
  late_sends: `Requests with sent_ms more than ${LATE_MS} ms after planned_ms.`,
  by_others_under_way: "How many other counted requests were open during a request, on average over its time.",
};

export function summaryOf(s: Omit<Summary, "schema" | "version" | "how">): Summary {
  return { schema: "rightnow-bench-summary.v1", version: VERSION, ...s, how: HOW };
}

export interface Saver {
  row(r: BenchRow): void;
  done(s: Summary): { summary: string; rows: string };
  /** Nothing is left of it. After done it does nothing. */
  drop(): void;
}

/** Rows are written in large parts, so a write hardly ever falls between two pieces of an answer that is being timed. */
const PART = 16 * 1024 * 1024;

/** Checked before the first request: minutes of measuring are never lost to a folder that can't be written. */
export function openSave(given: string, force: boolean): Saver {
  const folder = resolve(pathArg(given));
  let made = false;
  try {
    if (existsSync(folder)) {
      if (!statSync(folder).isDirectory()) throw new CliError("usage", "--save names a file, not a folder.", "usage", "Give --save a new folder.", { data: { reason: "not_a_folder" } });
    } else { mkdirSync(folder, { mode: 0o700 }); made = true; }
  } catch (e) {
    if (e instanceof CliError) throw e;
    throw new CliError("out_unusable", "The folder --save names could not be made.", "usage", "Name a folder inside one that is there and that you can write to.");
  }
  const forget = () => { if (made) try { rmdirSync(folder); } catch { /* Something else is in it by now. */ } };
  let summary: string, rows: string, part: string, fd: number;
  try {
    summary = freshOut(join(folder, SUMMARY), force);
    rows = freshOut(join(folder, ROWS), force);
    part = `${rows}.${process.pid}.part`;
    fd = openSync(part, "wx", 0o600);
  } catch (e) { forget(); throw e; }
  let waiting: string[] = [], size = 0, broken = false, ended = false;
  const flush = () => {
    if (!waiting.length || broken) return;
    try { const all = Buffer.from(waiting.join("")); for (let at = 0; at < all.length;) at += writeSync(fd, all, at); }
    catch { broken = true; }
    waiting = []; size = 0;
  };
  const close = () => { if (ended) return; ended = true; try { closeSync(fd); } catch { /* It is gone either way. */ } };
  const drop = () => { if (ended) return; close(); rmSync(part, { force: true }); forget(); };
  return {
    row(r) { const line = JSON.stringify(r) + "\n"; waiting.push(line); size += line.length; if (size >= PART) flush(); },
    done(s) {
      flush();
      if (broken) { drop(); throw new CliError("local_write", "The rows could not be written, so nothing was saved.", "machine", "Check the free space there, then measure again only with permission."); }
      close();
      try {
        if (!force && existsSync(rows)) throw new Error("taken");
        renameSync(part, rows);
      } catch { throw new CliError("out_in_use", `${ROWS} could not be put in place. The rows are kept in ${pathText(part)}.`, "machine", "Close the program that holds the old file, or give another --save next time."); }
      writeOutFile(summary, JSON.stringify(s, null, 2) + "\n", { force, keep: { noun: "result" } });
      return { summary, rows };
    },
    drop,
  };
}
