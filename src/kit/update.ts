import { basename, join, resolve } from "node:path";
import { installCommand } from "../api/client.ts";
import { authed, clean, current, type Session } from "../auth/session.ts";
import type { Command } from "../commands.ts";
import { bool, only, str } from "../core/args.ts";
import { ERRORS, isErrorCode } from "../core/codes.ts";
import { CliError, runPage, usage } from "../core/errors.ts";
import { pathArg, positional } from "../core/files.ts";
import { pay, runUntilDone } from "../core/human.ts";
import { nextLine, nextStep, selfBin, shellQuote, type Human, type Io, type Next } from "../core/output.ts";
import { doctor, type Report } from "../machine/doctor.ts";
import { installSteps } from "./engine.ts";
import { homeKit, locate, writeHome } from "./home.ts";
import { KIT_KEYS } from "./keys.ts";
import { ALLOW_UNREAD_FLAG, claimDetach, DETACH_OUT, detachedAlive, detachedEnd, detachedPhase, gpuGuard, kitOpensOnce, modelFolder, openKit, readDetached, requireLinux, runStep, verifyOutTime, verifyUnfinished, writeDetached, type Detached, type DetachPhase, type LocalKit } from "./local.ts";
import { ID } from "./manifest.ts";
import { downloadEvents, pullKit, shareLines, SHARED_PARAM } from "./pull.ts";
import { ALLOW_UNREAD_PARAM, countsVerified, engineLines, fits, loadWords, verifyCommand, verifyKit, type KitDeps, type Verified } from "./run.ts";
import { verifyWork } from "./uk.ts";
import { requireModelFiles } from "./weights.ts";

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
  kernels: "new kernels, same model and engine, its gain here measured by its verify",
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

export type UpdateState = "up_to_date" | "available" | "verifying" | "switched" | "switched_back";

export interface Updated {
  state: UpdateState;
  run_id: string;
  home: string;
  /** The kit in use after this command. */
  current: { kit_id: string; dir: string };
  previous: { kit_id: string; dir: string } | null;
  newest: NewestKit | null;
  /**
   * post_failed (over MCP): the background verify was started with post and its send failed, so its numbers were not
   * sent. next then sends them without measuring again.
   */
  verify: { verdict: Verified["program"]["verdict"]; posted: boolean; server: Verified["verdict"]; post_failed?: true } | null;
  /**
   * verifying only (over MCP): the new kit, downloaded beside the kit in use, whose verify runs in the background. The
   * same update called again reads it, and switches only once it reads verified.
   */
  new_kit?: { kit_id: string; dir: string };
  /**
   * verifying only: where the new kit's verify is, as kit verify --last reads it. phase is checking (before its program
   * starts), measuring or finishing (its result is read). seconds is how long it has run, and limit_s its time limit
   * (null when the kit names none). All three are left out when that verify's record does not read.
   */
  phase?: DetachPhase;
  seconds?: number;
  limit_s?: number | null;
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
  /**
   * switched only: other users of this machine read the kit before and cannot read the new one, so an engine that runs as
   * another user would not start on it. The exact lines that let them, for the person to run.
   */
  share_lines?: string[];
  /** Set when the serve line has no --model: the environment names the process manager must set (MODEL). */
  serve_env?: string[];
  /** available only: whether the newer kit can be taken now (it is paid). */
  ready_to_take?: boolean;
  /** available and not ready to take: the run's page, where it is bought. */
  run_page?: string;
  /**
   * --check off Linux only: this machine serves no kit, so serve is empty and nothing runs here next. The update runs on
   * the Linux machine with the GPUs.
   */
  runs_here?: false;
}

/** What --check says off Linux, in place of a serve line or an update line this machine cannot run. */
export const UPDATE_ON_LINUX = "rightnow update runs on the Linux machine with the GPUs, in its kit folder.";

export interface UpdateOptions {
  model?: string;
  check: boolean;
  back: boolean;
  verify: boolean;
  post: boolean;
  /** Warm and verify start even when the GPUs' use could not be read (--allow-unread-gpus). */
  allowUnread?: boolean;
  /** The new kit's verify starts in the background in a shell too, as over MCP (--detach). */
  detach?: boolean;
  /** Other users of this machine may read the new kit (--shared, kit/pull.ts PullOptions). */
  shared?: boolean;
}

