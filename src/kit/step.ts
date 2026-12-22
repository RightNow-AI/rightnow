import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CliError, forRun, writeLast } from "../core/errors.ts";
import { isStepList, MANIFEST_STEP, type AnyManifest, type StepList } from "./manifest.ts";
import { uniqueNames } from "./contract.ts";
import { serveWordsProblem } from "./step-words.ts";
import { readUkKit, UK_MANIFEST } from "./uk.ts";

/**
 * A step kit: a faster way to compute one model, as compiled files, with the check that measured it. Its own
 * manifest.json is rightnow-step-manifest.v1 and its signed list is rightnow-kit-manifest.v2: the list's name alone decides
 * which kind a kit is. A kit sold before keeps its bytes, its key and its reader (kit/uk.ts).
 *
 * Everything here is a closed word, a number, a digest or a name by its shape. No list of models, chips or runtimes decides
 * anything, and no sentence, reason, path or command of the kit is read: what a person reads is written by this CLI.
 * Not sold yet: no kit of this kind is signed with a key that a release knows.
 */
export const STEP_SCHEMA = "rightnow-step-manifest.v1";
/** The one program of a kit that this CLI starts. */
export const STEP_CHECK = "check.py";

/** What the person's own code imports from a library call's kit. */
export const STEP_USE = "use.py";

/** A library call that the person's own code makes, or a whole server. */
export const KINDS = ["call", "server"] as const;
/** Where the step lies in the kit, and in it the compiled files. */
export const STEP_DIR = "step";
const BUILT = STEP_DIR + "/built/";
/** What the answers are held to: the same, as close to the exact ones as the original's are, or text as good as its own. */
export const GRADES = ["identical", "as_accurate", "written"] as const;
/** What the gain was measured beside: the plain library the model loads with, or the engine the person serves it with. */
export const BESIDE = ["library", "engine"] as const;

export interface StepManifest {
  kind: (typeof KINDS)[number];
  /** The original model's files that the check needs, each by its digest. */
  model: { repo: string; revision: string; files: { path: string; sha256: string; bytes: number }[] };
  chip: { maker: string; name: string; target: string; count: number };
  runtime: { name: string; version: string; image: string | null; packages: { name: string; version: string }[] };
  systems: { os: string; arch: string }[];
  /** Shared libraries that its compiled files load from the machine itself, by the name the loader asks for. */
  needs: string[];
  /** The type and the smallest and largest size of each tensor the judge asked with. null for a server. No other input was judged. */
  inputs: StepInput[] | null;
  answers: { grade: (typeof GRADES)[number] };
  /**
   * The judge's own figures, rounded down, from its record and never from who wrote the kernel. The seal held them to it.
   * A gain is what is won ON TOP: 1.5 is 2.5 times as fast. Only pctOf turns one into words or into this CLI's answer.
   * settings_gain is what settings alone gave, or null.
   */
  judged: { word: "kernel_gain"; beside: (typeof BESIDE)[number]; gain_at_least: number; gain_middle: number; settings_gain: number | null; asked: number; outside: number; load: number; measured: (typeof MEASURED)[number] };
  /** Whose weights a part of it was made from. null when no part was. */
  made_from: MadeFrom[] | null;
  /** memory_bytes: the most that one program of the check held on the chip, null when the judge's machine could not say it. chip_alone: whether the step ends when another program uses the chip, null when nobody could try. */
  check: { full_s: number; quick_s: number; memory_bytes: number | null; chip_alone: boolean | null };
  /** How a server is run, null for a library call. */
  serve: StepServe | null;
}
/** How a kit's server is asked: words for words, or texts for numbers (embeddings and ranking). */
export const STEP_ASKS = ["completions", "pooling"] as const;
export type StepAsks = (typeof STEP_ASKS)[number];
/** The address of each on the kit's own server. */
export const ASK_PATH: Readonly<Record<StepAsks, string>> = { completions: "/v1/completions", pooling: "/pooling" };

