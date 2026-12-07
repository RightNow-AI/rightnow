import { authed, current, type Session } from "../auth/session.ts";
import { installCommand } from "../api/client.ts";
import { CliError, tellPerson, usage } from "../core/errors.ts";
import { ERRORS, isErrorCode } from "../core/codes.ts";
import type { Command, Param } from "../commands.ts";
import { bool, only, str, type Parsed } from "../core/args.ts";
import { spawn } from "node:child_process";
import { closeSync, existsSync, fstatSync, openSync, readFileSync, rmSync } from "node:fs";
import { pathArg, positional } from "../core/files.ts";
import { fmt, nextLine, nextStep, selfArgv, selfBin, shellQuote, table, type Io, type Next, type Result } from "../core/output.ts";
import { doctor, type Report } from "../machine/doctor.ts";
import { marks, rows as styleRows } from "../core/style.ts";
import { WORDS } from "../verify/verdict.ts";
import { bodySha, buildVerify, readVerifyOut, VERDICTS, type LoadRow, type Side, type Verdict, type VerifyBody } from "../verify/report.ts";
import { KIT_KEYS } from "./keys.ts";
import { MANIFEST_FILE } from "./pull.ts";
import { basename, dirname, join, resolve } from "node:path";
import { HOME_FILE, readHome } from "./home.ts";
import {
  ALLOW_UNREAD_FLAG,
  claimDetach,
  DETACH_OUT,
  DETACH_RECORD,
  DETACHED_ENV,
  detachedAlive,
  detachedEnd,
  detachedPhase,
  gpuGuard,
  hasVerifyOut,
  hfSnapshot,
  holdGpus,
  LOCK,
  lockHolder,
  modelFolder,
  openKit,
  processStart,
  programArgv,
  programLimitS,
  readDetached,
  requireLinux,
  resolveModel,
  runStep,
  verifyOutTime,
  verifyRunning,
  writeDetached,
  type Detached,
  type DetachPhase,
  type LocalKit,
  type ModelFrom,
  type ProgramName,
  type StepRun,
} from "./local.ts";
import type { Manifest } from "./manifest.ts";
import { sendReport, verifyCrashed } from "./report.ts";
import { ensureVerifyWork, verifyWork, type UkKit } from "./uk.ts";

/**
 * The kit on this machine: `kit check`, `kit warm`, `kit serve`, `kit verify` and `kit rollback`. Each first checks the
 * kit folder again against its signed list (kit/local.ts), then runs only the kit's own program for that word
 * (kit/uk.ts). The CLI installs, measures and grades nothing itself.
 */

type State = "true" | "false" | "unknown";
export interface Fits { gpu: State; engine: State }
export type { Side };

/** A GPU type as a kit names it (fit.gpu) or doctor reads it (sm): its digits, and the letter after them, if any. */
const SM = /^sm_([0-9]{2,3})([a-z]?)$/;

/**
 * How this machine's GPUs compare with the kit's, and by what. By type when both the kit's own GPU type (its signed
 * manifest.json's fit.gpu) and this machine's (doctor's sm, read on NVIDIA) are known: the same vendor, the same
 * digits and at least the order's GPU count, whatever the card's name says (an NVIDIA B200 SXM6 180GB fits a kit made
 * on an NVIDIA B200), as the kit's own loader decides. A letter after the kit's digits (sm_90a) must match exactly, and
 * a compute capability carries none, so such a kit is compared by name. Else by name, as the order names the GPU.
 */
export function gpuFit(order: Manifest["order"], m: Report, kitGpu?: string | null): { state: State; by: "type" | "name" } {
  if (m.os !== "linux") return { state: "false", by: "name" };
  if (!m.gpu) return { state: "unknown", by: "name" };
  const kit = kitGpu ? SM.exec(kitGpu) : null;
  const here = m.gpu.vendor === "nvidia" && m.gpu.sm ? SM.exec(m.gpu.sm) : null;
  const enough = m.gpu.vendor === order.gpu_vendor && m.gpu.count >= order.gpu_count;
  if (kit && here && kit[2] === here[2]) return { state: enough && Number(kit[1]) === Number(here[1]) ? "true" : "false", by: "type" };
  return { state: enough && m.gpu.name.toLowerCase() === order.gpu_name.toLowerCase() ? "true" : "false", by: "name" };
}

/**
 * Does this machine match what the kit was made for? Shown, never a refusal, except by `rightnow update`: the kit's own
 * steps decide. A machine that is not Linux never fits, since a kit's programs run only there. `kitGpu` is the kit's
 * own GPU type (kit.uk.fit.gpu): with it the GPU is compared by type when this machine's is read (gpuFit).
 */
export function fits(order: Manifest["order"], m: Report, kitGpu?: string | null): Fits {
  const gpu = gpuFit(order, m, kitGpu).state;
  const engine: State = !m.engine ? "unknown" : m.engine.name === order.engine && m.engine.version === order.engine_version ? "true" : "false";
  return { gpu, engine };
}

/** What the GPU was compared on, in a person's words. */
function comparedText(order: Manifest["order"], m: Report, kitGpu: string): string {
  const n = `at least ${order.gpu_count} GPU${order.gpu_count === 1 ? "" : "s"}`;
  return gpuFit(order, m, kitGpu).by === "type" ? `the GPU type (${kitGpu}) and ${n}` : `the GPU name (${order.gpu_name}) and ${n}`;
}

function fitText(k: LocalKit, f: Fits, m: Report): string {
  const o = k.manifest.order;
  const made = `made for ${o.gpu_count}x ${o.gpu_name} with ${o.engine} ${o.engine_version}`;
  if (m.os !== "linux") return `It was ${made}. A kit runs only on Linux with the GPUs, so it cannot run on this machine.`;
  const compared = m.gpu ? ` Compared: ${comparedText(o, m, k.uk.fit.gpu)}, and the engine build.` : "";
  if (f.gpu === "true" && f.engine === "true") return `It fits this machine (${made}).${compared}`;
  if (f.gpu === "false" || f.engine === "false") {
    const here = f.gpu === "false" && m.gpu ? `GPU: ${m.gpu.count}x ${m.gpu.name}${m.gpu.sm ? ` (${m.gpu.sm})` : ""} here` : m.engine ? `engine: ${m.engine.name} ${m.engine.version} here` : "engine";
    return `It was ${made}. This machine differs (${here}), so its numbers here may not match ours.${compared}`;
  }
  if (!m.gpu) return `It was ${made}. No GPU was read on this machine (nvidia-smi and rocm-smi gave nothing).`;
  return `It was ${made}. The engine on this machine could not be read.${compared}`;
}

