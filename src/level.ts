import { hoursRow, readCardHours, type CardHours } from "./core/own-takes.ts";
import { CliError } from "./core/errors.ts";
import { usd } from "./core/money.ts";
import { closedWord } from "./known-words.ts";

/**
 * How long our agent may work on a run. The person chooses it before Pay, and RightNow alone says which levels it takes and
 * what each one means for this very order. Where it says nothing there is no choice, and every text is the one of before.
 * The default is never sent and never named: a run without the word is one.
 */
export const LEVELS = ["default", "max", "ultra"] as const;
export type Level = (typeof LEVELS)[number];
/** What goes in a request, in a link and in an answer. */
export type Longer = Exclude<Level, "default">;
const LONGER = ["max", "ultra"] as const satisfies readonly Longer[];
const NAMES: Record<Level, string> = { default: "Default", max: "Max", ultra: "Ultra" };
/** One level of this very order: its time and its total, both RightNow's. */
export interface LevelRow { level: Level; at_most_cents: number; hours: CardHours }
/** As the check hands them on. `ask`: the question by itself, where data.ask does not hold it. */
export interface LevelChoice { offered: LevelRow[]; ask?: string }

const longer = (v: unknown): Longer | undefined => LONGER.find(word => word === v);
/** The level of a run or of an answer, beside the default. Another word is none. */
export const levelOf = (v: unknown): Longer | undefined => longer(v);

/** The levels that RightNow's list takes beside the default. Read whole or not at all. */
export function readLevelsOffered(v: unknown): Longer[] | undefined {
  return Array.isArray(v) && v.length > 0 && new Set(v).size === v.length && v.every(word => longer(word)) ? LONGER.filter(word => v.includes(word)) : undefined;
}

/**
 * The levels of this order with the time and the total of each, as the check answered. Read whole or not at all: half a list
 * would be a choice that RightNow did not give. `total` is the answer's own, for the level that it is about: where the row of
 * that level has another one, nobody knows which is true.
 */
export function readLevels(v: unknown, level: Level, total: number | undefined): LevelRow[] | undefined {
  if (!Array.isArray(v) || v.length < 2 || v.length > LEVELS.length) return;
  const rows: LevelRow[] = [];
  for (const one of v as unknown[]) {
    const { level, at_most_cents, hours } = (typeof one === "object" && one !== null && !Array.isArray(one) ? one : {}) as Record<string, unknown>;
    const word = LEVELS.find(name => name === level), time = readCardHours(hours);
    if (!word || rows.some(row => row.level === word) || !time || !Number.isSafeInteger(at_most_cents) || (at_most_cents as number) < 1) return;
    rows.push({ level: word, at_most_cents: at_most_cents as number, hours: time });
  }
  const sorted = LEVELS.flatMap(word => rows.filter(row => row.level === word));
  return sorted[0]!.level === "default" && sorted.some(row => row.level === level && row.at_most_cents === total) ? sorted : undefined;
}

const big = (text: string): string => text[0]!.toUpperCase() + text.slice(1);
const ULTRA_ENDS = "It works until your target, your At most or Stop ends it.";
export const ULTRA_COST = "It can use all of At most and still miss the target.";
/** The level of a run or of a checked order, in one line. Nothing for the default. */
export const levelSay = (level: Longer | undefined): string | undefined => level && `Level: ${NAMES[level]}.${level === "ultra" ? ` ${ULTRA_ENDS}` : ""}`;
/** The level in the row of a run. What ends ultra is said while it can still end. */
export const levelRow = (level: Longer | undefined, ended: boolean): string | null => level ? `${NAMES[level]}${level === "ultra" && !ended ? ", until your target, your At most or Stop" : ""}` : null;
/** Beside the total of a checked order, before the yes. `hours`: where nothing else there says how long it takes. */
export const levelSays = (level: Longer | undefined, hours?: CardHours): string[] =>
  level ? [[levelSay(level), hours && `${big(hoursRow(hours))}.`, level === "ultra" && ULTRA_COST].filter(Boolean).join(" ")] : [];
export const levelName = (level: Level): string => NAMES[level] + (level === "default" ? " (Recommended)" : "");
/** What one level means: how long, and the most that it can cost. */
const means = (row: LevelRow): string => `${hoursRow(row.hours)}. At most ${usd(row.at_most_cents)}.${row.level === "ultra" ? ` It needs your target. ${ULTRA_ENDS} ${ULTRA_COST}` : ""}`;
export const LEVEL_ASK = "How long may our agent work?";
/** What a person who chooses in the terminal reads, a row for each. */
export const levelRows = (rows: readonly LevelRow[]): [string, string][] => rows.map(row => [levelName(row.level), big(means(row))]);
const named = (words: readonly string[]): string => words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;

