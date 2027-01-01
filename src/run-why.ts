/**
 * Why a run stopped, what was tried and how close it came: the members `why`, `left_out` and `ahead` of a run in which
 * RightNow's agent works (run-agent.ts), while it runs and in its stored end. Closed words and numbers alone, in the run
 * page's own sentences. Nothing here is worked out by the CLI, and a member that is not there says nothing: never a zero.
 *
 * Each member of `why` is read whole or not at all, and one that does not read costs the others nothing: a word that joins
 * a list tomorrow must not empty the result of an older CLI. A member with no name here is never kept, so what a try costs
 * RightNow goes nowhere, should it ever arrive.
 */
import { measuredLoad } from "./core/load.ts";
import type { AgentGain } from "./run-agent.ts";
import { rows } from "./core/style.ts";
import { cutTimes, timesFast } from "./core/times.ts";
import { usd } from "./one-job.ts";

/** `see_end`: the end's own word says why. */
export const WHY_STOPPED = ["target", "done", "least", "money", "time", "you", "see_end", "ours"] as const;
/** What a version changes, in the order they are said in. */
export const WHY_KINDS = ["removed", "fused", "written", "numbers", "serving", "settings"] as const;
/** What the agent's own bench said of a version, or the check of it. */
export const WHY_RESULTS = ["faster", "slower", "differs", "broke", "kept", "settings_only", "no_gain", "answers", "failed", "ours"] as const;
export const WHY_TARGET = ["reached", "not_reached", "beyond"] as const;
/** What a run may leave untested. `other`: something that this CLI has no word for. */
export const LEFT_OUT = ["temperature", "top_p", "stop_words", "json_schema", "tools", "logprobs", "several_choices", "adapters", "chat", "pictures", "sound", "other"] as const;
type Kind = (typeof WHY_KINDS)[number];
type WhyResult = (typeof WHY_RESULTS)[number];
export type LeftOut = Partial<Record<(typeof LEFT_OUT)[number], "ours" | "buyer">>;

/** Every `times` is so many times as fast: 1.31, never 0.31. It stands beside the original with its best settings. */
export interface AgentWhy {
  stopped?: (typeof WHY_STOPPED)[number];
  /** `ms` as the engine comes, `best_ms` with its best settings. `apart`: how far its own repeats lay apart, as a share. */
  original?: { ms: number; best_ms?: number; engine?: string; version?: string; apart?: number; by?: "judge" | "bench"; load?: number };
  /** What the settings alone bring, beside the engine as it comes. */
  settings_times?: number;
  /** `whole`: the settings and our version together, beside the engine as it comes. Kept for a version that the judge kept alone: there it is the judge's own figure. */
  best?: { times: number; by: "judge" | "bench"; n?: number; result?: WhyResult; load?: number; whole?: number };
  loads?: { load: number; ms?: number; best_ms?: number; settings_times?: number; times?: number }[];
  /** `kinds` of the version that was kept alone. */
  tried?: { n: number; result: WhyResult; times?: number; kinds?: Kind[] }[];
  /** How long the first word takes, the middle of it: of the engine as it comes, with its best settings, and of our version once the judge timed one. */
  first_ms?: { plain: number; best: number; ours?: number; by: "judge" | "opening"; load: number };
  /** What the versions of the whole run changed, as one set. */
  kinds?: Kind[];
  /** How long the work of the model alone takes on this GPU. A measure and no wall. */
  least_ms?: number;
  target?: (typeof WHY_TARGET)[number];
  /** The price of one more checked version, where RightNow says it to the payer. */
  another_cents?: number;
}
export interface EngineAhead { load: number; engine: string; times: number }
/** The judge's two parts of a gain, so many times as fast each: the settings alone, and our own work on top of them. */
export interface GainParts { settings: number; ours: number; kernels?: true }

// ---- the reader. A null of `Read` is a value outside its form.

