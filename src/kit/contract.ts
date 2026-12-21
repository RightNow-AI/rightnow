import type { Manifest } from "./manifest.ts";
import type { TodaysMetric, UkKit } from "./uk.ts";

/**
 * What a kit's numbers measure, and under which conditions: the record a kit carries so that this CLI can read a figure
 * for any kind of model, on any serving program and any chip. The record is data and nothing else. No name in it picks a
 * program, an import, an address or a line to run; names are shown, and compared only for equality. So no list of
 * runtimes, units, protocols, kinds or cards stands here, and one this CLI never met reads as well as a known one.
 *
 * Pure: no file, network, process or environment access, and its imports are types only. Nothing it answers is a
 * permission: the kit's signature, the fit, the verify and the person's consent are asked elsewhere, as before.
 *
 * What a record does not know is null, never a word such as "unknown", so two readings that both do not know are never
 * taken for equal. The reader refuses the words tools write for it (NOT_READ). It cannot know every other way to say
 * nothing ("not_known", "any"), so that stays the writer's to keep.
 */

export const CONTRACT_SCHEMA = "rightnow-measure-contract.v1";

export interface Scope {
  run: string;
  /**
   * The model's pinned revision: a 40 or 64 digit commit. Or the word selection, for a model that has none (a private one,
   * or one never on a hub): the files the order selected. The run and the build bind which files those were, and no digest
   * of a person's files is written here. null only for a kit of today's format that names neither.
   */
  revision: string | null;
  /** The kit the numbers belong to, by its ID. Not a digest of the kit: the kit carries this record, so it cannot hold one. */
  build: string;
  /** The device's name, the target its compiler names, each in the maker's own spelling, and how many ran. */
  hardware: { name: string; target: string; count: number };
}

export interface Runtime {
  id: string;
  version: string;
  /**
   * The passive reading that can speak for this runtime: the metadata of an installed distribution (its normalized name),
   * or the immutable id of a container's image. null: neither can, and only a verify the person started can say.
   */
  observe: { by: "distribution" | "image"; id: string } | null;
}

export interface Metric {
  id: string;
  /** The unit in short plain words, shown as written. */
  unit: string;
  /** null: the record does not say, so nothing about this figure is judged. */
  better: "higher" | "lower" | null;
  /** mean, min, max, total (all requests as one), or a percentile as p50, p99.9. */
  statistic: string | null;
  /**
   * What was measured. Of a timing, the two moments it runs between, in one word: request_sent_to_last_row,
   * speech_end_to_final_text. Of a quantity nothing times (memory, power), when it was taken: whole_run, at_rest.
   */
  event: string | null;
  /**
   * The condition held fixed, never the figure found: 8 in flight, 200 offered a second, 0 for a machine at rest. Where
   * the figure is the most that fits a bound, the bound is the load: highest_within_ms, 20.
   */
  load: { kind: string; value: number };
}

export interface Workload {
  /** What is sent and how a result is counted. This alone says how a measurement is made (protocolSupport). */
  protocol: { id: string; version: number };
  /**
   * What one request is: its named quantities, and its named choices (a sampler, a language). A quantity's name says its
   * own unit, so 30 of one thing never reads as 30 of another. Shown and bound, never a way to pick a method.
   */
  shape: Readonly<Record<string, number | string>> | null;
  /**
   * The set of inputs or the traffic pattern that was sent, by a name that is its own within the run. Never a digest of
   * it: the inputs may be a person's.
   */
  inputs: string | null;
  /** The state of what the program keeps from one request to the next. none: it keeps nothing. null: it keeps something, and its state was not seen. */
  cache: string | null;
  /** What ran before the measurement: none, two_passes. */
  warmup: string | null;
  /** When the measurement was over: all_rows. A word that has a number carries it (deadline_20_ms), so two deadlines never read as one. */
  completion: string | null;
}

/**
 * One contract record, without its label: the record may carry a task label for people, and readContract hands it back
 * beside the contract, so that no function that decides anything is ever given it.
 */
export interface Contract {
  scope: Scope;
  runtime: Runtime;
  metric: Metric;
  workload: Workload;
}

