import { measuredCopy, type MeasuredCopy } from "../converted-copy.ts";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { sameCard } from "./same-card.ts";
import { join } from "node:path";
import { CliError, forRun, writeLast } from "../core/errors.ts";
import { gainSentence, HOLDS_ON, HOLDS_ON_SAYS, timesAt, timesOnTop } from "../core/times.ts";
import { isStepList, laterForm, MANIFEST_STEP, newer, WORD_FORM, type AnyManifest, type StepList } from "./manifest.ts";
import { uniqueNames } from "./contract.ts";
import { serveWordsProblem } from "./step-words.ts";
import { ELSEWHERE, elsewhereData, elsewhereSays, NO_GAIN_THERE, noGainThere, takeElsewhere, type Elsewhere, type OneKind } from "./step-elsewhere.ts";
import { ENGINE_KITS, notOpen, type StepEngine } from "./step-engine.ts";
import { engineOf } from "./step-engine-form.ts";
import { jsonProblem, theirSettings } from "./step-how.ts";
import { LONG, longOf, type StepLong } from "./step-long.ts";
import { modelOf, ownModel, type StepModel } from "./step-model.ts";
import { programKit, useFromOwnPython, useLikeOwnPython } from "../own/road.ts";
import { callOf, foldSizes, inputsOf, MOST_GAIN, needsNewer, padsAway, PAPERS, papersOf, restartOf, sameInCertificate, saysMore, type Called, type JudgedIn, type Restart, type SizeData, type StepPapers } from "./step-papers.ts";
import { needsRows } from "./step-rows.ts";
import { needsSounds } from "./step-sounds.ts";
import { slowestOf, slowestSays, type Slowest } from "./step-slowest.ts";
import { heldToJudge } from "./step-tie.ts";
import { wayOf, type StepWay } from "./step-way.ts";
import { readSecond, type SecondModel } from "./step-second.ts";
import { foldSays } from "../original-settings.ts";
import { readUkKit, UK_MANIFEST } from "./uk.ts";
import { BACK } from "./way-back.ts";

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

/** RightNow's own program in a server's kit that makes the list of the model's words anew, and then becomes the server. */
export const STEP_TABLE = "run/table.py";

/** What the person's own code imports from a library call's kit. */
export const STEP_USE = "use.py";

/** Where the step lies in the kit, and in it the compiled files. */
export const STEP_DIR = "step";
const BUILT = STEP_DIR + "/built/";

/**
 * What each form of a kit has, as data: a library call that the person's own code makes, a whole server, or a kernel that
 * works inside the engine they run. Another form is one more row. `beside`: what its gain was measured against.
 * `inputs`: it says the sizes that it was judged with. `serve`: it holds the words that start a server. `inside`: it names
 * the engine that it goes into (kit/step-engine.ts). `needs`: files without which it is no such kit. `programs`: where a
 * file may be a program, or null for nowhere. `made`: a part of it may be made from a model's weights. `given`: where the
 * judge gave the kit and the original their inputs, or null where that is no question. No manifest names another place
 * yet. One that does has a member that this version does not know, so it is refused and never told this one. `program`: its
 * parts go into a program that only the person has, and its papers have a form of their own (own/road.ts programKit).
 */
const FORMS = {
  call: { beside: "library", inputs: true, serve: false, inside: false, needs: [STEP_USE], programs: null, made: true, given: "host_memory", program: false },
  server: { beside: "engine", inputs: false, serve: true, inside: false, needs: [], programs: BUILT, made: true, given: null, program: false },
  engine: { beside: "engine", inputs: false, serve: false, inside: true, needs: [], programs: null, made: false, given: null, program: false },
  pieces: { beside: "library", inputs: true, serve: false, inside: false, needs: [STEP_USE], programs: null, made: false, given: "host_memory", program: true },
} as const satisfies Record<string, { beside: "library" | "engine"; inputs: boolean; serve: boolean; inside: boolean; needs: readonly string[]; programs: string | null; made: boolean; given: "host_memory" | null; program: boolean }>;
type Form = keyof typeof FORMS;
export const KINDS = Object.keys(FORMS) as Form[];
/** What the answers are held to: the same, together as close to the exact ones as the original's are, or text as good as its own. */
export const GRADES = ["identical", "as_accurate", "written"] as const;
/** What the gain was measured beside: the plain library the model loads with, or the engine the person serves it with. */
export const BESIDE = ["library", "engine"] as const;

/** Of an answer that comes in parts: the first part, or what follows it. A gain in one of them says nothing of the whole. */
const PARTS = ["first", "between"] as const;
/** How the original ran beside the kit, as the kit names it. */
const STOCK_IS = ["as_it_comes", "best_settings"] as const;

