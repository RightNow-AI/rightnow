import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { CliError, usage } from "../core/errors.ts";
import { pathArg } from "../core/files.ts";
import { fmt, nextLine, nextStep, type Next, type Result } from "../core/output.ts";
import { marks, rows as styleRows } from "../core/style.ts";
import { uniqueNames } from "./contract.ts";
import { SPEED_WARNING, type StepKit } from "./local.ts";
import { gradeWords } from "./step.ts";
import { cleanEnd, ORIGINAL_ONLY, OWN_RESULT as KEPT, keepMismatch, recordedCall, ownSha, silentSays, startCheck, UNKNOWN, unread, WORDS, type CheckOptions, type StepAnswer } from "./step-check.ts";
import { machineAt, type StepMachine } from "./step-report.ts";
import { ownLimitS, timeOf } from "./step-time.ts";

/**
 * The kit beside the original on examples of the person's own: a test of theirs, by the kit's own check, on this machine.
 * What such a folder may hold is said by the kit (`how.requests` in its check.json), so nothing here knows a kind of model.
 * This CLI looks at names, sizes and times in that folder and opens no file of it. The check's answer has a state and two
 * times for each example and no room for a word of it. What it says stands beside the kit's own check and never in its place.
 */
export const REQUESTS_SCHEMA = "rightnow-step-requests.v1";
const CHECK = "check.json", KEPT_SCHEMA = "rightnow-own-examples.v1";
/** Where such a check ran, kept beside its counts. */
const OWN_ON = "step-requests-on.json";
/** Where a line asks for the folder. The folder itself is named in no line that this CLI writes. */
export const REQUESTS_ASK = "<folder of examples>";
export const OWN_STAYS = "Your examples and the answers stay on this machine.";

export const KINDS = { picture: "a picture", text: "a text", messages: "a list of messages", sound: "a recording", film: "a film", numbers: "a file of numbers" } as const;
type Kind = keyof typeof KINDS;
export interface Part { is: Kind; endings: string[]; file_bytes: number; needed: boolean }
export interface RequestsForm { parts: Part[]; judges: number; most: number; total_bytes: number; start_s: number; example_s: number }

const ENDING = /^(\.[a-z0-9]{1,16}){1,2}$/;
const count = (v: unknown, most: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= most;
const only = (o: object, names: readonly string[]): boolean => Object.keys(o).every(k => names.includes(k));
const FORM = ["form", "parts", "judges", "most", "total_bytes", "start_s", "example_s"];

const howOf = (kit: Pick<StepKit, "dir">): Record<string, unknown> => Object(Object(JSON.parse(readFileSync(join(kit.dir, CHECK), "utf8"))).how);
/** What the kit's own rule states: the certainty in percent, and that fewer than 1 in so many lie outside it. Null: in no form that this version knows, and then nobody hears a number. */
export function claimOf(kit: Pick<StepKit, "dir">): { alpha: number; certain: number; in: number } | null {
  const claim = Object(howOf(kit).claim), part = (v: unknown): [number, number] | null => { const m = typeof v === "string" ? /^([1-9]\d{0,8})\/([1-9]\d{0,8})$/.exec(v) : null; return m && Number(m[1]) < Number(m[2]) ? [Number(m[1]), Number(m[2])] : null; };
  const a = part(claim.alpha), e = part(claim.epsilon);
  if (!a || !e || (100_000 * (a[1] - a[0])) % a[1] !== 0 || e[1] % e[0] !== 0) return null;
  return { alpha: a[0] / a[1], certain: 100 * (a[1] - a[0]) / a[1], in: e[1] / e[0] };
}
/** With none outside among so many different ones, fewer than 1 in this many lie outside, with the certainty 1 - alpha. */
export const fewerThanOneIn = (different: number, alpha: number): number => Math.floor(1 / (1 - alpha ** (1 / different)));

/** What the kit says that its check takes. "none": nothing. "unknown": in a form that this version does not know, which refuses no kit. */
export function requestsForm(kit: Pick<StepKit, "dir" | "step" | "manifest">): RequestsForm | "none" | "unknown" {
  // A kit that cannot start the original has nothing to hold its answers to.
  if (kit.step.check.full_s === null || !kit.manifest.files.some(f => f.path === CHECK)) return "none";
  const said: unknown = howOf(kit).requests;
  if (said === undefined) return "none";
  if (typeof said !== "object" || said === null || Array.isArray(said) || !only(said, FORM)) return "unknown";
  const o = said as Record<string, unknown>, seen = new Set<string>(), parts: Part[] = [];
  if (o.form !== 1 || !count(o.most, 10_000) || !count(o.judges, o.most) || !count(o.total_bytes, 2 ** 40)) return "unknown";
  // The engine writes both times as it measured them.
  if (typeof o.start_s !== "number" || !(o.start_s > 0) || o.start_s > 86_400) return "unknown";
  if (typeof o.example_s !== "number" || !(o.example_s > 0) || o.example_s > 3600 || !Array.isArray(o.parts) || o.parts.length < 1 || o.parts.length > 8) return "unknown";
  for (const p of o.parts as unknown[]) {
    if (typeof p !== "object" || p === null || !only(p, ["is", "endings", "file_bytes", "needed"])) return "unknown";
    const { is, endings, file_bytes, needed } = p as Record<string, unknown>;
    if (typeof is !== "string" || !Object.hasOwn(KINDS, is) || !count(file_bytes, 2 ** 32) || (needed !== undefined && needed !== false)) return "unknown";
    if (!Array.isArray(endings) || endings.length < 1 || endings.length > 8) return "unknown";
    // One ending belongs to one part alone: else nobody knows what a file is for.
    for (const e of endings as unknown[]) { if (typeof e !== "string" || !ENDING.test(e) || seen.has(e)) return "unknown"; seen.add(e); }
    parts.push({ is: is as Kind, endings: endings as string[], file_bytes, needed: needed !== false });
  }
  return parts.some(p => p.needed) ? { parts, judges: o.judges, most: o.most, total_bytes: o.total_bytes, start_s: o.start_s, example_s: o.example_s } : "unknown";
}

const sizeWords = (b: number): string => b >= 2 ** 30 ? `${Math.floor(b / 2 ** 30 * 10) / 10} GB` : b >= 2 ** 20 ? `${Math.floor(b / 2 ** 20)} MB` : b >= 1024 ? `${Math.floor(b / 1024)} KB` : `${b} bytes`;
/** What the folder has to hold, a line for each part. */
export function formWords(f: RequestsForm): string[] {
  const one = f.parts.length === 1;
  return [one ? "One file for each example:" : "The files of one example share their name before the ending:",
    ...f.parts.map(p => `  ${KINDS[p.is]}, ${p.endings.join(" or ")}, at most ${sizeWords(p.file_bytes)}${p.needed ? "" : ", where there is one"}`),
    `At least ${fmt(f.judges)} examples for a pass, and at most ${fmt(f.most)}.`];
}

/** The line that checks the kit with the person's examples, with a place for their folder. */
export const requestsNext = (dir: string, model: string | null): Next => nextStep(["kit", "verify"], { name: "dir", value: dir }, { model: model ?? "<model folder>", requests: REQUESTS_ASK });

export interface Examples { form: RequestsForm; folder: string; files: readonly File[]; examples: readonly { name: string; files: readonly string[] }[]; hidden: number; sha256: string }
interface File { name: string; bytes: number; changed: number; inode: number }

/** Signs that a terminal obeys, that end a line, or that turn the direction of what stands after them. */
const SIGNS = /[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const byBytes = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));
/** Large and small letters alike, and of A to Z alone: another letter whose small form lies in A to Z is not one of them. */
const small = (s: string): string => s.replace(/[A-Z]/g, c => c.toLowerCase());
const MOST_NUMBERS = 20;