const q = shellQuote;
/** The serve line, as argv: this CLI's own binary, the folder, and the model's folder when it is known. */
const serveLine = (dir: string, model: string | undefined) => [selfBin(), "kit", "serve", dir, ...(model ? ["--model", model] : [])];
const ref = (k: LocalKit) => ({ kit_id: k.manifest.kit_id, dir: k.dir });
/** Send a kit's kept verify numbers, without measuring again. */
const sendNext = (dir: string) => nextStep(["kit", "verify"], { name: "dir", value: dir }, { last: true, post: true });

/**
 * A folder's home file belongs to one run. The kit of another run in that folder (two runs pulled into one folder, as kit
 * pull does with no --dir) is refused before RightNow is asked or a file is written: switching that file would make the
 * first run's process manager serve this run's kit at its next restart. The way on is this run's kit in its own folder.
 */
function homeFor(loc: { home: string; homeRun: string | null }, run: string): void {
  if (loc.homeRun === null || loc.homeRun === run) return;
  const mine = resolve(pathArg(`~/rightnow/${run}`));
  const pull = nextStep(["kit", "pull"], { name: "id", value: run }, { dir: mine === loc.home ? join(loc.home, run) : mine });
  throw new CliError("kit_home_invalid", `The kit home file in ${loc.home} belongs to run ${loc.homeRun}, not to run ${run}. Nothing was changed.`, "refused",
    `Give run ${run} a folder of its own: ${nextLine(pull)}. That downloads the run's newest kit there. Check, warm and verify it there as kit pull's next lines say, then serve that folder.`, { next: [pull] });
}

/**
 * The update's mark comes off the verify it started once the update read how it ended, so its next call starts a new one,
 * as a shell update measures again. Under the start's claim, and only while the record is still that verify's: one
 * started since keeps its own. When a start holds the claim, it replaces the record itself.
 */
async function unmark(kitId: string, r: Detached): Promise<void> {
  try {
    await claimDetach(kitId, () => new CliError("kit_busy", "A verify of this kit is starting.", "refused"), async () => {
      const now = readDetached(kitId);
      if (now?.by === "update" && now.pid === r.pid && now.started_ms === r.started_ms) writeDetached(verifyWork(kitId), { ...now, by: undefined });
    });
  } catch {
    // A start holds the claim, or the record could not be written: the next call reads the same end once more.
  }
}

/**
 * Over MCP: the verify this update started of the new kit (its record says by update). "running" while it, or a verify
 * of the kit started any other way, runs: no second one starts beside it. Once it ended, how it ended is read once: its
 * result only when it wrote that result after it started (never one kept from an earlier verify), else the error that
 * ended it, the update's next call starting a new verify. null: none of its own to read (none started, one read already,
 * or one run another way), so the call warms the kit and starts one.
 */
async function readVerify(kit: LocalKit, o: UpdateOptions, io: Io, d: KitDeps, again: (post: boolean) => Next, inUse: string): Promise<"running" | { v: Verified; postFailed: boolean } | null> {
  const id = kit.manifest.kit_id;
  const r = readDetached(id);
  if (r && detachedAlive(r)) return "running";
  if (r?.by !== "update") return null;
  const end = detachedEnd(id);
  const kept = verifyOutTime(kit);
  // A result left beside a verify that never said it finished (its CLI was killed hard) counts for nothing: read as a
  // verify that was stopped, once, so the same update starts a new one.
  if (kept !== null && kept >= r.started_ms && end?.crashed !== true && !verifyUnfinished(id)) {
    let v: Verified;
    try {
      v = await verifyCommand(kit.dir, { model: o.model, post: o.post, last: true }, io, d, kit);
    } catch (e) {
      // A result this CLI cannot read is read once too. Anything else (a step of the kit running, this call's own send)
      // leaves it to be read again.
      if (e instanceof CliError && (e.code === "verify_output_invalid" || e.code === "verify_output_missing")) await unmark(id, r);
      throw e;
    }
    await unmark(id, r);
    // Started with post, it sends its numbers itself when it ends: not sent, that send failed.
    return { v, postFailed: r.post && !v.posted };
  }
  await unmark(id, r);
  // It ended before it wrote a result: by its own code, else as stopped (it gave no answer).
  const code = end && !end.ok && end.code && isErrorCode(end.code) ? end.code : "kit_step_stopped";
  const e = ERRORS[code];
  const restart = again(r.post);
  const argv = restart.argv.at(-1) === "--json" ? restart.argv.slice(0, -1) : restart.argv;
  const anyway = code === "gpu_unread" ? ` If no engine serves on these GPUs, start it anyway: ${nextLine({ ...restart, argv: [...argv, ALLOW_UNREAD_FLAG] })}` : "";
  throw new CliError(code, `The new kit's verify that ran in the background ended: ${e.meaning}`, e.exit,
    `Nothing was switched: kit ${inUse} stays in use. Its output: ${join(verifyWork(id), DETACH_OUT)}. Its program's log: ${join(kit.dir, ".rightnow-verify.log")}. The same update starts a new verify: ${nextLine(restart)}.${anyway}`, { next: [restart] });
}

