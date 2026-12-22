import { current, kitKeyOnly, kitKeySet, type Env, type Session } from "../auth/session.ts";
import { actionAdvice, answeredNo, upgradeAdvice, proxyStep } from "../api/client.ts";
import { CliError, isWorkspaceMismatch, usage } from "../core/errors.ts";
import { expectedWorkspace, pinOf } from "../core/read-workspace.ts";
import { ERRORS, isErrorCode } from "../core/codes.ts";
import type { Command, Param } from "../commands.ts";
import { bool, num, only, req, str, type Parsed } from "../core/args.ts";
import { KIT_CACHE_DIR, POD_CACHE, POD_CLI, kubeManifest, kubeRefusal } from "./kube.ts";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync } from "node:fs";
import { pathArg, positional } from "../core/files.ts";
import { requestLoad } from "../core/load.ts";
import { awayLine, event, fmt, nextLine, nextStep, runnable, selfArgv, selfBin, shellQuote, table, type Io, type Next, type Result } from "../core/output.ts";
import { doctor, type Report } from "../machine/doctor.ts";
import { colourOn, marks, paintLines, rows as styleRows } from "../core/style.ts";
import { gainReached, lostWithKit, reachedWords, REASON_WORD, reasonLine, WORDS, type GainReached } from "../verify/verdict.ts";
import { bodySha, buildVerify, NEW_READER, newReaderNeeded, notJudged, readingFigure, readRecordResult, readVerifySnapshot, VERDICTS, type LoadRow, type NotJudged, type RecordSnapshot, type Side, type Verdict, type VerifyBody } from "../verify/report.ts";
import { engineInstall, installSteps, type EngineLines } from "./engine.ts";
import { readBom, type KitBom } from "./bom.ts";
import { canRepeatReport, deliverReport, detachedPostUnknown, lostDelivery, outstandingWait, readRun, reportUnavailable, uncertainPost, unconfirmedReport, type ReportWorkspace } from "./verification-post.ts";
import { KIT_KEYS } from "./keys.ts";
import { MANIFEST_FILE, sha256File } from "./pull.ts";
import { basename, dirname, join, resolve } from "node:path";
import { HOME_FILE, readHome, type ModelRef } from "./home.ts";
import {
  ALLOW_UNREAD_FLAG,
  cancelLaunch,
  claimDetach,
  DETACH_OUT,
  DETACH_RECORD,
  DETACHED_ENV,
  VERIFY_ATTEMPT,
  detachedAlive,
  detachedEnd,
  detachedPhase,
  failedProgram,
  gpuGuard,
  kitDevices,
  hasVerifyOut,
  hfSnapshot,
  holdGpus,
  LOCK,
  lockHolder,
  liveDetached,
  measurementWork,
  minimumGpus,
  modelFolder,
  modelInput,
  kitPrint,
  modelLayout,
  modelPrint,
  modelPrintV1,
  openStep,
  openKit,
  peekKit,
  PRINT_V,
  privateStepEnv,
  processStart,
  programArgv,
  programLimitS,
  readDetached,
  hasVerifyDispatch,
  readVerifyDispatch,
  readVerifyModel,
  verifyOrigin,
  type VerifiedOn,
  readVerifyReply,
  requireGpuCount,
  requireLinux,
  resolveModel,
  runStep,
  snapshotRevision,
  verifyModelPresent,
  verifyOutTime,
  verifyClaimed,
  verifyRunning,
  verifyUnfinished,
  recordLaunch,
  selectedWorker,
  writeDetached,
  writeVerifyModel,
  saveVerifyPosted,
  saveVerifyDispatch,
  finishVerifyDispatch,
  checkVerifySend,
  withVerifySend,
  type Detached,
  type DetachPhase,
  type LocalKit,
  type StepKit,
  type ModelFrom,
  type ProgramName,
  type StepRun,
  ENGINE_KEY,
  maskWords,
  shellWords,
  typedKey,
  TAMPERED,
  openAnyKit,
} from "./local.ts";
import type { AnyManifest, Manifest } from "./manifest.ts";
import { answers, healthUrl, kitOnText, servePort, readLog, STAYS_OFF, watchKit, type KitOn, type OffWhy } from "./on.ts";
import { sendReport, verifyCrashed } from "./report.ts";
import { selectionOf, startedHere, stopLine, type StartSystem } from "./deploy-start.ts";
import { ASK_PATH, inputsWords, OTHER_SIZES, useLines, askedWords, fasterWords, gradeWords, judgedOf, measuredWords } from "./step.ts";
import { Plain, sweepPlaces } from "./plain.ts";
import { answerFigures, answerWords, checkLimitS, checkLog, forgetCheck, getModel, holdModel, lastAnswer, neededWords, noPython, packageLines, pythonOf, runCheck, withRuntime, type StepAnswer } from "./step-check.ts";
import { changedSince, heldModel, portOf, serveStep } from "./step-serve.ts";
import { checkSend, keepMachine, ranAsRoot, machineAt, machineOfReport, reportOf, sendStepReport, sentVerdict } from "./step-report.ts";
import { ensureVerifyWork, isRecordKit, shownSelection, verifyWork, type RecordKit, type UkKit } from "./uk.ts";
import { metricWords, withKit, type Metric } from "./contract.ts";
import { downloadLine, MODEL_LIST, modelFilesMissing, modelFilesShort, modelListPaths, privateFolderProblem, requireModelFiles, requirePrivateFolder, selectionAt, selectionDiffers, selectionWords, shortWords, signedModelFiles, type ModelFiles, type SelectionProblem } from "./weights.ts";

/**
 * The kit on this machine: `kit check`, `kit warm`, `kit serve`, `kit verify` and `kit rollback`. Each first checks the
 * kit folder again against its signed list (kit/local.ts), then runs only the kit's own program for that word
 * (kit/uk.ts). The CLI installs, measures and grades nothing itself.
 */

type State = "true" | "false" | "unknown";
export interface Fits { gpu: State; engine: State }
export type { Side };

/** NVIDIA's GPU type as a kit names it (fit.gpu) or doctor reads it (sm): its digits, and the letter after them, if any.
 * Any other maker's target (fit.gpu is any lowercase token, uk.ts) is never read as digits: it fits by the GPU's name. */
const SM = /^sm_([0-9]{2,3})([a-z]?)$/;

/**
 * How this machine's GPUs compare with the kit's, and by what. By type when both the kit's own GPU type (its signed
 * manifest.json's fit.gpu) and this machine's (doctor's sm, read on NVIDIA) are known: the same vendor, the same
 * digits and at least the order's GPU count, whatever the card's name says (an NVIDIA B200 SXM6 180GB fits a kit made
 * on an NVIDIA B200), as the kit's own loader decides. A letter after the kit's digits (sm_100a) is the target's own
 * suffix: a kit built for it runs on exactly those digits, so the digits decide, never a nearby type. When the kit names
 * the measured GPU's memory (`kitMemoryGb`), a card of the same type with other memory is another card (an H100 is not
 * an H200): it must be within a tenth of it. Else by name, as the order names the GPU.
 */
export function gpuFit(order: Pick<AnyManifest["order"], "gpu_vendor" | "gpu_name" | "gpu_count">, m: Report, kitGpu?: string | null, kitMemoryGb?: number | null): { state: State; by: "type" | "name" } {
  if (m.os !== "linux") return { state: "false", by: "name" };
  if (!m.gpu) return { state: "unknown", by: "name" };
  const kit = kitGpu ? SM.exec(kitGpu) : null;
  const here = m.gpu.vendor === "nvidia" && m.gpu.sm ? SM.exec(m.gpu.sm) : null;
  const by = kit && here ? "type" : "name";
  if (m.gpu.vendor !== order.gpu_vendor || m.gpu.count < order.gpu_count) return { state: "false", by };
  if (m.gpu.mixed || (by === "name" && m.gpu.name === "unknown")) return { state: "unknown", by };
  const same = kit && here ? Number(kit[1]) === Number(here[1]) : m.gpu.name.toLowerCase() === order.gpu_name.toLowerCase();
  if (!same) return { state: "false", by };
  if (kitMemoryGb != null) {
    const gb = m.gpu.memory_gb;
    if (!Number.isFinite(gb) || gb <= 0) return { state: "unknown", by };
    if (Math.abs(gb - kitMemoryGb) > kitMemoryGb / 10) return { state: "false", by };
  }
  return { state: "true", by };
}

/**
 * Does this machine match what the kit was made for? Each kit step decides what a mismatch means.
 * A machine that is not Linux never fits, since a kit's programs run only there. `kitGpu` is the kit's
 * own GPU type (kit.uk.fit.gpu): with it the GPU is compared by type when this machine's is read (gpuFit).
 */
export function fits(order: Manifest["order"], m: Report, kitGpu?: string | null, kitMemoryGb?: number | null): Fits {
  const gpu = gpuFit(order, m, kitGpu, kitMemoryGb).state;
  const engine: State = !m.engine ? "unknown" : m.engine.name === order.engine && m.engine.version === order.engine_version ? "true" : "false";
  return { gpu, engine };
}

/** What the GPU was compared on, in a person's words. */
function comparedText(order: Manifest["order"], m: Report, kitGpu: string): string {
  const n = minimumGpus(order.gpu_count);
  return gpuFit(order, m, kitGpu).by === "type" ? `the GPU type (${kitGpu}) and ${n}` : `the GPU name (${order.gpu_name}) and ${n}`;
}

/** A visible device set can still lack a confirmed type or required capacity. */
function uncertainGpu(f: Fits, m: Report): string | null {
  if (!m.gpu || f.gpu !== "unknown") return null;
  if (m.gpu.mixed) return "GPU types or memory differ. Select matching GPUs and check again.";
  if (m.gpu.name === "unknown") return "The GPU name could not be read. Check the devices on the kit host.";
  return "GPU memory could not be read. Check the capacity on the kit host.";
}

function fitText(k: LocalKit, f: Fits, m: Report): string {
  const o = k.manifest.order;
  const made = `made for ${o.gpu_count}x ${o.gpu_name} with ${o.engine} ${o.engine_version}`;
  if (m.os !== "linux") return `It was ${made}. A kit runs only on Linux with the GPUs, so it cannot run on this machine.`;
  const uncertain = uncertainGpu(f, m);
  if (uncertain) return `It was ${made}. GPU fit unconfirmed. ${uncertain}`;
  const compared = m.gpu ? ` Compared: ${comparedText(o, m, k.uk.fit.gpu)}${k.uk.fit.gpu_memory_gb == null ? "" : ", GPU memory"}${m.engine ? ", and the engine build" : ""}.` : "";
  if (f.gpu === "true" && f.engine === "true") return `It fits this machine (${made}). ${ONE_BUILD(o)}${compared}`;
  if (f.gpu === "false" || f.engine === "false") {
    const here = f.gpu === "false" && m.gpu ? `GPU: ${m.gpu.count}x ${m.gpu.name}${m.gpu.sm ? ` (${m.gpu.sm})` : ""} here` : m.engine ? `engine: ${m.engine.name} ${m.engine.version} here` : "engine";
    return `It was ${made}. This machine differs (${here}), so its numbers here may not match ours.${compared}`;
  }
  if (!m.gpu) return `It was ${made}. No GPU was read on this machine (check nvidia-smi, amd-smi or rocm-smi).`;
  return `It was ${made}. The engine on this machine could not be read.${compared}`;
}

/**
 * The exact lines that get the kit's engine, when the engine here is another build or none was read, and the kit says where
 * its engine comes from (kit/engine.ts), as a step's data carries them. null on a machine no engine would make fit: off
 * Linux, or another GPU.
 */
export function engineLines(k: LocalKit, f: Fits, m: Report): EngineLines | null {
  const lines = m.os !== "linux" || f.engine === "true" || f.gpu === "false" || uncertainGpu(f, m) ? null : engineInstall(k.manifest.order, k.engine);
  return lines === null ? null : { engine_install: lines, engine_install_signed: k.engine.signed };
}

/** Those lines as a person reads them, under what was read here: another build, or no engine at all. */
export function engineText(order: { engine: string; engine_version: string }, engine: State, lines: readonly string[] | null | undefined): string[] {
  if (!lines || lines.length === 0) return [];
  const build = `${order.engine} ${order.engine_version}`;
  const head = engine === "false" ? `Get the engine the kit was made for, ${build}, then run this again where that engine runs:`
    : `No engine was read here. If none is installed, get ${build}, then run this again where that engine runs:`;
  return [head, ...lines.map((l) => `  ${l}`)];
}

/**
 * What a verify refused for its model's files also says on an engine build the kit was not made for: the files alone would
 * not make a verify count here, so nobody downloads a model for nothing. Nothing when the engine fits or was not read. On
 * another GPU the verify is refused for the GPU before its files are read (requireKitGpu).
 */
function misfit(k: LocalKit, f: Fits, m: Report): { first?: string; data?: Record<string, unknown> } {
  if (f.engine !== "false") return {};
  const o = k.manifest.order;
  return { first: `This machine's engine is not the one the kit was made for (${o.engine} ${o.engine_version}), so a verify here would not count even with every file.`, data: { fits: f, made_for: k.uk.fit, ...engineLines(k, f, m) } };
}

/**
 * Stop a slow verification send before the site's own timeout. A forwarded 503 can
 * still arrive earlier, even after the API accepted the report.
 */
export const VERIFY_POST_MS = 50_000;

export interface KitDeps {
  keys?: Readonly<Record<string, string>>;
  machine?: (engine?: Manifest["order"]["engine"]) => Report | Promise<Report>;
  session?: () => Promise<Session>;
  env?: Record<string, string | undefined>;
  /** Tests only: whether a terminal or the systemd journal holds this process's output (else stdout and JOURNAL_STREAM are read). */
  attached?: () => boolean;
  timeoutMs?: number;
  stopAfterMs?: number;
  /** Tests only: how long a verify's send waits for RightNow's answer (VERIFY_POST_MS). */
  postMs?: number;
  /** Tests only: how long between two looks at a served engine's health address. */
  healthMs?: number;
  /** Tests only: the command line a detached verify runs this CLI as (the shipped CLI runs itself, selfArgv). */
  self?: readonly string[];
  /** Tests only: the platform a kit step is asked on, for what is said before a program runs. */
  platform?: string;
  /** Tests only: the processor beside it (process.arch), as a step kit's systems name one. */
  arch?: string;
  /** Tests only: how a kit deploy started is read (its record and its process). */
  system?: StartSystem;
}

/** Inspect the runtime named by the opened kit. The installed version still has to match. */
export function kitMachine(kit: LocalKit, d: KitDeps): Report | Promise<Report> {
  const engine = kit.manifest.order.engine;
  return d.machine ? d.machine(engine) : doctor(undefined, undefined, engine);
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
  /** serve only: whether the kit is on, read once the engine answered, or known not to turn on here; null: not read. */
  kitOn: KitOn | null;
  /** serve only: the engine build moved off the kit's, so the person's own line ran the kit's stock program instead. */
  stock?: true;
  modelNotice?: ModelNotice;
  environmentNotice?: string;
  /** serve preview only: why the kit's start would be refused for want of its own verify on this folder (ownVerify). */
  unverified?: Unverified;
}

/**
 * Whether this kit already ran or was verified on this machine: a kept verify of it (any verdict: its programs ran
 * here), or its serve log where its loader said ON. Only then is another engine version an upgrade away from it.
 */
function ranHere(kit: LocalKit, env: Record<string, string | undefined>): boolean {
  if (readVerifyModel(kit, env) !== null) return true;
  return readLog(join(kit.dir, ".rightnow-serve.log"), kit.uk.ops ?? null).on === true;
}

/** Why this kit stays off here, known before a start: the GPU or the engine build read here is another one. null: not known. */
function staysOff(kit: LocalKit, f: Fits): OffWhy | null {
  return !kit.uk.optimized ? null : f.gpu === "false" ? "the GPU" : f.engine === "false" ? "the engine build" : null;
}

/**
 * Run warm, serve or rollback. serve and rollback are the engine itself: for a person they run in the foreground until
 * stopped (serverKit says when). Under --json, over MCP and with no terminal nothing runs and the exact line comes back,
 * for the person's own process manager (a tool call that never returns would hang the agent).
 */
type StepOptions = { model?: string; extra?: readonly string[]; io: Io; run?: boolean; allowUnread?: boolean };

export async function stepCommand(dir: string, name: Exclude<ProgramName, "verify">, o: StepOptions, d: KitDeps = {}): Promise<StepOut> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  // A standalone serve can be the first command after a pull or a restart.
  // Check the selected copy before returning a launch line. Stock stays available.
  if (name !== "rollback") requireVerifyReader(kit);
  // Every step, serve and rollback under --json included: the line they give runs only on Linux.
  requireLinux(kit.manifest.run_id, d.platform);
  return stepOn(kit, dir, name, o, d);
}

/**
 * `rightnow deploy` started this run's kit and it still holds the port this engine would take. The engine would only end
 * on "address already in use", with nothing that says what holds it: on the way back to stock, that is the moment a
 * person can least afford it. So it is refused first, with the one line that stops that kit and then runs this. A kit on
 * another port, or another server on this one, is left to the engine, as before.
 */
function notBesideStarted(kit: LocalKit, dirArg: string, name: "serve" | "rollback", model: string, extra: readonly string[] | undefined, system?: StartSystem): void {
  const run = kit.manifest.run_id;
  const target = servePort(kit.uk.serve, extra);
  const records = [...new Set([dirArg, kit.dir, dirname(kit.dir)])].flatMap(dir => {
    const on = startedHere(dir, run, system);
    return on ? [{ dir, on }] : [];
  });
  for (const { dir, on } of records) {
    if (target !== null && on.port !== null && on.port !== target) continue;
    const stop = nextLine(stopLine(run, dir, on.instance));
    const conflict = records.some(({ on: other }) =>
      (other.pid === on.pid || other.port === on.port || other.port === null) &&
      (other.instance !== on.instance || other.port !== on.port || other.selection !== on.selection));
    if (target === null || on.port === null || conflict) {
      throw new CliError("already_started", "A process from this run is active. RightNow could not confirm the port for this start.", "refused",
        `Nothing was started or stopped. Check the port and the running process. To stop only that process in your own shell: ${stop}`,
        { data: { run, pid: on.pid, port: conflict ? null : on.port } });
    }
    if (on.selection !== selectionOf(kit.dir, model)) {
      throw new CliError("already_started", "A process from this run recorded the same port. It may serve another kit or model.", "refused",
        `Nothing was started or stopped. Check which process you intend to stop. To stop only that existing process in your own shell: ${stop}`,
        { data: { run, pid: on.pid, port: on.port } });
    }
    const again = serverLine(name, kit.dir, model, extra);
    throw new CliError("already_started", `A process started by deploy is still running. It recorded port ${on.port}, so ${name === "rollback" ? "stock" : "the kit"} was not started there.`, "refused",
      `Nothing was started, and nothing was stopped. To stop that kit and then ${name === "rollback" ? "run stock" : "serve it here"}, run the whole line in Bash on the Linux kit host: ${stop} && ${again}`,
      { data: { run, pid: on.pid, port: on.port } });
  }
}

/** A port as a private kit's serve.sh takes it: 1 to 65535, with no leading zero. */
const PRIVATE_PORT = /^[1-9][0-9]{0,4}$/;

/**
 * A private kit's serve.sh and serve-stock.sh take no words, or exactly --port N, and listen on 127.0.0.1 only: any other
 * word after the double dash would end the program with exit 2, so it is refused here before anything starts.
 */
function privateExtra(extra: readonly string[] | undefined): void {
  if (!extra || extra.length === 0) return;
  if (extra.length === 2 && extra[0] === "--port" && PRIVATE_PORT.test(extra[1]!) && Number(extra[1]) <= 65535) return;
  throw usage("A private kit's engine takes only --port after the double dash.",
    "Nothing was started. Its engine listens on 127.0.0.1 on this machine only. Give no words after the double dash, or exactly --port and a port from 1 to 65535.");
}

