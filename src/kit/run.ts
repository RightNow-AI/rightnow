import { authed, current, type Session } from "../auth/session.ts";
import { installCommand } from "../api/client.ts";
import { CliError, tellPerson } from "../core/errors.ts";
import type { Command } from "../commands.ts";
import { bool, only, str, type Parsed } from "../core/args.ts";
import { existsSync } from "node:fs";
import { pathArg, positional } from "../core/files.ts";
import { fmt, nextLine, nextStep, selfBin, shellQuote, table, type Io, type Next, type Result } from "../core/output.ts";
import { doctor, type Report } from "../machine/doctor.ts";
import { WORDS } from "../verify/verdict.ts";
import { bodySha, buildVerify, readVerifyOut, VERDICTS, type LoadRow, type Side, type Verdict, type VerifyBody } from "../verify/report.ts";
import { KIT_KEYS } from "./keys.ts";
import { MANIFEST_FILE } from "./pull.ts";
import { basename, dirname, join, resolve } from "node:path";
import { HOME_FILE, readHome } from "./home.ts";
import { gpuGuard, hasVerifyOut, hfSnapshot, modelFolder, openKit, programArgv, programLimitS, requireLinux, resolveModel, runStep, verifyRunning, type LocalKit, type ModelFrom, type ProgramName, type StepRun } from "./local.ts";
import type { Manifest } from "./manifest.ts";
import type { UkKit } from "./uk.ts";

/**
 * The kit on this machine: `kit check`, `kit warm`, `kit serve`, `kit verify` and `kit rollback`. Each first checks the
 * kit folder again against its signed list (kit/local.ts), then runs only the kit's own program for that word
 * (kit/uk.ts). The CLI installs, measures and grades nothing itself.
 */

type State = "true" | "false" | "unknown";
export interface Fits { gpu: State; engine: State }
export type { Side };

/**
 * Does this machine match what the kit was made for? Shown, never a refusal: the kit's own steps decide. A machine that
 * is not Linux never fits, since a kit's programs run only there.
 */
export function fits(order: Manifest["order"], m: Report): Fits {
  const gpu: State = m.os !== "linux" ? "false" : !m.gpu ? "unknown" : m.gpu.vendor === order.gpu_vendor && m.gpu.name.toLowerCase() === order.gpu_name.toLowerCase() && m.gpu.count >= order.gpu_count ? "true" : "false";
  const engine: State = !m.engine ? "unknown" : m.engine.name === order.engine && m.engine.version === order.engine_version ? "true" : "false";
  return { gpu, engine };
}

function fitText(k: LocalKit, f: Fits, m: Report): string {
  const o = k.manifest.order;
  const made = `made for ${o.gpu_count}x ${o.gpu_name} with ${o.engine} ${o.engine_version}`;
  if (m.os !== "linux") return `It was ${made}. A kit runs only on Linux with the GPUs, so it cannot run on this machine.`;
  if (f.gpu === "true" && f.engine === "true") return `It fits this machine (${made}).`;
  if (f.gpu === "false" || f.engine === "false") return `It was ${made}. This machine differs (${f.gpu === "false" ? "GPU" : "engine"}), so its numbers here may not match ours.`;
  if (!m.gpu) return `It was ${made}. No GPU was read on this machine (nvidia-smi and rocm-smi gave nothing).`;
  return `It was ${made}. The engine on this machine could not be read.`;
}

