import { basename, join, resolve } from "node:path";
import { authed, clean, current, type Session } from "../auth/session.ts";
import type { Command } from "../commands.ts";
import { bool, only, str } from "../core/args.ts";
import { CliError, runPage, usage } from "../core/errors.ts";
import { pathArg, positional } from "../core/files.ts";
import { pay, runWait } from "../core/human.ts";
import { nextLine, nextStep, selfBin, shellQuote, type Human, type Io, type Next } from "../core/output.ts";
import { doctor } from "../machine/doctor.ts";
import { homeKit, locate, writeHome, type Home } from "./home.ts";
import { KIT_KEYS } from "./keys.ts";
import { gpuGuard, modelFolder, openKit, requireLinux, runStep, type LocalKit } from "./local.ts";
import { ID } from "./manifest.ts";
import { downloadEvents, pullKit } from "./pull.ts";
import { ALLOW_UNREAD_PARAM, fits, verifyCommand, type KitDeps, type Verified } from "./run.ts";

/**
 * `rightnow update`: one command takes the newest kit of the run being served. It downloads it beside the kit in use,
 * checks it against its signed list and this machine, warms it, runs its verify on this machine, and only then switches
 * the kit home (kit/home.ts) to it, keeping the kit before it for `--back`. Anything short of a verified kit switches
 * nothing. The engine itself is never stopped or started here: the switch takes effect at its next start, which the
 * person's own process manager does.
 */

const KIT_STATES = ["locked", "payment_pending", "ready"] as const;
const REASONS = ["first", "model_revision", "engine_version", "gpu", "kernels"] as const;
type Reason = (typeof REASONS)[number] | "unknown";

const REASON_WORDS: Record<Reason, string> = {
  first: "the run's first kit",
  model_revision: "made for a new revision of the model",
  engine_version: "made for a new engine version",
  gpu: "made for another GPU type",
  kernels: "faster kernels, same model and engine",
  unknown: "a newer kit",
};

export interface NewestKit {
  kit_id: string;
  state: (typeof KIT_STATES)[number] | "unknown";
  reason: Reason;
  created_utc: string | null;
  /** The new kit's measured gain at its headline load, as a ratio (1.12 = 12% faster), when the server gives it. */
  gain: number | null;
}

/** The run's newest kit as the server lists it (contracts/cli-api.md, GET /optimizations/{id} `kit`), or null. */
export function newestKit(v: unknown): NewestKit | null {
  if (!v || typeof v !== "object") return null;
  const k = v as Record<string, unknown>;
  if (typeof k.kit_id !== "string" || !ID.test(k.kit_id)) return null;
  const state = KIT_STATES.includes(k.state as never) ? (k.state as NewestKit["state"]) : "unknown";
  const reason = REASONS.includes(k.reason as never) ? (k.reason as Reason) : "unknown";
  const gain = typeof k.gain === "number" && Number.isFinite(k.gain) && k.gain > 0 && k.gain < 100 ? k.gain : null;
  return { kit_id: k.kit_id, state, reason, created_utc: typeof k.created_utc === "string" ? clean(k.created_utc, 24) : null, gain };
}

export type UpdateState = "up_to_date" | "available" | "switched" | "switched_back";

export interface Updated {
  state: UpdateState;
  run_id: string;
  home: string;
  /** The kit in use after this command. */
  current: { kit_id: string; dir: string };
  previous: { kit_id: string; dir: string } | null;
  newest: NewestKit | null;
  verify: { verdict: Verified["program"]["verdict"]; posted: boolean; server: Verified["verdict"] } | null;
  /**
   * switched only: the new kit's warm step. "warmed", "no_warm_step", or "skipped_gpu_busy" (under --no-verify a GPU it
   * would run on was in use, so no engine was started beside the one serving).
   */
  warm?: "warmed" | "no_warm_step" | "skipped_gpu_busy";
  /**
   * The line for the person's process manager: it serves whatever the kit home names once there is a home file, else
   * the kit in use. It carries --model when the model's folder is known.
   */
  serve: string[];
  /** Set when the serve line has no --model: the environment names the process manager must set (MODEL). */
  serve_env?: string[];
  /** available only: whether the newer kit can be taken now (it is paid). */
  ready_to_take?: boolean;
  /** available and not ready to take: the run's page, where it is bought. */
  run_page?: string;
}