/** `rightnow update`: each kit it reads is hashed once for every step it takes (kitOpensOnce). */
export function updateKit(dir: string, o: UpdateOptions, io: Io, d: KitDeps = {}): Promise<Updated> {
  return kitOpensOnce(() => updateOnce(dir, o, io, d));
}

async function updateOnce(dir: string, o: UpdateOptions, io: Io, d: KitDeps): Promise<Updated> {
  const keys = d.keys ?? KIT_KEYS;
  const env = d.env ?? process.env;
  const loc = locate(dir);
  const rawModel = o.model ?? env.MODEL;
  const model = rawModel ? resolve(pathArg(rawModel)) : undefined;
  // A serve line names the kit home only once a home file is there to read; until then, the kit in use.
  const serve = (named: string) => ({ serve: serveLine(named, model), ...(model ? {} : { serve_env: ["MODEL"] }) });
  const cur = await openKit(loc.current, keys);
  const run = cur.manifest.run_id;
  homeFor(loc, run);
  // Off Linux only --check runs. A kit is switched, warmed, verified and served on the Linux machine with the GPUs, so a
  // home file, a switch or a serve line written here would name a kit this machine cannot run. Refused before RightNow is
  // asked or a file is written, as the other kit steps refuse.
  const machine: Report | null = o.check ? null : await (d.machine ?? doctor)();
  // --check runs anywhere, and says off Linux that the update runs on the Linux machine: no serve line, nothing next.
  const linux = machine !== null || (d.machine ? (await d.machine()).os : d.platform ?? process.platform) === "linux";
  if (machine) {
    requireLinux(run, machine.os, "A kit is updated only on the Linux machine that serves it.",
      `Nothing was changed. On the Linux machine that serves the kit, run rightnow update <kit folder> --json. From this machine, --check only says whether a newer kit exists: rightnow update ${q(resolve(pathArg(dir)))} --check --json`);
  }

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
  const base = { run_id: run, home: loc.home, newest, verify: null, ...(linux ? serve(loc.file ? loc.home : cur.dir) : { serve: [], runs_here: false as const }) };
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
    // A kit whose payment clears is nothing the person can do: no pay block, the one wait line (as client.ts ownersStep).
    const clearing = newest.state === "payment_pending";
    throw new CliError("kit_not_paid", `A newer kit of this run is built (${REASON_WORDS[newest.reason]}). It opens once it is paid${clearing ? " and the payment has cleared" : ""}.`, "payment",
      clearing ? `Nothing was changed here. The payment's state is on ${runPage(run)}. Run rightnow update again once it has cleared.` : `Nothing was changed here. Buy it on the run's page (${runPage(run)}), then run rightnow update again.`,
      { data: { run_page: runPage(run) }, ...(clearing ? {} : { human: pay(run) }), next: [runUntilDone(run)] });
  }

  // The new kit is warmed and verified here, and served here after: this machine was read as Linux above.
  const here = machine ?? (await (d.machine ?? doctor)());
  // A kit is switched to only on the GPU it was made for, read here, as deploy --start starts one: --no-verify too. A GPU
  // that was not read cannot be matched, so nothing is downloaded for it.
  if (!here.gpu) {
    throw new CliError("no_gpu", "No GPU was read on this machine, so the newer kit cannot be matched to its GPU.", "machine",
      `Nothing was downloaded or switched: kit ${cur.manifest.kit_id} stays in use. Run rightnow doctor --json here: nvidia-smi or rocm-smi must answer. Then run rightnow update again.`);
  }

  const pulled = await pullKit({ session, id: run, dir: loc.home, keys, signal: io.signal, progress: downloadEvents(io), ...(o.shared ? { shared: true } : {}) });
  if (pulled.kit_id !== newest.kit_id) throw new CliError("kit_not_newest", "The server sent another kit than the newest one it listed.", "network", "Nothing was switched. Run `rightnow update` again.");
  const next = await openKit(pulled.kit_dir, keys);
  const o2 = next.manifest.order;
  const f = fits(o2, here, next.uk.fit.gpu, next.uk.fit.gpu_memory_gb);
  if (f.gpu !== "true" || f.engine === "false") {
    const what = f.gpu !== "true" ? "GPU" : "engine";
    const install = engineLines(next, f, here);
    const steps = installSteps(install);
    throw new CliError("kit_does_not_fit", `The new kit is made for ${o2.gpu_count}x ${o2.gpu_name} with ${o2.engine} ${o2.engine_version}. This machine's ${what} differs.`, "machine",
      `Nothing was switched. The new kit is in ${next.dir}. ${install ? `Get its engine with ${install.engine_install.join(" or ")} then` : `Make this machine's ${what} match, then`} run rightnow update again${install ? " where that engine runs" : ""}.`, install ? { data: { ...install }, ...(steps.length > 0 ? { next: steps } : {}) } : {});
  }

  // Over MCP one tool call cannot wait for a verify (it can take hours), so it starts in the background as kit verify's
  // does (kit/run.ts verifyKit), marked as this update's, and the update answers verifying, to be called again. Each call
  // reads that verify first (readVerify): one running is never started twice, the warm runs only with its start, how it
  // ended is read once, and the home switches only once it reads verified. A shell waits for its verify here, unless
  // --detach starts it the same way (an agent's shell cuts a command off long before a verify ends).
  const background = o.verify && (io.waitCapS !== undefined || o.detach === true);
  // With where that verify is, read from its own record, as kit verify --last says it: an agent sees it move between calls.
  const verifying = (): Updated => {
    const r = readDetached(next.manifest.kit_id);
    // A record with no start time (an older one, or one cut before its stamp) names no seconds rather than about 1.8e9.
    const seconds = r !== null && r.started_ms > 0 ? { seconds: Math.max(0, Math.round((Date.now() - r.started_ms) / 1000)) } : {};
    const at = r === null ? {} : { phase: detachedPhase(next), ...seconds, limit_s: r.limit_s };
    return { ...base, state: "verifying", current: ref(cur), previous: before, new_kit: ref(next), ...at };
  };
  // The model's folder only when it is known: without it the verify finds the weights itself, so the line runs as it is.
  const again = (post: boolean) => nextStep(["update"], { name: "dir", value: resolve(pathArg(dir)) }, { model, "no-verify": o.verify ? undefined : true, post: post || undefined, detach: o.detach || undefined, shared: o.shared || undefined });
  let v: Verified | null = null;
  let postFailed = false;
  if (background) {
    const read = await readVerify(next, o, io, d, again, cur.manifest.kit_id);
    if (read === "running") return verifying();
    if (read) ({ v, postFailed } = read);
  }

  // Warm and verify start an engine beside the one serving: only on GPUs that are not in use. The new kit is already
  // downloaded here (the guard needs its GPU count), and a run again finds it in place. Under --no-verify, GPUs in use
  // skip the warm and the kit is still taken: serving is never stopped for it, and no engine starts beside it. GPUs whose
  // use could not be read may be serving unseen: refused (gpu_unread) with or without --no-verify, unless the person
  // passed --allow-unread-gpus.
  let warm: NonNullable<Updated["warm"]> = next.uk.warm ? "warmed" : "no_warm_step";
  if (v === null) {
    if (next.uk.warm || o.verify) {
      try {
        gpuGuard(here, o2.gpu_count, env, again(o.post), o.allowUnread);
      } catch (e) {
        if (o.verify || !(e instanceof CliError) || e.code !== "gpu_busy") throw e;
        warm = "skipped_gpu_busy";
      }
    }
    // Before the warm starts an engine: a model folder that lacks files of the new kit's list could not be verified.
    if (o.verify) requireModelFiles(next, modelFolder(o.model, env, next.uk.model));
    if (warm === "warmed") {
      if (!io.json) io.err("Warming the new kit (once, before traffic)...");
      await runStep(next, "warm", { io, model: modelFolder(o.model, env, next.uk.model), env, timeoutMs: d.timeoutMs, stopAfterMs: d.stopAfterMs });
    }
    if (background) {
      await verifyKit(next.dir, { model: o.model, post: o.post, last: false, detach: true, allowUnread: o.allowUnread, by: "update" }, io, d);
      return verifying();
    }
    if (o.verify) {
      if (!io.json) io.err("Verifying the new kit on this machine (stock, then the kit)...");
      v = await verifyCommand(next.dir, { model: o.model, post: o.post, last: false, allowUnread: o.allowUnread }, io, d);
    }
  }
  // Switched only on a verify that counts here (kit/run.ts countsVerified): the kit's program said verified, it measured
  // every load the kit was priced on, and RightNow's verdict on the numbers sent, when there is one, says the same.
  const counts = v ? countsVerified(v) : null;
  if (v && counts && !counts.ok) {
    const unsent = postFailed ? ` They were not sent: sending them failed when its verify ended. Send them, without measuring again: ${nextLine(sendNext(next.dir))}` : "";
    const why = counts.why === "priced_load_missing"
      ? `it did not measure ${loadWords(v.priced?.missing ?? [])} requests at once, a load the kit was priced on`
      : counts.why === "server_differs" ? `RightNow read its numbers as ${String(v.verdict).replace(/_/g, " ")}`
      : counts.why === "gpu_differs" ? "this machine's GPU is not read as the one it was made for" : v.program.verdict.replace(/_/g, " ");
    throw new CliError("update_not_verified", `The new kit did not pass its verify on this machine (${why}). Nothing was switched: the kit in use stays.`, "failed", `Its numbers: rightnow kit verify ${q(next.dir)} --last${unsent}`, postFailed ? { next: [sendNext(next.dir)] } : {});
  }
  writeHome(loc.home, { run_id: run, current: basename(next.dir), previous: basename(cur.dir) });
  // A kit pulled before kits were private was readable by every user, and this one is not unless --shared.
  const share = shareLines(cur.dir).length === 0 ? shareLines(next.dir) : [];
  return {
    ...base,
    ...serve(loc.home),
    ...(linux && share.length > 0 ? { share_lines: share } : {}),
    state: "switched",
    current: ref(next),
    previous: ref(cur),
    verify: v ? { verdict: v.program.verdict, posted: v.posted, server: v.verdict, ...(postFailed ? { post_failed: true as const } : {}) } : null,
    warm,
  };
}