export interface KitDeps {
  keys?: Readonly<Record<string, string>>;
  machine?: () => Report;
  session?: () => Promise<Session>;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  stopAfterMs?: number;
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
 * Run warm, serve or rollback. serve and rollback are the engine itself: in a terminal they run in the foreground until
 * the person stops them; under --json or MCP nothing runs and the exact line comes back, for the person's own process
 * manager (a tool call that never returns would hang the agent).
 */
type StepOptions = { model?: string; extra?: readonly string[]; io: Io; run?: boolean };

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
  if (name === "warm") gpuGuard(machine, kit.manifest.order.gpu_count, env, nextStep(["kit", "warm"], atDir(kit.dir), { model }));
  const f = fits(kit.manifest.order, machine);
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

export async function verifyCommand(dir: string, o: { model?: string; post: boolean; last: boolean }, io: Io, d: KitDeps = {}): Promise<Verified> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  if (!o.last) requireLinux(kit.manifest.run_id);
  const machine = (d.machine ?? doctor)();
  // Numbers measured where no GPU was read are shown, never sent: refused before hours of measuring, not after.
  if (o.post && !machine.gpu) {
    throw new CliError("no_gpu", "No GPU was read on this machine, so its numbers cannot be sent as a verify.", "machine", "Nothing was measured or sent. Run rightnow doctor --json on the machine with the GPUs. Without --post the numbers are shown and not sent.");
  }
  const model = o.last ? null : modelFolder(o.model, d.env ?? process.env, kit.uk.model);
  // verify runs the engine twice on this machine's GPUs: never on one in use.
  if (model !== null) gpuGuard(machine, kit.manifest.order.gpu_count, d.env ?? process.env, nextStep(["kit", "verify"], atDir(kit.dir), { model, post: o.post || undefined }));
  const ran = model === null ? null : await runStep(kit, "verify", { io, model, env: d.env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs });
  if (o.last) {
    // A kept result is read only when no verify of the kit runs (it may be writing it) and one was written. A kit that
    // serves meanwhile is no reason to wait: serve never writes the result.
    if (verifyRunning(kit)) {
      throw new CliError("kit_busy", "A verify of this kit is still running, so its result is not written yet.", "refused", `Read it again with --last when it ends. Its log: ${join(kit.dir, ".rightnow-verify.log")}`);
    }
    if (!hasVerifyOut(kit)) {
      const next = [verifyNext(kit.dir, knownModel(o.model, d.env ?? process.env, kit.uk.model)?.folder ?? null)];
      throw new CliError("verify_not_run", "No verify result is kept for this kit yet.", "not_found", `Nothing was sent. Run ${nextLine(next[0]!)} first, on a GPU that is not serving.`, { next });
    }
  }
  const m = readVerifyOut(kit);
  const body = buildVerify(kit, m, machine);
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
      throw new CliError(e.code, e.message, e.exit, first ? `${kept} ${first}` : kept, { next: [post], data: e.data });
    }
  }
  return { kit_dir: kit.dir, run_id: kit.manifest.run_id, ran, fits: fits(kit.manifest.order, machine), program: { verdict: m.verdict, why: m.why }, body, sha256: bodySha(body), posted: o.post, verdict, model_folder: model };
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
const VERIFY_FIRST = "Serve only after it says verified.";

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
  if (b.kit_files_differ > 0) lines.push(`${b.kit_files_differ} of the kit's files differ from what was shipped.`);
  if (b.weights && b.weights.state !== "same") lines.push(b.weights.state === "not_read" ? "The model's files were not read (pass --model)." : `${b.weights.differ} of the model's files are not the pinned revision's.`);
  if (rows.length) {
    lines.push("", table(["requests at once", "stock tok/s per user", "with the kit", "gain here", "gain we measured"], rows));
  }
  const where = b.machine ? `${b.machine.gpu_count}x ${b.machine.gpu_name}${b.machine.gpu_type ? ` (${b.machine.gpu_type})` : ""}, ${b.engine.name} ${b.engine.version}` : `this machine (its GPU was not read), ${b.engine.name} ${b.engine.version}`;
  lines.push("", `Measured on ${where}${b.started_utc ? `, from ${b.started_utc}` : ""}${b.seconds !== null ? `, ${Math.round(b.seconds)} s` : ""}.`);
  lines.push(`The kit's verify says: ${v.program.verdict.replace(/_/g, " ")}${v.program.why ? ` (${v.program.why})` : ""}.`);
  const post = next.find((n) => n.arguments.post === true);
  if (!v.posted) lines.push(`Nothing was sent. To send these numbers and only these (run with --json to read the exact body): ${post ? nextLine(post) : "run again with --post --last"}`);
  else lines.push(v.verdict && v.verdict !== "unknown" ? VERDICT_WORDS[v.verdict] : "Posted. The verdict is on the run's page.");
  const serve = next.find((n) => n.tool === "rightnow_kit_serve");
  if (serve) lines.push(`Serve it: ${nextLine(serve)}`);
  return lines.join("\n");
}

const DIR_PARAM = { name: "dir", type: "string" as const, positional: true, required: true, description: "The kit folder `rightnow kit pull` printed (kit-<id>), or the kit home that holds it (the kit in use, as `rightnow update` keeps it)." };
const MODEL_PARAM = { name: "model", type: "string" as const, description: "The folder with the model's weights (else MODEL from the environment). Read on this machine only, never sent." };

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