export const REFUSALS = ["other_format", "not_a_record", "unknown_member", "missing_member", "bad_text", "bad_number", "bad_choice", "bad_shape"] as const;
export type Refusal = (typeof REFUSALS)[number];

/**
 * `at` is the place in the record in this file's own names, never a member or a value the record brought. `label` is null
 * when the record has none, and when it has one that is not plain words: nothing is decided by a label, so no label refuses a record.
 */
export type ContractRead = { ok: true; contract: Contract; label: string | null } | { ok: false; reason: Refusal; at: string };

class Refused {
  constructor(readonly reason: Refusal, readonly at: string) {}
}

// Every pattern is ASCII only, so no look-alike letter makes a second name that reads as the first.
/** A measuring word: one spelling for each, single underscores only. */
const WORD = /^(?=.{1,64}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
/** A runtime's or a protocol's name. */
const NAME = /^[a-z][a-z0-9_.-]{1,31}$/;
/** A run's or a kit's ID, as the signed list takes one (kit/manifest.ts). */
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$/;
/** A commit, or the one word for a model that has none. All zeros is what a tool writes for no commit. */
const REVISION = /^(?:selection|(?!0+$)(?:[0-9a-f]{40}|[0-9a-f]{64}))$/;
/**
 * One exact version, as far as a spelling can show it: there is a digit in it (never latest), it ends in a letter or a
 * digit (never 7.1+), and no part of it is an x (never 7.x). That a name with a digit in it does not move, and that
 * 7.1-7.3 is one version and not a range, only the writer can know.
 */
const VERSION = /^(?=.{1,64}$)(?=.*[0-9])(?!(?:.*[.!+_-])?[xX](?:[.!+_-]|$))[0-9A-Za-z](?:[0-9A-Za-z.!+_-]*[0-9A-Za-z])?$/;
/** No slash, here or in any text: what is shown of a kit never reads as a path. */
const DEVICE = /^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,63}$/;
/** Compilers spell their targets each their own way: capitals, hyphens, dots, and features after a colon or a plus. */
const TARGET = /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,63}$/;
/** Words for a person: letters, digits, single spaces and hyphens, a letter in the first word (3D points). No slash, dot or colon: never a path or an address. */
const PLAIN = /^(?=.{1,48}$)(?=[0-9]*[A-Za-z])[A-Za-z0-9]+(?:[ -][A-Za-z0-9]+)*$/;
/** A distribution's name in its one normalized spelling. */
const DISTRIBUTION = /^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE = /^sha256:(?!0+$)[0-9a-f]{64}$/;
const BETTER = ["higher", "lower"] as const;
const STATISTICS = ["mean", "min", "max", "total"] as const;
const MAX_SHAPE = 16;

/** What tools write where they could not read a value. It would compare as equal to itself while saying nothing. */
const NOT_READ = ["unknown", "undefined", "unspecified", "null", "nan"];
/** These say nothing only when they are the whole of it. Where there may truly be none, orNone reads that word. */
const SAYS_NOTHING = [...NOT_READ, "none", "other"];

function record(v: unknown, at: string, keys: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Refused("not_a_record", at);
  for (const k of Object.keys(v)) if (!keys.includes(k) && !optional.includes(k)) throw new Refused("unknown_member", at);
  for (const k of keys) if (!Object.hasOwn(v, k)) throw new Refused("missing_member", at === "contract" ? k : `${at}.${k}`);
  return v as Record<string, unknown>;
}

/** A name every object already answers to (constructor) would find something in a plain lookup by name, so it is no name. */
const isName = (v: unknown, shape: RegExp): v is string =>
  typeof v === "string" && shape.test(v) && !(v in Object.prototype) && !SAYS_NOTHING.includes(v.toLowerCase());

/** The same, and no part of it is a word for what could not be read: not 0+unknown, not Unknown GPU. */
const isText = (v: unknown, shape: RegExp): v is string =>
  isName(v, shape) && !v.toLowerCase().split(/[^a-z0-9]+/).some((part) => NOT_READ.includes(part));