/** The person's folder, seen and not opened. Every refusal comes before anything starts, with a count and never with a name. */
export function examplesOf(kit: StepKit, given: string, line: Next): Examples {
  const form = requestsForm(kit);
  if (form === "none") throw new CliError("requests_not_taken", "This kit's check takes no examples of your own.", "usage", `Nothing was started. Its own whole test runs with: ${nextLine(wholeLine(kit.dir))}`, { data: { kit_dir: kit.dir }, next: [wholeLine(kit.dir)] });
  if (form === "unknown") throw new CliError("requests_not_taken", "This version of rightnow does not know the form of examples that this kit takes.", "usage", "Nothing was started. Run rightnow update, and then the same line again.", { data: { kit_dir: kit.dir, form: "unknown" } });
  const no = (why: string, message: string, n: number, more: { hint?: string; numbers?: number[] } = {}) => new CliError("requests_refused", message, "usage",
    ["Nothing was started, and no file was opened.", ...(more.hint ? [more.hint] : []), ...formWords(form), `Then: ${nextLine(line)}`].join("\n"),
    { data: { kit_dir: kit.dir, why, count: n, ...(more.numbers && { numbers: more.numbers }) }, next: [line] });
  let folder: string, names: string[];
  try {
    if (given.trim() === "") throw new Error("empty");
    folder = realpathSync(resolve(pathArg(given)));
    names = readdirSync(folder);
  } catch { throw no("no_folder", "What --requests names is no folder that can be read here.", 0); }
  const seen = names.filter(n => !n.startsWith(".")), hidden = names.length - seen.length;
  // Counted before anything is looked at, so a folder of a million files costs one look.
  if (seen.length > form.most * form.parts.length) throw no("too_many", `That folder holds ${fmt(seen.length)} files, and this kit takes at most ${fmt(form.most)} examples.`, seen.length);
  const bad = seen.filter(n => SIGNS.test(n) || Buffer.from(n).toString("utf8").includes("\ufffd")).length;
  if (bad) throw no("name", `${files(bad)} with a control sign or a sign that is no text in the name.`, bad, { hint: "Rename them." });
  const stats = seen.map(name => { try { return { name, s: lstatSync(join(folder, name)) }; } catch { throw no("changed", "A file went away while the folder was looked at.", 1); } });
  const folders = stats.filter(f => f.s.isDirectory()).length, others = stats.filter(f => !f.s.isDirectory() && !f.s.isFile()).length;
  if (folders) throw no("folder", `${folders === 1 ? "A folder lies" : `${fmt(folders)} folders lie`} in that folder. Its files have to lie side by side.`, folders);
  if (others) throw no("link", `${files(others)} that ${others === 1 ? "is a link or no plain file" : "are links or no plain files"}.`, others, { hint: "Copy the files themselves into it." });
  const endings = form.parts.flatMap((p, part) => p.endings.map(e => ({ e, part }))).sort((a, b) => b.e.length - a.e.length);
  const found = stats.map(({ name, s }) => ({ name, s, end: endings.find(({ e }) => name.length > e.length && small(name).endsWith(e)) }));
  const strange = found.filter(f => !f.end).length;
  if (strange) throw no("ending", `${files(strange)} with another ending than this kit takes.`, strange);
  const large = found.filter(f => f.s.size > form.parts[f.end!.part]!.file_bytes).length;
  if (large) throw no("file_size", `${files(large)} larger than this kit takes.`, large);
  const total = found.reduce((n, f) => n + f.s.size, 0);
  if (total > form.total_bytes) throw no("total_size", `The files are ${sizeWords(total)} together, and this kit takes at most ${sizeWords(form.total_bytes)}.`, found.length);
  const by = new Map<string, Map<number, string>>();
  let twice = 0;
  for (const f of found) {
    const name = f.name.slice(0, -f.end!.e.length), parts = by.get(name) ?? new Map<number, string>();
    if (parts.has(f.end!.part)) twice++;
    by.set(name, parts.set(f.end!.part, f.name));
  }
  if (twice) throw no("twice", `${fmt(twice)} example${twice === 1 ? " has" : "s have"} two files for the same part.`, twice);
  if (by.size === 0) throw no("empty", "There is no example in that folder.", 0);
  if (by.size > form.most) throw no("too_many", `That folder holds ${fmt(by.size)} examples, and this kit takes at most ${fmt(form.most)}.`, by.size);
  const examples = [...by].sort((a, b) => byBytes(a[0], b[0])).map(([name, parts]) => ({ name, files: [...parts.values()], parts }));
  const lacks = examples.flatMap((x, i) => form.parts.every((p, k) => !p.needed || x.parts.has(k)) ? [] : [i + 1]);
  if (lacks.length) throw no("lacks_part", `${fmt(lacks.length)} example${lacks.length === 1 ? " lacks" : "s lack"} a file: number ${numbersWords(lacks.slice(0, 10), lacks.length)}, counted in the order of their names.`, lacks.length, { numbers: lacks.slice(0, 10) });
  const list = found.map(({ name, s }) => ({ name, bytes: s.size, changed: s.mtimeMs, inode: s.ino })).sort((a, b) => byBytes(a.name, b.name));
  return { form, folder, files: list, examples: examples.map(({ name, files }) => ({ name, files })), hidden, sha256: createHash("sha256").update(list.map(f => `${f.name}\n${f.bytes}\n`).join("")).digest("hex") };
}
const files = (n: number): string => `That folder holds ${n === 1 ? "a file" : `${fmt(n)} files`}`;
const wholeLine = (dir: string): Next => nextStep(["kit", "verify"], { name: "dir", value: dir }, { model: "<model folder>", whole: true });
/** The first of them, and how many more there are of all. */
const numbersWords = (n: readonly number[], all: number): string => all > n.length ? `${n.join(", ")} and ${fmt(all - n.length)} more` : n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : `${n[0]}`;

