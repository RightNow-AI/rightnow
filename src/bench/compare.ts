import { closeSync, existsSync, fstatSync, openSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { str, type Parsed } from "../core/args.ts";
import { CliError, usage } from "../core/errors.ts";
import { fmt, table, type Result } from "../core/output.ts";
import { pathArg, regularFile } from "../core/files.ts";
import type { Param } from "../commands.ts";
import { ASKER_SHARE, NTH, type Figures, type Times } from "./figures.ts";
import { SUMMARY, type Quality, type Summary } from "./save.ts";

/**
 * `rightnow bench --before FOLDER --after FOLDER`: two saved measurements side by side, and whether the goals a person typed are
 * reached. It reads two files here and sends nothing. Only the same work is compared: other lengths or another stretch of
 * traffic would show a difference that is none of the engine's.
 */

const TIMES = { first_token: ["first_token_ms", "first token"], first_byte: ["first_byte_ms", "first byte"], token: ["token_ms", "each token after it"], gap: ["gap_ms", "gap between pieces"],
  nth_token: ["nth_token_ms", `token ${NTH}`], request: ["request_ms", "whole answer"] } as const;
const RATES = { tokens_s: ["output_tokens_s", "output tokens per second"], tokens_s_gpu: ["output_tokens_s_gpu", "the same for each GPU"], requests_s: ["requests_s", "answers per second"] } as const;
/** p95 is said only where a goal asks for it. */
const PS = ["p50", "p90", "p95", "p99"] as const;
export const GOALS: readonly string[] = [...Object.keys(TIMES).flatMap(t => PS.map(p => `${t}_${p}`)), ...Object.keys(RATES)];
const NAMES = "first_token, token, gap, nth_token, first_byte or request with _p50, _p90, _p95 or _p99, or tokens_s, tokens_s_gpu or requests_s";

type Load = Figures & Quality;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const notOne = (which: string) => new CliError("usage", `${which} is no saved measurement.`, "usage", "Give the folder that rightnow bench --save made, or its summary.json.", { data: { reason: "bench_file_invalid" } });

/** Only numbers of a file are ever used, and a number that is none counts as not measured. */
function readSummary(given: string, which: string): Summary {
  const path = resolve(pathArg(given)), file = existsSync(path) && statSync(path).isDirectory() ? join(path, SUMMARY) : path;
  if (file !== path && !existsSync(file)) throw notOne(which);
  const { full } = regularFile(file, "saved measurement");
  let read: unknown;
  const fd = openSync(full, "r");
  try {
    if (fstatSync(fd).size > 4 * 1024 * 1024) throw notOne(which);
    read = JSON.parse(readFileSync(fd, "utf8"));
  } catch { throw notOne(which); } finally { closeSync(fd); }
  const s = read as Summary, work = s?.work, object = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!object(s) || s.schema !== "rightnow-bench-summary.v1" || !object(work) || !["loads", "traffic", "request"].includes(work.of) || !Array.isArray(s.loads) || !s.loads.length || s.loads.length > 6
    || !s.loads.every(l => object(l) && object(l.request_ms) && (l.load === null || (Number.isInteger(l.load) && l.load > 0)))) throw notOne(which);
  return s;
}

/** What the two asked differently, in a few words. Null: the same. More requests a second of the same traffic is said, and compared. */
function other(a: Summary["work"], b: Summary["work"]): string | null {
  if (a.of !== b.of) return "one used the traffic, made-up requests or a saved request, and the other did not";
  if (a.of === "loads" && b.of === "loads") return a.input_words !== b.input_words ? "the requests had another length" : a.output_tokens !== b.output_tokens ? "another number of output tokens was asked for" : null;
  if (a.of === "traffic" && b.of === "traffic") return a.trace_sha256 !== b.trace_sha256 ? "they played other traffic" : a.from_ms !== b.from_ms || a.requests !== b.requests ? "they played another part of the traffic" : null;
  return a.of === "request" && b.of === "request" && a.body_bytes !== b.body_bytes ? "the saved requests are not the same" : null;
}

/** Requests that never ended: the slowest ones, and in no percentile. */
const unended = (l: Load): number => finite(l.unfinished) ? l.unfinished : 0;
const change = (a: number, b: number): number | null => a > 0 ? Math.round((b - a) / a * 1000) / 10 : null;
type Pair = [before: number | null, after: number | null, percent: number | null];
const pair = (a: unknown, b: unknown): Pair => { const x = finite(a) ? a : null, y = finite(b) ? b : null; return [x, y, x === null || y === null ? null : change(x, y)]; };