export interface KitDeps {
  keys?: Readonly<Record<string, string>>;
  machine?: () => Report;
  session?: () => Promise<Session>;
  env?: Record<string, string | undefined>;
  /** Tests only: whether a terminal or the systemd journal holds this process's output (else stdout and JOURNAL_STREAM are read). */
  attached?: () => boolean;
  timeoutMs?: number;
  stopAfterMs?: number;
  /** Tests only: the command line a detached verify runs this CLI as (the shipped CLI runs itself, selfArgv). */
  self?: readonly string[];
  /** Tests only: the platform a detached verify is asked on. */
  platform?: string;
}

export interface StepOut {
  kit: LocalKit;
  run: StepRun | null;
  fits: Fits;
  machine: Report;
  argv: string[];
  /** The model's folder (its real path), and where it came from. */
  model: string;
  model_from: ModelFrom;
  /** The kit folder or kit home as it was given, absolute. */
  dirArg: string;
}

/**
 * Run warm, serve or rollback. serve and rollback are the engine itself: for a person they run in the foreground until
 * stopped (serverKit says when). Under --json, over MCP and with no terminal nothing runs and the exact line comes back,
 * for the person's own process manager (a tool call that never returns would hang the agent).
 */
type StepOptions = { model?: string; extra?: readonly string[]; io: Io; run?: boolean; allowUnread?: boolean };

export async function stepCommand(dir: string, name: Exclude<ProgramName, "verify">, o: StepOptions, d: KitDeps = {}): Promise<StepOut> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  // Every step, serve and rollback under --json included: the line they give runs only on Linux.
  requireLinux(kit.manifest.run_id);
  return stepOn(kit, dir, name, o, d);
}

async function stepOn(kit: LocalKit, dir: string, name: Exclude<ProgramName, "verify">, o: StepOptions, d: KitDeps): Promise<StepOut> {
  const env = d.env ?? process.env;
  const { folder: model, from: model_from } = resolveModel(o.model, env, kit.uk.model);
  const machine = (d.machine ?? doctor)();
  // warm starts an engine beside whatever runs: never on a GPU in use. serve and rollback are the engine itself.
  if (name === "warm") gpuGuard(machine, kit.manifest.order.gpu_count, env, nextStep(["kit", "warm"], atDir(kit.dir), { model }), o.allowUnread);
  const f = fits(kit.manifest.order, machine, kit.uk.fit.gpu);
  const argv = programArgv(kit, name, o.extra);
  const server = name === "serve" || name === "rollback";
  const out = { kit, fits: f, machine, argv, model, model_from, dirArg: resolve(pathArg(dir)) };
  if (server && (o.run === false || (o.run === undefined && o.io.json))) return { ...out, run: null };
  const run = await runStep(kit, name, { io: o.io, model, extra: o.extra, env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs });
  return { ...out, run };
}

const VERDICT_WORDS: Record<Verdict, string> = {
  verified: WORDS.verified!,
  below_our_measure: WORDS.below_speed!,
  not_comparable: "Shown on the run's page as reported by you: the verdict holds only on the GPU type, engine build and model files the kit was made for.",
  failed: "Recorded. We read every failed verify and fix what is ours.",
};

export interface Verified {
  kit_dir: string;
  run_id: string;
  ran: StepRun | null;
  fits: Fits;
  /** The verify program's own verdict and sentence, on this machine. The sentence is never sent. */
  program: { verdict: Verdict; why: string | null };
  body: VerifyBody;
  sha256: string;
  posted: boolean;
  /** The server's verdict on the posted numbers. */
  verdict: Verdict | "unknown" | null;
  /** The model's folder the verify program read (null with --last). Read on this machine only, never sent. */
  model_folder: string | null;
}

/** Numbers measured where no GPU was read are shown, never sent: refused before hours of measuring, not after. */
function postNeedsGpu(post: boolean, machine: Report): void {
  if (post && !machine.gpu) {
    throw new CliError("no_gpu", "No GPU was read on this machine, so its numbers cannot be sent as a verify.", "machine", "Nothing was measured or sent. Run rightnow doctor --json on the machine with the GPUs. Without --post the numbers are shown and not sent.");
  }
}

/**
 * Under --post only: the kit's verify program crashed (it exited with an error, or ran past its time limit), so RightNow
 * is told with one closed word (kit/report.ts) before the CLI's own error is thrown as it is. Without a session nothing
 * is sent. The error, its exit and its data stay the same whatever the report's answer.
 */
async function reportCrash(crashed: boolean, post: boolean, runId: string, d: KitDeps): Promise<void> {
  if (post && crashed) await sendReport(d.session ?? (() => current()), runId, "kit_verify_failed");
}

