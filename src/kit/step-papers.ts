import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { upgradeAdvice } from "../api/client.ts";
import { CliError } from "../core/errors.ts";
import { atLeast } from "../core/packages.ts";
import { timesOnTop } from "../core/times.ts";
import { VERSION as THIS } from "../core/version.ts";
import { asideFits, asideSays, foldSays, readConsidered, readSetAside, readSettingsJudged, type Considered, type SetAside, type SettingsJudged } from "../original-settings.ts";
import { laterForm, type StepList } from "./manifest.ts";
import { bad, DTYPE, list, obj, one, pctOf, text, whole, type StepInput } from "./step.ts";

/**
 * What a kit's own manifest.json says beyond what it cannot do without: how its original is called, what its answer is made
 * of, how long a request took and what was not held against it. Each member may be missing, and what is missing is never
 * said. Everything about them stands in this file: the names, their form and the lines for a person. `unseen_loaders` is
 * held to its form and said nowhere: the kit's own page tells it.
 */
export const PAPERS = ["outputs", "called", "unseen_loaders", "took_ms", "set_aside", "considered", "own_code", "lengths", "batches", "sizes", "sizes_left_out", "mix", "reads"] as const;
/** Milliseconds from the asking to the whole answer, over the judged requests. `p99` is null where fewer than 100 were timed. */
interface Took { middle: number; p99: number | null; slowest: number }
/** Null names an input. A fixed setting keeps its Python type. Positions count from one, before the keywords. */
export interface Called { name: string; value: number | boolean | null; position?: number }
/** The judge drew the length of each text between these two, so many different ones. `shorter`: the share of its mix below them, which goes to the original. `padding`: so does a text that is only filled up. */
export interface Lengths { from: number; to: number; different: number; shorter: number; padding?: "to_the_original" }
export interface StepPapers {
  outputs?: { name: string | null; dtype: string; least: number[]; most: number[] }[];
  called?: Called[];
  took_ms?: { kit: Took; original: Took };
  /** Settings that made the original faster and broke the rule for the answers, the fastest first. What became of every one, and what the final exam made of them. */
  set_aside?: SetAside[];
  considered?: Considered;
  settings_judged?: SettingsJudged;
  /** Of the judged requests, how many the kit's own code answered. The others went to the original, whole. */
  own_code?: { asked: number; own: number };
  lengths?: Lengths;
  /** The places, from 1 on, of the parts of an answer that the kit makes. Any other part is the original's. Not there: it makes each. */
  reads?: number[];
  /** A request with another number of rows is split into judged ones and put together again. What that gained, for some numbers of rows. */
  batches?: { rows: number; gain: number }[];
  /** Null means a row could not be read. The bounds over all requests then say nothing about which ones gain. */
  sizes?: (Size & { sort: string; inputs: StepInput[] | null })[] | null;
  sizes_left_out?: (Size & { why: (typeof WHY)[number] })[];
  mix?: { share: number; gain: number | null };
}
interface ToldBy { input: number; sides?: number[]; number?: number }
type Named = Partial<Record<(typeof SAYS)[number], number>>;
interface Size { share: number; says: Named | { told_by: ToldBy[] } }
const SAYS = ["rows", "length", "high", "wide", "seconds", "steps"] as const;
const WHY = ["does_not_fit", "does_not_run", "no_time", "other_form", "original_answers", "same_request"] as const;
/** What the judged requests had in one input: every number, or the smallest and the largest, and the end of a row at which its filled places lay. */
export interface JudgedIn { values?: number[]; low?: number; high?: number; zeros?: "end" | "start" }
export const IN_INPUT = ["values", "low", "high", "zeros"] as const;