export interface StepManifest {
  converted_copy?: MeasuredCopy;
  kind: Form;
  /** The original model's files that the check needs, each by its digest (kit/step-model.ts). */
  model: StepModel;
  chip: { maker: string; name: string; target: string; count: number };
  runtime: { name: string; version: string; image: string | null; packages: { name: string; version: string }[] };
  systems: { os: string; arch: string }[];
  /** Shared libraries that its compiled files load from the machine itself, by the name the loader asks for. */
  needs: string[];
  /** The type and the smallest and largest size of each tensor the judge asked with. null for a server. No other input was judged. */
  inputs: StepInput[] | null;
  answers: { grade: (typeof GRADES)[number]; /** An answer is a set of so many rows, each held beside the exact row that it is, wherever it stands. */ sets?: number };
  /**
   * The judge's own figures, rounded down, from its record and never from who wrote the kernel. The seal held them to it.
   * A gain is what is won ON TOP: 1.5 is 2.5 times as fast. Only timesOnTop turns one into words, and only gainOf into this CLI's answer.
   * settings_gain is what settings alone gave, or null.
   */
  judged: { word: "kernel_gain"; beside: (typeof BESIDE)[number]; gain_at_least: number; gain_middle: number; settings_gain: number | null; asked: number; outside: number; load: number; measured: (typeof MEASURED)[number];
    /** The engine it was judged beside, null for a library call. Not there: a kit from before it was said. */
    rival?: { name: string; version: string; image: string | null } | null;
    /** The part of an answer whose time the gain is in: the first one, or all that follows it. Not there: the whole answer. */
    by?: (typeof PARTS)[number];
    /** Where both had their inputs, from the kit's form (FORMS.given). */
    inputs_in: "host_memory" | null;
    /** The original ran with the settings that the person gave, and not with the best that we found (kit/step-how.ts). */
    theirs: boolean;
    /** How the original ran, where the kit says such things: as it comes, with its best settings, or null for nobody could say; and whether it lacked kernels that its library can download. Not there: a kit from before it was said. */
    stock?: { is: (typeof STOCK_IS)[number] | null; without: boolean };
    /** A second machine of ours, with another kind of processor, saw less: then the two gains above are that machine's (kit/step-elsewhere.ts). */
    elsewhere?: Elsewhere;
    /** No machine with another kind was to be had. */
    one_kind?: OneKind;
    /** How late the last answers came, on the machine that judged the kit (kit/step-slowest.ts). */
    slowest?: Slowest };
  /** This CLI held every file of the kit to its judge's certificate (kit/step-tie.ts). */
  tied: boolean;
  /** The machine it was measured on, or null: a kit from before it was said, or a machine that did not say it. */
  machine: MeasuredOn | null;
  /** Whose weights a part of it was made from. null when no part was. */
  made_from: MadeFrom[] | null;
  /** One more model that the original loads where it is at its best (kit/step-second.ts), or null. */
  second: SecondModel | null;
  /** memory_bytes: the most that one program of the check held on the chip, null when the judge's machine could not say it. chip_alone: whether the step ends when another program uses the chip, null when nobody could try. */
  check: { /** Null: this kit cannot start the original by itself. */ full_s: number | null; quick_s: number; memory_bytes: number | null; chip_alone: boolean | null;
    /** Optional inputs the check accepts. Older kits have no list. */
    takes?: string[];
    /** The model hears: the check needs recordings of the person's own (kit/step-sounds.ts). */ sounds: boolean; /** It was judged on the buyer's own requests, and its check needs them (kit/step-rows.ts). */ rows: boolean };
  /** How a server is run, null for a kit without one. */
  serve: StepServe | null;
  /** The engine of the person's that it goes into, null for a kit that goes into none. */
  engine: StepEngine | null;
  /** What it says beyond that (kit/step-papers.ts). */
  papers: StepPapers;
  /** Which part goes where in a program of the person's own. Not there: another kind of kit. */
  pieces?: Pieces;
}

/**
 * The words that start the server, as the seal held them: run as one program without a shell, with the kit's step folder,
 * a port and the model's folder filled in. It answers GET /health once it is ready, and on this machine alone.
 */
export interface StepServe extends StepWay, StepLong {
  words: string[]; host: "127.0.0.1"; ready_s: number; stop_s: number;
  /** The judge saw it listen beyond 127.0.0.1, so it starts only in a network of its own (kit/alone.py). */
  alone: boolean;
  /** The list of the model's words that the kit was measured with: made on this machine at each start, and the server starts only where it comes out the same. */
  table: { sha256: string; bytes: number } | null;
  /** Only where the kit says it (kit/step-papers.ts). */
  restart_s?: Restart;
}

/** The sizes it was judged with, side by side. A side may be empty at its least, never at its most. */
export interface StepInput extends JudgedIn { name: string; dtype: string; least: number[]; most: number[] }

/** What a kit of pieces says of its parts: how the loaded model is built, and which part goes where in it, by number alone. */
export interface Pieces { program: string; places: { at: number; piece: string }[]; setting: number | null; under: Record<string, unknown> | null }

/**
 * What the judge's machine did with fixed pieces of work: one core with the digest of 100 million bytes, in milliseconds,
 * and a launch on the GPU, plain and with its answer fetched, in microseconds. The same GPU in a machine with other
 * numbers can gain another amount.
 */
export interface MeasuredOn { processor: string; cores: number; core_ms: number; launch_us: number | null; round_us: number | null }

type Row = Record<string, unknown>;
export const bad = (what: string): CliError => new CliError("kit_manifest_invalid", `The kit's own manifest.json is not one this CLI can run (${what}).`, "refused", writeLast(MANIFEST_STEP));
/**
 * Every member named here and no other. `later`: members that kits from before them do not have. `held`: given where a kit
 * may also say what this version does not know yet. Such a member changes nothing of what the others say, so it is read
 * over and never told. These names are not: they mean something, in another place or beside another member.
 */
export const obj = (v: unknown, at: string, keys: readonly string[], later: readonly string[] = [], held?: readonly string[]): Row => {
  if (typeof v !== "object" || v === null || Array.isArray(v) || !keys.every(k => Object.hasOwn(v, k))) throw bad(at);
  const more = Object.keys(v).filter(k => !keys.includes(k) && !later.includes(k) && !(held && !held.includes(k) && WORD_FORM.test(k)));
  if (more.length > 0) throw more.every(k => WORD_FORM.test(k)) ? newer(at) : bad(at);
  return v as Row;
};
export const text = (v: unknown, at: string, shape: RegExp): string => { if (typeof v !== "string" || !shape.test(v)) throw bad(at); return v; };
export const whole = (v: unknown, at: string, least: number, most: number): number => { if (typeof v !== "number" || !Number.isSafeInteger(v) || v < least || v > most) throw bad(at); return v; };
export const one = <T extends string>(v: unknown, at: string, of: readonly T[]): T => { if (!(of as readonly unknown[]).includes(v)) throw typeof v === "string" && WORD_FORM.test(v) ? newer(at) : bad(at); return v as T; };
export const list = (v: unknown, at: string, least: number, most: number): unknown[] => { if (!Array.isArray(v) || v.length < least || v.length > most) throw bad(at); return v; };
/**
 * The gain that was seen in the middle has two names: kits write `gain_seen` from now on, and `gain_middle` before. One of
 * them stands there and never both, since a reader could then take the one and a person see the other.
 */