async function stepOn(kit: LocalKit, dir: string, name: Exclude<ProgramName, "verify">, o: StepOptions, d: KitDeps, beforeWarm?: () => void): Promise<StepOut> {
  const env = d.env ?? process.env;
  if ((name === "serve" || name === "rollback") && kit.uk.private_model) privateExtra(o.extra);
  const { folder: model, from: model_from } = resolveModel(o.model, env, kit.uk.model, !!kit.uk.private_model);
  const serveNeed = name === "serve" && kit.uk.optimized ? kit.manifest.order.gpu_count : undefined;
  const machine = kitDevices(await kitMachine(kit, d), env, serveNeed);
  let modelNotice: ModelNotice | undefined;
  let environmentNotice: string | undefined;
  let beforeUse = name === "warm" ? beforeWarm : undefined;
  // What follows the double dash reaches the engine: for an optimized kit's own program, only where it listens.
  if (name === "serve" && kit.uk.optimized) listenOnly(kit, model, o.extra);
  // A public optimized kit serves only after its own verify passed on this model folder, the folder unchanged since
  // (ownVerify): a start without one is refused, and a preview says so. Asked only where the kit fits this machine: a GPU
  // or an engine build that is another one has its own answer below (kit_does_not_fit, or stock on upgrade day). Stock
  // (kit rollback, a stock kit) needs no verify.
  const fitted = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  const own = name === "serve" && kit.uk.optimized && fitted.gpu !== "false" && fitted.engine !== "false" && !uncertainGpu(fitted, machine)
    ? ownVerify(kit, model) : "bound";
  const unverified = own === "bound" ? undefined : own;
  // A service manager may restart with another MODEL long after an update. Check the
  // selected home again before giving a line or running it. Stock remains available.
  if (name !== "rollback" && kit.uk.optimized) requireRevision(kit, model);
  // A private kit's folder that cannot match its selection: never served or warmed. Stock (rollback) is never refused.
  if (name !== "rollback") requirePrivateFolder(kit, model);
  if (name === "serve") {
    const given = resolve(pathArg(dir));
    const direct = existsSync(join(given, MANIFEST_FILE));
    // An explicit kit (even a symlink) stays on that kit, including a previous slot.
    // Look beside the actual signed folder, never beside a caller's alias.
    let home: ReturnType<typeof readHome> | undefined;
    try {
      home = readHome(direct ? dirname(kit.dir) : given, "lookup");
    } catch (e) {
      // An explicit folder still works beside a torn home. Unsafe ownership stays a refusal.
      if (!direct || !(e instanceof CliError) || e.code !== "kit_home_invalid") throw e;
      modelNotice = modelAdvice(kit, model, "unconfirmed");
    }
    const slot = basename(kit.dir);
    if (!direct && (home?.current !== slot || home.run_id !== kit.manifest.run_id)) {
      throw new CliError("kit_home_invalid", "The kit home changed while opening the kit.", "refused",
        "Nothing was started. Check the kit in use before serving it.");
    }
    const which = home?.current === slot ? "current" : home?.previous === slot ? "previous" : null;
    const expected = which === "current" ? home?.current_model_ref : which === "previous" ? home?.previous_model_ref : undefined;
    if (which && home?.unreadable?.includes(which)) modelNotice = modelAdvice(kit, model, "unconfirmed");
    // A standalone kit can have a saved check even without a home. When both
    // exist the selected home wins over a later check of another directory.
    const kept = readVerifyModel(kit);
    const moved = expected ? selection(kit, model) !== expected.selection : kept?.folder !== model;
    const prior = expected ?? kept;
    // A retained report or unreadable record establishes a prior check, but
    // cannot tell us which files were checked. A first use has neither.
    const unbound = !prior && (verifyModelPresent(kit) || hasVerifyOut(kit));
    const changed = !!modelNotice || unbound || (!!prior && (moved || !prior.print || kitPrint(kit, model) !== prior.print));
    const listed = kit.manifest.files.some(f => f.path === MODEL_LIST);
    if (changed && !listed && expected?.layout) {
      // Old kits cannot compare contents. Retain their existing refusal for a known different layout.
      const layout = modelLayout(model);
      if (layout && layout.digest !== expected.layout) throw otherHomeModel(kit, model);
    }
    if (changed || (!expected && verifyUnfinished(kit)) || newerFailure(kit, model) || uncertainFolder(kit, model, kept)) {
      modelNotice = modelAdvice(kit, model, "unconfirmed");
    }
    // A private kit's engine starts only on files its own verify that passed matched to the files its order selected,
    // every one of them as it was then: a change, a folder no verify of this kit bound, or a selection that cannot be
    // confirmed starts nothing, where a public kit only warns. The binding alone decides (privateBinding): the home's
    // reference for this kit names the folder as `rightnow update` last saw it, so this kit's verify that passed on the
    // folder as it is now binds it however that reference reads, and the verify a refusal names is the step that clears
    // it. Then nothing is left to warn about. A verify of another kit in the same home (the kit in use before a switch)
    // never binds it. A preview starts nothing: it says the selection is unconfirmed when the folder is not bound.
    if (kit.uk.private_model) {
      const bound = privateBinding(kit, model, expected);
      if (bound === "bound") modelNotice = undefined;
      else if (o.run ?? !o.io.json) throw privateWithheld(kit, model, bound, { extra: o.extra });
      else modelNotice = modelAdvice(kit, model, "unconfirmed");
      beforeUse = () => {
        if (!direct) {
          const current = readHome(given, "lookup");
          if (current?.current !== slot || current.run_id !== kit.manifest.run_id || JSON.stringify(current) !== JSON.stringify(home)) {
            throw new CliError("kit_home_invalid", "The kit home changed before serving.", "refused",
              "Nothing was started. Check the kit in use before serving it.");
          }
        }
        // A later passing check of different files cannot describe the files
        // this invocation selected before the engine began loading.
        if (readVerifyModel(kit)?.print !== kept?.print) throw privateWithheld(kit, model, "changed", { extra: o.extra });
        requirePrivateBinding(kit, model, expected, { extra: o.extra });
      };
    }
    // A preview never reads weights, launches a process or sends a report.
    // A replaced model record can describe the new files even when the report still belongs to the old ones.
    const conflicting = () => {
      const reply = readVerifyReply(kit);
      return reply === "changed" || (!reply && readVerifyDispatch(kit) === "blocked");
    };
    if (!unverified && listed && (o.run ?? !o.io.json) && (changed || (modelNotice && conflicting()))) {
      const print = await checkedModelPrint(kit, model, expected?.layout, o.io);
      if (!print) throw withheldStart(kit, model, o.extra);
      if (!direct) {
        const selected = readHome(given, "lookup");
        if (JSON.stringify(selected) !== JSON.stringify(home)) {
          throw new CliError("kit_home_invalid", "The kit selection changed while checking the model.", "refused",
            "Nothing was started. Check the selected kit and model before starting again.");
        }
      }
      if (!o.io.json) o.io.err((unbound || !changed ? "The saved model selection is unavailable." : "The folder or its metadata changed.") +
        " All listed files match the kit. No new verification ran.");
    }
    // No file is read whole for a start that cannot be: the kit's own verify on this folder comes first (ownVerify above).
    if (unverified) {
      if (o.run ?? !o.io.json) throw unverifiedStart(kit, model, unverified, o.extra);
      modelNotice = modelAdvice(kit, model, "unconfirmed");
    }
    // A saved check describes the original machine. Keep a direct start and
    // its file checks independent of this warning. Stock has no such dependency.
    if (!modelNotice && kept?.folder === model) {
      environmentNotice = environmentChange(kept, machine)?.message;
      if (environmentNotice) modelNotice = modelAdvice(kit, model, "unconfirmed");
    }
    if (modelNotice && o.run && !o.io.json) o.io.err(modelWarning(modelNotice, environmentNotice));
    else if (modelNotice && o.run) event(o.io, { event: "kit", step: name, ...modelNotice });
  }
  // A private kit's warm starts its engine on the folder: only after its own verify that passed bound the folder, as it is
  // now. Its order is verify, then warm, then serve. A public kit warms before its verify, as before.
  if (name === "warm" && kit.uk.private_model) {
    beforeUse = () => {
      beforeWarm?.();
      requirePrivateBinding(kit, model, undefined, { warm: true });
    };
    beforeUse();
  }
  // warm starts an engine beside whatever runs: never on a GPU in use. serve and rollback are the engine itself.
  if (name === "warm") gpuGuard(machine, kit.manifest.order.gpu_count, env, nextStep(["kit", "warm"], atDir(kit.dir), { model }), o.allowUnread);
  const f = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  if (name === "warm") requireKitGpu(kit, f, machine, "warm");
  if (name === "serve" && kit.uk.optimized) requireKnownCards(kit, f, machine);
  // Upgrade day: this machine's engine moved to another version of the same engine, on the GPU the kit was made for, where
  // the kit already ran or was verified. The person's own line (--run, as their process manager runs it at every start)
  // keeps their server up: it runs the kit's stock program instead, on the same line, and says once that the kit is OFF,
  // why, and the way back to it. Another engine (sglang for a vllm kit) cannot run the kit's stock program, and a kit that
  // never ran here was not upgraded away from: both refuse with the install lines, as before.
  const order = kit.manifest.order;
  const upgraded = name === "serve" && kit.uk.optimized && f.gpu !== "false" && f.engine === "false" && o.run === true
    && machine.engine?.name === order.engine && machine.engine.version !== order.engine_version && ranHere(kit, env);
  // A kit is served only where it was made for: on another GPU or engine build its kernels would not turn on (or would
  // run where they were never measured), so serve refuses, with what was read and what the kit was made for. rollback
  // (stock) is never refused.
  if (name === "serve" && kit.uk.optimized && (f.gpu === "false" || f.engine === "false") && !upgraded) {
    const o2 = kit.manifest.order;
    const what = f.gpu === "false" ? "GPU" : "engine build";
    const install = f.gpu === "false" ? null : engineLines(kit, f, machine);
    throw new CliError("kit_does_not_fit", `The kit was made for ${o2.gpu_count}x ${o2.gpu_name} with ${o2.engine} ${o2.engine_version}, and this machine's ${what} is another one, so it was not served.`, "machine",
      `Nothing was started. ${install ? `Get its engine with ${install.engine_install.join(" or ")} then serve it where that engine runs.` : "Serve it on a machine with the GPU it was made for. kit check names what was read here."} Stock still serves with kit rollback.`,
      { data: { fits: f, made_for: kit.uk.fit, ...install }, next: installSteps(install) });
  }
  const step = upgraded ? "rollback" : name;
  const argv = programArgv(kit, step, o.extra);
  const server = name === "serve" || name === "rollback";
  const off = name === "serve" ? staysOff(kit, f) : null;
  const out = { kit, fits: f, machine, argv, model, model_from, modelNotice, environmentNotice, dirArg: resolve(pathArg(dir)), kitOn: off === null ? null : { on: false, why: off }, ...(upgraded ? { stock: true as const } : {}), ...(unverified ? { unverified } : {}) };
  if (server && (o.run === false || (o.run === undefined && o.io.json))) return { ...out, run: null };
  if (name !== "warm") notBesideStarted(kit, out.dirArg, name, model, o.extra, d.system);
  const told = (line: string) => {
    if (!o.io.json) o.io.err(paintLines(line, colourOn(o.io.tty?.err === true)));
  };
  const open = server ? openToOthers(o.extra, d.env ?? process.env) : null;
  if (open) told(`${marks().going} ${open}`);
  if (upgraded) {
    const made = order;
    const here = machine.engine ? `${machine.engine.name} ${machine.engine.version}` : "another build";
    const install = engineLines(kit, f, machine)?.engine_install ?? [];
    event(o.io, { event: "kit", step: name, on: false, why: "the engine build", serving: "stock" });
    told([`${marks().going} The kit is OFF on this machine: its engine is now ${here}, and the kit runs only on ${made.engine} ${made.engine_version}. Stock serves on this same line, at stock's speed.`,
      install.length > 0 ? `To turn the kit on again, get ${made.engine} ${made.engine_version} back, then restart this line: ${install.join(" or ")}` : `To turn the kit on again, get ${made.engine} ${made.engine_version} back, then restart this line.`].join("\n"));
  } else if (off !== null) told(`${marks().going} ${STAYS_OFF}`);
  // Once the engine answers, its log says whether the kit is on. A stock kit has nothing to turn on, and an address that
  // answers before the start is another server's: nothing it says is about this engine.
  const url = name === "serve" && kit.uk.optimized && !upgraded ? healthUrl(kit.uk.serve, o.extra) : null;
  const monitor = url === null || (await answers(url)) ? null : (beforeReady?: () => boolean) => watchKit(url, join(kit.dir, ".rightnow-serve.log"), (k, answered) => {
    event(o.io, { event: "kit", step: name, ...onData(k) });
    told(`${k.on === true && !k.part ? marks().done : marks().going} ${kitOnText(k, answered)}`);
  }, { ops: kit.uk.ops, limitMs: kit.uk.serve.ready_s * 1000, everyMs: d.healthMs, beforeReady });
  // A private watcher belongs to the new child under the kit lock, never to a
  // previous holder of the log or the port. Keep public monitoring unchanged.
  let watch = monitor && !kit.uk.private_model ? monitor() : null;
  const watchPrivate = monitor && kit.uk.private_model ? (check: () => boolean) => {
    watch = monitor(check);
    return watch;
  } : undefined;
  // A rollback says when stock answers, as a serve says when the kit is on. An address that answered before is another server's.
  const stockUrl = name === "rollback" ? healthUrl(kit.uk.serve, o.extra) : null;
  const stockWatch = new AbortController();
  if (stockUrl !== null && !(await answers(stockUrl))) void (async () => {
    const until = performance.now() + kit.uk.serve.ready_s * 1000;
    while (!stockWatch.signal.aborted && performance.now() < until) {
      if (await answers(stockUrl, { signal: stockWatch.signal })) {
        if (!stockWatch.signal.aborted) told(`${marks().done} Stock is on, without the kit.`);
        return;
      }
      await Bun.sleep(d.healthMs ?? 3_000);
    }
  })();
  try {
    const run = await runStep(kit, step, { io: o.io, lostLog: () => watch?.lostLog(), model, extra: o.extra, env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, beforeUse, watchPrivate,
      ...(beforeWarm && !o.io.sessionWarm && { hangup: "ignore" as const }) });
    // The stock program was written for the kit's engine build: a newer one can refuse one of its flags. Then stock did
    // not start either, and that is the build's doing, never the kit's: the same way back. Only an end within the kit's own
    // ready time reads so: a stock server that served for a week and then exited gets the plain exit line. It runs as
    // rollback, so it writes .rightnow-rollback.log and leaves the serve log, and the loader's ON lines in it, as they were.
    if (upgraded && !run.stopped && run.exit_code !== 0 && run.seconds <= kit.uk.serve.ready_s) {
      const install = engineLines(kit, f, machine)?.engine_install ?? [];
      told(`${marks().going} Stock could not start on this engine build either: the kit's stock program was written for ${order.engine} ${order.engine_version}. To serve again, get ${order.engine} ${order.engine_version} back, then restart this line${install.length > 0 ? `: ${install.join(" or ")}` : "."}`);
    }
    return { ...out, kitOn: watch?.read() ?? out.kitOn, run };
  } finally {
    watch?.stop();
    stockWatch.abort();
  }
}

const VERDICT_WORDS: Record<Verdict, string> = {
  verified: WORDS.verified!,
  below_our_measure: WORDS.below_speed!,
  not_comparable: "Shown on the run's page as reported by you: the verdict holds only on the GPU type, engine build and model files the kit was made for.",
  failed: "Recorded. Keep stock serving. The run page shows the next step.",
};

export const RECEIPT_LOST = "RightNow received the report. The verdict could not be saved in its usual place. Check the original run. Do not send this report again.";

export interface Verified extends Partial<EngineLines> {
  kit_dir: string;
  run_id: string;
  ran: StepRun | null;
  fits: Fits;
  /** Local evidence only. A saved result never implies that this invocation measured anything. */
  verification_source?: "fresh" | "saved";
  verification_issue?: "report_mismatch" | "copy_unconfirmed";
  /** The verify program's own verdict and sentence, on this machine. The sentence is never sent. */
  program: { verdict: Verdict; why: string | null };
  body: VerifyBody;
  sha256: string;
  posted: boolean;
  /** A repeat Send found a prior reply for these exact saved result bytes. */
  already_posted?: true;
  /** A send may have reached the run, but the local check has no matching reply. */
  post_unconfirmed?: true;
  /** A local read found the exact original bytes. No permission to send is implied. */
  post_recovery?: "review_required";
  retry_after_s?: number;
  /** A reply was received, but could not be kept with this report. It must not be sent again automatically. */
  receipt_saved?: false;
  /** A different check is current now. This reply cannot authorize serving or switching it. */
  report_changed?: true;
  /** The server's verdict on the posted numbers. */
  verdict: Verdict | "unknown" | null;
  /** Why, in RightNow's closed word (verify/verdict.ts): null before a send, and where its answer named none. */
  reason: string | null;
  /** The model's folder the verify program read (null with --last). Read on this machine only, never sent. */
  model_folder: string | null;
  /** Whether the kit is an optimized one (its signed manifest.json's optimized): a stock kit has no op to turn on. Never sent. */
  optimized: boolean;
  /** A private kit (kit/uk.ts private_model): it names no model or revision. Present only then. Never sent. */
  private_model?: true;
  /**
   * The loads the kit's price was set on (its figures.priced_loads), and those this result did not measure: no row, or
   * no reading of stock, of the kit or of its gain, or explicitly unconfirmed on an optimized kit. null if absent:
   * nothing here changes. Numbers only, read on this machine; never sent (the body is built as before).
   */
  priced: { loads: number[]; missing: number[]; unconfirmed?: number[] } | null;
  /**
   * How much of the gain we measured this machine reached, at the load that reached least (verify/verdict.ts gainReached).
   * Only on an optimized kit that counts as verified here. Read on this machine, never sent.
   */
  gain_reached?: GainReached;
}

/**
 * The priced loads a verify result did not measure. A load counts only with both readings and the gain the program
 * computed from them: the CLI times and grades nothing, it only reads whether the program measured that load. [] when
 * the kit names no priced load.
 */
export function pricedMissing(priced: readonly number[] | null, loads: readonly LoadRow[], unconfirmed: readonly number[] = []): number[] {
  if (!priced) return [];
  return priced.filter((n) => {
    const l = loads.find((x) => x.in_flight === n);
    return unconfirmed.includes(n) || !l || l.gain === null || readingFigure(l.stock) === null || readingFigure(l.ours) === null;
  });
}

/** Why a verify does not count as verified on this machine (countsVerified): closed words. */
export type NotVerifiedWhy = "program" | "gpu_differs" | "engine_differs" | "priced_load_missing" | "server_differs" | "report_mismatch" | "copy_unconfirmed";

/**
 * Whether a verify counts as verified here, and if not, why: the kit's own program said verified (`program`), this
 * machine's GPU reads as the one the kit was made for (`gpu_differs`: another GPU, or one that was not read),
 * the current engine is confirmed for an optimized kit (`engine_differs`), it measured every load the kit was
 * priced on (`priced_load_missing`), and RightNow's verdict on the posted numbers, when
 * it gave one this CLI reads, says the same (`server_differs`). A verdict word this CLI does not know is not taken as a
 * no: the verdicts are a closed list, and a newer one is shown as it came. Deploy reads ready, update switches and kit
 * verify names the serve line only on a yes.
 */
export function countsVerified(v: Pick<Verified, "program" | "verdict" | "priced" | "verification_issue"> &
  { optimized?: boolean; fits: Pick<Fits, "gpu"> & Partial<Pick<Fits, "engine">> }): { ok: true; why: null } | { ok: false; why: NotVerifiedWhy } {
  if (v.verification_issue === "copy_unconfirmed") return { ok: false, why: "copy_unconfirmed" };
  if (v.program.verdict !== "verified") return { ok: false, why: "program" };
  if (v.fits.gpu !== "true") return { ok: false, why: "gpu_differs" };
  if ((v.priced?.missing.length ?? 0) > 0) return { ok: false, why: "priced_load_missing" };
  if (v.verification_issue) return { ok: false, why: "report_mismatch" };
  if (v.verdict !== null && v.verdict !== "unknown" && v.verdict !== "verified") return { ok: false, why: "server_differs" };
  if (v.optimized && v.fits.engine !== "true") return { ok: false, why: "engine_differs" };
  return { ok: true, why: null };
}

/** Loads as a person reads them: "8", "1 and 8", "1, 8 and 32". */
export function loadWords(loads: readonly number[]): string {
  return loads.length > 1 ? `${loads.slice(0, -1).join(", ")} and ${loads.at(-1)}` : String(loads[0] ?? "");
}

/** The load belongs to this report, never to the model, hardware or price. */
export function loadList(loads: readonly number[]): string | null {
  if (!loads.length) return null;
  return loads.length === 1 ? requestLoad(loads[0]!) : `${loadWords(loads)} requests in flight`;
}

/** A mixed selection and an unread required capacity cannot establish where a kit fits. */
function requireKnownCards(kit: LocalKit, f: Fits, machine: Report): void {
  const why = uncertainGpu(f, machine);
  if (why) throw new CliError("kit_does_not_fit", "GPU fit could not be confirmed.", "machine",
    "Nothing was started. " + why, { data: { fits: f, made_for: kit.uk.fit } });
}

/** Only fresh measurements need the current device check. The saved result still reads with --last. */
function requireKitGpu(kit: LocalKit, f: Fits, machine: Report, step: "warm" | "verify" = "verify"): void {
  requireKnownCards(kit, f, machine);
  if (f.gpu !== "false") return;
  const o = kit.manifest.order;
  const data = { fits: f, made_for: kit.uk.fit };
  requireGpuCount(machine, o.gpu_count, data);
  const gpu = `${o.gpu_count}x ${o.gpu_name}`;
  throw new CliError("kit_does_not_fit", `The kit was made for ${gpu}, and this machine's GPU is another one.`, "machine",
    step === "warm" ? `Nothing was started. Select ${gpu} and check the kit again.`
      : `Nothing was measured: a verify counts only on the GPU the kit was made for. Run it on a Linux machine with ${gpu}. kit check names what was read here.`,
    { data });
}

/** The saved body describes the original machine. Keep today's probe and send decision local. */
type EngineGuidance = { engineCheck?: readonly string[] };
type FolderGuidance = { folderIssue?: "folder_changed" | "binding_missing" };
type LocalVerification = Verified & EngineGuidance & FolderGuidance & { gpuRead: boolean; shareable: boolean };

/** Keep a failed measurement reportable on a readable machine. A positive cannot prove a different installation. */
function canShareMeasurement(optimized: boolean, verdict: Verdict, fit: Fits): boolean {
  return !optimized || verdict !== "verified" || (fit.gpu === "true" && fit.engine === "true");
}

/** Numbers measured where no GPU was read are shown, never sent, and a kit key sends none: refused before hours of measuring, not after. */
function postMaySend(post: boolean, machine: Report, env: Env): void {
  if (post && kitKeySet(env)) {
    const denied = kitKeyOnly();
    throw new CliError(denied.code, denied.message, denied.exit,
      "This call sent nothing. Keep the key for a server in place. Ask a workspace owner about sharing.");
  }
  if (post && !machine.gpu) {
    throw new CliError("no_gpu", "This machine's GPU could not be read. Nothing was sent.", "machine", "Nothing was measured or sent. Run rightnow doctor --json on the machine with the GPUs. A verify that sends nothing (rightnow kit verify or rightnow deploy without --post) measures here, and its numbers stay here.");
  }
}

/**
 * Under --post only: the kit's verify program crashed (it exited with an error, or ran past its time limit), so RightNow
 * is told with one closed word (kit/report.ts) before the CLI's own error is thrown as it is. Without a session nothing
 * is sent. The error, its exit and its data stay the same whatever the report's answer.
 */
async function reportCrash(crashed: boolean, post: boolean, runId: string, d: KitDeps, signal?: AbortSignal): Promise<void> {
  if (post && crashed) await sendReport(d.session ?? (() => current()), runId, "kit_verify_failed", { signal });
}

function checkVerificationActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new CliError("call_cancelled", "The verification request was cancelled.", "stopped",
    "This command sent no verification report. Check the original kit and model folders with kit verify --last before deciding whether to continue.",
    { retry: false });
}

interface VerifyOptions {
  /** Check the original local deployment after warm-up and under the measurement lock. */
  afterWarm?: () => void;
  /** Only a separately requested foreground local check may replace an unresolved send. */
  preserveReport?: boolean;
  /** A saved read by Update can only use its original background verification. */
  currentAttempt?: () => boolean;
  /** Update rechecks this same result inside the home lock, after any slow machine probes. */
  selection?: { current?: () => boolean };
  /** Internal read for a deployment poll. Never reassign a legacy result to a folder. */
  resumeKit?: string;
  model?: string;
  post: boolean;
  last: boolean;
  allowUnread?: boolean;
  reportSha256?: string;
  retryReport?: boolean;
  reportWorkspace?: ReportWorkspace;
}

function checkReportChoice(o: VerifyOptions): void {
  if (o.reportWorkspace && (!o.last || !o.post || !o.model?.trim() || !o.reportSha256)) {
    throw usage("Workspace checks apply to a reviewed report only. Use --last, --post, --model and --report-sha256 together.",
      "To read the saved result locally, use --last with the original folders and omit both workspace options.");
  }
  if (o.retryReport && (!o.last || !o.post || !o.model?.trim() || !o.reportSha256)) {
    throw usage("--retry-report needs --last, --post, --model and --report-sha256.",
      "Review the saved check first. Only approve a retry when post_recovery is review_required.");
  }
  if (o.reportSha256 === undefined) return;
  if (!o.last || !o.post || typeof o.reportSha256 !== "string" || !/^[a-f0-9]{64}$/.test(o.reportSha256)) {
    throw usage("--report-sha256 needs --last, --post and the 64 lowercase hexadecimal characters from data.sha256.",
      "Review the saved report with --last --json first. Send it only if you approve that exact report.");
  }
}

// Recognize the signed format before starting a check, even if there is no saved result.
// The files stay available for inspection, a manual rollback or a newer reader. Only a first version kit's check format
// can be one this CLI does not know: a second version kit's check is read in its own record (readRecordResult).
export function requireVerifyReader(kit: Pick<LocalKit, "uk">): void {
  if (kit.uk.needsNewReader) throw newReaderNeeded();
}

/** A conflicting history is never a request for deploy to start another measurement. */
export class OtherKitHistory extends CliError {}

/** The kit ID and the model revision alone cannot identify a local copy. An older
 * worker is evidence only for a result it actually finished in the named folder. */
function copyOfCheck(kit: LocalKit, kept = readVerifyModel(kit)): "same" | "different" | "unknown" {
  const worker = readDetached(kit);
  if (worker?.kit_dir != null && worker.kit_dir !== kit.dir) return "different";
  if (kept?.kit_origin !== undefined) return kept.kit_origin === verifyOrigin(kit) ? "same" : "different";
  if (!worker || worker.kit_dir !== kit.dir || worker.started_ms <= 0 || detachedAlive(worker) ||
      verifyUnfinished(kit) || (verifyOutTime(kit) ?? 0) < worker.started_ms) return "unknown";
  return "same";
}

const changedMeasurement = () => new CliError("verify_output_invalid", "The saved reply belongs to a different kit or model check.", "machine",
  "No report was sent by this command. Restore the original folders or run a new local check on idle GPUs.");

/** A fresh local check is a separate decision. Repeating a reporting command,
 * deploy or update never spends GPU time to find out whether a report arrived. */
export function checkNewVerification(kit: LocalKit): void {
  const dispatch = readVerifyDispatch(kit);
  const worker = readDetached(kit);
  const reply = readVerifyReply(kit);
  if (reply === "changed") throw changedMeasurement();
  if (!dispatch && !worker?.post) return;
  if (reply) return;
  // A dispatch for this copy survives a stale model or background worker.
  if (dispatch) throw lostDelivery(kit.manifest.run_id, outstandingWait(dispatch));
  if (!worker || detachedAlive(worker) || copyOfCheck(kit) === "different") return;
  const end = detachedEnd(kit);
  const wrote = worker.started_ms > 0 && (verifyOutTime(kit) ?? 0) >= worker.started_ms && !verifyUnfinished(kit);
  if ((end || wrote) && detachedPostUnknown(end, worker.post)) {
    throw lostDelivery(kit.manifest.run_id, end?.retry_after_s);
  }
}

function reportBusy(message: string, show: Next, pending = false): CliError {
  return new CliError("kit_busy", message, "refused",
    "This call sent nothing. When the other command finishes, check the saved report with " + nextLine(show, true),
    { next: [show], ...(pending && { data: { post_unconfirmed: true } }) });
}

