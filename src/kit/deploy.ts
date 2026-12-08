import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { bool, num, only, str, type Parsed } from "../core/args.ts";
import { kitPayHint } from "../api/client.ts";
import { CliError, usage } from "../core/errors.ts";
import { pay, runUntilDone } from "../core/human.ts";
import { homeFolder, pathArg, positional } from "../core/files.ts";
import { nextLine, nextStep, shellQuote, type Io, type Next, type Result } from "../core/output.ts";
import { marks, rows } from "../core/style.ts";
import type { Command } from "../commands.ts";
import { homeKit, readHome, resolveKitDir } from "./home.ts";
import { onLinuxHint, requireLinux, unreadHint } from "./local.ts";
import { ID } from "./manifest.ts";
import { MANIFEST_FILE } from "./pull.ts";
import { ALLOW_UNREAD_PARAM, checkKit, serverKit, verifyKit, warmKit } from "./run.ts";
import { REAL_SYSTEM, startKit, stopKit, type StartSystem } from "./deploy-start.ts";

/**
 * `rightnow deploy RUN`: one deploy command, for a kit on the buyer's own GPUs. It takes
 * the kit from paid to ready to serve in the order the guide gives (pull, check, warm, verify) and stops at the first
 * step that needs a person or time: each call picks up where the last one stopped, so an agent runs the same line again.
 * A machine that can never serve the kit ends that loop with exit 8: kit_os off Linux, before anything is pulled, and
 * kit_does_not_fit after the check when the GPU or the engine differs. A verify that did not pass ends it with exit 3.
 * Verify runs detached (it can take hours) and is read again on the next call. It never starts serving and never stops
 * a server: at the end it gives the line that starts the kit beside the running server on its own port, the line that
 * goes back, and how to move traffic. Starting the kit itself comes later, after its own review.
 */

export type DeployState = "verifying" | "needs_model" | "does_not_fit" | "not_verified" | "ready";
type StepResult = "done" | "skipped" | "started";

/** Each step is the kit command's own code; tests stand in for them. */
export interface DeploySteps {
  pull(id: string, dir: string, io: Io, gpu?: string): Promise<Result>;
  check(dir: string, model: string | undefined): Promise<Result>;
  warm(dir: string, model: string, io: Io, allowUnread?: boolean): Promise<Result>;
  verifyLast(dir: string, model: string, io: Io): Promise<Result>;
  verifyStart(dir: string, model: string, io: Io, allowUnread?: boolean): Promise<Result>;
  line(name: "serve" | "rollback", dir: string, model: string, io: Io): Promise<Result>;
}

async function pullWithCommand(id: string, dir: string, io: Io, gpu?: string): Promise<Result> {
  const { find } = await import("../commands.ts");
  const { parse } = await import("../core/args.ts");
  return find(["kit", "pull"])!.cmd.run(parse(["kit", "pull", id, "--dir", dir, ...(gpu !== undefined ? ["--gpu", gpu] : [])]), io);
}

const REAL: DeploySteps = {
  pull: pullWithCommand,
  check: (dir, model) => checkKit(dir, { model }),
  warm: (dir, model, io, allowUnread) => warmKit(dir, { model, io, allowUnread }),
  verifyLast: (dir, model, io) => verifyKit(dir, { model, post: false, last: true }, io),
  // The verify deploy starts sends its numbers to the run itself when it ends (the yes to verify covers sending them),
  // so the console reads "Verified on your GPUs" with no other command. It is sent once: --last reads posted after it.
  verifyStart: (dir, model, io, allowUnread) => verifyKit(dir, { model, post: true, last: false, detach: true, allowUnread }, io),
  line: (name, dir, model, io) => serverKit(name, dir, { model, io: { ...io, json: true } }),
};

const ON_WORDS = ["here", "rightnow"] as const;

/** Where a person's next line asks for the model's folder. */
const MODEL_ASK = "<model folder>";

/** The line that picks the deploy up again, with the flags this call was given. */
const again = (id: string, dir: string | undefined, model: string | undefined, gpu: string | undefined): Next =>
  nextStep(["deploy"], { name: "id", value: id }, { ...(dir ? { dir } : {}), ...(model ? { model } : {}), ...(gpu ? { gpu } : {}) });

/** kit_os's sentence: deploy's steps run on the Linux machine with the GPUs, and nowhere else. */
const LINUX_ONLY = "A kit runs only on Linux, on the machine with the GPUs.";

/**
 * kit_does_not_fit, after the check: the GPU or the engine differs from the one the kit was made for, so running the same
 * line again here changes nothing. The message says what it was made for. The hint says, by cause, where to run it (a
 * machine with that GPU) or what to install first (that engine build). error.data keeps what the result said before.
 * The GPU's line names no --gpu: the pull serves the run's one kit whatever type --gpu names (it only checks that the run
 * made a kit for it), so another type given here would bring back the same kit.
 */