/** Whether the folder still holds the very same files. What cannot be read any more is another folder. */
function sameFiles(x: Examples): boolean {
  try {
    const now = readdirSync(x.folder).filter(n => !n.startsWith(".")).sort(byBytes);
    return now.length === x.files.length && x.files.every((f, i) => {
      if (now[i] !== f.name) return false;
      const s = lstatSync(join(x.folder, f.name));
      return s.isFile() && s.size === f.bytes && s.mtimeMs === f.changed && s.ino === f.inode;
    });
  } catch { return false; }
}

const STATES = ["inside", "outside", "unreadable", "original_failed", "kit_failed", "not_asked", "handed_on"] as const;
export type State = typeof STATES[number];
export type OwnRow = readonly [State, number | null, number | null];
export interface OwnSpeed { kit_s: number; original_s: number; at_once: number; beside: "best_settings" | "as_it_is"; sure: boolean }
export type OwnVerdict = "passed" | "failed" | "too_few" | "not_comparable";
/** Its own three words, and what the kit's own check says for a reason of the machine or the original. */
const OWN_WORDS: Readonly<Record<string, readonly [OwnVerdict, string]>> = {
  held: ["passed", "the kit's answers to your examples held its rule"],
  different_answers: ["failed", "the kit's answers to your examples broke its rule. Do not use the kit for requests like these"],
  candidate_failed: ["failed", "the kit did not run to its end on your examples, and the original did. Do not use the kit for requests like these"],
  changed_kit: ["failed", WORDS.changed_kit![1]],
  too_few: ["too_few", ""], // soFar() says it, with its numbers.
  changed_examples: ["not_comparable", "a file in your folder changed while the check ran, so its result counts for nothing"],
  no_runtime: ["not_comparable", "the Python that was found here lacks the kit's library, or a package beside it"],
};
const FROM_CHECK = ["stock_failed", "no_memory", "stopped", "check_failed", "open_door", "no_network", "line_refused", "kernel_silent", "stock_not_repeatable", "answers_too_alike", "settings_failed", "exact_failed", "no_compiler", "no_python_headers"];
const meaning = (word: string): readonly [OwnVerdict, string] => Object.hasOwn(OWN_WORDS, word) ? OWN_WORDS[word]! : FROM_CHECK.includes(word) && Object.hasOwn(WORDS, word) ? ["not_comparable", WORDS[word]![1]] : ["not_comparable", UNKNOWN[1]];
const knownWord = (word: string): boolean => Object.hasOwn(OWN_WORDS, word) || FROM_CHECK.includes(word);
/** These three speak of the examples, so each of them has to stand in the answer. */
const OF_EXAMPLES = ["held", "different_answers", "too_few"];

