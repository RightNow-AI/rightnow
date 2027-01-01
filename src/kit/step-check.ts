import { spawn } from "node:child_process";
import { closeSync, constants, copyFileSync, existsSync, fstatSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CliError, forRun, writeLast } from "../core/errors.ts";
import { hfLine } from "../core/packages.ts";
import { beside as above, liveLine } from "../core/live.ts";
import { commandLine, event, fmt, lineShell, shellQuote, type Io, type LineShell } from "../core/output.ts";
import { HF_ELSEWHERE, hfHelp, hfStart, pythonOf, type HfStart } from "../hf-line.ts";
import { uniqueNames } from "./contract.ts";
import { DETACH_OUT, DETACH_RECORD, detachedAlive, gpuProgram, gpuStep, lockAt, LOCK, machineFolders, machineWork, readDetached, STEP_ENV, windowsMeasurement, type StepKit } from "./local.ts";
import { STEP_MARK, stepMark, StepProcesses } from "./started.ts";
import type { Plain } from "./plain.ts";
import { replaceKitFile } from "./record.ts";
import { isOwnPython, programOf } from "../own/road.ts";
import { nameOf, systemWord } from "../own/able.ts";
import { personalTerminal } from "../profiles/profiles.ts";
import { confirmFiles, digest, layOut, namesHere, type Piece } from "./step-lay.ts";
import { madeHere, ownModel, READ_PROGRAM } from "./step-model.ts";
import { gainOf, inputsWords, seenName, STEP_CHECK, type StepManifest } from "./step.ts";
import { callWords, replayCall, sizeWords } from "./step-papers.ts";
import { checkLimitS, checkTime, clock, longerThanTold, PAST, timeData, timeWords, type CheckTime } from "./step-time.ts";
import { ensureVerifyWork, verifyWork, verifyWorkPrivate } from "./uk.ts";

/**
 * A step kit's own check on this machine: `check.py`, the one program of the kit that this CLI starts. It times the
 * original and the step beside each other, compares their answers and writes one closed answer (rightnow-step-check.v1).
 * It is started only once the kit's files, the machine, its GPUs and every file of the model are what the kit names, and
 * it sends nothing. Its own output goes to a log that this CLI neither prints nor hands on: a person or an agent reads
 * this CLI's words over closed words and numbers.
 */
export const CHECK_SCHEMA = "rightnow-step-check.v1";

// Only these optional inputs pass from a person to the check. The kit can narrow this set.
// It never supplies argv, changes the check mode, or controls a CLI check or reporting choice.
const INPUT_FLAGS = {
  second: "--second", sounds: "--sounds", requests: "--requests", rows: "--requests",
  line: "--line", beside: "--beside", key: "--key-from",
} as const;
type CheckInput = keyof typeof INPUT_FLAGS;
const inputName = (n: CheckInput) => n === "rows" ? "--requests FILE" : n === "requests" ? "--requests DIR" : INPUT_FLAGS[n];

/** Report only CLI spellings. In particular --rows and --key belong to the child alone.
 * A flag the CLI itself refused can never become a new option through the signed list. */
export function checkInputs(kit: StepKit, inputs: Partial<Record<CheckInput, boolean>> | CliError): void {
  const takes = kit.step.check.takes;
  if (!takes) return;
  const names = Object.keys(INPUT_FLAGS) as CheckInput[];
  let message: string;
  if (inputs instanceof CliError) message = inputs.message;
  else {
    const refused = names.find(n => inputs[n] && !takes.includes(n));
    if (!refused) return;
    message = `This kit's check does not take ${inputName(refused)}.`;
  }
  const known = names.filter(n => takes.includes(n));
  // A kit may name an input that this version does not know. Then nothing is said of what it takes.
  const hint = known.length ? `This kit's check takes ${known.map(inputName).join(", ")}.` : takes.length ? "Leave that input out." : "This kit's check takes no optional inputs.";
  throw new CliError("usage", message, "usage", `Nothing was started. ${hint}`, { data: { takes: [...new Set(known.map(n => INPUT_FLAGS[n]))] } });
}

const RESULT = "step-check.json", LOOK = "step-look.json", LOG = "step-check.log", REFUSED = "step-refused.json";
/** A look beside the server that the person runs already (kit/beside.ts), under names of its own: it never stands for the look beside the original. */
const BESIDE = "step-beside.json";
export const BESIDE_ON = "step-beside-on.json";
/** The machine that the first two were taken on. */
export const CHECK_ON = "step-check-on.json";
/** The last check in which the kit itself did not run to its end, and the machine of that one. They stay until a whole test has passed. */
const KIT_FELL = "step-fell.json", KIT_FELL_ON = "step-fell-on.json";
export const OWN_RESULT = "step-requests.json";
// Separate from the replaceable results, including a detached worker's cleanup.
const mismatch = (kit: StepKit, work: string) => join(work, "step-mismatch-" + ownSha(kit));

/** Every folder with results of this kit, those of other machines on the same home too. */
function resultFolders(kit: StepKit, env: Env): Set<string> {
  const id = kit.manifest.kit_id, folders = new Set(machineFolders(id, env));
  if (verifyWorkPrivate(id, env)) folders.add(verifyWork(id, env));
  return folders;
}
// Older checks could report a failure before reading the manifest digest.
function reportsMismatch(text: string, kit: StepKit): boolean {
  try {
    const o = JSON.parse(text);
    return o?.word === "different_answers" && (o.manifest_sha256 === ownSha(kit) ||
      (o.schema === CHECK_SCHEMA && o.manifest_sha256 === null));
  } catch { return false; }
}
// Before the separate marker, any of these results could be the only record of a wrong answer.
function* mismatches(kit: StepKit, env: Env) {
  for (const work of resultFolders(kit, env)) {
    const marker = mismatch(kit, work);
    if (existsSync(marker)) yield marker;
    for (const name of [RESULT, REFUSED, LOOK, BESIDE, ANSWERS, OWN_RESULT]) {
      const path = join(work, name);
      if (!existsSync(path)) continue;
      try {
        if (reportsMismatch(readFileSync(path, "utf8"), kit)) yield path;
      } catch { /* An unread result is no evidence of a mismatch. */ }
    }
  }
}
const mismatchHere = (kit: StepKit, env: Env): boolean => !mismatches(kit, env).next().done;
export function keepMismatch(kit: StepKit, env: Env): void {
  const write = (fallback: boolean) => replaceKitFile(mismatch(kit, machineWork(kit.manifest.kit_id, env, true, fallback)), "");
  try { write(false); } catch { write(true); }
  passesAside(kit, env);
}
/**
 * Versions before 2.6.41 don't know that marker. To them an earlier pass would count again as soon as the wrong answer's own
 * file is gone. So it lies under a name that they don't read for as long as the kit is locked. This version reads it there
 * as what it was (keptPath), and the marker decides.
 */
const ASIDE = "before-mismatch-";
const keptPath = (work: string, name: string): string => [name, ASIDE + name].map(f => join(work, f)).find(f => existsSync(f)) ?? join(work, name);
function passesAside(kit: StepKit, env: Env): void {
  for (const work of resultFolders(kit, env)) for (const name of [RESULT, LOOK, BESIDE]) {
    try {
      const o = JSON.parse(readFileSync(join(work, name), "utf8"));
      if (o.manifest_sha256 === ownSha(kit) && Object.hasOwn(WORDS, o.word) && passedHere(WORDS[o.word]![0])) renameSync(join(work, name), join(work, ASIDE + name));
    } catch { /* None, or none that says anything. The marker stands either way. */ }
  }
}
/** A whole pass has opened the kit again: what lay aside has its name back, where no newer result took it. */
function passesBack(kit: StepKit, env: Env): void {
  for (const work of resultFolders(kit, env)) for (const name of [RESULT, LOOK, BESIDE]) {
    const at = join(work, ASIDE + name);
    try { if (existsSync(join(work, name))) rmSync(at, { force: true }); else if (existsSync(at)) renameSync(at, join(work, name)); } catch { /* It is read where it lies. */ }
  }
}
function rememberMismatch(kit: StepKit, env: Env): void {
  if (!mismatchHere(kit, env)) return;
  // The marker is written first. One that was broken off right behind it has the rest done here.
  if (existsSync(mismatch(kit, machineWork(kit.manifest.kit_id, env, false)))) passesAside(kit, env); else keepMismatch(kit, env);
}
/** Where a second model is laid out for as long as the check runs. */
export const SECOND = "check-second";
export const checkLog = (work: string): string => join(work, LOG);
/** The log of a check with examples of the person's own (kit/step-requests.ts). It is gone when that check has ended. */
const OWN_LOG = "step-requests.log";
/** Beside the log, whose it is: the file of the answer that this check wrote. */
const LOG_OF = "step-log-of";
/** The log of the check that gave this answer, or null: another check ran after it, or the answer is a look beside the person's own server. */
export function logOf(work: string, a: StepAnswer): string | null {
  try { return !a.beside && readFileSync(join(work, LOG_OF), "utf8") === (a.quick ? LOOK : RESULT) && existsSync(checkLog(work)) ? checkLog(work) : null; } catch { return null; }
}
/** A later answers-only check does not erase a previous full pass. --last still shows the latest look. */
export function answersLast(work: string): boolean {
  try { return readFileSync(join(work, LOG_OF), "utf8") === ANSWERS; } catch { return false; }
}