function doesNotFit(checked: Record<string, unknown>, fit: Record<string, unknown>, o: { id: string; kitDir: string; same: string }, data: Record<string, unknown>): CliError {
  const order = record(checked.order);
  const known = typeof order.gpu_name === "string" && typeof order.gpu_count === "number" && typeof order.engine === "string" && typeof order.engine_version === "string";
  const gpu = known ? `${order.gpu_count}x ${order.gpu_name}` : null;
  const engine = known ? `${order.engine} ${order.engine_version}` : null;
  const which = `rightnow kit check ${shellQuote(o.kitDir)} --json says which`;
  // One line within 80 columns as a terminal prints it (its mark and a space first): what the kit was made for, else
  // only that it does not fit. Deploy's own words, "Nothing was started.", lead the hint.
  const madeFor = known ? `The kit was made for ${gpu} with ${engine}.` : null;
  const message = madeFor !== null && madeFor.length <= MESSAGE_WIDTH ? madeFor : "The kit does not fit this machine.";
  const hint = fit.gpu === "false"
    ? `Nothing was started. This machine's GPU is not the one the kit was made for, so running it again here changes nothing. Run rightnow deploy ${o.id} --json on a Linux machine with ${gpu ?? `the GPU it was made for (${which})`}.`
    : `Nothing was started. This machine's engine is not the one the kit was made for. Install ${engine ?? `the engine build it was made for (${which})`} on this machine, then run the same line again: ${o.same}`;
  return new CliError("kit_does_not_fit", message, "machine", hint, { data: { state: "does_not_fit", ...data, fits: fit, made_for: checked.made_for ?? null } });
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
  const hint = kitPayHint(e.code, id, { opensUtc, clearing: lock === undefined || lock === "clearing", again: nextLine(same, true) });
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
function stepLines(log: readonly { step: string; result: StepResult }[], pulled: Record<string, unknown>, checked: Record<string, unknown>, verify: string | null): string[] {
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
    if (s.step === "verify" && s.result === "started" && verify) list.push([m.going, "Verify", verify]);
  }
  const keyed = rows(list.map(([, k, v]) => [k, v] as const), "");
  return keyed.map((line, i) => `${list[i]![0]} ${line}`);
}

/** The verify's time limit as a person reads it, from kit check's data: "up to N min", or hours when it is not known. */
const verifyLimit = (checked: Record<string, unknown>): string =>
  typeof checked.verify_limit_s === "number" ? `up to ${Math.max(1, Math.round(checked.verify_limit_s / 60))} min` : "it can take hours";