const PART = /^[A-Za-z][A-Za-z0-9_]{0,63}(?:\.[0-9]{1,4}){0,3}$/, WORD = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/, LOADER = /^k[0-9]{1,4} in built\/k[0-9]{1,4}(?:\.[a-z0-9]{1,6})?$/;
/** A number with at most three decimals. */
export const number = (v: unknown, at: string, least: number, most: number): number => { if (typeof v !== "number" || !(v >= least && v <= most) || Math.round(v * 1000) / 1000 !== v) throw bad(at); return v; };
const sides = (v: unknown, from: number): number[] => list(v, "outputs", 0, 8).map(n => whole(n, "outputs", from, 2 ** 31 - 1));
function took(v: unknown): Took {
  const x = obj(v, "took_ms", ["middle", "p99", "slowest"]), ms = (n: unknown) => number(n, "took_ms", 0.001, 86_400_000);
  const out = { middle: ms(x.middle), p99: x.p99 === null ? null : ms(x.p99), slowest: ms(x.slowest) };
  if (out.middle > (out.p99 ?? out.slowest) || (out.p99 ?? 0) > out.slowest) throw bad("took_ms");
  return out;
}

/**
 * Whether the kit's own use.py gives a text that is only filled up to the original, by the rule that it reads itself: an
 * input whose name ends so says by zeros what is filled up, and check.json names a kit that was judged with such texts.
 */
export const padsAway = (dir: string, files: StepList["files"], inputs: readonly { name: string }[] | null): boolean =>
  (inputs ?? []).some(i => i.name.endsWith("attention_mask")) && files.some(f => f.path === "check.json") && later(() => Object(Object(JSON.parse(readFileSync(join(dir, "check.json"), "utf8"))).how).filled !== true) === true;

/** Only a kit called by the person's own program has inputs. `pads`: see `padsAway`. */
export function papersOf(m: Record<string, unknown>, inputs: StepInput[] | null, pads: () => boolean = () => false): StepPapers {
  const call = inputs !== null, has = (k: (typeof PAPERS)[number]): boolean => Object.hasOwn(m, k), out: StepPapers = {};
  for (const k of ["outputs", "called", "unseen_loaders", "own_code", "lengths", "reads"] as const) if (has(k) && !call) throw bad(k);
  if (has("outputs")) out.outputs = list(m.outputs, "outputs", 1, 64).map(o => {
    const x = obj(o, "outputs", ["name", "dtype", "least", "most"]);
    return { name: x.name === null ? null : text(x.name, "outputs", PART), dtype: text(x.dtype, "outputs", DTYPE), least: sides(x.least, 0), most: sides(x.most, 1) };
  });
  if (has("called")) {
    out.called = list(m.called, "called", 1, 16).map((c, i) => {
      const x = obj(c, "called", ["name", "value"], ["position"]);
      return { name: text(x.name, "called", WORD), value: x.value === null || typeof x.value === "boolean" ? x.value : whole(x.value, "called", 1, 2 ** 20),
        ...(Object.hasOwn(x, "position") && { position: whole(x.position, "called", i + 1, i + 1) }) };
    });
    // Positions form an unbroken prefix. Python cannot take a positional argument after a keyword.
    if (out.called.some((c, i, all) => c.position !== undefined && i > 0 && all[i - 1]!.position === undefined)) throw bad("called");
    // Python takes a name once in a call.
    if (new Set(out.called.map(c => c.name)).size !== out.called.length) throw bad("called");
  }
  if (has("reads")) {
    out.reads = list(m.reads, "reads", 1, 64).map(n => whole(n, "reads", 1, 64));
    if (out.reads.some((n, at) => at > 0 && n <= out.reads![at - 1]!)) throw bad("reads");
  }
  if (has("unseen_loaders")) for (const l of list(m.unseen_loaders, "unseen_loaders", 1, 4096)) text(l, "unseen_loaders", LOADER);
  if (has("took_ms")) { const x = obj(m.took_ms, "took_ms", ["kit", "original"]); out.took_ms = { kit: took(x.kit), original: took(x.original) }; }
  // A row's own names first: one that this version does not know is a later kit's, and no fault of it.
  if (has("set_aside")) {
    const rows = list(m.set_aside, "set_aside", 1, 8).map(r => obj(r, "set_aside", ["settings", "gain"], ["outside", "asked", "why", "still", "kit"]));
    out.set_aside = readSetAside(rows, call) ?? wrong("set_aside");
  }
  if (has("considered")) out.considered = readConsidered(obj(m.considered, "considered", ["rows", "more"]), out.set_aside) ?? wrong("considered");
  const judged = Object(m.judged) as Record<string, unknown>;
  if (Object.hasOwn(judged, "settings")) {
    out.settings_judged = readSettingsJudged(obj(judged.settings, "judged.settings", ["tried", "measured", "aside", "not_measured"]), 0, "kit") ?? wrong("judged.settings");
    // The exam's own counts never say fewer than stand beside them with a reason of the exam.
    if (!asideFits(out.settings_judged, out.set_aside)) wrong("judged.settings");
  }
  if (has("own_code")) { const x = obj(m.own_code, "own_code", ["asked", "own"]), asked = whole(x.asked, "own_code", 1, 1e9); out.own_code = { asked, own: whole(x.own, "own_code", 0, asked) }; }
  if (has("lengths")) {
    const x = obj(m.lengths, "lengths", ["from", "to", "different", "shorter"]), from = whole(x.from, "lengths", 1, 2 ** 31 - 1), to = whole(x.to, "lengths", 1, 2 ** 31 - 1);
    out.lengths = { from, to, different: whole(x.different, "lengths", 2, Math.min(1e9, to - from + 1)), shorter: number(x.shorter, "lengths", 0, 1), ...(pads() && { padding: "to_the_original" as const }) };
  }
  const batches = call ? later(() => batchesOf(m.batches)) : undefined;
  if (batches) out.batches = batches;
  // One unread row can change which requests gain. Never tell just the rows we know.
  if (has("sizes") || has("sizes_left_out")) Object.assign(out, later(() => sizesOf(m, inputs)) ?? { sizes: null });
  if (has("mix") && out.sizes !== null) {
    const mix = later(() => mixOf(m.mix));
    if (mix) out.mix = mix;
  }
  return out;
}

