import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { uniqueNames } from "./contract.ts";
import type { StepList } from "./manifest.ts";
import type { StepEngine } from "./step-engine.ts";
import { addsProblem, lineProblem, notWith } from "./step-engine-line.ts";
import makers from "./step-makers.json" with { type: "json" };
import { bad, list, obj, text, whole, type StepManifest } from "./step.ts";

/**
 * The form of a kit whose kernel works inside the person's own engine, held whole: which files it has, the one zip with
 * RightNow's program and its name, what the kit's own file says of the engine, the line that its check starts, where in the
 * engine the kernel goes, and the plan of what is launched, as data. RightNow seals with the same rules. What a plan does
 * with the engine's own memory is read by RightNow's program alone, once more at each start.
 */
type Files = StepList["files"];
const KB = 1024, SHA = /^[0-9a-f]{64}$/, ZIP = /^run\/inside-[0-9a-f]{64}\.zip$/, PLAN = /^step\/(k[1-9]\d{0,2})\.json$/, CODE = /^step\/built\/(k[1-9]\d{0,2})\.bin$/, SHEET = "step/sheet.json", CHECK_FILE = "check.json";
/** Every file has its place: these once, those of the build where they lie, and pairs of a plan with its code. */
const ONCE: readonly string[] = ["manifest.json", "check.py", CHECK_FILE, "certificate.json", "README.md", "parts.json", SHEET];
const PLACES: readonly RegExp[] = [/^packages\.txt$/, /^run\/(?:[a-z0-9_]{1,64}\/){0,2}[a-z0-9_]{1,64}\.(?:py|json)$/, /^recipe\/[a-z0-9_]{1,64}\.(?:py|json)$/, ZIP, PLAN, CODE];

/** One JSON object of the kit, with no member twice: two readers could take another one each. */
export function json(dir: string, files: Files, path: string, most: number): Record<string, unknown> {
  let v: unknown;
  try {
    const own = files.find(f => f.path === path)!.bytes > most ? "" : new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(join(dir, path)));
    if (uniqueNames(own)) v = JSON.parse(own);
  } catch { /* Said below. */ }
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw bad(path);
  return v as Record<string, unknown>;
}

/**
 * How the kit's zip is named, in this one place: 64 letters over its own bytes and every file of the step. So the person's
 * start line says which kit runs, and an engine that keeps compiled code by the path it came from never takes another
 * kit's. Null: the files are not the ones of such a kit.
 */
export function insideName(files: Files): string | null {
  const zips = files.filter(f => /\.zip$/i.test(f.path));
  if (zips.length !== 1) return null;
  const lines = [["run/inside.zip", zips[0]!.sha256], ...files.filter(f => f.path.startsWith("step/")).map(f => [f.path, f.sha256]).sort(([a], [b]) => a! < b! ? -1 : 1)];
  return `run/inside-${createHash("sha256").update(lines.map(([path, sha]) => `${path} ${sha}\n`).join("")).digest("hex")}.zip`;
}

/** The number by which a program file says that it is for a chip of that maker. Data: another maker is one more row, or has no such kit. */
export const MAKERS: Readonly<Record<string, number>> = makers;
/** As many letters in a row as no compiled file needs: something to read. */
const READS = /[\x20-\x7e\t\r\n]{1200}/;
/** Whether these bytes are one program file for a chip of this maker, and nothing that a person or an agent could read. By what it is: no list of what else a file can be is ever whole. */
export function chipCode(b: Buffer, maker: string): boolean {
  return b.length >= 64 && b.toString("latin1", 0, 7) === "\x7fELF\x02\x01\x01" && Object.hasOwn(MAKERS, maker) && b.readUInt16LE(18) === MAKERS[maker] && !READS.test(b.toString("latin1"));
}

