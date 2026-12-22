import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, openSync, readFileSync, statSync, writeFileSync, writeSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { CliError, usage } from "../core/errors.ts";
import ALONE from "./alone.py" with { type: "text" };
import type { Io } from "../core/output.ts";
import type { Report } from "../machine/doctor.ts";
import { gpuStep, type StepKit } from "./local.ts";
import { listensOutside } from "./listens.ts";
import { stepMark, StepProcesses } from "./started.ts";
import { STEP_DIR, type StepServe } from "./step.ts";
import type { Plain } from "./plain.ts";
import { checkEnv, holdModel, pythonOf, withRuntime } from "./step-check.ts";
import { notRefused } from "./step-asks.ts";
import { SERVERS } from "./step-words.ts";
import { machineOfReport, type StepMachine } from "./step-report.ts";
import { LOG_MAX } from "./on.ts";

/**
 * The server of a step kit on this machine: one program with the words that the seal held, in the foreground of the
 * person's own terminal. No shell reads the words, only the kit's folder, the port and the model's folder are filled in,
 * and the server is reached from this machine alone. It starts only where the kit's own check said verified, on the GPUs
 * and the driver it was checked with, and with the very model files it was judged with.
 */
const LOG = "step-serve.log", MODEL = "step-model.json", ON = "step-check-on.json";
export const STEP_PORT = 8000;

type Env = Record<string, string | undefined>;

/** `-- --port N` is the one thing about this server that a person can choose. */
export function portOf(extra: readonly string[] | undefined): number {
  if (!extra?.length) return STEP_PORT;
  const port = extra.length === 2 && extra[0] === "--port" && /^[1-9]\d{0,4}$/.test(extra[1]!) ? Number(extra[1]) : NaN;
  if (!(port >= 1024 && port <= 65535)) throw usage("This kit's server takes only -- --port N, with N from 1024 to 65535.", "Its other settings are part of what was measured. Leave them out.");
  return port;
}

/** The words as they are run: the first one found on this machine, and three names filled in. */
export function commandOf(kit: StepKit, s: StepServe, model: string, port: number, env: Env): string[] | null {
  const folder = join(kit.dir, STEP_DIR), fill = (w: string) => w.replaceAll(/\{(folder|port|weights)\}/g, (_, k: string) => k === "folder" ? folder : k === "port" ? String(port) : model);
  const [first, ...rest] = s.words, path = { PATH: env.PATH ?? "" };
  if (first!.startsWith("{folder}/")) return [fill(first!), ...rest.map(fill)];
  const found = /^python/.test(first!) ? pythonOf(env) : Bun.which(first!, path);
  return found ? [found, ...rest.map(fill)] : null;
}

/** How the starter says that this machine gives no network of its own. Nothing of the kit ran then. */
const NO_NETWORK = 77;
/** The same words behind the starter of this CLI's own, which the judge used too, or null where no Python is found. */
function aloneOf(words: string[], port: number, work: string, env: Env, plain?: Plain | null): string[] | null {
  const python = pythonOf(env), file = plain?.put("alone.py", ALONE) ?? join(work, "alone.py");
  if (!python) return null;
  if (!plain) writeFileSync(file, ALONE, { mode: 0o600 });
  return [python, "-I", file, "--tied", String(port), ...words];
}
/** On one machine an engine's processes find each other over 127.0.0.1. Without this some listen on the machine's network address. */
const LOOPBACK = { GLOO_SOCKET_IFNAME: "lo", NCCL_SOCKET_IFNAME: "lo" };

/** Why this machine may not serve it yet, or null. A GPU or a driver that was not read is no change. */
export function changedSince(work: string, m: Report): "gpu_changed" | "driver_changed" | null {
  let then: StepMachine;
  try { then = JSON.parse(readFileSync(join(work, ON), "utf8")) as StepMachine; } catch { return null; }
  const now = machineOfReport(m), differs = (k: keyof StepMachine) => then[k] != null && now[k] !== null && then[k] !== now[k];
  return differs("maker") || differs("name") || differs("count") ? "gpu_changed" : differs("driver") ? "driver_changed" : null;
}