/**
 * The words that start the server, as the seal held them: run as one program without a shell, with the kit's step folder,
 * a port and the model's folder filled in. It answers GET /health once it is ready, and on this machine alone.
 */
export interface StepServe {
  words: string[]; asks: StepAsks; host: "127.0.0.1"; ready_s: number; stop_s: number;
  /** The judge saw it listen beyond 127.0.0.1, so it starts only in a network of its own (kit/alone.py). */
  alone: boolean;
}

/** The sizes it was judged with, side by side. A side may be empty at its least, never at its most. */
export interface StepInput { name: string; dtype: string; least: number[]; most: number[] }

type Row = Record<string, unknown>;
const bad = (what: string): CliError => new CliError("kit_manifest_invalid", `The kit's own manifest.json is not one this CLI can run (${what}).`, "refused", writeLast(MANIFEST_STEP));
const obj = (v: unknown, at: string, keys: readonly string[]): Row => {
  if (typeof v !== "object" || v === null || Array.isArray(v) || Object.keys(v).length !== keys.length || !keys.every(k => Object.hasOwn(v, k))) throw bad(at);
  return v as Row;
};
const text = (v: unknown, at: string, shape: RegExp): string => { if (typeof v !== "string" || !shape.test(v)) throw bad(at); return v; };
const whole = (v: unknown, at: string, least: number, most: number): number => { if (typeof v !== "number" || !Number.isSafeInteger(v) || v < least || v > most) throw bad(at); return v; };
const one = <T extends string>(v: unknown, at: string, of: readonly T[]): T => { if (!(of as readonly unknown[]).includes(v)) throw bad(at); return v as T; };
const list = (v: unknown, at: string, least: number, most: number): unknown[] => { if (!Array.isArray(v) || v.length < least || v.length > most) throw bad(at); return v; };
/** What is won on top of the original. Nothing is slower than standing still (-1). */
const gain = (v: unknown, at: string): number => { if (typeof v !== "number" || !Number.isFinite(v) || v <= -1 || v > 1e6) throw bad(at); return v; };
/** A judged gain is surely more than none. */
const won = (v: unknown, at: string): number => { const g = gain(v, at); if (g <= 0) throw bad(at); return g; };

export const NAME = /^[a-z][a-z0-9_.-]{0,31}$/, TARGET = /^[a-z0-9][a-z0-9_.+-]{0,31}$/, CHIP = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,63}$/, VERSION = /^[0-9][0-9A-Za-z.+_-]{0,39}$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/, SHA = /^[0-9a-f]{64}$/, TB = 2 ** 40;
/** A file of the original model, as its repository names it: never above the folder. */
const MODEL_FILE = /^(?!\/)(?!.*(?:^|\/)\.{0,2}(?:\/|$))[A-Za-z0-9 ._/+=@,()-]{1,240}$/;

/**
 * What may start a server: a compiled file of the kit, or the machine's Python on a loader of the kit or on the
 * one module that starts its engine's server (kit/step-words.ts). Never a shell, a text, another command or a path of the machine.
 */
function serveOf(v: unknown, kind: StepManifest["kind"], runtime: string, files: StepList["files"]): StepServe | null {
  if (kind === "call") { if (v !== null) throw bad("serve"); return null; }
  const o = obj(v, "serve", ["words", "asks", "host", "ready_s", "stop_s", "alone"]);
  if (typeof o.alone !== "boolean") throw bad("serve.alone");
  // Printable, with no control character: nothing in a word can draw on a terminal or end a line.
  const words = list(o.words, "serve.words", 1, 256).map(w => text(w, "serve.words", /^\P{C}{1,400}$/u));
  if (words.reduce((n, w) => n + w.length, 0) > 8192) throw bad("serve.words");
  const mine = new Map(files.filter(f => f.path.startsWith(STEP_DIR + "/")).map(f => [f.path.slice(STEP_DIR.length + 1), f.executable] as const));
  if (serveWordsProblem(words, { files: mine, runtime }) !== null) throw bad("serve.words");
  return { words, asks: one(o.asks, "serve.asks", STEP_ASKS), host: one(o.host, "serve.host", ["127.0.0.1"] as const), ready_s: whole(o.ready_s, "serve.ready_s", 1, 86_400), stop_s: whole(o.stop_s, "serve.stop_s", 60, 60), alone: o.alone };
}

