import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { bool, num, only, str, type Parsed } from "../core/args.ts";
import { kitPayHint } from "../api/client.ts";
import { CliError, usage } from "../core/errors.ts";
import { pay, runUntilDone } from "../core/human.ts";
import { homeFolder, pathArg, positional } from "../core/files.ts";
import { nextLine, nextStep, selfBin, shellQuote, type Io, type Next, type Result } from "../core/output.ts";
import { marks, rows } from "../core/style.ts";
import type { Command } from "../commands.ts";
import { VERDICTS, type Verdict } from "../verify/report.ts";
import { installSteps, type EngineLines } from "./engine.ts";
import { homeKit, readHome, resolveKitDir } from "./home.ts";
import { kitOpensOnce, onLinuxHint, openKit, requireLinux, unreadHint } from "./local.ts";
import { ID } from "./manifest.ts";
import { MANIFEST_FILE } from "./pull.ts";
import { ALLOW_UNREAD_PARAM, checkKit, countsVerified, engineText, loadWords, serverKit, verifyKit, warmKit, type NotVerifiedWhy } from "./run.ts";
import { modelFilesMissing, type ModelFiles } from "./weights.ts";
import { needsFreeGpu, REAL_SYSTEM, startedHere, startKit, stopKit, stopLine, type StartSystem } from "./deploy-start.ts";

/**
 * `rightnow deploy RUN`: one deploy command, for a kit on the buyer's own GPUs. It takes
 * the kit from paid to ready to serve in the order the guide gives (pull, check, warm, verify) and stops at the first
 * step that needs a person or time: each call picks up where the last one stopped, so an agent runs the same line again.
 * A machine that can never serve the kit ends that loop with exit 8: kit_os off Linux, before anything is pulled, and
 * kit_does_not_fit after the check when the GPU or the engine differs. Fewer free GPUs than the kit needs ends it with
 * exit 8 too (needs_free_gpu), as the person's step: they stop what serves there. A verify that did not pass ends it with
 * exit 3. Verify runs detached (it can take hours) and is read again on the next call. It never stops the person's
 * server. When the kit is ready it gives the Start beside line, or a switch when the kit needs every GPU here; --start
 * --yes, typed in the person's own shell, starts the kit on 127.0.0.1 and its own port (deploy-start.ts), and --stop
 * stops only that kit.
 */

export type DeployState = "verifying" | "needs_model" | "does_not_fit" | "not_verified" | "ready";
type StepResult = "done" | "skipped" | "started";

/** Each step is the kit command's own code; tests stand in for them. */
export interface DeploySteps {
  pull(id: string, dir: string, io: Io, gpu?: string): Promise<Result>;
  check(dir: string, model: string | undefined): Promise<Result>;
  warm(dir: string, model: string, io: Io, allowUnread?: boolean): Promise<Result>;
  verifyLast(dir: string, model: string, io: Io): Promise<Result>;
  /** `send` false (--no-send): the verify measures and keeps its numbers, and sends nothing. */
  verifyStart(dir: string, model: string, io: Io, allowUnread?: boolean, send?: boolean): Promise<Result>;
  line(name: "serve" | "rollback", dir: string, model: string, io: Io): Promise<Result>;
}

async function pullWithCommand(id: string, dir: string, io: Io, gpu?: string): Promise<Result> {
  const { find } = await import("../commands.ts");
  const { parse } = await import("../core/args.ts");
  return find(["kit", "pull"])!.cmd.run(parse(["kit", "pull", id, "--dir", dir, ...(gpu !== undefined ? ["--gpu", gpu] : [])]), io);
}

const REAL: DeploySteps = {
  pull: pullWithCommand,
  // It tells what the model folder lacks and goes on: deploy reads the GPU, the engine and a kept verify before that.
  check: (dir, model) => checkKit(dir, { model, tell: true }),
  warm: (dir, model, io, allowUnread) => warmKit(dir, { model, io, allowUnread }),
  verifyLast: (dir, model, io) => verifyKit(dir, { model, post: false, last: true }, io),
  // The verify deploy starts sends its numbers to the run itself when it ends (the yes to verify covers sending them),
  // so the console reads "Verified on your GPUs" with no other command. It is sent once: --last reads posted after it.
  verifyStart: (dir, model, io, allowUnread, send = true) => verifyKit(dir, { model, post: send, last: false, detach: true, allowUnread }, io),
  line: (name, dir, model, io) => serverKit(name, dir, { model, io: { ...io, json: true } }),
};

const ON_WORDS = ["here", "rightnow"] as const;

/** Where a person's next line asks for the model's folder. */
const MODEL_ASK = "<model folder>";

/** Where a start line asks for a port: the kit's own is taken here, and so is every port PORT_SPAN above it. */
const FREE_PORT_ASK = "<free port>";
/** How far above the kit's own port ready looks for a free one. */
const PORT_SPAN = 100;

/** The line that picks the deploy up again, with the flags this call was given. */
const again = (id: string, dir: string | undefined, model: string | undefined, gpu: string | undefined, noSend = false): Next =>
  nextStep(["deploy"], { name: "id", value: id }, { ...(dir ? { dir } : {}), ...(model ? { model } : {}), ...(gpu ? { gpu } : {}), ...(noSend ? { "no-send": true } : {}) });

/** kit_os's sentence: deploy's steps run on the Linux machine with the GPUs, and nowhere else. */
const LINUX_ONLY = "A kit runs only on Linux, on the machine with the GPUs.";

/**
 * kit_does_not_fit, after the check: the GPU or the engine differs from the one the kit was made for, so running the same
 * line again here changes nothing. The message says what it was made for. The hint says, by cause, where to run it (a
 * machine with that GPU) or what to install first (that engine build). error.data keeps what the result said before.
 * The GPU's line names no --gpu: the run's kit is signed for one GPU type, and a pull with another --gpu refuses it
 * (kit_not_offered) before it is used.
 */