export interface UpdateOptions {
  model?: string;
  check: boolean;
  back: boolean;
  verify: boolean;
  post: boolean;
  /** Warm and verify start even when the GPUs' use could not be read (--allow-unread-gpus). */
  allowUnread?: boolean;
}

const q = shellQuote;
/** The serve line, as argv: this CLI's own binary, the folder, and the model's folder when it is known. */
const serveLine = (dir: string, model: string | undefined) => [selfBin(), "kit", "serve", dir, ...(model ? ["--model", model] : [])];
const ref = (k: LocalKit) => ({ kit_id: k.manifest.kit_id, dir: k.dir });

function homeFor(file: Home | null, run: string): void {
  if (file && file.run_id !== run) throw new CliError("kit_home_invalid", "The kit home file belongs to another run than the kit in use.", "refused", "Give the kit folder you serve (kit-<id>).");
}

export async function updateKit(dir: string, o: UpdateOptions, io: Io, d: KitDeps = {}): Promise<Updated> {
  const keys = d.keys ?? KIT_KEYS;
  const env = d.env ?? process.env;
  const loc = locate(dir);
  const rawModel = o.model ?? env.MODEL;
  const model = rawModel ? resolve(pathArg(rawModel)) : undefined;
  // A serve line names the kit home only once a home file is there to read; until then, the kit in use.
  const serve = (named: string) => ({ serve: serveLine(named, model), ...(model ? {} : { serve_env: ["MODEL"] }) });
  const cur = await openKit(loc.current, keys);
  const run = cur.manifest.run_id;
  homeFor(loc.file, run);

  if (o.back) {
    if (!loc.file?.previous) throw new CliError("no_previous_kit", "There is no kit from before the last update to go back to.", "refused", "`rightnow update --back` undoes one update, once.");
    const prev = await openKit(homeKit(loc.home, loc.file.previous), keys);
    if (prev.manifest.run_id !== run) throw new CliError("kit_home_invalid", "The previous kit belongs to another run.", "refused");
    writeHome(loc.home, { run_id: run, current: basename(prev.dir), previous: basename(cur.dir) });
    return { state: "switched_back", run_id: run, home: loc.home, current: ref(prev), previous: ref(cur), newest: null, verify: null, ...serve(loc.home) };
  }

  const session: Session = await (d.session ?? current)();
  const r = await authed<Record<string, unknown>>(session, { method: "GET", path: `/optimizations/${run}` });
  const newest = newestKit(r.body?.kit);
  if (!newest) throw new CliError("server", "The server did not say which kit of this run is the newest.", "network", "Run `rightnow update` again later.");
  const base = { run_id: run, home: loc.home, newest, verify: null, ...serve(loc.file ? loc.home : cur.dir) };
  const before = loc.file?.previous ? { kit_id: loc.file.previous.slice(4), dir: join(loc.home, loc.file.previous) } : null;

  if (newest.kit_id === cur.manifest.kit_id) {
    // Set the home up once, so `kit serve <home>` works before the first update too.
    if (!o.check && !loc.file) {
      writeHome(loc.home, { run_id: run, current: basename(cur.dir), previous: null });
      return { ...base, ...serve(loc.home), state: "up_to_date", current: ref(cur), previous: before };
    }
    return { ...base, state: "up_to_date", current: ref(cur), previous: before };
  }
  if (o.check) {
    const ready = newest.state === "ready";
    return { ...base, state: "available", current: ref(cur), previous: null, ready_to_take: ready, ...(ready ? {} : { run_page: runPage(run) }) };
  }
  if (newest.state !== "ready") {
    throw new CliError("kit_not_paid", `A newer kit of this run is built (${REASON_WORDS[newest.reason]}). It opens once it is paid${newest.state === "payment_pending" ? " and the payment has cleared" : ""}.`, "payment", `Nothing was changed here. Buy it on the run's page (${runPage(run)}), then run rightnow update again.`, { data: { run_page: runPage(run) }, human: pay(run), next: [runWait(run)] });
  }

  // The new kit is warmed and verified here, and served here after: on a machine that is not Linux nothing is pulled.
  const machine = (d.machine ?? doctor)();
  requireLinux(run, machine.os);

  const pulled = await pullKit({ session, id: run, dir: loc.home, keys, signal: io.signal, progress: downloadEvents(io) });
  if (pulled.kit_id !== newest.kit_id) throw new CliError("kit_not_newest", "The server sent another kit than the newest one it listed.", "network", "Nothing was switched. Run `rightnow update` again.");
  const next = await openKit(pulled.kit_dir, keys);
  const o2 = next.manifest.order;
  const f = fits(o2, machine, next.uk.fit.gpu);
  if (f.gpu === "false" || f.engine === "false") {
    const what = f.gpu === "false" ? "GPU" : "engine";
    throw new CliError("kit_does_not_fit", `The new kit is made for ${o2.gpu_count}x ${o2.gpu_name} with ${o2.engine} ${o2.engine_version}. This machine's ${what} differs.`, "machine", `Nothing was switched. The new kit is in ${next.dir}; make this machine's ${what} match, then run \`rightnow update\` again.`);
  }

  // Warm and verify start an engine beside the one serving: only on GPUs that are not in use. The new kit is already
  // downloaded here (the guard needs its GPU count), and a run again finds it in place. Under --no-verify, GPUs in use
  // skip the warm and the kit is still taken: serving is never stopped for it, and no engine starts beside it. GPUs whose
  // use could not be read may be serving unseen: refused (gpu_unread) with or without --no-verify, unless the person
  // passed --allow-unread-gpus.
  let warm: NonNullable<Updated["warm"]> = next.uk.warm ? "warmed" : "no_warm_step";
  if (next.uk.warm || o.verify) {
    const again = nextStep(["update"], { name: "dir", value: resolve(pathArg(dir)) }, { model: model ?? "<model folder>", "no-verify": o.verify ? undefined : true, post: o.post || undefined });
    try {
      gpuGuard(machine, o2.gpu_count, env, again, o.allowUnread);
    } catch (e) {
      if (o.verify || !(e instanceof CliError) || e.code !== "gpu_busy") throw e;
      warm = "skipped_gpu_busy";
    }
  }
  if (warm === "warmed") {
    if (!io.json) io.err("Warming the new kit (once, before traffic)...");
    await runStep(next, "warm", { io, model: modelFolder(o.model, env, next.uk.model), env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs });
  }
  let v: Verified | null = null;
  if (o.verify) {
    if (!io.json) io.err("Verifying the new kit on this machine (stock, then the kit)...");
    v = await verifyCommand(next.dir, { model: o.model, post: o.post, last: false, allowUnread: o.allowUnread }, io, d);
    if (v.program.verdict !== "verified") {
      throw new CliError("update_not_verified", `The new kit did not pass its verify on this machine (${v.program.verdict.replace(/_/g, " ")}). Nothing was switched: the kit in use stays.`, "failed", `Its numbers: rightnow kit verify ${q(next.dir)} --last`);
    }
  }
  writeHome(loc.home, { run_id: run, current: basename(next.dir), previous: basename(cur.dir) });
  return {
    ...base,
    ...serve(loc.home),
    state: "switched",
    current: ref(next),
    previous: ref(cur),
    verify: v ? { verdict: v.program.verdict, posted: v.posted, server: v.verdict } : null,
    warm,
  };
}