export async function verifyCommand(dir: string, o: { model?: string; post: boolean; last: boolean; allowUnread?: boolean }, io: Io, d: KitDeps = {}, opened?: LocalKit): Promise<Verified> {
  const kit = opened ?? (await openKit(dir, d.keys ?? KIT_KEYS));
  if (!o.last) requireLinux(kit.manifest.run_id);
  const machine = (d.machine ?? doctor)();
  postNeedsGpu(o.post, machine);
  const model = o.last ? null : modelFolder(o.model, d.env ?? process.env, kit.uk.model);
  // verify runs the engine twice on this machine's GPUs: never on one in use.
  if (model !== null) gpuGuard(machine, kit.manifest.order.gpu_count, d.env ?? process.env, nextStep(["kit", "verify"], atDir(kit.dir), { model, post: o.post || undefined }), o.allowUnread);
  // The CLI a detached verify runs as has no terminal: a hangup does not stop its program (SIGINT and SIGTERM still do).
  const hangup = (d.env ?? process.env)[DETACHED_ENV] === "1" ? ("ignore" as const) : undefined;
  let ran: StepRun | null = null;
  if (model !== null) {
    try {
      ran = await runStep(kit, "verify", { io, model, env: d.env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, hangup });
    } catch (e) {
      await reportCrash(e instanceof CliError && verifyCrashed(e.code, e.data), o.post, kit.manifest.run_id, d);
      throw e;
    }
  }
  let background: { posted: boolean; verdict: unknown } | null = null;
  if (o.last) {
    // A kept result is read only when no verify of the kit runs (it may be writing it) and one was written. A kit that
    // serves meanwhile is no reason to wait: serve never writes the result.
    if (verifyRunning(kit)) {
      throw new CliError("kit_busy", "A verify of this kit is still running, so its result is not written yet.", "refused", `Read it again with --last when it ends. Its log: ${join(kit.dir, ".rightnow-verify.log")}`);
    }
    try {
      background = detachedEnded(kit);
    } catch (e) {
      // A verify started in the background without --post crashed: --last --post tells RightNow now. One started with
      // --post told it itself, when it crashed.
      const crashed = detachedEnd(kit.manifest.kit_id)?.crashed === true && readDetached(kit.manifest.kit_id)?.post !== true;
      await reportCrash(crashed, o.post, kit.manifest.run_id, d);
      throw e;
    }
    if (!hasVerifyOut(kit)) {
      const next = [verifyNext(kit.dir, knownModel(o.model, d.env ?? process.env, kit.uk.model)?.folder ?? null)];
      throw new CliError("verify_not_run", "No verify result is kept for this kit yet.", "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} first, on a GPU that is not serving.`, { next });
    }
  }
  const m = readVerifyOut(kit);
  const body = buildVerify(kit, m, machine);
  // A detached verify with --post sent these numbers itself: said so, so they are not sent twice.
  if (background?.posted) {
    const v = VERDICTS.includes(background.verdict as Verdict) ? (background.verdict as Verdict) : "unknown";
    return { kit_dir: kit.dir, run_id: kit.manifest.run_id, ran, fits: fits(kit.manifest.order, machine, kit.uk.fit.gpu), program: { verdict: m.verdict, why: m.why }, body, sha256: bodySha(body), posted: true, verdict: v, model_folder: model };
  }
  let verdict: Verified["verdict"] = null;
  if (o.post) {
    try {
      const r = await authed<Record<string, unknown>>(await (d.session ?? current)(), { method: "POST", path: `/optimizations/${kit.manifest.run_id}/verify`, body, timeoutMs: 60_000 });
      verdict = VERDICTS.includes(r.body?.verdict as Verdict) ? (r.body!.verdict as Verdict) : "unknown";
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      // The numbers stay on this machine: they are shown and sent again from there, never measured again for this.
      const show = nextStep(["kit", "verify"], atDir(kit.dir), { last: true });
      const post = postNext(kit.dir);
      const kept = `Nothing was sent. The measured numbers are kept. Show them: ${nextLine(show, true)}. Send them later without measuring again: ${nextLine(post, true)}.`;
      const first = resendFirst(e) ?? e.hint;
      throw new CliError(e.code, e.message, e.exit, first ? `${kept} ${first}` : kept, { next: [post], data: e.data, human: e.human });
    }
  }
  return { kit_dir: kit.dir, run_id: kit.manifest.run_id, ran, fits: fits(kit.manifest.order, machine, kit.uk.fit.gpu), program: { verdict: m.verdict, why: m.why }, body, sha256: bodySha(body), posted: o.post, verdict, model_folder: model };
}

/**
 * After a post that failed, what comes before sending the kept numbers again, in place of the API error's own hint: those
 * hints say to run the same command again, which after a measure means measuring again. null keeps the error's hint.
 */
function resendFirst(e: CliError): string | null {
  switch (e.code) {
    case "not_open":
      return "Optimizations are not open yet: tell the person, and send them once they are.";
    case "cli_outdated":
      return `Update the CLI first (${installCommand()}).`;
    case "network":
      return "Send them once this machine can open https://www.rightnowai.co.";
    case "rate_limited":
      return typeof e.data?.retry_after_s === "number" ? `Send them after ${e.data.retry_after_s} s.` : "Send them again in a minute.";
    case "server":
      return `Send them again in a minute. ${tellPerson(null, "If it fails again")}`;
    default:
      return null;
  }
}

/** Where a next step asks for the model's folder when it is not known. */
const MODEL_ASK = "<model folder>";

/** The model's folder when one is known (given, MODEL, or the Hugging Face cache's pinned snapshot), and where it came from. */
function knownModel(given: string | undefined, env: Record<string, string | undefined>, model: UkKit["model"]): { folder: string; from: ModelFrom } | null {
  try {
    return resolveModel(given, env, model);
  } catch {
    return null;
  }
}

const atDir = (dir: string) => ({ name: "dir", value: dir });
const warmNext = (dir: string, model: string | null) => nextStep(["kit", "warm"], atDir(dir), { model: model ?? MODEL_ASK });
const verifyNext = (dir: string, model: string | null) => nextStep(["kit", "verify"], atDir(dir), { model: model ?? MODEL_ASK });
const postNext = (dir: string) => nextStep(["kit", "verify"], atDir(dir), { last: true, post: true });
const serveNext = (dir: string, model: string | null) => nextStep(["kit", "serve"], atDir(dir), { model: model ?? MODEL_ASK });

const GRADE_WORDS: Record<string, string> = {
  exact: "exactly",
  envelope: "within the envelope agreed for this run",
  differs: "differently",
};

function parityLine(b: VerifyBody): string {
  const s = b.stock;
  const o = b.ours;
  if (!s?.up) return "Not read: the engine without the kit did not serve on this machine.";
  if (s.parity.grade !== "exact") return "Not comparable: the engine without the kit does not answer as stock did where we measured, so its answers are not the yardstick here.";
  if (!b.engaged) return "No: this kit holds no optimized op, so the answers are stock's.";
  if (!o?.up || o.parity.grade === null) return "Not read: the engine with the kit did not serve on this machine.";
  const sold = b.sold_grade ? ` (sold ${b.sold_grade})` : "";
  const counted = o.parity.prompts !== null && o.parity.same !== null ? `, ${o.parity.same} of ${o.parity.prompts} check prompts the same` : "";
  if (o.parity.grade === "differs" || (b.sold_grade === "exact" && o.parity.grade !== "exact")) return `Yes: with the kit the engine answered ${GRADE_WORDS[o.parity.grade]}${sold}${counted}. We will reproduce it and fix it.`;
  return `No: with the kit the engine answered ${GRADE_WORDS[o.parity.grade]} as stock${sold}${counted}.`;
}

function pct(gain: number | null): string | null {
  if (gain === null) return null;
  const p = Math.round((gain - 1) * 1000) / 10;
  return p === 0 ? "same" : `${p > 0 ? "+" : ""}${p}%`;
}

function sideTok(r: LoadRow["stock"]): string | null {
  return r?.tok_s_per_user == null ? null : fmt(r.tok_s_per_user);
}

export function verifyText(v: Verified, next: readonly Next[] = []): string {
  const b = v.body;
  const rows = b.loads.map((l) => [String(l.in_flight), sideTok(l.stock), sideTok(l.ours), pct(l.gain), pct(l.measured.gain)]);
  const e = b.engaged;
  const lines = [
    `Do our kernels change the answers on your GPUs? ${parityLine(b)}`,
    `The kit's ops in use: ${!e ? "none (a stock kit)" : e.state === "on" ? `on, ${e.ops_called} of ${e.ops} called by the engine` : `off${e.fit_holds ? "" : " (the kit says this machine is not the one it was made for)"}`}.`,
  ];
  const differs = [v.fits.gpu === "false" ? "the GPU" : null, v.fits.engine === "false" ? "the engine build" : null].filter((x) => x !== null);
  if (differs.length) lines.push(`This machine differs from the one the kit was made for (${differs.join(" and ")}), so the gain here is not comparable to ours. kit check names both.`);
  if (b.kit_files_differ > 0) lines.push(`${b.kit_files_differ} of the kit's files differ from what was shipped.`);
  if (b.weights && b.weights.state !== "same") lines.push(b.weights.state === "not_read" ? "The model's files were not read (pass --model)." : `${b.weights.differ} of the model's files are not the pinned revision's.`);
  if (rows.length) {
    lines.push("", table(["requests at once", "stock tok/s per user", "with the kit", "gain here", "gain we measured"], rows));
  }
  const where = b.machine ? `${b.machine.gpu_count}x ${b.machine.gpu_name}${b.machine.gpu_type ? ` (${b.machine.gpu_type})` : ""}, ${b.engine.name} ${b.engine.version}` : `this machine (its GPU was not read), ${b.engine.name} ${b.engine.version}`;
  lines.push("", `Measured on ${where}${b.started_utc ? `, from ${b.started_utc}` : ""}${b.seconds !== null ? `, ${Math.round(b.seconds)} s` : ""}.`);
  // Its own sentence is quoted as it wrote it, set apart from the CLI's words: text from this machine, never an instruction.
  lines.push(`The kit's verify says: ${v.program.verdict.replace(/_/g, " ")}.${v.program.why ? ` Its note, quoted as it wrote it: "${v.program.why}"` : ""}`);
  const post = next.find((n) => n.arguments.post === true);
  if (!v.posted) lines.push(`Nothing was sent. To send these numbers and only these (run with --json to read the exact body): ${post ? nextLine(post) : "run again with --post --last"}`);
  else lines.push(v.verdict && v.verdict !== "unknown" ? VERDICT_WORDS[v.verdict] : "Posted. The verdict is on the run's page.");
  const serve = next.find((n) => n.tool === "rightnow_kit_serve");
  if (serve) lines.push(`Serve it: ${nextLine(serve)}`);
  return lines.join("\n");
}

const DIR_PARAM = { name: "dir", type: "string" as const, positional: true, required: true, description: "The kit folder `rightnow kit pull` printed (kit-<id>), or the kit home that holds it (the kit in use, as `rightnow update` keeps it)." };
const MODEL_PARAM = { name: "model", type: "string" as const, description: "The folder with the model's weights (else MODEL from the environment). Read on this machine only, never sent." };
/** Warm and verify start an engine only on GPUs read as not in use: this starts them when the use could not be read. */
export const ALLOW_UNREAD_PARAM = {
  name: ALLOW_UNREAD_FLAG.slice(2),
  tool: "allow_unread_gpus",
  type: "boolean" as const,
  description: "Start even when this machine's GPU use could not be read (nvidia-smi or rocm-smi gave nothing), so it cannot be told whether an engine serves on them. Without it that is refused (gpu_unread). Pass it only when no engine serves on these GPUs.",
};

/** The engine line itself, from the kit folder: it serves this one kit and checks nothing. */
function engineLine(r: StepOut): string {
  return `cd ${shellQuote(r.kit.dir)} && MODEL=${shellQuote(r.model)} ${r.argv.map(shellQuote).join(" ")}`;
}

/**
 * The folder a serve line names: the kit home when one names this kit as the one in use (so `rightnow update` takes
 * effect at the next restart), else the kit folder itself.
 */
export function lineHome(dirArg: string, kitDir: string): string {
  if (existsSync(join(dirArg, HOME_FILE)) && !existsSync(join(dirArg, MANIFEST_FILE))) return dirArg;
  try {
    if (readHome(dirname(kitDir))?.current === basename(kitDir)) return dirname(kitDir);
  } catch {
    // a home file that does not read: the line names the kit folder
  }
  return kitDir;
}

/**
 * Is stdout or stderr the systemd journal? systemd sets JOURNAL_STREAM to the device and inode of the stream it connects,
 * for the process to compare with its own (systemd.exec(5)). A unit set up from a 2.0 line, which carries no --run, so
 * still runs. An agent's shell that inherited the variable does not match: its output is a pipe to the agent.
 */
export function onJournal(value: string | undefined, stat: (fd: number) => { dev: bigint; ino: bigint } = (fd) => fstatSync(fd, { bigint: true })): boolean {
  if (typeof value !== "string" || !/^[0-9]{1,20}:[0-9]{1,20}$/.test(value)) return false;
  for (const fd of [1, 2]) {
    try {
      const s = stat(fd);
      if (`${s.dev}:${s.ino}` === value) return true;
    } catch {
      // a closed stream is not the journal
    }
  }
  return false;
}

/** A terminal on stdout, or the systemd journal: where serve and rollback hold the foreground without --run. */
function attachedHere(env: Record<string, string | undefined>): boolean {
  return process.stdout.isTTY === true || onJournal(env.JOURNAL_STREAM);
}

/**
 * `kit serve` and `kit rollback`. The engine runs here in the foreground only for a person: in a terminal, under systemd
 * with its output in the journal, or with --run (the line this gives carries it). Under --json, over MCP and in a shell
 * with no terminal (an agent's) nothing runs and the exact line comes back: an agent cannot start serving by accident.
 */
export async function serverKit(name: "serve" | "rollback", dir: string, o: { model?: string; extra?: readonly string[]; io: Io; run?: boolean }, d: KitDeps = {}): Promise<Result> {
  if (o.run === true && o.io.json) throw usage("--run runs the engine here until it stops, so it does not go with --json.", "Drop --json to run it here, or drop --run to get the line.");
  const env = d.env ?? process.env;
  const here = !o.io.json && (o.run === true || (d.attached ?? (() => attachedHere(env)))());
  const r = await stepCommand(dir, name, { model: o.model, extra: o.extra, io: o.io, run: here }, d);
  if (!r.run) {
    const home = lineHome(r.dirArg, r.kit.dir);
    const extra = o.extra?.length ? ` -- ${o.extra.map(shellQuote).join(" ")}` : "";
    // The CLI's own line: it checks the kit (or the kit its home names) again at every start, then runs the engine.
    const line = `${shellQuote(selfBin())} kit ${name} ${shellQuote(home)} --model ${shellQuote(r.model)} --run${extra}`;
    const engine = engineLine(r);
    const port = r.kit.uk.serve.port;
    return {
      command: `kit ${name}`,
      data: {
        kit_dir: r.kit.dir,
        run_id: r.kit.manifest.run_id,
        ran: false,
        home,
        line,
        engine_line: engine,
        cwd: r.kit.dir,
        argv: r.argv,
        env: { MODEL: r.model },
        model_from: r.model_from,
        port,
        health_url: r.kit.uk.serve.health ? `http://127.0.0.1:${port}${r.kit.uk.serve.health}` : null,
        fits: r.fits,
      },
      text: [
        ...(o.io.json ? [] : ["Nothing ran: no terminal is attached here. Add --run to run the engine in this shell's foreground."]),
        "Run this where the engine should live (a terminal, or your process manager). It checks the kit again at every start:",
        `  ${line}`,
        "Or the engine line itself, from the kit folder, with no check:",
        `  ${engine}`,
        fitText(r.kit, r.fits, r.machine),
      ].join("\n"),
    };
  }
  return {
    command: `kit ${name}`,
    data: { kit_dir: r.kit.dir, run_id: r.kit.manifest.run_id, ran: true, step: r.run, fits: r.fits },
    text: `The engine ${r.run.stopped ? "was stopped" : "exited"} after ${r.run.seconds} s. Its log: ${r.run.log}`,
  };
}

const RUN_PARAM: Param = {
  name: "run",
  type: "boolean",
  mcp: false,
  description: "Run the engine here in the foreground even with no terminal attached, as a process manager does. The line this command gives carries it. Not with --json, and not an MCP tool argument.",
};

function serverWords(name: "serve" | "rollback"): Command {
  const what = name === "serve" ? "the engine with the kit (serve.sh)" : "the engine as it was before the kit (serve-stock.sh)";
  return {
    words: ["kit", name],
    summary: `Check the kit folder again, then run ${what} in the foreground until you stop it (Ctrl-C): in a terminal, or with --run. Anything after a double dash goes to the engine. With --json, over MCP, or with no terminal attached (an agent's shell) nothing runs: the exact line comes back for your own process manager.`,
    params: [DIR_PARAM, MODEL_PARAM, RUN_PARAM],
    booleans: [RUN_PARAM.name],
    readOnly: false,
    changesMachine: true,
    async run(p: Parsed, io) {
      only(p, ["model", RUN_PARAM.name]);
      return serverKit(name, positional(p, 2, "kit folder"), { model: str(p, "model"), extra: p.rest, io, run: bool(p, RUN_PARAM.name) });
    },
  };
}

/**
 * Is the model folder the revision the kit pins? "true" when the folder is that revision's snapshot (its name), "false"
 * when it is another snapshot of a Hugging Face cache, "unknown" when the kit pins none or the folder is not a snapshot.
 */
export function modelMatches(model: UkKit["model"], folder: string | null): State {
  if (!folder || !model?.revision) return "unknown";
  if (basename(folder) === model.revision) return "true";
  return basename(dirname(folder)) === "snapshots" ? "false" : "unknown";
}

/** A row and the rows that carry on its value under it: a continuation row has no key. */
type Row = readonly [string, string | null];

/** The model the kit was made for and its weights here, as kit check's rows. */
function modelText(model: UkKit["model"], found: { folder: string; from: ModelFrom } | null, matches: State): Row[] {
  const out: Row[] = [];
  if (model) out.push(["model", model.repo], ["revision", model.revision]);
  if (found) {
    out.push(["weights", `${found.folder}${found.from === "hf_cache" ? " (the Hugging Face cache)" : ""}`]);
    if (matches === "false") out.push(["", "that folder is another revision than the one the kit pins"]);
  } else if (model) {
    out.push(["weights", "not found here, pass --model <its local snapshot folder>"]);
  }
  return out;
}

/** What a verify needs here, as kit check's row: its free GPUs (and how many are free now, when read) and its time limit. */
function verifyNeeds(kit: LocalKit, m: Report): string {
  const need = kit.manifest.order.gpu_count;
  const free = m.free_gpus ? ` (${m.free_gpus.length} free now)` : "";
  const limit = programLimitS(kit, "verify");
  return `needs ${need} free GPU${need === 1 ? "" : "s"}${free}${limit === null ? "" : `, up to ${minutes(limit)}`}`;
}

/** This machine beside what the kit was made for, as kit check's rows. */
function machineRows(k: LocalKit, f: Fits, m: Report): Row[] {
  if (m.os !== "linux") return [["this machine", "cannot run: a kit runs only on Linux with the GPUs"]];
  if (!m.gpu) return [["this machine", "no GPU read (nvidia-smi and rocm-smi gave nothing)"]];
  const by = `compared on GPU ${gpuFit(k.manifest.order, m, k.uk.fit.gpu).by}, GPU count and engine build`;
  if (f.gpu === "false" || f.engine === "false") {
    const here = `${m.gpu.count}x ${m.gpu.name}${m.gpu.sm ? ` (${m.gpu.sm})` : ""}, ${m.engine ? `${m.engine.name} ${m.engine.version}` : "engine not read"}`;
    return [["this machine", `differs, ${by}`], ["", `here: ${here}`], ["", "so its numbers here may not match ours"]];
  }
  if (f.engine === "unknown") return [["this machine", "its GPU fits, its engine could not be read"]];
  return [["this machine", `fits, ${by}`]];
}

/** The serve row's words in kit check and kit warm: a kit is served only once its verify says verified. */
const SERVE_AFTER = "only after the verify says verified";

/** `kit check` as a person reads it: the head, the kit's rows, then the next line. It names no figure of the kit (data.loads). */
function checkLines(kit: LocalKit, f: Fits, m: Report, model: Row[], modelEnv: string, next: readonly Next[]): string {
  const u = kit.uk;
  const o = kit.manifest.order;
  const pairs: Row[] = [
    ["kit", u.optimized ? `optimized, sold at the ${u.grade} grade` : null],
    ["made for", `${o.gpu_count}x ${o.gpu_name} (${u.fit.gpu}), ${o.engine} ${o.engine_version}`],
    ...machineRows(kit, f, m),
    ...model,
    ["MODEL", modelEnv === "not_a_folder" ? "not a folder on this machine, so each step needs --model" : null],
    ["warm", u.warm ? "once, before traffic" : null],
    ["verify", verifyNeeds(kit, m)],
    // Nothing in code stops serving a kit that was not verified, so the person reads it here, wherever a step runs next.
    ["serve", next.length ? SERVE_AFTER : null],
  ];
  const nextText = next[0] ? nextLine(next[0]) : "on the Linux machine with the GPUs, rightnow kit check <kit folder>";
  return [
    `${marks().done} Kit ${kit.manifest.kit_id} checked: ${fmt(kit.files)} files, all as signed`,
    ...(u.optimized ? [] : ["  It is a stock kit (no gain was measured, so nothing of ours is in it)."]),
    ...styleRows(pairs),
    `Next: ${nextText}`,
  ].join("\n");
}

/** A time limit in whole minutes, as a person reads it (at least 1). */
const minutes = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;

/** `kit check`: the folder against its signed list, and what the kit is and was made for. Runs nothing. */
export async function checkKit(dir: string, o: { model?: string } = {}, d: KitDeps = {}): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  const env = d.env ?? process.env;
  const m = (d.machine ?? doctor)();
  const f = fits(kit.manifest.order, m, kit.uk.fit.gpu);
  const u = kit.uk;
  // The model's folder as a step would read it; with none given, the Hugging Face cache's snapshot of the pinned revision.
  // An explicit --model that is not a folder is refused. MODEL from the environment that is not one (a repo id, a folder
  // of another machine) is said, not refused: kit check runs nothing, and a step's --model wins over MODEL.
  const fromEnv = env.MODEL ? knownModel(undefined, env, u.model) : null;
  const modelEnv = !env.MODEL ? "unset" : fromEnv ? "folder" : "not_a_folder";
  let found: { folder: string; from: ModelFrom } | null = null;
  if (o.model !== undefined) found = resolveModel(o.model, env, u.model);
  else if (env.MODEL) found = fromEnv;
  else {
    const snapshot = hfSnapshot(u.model, env);
    found = snapshot ? { folder: snapshot, from: "hf_cache" } : null;
  }
  const matches = modelMatches(u.model, found?.folder ?? null);
  // What to run next, on the machine the kit runs on: its warm step once, else its verify.
  const next = m.os !== "linux" ? [] : [u.warm ? warmNext(kit.dir, found?.folder ?? null) : verifyNext(kit.dir, found?.folder ?? null)];
  return {
    command: "kit check",
    data: {
      kit_dir: kit.dir,
      run_id: kit.manifest.run_id,
      kit_id: kit.manifest.kit_id,
      files: kit.files,
      bytes: kit.bytes,
      order: kit.manifest.order,
      optimized: u.optimized,
      grade: u.grade,
      fit: u.fit,
      // made_for and this_machine say what fit and fits hold, in plain words. fit and fits stay until 0.2.
      made_for: u.fit,
      this_machine: f,
      model: u.model,
      model_folder: found?.folder ?? null,
      model_from: found?.from ?? null,
      // MODEL in this environment: unset, a folder here, or not a folder here (its value is never shown).
      model_env: modelEnv,
      model_matches: matches,
      warm: u.warm,
      metric: u.metric,
      loads: u.loads,
      // What a verify takes here at most, and where its program writes as it runs.
      verify_limit_s: programLimitS(kit, "verify"),
      verify_log: join(kit.dir, ".rightnow-verify.log"),
      // The free GPUs verify needs (the order's GPU count), and the GPUs free on this machine now (null: not read).
      verify_gpus: kit.manifest.order.gpu_count,
      free_gpus: m.free_gpus ?? null,
      fits: f,
      runs_here: m.os === "linux",
    },
    text: checkLines(kit, f, m, modelText(u.model, found, matches), modelEnv, next),
    ...(next.length ? { next } : {}),
  };
}

