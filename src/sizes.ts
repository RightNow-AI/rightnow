import { CliError } from "./core/errors.ts";
import { ERRORS } from "./core/codes.ts";
import type { Next } from "./core/output.ts";

/**
 * The sizes of the requests that the buyer's own code sends to the model: how long a text, how large a picture, how many
 * seconds of sound, each with its share of all requests in percent. Numbers alone, in one closed form, never a sentence and
 * never an input itself. Whether RightNow takes them, and how many, is its catalog's to say (`sizes_most` in GET /catalog):
 * without that mark none is sent. What a run does with them is the check's to say (`sizes_measured`).
 */
export type Size = Readonly<Record<string, number>>;
export const MEASURED = ["all", "commonest", "part", "none"] as const;
export interface SizesSaid { sent: readonly Size[]; /** Null: RightNow did not say. */ measured: (typeof MEASURED)[number] | null; says: string; /** On their own GPUs: which calls the kit answers itself (own-sizes.ts). */ kit_says?: string }
const num = (v: number): string => v.toLocaleString("en-US");

/** The words of a number, the same as on the Start page. One that this CLI does not know is said by its own letters. */
const WORDS: Readonly<Record<string, (n: string, one: boolean) => string>> = {
  rows: n => `${n} in one call`,
  length: n => `length ${n}`,
  high: n => `${n} high`,
  wide: n => `${n} wide`,
  seconds: (n, one) => `${n} ${one ? "second" : "seconds"}`,
  steps: (n, one) => `${n} ${one ? "step" : "steps"}`,
};
const KNOWN = Object.keys(WORDS);
const numbersOf = (s: Size): [string, number][] => Object.entries(s).filter(([name]) => name !== "share");
/** Both sides of a picture are one thing to a person. */
const sidesWords = (high: number, wide: number): string => high === wide ? `${num(high)} by ${num(wide)} pixels` : `${num(high)} pixels high and ${num(wide)} wide`;
/** One size without its share: `8 in one call, 512 by 512 pixels, 30 steps`. */
export const sizeWords = (s: Size): string => numbersOf(s).flatMap(([name, n]) => s.high && s.wide && name === "wide" ? [] : s.high && s.wide && name === "high" ? [sidesWords(s.high, s.wide)]
  : [Object.hasOwn(WORDS, name) ? WORDS[name]!(num(n), n === 1) : `${name.replaceAll("_", " ")} ${num(n)}`]).join(", ");
const shared = (s: Size): string => `${sizeWords(s)} (${s.share}%)`;
/** Every size, with its share where there are several. */
export const sizesList = (all: readonly Size[]): string => (all.length === 1 ? sizeWords(all[0]!) : all.map(shared).join(", then "));

const EXAMPLE = "length:512@80,length:2048@20", BATCH = "rows:8-high:480-wide:640";
const KNOWN_SAYS = KNOWN.map(name => (name === "rows" ? "rows or batch (how many in one call)" : name)).join(", ");
/** The picture as the person's code hands it over: what the model's own processor makes of it is another size, and the judge makes it too. */
const ROWS_SAYS = "rows is how many go in one call, high and wide are a picture's pixels", BEFORE = "before the model's own image processor", BATCH_SAYS = `${ROWS_SAYS} ${BEFORE}`;
const ITEM = /^\s*([a-z][a-z_]{2,23}:[1-9]\d{0,8}(?:-[a-z][a-z_]{2,23}:[1-9]\d{0,8})*)(?:@([1-9]\d{0,2}))?\s*$/;
const usage = (message: string): CliError => new CliError("usage", message, "usage",
  `Write a size as --sizes ${EXAMPLE}, or ${BATCH} for one with several numbers: ${BATCH_SAYS}. The words are ${KNOWN_SAYS}. The number after @ is its share of all requests in percent.`);