function text(v: unknown, shape: RegExp, at: string): string {
  if (!isText(v, shape)) throw new Refused("bad_text", at);
  return v;
}

/** Where such a part may be meant: an ID, a distribution's own name, a quantity (unknown_classes is a count of something). */
function name(v: unknown, shape: RegExp, at: string): string {
  if (!isName(v, shape)) throw new Refused("bad_text", at);
  return v;
}

const orNone = (v: unknown, at: string): string => (v === "none" ? v : text(v, WORD, at));

function number(v: unknown, min: number, max: number, at: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new Refused("bad_number", at);
  return v;
}

function whole(v: unknown, max: number, at: string): number {
  if (!Number.isInteger(v)) throw new Refused("bad_number", at);
  return number(v, 1, max, at);
}

function choice<T extends string>(v: unknown, among: readonly T[], at: string): T {
  const found = among.find((x) => x === v);
  if (found === undefined) throw new Refused("bad_choice", at);
  return found;
}

/** p50 and never median, p050 or p50.0: one statistic has one spelling, so two records cannot name it apart. */
function statistic(v: unknown, at: string): string {
  const rank = typeof v === "string" ? /^p([0-9]{1,2}(?:\.[0-9]{1,3})?)$/.exec(v)?.[1] : undefined;
  if (rank !== undefined && Number(rank) > 0 && String(Number(rank)) === rank) return `p${rank}`;
  return choice(v, STATISTICS, at);
}

function shapeOf(v: unknown, at: string): Record<string, number | string> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Refused("not_a_record", at);
  const entries = Object.entries(v);
  if (entries.length < 1 || entries.length > MAX_SHAPE) throw new Refused("bad_shape", at);
  return Object.fromEntries(entries.map(([key, value]) => [name(key, WORD, at), typeof value === "string" ? orNone(value, at) : number(value, 0, 1e12, at)]));
}

function observeOf(v: unknown, at: string): Runtime["observe"] {
  if (v === null) return null;
  const o = record(v, at, ["by", "id"]);
  const by = choice(o.by, ["distribution", "image"], `${at}.by`);
  return { by, id: name(o.id, by === "image" ? IMAGE : DISTRIBUTION, `${at}.id`) };
}

function contractOf(v: unknown): { contract: Contract; label: string | null } {
  // The format first: a later one has members this reader does not know, and that is said as what it is.
  if (typeof v === "object" && v !== null && Object.hasOwn(v, "schema") && (v as { schema: unknown }).schema !== CONTRACT_SCHEMA) throw new Refused("other_format", "schema");
  const c = record(v, "contract", ["schema", "scope", "runtime", "metric", "workload"], ["label"]);
  const s = record(c.scope, "scope", ["run", "revision", "build", "hardware"]);
  const h = record(s.hardware, "scope.hardware", ["name", "target", "count"]);
  const r = record(c.runtime, "runtime", ["id", "version", "observe"]);
  const m = record(c.metric, "metric", ["id", "unit", "better", "statistic", "event", "load"]);
  const l = record(m.load, "metric.load", ["kind", "value"]);
  const w = record(c.workload, "workload", ["protocol", "shape", "inputs", "cache", "warmup", "completion"]);
  const p = record(w.protocol, "workload.protocol", ["id", "version"]);
  return {
    contract: {
      scope: {
        run: name(s.run, ID, "scope.run"), revision: text(s.revision, REVISION, "scope.revision"), build: name(s.build, ID, "scope.build"),
        hardware: { name: text(h.name, DEVICE, "scope.hardware.name"), target: text(h.target, TARGET, "scope.hardware.target"), count: whole(h.count, 100_000, "scope.hardware.count") },
      },
      runtime: { id: text(r.id, NAME, "runtime.id"), version: text(r.version, VERSION, "runtime.version"), observe: observeOf(r.observe, "runtime.observe") },
      // A measuring program knows what it chose: the statistic, the event, the load, the shape, the inputs, the warm-up and
      // when it stops. Only what it found, or was never told, may be null: the cache's state, and which way is better.
      metric: {
        id: text(m.id, WORD, "metric.id"), unit: text(m.unit, PLAIN, "metric.unit"),
        better: m.better === null ? null : choice(m.better, BETTER, "metric.better"),
        statistic: statistic(m.statistic, "metric.statistic"), event: text(m.event, WORD, "metric.event"),
        load: { kind: text(l.kind, WORD, "metric.load.kind"), value: number(l.value, 0, 1e9, "metric.load.value") },
      },
      workload: {
        protocol: { id: text(p.id, NAME, "workload.protocol.id"), version: whole(p.version, 9999, "workload.protocol.version") },
        shape: shapeOf(w.shape, "workload.shape"), inputs: text(w.inputs, WORD, "workload.inputs"),
        cache: w.cache === null ? null : orNone(w.cache, "workload.cache"),
        warmup: orNone(w.warmup, "workload.warmup"), completion: text(w.completion, WORD, "workload.completion"),
      },
    },
    label: typeof c.label === "string" && PLAIN.test(c.label) ? c.label : null,
  };
}