function doesNotFit(checked: Record<string, unknown>, fit: Record<string, unknown>, o: { id: string; kitDir: string; same: string; again: Next }, data: Record<string, unknown>): CliError {
  const order = record(checked.order);
  const known = typeof order.gpu_name === "string" && typeof order.gpu_count === "number" && typeof order.engine === "string" && typeof order.engine_version === "string";
  const gpu = known ? `${order.gpu_count}x ${order.gpu_name}` : null;
  const engine = known ? `${order.engine} ${order.engine_version}` : null;
  const which = `rightnow kit check ${shellQuote(o.kitDir)} --json says which`;
  // One line within 80 columns as a terminal prints it (its mark and a space first): what the kit was made for, else
  // only that it does not fit. Deploy's own words, "Nothing was started.", lead the hint.
  const madeFor = known ? `The kit was made for ${gpu} with ${engine}.` : null;
  const message = madeFor !== null && madeFor.length <= MESSAGE_WIDTH ? madeFor : "The kit does not fit this machine.";
  // The engine alone differs, and the kit says where its engine comes from: the exact lines, as kit check gives them.
  const lines = fit.gpu === "false" ? null : installOf(checked);
  const install = lines?.engine_install ?? [];
  const steps = installSteps(lines);
  const get = install.length > 0 ? `Get ${engine ?? "that engine"} with ${install.join(" or ")} then run the same line again where that engine runs: ${o.same}`
    : `Install ${engine ?? `the engine build it was made for (${which})`} on this machine, then run the same line again: ${o.same}`;
  const hint = fit.gpu === "false"
    ? `Nothing was started. This machine's GPU is not the one the kit was made for, so running it again here changes nothing. Run rightnow deploy ${o.id} --json on a Linux machine with ${gpu ?? `the GPU it was made for (${which})`}.`
    : `Nothing was started. This machine's engine is not the one the kit was made for. ${get}`;
  return new CliError("kit_does_not_fit", message, "machine", hint, {
    data: { state: "does_not_fit", ...data, fits: fit, made_for: checked.made_for ?? null, ...lines },
    ...(steps.length > 0 ? { next: [...steps, o.again] } : {}),
  });
}

/** A list of lines as kit check gives them, or none. */
const linesOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The lines that get the kit's engine as kit check gives them, or null when it gives none. */
function installOf(checked: Record<string, unknown>): EngineLines | null {
  const lines = linesOf(checked.engine_install);
  return lines.length > 0 ? { engine_install: lines, engine_install_signed: checked.engine_install_signed === true } : null;
}

/** The widest message a terminal prints within 80 columns: emitError puts the failed mark and a space before it. */
const MESSAGE_WIDTH = 78;

/**
 * A kit the pull did not open yet (kit_not_bought, payment_not_cleared): the person's step on the run's page, as the
 * pull says it, with the same deploy line to run once it opens, never the kit pull deploy ran for them. next is the one
 * wait line, then that deploy line.
 */
function payAgain(e: unknown, id: string, same: Next): unknown {
  if (!(e instanceof CliError) || (e.code !== "kit_not_bought" && e.code !== "payment_not_cleared")) return e;
  const opensUtc = typeof e.data?.opens_utc === "string" ? e.data.opens_utc : null;
  const lock = e.data?.kit_lock;
  // The pull's own block carries the run's validated page (its workspace's), so the hint names the same page.
  const page = typeof e.human?.link === "string" ? e.human.link : undefined;
  const hint = kitPayHint(e.code, id, { opensUtc, clearing: lock === undefined || lock === "clearing", again: nextLine(same, true), page });
  // payment_not_cleared keeps the pull's own block, none while the payment clears. A kit not bought always has one.
  return new CliError(e.code, e.message, e.exit, hint, { data: e.data, human: e.code === "kit_not_bought" ? (e.human ?? pay(id)) : e.human, next: [runUntilDone(id), same] });
}

/**
 * gpu_unread from the warm or the verify deploy started: the same refusal, but its hint names this deploy line with
 * --allow-unread-gpus, never the kit step's own line. With the person's yes, deploy runs again with it (allow_unread_gpus
 * over MCP) and passes it to both, so the loop goes on. It is never in a next.
 */
function unreadAgain(e: unknown, same: Next): unknown {
  if (!(e instanceof CliError) || e.code !== "gpu_unread") return e;
  return new CliError(e.code, e.message, e.exit, unreadHint(same), { data: e.data });
}

/**
 * A step of the kit that failed on a machine where no engine was read: the likely cause is that none is installed, so the
 * exact lines that get it come first in the hint. Any other error is returned as it is.
 */
function noEngine(e: unknown, engine: string, install: EngineLines | null): unknown {
  if (!(e instanceof CliError) || e.code !== "kit_step_failed" || install === null) return e;
  return new CliError(e.code, e.message, e.exit, `No engine was read on this machine. If none is installed, get ${engine} with ${install.engine_install.join(" or ")} then run this again. ${e.hint ?? ""}`.trimEnd(),
    { data: { ...e.data, ...install }, next: e.next, human: e.human });
}

/** What the model folder lacks of the kit's list, as kit check told it (kit/weights.ts), or null. */
function shortOf(v: unknown): ModelFiles | null {
  const f = record(v);
  const files = { missing: linesOf(f.missing), differs: linesOf(f.differs) };
  return files.missing.length + files.differs.length > 0 ? files : null;
}

/**
 * The run of the kit home this folder is, when the kit it names in use is a folder right there. null for anything else:
 * an empty folder, a download cut short (only its .partial file), a home file that does not read. It only decides
 * whether to pull: the check after it reads the signed run id.
 */
function homeRun(dir: string): string | null {
  try {
    const h = readHome(dir);
    if (h === null) return null;
    homeKit(dir, h.current);
    return h.run_id;
  } catch {
    return null;
  }
}