/** Anything else is refused before a request. The Start link carries the same writing (withSizes). */
export function parseSizes(text: string | undefined): Size[] | null {
  if (text === undefined) return null;
  const items = text.split(","), all = items.map((item): Size => {
    // Many say batch for it. What goes out has one word.
    const m = ITEM.exec(item), pairs = (m?.[1] ?? "").split("-").map(pair => pair.split(":") as [string, string]).map(([name, n]): [string, string] => [name === "batch" ? "rows" : name, n]);
    if (!m || pairs.some(([name]) => name === "share")) throw usage("--sizes takes the sizes that your code sends, in numbers alone, with no sentence.");
    if (new Set(pairs.map(([name]) => name)).size !== pairs.length) throw usage("Each number stands once in a size.");
    if (m[2] === undefined && items.length > 1) throw usage("With several sizes each one names its share of all requests.");
    // One order for the same size, however it was typed: the check, its digest and the link then say the same.
    const at = (name: string): number => (KNOWN.includes(name) ? KNOWN.indexOf(name) : KNOWN.length);
    pairs.sort(([a], [b]) => at(a) - at(b) || (a < b ? -1 : 1));
    return { ...Object.fromEntries(pairs.map(([name, n]) => [name, Number(n)])), share: Number(m[2] ?? 100) };
  });
  if (new Set(all.map(sizeWords)).size !== all.length) throw usage("Each size stands once.");
  if (all.reduce((sum, s) => sum + s.share!, 0) !== 100) throw usage("The shares of all sizes together are 100 percent.");
  return all;
}
export const sizesText = (all: readonly Size[]): string => all.map(s => numbersOf(s).map(([name, n]) => `${name}:${n}`).join("-") + (s.share === 100 ? "" : `@${s.share}`)).join(",");

const notTaken = (which: string, message: string, hint: string, data: Record<string, unknown> = {}): CliError =>
  new CliError("sizes_not_taken", message, ERRORS.sizes_not_taken.exit, hint, { data: { which, ...data }, retry: false });
/** How many sizes a check may name. Undefined: RightNow's catalog says nothing of it, and takes none. */
export const readSizesMost = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 64 ? v as number : undefined);
/** Holds the sizes to what is offered, before anything is sent. RightNow holds them again. */
export function holdSizes(all: readonly Size[], most: number | undefined): void {
  if (most === undefined) throw notTaken("not_taken_yet", "RightNow takes no sizes of your requests today.", "Nothing was asked or charged. Run the same check without --sizes: the run is then made as always. A model that writes no text, on GPUs that RightNow rents: --usual-load N still says how many you send in one call.");
  if (all.length > most) throw notTaken("too_many", `A run takes at most ${most} ${most === 1 ? "size" : "sizes"}.`, "Nothing was asked or charged. Keep the sizes that most requests have, with shares that make 100 percent together.", { sizes_most: most });
}
/** How many go in one call, as most of their calls have it. Undefined where no size says it. */
export const callsOf = (all: readonly Size[]): number | undefined => {
  if (!all.some(s => s.rows)) return undefined;
  const each = new Set(all.map(s => s.rows ?? 1));
  return each.size === 1 ? [...each][0] : commonest(all)?.rows ?? (commonest(all) ? 1 : undefined);
};
/** No size is taken, and their number for one call is: `step` is the same check with it as the usual load, `line` the same as a person types it. */
export const sizesAsCalls = (step: Next, line: string): CliError =>
  Object.assign(new CliError("sizes_not_taken", "RightNow takes no sizes of your requests today. How many you send in one call still goes along.", ERRORS.sizes_not_taken.exit,
    `Nothing was sent. Run next: the same check with usual-load ${step.arguments["usual-load"]} in place of the sizes. For a model that writes no text that is how many go in one call, as the person said it. Tell them that nothing else of their sizes is taken.`,
    { next: [step], data: { which: "not_taken_yet", sent: false }, retry: false }), { person: `Nothing was sent.\nNext: ${line}` });