/** The names in a zip whose files are stored as they are, or null for one that two readers could read differently: nothing before or behind it, no comment, no link, nothing packed or locked. */
export function zipNames(b: Buffer): string[] | null {
  const end = b.length - 22;
  if (end < 0 || b.readUInt32LE(end) !== 0x06054b50 || b.readUInt16LE(end + 20) !== 0 || b.readUInt32LE(end + 4) !== 0 || b.readUInt32LE(0) !== 0x04034b50) return null;
  const count = b.readUInt16LE(end + 10), from = b.readUInt32LE(end + 16), names: string[] = [];
  if (count !== b.readUInt16LE(end + 8) || from + b.readUInt32LE(end + 12) !== end) return null;
  let at = from;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || b.readUInt32LE(at) !== 0x02014b50) return null;
    const long = b.readUInt16LE(at + 28), name = b.toString("latin1", at + 46, at + 46 + long), local = b.readUInt32LE(at + 42);
    if ((b.readUInt16LE(at + 8) & 1) !== 0 || b.readUInt16LE(at + 10) !== 0 || ((b.readUInt32LE(at + 38) >>> 28) & 0xf) === 0xa || at + 46 + long > end) return null;
    // Its own head has to stand there under the same name.
    if (local + 30 + long > from || b.readUInt32LE(local) !== 0x04034b50 || b.readUInt16LE(local + 26) !== long || b.toString("latin1", local + 30, local + 30 + long) !== name) return null;
    names.push(name);
    at += 46 + long + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return at === end ? names : null;
}
/**
 * One package of RightNow's and its entry, and no other name. The zip stands first on the path of every Python program that
 * the engine starts, so a file with a common name in it would take the place of the person's own.
 */
export const OURS: readonly string[] = ["rightnow_kernels/__init__.py", "rightnow_kernels/plan.py", "rightnow_kernels-1.dist-info/METADATA", "rightnow_kernels-1.dist-info/entry_points.txt"];

/** The kit's files: each has a place, each plan has its code, the zip is named by what it stands for and holds what is RightNow's. */
function filesOf(dir: string, files: Files, maker: string): { zip: string; plans: string[] } {
  const paths = files.map(f => f.path), names = (r: RegExp) => paths.flatMap(p => r.exec(p)?.[1] ?? []).sort(), plans = names(PLAN), zip = paths.find(p => ZIP.test(p));
  if (!paths.every(p => ONCE.includes(p) || PLACES.some(r => r.test(p))) || !ONCE.every(p => paths.includes(p)) || new Set(paths.map(p => p.toLowerCase())).size !== paths.length) throw bad("a file that has no place, or one that is missing");
  if (plans.length < 1 || plans.length > 16 || plans.join() !== names(CODE).join()) throw bad("a plan without its code, or code without its plan");
  if (!plans.every(k => chipCode(readFileSync(join(dir, `step/built/${k}.bin`)), maker))) throw bad("a compiled file that is no program for the kit's chip");
  if (zip === undefined || insideName(files) !== zip) throw bad("the zip's name");
  if (files.find(f => f.path === zip)!.bytes > 16 * KB * KB || zipNames(readFileSync(join(dir, zip)))?.join("\n") !== OURS.join("\n")) throw bad("the zip holds a name that is not RightNow's");
  return { zip, plans };
}

/** The judged line, from the file that the kit's check reads, which names every other file of the kit too. */
function judgedLine(dir: string, files: Files, e: Pick<StepEngine, "name" | "adds" | "not_with">, second: boolean): string[] {
  const c = obj(json(dir, files, CHECK_FILE, 4 * KB * KB), CHECK_FILE, ["schema", "how", "files", "line"]), others = files.filter(f => f.path !== CHECK_FILE), listed = obj(c.files, CHECK_FILE, others.map(f => f.path));
  if (c.schema !== "rightnow-step-how.v1" || Object.hasOwn(obj(c.how, CHECK_FILE, [], Object.keys(Object(c.how))), "server")) throw bad(CHECK_FILE);
  for (const f of others) { const x = obj(listed[f.path], CHECK_FILE, ["sha256", "bytes"]); if (x.sha256 !== f.sha256 || x.bytes !== f.bytes) throw bad(CHECK_FILE); }
  const o = obj(c.line, "line", ["words", "names"]), words = list(o.words, "line.words", 1, 256).map(w => text(w, "line.words", /^\P{C}{1,400}$/u));
  if (lineProblem(words, e, second) !== null) throw bad("line.words");
  // It asks for no variable of the person's: the model is a folder and the check has no network.
  list(o.names, "line.names", 0, 0);
  return words;
}

