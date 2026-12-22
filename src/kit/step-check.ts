import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, createReadStream, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CliError, forRun, writeLast } from "../core/errors.ts";
import { event, fmt, shellQuote, type Io } from "../core/output.ts";
import { uniqueNames } from "./contract.ts";
import { DETACH_OUT, DETACH_RECORD, detachedAlive, gpuStep, lockAt, LOCK, readDetached, STEP_ENV, type StepKit } from "./local.ts";
import { STEP_MARK, stepMark, StepProcesses } from "./started.ts";
import type { Plain } from "./plain.ts";
import { pctOf, STEP_CHECK, type StepManifest } from "./step.ts";
import { ensureVerifyWork } from "./uk.ts";

/**
 * A step kit's own check on this machine: `check.py`, the one program of the kit that this CLI starts. It times the
 * original and the step beside each other, compares their answers and writes one closed answer (rightnow-step-check.v1).
 * It is started only once the kit's files, the machine, its GPUs and every file of the model are what the kit names, and
 * it sends nothing. Its own output goes to a log that this CLI neither prints nor hands on: a person or an agent reads
 * this CLI's words over closed words and numbers.
 */
export const CHECK_SCHEMA = "rightnow-step-check.v1";
const RESULT = "step-check.json", LOG = "step-check.log";
export const checkLog = (work: string): string => join(work, LOG);

type Env = Record<string, string | undefined>;
export type StepVerdict = "verified" | "below_our_measure" | "failed" | "not_comparable";

/** What each word of the check comes to, and what is said of it. A word that is not here says nothing about the kit. */
export const WORDS: Readonly<Record<string, readonly [StepVerdict, string]>> = {
  kernel_gain: ["verified", "faster on this machine too, and its answers held"],
  no_gain: ["below_our_measure", "the kit was not surely faster on this machine"],
  settings_only: ["below_our_measure", "settings alone gave the gain on this machine, and the kit added nothing sure to it"],
  different_answers: ["failed", "answers broke the kit's rule on this machine. Do not use the kit here"],
  stock_failed: ["not_comparable", "the original model itself did not run to its end here. That says nothing about the kit"],
  candidate_failed: ["failed", "the kit did not run to its end on this machine. Do not use it here"],
  changed_kit: ["failed", "a file of the kit is not the one that was judged. Pull the kit again"],
  no_runtime: ["not_comparable", "the Python that was found here lacks the kit's library, or a package beside it"],
  no_memory: ["not_comparable", "the GPU had too little free memory for the check"],
  stopped: ["not_comparable", "the check was stopped before it finished"],
  unsteady: ["not_comparable", "something else used this machine during the check. That says nothing about the kit"],
  check_failed: ["not_comparable", "the check itself failed. That says nothing about the kit"],
  open_door: ["not_comparable", "the kit's server did something that a server has to refuse, so nothing was measured. That is a fault of the kit: do not start it"],
  no_network: ["not_comparable", "this machine gives no way to keep the kit's programs off the network, so nothing was measured. Its log says why"],
  stock_not_repeatable: ["not_comparable", "the original does not give the same answer twice on this machine, so nothing can be held to it"],
};
const UNKNOWN = ["not_comparable", "the check ended in a way that this version of rightnow does not know. That says nothing about the kit"] as const;

export interface StepAnswer {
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
  /** As the check wrote them, for the report alone (answerFile). */
  file: { manifest_sha256: string | null; started_epoch: number };
}

/** The check's file once more, member by member, from what was read of it. */
export const answerFile = (a: StepAnswer) => ({ schema: CHECK_SCHEMA, ...a.file, seconds: a.seconds, quick: a.quick, word: a.word, gain_at_least: a.gain_at_least, gain_middle: a.gain_middle, settings_gain: a.settings_gain, asked: a.asked, outside: a.outside });