function gainWords(g: number | null): string {
  if (g === null) return "";
  const p = Math.round((g - 1) * 1000) / 10;
  return p > 0 ? `, measured ${p}% faster than stock on our GPU` : "";
}

/** What to run next: take a newer kit that is ready, from the folder the serve line names, with the model when known. */
/**
 * A newer kit that is built but not paid: the person buys it on the run's page, then the agent waits on the run. One
 * whose payment clears is nothing the person can do: no block, only the wait.
 */
export function updateHuman(u: Updated): Human | undefined {
  return u.state === "available" && u.ready_to_take === false && u.newest?.state !== "payment_pending" ? pay(u.run_id) : undefined;
}

/**
 * How the update was called: `detach` when it had --detach, `json` under --json (an agent's shell, where a verify in the
 * foreground is cut off long before it ends).
 */
export interface UpdateCall {
  detach: boolean;
  json: boolean;
}

export function updateNext(u: Updated, call: UpdateCall = { detach: false, json: false }): Next[] {
  // While the new kit's verify runs in the background: the same update again, from the same folder. It reads that verify.
  if (u.state === "verifying") return [nextStep(["update"], { name: "dir", value: u.serve[3]! }, { model: u.serve[4] === "--model" ? u.serve[5] : undefined, detach: call.detach || undefined })];
  // Switched after a background verify whose send failed: its numbers, sent without measuring again.
  if (u.state === "switched" && u.verify?.post_failed) return [sendNext(u.current.dir)];
  if (u.state !== "available" || u.runs_here === false) return [];
  // A newer kit that is built but not paid: the same until-done wait the pay block names, until the payment clears.
  if (u.newest?.state !== "ready") return [runUntilDone(u.run_id)];
  // An agent takes it with its verify in the background, then runs the same line again to read it.
  return [nextStep(["update"], { name: "dir", value: u.serve[3]! }, { model: u.serve[4] === "--model" ? u.serve[5] : "<model folder>", detach: call.json || undefined })];
}

