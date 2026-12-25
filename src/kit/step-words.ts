/**
 * Which words may start a step kit's server on its buyer's machine. The same rule as the one RightNow seals with, case by
 * case (tests/fixtures/step-kit/serve-words.json), so a kit that this refuses was never signed. The program is a compiled
 * file of the kit, or Python on a loader of the kit or on the one module that starts its engine's server. No word names a
 * place outside the kit's own folder or lets another's code run, and nothing is filled in but the three marks. No shell
 * reads them.
 */
import type { ServerAsk } from "./step-asks.ts";
import data from "./step-servers.json" with { type: "json" };

export interface ServeFiles {
  /** The kit's files below step/, by their path there, and whether each may be executed. */
  files: ReadonlyMap<string, boolean>;
  /** The kit's runtime, by name. */
  runtime: string;
  /** Whether the kit names a second model, which {second} stands for. */
  second?: boolean;
}
/**
 * A word that may not stand there, a file the kit does not hold or may not execute, a loader that no word names, or a
 * module of an engine that has no row here: such a kit starts from a file of its own.
 */
export type ServeWordsProblem = "word" | "file" | "loader" | "engine";

/** What may stand behind a flag, or in one member of its JSON. `path` begins with {weights} or {folder}. `many`: one or more of it. */
export type ServerLine = { kind: "number" | "path" | "none"; many?: true } | { kind: "word"; values: readonly string[]; many?: true } | { kind: "json"; members: Readonly<Record<string, ServerLine>> };
export interface EngineServer {
  engine: string;
  /** What stands behind -m to start its server. */
  starts: readonly string[];
  /** The one word that may stand with no flag before it, or null. */
  bare: ServerLine | null;
  /** Every flag that may stand, whole. Any other is refused, and so is one cut short: an engine's own parser would take it. */
  takes: Readonly<Record<string, ServerLine>>;
  /** What a good server of it refuses (kit/step-asks.ts). */
  asks: readonly ServerAsk[];
}
/** Data, one row an engine, the same as RightNow seals with: a new engine or flag is a new line there first. */
export const SERVERS = data as unknown as readonly EngineServer[];