export interface OwnAnswer { word: string; seconds: number; /** Of the compared ones, how many differ from each other as the model gets them. */ different: number; rows: readonly OwnRow[]; speed: OwnSpeed | null }
const MEMBERS = ["schema", "manifest_sha256", "started_epoch", "seconds", "word", "listed", "different", "speed", "rows"], SPEED = ["kit_s", "original_s", "at_once", "beside", "sure"];
const HEX = /^[0-9a-f]{64}$/;
const compared = (rows: readonly OwnRow[]): number => rows.filter(r => r[0] === "inside" || r[0] === "outside").length;
const has = (rows: readonly OwnRow[], state: State): boolean => rows.some(r => r[0] === state);
/** One that is handed on is the original's: the kit took no time for it, and it is no part of what is compared. */
const timed = ([state, kit, original]: readonly unknown[]): boolean => state === "unreadable" || state === "not_asked" ? kit === null && original === null : state !== "handed_on" || kit === null;
/** The largest answer that is read: a line for each example, and room for what stands before them. */
const answerMost = (n: number): number => 4096 + 128 * n;

/** Read the one file that the kit's check writes. Whatever is not in the form is no result. */
export function readOwn(text: string, own: string, grade: string, form: RequestsForm, x: Pick<Examples, "sha256" | "examples">): OwnAnswer {
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw unread("not JSON"); }
  if (typeof v !== "object" || v === null || Array.isArray(v) || !uniqueNames(text)) throw unread("not one object");
  const o = v as Record<string, unknown>;
  if (o.schema !== REQUESTS_SCHEMA) throw unread("schema");
  if (Object.keys(o).length !== MEMBERS.length || !MEMBERS.every(k => Object.hasOwn(o, k))) throw unread("members");
  const whole = (k: string, most: number): number => { const n = o[k]; if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > most) throw unread(k); return n; };
  const above = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= 1e9;
  for (const k of ["manifest_sha256", "listed"]) if (o[k] !== null && (typeof o[k] !== "string" || !HEX.test(o[k]))) throw unread(k);
  if (typeof o.word !== "string" || !/^[a-z][a-z_]{0,39}$/.test(o.word)) throw unread("word");
  whole("started_epoch", 1e12);
  const seconds = whole("seconds", 30 * 86_400), word = knownWord(o.word) ? o.word : "unknown", n = x.examples.length;
  if (!Array.isArray(o.rows) || (o.rows.length !== n && (o.rows.length !== 0 || OF_EXAMPLES.includes(word)))) throw unread("rows");
  const rows = (o.rows as unknown[]).map((r): OwnRow => {
    if (!Array.isArray(r) || r.length !== 3 || !STATES.includes(r[0] as State) || ![r[1], r[2]].every(t => t === null || above(t))) throw unread("rows");
    if (!timed(r)) throw unread("rows");
    return [r[0] as State, r[1] as number | null, r[2] as number | null];
  });
  const many = compared(rows), different = whole("different", many);
  if (many > 0 && different === 0) throw unread("different");
  let speed: OwnSpeed | null = null;
  if (o.speed !== null) {
    const s = Object(o.speed) as Record<string, unknown>;
    if (Object.keys(s).length !== SPEED.length || !SPEED.every(k => Object.hasOwn(s, k)) || !above(s.kit_s) || !above(s.original_s) || !count(s.at_once, 4096) || typeof s.sure !== "boolean" || (s.beside !== "best_settings" && s.beside !== "as_it_is") || many === 0) throw unread("speed");
    speed = { kit_s: s.kit_s, original_s: s.original_s, at_once: s.at_once, beside: s.beside, sure: s.sure };
  }
  // The check saw other files than this CLI did.
  if (o.listed !== null && o.listed !== x.sha256) return { word: "changed_examples", seconds, different: 0, rows: [], speed: null };
  if (OF_EXAMPLES.includes(word) && o.listed === null) throw unread("listed");
  if (word === "different_answers" && !has(rows, "outside")) throw unread("no answer outside");
  // It says that the original answered, so one of its answers has to stand there.
  if (word === "kernel_silent" && rows.length > 0 && !ANSWERED.some(s => has(rows, s))) throw unread("no answer of the original");
  if (word === "held") {
    // The one word that says something good is taken only whole: of this very kit, of enough examples, and of every one that could be asked.
    if (o.manifest_sha256 !== own) throw unread("another kit");
    if (different < form.judges || has(rows, "kit_failed") || has(rows, "not_asked") || (grade === "identical" && has(rows, "outside"))) throw unread("held");
  }
  return { word, seconds, different, rows, speed };
}