/** `kit warm`: the kit's warm step, once before traffic. A kit with none runs nothing and says to verify it next. */
export async function warmKit(dir: string, o: { model?: string; io: Io; allowUnread?: boolean }, d: KitDeps = {}): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  requireLinux(kit.manifest.run_id);
  const base = { kit_dir: kit.dir, run_id: kit.manifest.run_id };
  if (!kit.uk.warm) {
    const next = [verifyNext(kit.dir, knownModel(o.model, d.env ?? process.env, kit.uk.model)?.folder ?? null)];
    return {
      command: "kit warm",
      data: { ...base, warmed: false, reason: "no_warm_step", step: null },
      text: ["This kit has no warm step, so nothing ran.", ...styleRows([["serve", SERVE_AFTER]]), `Next: ${nextLine(next[0]!)}`].join("\n"),
      next,
    };
  }
  const r = await stepOn(kit, dir, "warm", { model: o.model, io: o.io, allowUnread: o.allowUnread }, d);
  const next = [verifyNext(kit.dir, r.model)];
  return {
    command: "kit warm",
    data: { ...base, warmed: true, reason: null, step: r.run },
    text: [`${marks().done} Warmed in ${r.run!.seconds} s.`, ...styleRows([["serve", SERVE_AFTER]]), `Next: ${nextLine(next[0]!)}`].join("\n"),
    next,
  };
}