type Env = Record<string, string | undefined>;
/** faster_here: the first look alone. The kit was faster and its answers held, on few requests, so nobody says how much for certain. */
export type StepVerdict = "verified" | "faster_here" | "below_our_measure" | "failed" | "not_comparable";

const SILENT = "In the last test here the kit answered none of the calls itself";
export const ORIGINAL_ONLY = `${SILENT}: the original model answered all of them. Its answers are right, but nothing is faster.`;
/** `kernel_silent` with its own figures: the answers are called right only where some were compared and none lay outside. `short`: examples to which no answer came. */
export function silentSays(a: { asked: number | null; outside: number | null }, short: { of: number; answered: number } | null = null): string {
  const asked = a.asked ?? 0, outside = a.outside ?? 0;
  if (short === null && asked > 0 && a.outside === 0) return ORIGINAL_ONLY;
  const compared = asked === 0 ? "No answer was compared" : `${outside === 0 ? "None" : fmt(outside)} of the ${fmt(asked)} compared answers ${outside > 1 ? "are" : "is"} outside the kit's rule`;
  return `${SILENT}: the original model answered ${short ? `${fmt(short.answered)} of the ${fmt(short.of)} examples` : "all of them"}. ${compared}, and nothing is faster.`;
}
export const RECORDED_CALL = "Call the kit with the sizes and settings of the recorded call.";
export function recordedCall(kit: StepKit): string {
  const { papers, inputs } = kit.step;
  // A size someone chose, or the bounds of several calls, need not be a recorded call.
  const recorded = papers.sizes?.filter(row => "told_by" in row.says);
  const sizes = recorded ? sizeWords({ sizes: recorded }, inputs)
    : inputs && replayCall(kit.step) ? [inputsWords(inputs)] : [];
  return [RECORDED_CALL, ...sizes, ...callWords({ called: papers.called })].join("\n");
}

/** What each word of the check comes to, and what is said of it. A word that is not here says nothing about the kit. */
export const WORDS: Readonly<Record<string, readonly [StepVerdict, string]>> = {
  kernel_gain: ["verified", "faster on this machine too, and its answers held"],
  faster_here: ["faster_here", "faster here too in a first look, and its answers held. How much for certain, only the whole test says"],
  no_gain: ["below_our_measure", "the kit was not surely faster on this machine"],
  settings_only: ["below_our_measure", "settings alone gave the gain on this machine, and the kit added nothing sure to it"],
  different_answers: ["failed", "answers broke the kit's rule on this machine. Do not use the kit here"],
  stock_failed: ["not_comparable", "the original model itself did not run to its end here. That says nothing about the kit"],
  candidate_failed: ["failed", "the kit did not run to its end here, and the original did. Do not use the kit"],
  changed_kit: ["failed", "a file of the kit is not the one that was judged. Pull the kit again"],
  no_runtime: ["not_comparable", "the Python that was found here lacks the kit's library, or a package beside it"],
  no_memory: ["not_comparable", "the GPU had too little free memory for the check"],
  stopped: ["not_comparable", "the check was stopped before it finished"],
  unsteady: ["not_comparable", "something else used this machine during the check. That says nothing about the kit"],
  check_failed: ["not_comparable", "the check itself failed. That says nothing about the kit"],
  open_door: ["not_comparable", "the kit's server did something that a server has to refuse, so nothing was measured. That is a fault of the kit: do not start it"],
  no_network: ["not_comparable", "this machine gives no way to keep the kit's programs off the network, so nothing was measured. Its log says why"],
  line_refused: ["not_comparable", "the check did not take the start line of your engine, so nothing was started. That says nothing about the kit"],
  // Its figures say the rest (silentSays).
  kernel_silent: ["not_comparable", `${SILENT}, and nothing is faster`],
  needs_sounds: ["not_comparable", "the check needs recordings of your own and found none it can use"],
  needs_rows: ["not_comparable", "the kit was judged on your own requests, and the check got none"],
  stock_not_repeatable: ["not_comparable", "the original does not give the same answer twice on this machine, so nothing can be held to it"],
  answers_too_alike: ["not_comparable", "the check could not tell a wrong answer from a right one, so it says nothing about the kit"],
  settings_failed: ["not_comparable", "the check did not finish. That says nothing about the kit"],
  exact_failed: ["not_comparable", "the check did not finish. That says nothing about the kit"],
  no_compiler: ["not_comparable", "the check compiles the original's best settings, and no C compiler works here. That says nothing about the kit"],
  no_python_headers: ["not_comparable", "the check compiles the original's best settings, and this Python lacks its header files. That says nothing about the kit"],
};
export const UNKNOWN = ["not_comparable", "the check ended in a way that this version of rightnow does not know. That says nothing about the kit"] as const;

/** Whether the kit may be used here: its answers held and it was faster, in the whole test or in the first look. */
export const passedHere = (v: string | null | undefined): boolean => v === "verified" || v === "faster_here";
/** Whether it speaks against the kit here. A check that measured nothing does not. */
export const saysNo = (a: { verdict: string } | null): boolean => a?.verdict === "failed" || a?.verdict === "below_our_measure";
/** Two ends of the whole test that say something of the kit or the original here although nothing was measured. A look asks too little to lift them. */
const STANDS: readonly string[] = ["stock_not_repeatable", "open_door"];
/** What the machine lacks for the check's own programs. It says nothing that RightNow could judge, so it is never sent. */
export const UNBUILT: readonly string[] = ["no_compiler", "no_python_headers"];
/** Ends in which the check, the original or the kit did not run through. A longer test ends in the same place, so none is offered after one. */
export const FELL: readonly string[] = ["check_failed", "stock_failed", "candidate_failed", "settings_failed", "exact_failed", ...UNBUILT, "unknown"];
/** Ends of a first look at which the whole test would end too, as long as nothing changes here or in the kit. */
export const endsAlike = (a: { word: string } | null): boolean => a !== null && [...FELL, "changed_kit", "open_door", "no_network", "no_runtime", "no_memory"].includes(a.word);
/**
 * Whether the whole test is the way on: the kit was refused here. After the whole test's no nothing else lifts it, and after a look's no it decides. A look in which the kit
 * did not run to its end is not such a no: the whole test ends in the same place, so the look comes again first. Once a look has passed after it, the whole test decides.
 */
export const wholeNeeded = (a: StepAnswer | null): boolean => a?.fell === "passed_since" || a !== null && !(a.quick && ["changed_kit", ...FELL].includes(a.word)) && (a.verdict === "failed" || a.verdict === "below_our_measure" || (!a.quick && STANDS.includes(a.word)));

export interface StepAnswer {
  /** Captured with the answer at publication, never copied wholesale to a report. */
  measured?: Record<string, unknown>;
  /** Confirmed by the kit's check. Local only, excluded from answerFile. */
  replayed?: true;
  quick: boolean;
  seconds: number;
  /** One of WORDS, or "unknown": a word that this CLI does not know is never repeated. */
  word: string;
  verdict: StepVerdict;
  gain_at_least: number | null;
  gain_middle: number | null;
  settings_gain: number | null;
  asked: number | null;
  outside: number | null;
  /** Only a look beside the person's own server: its port, and when that look began here. */
  beside?: { port: number; started_ms: number };
  /** Only in what stands here (lastAnswer): the kit did not run to its end in an earlier check, and no whole test has passed after that. `passed_since`: this is that check's answer, and a look passed. */
  fell?: "before" | "passed_since";
  /** Only beside `no_runtime`: the packages that the check found missing. They stay on this machine, so answerFile leaves them out. */
  missing?: string[];
  /** As the check wrote them, for the report alone (answerFile). */
  file: { manifest_sha256: string | null; started_epoch: number };
}