export async function verifyCommand(dir: string, o: VerifyOptions, io: Io, d: KitDeps = {}, opened?: LocalKit): Promise<LocalVerification> {
  checkReportChoice(o);
  checkVerificationActive(io.signal);
  const reviewed = o.reportSha256;
  const kit = opened ?? (await openKit(dir, d.keys ?? KIT_KEYS));
  requireVerifyReader(kit);
  // This is the road to a verdict, a report and a switch: a second version kit's result gives none of them (kit verify
  // reads its numbers by recordVerify). Refused before anything runs.
  if (isRecordKit(kit.uk)) throw notJudged();
  if (!o.last) requireLinux(kit.manifest.run_id, d.platform);
  const delegated = o.preserveReport || (d.env ?? process.env)[DETACHED_ENV] === "1";
  const beforeMeasure = !o.last && (o.post || delegated || o.afterWarm) ? () => {
    checkNewVerification(kit);
    o.afterWarm?.();
  } : undefined;
  beforeMeasure?.();
  const machine = kitDevices(await kitMachine(kit, d), d.env ?? process.env);
  checkVerificationActive(io.signal);
  if (!o.last || kitKeySet(d.env ?? process.env)) postMaySend(o.post, machine, d.env ?? process.env);
  const fit = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  // On another GPU nothing is measured, whatever the model's folder: the numbers could never count here.
  if (!o.last) requireKitGpu(kit, fit, machine);
  const model = o.last ? null : modelFolder(o.model, d.env ?? process.env, kit.uk.model, !!kit.uk.private_model);
  if (model !== null) requireRevision(kit, model);
  // A folder with a file left out reads not comparable only after the whole measure: said before anything starts.
  if (model !== null) requireModelFiles(kit, model, misfit(kit, fit, machine));
  // A private kit's folder that cannot match its selection: said before anything starts, as the files above.
  if (model !== null) requirePrivateFolder(kit, model);
  const install = fit.engine === "false" ? engineLines(kit, fit, machine) : null;
  // verify runs the engine twice on this machine's GPUs: never on one in use.
  if (model !== null) gpuGuard(machine, kit.manifest.order.gpu_count, d.env ?? process.env, nextStep(["kit", "verify"], atDir(kit.dir), { model, post: o.post || undefined }), o.allowUnread);
  // The CLI a detached verify runs as has no terminal: a hangup does not stop its program (SIGINT and SIGTERM still do).
  const hangup = (d.env ?? process.env)[DETACHED_ENV] === "1" ? ("ignore" as const) : undefined;
  let ran: StepRun | null = null;
  // Known before the measure, so said before it: on another engine build the verify can only read not comparable.
  if (model !== null && !io.json) for (const line of engineText(kit.manifest.order, fit.engine, install?.engine_install)) io.err(line);
  if (model !== null) {
    try {
      ran = await runStep(kit, "verify", { io, model, env: d.env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, hangup, on: onOf(machine), beforeMeasure });
    } catch (e) {
      // Only this foreground measurement maps a terminal stop to exit 130.
      // A previous worker's failure keeps its own meaning.
      if (io.entry === "shell" && io.signal?.aborted && e instanceof CliError && e.code === "kit_step_stopped") {
        throw new CliError("call_cancelled", "Stopped verification before it finished.", "stopped",
          "This command sent no verification report. The partial result was discarded. Verify again only with permission on idle GPUs.",
          { retry: false });
      }
      await reportCrash(e instanceof CliError && verifyCrashed(e.code, e.data), o.post, kit.manifest.run_id, d, io.signal);
      throw e;
    }
  }
  let background: ReturnType<typeof detachedEnded> = null;
  let measuredOn = machine;
  if (o.last) {
    // A kept result is read only when no verify of the kit runs (it may be writing it) and one was written. A kit that
    // serves meanwhile is no reason to wait: serve never writes the result.
    checkLaunch(kit, o.model, d.env ?? process.env);
    if (verifyRunning(kit)) {
      if (o.post) throw busyCheck("A verification of this kit is still running.", kit, o.model, d.env ?? process.env);
      throw new CliError("kit_busy", "A verify of this kit is still running, so its result is not written yet.", "refused", `Read it again with --last when it ends. Its log: ${join(kit.dir, ".rightnow-verify.log")}`);
    }
    if (copyOfCheck(kit) === "different") {
      throw new OtherKitHistory("verify_not_run", "The saved verification does not confirm this kit folder.", "not_found",
        "Use the original kit and model folders. A new measurement needs approval and idle GPUs.");
    }
    if (o.currentAttempt?.() === false) throw new CliError("verify_not_run", "The verification changed during this update. Nothing was switched.", "not_found");
    try {
      background = detachedEnded(kit, kitKeySet(d.env ?? process.env));
    } catch (e) {
      // A verify started in the background without --post crashed: --last --post tells RightNow now. One started with
      // --post told it itself, when it crashed.
      const worker = readDetached(kit);
      const crashed = worker?.kit_dir === kit.dir && !worker.post && detachedEnd(kit)?.crashed === true &&
        (!worker.warm_ref || detachedPhase(kit) !== "warming");
      // Approval of a saved report never authorizes a later crash notification.
      if (reviewed === undefined && crashed && o.post) {
        postMaySend(true, machine, d.env ?? process.env);
        await reportCrash(true, true, kit.manifest.run_id, d, io.signal);
      }
      throw e;
    }
    if (!hasVerifyOut(kit)) throw noneKept(kit, o.model, d.env ?? process.env);
    // The verify that wrote it never said it finished (its CLI was killed hard): what it left is no result.
    if (background === "unfinished" || verifyUnfinished(kit)) {
      const next = [verifyNext(kit.dir, retryModel(kit, o.model, d.env ?? process.env))];
      throw new CliError("verify_not_run", "The last verify of this kit did not finish, so no result of it counts.", "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} again, on a GPU that is not serving.`, { next, data: { reason: "unfinished" } });
    }
  }
  // Keep the model record on both sides of the result read. A second check may have
  // completed in the same work folder, even with the same numeric report.
  let kept = readVerifyModel(kit);
  const copy = copyOfCheck(kit, kept);
  const historical = o.last && copy === "unknown";
  if (o.last && !historical) postMaySend(o.post, machine, d.env ?? process.env);
  const { measured: m, matches: consistent, bindingMissing, resultSha, unchanged: sameFile } = readVerifySnapshot(kit);
  const selected = o.last && o.model !== undefined ? resolveModel(o.model, d.env ?? process.env, kit.uk.model, !!kit.uk.private_model).folder : model;
  const measuredFolder = selected ?? kept?.folder;
  // A legacy result with no recorded model still goes through keptFor before it
  // can be used. Never approve a result recorded on a conflicting snapshot.
  if (o.last) requireRevision(kit, kept?.folder);
  const show = lastVerifyNext(kit.dir, measuredFolder);
  const changed = () => new CliError("verify_not_run", "The saved report has changed since it was reviewed.", "not_found",
    "Nothing was sent. Review the current report before deciding whether to share it. Run " + nextLine(show, true), { next: [show] });
  const unchanged = () => o.currentAttempt?.() !== false && !verifyRunning(kit) && !verifyUnfinished(kit) &&
    (historical || copy === "same") && copyOfCheck(kit, kept) === copy && JSON.stringify(kept) === JSON.stringify(readVerifyModel(kit)) && sameFile();
  if (!unchanged()) throw changed();
  if (o.last) {
    // A result kept under another GPU driver, engine or set of GPUs does not count here: each is part of what was
    // measured, and the numbers it gave are no longer this machine's. A part the record does not name (a CLI before
    // 2.6.17), or one not read now, is not compared.
    const moved = environmentChange(kept, machine);
    if (moved !== undefined) {
      const next = [verifyNext(kit.dir, retryModel(kit, o.model, d.env ?? process.env))];
      const Failure = historical ? OtherKitHistory : CliError;
      throw new Failure("verify_not_run", moved.message, "not_found",
        `Nothing was sent. Verify it again as this machine is now: ${nextLine(next[0]!)}, on a GPU that is not serving.`, { next, data: { reason: moved.reason } });
    }
    // Briefly missing probes must not rewrite a saved report. Keep the original
    // unknowns too. The live machine still controls eligibility and the GPU guard.
    if (kept) measuredOn = originalMachine(kept, machine);
    // --last with --model: the kept result counts only for the model folder it measured, at the same revision. One kept
    // for other weights, or one that does not say (a verify run by a CLI before 2.6.11), is no result for this folder.
    if (selected && !historical) {
      keptFor(kit, selected, undefined, o.resumeKit === undefined);
      // A legacy result at an exact pinned snapshot can acquire its first model record here.
      if (kept === null) kept = readVerifyModel(kit);
    }
  }
  if (o.selection) o.selection.current = () => unchanged() && !newerFailure(kit, selected ?? undefined);
  const body = buildVerify(kit, m, measuredOn);
  // A new reading cannot complete a measurement that never saw the GPU or
  // join an installed runtime's name to another runtime's measured version.
  // Keep old records without those fields readable and preserve confirmed receipts.
  const recorded = !o.last || kept?.hardware !== undefined;
  const order = kit.manifest.order;
  const positive = kit.uk.optimized && m.verdict === "verified";
  const legacy = !recorded && !kept?.engine;
  const observed = measuredOn.engine?.name === order.engine && measuredOn.engine.version === order.engine_version;
  const build = body.engine.name === order.engine && body.engine.version === order.engine_version;
  // A fresh private check may have taken hours. Re-read the selected directory before accepting it.
  // Saved checks with an explicit folder already require the same comparison in keptFor.
  const sameFolder = !kit.uk.private_model || o.last || m.verdict !== "verified" ||
    (!!model && kept?.folder === model && !!kept.print && kept.print === kitPrint(kit, model));
  // Only the fresh second reading can establish a change. A missing or conflicting
  // verifier reading cannot tell us which folder was checked.
  const folderIssue = !sameFolder && kept?.folder === model && kept.print ? "folder_changed"
    : !sameFolder || bindingMissing ? "binding_missing" : undefined;
  const matches = consistent && sameFolder && (!recorded || !!body.machine) &&
    (!positive || (legacy ? !measuredOn.engine || build : observed && build));
  const gpuRead = !!machine.gpu;
  const shareable = gpuRead && !!body.machine && matches && canShareMeasurement(kit.uk.optimized, m.verdict, fit);
  const sha256 = bodySha(body);
  if (reviewed !== undefined && reviewed !== sha256) {
    // Older reports could depend on the installed engine. Check whether that
    // field alone explains the difference, solely to choose the recovery hint.
    // Never send a reconstructed body or accept a different digest.
    if (legacy && !machine.engine && !historical && consistent &&
        reviewed === bodySha({ ...body, engine: { name: order.engine, version: order.engine_version } })) {
      const check = nextStep(["kit", "check"], atDir(kit.dir), { model: measuredFolder });
      throw new CliError("verify_not_run", "The engine build could not be confirmed for the reviewed report.", "not_found",
        `Nothing was sent. Check for ${order.engine} ${order.engine_version} on the original machine with ${nextLine(check, true)}. Then review the saved report again.`,
        { next: [check] });
    }
    throw changed();
  }
  const priced = reportLoads(kit, m.loads);
  // Another sender may publish its reply and remove the dispatch during this
  // read. Check for its final reply after observing the dispatch and send lock.
  const dispatch = readVerifyDispatch(kit, resultSha);
  if (o.post) checkVerifySend(kit, resultSha, show);
  const reply = readVerifyReply(kit, resultSha);
  const judged = reply === "changed" ? null : reply;
  const previous = reply ? null : dispatch;
  if (!unchanged()) throw changed();
  // Beside "verified": the least share of our gain that a load reached here, from the kit's signed figures.
  const withReached = (r: LocalVerification): LocalVerification => {
    const reached = kit.uk.optimized && countsVerified(r).ok ? gainReached(kit.uk.loads, m.loads) : null;
    return reached === null ? r : { ...r, gain_reached: reached };
  };
  const result = (posted: boolean, verdict: Verified["verdict"], reason: string | null = judged?.reason ?? null): LocalVerification => withReached({
    gpuRead, shareable,
    kit_dir: kit.dir, run_id: kit.manifest.run_id, ran, fits: fit, program: { verdict: m.verdict, why: m.why },
    body, sha256, posted, verdict, reason: posted ? reason : null, model_folder: model, optimized: kit.uk.optimized,
    ...(kit.uk.private_model ? { private_model: true as const } : {}), priced, ...install,
    verification_source: ran === null ? "saved" : "fresh",
    ...(historical ? { verification_issue: "copy_unconfirmed" }
      : !matches || reply === "changed" || previous === "blocked" ? { verification_issue: "report_mismatch", ...(folderIssue && { folderIssue }) } : {}),
  });
  if (reply === "changed") {
    if (o.post) throw changedMeasurement();
    return result(false, null);
  }
  if (previous === "blocked") {
    if (o.post) throw lostDelivery(kit.manifest.run_id, undefined, undefined, o.reportWorkspace);
    return { ...result(false, null), ...uncertainPost(undefined) };
  }
  // A saved receipt says what happened then. It cannot establish which copy ran,
  // even when a person explicitly supplied this report's digest.
  if (historical) {
    if (judged) return result(true, known(judged.verdict));
    if (previous) return { ...result(false, null), ...uncertainPost(outstandingWait(previous)) };
    if (background?.post_unconfirmed) return { ...result(false, null), ...uncertainPost(background.retry_after_s) };
    return result(false, null);
  }
  const prior = (receipt: NonNullable<typeof judged>): LocalVerification => ({
    ...result(true, known(receipt.verdict), receipt.reason),
    ...(receipt.receipt_saved === false ? { receipt_saved: false } : {}),
    ...(o.post ? { already_posted: true } : {}),
  });
  // Require the reviewed digest even on a repeat. Reuse a matching local reply
  // before opening a session. Never replace a confirmed negative with a retry.
  if (judged) return prior(judged);
  // A matching receipt survives changes in the CLI or host. Otherwise match the child's exact outbound body.
  if (background?.posted) {
    if (background.sha256 !== sha256) {
      throw new CliError("verify_output_invalid", "The background check's verdict cannot be matched to this report.", "machine",
        "This command sent nothing. Run the check again on an idle GPU before using its result.");
    }
    const why = background.reason;
    const sent = result(true, known(background.verdict), typeof why === "string" && REASON_WORD.test(why) ? why : null);
    if (o.post) sent.already_posted = true;
    return background.receipt_saved === false ? { ...sent, receipt_saved: false } : sent;
  }
  if (!unchanged()) throw changed();
  if (previous || background?.post_unconfirmed) {
    const delay = previous ? outstandingWait(previous) : background?.retry_after_s;
    const recoverable = o.last && !!selected && !o.currentAttempt && !o.resumeKit && shareable &&
      !kitKeySet(d.env ?? process.env) && canRepeatReport(previous, body);
    if (!o.post || !shareable) return { ...result(false, null), ...uncertainPost(delay),
      ...(recoverable && { post_recovery: "review_required" as const }) };
    if (!recoverable || reviewed === undefined || !o.retryReport) {
      throw lostDelivery(kit.manifest.run_id, delay, undefined, o.reportWorkspace);
    }
  } else if (o.retryReport) {
    // A previously copied recovery command is never permission for a first send.
    throw new CliError("verify_not_run", "There is no saved delivery to retry for this report.", "not_found",
      "Nothing was sent. Review the saved check with " + nextLine(show, true), { next: [show] });
  }
  // A contradictory positive cannot be normalized into an apparently successful submission.
  if (!shareable) {
    // Only after ruling out mismatched files, incomplete readings and earlier sends.
    // A missing observation during verification cannot be filled by a later probe.
    const original = recorded && !measuredOn.engine;
    if (positive && consistent && sameFolder && body.machine && fit.gpu === "true" && fit.engine !== "false" &&
        !priced?.missing.length && (original || (matches && !machine.engine))) {
      const missing = "The engine build was not recorded during verification.";
      if (original && fit.engine === "true" && machine.os === "linux" && measuredFolder) {
        // A successful check cannot add missing evidence to the old result. A
        // saved path without --model has not passed keptFor in this call.
        return { ...result(false, null), engineCheck: [
          missing,
          `The installed build now matches ${order.engine} ${order.engine_version}.`,
          ...(selected ? [
            "Verify again with permission on idle GPUs. This command keeps the new result local.",
            nextLine(verifyNext(kit.dir, selected)),
          ] : [
            "Confirm the original model folder by reading the saved result with --model.",
            nextLine(show),
          ]),
        ] };
      }
      const check = nextStep(["kit", "check"], atDir(kit.dir), { model: measuredFolder });
      return { ...result(false, null), engineCheck: [
        original ? missing : "The current engine build could not be confirmed.",
        `This kit needs ${order.engine} ${order.engine_version}. Run this check in the container or virtual environment that serves the model.`,
        nextLine(check),
        original ? "Once the build matches, verify again with permission on idle GPUs." : "Once the build matches, read the saved result again with --last.",
      ] };
    }
    return result(false, null);
  }
  if (o.post) {
    const sendError = (e: unknown): never => {
      if (!(e instanceof CliError)) throw e;
      if (e.code === "call_cancelled" || e.code === "verify_not_run") throw e;
      if (e.code === "kit_busy") throw reportBusy(e.message, show, !!previous);
      if (e.data?.post_unconfirmed || e.code === "local_write" || isWorkspaceMismatch(e)) throw e;
      if (previous) throw lostDelivery(kit.manifest.run_id, outstandingWait(previous), undefined, o.reportWorkspace);
      // A denied upload must not offer the same write again. Keep the local review
      // in the hint only. A separate read can propose sharing again.
      if (e.code === "owner_only" || e.code === "kit_key_only" || e.data?.owner_only === true) {
        throw new CliError(e.code, e.message, e.exit,
          "Ask a workspace owner about sharing. Review the saved report locally with " + nextLine(show, true),
          { data: e.data });
      }
      // Recovery from a definite refusal is a local read. Only that read can offer a
      // new, separately approved Send of the exact report still present on disk.
      const path = `/optimizations/${kit.manifest.run_id}/verify`;
      const said = answeredNo(e, path) ? "RightNow did not record them." : e.data?.cause === "proxy" ? "Nothing reached RightNow." : "Nothing was sent.";
      const proxy = proxyStep(e);
      const wait = e.data?.retry_after_s;
      const pause = typeof wait === "number" ? `Wait ${wait} s before another send.`
        : e.code === "rate_limited" ? "Wait a minute before another send." : undefined;
      const review = measuredFolder ? "Review the saved report here. Get fresh approval before sharing it."
        : "The saved result has no confirmed model folder. Review it here before sharing.";
      const advice = e.code === "verify_invalid" ? upgradeAdvice() : actionAdvice(e);
      const lines = (json: boolean) => [
        `${said} The measured numbers are kept.`,
        !json && proxy ? proxy.step : advice,
        pause, review, nextLine(show, json),
      ].filter(Boolean).join("\n");
      const auth = e.exit === "auth" && e.hint ? "\n" + e.hint : "";
      throw Object.assign(new CliError(e.code, e.message, e.exit, lines(true) + auth,
        { next: [show], data: e.data, human: e.human, retry: false }), { person: lines(false) });
    };
    const session = await (d.session ?? current)().catch(sendError);
    // Authentication can wait on a person. A replacement while it waited is a
    // new review, never a network failure or permission to send other numbers.
    const beforeSend = () => {
      if (io.signal?.aborted && previous) {
        const read = readRun(kit.manifest.run_id, o.reportWorkspace);
        const wait = outstandingWait(previous);
        throw new CliError("call_cancelled", "Stopped the retry. This command could not confirm the earlier report.", "stopped",
          unconfirmedReport(read, wait), { data: uncertainPost(wait), next: [read], retry: false });
      }
      checkVerificationActive(io.signal);
      if (!unchanged()) throw changed();
      if (o.last && selected) {
        keptFor(kit, selected);
        if (!unchanged()) throw changed();
      }
    };
    return withVerifySend(kit, resultSha, show, async () => {
      beforeSend();
      // A second process could have received and saved an answer while we signed in.
      const saved = readVerifyReply(kit, resultSha);
      if (saved === "changed") throw changedMeasurement();
      if (!unchanged()) throw changed();
      if (saved) return prior(saved);
      if (!io.json && o.last && reviewed === undefined) io.err("Preparing this report for run " + kit.manifest.run_id + "\n" + JSON.stringify(body));
      // Recheck after a session refresh. After dispatch keep the actual answer
      // even when the caller has stopped waiting.
      const { reply, dispatched } = await deliverReport({ kit, session, result: resultSha, body, previous, beforeSend, current: unchanged,
        expected: o.reportWorkspace, timeoutMs: d.postMs ?? VERIFY_POST_MS }).catch(sendError);
      const word = reply?.verdict;
      const why = reply?.reason;
      const sent = result(true, known(word), typeof why === "string" && REASON_WORD.test(why) ? why : null);
      const expected = JSON.stringify(dispatched);
      const ownsReport = () => unchanged() && JSON.stringify(readVerifyDispatch(kit, resultSha)) === expected;
      try {
        if (await saveVerifyPosted(kit, word, resultSha, why, ownsReport) && ownsReport()) {
          try { saveVerifyDispatch(kit, null, ownsReport); } catch { /* The confirmed reply takes precedence. */ }
          return sent;
        }
      } catch { /* A local failure does not undo a confirmed send. */ }
      // The answer belongs to the original request even if its input file is
      // being replaced. It can never authorize the replacement or start Serve.
      const replaced = !ownsReport();
      try { finishVerifyDispatch(kit, dispatched, word, why); } catch { /* Retain the outstanding dispatch. */ }
      return { ...sent, receipt_saved: false, ...((replaced || !unchanged()) && { report_changed: true as const }) };
    });
  }
  return result(false, null);
}

/** Restore the measured values only. An older record may have no hardware field at all. */
function originalMachine(kept: Partial<VerifiedOn>, live: Report): Report {
  const [name, version] = kept.engine?.split(" ") ?? [];
  const engine = (name === "vllm" || name === "sglang") && version ? { name, version } as const : null;
  if (kept.hardware === undefined) return kept.engine ? { ...live, engine } : live;
  const cards = kept.gpus?.match(/^([1-9][0-9]{0,5}) x (.+)$/);
  const gpu = kept.hardware && cards ? {
    ...kept.hardware, driver: kept.driver ?? "unknown", count: Number(cards[1]), name: cards[2]!,
  } : null;
  return { ...live, engine, gpu };
}

/** What doctor read of this machine, as a verify keeps it beside its result (VerifyModel): each part null when not read. */
function onOf(m: Report): VerifiedOn {
  const driver = m.gpu !== null && m.gpu.driver !== "unknown" ? m.gpu.driver : null;
  return { driver, engine: m.engine !== null ? `${m.engine.name} ${m.engine.version}` : null,
    gpus: m.gpu !== null ? `${m.gpu.count} x ${m.gpu.name}` : null,
    hardware: m.gpu ? { vendor: m.gpu.vendor, memory_gb: m.gpu.memory_gb, runtime: m.gpu.runtime } : undefined };
}

/** Compare only known observations. A missing probe is not evidence of a change. */
export function environmentChange(kept: Partial<VerifiedOn> | null, machine: Report) {
  const moved = changedPart(kept, onOf(machine));
  if (!moved) return;
  const what = moved === "driver" ? "The GPU driver" : moved === "engine" ? "The serving engine" :
    moved === "runtime" ? "The GPU runtime" : "This machine's GPUs";
  return { reason: `${moved === "gpus" ? "gpu" : moved}_changed`,
    message: `${what} changed since this kit's last verify, so its result does not count here.` };
}

function changedPart(kept: Partial<VerifiedOn> | null, now: VerifiedOn) {
  if (!kept) return;
  for (const k of ["driver", "engine", "gpus"] as const) {
    if (kept[k] != null && now[k] !== null && kept[k] !== now[k]) return k;
  }
  const then = kept.hardware, here = now.hardware;
  if (!then || !here) return;
  if (then.vendor !== here.vendor) return "gpus";
  if (then.memory_gb > 0 && here.memory_gb > 0 && then.memory_gb !== here.memory_gb) return "gpus";
  if (then.runtime && here.runtime && then.runtime !== here.runtime) return "runtime";
}

/**
 * The kept verify measured `folder` (a real path) at its revision, with the same weights in it (modelPrint), or
 * verify_not_run (not_found, as no result for this folder): its next is the verify of this folder. data.reason says
 * which: other_model (another folder or revision, other weights put in that folder since, or a print an older CLI read
 * from fewer of its files) or model_unknown (the kept result names none: a verify run by a CLI before 2.6.11, and the
 * folder is not the snapshot of the revision the kit pins, in a Hugging Face snapshots folder: a folder that only bears
 * that revision's name is not).
 */
function keptFor(kit: LocalKit, folder: string, beforeSwitch?: { posted: boolean }, adopt = true): string {
  // Read where the result is read and where runStep wrote it: the work folder of this process's own environment.
  const kept = readVerifyModel(kit);
  const listed = modelListPaths(kit);
  const sameFolder = kept !== null && copyOfCheck(kit, kept) === "same" && kept.folder === folder && kept.revision === snapshotRevision(folder);
  // A print that could not be read whole is unknown: unknown is never the same weights, not even as another unknown.
  const now = sameFolder ? kitPrint(kit, folder) : null;
  if (sameFolder && kept.print !== null && now !== null && kept.print === now) return now;
  // A result a CLI before 2.6.11 kept names no folder at all. It counts once for the local snapshot of the very revision
  // the kit pins, the folder the kit's numbers hold for, while it holds every file of the kit's list, and from then on
  // names it.
  const pinned = kit.uk.model?.revision ?? null;
  if (adopt && kept === null && copyOfCheck(kit, kept) === "same" && !verifyModelPresent(kit) && pinned !== null && snapshotRevision(folder) === pinned &&
      modelFilesShort(kit, folder) === null && canAdopt(kit, folder)) {
    // Adopting an old result records its pinned folder, not a new measurement start.
    writeVerifyModel(ensureVerifyWork(kit), folder, listed, 0);
    const adopted = readVerifyModel(kit);
    if (adopted?.folder === folder && adopted.print !== null) return adopted.print;
  }
  const next = [verifyNext(kit.dir, folder)];
  // A print an older CLI kept (print_v 1) was read from fewer of the folder's files. When the folder still prints the
  // same that way, its weights did not change: the print did, and the verify is asked again for that reason alone.
  const olderPrint = sameFolder && kept.print_v < PRINT_V && kept.print !== null && now !== null && modelPrintV1(folder) === kept.print;
  const message = kept === null
    ? "The verify result kept for this kit does not say which model folder it measured, so it does not count for this one."
    : sameFolder
      ? kept.print === null || now === null
        ? "The weights in that model folder could not be read whole, so the verify kept for this kit does not count for them."
        : olderPrint
          ? "The verify kept for this kit was taken by an older rightnow CLI, which read fewer of the model's files, so it does not count for this folder."
          : "The weights in that model folder changed since the verify kept for this kit, so it does not count for them."
      : "The verify result kept for this kit measured another model folder, so it does not count for this one.";
  const state = beforeSwitch ? (beforeSwitch.posted ? "The numbers were sent. Nothing was switched." : "Nothing was switched.") : "Nothing was sent.";
  throw new CliError("verify_not_run", message, "not_found", `${state} Run ${nextLine(next[0]!)} first, on a GPU that is not serving.`, { next, data: { reason: kept === null ? "model_unknown" : "other_model" } });
}

/** A lost cache file cannot reassign a saved result while the home still names the old folder. */
function canAdopt(kit: LocalKit, folder: string): boolean {
  const h = readHome(dirname(kit.dir), "lookup");
  if (!h || h.run_id !== kit.manifest.run_id) return true;
  const name = basename(kit.dir);
  const slot = h.current === name ? "current" : h.previous === name ? "previous" : null;
  if (!slot) return true;
  const ref = slot === "current" ? h.current_model_ref : h.previous_model_ref;
  return !h.unreadable?.includes(slot) && (!ref || (ref.selection === selection(kit, folder) && ref.print === kitPrint(kit, folder)));
}

/** The exact signed kit and real model path. Shared homes never store a local folder name. */
function selection(kit: LocalKit, folder: string): string {
  return createHash("sha256").update(JSON.stringify([kit.manifest_sha256, folder])).digest("hex");
}

export function verifiedModelRef(kit: LocalKit, folder: string, result: Pick<Verified, "posted">): ModelRef {
  const layout = modelLayout(folder)?.digest ?? null;
  return { selection: selection(kit, folder), layout, print: keptFor(kit, folder, result) };
}

export interface ModelNotice {
  model_status: "different" | "unconfirmed";
  verify_line: string;
}

export function modelAdvice(kit: LocalKit, folder: string | null, status: ModelNotice["model_status"]): ModelNotice {
  return { model_status: status, verify_line: nextLine(verifyNext(kit.dir, folder)) };
}

/** An old file date alone can be clock skew. Real unfinished attempts have their own marker. */
export function uncertainFolder(kit: LocalKit, folder: string | undefined | null, kept = readVerifyModel(kit)): boolean {
  if ((kept || hasVerifyOut(kit)) && copyOfCheck(kit, kept) !== "same") return true;
  if (!kept || kept.folder !== folder || kept.started_ms <= 0) return false;
  const written = verifyOutTime(kit);
  if (written === null || !Number.isFinite(written)) return true;
  if (written >= kept.started_ms) return false;
  try {
    const r = readVerifySnapshot(kit);
    // The report has whole seconds. Do not round a later model marker down to meet it.
    const started = r.measured.started_utc && Date.parse(r.measured.started_utc);
    return !r.matches || !started || !Number.isFinite(started) || started < kept.started_ms || !r.unchanged();
  } catch (e) {
    if (e instanceof CliError) return true;
    throw e;
  }
}

export function modelWarning(n: ModelNotice, environmentNotice?: string): string {
  const why = environmentNotice ?? (n.model_status === "different"
    ? "The model or folder differs from the verified selection."
    : "The previous verification could not be confirmed for these files.");
  return `${why} Verify on an idle GPU before relying on the results. Run ${n.verify_line}`;
}

export function otherHomeModel(kit: LocalKit, folder: string): CliError {
  const next = verifyNext(kit.dir, folder);
  return new CliError("verify_not_run", "These model files or their folder differ from the ones verified for this kit.", "not_found",
    `Nothing was started or switched. Use the verified folder, or verify the intended model on an idle GPU with ${nextLine(next)} and run update again.`,
    { data: { reason: "other_model" }, next: [next] });
}

/**
 * Whether a kit may start on a model folder: "bound" when this kit's own verify passed on that folder and every file in it
 * prints as it did when that verify began, else why not, in closed words. not_verified: no verify of this kit is kept on
 * this machine (a first use). folder_unbound: a result or record is kept that cannot be tied to this copy of the kit and
 * this folder (a result with no record of its folder, a record that does not read, a check of another copy, a result
 * older than its record). other_folder: this kit's verify measured another folder. folder_changed: a file in the folder
 * changed, came or went since, or the folder could not be read whole. verify_unfinished: a verify of this kit runs now or
 * did not finish. verify_failed: the newest verify of this kit here did not pass (its own verdict, a priced load it did
 * not measure, RightNow's verdict, a result that does not match the kit). folder_unnamed (folder null, rightnow update
 * only): no folder was named and none could be told, while a verify of this kit is kept. Only this kit's own verify
 * binds: a verify of another kit, the kit in use before a switch too, never does, and neither does a home's saved
 * selection alone. Read on this machine only, never sent.
 */
export type OwnVerify = "bound" | "not_verified" | "folder_unbound" | "other_folder" | "folder_changed" | "verify_unfinished" | "verify_failed" | "folder_unnamed" | "not_judged";
export type Unverified = Exclude<OwnVerify, "bound">;

export function ownVerify(kit: LocalKit, folder: string | null): OwnVerify {
  const worker = readDetached(kit);
  const running = () => verifyRunning(kit) || verifyUnfinished(kit) || (!!worker && detachedAlive(worker));
  // A second version kit's kept result is read in its own record, and gives its numbers and no verdict: never bound.
  if (isRecordKit(kit.uk)) {
    if (running()) return "verify_unfinished";
    if (!hasVerifyOut(kit)) return "not_verified";
    try {
      readRecordResult(kit);
    } catch {
      return "verify_failed";
    }
    return "not_judged";
  }
  const kept = readVerifyModel(kit);
  if (!kept) return running() ? "verify_unfinished" : verifyModelPresent(kit) || hasVerifyOut(kit) ? "folder_unbound" : "not_verified";
  if (copyOfCheck(kit, kept) !== "same") return "folder_unbound";
  if (folder === null) return "folder_unnamed";
  if (kept.folder !== folder) return running() ? "verify_unfinished" : "other_folder";
  // The folder's print now beside the one this verify took, as a home's saved selection is compared (homeModelStatus):
  // "same" only when every file prints as it did and no newer check of this kit failed or is unfinished.
  const status = kept.print === null ? "unconfirmed" : homeModelStatus(kit, folder, { selection: selection(kit, folder), print: kept.print, layout: null });
  if (status === "same") return uncertainFolder(kit, folder, kept) ? "folder_unbound" : "bound";
  if (running()) return "verify_unfinished";
  if (!newerFailure(kit, folder)) return "folder_changed";
  try {
    return detachedEnded(kit) === "unfinished" ? "verify_unfinished" : "verify_failed";
  } catch {
    return "verify_failed";
  }
}

/** Why a kit may not start, as a person reads it. */
const UNVERIFIED_WORDS: Record<Unverified, string> = {
  not_verified: "No verify of this kit is kept on this machine.",
  folder_unbound: "The kit's saved verify cannot be tied to this kit folder and this model folder.",
  other_folder: "The kit's verify measured another model folder.",
  folder_changed: "A file in the model folder changed since the kit's verify.",
  verify_unfinished: "The kit's newest verify is still running or did not finish.",
  verify_failed: "The kit's newest verify did not pass on this machine.",
  folder_unnamed: "No model folder was named, and the kit in use has no verify that says which folder it serves.",
  not_judged: "The kit's verify result is read in its own measure record, and this CLI gives no verdict on it.",
};

/** For not_judged no verify helps: the next is stock, and the words say why. */
const NOT_JUDGED_STEP = "This CLI reads this kit's verify result as numbers and gives no verdict on it, so another verify would not change this.";

/**
 * Where an optimized kit's engine listens is the one choice after the double dash: --host and --port, as --host H or
 * --host=H. Any other word reaches the engine its serve.sh starts, and would change what serves from what its verify
 * measured (another folder, another tokenizer, other limits), so nothing starts. A value is the engine's to read: one
 * it cannot use stops it, and changes nothing it serves. A word after a bare flag that begins with a dash is a flag of its
 * own. Stock takes any words.
 */
function listenOnly(kit: LocalKit, folder: string, extra: readonly string[] = []): void {
  let ok = true;
  for (let i = 0; ok && i < extra.length; i++) {
    const flag = /^--(?:host|port)(=.*)?$/.exec(extra[i]!);
    ok = flag !== null;
    if (ok && flag![1] === undefined && i + 1 < extra.length && !extra[i + 1]!.startsWith("-")) i++;
  }
  if (ok) return;
  if (typedKey(extra)) throw usage("An optimized kit reads its key from the environment, not from a flag.",
    `Nothing was started. Set ${ENGINE_KEY} where the engine starts and leave --api-key out. The kit hands it to the engine and never prints it.`);
  throw usage("An optimized kit's engine takes only --host and --port after the double dash.",
    `Nothing was started. Its verify measured the kit as it ships, and any other word would change what serves. Give only --host and --port after the double dash. To run stock with these words instead:\n  ${serverLine("rollback", kit.dir, folder, extra)}`);
}

/** An optimized kit's serve start refused for want of its own verify on this folder (ownVerify). Stock stays open. */
export function unverifiedStart(kit: LocalKit, folder: string, why: Unverified, extra?: readonly string[]): CliError {
  const verify = verifyNext(kit.dir, folder);
  const stock = serverLine("rollback", kit.dir, folder, extra);
  // A process manager that runs as another user, or with another cache folder, reads none of a person's verify.
  const elsewhere = why === "not_verified" ? " A verify is kept in the cache folder of the user who ran it. Start the kit as that user, with the same XDG_CACHE_HOME, or verify it as this one." : "";
  const step = why === "not_judged" ? NOT_JUDGED_STEP : `Verify it on an idle GPU with ${nextLine(verify)}, then start it again.`;
  return new CliError("start_refused", `${UNVERIFIED_WORDS[why]} The kit was not started.`, "refused",
    `Nothing was started. An optimized kit serves only after its own verify passed on this model folder.${elsewhere} ${step}\nTo run stock instead, stop the existing server before reusing its port.\n  ${stock}`,
    { ...(why === "not_judged" ? {} : { next: [verify] }), data: { state: "withheld", ran: false, reason: why, stock_line: stock, ...modelAdvice(kit, folder, "unconfirmed") } });
}

/**
 * A switch of the kit home refused for want of that kit's own verify on this folder (ownVerify): `rightnow update` to a
 * newer kit, or `--back` to the kit before. Nothing was switched, and the kit in use keeps serving.
 */
export function unverifiedSwitch(kit: LocalKit, folder: string | null, why: Unverified, back = false): CliError {
  const verify = verifyNext(kit.dir, folder);
  const which = back ? "the kit before" : "the new kit";
  const then = back ? "go back again" : "run the update again";
  const step = why === "not_judged" ? NOT_JUDGED_STEP : why === "folder_unnamed"
    ? `Name the folder this kit home serves with --model and ${then}. If ${which} has no verify on that folder, verify it there first on an idle GPU with ${nextLine(verify)}`
    : `Verify ${which} on an idle GPU with ${nextLine(verify)}, then ${then}.`;
  return new CliError("start_refused", `${UNVERIFIED_WORDS[why]} Nothing was switched.`, "refused",
    `Nothing was switched. Running servers were left alone. A kit is switched to only after its own verify passed on this model folder. ${step}`,
    { ...(why === "not_judged" ? {} : { next: [verify] }), data: { state: "withheld", ran: false, reason: why, ...modelAdvice(kit, folder, "unconfirmed") } });
}

/** What a serve preview says when a start would be refused (ownVerify): nothing ran, why, and the verify first. */
function unverifiedPreview(why: Unverified, verifyLine: string, line: string): string {
  if (why === "not_judged") return ["Nothing ran. This is a preview.", UNVERIFIED_WORDS[why], "This kit serves only after its own verify passed on this model folder.", NOT_JUDGED_STEP].join("\n");
  return [
    "Nothing ran. This is a preview.",
    UNVERIFIED_WORDS[why],
    "This kit serves only after its own verify passed on this model folder. Verify it on an idle GPU first:",
    `  ${verifyLine}`,
    "Then this line starts it in the foreground:",
    `  ${line}`,
  ].join("\n");
}

function reportLoads(kit: LocalKit, loads: readonly LoadRow[]): Verified["priced"] {
  // A v2 check can carry numbers for a pair it explicitly did not confirm. Like judge, ignore
  // that flag for stock. Preserve older reports and kits that did not name priced loads.
  const pricedLoads = kit.uk.priced;
  const unconfirmed = kit.uk.optimized && pricedLoads
    ? pricedLoads.filter((n) => loads.some((l) => l.in_flight === n && l.confirmed === false))
    : [];
  return pricedLoads ? {
    loads: pricedLoads, missing: pricedMissing(pricedLoads, loads, unconfirmed),
    ...(unconfirmed.length ? { unconfirmed } : {}),
  } : null;
}

function known(word: unknown): Verdict | "unknown" {
  return VERDICTS.includes(word as Verdict) ? (word as Verdict) : "unknown";
}

/** An unchanged folder does not undo a later failed check. A missing local cache or
 * a check of another folder never changes the service manager's selection. */
export function newerFailure(kit: LocalKit, folder?: string): boolean {
  const kept = readVerifyModel(kit);
  if ((kept || hasVerifyOut(kit)) && copyOfCheck(kit, kept) !== "same") return true;
  if (!kept || (folder !== undefined && kept.folder !== folder)) return false;
  try {
    // A legacy check can acquire its model record after the result was written.
    if (verifyRunning(kit) || verifyUnfinished(kit)) return true;
    const background = detachedEnded(kit);
    if (background === "unfinished") return true;
    const { measured, matches, resultSha, unchanged } = readVerifySnapshot(kit);
    const judged = readVerifyReply(kit, resultSha);
    if (judged === "changed" || (!judged && readVerifyDispatch(kit, resultSha) === "blocked")) return true;
    const verdict = judged ? known(judged.verdict) : background?.posted ? known(background.verdict) : null;
    return !matches || measured.verdict !== "verified" || !!reportLoads(kit, measured.loads)?.missing.length ||
      (verdict !== null && verdict !== "unknown" && verdict !== "verified") || !unchanged() ||
      verifyRunning(kit) || verifyUnfinished(kit) || JSON.stringify(kept) !== JSON.stringify(readVerifyModel(kit));
  } catch (e) {
    if (e instanceof CliError) return true;
    throw e;
  }
}

/** Update and deployment previews never scan weight bytes or change a selection. */
export function homeModelStatus(kit: LocalKit, folder: string, expected: ModelRef): "same" | ModelNotice["model_status"] {
  const selected = selection(kit, folder) === expected.selection;
  if (!selected) return "different";
  if (kitPrint(kit, folder) === expected.print) return newerFailure(kit, folder) ? "unconfirmed" : "same";
  const layout = modelLayout(folder);
  return layout && expected.layout && layout.digest !== expected.layout ? "different" : "unconfirmed";
}

function withheldStart(kit: LocalKit, folder: string, extra?: readonly string[]): CliError {
  const verify = verifyNext(kit.dir, folder);
  const stock = serverLine("rollback", kit.dir, folder, extra);
  return new CliError("start_refused", "The model files could not be matched to the kit's signed file list. Nothing was started.", "refused",
    `Restore the intended model and verify on an idle GPU with ${nextLine(verify)}\nTo run stock instead, stop the existing server before reusing its port.\n  ${stock}`,
    { next: [verify], data: { state: "withheld", ran: false, stock_line: stock, ...modelAdvice(kit, folder, "unconfirmed") } });
}

/**
 * Whether a private kit's model folder is bound now: this kit's own verify passed and matched it to the files the order
 * selected (the kit's own private_folder.py hashed every one against files_sha256), and every file in it prints as it did
 * when that verify began (kitPrint). Only this kit's own kept verify binds, and only the folder it measured: a later verify
 * of this kit on another folder leaves no binding for this one, and neither does a lost verify cache, so a verify on this
 * folder is asked again. `ref`: the kit home's reference for this kit, if any, as `rightnow update` last saw the folder.
 * It says whether the folder changed since, never binds it alone: the folder's own verify may have failed after it. A
 * verification belongs to one kit and one folder: a verify of any other kit (the kit in use, an older kit of the same
 * run, a kit of the same selection) never binds it. "changed": this kit's verify bound this folder and a file in it was
 * changed, added or removed since; "unbound": no kept verify of this kit that passed binds it. A public kit reads
 * "bound": this is never asked of one.
 */
export function privateBinding(kit: LocalKit, folder: string, ref?: ModelRef | null): "bound" | "changed" | "unbound" {
  if (!kit.uk.private_model) return "bound";
  const now = kitPrint(kit, folder);
  let changed = !!ref && ref.selection === selection(kit, folder) && (now === null || now !== ref.print);
  const kept = readVerifyModel(kit);
  if (kept && kept.folder === folder && copyOfCheck(kit, kept) === "same") {
    if (now === null || kept.print !== now) changed = true;
    else if (!newerFailure(kit, folder) && !uncertainFolder(kit, folder, kept)) return "bound";
  }
  return changed ? "changed" : "unbound";
}

export function requirePrivateBinding(kit: LocalKit, folder: string, ref: ModelRef | null | undefined,
  operation: Parameters<typeof privateWithheld>[3]): void {
  const status = privateBinding(kit, folder, ref);
  if (status !== "bound") throw privateWithheld(kit, folder, status, operation);
}

/**
 * A private kit's step refused: its model folder changed since this kit's verify that bound it, or no verify of this kit
 * that passed bound it (privateBinding). Nothing was started. `update`: the newer kit's warm or the switch to it in
 * rightnow update, where nothing was switched. `back`: update --back's switch to the kit before, where nothing was
 * switched and the kit in use keeps serving. `warm`: kit warm, which names no stock line.
 */
export function privateWithheld(kit: LocalKit, folder: string, why: "changed" | "unbound", o: { extra?: readonly string[]; update?: boolean; back?: boolean; warm?: boolean } = {}): CliError {
  const verify = verifyNext(kit.dir, folder);
  const message = why === "changed"
    ? "The model folder changed since the verify that matched it to the files your order selected, so nothing was started."
    : "No verify of this kit that passed has matched this model folder to the files your order selected, so nothing was started.";
  const data = { state: "withheld", ran: false, reason: `folder_${why}`, ...modelAdvice(kit, folder, "unconfirmed") };
  if (o.back) {
    return new CliError("start_refused", message, "refused",
      `Nothing was switched. Verify the previous kit on this folder on an idle GPU with ${nextLine(verify)}\nReview both kit IDs before using --back again.`,
      { data, retry: false });
  }
  if (o.update) {
    return new CliError("start_refused", message, "refused",
      `Nothing was switched. Verify the new kit on this folder on an idle GPU with ${nextLine(verify)}, then run the update again.`, { next: [verify], data });
  }
  if (o.warm) {
    return new CliError("start_refused", message, "refused",
      `Verify this folder on an idle GPU with ${nextLine(verify)}, then warm the kit.`, { next: [verify], data });
  }
  const stock = serverLine("rollback", kit.dir, folder, o.extra);
  return new CliError("start_refused", message, "refused",
    `Verify this folder on an idle GPU with ${nextLine(verify)}, then start it again.\nTo run stock instead, stop the existing server before reusing its port.\n  ${stock}`,
    { next: [verify], data: { ...data, stock_line: stock } });
}

/** A change during the read, a read error, or incomplete signed coverage cannot
 * confirm a model. Read each listed file once. Never refresh a home on Serve. */
async function checkedModelPrint(kit: LocalKit, folder: string, expectedLayout: string | null | undefined, io: Io): Promise<string | null> {
  const files = signedModelFiles(kit);
  if (!files) return null;
  const paths = files.map(f => f.path);
  const covered = new Set(paths);
  const layout = modelLayout(folder);
  if (!layout || (expectedLayout && layout.digest !== expectedLayout) || layout.weights.some(p => !covered.has(p))) return null;
  if (!expectedLayout && existsSync(join(folder, "config.json")) && !covered.has("config.json")) return null;
  const print = modelPrint(folder, paths);
  if (!print) return null;
  if (!io.json) io.err("Checking the restored model against the signed file list. Large models can take several minutes.");
  try {
    for (const { path, bytes, sha256 } of files) {
      const file = join(folder, path);
      const info = statSync(file);
      if (!info.isFile() || (bytes !== null && bytes !== info.size) || await sha256File(file) !== sha256) return null;
    }
  } catch {
    return null;
  }
  return modelPrint(folder, paths) === print ? print : null;
}

/** Only an explicit update with the original selection can refresh its recorded print. */
export async function restoredModelRef(kit: LocalKit, folder: string, expected: ModelRef, io: Io): Promise<ModelRef | null> {
  if (!expected.layout || selection(kit, folder) !== expected.selection) return null;
  const print = await checkedModelPrint(kit, folder, expected.layout, io);
  return print ? { ...expected, print } : null;
}

/**
 * Why a verify gives no serve line (kit verify's data.serve_withheld): `other_folder` (--model or
 * MODEL names another folder than the one it measured), `weights_changed` (the weights in the folder it measured changed
 * since, could not be read whole, or were printed by an older CLI from fewer of their files: the reason says which),
 * `folder_unknown` (the result cannot be tied to a model folder),
 * `engine_changed` (a result read again after this machine's engine became another build than the one it measured: kit
 * serve would refuse, or serve stock).
 */
export type ServeWithheld = "other_folder" | "weights_changed" | "folder_unknown" | "engine_changed";

/**
 * The model folder a verified result's serve line names: the folder those numbers measured (this verify's, else the one
 * the kept result names, VERIFY_MODEL), checked again with keptFor, so the line serves the very weights that were verified.
 * One kept by a CLI before 2.6.11 names none: keptFor counts it once for the local snapshot of the revision the kit pins
 * (flag, environment, or the Hugging Face cache). A different folder selected by flag or environment withholds the line:
 * the person reads which folder was verified. Read on this machine only, never sent.
 */
function servedFolder(kit: LocalKit, measuredHere: string | null, given: string | undefined, env: Record<string, string | undefined>, adopt = true): { folder: string | null; withheld: ServeWithheld | null; reason: string | null; next: Next[] } {
  const measured = measuredHere ?? readVerifyModel(kit)?.folder ?? null;
  const input = modelInput(given, env);
  const named = knownModel(given, env, null)?.folder ?? null;
  const folder = measured ?? named ?? (input ? null : hfSnapshot(kit.uk.model, env));
  if (folder === null) {
    const next = [verifyNext(kit.dir, null)];
    return { folder: null, withheld: "folder_unknown", reason: `The verify result kept for this kit does not say which model folder it measured, so no serve line names one. Verify the folder you will serve: ${nextLine(next[0]!)}`, next };
  }
  try {
    keptFor(kit, folder, undefined, adopt);
  } catch (e) {
    if (!(e instanceof CliError) || e.code !== "verify_not_run") throw e;
    const next = e.next ?? [];
    return { folder: measured, withheld: e.data?.reason === "model_unknown" ? "folder_unknown" : "weights_changed", reason: `${e.message} Verify again before serving: ${nextLine(next[0] ?? verifyNext(kit.dir, folder))}`, next };
  }
  if (measuredHere === null && uncertainFolder(kit, folder)) {
    const next = [verifyNext(kit.dir, folder)];
    return { folder: null, withheld: "folder_unknown", next,
      reason: "The saved result cannot confirm which model folder was measured. Verify on an idle GPU with " + nextLine(next[0]!) };
  }
  // A saved read can still show its measurement. An unusable selector cannot authorize a serve line.
  if (input && !named) {
    return { folder, withheld: "other_folder", reason: `${input.source} does not name a usable folder. Check the verified folder with --model before serving.`, next: [] };
  }
  if (named !== null && named !== folder) {
    return { folder, withheld: "other_folder", reason: `The model folder named here (${named}) is another one, so no serve line is given.`, next: [] };
  }
  return { folder, withheld: null, reason: null, next: [] };
}

/** Where a next step asks for the model's folder when it is not known. */
const MODEL_ASK = "<model folder>";

/** The model's folder when one is known (flag, environment, or the Hugging Face cache's pinned snapshot), and where it came from. */
function knownModel(given: string | undefined, env: Record<string, string | undefined>, model: UkKit["model"]): { folder: string; from: ModelFrom } | null {
  try {
    return resolveModel(given, env, model);
  } catch {
    return null;
  }
}

/** Do not turn a mistyped selection into a new verification of a previously measured folder. */
function retryModel(kit: LocalKit, given: string | undefined, env: Env): string | null {
  return knownModel(given, env, kit.uk.model)?.folder ??
    (modelInput(given, env) ? null : readVerifyModel(kit)?.folder ?? null);
}

const atDir = (dir: string) => ({ name: "dir", value: dir });
const warmNext = (dir: string, model: string | null) => nextStep(["kit", "warm"], atDir(dir), { model: model ?? MODEL_ASK });
const verifyNext = (dir: string, model: string | null) => nextStep(["kit", "verify"], atDir(dir), { model: model ?? MODEL_ASK });

export const VERIFY_CACHE_HELP = "Use the same cache in each shell. On Linux, use an absolute path for XDG_CACHE_HOME or the default ~/.cache. On Windows, check LOCALAPPDATA.";

// A poll may omit an unspecified model, but must never lose an explicit selection.
function busyCheck(message: string, kit: Pick<LocalKit, "dir" | "uk">, model: string | undefined, env: Env): CliError {
  const folder = model ? knownModel(model, env, kit.uk.model)?.folder : undefined;
  if (model !== undefined && !folder) return new CliError("kit_busy", message, "refused",
    "Restore the original model folder before reading progress. This call sent nothing.");
  return reportBusy(message, lastVerifyNext(kit.dir, folder));
}

function checkLaunch(kit: Pick<LocalKit, "dir" | "manifest" | "uk">, model: string | undefined, env: Env): void {
  if (verifyClaimed(kit.manifest.kit_id)) throw busyCheck("The verification record is being updated.", kit, model, env);
}

/** verify_not_run, when no verify result of the kit is kept: its next is the verify of the model folder known here. */
function noneKept(kit: Pick<LocalKit, "dir" | "manifest" | "manifest_sha256" | "uk">, model: string | undefined, env: Record<string, string | undefined>): CliError {
  // Deploy interprets verify_not_run as an invitation to measure. Losing the
  // result after a send must never turn a status read into a second submission.
  if (hasVerifyDispatch(kit)) return reportUnavailable(kit.manifest.run_id, outstandingWait(readVerifyDispatch(kit)), kitKeySet(env));
  checkLaunch(kit, model, env);
  const next = [verifyNext(kit.dir, knownModel(model, env, kit.uk.model)?.folder ?? null)];
  return new CliError("verify_not_run", "No saved result was found here for this copy of the kit.", "not_found", [
    "Nothing was sent. If you checked before, use the original machine and system account.",
    VERIFY_CACHE_HELP,
    "Retry this read with the original kit and model folders, without --post.",
    `Only with approval for a new check on idle GPUs, run\n${nextLine(next[0]!)}`,
  ].join("\n"), { next });
}

/** Polls and retries name the chosen folder so a later result for different weights cannot take its place (keptFor). */
export function lastVerifyNext(dir: string, model: string | undefined, digest?: string): Next {
  // Missing evidence gives a read-only review. Never send an unspecified replacement.
  const selected = model && digest && /^[a-f0-9]{64}$/.test(digest) ? digest : undefined;
  return nextStep(["kit", "verify"], atDir(dir), { model, last: true, post: selected ? true : undefined, "report-sha256": selected });
}
const serveNext = (dir: string, model: string | null) => nextStep(["kit", "serve"], atDir(dir), { model: model ?? MODEL_ASK });

const GRADE_WORDS: Record<string, string> = {
  exact: "exactly",
  envelope: "within an envelope, not exactly",
  differs: "differently",
};

/** The kit's answers to the check prompts are not at the grade it was sold at: said with the count, else null. */
function changedLine(b: VerifyBody): string | null {
  const p = b.ours?.parity;
  if (!p || p.grade === null || !(p.grade === "differs" || (b.sold_grade === "exact" && p.grade !== "exact"))) return null;
  const counted = p.prompts !== null && p.same !== null ? `, ${p.same} of ${p.prompts} check prompts the same` : "";
  return `Yes: with the kit the engine answered ${GRADE_WORDS[p.grade]}${b.sold_grade ? ` (sold ${b.sold_grade})` : ""}${counted}.`;
}

const NO_FIT = "Not judged: the kit says this machine is not the one it was made for, so its kernels never ran. rightnow kit check names the GPU and the engine it reads here.";
const INCOMPLETE_USE = "The engine did not run all of the kit's kernels here, so its answers say nothing about the ones it skipped.";
const allCalled = (e: VerifyBody["engaged"]) => e?.state === "on" && e.ops > 0 && e.ops_called === e.ops;

/**
 * What a program that says more than its numbers (rightnow-verify.v2) knew, in the order RightNow judges it (verify/verdict.ts
 * judge): an answer that changed beside a stock side that holds first, whatever ended the check; then why it ended. A side it
 * never came to is not an engine that did not serve. null: it ran whole and nothing of this applies.
 */
function knownLine(b: VerifyBody, optimized: boolean): string | null {
  const s = b.stock;
  if (s?.up && s.parity.grade === "exact") {
    if (s.under_load === "changed") return "Not comparable. Stock gave different answers during the load check.";
    if (b.engaged && b.engaged.state !== "on" && !b.engaged.fit_holds) return NO_FIT;
    const changed = changedLine(b) ?? (s.under_load === "same" && b.ours?.under_load === "changed" ? "Yes. The answers changed with the kit during the load check." : null);
    if (changed !== null) return changed;
    if (b.ours?.up && b.loads.some((l) => l.measured.gain !== null && lostWithKit(l))) {
      // Beside a verdict of failed: never "not judged".
      return `${b.ours.under_load === null ? "The answers were not compared under load: some" : "Some"} requests failed with the kit, and none failed without it at the same load.`;
    }
  } else if (s?.up && s.parity.grade !== null) return null;
  if (b.stopped === "time") return "Not judged: the check ran out of time before it had measured both. This says nothing against the kit. Run it again with nothing else on this GPU.";
  if (b.stopped === "cache") return "Not judged: the check could not confirm how the engine used its cache, so it stopped. This says nothing against the kit. Run it again.";
  if (!s) return "Not judged: the check stopped before it had tried the engine without the kit. Run it again.";
  if (!s.up) return "Not judged: the engine did not start here even without the kit. Get it serving without the kit first, then verify.";
  // A stock kit holds nothing of ours, so there is no second engine to ask about.
  if (!optimized) return s.parity.grade === null ? "Not judged: the check stopped before it had measured the engine. Run it again." : null;
  if (s.parity.grade !== null && b.ours?.up === false) return "The engine with the kit did not start here.";
  if (b.stopped === "start" && b.ours || s.parity.grade === null || (b.ours?.up && b.ours.parity.grade === null)) return "Not judged: the check stopped before it had measured both. This says nothing against the kit. Run it again.";
  if (!b.ours) return "Not judged: the check stopped before it had tried the engine with the kit. Run it again.";
  // A check that ran whole and whose engine left kernels of the kit unused: the same answers say nothing of them.
  if (!allCalled(b.engaged)) return INCOMPLETE_USE;
  return s.under_load === null || b.ours.under_load === null ? "Not judged. The answer comparison at the tested load is incomplete. Run the check again." : null;
}

/**
 * The parity, as a person reads it. `optimized` is the kit's own signed word: only a stock kit holds no op, so a result that
 * does not say whether an optimized kit's ops ran confirms nothing about the kit.
 */
function parityLine(b: VerifyBody, optimized: boolean): string {
  const s = b.stock;
  const o = b.ours;
  if (b.stopped !== undefined) {
    const said = knownLine(b, optimized);
    if (said !== null) return said;
  }
  if (!s?.up) return "Not read: the engine without the kit did not serve on this machine.";
  if (s.parity.grade !== "exact") return "Not comparable: the engine without the kit does not answer as stock did where we measured, so its answers are not the yardstick here.";
  if (!b.engaged) return optimized ? "Not read: this verify did not confirm the kit's kernels ran, so it does not confirm the kit. Keep stock serving." : "No: this kit holds no new kernel, so the answers are stock's.";
  if (optimized && b.engaged.state !== "on" && !b.engaged.fit_holds) return NO_FIT;
  if (!o?.up || o.parity.grade === null) return "Not read: the engine with the kit did not serve on this machine.";
  const sold = b.sold_grade ? ` (sold ${b.sold_grade})` : "";
  const counted = o.parity.prompts !== null && o.parity.same !== null ? `, ${o.parity.same} of ${o.parity.prompts} check prompts the same` : "";
  const changed = changedLine(b);
  if (changed !== null) return changed;
  if (optimized && !allCalled(b.engaged)) return INCOMPLETE_USE;
  // Only exact answers did not change. Within an envelope they did, inside it: never read as a no.
  if (o.parity.grade === "envelope") {
    return b.sold_grade === "envelope"
      ? `Within the envelope agreed for this run: with the kit the engine answered within it, not exactly as stock${counted}.`
      : `Yes, within an envelope: with the kit the engine did not answer exactly as stock${counted}, and this verify did not read the grade the run was sold at.`;
  }
  const loads = s.under_load === "same" && o.under_load === "same" && b.stopped === null &&
    b.loads.every(l => l.confirmed === true) ? loadList(b.loads.map(l => l.in_flight)) : null;
  const scope = loads ? `Checked with ${loads}.` : "The load for this answer check is unconfirmed.";
  return `No: with the kit the engine answered ${GRADE_WORDS[o.parity.grade]} as stock${sold}${counted}. ${scope}`;
}

function pct(gain: number | null): string | null {
  if (gain === null) return null;
  const p = Math.round((gain - 1) * 1000) / 10;
  return p === 0 ? "same" : `${p > 0 ? "+" : ""}${p}%`;
}

function sideTok(r: LoadRow["stock"]): string | null {
  const figure = readingFigure(r);
  return figure === null ? null : fmt(figure);
}

/** A verify that did not measure a load the kit was priced on, as a person reads it. */
export const pricedLine = (missing: readonly number[], unconfirmed = false): string =>
  `The kit was priced on ${loadWords(missing)} request${missing.length === 1 && missing[0] === 1 ? "" : "s"} at once, and this verify did not ${unconfirmed ? "confirm" : "measure"} ${missing.length === 1 ? "that load" : "those loads"}, so it does not count as verified here.`;

/** The kit's ops in use, as a person reads them: a part of the kit's ops called confirms only that part. */
function opsWords(e: VerifyBody["engaged"], optimized: boolean): string {
  if (!e) return optimized ? "not confirmed by this verify" : "none (a stock kit)";
  if (e.state === "on" && e.ops === 0) return "not confirmed by this verify";
  if (e.state === "on" && e.ops_called === 0) return "0 of " + e.ops + " called by the engine";
  if (e.state === "on") return `on, ${e.ops_called} of ${e.ops} called by the engine${e.ops_called < e.ops ? ", so this check did not confirm the whole kit" : ""}`;
  return `off${e.fit_holds ? "" : " (the kit says this machine is not the one it was made for)"}`;
}

/**
 * What a verify that counts as verified says about serving it (kit verify): the model folder it measured, and either the
 * lines that serve it in this terminal (`line`, `rollback`, `health`) or why none is given (`withheld`, `reason`).
 */
export interface ServeText {
  folder: string | null;
  withheld: ServeWithheld | null;
  reason: string | null;
  line: string | null;
  rollback: string | null;
  health: string | null;
  /** A private kit with a warm step: its warm line, run once after its verify passed and before its serve line. */
  warm?: string;
}

function serveLines(s: ServeText): string[] {
  const out: string[] = [];
  if (s.folder !== null && s.withheld !== "weights_changed") {
    out.push(`Verified with ${s.folder}.` + (s.withheld === null && s.line !== null ? " Serve with these same weights." : ""));
  }
  if (s.withheld === null && s.line !== null) {
    if (s.warm) out.push("Warm it once first, after its verify passed:", `  ${s.warm}`);
    out.push("Start serving in this terminal:", `  ${s.line}`);
    if (s.health) out.push(`Wait for ${s.health} to answer. For an optimized kit, confirm it is on before moving traffic.`);
    if (s.rollback) out.push(`To go back to stock: ${s.rollback}`);
    out.push("These commands stay on this kit. To follow updates, use the kit home shown by rightnow update.");
  } else if (s.reason) out.push(s.reason);
  return out;
}

/** A private kit's verify could not bind the folder to its selection: said without a revision or a download. */
const PRIVATE_WEIGHTS_DIFFER = "The model folder did not match the files your order selected. Give a folder with exactly those files (no links, hidden files or other files), then verify again.";

export function verifyText(v: Verified & EngineGuidance & FolderGuidance & { gpuRead?: boolean; kitKey?: boolean }, next: readonly Next[] = [], serve: ServeText | null = null): string {
  const b = v.body;
  if (v.verification_issue === "copy_unconfirmed") {
    return [
      "Saved history for this kit ID. The copy was not recorded. This folder is unverified.",
      "This call measured and sent nothing." + (v.posted ? " The old report was already sent." : ""),
      ...(v.post_unconfirmed
        ? [unconfirmedReport(next.find(n => n.tool === "rightnow_run"), v.retry_after_s)]
        : ["With permission, verify the intended kit and model folders on idle GPUs.", ...next.map(n => "  " + nextLine(n))]),
    ].join("\n");
  }
  const engineCheck = v.engineCheck;
  if (v.verification_issue) {
    if (v.private_model && v.folderIssue) return [
      ...(v.ran === null ? ["Saved result. This call took no new measurements."] : []),
      v.folderIssue === "folder_changed"
        ? "The model folder changed or became unreadable during verification. Keep the selected files unchanged until the check finishes."
        : "This check could not confirm the model folder. Use the kit for this order on Linux with the exact files selected.",
      v.post_unconfirmed ? unconfirmedReport(next.find(n => n.tool === "rightnow_run"), v.retry_after_s)
        : v.posted ? "The original report was received. Do not send it again. Check the original run."
        : "Nothing was sent by this call. With permission, verify again on idle GPUs before serving.",
    ].join("\n");
    if (engineCheck) return [
      ...(v.ran === null ? ["Saved result. This call took no new measurements."] : []),
      ...engineCheck, "Nothing was sent by this call.",
    ].join("\n");
    return [
      v.ran === null ? "This saved result does not match this kit. This call took no new measurements." : "This result does not match this kit.",
      ...(v.priced?.missing.length ? [pricedLine(v.priced.missing, !!v.priced.unconfirmed?.length)] : []),
      v.post_unconfirmed ? unconfirmedReport(next.find(n => n.tool === "rightnow_run"), v.retry_after_s)
        : v.posted ? "The original report was received. Do not send it again. Check the original run."
        : "Nothing was sent by this call. Check the GPU and engine build, then verify again on an idle GPU.",
    ].join("\n");
  }
  const optimized = v.optimized === true;
  const parity = parityLine(b, optimized);
  const rows = b.loads.map((l) => optimized
    ? [String(l.in_flight), sideTok(l.stock), sideTok(l.ours), l.confirmed === false ? "not confirmed" : pct(l.gain), pct(l.measured.gain)]
    : [String(l.in_flight), sideTok(l.stock), l.measured.stock == null ? null : fmt(l.measured.stock)]);
  const lines = [
    ...(v.report_changed ? [
      "This reply cannot confirm the current saved check.",
      "RightNow received the original report. Do not send it again.",
      "The measurements and verdict below apply only to that original report.", "",
    ] : []),
    `Do our kernels change the answers on your GPUs? ${parity}`,
    ...(v.ran === null ? ["Saved result. This call took no new measurements."] : []),
    `The kit's kernels in use: ${opsWords(b.engaged, optimized)}.`,
  ];
  const differs = [v.fits.gpu === "false" ? "the GPU" : null, v.fits.engine === "false" ? "the engine build" : null].filter((x) => x !== null);
  if (differs.length) lines.push(`This machine differs from the one the kit was made for (${differs.join(" and ")}), so the ${!optimized ? "stock result" : v.ran === null ? "saved gain" : "gain here"} is not comparable to ours. kit check names both.`);
  else if (v.fits.gpu === "unknown") lines.push("This machine's GPU was not read, so this verify does not count as verified here. kit check names what was read.");
  else if (optimized && v.fits.engine === "unknown") lines.push(...(engineCheck ??
    ["The current engine build could not be confirmed. Check this kit on the serving machine before using the result."]));
  if (v.engine_install) lines.push(`Get the engine the kit was made for, then verify again where that engine runs:`, ...v.engine_install.map((l) => `  ${l}`));
  if (b.kit_files_differ > 0) lines.push(`${b.kit_files_differ} of the kit's files differ from what was shipped.`);
  if (b.weights && b.weights.state !== "same") lines.push(v.private_model ? PRIVATE_WEIGHTS_DIFFER
    : b.weights.state === "not_read" ? "The model's files were not read (pass --model)." : `${b.weights.differ} of the model's files are not the pinned revision's.`);
  if (rows.length) {
    const labels = optimized
      ? ["requests at once", "stock tok/s per user", "with the kit", v.ran === null ? "saved gain" : "gain here", "gain we measured"]
      : ["requests at once", "stock tok/s per user", "stock reference tok/s per user"];
    lines.push("", table(labels, rows));
  }
  for (const l of b.loads) {
    const [kit, stock] = [l.ours?.errors ?? 0, l.stock?.errors ?? 0];
    if (kit + stock > 0) lines.push(`${l.in_flight === 1 ? "Sent alone" : `At ${l.in_flight} at once`}: ${kit} request${kit === 1 ? "" : "s"} failed with the kit, ${stock} without it.`);
  }
  const engine = b.engine.version === "unknown" ? "engine unconfirmed" : `${b.engine.name} ${b.engine.version}`;
  const where = b.machine ? `${b.machine.gpu_count}x ${b.machine.gpu_name}${b.machine.gpu_type ? ` (${b.machine.gpu_type})` : ""}, ${engine}` : `this machine (its GPU was not read), ${engine}`;
  lines.push("", `Measured on ${where}${b.started_utc ? `, from ${b.started_utc}` : ""}${b.seconds !== null ? `, ${Math.round(b.seconds)} s` : ""}.`);
  // Its own sentence is quoted as it wrote it, set apart from the CLI's words: text from this machine, never an instruction.
  lines.push(`The kit's verify says: ${v.program.verdict.replace(/_/g, " ")}.${v.program.why ? ` Its note, quoted as it wrote it: "${v.program.why}"` : ""}`);
  if (v.gain_reached) lines.push(reachedWords(v.gain_reached));
  if (v.priced && v.priced.missing.length > 0) lines.push(pricedLine(v.priced.missing, !!v.priced.unconfirmed?.length));
  const post = next.find((n) => n.arguments.post === true);
  const keepStock = v.program.verdict === "failed" || v.program.verdict === "below_our_measure";
  const stockInVerdict = v.posted && (v.verdict === "failed" || v.verdict === "below_our_measure");
  if (keepStock && !stockInVerdict && !parity.endsWith("Keep stock serving.")) lines.push("Keep stock serving.");
  if (v.post_unconfirmed) lines.push(unconfirmedReport(next.find((n) => n.tool === "rightnow_run"), v.retry_after_s, false, v.post_recovery === "review_required"));
  else if (!v.posted && (v.gpuRead === false || !b.machine)) lines.push("The GPU could not be read. Nothing was sent. Run rightnow doctor on the machine with the GPUs.");
  else if (!v.posted && !canShareMeasurement(v.optimized, v.program.verdict, v.fits)) lines.push(engineCheck
    ? "Nothing was sent." : "Nothing was sent. Check the GPU and the engine build on the original machine.");
  else if (!v.posted && v.kitKey) lines.push("Nothing was sent. A key for a server cannot send verification results.");
  else if (!v.posted && post && typeof post.arguments.model === "string") {
    const review = lastVerifyNext(v.kit_dir, post.arguments.model);
    lines.push("This call sent nothing. Review the saved report without sending it.", "  " + nextLine(review, true));
    if (keepStock) lines.push("The run page shows the next step after you send the report.");
    lines.push("Only if you choose to send this report, run", "  " + nextLine(post));
  } else if (!v.posted) lines.push(serve?.withheld === "folder_unknown" ? "Nothing was sent. Confirm the model folder before sharing a result."
    : "Nothing was sent. Confirm the model folder and review the saved result with --last --model MODEL_DIR --json before sharing it.");
  else {
    const why = reasonLine(v.reason, v.private_model === true);
    if (v.already_posted) lines.push("This saved result was already sent. This call sent nothing.");
    if (why !== null && v.verdict !== "verified") lines.push(`Why: ${why}`);
    if (v.verdict === "verified" && v.report_changed) lines.push("RightNow verified the original report.");
    else if (v.verdict === "verified" && !optimized) lines.push(WORDS.stock_kit!);
    else lines.push(v.verdict && v.verdict !== "unknown" ? VERDICT_WORDS[v.verdict] : "Posted. The verdict is on the run's page.");
    if (v.report_changed) {
      const read = next.find(n => n.tool === "rightnow_kit_verify" && n.arguments.last === true && !n.arguments.post);
      lines.push("Review the current check before serving.");
      if (read) lines.push("  " + nextLine(read));
      return lines.join("\n");
    }
    if (v.receipt_saved === false) lines.push(RECEIPT_LOST);
  }
  if (serve) lines.push(...serveLines(serve));
  return lines.join("\n");
}

const DIR_PARAM = { name: "dir", type: "string" as const, positional: true, required: true, description: "The kit folder `rightnow kit pull` printed (kit-<id>), or the kit home that holds it (the kit in use, as `rightnow update` keeps it)." };
const MODEL_PARAM = { name: "model", type: "string" as const, description: "The folder with the model's weights (else RIGHTNOW_MODEL_DIR, then MODEL). Read on this machine only, never sent." };
/** Warm and verify start an engine only on GPUs read as not in use: this starts them when the use could not be read. */
export const ALLOW_UNREAD_PARAM = {
  name: ALLOW_UNREAD_FLAG.slice(2),
  tool: "allow_unread_gpus",
  type: "boolean" as const,
  description: "Start even when this machine's GPU use could not be read (nvidia-smi, amd-smi or rocm-smi gave nothing, or a GPU that CUDA_VISIBLE_DEVICES or HIP_VISIBLE_DEVICES names matched none read here), so it cannot be told whether an engine serves on them. Without it that is refused (gpu_unread). Pass it only when no engine serves on these GPUs.",
};

/**
 * The engine line itself, from the kit folder: it serves this one kit and checks nothing. null for an optimized kit's own
 * program (serve.sh): that one serves only after its own verify passed on the model folder, unchanged since, which only
 * the CLI's line checks, at every start. Stock (serve-stock.sh) and a stock kit's program keep their line.
 */
function engineLine(r: StepOut): string | null {
  if (r.kit.uk.optimized && r.argv[1] === programArgv(r.kit, "serve")[1]) return null;
  const line = shellWords(r.argv);
  return `cd ${shellQuote(r.kit.dir)} && ${line.env}MODEL=${shellQuote(r.model)} ${line.words}`;
}

/** Follow updates only when the caller named the kit home. Keep an explicit child on the kit that was checked. */
export function lineHome(dirArg: string, kitDir: string): string {
  if (existsSync(join(dirArg, HOME_FILE)) && !existsSync(join(dirArg, MANIFEST_FILE))) return dirArg;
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

/** Whether the kit is on, as kit serve says it in --json: kit_on null when it is not known, kit_off_why only when it is off, kit_part_off when only part of it is on. */
const onData = (k: KitOn | null) => ({ kit_on: k?.on ?? null, kit_off_why: k?.why ?? null, kit_part_off: k?.part === true });

function serverLine(name: "serve" | "rollback", dir: string, model: string, extra?: readonly string[]): string {
  const line = shellWords(extra);
  const suffix = line.words ? ` -- ${line.words}` : "";
  return `${line.env}${shellQuote(selfBin())} kit ${name} ${shellQuote(dir)} --model ${shellQuote(model)} --run${suffix}`;
}

const KEY_NOT_SHOWN = `The key you typed is not shown. Set ${ENGINE_KEY} where the engine starts.`;

/** One sentence when the engine is about to answer other machines with no key set, and none otherwise. */
function openToOthers(extra: readonly string[] | undefined, env: Record<string, string | undefined>): string | null {
  const words = extra ?? [];
  // The engine takes the last one.
  const at = words.findLastIndex((w) => w === "--host" || w.startsWith("--host="));
  if (at < 0) return null;
  const host = words[at] === "--host" ? words[at + 1] ?? "" : words[at]!.slice("--host=".length);
  if (host === "localhost" || host === "::1" || /^127(?:\.\d{1,3}){3}$/.test(host)) return null;
  const keyed = !!env[ENGINE_KEY] || typedKey(words);
  return keyed ? null : `Anyone who can reach this machine's port can use this engine. Set ${ENGINE_KEY} where it starts to ask for a key.`;
}

/** What a kit can be found to be when its folder is not the one that RightNow signed. */
const NOT_AS_SIGNED: readonly string[] = ["kit_changed", "kit_signature_bad", "kit_key_unknown", "kit_manifest_invalid", "kit_folder_unsafe"];
/**
 * Back to the engine as it was, with nothing of the kit's folder: no file of it is run or believed. What this CLI started is
 * named by its own record beside the kit, and the engine's own start line is the person's, as it was before the kit.
 */
function goBackWithout(dirArg: string, why: CliError | null, system?: StartSystem): Result {
  const at = resolve(dirArg), places = [...new Set([at, dirname(at)])];
  const stops = places.flatMap((dir) => {
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { /* A folder that is gone holds no record. */ }
    return names.flatMap((n) => {
      const run = /^\.rightnow-deploy-([A-Za-z0-9_-]{1,64})\.json$/.exec(n)?.[1], on = run === undefined ? null : startedHere(dir, run, system);
      return run !== undefined && on ? [nextLine(stopLine(run, dir, on.instance))] : [];
    });
  });
  const stop = stops.length > 0 ? stops : null;
  const steps = [stop ? "Stop the kit's engine, which this CLI started:" : "Stop the kit's engine where it runs: Ctrl-C there, or your process manager.", ...(stop ?? []).map((l) => `  ${l}`), "Then start your own engine as you did before the kit. It needs nothing of this folder."];
  return {
    command: "kit rollback",
    data: { kit_dir: at, ran: false, kit_used: false, ...(why ? { kit_state: why.code, why: why.message, ...(why.data && { found: why.data }) } : {}), stop_lines: stop ?? [], next_step: steps.join("\n") },
    text: [...(why ? [`${marks().failed} ${why.message}`, TAMPERED, "Nothing of the kit is needed to go back, and nothing of it was run."] : ["This kind of kit changes nothing of your own server."]), ...steps].join("\n"),
  };
}

/**
 * `kit serve` and `kit rollback`. The engine runs here in the foreground only for a person: in a terminal, under systemd
 * with its output in the journal, or with --run (the line this gives carries it). Under --json, over MCP and in a shell
 * with no terminal (an agent's) nothing runs and the exact line comes back: an agent cannot start serving by accident.
 */
export async function serverKit(name: "serve" | "rollback", dir: string, o: { model?: string; extra?: readonly string[]; io: Io; run?: boolean; resumeKit?: string; asRoot?: boolean }, d: KitDeps = {}): Promise<Result> {
  if (o.run === true && o.io.json) throw usage("--run cannot start the engine in JSON mode.",
    "Coding agents use JSON automatically. Remove --run for a preview. Only start the engine in your own Linux terminal outside the coding agent, without --json.");
  const env = d.env ?? process.env;
  // The way back is there for a kit that is not as signed most of all, so it never waits for the check of one.
  if (name === "rollback") {
    const kind = await openAnyKit(dir, d.keys ?? KIT_KEYS).catch((e: unknown) => {
      if (e instanceof CliError && NOT_AS_SIGNED.includes(e.code)) return e;
      throw e;
    });
    if (kind instanceof CliError) return goBackWithout(dir, kind, d.system);
    if (kind.step) return goBackWithout(dir, null, d.system);
  }
  const faster = await openStep(dir, d.keys ?? KIT_KEYS);
  if (faster) return serveStepKit(faster, o, d);
  if (o.asRoot) throw onlyNewKits();
  const here = !o.io.json && (o.run === true || (d.attached ?? (() => attachedHere(env)))());
  const r = await stepCommand(dir, name, { model: o.model, extra: o.extra, io: o.io, run: here }, d);
  const open = openToOthers(o.extra, env);
  if (!r.run) {
    if (o.resumeKit !== undefined && (r.kit.manifest.kit_id !== o.resumeKit || r.kit.dir !== dir || r.model !== o.model)) {
      throw new CliError("verify_not_run", "The checked kit or model changed during this poll.", "not_found");
    }
    const home = lineHome(r.dirArg, r.kit.dir);
    // The CLI's own line: it checks the kit (or the kit its home names) again at every start, then runs the engine.
    const line = serverLine(name, home, r.model, o.extra);
    // A private kit's engine runs only through the CLI's own line: it sets the offline names and makes the kit's caches
    // private to this user before the start (kit/local.ts privateStepEnv). No bare engine line is given for it.
    const priv = r.kit.uk.private_model !== undefined;
    const engine = priv ? null : engineLine(r);
    const port = servePort(r.kit.uk.serve, o.extra);
    const install = name === "serve" ? engineLines(r.kit, r.fits, r.machine) : null;
    const steps = r.fits.engine === "false" ? installSteps(install) : [];
    return {
      command: `kit ${name}`,
      data: {
        kit_dir: r.kit.dir,
        run_id: r.kit.manifest.run_id,
        ran: false,
        home,
        line,
        ...(engine !== null ? { engine_line: engine } : {}),
        cwd: r.kit.dir,
        argv: maskWords(r.argv),
        // A private kit's names too, as its step gets them.
        env: { MODEL: r.model, ...privateStepEnv(r.kit, name) },
        model_from: r.model_from,
        ...r.modelNotice,
        port,
        health_url: healthUrl(r.kit.uk.serve, o.extra),
        // The kit's own health path (its manifest.json serve.health), so a start on another port asks the right one.
        health_path: r.kit.uk.serve.health,
        fits: r.fits,
        // Why a start of this kit would be refused: its own verify on this folder is needed first (ownVerify).
        ...(r.unverified ? { verify_needed: r.unverified } : {}),
        ...(name === "serve" ? onData(r.kitOn) : {}),
        ...install,
      },
      text: r.unverified && r.modelNotice ? unverifiedPreview(r.unverified, r.modelNotice.verify_line, line) : r.modelNotice ? [
        "Nothing ran. This is a preview.",
        modelWarning(r.modelNotice, r.environmentNotice),
        r.environmentNotice ? "After verification, use this command to start the kit in the foreground."
          : "After confirming the files, use this command to start the kit in the foreground.",
        `  ${line}`,
      ].join("\n") : [
        ...(o.io.json ? [] : ["Nothing ran: no terminal is attached here. Add --run to run the engine in this shell's foreground."]),
        "Run this where the engine should live (a terminal, or your process manager). It checks the kit again at every start:",
        `  ${line}`,
        ...(engine !== null ? ["Engine command for reference only. It skips the kit checks. Use the RightNow command above for restarts.", `  ${engine}`] : []),
        ...(typedKey(o.extra) ? [KEY_NOT_SHOWN] : []),
        ...(open ? [open] : []),
        fitText(r.kit, r.fits, r.machine),
        ...(r.kitOn?.on === false ? [STAYS_OFF] : []),
        ...engineText(r.kit.manifest.order, r.fits.engine, install?.engine_install),
      ].join("\n"),
      ...(steps.length > 0 ? { next: steps } : {}),
    };
  }
  return {
    command: `kit ${name}`,
    data: { kit_dir: r.kit.dir, run_id: r.kit.manifest.run_id, ran: true, ...r.modelNotice, step: r.run, fits: r.fits, ...(name === "serve" ? onData(r.kitOn) : {}), ...(r.stock ? { served: "stock" } : {}) },
    text: `The ${r.stock ? "stock engine (the kit was OFF for the engine build)" : "engine"} ${r.run.stopped ? "was stopped" : "exited"} after ${r.run.seconds} s. Its log: ${r.run.log}`,
  };
}

const RUN_PARAM: Param = {
  name: "run",
  type: "boolean",
  mcp: false,
  description: "Run the engine here in the foreground even with no terminal attached, as a process manager does. The line this command gives carries it. Not with --json, and not an MCP tool argument.",
};

const AS_ROOT_PARAM: Param = {
  name: "as-root", type: "boolean", mcp: false,
  description: "Only in a root shell, and only for a kit that says it needs it: run the kit's own programs as root. Without it they run as an ordinary user. Not an MCP tool argument.",
};
const onlyNewKits = () => usage("--as-root is not for this kit: it starts as this shell's own user.", "Nothing was started. Leave --as-root out.");

function serverWords(name: "serve" | "rollback"): Command {
  const what = name === "serve" ? "the engine with the kit (serve.sh)" : "the engine as it was before the kit (serve-stock.sh)";
  return {
    words: ["kit", name],
    summary: `Check the kit folder again, then run ${what} in the foreground until you stop it (Ctrl-C): in a terminal, or with --run. Anything after a double dash goes to the engine. With --json, over MCP, or with no terminal attached (an agent's shell) nothing runs: the exact line comes back for your own process manager.` +
      (name === "serve" ? " An optimized kit starts only after its own verify passed on that model folder, the folder unchanged since: otherwise nothing starts (exit 3), and the preview says to verify it first. Its engine takes only --host and --port after the double dash, and its preview gives no engine line, which would check nothing. If the verified model folder changes, a start checks the files against the kit's signed list when available. An incomplete check or a mismatch stops the start with exit 3." : ""),
    params: [DIR_PARAM, MODEL_PARAM, RUN_PARAM, ...(name === "serve" ? [AS_ROOT_PARAM] : [])],
    booleans: [RUN_PARAM.name, ...(name === "serve" ? [AS_ROOT_PARAM.name] : [])],
    readOnly: false,
    changesMachine: true,
    engineArgs: true,
    async run(p: Parsed, io) {
      only(p, ["model", RUN_PARAM.name, ...(name === "serve" ? [AS_ROOT_PARAM.name] : [])]);
      return serverKit(name, positional(p, 2, "kit folder"), { model: str(p, "model"), extra: p.rest, io, run: bool(p, RUN_PARAM.name), asRoot: bool(p, AS_ROOT_PARAM.name) });
    },
  };
}

/**
 * Is the model folder the revision the kit pins? "true" when the folder is that revision's snapshot (its name), "false"
 * when it is the snapshot of another revision in a Hugging Face cache (a 40-hex name under snapshots, snapshotRevision),
 * "unknown" when the kit pins none or the folder is no snapshot: any other folder under one named snapshots too.
 */
export function modelMatches(model: UkKit["model"], folder: string | null): State {
  if (!folder || !model?.revision) return "unknown";
  if (basename(folder) === model.revision) return "true";
  return snapshotRevision(folder) !== null ? "false" : "unknown";
}

// A known different Hugging Face snapshot is the same mismatch that deploy reports.
// A plain folder has no known revision and still needs the kit's weights check.
export function requireRevision(kit: LocalKit, folder: string | undefined): void {
  const revision = kit.uk.model?.revision;
  if (!revision || !folder || modelMatches(kit.uk.model, folder) !== "false") return;
  throw new CliError("model_revision_differs", "That model folder holds another revision than the one the kit pins.", "usage",
    "Use --model to give the folder for revision " + revision + ". Check it with rightnow kit check first.",
    { data: { run: kit.manifest.run_id, kit_dir: kit.dir, model_dir: folder, revision } });
}

/** A row and the rows that carry on its value under it: a continuation row has no key. */
type Row = readonly [string, string | null];

/**
 * The model the kit was made for and its weights here, as kit check's rows. Where the weights are not here, or are another
 * revision's, the rows name the line that gets the revision the kit pins: RightNow never downloads weights itself.
 */
function modelText(model: UkKit["model"], found: { folder: string; from: ModelFrom } | null, matches: State, short: ModelFiles | null): Row[] {
  const out: Row[] = [];
  const line = downloadLine(model);
  if (model) out.push(["model", model.repo], ["revision", model.revision]);
  if (found) {
    out.push(["weights", `${found.folder}${found.from === "hf_cache" ? " (the Hugging Face cache)" : ""}`]);
    if (matches === "true") out.push(["", "the folder name matches the revision. The weights may differ."]);
    if (matches === "false") {
      out.push(["", "that folder is another revision than the one the kit pins"]);
      if (line !== null) out.push(["", "get the pinned one with this line (it prints its folder):"], ["", line]);
    }
    if (short) out.push(["", `that folder ${shortWords(short)}`]);
  } else if (model && line !== null) {
    out.push(
      ["weights", `not found here. This kit needs ${model.repo} at revision ${model.revision}.`],
      ["", "RightNow does not download the weights. This line does, and"],
      ["", "prints the folder to pass with --model:"],
      ["", line],
    );
  } else if (model) {
    out.push(["weights", "not found here, pass --model MODEL_DIR for the local snapshot"]);
  }
  return out;
}

/**
 * A private kit's model, as kit check's rows: the kit names no repository and no revision, only its selection, and the
 * engine serves it under the alias. The weights are the person's own folder of the files their order selected: no cache
 * holds them and RightNow downloads nothing.
 */
function privateModelText(p: NonNullable<UkKit["private_model"]>, found: { folder: string; from: ModelFrom } | null, problem: SelectionProblem | null): Row[] {
  return [
    ["model", `your own files, selection ${p.alias}`],
    ["", "the kit names no repository"],
    ["", `the engine serves it as ${p.alias}`],
    ...(found ? [["weights", found.folder]] as Row[] : [["weights", "pass --model with the folder of the files"], ["", "your order selected"]] as Row[]),
    ...(problem ? [["", `that folder ${selectionWords(problem, true)}`]] as Row[] : []),
    ["", "real files only: no links, hidden files or empty folders"],
  ];
}

/** What a verify needs here, as kit check's row: its free GPUs (and how many are free now, when read) and its time limit. */
function verifyNeeds(kit: LocalKit, m: Report): string {
  const need = kit.manifest.order.gpu_count;
  const free = m.free_gpus ? ` (${m.free_gpus.length} free now)` : "";
  const limit = programLimitS(kit, "verify");
  return `needs ${need} free GPU${need === 1 ? "" : "s"}${free}${limit === null ? "" : `, up to ${minutes(limit)}`}`;
}

const WITH_KIT = { better: "better with the kit", worse: "worse with the kit", same: "the same" } as const;

/** A load of a second version kit, in its record's own words: its load kind, then the value (batch_items 64). */
const recordLoad = (metric: Pick<Metric, "load">, value: number): string => `${metric.load.kind} ${value}`;

/**
 * One load's figures of a second version kit, as written (never rounded): stock's, then the kit's, judged only where the
 * record says which way is better, then the gain the kit wrote, as it wrote it.
 */
function recordFigures(metric: Metric, load: number, stock: number | null, ours: number | null, optimized: boolean, gain: number | null = null): string {
  const judged = optimized ? withKit(metric, stock, ours) : null;
  return [
    `${recordLoad(metric, load)}: stock ${stock ?? "not given"}`,
    ...(optimized ? [`with the kit ${ours ?? "not given"}${judged === null ? "" : ` (${WITH_KIT[judged]})`}`] : []),
    ...(gain === null ? [] : [`gain ${gain} as the kit wrote it`]),
  ].join(", ");
}

/** A second version kit's metric as rows: its unit and which way is better, then the statistic and the load it was taken at. */
function metricRows(metric: Metric): Row[] {
  const taken = `${metric.statistic === null ? "" : `${metric.statistic}, `}${recordLoad(metric, metric.load.value)}`;
  return [["measures", metricWords(metric)], ["", `taken as ${taken}`]];
}

/**
 * A second version kit, as kit check's rows: its record's metric, then each load's figures as the kit wrote them. None
 * for a first version kit: its rows stay as they were, and its figures are the verify's to show.
 */
function measureRows(u: UkKit): Row[] {
  if (!isRecordKit(u)) return [];
  const figures = u.loads.map((l) => recordFigures(u.metric, l.n, l.stock, l.ours, u.optimized, l.gain));
  return [...metricRows(u.metric), ...figures.map((f, i): Row => [i === 0 ? "kit figures" : "", f])];
}

/** A kit's loads as kit check's row: a first version kit's in requests in flight, a second version kit's in its record's load kind. */
const kitLoads = (u: UkKit): string | null => !isRecordKit(u) ? loadList(u.loads.map(l => l.in_flight))
  : u.loads.length ? `${u.metric.load.kind} ${loadWords(u.loads.map(l => l.n))}` : null;

/** This machine beside what the kit was made for, as kit check's rows. */
function machineRows(k: LocalKit, f: Fits, m: Report): Row[] {
  if (m.os !== "linux") return [["this machine", "cannot run: a kit runs only on Linux with the GPUs"]];
  if (!m.gpu) return [["this machine", "no GPU read (check nvidia-smi, amd-smi or rocm-smi)"]];
  const uncertain = uncertainGpu(f, m);
  if (uncertain) return [["this machine", "GPU fit unconfirmed"], ["", uncertain]];
  const memory = k.uk.fit.gpu_memory_gb == null ? "" : `, GPU memory (${k.uk.fit.gpu_memory_gb} GB within 10%)`;
  const by = `compared on GPU ${gpuFit(k.manifest.order, m, k.uk.fit.gpu).by}, GPU count${memory}${m.engine ? " and engine build" : ""}`;
  if (f.gpu === "false" || f.engine === "false") {
    const amount = memory && m.gpu.memory_gb ? `, ${m.gpu.memory_gb} GB` : "";
    const here = `${m.gpu.count}x ${m.gpu.name}${m.gpu.sm ? ` (${m.gpu.sm})` : ""}${amount}, ${m.engine ? `${m.engine.name} ${m.engine.version}` : "engine not read"}`;
    return [["this machine", `differs, ${by}`], ["", `here: ${here}`], ["", "so its numbers here may not match ours"]];
  }
  if (f.engine === "unknown") return [["this machine", "its GPU fits, its engine could not be read"],
    ["", "check in the container or virtual environment that serves the model"]];
  return [["this machine", `fits, ${by}`]];
}

/**
 * Said before an engine upgrade happens (upgrade day): a kit runs on the one engine build it was made for, and on any other
 * it turns itself off and stock serves, with no error.
 */
const ONE_BUILD = (o: { engine: string; engine_version: string }): string =>
  `It runs only on ${o.engine} ${o.engine_version}: on any other build it turns itself off and stock serves, so keep that build where it serves.`;

/** The serve row's words in kit check and kit warm: a kit is served only once its verify says verified. */
const SERVE_AFTER = "only after the verify says verified";
/** The same row for a second version kit: its verify result gives no verdict here (readRecordResult), so it is never served from it. */
const NOT_SERVED = "not from this CLI, which gives no verdict on this kit's verify result";
const serveAfter = (u: UkKit): string => isRecordKit(u) ? NOT_SERVED : SERVE_AFTER;

/**
 * `kit check` as a person reads it: the head, the kit's rows, then the next line (null off Linux). It names no figure of a
 * first version kit (data.loads); a second version kit has its figures in its rows (measureRows).
 */
function checkLines(kit: LocalKit, bom: KitBom, f: Fits, m: Report, model: Row[], source: Row | null, next: Next | null, install: readonly string[] | undefined): string {
  const u = kit.uk;
  const o = kit.manifest.order;
  const each = (install ?? []).map((l): Row => ["", l]);
  const wrongBuild = m.os === "linux" && f.engine === "false" && f.gpu !== "false" && !uncertainGpu(f, m);
  const pairs: Row[] = [
    ["kit", u.optimized ? `optimized, sold at the ${u.grade} grade` : null],
    ["kit loads", kitLoads(u)],
    ...measureRows(u),
    ["bill of materials", bom.state === "listed" ? `listed and signed (${bom.files} files)` : bom.state === "unreadable" ? "could not be read, tell RightNow" : null],
    ["made for", `${o.gpu_count}x ${o.gpu_name} (${u.fit.gpu}), ${o.engine} ${o.engine_version}`],
    ["engine build", `only ${o.engine} ${o.engine_version}: on any other build, stock serves`],
    ...machineRows(kit, f, m),
    ["its engine", wrongBuild && !install ? "No installation source is listed for this build." : null],
    ...(install ? [["its engine", `${f.engine === "false" ? "" : "if none is installed here, "}get it with${install.length > 1 ? " one of" : ""}:`] as Row, ...each] : []),
    ...model,
    ...(source ? [source] : []),
    // A private kit warms only after its own verify passed on the folder (stepOn), so its row says so.
    ["warm", u.warm ? (wrongBuild ? "requires the matching engine" : u.private_model ? "after its verify, once, before traffic" : "once, before traffic") : null],
    ["verify", verifyNeeds(kit, m)],
    // Nothing in code stops serving a kit that was not verified, so the person reads it here, wherever a step runs next.
    ["serve", next ? (wrongBuild && !isRecordKit(u) ? "requires the matching engine and a verified kit" : serveAfter(u)) : null],
  ];
  // Another engine build: its line comes first (the rows above hold it), then this check again where that engine runs.
  // Another GPU: no step of the kit runs here, so the check is for the machine with the kit's GPU.
  const elsewhere = m.os === "linux" && f.gpu === "false" ? `on a Linux machine with ${o.gpu_count}x ${o.gpu_name}` : "on the Linux machine with the GPUs";
  const nextText = u.needsNewReader ? `${NEW_READER} ${upgradeAdvice()}`
    : next && wrongBuild && !install ? `Use ${o.engine} ${o.engine_version}, then run ${nextLine(next)}`
    : next ? `${install && f.engine === "false" ? "once that engine is here, " : ""}${nextLine(next)}` : `${elsewhere}, rightnow kit check KIT_DIR`;
  return [
    `${marks().done} Kit ${kit.manifest.kit_id} checked: ${fmt(kit.files)} files, all as signed, nothing added`,
    ...(u.optimized ? [] : ["  It is a stock kit (no gain was measured, so nothing of ours is in it)."]),
    // A second version kit's verify measures its record's metric, which need not be a speed.
    `  The verify step checks the weights and measures ${isRecordKit(u) ? "the kit in its own record's metric" : "speed"} on your GPUs.`,
    ...styleRows(pairs),
    `Next: ${nextText}`,
  ].join("\n");
}

/** A time limit in whole minutes, as a person reads it (at least 1). */
const minutes = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;

/**
 * `kit check`: the folder against its signed list, and what the kit is and was made for. Runs nothing. A model folder that
 * lacks files of the kit's own list is refused (kit/weights.ts), since every step after it would measure it for nothing.
 * Where the GPU or the engine is known not to fit, the whole report comes instead, the mismatch first and the files in it as
 * data.model_files: on another GPU no download helps, and on another engine build the engine comes first. `tell` reports
 * them so on any machine: deploy reads the GPU, the engine and a kept verify first.
 */
/** The few names that a file manager leaves are said, never passed over. */
const besideLine = (kit: { beside?: string[] }): string[] => (kit.beside ? [`Also in the folder, and not part of the kit: ${kit.beside.join(", ")}. Nothing loads that, and you can remove it.`] : []);

export async function checkKit(dir: string, o: { model?: string; tell?: boolean } = {}, d: KitDeps = {}): Promise<Result> {
  const faster = await openStep(dir, d.keys ?? KIT_KEYS);
  if (faster) return checkStepKit(faster, o, d);
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  const bom = readBom(kit);
  const env = d.env ?? process.env;
  const host = await kitMachine(kit, d);
  const m = kitDevices(host, env);
  const f = fits(kit.manifest.order, m, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  const u = kit.uk;
  // The model's folder as a step would read it; with none given, the Hugging Face cache's snapshot of the pinned revision.
  // Keep kit check diagnostic for a bad shell setting. Only an omitted setting allows cache discovery.
  const setting = modelInput(undefined, env);
  const fromEnv = setting ? knownModel(undefined, env, null) : null;
  const modelEnv = !setting ? "unset" : fromEnv ? "folder" : "not_a_folder";
  const found = o.model !== undefined ? resolveModel(o.model, env, u.model, !!u.private_model)
    : setting ? fromEnv : knownModel(undefined, env, u.model);
  const source: Row | null = o.model !== undefined ? ["model source", "--model"] : !setting ? null
    : fromEnv ? ["model source", setting.source]
    : [setting.source, "not a folder on this machine, so each step needs --model"];
  const matches = modelMatches(u.model, found?.folder ?? null);
  // A folder this check only found (MODEL, the Hugging Face cache) matters where the kit can run. One given is always read.
  const short = found && (o.model !== undefined || (m.os === "linux" && f.gpu !== "false")) ? modelFilesShort(kit, found.folder) : null;
  if (found && short && o.tell !== true && f.gpu !== "false" && f.engine !== "false") throw modelFilesMissing({ model: u.model, folder: found.folder, files: short, data: { kit_dir: kit.dir, run_id: kit.manifest.run_id } });
  // A private kit's folder, read by the same rule: what keeps it from the files the order selected (kit/weights.ts).
  const selection: SelectionProblem | null = u.private_model && found && (o.model !== undefined || (m.os === "linux" && f.gpu !== "false"))
    ? privateFolderProblem(kit, found.folder) : null;
  if (found && selection && o.tell !== true && f.gpu !== "false" && f.engine !== "false") {
    throw selectionDiffers({ run_id: kit.manifest.run_id, kit_dir: kit.dir, folder: found.folder, problem: selection });
  }
  const install = engineLines(kit, f, m);
  // What to run next, on the machine the kit runs on: its warm step once, else its verify (a private kit's verify comes
  // first, since its warm runs only after its own verify passed on the folder). On another GPU, none: a verify
  // there would never count. A folder of another revision than the kit pins gets no warm or verify either: the line that
  // gets the pinned revision (in the rows), then this check again on its folder. On another engine build, the lines that
  // get the kit's engine, then this check again: `next` holds both only when the lines are signed, since the check alone
  // would only come back here.
  const revision = matches === "false" ? u.model?.revision ?? null : null;
  // A known mismatch still needs a recheck without an installation source.
  // Preserve a recheck for a different model revision, never loop on the same inputs.
  const engineFirst = f.engine === "false" && (install !== null || revision === null);
  // A private kit's folder its selection cannot match is never named in a next step: the step asks for the folder.
  const usable = selection ? undefined : found?.folder;
  const step = u.needsNewReader || m.os !== "linux" || f.gpu === "false" || uncertainGpu(f, m) ? null
    : revision !== null ? nextStep(["kit", "check"], atDir(kit.dir), { model: `<folder of revision ${revision}>` })
    : engineFirst ? nextStep(["kit", "check"], atDir(kit.dir), { model: usable })
    : u.warm && !u.private_model ? warmNext(kit.dir, usable ?? null) : verifyNext(kit.dir, usable ?? null);
  const steps = engineFirst ? installSteps(install) : [];
  const next = step === null || (engineFirst && steps.length === 0) ? [] : [...steps, step];
  // A step with a blank to fill in never reaches an agent, so the answer says what is missing.
  const needsModel = step !== null && !runnable(step) && f.engine !== "false";
  return {
    command: "kit check",
    data: {
      ...(m.os !== "linux" || f.gpu === "false" ? { next_step: `This machine cannot run the kit. On the Linux machine with the kit's GPUs, install the CLI and run: ${awayLine(nextStep(["deploy"], { name: "id", value: kit.manifest.run_id }, { "expect-kit": kit.manifest.kit_id, "no-send": true }))}` } : {}),
      ...(needsModel ? { needs: "model", next_step: "Ask the person for the local folder with this model's weights. Then run kit check again with model set to it. Never download weights." } : {}),
      kit_dir: kit.dir,
      bom,
      run_id: kit.manifest.run_id,
      kit_id: kit.manifest.kit_id,
      files: kit.files,
      bytes: kit.bytes,
      ...(kit.beside ? { beside: kit.beside } : {}),
      order: kit.manifest.order,
      optimized: u.optimized,
      grade: u.grade,
      fit: u.fit,
      // made_for and this_machine say what fit and fits hold, in plain words. fit and fits are the older names of the same values.
      made_for: u.fit,
      this_machine: f,
      model: u.model,
      // A private kit names no model: its selection (the alias it serves as, and the first 12 hex digits of the sha256 of
      // the files the order selected, never the whole digest).
      ...(u.private_model ? { private_model: shownSelection(u.private_model) } : {}),
      model_folder: found?.folder ?? null,
      model_from: found?.from ?? null,
      // The preferred shell setting: unset, a folder here, or not a folder here. Never echo an invalid value.
      model_env: modelEnv,
      model_matches: matches,
      warm: u.warm,
      // A first version kit's unit by its id (tok_s_per_user) or null. A second version kit's metric is its record's,
      // under measure, and metric is null, so a reader that tests metric for today's id never reads it as that. Its loads
      // are values of that record's load kind, so they are named load, never in_flight.
      metric: isRecordKit(u) ? null : u.metric,
      ...(isRecordKit(u) ? { measure: u.metric } : {}),
      loads: isRecordKit(u) ? u.loads.map(({ n, stock, ours, gain }) => ({ load: n, stock, ours, gain })) : u.loads,
      // The loads the kit was priced on (its figures.priced_loads), each of which a verify must measure; null: none named.
      priced_loads: u.priced,
      // What a verify takes here at most, and where its program writes as it runs.
      verify_limit_s: programLimitS(kit, "verify"),
      verify_log: join(kit.dir, ".rightnow-verify.log"),
      // The free GPUs verify needs (the order's GPU count), and the GPUs free on this machine now (null: not read).
      verify_gpus: kit.manifest.order.gpu_count,
      free_gpus: m.free_gpus ?? null,
      // How many GPUs this machine has (null: none read). deploy reads a kit that needs every one of them as a switch.
      machine_gpus: host.gpu?.count ?? null,
      fits: f,
      runs_here: m.os === "linux",
      // File integrity and the local OS are independent of the CLI's ability to read the check.
      ...(u.needsNewReader ? { verify_blocked: "cli_outdated" } : {}),
      // Only when there is something to say: the lines that get the kit's engine, the files the model folder lacks, and
      // the line that gets the revision the kit pins where its weights are not here or are another revision's.
      ...install,
      ...(short ? { model_files: short } : {}),
      // What keeps a private kit's folder from its selection, when it was told and not refused (deploy reads it).
      ...(selection ? { model_selection: selection.reason, model_selection_at: selectionAt(selection) } : {}),
      ...(downloadLine(u.model) !== null && (found === null || matches === "false") ? { download_line: downloadLine(u.model) } : {}),
    },
    text: [checkLines(kit, bom, f, m, u.private_model ? privateModelText(u.private_model, found, selection) : modelText(u.model, found, matches, short), source, step, install?.engine_install),
      ...besideLine(kit),
    ].join("\n"),
    ...(next.length ? { next } : {}),
  };
}

/**
 * `kit check` for a step kit (kit/step.ts): the folder against its signed list, what it was made for and what the judge
 * measured. Runs nothing. Every word here is this CLI's own, over closed words and numbers of the kit. The runtime is a
 * library of the person's own Python, which only the kit's check can read, so its fit is not known here.
 */
async function checkStepKit(kit: StepKit, o: { model?: string }, d: KitDeps): Promise<Result> {
  const env = d.env ?? process.env, order = kit.manifest.order, s = kit.step;
  const m = kitDevices(await (d.machine ? d.machine() : doctor()), env);
  const gpu = gpuFit(order, m, s.chip.target).state;
  const model = { repo: s.model.repo, revision: s.model.revision };
  const found = o.model !== undefined ? resolveModel(o.model, env, model) : knownModel(undefined, env, model);
  const matches = modelMatches(model, found?.folder ?? null);
  const system = runsOn(kit, m.os, d);
  // What its own check said on this machine, while the GPUs and the driver are still the ones it ran on.
  const work = verifyWork(kit.manifest.kit_id, env), last = system && existsSync(work) ? keptAnswer(kit, env) : null, here = last === null ? null : changedSince(work, m) ?? last.verdict;
  const verify = system && m.gpu && gpu !== "false" ? [verifyNext(kit.dir, found && matches !== "false" ? found.folder : null)] : [];
  const step = verify.length ? `Ask the person first: the kit's own check needs ${minimumGpus(order.gpu_count)} for about ${minutes(s.check.full_s)}. Start it where python3 has ${neededWords(kit)}.`
    : "This machine cannot run the kit. Check it on a machine with the GPUs it was made for.";
  const pairs: Row[] = [
    ["kit", "a faster way to compute this model"],
    ["made for", `${order.gpu_count}x ${order.gpu_name} (${s.chip.target}), ${order.engine} ${order.engine_version}`],
    ["this machine", !system ? `cannot run: this kit runs only on ${systemWords(kit)}` : !m.gpu ? "no GPU read (check nvidia-smi, amd-smi or rocm-smi)"
      // Another card of the same architecture runs the kit's files. Only a check on it says whether it gains there.
      : gpu === "true" && otherCard(kit, m.gpu.name) ? `${m.gpu.name}: the same architecture as the kit's GPU. Only its own check says what it gains here`
      : gpu === "true" ? "its GPU fits" : gpu === "false" ? `differs, here: ${m.gpu.count}x ${m.gpu.name}` : "GPU fit unconfirmed"],
    ["python", `needs ${neededWords(kit)}`],
    ...modelText(model, found, matches, null),
    ["answers", gradeWords(s.answers.grade)],
    ["measured", measuredWords(s.judged)],
    ["", askedWords(s.judged)],
    ["", s.judged.measured === "theirs" ? "by our judge, from the numbers of a machine of yours. Only a check here says what it is on this one" : "by our judge, on our machine. Only a check on yours says what it is there"],
    ...(s.made_from ? [["made from", `${s.made_from.map(f => `${f.repo} (${f.licence})`).join(", ")}. The texts are in the kit, under licence/`]] as Row[] : []),
    ["verify", `needs ${order.gpu_count} free GPU${order.gpu_count === 1 ? "" : "s"}, about ${minutes(s.check.full_s)}${s.check.chip_alone ? ", with no other program on the GPU" : ""}`],
    ...(s.needs.length ? [["libraries", `${s.needs.join(", ")} on this machine`]] as Row[] : []),
    ["serve", s.serve ? "only after the check here says verified" : "this kit has no server: your own code loads it"],
    ...(s.inputs ? [["takes", inputsWords(s.inputs)], ["", OTHER_SIZES]] as Row[] : []),
  ];
  const install = packageLines(kit, env);
  return {
    command: "kit check",
    data: {
      kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, files: kit.files, bytes: kit.bytes, ...(kit.beside ? { beside: kit.beside } : {}),
      order, kind: s.kind, model, answers: s.answers.grade, judged: judgedOf(s.judged),
      python: [s.runtime, ...s.runtime.packages].map(p => ({ name: p.name, version: p.version })), libraries: s.needs, inputs: s.inputs, ...(install && { install: install.lines }), ...(s.made_from && { made_from: s.made_from }),
      model_folder: found?.folder ?? null, model_from: found?.from ?? null, model_matches: matches,
      this_machine: { gpu: system ? gpu : "false", engine: "unknown" }, runs_here: system,
      verify_s: s.check.full_s, verify_gpus: order.gpu_count, checked_here: here, serve: s.serve ? { asks: s.serve.asks, host: s.serve.host, ready_s: s.serve.ready_s } : null,
      next_step: step,
    },
    text: [`${marks().done} Kit ${kit.manifest.kit_id} checked: ${fmt(kit.files)} files, all as signed, nothing added`, ...besideLine(kit), ...styleRows(pairs), ...(install ? [install.say, ...install.lines.map(l => `  ${l}`), install.then] : []), ...(verify.length ? [`Next: ${nextLine(verify[0]!)}`] : [step])].join("\n"),
    ...(verify.length ? { next: verify } : {}),
  };
}

/** A card of another name than the one the kit was made on. Both take the same compiled files, and each has its own gain. */
const otherCard = (kit: StepKit, name: string | null): boolean => name !== null && name.toLowerCase() !== kit.manifest.order.gpu_name.toLowerCase();

/** The last check's answer here, or null: one that cannot be read says nothing, and kit verify --last says why. */
function keptAnswer(kit: StepKit, env: Record<string, string | undefined>): StepAnswer | null {
  try { return lastAnswer(kit, env); } catch { return null; }
}

/** Whether the kit's compiled files are for this system and processor, by the names its systems use. */
function runsOn(kit: StepKit, os: string, d: KitDeps): boolean {
  const arch = d.arch ?? process.arch, names = arch === "x64" ? ["x86_64", "amd64"] : arch === "arm64" ? ["aarch64", "arm64"] : [arch];
  return kit.step.systems.some(x => x.os === (os === "win32" ? "windows" : os) && names.includes(x.arch));
}
const systemWords = (kit: StepKit): string => [...new Set(kit.step.systems.map(x => `${x.os} (${x.arch})`))].join(" or ") + " with the GPUs";

/**
 * `kit verify` for a step kit: its own check on this machine (kit/step-check.ts), or with --last the result it left here.
 * Nothing starts before the kit, the machine, its free GPUs and every file of the model are what the kit names, and
 * nothing is sent. A result that is not `verified` ends with exit 3, as for a kit sold before. Over MCP, and with
 * --detach, it runs in the background (detachStepVerify).
 */
async function verifyStepKit(kit: StepKit, o: KitVerifyOptions, io: Io, d: KitDeps): Promise<Result> {
  checkSend(o);
  checkVerificationActive(io.signal);
  const env = d.env ?? process.env, work = ensureVerifyWork(kit.manifest.kit_id, env), s = kit.step, order = kit.manifest.order, model = { repo: s.model.repo, revision: s.model.revision };
  if (o.last) {
    const r = readDetached(kit, env);
    if (r && detachedAlive(r)) return runningResult(kit, work, r, o.model, env);
    if (verifyRunning(kit, env) || verifyClaimed(kit.manifest.kit_id, env)) throw checkRuns(kit, o.model);
    const a = lastAnswer(kit, env);
    if (a === null && r) throw noAnswer(kit, work, o.model, env);
    if (a === null) throw new CliError("verify_not_run", "No result of a check was found here for this kit.", "not_found", `Nothing was sent. With the person's yes, run ${nextLine(verifyNext(kit.dir, null))} on a free GPU.`);
    if (o.post) {
      const r = reportOf(kit, a, work);
      if (r === null) throw new CliError("verify_not_run", "This result says nothing that RightNow could judge, so it cannot be sent.", "not_found", "Nothing was sent. It stays on this machine.");
      const still = () => { const now = lastAnswer(kit, env); return now !== null && reportOf(kit, now, work)?.sha256 === r.sha256; };
      const session = await (d.session ?? current)();
      await sendStepReport(kit, r, work, { reviewed: o.reportSha256!, session, still, timeoutMs: d.postMs ?? VERIFY_POST_MS, ...(o.reportWorkspace && { workspace: o.reportWorkspace }), ...(io.signal && { signal: io.signal }) });
    }
    return stepResult(kit, a, { source: "saved", folder: null, log: null, work });
  }
  // As for a kit sold before: one tool call cannot wait for a check, and the CLI that this starts never does it again.
  const inBackground = env[DETACHED_ENV] === "1", detach = !inBackground && (o.detach === true || io.waitCapS !== undefined);
  if (detach && (d.platform ?? process.platform) !== "linux") {
    throw new CliError("kit_not_ready", "This kind of kit is checked in the background only on Linux.", "refused",
      `Nothing was started. With the person's yes, run in a terminal: ${nextLine(verifyNext(kit.dir, o.model ?? null))}`, { retry: false });
  }
  const m = kitDevices(await (d.machine ? d.machine() : doctor()), env);
  if (!runsOn(kit, m.os, d)) throw new CliError("kit_os", `This kit runs only on ${systemWords(kit)}.`, "machine", "Nothing was started. Pull it on that machine and check it there.");
  const gpu = `${order.gpu_count}x ${order.gpu_name}`;
  if (gpuFit(order, m, s.chip.target).state === "false") throw new CliError("kit_does_not_fit", `The kit was made for ${gpu}, and this machine's GPU is another one.`, "machine", `Nothing was started. Check it on a machine with ${gpu}.`);
  const folder = resolveModel(o.model, env, model).folder;
  if (detach) return detachStepVerify(kit, folder, o, io, d, m);
  const again = verifyNext(kit.dir, folder);
  gpuGuard(m, order.gpu_count, env, again, o.allowUnread);
  await holdModel(kit, folder, io);
  checkVerificationActive(io.signal);
  if (!io.json) io.err(`Measuring the kit beside ${s.judged.beside === "library" ? "the original" : "a tuned engine"} on this machine. About ${minutes(s.check.full_s)}. Nothing is sent.`);
  const asRoot = isRoot() && o.asRoot === true, plain = asRoot ? null : await Plain.of(kit, folder, pythonOf(env), env);
  try {
    if (!io.json && (asRoot || plain)) io.err(asRoot ? AS_ROOT_LINE : PLAIN_LINE);
    const ran = await runCheck(kit, folder, { io, env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, plain, hangup: inBackground ? "ignore" : undefined, before: at => keepMachine(at, machineOfReport(m), asRoot) });
    return stepResult(kit, ran.answer, { source: "fresh", folder, log: ran.log, work });
  } finally { plain?.end(); }
}

const checkRuns = (kit: StepKit, model: string | undefined): CliError => {
  const last = lastVerifyNext(kit.dir, model);
  return new CliError("kit_busy", "A check of this kit is running already.", "refused", `Nothing new was started. Read it with: ${nextLine(last, true)}`, { next: [last] });
};

/**
 * A step kit's check in the background, on the road of a kit sold before (detachVerify): the same record, output and
 * claim, and a process that is that check from its start to its result. Asked here first is all that can refuse it, but for
 * the inside of the model's files: to read those can take longer than a tool call may wait.
 */
async function detachStepVerify(kit: StepKit, model: string, o: KitVerifyOptions, io: Io, d: KitDeps, machine: Report): Promise<Result> {
  const env = d.env ?? process.env, id = kit.manifest.kit_id, work = ensureVerifyWork(id, env), last = lastVerifyNext(kit.dir, model), asRoot = isRoot() && o.asRoot === true;
  await holdModel(kit, model, io, true);
  if (pythonOf(env) === null) throw noPython(kit);
  // What the kit's own user cannot read here is said now. The check makes that user's folder anew, and takes it away.
  if (!asRoot) (await Plain.of(kit, model, pythonOf(env), env))?.end();
  return claimDetach(id, () => checkRuns(kit, model), async () => {
    checkVerificationActive(io.signal);
    if (liveDetached(id, env) || verifyRunning(kit, env)) throw checkRuns(kit, model);
    gpuGuard(machine, kit.manifest.order.gpu_count, env, nextStep(["kit", "verify"], atDir(kit.dir), { model, detach: true, [AS_ROOT_PARAM.name]: asRoot || undefined }), o.allowUnread);
    const release = holdGpus(), out = join(work, DETACH_OUT), limit_s = checkLimitS(kit.step.check), about = kit.step.check.full_s;
    try {
      forgetCheck(kit, work, env);
      const fd = openSync(out, "w", 0o600), started_ms = Date.now();
      let pid: number | null;
      try {
        pid = await startWorker([...(d.self ?? selfArgv()), "kit", "verify", kit.dir, "--model", model, "--json", ...(o.allowUnread ? [ALLOW_UNREAD_FLAG] : []), ...(asRoot ? [`--${AS_ROOT_PARAM.name}`] : [])],
          { ...process.env, ...(d.env ?? {}), [DETACHED_ENV]: "1" }, fd);
      } finally { closeSync(fd); }
      if (pid === null) throw workerNotStarted();
      try {
        writeDetached(work, { pid, start: processStart(pid), started_ms, limit_s, post: false, kit_dir: kit.dir });
      } catch { throw workerUncertain(); }
      return {
        command: "kit verify",
        data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: id, detached: true, state: "running", pid, started_utc: new Date(started_ms).toISOString(), verify_s: about, limit_s, post: false, ...(asRoot && { as_root: true }), log: checkLog(work), out },
        text: `The check runs in the background (process ${pid}), for about ${minutes(about)}. It stops at its limit of ${minutes(limit_s)}. Nothing is sent. Read it with: ${nextLine(last)}\nTo stop it: kill ${pid}`,
        next: [last],
      };
    } finally { release(); }
  }, env);
}

/** Why a check in the background that ended left no answer: its own error again, or that it died without a word. */
function noAnswer(kit: StepKit, work: string, model: string | undefined, env: Env): CliError {
  sweepPlaces();
  const end = detachedEnd(kit, env), error = end && endedError(end, join(work, DETACH_OUT), checkLog(work), end.code === "model_revision_differs" ? ` ${getModel(kit)}` : "");
  if (error) return error;
  const next = [verifyNext(kit.dir, model ?? null)];
  return new CliError("verify_not_run", "The last check of this kit did not finish, so no result of it counts.", "not_found", `Nothing was sent. With the person's yes, run ${nextLine(next[0]!)} again on a free GPU.`, { next, data: { reason: "unfinished" } });
}

/**
 * `kit serve` for a step kit that is a server (kit/step-serve.ts): in the person's own terminal it runs in the foreground
 * until they stop it, and anywhere else it gives the one line that does. It starts only where the kit's own check said
 * verified on this machine, and the GPUs and the driver are still the same.
 */
async function serveStepKit(kit: StepKit, o: { model?: string; extra?: readonly string[]; io: Io; run?: boolean; asRoot?: boolean }, d: KitDeps): Promise<Result> {
  const asRoot = isRoot() && o.asRoot === true;
  const s = kit.step, serve = s.serve, env = d.env ?? process.env, io = o.io, order = kit.manifest.order, model = { repo: s.model.repo, revision: s.model.revision };
  if (!serve) throw new CliError("kit_not_ready", "This kit has no server: it is a faster way for your own code to call the model.", "refused", "Nothing was started. rightnow kit check says what it is.", { retry: false });
  const port = portOf(o.extra), here = !io.json && (o.run === true || (d.attached ?? (() => attachedHere(env)))());
  const m = kitDevices(await (d.machine ? d.machine() : doctor()), env), work = ensureVerifyWork(kit.manifest.kit_id, env);
  if (!runsOn(kit, m.os, d)) throw new CliError("kit_os", `This kit runs only on ${systemWords(kit)}.`, "machine", "Nothing was started. Pull it on that machine and start it there.");
  const gpu = `${order.gpu_count}x ${order.gpu_name}`;
  if (gpuFit(order, m, s.chip.target).state === "false") throw new CliError("kit_does_not_fit", `The kit was made for ${gpu}, and this machine's GPU is another one.`, "machine", `Nothing was started. Use a machine with ${gpu}.`);
  const folder = resolveModel(o.model, env, model).folder, verify = verifyNext(kit.dir, folder);
  const needed = lastAnswer(kit, env)?.verdict !== "verified" ? "not_verified" : changedSince(work, m);
  const line = `${nextLine(nextStep(["kit", "serve"], atDir(kit.dir), { model: folder, ...(asRoot && { [AS_ROOT_PARAM.name]: true }) }), false)}${port === 8000 ? "" : ` -- --port ${port}`}`, url = `http://${serve.host}:${port}`;
  const data = { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, port, health_url: `${url}/health`, asks: serve.asks, url: `${url}${ASK_PATH[serve.asks]}` };
  if (!here) {
    return {
      command: "kit serve", data: { ...data, ran: false, line, model_folder: folder, ...(asRoot && { as_root: true }), ...(needed && { verify_needed: needed }) },
      text: needed ? [`Nothing ran. ${NEEDED[needed]} Check it first, on a free GPU:`, `  ${nextLine(verify)}`].join("\n")
        : ["Nothing ran. Start it in your own terminal, where it runs until you stop it:", `  ${line}`, `It answers on ${url} from this machine alone, about ${minutes(serve.ready_s)} at most after the start.`].join("\n"),
      ...(needed ? { next: [verify] } : {}),
    };
  }
  if (needed) throw new CliError("start_refused", `${NEEDED[needed]} So it was not started.`, "refused", `Check it first, on a free GPU: ${nextLine(verify)}`, { next: [verify], data: { verify_needed: needed } });
  gpuGuard(m, order.gpu_count, env, nextStep(["kit", "serve"], atDir(kit.dir), { model: folder }));
  await heldModel(kit, folder, work, io);
  const plain = asRoot ? null : await Plain.of(kit, folder, pythonOf(env), env);
  if (asRoot || plain) io.err(asRoot ? AS_ROOT_LINE : PLAIN_LINE);
  io.err(`Starting the kit's server. It answers on ${url} once it is ready. Ctrl-C stops it.`);
  const ran = await serveStep(kit, serve, folder, port, { io, env, work, plain, onReady: () => io.err(`${marks().done} Ready. POST ${url}${ASK_PATH[serve.asks]}`) }).finally(() => plain?.end());
  return { command: "kit serve", data: { ...data, ran: true, seconds: ran.seconds, stopped: ran.stopped, log: ran.log }, text: `The kit's server was stopped after ${ran.seconds} s. Its log: ${ran.log}` };
}
/** An engine's public image often names no user, so a shell in it is root. A kit needs no right of root (kit/plain.ts). */
const isRoot = (): boolean => typeof process.getuid === "function" && process.getuid() === 0;
const PLAIN_LINE = "This shell is root. The kit runs as an ordinary user of its own, with no way back to root.";
const AS_ROOT_LINE = "The kit runs as root, as --as-root says. It needs no right of root.";
const NEEDED = { not_verified: "This kit's own check has not said verified on this machine.", gpu_changed: "The GPUs of this machine changed since the kit's check.", driver_changed: "The GPU driver changed since the kit's check." } as const;

const STEP_SENT: Record<StepAnswer["verdict"], string> = { verified: "verified", below_our_measure: "not faster than the original", failed: "failed", not_comparable: "not comparable" };
const STEP_HEAD: Record<StepAnswer["verdict"], string> = { verified: "verified on this machine", below_our_measure: "not faster on this machine", failed: "failed on this machine", not_comparable: "not measured on this machine" };
function stepResult(kit: StepKit, a: StepAnswer, from: { source: "fresh" | "saved"; folder: string | null; log: string | null; work: string }): Result {
  const report = reportOf(kit, a, from.work), sent = sentVerdict(from.work, report);
  const s = kit.step, good = a.verdict === "verified", made = kit.manifest.order.gpu_name, on = machineAt(from.work).name;
  const pairs: Row[] = [
    ["result", answerWords(a)],
    ...(a.gain_at_least !== null ? [["gain", `at least ${fasterWords(a.gain_at_least)} here`], ["", `our judge measured at least ${fasterWords(s.judged.gain_at_least)} on our ${made}`]] as Row[] : []),
    ...(otherCard(kit, on) ? [["card", `made on ${made}, and this is ${on}: the gain here is what this check measured`]] as Row[] : []),
    ...(a.asked !== null ? [["answers", `${fmt(a.asked)} requests, ${fmt(a.outside!)} outside the rule. The rule: ${gradeWords(s.answers.grade)}`]] as Row[] : []),
    ["took", minutes(a.seconds)],
    ["sent", sent !== null ? `yes, after your approval. RightNow's own verdict: ${STEP_SENT[sent]}` : "nothing: this result stays on this machine"],
    ...(from.log !== null && !good ? [["log", from.log]] as Row[] : []),
  ];
  const step = a.word === "no_runtime" ? withRuntime(kit) : a.word === "no_memory" ? `Free the GPU${s.check.memory_bytes ? `: the check needs ${fmt(Math.ceil(s.check.memory_bytes / 1e9))} GB on it` : ""}, then run the same check again.` : null;
  return {
    command: "kit verify",
    data: { kit_dir: kit.dir, kit_kind: "step", run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id, verification_source: from.source, model_folder: from.folder,
      verdict: a.verdict, reason: a.word, verified_here: good, ...(ranAsRoot(from.work) && { as_root: true }), made_on: made, measured_on: on, posted: sent !== null, ...(sent !== null && { server_verdict: sent }), quick: a.quick, seconds: a.seconds,
      here: { beside: s.judged.beside, ...answerFigures(a), asked: a.asked, outside: a.outside }, judged: judgedOf(s.judged), ...(from.log !== null && { log: from.log }), ...(step !== null && { next_step: step }), ...(good && s.inputs && { use: useLines(kit.dir, from.folder ?? MODEL_ASK) }),
      ...(report && { sha256: report.sha256, body: report.body }), ...(report && sent === null && { share: `Only after the person saw data.body and said yes to it: ${nextLine(nextStep(["kit", "verify"], atDir(kit.dir), { last: true, post: true, "report-sha256": report.sha256 }))}` }) },
    text: [`${good ? marks().done : a.verdict === "failed" ? marks().failed : marks().going} Kit ${kit.manifest.kit_id}: ${STEP_HEAD[a.verdict]}`, ...styleRows(pairs), ...(step !== null ? [step] : []), ...(good && s.inputs ? ["Use it from your own Python:", ...useLines(kit.dir, from.folder ?? MODEL_ASK).map(l => `  ${l}`), OTHER_SIZES] : [])].join("\n"),
    // A verified server can be started by the person: next names its preview, which starts nothing.
    ...(good && s.serve ? { next: [nextStep(["kit", "serve"], atDir(kit.dir), { model: from.folder ?? MODEL_ASK })] } : {}),
    ...(good ? {} : { exit: "refused" as const }),
  };
}

/** `kit warm`: the kit's warm step, once before traffic. A kit with none runs nothing and says to verify it next. */
export async function warmKit(dir: string, o: { model?: string; io: Io; allowUnread?: boolean }, d: KitDeps = {}): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  requireVerifyReader(kit);
  requireLinux(kit.manifest.run_id, d.platform);
  const env = d.env ?? process.env;
  const exact = () => modelFolder(o.model, env, kit.uk.model, !!kit.uk.private_model);
  if (o.io.sessionWarm && (kit.dir !== dir || !o.model || exact() !== o.model)) throw changedWarm();
  const base = { kit_dir: kit.dir, run_id: kit.manifest.run_id };
  if (!kit.uk.warm) {
    const folder = knownModel(o.model, d.env ?? process.env, kit.uk.model)?.folder;
    requireRevision(kit, folder);
    const next = [verifyNext(kit.dir, folder ?? null)];
    return {
      command: "kit warm",
      data: { ...base, warmed: false, reason: "no_warm_step", step: null },
      text: ["This kit has no warm step, so nothing ran.", ...styleRows([["serve", serveAfter(kit.uk)]]), `Next: ${nextLine(next[0]!)}`].join("\n"),
      next,
    };
  }
  // A separate status call must describe only the explicitly selected pair.
  // Keep the existing private-kit check under the warm lock as well.
  let confirm: (() => void) | undefined;
  if (o.io.sessionWarm) {
    const print = kitPrint(kit, o.model!);
    confirm = () => {
      if (!print || exact() !== o.model || kitPrint(kit, o.model) !== print) throw changedWarm();
    };
    confirm();
  }
  const r = await stepOn(kit, dir, "warm", { model: o.model, io: o.io, allowUnread: o.allowUnread }, d, confirm).catch((e: unknown): never => {
    // Stopped by the person, as a stopped verify says it (130). Exit 8 would send an agent looking for a fault of the machine.
    if (o.io.entry === "shell" && o.io.signal?.aborted && e instanceof CliError && e.code === "kit_step_stopped") {
      throw new CliError("call_cancelled", "Stopped the warm step before it finished.", "stopped", "The kit is unchanged. Run it again on idle GPUs when nothing will stop it.", { retry: false, data: e.data });
    }
    throw e;
  });
  if (confirm) {
    const current = await openKit(dir, d.keys ?? KIT_KEYS);
    if (verifyOrigin(current) !== verifyOrigin(kit) || r.model !== o.model) throw changedWarm();
    confirm();
  }
  // The kit's program ends well also when it stopped short of the whole cache, and says so in its own line.
  const part = r.run!.log_tail?.some(l => /^nvcache: not warmed to the end\b/.test(l)) === true;
  // A private kit warms only after its own verify passed on the folder (stepOn), so what comes next is its serve.
  const next = [kit.uk.private_model ? serveNext(kit.dir, r.model) : verifyNext(kit.dir, r.model)];
  return {
    command: "kit warm",
    data: { ...base, warmed: true, reason: part ? "not_to_the_end" : null, step: r.run },
    text: [part ? `${marks().done} Warmed in part, in ${r.run!.seconds} s. The kit works all the same, and its next start may take longer.` : `${marks().done} Warmed in ${r.run!.seconds} s.`, ...styleRows([["serve", serveAfter(kit.uk)]]), `Next: ${nextLine(next[0]!)}`].join("\n"),
    next,
  };
}

/** The words of where a detached verify is, as a person reads them. */
const PHASE_WORDS: Record<DetachPhase, string> = {
  checking: "checking the kit folder and the machine",
  warming: "warming the kit before measurement",
  measuring: "measuring",
  finishing: "reading its result",
};

type BackgroundReport =
  | (NonNullable<ReturnType<typeof detachedEnd>> & { post_unconfirmed?: never })
  | { posted: false; post_unconfirmed: true; retry_after_s?: number };

/** A background check that ended in an error, told once more: by its own code and in our words, never in its output's. */
function endedError(end: NonNullable<ReturnType<typeof detachedEnd>>, out: string, log: string, more = ""): CliError | null {
  if (end.ok || !end.code || !isErrorCode(end.code)) return null;
  const e = ERRORS[end.code];
  // Its own read of the GPUs failed after this one's answered: the way on is the same start with the flag.
  const anyway = end.code === "gpu_unread" ? " If no engine serves on these GPUs, start the verify again with --allow-unread-gpus." : "";
  const left = end.still_running ? ` Programs that it started were still running then: ${end.still_running.join(", ")}. Look what each is before you end it.` : "";
  const reason = end.signal ? `The background verification program ended on signal ${end.signal}.`
    : end.code === "call_cancelled" ? "The verify that ran in the background was stopped before it finished." : `The verify that ran in the background ended: ${e.meaning}`;
  return new CliError(end.code, reason, e.exit, `Its output: ${out}. Its program's log: ${log}.${left}${anyway}${more}`,
    end.signal || end.still_running ? { data: { ...(end.signal && { signal: end.signal }), ...(end.still_running && { still_running: end.still_running }) } } : undefined);
}

/**
 * A detached verify of this kit that ended, for --last: its result was written by it when the kept result is newer than
 * its start. One that ended in an error before it wrote a result is that error again, named by its own code, so --last
 * never shows an older result as its own. An interrupted child may have left no terminal message.
 */
function detachedEnded(kit: LocalKit, localOnly = false): BackgroundReport | "unfinished" | null {
  const work = verifyWork(kit);
  const r = readDetached(kit);
  if (!r || detachedAlive(r)) return null;
  const end = detachedEnd(kit);
  const kept = verifyOutTime(kit);
  const warming = !!r.warm_ref && detachedPhase(kit) === "warming";
  const wroteIt = !warming && kept !== null && r.started_ms > 0 && kept >= r.started_ms && !failedProgram(end) && !verifyUnfinished(kit);
  if (!wroteIt && end && detachedPostUnknown(end, r.post)) {
    throw reportUnavailable(kit.manifest.run_id, end.retry_after_s, localOnly);
  }
  if (warming) {
    if (end?.code === "kit_home_invalid") throw changedWarm();
    const code = end && !end.ok && end.code && isErrorCode(end.code) ? end.code : "kit_step_stopped";
    throw new CliError(code, "Warm-up ended before verification could start.", ERRORS[code].exit,
      `Review the warm-up log on this machine: ${join(kit.dir, ".rightnow-warm.log")}`,
      { data: { phase: "warming", ...(end?.signal && { signal: end.signal }) }, retry: false });
  }
  const error = end && !wroteIt ? endedError(end, join(work, DETACH_OUT), join(kit.dir, ".rightnow-verify.log")) : null;
  if (error) throw r.warm_ref && error.code === "kit_home_invalid" ? changedWarm() : error;
  // A child can die before runStep clears the old result or writes VERIFY_ATTEMPT.
  // Without a newer result, neither --last nor deploy can use the previous pass.
  if (!wroteIt) return "unfinished";
  if (detachedPostUnknown(end, r.post)) {
    return { posted: false, ...uncertainPost(end?.retry_after_s) };
  }
  // Posted only when it was started with --post: an output that says more is not believed.
  return end?.ok ? { ...end, posted: r.post && end.posted } : null;
}

/** A launch choice never confirms delivery or authorizes another send. */
export function reportingChoice(post?: boolean): string {
  if (post === true) return "This verification was set to send its report to the run. Delivery is unconfirmed.";
  if (post === false) return "There is no recorded instruction to send this verification report.";
  return "The reporting choice for this verification is unknown.";
}

/** --last while a detached verify of this kit runs: how long it has run, its limit and where it is. */
function runningResult(kit: LocalKit | StepKit, work: string, r: Detached, model: string | undefined, env: Env = process.env): Result {
  const seconds = r.started_ms > 0 ? Math.max(0, Math.round((Date.now() - r.started_ms) / 1000)) : undefined;
  const phase = detachedPhase(kit, env);
  const next = [lastVerifyNext(kit.dir, model)];
  const limit = r.limit_s === null ? "" : ` of at most ${r.limit_s} s`;
  const elapsed = seconds === undefined ? "" : `${seconds} s${limit}, `;
  const choice = r.kit_dir === kit.dir && !r.post_unrecorded ? r.post : undefined;
  return {
    command: "kit verify",
    data: { kit_dir: kit.dir, ...("step" in kit && { kit_kind: "step", kit_id: kit.manifest.kit_id }), run_id: kit.manifest.run_id, state: "running", phase, ...(seconds !== undefined && { seconds }),
      limit_s: r.limit_s, pid: r.pid, post: choice === true, ...(choice === undefined && { post_unrecorded: true }),
      log: "step" in kit ? checkLog(work) : join(kit.dir, phase === "warming" ? ".rightnow-warm.log" : ".rightnow-verify.log"), out: join(work, DETACH_OUT) },
    text: `The verify runs in the background: ${elapsed}${PHASE_WORDS[phase]}. This is not a failure: it ends by itself. Read it again with: ${nextLine(next[0]!)}\n  ${reportingChoice(choice)}`,
    next,
  };
}

// Only an explicitly requested public-kit warm-up uses this child option.
// The value is local. It cannot select a folder, enable reporting or permit a private warm-up.
const WARM_ENV = "RIGHTNOW_DEPLOY_WARM";
const changedWarm = () => new CliError("kit_home_invalid", "The kit or model selected for warm-up could not be confirmed.", "refused",
  "Check the original kit and model folders. Do not repeat deploy to check progress.", { retry: false });

export function deployWarmRef(kit: LocalKit, model: string, throughHome: boolean): string {
  if (!kit.uk.warm || kit.uk.private_model) throw changedWarm();
  const home = readHome(dirname(kit.dir), "lookup");
  const name = basename(kit.dir);
  if (throughHome && (home?.run_id !== kit.manifest.run_id || home.current !== name)) throw changedWarm();
  const slot = home?.run_id !== kit.manifest.run_id ? null : home.current === name ? "current" : home.previous === name ? "previous" : null;
  if (slot && home?.unreadable?.includes(slot)) throw changedWarm();
  const selected = slot === "current" ? home?.current_model_ref : slot === "previous" ? home?.previous_model_ref : null;
  const print = kitPrint(kit, model);
  if (!print || (selected && homeModelStatus(kit, model, selected) === "different")) throw changedWarm();
  // An explicitly named copy can move from current to previous. A home must still select that copy.
  return (throughHome ? "home." : "copy.") + createHash("sha256").update(JSON.stringify([
    verifyOrigin(kit), model, print, selected?.selection, selected?.print,
  ])).digest("hex");
}

/** A reviewed update warms a candidate beside the selected kit. Recheck both
 * the exact copy and the original selection before and after the warm step. */
export function updateWarmRef(kit: LocalKit, model: string): string {
  const copy = deployWarmRef(kit, model, false);
  const home = readHome(dirname(kit.dir));
  if (home && home.run_id !== kit.manifest.run_id) throw changedWarm();
  return "update." + createHash("sha256").update(JSON.stringify([copy, home])).digest("hex");
}

const matchingWarm = (kit: LocalKit, model: string, ref: string, by?: "update") =>
  (by === "update" ? updateWarmRef(kit, model) : deployWarmRef(kit, model, ref.startsWith("home."))) === ref;

const workerUncertain = () => new CliError("kit_step_failed", "The background verify may have started.", "machine",
  "Check whether it is running before starting another verify.");
const workerNotStarted = () => new CliError("kit_step_failed", "The verify could not start in the background.", "machine", "Nothing ran. Run the same verify without --detach.");
/** This CLI once more, in a session of its own, with its output in `fd`. Null: the system started nothing. */
async function startWorker(argv: readonly string[], env: Env, fd: number): Promise<number | null> {
  let child: ReturnType<typeof spawn> | undefined, launched = false;
  try {
    const proc = child = spawn(argv[0]!, argv.slice(1), { detached: true, stdio: ["ignore", fd, fd], env });
    launched = (proc.pid ?? 0) > 0;
    await new Promise<void>((ok, fail) => {
      proc.once("spawn", () => { launched = true; ok(); });
      proc.once("error", fail);
    });
    if (!proc.pid || proc.pid < 1) throw workerUncertain();
    proc.unref();
    return proc.pid;
  } catch {
    if (!launched && !((child?.pid ?? 0) > 0)) return null;
    child?.unref();
    throw workerUncertain();
  }
}

/**
 * `kit verify --detach`: the same verify, run by this CLI again as its own process in its own session (a hangup does not
 * stop it), its output in the kit's work folder, its record beside the work folder's lock. Returns at once. Linux only.
 * The kit's lock, the work folder's lock, the time limit and --post work as in a verify in this terminal: the process it
 * starts is that verify. Checked here first, so a refusal comes back now and not in the output file.
 */
async function detachVerify(dir: string, o: KitVerifyOptions, d: KitDeps, signal?: AbortSignal): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  requireVerifyReader(kit);
  if (isRecordKit(kit.uk)) throw RECORD_FOREGROUND();
  requireLinux(kit.manifest.run_id, d.platform ?? process.platform, "A verify starts in the background only on Linux, on the machine with the GPUs.");
  const env = d.env ?? process.env;
  const machine = kitDevices(await kitMachine(kit, d), env);
  checkVerificationActive(signal);
  postMaySend(o.post, machine, d.env ?? process.env);
  const fit = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  requireKitGpu(kit, fit, machine);
  const model = modelFolder(o.model, env, kit.uk.model, !!kit.uk.private_model);
  requireRevision(kit, model);
  requireModelFiles(kit, model, misfit(kit, fit, machine));
  requirePrivateFolder(kit, model);
  const install = engineLines(kit, fit, machine);
  // The work folder as runStep makes it (this user's cache folder from the process's own environment).
  const kitId = kit.manifest.kit_id;
  const root = ensureVerifyWork(kitId);
  const last = lastVerifyNext(kit.dir, model);
  const already = () => new CliError("kit_busy", "A verify of this kit already runs in the background.", "refused", `Nothing new started. Read it with: ${nextLine(last, true)}`, { next: [last] });
  // From its checks until its record is written the start holds the kit's claim: a second start of this kit at the same
  // time (another MCP call, another terminal) is refused, and the first one's record and output stay as they are.
  return claimDetach(kitId, already, async () => {
    checkVerificationActive(signal);
    if (liveDetached(kitId)) throw already();
    // A second terminal can finish another attempt during a slow device read.
    // Recheck the reviewed update under the launch claim, before replacing it.
    o.beforeLaunch?.(kit, model);
    if (o.warmRef !== undefined && (kit.dir !== dir || model !== o.model || (o.by === "update" && o.post) ||
        !matchingWarm(kit, model, o.warmRef, o.by))) throw changedWarm();
    checkNewVerification(kit);
    for (const lock of [join(kit.dir, LOCK), join(root, LOCK)]) {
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
      const beforeLaunch = verifyWork(kit);
      const work = measurementWork(kit);
      const prev = readDetached(kit);
      // Write the new log beside the old one. The old status stays readable if the OS refuses spawn.
      const out = join(work, DETACH_OUT);
      const staged = out + ".launch";
      const argv = [...(d.self ?? selfArgv()), "kit", "verify", kit.dir, "--model", model, "--json", ...(o.post ? ["--post"] : []), ...(o.allowUnread ? [ALLOW_UNREAD_FLAG] : [])];
      rmSync(staged, { force: true });
      const fd = openSync(staged, "wx", 0o600);
      let mark: number | undefined;
      let pid: number;
      let launched = false;
      const started_ms = Date.now();
      try {
        if ((prev || hasVerifyOut(kit)) && !verifyUnfinished(kit)) mark = openSync(join(work, VERIFY_ATTEMPT), "wx", 0o600);
        // The child must not mistake an earlier PID for another verify and unlink its own log.
        if (prev) rmSync(join(work, DETACH_RECORD));
        // Never inherit an earlier worker's warm-up request.
        const childEnv: Env = { ...process.env, ...(d.env ?? {}), [DETACHED_ENV]: "1" };
        if (o.warmRef) childEnv[WARM_ENV] = o.warmRef;
        else delete childEnv[WARM_ENV];
        launched = true; // until the system says that it started nothing
        const started = await startWorker(argv, childEnv, fd);
        if (started === null) {
          launched = false;
          await cancelLaunch(work, mark, prev, root);
          throw workerNotStarted();
        }
        pid = started;
      } finally {
        try { if (mark !== undefined) closeSync(mark); } finally { closeSync(fd); }
        if (!launched) {
          rmSync(staged, { force: true });
          // Only an empty, newly allocated copy folder can be discarded. Keep
          // every pre-existing folder and any attempt the worker reached.
          if (work !== beforeLaunch) {
            try { rmdirSync(work); } catch { /* A non-empty folder keeps its own history. */ }
          }
        }
      }
      const verifyLimit = programLimitS(kit, "verify");
      const limit_s = verifyLimit === null ? null : verifyLimit + (o.warmRef ? programLimitS(kit, "warm") ?? 0 : 0);
      try {
        renameSync(staged, out);
        recordLaunch(root, work, { pid, start: processStart(pid), started_ms, limit_s, post: o.post, kit_dir: kit.dir,
          ...(o.warmRef && { warm_ref: o.warmRef }), ...(o.by ? { by: o.by } : {}) });
      } catch {
        // A missing log or PID record after launch is not proof that nothing ran.
        throw workerUncertain();
      }
      const stops = limit_s === null ? "" : ` It stops at its limit of ${minutes(limit_s)}.`;
      return {
        command: "kit verify",
        data: { kit_dir: kit.dir, run_id: kit.manifest.run_id, detached: true, state: "running", pid, started_utc: new Date(started_ms).toISOString(), limit_s, post: o.post, log: join(kit.dir, ".rightnow-verify.log"), out, ...install },
        text: [`The verify runs in the background (process ${pid}).${stops} Read it with: ${nextLine(last)}`, reportingChoice(o.post), ...engineText(kit.manifest.order, fit.engine, install?.engine_install)].join("\n"),
        next: [last],
      };
    } finally {
      release();
    }
  });
}