/**
 * Whether a JSON text names each member of each of its objects once. JSON.parse keeps only the last value of a member
 * written twice, so the parsed value cannot tell; this reads the text itself. Braces in strings are skipped, and names
 * are compared decoded, escaped ones included. Deeper than 128 objects reads as not once.
 */
export function uniqueNames(text: string): boolean {
  const objects: Set<string>[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") {
      if (objects.length >= 128) return false;
      objects.push(new Set());
    } else if (text[i] === "}") objects.pop();
    else if (text[i] === '"') {
      const begin = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
      let next = i + 1;
      while (next < text.length && " \t\r\n".includes(text[next]!)) next++;
      if (text[next] !== ":") continue;
      const key = JSON.parse(text.slice(begin, i + 1));
      const seen = objects.at(-1);
      if (!seen || seen.has(key)) return false;
      seen.add(key);
    }
  }
  return true;
}

/**
 * Parsed JSON written one way: each object's members in the order of their names, at every depth, and nothing else
 * changed. Two values that read the same give the same text, whatever order their writer put the members in, so a record
 * can be held equal to another as the whole of it (kit/uk.ts keeps a kit's signed record so, verify/report.ts compares).
 */
export function canonical(v: unknown): string {
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk);
    if (typeof x === "object" && x !== null) {
      return Object.fromEntries(Object.keys(x).sort().map((k) => [k, walk((x as Record<string, unknown>)[k])]));
    }
    return x;
  };
  return JSON.stringify(walk(v));
}

/**
 * Read one contract record from parsed JSON: the whole of it, or one closed reason. It never throws and never repairs a
 * value. It sees only what JSON.parse left: of a member written twice, the last. So whoever holds the signed text the
 * record stands in must first refuse a text that names a member twice (uniqueNames), as kit/uk.ts does with a kit's
 * manifest.json and verify/evidence.ts with the files it reads.
 */
export function readContract(v: unknown): ContractRead {
  try {
    return { ok: true, ...contractOf(v) };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, reason: e.reason, at: e.at };
    // Not parsed JSON: an object whose members fail as they are read.
    return { ok: false, reason: "not_a_record", at: "contract" };
  }
}

/** How sure the runtime behind a reading is. package_only: the right package or image is here, which does not say what served. */
export type RuntimeObservation = "matched" | "package_only" | "unknown";

/** What this machine shows without running anything. null: that reading was not made. */
export interface Seen {
  distributions: readonly { name: string; version: string }[] | null;
  /** The digest of the platform's own image manifest, never of its config, of an index over several platforms, or a tag. */
  image: string | null;
}

export const RUNTIME_UNCONFIRMED = "The installed runtime could not be confirmed. Check the required version before serving.";

/**
 * Hold what was seen from outside beside what the record names. Missing, different or found twice: unknown, never a
 * guess. It never says matched: what is installed or pulled here need not be what served (launchedRuntime).
 */
