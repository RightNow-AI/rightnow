/**
 * The original's own settings that a run timed: the ones that made it faster and broke the rule for the answers
 * (`set_aside`), what became of every one (`considered`), what the final exam made of them (`settings_judged`), and what
 * the test at the end made of the fastest (`settings_proof`, on a run's page alone).
 *
 * A kit's own papers and a run's page bring them in one form, so each has one reader here, and it gives null for any other
 * form. What that means is the caller's: a kit in a wrong form is refused, and a page reads as if the member had not come.
 * A setting is quoted as it was sent, in the shape of a setting alone. Every other word is this CLI's own.
 */
import { cutTimes, timesFast, timesOnTop } from "./core/times.ts";

/**
 * What the gain is measured beside, for a person who has not pressed Start yet. The website says it beside a finished gain
 * alone, and a check never says more than the Start page: so it is off, and it goes on together with that page.
 */
export const BESIDE_ORIGINAL = { said: false, says: "We compare with the fastest settings we found that keep your rule for the answers. Other settings can make the original faster still, with answers outside that rule." };
export const besideOriginal = (): string[] => BESIDE_ORIGINAL.said ? [BESIDE_ORIGINAL.says] : [];

const ONE = "(?:--[a-z][a-z0-9_-]{0,63}(?:=[A-Za-z0-9_.+-]{1,64})?|[a-z][a-z0-9_.]{0,63}=[A-Za-z0-9_.+-]{1,64})";
const SETTINGS = new RegExp(`^(?=.{3,400}$)${ONE}(?:, ${ONE}){0,15}$`);
/** Why a setting does not count where no count of answers says it: they broke the rule together, or at the first look already. */
const WHY = ["together", "too_far"] as const;
export const CONSIDERED = ["best", "slower", "outside", "no_answer", "not_timed", "left_out"] as const;
/** The setting did not start on that computer, for no C compiler works there. Only a sender that knows this word counts it in `more`. */
const BARE = "no_compiler", WORDS = [...CONSIDERED, BARE] as const;
type Counts = Record<(typeof CONSIDERED)[number], number> & { [BARE]?: number };

/**
 * A setting that made the original faster by `gain_pct` while its answers broke the rule: `outside` of `asked`, or `why`.
 * `still`: faster than whatever the kept version was measured beside. `times_kit`: so many times as fast as the original
 * with this setting is the kit, and it may be under 1.
 */
export interface SetAside { settings: string; outside?: number; asked?: number; why?: (typeof WHY)[number]; still?: true; gain_pct: number; times_kit?: number }
export interface Considered { rows: { settings: string; word: (typeof WORDS)[number]; instead?: string }[]; more: Counts; says?: string }
/** The final exam's own counts. `aside`: faster, and its answers broke the rule. The opening's tries stand in none of them. */
export interface SettingsJudged { tried: number; measured: number; aside: number; not_measured: string[]; says?: string }

type Row = Record<string, unknown>;
/** Every member of `needs`, of the others only what is in `may`, and no other. */
const closed = (v: unknown, needs: readonly string[], may: readonly string[] = []): Row | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) && needs.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => needs.includes(k) || may.includes(k)) ? v as Row : null;
const setting = (v: unknown): v is string => typeof v === "string" && SETTINGS.test(v);
const whole = (v: unknown, least: number, most: number): v is number => Number.isSafeInteger(v) && (v as number) >= least && (v as number) <= most;
/** A number with at most three decimals. */
const three = (v: unknown): v is number => typeof v === "number" && v >= 0.001 && v <= 1000 && Math.round(v * 1000) / 1000 === v;
const pct = (gain: number): number => Math.floor(Number((gain * 1000).toFixed(6))) / 10;