export async function deploy(o: { id: string; dir?: string; model?: string; on?: string; gpu?: string; io: Io; start?: boolean; yes?: boolean; stop?: boolean; port?: number; allowUnread?: boolean },
  steps: DeploySteps = REAL, system: StartSystem = REAL_SYSTEM): Promise<Result> {
  if (o.on !== undefined && !(ON_WORDS as readonly string[]).includes(o.on)) throw usage("--on takes here or rightnow.");
  if (o.on === "rightnow") throw new CliError("not_open_yet", "Deploy on RightNow GPUs is not open yet.", "usage", `Today: rightnow deploy ${o.id} deploys on this machine.`);
  // --start and --yes are typed together, after the person said yes: neither implies the other, and nothing sets them.
  if (o.start === true && o.yes !== true) throw usage("--start needs --yes typed with it, after the person said yes to starting the kit beside their server.");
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
  const next = [again(o.id, o.dir, o.model, o.gpu)];
  const end = (state: DeployState, data: Record<string, unknown>, text: string, more: Partial<Result> = {}): Result => ({
    command: "deploy",
    data: { state, run: o.id, kit_dir: dir, steps: log, ...data },
    text,
    ...more,
  });

  // 1. Pull, unless the folder already opens to this run's kit. A kit not bought yet, or a payment_not_cleared (the kit's
  // second payment), comes back with its human block, since that step is the person's, and names this same deploy line.
  // With --gpu the folder is pulled into all the same: the pull checks that the run made a kit for that GPU type
  // (kit_not_offered), and answers at once when the kit is already there, which is no step of its own. --start never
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
      `Nothing was started. Give another folder with --dir, or leave it out: ${nextLine(again(o.id, undefined, o.model, o.gpu), true)}`,
      { data: { run: o.id, kit_dir: dir, kit_run: typeof checked.run_id === "string" ? checked.run_id : null } });
  }
  // The line that starts the kit, as the person types it in their own terminal: the folder, the model and the GPU type
  // this call was given or found, so run as printed it starts the very kit that was verified. The folder is the kit's own
  // when the pull put it beside another kit (another run's home, or a home that names an older kit in use), so the start
  // opens it at once and asks RightNow nothing. Paths are whole: the person's shell may stand in another folder.
  const startDir = resolve(kitDir) !== dir ? resolve(kitDir) : o.dir !== undefined ? dir : undefined;
  const startLine = (model: string): string => nextLine(nextStep(["deploy"], { name: "id", value: o.id }, {
    ...(startDir !== undefined ? { dir: startDir } : {}), model, ...(o.gpu !== undefined ? { gpu: o.gpu } : {}), start: true, yes: true,
    ...(o.port !== undefined ? { port: String(o.port) } : {}),
  }));
  // In a terminal: the steps this call took, then what comes next. The next line a person reads is worked out here, for
  // them alone: data.next stays as it is.
  const m = marks();
  const told = (head: string[], nextText: string | null, verify: string | null = null): string =>
    [...stepLines(log, pulled, checked, verify), ...head, ...(nextText ? [`Next: ${nextText}`] : [])].join("\n");
  // A kit that can never run here ends the loop with exit 8: running the same line again changes nothing.
  const fitsHere = record(checked.fits);
  if (checked.runs_here === false) throw new CliError("kit_os", LINUX_ONLY, "machine", onLinuxHint(there, "Nothing was started."));
  if (fitsHere.gpu === "false" || fitsHere.engine === "false") {
    throw doesNotFit(checked, fitsHere, { id: o.id, kitDir, same: nextLine(next[0]!, true) }, { run: o.id, kit_dir: dir, steps: log });
  }
  const model = o.model ?? (typeof checked.model_folder === "string" ? checked.model_folder : null);
  if (model === null) {
    // An agent can pass --model itself, so this is not a step only a person takes: the neutral mark, never the yellow one.
    // A person who typed --start --yes reads the same start line back, with the model's folder to fill in.
    const ask = o.start === true ? startLine(MODEL_ASK) : nextLine(again(o.id, o.dir, MODEL_ASK, o.gpu));
    return end("needs_model", {}, told([`${m.going} Give the model's local folder. The CLI never downloads weights.`], ask), { next });
  }

  // 3 and 4. Verify, read first: a verify already running or ended is never started twice.
  let verified: Record<string, unknown>;
  try {
    verified = record((await steps.verifyLast(kitDir, model, o.io)).data);
  } catch (e) {
    if (!(e instanceof CliError) || e.code !== "verify_not_run") throw e;
    try {
      if (checked.warm) {
        await steps.warm(kitDir, model, o.io, o.allowUnread);
        log.push({ step: "warm", result: "done" });
      } else {
        log.push({ step: "warm", result: "skipped" });
      }
      await steps.verifyStart(kitDir, model, o.io, o.allowUnread);
    } catch (e) {
      throw unreadAgain(e, next[0]!);
    }
    log.push({ step: "verify", result: "started" });
    return end("verifying", { model_dir: model }, told([], nextLine(next[0]!), `started in the background, ${verifyLimit(checked)}`), { next });
  }
  if (verified.state === "running") {
    log.push({ step: "verify", result: "started" });
    return end("verifying", { model_dir: model }, told([], nextLine(next[0]!), `still runs in the background, ${verifyLimit(checked)}`), { next });
  }
  log.push({ step: "verify", result: "done" });
  const verdict = typeof record(verified.program).verdict === "string" ? (record(verified.program).verdict as string) : null;
  const back = record((await steps.line("rollback", kitDir, model, o.io)).data);
  const rollbackLine = typeof back.line === "string" ? back.line : null;
  if (verdict !== "verified") {
    // A verdict was measured, so the result stays ok (as no_gain does). Its exit, 3 (refused), ends a loop that runs the
    // same line again: the next call would read the same verdict.
    return end("not_verified", { model_dir: model, verdict, rollback_line: rollbackLine },
      told([`${m.failed} Verify did not pass on this machine: ${verdict?.replace(/_/g, " ") ?? "no verdict"}. Nothing was started.`,
        ...rows([["Your server", "keeps running as it is"], ["Roll back", rollbackLine]])], null), { exit: "refused" });
  }

  // 5. Ready: the line that starts the kit beside the running server, the switch, and the way back. Nothing runs.
  const serve = record((await steps.line("serve", kitDir, model, o.io)).data);
  const port = typeof serve.port === "number" ? serve.port : null;
  const health = typeof serve.health_url === "string" ? serve.health_url : null;
  const serveLine = typeof serve.line === "string" ? serve.line : null;
  const startBeside = startLine(isAbsolute(model) ? model : resolve(pathArg(model)));
  if (o.start === true) {
    // Part 2, typed --start --yes in the person's own shell: everything is checked again right before the start. The kit
    // starts from its own folder (the one a kit home names in use). Its record stays in the folder deploy was given,
    // where --stop reads it, whatever kit a later update makes the home name.
    return startKit({
      id: o.id, kitDir: resolveKitDir(kitDir), recordDir: dir, stopDir: o.dir !== undefined ? dir : null, model, port: o.port ?? null, io: o.io,
      serveLine, kitPort: port, startLine: startBeside,
      recheck: async () => {
        const again = record((await steps.check(kitDir, model)).data);
        const fit = record(again.fits);
        const kept = record((await steps.verifyLast(kitDir, model, o.io)).data);
        return {
          runId: typeof again.run_id === "string" ? again.run_id : null,
          gpuFits: fit.gpu === "true",
          verified: record(kept.program).verdict === "verified",
          verifiedRunId: typeof kept.run_id === "string" ? kept.run_id : null,
        };
      },
    }, system);
  }
  // The three lines, by name: Start beside (the person runs it in their own terminal), Move traffic (theirs, never
  // the CLI's) and Roll back. A row's second line has no key, so each row stays within 80 columns: only a long folder in
  // a line, or the health address, makes its own row run longer.
  const posted = verified.posted === true;
  const named = [
    { name: "start_beside", line: startBeside, theirs: false },
    { name: "move_traffic", line: null, theirs: true },
    { name: "roll_back", line: rollbackLine, theirs: false },
  ];
  return end("ready", { model_dir: model, verdict, posted, serve_line: serveLine, port, health_url: health, rollback_line: rollbackLine, lines: named }, [
    `${marks().done} Kit verified on this machine.${posted ? " Its numbers were sent to the run." : ""}`,
    ...rows([
      ["Start beside", startBeside],
      ["", "runs in your own terminal, and it never stops your server"],
      ["Move traffic", `yours: when ${health ?? "it"} answers,`],
      ["", `point your traffic at ${port !== null ? `port ${port}` : "the kit"}`],
      ["Roll back", rollbackLine],
    ]),
    "Nothing was started.",
  ].join("\n"));
}