const MEMBERS = ["schema", "manifest_sha256", "started_epoch", "seconds", "quick", "word", "gain_at_least", "gain_middle", "settings_gain", "asked", "outside"];
const unread = (what: string): CliError => new CliError("verify_output_invalid", `The kit's check wrote a result this CLI cannot read (${what}).`, "machine",
  writeLast("Nothing was sent. Update the CLI with the installer, then run the check again."));

/** The check's one file, member by member. `own` is the sha256 of the manifest.json that this CLI opened. */
export function readAnswer(text: string, own: string, grade: StepManifest["answers"]["grade"]): StepAnswer {
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw unread("not JSON"); }
  if (typeof v !== "object" || v === null || Array.isArray(v) || !uniqueNames(text)) throw unread("not one object");
  const o = v as Record<string, unknown>;
  if (o.schema !== CHECK_SCHEMA) throw unread("schema");
  if (Object.keys(o).length !== MEMBERS.length || !MEMBERS.every(k => Object.hasOwn(o, k))) throw unread("members");
  const whole = (k: string, most: number): number => { const n = o[k]; if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > most) throw unread(k); return n; };
  const gain = (k: string): number | null => { const n = o[k]; if (n === null) return null; if (typeof n !== "number" || !Number.isFinite(n) || n <= -1 || n > 1e6) throw unread(k); return n; };
  if (typeof o.quick !== "boolean") throw unread("quick");
  if (typeof o.word !== "string" || !/^[a-z][a-z_]{0,39}$/.test(o.word)) throw unread("word");
  if (o.manifest_sha256 !== null && (typeof o.manifest_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(o.manifest_sha256))) throw unread("manifest_sha256");
  const known = Object.hasOwn(WORDS, o.word), [verdict] = known ? WORDS[o.word]! : UNKNOWN;
  const out: StepAnswer = { quick: o.quick, seconds: whole("seconds", 30 * 86_400), word: known ? o.word : "unknown", verdict,
    gain_at_least: gain("gain_at_least"), gain_middle: gain("gain_middle"), settings_gain: gain("settings_gain"),
    asked: o.asked === null ? null : whole("asked", 1e9), outside: o.outside === null ? null : whole("outside", 1e9),
    file: { manifest_sha256: o.manifest_sha256 as string | null, started_epoch: whole("started_epoch", 1e12) } };
  if ((out.asked === null) !== (out.outside === null) || (out.outside ?? 0) > (out.asked ?? 0)) throw unread("asked");
  if (out.word !== "kernel_gain") return { ...out, gain_at_least: null };
  // The one word that lets a person rely on the kit is taken only whole: of this very kit, with its figures.
  if (o.manifest_sha256 !== own) throw unread("another kit");
  if (out.gain_at_least === null || out.gain_at_least <= 0 || out.gain_middle === null || out.gain_middle < out.gain_at_least) throw unread("gain");
  if (!out.asked || (grade === "identical" && out.outside !== 0)) throw unread("asked");
  return out;
}

export const answerWords = (a: StepAnswer): string => (Object.hasOwn(WORDS, a.word) ? WORDS[a.word]! : UNKNOWN)[1];
/** The figures as this CLI answers them: in percent, never the bare gain. */
export const answerFigures = (a: StepAnswer) => ({ gain_pct_at_least: a.gain_at_least === null ? null : pctOf(a.gain_at_least),
  gain_pct_middle: a.gain_middle === null ? null : pctOf(a.gain_middle), gain_pct_with_settings_alone: a.settings_gain === null ? null : pctOf(a.settings_gain) });

/** The sha256 of a file, a piece at a time: the weights of a model are larger than this machine's memory. */
async function fileSha(path: string, signal?: AbortSignal): Promise<string> {
  const h = createHash("sha256");
  for await (const piece of createReadStream(path, { highWaterMark: 4 << 20, ...(signal && { signal }) })) h.update(piece as Buffer);
  return h.digest("hex");
}

/** How the model's folder is had that the kit was judged with. */
export const getModel = (kit: StepKit): string => `Get the revision the kit names, then pass its folder with --model: hf download ${kit.step.model.repo} --revision ${kit.step.model.revision}`;