const wrong = (at: string): never => { throw bad(at); };
/** The certificate of a kit, where it brings one. */
const certificateOf = (dir: string, files: StepList["files"]): Record<string, unknown> =>
  files.some(f => f.path === "certificate.json") ? Object(JSON.parse(readFileSync(join(dir, "certificate.json"), "utf8"))) : {};
const RECIPE = "recipe/inputs.json";
/** What the certificate says of these too, it says in the same letters: a kit that tells two things is not read. */
export function sameInCertificate(dir: string, files: StepList["files"], m: Record<string, unknown>): void {
  const c = certificateOf(dir, files);
  for (const k of ["set_aside", "considered"] as const) if (Object.hasOwn(c, k) && !isDeepStrictEqual(c[k], m[k])) throw bad(k);
  // The kit's own use.py goes by this file, and a person by what the manifest says: they name the same parts.
  if (Object.hasOwn(m, "reads") && files.some(f => f.path === RECIPE)) {
    const own = Object(JSON.parse(readFileSync(join(dir, RECIPE), "utf8"))) as Record<string, unknown>;
    if (Object.hasOwn(own, "reads") && !isDeepStrictEqual(own.reads, m.reads)) throw bad("reads");
  }
}
/** What says more of a kit and is needed for nothing: in a form that this version does not know it is read over, as a name is that it does not know. */
const later = <T>(read: () => T): T | undefined => { try { return read(); } catch { return undefined; } };
function batchesOf(v: unknown): StepPapers["batches"] {
  const seen = list((v as { seen: unknown }).seen, "batches", 1, 8).map(s => { const x = s as Record<string, unknown>; return { rows: whole(x.rows, "batches", 2, 2 ** 31 - 1), gain: number(x.gain, "batches", 0.001, MOST_GAIN) }; });
  if (seen.some((s, at) => at > 0 && s.rows <= seen[at - 1]!.rows)) throw bad("batches");
  return seen;
}
function mixOf(v: unknown) {
  const { share, gain } = obj(v, "mix", ["share", "gain"]);
  if (gain !== null && (typeof gain !== "number" || !Number.isFinite(pctOf(gain)))) throw bad("mix");
  return { share: whole(share, "mix", 1, 100), gain };
}
function sizesOf(m: Record<string, unknown>, inputs: StepInput[] | null): StepPapers {
  const out: StepPapers = {}, types = new Map(inputs?.map(i => [i.name, i.dtype] as const));
  if (Object.hasOwn(m, "sizes")) out.sizes = list(m.sizes, "sizes", 2, 6).map(row => {
    const x = obj(row, "sizes", ["sort", "share", "says", "inputs"]), own = x.inputs === null ? null : inputsOf(x.inputs);
    if (own?.length !== inputs?.length || own?.some(i => types.get(i.name) !== i.dtype)) throw bad("sizes");
    return { sort: text(x.sort, "sizes", /^size [1-6]$/), ...sizeOf(x, inputs), inputs: own };
  });
  if (Object.hasOwn(m, "sizes_left_out")) out.sizes_left_out = list(m.sizes_left_out, "sizes_left_out", 1, 5).map(row => {
    const x = obj(row, "sizes_left_out", ["share", "says", "why"]);
    return { ...sizeOf(x, inputs), why: one(x.why, "sizes_left_out", WHY) };
  });
  const rows = [...(out.sizes ?? []), ...(out.sizes_left_out ?? [])];
  if (new Set(rows.map(r => "told_by" in r.says)).size > 1) throw bad("sizes");
  return out;
}
function sizeOf(x: Record<string, unknown>, inputs: StepInput[] | null): Size {
  const share = whole(x.share, "sizes", 1, 100), says = obj(x.says, "sizes", [], [...SAYS, "told_by"]);
  const named = SAYS.filter(k => Object.hasOwn(says, k));
  if (Object.hasOwn(says, "told_by")) {
    if (named.length || !inputs) throw bad("sizes");
    let last = 0;
    const told_by = list(says.told_by, "told_by", 1, 5).map(row => {
      const t = obj(row, "told_by", ["input"], ["sides", "number"]), input = whole(t.input, "told_by", last + 1, inputs.length);
      last = input;
      if (!Object.hasOwn(t, "sides") && !Object.hasOwn(t, "number")) throw bad("told_by");
      return { input, ...(t.sides !== undefined && { sides: list(t.sides, "told_by", 1, 8).map(n => whole(n, "told_by", 1, Number.MAX_SAFE_INTEGER)) }),
        ...(t.number !== undefined && { number: whole(t.number, "told_by", Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) }) };
    });
    return { share, says: { told_by } };
  }
  if (named.length === 0) throw bad("sizes");
  return { share, says: Object.fromEntries(named.map(k => [k, whole(says[k], "sizes", 1, 2 ** 20)])) };
}