/** The check's file once more, member by member, from what was read of it. */
export const answerFile = (a: StepAnswer) => ({ schema: CHECK_SCHEMA, ...a.file, seconds: a.seconds, quick: a.quick, word: a.word, gain_at_least: a.gain_at_least, gain_middle: a.gain_middle, settings_gain: a.settings_gain, asked: a.asked, outside: a.outside });

/** A package's name as an index allows it, and how many of them an answer may hold. */
export const PACKAGE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MOST_MISSING = 8;
const members = (seen: string): string[] => ["schema", "manifest_sha256", "started_epoch", "seconds", "quick", "word", "gain_at_least", seen, "settings_gain", "asked", "outside"];
export const unread = (what: string): CliError => new CliError("verify_output_invalid", `The kit's check wrote a result this CLI cannot read (${what}).`, "machine",
  writeLast("Nothing was sent. Update the CLI with the installer, then run the check again."));

/** What is kept says how its program ended, or comes from a version that kept nothing but clean ends. */
export const cleanEnd = (o: object): boolean => !Object.hasOwn(o, "clean_exit") || (o as { clean_exit?: unknown }).clean_exit === true;

/** The check's one file, member by member. `own` is the sha256 of the manifest.json that this CLI opened. */
export function readAnswer(text: string, own: string, grade: StepManifest["answers"]["grade"], mode: { answersOnly?: boolean; replay?: boolean; saved?: boolean } = {}): StepAnswer {
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw unread("not JSON"); }
  if (typeof v !== "object" || v === null || Array.isArray(v) || !uniqueNames(text)) throw unread("not one object");
  const o = v as Record<string, unknown>;
  if (o.schema !== CHECK_SCHEMA) throw unread("schema");
  const seen = seenName(o), named = o.word === "no_runtime" && Object.hasOwn(o, "missing"), all = [...members(seen), ...(named ? ["missing"] : []), ...(o.replayed === true ? ["replayed"] : [])], missing = o.missing;
  if (mode.saved && o.measured && typeof o.measured === "object" && !Array.isArray(o.measured)) all.push("measured");
  if (mode.saved && Object.hasOwn(o, "clean_exit")) all.push("clean_exit");
  if (Object.keys(o).length !== all.length || !all.every(k => Object.hasOwn(o, k))) throw unread("members");
  if (named && (!Array.isArray(missing) || missing.length < 1 || missing.length > MOST_MISSING || !missing.every(n => typeof n === "string" && PACKAGE.test(n)))) throw unread("missing");
  const whole = (k: string, most: number): number => { const n = o[k]; if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > most) throw unread(k); return n; };
  const gain = (k: string): number | null => { const n = o[k]; if (n === null) return null; if (typeof n !== "number" || !Number.isFinite(n) || n <= -1 || n > 1e6) throw unread(k); return n; };
  if (typeof o.quick !== "boolean") throw unread("quick");
  if (typeof o.word !== "string" || !/^[a-z][a-z_]{0,39}$/.test(o.word)) throw unread("word");
  if (o.manifest_sha256 !== null && (typeof o.manifest_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(o.manifest_sha256))) throw unread("manifest_sha256");
  const known = Object.hasOwn(WORDS, o.word), [verdict] = known ? WORDS[o.word]! : UNKNOWN;
  const held = mode.answersOnly && o.word === "answers_held";
  const out: StepAnswer = { quick: o.quick, seconds: whole("seconds", 30 * 86_400), word: known || held ? o.word : "unknown", verdict,
    gain_at_least: gain("gain_at_least"), gain_middle: gain(seen), settings_gain: gain("settings_gain"),
    asked: o.asked === null ? null : whole("asked", 1e9), outside: o.outside === null ? null : whole("outside", 1e9), ...(named && { missing: missing as string[] }),
    file: { manifest_sha256: o.manifest_sha256 as string | null, started_epoch: whole("started_epoch", 1e12) } };
  if ((out.asked === null) !== (out.outside === null) || (out.outside ?? 0) > (out.asked ?? 0)) throw unread("asked");
  // Older checks keep their original verdict. Say a call was replayed only when the check confirms it.
  if (o.replayed === true) {
    if (!mode.replay || o.manifest_sha256 !== own || !out.asked) throw unread("replayed");
    out.replayed = true;
  }
  if (mode.saved && o.measured) out.measured = o.measured as Record<string, unknown>;
  if (!passedHere(out.verdict)) return { ...out, gain_at_least: null };
  // The two words that let a person use the kit are taken only whole: of this very kit, from the test they belong to, with their figures.
  const look = out.verdict === "faster_here";
  if (out.quick !== look) throw unread("quick");
  if (o.manifest_sha256 !== own) throw unread("another kit");
  if (out.gain_middle === null || (look ? out.gain_at_least !== null || out.gain_middle <= 0 : out.gain_at_least === null || out.gain_at_least <= 0 || out.gain_middle < out.gain_at_least)) throw unread("gain");
  if (!out.asked || (grade === "identical" && out.outside !== 0)) throw unread("asked");
  // Versions before this note kept such a word only after a clean end too, so a missing one is theirs and as good.
  if (mode.saved && !cleanEnd(o)) throw new CliError("verify_not_run", "The saved result does not confirm that the check finished successfully.", "not_found",
    "Nothing was sent. With the person's yes, run rightnow kit verify again on a free GPU.");
  return out;
}

export const answerWords = (a: StepAnswer): string => fellBefore(a) ? "the kit did not run to its end in an earlier check on this machine" : a.word === "kernel_silent" ? silentSays(a) : (Object.hasOwn(WORDS, a.word) ? WORDS[a.word]! : UNKNOWN)[1];
/** Whether this is an earlier check's answer that still counts, and not what the last check itself said (lastAnswer). */
export const fellBefore = (a: StepAnswer | null): a is StepAnswer & { word: "candidate_failed" } => a?.fell !== undefined && a.word === "candidate_failed";
/**
 * The figures as this CLI answers them: in percent and as so many times as fast, never the bare gain. A check that did not
 * let the kit be used here says no gain at all: whoever reads a figure beside a refusal would hand it on as the kit's.
 * `stands`: the other check, where that one is what counts here. Where it refuses the kit, a check that passed says none either.
 */
export const answerFigures = (a: StepAnswer, stands: StepAnswer | null = null) => {
  const told = (gain: number | null) => passedHere(a.verdict) && !saysNo(stands) ? gain : null;
  return { ...gainOf("at_least", told(a.gain_at_least)), ...gainOf("middle", told(a.gain_middle)), ...gainOf("with_settings_alone", told(a.settings_gain)) };
};

/** How the model's folder is had that the kit was judged with. A company's own is nowhere but with the company. `hf`: how this computer starts Hugging Face's command. */
export const getModel = (kit: StepKit, hf: HfStart = HF_ELSEWHERE): string => ownModel(kit.step.model)
  ? "Pass --model with the folder of your own model, in the very version that the run was given. The kit knows its files by what is in them, whatever they are called."
  : `Get the revision the kit names, then pass its folder with --model: ${hfLine(kit.step.model.repo, kit.step.model.revision, hf.start)}${hfHelp(hf, "\n")}`;

/** The line that makes the plain files once, with the kit's own program, as this machine's shell reads it, or null where the kit was judged with the files as their owner saved them. -B: a file that Python left in the kit's folder would be one that nobody signed. */
export const plainLine = (kit: StepKit, folder: string | null, shell: LineShell = lineShell()): string | null => kit.step.model.read
  ? commandLine(["python3", "-B", join(kit.dir, READ_PROGRAM), "home", folder ?? "MODEL_DIR", "NEW_DIR"], shell) : null;
