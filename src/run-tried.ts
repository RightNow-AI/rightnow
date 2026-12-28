import { timesWords } from "./run-why.ts";
import { triesSaid } from "./run-tries.ts";
import { rows } from "./core/style.ts";

/**
 * What a run tried, once it ended: `live.tried`, at most TRIED_MOST rows, the best first, and how many more there were.
 * Closed words and numbers alone. A speed is named after who measured it, our quick bench or our check, and never as a gain.
 */
export const TRIED_MOST = 5;
export const TRIED_CHANGES = ["kernels", "serving", "settings"] as const;
export const TRIED_WHY = ["slower", "not_faster", "answers_differed", "did_not_run", "out_of_time", "not_better_than_settings"] as const;
export const TRIED_BY = ["bench", "judge"] as const;
type Change = (typeof TRIED_CHANGES)[number];
type Why = (typeof TRIED_WHY)[number];
export interface TriedRow {
  /** What kind of change it was. */
  changes?: Change[];
  /** So many times as fast as the original: 1.04, never 0.04. */
  times?: number;
  by?: (typeof TRIED_BY)[number];
  /** This one is the result. */
  kept?: true;
  why?: Why;
}
/** `more`: how many tries are in no row. */
export interface RunTried { rows: TriedRow[]; more?: number }

const MORE_MAX = 10_000, TIMES = [0.01, 10_000] as const;
const isIn = <T extends string>(of: readonly T[], v: unknown): v is T => (of as readonly unknown[]).includes(v);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** A row is read whole or not at all: half of one could say another thing than the whole. `gain`: the run ended with one. */
function readRow(v: unknown, gain: boolean): TriedRow | null {
  const o = obj(v);
  if (!o) return null;
  const { changes, times, by, kept, why } = o;
  // A kept one is the result, so it stands only beside a gain and has no reason against it.
  if (kept === undefined ? !isIn(TRIED_WHY, why) : kept !== true || why !== undefined || !gain) return null;
  if (changes !== undefined && (!Array.isArray(changes) || changes.length === 0 || !changes.every(x => isIn(TRIED_CHANGES, x)) || new Set(changes).size !== changes.length)) return null;
  if ((times === undefined) !== (by === undefined) || (times !== undefined && (typeof times !== "number" || !(times >= TIMES[0] && times <= TIMES[1]) || !isIn(TRIED_BY, by)))) return null;
  return {
    ...(changes !== undefined && { changes: TRIED_CHANGES.filter(x => (changes as Change[]).includes(x)) }),
    // The speed of other answers is no speed, and one that nobody checked in time is not said.
    ...(times !== undefined && why !== "answers_differed" && why !== "out_of_time" && { times: times as number, by: by as "bench" | "judge" }),
    ...(kept === true ? { kept } : { why: why as Why }),
  };
}

/** A row that does not read is left out alone and counted with the tries that are in no row. */
export function readTried(v: unknown, gain: boolean): RunTried | undefined {
  const o = obj(v);
  if (!o || !Array.isArray(o.rows)) return;
  const kept = o.rows.slice(0, TRIED_MOST).map(x => readRow(x, gain)).filter(x => x !== null);
  const more = typeof o.more === "number" && Number.isInteger(o.more) && o.more >= 0 && o.more <= MORE_MAX ? o.more + o.rows.length - kept.length : undefined;
  return kept.length || more ? { rows: kept, ...(more !== undefined && { more }) } : undefined;
}

const CHANGE_WORDS: Readonly<Record<Change, string>> = { kernels: "kernels", serving: "serving", settings: "settings" };
const label = (x: TriedRow): string => x.changes?.map(c => CHANGE_WORDS[c]).join(", ") ?? "a version";

/** What became of it. A speed is said only where it goes with the word beside it. */
function came(x: TriedRow): string {
  if (x.kept) return "kept, this is your result";
  const t = x.times, on = x.by === "judge" ? " in our check" : ", not checked", speed = t === undefined ? "" : `${timesWords(t)}${on}`;
  if (x.why === "slower") return t !== undefined && t < 1 ? speed : "slower";
  if (x.why === "not_faster") return t === 1 ? speed : "not clearly faster" + (t !== undefined && t > 1 ? ` (${speed})` : "");
  if (x.why === "out_of_time") return "looked faster and was not checked in time";
  return x.why === "answers_differed" ? "answers outside your rule" : x.why === "did_not_run" ? "did not run" : "settings alone give as much";
}
const moreSaid = (t: RunTried): string[] => (!t.more ? [] : [t.rows.length ? `And ${t.more} more.` : `${triesSaid(t.more)} in all.`]);

/** For a terminal, under the reason of the end. */
export const triedLines = (t: RunTried): string[] =>
  t.rows.length ? ["  What we tried", ...rows(t.rows.map(x => [label(x), came(x)] as const), "    "), ...moreSaid(t).map(s => `    ${s}`)] : moreSaid(t).map(s => `  ${s}`);
/** The same in one line, for an agent to read out. */
export const triedSays = (t: RunTried): string => [...t.rows.map(x => `${label(x)}: ${came(x)}.`.replace(/^./, c => c.toUpperCase())), ...moreSaid(t)].join(" ");