/** The same bounds hold for the kit's inputs and for each judged request. */
export function inputsOf(v: unknown): StepInput[] {
  const inputs = list(v, "inputs", 1, 64).map(i => {
    const x = obj(i, "inputs", ["name", "dtype", "least", "most"], IN_INPUT), dtype = text(x.dtype, "inputs", DTYPE), side = (v: unknown, from: number) => list(v, "inputs", 0, 8).map(n => whole(n, "inputs", from, 2 ** 31 - 1)), least = side(x.least, 0), most = side(x.most, 1);
    if (least.length !== most.length || least.some((n, at) => n > most[at]!)) throw bad("inputs");
    return { name: text(x.name, "inputs", /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/), dtype, least, most, ...judgedIn(x, dtype) };
  });
  if (new Set(inputs.map(i => i.name)).size !== inputs.length) throw bad("inputs");
  return inputs;
}

/** `x`: one row of the kit's inputs. Every number is said of whole ones alone. One with a fraction stands as it was, with no bound on its digits. */
export function judgedIn(x: Record<string, unknown>, dtype: string): JudgedIn {
  const has = (k: (typeof IN_INPUT)[number]): boolean => Object.hasOwn(x, k), counts = /^(?:bool|u?int[0-9]{1,3})$/.test(dtype), most = dtype === "bool" ? 1 : Number.MAX_SAFE_INTEGER;
  if ((dtype.startsWith("complex") && IN_INPUT.some(has)) || has("low") !== has("high") || (has("values") && (has("low") || !counts))) throw bad("inputs");
  const read = (v: unknown): number => { if (counts) return whole(v, "inputs", dtype === "bool" ? 0 : -most, most); if (typeof v !== "number" || !Number.isFinite(v)) throw bad("inputs"); return v; };
  const values = has("values") ? list(x.values, "inputs", 1, 8).map(read) : null, ends = has("low") ? { low: read(x.low), high: read(x.high) } : null;
  if (values?.some((v, at) => at > 0 && v <= values[at - 1]!) || (ends && ends.low > ends.high)) throw bad("inputs");
  return { ...(values && { values }), ...ends, ...(has("zeros") && { zeros: one(x.zeros, "inputs", ["end", "start"] as const) }) };
}

