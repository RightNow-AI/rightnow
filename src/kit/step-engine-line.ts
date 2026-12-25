import engines from "./step-engines.json" with { type: "json" };

/**
 * The start line of the person's own engine: the one that a kit was judged with and starts in its check, the words that a
 * kit adds behind it, and one of the person's own. A kit's words are held to the engine's own list, flag by flag and value
 * by value. A person's line is theirs, and only what the kit cannot live beside is refused in it.
 */

/** What stands behind a flag. `path`: a place that is filled in here. `many`: one number or more. `json`: written member by member, each as a flag of its own with a point. */
type Takes = { kind: "none" | "number" | "many" | "path" } | { kind: "word"; values: readonly string[] } | { kind: "json"; members: Readonly<Record<string, Takes>> };
export interface EngineRow {
  engine: string;
  /** How it is started: whole beginnings, with {model} where the model's folder stands. */
  lines: readonly (readonly string[])[];
  /** Every flag that a kit may say, whole. Any other is refused. */
  takes: Readonly<Record<string, Takes>>;
}
/** Data, one row an engine: another engine, beginning or flag is a new line there. */
export const ENGINES = engines as unknown as readonly EngineRow[];
const rowOf = (engine: string): EngineRow | undefined => ENGINES.find(e => e.engine === engine);

/** What the kit's check sets by itself in such a line, so neither a kit nor a person's file says it. */
const SETS: readonly string[] = ["--host", "--port", "--served-model-name", "--allowed-media-domains"];
const FLAG = /^--[a-z][a-z0-9-]{1,62}(?:\.[A-Za-z0-9_-]{1,64}){0,4}$/, NUMBER = /^-?[0-9]{1,18}(?:\.[0-9]{1,18})?(?:e-?[0-9]{1,3})?$/;
/** Whatever a list says: a number or one plain word, so no brace, no path, no address and no quote. A person pastes these words into a shell. */
const VALUE = /^(?:-?[0-9]{1,18}(?:\.[0-9]{1,18})?(?:e-?[0-9]{1,3})?|[A-Za-z0-9_][A-Za-z0-9_.+-]{0,127})$/;
const SECOND = "{second}";

/** These words as flags of the engine's own list with what belongs to each, or null: a flag that is not on it, one twice or not in full, or another value than its line there says. */
function listed(words: readonly string[], row: EngineRow): string[] | null {
  const out: string[] = [], seen = new Set<string>();
  for (let at = 0; at < words.length;) {
    const flag = words[at++]!, [head = "", ...inner] = flag.split("."), values: string[] = [];
    let line = FLAG.test(flag) && Object.hasOwn(row.takes, head) ? row.takes[head] : undefined;
    for (const m of inner) line = line?.kind === "json" && Object.hasOwn(line.members, m) ? line.members[m] : undefined;
    while (at < words.length && !words[at]!.startsWith("--")) values.push(words[at++]!);
    if (line === undefined || line.kind === "json" || seen.has(flag) || (line.kind === "none" ? values.length > 0 : line.kind === "many" ? values.length < 1 : values.length !== 1)) return null;
    const { kind } = line, fits = kind === "path" ? (v: string) => v === SECOND : kind === "word" ? (v: string) => VALUE.test(v) && (line as { values: readonly string[] }).values.includes(v) : (v: string) => NUMBER.test(v);
    if (!values.every(fits)) return null;
    seen.add(flag);
    out.push([flag, ...values].join(" "));
  }
  return out;
}

/** The flag that a word is, as an engine's own parser reads it: without what hangs on it behind = or a point, and with _ for -. */
const flagOf = (word: string): string => word.startsWith("--") ? word.split(/[=.]/, 1)[0]!.replaceAll("_", "-").toLowerCase() : "";
/** Which of these flags stand on a line, however a person writes them. A beginning counts as the whole, since a parser takes it, unless the engine has a flag of just that name. */
const flagsIn = (words: readonly string[], flags: readonly string[], row: EngineRow | undefined): string[] =>
  flags.filter(f => words.map(flagOf).some(w => w === f || (w.length > 2 && f.startsWith(w) && !(row && Object.hasOwn(row.takes, w)))));
interface Engine { name: string; adds: readonly string[]; not_with: readonly string[] }
/** What of the kit's own not_with a line has: a flag among its words, or a variable that is set for it. */
export const notWith = (words: readonly string[], e: Pick<Engine, "name" | "not_with">, env: Readonly<Record<string, string | undefined>> = {}): string[] =>
  [...flagsIn(words, e.not_with.filter(n => n.startsWith("--")), rowOf(e.name)), ...e.not_with.filter(n => !n.startsWith("--") && env[n] !== undefined)];

/** Why these words may not stand behind the person's own start line, or null: they may. */
export function addsProblem(adds: readonly string[], engine: string): "word" | "engine" | null {
  const row = rowOf(engine);
  if (!row) return "engine";
  return adds.includes(SECOND) || flagsIn(adds, SETS, row).length || listed(adds, row) === null ? "word" : null;
}

/** What stands behind one of an engine's own beginnings, or null where the words begin otherwise. Python may have -B and -u: -I and -E keep every variable out, and with it the kit, and -O takes the engine's own checks out. */
function behindStart(words: readonly string[], row: EngineRow | undefined, model: (w: string) => boolean): string[] | null {
  const own = [...words];
  if (own[0] === "python3") while (own[1] === "-B" || own[1] === "-u") own.splice(1, 1);
  const way = row?.lines.find(l => l.length <= own.length && l.every((w, i) => w === "{model}" ? model(own[i]!) : w === own[i]));
  return way ? own.slice(way.length) : null;
}
/**
 * Why these words are no line that the check of a kit may start, or null: they are one. One of the engine's own beginnings,
 * then flags of its list. {second} stands there exactly where the kit names a second model, and what the kit adds to a
 * person's line stands there too: the gain was measured with it.
 */
export function lineProblem(words: readonly string[], e: Engine, second: boolean): "word" | "engine" | null {
  const row = rowOf(e.name), rest = behindStart(words, row, w => w === "{model}");
  if (!row) return "engine";
  const has = rest && listed(rest, row);
  return !has || rest.includes(SECOND) !== second || flagsIn(rest, SETS, row).length || !(listed(e.adds, row) ?? [""]).every(a => has.includes(a)) ? "word" : null;
}

/** Why a person's own line is not started. The words are the ones by which the kit's check says it too. */
export type OwnWhy = "start" | "ours" | "config" | "not_with";
/** `has`: what of the line it is. `ways`: how it could begin. Null: it can be started. What stands behind their flags is their own. */
export function ownLineProblem(words: readonly string[], env: Readonly<Record<string, string>>, e: Engine): { why: OwnWhy; has: string[]; ways: readonly (readonly string[])[] } | null {
  const row = rowOf(e.name), rest = behindStart(words, row, w => !w.startsWith("-")), no = (why: OwnWhy, has: string[]) => ({ why, has, ways: row?.lines ?? [] });
  if (rest === null) return no("start", []);
  const checks: readonly [OwnWhy, string[]][] = [["config", flagsIn(rest, ["--config"], row)], ["ours", flagsIn(rest, SETS, row)], ["not_with", notWith(rest, e, env)]];
  const found = checks.find(([, has]) => has.length);
  return found ? no(...found) : null;
}