type Read<T> = (v: unknown) => T | null;
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const num = (min: number, max: number): Read<number> => v => (typeof v === "number" && v >= min && v <= max ? v : null);
const int = (max: number): Read<number> => v => (Number.isInteger(v) ? num(1, max)(v) : null);
const word = <T extends string>(of: readonly T[]): Read<T> => v => ((of as readonly unknown[]).includes(v) ? (v as T) : null);
const form = (of: RegExp): Read<string> => v => (typeof v === "string" && of.test(v) ? v : null);
/** At most so many, each read whole, and none twice by `key`. */
const list = <T>(read: Read<T>, most: number, key: (x: T) => unknown): Read<T[]> => v => {
  if (!Array.isArray(v) || v.length > most) return null;
  const out = v.map(read).filter((x): x is T => x !== null);
  return out.length === v.length && new Set(out.map(key)).size === out.length ? out : null;
};
/** What is there has to read, and `must` has to be there. A null is not known yet, so it is left out. */
const row = <T extends object>(fields: { [K in keyof T]-?: Read<T[K]> }, must: readonly (keyof T)[]): Read<T> => v => {
  const o = obj(v), out: Partial<T> = {};
  if (o === null) return null;
  for (const key of Object.keys(fields) as (keyof T & string)[]) {
    if (o[key] === undefined || o[key] === null) continue;
    const one = fields[key](o[key]);
    if (one === null) return null;
    out[key] = one;
  }
  return must.every(key => out[key] !== undefined) ? (out as T) : null;
};

const ms = num(0.001, 1e9), times = num(0.001, 1e4), load = int(4_096), by = word(["judge", "bench"]), engine = form(/^[a-z][a-z0-9_-]{1,31}$/), result = word(WHY_RESULTS);
const kinds = (most: number) => list(word(WHY_KINDS), most, x => x);
const MEMBERS: { [K in keyof AgentWhy]-?: Read<NonNullable<AgentWhy[K]>> } = {
  stopped: word(WHY_STOPPED),
  original: row({ ms, best_ms: ms, engine, version: form(/^[0-9][0-9.]{0,31}$/), apart: num(0, 1_000), by, load }, ["ms"]),
  settings_times: times,
  best: row({ times, by, n: int(100_000), result, load, whole: times }, ["times", "by"]),
  loads: list(row({ load, ms, best_ms: ms, settings_times: times, times }, ["load"]), 4, x => x.load),
  tried: list(row({ n: int(100_000), result, times, kinds: kinds(4) }, ["n", "result"]), 24, x => x.n),
  first_ms: row({ plain: ms, best: ms, ours: ms, by: word(["judge", "opening"]), load }, ["plain", "best", "by", "load"]),
  kinds: kinds(WHY_KINDS.length),
  least_ms: ms,
  target: word(WHY_TARGET),
  another_cents: int(1e10),
};
/** Where the answers did not hold, or nobody could say, a speed says nothing. */
const NO_SPEED: readonly (WhyResult | undefined)[] = ["differs", "answers", "broke", "failed"];

export function readWhy(v: unknown): AgentWhy | null {
  const o = obj(v);
  if (o === null) return null;
  const w: AgentWhy = {};
  for (const key of Object.keys(MEMBERS) as (keyof AgentWhy)[]) {
    const one = MEMBERS[key](o[key]);
    if (one !== null) Object.assign(w, { [key]: one });
  }
  if (NO_SPEED.includes(w.best?.result)) delete w.best;
  // Of any other version it is two measurements multiplied, and that is no figure.
  if (w.best?.by !== "judge" || w.best.result !== "kept") delete w.best?.whole;
  if (w.best?.by !== "judge" || w.first_ms?.by !== "judge") delete w.first_ms?.ours;
  // A load's speed is the best one's, so it stands only where that says who measured it, and that its answers held.
  if (!w.best) w.loads = w.loads?.map(({ times: _, ...x }) => x);
  if (w.kinds) w.kinds = WHY_KINDS.filter(x => w.kinds!.includes(x));
  w.tried = w.tried?.map(({ times: speed, kinds: of, ...x }) => ({ ...x, ...(speed !== undefined && !NO_SPEED.includes(x.result) && { times: speed }), ...(of && x.result === "kept" && { kinds: of }) }));
  for (const key of Object.keys(w) as (keyof AgentWhy)[]) if (w[key] === undefined) delete w[key];
  return Object.keys(w).length ? w : null;
}