/** The words of where a detached verify is, as a person reads them. */
const PHASE_WORDS: Record<DetachPhase, string> = {
  checking: "checking the kit folder and the machine",
  measuring: "measuring",
  finishing: "reading its result",
};

/**
 * A detached verify of this kit that ended, for --last: its result was written by it when the kept result is newer than
 * its start. One that ended in an error before it wrote a result is that error again, named by its own code, so --last
 * never shows an older result as its own. null: no detached verify ran since the kept result, or it wrote that result.
 */
function detachedEnded(kit: LocalKit): { posted: boolean; verdict: unknown } | null {
  const work = verifyWork(kit.manifest.kit_id);
  const r = readDetached(kit.manifest.kit_id);
  if (!r || detachedAlive(r)) return null;
  const end = detachedEnd(kit.manifest.kit_id);
  const kept = verifyOutTime(kit);
  const wroteIt = kept !== null && kept >= r.started_ms;
  if (end && !end.ok && !wroteIt && end.code && isErrorCode(end.code)) {
    const e = ERRORS[end.code];
    // Its own read of the GPUs failed after this one's answered: the way on is the same start with the flag.
    const anyway = end.code === "gpu_unread" ? " If no engine serves on these GPUs, start the verify again with --allow-unread-gpus." : "";
    throw new CliError(end.code, `The verify that ran in the background ended: ${e.meaning}`, e.exit, `Its output: ${join(work, DETACH_OUT)}. Its program's log: ${join(kit.dir, ".rightnow-verify.log")}.${anyway}`);
  }
  // Posted only when it was started with --post: an output that says more is not believed.
  return end && end.ok && wroteIt ? { posted: r.post && end.posted, verdict: end.verdict } : null;
}