/** The model's files, whole the first time. Later starts look only whether size, time and place of each are still the same. */
export async function heldModel(kit: StepKit, folder: string, work: string, io: Io): Promise<void> {
  const print = (): string | null => {
    try {
      return createHash("sha256").update(JSON.stringify([kit.manifest_sha256, folder, ...kit.step.model.files.map(f => { const s = statSync(join(folder, f.path)); return [f.path, s.size, s.mtimeMs, s.ctimeMs, s.ino]; })])).digest("hex");
    } catch { return null; }
  };
  const now = print();
  try { if (now !== null && (JSON.parse(readFileSync(join(work, MODEL), "utf8")) as { print?: unknown }).print === now) return; } catch { /* never held here */ }
  await holdModel(kit, folder, io);
  if (now !== null && now === print()) try { writeFileSync(join(work, MODEL), JSON.stringify({ print: now }), { mode: 0o600 }); } catch { /* It is held again next time. */ }
}

const free = (port: number): Promise<boolean> => new Promise(done => {
  const s = createServer();
  s.once("error", () => done(false));
  s.listen({ port, host: "127.0.0.1", exclusive: true }, () => s.close(() => done(true)));
});

export interface Served { seconds: number; log: string; ready: boolean; stopped: boolean }
export async function serveStep(kit: StepKit, s: StepServe, model: string, port: number, o: { io: Io; env: Env; work: string; readyMs?: number; stopMs?: number; onReady?: () => void; plain?: Plain | null }): Promise<Served> {
  const { io, env, plain } = o, log = join(o.work, LOG), own = commandOf(plain?.kit ?? kit, s, model, port, env), behind = own && s.alone ? aloneOf(own, port, o.work, env, plain) : own, words = behind && (plain?.words(behind) ?? behind);
  if (!words) throw new CliError("kit_step_failed", "What starts this kit's server was not found on this machine's PATH.", "machine", `Nothing ran. ${withRuntime(kit)}`);
  if (!(await free(port))) throw new CliError("port_taken", `Port ${port} on this machine is taken.`, "refused", "Nothing was started. Choose another one with -- --port N, or stop what uses it yourself.");
  return gpuStep(async () => {
    const fd = openSync(log, "w", 0o600), started = performance.now(), mark = stepMark(), seconds = () => Math.round((performance.now() - started) / 1000);
    let room = LOG_MAX, stopped = false, ready = false, late = false, over = false, hard: ReturnType<typeof setTimeout> | undefined, left: number[] = [], outside: string[] = [], unseen = false, unsafe: Awaited<ReturnType<typeof notRefused>> | null = null;
    const ending = new AbortController();
    // The log holds what the server says, up to a limit. Losing the log never stops a server.
    const keep = (b: Buffer) => { if (room <= 0) return; const part = b.subarray(0, room); room -= part.length; try { writeSync(fd, part); } catch { room = 0; } };
    const child = spawn(words[0]!, words.slice(1), { cwd: plain?.home ?? o.work, env: { ...(plain?.env(checkEnv(env, mark)) ?? checkEnv(env, mark)), ...(process.platform === "linux" && LOOPBACK) }, stdio: [s.alone ? "pipe" : "ignore", "pipe", "pipe"], detached: true });
    // Held open while this CLI lives: the starter stops the server when it closes, however this CLI ends.
    child.stdin?.on("error", () => { /* it ended */ });
    child.stdout!.on("data", keep);
    child.stderr!.on("data", keep);
    const group = (sig: NodeJS.Signals) => { try { if (child.pid) process.kill(process.platform === "win32" ? child.pid : -child.pid, sig); } catch { /* gone */ } };
    const stop = () => {
      if (hard) return;
      ending.abort();
      group("SIGTERM");
      hard = setTimeout(() => group("SIGKILL"), o.stopMs ?? s.stop_s * 1000);
    };
    const pressed = () => { if (!stopped && !over) { stopped = true; io.err("Stopping the server. That can take a minute."); stop(); } };
    const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
    for (const sig of signals) process.on(sig, pressed);
    io.signal?.addEventListener("abort", pressed);
    const processes = process.platform === "linux" && child.pid ? StepProcesses.of(child.pid, mark, plain?.id) : null;
    // This machine alone reaches the server, whatever its words come to here: looked at when it is ready, and every five seconds.
    const open = (marks = false): boolean => {
      if (processes && !over && !stopped && outside.length === 0 && !unseen) {
        const seen = listensOutside(processes.look(marks), port, plain?.id);
        outside = seen ?? [];
        unseen = seen === null;
      }
      if (outside.length > 0 || unseen) stop();
      return outside.length > 0 || unseen;
    };
    const watch = processes ? setInterval(() => open(), 5_000) : undefined;
    const ended = new Promise<number | null>((done, fail) => { child.once("exit", code => { over = true; done(code); }); child.once("error", fail); });
    let code: number | null;
    try {
      const wait = (async () => {
        for (const until = started + (o.readyMs ?? s.ready_s * 1000); !over && !stopped;) {
          const ok = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2_000), redirect: "error" }).then(r => r.status === 200, () => false);
          if (ok && open(true)) return;
          if (ok && !over && !stopped) {
            const said = await notRefused(`http://127.0.0.1:${port}`, SERVERS.find(e => e.engine === kit.step.runtime.name)?.asks ?? [], ending.signal);
            if (over || stopped || outside.length > 0 || unseen) return;
            if (said.took.length + said.silent.length > 0) { unsafe = said; stop(); return; }
            ready = true;
            o.onReady?.();
            return;
          }
          if (performance.now() > until) { late = true; stop(); return; }
          await Bun.sleep(250);
        }
      })();
      code = await ended;
      await wait;
      if (processes) left = await processes.end(2_000, 30_000);
    } catch {
      throw new CliError("kit_step_failed", "The kit's server could not start.", "machine", `Its log: ${log}. ${withRuntime(kit)}`, { data: { log } });
    } finally {
      clearTimeout(hard);
      clearInterval(watch);
      for (const sig of signals) process.off(sig, pressed);
      io.signal?.removeEventListener("abort", pressed);
      closeSync(fd);
    }
    const held = left.length === 0 ? "" : ` These programs of it still run and may hold the GPU: ${left.join(", ")}. To end them: kill -9 ${left.join(" ")}`, data = { log, ...(left.length > 0 && { still_running: left }) };
    if (s.alone && code === NO_NETWORK && !ready) throw new CliError("start_refused", "This machine cannot give the kit's server a network of its own, so it was not started.", "refused",
      "The kit's engine opens ports that other machines could reach, so it starts only in a closed network. Many containers allow none, and some systems allow it only to an administrator. Start it outside a container, or ask the machine's administrator to allow user namespaces. Nothing of the kit ran.",
      { data: { ...data, needs: "own_network" }, retry: false });
    if (outside.length > 0) throw new CliError("kit_step_failed", "The kit's server could be reached from other machines, so it was stopped.", "machine",
      `It listened on ${outside.join(", ")}. It may listen only on 127.0.0.1. Do not start it again. Its log: ${log}.${held}`, { data: { ...data, listened_on: outside }, retry: false });
    if (unseen) throw new CliError("kit_step_failed", "This system does not let rightnow see where the kit's server listens, so it was stopped.", "machine",
      `Nobody could say whether other machines reach it. Start it from the shell of the user that owns it. Its log: ${log}.${held}`, { data: { ...data, needs: "sight_of_its_ports" }, retry: false });
    const no = unsafe as { took: string[]; silent: string[] } | null;
    if (no) throw new CliError("kit_step_failed", no.took.length > 0 ? `The kit's server did what a safe server refuses (${no.took.join(", ")}), so it was stopped.` : `The kit's server gave no answer to a safety question (${no.silent.join(", ")}), so it was stopped.`, "machine",
      `${no.took.length > 0 ? "Nobody but this check asked it. Do not start it again, and tell RightNow the run's ID." : "Start it once more. If it happens again, tell RightNow the run's ID."} Its log: ${log}.${held}`, { data: { ...data, ...no }, retry: false });
    if (late) throw new CliError("kit_step_timeout", `The kit's server did not answer within ${s.ready_s} s and was stopped.`, "machine", `Its log: ${log}.${held}`, { data });
    if (!stopped) throw new CliError("kit_step_failed", ready ? "The kit's server ended by itself." : "The kit's server ended before it answered.", "machine", `Its log: ${log}.${held}`, { data: { ...data, ...(code !== null && { exit_code: code }) } });
    if (held) throw new CliError("kit_step_failed", "The kit's server left programs running.", "machine", `Its log: ${log}.${held}`, { data });
    return { seconds: seconds(), log, ready, stopped };
  });
}