/**
 * Every file that the original was loaded from, by size first and then whole. The names come from the kit, so only
 * their number is said: a name is by its shape alone, and a shape can hold a sentence. `sizes` ends after the sizes, for a
 * command that has to answer at once.
 */
export async function holdModel(kit: StepKit, folder: string, io: Io, sizes = false): Promise<void> {
  const files = kit.step.model.files, data = { run: kit.manifest.run_id, kit_dir: kit.dir, model_dir: folder, revision: kit.step.model.revision };
  const get = getModel(kit);
  let missing = 0, other = 0;
  for (const f of files) {
    try {
      const s = statSync(join(folder, f.path));
      if (!s.isFile() || s.size !== f.bytes) other++;
    } catch { missing++; }
  }
  if (missing + other > 0) {
    throw new CliError("model_files_missing", `The model folder is not the one the kit was judged with: of its ${fmt(files.length)} files ${fmt(missing)} are missing and ${fmt(other)} have another size.`, "usage",
      `Nothing was started. ${get}`, { data: { ...data, files: files.length, missing, other } });
  }
  if (sizes) return;
  const bytes = files.reduce((n, f) => n + f.bytes, 0);
  if (!io.json && bytes > 2e9) io.err(`Comparing the model's files with the ones the kit was judged with (${fmt(Math.round(bytes / 1e9))} GB).`);
  for (const f of files) {
    let sha: string;
    try {
      sha = await fileSha(join(folder, f.path), io.signal);
    } catch {
      if (io.signal?.aborted) throw cancelled();
      sha = "";
    }
    if (sha !== f.sha256) other++;
  }
  if (other > 0) {
    throw new CliError("model_revision_differs", `The model folder is not the one the kit was judged with: ${fmt(other)} of its ${fmt(files.length)} files ${other === 1 ? "is another one" : "are other ones"}.`, "usage",
      `Nothing was started. ${get}`, { data: { ...data, files: files.length, missing, other } });
  }
}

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

/** The longest the check may take: four times what it took our judge, and never under two hours. It only ends one that hangs. */
export const checkLimitS = (s: StepManifest["check"]): number => Math.min(86_400, Math.max(7200, 4 * s.full_s));

export interface CheckRun { answer: StepAnswer; log: string; seconds: number }
export interface CheckOptions { io: Io; env: Env; before?: (work: string) => void; timeoutMs?: number; stopAfterMs?: number; stopMs?: number; python?: string; plain?: Plain | null;
  /** A check in the background has no terminal to lose: a hangup does not stop it. */
  hangup?: "ignore" }
/** The machine's Python, as the check and the server start it. */
export const pythonOf = (env: Env): string | null => { const path = { PATH: env.PATH ?? "" }; return Bun.which("python3", path) ?? Bun.which("python", path); };

/** Before a check starts: no older answer stands for it, and no older check in the background that ended. */
export function forgetCheck(kit: StepKit, work: string, env: Env): void {
  const before = readDetached(kit, env);
  for (const f of [RESULT, RESULT + ".part", ...(before && !detachedAlive(before) ? [DETACH_RECORD, DETACH_OUT] : [])]) rmSync(join(work, f), { force: true });
}