/** Never dropped: without its line a result reads as if everything had been tested. What does not read is `other`. */
export function readLeftOut(v: unknown): LeftOut | null {
  if (v === undefined || v === null) return null;
  const o = obj(v), out: LeftOut = {};
  for (const [key, whose] of Object.entries(o ?? { other: "ours" })) {
    const known = word(LEFT_OUT)(key), who = word(["ours", "buyer"])(whose);
    if (known !== null && known !== "other" && who !== null) out[known] = who;
    else out.other = "ours";
  }
  return out;
}

const part = num(1, 1e4), yes: Read<true> = v => (v === true ? true : null);
export const readParts: Read<GainParts> = row({ settings: part, ours: part, kernels: yes }, ["settings", "ours"]);
export const readAhead: Read<EngineAhead[]> = list(row({ load, engine, times: num(1, 1e4) }, ["load", "engine", "times"]), 8, x => `${x.load} ${x.engine}`);

/** The figures of the log's step target_beyond, each on its own. */
export function readBeyond(o: Record<string, unknown>): { least_ms?: number; target_ms?: number } {
  const least = ms(o.least_ms), target = ms(o.target_ms);
  return { ...(least !== null && { least_ms: least }), ...(target !== null && { target_ms: target }) };
}

// ---- the lines, in the run page's words.

const n = (x: number): string => x.toLocaleString("en-US");
/** A measured time as the run page writes it: two decimals under 10, one under 100, then none. In ms, and from ten seconds in seconds. */
const figure = (x: number): string => x < 10 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : n(Math.round(x));
export const timeWords = (x: number): string => x >= 10_000 ? `${figure(x / 1_000)} s` : `${figure(x)} ms`;
/** So many times as fast, and below 1 for a version that was slower. A figure that is said as 1 is the same speed. */
export const timesWords = (x: number): string => cutTimes(x) === 1 ? "the same speed" : timesFast(cutTimes(x));
/** Behind such a figure in a row, short: beside the longest name of a row the whole words would pass 80 columns. */
const loadShort = (x: number | undefined): string => (x === undefined ? "" : x === 1 ? ", one at a time" : `, ${n(x)} at once`);

/** Null where the end itself says it. */
const STOPPED_WORDS: Readonly<Record<NonNullable<AgentWhy["stopped"]>, string | null>> = {
  target: "Your target is reached, so the run stopped.",
  done: "We stopped because nothing was left that promised more.",
  least: "The original already takes about as long as the work of this model alone.",
  money: "What was left of your At most could not pay for one more checked version.",
  time: "The run's time was over.",
  you: null, see_end: null, ours: null,
};
/** The run may have had more to try, and no check was left for it. */
const CHECKS_USED = "We stopped because every check of this run was used.";
export const checksUsed = (d: { submissions?: number | null; submissions_most?: number | null }): boolean => !!d.submissions && d.submissions === d.submissions_most;
const KIND_WORDS: Readonly<Record<Kind, string>> = { removed: "work removed", fused: "kernels fused", written: "new kernel", numbers: "number format", serving: "serving", settings: "settings" };
const RESULT_WORDS: Readonly<Record<WhyResult, string>> = {
  faster: "faster, not checked", slower: "slower, not checked", differs: "answers did not pass", broke: "did not run",
  kept: "kept", settings_only: "settings alone give as much", no_gain: "checked, no gain confirmed", answers: "checked, answers did not pass",
  failed: "did not run on a fresh machine", ours: "the check broke off on our side",
};
const LEFT_OUT_WORDS: Readonly<Record<Exclude<keyof LeftOut, "other">, string>> = {
  temperature: "temperature", top_p: "top_p", stop_words: "stop words", json_schema: "answers in a JSON schema", tools: "tool calls",
  logprobs: "logprobs", several_choices: "several answers to one request", adapters: "adapters", chat: "chat format", pictures: "pictures", sound: "sound",
};

