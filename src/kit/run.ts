import { authed, current, type Session } from "../auth/session.ts";
import { answeredNo, installCommand, mayHaveReached, proxyStep, repeatKey, type ProxyStep } from "../api/client.ts";
import { CliError, usage, writeLast } from "../core/errors.ts";
import { ERRORS, isErrorCode } from "../core/codes.ts";
import type { Command, Param } from "../commands.ts";
import { bool, num, only, req, str, type Parsed } from "../core/args.ts";
import { KIT_CACHE_DIR, kubeManifest, kubeRefusal } from "./kube.ts";
import { spawn } from "node:child_process";
import { closeSync, existsSync, fstatSync, openSync, readFileSync, rmSync } from "node:fs";
import { pathArg, positional } from "../core/files.ts";
import { event, fmt, nextLine, nextStep, selfArgv, selfBin, shellQuote, table, type Io, type Next, type Result } from "../core/output.ts";
import { doctor, type Report } from "../machine/doctor.ts";
import { colourOn, marks, paintLines, rows as styleRows } from "../core/style.ts";
import { WORDS } from "../verify/verdict.ts";
import { bodySha, buildVerify, readVerifyOut, VERDICTS, type LoadRow, type Side, type Verdict, type VerifyBody } from "../verify/report.ts";
import { engineInstall, installSteps, type EngineLines } from "./engine.ts";
import { readBom, type KitBom } from "./bom.ts";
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
  minimumGpus,
  modelFolder,
  modelPrint,
  modelPrintV1,
  openKit,
  peekKit,
  PRINT_V,
  processStart,
  programArgv,
  programLimitS,
  readDetached,
  readVerifyModel,
  type VerifiedOn,
  readVerifyPosted,
  requireGpuCount,
  requireLinux,
  resolveModel,
  runStep,
  snapshotRevision,
  verifyOutSha,
  verifyModelPresent,
  verifyOutTime,
  verifyRunning,
  verifyUnfinished,
  writeDetached,
  writeVerifyModel,
  writeVerifyPosted,
  type Detached,
  type DetachPhase,
  type LocalKit,
  type ModelFrom,
  type ProgramName,
  type StepRun,
} from "./local.ts";
import type { Manifest } from "./manifest.ts";
import { answers, healthUrl, kitOnText, servePort, readLog, STAYS_OFF, watchKit, type KitOn, type OffWhy } from "./on.ts";
import { sendReport, verifyCrashed } from "./report.ts";
import { startedHere, stopLine, type StartSystem } from "./deploy-start.ts";
import { ensureVerifyWork, verifyWork, type UkKit } from "./uk.ts";
import { downloadLine, modelFilesMissing, modelFilesShort, modelListPaths, requireModelFiles, shortWords, type ModelFiles } from "./weights.ts";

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
 * on an NVIDIA B200), as the kit's own loader decides. A letter after the kit's digits (sm_100a) is the target's own
 * suffix: a kit built for it runs on exactly those digits, so the digits decide, never a nearby type. When the kit names
 * the measured GPU's memory (`kitMemoryGb`), a card of the same type with other memory is another card (an H100 is not
 * an H200): it must be within a tenth of it. Else by name, as the order names the GPU.
 */
export function gpuFit(order: Manifest["order"], m: Report, kitGpu?: string | null, kitMemoryGb?: number | null): { state: State; by: "type" | "name" } {
  if (m.os !== "linux") return { state: "false", by: "name" };
  if (!m.gpu) return { state: "unknown", by: "name" };
  const kit = kitGpu ? SM.exec(kitGpu) : null;
  const here = m.gpu.vendor === "nvidia" && m.gpu.sm ? SM.exec(m.gpu.sm) : null;
  const enough = m.gpu.vendor === order.gpu_vendor && m.gpu.count >= order.gpu_count;
  // The measured card's memory, when the kit names it, decides between cards of one type.
  const memory = kitMemoryGb == null || Math.abs(m.gpu.memory_gb - kitMemoryGb) <= kitMemoryGb / 10;
  if (kit && here) return { state: enough && memory && Number(kit[1]) === Number(here[1]) ? "true" : "false", by: "type" };
  return { state: enough && m.gpu.name.toLowerCase() === order.gpu_name.toLowerCase() ? "true" : "false", by: "name" };
}

/**
 * Does this machine match what the kit was made for? Shown, never a refusal, except by `rightnow update`: the kit's own
 * steps decide. A machine that is not Linux never fits, since a kit's programs run only there. `kitGpu` is the kit's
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

function fitText(k: LocalKit, f: Fits, m: Report): string {
  const o = k.manifest.order;
  const made = `made for ${o.gpu_count}x ${o.gpu_name} with ${o.engine} ${o.engine_version}`;
  if (m.os !== "linux") return `It was ${made}. A kit runs only on Linux with the GPUs, so it cannot run on this machine.`;
  const compared = m.gpu ? ` Compared: ${comparedText(o, m, k.uk.fit.gpu)}, and the engine build.` : "";
  if (f.gpu === "true" && f.engine === "true") return `It fits this machine (${made}). ${ONE_BUILD(o)}${compared}`;
  if (f.gpu === "false" || f.engine === "false") {
    const here = f.gpu === "false" && m.gpu ? `GPU: ${m.gpu.count}x ${m.gpu.name}${m.gpu.sm ? ` (${m.gpu.sm})` : ""} here` : m.engine ? `engine: ${m.engine.name} ${m.engine.version} here` : "engine";
    return `It was ${made}. This machine differs (${here}), so its numbers here may not match ours.${compared}`;
  }
  if (!m.gpu) return `It was ${made}. No GPU was read on this machine (nvidia-smi and rocm-smi gave nothing).`;
  return `It was ${made}. The engine on this machine could not be read.${compared}`;
}

/**
 * The exact lines that get the kit's engine, when the engine here is another build or none was read, and the kit says where
 * its engine comes from (kit/engine.ts), as a step's data carries them. null on a machine no engine would make fit: off
 * Linux, or another GPU.
 */
