import { SHORT_RUN_ID } from "./core/args.ts";
import { shortTime } from "./core/clock.ts";
import { marks, paintSign, runSigns, type RunSign } from "./core/style.ts";

/**
 * `rightnow runs` on a person's own screen: one sign with a colour of its own for how a run stands, the model whole, and the
 * hour by this computer's clock. A pipe, a file, --json, MCP and an agent's shell keep the plain table (remote.ts runsTable).
 */
export interface ListRow {
  id: string;
  sign: RunSign;
  model: string | null;
  gpu: string | null;
  /** The word of its state, and what may stand behind it where there is room. */
  state: string;
  more?: string | undefined;
  /** What there is to say of its kit, said behind its state, else null. */
  kit: string | null;
  /** When it was asked for, in milliseconds, or null where the list does not say it. */
  at: number | null;
}

export interface ListShown {
  text: string;
  /** Lines that are painted here, each by its plain words: its sign and the word of its state alone, never the whole row. */
  painted: ReadonlyMap<string, string>;
  /** How an ID of this list is written in it. */
  idOf: (id: string) => string;
}

/** So much of an ID is enough for rightnow run. Where two runs begin alike, it takes the hyphen and what follows it too. */
const SHORT = 8, LONGER = SHORT + 2;

/** How much of every ID names one run alone on this page, including rows hidden by filters. */
function shortest(ids: readonly string[], among: readonly string[]): number {
  const all = [...new Set([...among, ...ids])], most = Math.max(0, ...all.map(id => id.length));
  for (let n = SHORT; n < most; n = n === SHORT ? LONGER : n + 1) {
    if (ids.every(id => SHORT_RUN_ID.test(id.slice(0, n)) && all.filter(other => other.startsWith(id.slice(0, n))).length === 1)) return n;
  }
  return most;
}

/** The day a run was asked for by this computer's clock, with the hour where that day is today. */
export function listTime(at: number, now: number): string {
  const d = new Date(at), today = new Date(now);
  if (d.toDateString() === today.toDateString()) return `today ${shortTime(at, now)}`;
  const day = `${d.getDate()} ${d.toLocaleDateString("en-GB", { month: "short" }).slice(0, 3)}`;
  return d.getFullYear() === today.getFullYear() ? day : `${day} ${d.getFullYear()}`;
}

/** An hour that is still to come: the day stands before it where it is another one. */
export function untilTime(at: number, now: number): string {
  const said = listTime(at, now);
  return said.startsWith("today ") ? said.slice(6) : `${said}, ${shortTime(at, at)}`;
}

/** A name that is wider than a line goes on in the next one, after a separator where there is one. Nothing of it is left out. */
function parts(name: string, room: number): string[] {
  const lines: string[] = [];
  let left = name;
  while (left.length > room) {
    const end = Math.max(...["-", "_", "/"].map(mark => left.lastIndexOf(mark, room - 1))) + 1;
    const take = end > room / 2 ? end : room;
    lines.push(left.slice(0, take));
    left = left.slice(take);
  }
  return [...lines, left];
}

/** What stands together on a line, and goes on in the next one where the line is full. */
function packed(pieces: readonly string[], room: number): string[] {
  const lines: string[] = [];
  for (const piece of pieces) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 2 + piece.length <= room) lines[lines.length - 1] = `${last}  ${piece}`;
    else lines.push(piece);
  }
  return lines;
}

/**
 * The list for `width` columns, newest first as it is given. What gives way, in this order: the ID down to its first letters,
 * what stands behind the word of a state, then the one line a run has. The model stays whole.
 * `among`: every run on the newest page. Older pages keep whole IDs because prefix lookup has a page limit.
 */
export function runsList(rows: readonly ListRow[], o: { width?: number | undefined; now: number; among?: readonly string[] | undefined;
  env?: Record<string, string | undefined>; platform?: string }): ListShown {
  const signs = runSigns(marks(o.env, o.platform)), painted = new Map<string, string>();
  // A line that is as wide as the window would be broken once more (core/output.ts narrowed).
  const room = o.width === undefined ? Infinity : Math.max(24, o.width - 1);
  const when = (x: ListRow): string | null => (x.at === null ? null : listTime(x.at, o.now));
  // A run that ended without a kit says so by its state.
  const state = (x: ListRow, whole: boolean): string => x.state + (x.kit === null || x.kit === "none" ? "" : `, kit ${x.kit}`) + (whole && x.more ? `, ${x.more}` : "");
  const least = o.among ? shortest(rows.map(x => x.id), o.among) : Infinity;
  const tabled = (idLength: number, whole: boolean): string[] | null => {
    const cells = [["Run", "Model", "GPU", "State", "Created"],
      ...rows.map(x => [x.id.slice(0, idLength), x.model ?? "-", x.gpu ?? "-", state(x, whole), when(x) ?? "-"])];
    const wide = cells[0]!.map((_, i) => Math.max(...cells.map(r => r[i]!.length)));
    const lines = cells.map((r, i) => `${i === 0 ? " " : signs[rows[i - 1]!.sign]} ${r.map((c, at) => c.padEnd(wide[at]!)).join("  ")}`.trimEnd());
    if (lines.some(line => line.length > room)) return null;
    const at = 2 + wide[0]! + 2 + wide[1]! + 2 + wide[2]! + 2;
    rows.forEach((x, i) => painted.set(lines[i + 1]!, paintSign(lines[i + 1]!, x.sign, { at, length: cells[i + 1]![3]!.length })));
    return lines;
  };
  const shown = (idLength: number) => (id: string): string => id.slice(0, idLength);
  for (const [idLength, whole] of [[Infinity, true], [least, true], [least, false]] as const) {
    const lines = tabled(idLength, whole);
    if (lines) return { text: lines.join("\n"), painted, idOf: shown(idLength) };
  }
  // Two lines or more for each run: its sign, its ID and its state, and under them the model whole and the rest.
  const lines = rows.flatMap(x => {
    let head = `${signs[x.sign]} ${x.id.slice(0, least)}`, word: { at: number; length: number } | undefined;
    const says = [state(x, true), state(x, false)], said = says.find(words => head.length + 2 + words.length <= room);
    if (said !== undefined) {
      word = { at: head.length + 2, length: said.length };
      head += `  ${said}`;
    }
    const below = said === undefined ? [says.find(words => words.length <= room - 4) ?? x.state] : [];
    painted.set(head, paintSign(head, x.sign, word));
    const names = x.model === null ? [] : parts(x.model, room - 4), rest = [x.gpu, ...below, when(x)].filter((v): v is string => v !== null);
    return [head, ...[...names.slice(0, -1), ...packed([...names.slice(-1), ...rest], room - 4)].map(line => `    ${line}`)];
  });
  return { text: lines.join("\n"), painted, idOf: shown(least) };
}