/** `kit serve` and `kit rollback`: the ready line under --json (and over MCP), else the engine in the foreground. */
export async function serverKit(name: "serve" | "rollback", dir: string, o: { model?: string; extra?: readonly string[]; io: Io }, d: KitDeps = {}): Promise<Result> {
  const r = await stepCommand(dir, name, { model: o.model, extra: o.extra, io: o.io }, d);
  if (!r.run) {
    const home = lineHome(r.dirArg, r.kit.dir);
    const extra = o.extra?.length ? ` -- ${o.extra.map(shellQuote).join(" ")}` : "";
    // The CLI's own line: it checks the kit (or the kit its home names) again at every start, then runs the engine.
    const line = `${shellQuote(selfBin())} kit ${name} ${shellQuote(home)} --model ${shellQuote(r.model)}${extra}`;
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

function serverWords(name: "serve" | "rollback"): Command {
  const what = name === "serve" ? "the engine with the kit (serve.sh)" : "the engine as it was before the kit (serve-stock.sh)";
  return {
    words: ["kit", name],
    summary: `Check the kit folder again, then run ${what} in the foreground until you stop it (Ctrl-C). Words after -- go to the engine. With --json (and over MCP) nothing runs: the exact line comes back for your own process manager.`,
    params: [DIR_PARAM, MODEL_PARAM],
    readOnly: false,
    changesMachine: true,
    async run(p: Parsed, io) {
      only(p, ["model"]);
      return serverKit(name, positional(p, 2, "kit folder"), { model: str(p, "model"), extra: p.rest, io });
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

function modelText(model: UkKit["model"], found: { folder: string; from: ModelFrom } | null, matches: State): string {
  if (!model) return "";
  const made = `Made for ${model.repo}${model.revision ? ` at revision ${model.revision}` : ""}.`;
  if (!found) return ` ${made} Pass --model <its local snapshot folder>.`;
  const where = ` Its weights: ${found.folder}${found.from === "hf_cache" ? " (the Hugging Face cache)" : ""}.`;
  return ` ${made}${where}${matches === "false" ? " That folder is another revision than the one the kit pins." : ""}`;
}

/** `kit check`: the folder against its signed list, and what the kit is and was made for. Runs nothing. */
export async function checkKit(dir: string, o: { model?: string } = {}, d: KitDeps = {}): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  const env = d.env ?? process.env;
  const m = (d.machine ?? doctor)();
  const f = fits(kit.manifest.order, m);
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
  const nextText = !next.length ? "" : u.warm ? `\n  Before traffic, once: ${nextLine(next[0]!)}` : `\n  Next, on a GPU that is not serving: ${nextLine(next[0]!)}. ${VERIFY_FIRST}`;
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
      fits: f,
      runs_here: m.os === "linux",
    },
    text: `Kit ${kit.manifest.kit_id} checked: ${fmt(kit.files)} files, all as signed. ${u.optimized ? `It carries our ops, sold at the ${u.grade} grade.` : "It is a stock kit (no gain was measured, so nothing of ours is in it)."} ${fitText(kit, f, m)}${modelText(u.model, found, matches)}${modelEnv === "not_a_folder" ? " MODEL in this environment is not a folder on this machine, so each step needs --model." : ""}${nextText}`,
    ...(next.length ? { next } : {}),
  };
}

/** `kit warm`: the kit's warm step, once before traffic. A kit with none runs nothing and says to verify it next. */
export async function warmKit(dir: string, o: { model?: string; io: Io }, d: KitDeps = {}): Promise<Result> {
  const kit = await openKit(dir, d.keys ?? KIT_KEYS);
  requireLinux(kit.manifest.run_id);
  const base = { kit_dir: kit.dir, run_id: kit.manifest.run_id };
  if (!kit.uk.warm) {
    const next = [verifyNext(kit.dir, knownModel(o.model, d.env ?? process.env, kit.uk.model)?.folder ?? null)];
    return {
      command: "kit warm",
      data: { ...base, warmed: false, reason: "no_warm_step", step: null },
      text: `This kit has no warm step, so nothing ran. Next, on a GPU that is not serving: ${nextLine(next[0]!)}. ${VERIFY_FIRST}`,
      next,
    };
  }
  const r = await stepOn(kit, dir, "warm", { model: o.model, io: o.io }, d);
  const next = [verifyNext(kit.dir, r.model)];
  return {
    command: "kit warm",
    data: { ...base, warmed: true, reason: null, step: r.run },
    text: `Warmed in ${r.run!.seconds} s. Next, on a GPU that is not serving: ${nextLine(next[0]!)}. ${VERIFY_FIRST}`,
    next,
  };
}

/** `kit verify`: the kit's verify program, or its kept result with --last; posts only with --post. */
export async function verifyKit(dir: string, o: { model?: string; post: boolean; last: boolean }, io: Io, d: KitDeps = {}): Promise<Result> {
  const v = await verifyCommand(dir, o, io, d);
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
    params: [DIR_PARAM, MODEL_PARAM],
    readOnly: false,
    changesMachine: true,
    async run(p, io) {
      only(p, ["model"]);
      return warmKit(positional(p, 2, "kit folder"), { model: str(p, "model"), io });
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
      { name: "last", type: "boolean", description: "Use the verify program's last result, kept on this machine, instead of measuring again." },
    ],
    booleans: ["post", "last"],
    readOnly: false,
    changesMachine: true,
    async run(p, io) {
      only(p, ["model", "post", "last"]);
      return verifyKit(positional(p, 2, "kit folder"), { model: str(p, "model"), post: bool(p, "post"), last: bool(p, "last") }, io);
    },
  },
  serverWords("rollback"),
];