/** The new kit's warm step, as a person types it, with the model's folder when known. */
const warmLine = (u: Updated) => nextLine(nextStep(["kit", "warm"], { name: "dir", value: u.current.dir }, { model: u.serve[4] === "--model" ? u.serve[5] : "<model folder>" }));

export function updateText(u: Updated, verified: boolean, detach = false): string {
  const serve = u.serve.map(q).join(" ") + (u.serve_env ? "\n  Set MODEL to the model's folder in the process manager, or add --model <folder>." : "");
  const back = `rightnow update ${q(u.home)} --back`;
  // --check off Linux: what it found, then where the update runs. No serve line or update line this machine cannot run.
  if (u.runs_here === false && u.state === "up_to_date") return `Kit ${u.current.kit_id} is the newest kit of run ${u.run_id}. Nothing to do.\n  ${UPDATE_ON_LINUX}`;
  if (u.runs_here === false && u.state === "available") {
    return `A newer kit of run ${u.run_id} is ${u.newest!.state === "ready" ? "ready" : "built"}: ${u.newest!.kit_id} (${REASON_WORDS[u.newest!.reason]}${gainWords(u.newest!.gain)}).${u.newest!.state === "ready" ? "" : ` It opens once it is paid: ${u.run_page ?? runPage(u.run_id)}`}\n  ${UPDATE_ON_LINUX}`;
  }
  switch (u.state) {
    case "up_to_date":
      if (u.serve[3] === u.current.dir) {
        return `Kit ${u.current.kit_id} is the newest kit of run ${u.run_id}. Nothing to do.\n  Serve it with:\n  ${serve}\n  Run \`rightnow update ${q(u.current.dir)}\` once without --check to set up its kit home, so later updates need only a restart.`;
      }
      return `Kit ${u.current.kit_id} is the newest kit of run ${u.run_id}. Nothing to do.\n  Serve it from its home, so later updates need only a restart:\n  ${serve}`;
    case "available":
      return `A newer kit of run ${u.run_id} is ${u.newest!.state === "ready" ? "ready" : "built"}: ${u.newest!.kit_id} (${REASON_WORDS[u.newest!.reason]}${gainWords(u.newest!.gain)}).${u.newest!.state === "ready" ? `\n  Take it, on a GPU that is not serving: ${nextLine(updateNext(u)[0]!)}` : ` It opens once it is paid: ${u.run_page ?? runPage(u.run_id)}`}`;
    case "verifying":
      return [
        `The new kit ${u.new_kit!.kit_id} of run ${u.run_id} is being verified on this machine, in the background. Nothing was switched: kit ${u.current.kit_id} stays in use.`,
        `  Run the same update again every minute or so to read it. It switches only once the verify passes: ${nextLine(updateNext(u, { detach, json: false })[0]!)}`,
        `  Its progress: rightnow kit verify ${q(u.new_kit!.dir)} --last${u.seconds !== undefined ? ` (it has run ${u.seconds} s${typeof u.limit_s === "number" ? ` of at most ${u.limit_s} s` : ""})` : ""}`,
      ].join("\n");
    case "switched_back":
      return `Switched back to kit ${u.current.kit_id}. It takes effect when the engine restarts:\n  ${serve}\n  To take kit ${u.previous!.kit_id} again: rightnow update ${q(u.home)} --back`;
    case "switched":
      return [
        `Updated run ${u.run_id}: kit ${u.previous!.kit_id} -> ${u.current.kit_id} (${REASON_WORDS[u.newest!.reason]}${gainWords(u.newest!.gain)}).`,
        verified ? `  It passed its verify on this machine${u.verify?.posted ? " and the numbers were sent" : ""}. Its numbers: rightnow kit verify ${q(u.current.dir)} --last` : "  It was not verified on this machine (--no-verify).",
        ...(u.verify?.post_failed ? [`  Its numbers were not sent: sending them failed when its verify ended. Send them, without measuring again: ${nextLine(sendNext(u.current.dir))}`] : []),
        ...(u.warm === "skipped_gpu_busy" ? [`  It was not warmed: a GPU it would run on is in use (it may be serving). Warm it once, on a GPU that is not in use: ${warmLine(u)}`] : []),
        ...(u.share_lines ? [`  Other users of this machine could read the kit before, and cannot read this one. If your engine runs as another user, run this before its restart:`, ...u.share_lines.map((l) => `    ${l}`)] : []),
        `  The switch takes effect when the engine restarts. Serve the kit home, so every later update is a restart:`,
        `  ${serve}`,
        `  One step back: ${back}`,
        `  Nothing was deleted: kit ${u.previous!.kit_id} stays in ${q(u.previous!.dir)}.`,
      ].join("\n");
  }
}