const PART = "[A-Za-z0-9_][A-Za-z0-9_-]{0,63}", THEIR_FILE = new RegExp(`^(?=.{1,240}$)(?:${PART}/){1,12}${PART}\\.py$`), FOLDERS = "(?:/[A-Za-z0-9._+@-]{1,128}){1,16}", PATHS = new RegExp(`^(?=.{1,1024}$)${FOLDERS}(?::${FOLDERS}){0,15}$`);
const ENGINE = /^[a-z][a-z0-9-]{0,31}$/, VERSION = /^[0-9][0-9A-Za-z.+_-]{0,39}$/, WORD = /^\{kit\}\/(run\/inside-[0-9a-f]{64}\.zip)$/;
/** A flag without a value, or a variable of the engine's. */
const NEVER = /^(?:--[a-z][a-z0-9-]{1,62}|[A-Z][A-Z0-9_]{2,63})$/;
/** A name of the engine's own code: looked up there one step at a time, and never run as code. None begins with two underscores. */
const NAME = /^(?!__)[A-Za-z_][A-Za-z0-9_]{0,63}$/, PLAN_NAME = /^k[1-9]\d{0,2}$/;

/** Where in the engine the kernel goes: it names the same engine as the manifest, and each plan by exactly one call. */
function holdSheet(dir: string, files: Files, e: Pick<StepEngine, "name" | "versions" | "files" | "not_with">, plans: readonly string[]): void {
  const s = obj(json(dir, files, SHEET, 64 * KB), SHEET, ["form", "engine", "calls"]), of = obj(s.engine, SHEET, ["name", "versions", "files"], ["not_with"]);
  const theirs = list(of.files, SHEET, 1, 32).map(f => { const x = obj(f, SHEET, ["path", "sha256"]); return { path: x.path, sha256: x.sha256 }; }), same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (s.form !== 1 || of.name !== e.name || !same(of.versions, e.versions) || !same(theirs, e.files) || !same(of.not_with ?? [], e.not_with)) throw bad(SHEET);
  const named = list(s.calls, SHEET, 1, 16).flatMap(c => {
    const x = obj(c, SHEET, ["plans", "module", "class", "call", "layer"], ["take", "ignores", "opaque", "from"]), module = text(x.module, SHEET, /^[A-Za-z0-9_.]{1,240}$/);
    for (const n of [...module.split("."), x.class, x.call, x.layer, ...(x.take === undefined ? [] : [x.take]), ...(x.ignores === undefined ? [] : list(x.ignores, SHEET, 0, 32))]) text(n, SHEET, NAME);
    if (!e.files.some(f => f.path === `${module.replaceAll(".", "/")}.py`) || (x.opaque !== undefined && typeof x.opaque !== "boolean")) throw bad(SHEET);
    if (x.from !== undefined) whole(x.from, SHEET, 1, 2 ** 20);
    return list(x.plans, SHEET, 1, 8).map(p => text(p, SHEET, PLAN_NAME));
  });
  if (named.sort().join() !== [...plans].sort().join()) throw bad(SHEET);
}