function gainWords(g: number | null): string {
  if (g === null) return "";
  const p = Math.round((g - 1) * 1000) / 10;
  return p > 0 ? `, measured ${p}% faster than stock on our GPU` : "";
}

/** What to run next: take a newer kit that is ready, from the folder the serve line names, with the model when known. */
/** A newer kit that is built but not paid: the person buys it on the run's page, then the agent waits on the run. */
export function updateHuman(u: Updated): Human | undefined {
  return u.state === "available" && u.ready_to_take === false ? pay(u.run_id) : undefined;
}

export function updateNext(u: Updated): Next[] {
  if (u.state !== "available" || u.newest?.state !== "ready") return [];
  return [nextStep(["update"], { name: "dir", value: u.serve[3]! }, { model: u.serve[4] === "--model" ? u.serve[5] : "<model folder>" })];
}

/** The new kit's warm step, as a person types it, with the model's folder when known. */
const warmLine = (u: Updated) => nextLine(nextStep(["kit", "warm"], { name: "dir", value: u.current.dir }, { model: u.serve[4] === "--model" ? u.serve[5] : "<model folder>" }));

export function updateText(u: Updated, verified: boolean): string {
  const serve = u.serve.map(q).join(" ") + (u.serve_env ? "\n  Set MODEL to the model's folder in the process manager, or add --model <folder>." : "");
  const back = `rightnow update ${q(u.home)} --back`;
  switch (u.state) {
    case "up_to_date":
      if (u.serve[3] === u.current.dir) {
        return `Kit ${u.current.kit_id} is the newest kit of run ${u.run_id}. Nothing to do.\n  Serve it with:\n  ${serve}\n  Run \`rightnow update ${q(u.current.dir)}\` once without --check to set up its kit home, so later updates need only a restart.`;
      }
      return `Kit ${u.current.kit_id} is the newest kit of run ${u.run_id}. Nothing to do.\n  Serve it from its home, so later updates need only a restart:\n  ${serve}`;
    case "available":
      return `A newer kit of run ${u.run_id} is ${u.newest!.state === "ready" ? "ready" : "built"}: ${u.newest!.kit_id} (${REASON_WORDS[u.newest!.reason]}${gainWords(u.newest!.gain)}).${u.newest!.state === "ready" ? `\n  Take it, on a GPU that is not serving: ${nextLine(updateNext(u)[0]!)}` : ` It opens once it is paid: ${u.run_page ?? runPage(u.run_id)}`}`;
    case "switched_back":
      return `Switched back to kit ${u.current.kit_id}. It takes effect when the engine restarts:\n  ${serve}\n  To take kit ${u.previous!.kit_id} again: rightnow update ${q(u.home)} --back`;
    case "switched":
      return [
        `Updated run ${u.run_id}: kit ${u.previous!.kit_id} -> ${u.current.kit_id} (${REASON_WORDS[u.newest!.reason]}${gainWords(u.newest!.gain)}).`,
        verified ? `  It passed its verify on this machine${u.verify?.posted ? " and the numbers were sent" : ""}. Its numbers: rightnow kit verify ${q(u.current.dir)} --last` : "  It was not verified on this machine (--no-verify).",
        ...(u.warm === "skipped_gpu_busy" ? [`  It was not warmed: a GPU it would run on is in use (it may be serving). Warm it once, on a GPU that is not in use: ${warmLine(u)}`] : []),
        `  The switch takes effect when the engine restarts. Serve the kit home, so every later update is a restart:`,
        `  ${serve}`,
        `  One step back: ${back}`,
        `  Nothing was deleted: kit ${u.previous!.kit_id} stays in ${q(u.previous!.dir)}.`,
      ].join("\n");
  }
}