/** Where a gain was measured: on a machine of RightNow's, or on one of the buyer's, whose numbers nobody else can vouch for. */
export const MEASURED = ["here", "theirs"] as const;
/** One model that a part of the kit was made from: the order's own, another one, or one that these name as their base. */
export interface MadeFrom { part: "model" | "also" | "base"; repo: string; revision: string; licence: string; text: string; holders: number }
const GUESSER = /^step\/built\/g[1-4]\.bin$/, LICENCE_TEXT = /^licence\/[a-z0-9][a-z0-9.+-]{0,63}\.txt$/;
function madeFrom(v: unknown, files: StepList["files"]): MadeFrom[] {
  return list(v, "made_from", 1, 32).map(r => {
    const x = obj(r, "made_from", ["part", "repo", "revision", "licence", "text", "holders"]), at = text(x.text, "made_from.text", LICENCE_TEXT);
    // The text it names lies in the kit, and so does the page that says what was changed.
    if (![at, "licence/changes.txt"].every(p => files.some(f => f.path === p))) throw bad("made_from.text");
    return { part: one(x.part, "made_from.part", ["model", "also", "base"] as const), repo: text(x.repo, "made_from.repo", REPO), revision: text(x.revision, "made_from.revision", /^[0-9a-f]{40}$/),
      licence: text(x.licence, "made_from.licence", /^[a-z0-9][a-z0-9.+-]{0,63}$/), text: at, holders: whole(x.holders, "made_from.holders", 0, 3) };
  });
}

/** The kit's own manifest.json, member by member, held to its signed list. */
export function readStep(dir: string, manifest: StepList): StepManifest {
  try {
    return read(dir, manifest);
  } catch (e) {
    throw forRun(e, manifest.run_id);
  }
}