/** Start the kit's check and wait for its end. Nothing it started runs when this returns, or its numbers are named. */
export async function runCheck(kit: StepKit, model: string, o: CheckOptions): Promise<CheckRun> {
  const { io, env, plain } = o, work = ensureVerifyWork(kit.manifest.kit_id, env), kept = join(work, RESULT), at = plain?.home ?? work, file = join(at, RESULT), log = checkLog(work);
  const python = o.python ?? pythonOf(env);
  if (!python) throw noPython(kit);
  return lockAt(join(work, LOCK), () => gpuStep(async () => {
    if (io.signal?.aborted) throw cancelled();
    forgetCheck(kit, work, env);
    o.before?.(work);
    const fd = openSync(log, "w", 0o600), started = performance.now(), limitMs = o.timeoutMs ?? checkLimitS(kit.step.check) * 1000, mark = stepMark();
    const seconds = () => Math.round((performance.now() - started) / 1000), about = kit.step.check.full_s;
    event(io, { event: "started", step: "verify", log, limit_s: Math.round(limitMs / 1000) });
    let told = 0;
    const beat = setInterval(() => {
      if (io.json) event(io, { event: "running", step: "verify", seconds: seconds(), limit_s: Math.round(limitMs / 1000) });
      else if (++told % 10 === 0) io.err(`Still measuring: ${Math.round(seconds() / 60)} min of about ${Math.max(1, Math.round(about / 60))}.`);
    }, 30_000);
    let why: "stopped" | "timeout" | null = null, child: ReturnType<typeof spawn> | undefined, kill: ReturnType<typeof setTimeout> | undefined;
    // The check ends what it started and writes its answer: so it alone is asked, and its helpers only when it does not.
    const stop = (reason: "stopped" | "timeout") => {
      if (why !== null) return;
      why = reason;
      if (reason === "stopped" && !io.json) io.err("Stopping. The check has to free the GPU first. That can take a minute.");
      child?.kill("SIGTERM");
      kill = setTimeout(() => child?.kill("SIGKILL"), o.stopMs ?? 60_000);
    };
    const pressed = () => stop("stopped"), signals = (["SIGINT", "SIGTERM", "SIGHUP"] as const).filter(s => s !== "SIGHUP" || o.hangup !== "ignore");
    for (const s of signals) process.on(s, pressed);
    io.signal?.addEventListener("abort", pressed);
    const limit = setTimeout(() => stop("timeout"), limitMs), test = o.stopAfterMs === undefined ? undefined : setTimeout(pressed, o.stopAfterMs);
    let watch: ReturnType<typeof setInterval> | undefined, left: number[] = [];
    try {
      const words = [python, "-B", join((plain?.kit ?? kit).dir, STEP_CHECK), "--weights", model, "--out", file, "--tied"], [first, ...rest] = plain?.words(words) ?? words;
      const own = child = spawn(first!, rest, { cwd: at, env: plain?.env(checkEnv(env, mark)) ?? checkEnv(env, mark), stdio: ["pipe", fd, fd], detached: true });
      // Held open and never written to: when this CLI is gone, however it went, the check reads its end and stops.
      own.stdin?.on("error", () => undefined);
      const ended = new Promise<void>((done, fail) => { own.once("exit", () => done()); own.once("error", fail); });
      const processes = process.platform === "linux" && own.pid ? StepProcesses.of(own.pid, mark, plain?.id) : null;
      if (processes) watch = setInterval(() => processes.look(), 2_000);
      await ended;
      clearInterval(watch);
      if (processes) left = await processes.end(2_000, 30_000);
    } catch {
      throw new CliError("kit_step_failed", "The kit's check could not start.", "machine", `Nothing ran. ${withRuntime(kit)}`);
    } finally {
      for (const t of [limit, test, kill]) clearTimeout(t);
      clearInterval(beat);
      clearInterval(watch);
      for (const s of signals) process.off(s, pressed);
      io.signal?.removeEventListener("abort", pressed);
      closeSync(fd);
    }
    const held = left.length === 0 ? "" : ` ${left.length === 1 ? "Process" : "Processes"} ${left.join(", ")}, started by this check, still run and may hold the GPU. To end them: kill -9 ${left.join(" ")}`;
    const data = { log, ...(left.length > 0 && { still_running: left }) };
    if (why === "stopped" || why === "timeout") {
      for (const f of [file, file + ".part"]) rmSync(f, { force: true });
      if (why === "timeout") throw new CliError("kit_step_timeout", `The kit's check ran past its limit of ${Math.round(limitMs / 1000)} s and was stopped.`, "machine", `Its log: ${log}.${held}`, { data });
      const e = cancelled();
      throw held ? new CliError(e.code, e.message, e.exit, `${e.hint}${held}`, { retry: false, data }) : e;
    }
    let text: string;
    try {
      text = plain ? plain.take(RESULT) : readFileSync(file, "utf8");
    } catch {
      throw new CliError("verify_output_missing", "The kit's check ended without writing its result.", "machine", `Nothing was sent. Its log: ${log}. Run the same check again on a GPU that is not in use.${held}`, { data });
    }
    if (held) {
      // It ended in an error, so a later read gives no result of it either.
      rmSync(file, { force: true });
      throw new CliError("kit_step_failed", "The kit's check left programs running.", "machine", `Its log: ${log}.${held}`, { data });
    }
    const answer = readAnswer(text, ownSha(kit), kit.step.answers.grade);
    if (plain) writeFileSync(kept, text, { mode: 0o600 });
    return { answer, log, seconds: seconds() };
  }), () => new CliError("kit_busy", "A check of this kit is running already.", "refused", "Nothing was started. Read its result with --last once it has ended."));
}