const BEYOND = "Your target is far below what this GPU can do with this model.";
/** Said as soon as the original is measured, before more is spent. `stop`: the run still works, and its reader may stop it. */
export const beyondWords = (least: number | undefined, stop: boolean): string =>
  `${BEYOND}${least === undefined ? "" : ` The work of this model alone takes about ${timeWords(least)}.`}${stop ? " You can stop now." : ""}`;
export const beyondNow = (w: AgentWhy | undefined, stop: boolean): string[] => (w?.target === "beyond" && w.stopped === undefined ? [beyondWords(w.least_ms, stop)] : []);

/**
 * How close an ended run came. The settings and our version together come first, and never without the two parts beside
 * them. What only our own bench measured says so. Of several loads the smallest gain comes first: it is the one that counts.
 * `parts`: where the judge says the two parts itself, they stand in place of the two rows of the run's own report. `least`:
 * what the judge is sure of beside those settings. It is the gain in the head of the answer, so our own part never names more.
 */
export function whyPairs(w: AgentWhy = {}, parts?: GainParts, least?: number, beside?: AgentGain["beside"]): [string, string][] {
  const { original: o, best: b, settings_times: s } = w;
  const at = (x: number | undefined): string => (x === undefined ? "" : ` ${measuredLoad(x, beside)}`);
  // The load that counts has its row above, but for the judge's two parts, which name no load.
  const each = (w.loads ?? []).filter(x => parts || x.load !== b?.load || x.times !== b.times).flatMap(x => (x.times === undefined ? [] : [{ load: x.load, times: x.times }])).sort((x, y) => x.times - y.times);
  // A 1 is RightNow's word that it measured settings and none was faster. That sentence is all it says: no gain of 1, and nothing of how much is our own.
  // Said beside a gain that is told, and never a second figure of the same comparison, nor one below the gain itself.
  const whole = b?.whole !== undefined && least !== undefined && beside !== undefined && beside !== "as_it_comes" && b.whole >= least ? b.whole : undefined;
  // The three side by side. Settings that are faster as a whole may bring the first word later, and then it is read here.
  const f = w.first_ms, first: [string, string] | null = f ? [`First word${loadShort(f.load)}${f.by === "judge" ? "" : ", not checked"}`,
    [`${timeWords(f.plain)} as it comes`, beside === "as_it_comes" ? null : `${timeWords(f.best)} tuned`, f.ours === undefined ? null : `${timeWords(f.ours)} ours`].filter(x => x !== null).join(", ")] : null;
  const two: [string, string | null][] = parts?.settings === 1 ? [["From settings", "None of the library's own settings that we measured was faster."]] : parts ? [
    // What our own bench measured is no figure beside the judge's.
    ["From settings", `${o?.best_ms === undefined || o.by === "bench" ? "" : `${timeWords(o.best_ms)}, `}${timesWords(parts.settings)}`],
    [parts.kernels ? "New kernels, on top" : "Our own work, on top", least === undefined ? timesWords(parts.ours) : `at least ${timesWords(least)}, beside those settings`],
  ] : [
    // A run can end before any version was judged. Then our own bench alone measured the original, and its figures say so.
    [o?.by === "bench" ? "Tuned original, not checked" : "The original, tuned", s === undefined ? null : `${timesWords(s)}${o?.best_ms === undefined ? "" : `, ${timeWords(o.best_ms)}`}`],
    // Every figure of ours stands beside the original with its best settings, also our own bench's. Its load is in the row of the original. Another one is said here, in few words, so that the row fits 80 signs.
    b?.by === "bench" ? ["Our version, not checked", `${timesWords(b.times)} as ${b.load === o?.load || b.load === undefined ? "the tuned original" : `tuned${loadShort(b.load)}`}`] : ["Our version, beside the tuned original", b ? timesWords(b.times) + loadShort(b.load) : null],
  ];
  const pairs: [string, string | null][] = [
    ...two,
    ...(b?.by === "judge" && (w.loads?.length ?? 0) > 1 ? each.map((x): [string, string] => [`Our version ${measuredLoad(x.load, beside)}`, timesWords(x.times)]) : []),
    [o?.by === "bench" ? "The original, not checked" : "The original as it comes", o ? timeWords(o.ms) + at(o.load) : null],
    ["Beside the original as it comes", whole === undefined ? null : `${timesWords(whole)}${parts?.settings === 1 ? "" : ", settings included"}`],
    ...(first ? [first] : []),
    ["Your target", w.target === "reached" ? "reached" : w.target === "not_reached" ? "not reached" : null],
    ["One more checked version would cost", w.another_cents === undefined ? null : `about ${usd(w.another_cents)}`],
  ];
  return pairs.filter((x): x is [string, string] => x[1] !== null);
}
export const whyRows = (w: AgentWhy | undefined, gain?: Pick<AgentGain, "parts" | "times_at_least" | "beside">): string[] => rows(whyPairs(w, gain?.parts, gain?.times_at_least, gain?.beside), "    ");