/** How the plain files are made where the folder holds what its owner saved. The program opens those files, so an agent asks its person first. A person at their own terminal starts it themselves. */
export const plainHow = (kit: StepKit, folder: string, person: boolean): string =>
  `Nothing was started. ${person ? "Make them once, with the kit's own program" : "Ask the person first: the kit's own program opens these files, and files in their older form can hold a program too. Then make the plain files once"}: ${plainLine(kit, folder)}\n${plainNeeds(kit).join(" ")}, which you then pass with --model.`;
/** Whether the plain files are what this folder lacks: it holds what its owner saved, as far as names and sizes say. */
export function lacksPlain(kit: StepKit, folder: string): boolean {
  const { read, files } = kit.step.model, made = madeHere(kit.step.model);
  const there = (f: { path: string; bytes: number }): boolean => { try { const s = statSync(join(folder, f.path)); return s.isFile() && s.size === f.bytes; } catch { return false; } };
  return read !== undefined && files.some(f => made.has(f.path) && !there(f)) && read.files.every(there) && files.every(f => made.has(f.path) || there(f));
}

/**
 * Every file that the original was loaded from, by size first and then whole. The names come from the kit, so only
 * their number is said: a name is by its shape alone, and a shape can hold a sentence. `sizes` ends after the sizes, for a
 * command that has to answer at once. What comes back is the kit to go on with: where it gives a company's files no name,
 * they have the ones of this folder in it.
 */
export async function holdModel(kit: StepKit, folder: string, io: Io, sizes = false, env: Env = process.env, compared = new Map<string, string>()): Promise<StepKit> {
  const files = kit.step.model.files, own = ownModel(kit.step.model), data = { run: kit.manifest.run_id, kit_dir: kit.dir, model_dir: folder, ...(!own && { revision: kit.step.model.revision }) };
  const get = async () => getModel(kit, own ? HF_ELSEWHERE : await hfStart(env, io.signal)), bytes = files.reduce((n, f) => n + f.bytes, 0);
  const comparing = () => { if (!io.json && bytes > 2e9) io.err(`Comparing the model's files with the ones the kit was judged with (${fmt(Math.round(bytes / 1e9))} GB).`); };
  if (own) {
    for (const quick of sizes ? [true] : [true, false]) {
      if (!quick) comparing();
      const { found, missing } = await namesHere(files, folder, io.signal, quick, compared);
      if (missing > 0) throw new CliError(quick ? "model_files_missing" : "model_revision_differs", `The model folder is not the one the kit was judged with: ${fmt(missing)} of its ${fmt(files.length)} files ${missing === 1 ? "is" : "are"} not there.`, "usage",
        `Nothing was started. ${await get()}`, { data: { ...data, files: files.length, missing } });
      if (quick === sizes) return withNames(kit, found);
    }
  }
  if (lacksPlain(kit, folder)) throw new CliError("model_files_missing", "This folder holds the model as its owner saved it, and the kit was judged with plain files made from that.", "usage",
    plainHow(kit, folder, personalTerminal(io, process.env)), { data: { ...data, files: files.length, needs: "plain_files" } });
  let missing = 0, other = 0;
  for (const f of files) {
    try {
      const s = statSync(join(folder, f.path));
      if (!s.isFile() || s.size !== f.bytes) other++;
    } catch { missing++; }
  }
  if (missing + other > 0) {
    throw new CliError("model_files_missing", `The model folder is not the one the kit was judged with: of its ${fmt(files.length)} files ${fmt(missing)} are missing and ${fmt(other)} have another size.`, "usage",
      `Nothing was started. ${await get()}`, { data: { ...data, files: files.length, missing, other } });
  }
  if (sizes) return kit;
  comparing();
  for (const f of files) {
    let sha: string;
    try {
      sha = await digest(join(folder, f.path), compared, io.signal);
    } catch {
      if (io.signal?.aborted) throw cancelled();
      sha = "";
    }
    if (sha !== f.sha256) other++;
  }
  if (other > 0) {
    throw new CliError("model_revision_differs", `The model folder is not the one the kit was judged with: ${fmt(other)} of its ${fmt(files.length)} files ${other === 1 ? "is another one" : "are other ones"}.`, "usage",
      `Nothing was started. ${await get()}`, { data: { ...data, files: files.length, missing, other } });
  }
  confirmFiles(compared);
  return kit;
}
export const withNames = (kit: StepKit, files: readonly Piece[]): StepKit => ({ ...kit, step: { ...kit.step, model: { ...kit.step.model, files: [...files] } } });
/** What the kit's own program that makes the plain files needs, in lines. */
export const plainNeeds = (kit: Pick<StepKit, "step">): readonly [string, string] => [`It needs ${[...new Set(kit.step.systems.map(s => nameOf(systemWord(s.os))))].join(" or ")}, the Python of the kit's check, and three times`, "the model's size free on the disk. NEW_DIR is a new folder"];

const cancelled = (): CliError => new CliError("call_cancelled", "Stopped the check before it finished.", "stopped", "Nothing was sent, and no result was kept. Run it again when nothing will stop it.", { retry: false });

/** What Windows and macOS need beside STEP_ENV for a Python to start at all. No key and no token is ever among them. */
const ALSO = ["SYSTEMROOT", "SystemRoot", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "VIRTUAL_ENV", "CONDA_PREFIX", "DYLD_LIBRARY_PATH"];
/**
 * Set to 1 for every kit, whatever its engine: nothing is fetched, and no library or engine reports its use to its makers.
 * Data: an engine with a word of its own for that is one more name here, and on the judge's side.
 */
export const QUIET: readonly string[] = ["HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_HUB_DISABLE_TELEMETRY", "DO_NOT_TRACK", "VLLM_NO_USAGE_STATS", "PYTHONDONTWRITEBYTECODE"];
export function checkEnv(env: Env, mark: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of [...STEP_ENV, ...ALSO]) if (typeof env[k] === "string") out[k] = env[k]!;
  // Offline, whatever this machine says: the model is the person's own folder, and nothing is fetched or reported.
  for (const k of QUIET) out[k] = "1";
  return { ...out, [STEP_MARK]: mark };
}

export interface CheckRun { answer: StepAnswer; log: string; seconds: number }
/** Whether this machine is still the one that a record in the work folder names. None named: the record of the kit's own check. */
export type Holds = (on?: string) => boolean;
export interface CheckOptions { io: Io; env: Env;
  /** The first look alone. */
  look?: boolean;
  /** The second model's files, where the kit names one. */
  second?: readonly Piece[] | null;
  /** Whether an answer still holds for this machine, asked once no other check runs: then a look leaves the whole test's as it is. */
  holds?: Holds;
  compared?: ReadonlyMap<string, string>;
  /** A look beside the server on this port, with the words for it and the one line that the check reads first. */
  beside?: { port: number; words: readonly string[]; input: string | null } | null;
  /** Words of the check's own beside the ones that every kit's gets. */
  more?: readonly string[];
  /** A PYTHONPATH of this surrounding that the kit names as its own, so the check sees it. No other one comes this far. */
  path?: string | null;
  /** The measuring process's own snapshot, before the program starts. */
  before?: (work: string, kept: boolean) => Record<string, unknown> | void;
  timeoutMs?: number; stopAfterMs?: number; stopMs?: number; python?: string; plain?: Plain | null;
  /** A check in the background has no terminal to lose: a hangup does not stop it. */
  hangup?: "ignore";
  /** The terminal and the ticker of the line that moves, for a test. */
  live?: Parameters<typeof liveLine>[1] }
export { pythonOf };

/**
 * Before the older answers go: one in which the kit itself did not run to its end is kept, with the machine it was on. A
 * look that passes after it says that the kit can run here, and not why it did not, so it lifts nothing alone. A kit
 * without a whole test has nothing that could lift it, so there the next look is what stands.
 */
function keepFall(kit: StepKit, work: string, still: Holds): void {
  if (kit.step.check.full_s === null) return;
  if (!still(KIT_FELL_ON)) for (const f of [KIT_FELL, KIT_FELL_ON]) rmSync(join(work, f), { force: true });
  for (const [name, on] of [[REFUSED, CHECK_ON], [RESULT, CHECK_ON], [BESIDE, BESIDE_ON], [LOOK, CHECK_ON]] as const) {
    if (fellIn(kit, work, name) === null || !still(on)) continue;
    rmSync(join(work, KIT_FELL_ON), { force: true });
    if (existsSync(join(work, on))) copyFileSync(join(work, on), join(work, KIT_FELL_ON));
    copyFileSync(join(work, name), join(work, KIT_FELL));
  }
}
/** This answer, if it says that the kit did not run to its end. */
function fellIn(kit: StepKit, work: string, name: string): StepAnswer | null {
  try { const a = readAnswer(readFileSync(join(work, name), "utf8"), ownSha(kit), kit.step.answers.grade, { replay: replayCall(kit.step) !== null, saved: true }); return a.word === "candidate_failed" ? a : null; } catch { return null; }
}