/** The same on the person's own GPUs, where a run is measured with one in a call: that is said, and `step` is the check without the sizes. */
export const sizesOnOwn = (step: Next, line: string, says: string): CliError =>
  Object.assign(new CliError("sizes_not_taken", `RightNow takes no sizes of your requests today. ${says}`, ERRORS.sizes_not_taken.exit,
    "Nothing was sent. Tell the person that sentence. With their yes run next: the same check without the sizes.", { next: [step], data: { which: "not_taken_yet", sent: false }, retry: false }), { person: `Nothing was sent.\nNext: ${line}` });
/** RightNow read everything else of the check before, so what it could not take is one of these numbers. */
export const sizesUnread = (all: readonly Size[]): CliError => notTaken("not_read", "RightNow could not take these sizes.",
  `Nothing was asked or charged. The words are ${KNOWN_SAYS}. Look at each number and its word again, or run the same check without --sizes.`, { sizes: all });

/** The one that most requests have. Undefined where two have the same share. */
export const commonest = (all: readonly Size[]): Size | undefined => {
  const [first, second] = [...all].sort((a, b) => b.share! - a.share!);
  return first && first.share !== second?.share ? first : undefined;
};
/** Many models bring every picture to one size of their own. RightNow does not say yet whether this one does, so the condition is said with it: a size that a run leaves out is no reason against the run there (#22, #127). */
const ONE_SIZE = "If your model resizes every picture to one size first, the size of yours does not matter.";
const hasPicture = (all: readonly Size[]): boolean => all.some(s => s.high !== undefined || s.wide !== undefined);
const UNSAID = "RightNow did not say if this run measures at your sizes.";
/** What the code sends and what the run measures of it, a line each. */
export function sizesLines(all: readonly Size[], word: SizesSaid["measured"]): string[] {
  const most = commonest(all);
  return [`Your code sends: ${sizesList(all)}.`,
    ...(word === "none" ? ["This run is measured with sizes that RightNow chooses, not with these.", ...(hasPicture(all) ? [ONE_SIZE] : [])] : [word === null || word === "part" ? UNSAID
      : all.length === 1 ? (Object.keys(all[0]!).every(name => name === "rows" || name === "share") ? "Measured with that many." : "Measured at your size.")
      : word === "all" ? `Measured at each of your ${all.length} sizes.`
      : `Measured at your most common size${most ? `: ${sizeWords(most)}` : ""}.`])];
}
/**
 * What the run does with them, before Start. Undefined where the check named none. Where it measures a part of what was named,
 * only RightNow's own `measured_for` says which: what was sent is never said as if it was measured.
 */
export function sizesSaid(sent: unknown, measured: unknown, measuredFor?: unknown): SizesSaid | undefined {
  if (!Array.isArray(sent) || !sent.length) return undefined;
  const all = sent as Size[], word = MEASURED.find(w => w === measured) ?? null;
  return { sent: all, measured: word, says: usualBeside(all, word, measuredFor) ?? (word === "part" ? (whoseOf(measuredFor) === "named" ? measuredForSaid(measuredFor) : undefined) ?? UNSAID : sizesLines(all, word).join(" ")) };
}
/** How many go in one call names no size of a picture. Where RightNow adds its usual one, that is said, and never as if the person had named it. */
function usualBeside(all: readonly Size[], word: SizesSaid["measured"], measuredFor: unknown): string | undefined {
  const bare = all.filter(s => s.high === undefined && s.wide === undefined).length, line = whoseOf(measuredFor) === "usual" && bare ? measuredForSaid(measuredFor) : undefined;
  if (line === undefined) return undefined;
  if (word === "part" || bare === all.length) return `Your code sends: ${sizesList(all)}. ${line}`;
  return word === "all" || word === "commonest" ? `${sizesLines(all, word).join(" ")} Where you named no size, we measure with the usual one.` : undefined;
}
/** The same for a card: a line each, unless RightNow's own form said more than those lines do. */
export const sizesShown = (s: SizesSaid): string[] => { const lines = sizesLines(s.sent, s.measured); return s.says === lines.join(" ") ? lines : [s.says]; };