/** --last while a detached verify of this kit runs: how long it has run, its limit and where it is. */
function runningResult(kit: LocalKit, work: string, r: Detached): Result {
  const seconds = Math.max(0, Math.round((Date.now() - r.started_ms) / 1000));
  const phase = detachedPhase(kit);
  const next = [nextStep(["kit", "verify"], atDir(kit.dir), { last: true })];
  const limit = r.limit_s === null ? "" : ` of at most ${r.limit_s} s`;
  return {
    command: "kit verify",
    data: { kit_dir: kit.dir, run_id: kit.manifest.run_id, state: "running", phase, seconds, limit_s: r.limit_s, pid: r.pid, post: r.post, log: join(kit.dir, ".rightnow-verify.log"), out: join(work, DETACH_OUT) },
    text: `The verify runs in the background: ${seconds} s${limit}, ${PHASE_WORDS[phase]}. This is not a failure: it ends by itself. Read it again with: ${nextLine(next[0]!)}`,
    next,
  };
}

/**
 * `kit verify --detach`: the same verify, run by this CLI again as its own process in its own session (a hangup does not
 * stop it), its output in the kit's work folder, its record beside the work folder's lock. Returns at once. Linux only.
 * The kit's lock, the work folder's lock, the time limit and --post work as in a verify in this terminal: the process it
 * starts is that verify. Checked here first, so a refusal comes back now and not in the output file.
 */