/** Before a check starts: no older answer stands for it, no older log, and no older check in the background that ended. `keep`: a look leaves the whole test's answer, which took a GPU much longer and is what a report is made of. */
export function forgetCheck(kit: StepKit, work: string, env: Env, look: boolean, still: Holds): void {
  rememberMismatch(kit, env);
  const before = readDetached(kit, env), holds = still(), keep = look && holds;
  keepFall(kit, work, still);
  // What the kit did wrong beside another server is answered by a new test of its own.
  if (besideKept(kit, env)?.verdict === "failed") for (const f of [BESIDE, ASIDE + BESIDE, BESIDE_ON]) rmSync(join(work, f), { force: true });
  if (otherAnswers(kit, env) !== null && !look) rmSync(join(work, ANSWERS), { force: true });
  // A refusal of the whole test counts on until another whole test has written its answer: one that is broken off lifts nothing.
  if (!holds) rmSync(join(work, REFUSED), { force: true });
  else if (!keep) try { if (wholeNeeded(keptAt(kit, env, RESULT))) renameSync(join(work, RESULT), join(work, REFUSED)); } catch { /* None, or none that says anything. */ }
  for (const f of [...(keep ? [] : [RESULT, ASIDE + RESULT, RESULT + ".part"]), LOOK, ASIDE + LOOK, LOOK + ".part", LOG, LOG_OF, ...(before && !detachedAlive(before) ? [DETACH_RECORD, DETACH_OUT] : [])]) rmSync(join(work, f), { force: true });
}

/** The same for a look beside the person's own server. It touches no answer of the other two tests. */
export function forgetBeside(kit: StepKit, work: string, env: Env, still: Holds): void {
  rememberMismatch(kit, env);
  const before = readDetached(kit, env);
  keepFall(kit, work, still);
  for (const f of [BESIDE, ASIDE + BESIDE, BESIDE + ".part", BESIDE_ON, LOG, LOG_OF, ...(before && !detachedAlive(before) ? [DETACH_RECORD, DETACH_OUT] : [])]) rmSync(join(work, f), { force: true });
}

/**
 * What to say of a look beside the person's own server that takes longer than the kit says, or null. Once both are timed,
 * the check waits for room for the program that it holds the answers to, and says so only in its log.
 */
export const besideLate = (seconds: number, about: number, log: string): string | null =>
  seconds > about ? `This takes longer than usual. Where the GPU has no room for the last step, the check waits for it, and you may stop your server then. The log says so: ${log}` : null;
const BEAT_S = 30;
/**
 * What is read at each beat of a check that runs: what it does now and for how long, and once why a look beside their
 * server takes longer. A pipe stands still without it, and an agent takes that for a fault. `moves`: a person's terminal
 * has both in the line that moves, so only that reason is left.
 */
export const beatWords = (seconds: number, about: CheckTime, what: string, late: string | null, moves = false): string | null =>
  late !== null && seconds <= (about.most_s ?? about.s) + BEAT_S ? late : moves ? null
    : `Comparing ${what}: ${clock(seconds)} ${!longerThanTold(seconds, about, "min") ? `of about ${timeWords(about)}.` : late === null ? `so far. ${PAST}` : "so far, longer than usual."}`;

/** The line that moves while the check runs: what goes on and for how long. What Ctrl-C does stands at its end until somebody pressed it. */
export const movingWords = (sign: string, seconds: number, about: CheckTime, what: string, stopping: boolean): string =>
  `${sign} ${stopping ? "Stopping" : longerThanTold(seconds, about, "min") ? "Comparing, longer than usual" : `Comparing ${what}`}   ${clock(seconds)}`;
export const CTRL_C_CHECK = "Ctrl-C stops it, a mismatch counts";
/** What a kit's check holds the kit to, in the fewest words. */
const heldTo = (kit: StepKit, server: boolean): string => server ? "with your server" : kit.step.judged.beside === "library" ? "with the original" : "with a tuned engine";

/** Words of a check that ran through to its end: its time is one that the next one will take too. */
const RAN_THROUGH: readonly string[] = ["kernel_gain", "faster_here", "no_gain", "different_answers"];
/** How long the check takes: what the same one took the last time on this very machine, else what the kit says. Read before that answer is taken away. */
export function timeHere(kit: StepKit, look: boolean, env: Env, still: Holds): CheckTime {
  const told = checkTime(kit.step, look);
  let last: StepAnswer | null = null;
  try { if (still()) last = keptAt(kit, env, look ? LOOK : RESULT); } catch { /* What nobody can read says no time. */ }
  return last !== null && last.seconds > 0 && RAN_THROUGH.includes(last.word) ? { s: last.seconds, here: true } : told;
}

/** What one start of the kit's check is asked for, and how the file it writes is read. */
export interface Asked<T> {
  /** The answer's name in the work folder, or in the plain user's own. */
  name: string;
  words: readonly string[];
  about: CheckTime;
  limitS: number;
  /** Once nothing else checks this kit, and before anything starts. */
  before(work: string): void;
  /** A refusal can exit nonzero. Before keeping any pass, require a clean exit. */
  read(text: string, work: string, requireZero: () => void): T;
  /**
   * With examples of the person's own. What the check writes can hold a piece of them, so its log and its answer are gone at
   * every end, and nobody is sent to that log. `most`: the largest answer that is read.
   */
  own?: { most: number };
}

/** Start the kit's own check, with the requests it brings. */
export async function runCheck(kit: StepKit, model: string, o: CheckOptions): Promise<CheckRun> {
  const { env, look = false, beside = null } = o, name = beside ? BESIDE : look ? LOOK : RESULT;
  let measured: Record<string, unknown> | undefined;
  const { got: answer, ...ran } = await startCheck(kit, model, o, {
    name, words: beside ? beside.words : look ? ["--quick"] : [], about: beside ? checkTime(kit.step, look) : timeHere(kit, look, env, o.holds ?? (() => false)), limitS: checkLimitS(kit.step, look),
    before(work) {
      const still = o.holds ?? (() => false), holds = still(), keep = look && (wholeKept(work) || existsSync(join(work, REFUSED))) && holds;
      if (beside) forgetBeside(kit, work, env, still);
      else forgetCheck(kit, work, env, look, still);
      const on = o.before?.(work, keep);
      if (on) measured = on;
    },
    read(text, work, requireZero) {
      const answer = readAnswer(text, ownSha(kit), kit.step.answers.grade, { replay: !beside && replayCall(kit.step) !== null });
      if (answer.quick !== look) throw unread("quick");
      if (answer.word === "different_answers") keepMismatch(kit, env);
      const passed = passedHere(answer.verdict);
      if (passed) {
        requireZero();
        if (o.compared) confirmFiles(o.compared, kit.step.model.theirs);
      }
      if (measured) {
        answer.measured = measured;
        if (beside && typeof measured.started_ms === "number") answer.beside = { port: beside.port, started_ms: measured.started_ms };
      }
      // Local only. The child cannot supply these members and answerFile never sends them.
      if (measured || passed) text = JSON.stringify({ ...JSON.parse(text), ...(passed && { clean_exit: true }), measured });
      writeFileSync(join(work, name + ".part"), text, { mode: 0o600, flag: "wx" });
      renameSync(join(work, name + ".part"), join(work, name));
      try { writeFileSync(join(work, LOG_OF), name, { mode: 0o600 }); } catch { /* Whoever reads this answer later is only not told of its log. */ }
      if (!look) rmSync(join(work, REFUSED), { force: true });
      if (name === RESULT && passed) for (const f of [KIT_FELL, KIT_FELL_ON]) rmSync(join(work, f), { force: true });
      // A server comparison never clears a wrong answer. Only the largest independent
      // check can do that, after requireZero and by the kit's own rule for its answers.
      const largest = kit.step.check.full_s === null ? LOOK : RESULT;
      if (name === largest && passed) {
        for (const path of mismatches(kit, env)) rmSync(path, { force: true });
        passesBack(kit, env);
      }
      return answer;
    },
  });
  return { answer, ...ran };
}