const record = (v: unknown): Record<string, unknown> => (v !== null && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * The steps this call took, one row each in a person's words, drawn from the steps log and what pull and check returned:
 * a mark, the step, what it did. A pull skipped (the kit was already here) and a verify read again say nothing. `verify`
 * is the verify row's words when it was started or still runs.
 */
function stepLines(log: readonly { step: string; result: StepResult }[], pulled: Record<string, unknown>, checked: Record<string, unknown>, verify: string | null, sends = false): string[] {
  const m = marks();
  const order = record(checked.order);
  const fit = record(checked.fits);
  const gpu = typeof order.gpu_name === "string" ? `${order.gpu_count}x ${order.gpu_name}` : null;
  const engine = `${order.engine} ${order.engine_version}`;
  const made = gpu === null ? "" : fit.gpu === "true" && fit.engine === "true" ? `, fits ${gpu} and ${engine}` : `, made for ${gpu} with ${engine}`;
  const kit = typeof pulled.kit_id === "string" ? pulled.kit_id : "the kit";
  const files = typeof pulled.files === "number" ? `, ${pulled.files} file${pulled.files === 1 ? "" : "s"}` : "";
  const list: [string, string, string][] = [];
  for (const s of log) {
    if (s.step === "pull" && s.result === "done") list.push([m.done, "Pulled", `${kit}${files}`]);
    if (s.step === "check") list.push([m.done, "Checked", `all as signed${made}`]);
    if (s.step === "warm") list.push(s.result === "done" ? [m.done, "Warmed", "once, before traffic"] : [" ", "Warm", "skipped: this kit has no warm step"]);
    if (s.step === "verify" && s.result === "started" && verify) {
      list.push([m.going, "Verify", verify]);
      // Said while it runs, never only after: the verify deploy starts sends its numbers to the run when it ends.
      if (sends) list.push([" ", "", SENDS_WORDS], ...SENDS_WHAT.map((w): [string, string, string] => [" ", "", w]));
    }
  }
  const keyed = rows(list.map(([, k, v]) => [k, v] as const), "");
  return keyed.map((line, i) => `${list[i]![0]} ${line}`);
}

/** What the verify deploy starts does with its numbers, said before it ends: the person's yes to it covers that send. */
export const SENDS_WORDS = "sends its numbers to the run when it ends";
/** What those numbers hold, said with them: the GPU, its driver, the engine, timings and loads, and never anything of the person's. */
export const SENDS_WHAT = ["(GPU, driver, engine, timings, loads; never a prompt, an output,", "the weights, a path or a name; --no-send keeps them here)"] as const;

/** The verify's time limit as a person reads it (seconds, from kit check or the running verify): "up to N min", or hours when it is not known. */
const limitWords = (s: unknown): string => (typeof s === "number" ? `up to ${Math.max(1, Math.round(s / 60))} min` : "it can take hours");
const verifyLimit = (checked: Record<string, unknown>): string => limitWords(checked.verify_limit_s);

/**
 * How long an agent waits before it runs the same deploy line again while the verify runs, in seconds: the verify ends
 * by itself, and reading it sooner only reads the same running state. data.poll_after_s.
 */
export const VERIFY_POLL_S = 60;

/** Where a running verify is, as `kit verify --last` reads it (kit/run.ts runningResult), in a person's words. */
const PHASE_WORDS: Record<string, string> = { checking: "checking", measuring: "measuring", finishing: "reading its result" };

/**
 * A running verify's progress, from `kit verify --last` (phase, seconds, limit_s), for data and for the row a person
 * reads. A just started one is checking, at 0 s, with the limit kit check names. Each is null when it was not said.
 */
function progress(running: Record<string, unknown> | null, checked: Record<string, unknown>): { data: Record<string, unknown>; words: string | null } {
  const phase = running !== null && typeof running.phase === "string" && running.phase in PHASE_WORDS ? running.phase : running === null ? "checking" : null;
  const seconds = running === null ? 0 : typeof running.seconds === "number" && Number.isFinite(running.seconds) && running.seconds >= 0 ? Math.round(running.seconds) : null;
  const limit = running !== null && typeof running.limit_s === "number" ? running.limit_s : typeof checked.verify_limit_s === "number" ? checked.verify_limit_s : null;
  const words = running !== null && phase !== null && seconds !== null ? `${PHASE_WORDS[phase]}, ${Math.floor(seconds / 60)} min in` : null;
  return { data: { phase, seconds, limit_s: limit, poll_after_s: VERIFY_POLL_S }, words };
}

/**
 * A kept verify as deploy reads it (kit verify --last's data): the kit's own program's verdict, RightNow's verdict on
 * the posted numbers (null when none was posted or read), whether they were sent, the loads the kit was priced on that
 * it did not measure, and whether it counts as verified here, with its closed why when not (kit/run.ts countsVerified).
 */
function keptVerify(verified: Record<string, unknown>, fits: Record<string, unknown>): {
  program: string | null; note: string | null; server: Verdict | "unknown" | null; posted: boolean; missing: number[]; ok: boolean; why: NotVerifiedWhy | null;
} {
  const p = record(verified.program);
  const program = typeof p.verdict === "string" ? p.verdict : null;
  const note = typeof p.why === "string" && p.why !== "" ? p.why : null;
  const server = typeof verified.verdict === "string" ? (VERDICTS.includes(verified.verdict as Verdict) ? (verified.verdict as Verdict) : "unknown") : null;
  const pr = record(verified.priced);
  const missing = Array.isArray(pr.missing) ? pr.missing.filter((n): n is number => typeof n === "number") : [];
  const gpu = fits.gpu === "true" || fits.gpu === "false" ? fits.gpu : "unknown";
  const counts = countsVerified({ program: { verdict: (program ?? "failed") as Verdict, why: null }, verdict: server, priced: Array.isArray(pr.loads) ? { loads: [], missing } : null, fits: { gpu } });
  return { program, note, server, posted: verified.posted === true, missing, ok: counts.ok, why: counts.why };
}

/** `rightnow deploy`: every step it takes reads the kit, and the kit's files are hashed once for all of them (kitOpensOnce). */
export function deploy(...args: Parameters<typeof deployOnce>): Promise<Result> {
  return kitOpensOnce(() => deployOnce(...args));
}

async function deployOnce(o: { id: string; dir?: string; model?: string; on?: string; gpu?: string; io: Io; start?: boolean; yes?: boolean; stop?: boolean; port?: number; allowUnread?: boolean; noSend?: boolean },
  steps: DeploySteps = REAL, system: StartSystem = REAL_SYSTEM): Promise<Result> {
  if (o.on !== undefined && !(ON_WORDS as readonly string[]).includes(o.on)) throw usage("--on takes here or rightnow.");
  if (o.on === "rightnow") throw new CliError("not_open_yet", "Deploy on RightNow GPUs is coming soon.", "usage", `rightnow deploy ${o.id} deploys on this machine.`);
  // --start and --yes are typed together, after the person said yes: neither implies the other, and nothing sets them.
  // The refusal names this call's line with both, as deploy builds its start line.
  if (o.start === true && o.yes !== true) {
    const both = nextLine(nextStep(["deploy"], { name: "id", value: o.id }, {
      ...(o.dir ? { dir: o.dir } : {}), ...(o.model ? { model: o.model } : {}), ...(o.gpu ? { gpu: o.gpu } : {}), start: true, yes: true,
      ...(o.port !== undefined ? { port: String(o.port) } : {}), ...(o.noSend === true ? { "no-send": true } : {}),
    }));
    throw Object.assign(usage("--start needs --yes with it.", `Type both only after the person said yes to starting the kit: ${both}`), { person: `Type both once you are sure: ${both}` });
  }
  if (o.yes === true && o.start !== true) throw usage("--yes goes with --start only.");
  if (o.stop === true && o.start === true) throw usage("--stop and --start do not go together.");
  if (o.port !== undefined && o.start !== true) throw usage("--port goes with --start only.");
  // HOME as it is now (homeFolder): os.homedir() under Bun on Linux keeps the start-up home, so a changed HOME was not
  // followed and the kit went to another folder than ~/rightnow/RUN names.
  const dir = resolve(pathArg(o.dir ?? join(homeFolder(), "rightnow", o.id)));
  if (o.stop === true) return stopKit({ id: o.id, kitDir: dir, io: o.io }, system);
  // The same deploy, as typed on the Linux machine with the GPUs: its own default folder, and the GPU type when given.
  const there = `rightnow deploy ${o.id}${o.gpu !== undefined ? ` --gpu ${shellQuote(o.gpu)}` : ""} --json`;
  // Off Linux nothing is pulled: the kit can never run here, so exit 8 ends an agent's loop at once, with the way there.
  requireLinux(o.id, system.platform, LINUX_ONLY, onLinuxHint(there, "Nothing was downloaded."));
  // Linux with no GPU driver's device file: the same dead end caught before anything is downloaded. This is where
  // servesKits() sends a run whose kit is clearing (remote.ts pullNext), so the refusal carries the way there.
  if (system.platform === "linux" && system.gpuPresent !== undefined && !system.gpuPresent()) {
    throw new CliError("gpu_unread", "This Linux machine has no GPU a kit runs on.", "machine",
      onLinuxHint(there, "Nothing was downloaded. This machine has no NVIDIA or AMD GPU."));
  }
  const log: { step: string; result: StepResult }[] = [];
  // --no-send goes with every line this deploy hands on, so a person's no to sending holds through each retry.
  const noSend = o.noSend === true;
  const next = [again(o.id, o.dir, o.model, o.gpu, noSend)];
  const end = (state: DeployState, data: Record<string, unknown>, text: string, more: Partial<Result> = {}): Result => ({
    command: "deploy",
    data: { state, run: o.id, kit_dir: dir, steps: log, ...data },
    text,
    ...more,
  });

  // 1. Pull, unless the folder already opens to this run's kit. A kit not bought yet, or a payment_not_cleared (the kit's
  // second payment), comes back with its human block, since that step is the person's, and names this same deploy line.
  // With --gpu the folder is pulled into all the same: the pull checks that the run made a kit for that GPU type and
  // that the signed list's own GPU is that type (kit_not_offered, before anything is used), and answers at once when the
  // kit is already there, which is no step of its own. --start never
  // pulls into this run's home: it starts the kit that was verified, and asks RightNow nothing. A folder that is itself a
  // kit folder is never pulled into. Any other folder is: a download cut short resumes, and another run's kit home keeps
  // its own kit, with this run's pulled beside it.
  let kitDir = dir;
  let pulled: Record<string, unknown> = {};
  if (existsSync(join(dir, MANIFEST_FILE)) || ((o.gpu === undefined || o.start === true) && homeRun(dir) === o.id)) {
    log.push({ step: "pull", result: "skipped" });
  } else {
    try {
      pulled = record((await steps.pull(o.id, dir, o.io, o.gpu)).data);
    } catch (e) {
      throw payAgain(e, o.id, next[0]!);
    }
    const home = typeof pulled.home === "string" && !pulled.home_current ? pulled.home : null;
    kitDir = home ?? (typeof pulled.kit_dir === "string" ? pulled.kit_dir : dir);
    log.push({ step: "pull", result: pulled.already === true ? "skipped" : "done" });
  }

  // 2. Check: every file as signed, and whether the kit fits this machine.
  const checked = record((await steps.check(kitDir, o.model)).data);
  log.push({ step: "check", result: "done" });
  // The kit checked is this run's, or nothing goes on: a folder given with --dir may be another run's kit folder.
  if (checked.run_id !== o.id) {
    throw new CliError("kit_other_run", "That folder holds the kit of another run.", "refused",
      `Nothing was started. Give another folder with --dir, or leave it out: ${nextLine(again(o.id, undefined, o.model, o.gpu, noSend), true)}`,
      { data: { run: o.id, kit_dir: dir, kit_run: typeof checked.run_id === "string" ? checked.run_id : null } });
  }
  // The line that starts the kit, as the person types it in their own terminal: the folder, the model and the GPU type
  // this call was given or found, so run as printed it starts the very kit that was verified. The folder is the kit's own
  // when the pull put it beside another kit (another run's home, or a home that names an older kit in use), so the start
  // opens it at once and asks RightNow nothing. Paths are whole: the person's shell may stand in another folder.
  // --no-send rides on it too: a start refused for want of a kept verify names a verify, which must not send.
  const startDir = resolve(kitDir) !== dir ? resolve(kitDir) : o.dir !== undefined ? dir : undefined;
  const startLine = (model: string, port: number | string | undefined = o.port): string => nextLine(nextStep(["deploy"], { name: "id", value: o.id }, {
    ...(startDir !== undefined ? { dir: startDir } : {}), model, ...(o.gpu !== undefined ? { gpu: o.gpu } : {}), start: true, yes: true,
    ...(port !== undefined ? { port: String(port) } : {}), ...(noSend ? { "no-send": true } : {}),
  }));
  // In a terminal: the steps this call took, then what comes next. The next line a person reads is worked out here, for
  // them alone: data.next stays as it is.
  const m = marks();
  const told = (head: string[], nextText: string | null, verify: string | null = null, sends = false): string =>
    [...stepLines(log, pulled, checked, verify, sends), ...head, ...(nextText ? [`Next: ${nextText}`] : [])].join("\n");
  // A kit that can never run here ends the loop with exit 8: running the same line again changes nothing.
  const fitsHere = record(checked.fits);
  if (checked.runs_here === false) throw new CliError("kit_os", LINUX_ONLY, "machine", onLinuxHint(there, "Nothing was started."));
  if (fitsHere.gpu === "false" || fitsHere.engine === "false") {
    throw doesNotFit(checked, fitsHere, { id: o.id, kitDir, same: nextLine(next[0]!, true), again: next[0]! }, { run: o.id, kit_dir: dir, steps: log });
  }
  const model = o.model ?? (typeof checked.model_folder === "string" ? checked.model_folder : null);
  if (model === null) {
    // An agent can pass --model itself, so this is not a step only a person takes: the neutral mark, never the yellow one.
    // A person who typed --start --yes reads the same start line back, with the model's folder to fill in. No next: the
    // same line without --model would only come back here. data.input asks for the one value that is missing.
    const ask = o.start === true ? startLine(MODEL_ASK) : nextLine(again(o.id, o.dir, MODEL_ASK, o.gpu, noSend));
    const input = { name: "model", flag: "--model", value: "model_dir", line: ask };
    return end("needs_model", { input }, told([`${m.going} Give the model's local folder. The CLI never downloads weights.`], ask));
  }
  // The folder given or found is another snapshot of the model than the revision the kit pins: the kit's numbers do not
  // hold for those weights, so nothing is measured on them. Only a Hugging Face snapshot of another revision reads so.
  if (checked.model_matches === "false") {
    const pinned = typeof record(checked.model).revision === "string" ? (record(checked.model).revision as string) : null;
    throw new CliError("model_revision_differs", "That model folder holds another revision than the one the kit pins.", "usage",
      `Nothing was started or measured. Give the folder of revision ${pinned ?? "the kit pins (kit check names it)"} with --model: ${nextLine(again(o.id, o.dir, MODEL_ASK, o.gpu, noSend))}`,
      { data: { run: o.id, kit_dir: dir, model_dir: model, revision: pinned } });
  }

  // A verify measures a folder that lacks files of the kit's list for many minutes and then reads not comparable: nothing
  // starts on one. A kept verify that passed stands, so this is said only where no such verify is kept.
  const short = shortOf(checked.model_files);
  const filesStop = (then?: string): CliError => {
    const pins = record(checked.model);
    const named = typeof pins.repo === "string" ? { repo: pins.repo, revision: typeof pins.revision === "string" ? pins.revision : null } : null;
    return modelFilesMissing({ model: named, folder: model, files: short!, then, data: { run: o.id, kit_dir: dir } });
  };
  // Where no engine was read, the lines that get the kit's (one of another build was refused above).
  const install = installOf(checked);
  const made = { engine: String(record(checked.order).engine), engine_version: String(record(checked.order).engine_version) };

  // 3 and 4. Verify, read first: a verify already running or ended is never started twice. A kept result counts only
  // for this model folder at its revision (kit/run.ts keptFor): one of other weights reads as none, so a new one starts.
  let verified: Record<string, unknown>;
  try {
    verified = record((await steps.verifyLast(kitDir, model, o.io)).data);
  } catch (e) {
    if (!(e instanceof CliError) || e.code !== "verify_not_run") throw e;
    // --start starts the kit that was verified, and nothing else: with no verify kept for this model folder (none, one
    // of other weights, or one a CLI before 2.6.11 kept for a folder that is not the pinned snapshot) it warms nothing
    // and starts no verify. The line it names is this deploy without --start, which verifies this folder first.
    if (o.start === true) {
      const verify = again(o.id, o.dir, model, o.gpu, noSend);
      throw new CliError("start_refused", "No verify of this kit is kept for this model folder, so deploy starts nothing.", "refused",
        `Nothing was started or measured. Verify the kit on this model folder first: ${nextLine(verify)}. Then start it again.`,
        { next: [verify], data: { run: o.id, kit_dir: dir, model_dir: model, reason: typeof e.data?.reason === "string" ? e.data.reason : null } });
    }
    if (short) throw filesStop();
    try {
      if (checked.warm) {
        await steps.warm(kitDir, model, o.io, o.allowUnread);
        log.push({ step: "warm", result: "done" });
      } else {
        log.push({ step: "warm", result: "skipped" });
      }
      await steps.verifyStart(kitDir, model, o.io, o.allowUnread, !noSend);
    } catch (e) {
      // Fewer free GPUs than the kit needs: the person's step (needs_free_gpu), with this same deploy line.
      const free = needsFreeGpu(e, { id: o.id, line: nextLine(next[0]!, true), next: next[0]! });
      throw noEngine(unreadAgain(free, next[0]!), `${made.engine} ${made.engine_version}`, install);
    }
    log.push({ step: "verify", result: "started" });
    return end("verifying", { model_dir: model, ...progress(null, checked).data, ...install },
      told(engineText(made, "unknown", install?.engine_install), nextLine(next[0]!), `started in the background, ${verifyLimit(checked)}`, !noSend), { next });
  }
  if (verified.state === "running") {
    log.push({ step: "verify", result: "started" });
    const p = progress(verified, checked);
    return end("verifying", { model_dir: model, ...p.data }, told([], nextLine(next[0]!), `still runs in the background, ${p.words ? `${p.words}, ` : ""}${limitWords(p.data.limit_s)}`, verified.post === true), { next });
  }
  log.push({ step: "verify", result: "done" });
  const kept = keptVerify(verified, fitsHere);
  const verdict = kept.program;
  const back = record((await steps.line("rollback", kitDir, model, o.io)).data);
  const rollbackLine = typeof back.line === "string" ? back.line : null;
  // Each verdict on its own: the kit's program on this machine, RightNow's on the numbers sent, and whether they were.
  const verdicts = { verdict, server_verdict: kept.server, posted: kept.posted };
  // The kept verify could not compare, and the folder lacks files of the list: the files first, then a new verify.
  if (kept.program === "not_comparable" && short) {
    const verify = nextStep(["kit", "verify"], { name: "dir", value: resolve(kitDir) }, { model: MODEL_ASK, post: noSend ? undefined : true, detach: true });
    throw filesStop(`verify again with ${nextLine(verify, true)} and run this deploy again`);
  }
  if (!kept.ok) {
    // A verdict was measured, so the result stays ok (as no_gain does). Its exit, 3 (refused), ends a loop that runs the
    // same line again: the next call would read the same verdict. data.why is the closed reason, said in the first line.
    const missing = kept.missing.length > 0 ? { missing_loads: kept.missing } : {};
    return end("not_verified", { model_dir: model, ...verdicts, why: kept.why, ...missing, rollback_line: rollbackLine },
      // The program's own note is quoted as it wrote it (masked and cleaned, kit/run.ts), never read as an instruction.
      told([notVerifiedLine(kept), ...rows([["Your server", "keeps running as it is"], ["Roll back", rollbackLine], ["Its note", kept.why === "program" && kept.note ? `"${kept.note}"` : null]])], null), { exit: "refused" });
  }

  // 5. Ready: the line that starts the kit beside the running server, the switch, and the way back. Nothing runs.
  const serve = record((await steps.line("serve", kitDir, model, o.io)).data);
  const port = typeof serve.port === "number" ? serve.port : null;
  const health = typeof serve.health_url === "string" ? serve.health_url : null;
  const healthPath = typeof serve.health_path === "string" ? serve.health_path : health !== null ? pathOf(health) : null;
  const serveLine = typeof serve.line === "string" ? serve.line : null;
  // The model's folder whole: a folder given relative to this shell is the same folder to the engine, whose working
  // folder is the kit's, and to a person's shell that stands in another folder.
  const modelPath = isAbsolute(model) ? model : resolve(pathArg(model));
  // The kit needs every GPU of this machine (kit check's machine_gpus): it can never serve beside what serves there, so
  // its lines read as a switch. The person stops anything that serves there (their step, never the CLI's), then starts
  // the kit, and Roll back starts stock. A GPU count kit check did not read keeps the lines beside.
  const needs = record(checked.order).gpu_count;
  const swap = typeof checked.machine_gpus === "number" && typeof needs === "number" && needs >= checked.machine_gpus;
  // Numbers not sent yet (a verify run without --post, or one whose send failed): the one line that sends the kept
  // numbers, without measuring again, is next. The kit is ready all the same: the start reads this machine's verify, and
  // RightNow's verdict on the numbers once they are sent. The line names this model folder, so the send stays bound to
  // the weights checked here: once a verify of other weights is kept, it is refused. Under --no-send it is never a next
  // step: the person reads it, to send them later if they choose.
  const sendLine = kept.posted ? null : nextStep(["kit", "verify"], { name: "dir", value: resolve(kitDir) }, { model: modelPath, last: true, post: true });
  const send = noSend ? null : sendLine;
  const sendWords = [
    ...(send ? [`Its numbers were not sent to the run. Send them: ${nextLine(send)}`] : []),
    ...(sendLine && noSend ? [`To send its numbers later: ${nextLine(sendLine)}`] : []),
  ];
  // The kit deploy started from this folder still runs: the lines are what is left to do, never a second start, and the
  // port is the one it serves on. In a switch stock takes the port and the GPUs the kit holds, so Roll back stops the kit
  // first, in the same line. Beside their server, the way back is that server: traffic back to it, then the kit is stopped.
  const running = o.start === true ? null : startedHere(dir, o.id, system);
  if (running !== null) {
    const on = running.port ?? port;
    const at = on === port ? health : on !== null && healthPath !== null ? `http://127.0.0.1:${on}${healthPath}` : null;
    const stopIt = nextLine(stopLine(o.id, o.dir !== undefined ? dir : null));
    const rollBack = swap && rollbackLine !== null ? `${stopIt} && ${rollbackLine}` : stopIt;
    return end("ready", { model_dir: model, ...verdicts, why: null, serve_line: serveLine, started: running, port: on, kit_port: port, health_url: at, rollback_line: rollBack, switch: swap, lines: [
      { name: "move_traffic", line: null, theirs: true },
      { name: "stop_kit", line: stopIt, theirs: false },
      { name: "roll_back", line: rollBack, theirs: false },
    ] }, [
      `${marks().done} The kit deploy started runs on this machine${on !== null ? `, on port ${on}` : ""} (pid ${running.pid}). It was verified here.${kept.posted ? " Its numbers were sent to the run." : noSend ? " Nothing was sent." : ""}`,
      ...rows([
        ["Move traffic", `yours: when ${at ?? "it"} answers,`],
        ["", `point your traffic at ${on !== null ? `port ${on}` : "the kit"}`],
        ["Stop the kit", stopIt],
        ["Roll back", rollBack],
        ...(swap ? [["", `stops the kit, then starts ${stockOf(checked)} in this terminal`]] as [string, string][]
          : [["", "point your traffic back to your own server first"]] as [string, string][]),
      ]),
      ...sendWords,
      "Nothing new was started.",
    ].join("\n"), send ? { next: [send] } : {});
  }
  // The kit's own port taken here (by the person's server, most often): the start goes on the next free one, read by
  // the same check --start makes, so run as printed it starts. No free port near it: none is proposed, and the line
  // asks for one. A switch keeps the kit's own port: what holds it is most often the server the person stops first, and
  // their clients then keep their port. Its row says the port must be free too.
  let freePort: number | undefined = o.port;
  let noFree = false;
  let portHeld = false;
  if (o.start !== true && freePort === undefined && port !== null && !(await system.portFree(port))) {
    portHeld = true;
    for (let p = port + 1; !swap && p <= Math.min(port + PORT_SPAN, 65535); p++) {
      if (await system.portFree(p)) {
        freePort = p;
        break;
      }
    }
    noFree = !swap && freePort === undefined;
  }
  const startBeside = startLine(modelPath, noFree ? FREE_PORT_ASK : freePort);
  if (o.start === true) {
    // Part 2, typed --start --yes in the person's own shell: everything is checked again right before the start. The kit
    // starts from its own folder (the one a kit home names in use). Its record stays in the folder deploy was given,
    // where --stop reads it, whatever kit a later update makes the home name. The check, the kept verify and the engine
    // all read the model's whole folder.
    return startKit({
      id: o.id, kitDir: resolveKitDir(kitDir), recordDir: dir, stopDir: o.dir !== undefined ? dir : null, model: modelPath, port: o.port ?? null, io: o.io,
      serveLine, kitPort: port, healthPath, startLine: startBeside, inPlace: swap,
      ...await openKit(resolveKitDir(kitDir)).then((k) => ({ readyS: k.uk.serve.ready_s, ops: k.uk.ops }), () => ({ readyS: null })),
      // The build the order names, said only once the kit reads on (a stock kit has no loader line to read on).
      ...(made.engine !== "undefined" && made.engine_version !== "undefined" ? { build: `${made.engine} ${made.engine_version}` } : {}),
      gpus: { need: typeof record(checked.order).gpu_count === "number" ? record(checked.order).gpu_count as number : 1, again: next[0]!, allowUnread: o.allowUnread === true },
      recheck: async () => {
        const again = record((await steps.check(kitDir, modelPath)).data);
        const fit = record(again.fits);
        // The kept verify of this very model folder: one of other weights, or none, is no verified verify.
        let now: Record<string, unknown> = {};
        try {
          now = record((await steps.verifyLast(kitDir, modelPath, o.io)).data);
        } catch (e) {
          if (!(e instanceof CliError) || e.code !== "verify_not_run") throw e;
        }
        return {
          runId: typeof again.run_id === "string" ? again.run_id : null,
          gpuFits: fit.gpu === "true",
          verified: now.state !== "running" && again.model_matches !== "false" && typeof record(now.program).verdict === "string" && keptVerify(now, fit).ok,
          verifiedRunId: typeof now.run_id === "string" ? now.run_id : null,
        };
      },
    }, system);
  }
  // One port in every line: the start line, data.port (the port the person says yes to), the health address and where
  // traffic goes. data.kit_port keeps the kit's own. null when no free port was found: none is proposed.
  const effective = noFree ? null : freePort ?? port;
  const moved = effective !== port;
  const healthAt = !moved ? health : effective !== null && healthPath !== null ? `http://127.0.0.1:${effective}${healthPath}` : null;
  // Root on a host: --start starts nothing there, so the line given is the kit's walked serve line, in the person's own
  // terminal, with no --stop record: start_here, never start_beside. A moved port goes to the kit's serve program.
  const rootHost = system.isRoot() && !(system.inContainer?.() ?? false);
  const serveHere = `${shellQuote(selfBin())} kit serve ${shellQuote(resolveKitDir(kitDir))} --model ${shellQuote(modelPath)} --run${moved ? ` -- --port ${effective ?? FREE_PORT_ASK}` : ""}`;
  const askRows: [string, string][] = noFree && port !== null
    ? [["", `port ${port} is taken here, and so is every port up to ${Math.min(port + PORT_SPAN, 65535)}:`], ["", `put a free port in place of ${FREE_PORT_ASK}`]]
    : [];
  // The lines, by name: Start beside (the person runs it in their own terminal), Move traffic (theirs, never the CLI's)
  // and Roll back; as a switch, Stop serving (theirs) first and Start the kit. A row's second line has no key, so each
  // row stays within 80 columns: only a long folder in a line, or the health address, makes its own row run longer.
  const named = [
    ...(swap ? [{ name: "stop_serving", line: null, theirs: true }] : []),
    { name: rootHost ? "start_here" : swap ? "start_kit" : "start_beside", line: rootHost ? serveHere : startBeside, theirs: false },
    { name: "move_traffic", line: null, theirs: true },
    { name: "roll_back", line: rollbackLine, theirs: false },
  ];
  const portWords = effective !== null ? `port ${effective}` : noFree ? "the port you put in" : null;
  const takenWords = moved && effective !== null ? ` (port ${effective}: ${port} is taken here)` : "";
  return end("ready", { model_dir: model, ...verdicts, why: null, serve_line: serveLine, port: effective, kit_port: port, health_url: healthAt, rollback_line: rollbackLine, switch: swap, lines: named }, [
    `${marks().done} Kit verified on this machine.${kept.posted ? " Its numbers were sent to the run." : noSend ? " Nothing was sent." : ""}`,
    ...rows([
      ...(swap ? [["Stop serving", "yours: the kit needs every GPU here, so first stop"], ["", "anything that serves on them"]] as [string, string][] : []),
      ...(rootHost
        ? [["Start here", serveHere], ["", "runs as root on this machine: it starts the kit in this terminal, with no"],
          ["", `check again, no --stop record, on ${!moved ? "the kit's own address and port" : effective !== null ? `port ${effective} (${port} is taken here)` : "the port you put in"}`]] as [string, string][]
        : swap
          ? [["Start the kit", startBeside], ["", "runs in your own terminal, once those GPUs are free"],
            ...(portHeld && port !== null ? [["", `and port ${port} is free too`]] : [])] as [string, string][]
          : [["Start beside", startBeside], ["", `runs in your own terminal, and it never stops your server${takenWords}`]] as [string, string][]),
      ...askRows,
      ["Move traffic", `yours: when ${healthAt ?? "it"} answers,`],
      ["", `point your traffic at ${portWords ?? "the kit"}`],
      // The kit's own engine, as its order names it: never a fixed one.
      ["Roll back", rollbackLine],
      ["", `starts ${stockOf(checked)} in this terminal;`],
      ["", "it does not stop the kit: stop the kit first,"],
      ["", "then point your traffic back"],
    ]),
    ...sendWords,
    "Nothing was started.",
  ].join("\n"), send ? { next: [send] } : {});
}

/**
 * The kit's own engine without the kit, as the Roll back row names it: the engine its order names, with the build the
 * order gives, else the one the signed manifest's fit gives. "the stock engine" when kit check named no engine.
 */
function stockOf(checked: Record<string, unknown>): string {
  const order = record(checked.order);
  const fit = record(checked.made_for);
  const build = typeof order.engine_version === "string" ? order.engine_version : typeof fit.engine === "string" ? fit.engine : null;
  return typeof order.engine === "string" ? `stock ${order.engine}${build !== null ? ` ${build}` : ""}` : "the stock engine";
}

/** The path of a health address (http://127.0.0.1:PORT/PATH), or null when it is not one. */
function pathOf(url: string): string | null {
  try {
    const p = new URL(url).pathname;
    return p.startsWith("/") ? p : null;
  } catch {
    return null;
  }
}

/** not_verified's first line: what did not pass, by its closed why, and that nothing was started. */
function notVerifiedLine(k: ReturnType<typeof keptVerify>): string {
  const failed = marks().failed;
  if (k.why === "priced_load_missing") {
    const n = k.missing;
    return `${failed} Verify did not measure the load${n.length === 1 ? "" : "s"} the kit was priced on (${loadWords(n)} requests at once). Nothing was started.`;
  }
  if (k.why === "server_differs") return `${failed} RightNow read the numbers sent as ${k.server?.replace(/_/g, " ")}, not verified. Nothing was started.`;
  if (k.why === "gpu_differs") return `${failed} This machine's GPU is not read as the one the kit was made for, so its verify does not count here. Nothing was started.`;
  return `${failed} Verify did not pass on this machine: ${k.program?.replace(/_/g, " ") ?? "no verdict"}. Nothing was started.`;
}

export const DEPLOY_COMMAND: Command = {
  words: ["deploy"],
  summary: "Take a paid kit to ready to serve on this machine, as one command run again until it is ready: pull, check, warm, verify (in the background), then the line that starts it beside your running server, or in its place when the kit needs every GPU here (data.switch). When the verify it starts ends, it sends the numbers to the run. A machine that cannot serve the kit ends it with exit 8 (kit_os or kit_does_not_fit), and so do fewer free GPUs than the kit needs (needs_free_gpu: the person stops what serves on them). A verify that did not pass ends it with exit 3 (data.state not_verified). It never stops a server, and starts the kit only with --start --yes typed in your own shell. --on rightnow (deploy on RightNow GPUs) is coming soon.",
  params: [
    { name: "id", type: "string", positional: true, required: true, description: "The run id." },
    { name: "dir", type: "string", description: "Where the kit lives (default ~/rightnow/RUN)." },
    { name: "model", type: "string", description: "The model's local folder (default: the one kit check finds). The CLI never downloads weights." },
    { name: "gpu", type: "string", description: "The GPU type whose kit to deploy, one kit per GPU type (default: the run's best fit)." },
    { name: "on", type: "string", enum: [...ON_WORDS], description: "here (this machine, the default) or rightnow (RightNow GPUs, coming soon)." },
    { name: "start", type: "boolean", mcp: false, description: "Start the verified kit on 127.0.0.1 and its own port, after the kit is checked again: beside your running server, or in its place when the kit needs every GPU here and you stopped what serves on them. Only in your own shell, only with --yes typed with it, never as root. It never stops your server." },
    { name: "yes", type: "boolean", mcp: false, description: "Goes with --start: the person said yes to starting the kit. Neither flag implies the other." },
    { name: "port", type: "number", mcp: false, description: "With --start: the port to start the kit on, 1024 to 65535 (default: the kit's own). A taken port is refused." },
    { name: "no-send", type: "boolean", description: "Verify without sending the numbers to the run. The console then cannot read the kit as verified on your GPUs until they are sent (kit verify --last --post)." },
    { name: "stop", type: "boolean", mcp: false, description: "Stop the kit deploy started here, only when its pid, start time and command line still match. Never any other process." },
    ALLOW_UNREAD_PARAM,
  ],
  booleans: ["start", "yes", "stop", "no-send", ALLOW_UNREAD_PARAM.name],
  readOnly: false,
  changesMachine: true,
  async run(p: Parsed, io: Io): Promise<Result> {
    only(p, ["dir", "model", "on", "gpu", "start", "yes", "stop", "port", "no-send", ALLOW_UNREAD_PARAM.name]);
    const id = positional(p, 1, "run id");
    if (!ID.test(id)) throw usage("That is not a run id.", "Find it with: rightnow runs --json");
    const gpu = str(p, "gpu")?.toLowerCase();
    if (gpu !== undefined && !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
    return deploy({ id, dir: str(p, "dir"), model: str(p, "model"), on: str(p, "on"), ...(gpu !== undefined ? { gpu } : {}), io,
      start: bool(p, "start"), yes: bool(p, "yes"), stop: bool(p, "stop"), port: num(p, "port", 1024, 65535), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name), noSend: bool(p, "no-send") });
  },
};