/** The judge's own rule, as the run's page says it. Without it a middle figure above 1 beside "no gain" reads as a contradiction. */
export const COUNTS = "A version counts when surely faster, with nothing else clearly slower.";
/** The sentences under an ended run. `gain`: a gain is told, and an engine that is ahead has already made it smaller. `counts`: every version was simply not enough (EndWords). `beside`: the speeds that the longer list of tries shows. */
export function whySay(d: { why?: AgentWhy; left_out?: LeftOut; ahead?: EngineAhead[]; submissions?: number | null; submissions_most?: number | null }, gain: boolean | Pick<AgentGain, "beside">, counts = false, beside: readonly (number | undefined)[] = [], endExplained = false): string[] {
  const w = d.why ?? {}, apart = w.original?.apart, left = (whose: "ours" | "buyer"): string =>
    LEFT_OUT.flatMap(x => (x !== "other" && d.left_out?.[x] === whose ? [LEFT_OUT_WORDS[x]] : [])).join(", ");
  return [
    counts && [w.best?.times, ...(w.best?.by === "judge" ? w.loads ?? [] : []).map(x => x.times), ...(w.tried ?? []).map(x => x.times), ...beside].some(x => cutTimes(x ?? 0) > 1) ? COUNTS : null,
    w.stopped === "done" && !gain && checksUsed(d) ? CHECKS_USED : w.stopped && !endExplained ? STOPPED_WORDS[w.stopped] : null,
    w.kinds?.length ? `What our versions changed: ${w.kinds.map(x => KIND_WORDS[x]).join(", ")}.` : null,
    // Said a little too wide and never too narrow: a smaller gain could not be seen.
    apart === undefined ? null : `The original's own repeats lay ${n(Math.ceil(apart * 1_000 - 1e-6) / 10)}% apart.${apart > 0 ? " A gain smaller than this could not be seen." : ""}`,
    w.least_ms === undefined ? null : `The work of this model alone takes about ${timeWords(w.least_ms)} on this GPU. It is a measure and no wall.`,
    w.target === "beyond" ? BEYOND : null,
    ...(gain ? (d.ahead ?? []).filter(x => cutTimes(x.times) > 1).map(x => `${x.engine} is ${timesWords(x.times)} as ${w.original?.engine ?? "the engine we measured"} ${measuredLoad(x.load, typeof gain === "object" ? gain.beside : undefined)}, not checked. The gain is already reduced by that.`) : []),
    left("ours") ? `Not tested: ${left("ours")}.` : null,
    d.left_out?.other ? "Something else was not tested, which this CLI has no word for." : null,
    left("buyer") ? `Left out because you do not use it: ${left("buyer")}.` : null,
  ].filter((x): x is string => x !== null);
}

/** What became of each version. A speed that no check confirmed says so, and is never called a gain. On a customer's own GPU their machine timed it, so no word says "our bench". */
export const triedRows = (w: AgentWhy | undefined): string[] => (w?.tried?.length ? ["  What we tried", ...rows(w.tried.map(x => [`try ${x.n}`,
  x.times !== undefined && (x.result === "faster" || x.result === "slower") ? `${timesWords(x.times)}, not checked`
    : RESULT_WORDS[x.result] + (x.kinds?.length ? `: ${x.kinds.map(k => KIND_WORDS[k]).join(", ")}` : "")] as const), "    ")] : []);