/** Seconds from a new start to the first answer, of the kit's server and of the original's, or null. */
export type Restart = { kit: number; original: number } | null;
export function restartOf(v: unknown): Restart {
  if (v == null) return null;
  const x = obj(v, "serve.restart_s", ["kit", "original"]), s = (n: unknown) => number(n, "serve.restart_s", 0, 86_400);
  return { kit: s(x.kit), original: s(x.original) };
}

/** The most that such a kit names as a gain, on top of the original. */
export const MOST_GAIN = 1000;
/** Whether the kit was written since its papers can say all of this: then what they leave out was not so, or nobody could say it. Its certificate has a form of its own since then. */
export const saysMore = (dir: string, files: StepList["files"], own: readonly object[]): boolean =>
  own.some(o => [...PAPERS, ...IN_INPUT, "stock_is", "stock_without", "restart_s"].some(k => Object.hasOwn(o, k)))
  || laterForm(certificateOf(dir, files).schema, "rightnow-step-certificate.v1");

/** The papers of a kit are numbered. This version reads them up to here. */
const READS = 6;
/**
 * A kit may say which rightnow it needs: the first release that reads it, or the number of its papers. It is read before
 * anything else of the kit, so that no member of a later kit is told as a fault of it.
 */
export function needsNewer(m: Record<string, unknown>): void {
  const from = m.cli_from == null ? null : text(m.cli_from, "cli_from", /^\d{1,4}\.\d{1,4}\.\d{1,4}$/), later = m.number !== undefined && whole(m.number, "number", 1, 1e6) > READS;
  const old = from !== null && !atLeast(THIS, from);
  if (old || later) throw new CliError("kit_manifest_invalid", old ? `This kit needs rightnow ${from} or newer, and this is ${THIS}.` : `This kit needs a newer rightnow than this one (${THIS}).`, "refused",
    `Nothing of the kit was used. ${upgradeAdvice()} Then run this command again.`, { data: { newer: true, cli_version: THIS, ...(old && { cli_from: from }) } });
}

// ---- what a person reads.