export const UPDATE_COMMAND: Command = {
  words: ["update"],
  summary: "Take the newest kit of the run you serve: download it beside the kit in use, check it, warm it, verify it on this machine, then switch (the kit before stays for --back). Run it on a GPU that is not serving, or pass --no-verify. --check only says whether there is one.",
  params: [
    { name: "dir", type: "string", positional: true, required: true, description: "The kit folder you serve (kit-<id>), or the folder that holds it (its kit home)." },
    { name: "model", type: "string", description: "The folder with the model's weights (else MODEL from the environment), for the new kit's warm and verify. Read on this machine only, never sent." },
    { name: "check", type: "boolean", description: "Only say whether a newer kit exists. Downloads and changes nothing." },
    { name: "back", type: "boolean", description: "Switch back to the kit used before the last update." },
    { name: "no-verify", type: "boolean", description: "Switch without running the new kit's verify (when no GPU is free to measure on). Its warm step runs only on GPUs that are not in use. When a GPU it would run on is in use, the warm is skipped and the result says so. When the GPUs' use could not be read, nothing starts and it ends with gpu_unread, unless --allow-unread-gpus." },
    { name: "post", type: "boolean", description: "Send the new kit's verify numbers (rightnow-verify.v1) to the run." },
    ALLOW_UNREAD_PARAM,
  ],
  booleans: ["check", "back", "no-verify", "post", ALLOW_UNREAD_PARAM.name],
  readOnly: false,
  changesMachine: true,
  async run(p, io) {
    only(p, ["model", "check", "back", "no-verify", "post", ALLOW_UNREAD_PARAM.name]);
    const o: UpdateOptions = { model: str(p, "model"), check: bool(p, "check"), back: bool(p, "back"), verify: !bool(p, "no-verify"), post: bool(p, "post"), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name) };
    if (o.check && o.back) throw usage("--check and --back do not go together.");
    if (o.post && !o.verify) throw usage("--post sends the verify's numbers, so it needs the verify (drop --no-verify).");
    const u = await updateKit(positional(p, 1, "kit folder"), o, io);
    const next = updateNext(u);
    const human = updateHuman(u);
    return { command: "update", data: u, text: updateText(u, o.verify), ...(human ? { human } : {}), ...(next.length ? { next } : {}) };
  },
};