export const seenName = (o: object): "gain_seen" | "gain_middle" => Object.hasOwn(o, "gain_seen") ? "gain_seen" : "gain_middle";
/** What is won on top of the original. Nothing is slower than standing still (-1). */
const gain = (v: unknown, at: string): number => { if (typeof v !== "number" || !Number.isFinite(v) || v <= -1 || v > 1e6) throw bad(at); return v; };
/** A judged gain is surely more than none. */
const won = (v: unknown, at: string): number => { const g = gain(v, at); if (g <= 0) throw bad(at); return g; };

export const NAME = /^[a-z][a-z0-9_.-]{0,31}$/, TARGET = /^[a-z0-9][a-z0-9_.+-]{0,31}$/, CHIP = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,63}$/, VERSION = /^[0-9][0-9A-Za-z.+_-]{0,39}$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}\/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/, IMAGE = /^\S{1,512}$/;
export const SHA = /^[0-9a-f]{64}$/, DTYPE = /^[a-z]{1,12}[0-9]{0,3}$/, TB = 2 ** 40;
/** A file of the original model, as its repository names it: never above the folder. */
export const MODEL_FILE = /^(?!\/)(?!.*(?:^|\/)\.{0,2}(?:\/|$))[A-Za-z0-9 ._/+=@,()-]{1,240}$/;

/**
 * What may start a server: a compiled file of the kit, or the machine's Python on a loader of the kit or on the
 * one module that starts its engine's server (kit/step-words.ts). Never a shell, a text, another command or a path of the machine.
 */
function serveOf(v: unknown, kind: StepManifest["kind"], runtime: string, dir: string, files: StepList["files"], second: boolean): StepServe | null {
  if (!FORMS[kind].serve) { if (v !== null) throw bad("serve"); return null; }
  const o = obj(v, "serve", ["words", "asks", "host", "ready_s", "stop_s", "alone"], [...LONG, "path", "table", "takes", "restart_s"]);
  if (typeof o.alone !== "boolean") throw bad("serve.alone");
  // Printable, with no control character: nothing in a word can draw on a terminal or end a line.
  const words = list(o.words, "serve.words", 1, 256).map(w => text(w, "serve.words", /^\P{C}{1,400}$/u));
  if (words.reduce((n, w) => n + w.length, 0) > 8192) throw bad("serve.words");
  const mine = new Map(files.filter(f => f.path.startsWith(STEP_DIR + "/")).map(f => [f.path.slice(STEP_DIR.length + 1), f.executable] as const));
  if (serveWordsProblem(words, { files: mine, runtime, second }) !== null) throw bad("serve.words");
  // A build that makes the list brings its own program for that in every server's kit, and then says which list it measured with, or that there was none. A kit without that program can name no list.
  if (o.table === undefined && files.some(f => f.path === STEP_TABLE)) throw bad("serve.table");
  const t = o.table == null ? null : obj(o.table, "serve.table", ["sha256", "bytes"]), table = t && { sha256: text(t.sha256, "serve.table", SHA), bytes: whole(t.bytes, "serve.table", 1, 2 ** 28) }, named = words.filter(w => w.includes("{table}"));
  // Its place stands in the words exactly where there is one: a word of its own, or what a flag is set to.
  if (named.length > 0 !== (table !== null) || !named.every(w => /^(?:--?[A-Za-z][A-Za-z0-9_-]*=)?\{table\}$/.test(w)) || (table && !files.some(f => f.path === STEP_TABLE))) throw bad("serve.table");
  const way = wayOf(o, runtime, dir, files);
  // The list is what a text becomes numbers with, so a server without one reads none.
  if (way.takes.length > 0 && table === null) throw bad("serve.takes");
  return { words, ...way, host: one(o.host, "serve.host", ["127.0.0.1"] as const), ready_s: whole(o.ready_s, "serve.ready_s", 1, 86_400), stop_s: whole(o.stop_s, "serve.stop_s", 60, 60), alone: o.alone, ...longOf(o), table, ...(o.restart_s !== undefined && { restart_s: restartOf(o.restart_s) }) };
}

/** Where a gain was measured: on a machine of RightNow's, or on one of the buyer's, whose numbers nobody else can vouch for. */
export const MEASURED = ["here", "theirs"] as const;
/** One model that a part of the kit was made from: the order's own, another one, or one that these name as their base. */
export interface MadeFrom { part: "model" | "also" | "base"; repo: string; revision: string; licence: string; text: string; holders: number }
const GUESSER = /^step\/built\/g[1-4]\.bin$/, LICENCE_TEXT = /^licence\/[a-z0-9][a-z0-9.+-]{0,63}\.txt$/;
function madeFrom(v: unknown, files: StepList["files"]): MadeFrom[] {
  const from = list(v, "made_from", 1, 32).map(r => {
    const x = obj(r, "made_from", ["part", "repo", "revision", "licence", "text", "holders"]), at = text(x.text, "made_from.text", LICENCE_TEXT);
    // The text it names lies in the kit, and so does the page that says what was changed.
    if (![at, "licence/changes.txt"].every(p => files.some(f => f.path === p))) throw bad("made_from.text");
    return { part: one(x.part, "made_from.part", ["model", "also", "base"] as const), repo: text(x.repo, "made_from.repo", REPO), revision: text(x.revision, "made_from.revision", /^[0-9a-f]{40}$/),
      licence: text(x.licence, "made_from.licence", /^[a-z0-9][a-z0-9.+-]{0,63}$/), text: at, holders: whole(x.holders, "made_from.holders", 0, 3) };
  });
  // Always a public one, that anybody can look up. A company's own model stands in no such row, in its own kit neither.
  if (from.some(f => ownModel(f) || /^0+$/.test(f.revision))) throw bad("made_from");
  return from;
}