/** `first_token_p99=300,tokens_s=2000`: a time is reached at or under it, a rate at or over it. */
export function goalsOf(typed: string | undefined): Map<string, number> {
  const goals = new Map<string, number>();
  for (const part of typed === undefined ? [] : typed.trim().split(/\s*,\s*|\s+/)) {
    const [, name, value] = /^([a-z0-9_]+)=([0-9]{1,9}(?:\.[0-9]{1,3})?)$/.exec(part) ?? [];
    if (!name || !GOALS.includes(name) || !(Number(value) > 0)) throw usage("--goal takes a name and a number, like first_token_p99=300,tokens_s=2000.", `Names are ${NAMES}. Times are in ms.`);
    if (goals.has(name)) throw usage("--goal names one number twice.");
    goals.set(name, Number(value));
  }
  return goals;
}

const valueOf = (l: Load, name: string): number | null => {
  const rate = RATES[name as keyof typeof RATES];
  if (rate) { const v = l[rate[0]]; return finite(v) ? v : null; }
  const cut = name.lastIndexOf("_"), times = l[TIMES[name.slice(0, cut) as keyof typeof TIMES][0]] as Times | undefined, v = times?.[name.slice(cut + 1) as "p50"];
  return finite(v) ? v : null;
};

export function compare(a: Summary, b: Summary, goals: Map<string, number>) {
  const why = other(a.work, b.work);
  if (why) throw new CliError("usage", `These two did not measure the same work: ${why}.`, "usage", "Measure again with the same options as the first time, then compare.", { data: { reason: "different_work" } });
  const loads = b.loads.flatMap(after => { const before = a.loads.find(l => l.load === after.load); return before ? [{ before, after }] : []; });
  if (!loads.length) throw new CliError("usage", "These two have no load in common.", "usage", "Measure again with the same --loads, then compare.", { data: { reason: "different_work" } });
  const notes: string[] = [], at = (l: Load) => l.load === null ? "" : ` at load ${l.load}`;
  const more = [a, b].map(s => s.work.of === "traffic" && finite(s.work.more_load_percent) ? s.work.more_load_percent : 0) as [number, number];
  if (more[0] !== more[1]) notes.push(`BEFORE had ${more[0]} and AFTER ${more[1]} percent more requests a second than the traffic.`);
  if (finite(a.gpus) && finite(b.gpus) && a.gpus !== b.gpus) notes.push(`BEFORE ran on ${fmt(a.gpus)} and AFTER on ${fmt(b.gpus)} GPUs. Compare the tokens per second of each GPU.`);
  if (a.work.of === "request") notes.push("Both used a saved request. Make sure it was the same one.");
  const alone = (some: Load[], others: Load[], name: string) => { const only = some.map(l => l.load).filter(n => !others.some(o => o.load === n)); if (only.length) notes.push(`Load ${only.join(", ")} stands only in ${name}.`); };
  alone(a.loads, b.loads, "BEFORE");
  alone(b.loads, a.loads, "AFTER");
  // A kit can be served under another name, so this stops nothing.
  if (typeof a.model === "string" && typeof b.model === "string" && a.model !== b.model) notes.push("The two name their model differently. Make sure that it is the same one.");
  const rows = loads.map(({ before, after }) => {
    for (const [name, l, work] of [["BEFORE", before, a.work], ["AFTER", after, b.work]] as const) {
      const open = unended(l), late = finite(l.late_sends?.count) ? l.late_sends!.count : 0, sent = (finite(l.requests) ? l.requests : 0) + open, unsent = work.of === "traffic" && finite(work.requests) ? work.requests - sent : 0;
      if (open) notes.push(`${name}${at(l)} had ${fmt(open)} ${open === 1 ? "request" : "requests"} without an end. The slowest are in no number${name === "AFTER" && goals.size ? ", so no goal is called reached" : ""}.`);
      if (late) notes.push(`${name}${at(l)} sent ${fmt(late)} ${late === 1 ? "request" : "requests"} late, so its engine met less than the traffic then.`);
      if (unsent > 0) notes.push(`${name}${at(l)} did not send ${fmt(unsent)} of its requests.`);
      if (l.held_back === true) notes.push(`${name}${at(l)} got its words in a few large pieces, so it has no time for each token.`);
      if (finite(l.asker_percent) && l.asker_percent > ASKER_SHARE * 100) notes.push(`${name}${at(l)} was near the limit of the computer that asked. Its server may be faster.`);
      if (l.enough === false) notes.push(`${name}${at(l)} was short, so its numbers can still move.`);
      if (l.failed === true) notes.push(`${name}${at(l)} had too many errors for a speed.`);
      else if (l.steady === false) notes.push(`${name}${at(l)} did not settle while warming up, so its numbers can still move.`);
      if (finite(l.length_mismatches) && l.length_mismatches > 0) notes.push(`${name}${at(l)} had ${fmt(l.length_mismatches)} ${l.length_mismatches === 1 ? "answer" : "answers"} of another length, so the work was not quite the same.`);
    }
    const count = (t: Times | undefined) => finite(t?.count) ? t!.count : 0;
    return { load: after.load, requests: pair(before.requests, after.requests).slice(0, 2), ok: pair(before.ok, after.ok).slice(0, 2),
      ...Object.fromEntries(Object.entries(TIMES).flatMap(([name, [key]]) => {
        const x = before[key] as Times | undefined, y = after[key] as Times | undefined, said = PS.filter(p => (p !== "p95" || goals.has(`${name}_p95`)) && (finite(x?.[p]) || finite(y?.[p])));
        return said.length ? [[key, { of: [count(x), count(y)], ...Object.fromEntries(said.map(p => [p, pair(x?.[p], y?.[p])])) }]] : [];
      })),
      ...Object.fromEntries(Object.values(RATES).flatMap(([key]) => { const v = pair(before[key], after[key]); return v[0] === null && v[1] === null ? [] : [[key, v]]; })) };
  });
  const reached = loads.flatMap(({ after }) => [...goals].map(([name, goal]) => {
    const value = valueOf(after, name);
    return { load: after.load, name, goal, after: value, reached: value === null || unended(after) > 0 ? null : name in RATES ? value >= goal : value <= goal };
  }));
  return { schema: "rightnow-bench-compare.v1" as const, reads: "Each number is [before, after, change in percent]. of is how many values each side had.", loads: rows, goals: reached, notes };
}