/** One file that a program of a kit wrote: a plain file, no link to another place, and no larger than its answer can be. */
export function takeAnswer(path: string, most: number): string {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.size > most) throw new Error("not an answer");
    const b = Buffer.alloc(s.size);
    return b.toString("utf8", 0, readSync(fd, b, 0, s.size, 0));
  } finally { closeSync(fd); }
}

/** Start the kit's check and wait for its end. Nothing it started runs when this returns, or its numbers are named. */
export async function startCheck<T>(kit: StepKit, model: string, o: CheckOptions, a: Asked<T>): Promise<{ got: T; log: string; seconds: number }> {
  const { io, env, plain, beside = null } = o, { name, about, own: theirs } = a, work = ensureVerifyWork(kit.manifest.kit_id, env), at = plain?.home ?? work, log = theirs ? join(work, OWN_LOG) : checkLog(work);
  // A check can write before it exits. No reader of saved answers may see that file.
  const pending = plain || theirs ? name : "pending-" + name, file = join(at, pending);
  const discard = () => { for (const f of [file, file + ".part"]) rmSync(f, { force: true }); };
  const itsLog = theirs ? "" : `Its log: ${log}.`;
  const python = o.python ?? kitPython(kit, env);
  if (!python) throw noPython(kit, env);
  holdPython(kit, env);
  return lockAt(join(work, LOCK), () => gpuStep(async () => {
    if (io.signal?.aborted) throw cancelled();
    // One that was ended by force could not take its own away.
    rmSync(join(work, OWN_LOG), { force: true });
    a.before(work);
    discard();
    const second = o.second ? join(at, SECOND) : null;
    if (second) layOut(o.second!, at, second, { "config.json": kit.step.second!.config });
    const fd = openSync(log, "w", 0o600), started = performance.now(), limitMs = o.timeoutMs ?? a.limitS * 1000, mark = stepMark();
    const seconds = () => Math.round((performance.now() - started) / 1000), ends = timeData("about", about);
    event(io, { event: "started", step: "verify", ...(!theirs && { log }), ...ends, limit_s: Math.round(limitMs / 1000) });
    let why: "stopped" | "timeout" | null = null;
    const what = theirs ? "on your examples" : heldTo(kit, beside !== null);
    const line = liveLine(io, { env, ...o.live }), say = (text: string) => above(() => io.err(text), o.live?.term);
    line.set(sign => movingWords(sign, (performance.now() - started) / 1000, about, what, why !== null), () => why === null ? CTRL_C_CHECK : "");
    let notified = false;
    const beat = setInterval(() => {
      if (io.json) event(io, { event: "running", step: "verify", seconds: seconds(), ...ends, limit_s: Math.round(limitMs / 1000) });
      else if (why === null) {
        // One update in a pipe. A warning about the person's server still stands on its own.
        const words = beatWords(seconds(), about, what, beside && besideLate(seconds(), about.most_s ?? about.s, log), line.on || notified);
        if (words !== null) { say(words); notified = true; }
      }
    }, BEAT_S * 1000);
    let child: ReturnType<typeof spawn> | undefined, kill: ReturnType<typeof setTimeout> | undefined;
    const windows = windowsMeasurement();
    // The signal handler can replace a completed answer with "stopped".
    // This only selects a candidate. The usual reader must validate the whole file.
    const readPending = () => plain ? plain.take(pending, theirs?.most) : takeAnswer(file, theirs?.most ?? 64 * 1024);
    let written: string | undefined;
    // The check ends what it started and writes its answer: so it alone is asked, and its helpers only when it does not.
    const stop = (reason: "stopped" | "timeout") => {
      if (why !== null) return;
      why = reason;
      try {
        const text = readPending();
        if (reportsMismatch(text, kit)) written = text;
      } catch { /* The check may still be writing. */ }
      if (reason === "stopped" && !io.json) say("Stopping. The check has to free the GPU first. That can take a minute.");
      // Windows has no gentle stop for a program without a window, and would leave what the check started on the GPU.
      if (windows && child) return windows.stop(child);
      child?.kill("SIGTERM");
      kill = setTimeout(() => child?.kill("SIGKILL"), o.stopMs ?? 60_000);
    };
    const pressed = () => stop("stopped"), signals = (["SIGINT", "SIGTERM", "SIGHUP"] as const).filter(s => s !== "SIGHUP" || o.hangup !== "ignore");
    for (const s of signals) process.on(s, pressed);
    io.signal?.addEventListener("abort", pressed);
    const limit = setTimeout(() => stop("timeout"), limitMs), test = o.stopAfterMs === undefined ? undefined : setTimeout(pressed, o.stopAfterMs);
    let watch: ReturnType<typeof setInterval> | undefined, left: number[] = [];
    let end: { code: number | null; signal: NodeJS.Signals | null };
    try {
      // The copy of a program of theirs goes in under the name that such a kit's check has for it.
      const words = [python, "-B", join((plain?.kit ?? kit).dir, STEP_CHECK), kit.step.model.theirs === undefined ? "--weights" : "--original", model, "--out", file, "--tied", ...a.words, ...(second ? ["--second", second] : []), ...(o.more ?? [])], [first, ...rest] = plain?.words(words) ?? words;
      // Older checks still run --quick. runAnswers discards every timing they return.
      const replay = theirs || beside ? null : replayCall(kit.step);
      const seen = { ...checkEnv(env, mark), ...(name === ANSWERS && { RIGHTNOW_ANSWERS_ONLY: "1" }),
        ...(replay && { RIGHTNOW_REPLAY_CALL: replay }), ...(o.path && { PYTHONPATH: o.path }) };
      const own = child = spawn(first!, rest, { cwd: at, env: plain?.env(seen) ?? seen, stdio: ["pipe", fd, fd], detached: true, windowsHide: true });
      if (own.pid) gpuProgram(own.pid);
      // Held open and never written to: when this CLI is gone, however it went, the check reads its end and stops.
      own.stdin?.on("error", () => undefined);
      // The key of the person's server goes in here and nowhere else: a word of a command is for every user of a computer to read.
      if (beside?.input) own.stdin?.write(beside.input);
      const ended = new Promise<typeof end>((done, fail) => { own.once("exit", (code, signal) => done({ code, signal })); own.once("error", fail); });
      const processes = process.platform === "linux" && own.pid ? StepProcesses.of(own.pid, mark, plain?.id) : null;
      if (processes) watch = setInterval(() => processes.look(), 2_000);
      end = await ended;
      clearTimeout(limit);
      clearInterval(watch);
      if (processes) left = await processes.end(2_000, 30_000);
    } catch {
      discard();
      throw new CliError("kit_step_failed", "The kit's check could not start.", "machine", `Nothing ran. ${withRuntime(kit)}`);
    } finally {
      for (const t of [limit, test, kill]) clearTimeout(t);
      clearInterval(beat);
      clearInterval(watch);
      await windows?.end();
      line.stop();
      for (const s of signals) process.off(s, pressed);
      io.signal?.removeEventListener("abort", pressed);
      closeSync(fd);
      if (second) try { rmSync(second, { recursive: true, force: true }); } catch { /* The next check takes it away. */ }
      if (theirs) try { rmSync(log, { force: true }); } catch { /* So does the next one with this. */ }
    }
    const held = left.length === 0 ? "" : ` ${left.length === 1 ? "Process" : "Processes"} ${left.join(", ")}, started by this check, still run and may hold the GPU. To end them: kill -9 ${left.join(" ")}`;
    const data = { ...(!theirs && { log }), ...(left.length > 0 && { still_running: left }) };
    const interrupted = (): never => {
      if (why === "timeout") throw new CliError("kit_step_timeout", `The kit's check ran past its limit of ${Math.round(limitMs / 1000)} s and was stopped.`, "machine", `${theirs ? "Nothing was kept. Give it fewer examples, or a GPU that is not in use." : itsLog}${held}`, { data });
      const e = cancelled();
      throw held ? new CliError(e.code, e.message, e.exit, `${e.hint}${held}`, { retry: false, data }) : e;
    };
    const ended = end.signal ? `was stopped by ${end.signal}` : end.code === null ? "ended without an exit code" : `ended with exit code ${end.code}`;
    const requireZero = () => {
      if (why !== null) interrupted();
      if (end.signal || end.code !== 0) throw new CliError("kit_step_failed", `The kit's check ${ended}.`, "machine", `No result was kept. ${itsLog || "Run the check again."}${held}`, { data });
    };
    const cut = why !== null || end.signal !== null || end.code === null;
    let text: string;
    try {
      text = written ?? (cut || plain || theirs ? readPending() : readFileSync(file, "utf8"));
    } catch {
      if (why !== null) interrupted();
      throw new CliError("verify_output_missing", `The kit's check ${end.code === 0 && !end.signal ? "ended" : ended} without writing its result.`, "machine", `Nothing was sent. ${itsLog && `${itsLog} `}Run the same check again on a GPU that is not in use.${held}`, { data });
    } finally {
      discard();
    }
    if ((cut || held) && !reportsMismatch(text, kit)) {
      if (cut) requireZero();
      throw new CliError("kit_step_failed", "The kit's check left programs running.", "machine", `${itsLog || "Nothing was kept."}${held}`, { data });
    }
    let got: T;
    try { got = a.read(text, work, requireZero); } catch (e) {
      if (cut && e instanceof CliError && e.code === "verify_output_invalid") requireZero();
      throw e;
    }
    if (held) throw new CliError("kit_step_failed", "The kit's check left programs running.", "machine", `${itsLog}${held}`, { data });
    if (name === ANSWERS) writeFileSync(join(work, LOG_OF), name, { mode: 0o600 });
    return { got, log, seconds: seconds() };
  }), () => new CliError("kit_busy", "A check of this kit is running already.", "refused", "Nothing was started. Read its result with --last once it has ended."));
}