/**
 * The processor by its kind and up to two numbers, never a name with words in it: no sentence fits in there. A measured
 * time has at most three decimals.
 */
export function machineOf(v: unknown): MeasuredOn | null {
  if (v == null) return null;
  const x = obj(v, "machine", ["processor", "cores", "core_ms", "launch_us", "round_us"]);
  const time = (t: unknown): number => { if (typeof t !== "number" || !(t >= 0.001 && t < 1e7) || Math.round(t * 1000) / 1000 !== t) throw bad("machine"); return t; };
  return { processor: text(x.processor, "machine", /^[A-Za-z0-9]{2,12}(?:-[0-9]{1,6}){0,2}$/), cores: whole(x.cores, "machine", 1, 65_535), core_ms: time(x.core_ms),
    launch_us: x.launch_us === null ? null : time(x.launch_us), round_us: x.round_us === null ? null : time(x.round_us) };
}

/** What the kit was judged beside, in the forms of its runtime. A library call has no such engine, and every other kit has one. */
function rivalOf(v: unknown, beside: StepManifest["judged"]["beside"]): { name: string; version: string; image: string | null } | null {
  if ((v === null) !== (beside === "library")) throw bad("judged.rival");
  if (v === null) return null;
  const o = obj(v, "judged.rival", ["name", "version", "image"]);
  return { name: text(o.name, "judged.rival", NAME), version: text(o.version, "judged.rival", VERSION), image: o.image === null ? null : text(o.image, "judged.rival", IMAGE) };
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
  needsNewer(Object(v));
  const schema = (v as Row | null)?.schema;
  if (schema !== STEP_SCHEMA) throw laterForm(schema, STEP_SCHEMA) ? newer("schema") : bad("schema");
  const kind = one((v as Row).kind, "kind", KINDS), form = FORMS[kind];
  if (form.inside && !ENGINE_KITS.open) throw notOpen();
  const program = programKit(), theirs = form.program ? program : null;
  if (form.program && theirs === null) throw newer("kind");
  if (!form.program) program?.notTheirs(v);
  const m = theirs ? theirs.membersOf(v) : obj(v, "manifest", ["schema", "kind", "model", "chip", "runtime", "systems", "needs", "made_from", "inputs", "answers", "judged", "check", "serve", ...(form.inside ? ["engine"] : [])], ["guesser", "second", "machine", "number", "cli_from", "converted_copy", ...ELSEWHERE, ...PAPERS], ["inputs_in", "engine"]);
  const chip = obj(m.chip, "chip", ["maker", "name", "target", "count"]);
  const runtime = obj(m.runtime, "runtime", ["name", "version", "image", "packages"]), answers = obj(m.answers, "answers", ["grade"], ["sets"]);
  const seen = seenName(Object(m.judged)), judged = obj(m.judged, "judged", ["word", "beside", "gain_at_least", seen, "settings_gain", "asked", "outside", "load", "measured"], ["rival", "by", "stock_is", "stock_without", "slowest"], ["inputs_in", "gain_seen", "gain_middle"]), check = obj(m.check, "check", ["full_s", "quick_s", "chip_alone"], ["memory_bytes", "takes"]);
  const takes = check.takes === undefined ? undefined : list(check.takes, "check.takes", 0, 32)
    .map(v => text(v, "check.takes", /^(?:--)?[a-z][a-z0-9_-]{0,39}$/).replace(/^--/, ""));
  if (takes && new Set(takes).size !== takes.length) throw bad("check.takes");
  const inputs = m.inputs === null ? null : inputsOf(m.inputs);
  if (form.inputs !== (inputs !== null)) throw bad("inputs");
  const converted_copy = measuredCopy(m.converted_copy);
  const out: StepManifest = {
    ...(converted_copy && { converted_copy }),
    kind,
    model: theirs ? theirs.modelOfProgram(m.model) : modelOf(m.model, manifest.files),
    chip: { maker: text(chip.maker, "chip.maker", NAME), name: text(chip.name, "chip.name", CHIP), target: text(chip.target, "chip.target", TARGET), count: whole(chip.count, "chip.count", 1, 64) },
    runtime: { name: text(runtime.name, "runtime.name", NAME), version: text(runtime.version, "runtime.version", VERSION), image: runtime.image === null ? null : text(runtime.image, "runtime.image", IMAGE),
      packages: list(runtime.packages, "runtime.packages", 0, 64).map(p => {
        const x = obj(p, "runtime.packages", ["name", "version"]);
        return { name: text(x.name, "runtime.packages", /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/), version: text(x.version, "runtime.packages", VERSION) };
      }) },
    systems: list(m.systems, "systems", 1, 16).map(s => { const x = obj(s, "systems", ["os", "arch"]); return { os: text(x.os, "systems", NAME), arch: text(x.arch, "systems", NAME) }; }),
    needs: list(m.needs, "needs", 0, 16).map(n => text(n, "needs", /^[A-Za-z0-9_][A-Za-z0-9._+-]{0,127}$/)),
    inputs,
    answers: { grade: one(answers.grade, "answers.grade", GRADES), ...(answers.sets !== undefined && { sets: whole(answers.sets, "answers.sets", 2, 1024) }) },
    judged: { word: one(judged.word, "judged.word", ["kernel_gain"] as const), beside: one(judged.beside, "judged.beside", BESIDE), gain_at_least: won(judged.gain_at_least, "judged"), gain_middle: won(judged[seen], "judged"), settings_gain: judged.settings_gain === null ? null : gain(judged.settings_gain, "judged"),
      asked: whole(judged.asked, "judged", 1, 1e9), outside: whole(judged.outside, "judged", 0, 1e9), load: whole(judged.load, "judged", 1, 4096), measured: one(judged.measured, "judged.measured", MEASURED), ...(judged.rival !== undefined && { rival: rivalOf(judged.rival, form.beside) }), ...(Object.hasOwn(judged, "by") && { by: one(judged.by, "judged.by", PARTS) }), inputs_in: form.given, theirs: false, ...(judged.slowest !== undefined && { slowest: slowestOf(judged.slowest) }) },
    tied: false,
    machine: machineOf(m.machine),
    made_from: m.made_from === null ? null : madeFrom(m.made_from, manifest.files),
    check: { full_s: check.full_s === null ? null : whole(check.full_s, "check", 1, 86_400), quick_s: whole(check.quick_s, "check", 1, 86_400), memory_bytes: check.memory_bytes == null ? null : whole(check.memory_bytes, "check", 0, 2 ** 50),
      chip_alone: check.chip_alone === null || typeof check.chip_alone === "boolean" ? check.chip_alone : (() => { throw bad("check"); })(), ...(takes && { takes }), sounds: false, rows: false },
    serve: null, engine: null, second: readSecond(m.second) ?? null, papers: papersOf(m, inputs, () => padsAway(dir, manifest.files, inputs)),
  };
  if (m.second != null && out.second === null) throw bad("second");
  out.serve = serveOf(m.serve, out.kind, out.runtime.name, dir, manifest.files, out.second !== null);
  if (form.inside) out.engine = engineOf(m.engine, out, dir, manifest.files);
  // A server and a kernel in the person's engine are always measured beside a serving engine, and a library call beside the library.
  if (out.judged.beside !== form.beside) throw bad("judged.beside");
  // A library call gives its answer in one piece, so it has no first part.
  if (out.judged.by !== undefined && form.beside === "library") throw bad("judged.by");
  if (manifest.files.some(f => f.executable && !(form.programs !== null && f.path.startsWith(form.programs)))) throw bad("an executable file");
  // The kit and its signed list speak of one chip and one runtime. The seal holds this too; two that differ are no kit.
  const o = manifest.order;
  if (out.chip.maker !== o.gpu_vendor || !sameCard(out.chip.name, o.gpu_name, out.chip.maker) || out.chip.target !== o.gpu_target || out.chip.count !== o.gpu_count) throw bad("chip");
  if (out.runtime.name !== o.engine || out.runtime.version !== o.engine_version || out.runtime.image !== (manifest.engine_image ?? null)) throw bad("runtime");
  // The same answer bit for bit has its rows in the same places.
  if (out.answers.sets !== undefined && out.answers.grade !== "as_accurate") throw bad("answers.sets");
  if (out.judged.gain_middle < out.judged.gain_at_least || out.judged.outside > (out.answers.grade === "identical" ? 0 : out.judged.asked)) throw bad("judged");
  // A kit of pieces may name a longer time for the first look than for the whole test.
  if (!theirs && out.check.full_s !== null && out.check.quick_s > out.check.full_s) throw bad("check");
  // Numbers made from a model's weights lie in a kit only beside what they were made from and under which licence.
  if (!form.made && out.made_from !== null) throw bad("made_from");
  if ((out.made_from !== null) !== manifest.files.some(f => GUESSER.test(f.path))) throw bad("made_from");
  if (m.guesser !== undefined && m.guesser !== (out.made_from !== null)) throw bad("guesser");
  for (const need of [...form.needs, ...(theirs?.NEEDS ?? [])]) if (!manifest.files.some(f => f.path === need)) throw bad(`the kit has no ${need}`);
  const no = jsonProblem(dir, manifest.files, out.check.full_s !== null);
  if (no !== null) throw bad(no);
  out.check.sounds = needsSounds(dir, manifest.files);
  out.check.rows = needsRows(dir, manifest.files);
  out.judged.theirs = theirSettings(dir, manifest.files);
  sameInCertificate(dir, manifest.files, m);
  const ran = Object.hasOwn(judged, "stock_is") ? one(judged.stock_is, "judged.stock_is", STOCK_IS) : null, without = Object.hasOwn(judged, "stock_without") && one(judged.stock_without, "judged.stock_without", ["downloaded_kernels"] as const) !== null;
  if (saysMore(dir, manifest.files, [m, judged, Object(m.serve), ...(Array.isArray(m.inputs) ? m.inputs : [])])) {
    out.judged.stock = { is: ran, without };
    if ([out.judged.gain_at_least, out.judged.gain_middle, out.judged.settings_gain ?? 0].some(g => g > MOST_GAIN)) throw bad("judged");
  }
  out.tied = heldToJudge(dir, manifest.files, m, out.judged.measured);
  takeElsewhere(out, m);
  if (theirs) out.pieces = theirs.piecesOf(dir, manifest.files, m, out);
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
  // Of the answers together, never of a single one.
  as_accurate: "together as close to exact arithmetic as the original's own",
  written: "together as near to exact arithmetic as the original's own",
};
const BESIDE_WORDS: Record<StepManifest["judged"]["beside"], string> = { library: "your model in its own library", engine: "your model on a serving engine" };