function read(dir: string, manifest: StepList): StepManifest {
  for (const need of [UK_MANIFEST, STEP_CHECK]) if (!manifest.files.some(f => f.path === need)) throw bad(`the kit has no ${need}`);
  let v: unknown, own: string;
  try {
    own = readFileSync(join(dir, UK_MANIFEST), "utf8");
    v = JSON.parse(own);
  } catch {
    throw bad("not JSON");
  }
  if (!uniqueNames(own)) throw bad("a member twice");
  if ((v as Row | null)?.schema !== STEP_SCHEMA) throw bad("schema");
  const m = obj(v, "manifest", ["schema", "kind", "model", "chip", "runtime", "systems", "needs", "made_from", "inputs", "answers", "judged", "check", "serve"]);
  const model = obj(m.model, "model", ["repo", "revision", "files"]), chip = obj(m.chip, "chip", ["maker", "name", "target", "count"]);
  const runtime = obj(m.runtime, "runtime", ["name", "version", "image", "packages"]), answers = obj(m.answers, "answers", ["grade"]);
  const judged = obj(m.judged, "judged", ["word", "beside", "gain_at_least", "gain_middle", "settings_gain", "asked", "outside", "load", "measured"]), check = obj(m.check, "check", ["full_s", "quick_s", "memory_bytes", "chip_alone"]);
  const out: StepManifest = {
    kind: one(m.kind, "kind", KINDS),
    model: { repo: text(model.repo, "model.repo", REPO), revision: text(model.revision, "model.revision", /^[0-9a-f]{40}$/), files: list(model.files, "model.files", 1, 4096).map(f => {
      const x = obj(f, "model.files", ["path", "sha256", "bytes"]);
      return { path: text(x.path, "model.files", MODEL_FILE), sha256: text(x.sha256, "model.files", SHA), bytes: whole(x.bytes, "model.files", 0, TB) };
    }) },
    chip: { maker: text(chip.maker, "chip.maker", NAME), name: text(chip.name, "chip.name", CHIP), target: text(chip.target, "chip.target", TARGET), count: whole(chip.count, "chip.count", 1, 64) },
    runtime: { name: text(runtime.name, "runtime.name", NAME), version: text(runtime.version, "runtime.version", VERSION), image: runtime.image === null ? null : text(runtime.image, "runtime.image", /^\S{1,512}$/),
      packages: list(runtime.packages, "runtime.packages", 0, 64).map(p => {
        const x = obj(p, "runtime.packages", ["name", "version"]);
        return { name: text(x.name, "runtime.packages", /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/), version: text(x.version, "runtime.packages", VERSION) };
      }) },
    systems: list(m.systems, "systems", 1, 16).map(s => { const x = obj(s, "systems", ["os", "arch"]); return { os: text(x.os, "systems", NAME), arch: text(x.arch, "systems", NAME) }; }),
    needs: list(m.needs, "needs", 0, 16).map(n => text(n, "needs", /^[A-Za-z0-9_][A-Za-z0-9._+-]{0,127}$/)),
    inputs: m.inputs === null ? null : list(m.inputs, "inputs", 1, 64).map(i => {
      const x = obj(i, "inputs", ["name", "dtype", "least", "most"]), side = (v: unknown, from: number) => list(v, "inputs", 0, 8).map(n => whole(n, "inputs", from, 2 ** 31 - 1)), least = side(x.least, 0), most = side(x.most, 1);
      if (least.length !== most.length || least.some((n, at) => n > most[at]!)) throw bad("inputs");
      return { name: text(x.name, "inputs", /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/), dtype: text(x.dtype, "inputs", /^[a-z]{1,12}[0-9]{0,3}$/), least, most };
    }),
    answers: { grade: one(answers.grade, "answers.grade", GRADES) },
    judged: { word: one(judged.word, "judged.word", ["kernel_gain"] as const), beside: one(judged.beside, "judged.beside", BESIDE), gain_at_least: won(judged.gain_at_least, "judged"), gain_middle: won(judged.gain_middle, "judged"), settings_gain: judged.settings_gain === null ? null : gain(judged.settings_gain, "judged"),
      asked: whole(judged.asked, "judged", 1, 1e9), outside: whole(judged.outside, "judged", 0, 1e9), load: whole(judged.load, "judged", 1, 4096), measured: one(judged.measured, "judged.measured", MEASURED) },
    made_from: m.made_from === null ? null : madeFrom(m.made_from, manifest.files),
    check: { full_s: whole(check.full_s, "check", 1, 86_400), quick_s: whole(check.quick_s, "check", 1, 86_400), memory_bytes: check.memory_bytes === null ? null : whole(check.memory_bytes, "check", 0, 2 ** 50),
      chip_alone: check.chip_alone === null || typeof check.chip_alone === "boolean" ? check.chip_alone : (() => { throw bad("check"); })() },
    serve: null,
  };
  out.serve = serveOf(m.serve, out.kind, out.runtime.name, manifest.files);
  // A server is always measured beside a serving engine, and a library call beside the library.
  if ((out.kind === "server") !== (out.judged.beside === "engine")) throw bad("judged.beside");
  if (manifest.files.some(f => f.executable && !(out.kind === "server" && f.path.startsWith(BUILT)))) throw bad("an executable file");
  // The kit and its signed list speak of one chip and one runtime. The seal holds this too; two that differ are no kit.
  const o = manifest.order;
  if (out.chip.maker !== o.gpu_vendor || out.chip.name !== o.gpu_name || out.chip.target !== o.gpu_target || out.chip.count !== o.gpu_count) throw bad("chip");
  if (out.runtime.name !== o.engine || out.runtime.version !== o.engine_version || out.runtime.image !== (manifest.engine_image ?? null)) throw bad("runtime");
  if (out.judged.gain_middle < out.judged.gain_at_least || out.judged.outside > (out.answers.grade === "identical" ? 0 : out.judged.asked)) throw bad("judged");
  if (out.check.quick_s > out.check.full_s) throw bad("check");
  // Numbers made from a model's weights lie in a kit only beside what they were made from and under which licence.
  if ((out.made_from !== null) !== manifest.files.some(f => GUESSER.test(f.path))) throw bad("made_from");
  // A library call says what it was judged with, and brings the file that holds a buyer's own code to it.
  if ((out.kind === "call") !== (out.inputs !== null) || new Set(out.inputs?.map(i => i.name)).size !== (out.inputs?.length ?? 0)) throw bad("inputs");
  if (out.kind === "call" && !manifest.files.some(f => f.path === STEP_USE)) throw bad(`the kit has no ${STEP_USE}`);
  if (new Set(out.model.files.map(f => f.path)).size !== out.model.files.length) throw bad("model.files");
  return out;
}