export function engineLines(k: LocalKit, f: Fits, m: Report): EngineLines | null {
  const lines = m.os !== "linux" || f.engine === "true" || f.gpu === "false" ? null : engineInstall(k.manifest.order, k.engine);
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
 * How long a verify's send waits for RightNow's answer. RightNow's site waits 55 s for its API, then answers its own 503
 * not_available_yet, which can come after the API took the numbers and reads as nothing recorded. Kept under that, so a
 * slow send always ends here first, as one that may have reached RightNow (contracts/cli-api.md, Retries).
 */
export const VERIFY_POST_MS = 50_000;

export interface KitDeps {
  keys?: Readonly<Record<string, string>>;
  machine?: () => Report | Promise<Report>;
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
  /** Tests only: how a kit deploy started is read (its record and its process). */
  system?: StartSystem;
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
}

/**
 * Whether this kit already ran or was verified on this machine: a kept verify of it (any verdict: its programs ran
 * here), or its serve log where its loader said ON. Only then is another engine version an upgrade away from it.
 */
function ranHere(kit: LocalKit, env: Record<string, string | undefined>): boolean {
  if (readVerifyModel(kit.manifest.kit_id, env) !== null) return true;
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
  for (const dir of new Set([dirArg, dirname(kit.dir)])) {
    const on = startedHere(dir, run, system);
    if (on === null || (on.port !== null && on.port !== servePort(kit.uk.serve, extra))) continue;
    const again = `${shellQuote(selfBin())} kit ${name} ${shellQuote(lineHome(dirArg, kit.dir))} --model ${shellQuote(model)} --run${extra?.length ? ` -- ${extra.map(shellQuote).join(" ")}` : ""}`;
    throw new CliError("already_started", `The kit deploy started still runs${on.port !== null ? ` on port ${on.port}` : ""}, so ${name === "rollback" ? "stock" : "the kit"} was not started there.`, "refused",
      `Nothing was started, and nothing was stopped. To stop that kit and then ${name === "rollback" ? "run stock" : "serve it here"}, in your own shell: ${nextLine(stopLine(run, dir))} && ${again}`,
      { data: { run, pid: on.pid, port: on.port } });
  }
}

async function stepOn(kit: LocalKit, dir: string, name: Exclude<ProgramName, "verify">, o: StepOptions, d: KitDeps): Promise<StepOut> {
  const env = d.env ?? process.env;
  const { folder: model, from: model_from } = resolveModel(o.model, env, kit.uk.model);
  const machine = await (d.machine ?? doctor)();
  // warm starts an engine beside whatever runs: never on a GPU in use. serve and rollback are the engine itself.
  if (name === "warm") gpuGuard(machine, kit.manifest.order.gpu_count, env, nextStep(["kit", "warm"], atDir(kit.dir), { model }), o.allowUnread);
  const f = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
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
  const out = { kit, fits: f, machine, argv, model, model_from, dirArg: resolve(pathArg(dir)), kitOn: off === null ? null : { on: false, why: off }, ...(upgraded ? { stock: true as const } : {}) };
  if (server && (o.run === false || (o.run === undefined && o.io.json))) return { ...out, run: null };
  if (name !== "warm") notBesideStarted(kit, out.dirArg, name, model, o.extra, d.system);
  const told = (line: string) => {
    if (!o.io.json) o.io.err(paintLines(line, colourOn(o.io.tty?.err === true)));
  };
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
  const watch = url === null || (await answers(url)) ? null : watchKit(url, join(kit.dir, ".rightnow-serve.log"), (k, answered) => {
    event(o.io, { event: "kit", step: name, ...onData(k) });
    told(`${k.on === true && !k.part ? marks().done : marks().going} ${kitOnText(k, answered)}`);
  }, { ops: kit.uk.ops, limitMs: kit.uk.serve.ready_s * 1000, everyMs: d.healthMs });
  try {
    const run = await runStep(kit, step, { io: o.io, model, extra: o.extra, env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs });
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
  }
}

const VERDICT_WORDS: Record<Verdict, string> = {
  verified: WORDS.verified!,
  below_our_measure: `${WORDS.below_speed!} Keep stock serving until then.`,
  not_comparable: "Shown on the run's page as reported by you: the verdict holds only on the GPU type, engine build and model files the kit was made for.",
  failed: "Recorded. We reproduce a failure that is the kit's on the same GPU. The run page shows what comes next. Keep stock serving until then.",
};

export interface Verified extends Partial<EngineLines> {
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
  /** Whether the kit is an optimized one (its signed manifest.json's optimized): a stock kit has no op to turn on. Never sent. */
  optimized: boolean;
  /**
   * The loads the kit's price was set on (its figures.priced_loads), and those this result did not measure: no row, or
   * no reading of stock, of the kit or of its gain. null when the kit names none (every kit made before it): then
   * nothing here changes. Numbers only, read on this machine; never sent (the body is built as before).
   */
  priced: { loads: number[]; missing: number[] } | null;
}

/**
 * The priced loads a verify result did not measure. A load counts only with both readings and the gain the program
 * computed from them: the CLI times and grades nothing, it only reads whether the program measured that load. [] when
 * the kit names no priced load.
 */
export function pricedMissing(priced: readonly number[] | null, loads: readonly LoadRow[]): number[] {
  if (!priced) return [];
  return priced.filter((n) => {
    const l = loads.find((x) => x.in_flight === n);
    return !l || l.gain === null || l.stock?.tok_s_per_user == null || l.ours?.tok_s_per_user == null;
  });
}

/** Why a verify does not count as verified on this machine (countsVerified): closed words. */
export type NotVerifiedWhy = "program" | "gpu_differs" | "priced_load_missing" | "server_differs";

/**
 * Whether a verify counts as verified here, and if not, why: the kit's own program said verified (`program`), this
 * machine's GPU reads as the one the kit was made for (`gpu_differs`: another GPU, or one that was not read), it
 * measured every load the kit was priced on (`priced_load_missing`), and RightNow's verdict on the posted numbers, when
 * it gave one this CLI reads, says the same (`server_differs`). A verdict word this CLI does not know is not taken as a
 * no: the verdicts are a closed list, and a newer one is shown as it came. Deploy reads ready, update switches and kit
 * verify names the serve line only on a yes.
 */
export function countsVerified(v: Pick<Verified, "program" | "verdict" | "priced"> & { fits: Pick<Fits, "gpu"> }): { ok: true; why: null } | { ok: false; why: NotVerifiedWhy } {
  if (v.program.verdict !== "verified") return { ok: false, why: "program" };
  if (v.fits.gpu !== "true") return { ok: false, why: "gpu_differs" };
  if ((v.priced?.missing.length ?? 0) > 0) return { ok: false, why: "priced_load_missing" };
  if (v.verdict !== null && v.verdict !== "unknown" && v.verdict !== "verified") return { ok: false, why: "server_differs" };
  return { ok: true, why: null };
}

/** Loads as a person reads them: "8", "1 and 8", "1, 8 and 32". */
export function loadWords(loads: readonly number[]): string {
  return loads.length > 1 ? `${loads.slice(0, -1).join(", ")} and ${loads.at(-1)}` : String(loads[0] ?? "");
}

/**
 * A verify on a GPU read as another one than the kit was made for: its numbers could never count as verified here, so it is
 * refused before anything is measured, as deploy refuses that machine. Its kept result still reads with --last.
 */
function requireKitGpu(kit: LocalKit, f: Fits, machine: Report): void {
  if (f.gpu !== "false") return;
  const o = kit.manifest.order;
  const data = { fits: f, made_for: kit.uk.fit };
  requireGpuCount(machine, o.gpu_count, data);
  const gpu = `${o.gpu_count}x ${o.gpu_name}`;
  throw new CliError("kit_does_not_fit", `The kit was made for ${gpu}, and this machine's GPU is another one.`, "machine",
    `Nothing was measured: a verify counts only on the GPU the kit was made for. Run it on a Linux machine with ${gpu}. kit check names what was read here.`,
    { data });
}

/** Numbers measured where no GPU was read are shown, never sent: refused before hours of measuring, not after. */
function postNeedsGpu(post: boolean, machine: Report): void {
  if (post && !machine.gpu) {
    throw new CliError("no_gpu", "No GPU was read on this machine, so its numbers cannot be sent as a verify.", "machine", "Nothing was measured or sent. Run rightnow doctor --json on the machine with the GPUs. A verify that sends nothing (kit verify without --post, or rightnow deploy --no-send) measures here, and its numbers stay here.");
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
  if (!o.last) requireLinux(kit.manifest.run_id, d.platform);
  const machine = await (d.machine ?? doctor)();
  postNeedsGpu(o.post, machine);
  const fit = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  // On another GPU nothing is measured, whatever the model's folder: the numbers could never count here.
  if (!o.last) requireKitGpu(kit, fit, machine);
  const model = o.last ? null : modelFolder(o.model, d.env ?? process.env, kit.uk.model);
  // A folder with a file left out reads not comparable only after the whole measure: said before anything starts.
  if (model !== null) requireModelFiles(kit, model, misfit(kit, fit, machine));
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
      ran = await runStep(kit, "verify", { io, model, env: d.env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs, hangup, on: onOf(machine) });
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
    if (!hasVerifyOut(kit)) throw noneKept(kit, o.model, d.env ?? process.env);
    // The verify that wrote it never said it finished (its CLI was killed hard): what it left is no result.
    if (verifyUnfinished(kit.manifest.kit_id)) {
      const next = [verifyNext(kit.dir, knownModel(o.model, d.env ?? process.env, kit.uk.model)?.folder ?? readVerifyModel(kit.manifest.kit_id)?.folder ?? null)];
      throw new CliError("verify_not_run", "The last verify of this kit did not finish, so no result of it counts.", "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} again, on a GPU that is not serving.`, { next, data: { reason: "unfinished" } });
    }
    // A result kept under another GPU driver, engine or set of GPUs does not count here: each is part of what was
    // measured, and the numbers it gave are no longer this machine's. A part the record does not name (a CLI before
    // 2.6.17), or one not read now, is not compared.
    const kept = readVerifyModel(kit.manifest.kit_id);
    const now = onOf(machine);
    const moved = (["driver", "engine", "gpus"] as const).find((k) => (kept?.[k] ?? null) !== null && now[k] !== null && kept![k] !== now[k]);
    if (moved !== undefined) {
      const next = [verifyNext(kit.dir, knownModel(o.model, d.env ?? process.env, kit.uk.model)?.folder ?? kept?.folder ?? null)];
      const what = moved === "driver" ? "The GPU driver" : moved === "engine" ? "The serving engine" : "This machine's GPUs";
      throw new CliError("verify_not_run", `${what} changed since this kit's last verify, so its result does not count here.`, "not_found",
        `Nothing was sent. Verify it again as this machine is now: ${nextLine(next[0]!)}, on a GPU that is not serving.`, { next, data: { reason: `${moved === "gpus" ? "gpu" : moved}_changed` } });
    }
    // --last with --model: the kept result counts only for the model folder it measured, at the same revision. One kept
    // for other weights, or one that does not say (a verify run by a CLI before 2.6.11), is no result for this folder.
    if (o.model !== undefined) keptFor(kit, resolveModel(o.model, d.env ?? process.env, kit.uk.model).folder);
  }
  // The kept result by its bytes, read before its numbers: RightNow's verdict on them is kept for this result alone.
  const resultSha = verifyOutSha(kit);
  const m = readVerifyOut(kit);
  const body = buildVerify(kit, m, machine);
  const priced = kit.uk.priced ? { loads: kit.uk.priced, missing: pricedMissing(kit.uk.priced, m.loads) } : null;
  const known = (word: unknown): Verdict | "unknown" => (VERDICTS.includes(word as Verdict) ? (word as Verdict) : "unknown");
  // RightNow's verdict on these very numbers, when they were sent before (VERIFY_POSTED).
  const judged = readVerifyPosted(kit);
  const result = (posted: boolean, verdict: Verified["verdict"]): Verified => ({ kit_dir: kit.dir, run_id: kit.manifest.run_id, ran, fits: fit, program: { verdict: m.verdict, why: m.why }, body, sha256: bodySha(body), posted, verdict, model_folder: model, optimized: kit.uk.optimized, priced, ...install });
  // A detached verify with --post sent these numbers itself: said so, so they are not sent twice.
  if (background?.posted) return result(true, known(judged ? judged.verdict : background.verdict));
  // Sent before (--post, or --last --post): read with RightNow's verdict on them, so a no is never read as ready.
  if (!o.post && judged) return result(true, known(judged.verdict));
  let verdict: Verified["verdict"] = null;
  if (o.post) {
    let word: unknown;
    try {
      // The key is the sha256 of the very bytes sent: the same numbers sent again, after a lost answer, get RightNow's
      // first verdict back and are never recorded twice.
      const r = await authed<Record<string, unknown>>(await (d.session ?? current)(), { method: "POST", path: `/optimizations/${kit.manifest.run_id}/verify`, body, idempotencyKey: repeatKey("v", JSON.stringify(body)), timeoutMs: d.postMs ?? VERIFY_POST_MS });
      word = r.body?.verdict;
    } catch (e) {
      if (!(e instanceof CliError)) throw e;
      // The numbers stay on this machine: they are shown and sent again from there, never measured again for this.
      const show = nextStep(["kit", "verify"], atDir(kit.dir), { last: true });
      const post = postNext(kit.dir, model ?? readVerifyModel(kit.manifest.kit_id)?.folder ?? null);
      // RightNow holds other numbers sent with this key: these same numbers sent again get the same answer, so the line
      // is a new measure, whose numbers make a new key.
      if (e.code === "idempotency_key_reused") {
        const measure = nextStep(["kit", "verify"], atDir(kit.dir), { model: model ?? readVerifyModel(kit.manifest.kit_id)?.folder ?? MODEL_ASK, post: true });
        throw new CliError(e.code, e.message, e.exit,
          `RightNow did not record them: it already holds other numbers sent with the same key, and these same numbers sent again get the same answer. They are kept here. Show them: ${nextLine(show, true)}. Measure again on a GPU that is not serving, then send the new numbers: ${nextLine(measure, true)}.`,
          { next: [measure] });
      }
      // A send whose answer did not come back whole (cut off or never come, a 5xx, a proxy's own answer after it passed
      // the send on) may have reached RightNow: sending the same numbers again reads its verdict. RightNow's own refusal,
      // or its own busy answer, recorded nothing. Anything else never reached RightNow: a refresh of the sign-in that
      // failed first, no connection, or a proxy that refused the send.
      const path = `/optimizations/${kit.manifest.run_id}/verify`;
      const reached = mayHaveReached(e, path) ? (e.code === "server" ? "its answer held no verdict" : "its answer did not arrive") : null;
      const said = answeredNo(e, path) ? "RightNow did not record them." : e.data?.cause === "proxy" ? "Nothing reached RightNow." : "Nothing was sent.";
      const kept = reached !== null
        ? `The numbers may have reached RightNow, and ${reached}. They are kept here. Read RightNow's verdict by sending them again, without measuring again: ${nextLine(post, true)}. Show them: ${nextLine(show, true)}.`
        : `${said} The measured numbers are kept. Show them: ${nextLine(show, true)}. Send them later without measuring again: ${nextLine(post, true)}.`;
      const proxy = proxyStep(e);
      const first = resendFirst(e, proxy) ?? e.hint;
      const again = new CliError(e.code, e.message, e.exit, first ? `${kept} ${first}` : kept, { next: [post], data: e.data, human: e.human });
      // A proxy's refusal is the person's step: they read it in their own words, then the line that sends the kept
      // numbers, never "run the command again", which would measure again.
      if (proxy) throw Object.assign(again, { person: `${proxy.step} Then send the measured numbers without measuring again: ${nextLine(post)}.` });
      throw again;
    }
    verdict = known(word);
    // Kept beside the result it judged, for every later --last, and for deploy and its --start through it.
    if (resultSha !== null) writeVerifyPosted(kit.manifest.kit_id, word, resultSha);
  }
  return result(o.post, verdict);
}

/**
 * The kept verify measured `folder` (a real path) at its revision, with the same weights in it (modelPrint), or
 * verify_not_run (not_found, as no result for this folder): its next is the verify of this folder. data.reason says
 * which: other_model (another folder or revision, other weights put in that folder since, or a print an older CLI read
 * from fewer of its files) or model_unknown (the kept result names none: a verify run by a CLI before 2.6.11, and the
 * folder is not the snapshot of the revision the kit pins, in a Hugging Face snapshots folder: a folder that only bears
 * that revision's name is not).
 */
/** What doctor read of this machine, as a verify keeps it beside its result (VerifyModel): each part null when not read. */
function onOf(m: Report): VerifiedOn {
  const driver = m.gpu !== null && m.gpu.driver !== "unknown" ? m.gpu.driver : null;
  return { driver, engine: m.engine !== null ? `${m.engine.name} ${m.engine.version}` : null, gpus: m.gpu !== null ? `${m.gpu.count} x ${m.gpu.name}` : null };
}

function keptFor(kit: LocalKit, folder: string): void {
  // Read where the result is read and where runStep wrote it: the work folder of this process's own environment.
  const kitId = kit.manifest.kit_id;
  const kept = readVerifyModel(kitId);
  const listed = modelListPaths(kit);
  const sameFolder = kept !== null && kept.folder === folder && kept.revision === snapshotRevision(folder);
  // A print that could not be read whole is unknown: unknown is never the same weights, not even as another unknown.
  const now = sameFolder ? modelPrint(folder, listed) : null;
  if (sameFolder && kept.print !== null && now !== null && kept.print === now) return;
  // A result a CLI before 2.6.11 kept names no folder at all. It counts once for the local snapshot of the very revision
  // the kit pins, the folder the kit's numbers hold for, while it holds every file of the kit's list, and from then on
  // names it.
  const pinned = kit.uk.model?.revision ?? null;
  if (kept === null && !verifyModelPresent(kitId) && pinned !== null && snapshotRevision(folder) === pinned && modelFilesShort(kit, folder) === null) {
    writeVerifyModel(ensureVerifyWork(kitId), folder, listed);
    return;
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
  throw new CliError("verify_not_run", message, "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} first, on a GPU that is not serving.`, { next, data: { reason: kept === null ? "model_unknown" : "other_model" } });
}

/**
 * Why a verify that counts as verified gives no serve line (kit verify's data.serve_withheld): `other_folder` (--model or
 * MODEL names another folder than the one it measured), `weights_changed` (the weights in the folder it measured changed
 * since, could not be read whole, or were printed by an older CLI from fewer of their files: the reason says which),
 * `folder_unknown` (the kept result names no folder, and none here is the snapshot of the revision the kit pins).
 */
export type ServeWithheld = "other_folder" | "weights_changed" | "folder_unknown";

/**
 * The model folder a verified result's serve line names: the folder those numbers measured (this verify's, else the one
 * the kept result names, VERIFY_MODEL), checked again with keptFor, so the line serves the very weights that were verified.
 * One kept by a CLI before 2.6.11 names none: keptFor counts it once for the local snapshot of the revision the kit pins
 * (given, MODEL, or the Hugging Face cache). A folder named here (--model or MODEL) that is another one withholds the line:
 * the person reads which folder was verified. Read on this machine only, never sent.
 */
function servedFolder(kit: LocalKit, measuredHere: string | null, given: string | undefined, env: Record<string, string | undefined>): { folder: string | null; withheld: ServeWithheld | null; reason: string | null; next: Next[] } {
  const measured = measuredHere ?? readVerifyModel(kit.manifest.kit_id)?.folder ?? null;
  const named = knownModel(given, env, null)?.folder ?? null;
  const folder = measured ?? named ?? hfSnapshot(kit.uk.model, env);
  if (folder === null) {
    const next = [verifyNext(kit.dir, null)];
    return { folder: null, withheld: "folder_unknown", reason: `The verify result kept for this kit does not say which model folder it measured, so no serve line names one. Verify the folder you will serve: ${nextLine(next[0]!)}`, next };
  }
  try {
    keptFor(kit, folder);
  } catch (e) {
    if (!(e instanceof CliError) || e.code !== "verify_not_run") throw e;
    const next = e.next ?? [];
    return { folder: measured, withheld: e.data?.reason === "model_unknown" ? "folder_unknown" : "weights_changed", reason: `${e.message} Verify again before serving: ${nextLine(next[0] ?? verifyNext(kit.dir, folder))}`, next };
  }
  if (named !== null && named !== folder) {
    return { folder, withheld: "other_folder", reason: `The model folder named here (${named}) is another one, so no serve line is given.`, next: [] };
  }
  return { folder, withheld: null, reason: null, next: [] };
}

/**
 * After a post that failed, what comes before sending the kept numbers again, in place of the API error's own hint: those
 * hints say to run the same command again, which after a measure means measuring again. null keeps the error's hint.
 */
function resendFirst(e: CliError, proxy: ProxyStep | null): string | null {
  switch (e.code) {
    case "not_open":
      return "RightNow Optimizations are not open yet: tell the person, and send them once they open.";
    case "cli_outdated":
      return `Update the CLI first (${installCommand()}).`;
    case "network":
      // A proxy's or a firewall's refusal is the person's to clear (their IT team's), never the agent's. A proxy that asks
      // for its own sign-in names where its user and password go.
      if (proxy?.signIn) return "This network's proxy wants its own user and password, so they never reached RightNow: tell the person to put them in HTTPS_PROXY (http://user:password@proxy:port), or to have their IT team let https://www.rightnowai.co through the proxy, and send them once it does. Never set it yourself.";
      if (e.data?.cause === "proxy") return "This network's proxy or firewall refused them before they reached RightNow: tell the person, and send them once it lets https://www.rightnowai.co through.";
      return "Send them once this machine can open https://www.rightnowai.co.";
    case "rate_limited":
      return typeof e.data?.retry_after_s === "number" ? `Send them after ${e.data.retry_after_s} s.` : "Send them again in a minute.";
    case "server":
      return writeLast("Send them again in a minute.");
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

/** verify_not_run, when no verify result of the kit is kept: its next is the verify of the model folder known here. */
function noneKept(kit: Pick<LocalKit, "dir" | "uk">, model: string | undefined, env: Record<string, string | undefined>): CliError {
  const next = [verifyNext(kit.dir, knownModel(model, env, kit.uk.model)?.folder ?? null)];
  return new CliError("verify_not_run", "No verify result is kept for this kit yet.", "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} first, on a GPU that is not serving.`, { next });
}

/**
 * The line that sends the kept numbers without measuring again. It names the model folder they were measured on, when
 * that is known, so the send stays bound to that folder: once a verify of other weights is kept, it is refused (keptFor).
 */
const postNext = (dir: string, model: string | null) => nextStep(["kit", "verify"], atDir(dir), { ...(model !== null ? { model } : {}), last: true, post: true });
const serveNext = (dir: string, model: string | null) => nextStep(["kit", "serve"], atDir(dir), { model: model ?? MODEL_ASK });

const GRADE_WORDS: Record<string, string> = {
  exact: "exactly",
  envelope: "within an envelope, not exactly",
  differs: "differently",
};

/**
 * The parity, as a person reads it. `optimized` is the kit's own signed word: only a stock kit holds no op, so a result that
 * does not say whether an optimized kit's ops ran confirms nothing about the kit.
 */
function parityLine(b: VerifyBody, optimized: boolean): string {
  const s = b.stock;
  const o = b.ours;
  if (!s?.up) return "Not read: the engine without the kit did not serve on this machine.";
  if (s.parity.grade !== "exact") return "Not comparable: the engine without the kit does not answer as stock did where we measured, so its answers are not the yardstick here.";
  if (!b.engaged) return optimized ? "Not read: this verify did not confirm the kit's ops ran, so it does not confirm the kit. Keep stock serving." : "No: this kit holds no optimized op, so the answers are stock's.";
  if (!o?.up || o.parity.grade === null) return "Not read: the engine with the kit did not serve on this machine.";
  const sold = b.sold_grade ? ` (sold ${b.sold_grade})` : "";
  const counted = o.parity.prompts !== null && o.parity.same !== null ? `, ${o.parity.same} of ${o.parity.prompts} check prompts the same` : "";
  if (o.parity.grade === "differs" || (b.sold_grade === "exact" && o.parity.grade !== "exact")) return `Yes: with the kit the engine answered ${GRADE_WORDS[o.parity.grade]}${sold}${counted}. We will reproduce it and fix it.`;
  // Only exact answers did not change. Within an envelope they did, inside it: never read as a no.
  if (o.parity.grade === "envelope") {
    return b.sold_grade === "envelope"
      ? `Within the envelope agreed for this run: with the kit the engine answered within it, not exactly as stock${counted}.`
      : `Yes, within an envelope: with the kit the engine did not answer exactly as stock${counted}, and this verify did not read the grade the run was sold at.`;
  }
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

/** A verify that did not measure a load the kit was priced on, as a person reads it. */
export const pricedLine = (missing: readonly number[]): string =>
  `The kit was priced on ${loadWords(missing)} request${missing.length === 1 && missing[0] === 1 ? "" : "s"} at once, and this verify did not measure ${missing.length === 1 ? "that load" : "those loads"}, so it does not count as verified here.`;

/** The kit's ops in use, as a person reads them: a part of the kit's ops called confirms only that part. */
function opsWords(e: VerifyBody["engaged"], optimized: boolean): string {
  if (!e) return optimized ? "not confirmed by this verify" : "none (a stock kit)";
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
}

function serveLines(s: ServeText): string[] {
  const out: string[] = [];
  if (s.folder !== null && s.withheld !== "weights_changed") out.push(`Verified with ${s.folder}. Serve with these same weights.`);
  if (s.withheld === null && s.line !== null) {
    out.push("Start serving in this terminal:", `  ${s.line}`);
    if (s.health) out.push(`When ${s.health} answers, move traffic.`);
    if (s.rollback) out.push(`To go back to stock: ${s.rollback}`);
  } else if (s.reason) out.push(s.reason);
  return out;
}

export function verifyText(v: Verified, next: readonly Next[] = [], serve: ServeText | null = null): string {
  const b = v.body;
  const rows = b.loads.map((l) => [String(l.in_flight), sideTok(l.stock), sideTok(l.ours), pct(l.gain), pct(l.measured.gain)]);
  const optimized = v.optimized === true;
  const lines = [
    `Do our kernels change the answers on your GPUs? ${parityLine(b, optimized)}`,
    `The kit's ops in use: ${opsWords(b.engaged, optimized)}.`,
  ];
  const differs = [v.fits.gpu === "false" ? "the GPU" : null, v.fits.engine === "false" ? "the engine build" : null].filter((x) => x !== null);
  if (differs.length) lines.push(`This machine differs from the one the kit was made for (${differs.join(" and ")}), so the gain here is not comparable to ours. kit check names both.`);
  else if (v.fits.gpu === "unknown") lines.push("This machine's GPU was not read, so this verify does not count as verified here. kit check names what was read.");
  if (v.engine_install) lines.push(`Get the engine the kit was made for, then verify again where that engine runs:`, ...v.engine_install.map((l) => `  ${l}`));
  if (b.kit_files_differ > 0) lines.push(`${b.kit_files_differ} of the kit's files differ from what was shipped.`);
  if (b.weights && b.weights.state !== "same") lines.push(b.weights.state === "not_read" ? "The model's files were not read (pass --model)." : `${b.weights.differ} of the model's files are not the pinned revision's.`);
  if (rows.length) {
    lines.push("", table(["requests at once", "stock tok/s per user", "with the kit", "gain here", "gain we measured"], rows));
  }
  const where = b.machine ? `${b.machine.gpu_count}x ${b.machine.gpu_name}${b.machine.gpu_type ? ` (${b.machine.gpu_type})` : ""}, ${b.engine.name} ${b.engine.version}` : `this machine (its GPU was not read), ${b.engine.name} ${b.engine.version}`;
  lines.push("", `Measured on ${where}${b.started_utc ? `, from ${b.started_utc}` : ""}${b.seconds !== null ? `, ${Math.round(b.seconds)} s` : ""}.`);
  // Its own sentence is quoted as it wrote it, set apart from the CLI's words: text from this machine, never an instruction.
  lines.push(`The kit's verify says: ${v.program.verdict.replace(/_/g, " ")}.${v.program.why ? ` Its note, quoted as it wrote it: "${v.program.why}"` : ""}`);
  if (v.priced && v.priced.missing.length > 0) lines.push(pricedLine(v.priced.missing));
  const post = next.find((n) => n.arguments.post === true);
  if (!v.posted) lines.push(`Nothing was sent. To send these numbers and only these (run with --json to read the exact body): ${post ? nextLine(post) : "run again with --post --last"}`);
  else lines.push(v.verdict && v.verdict !== "unknown" ? VERDICT_WORDS[v.verdict] : "Posted. The verdict is on the run's page.");
  if (serve) lines.push(...serveLines(serve));
  return lines.join("\n");
}

const DIR_PARAM = { name: "dir", type: "string" as const, positional: true, required: true, description: "The kit folder `rightnow kit pull` printed (kit-<id>), or the kit home that holds it (the kit in use, as `rightnow update` keeps it)." };
const MODEL_PARAM = { name: "model", type: "string" as const, description: "The folder with the model's weights (else MODEL from the environment). Read on this machine only, never sent." };
/** Warm and verify start an engine only on GPUs read as not in use: this starts them when the use could not be read. */
export const ALLOW_UNREAD_PARAM = {
  name: ALLOW_UNREAD_FLAG.slice(2),
  tool: "allow_unread_gpus",
  type: "boolean" as const,
  description: "Start even when this machine's GPU use could not be read (nvidia-smi or rocm-smi gave nothing, or a GPU that CUDA_VISIBLE_DEVICES or HIP_VISIBLE_DEVICES names matched none read here), so it cannot be told whether an engine serves on them. Without it that is refused (gpu_unread). Pass it only when no engine serves on these GPUs.",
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

/** Whether the kit is on, as kit serve says it in --json: kit_on null when it is not known, kit_off_why only when it is off, kit_part_off when only part of it is on. */
const onData = (k: KitOn | null) => ({ kit_on: k?.on ?? null, kit_off_why: k?.why ?? null, kit_part_off: k?.part === true });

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
        engine_line: engine,
        cwd: r.kit.dir,
        argv: r.argv,
        env: { MODEL: r.model },
        model_from: r.model_from,
        port,
        health_url: r.kit.uk.serve.health ? `http://127.0.0.1:${port}${r.kit.uk.serve.health}` : null,
        // The kit's own health path (its manifest.json serve.health), so a start on another port asks the right one.
        health_path: r.kit.uk.serve.health,
        fits: r.fits,
        ...(name === "serve" ? onData(r.kitOn) : {}),
        ...install,
      },
      text: [
        ...(o.io.json ? [] : ["Nothing ran: no terminal is attached here. Add --run to run the engine in this shell's foreground."]),
        "Run this where the engine should live (a terminal, or your process manager). It checks the kit again at every start:",
        `  ${line}`,
        "Or the engine line itself, from the kit folder, with no check:",
        `  ${engine}`,
        fitText(r.kit, r.fits, r.machine),
        ...(r.kitOn?.on === false ? [STAYS_OFF] : []),
        ...engineText(r.kit.manifest.order, r.fits.engine, install?.engine_install),
      ].join("\n"),
      ...(steps.length > 0 ? { next: steps } : {}),
    };
  }
  return {
    command: `kit ${name}`,
    data: { kit_dir: r.kit.dir, run_id: r.kit.manifest.run_id, ran: true, step: r.run, fits: r.fits, ...(name === "serve" ? onData(r.kitOn) : {}), ...(r.stock ? { served: "stock" } : {}) },
    text: `The ${r.stock ? "stock engine (the kit was OFF for the engine build)" : "engine"} ${r.run.stopped ? "was stopped" : "exited"} after ${r.run.seconds} s. Its log: ${r.run.log}`,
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
    engineArgs: true,
    async run(p: Parsed, io) {
      only(p, ["model", RUN_PARAM.name]);
      return serverKit(name, positional(p, 2, "kit folder"), { model: str(p, "model"), extra: p.rest, io, run: bool(p, RUN_PARAM.name) });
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

/**
 * Said before an engine upgrade happens (upgrade day): a kit runs on the one engine build it was made for, and on any other
 * it turns itself off and stock serves, with no error.
 */
const ONE_BUILD = (o: { engine: string; engine_version: string }): string =>
  `It runs only on ${o.engine} ${o.engine_version}: on any other build it turns itself off and stock serves, so keep that build where it serves.`;

/** The serve row's words in kit check and kit warm: a kit is served only once its verify says verified. */
const SERVE_AFTER = "only after the verify says verified";

/** `kit check` as a person reads it: the head, the kit's rows, then the next line (null off Linux). It names no figure of the kit (data.loads). */
function checkLines(kit: LocalKit, bom: KitBom, f: Fits, m: Report, model: Row[], modelEnv: string, next: Next | null, install: readonly string[] | undefined): string {
  const u = kit.uk;
  const o = kit.manifest.order;
  const each = (install ?? []).map((l): Row => ["", l]);
  const pairs: Row[] = [
    ["kit", u.optimized ? `optimized, sold at the ${u.grade} grade` : null],
    ["bill of materials", bom.state === "listed" ? `listed and signed (${bom.files} files)` : bom.state === "unreadable" ? "could not be read, tell RightNow" : null],
    ["made for", `${o.gpu_count}x ${o.gpu_name} (${u.fit.gpu}), ${o.engine} ${o.engine_version}`],
    ["engine build", `only ${o.engine} ${o.engine_version}: on any other build, stock serves`],
    ...machineRows(kit, f, m),
    ...(install ? [["its engine", `${f.engine === "false" ? "" : "if none is installed here, "}get it with${install.length > 1 ? " one of" : ""}:`] as Row, ...each] : []),
    ...model,
    ["MODEL", modelEnv === "not_a_folder" ? "not a folder on this machine, so each step needs --model" : null],
    ["warm", u.warm ? "once, before traffic" : null],
    ["verify", verifyNeeds(kit, m)],
    // Nothing in code stops serving a kit that was not verified, so the person reads it here, wherever a step runs next.
    ["serve", next ? SERVE_AFTER : null],
  ];
  // Another engine build: its line comes first (the rows above hold it), then this check again where that engine runs.
  // Another GPU: no step of the kit runs here, so the check is for the machine with the kit's GPU.
  const elsewhere = m.os === "linux" && f.gpu === "false" ? `on a Linux machine with ${o.gpu_count}x ${o.gpu_name}` : "on the Linux machine with the GPUs";
  const nextText = next ? `${install && f.engine === "false" ? "once that engine is here, " : ""}${nextLine(next)}` : `${elsewhere}, rightnow kit check <kit folder>`;
  return [
    `${marks().done} Kit ${kit.manifest.kit_id} checked: ${fmt(kit.files)} files, all as signed`,
    ...(u.optimized ? [] : ["  It is a stock kit (no gain was measured, so nothing of ours is in it)."]),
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
export async function checkKit(dir: string, o: { model?: string; tell?: boolean } = {}, d: KitDeps = {}): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  const bom = readBom(kit);
  const env = d.env ?? process.env;
  const m = await (d.machine ?? doctor)();
  const f = fits(kit.manifest.order, m, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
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
  // A folder this check only found (MODEL, the Hugging Face cache) matters where the kit can run. One given is always read.
  const short = found && (o.model !== undefined || (m.os === "linux" && f.gpu !== "false")) ? modelFilesShort(kit, found.folder) : null;
  if (found && short && o.tell !== true && f.gpu !== "false" && f.engine !== "false") throw modelFilesMissing({ model: u.model, folder: found.folder, files: short, data: { kit_dir: kit.dir, run_id: kit.manifest.run_id } });
  const install = engineLines(kit, f, m);
  // What to run next, on the machine the kit runs on: its warm step once, else its verify. On another GPU, none: a verify
  // there would never count. A folder of another revision than the kit pins gets no warm or verify either: the line that
  // gets the pinned revision (in the rows), then this check again on its folder. On another engine build, the lines that
  // get the kit's engine, then this check again: `next` holds both only when the lines are signed, since the check alone
  // would only come back here.
  const engineFirst = install !== null && f.engine === "false";
  const revision = matches === "false" ? u.model?.revision ?? null : null;
  const step = m.os !== "linux" || f.gpu === "false" ? null
    : revision !== null ? nextStep(["kit", "check"], atDir(kit.dir), { model: `<folder of revision ${revision}>` })
    : engineFirst ? nextStep(["kit", "check"], atDir(kit.dir), { model: found?.folder })
    : u.warm ? warmNext(kit.dir, found?.folder ?? null) : verifyNext(kit.dir, found?.folder ?? null);
  const steps = engineFirst ? installSteps(install) : [];
  const next = step === null || (engineFirst && steps.length === 0) ? [] : [...steps, step];
  return {
    command: "kit check",
    data: {
      kit_dir: kit.dir,
      bom,
      run_id: kit.manifest.run_id,
      kit_id: kit.manifest.kit_id,
      files: kit.files,
      bytes: kit.bytes,
      order: kit.manifest.order,
      optimized: u.optimized,
      grade: u.grade,
      fit: u.fit,
      // made_for and this_machine say what fit and fits hold, in plain words. fit and fits are the older names of the same values.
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
      // The loads the kit was priced on (its figures.priced_loads), each of which a verify must measure; null: none named.
      priced_loads: u.priced,
      // What a verify takes here at most, and where its program writes as it runs.
      verify_limit_s: programLimitS(kit, "verify"),
      verify_log: join(kit.dir, ".rightnow-verify.log"),
      // The free GPUs verify needs (the order's GPU count), and the GPUs free on this machine now (null: not read).
      verify_gpus: kit.manifest.order.gpu_count,
      free_gpus: m.free_gpus ?? null,
      // How many GPUs this machine has (null: none read). deploy reads a kit that needs every one of them as a switch.
      machine_gpus: m.gpu?.count ?? null,
      fits: f,
      runs_here: m.os === "linux",
      // Only when there is something to say: the lines that get the kit's engine, the files the model folder lacks, and
      // the line that gets the revision the kit pins where its weights are not here or are another revision's.
      ...install,
      ...(short ? { model_files: short } : {}),
      ...(downloadLine(u.model) !== null && (found === null || matches === "false") ? { download_line: downloadLine(u.model) } : {}),
    },
    text: checkLines(kit, bom, f, m, modelText(u.model, found, matches, short), modelEnv, step, install?.engine_install),
    ...(next.length ? { next } : {}),
  };
}

/** `kit warm`: the kit's warm step, once before traffic. A kit with none runs nothing and says to verify it next. */
export async function warmKit(dir: string, o: { model?: string; io: Io; allowUnread?: boolean }, d: KitDeps = {}): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  requireLinux(kit.manifest.run_id, d.platform);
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
  const machine = await (d.machine ?? doctor)();
  postNeedsGpu(o.post, machine);
  const fit = fits(kit.manifest.order, machine, kit.uk.fit.gpu, kit.uk.fit.gpu_memory_gb);
  requireKitGpu(kit, fit, machine);
  const model = modelFolder(o.model, env, kit.uk.model);
  requireModelFiles(kit, model, misfit(kit, fit, machine));
  const install = engineLines(kit, fit, machine);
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
        data: { kit_dir: kit.dir, run_id: kit.manifest.run_id, detached: true, state: "running", pid, started_utc: new Date(started_ms).toISOString(), limit_s, post: o.post, log: join(kit.dir, ".rightnow-verify.log"), out, ...install },
        text: [`The verify runs in the background (process ${pid}).${stops} Read it with: ${nextLine(last)}`, ...engineText(kit.manifest.order, fit.engine, install?.engine_install)].join("\n"),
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
  // --last with no verify kept, none running and none started in the background: said from the signed list and the
  // kit's own manifest.json, before every file of a large kit is hashed. Anything else opens the kit whole.
  if (o.last && !o.post) {
    const peeked = await peekKit(dir, d.keys ?? KIT_KEYS).catch(() => null);
    if (peeked && readDetached(peeked.manifest.kit_id) === null && !verifyRunning(peeked) && !hasVerifyOut(peeked)) throw noneKept(peeked, o.model, env);
  }
  const opened = await openKit(dir, d.keys ?? KIT_KEYS);
  if (o.last) {
    const work = verifyWork(opened.manifest.kit_id);
    const r = readDetached(opened.manifest.kit_id);
    if (r && detachedAlive(r)) return runningResult(opened, work, r);
  }
  const v = await verifyCommand(dir, o, io, d, opened);
  // On another engine build the numbers are not comparable: the lines that get the kit's engine come first.
  const next: Next[] = installSteps(v);
  // The send names the folder these numbers measured: this verify's, else the one the kept result names (VERIFY_MODEL).
  if (!v.posted) next.push(postNext(v.kit_dir, v.model_folder ?? readVerifyModel(opened.manifest.kit_id)?.folder ?? null));
  // The serve line names the folder those numbers measured, and only while it holds the same weights (servedFolder).
  let serve: ServeText | null = null;
  const counts = countsVerified(v).ok;
  if (counts) {
    const s = servedFolder(opened, v.model_folder, o.model, env);
    const home = lineHome(resolve(pathArg(dir)), v.kit_dir);
    const u = opened.uk.serve;
    // The CLI's own lines, as kit serve and kit rollback give them, with --run: run as printed, they hold this terminal.
    const run = (name: "serve" | "rollback") => `${shellQuote(selfBin())} kit ${name} ${shellQuote(home)} --model ${shellQuote(s.folder ?? MODEL_ASK)} --run`;
    const ready = s.withheld === null && s.folder !== null;
    serve = { folder: s.folder, withheld: s.withheld, reason: s.reason, line: ready ? run("serve") : null, rollback: ready ? run("rollback") : null, health: u.health ? `http://127.0.0.1:${u.port}${u.health}` : null };
    if (ready) next.push(serveNext(home, s.folder));
    else next.push(...s.next);
  }
  const data = { ...v, verified_folder: serve?.folder ?? null, serve_withheld: serve?.withheld ?? null };
  // Exit 3 unless it counts as verified here, as deploy ends: `kit verify KIT && kit serve KIT` never serves a kit that
  // did not pass. The numbers were read, so ok stays true.
  return { command: "kit verify", data, text: verifyText(v, next, serve), ...(next.length ? { next } : {}), ...(counts ? {} : { exit: "refused" as const }) };
}

export const KIT_COMMANDS: Command[] = [
  {
    words: ["kit", "check"],
    summary: "Check a pulled kit folder against its signed list (signature, every file's size and sha256) and whether it fits this machine. Runs nothing. Under --json, made_for and this_machine hold what fit and fits hold.",
    params: [DIR_PARAM, { ...MODEL_PARAM, description: "Optional: the folder with the model's weights, to check it is the revision the kit pins (else MODEL, else the Hugging Face cache). Read on this machine only, never sent." }],
    readOnly: true,
    async run(p) {
      only(p, ["model"]);
      return checkKit(positional(p, 2, "kit folder"), { model: str(p, "model") });
    },
  },
  {
    words: ["kit", "manifest"],
    summary: "Print a Kubernetes Deployment and Service that serve a pulled kit, with the engine image by digest: a pod is ready only while the kit is ON, a bad rollout stops by itself, and the way back is one line. Prints only: nothing is applied. Not walked on a GPU yet.",
    params: [
      DIR_PARAM,
      { name: "image", type: "string", required: true, description: "The kit's engine image as your cluster pulls it, by digest: registry/repo@sha256:<64 hex>. Mirror it into your own registry first for a cluster with no internet." },
      { name: "name", type: "string", description: "The Deployment's and Service's name (default rightnow-kit-<run>)." },
      { name: "namespace", type: "string", description: "The namespace (default: kubectl's current one)." },
      { name: "replicas", type: "number", description: "How many pods (1 to 64, default 1)." },
      { name: "kit-claim", type: "string", description: "The PersistentVolumeClaim that holds the kit folder (default rightnow-kit), mounted read only." },
      { name: "model-claim", type: "string", description: "The PersistentVolumeClaim that holds the model's weights (default rightnow-model), mounted read only." },
    ],
    readOnly: true,
    async run(p) {
      only(p, ["image", "name", "namespace", "replicas", "kit-claim", "model-claim"]);
      const o = { image: req(p, "image", "the engine image by digest"), name: str(p, "name"), namespace: str(p, "namespace"), replicas: num(p, "replicas", 1, 64), kitClaim: str(p, "kit-claim"), modelClaim: str(p, "model-claim") };
      const refused = kubeRefusal(o);
      if (refused !== null) throw usage(refused);
      const kit = await openKit(positional(p, 2, "kit folder"));
      const k = kubeManifest(kit, o);
      return { command: "kit manifest", data: { run_id: kit.manifest.run_id, name: k.name, namespace: k.namespace, manifest: k.yaml, rollback_line: k.rollback, kit_cache: KIT_CACHE_DIR, walked_on_gpu: false }, text: k.yaml.replace(/\n$/, "") };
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
    summary: "Run the kit's own verify program (the engine without the kit, then with it, on this machine's GPU), show the numbers, parity first. Use a GPU that is not serving. When too few GPUs here are free, rightnow deploy RUN says what to stop first (needs_free_gpu). Sends nothing unless --post. Its work folder, with the engines' caches and the result, is rightnow/verify/<kit id> in your cache folder ($XDG_CACHE_HOME, else ~/.cache) and stays after the run. Set XDG_CACHE_HOME to keep it off a small home disk.",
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