/** One size a side, or the smallest and the largest, and the type of its numbers: 8x128 int64, or 1-16 x 128 int64. */
const sizeWords = (i: StepInput): string => i.least.length === 0 ? `one ${i.dtype} number` : `${i.least.map((n, at) => n === i.most[at] ? String(n) : `${n}-${i.most[at]}`).join(i.least.some((n, at) => n !== i.most[at]) ? " x " : "x")} ${i.dtype}`;
export const inputsWords = (inputs: readonly StepInput[]): string => {
  const all = [...new Set(inputs.map(sizeWords))];
  return all.length === 1 ? `${all[0]!} (${inputs.map(i => i.name).join(", ")})` : inputs.map(i => `${i.name} ${sizeWords(i)}`).join(", ");
};
/**
 * Where the lines for the person's own program run, as members of the answer. `use_python`: in the one that rightnow connect
 * made here, by its full path, for nobody can guess it. `use_needs`: the check ran in that one, and another Python is found now,
 * since a person can take ours away, so what a Python needs is named. Neither: in their own.
 */
export interface UseIn { use_python?: string; use_needs?: string }
/**
 * Each kit's one file is loaded by its own path and under a name of its own. By "import use" Python would hand a second kit in the same
 * program the first one's, and with it the wrong model's answers. So no folder of a kit is searched for modules either.
 */