/** A second version kit's verify is not started in the background: its own road (recordVerify) runs in the foreground only. */
const RECORD_FOREGROUND = () => usage("This kit's verify runs only in the foreground, so nothing was started.",
  "Its result is read in its own measure record and shown on this machine, never sent. Run rightnow kit verify KIT_DIR --model MODEL_DIR without --detach, in a terminal on the Linux machine with the GPUs, on GPUs that are not serving.");

/** Words for why a second version kit's verify result gives no verdict (NOT_JUDGED). */
const NOT_JUDGED_WORDS: Record<NotJudged, string> = {
  numbers_only: "the result holds numbers only, and no check of the outputs is read from it",
  direction_unsaid: "the kit's record does not say which way is better",
};

/**
 * `kit verify` of a second version kit: the kit's verify program on this machine, or its kept result with --last, read in
 * the kit's own record (readRecordResult). It shows each reading in the record's unit, judged per load only where the
 * record says which way is better, and gives no verdict: so it never counts as verified (exit 3), serves nothing and
 * sends nothing. The same checks as any verify come before the program runs.
 */
async function recordVerify(kit: LocalKit & { uk: RecordKit }, o: KitVerifyOptions, io: Io, d: KitDeps): Promise<Result & EngineGuidance> {
  if (o.post || o.reportSha256 !== undefined || o.retryReport) {
    throw usage("This kit's verify result is never sent, so --post was refused and nothing ran.",
      "Its result is read in its own measure record and shown on this machine only. Run the same verify without --post.");
  }
  checkVerificationActive(io.signal);
  const env = d.env ?? process.env;
  let ran: StepRun | null = null;
  let model: string | null = null;
  let install: EngineLines | null = null;
  if (!o.last) {
    requireLinux(kit.manifest.run_id, d.platform);
    const machine = kitDevices(await kitMachine(kit, d), env);
    checkVerificationActive(io.signal);
    const fit = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
    // On another GPU nothing is measured, whatever the model's folder: the numbers could never count here.
    requireKitGpu(kit, fit, machine);
    model = modelFolder(o.model, env, kit.uk.model, !!kit.uk.private_model);
    requireRevision(kit, model);
    requireModelFiles(kit, model, misfit(kit, fit, machine));
    requirePrivateFolder(kit, model);
    install = fit.engine === "false" ? engineLines(kit, fit, machine) : null;
    // verify runs the engine twice on this machine's GPUs: never on one in use.
    gpuGuard(machine, kit.manifest.order.gpu_count, env, nextStep(["kit", "verify"], atDir(kit.dir), { model }), o.allowUnread);
    if (!io.json) for (const line of engineText(kit.manifest.order, fit.engine, install?.engine_install)) io.err(line);
    try {
      ran = await runStep(kit, "verify", { io, model, env: d.env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, on: onOf(machine) });
    } catch (e) {
      // Only this foreground measurement maps a terminal stop to exit 130. Nothing is reported for it.
      if (io.entry === "shell" && io.signal?.aborted && e instanceof CliError && e.code === "kit_step_stopped") {
        throw new CliError("call_cancelled", "Stopped verification before it finished.", "stopped",
          "Nothing was sent. The partial result was discarded. Verify again only with permission on idle GPUs.", { retry: false });
      }
      throw e;
    }
  } else {
    checkLaunch(kit, o.model, env);
    if (verifyRunning(kit) || liveDetached(kit.manifest.kit_id)) {
      throw new CliError("kit_busy", "A verify of this kit is still running, so its result is not written yet.", "refused", `Read it again with --last when it ends. Its log: ${join(kit.dir, ".rightnow-verify.log")}`);
    }
    if (!hasVerifyOut(kit)) throw noneKept(kit, o.model, env);
    if (verifyUnfinished(kit)) {
      const next = [verifyNext(kit.dir, retryModel(kit, o.model, env))];
      throw new CliError("verify_not_run", "The last verify of this kit did not finish, so no result of it counts.", "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} again, on a GPU that is not serving.`, { next, data: { reason: "unfinished" } });
    }
  }
  // Read where its verify wrote it: this process's own cache folder, as every verify's work folder (runStep).
  const r: RecordSnapshot = readRecordResult(kit);
  const { metric } = r;
  const readings = r.readings.map((x) => ({ ...x, with_kit: kit.uk.optimized ? withKit(metric, x.stock, x.ours) : null }));
  const folder = model ?? readVerifyModel(kit)?.folder ?? null;
  const rows: Row[] = [
    ...metricRows(metric),
    ...r.readings.map((x, i): Row => [i === 0 ? "readings" : "", recordFigures(metric, x.load, x.stock, x.ours, kit.uk.optimized)]),
    ["verdict", `not judged: ${NOT_JUDGED_WORDS[r.not_judged]}`],
    ["sent", "nothing: this result stays on this machine"],
    ["serve", NOT_SERVED],
  ];
  return {
    command: "kit verify",
    data: {
      kit_dir: kit.dir, run_id: kit.manifest.run_id, ran, verification_source: ran === null ? "saved" : "fresh", model_folder: folder,
      // No verdict is taken from this result: verdict stays null, and not_judged says why in a closed word.
      verdict: null, not_judged: r.not_judged, verified_here: false, posted: false,
      measure: metric, readings, ...install,
    },
    text: [`Kit ${kit.manifest.kit_id}: its verify result was read, and it is not judged here.`, ...styleRows(rows)].join("\n"),
    // The numbers were read, so ok stays true; it does not count as verified, so `kit verify && kit serve` serves nothing.
    exit: "refused" as const,
  };
}

type KitVerifyOptions = VerifyOptions & {
  detach?: boolean;
  /** Only a step kit: its programs run as root, because the person said so. */
  asRoot?: boolean;
  warmRef?: string;
  by?: "update";
  beforeLaunch?: (kit: LocalKit, model: string) => void;
};

/** `kit verify`: the kit's verify program, or its kept result with --last; posts only with --post. */
export async function verifyKit(dir: string, o: KitVerifyOptions, io: Io, d: KitDeps = {}): Promise<Result & EngineGuidance> {
  const options = { ...o };
  try {
    return await verifyKitOnce(dir, options, io, d);
  } catch (e) {
    // Retrying a busy --post can send a report once the other worker finishes.
    if (options.post && e instanceof CliError && e.code === "kit_busy") {
      throw new CliError(e.code, e.message, e.exit, e.hint, { next: e.next, data: e.data, human: e.human, retry: false });
    }
    throw e;
  }
}

async function verifyKitOnce(dir: string, o: KitVerifyOptions, io: Io, d: KitDeps): Promise<Result & EngineGuidance> {
  if (o.detach && o.last) throw usage("--detach and --last do not go together.", "Start the verify with --detach, then read it with --last.");
  const kind = await openStep(dir, d.keys ?? KIT_KEYS);
  if (kind) return verifyStepKit(kind, o, io, d);
  if (o.asRoot) throw onlyNewKits();
  checkReportChoice(o);
  // Over MCP a verify starts in the background: one tool call cannot wait for hours. The CLI it starts never detaches again.
  const env = d.env ?? process.env;
  const detach = env[DETACHED_ENV] !== "1" && !o.last && (o.detach === true || io.waitCapS !== undefined);
  if ((o.beforeLaunch || o.warmRef !== undefined) && !detach) {
    throw new CliError("kit_busy", "A reviewed background check cannot start inside another verifier.", "refused",
      "Nothing was switched. Check the original kit and model folders in a new terminal.", { retry: false });
  }
  if (detach) {
    checkVerificationActive(io.signal);
    return detachVerify(dir, o, d, io.signal);
  }
  // --last with no verify kept, none running and none started in the background: said from the signed list and the
  // kit's own manifest.json, before every file of a large kit is hashed. Anything else opens the kit whole.
  if (o.last && !o.post) {
    const peeked = await peekKit(dir, d.keys ?? KIT_KEYS).catch(() => null);
    if (peeked) requireVerifyReader(peeked);
    if (peeked && readDetached(peeked) === null && !liveDetached(peeked.manifest.kit_id) && !verifyRunning(peeked) && !hasVerifyOut(peeked)) throw noneKept(peeked, o.model, env);
  }
  let opened = await openKit(dir, d.keys ?? KIT_KEYS);
  // A second version kit's verify reads its numbers in its own record and gives no verdict: a road of its own.
  if (isRecordKit(opened.uk)) return recordVerify(opened as LocalKit & { uk: RecordKit }, o, io, d);
  const warm = env[DETACHED_ENV] === "1" ? env[WARM_ENV] : undefined;
  if (!o.last && warm !== undefined) {
    if (io.entry === "mcp" || !o.model || dir !== opened.dir) throw changedWarm();
    const model = o.model;
    // The launcher publishes the PID after spawn. An environment value alone
    // must never turn a normal verify into a warm-up.
    for (let n = 0; n < 100 && verifyClaimed(opened.manifest.kit_id); n++) await Bun.sleep(25);
    const confirm = () => {
      const worker = selectedWorker(opened);
      if (!worker || worker.pid !== process.pid || worker.start === null || worker.start !== processStart(process.pid) ||
          worker.warm_ref !== warm || worker.kit_dir !== opened.dir || worker.post_unrecorded || worker.post !== o.post ||
          (worker.by === "update" && worker.post) || worker.consumed_by) throw changedWarm();
      if (!matchingWarm(opened, model, warm, worker.by)) throw changedWarm();
      checkVerificationActive(io.signal);
    };
    confirm();
    checkNewVerification(opened);
    requireVerifyReader(opened);
    requireLinux(opened.manifest.run_id, d.platform);
    await stepOn(opened, dir, "warm", { model, io, allowUnread: o.allowUnread }, d, confirm);
    event(io, { event: "finished", step: "warm" });
    // Reopen signed files after the program ends. The normal verification path
    // rechecks the machine and runs this comparison inside its own lock too.
    opened = await openKit(dir, d.keys ?? KIT_KEYS);
    confirm();
    o.afterWarm = confirm;
  }
  if (o.resumeKit !== undefined && (opened.manifest.kit_id !== o.resumeKit || opened.dir !== dir)) {
    throw new CliError("verify_not_run", "The checked kit changed during this poll.", "not_found");
  }
  if (o.last) {
    requireVerifyReader(opened);
    const work = verifyWork(opened);
    const r = selectedWorker(opened);
    if (o.resumeKit !== undefined && (!r || r.kit_dir !== dir)) {
      throw new CliError("verify_not_run", "The verification record does not identify the checked kit folder.", "not_found");
    }
    if (r && detachedAlive(r)) {
      // The cache is shared by kit ID. Another copy's worker cannot describe this folder.
      // A fresh deploy treats verify_not_run as permission to start a new check.
      if (r.kit_dir !== opened.dir) {
        throw new CliError("kit_busy", "The running verification does not confirm this kit folder.", "refused",
          "Nothing new started. Check status with kit verify --last on the original kit and model folders.");
      }
      const kept = readVerifyModel(opened);
      const model = o.model === undefined ? undefined : modelFolder(o.model, env, opened.uk.model, !!opened.uk.private_model);
      if (r.warm_ref && model && !matchingWarm(opened, model, r.warm_ref, r.by)) {
        throw new CliError("kit_busy", "This process does not confirm the selected model folder.", "refused",
          "Check the original kit and model folders. Do not start another verification.");
      }
      // The previous record can survive until the child begins its measurement.
      const current = kept && r.started_ms > 0 && kept.started_ms >= r.started_ms;
      if (current && kept.kit_origin !== undefined && kept.kit_origin !== verifyOrigin(opened)) {
        throw new CliError("kit_busy", "The running verification does not confirm this copy of the kit.", "refused",
          "Wait for the check to finish. Review the original kit and model folders.");
      }
      if (model && current && model !== kept.folder) {
        const review = lastVerifyNext(opened.dir, kept.folder);
        throw new CliError("kit_busy", "A verification of another model folder is running.", "refused",
          "Nothing new started. Read the ongoing verification with " + nextLine(review), { next: [review] });
      }
      return runningResult(opened, work, r, model);
    }
  }
  const checked = await verifyCommand(dir, o, io, d, opened).catch((e: unknown) => {
    // Deploy treats verify_not_run as permission to warm and measure. A moved
    // model, changed driver or interrupted worker cannot erase a lost delivery.
    if (o.last && !o.post && e instanceof CliError && e.code === "verify_not_run" && !(e instanceof OtherKitHistory)) {
      checkNewVerification(opened);
    }
    throw e;
  });
  // Only the caller building the local display needs this context. JSON and
  // MCP carry the same saved report and decision fields as before.
  const { gpuRead: _gpuRead, shareable, engineCheck, folderIssue, ...v } = checked;
  // A private kit's verify program can quote the buyer's own files and folders in its note: the note stays in the
  // person's text (verifyText), and data says only the verdict.
  const said = opened.uk.private_model ? { program: { ...v.program, why: null } } : {};
  if (v.verification_issue === "copy_unconfirmed") {
    const next = v.post_unconfirmed
      ? kitKeySet(env) ? [] : [readRun(v.run_id, o.reportWorkspace)]
      : [verifyNext(opened.dir, o.model ? modelFolder(o.model, env, opened.uk.model, !!opened.uk.private_model) : null)];
    const data = { ...v, ...said, verified_here: false, verified_folder: null, serve_withheld: null };
    return { command: "kit verify", data, next, text: verifyText(v, next), exit: "refused" };
  }
  // On another engine build the numbers are not comparable: the lines that get the kit's engine come first.
  const next: Next[] = installSteps(v);
  const kitKey = kitKeySet(env);
  // The send names the folder these numbers measured: this verify's, else the one the kept result names (VERIFY_MODEL).
  if (v.post_unconfirmed) {
    if (!kitKey) next.push(readRun(v.run_id, o.reportWorkspace));
  } else if (!kitKey && !v.verification_issue && !v.posted && shareable) {
    const send = lastVerifyNext(v.kit_dir, v.model_folder ?? readVerifyModel(opened)?.folder, v.sha256);
    // A saved result with no known model cannot offer Send. Repeating the same read would never resolve it.
    if (send.arguments.post) next.push(send);
  }
  // The serve line names the folder those numbers measured, and only while it holds the same weights (servedFolder).
  let serve: ServeText | null = null;
  const result = countsVerified(v);
  const counts = !v.report_changed && result.ok;
  if (v.report_changed) next.push(lastVerifyNext(v.kit_dir, o.model ?? v.model_folder ?? undefined));
  if (counts || (!v.report_changed && result.why === "engine_differs" && v.fits.engine === "false")) {
    const found = servedFolder(opened, v.model_folder, o.model, env, o.resumeKit === undefined);
    // The numbers stand, for the engine they measured. The install lines (installSteps) are first in next already.
    const s = found.withheld === null && v.fits.engine === "false"
      ? { ...found, withheld: "engine_changed" as const, reason: `This machine's engine is another build now than the ${opened.manifest.order.engine} ${opened.manifest.order.engine_version} these numbers measured, so no serve line is given. Get that one back first.` }
      : found;
    // This result measures one kit. An update can switch its home before the printed command runs.
    const home = v.kit_dir;
    const u = opened.uk.serve;
    // The CLI's own lines, as kit serve and kit rollback give them, with --run: run as printed, they hold this terminal.
    const run = (name: "serve" | "rollback") => `${shellQuote(selfBin())} kit ${name} ${shellQuote(home)} --model ${shellQuote(s.folder ?? MODEL_ASK)} --run`;
    const ready = s.withheld === null && s.folder !== null;
    // A private kit warms only after its own verify passed on the folder (stepOn): its warm comes now, once, before its
    // serve. A public kit warmed before its verify, so it serves next.
    const warm = ready && opened.uk.private_model && opened.uk.warm ? warmNext(home, s.folder) : null;
    serve = { folder: s.folder, withheld: s.withheld, reason: s.reason, line: ready ? run("serve") : null, rollback: ready ? run("rollback") : null, health: u.health ? `http://127.0.0.1:${u.port}${u.health}` : null,
      ...(warm ? { warm: nextLine(warm) } : {}) };
    if (s.withheld === "folder_unknown") {
      const send = next.findIndex(n => n.arguments.post === true);
      if (send >= 0) next.splice(send, 1);
      if (v.post_unconfirmed) serve.reason = "The measured folder could not be confirmed.";
      else next.push(...s.next);
    } else if (ready) next.push(...(warm ? [warm] : []), serveNext(home, s.folder));
    else next.push(...s.next);
  }
  const withheld = folderIssue === "folder_changed" ? "weights_changed" : folderIssue === "binding_missing" ? "folder_unknown" : serve?.withheld ?? null;
  const data = { ...v, ...said, ...(folderIssue && { model_folder: null }), verified_here: counts, verified_folder: serve?.folder ?? null, serve_withheld: withheld };
  // Exit 3 unless it counts as verified here, as deploy ends: `kit verify KIT && kit serve KIT` never serves a kit that
  // did not pass. The numbers were read, so ok stays true.
  return { command: "kit verify", data, text: verifyText({ ...checked, kitKey }, next, serve), ...(engineCheck && { engineCheck }), ...(next.length ? { next } : {}), ...(counts ? {} : { exit: "refused" as const }) };
}

export const KIT_COMMANDS: Command[] = [
  {
    words: ["kit", "check"],
    summary: "Check a pulled kit folder against its signed list (signature, every file's size and sha256) and whether it fits this machine. Runs nothing. Under --json, made_for and this_machine hold what fit and fits hold. A fit describes compatibility only. The string model_matches describes the folder name. Use kit verify to check the weights and measure speed.",
    params: [DIR_PARAM, { ...MODEL_PARAM, description: "Optional: the folder with the model's weights, to compare its name with the revision the kit pins (else RIGHTNOW_MODEL_DIR, then MODEL, then the Hugging Face cache). For a private kit, the folder that holds exactly the files your order selected. Read on this machine only, never sent." }],
    readOnly: true,
    async run(p) {
      only(p, ["model"]);
      return checkKit(positional(p, 2, "kit folder"), { model: str(p, "model") });
    },
  },
  {
    words: ["kit", "manifest"],
    summary: "Print a Kubernetes Deployment and Service for a pulled kit. Both stock and optimized pods require a non-root user with a numeric ID in the image. An optimized pod copies the checked kit into its own /tmp and runs the kit's own verify on its GPUs before serving. It serves only on a pass and verifies again on restart. Its image must hold the signed rightnow CLI (--cli). Specify the engine image by digest. Nothing is applied. Each pod needs python3 to check the mounted kit against the signed file list before serving. Readiness checks engine health. A stalled rollout does not roll back automatically. To restore a retained Deployment revision, keep its kit and model volumes unchanged. This workflow has not been tested on a GPU.",
    params: [
      DIR_PARAM,
      { name: "image", type: "string", required: true, description: "The kit's engine image as your cluster pulls it, by digest. Use registry/repo@sha256:DIGEST with 64 lowercase hexadecimal digits. Mirror it into your own registry first for a cluster with no internet." },
      { name: "name", type: "string", description: "The Deployment's and Service's name (default rightnow-kit-<run>)." },
      { name: "namespace", type: "string", description: "The namespace (default: kubectl's current one)." },
      { name: "replicas", type: "number", numeric: { integer: true, minimum: 1, maximum: 64, default: 1 }, description: "How many pods (1 to 64, default 1)." },
      { name: "kit-claim", type: "string", description: "The read-only PersistentVolumeClaim for a clean, immutable copy of the pulled kit (default rightnow-kit). Include its hidden manifest and signature. Keep reports, links and extra files off this volume." },
      { name: "model-claim", type: "string", description: "The PersistentVolumeClaim that holds the model's weights (default rightnow-model), mounted read only." },
      { name: "cli", type: "string", description: `An optimized kit's pod: the absolute path of the signed rightnow CLI inside the image (default ${POD_CLI}). The pod runs it to verify the kit, then to serve it.` },
    ],
    readOnly: true,
    async run(p) {
      only(p, ["image", "name", "namespace", "replicas", "kit-claim", "model-claim", "cli"]);
      const o = { image: req(p, "image", "the engine image by digest"), name: str(p, "name"), namespace: str(p, "namespace"), replicas: num(p, "replicas", 1, 64), kitClaim: str(p, "kit-claim"), modelClaim: str(p, "model-claim"), cli: str(p, "cli") };
      const refused = kubeRefusal(o);
      if (refused !== null) throw usage(refused);
      const kit = await openKit(positional(p, 2, "kit folder"));
      const k = kubeManifest(kit, o);
      const pod = kit.uk.optimized ? { verify_in_pod: true, verify_limit_s: programLimitS(kit, "verify"), cli: o.cli ?? POD_CLI } : { verify_in_pod: false };
      return { command: "kit manifest", data: { run_id: kit.manifest.run_id, name: k.name, namespace: k.namespace, manifest: k.yaml, rollback_line: k.rollback, kit_cache: kit.uk.optimized ? POD_CACHE : KIT_CACHE_DIR, ...pod, walked_on_gpu: false }, text: k.yaml.replace(/\n$/, "") };
    },
  },
  {
    words: ["kit", "warm"],
    summary: "Run the kit's warm step once before traffic (it fills the GPU driver's cache the kit was measured with). A private kit warms only after its own verify passed on the model folder.",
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
    summary: "Run the kit's own verify program (the engine without the kit, then with it, on this machine's GPU), show the numbers, parity first. Use a GPU that is not serving. If GPUs are busy, wait for them to be free. A new deploy can download a kit and start a verification. Sends nothing unless --post. Each copy keeps its result under rightnow/verify/<kit id> in the original system account's cache. " + VERIFY_CACHE_HELP + " On Linux, set XDG_CACHE_HOME to keep results off a small home disk.",
    params: [
      DIR_PARAM,
      MODEL_PARAM,
      { name: "post", type: "boolean", description: "Send the numbers (rightnow-verify.v1: numbers, counts and closed words only) to the run." },
      { name: "last", type: "boolean", description: "Read the running check or the last result on this machine without measuring again. Include model to check the saved result against that folder. While data.state is running, data.post_unrecorded true means the reporting choice is unknown. Otherwise data.post records that choice. Reading status cannot change it or confirm delivery. Check data.phase, data.limit_s and, when available, data.seconds." },
      { name: "report-sha256", type: "string", description: "With --last --post, send only the report you reviewed. Use data.sha256 from --last --json. A changed report needs a new review. After a lost reply, only post_recovery set to review_required permits one separately approved retry with the same kit, model, original key and identical bytes." },
      { name: "retry-report", type: "boolean", description: "Retry one unconfirmed delivery after a new approval. Requires post_recovery set to review_required and the original --last --post, --model and --report-sha256. Never use for a first send." },
      { name: "workspace", type: "string", description: "For a separately approved saved report only. Keep the original workspace slug and workspace-id together. Both must match before sharing." },
      { name: "workspace-id", type: "string", description: "With workspace, check the original API workspace ID from whoami before sending the reviewed report. The browser ID can differ. Omit both for local reads." },
      { name: "no-send", type: "boolean", description: "Send nothing: the numbers are measured and kept on this machine only. Refused with --post, --report-sha256 and --retry-report." },
      { name: "detach", type: "boolean", description: "Linux only. Start the verify in the background in its own session and return at once: a closed terminal or SSH session does not stop it. Its output goes to the kit's work folder. Read it with --last. Over MCP a verify always starts this way." },
      ALLOW_UNREAD_PARAM,
      AS_ROOT_PARAM,
    ],
    booleans: ["post", "last", "retry-report", "detach", "no-send", ALLOW_UNREAD_PARAM.name, AS_ROOT_PARAM.name],
    readOnly: false,
    changesMachine: true,
    async run(p, io) {
      only(p, ["model", "post", "last", "report-sha256", "retry-report", "workspace", "workspace-id", "detach", "no-send", ALLOW_UNREAD_PARAM.name, AS_ROOT_PARAM.name]);
      if (bool(p, "no-send") && (bool(p, "post") || str(p, "report-sha256") !== undefined || bool(p, "retry-report"))) {
        throw usage("--no-send sends nothing, so it cannot be used with --post, --report-sha256 or --retry-report.");
      }
      const slug = pinOf(p), id = expectedWorkspace(p);
      if ((slug === null) !== (id === undefined)) throw usage("Keep --workspace and --workspace-id together for a saved report.");
      return verifyKit(positional(p, 2, "kit folder"), {
        model: str(p, "model"), post: bool(p, "post"), last: bool(p, "last"),
        reportWorkspace: id && slug ? { id, slug } : undefined,
        reportSha256: str(p, "report-sha256"), retryReport: bool(p, "retry-report"),
        detach: bool(p, "detach"), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name), asRoot: bool(p, AS_ROOT_PARAM.name),
      }, io);
    },
  },
  serverWords("rollback"),
];