const said = (n: number): string => n.toLocaleString("en-US", { maximumFractionDigits: n < 100 ? 3 : 1 });
const time = (ms: number): string => ms < 10_000 ? `${said(ms)} ms` : `${said(ms / 1000)} s`;
/** A row that says more than a count of answers. Without one a kit reads as it always did. */
const saysWhy = (rows: readonly SetAside[] | undefined): rows is SetAside[] => rows?.some(r => r.why !== undefined || r.still) === true;
/** Beneath the gain: how long a request took, and what was not held against it. */
export const paperWords = (p: StepPapers): string[] => [
  ...(p.took_ms ? [["a request usually took", p.took_ms.kit] as const, ["from the original", p.took_ms.original] as const].map(([whose, t]) => `${whose} ${time(t.middle)}, the slowest ${time(t.slowest)}`) : []),
  ...(saysWhy(p.set_aside) ? foldSays(asideSays(p.set_aside, "kit")) : p.set_aside ? ["left out: faster settings of the original that broke the rule"] : []),
  ...foldSays([p.considered?.says, p.settings_judged?.says].filter(s => s !== undefined)),
  ...(p.own_code ? [`of our ${said(p.own_code.asked)} requests the kit's own code answered ${said(p.own_code.own)}`] : []),
  ...(p.reads ? [`the kit makes ${partsSaid(p.reads)} of an answer. Any other part comes from the original`] : []),
];
const partsSaid = (at: readonly number[]): string => at.length === 1 ? `part ${at[0]}` : `parts ${at.slice(0, -1).join(", ")} and ${at.at(-1)}`;
/** For a program that reads `kit check`. A gain is in percent there, never a bare number. */
export const paperData = (p: StepPapers) => ({ ...(p.outputs && { outputs: p.outputs }), ...(p.called && { called: p.called }), ...(p.took_ms && { took_ms: p.took_ms }),
  ...(p.set_aside && { not_compared: p.set_aside }), ...(saysWhy(p.set_aside) && { not_compared_says: asideSays(p.set_aside, "kit").join(" ") }),
  ...(p.considered && { considered: p.considered }), ...(p.settings_judged && { settings_judged: p.settings_judged }), ...(p.own_code && { own_code: p.own_code }), ...lengthsData(p),
  ...(p.batches && { other_rows: p.batches.map(b => ({ rows: b.rows, gain_pct: pctOf(b.gain) })) }), ...sizeData(p), ...(p.reads && { answer_parts: p.reads }) });
export const sizeData = (p: StepPapers) => ({
  ...(p.sizes && { sizes: p.sizes }),
  ...(p.sizes !== undefined && { sizes_say: p.sizes === null ? "This version cannot tell this kit's sizes. Its README names them." : "None between two of them." }),
  ...(p.sizes_left_out && { sizes_not_judged: p.sizes_left_out }),
  ...(p.mix && { mix: { share: p.mix.share, gain_pct: p.mix.gain === null ? null : pctOf(p.mix.gain) } }),
});
export type SizeData = ReturnType<typeof sizeData>;
/** When a size itself is too long, break between sides so no number is split. */
export function foldSizes(lines: string[], width = 62): string[] {
  return foldSays(lines, width).flatMap(l => l.length > width && /^\d+x/.test(l) ? foldSays([l.replaceAll("x", " x ")], width) : [l]);
}
/** The places in a recording count from one in the kit's own list, even for a request left out. */
export function sizeWords(p: StepPapers, inputs: StepInput[] | null): string[] {
  const sizeSaid = ({ share, says }: Size) => `${share}% of requests: ${"told_by" in says ? says.told_by.map(t =>
    [inputs![t.input - 1]!.name, ...(t.sides ? [t.sides.join("x")] : []), ...(t.number !== undefined ? [`number ${t.number}`] : [])].join(" ")).join(", ") : namedWords(says)}`;
  return foldSizes([...(p.sizes ?? []).map(sizeSaid), ...(p.sizes_left_out ?? []).flatMap(s => [`not judged: ${sizeSaid(s)}`,
    ...(s.why === "original_answers" ? ["the original answers it"] : s.why === "same_request" ? ["the same request as a judged one, so it gains with it"] : [])])]);
}
const namedWords = (s: Named): string => [...(s.rows ? [`${said(s.rows)} ${s.rows === 1 ? "row" : "rows"}`] : []), ...(s.length ? [`length ${said(s.length)}`] : []),
  ...(s.high && s.wide ? [`${s.high} high and ${s.wide} wide`] : s.high ? [`${s.high} high`] : s.wide ? [`${s.wide} wide`] : []), ...(s.seconds ? [`${said(s.seconds)} s`] : []), ...(s.steps ? [`${said(s.steps)} steps`] : [])].join(", ");