/** What is kept of such a check on this machine: counts, and no name, no single example and no place. */
export interface OwnKept { speed_warning?: "gpu_unread"; word: string; seconds: number; examples: number; judges: number; different: number; counts: Record<State, number>; speed: OwnSpeed | null; table: boolean; ended_ms: number }
export interface OwnRun extends OwnKept { numbers?: Partial<Record<State, number[]>>; table_at?: { path: string; rows: number; names: boolean } | null; table_failed?: boolean; names?: boolean; hidden?: number }

function keep(work: string, own: string, k: OwnKept): void {
  writeFileSync(join(work, KEPT), JSON.stringify({ schema: KEPT_SCHEMA, manifest_sha256: own, ...k, ...(k.word === "held" && { clean_exit: true }) }), { mode: 0o600 });
}
export function forgetOwn(kit: StepKit, work: string, env: CheckOptions["env"]): void {
  if (keptOwn(kit, work)?.word === "different_answers") keepMismatch(kit, env);
  for (const f of [KEPT, OWN_ON]) rmSync(join(work, f), { force: true });
}
/** The counts of the last check with examples of the person's own, for this very kit. Null where there are none that can be read. */
export function keptOwn(kit: StepKit, work: string): OwnKept | null {
  try {
    const o = JSON.parse(readFileSync(join(work, KEPT), "utf8")) as OwnKept & { schema: unknown; manifest_sha256: unknown; clean_exit?: unknown };
    if (o.word === "held" && !cleanEnd(o)) return null;
    const n = (v: unknown, most = 1e15): boolean => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= most;
    if (o.schema !== KEPT_SCHEMA || o.manifest_sha256 !== ownSha(kit) || !(knownWord(o.word) || o.word === "unknown") || typeof o.table !== "boolean" || ![o.seconds, o.examples, o.judges, o.different, o.ended_ms].every(v => n(v)) || !STATES.every(s => n(o.counts[s], 10_000))) return null;
    const s = o.speed;
    if (s !== null && (![s.kit_s, s.original_s].every(t => typeof t === "number" && t > 0) || !count(s.at_once, 4096) || typeof s.sure !== "boolean" || (s.beside !== "best_settings" && s.beside !== "as_it_is"))) return null;
    return { word: o.word, seconds: o.seconds, examples: o.examples, judges: o.judges, different: o.different, counts: Object.fromEntries(STATES.map(k => [k, o.counts[k]])) as Record<State, number>, speed: s, ...(o.speed_warning === "gpu_unread" && { speed_warning: o.speed_warning }), table: o.table, ended_ms: o.ended_ms };
  } catch { return null; }
}

/** The original's answer came for these, with the kit in place. */
const ANSWERED: readonly State[] = ["inside", "outside", "handed_on"], NO_ANSWER: readonly State[] = ["original_failed", "kit_failed", "not_asked", "unreadable"];
/** What `kernel_silent` says of the examples: an answer that was handed on is the original's own, and one that never came is not called right. */
function silentOf(r: OwnKept): string {
  const sum = (states: readonly State[]): number => states.reduce((n, s) => n + r.counts[s], 0), compared = r.counts.inside + r.counts.outside, short = sum(NO_ANSWER);
  return silentSays({ asked: compared || (short ? 0 : r.counts.handed_on), outside: r.counts.outside }, short ? { of: r.examples, answered: sum(ANSWERED) } : null);
}

/** None compared is not enough: every example must have gone to the original. */
function allHandedOn(r: OwnKept): boolean {
  return r.word === "kernel_silent" || (r.word === "too_few" && r.examples > 0 && r.counts.handed_on === r.examples &&
    STATES.every(state => state === "handed_on" || r.counts[state] === 0));
}
export function lastExamples(kit: StepKit, work: string) {
  const r = keptOwn(kit, work);
  return r && { ended_ms: r.ended_ms, says: !allHandedOn(r) ? null : r.word === "kernel_silent" ? silentOf(r) : ORIGINAL_ONLY, on: OWN_ON };
}

/** Where the table goes. Looked at before the start: a place that is taken, that is no table's name, or that a kit or the examples lie in. */
export function tablePlace(given: string, taken: readonly string[]): string {
  const no = (why: string) => usage(why, "Nothing was started. Give --table a new file that ends in .csv, in a folder that is there.");
  let at: string;
  try {
    if (given.trim() === "") throw new Error("empty");
    const full = resolve(pathArg(given));
    if (!/\.csv$/i.test(basename(full)) || basename(full).length < 5 || SIGNS.test(full)) throw no("--table names no file that ends in .csv.");
    const folder = realpathSync(dirname(full));
    if (!statSync(folder).isDirectory()) throw new Error("no folder");
    at = join(folder, basename(full));
  } catch (e) { if (e instanceof CliError) throw e; throw no("The folder for --table is not there."); }
  // A link counts as something, wherever it leads.
  let there = true;
  try { lstatSync(at); } catch (e) { there = (e as NodeJS.ErrnoException).code !== "ENOENT"; }
  if (there) throw no("Something is already where --table would write, and nothing is ever written over it.");
  if (taken.some(t => { try { const real = realpathSync(t); return dirname(at) === real || dirname(at).startsWith(real.endsWith(sep) ? real : real + sep); } catch { return false; } }))
    throw no("--table may not lie in the kit, in the folder of your examples or in a folder of RightNow's own.");
  return at;
}