export function observeRuntime(runtime: Runtime, seen: Seen): Exclude<RuntimeObservation, "matched"> {
  const { observe, version } = runtime;
  if (observe?.by === "image") return seen.image === observe.id ? "package_only" : "unknown";
  if (observe?.by !== "distribution") return "unknown";
  const found = (seen.distributions ?? []).filter((d) => d.name.toLowerCase().replace(/[-_.]+/g, "-") === observe.id);
  return found.length === 1 && found[0]!.version === version ? "package_only" : "unknown";
}

/**
 * What an approved verify run saw of the very process it started and measured, and what that run was bound to. The
 * caller hands one over only from such a run: nothing in a kit, and no reading from outside, can stand for it.
 */
export interface Launched {
  scope: Scope;
  protocol: Workload["protocol"];
  runtime: Pick<Runtime, "id" | "version">;
  /** The digest of the platform's own image manifest the process ran in. null: it ran in none, or it was not read. */
  image: string | null;
}

/** Did the runtime the record names serve this reading? Only such a run says so, and only when every part of it agrees. */
export function launchedRuntime({ scope, runtime, workload }: Contract, seen: Launched | null): RuntimeObservation {
  if (seen === null || (runtime.observe?.by === "image" && seen.image !== runtime.observe.id)) return "unknown";
  const said = (s: Scope, r: Launched["runtime"], p: Launched["protocol"]) =>
    [s.run, s.revision, s.build, s.hardware.name, s.hardware.target, s.hardware.count, r.id, r.version, p.id, p.version];
  const named = said(scope, runtime, workload.protocol);
  const found = said(seen.scope, seen.runtime, seen.protocol);
  // A revision the record could not name is not one this run confirmed.
  return named.every((v, i) => v !== null && v === found[i]) ? "matched" : "unknown";
}

/** What a figure was taken under: its contract, and the two facts of the taking itself. */
export interface Taken {
  contract: Contract;
  /** Taken on requests made at the record's load, or on a replay of the traffic pattern the record's inputs name. */
  source: "measured" | "pattern_replay";
  runtime_observation: RuntimeObservation;
}

/** One figure as it was read, with the counts that say whether it is whole. */
export interface Reading extends Taken {
  value: number | null;
  requests: number;
  complete: number;
  errors: number;
  /** Requests whose result was held beside the reference's by the protocol's own rule, and how many of them were the same. */
  outputs_checked: number;
  outputs_equal: number;
  /** How many events the statistic was taken over. Not the requests: one of them may hold hundreds of steps. */
  samples: number;
}

export const CONDITIONS = ["same_conditions", "other_scope", "unknown", "incomplete", "different_outputs"] as const;
export type Conditions = (typeof CONDITIONS)[number];

/** Everything a figure is bound to but the runtime's observation, in one fixed order. null: the record does not say. */
function bindings({ contract: { scope, runtime, metric, workload }, source }: Taken): (string | number | null)[] {
  const shape = workload.shape && Object.entries(workload.shape).map(([k, v]) => `${k}=${v}`).sort().join(" ");
  return [
    source, scope.run, scope.revision, scope.build, scope.hardware.name, scope.hardware.target, scope.hardware.count,
    runtime.id, runtime.version, runtime.observe ? `${runtime.observe.by} ${runtime.observe.id}` : "none",
    metric.id, metric.unit, metric.better, metric.statistic, metric.event, metric.load.kind, metric.load.value,
    workload.protocol.id, workload.protocol.version, shape, workload.inputs, workload.cache, workload.warmup, workload.completion,
  ];
}

/** One known difference decides, whatever else is not known. Then one unknown does, on either side or on both. */
function compare(a: Taken, b: Taken): "same_conditions" | "other_scope" | "unknown" {
  const x = bindings(a), y = bindings(b);
  if (x.some((v, i) => v !== null && y[i] !== null && v !== y[i])) return "other_scope";
  return x.includes(null) || y.includes(null) || [a, b].some((t) => t.runtime_observation !== "matched") ? "unknown" : "same_conditions";
}

/**
 * The fewest samples a statistic can be taken over: a p99.9 of fewer than 1000 is only the largest of them. Reckoned in
 * thousandths, the finest rank a record can name, so that no rounding asks for one sample more.
 */