/** Texts in a plan: names, and signs between numbers. So no sentence fits in it. Only a weight's own name may be longer, in at most eight parts. */
const TEXT = /^(?:[A-Za-z_][A-Za-z0-9_.*-]{0,63}|[-+*/<>]|[<>=]=)$/, WEIGHT = /^(?=.{1,256}$)[A-Za-z_][A-Za-z0-9_*-]*(?:\.[A-Za-z0-9_*-]*){0,7}$/, OWN = /^[sban][1-9]\d{0,3}$/;
const textsIn = (v: unknown): string[] => typeof v === "string" ? [v] : typeof v !== "object" || v === null ? [] : Array.isArray(v) ? v.flatMap(textsIn) : Object.entries(v).flatMap(([k, x]) => [k, ...textsIn(x)]);
/** The plan of what is launched on the chip, as far as anybody but its own reader can hold it. */
function holdPlan(dir: string, files: Files, plan: string, target: string): void {
  const at = `step/${plan}.json`, p = obj(json(dir, files, at, 256 * KB), at, ["form", "chip", "sides", "most", "weights", "in", "out", "holds", "lay", "run"]);
  const names = (k: string) => list(p[k], at, 0, 2 ** 16).map(r => text((r as { name?: unknown } | null)?.name, at, WEIGHT)), weights = names("weights");
  names("in");
  if (!["lay", "run"].every(k => Array.isArray(p[k])) || p.form !== 1 || !(p.chip === target || (typeof p.chip === "string" && p.chip.slice(0, -1) === target && /[a-z]$/.test(p.chip)))) throw bad(at);
  const own = ["sides", "most", "holds"].flatMap(k => Object.keys(obj(p[k], at, [], Object.keys(Object(p[k])))));
  if (![...own, ...names("out")].every(n => OWN.test(n)) || !textsIn(p).every(t => TEXT.test(t) || weights.includes(t))) throw bad(at);
}

/** The whole form, held to the signed list. `v`: the kit's own word on the engine, `m`: what was read of its file already. */
export function engineOf(v: unknown, m: StepManifest, dir: string, files: Files): StepEngine {
  const { zip, plans } = filesOf(dir, files, m.chip.maker);
  // The engine is the one that the kit was judged with, by the digest of its image, and nothing of the machine's is loaded.
  if (m.needs.length || !/@sha256:[0-9a-f]{64}$/.test(m.runtime.image ?? "")) throw bad("needs");
  const o = obj(v, "engine", ["name", "versions", "files", "word", "adds", "not_with", "takes_bytes", "held_by", "image_pythonpath"]);
  const once = (x: readonly string[], at: string): string[] => { if (new Set(x).size !== x.length) throw bad(at); return [...x]; };
  const name = text(o.name, "engine.name", ENGINE), versions = once(list(o.versions, "engine.versions", 1, 8).map(x => text(x, "engine.versions", VERSION)), "engine.versions");
  if (name !== m.runtime.name || !versions.includes(m.runtime.version)) throw bad("engine.versions");
  const theirs = list(o.files, "engine.files", 1, 32).map(f => { const x = obj(f, "engine.files", ["path", "sha256"]); return { path: text(x.path, "engine.files", THEIR_FILE), sha256: text(x.sha256, "engine.files", SHA) }; });
  once(theirs.map(f => f.path), "engine.files");
  if (WORD.exec(text(obj(o.word, "engine.word", ["PYTHONPATH"]).PYTHONPATH, "engine.word", WORD))![1] !== zip) throw bad("engine.word");
  const adds = list(o.adds, "engine.adds", 0, 64).map(w => text(w, "engine.adds", /^\P{C}{1,400}$/u)), never = once(list(o.not_with, "engine.not_with", 0, 16).map(w => text(w, "engine.not_with", NEVER)), "engine.not_with");
  if (addsProblem(adds, name) !== null) throw bad("engine.adds");
  // A condition, and no note: the kit itself keeps to it.
  const e = { name, versions, files: theirs, zip, adds, not_with: never }, keeps = (words: readonly string[]) => { if (notWith(words, e).length) throw bad("engine.not_with"); };
  keeps(adds);
  const held_by = whole(o.held_by, "engine.held_by", 1, 64);
  if (held_by !== m.chip.count) throw bad("engine.held_by");
  const more = { takes_bytes: whole(o.takes_bytes, "engine.takes_bytes", 0, 2 ** 50), held_by, image_pythonpath: o.image_pythonpath === null ? null : text(o.image_pythonpath, "engine.image_pythonpath", PATHS) };
  const line = judgedLine(dir, files, e, m.second !== null);
  keeps(line);
  holdSheet(dir, files, e, plans);
  for (const p of plans) holdPlan(dir, files, p, m.chip.target);
  return { ...e, ...more, line };
}