/** The largest number of each kind that RightNow writes in its own answer, the smallest beside it. */
const BOUNDS: Readonly<Record<string, readonly [number, number]>> = { rows: [1, 4096], length: [1, 1_048_576], high: [16, 16_384], wide: [16, 16_384], seconds: [1, 3600], steps: [1, 1000], share: [1, 100] };
const only = (o: Record<string, unknown>, names: readonly string[]): boolean => Object.keys(o).every(name => names.includes(name));
const isMadeSize = (v: unknown): v is Size => {
  const s = v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {}, names = Object.keys(s);
  return names.length > 1 && "share" in s && names.every(name => Object.hasOwn(BOUNDS, name) && Number.isInteger(s[name]) && (s[name] as number) >= BOUNDS[name]![0] && (s[name] as number) <= BOUNDS[name]![1]);
};
/** Always the height first and by its name. One in a call is said on its own, unless it is all there is. */
const madeWords = (s: Size, rowsLast: boolean): string => {
  const { rows, high, wide, share: _share, ...rest } = s as Record<string, number>, calls = rows === undefined ? [] : [rows === 1 ? "one in a call" : WORDS.rows!(num(rows), false)];
  const sides = high !== undefined && wide !== undefined ? [`${num(high)} pixels high by ${num(wide)} wide`] : high !== undefined ? [`${num(high)} pixels high`] : wide !== undefined ? [`${num(wide)} pixels wide`] : [];
  const others = KNOWN.flatMap(name => (rest[name] === undefined ? [] : [WORDS[name]!(num(rest[name]!), rest[name] === 1)]));
  return (rowsLast ? [...sides, ...others, ...calls] : [...calls, ...sides, ...others]).join(", ");
};
const NOT_IN: Readonly<Record<string, string>> = { rows: "number in one call", length: "length", high: "height", wide: "width", seconds: "seconds", steps: "steps" };
/** The numbers they named that this run does not have. Both sides of a picture are its size. */
const leftWords = (out: readonly string[]): string[] => {
  const picture = out.includes("high") && out.includes("wide"), more = out.filter(name => !picture || (name !== "high" && name !== "wide")), names = more.map((name, i) => `${i ? "the" : "The"} ${NOT_IN[name]}`);
  return [...(picture ? [`The picture's size is not part of this run. ${ONE_SIZE}`] : []),
    ...(names.length ? [`${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} ${names.length > 1 || more[0]!.endsWith("s") && more[0] !== "rows" ? "are" : "is"} not part of this run.`] : [])];
};
/**
 * `measured_for` of a check and of a run: what the run is measured with, and whether that is their own word, our usual size or
 * the engine's pick. Read in its closed form alone. Undefined for every other form: then nothing is said of it.
 */