function fewest(statistic: string | null): number {
  if (!statistic?.startsWith("p")) return 1;
  const rank = Number(statistic.slice(1));
  return Math.ceil(100_000 / Math.round(Math.min(rank, 100 - rank) * 1000));
}

/** Every request was sent, ended, and had its result checked, and the statistic had its samples. A count that cannot be is not whole either. */
const isWhole = (r: Reading): boolean =>
  Number.isInteger(r.requests) && r.requests > 0 && r.complete === r.requests && r.errors === 0 && r.outputs_checked === r.requests
  && Number.isInteger(r.outputs_equal) && r.outputs_equal >= 0 && r.outputs_equal <= r.outputs_checked
  && Number.isInteger(r.samples) && r.samples >= fewest(r.contract.metric.statistic);

/**
 * May two readings stand side by side? The first answer that holds: they were not taken under the same conditions
 * (other_scope); it cannot be told (unknown); one did not finish whole, or has too few samples for its statistic
 * (incomplete); the results differ (different_outputs). same_conditions says only that the two may be shown together: not
 * which is better, not by how much, and not that either was verified.
 */
export function sameConditions(a: Reading, b: Reading): Conditions {
  const both = [a, b];
  const scope = compare(a, b);
  if (scope !== "same_conditions") return scope;
  if (both.some((r) => !Number.isFinite(r.value))) return "unknown";
  if (!both.every(isWhole)) return "incomplete";
  return both.every((r) => r.outputs_equal === r.outputs_checked) ? "same_conditions" : "different_outputs";
}

/** The unit and which way is better, in the record's own words. */
export function metricWords(metric: Pick<Metric, "unit" | "better">): string {
  return `${metric.unit}, ${metric.better === null ? "and the kit does not say which way is better" : `${metric.better} is better`}`;
}

/**
 * A kit's metric in words: a kit of today's format by its one id's words (TODAYS_UNITS), a kit with its own record
 * (uk-kit-manifest.v2) as that record wrote them. null when the kit names none. No id is looked up for a record: what it
 * says is all there is.
 */
export function kitMetric(metric: UkKit["metric"]): Pick<Metric, "id" | "unit" | "better"> | null {
  return metric === null ? null : typeof metric === "string" ? TODAYS_UNITS[metric] : metric;
}

/**
 * The kit's figure beside stock's at one load, judged only where the metric says which way is better: with higher, a
 * larger figure is better, and with lower, a smaller one. null where it does not say, or where either figure is missing.
 * It compares the two figures as written and works out no gain.
 */
export function withKit(metric: Pick<Metric, "better">, stock: number | null, ours: number | null): "better" | "worse" | "same" | null {
  if (metric.better === null || stock === null || ours === null) return null;
  if (ours === stock) return "same";
  return (ours > stock) === (metric.better === "higher") ? "better" : "worse";
}

/** What a judge said of what it measured itself. The judge is not here: this CLI shows its gain and never works one out. */
export interface JudgeResult extends Taken {
  /** In percent, as the judge gave it: over zero is better, whichever way the metric runs. null: it gave none. */
  gain_pct: number | null;
}

/** Past this a gain is a fault in what was sent, not a figure to show. */
const MOST_PCT = 1e6;

/**
 * The judge's gain beside one figure, rounded for a person; null when there is none to show. It is shown only where the
 * judge and the figure stand under the same conditions, as sameConditions asks it: a gain judged under any other, on a
 * replay where this was measured, or where either runtime was not matched, is never shown here. It says nothing of the
 * figure itself: whether that reading was whole and its results the same is sameConditions' own word, said beside it.
 */
export function gainWords(figure: Taken, judged: JudgeResult | null): string | null {
  if (judged === null || judged.gain_pct === null || !(Math.abs(judged.gain_pct) <= MOST_PCT) || compare(figure, judged) !== "same_conditions") return null;
  const p = Math.round(judged.gain_pct * 10) / 10;
  return p === 0 ? "same" : `${Math.abs(p)}% ${p > 0 ? "better" : "worse"}`;
}