/** A name as a table program shows it: never as a formula, and never out of its own field. */
const field = (s: string): string => { const plain = /^\s*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(s) ? `'${s}` : s; return /[",;\s]/.test(plain) ? `"${plain.replaceAll('"', '""')}"` : plain; };
export function tableText(rows: readonly OwnRow[], examples: readonly { name: string }[] | null): string {
  const ms = (t: number | null) => t === null ? "" : `${Math.round(t * 1000) / 1000}`;
  return [`example,result,kit_ms,original_ms${examples ? ",name" : ""}`, ...rows.map((r, i) => `${i + 1},${r[0]},${ms(r[1])},${ms(r[2])}${examples ? `,${field(examples[i]!.name)}` : ""}`)].join("\n") + "\n";
}
/** Made only where nothing is. What could not be written whole is taken away again. */
function writeTable(at: string, text: string): boolean {
  let fd: number;
  try { if (realpathSync(dirname(at)) !== dirname(at)) return false; fd = openSync(at, "wx", 0o600); } catch { return false; }
  try {
    const b = Buffer.from(text);
    for (let n = 0; n < b.length;) n += writeSync(fd, b, n);
    return true;
  } catch { try { rmSync(at, { force: true }); } catch { /* It says that no table was written. */ } return false; } finally { closeSync(fd); }
}

/** How long such a check takes, and when it is ended. */
export function ownTime(kit: StepKit, x: Pick<Examples, "form" | "examples">) {
  const s = Math.max(1, Math.ceil(x.form.start_s + x.examples.length * x.form.example_s));
  return { about: timeOf(kit.step, s), limitS: ownLimitS(kit.step, s) };
}

/** Compare the kit with the original on the person's examples, and keep the counts alone. */
export async function runOwn(kit: StepKit, model: string, x: Examples, o: Omit<CheckOptions, "beside" | "look">, w: { table: string | null; names: boolean; on: StepMachine; warning?: "gpu_unread" }): Promise<OwnRun> {
  const own = ownSha(kit), n = x.examples.length;
  return (await startCheck(kit, model, { ...o, more: [...(o.more ?? []), "--requests", x.folder] }, {
    name: "step-requests-answer.json", words: [], ...ownTime(kit, x), own: { most: answerMost(n) },
    before(work) { forgetOwn(kit, work, o.env); writeFileSync(join(work, OWN_ON), JSON.stringify(w.on), { mode: 0o600 }); },
    read(text, work, requireZero) {
      const read = readOwn(text, own, kit.step.answers.grade, x.form, x), a: OwnAnswer = sameFiles(x) ? read : { word: "changed_examples", seconds: read.seconds, different: 0, rows: [], speed: null };
      if (a.word === "held") requireZero();
      if (a.word === "different_answers") keepMismatch(kit, o.env);
      const numbers: Partial<Record<State, number[]>> = {}, counts = Object.fromEntries(STATES.map(s => [s, 0])) as Record<State, number>;
      a.rows.forEach(([s], i) => { counts[s]++; if (s !== "inside" && s !== "not_asked" && (numbers[s] ??= []).length < MOST_NUMBERS) numbers[s]!.push(i + 1); });
      const wanted = w.table !== null && a.rows.length > 0, written = wanted && writeTable(w.table!, tableText(a.rows, w.names ? x.examples : null));
      const k: OwnKept = { word: a.word, seconds: a.seconds, examples: n, judges: x.form.judges, different: a.different, counts, speed: a.speed, ...(w.warning && { speed_warning: w.warning }), table: written, ended_ms: Date.now() };
      keep(work, own, k);
      return { ...k, numbers, hidden: x.hidden, names: w.names, table_at: written ? { path: w.table!, rows: a.rows.length, names: w.names } : null, table_failed: w.table !== null && !written };
    },
  })).got;
}

const share = (times: number): string => (Math.floor(times * 100) / 100).toFixed(2);
/** What the examples say about speed, and how they were asked. It is told of these examples alone. */
export function speedSays(s: OwnSpeed): [string, string] {
  const times = s.original_s / s.kit_s, beside = s.beside === "best_settings" ? "the original at its best settings" : "the original as it starts by itself", way = s.at_once === 1 ? "one after another" : `${fmt(s.at_once)} at once`;
  return [!s.sure ? `no sure difference from ${beside}` : times >= 1 ? `${share(times)} times as fast as ${beside}` : `slower than ${beside}: ${share(times)} times its speed`, `asked ${way}`];
}
const HEAD: Record<Exclude<OwnVerdict, "too_few">, string> = { passed: "passed on your own examples", failed: "failed on your own examples", not_comparable: "no result on your own examples" };

const upper = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
/**
 * What so many examples show where they carry no pass: a result with a number, and no failure. The rule is nearness to exact
 * arithmetic, so one is "outside the rule" and never wrong, and the number is for examples like these.
 */
function soFar(kit: StepKit, r: OwnRun): { head: string; says: string; rows: [string, string][]; step: string } {
  if (allHandedOn(r)) {
    const step = recordedCall(kit);
    return { head: "the original answered all your examples", says: ORIGINAL_ONLY, rows: [["result", ORIGINAL_ONLY], ["next", step]], step };
  }
  const c = r.counts, n = c.inside + c.outside, alike = r.different >= r.judges, claim = claimOf(kit), judges = fmt(r.judges), more = fmt(r.judges - r.different), itself = c.handed_on > 0;
  // Its statement is told only beside a number of examples that carries it.
  const states = claim && fewerThanOneIn(r.judges, claim.alpha) >= claim.in ? claim : null;
  const number = claim ? fewerThanOneIn(r.different, claim.alpha) : 0, sure = number >= 2 ? `with ${claim!.certain} % certainty fewer than 1 in ${fmt(number)} of examples like these is outside it` : null;
  const why = ([[c.unreadable, "could not be read"], [c.original_failed, "the original itself did not answer"], [c.kit_failed, "the kit did not answer"], [c.not_asked, "were not asked"], [c.handed_on, "the kit does not take itself"]] as const).filter(([k]) => k > 0).map(([k, what]) => `${fmt(k)} ${what}`);
  const ALIKE = "the original says nearly the same to all of these examples, so a kit that always says the same would pass too", CHANCE = "so many can still be chance";
  return {
    head: n === 0 ? "none of your examples could be compared" : `${fmt(n)} compared${r.different < n ? `, ${fmt(r.different)} of them different` : ""}, ${c.outside ? fmt(c.outside) : "none"} outside the kit's rule`,
    says: n === 0 ? ["None of these examples could be compared", ...(why.length ? [why.join(", ")] : [])].join(": ") + "." : alike ? `${upper(ALIKE)}.`
      : c.outside ? `${fmt(c.inside)} of ${fmt(n)} compared examples are inside the kit's rule and ${fmt(c.outside)} outside it. ${upper(CHANCE)}.`
      : `${n === 1 ? "The one compared example is" : `All ${fmt(n)} compared examples are`} inside the kit's rule.${sure ? ` ${upper(sure)}.` : ""}`,
    rows: [...(alike ? [["so far", ALIKE]] : c.outside ? [["so far", CHANCE]] : sure ? [["so far", sure]] : []) as [string, string][],
      ...(alike ? [] : [states ? ["the kit says", `fewer than 1 in ${fmt(states.in)}: that takes ${judges} different examples`] : ["a pass", `takes ${judges} different examples`]]) as [string, string][],
      ["next", alike ? "take examples that the original answers differently" : `${itself ? `put ${more} more that the kit takes itself into` : `add ${more} more to`} the folder and run the same command again`]],
    step: alike ? "Take examples that the original answers differently." : `This is no failure and not yet a pass. ${states ? `The kit's own statement, fewer than 1 in ${fmt(states.in)}, takes` : "A pass takes"} ${judges} examples that ${itself ? "the kit takes itself and that " : ""}differ from each other: add ${more} and run the same command again.`,
  };
}

/** The counts as data, for this result and for a later one that only names them. */
export function ownData(kit: StepKit, r: OwnRun) {
  const c = r.counts, [verdict, meant] = meaning(r.word), says = r.word === "kernel_silent" ? silentOf(r) : meant, many = c.inside + c.outside, own = c.handed_on > 0;
  const speed = verdict === "passed" && r.speed ? { ...r.speed, sure: r.speed.sure && !r.speed_warning } : null;
  return { verdict, reason: r.word, says: verdict === "passed" && own ? `the kit's answers to ${fmt(many)} of your ${fmt(r.examples)} examples held its rule` : verdict === "too_few" ? soFar(kit, r).says : says, examples: r.examples, compared: many, different: r.different, inside: c.inside, outside: c.outside, unreadable: c.unreadable, original_failed: c.original_failed, kit_failed: c.kit_failed, not_asked: c.not_asked, handed_on: c.handed_on, judges: r.judges,
    ...(r.numbers && { outside_numbers: r.numbers.outside ?? [], unreadable_numbers: r.numbers.unreadable ?? [], original_failed_numbers: r.numbers.original_failed ?? [], kit_failed_numbers: r.numbers.kit_failed ?? [], handed_on_numbers: r.numbers.handed_on ?? [] }),
    rule: gradeWords(kit.step.answers.grade), ...(speed && r.speed_warning && { speed_warning: r.speed_warning }),
    speed: speed && { ...speed, times: Number(share(speed.original_s / speed.kit_s)),
      says: `${speedSays(speed).join(", ")}${own ? `, for the ${fmt(many)} that the kit answers itself` : ""}${r.speed_warning ? ". " + SPEED_WARNING : ""}` } };
}

/** A row whose words fit beside its label in a usual window: what is longer goes on below. */
function fold([label, text]: [string, string]): [string, string][] {
  const lines = [""];
  for (const w of text.split(" ")) { const at = lines.length - 1; if (lines[at] !== "" && `${lines[at]} ${w}`.length > 58) lines.push(w); else lines[at] = `${lines[at]} ${w}`.trim(); }
  return lines.map((l, i) => [i ? "" : label, l]);
}
/** What a person and an agent read of it. `check`: what the kit's own check said here, beside which this stands. */
export function ownResult(kit: StepKit, r: OwnRun, from: { source: "fresh" | "saved"; work: string; model: string | null; check: StepAnswer | null; checkPassed: boolean; checkNext: Next; took: (s: number) => string }): Result {
  const { verdict, reason, says, speed_warning, ...counts } = ownData(kit, r), on = machineAt(from.work, OWN_ON), c = r.counts, all = fmt(r.examples), many = fmt(counts.compared), handed = c.handed_on;
  const line = requestsNext(kit.dir, from.model), good = verdict === "passed";
  /** A count, and the first of its examples by number. */
  const told = (label: string, what: string, state: State): [string, string] => {
    const few = (r.numbers?.[state] ?? []).slice(0, 8);
    return [label, few.length ? `${what}: number ${numbersWords(few, c[state])}` : what];
  };
  // What the kit hands on is the original's work. A pass is not for those, and where they are the most of them its first line says so.
  const theOther = handed === r.examples - counts.compared ? `the other ${fmt(handed)}` : `${fmt(handed)} of the others`;
  const few = verdict === "too_few" ? soFar(kit, r) : null;
  const head = few ? few.head : good && 2 * handed > r.examples ? `passed for ${many} of ${all}, and the original answers ${theOther}` : HEAD[verdict as keyof typeof HEAD];
  // Where the original never got as far as an example, only the check without them says why: what it prints beside them stays hidden.
  const unseen = reason === "stock_failed" && STATES.every(s => c[s] === 0);
  const next = good ? from.checkPassed ? [] : [from.checkNext] : verdict === "failed" ? [] : [unseen ? from.checkNext : line];
  const about = good && handed ? `This pass is for ${many} of ${all} examples. The original answers ${theOther} in the kit's place. ` : "";
  const step = about + (good ? from.checkPassed ? "The kit's own check passed here too. Start the kit as rightnow kit check says." : "This stands beside the kit's own check, which has not passed here yet. Run that one too."
    : verdict === "failed" ? "Do not use the kit for requests like these. The original goes on as before."
    : reason === "kernel_silent" ? recordedCall(kit) : few ? few.step : unseen ? "Nothing is known about the kit from this. The kit's own check, without your examples, shows why the original did not run. Run that one first." : "Nothing is known about the kit from this. Run it again when the reason is gone.");
  const pairs: [string, string][] = [
    ...(few ? few.rows : [["result", says]] as [string, string][]),
    ["examples", `${all} in the folder, ${many} compared with the original`],
    ...(c.unreadable ? [told("", `${fmt(c.unreadable)} could not be read`, "unreadable")] : []),
    ...(c.original_failed ? [told("", `${fmt(c.original_failed)} the original itself did not answer`, "original_failed")] : []),
    ...(c.kit_failed ? [told("", `${fmt(c.kit_failed)} the kit did not answer`, "kit_failed")] : []),
    ...(c.not_asked ? [["", `${fmt(c.not_asked)} were not asked`]] as [string, string][] : []),
    ...(r.hidden ? [["", `${fmt(r.hidden)} with a name that begins with a dot, left out`]] as [string, string][] : []),
    ...(handed ? [told("handed on", `${fmt(handed)} of ${all} the kit does not take itself`, "handed_on")] : []),
    ...(handed && !allHandedOn(r) ? [["", "The original answers those instead, so they get no faster"]] as [string, string][] : []),
    ...(counts.compared ? [told("answers", `${fmt(c.inside)} inside the rule, ${fmt(c.outside)} outside`, "outside")] : []),
    ["the rule", counts.rule],
    ...(good && c.outside ? [["", "It is about the answers together, and together they held it"]] as [string, string][] : []),
    ...(counts.speed ? [["speed", speedSays(counts.speed)[0]], ["", `${speedSays(counts.speed)[1]}, for ${handed ? `the ${many} compared` : "these examples"} alone`], ...(speed_warning ? [["", SPEED_WARNING]] : [])] as [string, string][] : []),
    ["table", r.table_at ? r.table_at.path : r.table_failed ? c.inside + c.outside + c.unreadable + c.original_failed + c.kit_failed + c.not_asked + handed ? "not written: its place is taken or cannot be written" : "not written: there is nothing to put into it" : r.table ? "written where --table said" : "none. --table FILE.csv writes one, with a line for each example"],
    ...(r.table_at ? [["", r.table_at.names ? "With the names of your examples" : "By number, in the order of their names. --table-names adds those"]] as [string, string][] : []),
    ["the kit's check", from.check === null ? "not run here yet" : from.checkPassed ? "passed here too" : "has not passed here"],
    ["measured on", on.name === null ? "this machine" : `${on.count ?? 1}x ${on.name}, this machine`],
    ["took", from.took(r.seconds)],
    ["sent", "nothing. Your examples and the answers stay on this machine"],
  ];
  return {
    command: "kit verify",
    data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, verification_source: from.source, verdict, reason, says, requests: counts, ...(speed_warning && { speed_warning }),
      table: r.table_at ?? null, ...(r.table && !r.table_at && { table_written: true }), ...(r.table_failed && { table_failed: true }),
      kit_check: from.check === null ? null : { verdict: from.check.verdict, reason: from.check.word, passed: from.checkPassed }, measured_on: on, seconds: r.seconds, posted: false, next_step: step },
    text: [`${good ? marks().done : verdict === "failed" ? marks().failed : marks().going} Kit ${kit.manifest.kit_id}: ${head}`, ...styleRows(pairs.flatMap(p => p[1] === r.table_at?.path ? [p] : fold(p))), ...(few ? [] : step.split(/(?<=\.) (?=[A-Z])/)), ...next.map(l => `Next: ${nextLine(l)}`)].join("\n"),
    ...(next.length && { next }),
    ...(!good && { exit: "refused" as const }),
  };
}