/** A pull reads the kit's own file before the kit takes its name, whichever kind it is. */
export function readOwn(dir: string, manifest: AnyManifest): void {
  if (isStepList(manifest)) readStep(dir, manifest);
  else readUkKit(dir, manifest);
}

// ---- what a person reads: this CLI's own words, never the kit's.

const GRADE_WORDS: Record<StepManifest["answers"]["grade"], string> = {
  identical: "the same as the original's, bit for bit",
  as_accurate: "as close to the exact ones as the original's are",
  written: "text held to the original's own best words",
};
const BESIDE_WORDS: Record<StepManifest["judged"]["beside"], string> = { library: "your model in its own library", engine: "your model on a tuned serving engine" };

/** One size a side, or the smallest and the largest: 8x128, or 1-16 x 128. */
const sizeWords = (i: StepInput): string => i.least.length === 0 ? "one number" : i.least.map((n, at) => n === i.most[at] ? String(n) : `${n}-${i.most[at]}`).join(i.least.some((n, at) => n !== i.most[at]) ? " x " : "x");
export const inputsWords = (inputs: readonly StepInput[]): string => {
  const all = [...new Set(inputs.map(sizeWords))];
  return all.length === 1 ? `${all[0]!} (${inputs.map(i => i.name).join(", ")})` : inputs.map(i => `${i.name} ${sizeWords(i)}`).join(", ");
};
/** What the person's own Python needs to use it. The two folders are quoted as Python reads them. */
export const useLines = (dir: string, model: string): string[] =>
  [`import sys; sys.path.insert(0, ${JSON.stringify(dir)})`, "import use", `model = use.load(${JSON.stringify(model)})`, "out = model(**inputs)"];
export const OTHER_SIZES = "Any other size goes to the original model: right, and as fast as it was.";

/** How much faster a gain is, in percent, cut down and never rounded up: 1.544 on top is 154.4 percent faster. As the run's page and the run read say it, never as a number of times. */
export const pctOf = (g: number): number => Math.floor(Number((g * 1000).toFixed(6))) / 10;
export const fasterWords = (g: number): string => `${pctOf(g).toLocaleString("en-US", { maximumFractionDigits: 1 })}% faster`;
/** The judge's figures as this CLI answers them: in percent, by the name that says so, so that nobody has to know what a gain counts from. */
export const judgedOf = (j: StepManifest["judged"]) => ({
  word: j.word, beside: j.beside, gain_pct_at_least: pctOf(j.gain_at_least), gain_pct_middle: pctOf(j.gain_middle),
  gain_pct_with_settings_alone: j.settings_gain === null ? null : pctOf(j.settings_gain), asked: j.asked, outside: j.outside, load: j.load, measured: j.measured,
});
export const gradeWords = (g: StepManifest["answers"]["grade"]): string => GRADE_WORDS[g];
export const measuredWords = (j: StepManifest["judged"]): string => `at least ${fasterWords(j.gain_at_least)} than ${BESIDE_WORDS[j.beside]}`;
export const askedWords = (j: StepManifest["judged"]): string => `${j.asked} requests, ${j.outside} outside the rule for the answers, ${j.load === 1 ? "one request at a time" : `${j.load} requests at once`}`;
