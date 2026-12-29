/**
 * Where the finished kit may start for the last time, for whoever pays. The run is paid also where it doesn't pass on the
 * person's own GPU, so this is said in sight before Pay. Whoever lends the
 * computer reads it in the question before their yes (own/look.ts LOOK_PAID).
 */
const LINES = {
  theirs: ["Last start: on your GPU", "If it doesn't pass: you pay what the run used, no kit"],
  theirs_if_none: ["Last start: on our GPU, or on yours if none is free", "If it runs on yours and doesn't pass: you pay what the run used, no kit"],
} as const;
export type KitLastStart = keyof typeof LINES;
export type LastSaid = { told: KitLastStart; listed?: KitLastStart };
const starts = Object.keys(LINES) as KitLastStart[];
export const kitLastStart = (word: unknown): KitLastStart | undefined => starts.find(start => start === word);

/** The one place that makes these words: as two lines, as two rows of the check's table, and as running text for an agent to hand on. */
export function lastStartWords(last: KitLastStart | undefined): { lines: string[]; rows: [string, string][]; says: string } {
  if (!last || !Object.hasOwn(LINES, last)) return { lines: [], rows: [], says: "" };
  const [where, cost] = LINES[last];
  return { lines: [where, cost], rows: [["last start", where.slice("Last start: ".length)], ["", cost]], says: `${where}. ${cost}.` };
}
/** Keep the condition and the cost on one line, even beside a wide column of labels. */
export const lastStartRow = (prefix: string, value: string): string =>
  value === LINES.theirs_if_none[1] && prefix.length + value.length > 80 ? `  ${value}` : prefix + value;

/** A text with these words behind it. One without them stays as it is. */
export function addLastStart(text: string, last: KitLastStart | undefined): string;
export function addLastStart(text: string | undefined, last: KitLastStart): string;
export function addLastStart(text: string | undefined, last: KitLastStart | undefined): string | undefined {
  const { says } = lastStartWords(last);
  return !says ? text : text ? `${text} ${says}` : says;
}
export const lastStartIn = (text: string): KitLastStart | undefined => starts.find(start => text.includes(lastStartWords(start).says));
export const saysLastStart = (text: string): boolean => lastStartIn(text) !== undefined;
/** The same text without them, where they stand beside it already. */
export function withoutLastStart(text: string): string {
  const { says } = lastStartWords(lastStartIn(text));
  return !says ? text : text === says ? "" : text.replace(` ${says}`, "");
}