/** How a program gives its texts to a kit that takes every length: said where the kit is looked at, and beside the lines for the person's own program. */
export const everyLength = (l: Lengths | undefined): string[] => l ? [`Texts of every length from ${said(l.from)} to ${said(l.to)} tokens.`, ...(l.padding ? ["Put one length in a call and do not pad.", "With padding the original answers: right, no faster."] : ["Put one length in a call."])] : [];
const TOGETHER = "The gain is that of all these lengths together.";
/** The same for an agent, with the numbers. */
export const lengthsData = (p: StepPapers): { lengths?: Lengths & { says: string } } => p.lengths ? { lengths: { ...p.lengths, says: [...everyLength(p.lengths), TOGETHER].join(" ") } } : {};
/** What of the numbers and the lengths it was judged with. The share of shorter texts is in whole percent, rounded up. */
export const lengthWords = (p: StepPapers, inputs: readonly JudgedIn[]): string[] => { const l = p.lengths; return [...(p.sizes !== null && inputs.some(i => i.values || i.low !== undefined) ? ["So does a number outside of those we judged it with."] : []),
  ...(l ? [...everyLength(l), TOGETHER, `judged with ${said(l.different)} different lengths, drawn by lot`, ...(l.shorter > 0 ? [`${Math.ceil(Math.round(l.shorter * 1000) / 10)}% of our mix were shorter: the original answers those`] : [])] : [])]; };
/** The names of the parts of an answer, as the original gives them. Nothing where it names none. */
export const givesWords = (p: StepPapers): string[] => { const names = (p.outputs ?? []).flatMap(o => o.name === null ? [] : [o.name]); return names.length === 0 ? [] : ["Original fields (the kit gives a plain tuple from out[0])", names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", ")]; };
export const restartWords = (r: Restart | undefined): string[] => r ? [`first answer after a start: ${said(r.kit)} s, the original's ${said(r.original)} s`] : [];
const pythonValue = (c: Called) => typeof c.value === "boolean" ? c.value ? "True" : "False" : c.value ?? c.name;
/** How the model is called: in the original's own words where the kit says them. */
export const callOf = (called: readonly Called[] | undefined): string => called ? called.map(c => `${c.position ? "" : c.name + "="}${pythonValue(c)}`).join(", ") : "**inputs";

/** One complete recorded request, never a combination of the bounds of different requests.
 * Only the signed check knows how to make data for the model's library and invoke use.load's result. */
export function replayCall({ papers, inputs }: { papers: StepPapers; inputs: StepInput[] | null }): string | null {
  const { called, sizes } = papers;
  if (!called || !inputs || sizes === null) return null;
  const fixed = (row: StepInput[] | null) => row?.every(x => x.least.every((n, i) => n === x.most[i]));
  // A list of sizes the person chose is not a recording. Never use a row that was left out.
  const row = sizes ? sizes.find(s => "told_by" in s.says && fixed(s.inputs))?.inputs : fixed(inputs) ? inputs : null;
  if (!row) return null;
  const byName = new Map(row.map(x => [x.name, x] as const));
  const args: unknown[] = [], kwargs: [string, unknown][] = [];
  for (const c of called) {
    let value: unknown = c.value;
    if (c.value === null) {
      const input = byName.get(c.name);
      if (!input) return null;
      value = { dtype: input.dtype, shape: input.least };
      byName.delete(c.name);
    }
    if (c.position) args.push(value);
    else kwargs.push([c.name, value]);
  }
  if (byName.size) return null;
  return JSON.stringify({ entry: "use.load", synthetic: true, args, kwargs: Object.fromEntries(kwargs) });
}

export const REPLAYED = "The kit replayed one recorded call with made-up data of the recorded sizes.";
/** What else holds for such a call: another number of rows, by the fewest and the most that were tried, and what of it is no choice. It reads what `paperData` gives. */
export const callWords = ({ called, other_rows: rows }: { called?: Called[]; other_rows?: { rows: number; gain_pct: number }[] }): string[] => { const at = (called ?? []).filter(c => c.value !== null); return [
  ...(rows ? ["Another number of rows is split into sizes that we judged", `measured: ${rows.filter((_, i) => i === 0 || i === rows.length - 1).map(r => `${said(r.rows)} rows ${timesOnTop(r.gain_pct / 100).toFixed(2)}`).join(" and ")} times as fast`] : []),
  ...(at.length === 0 ? [] : [`Only these values, any other is refused: ${at.map(c => `${c.name}=${pythonValue(c)}`).join(", ")}`])]; };