/** The fastest first, one to eight. `kit`: whether a kit can stand beside them, for only then is it held to one. */
export function readSetAside(v: unknown, kit: boolean): SetAside[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 8) return null;
  const out: SetAside[] = [];
  for (const row of v) {
    const x = closed(row, ["settings", "gain"], ["outside", "asked", "why", "still", "kit"]), has = (k: string) => Object.hasOwn(x!, k);
    if (!x || !setting(x.settings) || !three(x.gain)) return null;
    // A count or a word, one of them and never both.
    if (has("why") ? has("outside") || has("asked") || !WHY.includes(x.why as never) : !whole(x.asked, 1, 1e9) || !whole(x.outside, 1, x.asked)) return null;
    if ((has("still") && x.still !== true) || (has("kit") && (!kit || x.still !== true || !three(x.kit)))) return null;
    out.push({ settings: x.settings, ...(has("why") ? { why: x.why as SetAside["why"] } : { outside: x.outside as number, asked: x.asked as number }), ...(has("still") && { still: true as const }), gain_pct: pct(x.gain), ...(has("kit") && { times_kit: x.kit as number }) });
  }
  return out.some((s, at) => at > 0 && s.gain_pct > out[at - 1]!.gain_pct) ? null : out;
}

/** `aside`: the rows of `set_aside` beside it. One setting never has two words. */
export function readConsidered(v: unknown, aside: readonly SetAside[] | null | undefined): Considered | null {
  const o = closed(v, ["rows", "more"]), more = closed(o?.more, CONSIDERED, [BARE]);
  if (!o || !more || !Array.isArray(o.rows) || o.rows.length > 16 || !CONSIDERED.every(w => whole(more[w], 0, 4096)) || (Object.hasOwn(more, BARE) && !whole(more[BARE], 0, 4096))) return null;
  const rows: Considered["rows"] = [];
  for (const row of o.rows) {
    const x = closed(row, ["settings", "word"], ["instead"]), other = x !== null && Object.hasOwn(x, "instead");
    if (!x || !setting(x.settings) || !WORDS.includes(x.word as never) || (other && (x.word !== "left_out" || !setting(x.instead)))) return null;
    if (x.word !== "outside" && aside?.some(a => a.settings === x.settings)) return null;
    rows.push({ settings: x.settings, word: x.word as Considered["rows"][number]["word"], ...(other && { instead: x.instead as string }) });
  }
  if (rows.reduce((n, r) => n + r.settings.length + (r.instead?.length ?? 0), 0) > 4096 || rows.filter(r => r.word === "best").length + (more.best as number) > 1) return null;
  const says = consideredSay(rows, aside);
  return { rows, more: Object.fromEntries(WORDS.filter(w => Object.hasOwn(more, w)).map(w => [w, more[w] as number])) as Counts, ...(says.length > 0 && { says: says.join(" ") }) };
}

/** `least`: the fewest that this place can say were tried. `whose`: a kit's papers speak of the rule, a run's page of the person's own. */
export function readSettingsJudged(v: unknown, least: 0 | 1, whose: Whose): SettingsJudged | null {
  const x = closed(v, ["tried", "measured", "aside", "not_measured"]), not = x?.not_measured;
  if (!x || !whole(x.tried, least, 4096) || !whole(x.measured, 0, x.tried) || !whole(x.aside, 0, x.measured) || !Array.isArray(not) || not.length > Math.min(16, x.tried - x.measured) || !not.every(setting)) return null;
  const out = { tried: x.tried, measured: x.measured, aside: x.aside, not_measured: [...not] as string[] }, says = examSays(out, whose);
  return { ...out, ...(says.length > 0 && { says: says.join(" ") }) };
}
/** Two members of one paper: the exam put no fewer aside than the rows say that broke the rule in it. The first look comes before it. */
export const asideFits = (s: SettingsJudged, rows: readonly SetAside[] | null | undefined): boolean => s.aside >= (rows ?? []).filter(r => r.why !== "too_far").length;

/** What a person reads of the test that a fastest setting has to pass at the end, by its word. `proven` stands with the end that hands the setting over, and the others name none. */
const PROOF = {
  proven: "The fastest setting of the original was tested again at the end, and it holds.",
  not_proven: "One setting of the original looked faster at the start. Tested again at the end it did not hold, so we name none.",
  no_time: "One setting of the original looked faster at the start. There was not enough time left to prove it, so we name none.",
  broken_off: "One setting of the original looked faster at the start. Its test at the end was broken off, so we name none.",
} as const;
export type SettingsProof = keyof typeof PROOF;
export const readSettingsProof = (v: unknown): SettingsProof | null => typeof v === "string" && Object.hasOwn(PROOF, v) ? v as SettingsProof : null;
export const proofSays = (word: SettingsProof): string => PROOF[word];

// ---- what a person reads.