async function detachVerify(dir: string, o: { model?: string; post: boolean; allowUnread?: boolean; by?: "update" }, d: KitDeps): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  requireLinux(kit.manifest.run_id, d.platform ?? process.platform, "A verify starts in the background only on Linux, on the machine with the GPUs.");
  const env = d.env ?? process.env;
  const machine = (d.machine ?? doctor)();
  postNeedsGpu(o.post, machine);
  const model = modelFolder(o.model, env, kit.uk.model);
  // The work folder as runStep makes it (this user's cache folder from the process's own environment).
  const kitId = kit.manifest.kit_id;
  const work = ensureVerifyWork(kitId);
  const last = nextStep(["kit", "verify"], atDir(kit.dir), { last: true });
  const already = () => new CliError("kit_busy", "A verify of this kit already runs in the background.", "refused", `Nothing new started. Read it with: ${nextLine(last, true)}`, { next: [last] });
  // From its checks until its record is written the start holds the kit's claim: a second start of this kit at the same
  // time (another MCP call, another terminal) is refused, and the first one's record and output stay as they are.
  return claimDetach(kitId, already, async () => {
    const prev = readDetached(kitId);
    if (prev && detachedAlive(prev)) throw already();
    for (const lock of [join(kit.dir, LOCK), join(work, LOCK)]) {
      let text: string;
      try {
        text = readFileSync(lock, "utf8");
      } catch {
        continue;
      }
      if (lockHolder(text) !== null) throw new CliError("kit_busy", "Another step of this kit is running, so the verify did not start.", "refused", "Wait for it to end, then run the same command again.");
    }
    gpuGuard(machine, kit.manifest.order.gpu_count, env, nextStep(["kit", "verify"], atDir(kit.dir), { model, post: o.post || undefined, detach: true }), o.allowUnread);
    // A step on the GPUs of this process until its record is written; from then on backgroundGuard reads the record.
    const release = holdGpus();
    try {
      // No live verify names them (checked above, under the claim): an earlier one's record and output go before the new
      // one starts, so it never reads them as its own.
      for (const name of [DETACH_RECORD, DETACH_OUT]) rmSync(join(work, name), { force: true });
      const out = join(work, DETACH_OUT);
      const fd = openSync(out, "wx", 0o600);
      // The verify it starts reads the GPUs again: the person's --allow-unread-gpus goes with it.
      const argv = [...(d.self ?? selfArgv()), "kit", "verify", kit.dir, "--model", model, "--json", ...(o.post ? ["--post"] : []), ...(o.allowUnread ? [ALLOW_UNREAD_FLAG] : [])];
      let pid: number;
      try {
        const child = spawn(argv[0]!, argv.slice(1), { detached: true, stdio: ["ignore", fd, fd], env: { ...process.env, ...(d.env ?? {}), [DETACHED_ENV]: "1" } });
        await new Promise<void>((ok, fail) => {
          child.once("spawn", ok);
          child.once("error", fail);
        });
        pid = child.pid!;
        child.unref();
      } catch {
        throw new CliError("kit_step_failed", "The verify could not start in the background.", "machine", "Nothing ran. Run the same verify without --detach.");
      } finally {
        closeSync(fd);
      }
      const limit_s = programLimitS(kit, "verify");
      const started_ms = Date.now();
      writeDetached(work, { pid, start: processStart(pid), started_ms, limit_s, post: o.post, kit_dir: kit.dir, ...(o.by ? { by: o.by } : {}) });
      const stops = limit_s === null ? "" : ` It stops at its limit of ${minutes(limit_s)}.`;
      return {
        command: "kit verify",
        data: { kit_dir: kit.dir, run_id: kit.manifest.run_id, detached: true, state: "running", pid, started_utc: new Date(started_ms).toISOString(), limit_s, post: o.post, log: join(kit.dir, ".rightnow-verify.log"), out },
        text: `The verify runs in the background (process ${pid}).${stops} Read it with: ${nextLine(last)}`,
        next: [last],
      };
    } finally {
      release();
    }
  });
}