/** What a person types behind those rows. Enter alone is the default, which is recommended. Undefined: another word, so it is asked again. Null: they left, or the terminal is gone. */
export const LEVEL_TYPE = "Level [Default]: ";
export function levelAnswer(said: string | null | undefined, offered: readonly Longer[]): Level | null | undefined {
  if (said === null || said === undefined) return null;
  const word = said.trim().toLowerCase();
  return word === "" ? "default" : (["default", ...offered] as const).find(one => one === word || one[0] === word);
}
export const levelTyped = (offered: readonly Longer[]): string => `Type ${named(["default", ...offered])}, then Enter.`;
export const ULTRA_MS = "Your target, in milliseconds per token after the first: ";
export const ULTRA_LOAD = "How many requests run at once: ";

/** The question with every level in it, for somebody who reads it from an agent. */
export const levelQuestion = (rows: readonly LevelRow[]): string => [LEVEL_ASK, ...rows.map(row => `${levelName(row.level)}: ${means(row)}`)].join(" ");
const others = (rows: readonly LevelRow[]): Longer[] => rows.flatMap(row => row.level === "default" ? [] : [row.level]);
/** Before the question of the next step, so one answer is enough: a yes alone is one to the default. */
export const levelFirst = (rows: readonly LevelRow[]): string => `${levelQuestion(rows)} Say ${named(others(rows).map(word => NAMES[word]))} if you want that instead. For Default:`;
/** Where the answer holds no question that the choice could stand in. */
export const LEVEL_FIRST = "Ask the person data.levels.ask first.";
/** What an agent does with the answer. */
export const levelStep = (rows: readonly LevelRow[]): string =>
  `The person chooses the level, never you. For Default go on with this answer. For ${named(others(rows))}, run this same check again with level set to it and every other setting kept.${others(rows).includes("ultra") ? " ultra also needs target-ms and at-load: ask for both first." : ""}`;

/** `&level=` on the page that the person opens. The page names the default by itself. */
export const withLevel = (link: string, level: unknown): string => { const word = longer(level); return word ? `${link}${link.includes("?") ? "&" : "?"}level=${word}` : link; };

const NOTHING_SENT = "Nothing was sent or ordered.";
/** The word that was typed. Another one is refused and never repeated. */
export const typedLevel = (text: string | undefined): Level | undefined => text === undefined ? undefined : closedWord("level", text, LEVELS);
/** Before anything of the model leaves: only what RightNow's own list takes is asked for. */
export function holdLevel(level: unknown, offered: readonly Longer[] | undefined): void {
  const word = longer(level);
  if (!word || offered?.includes(word)) return;
  throw offered?.length ? new CliError("usage", `RightNow offers ${named(["default", ...offered])} as a level today.`, "usage", `Take one of them. ${NOTHING_SENT}`, { data: { sent: false } })
    : new CliError("usage", "RightNow offers no choice of level today.", "usage", `Leave it out. ${NOTHING_SENT}`, { data: { sent: false } });
}
export const ULTRA_TARGET = "Ultra works until your target. How many milliseconds per token do you want after the first, and how many requests run at once?";
/** Ultra without a target has nothing to end at. Nothing of the model has left. */
export const ultraNeedsTarget = (): CliError => Object.assign(new CliError("usage", "Ultra needs your target.", "usage",
  `Ask the person for both, then add --target-ms MS and --at-load N. ${NOTHING_SENT}`, { data: { sent: false, ask: ULTRA_TARGET } }),
  { person: `Add --target-ms MS and --at-load N: the milliseconds per token after the first, and how many requests run at once. ${NOTHING_SENT}` });
/** A model that has no time per token has nothing that ultra could end at. */
export const ultraHasNoTarget = (sent = false): CliError => new CliError("usage", "Ultra ends at a time per token, and this model has none.", "usage", `Take another level. ${sent ? "Nothing was ordered." : NOTHING_SENT}`, { data: { sent } });

/** Whether an answer holds a total or a page of a run. Each of its places and its setups can hold one of its own. */
const orders = (answer: Record<string, unknown>): boolean => answer.start_open === true || ["quote_v2", "quote", "at_most_cents", "start_url", "levels"].some(name => answer[name] != null) ||
  ["places", "candidates"].some(name => Array.isArray(answer[name]) && (answer[name] as unknown[]).some(row => typeof row === "object" && row !== null && ["at_most_cents", "personal_at_most_cents", "quote_v2"].some(one => (row as Record<string, unknown>)[one] != null)));
/**
 * The answer is about the level that was asked for, or it has no total and no page here: another level's figures would be read as
 * this one's. An answer that names none is about the default. An existing run keeps the level it was started with.
 */
export function sameLevel(asked: unknown, answer: Record<string, unknown>): boolean {
  const said = answer.level === undefined || answer.level === null || answer.level === "default" ? undefined : longer(answer.level) ?? null;
  return said === longer(asked) || !!answer.open_order_id || !orders(answer);
}
export const otherLevel = (): CliError => new CliError("server", "RightNow's answer is for another level than yours, so no total and no Start page is shown.", "network",
  "Nothing was ordered or charged. Run the same line again, or use --level default.", { data: { sent: true } });