/** The sha256 of the kit's own manifest.json, as its signed list has it. */
export const ownSha = (kit: StepKit): string => kit.manifest.files.find(f => f.path === "manifest.json")!.sha256;
/** The library and the packages beside it, by name and version, as the kit's check looks for each of them. */
export const neededWords = (kit: StepKit): string => {
  const all = [kit.step.runtime, ...kit.step.runtime.packages].map(p => `${p.name} ${p.version}`);
  return all.length === 1 ? all[0]! : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
};
export const PACKAGES = "packages.txt";
const ENV_NAME = "kit-env";
/** What these lines leave open: --no-deps looks at no framework, so pip ends well beside a wrong one too. */
const frameToo = ({ runtime }: StepKit["step"]): string => `pip does not look at ${runtime.name} here. Beside another version than ${runtime.version}\nit installs all this, and the check ends the same way again.`;
/** Some systems ship venv without the part that puts pip into a new environment. pip of the Python around it serves both. */
export const NO_ENSUREPIP = "If venv has no ensurepip here, add --without-pip to the first line.\nThe second line then uses the pip that you have.";

/** How a line for the person names the Python that was found: one of ours has another name than their own. */
export const pythonWord = (env: Env): string => { const found = pythonOf(env); return found !== null && isOwnPython(found, env) ? shellQuote(found) : "python3"; };
/**
 * Whether a line that installs goes into the environment that is active in this shell. Where the Python that counts is one of
 * ours it never does: its files are held to a list, so one that an installer changed is not started any more, and one that is
 * laid anew has lost what was installed. Then an environment of its own is made around it.
 */
export const intoActive = (env: Env): boolean => Boolean(env.VIRTUAL_ENV || env.CONDA_PREFIX) && pythonWord(env) === "python3";
/**
 * pip as every line of ours starts it. -s: a package that lies in the user's own folder is not there for a kit's programs,
 * which have a home of their own. pip would count it as installed and leave it out, and the same check would end the same
 * way again. --ignore-installed is no way out: over an older version in the same environment it leaves both on record.
 */
export const pipInstall = (python: string): string => `${python} -s -m pip install`;
/** An environment of its own around one install, for whoever has none active: what they have stays as it is. */
export const inNewEnv = (env: Env, install: (python: string) => string): string[] => [`${pythonWord(env)} -m venv --system-site-packages ${ENV_NAME}`, install(`${ENV_NAME}/bin/python3`), `. ${ENV_NAME}/bin/activate`];

/**
 * How a person installs what a kit needs beside the framework, or null for a kit without that list. Every package stands
 * there with the digests of its files, and nothing is built from source, since that would run a program of the package's.
 * Never run by this CLI: the person does, where their company's own mirror counts too.
 *
 * Whoever has the framework in an environment of its own installs into that one: a new environment made from inside it
 * sees the system's Python and not theirs.
 *
 * `say` and `then` are for a check that found no Python that fits. `maybe` is for whoever has not looked: a condition, never a step.
 */
export function packageLines(kit: StepKit, env: Env): { say: string; maybe: string; lines: string[]; then: string } | null {
  if (!kit.manifest.files.some(f => f.path === PACKAGES)) return null;
  const install = (python: string) => `${pipInstall(python)} --no-deps --require-hashes --only-binary :all: -r ${shellQuote(join(kit.dir, PACKAGES))}`;
  return intoActive(env)
    ? { say: "This line adds the packages to the Python environment that is active in this shell. It can change their versions there:", maybe: "Only if packages are missing here, this line adds them to the active Python,\nin the versions that the kit needs:", lines: [install("python3")], then: frameToo(kit.step) }
    : { say: "These lines add the packages in an environment of their own, which sees the framework you have and leaves your Python as it is:", maybe: "Only if packages are missing here, these lines add them in an environment\nof their own, which leaves your Python as it is:", then: `${NO_ENSUREPIP}\n${frameToo(kit.step)}`,
      lines: inNewEnv(env, install) };
}
/** The Python that this kit's check runs in: the shell's, unless the copy of a program names its own (own/program-kit.ts). */
export function kitPython(kit: StepKit, env: Env): string | null {
  const its = programOf(kit)?.itsPython(kit, env);
  return its === undefined ? pythonOf(env) : its;
}
/** Before that Python is started: as root only one that nobody else can change. */
export function holdPython(kit: StepKit, env: Env): void {
  const open = programOf(kit)?.pythonOpen(kit, env);
  if (open) throw open;
}
/** What to do where one of them is not in the Python that was found. */
export function withRuntime(kit: StepKit, env: Env = process.env): string {
  // Its papers name no package: what the program needs, the person's own Python has.
  const program = programOf(kit);
  if (program) return program.withPython(kit, env);
  const p = packageLines(kit, env);
  return p === null ? `Activate the Python environment that has ${neededWords(kit)}, then run the same check again.`
    : `The kit needs ${neededWords(kit)}. ${p.say}\n${p.lines.map(l => `  ${l}`).join("\n")}\nThen run the same check again in that shell. ${p.then}`;
}

export const noPython = (kit: StepKit, env: Env = process.env): CliError => new CliError("kit_step_failed", `${programOf(kit)?.itsPython(kit, env) === null ? "The Python that the copy of your program was made with is not there any more" : "No Python was found on this machine's PATH"}, so the kit's check was not started.`, "machine", `Nothing ran. ${withRuntime(kit, env)}`);

/** Whether the last whole test left an answer. */
export const wholeKept = (work: string): boolean => existsSync(keptPath(work, RESULT));
/** Whether the last first look left an answer. */
export const lookKept = (work: string): boolean => existsSync(keptPath(work, LOOK));
function keptAt(kit: StepKit, env: Env, name: string): StepAnswer | null {
  let text: string;
  try { text = readFileSync(keptPath(ensureVerifyWork(kit.manifest.kit_id, env), name), "utf8"); } catch (e) { if (e instanceof CliError) throw forRun(e, kit.manifest.run_id); return null; }
  let a: StepAnswer;
  try { a = readAnswer(text, ownSha(kit), kit.step.answers.grade, { replay: replayCall(kit.step) !== null, saved: true }); }
  catch (e) {
    // An old pass counts as no result. It must not hide a new look or a standing refusal.
    if (e instanceof CliError && e.code === "verify_not_run") return null;
    throw e;
  }
  if (a.quick !== (name === LOOK)) throw unread("quick");
  return a;
}
/** The most recent test can differ from the one that decides whether the kit may run. The examples have
 * their own end time. The other checks already name their last result beside the log. What it says where the original
 * answered every call of that test, or null. */