const MODULE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/u;
const PYTHON = /^(?:python|pypy)[0-9.]*$/u;
/** Python by any path or ending, wherever it stands. */
const ANY_PYTHON = /(?:^|[/\\])(?:python|pypy)[0-9.]*[a-z]?(?:\.exe)?$/iu;
/** Python's own flags that take no value: none of them names what it runs. */
const PYTHON_FLAG = /^-[bBdEIOPqRsSuv]+$/u;
const LOADER = /^(?!built\/)[^{}]+\.py$/u;
/** A mark with the path behind it, up to what ends a value inside a word. */
const MARKED = /\{(folder|weights|second)\}([^,:"'\s()[\]{}]*)|\{port\}/gu;
const PLAIN_PATH = /^\/(?:[A-Za-z0-9_][A-Za-z0-9_.-]*\/)*(?:[A-Za-z0-9_][A-Za-z0-9_.-]*)?$/u;
/** What a file of the weights folder may be named for: to be read. Any other ending, and none, could be run. */
const WEIGHTS_DATA = /\.(?:json|jinja|txt|model|safetensors|gguf)$/u;
/** No engine's argument needs one of these, and a shell would read each. */
const SHELL = /[$`<>|;&]/u;
/** What is left of a word once its marks are out: a slash stands only behind a name's own letters, never glued to a short flag; no way up. */
const OUTSIDE = [/(?<![A-Za-z0-9._-])[/\\]/u, /^-[^-=][^=]*[/\\]/u, /(?<![A-Za-z0-9._-])\.\.(?![A-Za-z0-9._-])/u];
/** An assignment before a command. */
const ASSIGNS = /^[A-Z_][A-Z0-9_]*=/u;
/** A Python file of nobody's: relative to a folder we do not know. */
const PYTHON_FILE = /\.py[a-z]?(?![A-Za-z0-9])/iu;
/** An address that is not this machine's own, or another machine by its name and port. */
const elsewhere = (text: string): boolean => /[A-Za-z0-9-]\.[A-Za-z][A-Za-z0-9-]*:(?:[0-9]{1,5}(?![A-Za-z0-9])|\{port\})/u.test(text) || (text.match(/(?<![0-9.])[0-9]{1,3}(?:\.[0-9]{1,3}){3}(?![0-9.])/gu) ?? []).some(a => a !== "127.0.0.1")
  || /(?:^|[=,;:@"'\s([])\[?::\]?(?:$|:)/u.test(text);

const lettersOf = (text: string): string => text.toLowerCase().replaceAll(/[^a-z]/gu, "");
/** Whether a word is this flag, whole or cut short as an engine's parser takes it. `least`: from how many letters on it can only be this one. */
function isFlag(text: string, name: string, least: number): boolean {
  const said = lettersOf(/^--?([A-Za-z][A-Za-z_-]*)(?:=|$)/u.exec(text)?.[1] ?? "");
  return said.length >= least && lettersOf(name).startsWith(said);
}
/** The flag that lets a model repository's own code run, however it is spelled or joined, inside a JSON word too. */
const letsCodeRun = (text: string): boolean => lettersOf(text).includes("trustremotecode") || isFlag(text, "trust-remote-code", 2);
const FOLDER = "{folder}/";

const NUMBER = /^-?[0-9]{1,15}(?:\.[0-9]{1,9})?$/u;
const PLACE = /^\{(?:weights|folder|second)\}(?:\/|$)/u;
/** A flag, the members it goes down to (--some-config.mode) and what is joined to it. */
const FLAG = /^(--?[A-Za-z][A-Za-z0-9_-]*)((?:\.[A-Za-z][A-Za-z0-9_]*)*)(?:=([^]*))?$/u;
const many = (line: ServerLine): boolean => "many" in line && line.many === true;

/** Whether one member of a JSON holds what its line says. */
function holdsValue(line: ServerLine, v: unknown, one = false): boolean {
  if (!one && many(line) && Array.isArray(v)) return v.length > 0 && v.every(x => holdsValue(line, x, true));
  switch (line.kind) {
    case "number": return typeof v === "number" && Number.isFinite(v);
    case "word": return typeof v === "string" && line.values.includes(v);
    case "path": return typeof v === "string" && PLACE.test(v);
    case "none": return typeof v === "boolean";
    case "json": return typeof v === "object" && v !== null && !Array.isArray(v) && Object.entries(v).every(([k, x]) => Object.hasOwn(line.members, k) && holdsValue(line.members[k]!, x));
  }
}
/** The same of a word behind a flag, where each value is a text. */
function holdsText(line: ServerLine, text: string): boolean {
  switch (line.kind) {
    case "number": return NUMBER.test(text);
    case "word": return line.values.includes(text);
    case "path": return PLACE.test(text);
    case "none": return text === "true" || text === "false";
    case "json": try { return holdsValue(line, JSON.parse(text)); } catch { return false; }
  }
}
/** Whether an engine's own start words are all ones of its row: each flag whole, a dash and an underscore the same letter, with what its line says behind it or joined to it. */
function engineTakes(row: EngineServer, words: readonly string[]): boolean {
  let bare = 0;
  for (let at = 0; at < words.length; at++) {
    const word = words[at]!;
    if (!word.startsWith("-")) {
      if (row.bare === null || ++bare > 1 || !holdsText(row.bare, word)) return false;
      continue;
    }
    const [, flag = "", inner = "", joined] = FLAG.exec(word) ?? [], name = flag.replaceAll("_", "-");
    let line = Object.hasOwn(row.takes, name) ? row.takes[name] : undefined;
    for (const member of inner.split(".").slice(1)) line = line?.kind === "json" && Object.hasOwn(line.members, member) ? line.members[member] : undefined;
    if (line === undefined) return false;
    if (line.kind === "none" && inner === "") {
      if (joined !== undefined) return false;
      continue;
    }
    const values = joined === undefined ? [] : [joined];
    // The next word is its value whatever it looks like; further ones only where its line says many, up to the next flag.
    while (joined === undefined && at + 1 < words.length && (values.length === 0 || (many(line) && !words[at + 1]!.startsWith("-")))) values.push(words[++at]!);
    if (values.length === 0 || !values.every(v => holdsText(line, v))) return false;
  }
  return true;
}

/** Why these words may not start this kit's server, or null: they may. */
export function serveWordsProblem(words: readonly string[], kit: ServeFiles, servers = SERVERS): ServeWordsProblem | null {
  const [program = "", ...rest] = words, python = PYTHON.test(program);
  let named: string | null = null;
  if (python) {
    const at = rest.findIndex(w => !PYTHON_FLAG.test(w)), behind = at < 0 ? [] : rest.slice(at);
    if (behind[0] === "-m") {
      if (!MODULE.test(behind[1] ?? "")) return "word";
      const row = servers.find(s => s.engine === kit.runtime);
      if (!row) return "engine";
      if (!row.starts.every((w, i) => behind[i + 1] === w) || !engineTakes(row, behind.slice(row.starts.length + 1))) return "word";
    } else {
      named = behind[0]?.startsWith(FOLDER) ? behind[0].slice(FOLDER.length) : null;
      if (named === null || !LOADER.test(named)) return "word";
    }
  } else {
    named = program.startsWith(FOLDER + "built/") ? program.slice(FOLDER.length) : null;
    if (named === null) return "word";
    if (kit.files.has(named) && kit.files.get(named) !== true) return "file";
  }
  if (named !== null && !kit.files.has(named)) return "file";
  for (const mark of ["{port}", "{weights}"]) if (!words.some(w => w.includes(mark))) return "word";
  // A second model is filled in only where the kit names one.
  if (!kit.second && words.some(w => w.includes("{second}"))) return "word";
  for (const [at, text] of words.entries()) {
    if (at > 0 && ANY_PYTHON.test(text)) return "word";
    if (SHELL.test(text) || ASSIGNS.test(text) || elsewhere(text) || letsCodeRun(text)) return "word";
    // An engine reads further flags out of the file this one names, where nobody holds them to these rules.
    if (python && isFlag(text, "config", 4)) return "word";
    const left = text.replaceAll(MARKED, "");
    if (OUTSIDE.some(rule => rule.test(left)) || PYTHON_FILE.test(left)) return "word";
    for (const { 1: mark, 2: path = "" } of text.matchAll(MARKED)) {
      if (mark === undefined || path === "" || path === "/") continue;
      if (!PLAIN_PATH.test(path)) return "word";
      if (mark === "weights" || mark === "second") {
        if (!WEIGHTS_DATA.test(path)) return "word";
        continue;
      }
      const plain = path.slice(1).replace(/\/$/u, "");
      if (!kit.files.has(plain) && ![...kit.files.keys()].some(f => f.startsWith(`${plain}/`))) return "file";
    }
  }
  const said = words.join("\n");
  return [...kit.files.keys()].some(f => LOADER.test(f) && !said.includes(FOLDER + f)) ? "loader" : null;
}