/** The protocols a CLI has a method for: each id with the versions it can run. The caller brings it; none is named here. */
export type Protocols = ReadonlyMap<string, ReadonlySet<number>>;

export const METHOD_UNREADABLE = "This CLI cannot read the kit's verification method.";

export interface ProtocolSupport {
  /** Always: a kit is read and shown, and its stock rollback stays, whatever it measures. */
  inspect: true;
  /** This CLI has the method the record names. It is not yet a yes to running anything. */
  run: boolean;
  why: string | null;
}

/** Only the protocol's id and version are asked, never a label, a unit or a runtime. null: the record did not read. */
export function protocolSupport(contract: Contract | null, protocols: Protocols): ProtocolSupport {
  const run = contract !== null && protocols.get(contract.workload.protocol.id)?.has(contract.workload.protocol.version) === true;
  return { inspect: true, run, why: run ? null : METHOD_UNREADABLE };
}

/**
 * The units a kit of today's format can be measured in (kit/uk.ts metricOf), in the words a record now brings itself.
 * Typed by that reader's own list: a unit added there and not here does not compile. Read by figuresOf and kitMetric only.
 */
const TODAYS_UNITS: Readonly<Record<TodaysMetric, Pick<Metric, "id" | "unit" | "better">>> = {
  tok_s_per_user: { id: "tok_s_per_user", unit: "tokens per second per user", better: "higher" },
};

/** One load of a kit of today's format: its numbers untouched, and the contract they stand under. */
export interface KitFigure {
  /**
   * null when the kit does not name its unit, when the signed order and the kit's own fit differ on the runtime's version,
   * or when that version, the device or the target says nothing: the numbers are shown, and no record is put on them.
   */
  contract: Contract | null;
  /** Requests at once, and the grade the kit's outputs were held to: known also where there is no contract. */
  in_flight: number;
  grade: UkKit["grade"];
  stock: number | null;
  ours: number | null;
  /** The kit's own judged gain as it writes it: a ratio, shown as it is today (kit/run.ts), not a percentage for gainWords. */
  gain: number | null;
}

/**
 * Today's kits as the same record. Every kit that kit/uk.ts opens has an answer here: one for each of its loads, in its
 * order. What such a kit does not say (the statistic, the event, the shape, the cache) stays null, so its figures are
 * never called comparable with another's. No observation is named: those kits keep the probes machine/doctor.ts has.
 * A kit that carries its own record (figures.measure, uk-kit-manifest.v2) is not of today's format: its record names one
 * load, and no record for its other loads is made up here, so each of its loads keeps its numbers with no record on them.
 */
export function figuresOf(kit: UkKit, signed: Pick<Manifest, "run_id" | "kit_id" | "order">): KitFigure[] {
  const { order } = signed, { fit } = kit;
  // The order and the fit are two signed members. Joined where they differ, they would name a runtime that neither names.
  const named = order.engine_version === fit.engine && isText(fit.engine, VERSION) && isText(order.gpu_name, DEVICE) && isText(fit.gpu, TARGET);
  const version = kit.verifyOut.lastIndexOf(".v");
  return kit.loads.map(({ in_flight, stock, ours, gain }) => ({
    contract: typeof kit.metric !== "string" || !named ? null : {
      // A private kit's files are the person's, and so is their digest: it is never copied into a record.
      scope: { run: signed.run_id, revision: kit.private_model ? "selection" : kit.model?.revision ?? null, build: signed.kit_id, hardware: { name: order.gpu_name, target: fit.gpu, count: order.gpu_count } },
      runtime: { id: order.engine, version: fit.engine, observe: null },
      metric: { ...TODAYS_UNITS[kit.metric], statistic: null, event: null, load: { kind: "in_flight", value: in_flight } },
      workload: {
        protocol: { id: kit.verifyOut.slice(0, version), version: Number(kit.verifyOut.slice(version + 2)) },
        shape: null, inputs: null, cache: null, warmup: null, completion: null,
      },
    },
    in_flight, grade: kit.grade, stock, ours, gain,
  }));
}