export type Whose = "run" | "kit";
const n = (x: number): string => x.toLocaleString("en-US");
/** A sentence for each of them, then what is true of all, each once. Nothing says that a kit is as fast as the original comes: the person may have settings of their own. */
export function asideSays(rows: readonly SetAside[], whose: Whose): string[] {
  const run = whose === "run", RULE = run ? "your accuracy rule" : "the rule for the answers", ALLOWS = run ? "your rule allows" : "the rule for the answers allows";
  const least = rows.filter(r => r.times_kit !== undefined).sort((a, b) => a.times_kit! - b.times_kit!)[0], cut = least && cutTimes(least.times_kit!);
  return [
    ...rows.map(r => {
      const many = r.settings.includes(", "), its = many ? "their" : "its", them = many ? "them" : "it";
      const broke = r.why === "together" ? `${its} answers taken together were less accurate than ${ALLOWS}` : r.why === "too_far" ? `${its} answers lay outside ${RULE} when we first looked at ${them}`
        : `${n(r.outside!)} of ${its} ${n(r.asked!)} answers that we checked lay outside ${RULE}`;
      return `The original's own ${many ? "settings" : "setting"} \`${r.settings}\` ${many ? "were" : "was"} ${timesFast(timesOnTop(r.gain_pct / 100))} as without ${them}, but ${broke}. So ${run ? `we did not count ${them}` : `${many ? "they were" : "it was"} not counted`} as the speed to beat.`;
    }),
    ...(rows.some(r => r.still) ? ["Other settings can make the original faster still, but their answers would fall outside your rule for the answers."] : []),
    ...(least ? [`This kit runs at ${cut! < 0.01 ? "less than 0.01" : cut!.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} times the speed of the original with \`${least.settings}\`, worked out from our measurements and rounded down. The answers of that setting lay outside your rule for the answers.`] : []),
  ];
}
/** The ones that broke the rule and have no row of their own in `set_aside`, which says it of the others with a figure. Then each one that another stood in for. */
function consideredSay(rows: Considered["rows"], aside: readonly SetAside[] | null | undefined): string[] {
  const broke = rows.filter(r => r.word === "outside" && !aside?.some(a => a.settings === r.settings)).map(r => `\`${r.settings}\``);
  const bare = rows.filter(r => r.word === BARE).map(r => `\`${r.settings}\``);
  return [...(broke.length > 0 ? [`Tried too, but the answers lay outside the rule for the answers: ${broke.join(", ")}.`] : []),
    ...(bare.length > 0 ? [`${bare.join(", ")} could not start there: no C compiler.`] : []),
    ...rows.flatMap(r => r.instead === undefined ? [] : [`Not asked: \`${r.settings}\`, since its shorter form was the slower of two here. We asked \`${r.instead}\` in its place.`])];
}
/**
 * What the final exam made of them, always with that word: the opening tried more of them first. None is never said to be
 * slower, for one that was faster and kept the rule is the speed that a version had to beat. None in the exam says nothing.
 */
export function examSays(s: SettingsJudged, whose: Whose): string[] {
  if (s.tried === 0) return [];
  const settings = `${n(s.tried)} ${s.tried === 1 ? "setting" : "settings"} of the original`, one = s.aside === 1;
  return [...(s.measured === 0 ? [`The final exam tried ${settings} and could measure none.`]
    : [`The final exam compared your model with ${settings} as well.`, `${n(s.measured)} ${s.measured === 1 ? "was" : "were"} measured.`, ...(s.aside > 0 ? [`${n(s.aside)} of them ${one ? "was" : "were"} faster, but ${one ? "its" : "their"} answers broke ${whose === "run" ? "your accuracy rule" : "the rule for the answers"}.`] : [])]),
    ...s.not_measured.map(w => `\`${w}\` was tried and could not be measured.`)];
}
/** Rows whose words fit beside a label in a usual window: what is longer goes on below. */
export const foldSays = (says: readonly string[], most = 62): string[] => says.flatMap(s => s.split(" ").reduce<string[]>((lines, w) => {
  const last = lines.at(-1)!;
  if (last !== "" && last.length + 1 + w.length > most) lines.push(w); else lines[lines.length - 1] = `${last} ${w}`.trim();
  return lines;
}, [""]));