function kitName(dir: string, called?: readonly Called[]): string {
  let name = "_rn_" + createHash("sha256").update(dir).digest("hex").slice(0, 12);
  while (called?.some(c => c.name.startsWith(name))) name += "_";
  return name;
}
export const loadLines = (dir: string, name = kitName(dir)): string[] => [
  `def ${name}_module():`,
  "    import sys",
  `    from importlib import util as ${name}_util`,
  `    path = ${name}_os.path.realpath(${JSON.stringify(`${dir}/use.py`)})`,
  `    key = "_rightnow_kit_" + ${name}_os.fsencode(${name}_os.path.normcase(path)).hex()`,
  "    if key in sys.modules:",
  "        return sys.modules[key]",
  `    ${name}_spec = ${name}_util.spec_from_file_location(key, path)`,
  `    ${name}_use = ${name}_util.module_from_spec(${name}_spec)`,
  `    sys.modules[key] = ${name}_use`,
  "    try:",
  `        ${name}_spec.loader.exec_module(${name}_use)`,
  "    except BaseException:",
  "        sys.modules.pop(key, None)",
  "        raise",
  `    return ${name}_use`];
/** How a kit is called: by the inputs of a recorded call, by whatever theirs takes (undefined), or as the library's own model writes text. */
export type Calls = readonly Called[] | "writes" | undefined;
/** The file that a kit which writes text has, and no other. */
export const DECODES = "recipe/decode.py";
export const callsOf = (kit: { manifest: { files: readonly { path: string }[] }; step: { papers: Pick<StepPapers, "called"> } }): Calls => kit.manifest.files.some(f => f.path === DECODES) ? "writes" : kit.step.papers.called;
/** A folder or a package in a comment of these lines. What could end the comment or hide in it is quoted, so it stays one line of a comment whatever the name holds. */
const inComment = (name: string): string => /[\p{C}\p{Zl}\p{Zp}]/u.test(name)
  ? JSON.stringify(name).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, sign => sign.split("").map(unit => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0")).join("")) : name;
/** Keep every input intact, including positional arguments and names used by the loader itself. */
export function useLines(dir: string, model: string, at: UseIn = {}, calls?: Calls): string[] {
  const called = calls === "writes" ? undefined : calls, name = kitName(dir, called), original = called?.some(c => c.name === "load_original") ? name + "_original" : "load_original";
  return [...(at.use_python !== undefined ? [`# in this Python: ${inComment(at.use_python)}`] : at.use_needs !== undefined ? [`# in a Python that has ${inComment(at.use_needs)}`] : []),
    "# Use these lines even if the kit page says import use.",
    `import os as ${name}_os`,
    ...loadLines(dir, name),
    `if ${name}_os.environ.get("RIGHTNOW_KIT") == "off":`,
    `    ${name} = ${original}()  # Keep your existing model loader here`,
    "else:",
    `    ${name} = ${name}_module().load(${JSON.stringify(model)})`,
    ...(calls === "writes" ? [`# This kit writes text. Call ${name}.generate(...) exactly as ${inComment(`${dir}/README.md`)} shows it.`,
      "# It gives one tensor, as the library's own generate does."]
      : ["# The kit returns a plain tuple even when the original gives named fields.",
        `# Its first value is ${name}_out[0].`,
        `${name}_out = ${name}(${callOf(called)})`])];
}
export const useHead = (at: UseIn): string => at.use_python !== undefined ? useFromOwnPython() : at.use_needs !== undefined ? useLikeOwnPython() : "Use it from your own program, in the Python that its check ran in:";
export const OTHER_SIZES = "Any other type or size goes to the original: right, no faster.";

/** A measured request takes all of its inputs together. The bounds over several requests are never a size. */
export function takesSizes({ sizes, sizes_say }: SizeData, inputs?: StepInput[] | null) {
  if (!sizes && sizes_say) return { lines: [sizes_say], fast_for: sizes_say };
  const rows = sizes ? sizes.flatMap(s => s.inputs ? [inputsWords(s.inputs)] : []) : inputs ? [inputsWords(inputs)] : [];
  const after = [...(sizes_say ? [sizes_say] : []), OTHER_SIZES];
  const fast = rows.length ? [`Fast for ${rows.join(" or ")}.`] : [];
  return { lines: [...(sizes ? foldSizes(rows, inputs ? 62 : 80) : rows), ...after], fast_for: [...fast, ...after].join(" ") };
}

export const BEFORE_USE = "The kit uses the weights of the model files it was made for. If your program changes them in memory, for example by merging an adapter, the kit doesn't see that. Let your own model answer those calls. If your own model cuts or pads its answers by the length of the input, let it answer itself.";
const CHECK_WEIGHTS = "Before proposing a change, look in the program for changes to the weights in memory. Ask the person where you can't tell.";

/** The same for a person, and the way back with it. The kit's check ran in one Python: another one may lack what it needs. */
export const useText = (dir: string, model: string, at: UseIn = {}, called?: Calls, sizes: SizeData | null = {}): string[] =>
  [BEFORE_USE, useHead(at), ...useLines(dir, model, at, called).map(l => `  ${l}`), ...(sizes ? takesSizes(sizes).lines : []), BACK.call];

/** Beside the same lines before the kit's own check passed here: whoever plans the change can read them, and nobody makes it yet. */
export const AFTER_CHECK = `These are the lines for the person's own program, even where the kit page says import use. Show them with data.after_check.before_use. ${CHECK_WEIGHTS} Make it only once the kit's check passed on this machine. The answer then has them as data.use, for the right Python.`;

/** The same on a computer that cannot run the kit, where the developer often sits. The folder is the other machine's, so no path of this one stands in a line. */
export const KIT_THERE = "<kit folder on that machine>";
export const AFTER_CHECK_THERE = `These are the lines for the person's own program on the machine with the GPU, even where the kit page says import use. Show them with data.after_check.before_use. ${CHECK_WEIGHTS} Make it only once the kit's check passed on that machine. There, rightnow kit check gives them as data.use, with that machine's folders and the right Python.`;

/**
 * Said with those lines, for a coding agent alone. They are a change in the person's own code: the agent shows it, the
 * person's own test tries it, and the person decides. A kit is never put into a program by this CLI or by an agent alone.
 */
export const USE_STEP = `${CHECK_WEIGHTS} Show them data.before_use and keep those calls on their own model. Where data.uses_gpus is present, put data.uses_gpus.in_front before the program's start line. Show the person data.use as an ordinary change in their own program, as a diff, with data.way_back beside it. Keep their existing model loader in the off branch. With their yes, make the change and run the same ten calls again that were timed before the run, or their own test where there were none. Say both times and how many answers agree. Whether it stays is their decision. For this, start or stop no server, move no traffic and change nothing in their Python.`;
/** The same for a program: the lines, the Python they are for, what to do with them and the way back. */
export const useData = (dir: string, model: string, at: UseIn = {}, called?: Calls) => ({ before_use: BEFORE_USE, use: useLines(dir, model, at, called), ...at, use_step: USE_STEP, way_back: BACK.call });

/** A gain in percent, cut down and never rounded up: 1.544 on top is 154.4 percent. For a program alone: a person reads so many times as fast (core/times.ts). */
export const pctOf = (g: number): number => Math.floor(Number((g * 1000).toFixed(6))) / 10;
/** Both figures of one gain, each by the name that says what it counts from. */
export const gainOf = <K extends "at_least" | "middle" | "with_settings_alone">(name: K, g: number | null): Record<`gain_pct_${K}` | `times_${K}`, number | null> =>
  ({ [`gain_pct_${name}`]: g === null ? null : pctOf(g), [`times_${name}`]: g === null ? null : timesOnTop(g) }) as Record<`gain_pct_${K}` | `times_${K}`, number | null>;
/** The judge's figures as this CLI answers them: in percent, by the name that says so, so that nobody has to know what a gain counts from. */
/** True of a kit that was judged beside the model's own library, unless it can say so itself and does not. It stands once beside a gain, never in place of what the gain is beside. */
const without = (j: StepManifest["judged"]): boolean => j.stock ? j.stock.without : j.beside === "library";
/** What was different for the original, and what that means for the figure. */
const WITHOUT = ["The original did not use the ready-made kernels that its library can download.", "With them it may be faster, and the gain smaller."];
/** True of a kit that was judged beside the library on a computer of the person's own: its gain says which computers it holds on. */
const onTheirs = (j: StepManifest["judged"]): boolean => j.beside === "library" && j.measured === "theirs";
export const judgedOf = (j: StepManifest["judged"], kind: StepManifest["kind"]) => ({
  word: j.word, beside: j.beside, says: `${judgeSays(j)}${onTheirs(j) ? `. ${HOLDS_ON_SAYS}` : ""}`, ...(onTheirs(j) && { holds_on: HOLDS_ON }), ...gainOf("at_least", j.gain_at_least), ...gainOf("middle", j.gain_middle),
  ...gainOf("with_settings_alone", j.elsewhere ? null : j.settings_gain), asked: j.asked, outside: j.outside, load: j.load, measured: j.measured, ...(j.rival !== undefined && { rival: j.rival }), ...(j.by && { gain_in: GAIN_IN[j.by] }), ...(j.theirs && { rival_settings: "yours" }), ...(j.inputs_in && { inputs_in: j.inputs_in }), ...(j.stock?.is && { original_ran: j.stock.is }), ...(without(j) && { original_without: "downloadable_kernels" }), ...elsewhereData(j),
  ...(j.slowest && { slowest: { ...j.slowest, says: slowestSays({ kind, judged: j }).join(" ") } }),
});
/** For a program that reads the result: it stands beside the figure only where that is not the whole answer's. */
export const GAIN_IN: Record<(typeof PARTS)[number], string> = { first: "first_part_of_an_answer", between: "after_the_first_part_of_an_answer" };
export const gradeWords = (g: StepManifest["answers"]["grade"]): string => GRADE_WORDS[g];
/** For a model whose answer is a set of rows: what that means for whoever reads it by its places. Null for every other. */
export const setWords = (a: StepManifest["answers"]): string | null => a.sets === undefined ? null : `an answer is a set of ${a.sets} rows, and two of them may change places`;
const BEST = "with its best settings", PLAIN = "as it comes";
/**
 * How the original ran that a gain stands beside. A gain is the smaller of two where settings alone made the original
 * faster too: then the original had its best ones. "unsaid": the kit can say it and does not, so nothing is claimed.
 */
const ranAs = (j: StepManifest["judged"], settings: number | null): "best" | "yours" | "plain" | "unsaid" => j.stock && settings !== null ? "best" : j.theirs ? "yours"
  : !j.stock || j.stock.is === "best_settings" ? "best" : j.stock.is ? "plain" : "unsaid";
const howIt = (j: StepManifest["judged"], settings: number | null): string[] => !j.stock && j.beside === "library" ? (settings === null ? [] : [BEST]) : ({ best: [BEST], plain: [PLAIN], yours: [], unsaid: [] })[ranAs(j, settings)];
const besideWords = (j: StepManifest["judged"], ran = ranAs(j, j.settings_gain)): string => ran === "yours" ? (j.beside === "library" ? "your model in its own library, loaded as you load it" : "your model on your engine as you start it")
  : j.beside === "library" ? BESIDE_WORDS.library : ran === "best" ? "your model on a tuned serving engine" : [BESIDE_WORDS.engine, ...howIt(j, j.settings_gain)].join(" ");
/** Whether the original had its best settings where the kit was judged. */
export const atItsBest = (j: StepManifest["judged"]): boolean => ranAs(j, j.settings_gain) === "best";
/** What a gain stands beside, after the figure. `settings`: what settings alone gave the original, where they gave something. */
export const besideShort = (j: StepManifest["judged"], settings: number | null): string => (j.beside === "library" ? ["the original", ...howIt(j, settings)].join(" ") : ranAs(j, settings) === "yours" ? "your engine as you start it"
  : !j.rival && ranAs(j, settings) === "best" ? "a tuned serving engine" : [j.rival ? `${j.rival.name} ${j.rival.version}` : "a serving engine", ...howIt(j, settings)].join(" "));
/** Whether settings made the original faster where a gain was measured, and it had its best ones there: then the gain comes on top of theirs. */
export const hadItsBest = (j: StepManifest["judged"], settings: number | null): boolean => settings !== null && ranAs(j, settings) === "best";
/** The original without any of those settings. */
export const asItComes = (j: StepManifest["judged"]): string => `${j.beside === "library" ? "the original" : j.rival ? `${j.rival.name} ${j.rival.version}` : "a serving engine"} ${PLAIN}`;
/** What else is true of the two that a gain was measured between, a line for each. It stands once beside a gain. */
export const underGain = (j: StepManifest["judged"]): string[] => [...(j.inputs_in ? [GIVEN[j.inputs_in]] : []), ...(onTheirs(j) ? [HOLDS_ON_SAYS] : []), ...(without(j) ? WITHOUT : []), ...(j.inputs_in ? [GIVEN_LESS] : [])];
const GIVEN = { host_memory: "with the inputs in the computer's memory, for both" } as const, GIVEN_LESS = "A program that keeps its inputs on the GPU gains less.";
const ofLibrary = (j: StepManifest["judged"]): string[] => [...(j.beside === "library" ? howIt(j, j.settings_gain) : []), ...underGain(j)];
/** What was measured, a line for each entry. A gain in one part of an answer is never told as one of the whole answer. */
export const measuredWords = (j: StepManifest["judged"]): string[] => [...(j.by === undefined || noGainThere(j) ? [] : [PART_WORDS[j.by]]), ...judgeWords(j), `beside ${besideWords(j)}`, ...ofLibrary(j), ...(j.by === undefined ? [] : [ONLY_PART]), ...foldSays([elsewhereSays(j)].filter(s => s !== null))];
/** The judge's own gain, a line for each entry. Where a second machine was sure of none, that is said first, and then what was seen there. */
export const judgeWords = (j: StepManifest["judged"]): string[] => noGainThere(j) ? [NO_GAIN_THERE, ...partWords(j), `what we saw there: ${gainWords(j, j.gain_middle, false)}`] : [gainWords(j, j.gain_at_least)];
/** The same as a sentence, for an agent to say word for word. */
const judgeSays = (j: StepManifest["judged"]): string => { const more = elsewhereSays(j), seen = noGainThere(j) ? gainSays(j, j.gain_middle, false) : null;
  return `${seen === null ? gainSays(j, j.gain_at_least) : `${NO_GAIN_THERE[0]!.toUpperCase()}${NO_GAIN_THERE.slice(1)}. What we saw there: ${seen[0]!.toLowerCase()}${seen.slice(1)}`}${more === null ? "" : `. ${more}`}`; };
/** One gain of this kit with the load it was measured at. The kit's check asks at the judge's own load, so both gains have it. `sure`: the least, not the middle of a few requests. */
export const gainWords = (j: StepManifest["judged"], g: number, sure = true): string => `${sure ? "at least" : "about"} ${timesAt(timesOnTop(g), j.load, j.beside)}`;
/** The same as a sentence of its own, for an agent to say word for word: no row under it says what it stands beside, so it does itself. `beside`: the person's own server, where a look was held to that. */
export const gainSays = (j: StepManifest["judged"], g: number, sure = true, beside?: string, /** What settings alone gave the original where this gain was measured: then it had its best ones. */ settings = j.settings_gain): string => (j.by === undefined ? gainSentence(timesOnTop(g), j.load, sure, j.beside)
  : `${PART_WORDS[j.by][0]!.toUpperCase()}${PART_WORDS[j.by].slice(1)} ${gainWords(j, g, sure)}`) + `, beside ${beside ?? [besideWords(j), ...(j.beside === "library" ? howIt(j, settings) : [])].join(" ")}`;
const PART_WORDS: Record<(typeof PARTS)[number], string> = { first: "the first part of an answer comes", between: "what follows the first part of an answer comes" };
const ONLY_PART = "What was judged is that time alone, not the whole answer";
/** Beneath a gain that was measured here: which time it is in, where that is not the whole answer. */
export const partWords = (j: StepManifest["judged"]): string[] => j.by === undefined ? [] : [{ first: "in the time to the first part of an answer", between: "in the time of what follows the first part of an answer" }[j.by]];
/** Beside which engine, and who set it up. Nothing for a library call, or for a kit from before it was said. */
export const rivalWords = (j: StepManifest["judged"]): string[] => j.rival ? [`beside ${j.rival.name} ${j.rival.version}`, ...{ best: ["with the best settings that we found for it"], yours: ["as you start it, with your own settings"], plain: [PLAIN], unsaid: [] }[ranAs(j, j.settings_gain)]] : [];
/** Said where a kit has no start of the original: one line, and nothing is started. */
export const NO_ORIGINAL = "This kit cannot start the original by itself, so this version of rightnow has nothing to hold it to here.";
export const askedWords = (j: StepManifest["judged"]): string => `${j.asked} requests, ${j.outside} outside the rule for the answers`;