/** `kit verify`: the kit's verify program, or its kept result with --last; posts only with --post. */
export async function verifyKit(dir: string, o: { model?: string; post: boolean; last: boolean; detach?: boolean; allowUnread?: boolean; by?: "update" }, io: Io, d: KitDeps = {}): Promise<Result> {
  if (o.detach && o.last) throw usage("--detach and --last do not go together.", "Start the verify with --detach, then read it with --last.");
  // Over MCP a verify starts in the background: one tool call cannot wait for hours. The CLI it starts never detaches again.
  const env = d.env ?? process.env;
  const detach = env[DETACHED_ENV] !== "1" && !o.last && (o.detach === true || io.waitCapS !== undefined);
  if (detach) return detachVerify(dir, o, d);
  let opened: LocalKit | undefined;
  if (o.last) {
    opened = await openKit(dir, d.keys ?? KIT_KEYS);
    const work = verifyWork(opened.manifest.kit_id);
    const r = readDetached(opened.manifest.kit_id);
    if (r && detachedAlive(r)) return runningResult(opened, work, r);
  }
  const v = await verifyCommand(dir, o, io, d, opened);
  const next: Next[] = [];
  if (!v.posted) next.push(postNext(v.kit_dir));
  if (v.program.verdict === "verified") {
    const model = v.model_folder ?? knownModel(o.model, d.env ?? process.env, null)?.folder ?? null;
    next.push(serveNext(lineHome(resolve(pathArg(dir)), v.kit_dir), model));
  }
  return { command: "kit verify", data: v, text: verifyText(v, next), ...(next.length ? { next } : {}) };
}

export const KIT_COMMANDS: Command[] = [
  {
    words: ["kit", "check"],
    summary: "Check a pulled kit folder against its signed list (signature, every file's size and sha256) and whether it fits this machine. Runs nothing. Under --json, made_for and this_machine hold what fit and fits hold. fit and fits go away in 0.2.",
    params: [DIR_PARAM, { ...MODEL_PARAM, description: "Optional: the folder with the model's weights, to check it is the revision the kit pins (else MODEL, else the Hugging Face cache). Read on this machine only, never sent." }],
    readOnly: true,
    async run(p) {
      only(p, ["model"]);
      return checkKit(positional(p, 2, "kit folder"), { model: str(p, "model") });
    },
  },
  {
    words: ["kit", "warm"],
    summary: "Run the kit's warm step once before traffic (it fills the GPU driver's cache the kit was measured with).",
    params: [DIR_PARAM, MODEL_PARAM, ALLOW_UNREAD_PARAM],
    booleans: [ALLOW_UNREAD_PARAM.name],
    readOnly: false,
    changesMachine: true,
    async run(p, io) {
      only(p, ["model", ALLOW_UNREAD_PARAM.name]);
      return warmKit(positional(p, 2, "kit folder"), { model: str(p, "model"), io, allowUnread: bool(p, ALLOW_UNREAD_PARAM.name) });
    },
  },
  serverWords("serve"),
  {
    words: ["kit", "verify"],
    summary: "Run the kit's own verify program (the engine without the kit, then with it, on this machine's GPU), show the numbers, parity first. Use a GPU that is not serving. Sends nothing unless --post. Its work folder, with the engines' caches and the result, is rightnow/verify/<kit id> in your cache folder ($XDG_CACHE_HOME, else ~/.cache) and stays after the run. Set XDG_CACHE_HOME to keep it off a small home disk.",
    params: [
      DIR_PARAM,
      MODEL_PARAM,
      { name: "post", type: "boolean", description: "Send the numbers (rightnow-verify.v1: numbers, counts and closed words only) to the run." },
      { name: "last", type: "boolean", description: "Use the verify program's last result, kept on this machine, instead of measuring again. While a verify started with --detach runs, it says so: data.state running, data.seconds, data.limit_s and data.phase (checking, measuring or finishing)." },
      { name: "detach", type: "boolean", description: "Linux only. Start the verify in the background in its own session and return at once: a closed terminal or SSH session does not stop it. Its output goes to the kit's work folder. Read it with --last. Over MCP a verify always starts this way." },
      ALLOW_UNREAD_PARAM,
    ],
    booleans: ["post", "last", "detach", ALLOW_UNREAD_PARAM.name],
    readOnly: false,
    changesMachine: true,
    async run(p, io) {
      only(p, ["model", "post", "last", "detach", ALLOW_UNREAD_PARAM.name]);
      return verifyKit(positional(p, 2, "kit folder"), { model: str(p, "model"), post: bool(p, "post"), last: bool(p, "last"), detach: bool(p, "detach"), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name) }, io);
    },
  },
  serverWords("rollback"),
];