const signed = (v: number | null): string | null => v === null ? null : `${v > 0 ? "+" : ""}${v}%`;
/** With `--before`, `--after` or `--goal` nothing is measured. */
export const COMPARES = ["before", "after", "goal"] as const;
export const COMPARE_PARAMS: Param[] = [
  { name: "before", type: "string", mcp: false, description: "With --after: set two measurements that --save made side by side. Nothing is measured or sent." },
  { name: "after", type: "string", mcp: false, description: "The folder of the later measurement." },
  { name: "goal", type: "string", mcp: false, description: `With --before: your goals, such as first_token_p99=300,tokens_s=2000. Names are ${NAMES}. Times are in ms.` },
];
export function compareSaved(p: Parsed): Result {
  const line = "rightnow bench --before FOLDER --after FOLDER", goals = goalsOf(str(p, "goal")), first = str(p, "before"), second = str(p, "after");
  if (first === undefined || second === undefined) throw usage("Name both saved measurements, the earlier one with --before.", line);
  const mine: readonly string[] = [...COMPARES, "json"];
  if ([...p.flags.keys()].some(f => !mine.includes(f)) || p.words.length > 1) throw usage("Two saved measurements are compared by themselves, and nothing is measured.", `${line}, with --goal if you have one.`);
  const before = readSummary(first, "The first"), after = readSummary(second, "The second");
  const data = compare(before, after, goals);
  const text = data.loads.map(l => {
    const row = l as Record<string, unknown>, rows: (string | number | null)[][] = [["requests", ...l.requests as number[], null, null], ["answers", ...l.ok as number[], null, null]];
    const add = (label: string, name: string, v: Pair | undefined) => {
      const goal = data.goals.find(g => g.load === l.load && g.name === name);
      if (!v && !goal) return;
      const [x, y, percent] = v ?? [null, goal!.after, null];
      rows.push([label, x, y, signed(percent), goal ? `${fmt(goal.goal)} ${goal.reached === null ? goal.after === null ? "not measured" : "open" : goal.reached ? "reached" : "missed"}` : null]);
    };
    for (const [name, [key, label]] of Object.entries(TIMES)) for (const q of PS) add(`${label} ${q} ms`, `${name}_${q}`, (row[key] as Record<string, Pair> | undefined)?.[q]);
    for (const [name, [key, label]] of Object.entries(RATES)) add(label, name, row[key] as Pair | undefined);
    return table([l.load === null ? "your traffic" : `load ${l.load}`, "before", "after", "change", "goal"], rows);
  }).join("\n\n");
  return { command: "bench", data, text: [text, ...(data.notes.length ? ["", ...data.notes] : []), "", "Nothing was sent."].join("\n") };
}