/** The sha256 of the kit's own manifest.json, as its signed list has it. */
const ownSha = (kit: StepKit): string => kit.manifest.files.find(f => f.path === "manifest.json")!.sha256;
/** The library and the packages beside it, by name and version, as the kit's check looks for each of them. */
export const neededWords = (kit: StepKit): string => {
  const all = [kit.step.runtime, ...kit.step.runtime.packages].map(p => `${p.name} ${p.version}`);
  return all.length === 1 ? all[0]! : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
};
const PACKAGES = "packages.txt", ENV_NAME = "kit-env";
/** What pip's own sentence means here. It stops before it installs anything. */
const PINNED = "pip stops with \"all requirements must have their versions pinned\" where the framework is missing or another version than the kit was made for. Then nothing was installed.";
/**
 * How a person installs what a kit needs beside the framework, or null for a kit without that list. Every package stands
 * there with the digests of its files, and nothing is built from source, since that would run a program of the package's.
 * Never run by this CLI: the person does, where their company's own mirror counts too.
 *
 * Whoever has the framework in an environment of its own installs into that one: a new environment made from inside it
 * sees the system's Python and not theirs.
 */
export function packageLines(kit: StepKit, env: Env): { say: string; lines: string[]; then: string } | null {
  if (!kit.manifest.files.some(f => f.path === PACKAGES)) return null;
  const install = (python: string) => `${python} -m pip install --require-hashes --only-binary :all: -r ${shellQuote(join(kit.dir, PACKAGES))}`;
  return env.VIRTUAL_ENV || env.CONDA_PREFIX
    ? { say: "This line adds the packages to the Python environment that is active in this shell. It can change their versions there:", lines: [install("python3")], then: PINNED }
    : { say: "These lines add the packages in an environment of their own, which sees the framework you have and leaves your Python as it is:", then: PINNED,
      lines: [`python3 -m venv --system-site-packages ${ENV_NAME}`, install(`${ENV_NAME}/bin/python3`), `. ${ENV_NAME}/bin/activate`] };
}
/** What to do where one of them is not in the Python that was found. */
export function withRuntime(kit: StepKit, env: Env = process.env): string {
  const p = packageLines(kit, env);
  return p === null ? `Activate the Python environment that has ${neededWords(kit)}, then run the same check again.`
    : `The kit needs ${neededWords(kit)}. ${p.say}\n${p.lines.map(l => `  ${l}`).join("\n")}\nThen run the same check again in that shell. ${p.then}`;
}

export const noPython = (kit: StepKit): CliError => new CliError("kit_step_failed", "No Python was found on this machine's PATH, so the kit's check was not started.", "machine", `Nothing ran. ${withRuntime(kit)}`);

/** The result of the last check of this kit here, or null. */
export function lastAnswer(kit: StepKit, env: Env): StepAnswer | null {
  let text: string;
  try { text = readFileSync(join(ensureVerifyWork(kit.manifest.kit_id, env), RESULT), "utf8"); } catch (e) { if (e instanceof CliError) throw forRun(e, kit.manifest.run_id); return null; }
  return readAnswer(text, ownSha(kit), kit.step.answers.grade);
}