export const DEPLOY_COMMAND: Command = {
  words: ["deploy"],
  summary: "Take a paid kit to ready to serve on this machine, as one command run again until it is ready: pull, check, warm, verify (in the background), then the line that starts it beside your running server. A machine that cannot serve the kit ends it with exit 8 (kit_os or kit_does_not_fit), and a verify that did not pass with exit 3 (data.state not_verified). It never stops a server, and starts the kit only with --start --yes typed in your own shell. --on rightnow (deploy on RightNow GPUs) is not open yet.",
  params: [
    { name: "id", type: "string", positional: true, required: true, description: "The run id." },
    { name: "dir", type: "string", description: "Where the kit lives (default ~/rightnow/RUN)." },
    { name: "model", type: "string", description: "The model's local folder (default: the one kit check finds). The CLI never downloads weights." },
    { name: "gpu", type: "string", description: "The GPU type whose kit to deploy, one kit per GPU type (default: the run's best fit)." },
    { name: "on", type: "string", enum: [...ON_WORDS], description: "here (this machine, the default) or rightnow (RightNow GPUs, not open yet)." },
    { name: "start", type: "boolean", mcp: false, description: "Start the verified kit beside your running server, on 127.0.0.1 and its own port, after the kit is checked again. Only in your own shell, only with --yes typed with it, never as root. It never stops your server." },
    { name: "yes", type: "boolean", mcp: false, description: "Goes with --start: the person said yes to starting the kit. Neither flag implies the other." },
    { name: "port", type: "number", mcp: false, description: "With --start: the port to start the kit on, 1024 to 65535 (default: the kit's own). A taken port is refused." },
    { name: "stop", type: "boolean", mcp: false, description: "Stop the kit deploy started here, only when its pid, start time and command line still match. Never any other process." },
    ALLOW_UNREAD_PARAM,
  ],
  booleans: ["start", "yes", "stop", ALLOW_UNREAD_PARAM.name],
  readOnly: false,
  changesMachine: true,
  async run(p: Parsed, io: Io): Promise<Result> {
    only(p, ["dir", "model", "on", "gpu", "start", "yes", "stop", "port", ALLOW_UNREAD_PARAM.name]);
    const id = positional(p, 1, "run id");
    if (!ID.test(id)) throw usage("That is not a run id.", "Find it with: rightnow runs --json");
    const gpu = str(p, "gpu")?.toLowerCase();
    if (gpu !== undefined && !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(gpu)) throw usage("--gpu takes a GPU type as RightNow names it, such as b200.");
    return deploy({ id, dir: str(p, "dir"), model: str(p, "model"), on: str(p, "on"), ...(gpu !== undefined ? { gpu } : {}), io,
      start: bool(p, "start"), yes: bool(p, "yes"), stop: bool(p, "stop"), port: num(p, "port", 1024, 65535), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name) });
  },
};