export function originalOnlyHere(kit: StepKit, env: Env, work: string, still: Holds, last: StepAnswer | null, examples: { ended_ms: number; says: string | null; on: string } | null): string | null {
  try {
    // The log marker is optional. Without it use the saved verdict only if its result file is still here.
    const marker = join(work, LOG_OF), marked = existsSync(marker);
    const saved = !last || last.fell ? null : last.beside ? BESIDE : last.quick ? LOOK : RESULT;
    const name = marked ? readFileSync(marker, "utf8") : saved;
    if (name !== LOOK && name !== RESULT && name !== BESIDE && name !== ANSWERS && name !== null) return null;
    if (examples && (!name || examples.ended_ms > statSync(marked ? marker : keptPath(work, name)).mtimeMs)) return still(examples.on) ? examples.says : null;
    if (!name || !existsSync(keptPath(work, name))) return null;
    if (name === ANSWERS) { const kept = answersKept(kit, env); return kept?.word === "kernel_silent" ? silentSays(kept) : null; }
    if (!still(name === BESIDE ? BESIDE_ON : CHECK_ON)) return null;
    const a = name === saved ? last : name === BESIDE ? besideKept(kit, env) : keptAt(kit, env, name);
    return a?.word === "kernel_silent" && (a.file.manifest_sha256 === null || a.file.manifest_sha256 === ownSha(kit)) ? silentSays(a) : null;
  } catch { return null; }
}

/** The answer of the whole test here, or null. It alone is ever sent. After one that was broken off an earlier refusal is still its answer. */
export const wholeAnswer = (kit: StepKit, env: Env): StepAnswer | null => keptAt(kit, env, RESULT) ?? keptAt(kit, env, REFUSED);
/** The answer of the first look here, or null: none, or one that nobody can read. */
export const lookAnswer = (kit: StepKit, env: Env): StepAnswer | null => { try { return keptAt(kit, env, LOOK); } catch { return null; } };
/**
 * What was kept of a look at the answers alone, beside something else that held the GPU (kit/step-answers.ts): how it ended and
 * how many requests were asked. A gain that was seen there is no gain, so none is kept. `answers_held`: whichever was faster.
 */
export interface AnswersLook { word: string; seconds: number; asked: number | null; outside: number | null; replayed?: true; timings_discarded?: true }
export const ANSWERS = "step-answers-look.json", ANSWERS_SCHEMA = "rightnow-step-answers-look.v1";
export function answersKept(kit: StepKit, env: Env): AnswersLook | null {
  try {
    const o = JSON.parse(readFileSync(join(ensureVerifyWork(kit.manifest.kit_id, env), ANSWERS), "utf8")) as Record<string, unknown>, count = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
    if (o.schema !== ANSWERS_SCHEMA || o.manifest_sha256 !== ownSha(kit) || typeof o.word !== "string" || (o.word !== "answers_held" && o.word !== "unknown" && !Object.hasOwn(WORDS, o.word)) || !count(o.seconds)) return null;
    if (o.word === "answers_held" && !cleanEnd(o)) return null;
    if (o.replayed === true && (!count(o.asked) || !o.asked || !replayCall(kit.step))) return null;
    if (count(o.outside) && (!count(o.asked) || o.outside > o.asked)) return null;
    return { word: o.word, seconds: o.seconds, asked: count(o.asked) ? o.asked : null, outside: count(o.outside) ? o.outside : null,
      ...(o.replayed === true && { replayed: true as const }), ...(o.timings_discarded === true && { timings_discarded: true as const }) };
  } catch { return null; }
}
/** Other answers are other answers, whatever else ran: after them no pass stands. Every other end of that look says nothing for or against the kit's use. */
function otherAnswers(kit: StepKit, env: Env): StepAnswer | null {
  const a = answersKept(kit, env);
  return a?.word !== "different_answers" ? null : { quick: true, seconds: a.seconds, word: a.word, verdict: "failed", gain_at_least: null, gain_middle: null, settings_gain: null, asked: a.asked, outside: a.outside, file: { manifest_sha256: ownSha(kit), started_epoch: 0 } };
}
/** Before such a look: its own older answer and what an ended check left. It touches no answer of the kit's own tests. */
export function forgetAnswers(kit: StepKit, work: string, env: Env): void {
  rememberMismatch(kit, env);
  const before = readDetached(kit, env);
  for (const f of [ANSWERS, ANSWERS + ".part", LOG, LOG_OF, ...(before && !detachedAlive(before) ? [DETACH_RECORD, DETACH_OUT] : [])]) rmSync(join(work, f), { force: true });
}
/** The last look beside the person's own server, or null: none, or one of which nobody knows beside what it was. */
export function besideKept(kit: StepKit, env: Env): StepAnswer | null {
  try {
    const work = ensureVerifyWork(kit.manifest.kit_id, env), a = readAnswer(readFileSync(keptPath(work, BESIDE), "utf8"), ownSha(kit), kit.step.answers.grade, { saved: true });
    const on = a.measured ?? JSON.parse(readFileSync(join(work, BESIDE_ON), "utf8")) as { port?: unknown; started_ms?: unknown };
    return a.quick && typeof on.port === "number" && typeof on.started_ms === "number" ? { ...a, beside: { port: on.port, started_ms: on.started_ms } } : null;
  } catch { return null; }
}
/**
 * What stands for this kit here, or null. The whole test asked many more requests, so a first look never lifts what it said,
 * and takes a pass away only where the kit failed: other answers, or a kit that did not run. Where the whole test ended
 * without a word about the kit (no memory, stopped, unsteady and the like), the look is what stands.
 *
 * A look beside the person's own server is held to another program, so it stands only for a kit that cannot start the
 * original: it has no other look. For each other kit it lifts nothing. Where the kit itself failed in it, no pass stands.
 *
 * Where the kit once did not run to its end here, a pass stands only from a whole test after that, and an end without a
 * word about the kit is marked, so that nobody starts it by a yes of their own.
 */
export function lastAnswer(kit: StepKit, env: Env): StepAnswer | null {
  const locked = mismatchHere(kit, env);
  const refusal: StepAnswer = { quick: true, seconds: 0, word: "different_answers", verdict: "failed",
    gain_at_least: null, gain_middle: null, settings_gain: null, asked: null, outside: null, file: { manifest_sha256: ownSha(kit), started_epoch: 0 } };
  if (!existsSync(verifyWork(kit.manifest.kit_id, env))) return locked ? refusal : null;
  if (kit.step.check.full_s === null) {
    const beside = besideKept(kit, env);
    return locked && beside?.word !== "different_answers" ? refusal : beside;
  }
  let a: StepAnswer | null;
  try { a = ofTheTwo(kit, env); } catch (e) { if (locked) return refusal; throw e; }
  const b = passedHere(a?.verdict) ? besideKept(kit, env) : null;
  const now = b?.verdict === "failed" ? b : (passedHere(a?.verdict) || a === null || silent(a) ? otherAnswers(kit, env) : null) ?? a, says = now !== null && !passedHere(now.verdict);
  if (locked && now?.word !== "different_answers") return refusal;
  if (says && !silent(now)) return now;
  const fell = fellIn(kit, ensureVerifyWork(kit.manifest.kit_id, env), KIT_FELL);
  if (fell === null) return now;
  let look: StepAnswer | null = null;
  try { look = keptAt(kit, env, LOOK); } catch { /* One that nobody can read passed nothing. */ }
  return says ? { ...now, fell: "before" } : { ...fell, fell: passedHere(look?.verdict) ? "passed_since" : "before" };
}
/** Whether a test ended without a word about the kit. */
const silent = (a: StepAnswer): boolean => a.verdict === "not_comparable" && !STANDS.includes(a.word);
function ofTheTwo(kit: StepKit, env: Env): StepAnswer | null {
  const whole = wholeAnswer(kit, env);
  let look: StepAnswer | null;
  try { look = keptAt(kit, env, LOOK); } catch (e) { if (whole === null) throw e; look = null; }
  if (!whole || !look) return whole ?? look;
  return silent(whole) || (whole.verdict === "verified" && look.verdict === "failed") ? look : whole;
}