export function measuredForSaid(v: unknown): string | undefined {
  const m = v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {}, all = m.sizes, out = m.left_out ?? [];
  if (m.whose === "engine") return only(m, ["whose"]) ? "You named no size, so our engine picks one." : undefined;
  if (m.whose !== "named" && m.whose !== "usual" || !only(m, ["whose", "sizes", "measured", "left_out"]) || m.measured !== "all" && m.measured !== "commonest") return undefined;
  if (!Array.isArray(all) || all.length < 1 || all.length > 6 || !all.every(isMadeSize) || all.reduce((sum, s) => sum + s.share!, 0) !== 100) return undefined;
  // In one order and each once. A number that a size has is not left out as well.
  if (!Array.isArray(out) || "left_out" in m && !out.length || out.some((name, i) => !KNOWN.includes(name) || i > 0 && KNOWN.indexOf(out[i - 1]) >= KNOWN.indexOf(name) || all.some(s => name in s))) return undefined;
  const usual = m.whose === "usual", most = m.measured === "commonest" ? commonest(all) : undefined;
  // One in a call can be the run's own word beside sizes that they named, so it is never said as if they had named it.
  const one = !usual && all.every(s => s.rows === 1 && Object.keys(s).length > 2), said = (s: Size): string => madeWords(one ? { ...s, rows: undefined } as unknown as Size : s, usual);
  const list = all.length === 1 ? said(all[0]!) : all.map(s => `${said(s)} (${s.share}%)`).join(", then ");
  const each = all.length === 1 ? [] : [m.measured === "all" ? `Measured at each of these ${all.length} sizes.` : `Measured at the most common one${most ? `: ${said(most)}` : ""}.`], alone = one ? ["Measured with one in a call."] : [];
  if (out.length) return [`Measured with ${most ? said(most) : list}${one ? ", one in a call" : ""}.`, ...(all.length > 1 && m.measured === "commonest" && !most ? each : []), ...leftWords(out)].join(" ");
  return usual ? [`We measure with ${list}.`, ...each, all.length === 1 ? "You named no size, so this is the usual one." : "You named no size, so these are the usual ones."].join(" ") : [`You named ${list}.`, ...each, ...alone].join(" ");
}

const whoseOf = (v: unknown): unknown => (v !== null && typeof v === "object" ? (v as Record<string, unknown>).whose : undefined);
/** The same for a check that named no size. `named` is then somebody else's word and says nothing. */
export const unnamedSaid = (v: unknown): string | undefined => (whoseOf(v) === "named" ? undefined : measuredForSaid(v));
/** Those words say that several go in one call, so no line beside them says one at a time. */
export const saysSeveral = (says: string | undefined): boolean => !!says?.includes(" in one call");

/** RightNow's word for a size that can never run here. It names neither the size nor the largest that goes, so nothing here does. */
export const TOO_LARGE = "request_size_too_large";
export function tooLargeWords(sent: unknown): { fact: string; step: string } {
  const all = Array.isArray(sent) ? sent as Size[] : [];
  return { fact: `${all.length > 1 ? "One of these request sizes is too large here" : "This request size is too large here"}${all.length ? `: ${sizesList(all)}` : ""}. The size is in the way, not your model.`,
    step: "Name a smaller size or larger GPUs, and check again." };
}
/** For a coding agent alone. */
export const TOO_LARGE_AGENT = "RightNow does not say which size still goes, so name none as if it did. Ask the person which size their code can send instead, or which larger GPUs they have.";
export const sizesTooLarge = (sent: unknown): CliError => {
  const { fact, step } = tooLargeWords(sent);
  return notTaken("too_large", fact, `No order was placed. ${step}`, { why_exact: TOO_LARGE, ...(Array.isArray(sent) && { sizes: sent }) });
};

/** For a coding agent, beside the number in the catalog. */
export const SIZES_STEP = "Never ask the person for a size. A model that writes no text: data.next_step of the check asks how many they send in one call. " +
  `Sizes that they name themselves, or that their own code shows and they say yes to, go to rightnow check as --sizes ${EXAMPLE}: numbers alone, never an input itself. The number after @ is the share of requests in percent. Else leave --sizes out.`;
export const sizesCatalogLines = (most: number): string[] => [`  Sizes your code sends (--sizes), at most ${most}, each with its share in percent:`, `    ${EXAMPLE}`, `    ${BATCH}`, `    ${ROWS_SAYS}`, `    ${BEFORE}`];
/** Before the reference behind the #, beside the goals. The Start page reads the same writing that a person types. */
export const withSizes = (link: string, all: readonly Size[] | null): string => (all ? `${link}${link.includes("?") ? "&" : "?"}sizes=${sizesText(all)}` : link);