/**
 * `rightnow update`. The CLI's own takes no deps: the pinned keys, the signed-in session and this machine. Tests make the
 * same command with their own key, session and machine, as kitPullCommand does (there is no setting that adds a key).
 */
export function updateCommand(d: KitDeps = {}): Command {
  return {
    words: ["update"],
    summary: "Take the newest kit of the run you serve: download it beside the kit in use, check it, warm it, verify it on this machine, then switch (the kit before stays for --back). Run it on a GPU that is not serving, or pass --no-verify. --check only says whether there is one. Over MCP the verify runs in the background: call it again every minute or so while data.state is verifying. --detach runs the verify in the background in a shell too.",
    params: [
      { name: "dir", type: "string", positional: true, required: true, description: "The kit folder you serve (kit-<id>), or the folder that holds it (its kit home)." },
      { name: "model", type: "string", description: "The folder with the model's weights (else MODEL from the environment), for the new kit's warm and verify. Read on this machine only, never sent." },
      { name: "check", type: "boolean", description: "Only say whether a newer kit exists. Downloads and changes nothing. Off Linux it gives no serve line and no next (data.serve empty, data.runs_here false): the update runs on the Linux machine with the GPUs." },
      { name: "back", type: "boolean", description: "Switch back to the kit used before the last update." },
      { name: "no-verify", type: "boolean", description: "Switch without running the new kit's verify (when no GPU is free to measure on). Its warm step runs only on GPUs that are not in use. When a GPU it would run on is in use, the warm is skipped and the result says so. When the GPUs' use could not be read, nothing starts and it ends with gpu_unread, unless --allow-unread-gpus." },
      { name: "post", type: "boolean", description: "Send the new kit's verify numbers (rightnow-verify.v1) to the run." },
      { name: "detach", type: "boolean", description: "Linux only. Warm the new kit if it has a warm step, then start its verify in the background and answer data.state verifying. Run the same line again to read it. Over MCP the verify always starts this way." },
      ALLOW_UNREAD_PARAM,
      SHARED_PARAM,
    ],
    booleans: ["check", "back", "no-verify", "post", "detach", ALLOW_UNREAD_PARAM.name, SHARED_PARAM.name],
    readOnly: false,
    changesMachine: true,
    async run(p, io) {
      only(p, ["model", "check", "back", "no-verify", "post", "detach", ALLOW_UNREAD_PARAM.name, SHARED_PARAM.name]);
      // `rightnow update` alone may be meant for rightnow itself: the kit folder's example, then the line that does that.
      if (p.words[1] === undefined) {
        throw usage("Name the kit folder you serve.", `Like this: rightnow update /srv/kits/kit-<kit id> --model <model folder>. To update rightnow itself, run: ${installCommand()}`);
      }
      const o: UpdateOptions = { model: str(p, "model"), check: bool(p, "check"), back: bool(p, "back"), verify: !bool(p, "no-verify"), post: bool(p, "post"), allowUnread: bool(p, ALLOW_UNREAD_PARAM.name), detach: bool(p, "detach"), shared: bool(p, SHARED_PARAM.name) };
      if (o.check && o.back) throw usage("--check and --back do not go together.");
      if (o.post && !o.verify) throw usage("--post sends the verify's numbers, so it needs the verify (drop --no-verify).");
      if (o.detach && !o.verify) throw usage("--detach runs the new kit's verify in the background, so it needs the verify (drop --no-verify).");
      const u = await updateKit(positional(p, 1, "kit folder"), o, io, d);
      const next = updateNext(u, { detach: o.detach === true, json: io.json });
      const human = updateHuman(u);
      return { command: "update", data: u, text: updateText(u, o.verify, o.detach === true), ...(human ? { human } : {}), ...(next.length ? { next } : {}) };
    },
  };
}

export const UPDATE_COMMAND: Command = updateCommand();
