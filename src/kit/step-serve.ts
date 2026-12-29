import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { createServer } from "node:net";
import { join, posix, win32 } from "node:path";
import { CliError, usage } from "../core/errors.ts";
import ALONE from "./alone.py" with { type: "text" };
import type { Io } from "../core/output.ts";
import type { Report } from "../machine/doctor.ts";
import { gpuStep, logTail, type StepKit } from "./local.ts";
import { answersAt, endAway, listening, listensAway, listensHere, listensOutside, ownAddresses, programsAway, type Left, type Mine } from "./listens.ts";
import { startHeld } from "./step-job.ts";
import { adopt, startOf, stepMark, StepProcesses, strays, unadopt } from "./started.ts";
import { STEP_DIR, STEP_TABLE, type StepServe } from "./step.ts";
import type { Plain } from "./plain.ts";
import { CHECK_ON as ON, checkEnv, getModel, holdModel, pythonOf, withNames, withRuntime } from "./step-check.ts";
import { notRefused, notRefusedBeside } from "./step-asks.ts";
import { SERVERS } from "./step-words.ts";
import { machineOfReport, type StepMachine } from "./step-report.ts";
import { LOG_MAX } from "./on.ts";
import { layOut, moreThan, namesHere, type Piece } from "./step-lay.ts";
import { ownModel } from "./step-model.ts";
import { endTreeOnWindows } from "../core/child.ts";

/**
 * The server of a step kit on this machine: one program with the words that the seal held, in the foreground of the
 * person's own terminal. No shell reads the words, only the kit's folder, the port and the model's folder are filled in,
 * and the server is reached from this machine alone. It starts only where the kit's own check said verified, on the GPUs
 * and the driver it was checked with, and with the very model files it was judged with.
 */
/** Where the model and a second one are laid out for as long as the server runs. */
const SERVED = "served-model", SECOND = "served-second", OWN_TMP = "served-tmp";
const LOG = "step-serve.log", MODEL = "step-model.json";
export const STEP_PORT = 8000;
/** The address stays closed on purpose. This is the way in for everybody who does not sit at this machine, and it is the person's own. */
const OTHERS = ["The kit's server answers only on the machine it runs on.", "For requests from other machines, put your own proxy in front of it", "on that machine."];
export const OTHERS_REACH = OTHERS.join(" ");
/** The same words, broken for a terminal of 80. */
export const OTHERS_REACH_LINES = OTHERS.join("\n");

type Env = Record<string, string | undefined>;

/** A port that needs no right of an administrator, or null. */
export const portIn = (v: string | undefined): number | null => { const port = v !== undefined && /^[1-9]\d{0,4}$/.test(v) ? Number(v) : 0; return port >= 1024 && port <= 65535 ? port : null; };
/** `-- --port N` is the one thing about every such server that a person can choose. One that takes texts or chats has more (kit/step-texts.ts). */
export function portOf(extra: readonly string[] | undefined): number {
  if (!extra?.length) return STEP_PORT;
  const port = extra.length === 2 && extra[0] === "--port" ? portIn(extra[1]) : null;
  if (port === null) throw usage("This kit's server takes only -- --port N, with N from 1024 to 65535.", "Its other settings are part of what was measured. Leave them out.");
  return port;
}

/** The words as they are run: the first one found on this machine, and three names filled in. */
export function commandOf(kit: StepKit, s: StepServe, model: string, port: number, env: Env, second = ""): string[] | null {
  const is: Readonly<Record<string, string>> = { folder: join(kit.dir, STEP_DIR), port: String(port), weights: model, second }, fill = (w: string) => w.replaceAll(/\{(folder|port|weights|second)\}/g, (_, k: string) => is[k]!);
  const [first, ...rest] = s.words, path = { PATH: env.PATH ?? "" };
  if (first!.startsWith("{folder}/")) return [fill(first!), ...rest.map(fill)];
  const found = /^python/.test(first!) ? pythonOf(env) : Bun.which(first!, path);
  return found ? [found, ...rest.map(fill)] : null;
}

/** How the starter says that this machine gives no network of its own, and how the kit's own maker of the word list says that another one comes out here, or that the library that reads it is missing. No server runs then. */
const NO_NETWORK = 77, OTHER_LIST = 90, NO_LIBRARY = 87;
/** The same words behind the kit's program that makes the list of the model's words anew. It becomes the server, so everything that is looked at stays the same process. {table} is its own to fill in. */
export function tableOf(words: readonly string[], kit: StepKit, t: NonNullable<StepServe["table"]>, model: string, env: Env): string[] | null {
  const python = pythonOf(env);
  return python === null ? null : [python, "-B", join(kit.dir, STEP_TABLE), model, "--name", kit.step.model.repo, "--is", t.sha256, String(t.bytes), "--", ...words];
}
/** The same words behind the starter of this CLI's own, which the judge used too, or null where no Python is found. */
function aloneOf(words: string[], port: number, work: string, env: Env, plain?: Plain | null): string[] | null {
  const python = pythonOf(env), file = plain?.put("alone.py", ALONE) ?? join(work, "alone.py");
  if (!python) return null;
  if (!plain) writeFileSync(file, ALONE, { mode: 0o600 });
  return [python, "-I", file, "--tied", String(port), ...words];
}
/** On one machine an engine's processes find each other over 127.0.0.1. Without this some listen on the machine's network address. */
const LOOPBACK = { GLOO_SOCKET_IFNAME: "lo", NCCL_SOCKET_IFNAME: "lo" };

/** Two cards of one name with another memory are two cards. A driver keeps a little of it for itself, so a tenth is no difference. */
const otherMemory = (then: number | null | undefined, now: number | null): boolean => !!then && now !== null && Math.abs(now / then - 1) > 0.1;
/** Why this machine may not serve it yet, or null. A GPU or a driver that was not read is no change. */
export function changedSince(work: string, m: Report, on = ON): "gpu_changed" | "driver_changed" | null {
  let then: StepMachine;
  try { then = JSON.parse(readFileSync(join(work, on), "utf8")) as StepMachine; } catch { return null; }
  const now = machineOfReport(m), differs = (k: keyof StepMachine) => then[k] != null && now[k] !== null && then[k] !== now[k];
  return differs("maker") || differs("name") || differs("count") || otherMemory(then.memory_gb, now.memory_gb) ? "gpu_changed" : differs("driver") ? "driver_changed" : null;
}

/** What a file is by its size, its time and its place on the disk, or null where there is none. */
const lies = (path: string): (string | number)[] | null => { try { const s = statSync(path); return [s.size, s.mtimeMs, s.ctimeMs, s.ino]; } catch { return null; } };
/** Whether this is the name of something in this folder. A name with a drive (`D:x`) is none, and neither is one that leads out of it. `on`: the paths of the system that the folder lies on. */
export function nameInside(folder: string, name: unknown, on: typeof posix = process.platform === "win32" ? win32 : posix): name is string {
  if (typeof name !== "string" || name === "" || on.parse(name).root !== "") return false;
  const from = on.relative(folder, on.resolve(folder, name));
  return from !== "" && !on.isAbsolute(from) && from.split(on.sep)[0] !== "..";
}
/** The names that a company's own files had in this folder when they were compared last. A note that does not name every file of the kit, and only those, says nothing. */
function namedBefore(kit: StepKit, folder: string, files: unknown): StepKit | null {
  const own = kit.step.model.files;
  if (!Array.isArray(files) || files.length > 20_000) return null;
  const all = files as Piece[], ok = all.every(f => nameInside(folder, f?.path) && own.some(o => o.sha256 === f.sha256 && o.bytes === f.bytes)) && own.every(o => all.some(f => f.sha256 === o.sha256));
  return ok ? withNames(kit, all.map(({ path, sha256, bytes }) => ({ path, sha256, bytes }))) : null;
}
/**
 * The model's files, whole the first time. Later starts look only whether size, time and place of each are still the same.
 * What comes back is the kit to go on with, as from holdModel.
 */
export async function heldModel(kit: StepKit, folder: string, work: string, io: Io): Promise<StepKit> {
  const own = ownModel(kit.step.model), note = join(work, MODEL);
  const print = (k: StepKit, at: (path: string) => (string | number)[] | null = path => lies(join(folder, path))): string | null => {
    const all = k.step.model.files.map(f => [f.path, at(f.path)] as const);
    return all.some(([, is]) => is === null) ? null : createHash("sha256").update(JSON.stringify([kit.manifest_sha256, folder, ...all.map(([path, is]) => [path, ...is!])])).digest("hex");
  };
  try {
    const said = JSON.parse(readFileSync(note, "utf8")) as { print?: unknown; files?: unknown }, was = own ? namedBefore(kit, folder, said.files) : kit;
    if (was !== null && typeof said.print === "string" && said.print === print(was)) return was;
  } catch { /* never held here */ }
  // How they lie before they are read, for one that changes while it is read. A company's own have no name yet, so every file that could be one is looked at.
  const before = new Map((own ? (await namesHere(kit.step.model.files, folder, io.signal, true)).found : kit.step.model.files).map(f => [f.path, lies(join(folder, f.path))]));
  const held = await holdModel(kit, folder, io), now = print(held);
  if (now !== null && now === print(held, path => before.get(path) ?? null)) try { writeFileSync(note, JSON.stringify({ print: now, ...(own && { files: held.step.model.files }) }), { mode: 0o600 }); } catch { /* It is held again next time. */ }
  return held;
}

const free = (port: number): Promise<boolean> => new Promise(done => {
  const s = createServer();
  s.once("error", () => done(false));
  s.listen({ port, host: "127.0.0.1", exclusive: true }, () => s.close(() => done(true)));
});

/** Two limits of an ordinary machine that end a server for many users, by what the system itself says of them. Its words are looked for and never handed on. */
function tooSmall(log: string): string {
  let end: string;
  try { const b = readFileSync(log); end = b.subarray(Math.max(0, b.length - 65_536)).toString("latin1"); } catch { return ""; }
  if (/Too many open files|EMFILE/.test(end)) return " This shell allows too few open files at once. Raise that with ulimit -n 65536 in the same shell, then start it again.";
  if (/\/dev\/shm|shared memory|shm_open/i.test(end) && /No space left on device|ENOSPC|Bus error/.test(end)) return " The shared memory of this container is too small. Start the container with more of it, as with docker run --shm-size 8g, then start it again.";
  return "";
}

/** So many of its last lines a person reads in the terminal. The rest is in the log. */
const SHOWN = 12;
/** A server that ended by itself: the kit can be at fault as well as the machine, and the model without it is as it was. */
const brokeSays = (kit: StepKit, ready: boolean): string => `Nothing of yours was changed, and your model without the kit runs as before. ${ready ? "Start it once more. If it ends again" : "This can be a fault of the kit itself. If the log names nothing that is missing or in use on this machine"}, leave the kit out and tell RightNow the run's ID: ${kit.manifest.run_id}.`;

export interface Served { seconds: number; log: string; ready: boolean; stopped: boolean }
export async function serveStep(kit: StepKit, s: StepServe, model: string, port: number, o: { io: Io; env: Env; work: string; readyMs?: number; stopMs?: number; onReady?: () => void; plain?: Plain | null; second?: readonly Piece[] | null; /** The person's own words behind the sealed ones, each held to its form (kit/step-texts.ts). */ more?: readonly string[]; /** Asked for the port once it is well, and every five seconds after, where nothing else says who reaches it. */ reach?: readonly string[]; /** Where no /proc lists what is open: where the server's programs listen for other machines (listens.ts listensAway). */ away?: (pid: number, port: number, answers: boolean) => ReturnType<typeof listensAway> }): Promise<Served> {
  // The server gets the model's own files and nothing that lies beside them.
  const { io, env, plain } = o, log = join(o.work, LOG), base = plain?.home ?? o.work, place = moreThan(kit.step.model.files, model) ? join(base, SERVED) : null, second = o.second ? join(base, SECOND) : null, sealed = commandOf(plain?.kit ?? kit, s, place ?? model, port, env, second ?? ""), plainly = sealed && [...sealed, ...o.more ?? []], own = plainly && s.table ? tableOf(plainly, plain?.kit ?? kit, s.table, place ?? model, env) : plainly, behind = own && s.alone ? aloneOf(own, port, o.work, env, plain) : own, words = behind && (plain?.words(behind) ?? behind);
  if (!words) throw new CliError("kit_step_failed", "What starts this kit's server was not found on this machine's PATH.", "machine", `Nothing ran. ${withRuntime(kit)}`);
  const reach = o.reach ?? (process.platform === "linux" ? [] : ownAddresses());
  if (!(await free(port)) || (await answersAt(port, reach)).length > 0) throw new CliError("port_taken", `Port ${port} on this machine is taken.`, "refused", "Nothing was started. Choose another one with -- --port N, or stop what uses it yourself.");
  return gpuStep(async () => {
    if (place) layOut(kit.step.model.files, model, place);
    if (second) layOut(o.second!, base, second, { "config.json": kit.step.second!.config });
    // A folder for its passing files, empty at each start and its own, as the machines have it where a kit is measured. Another user's program has one in its home.
    const tmp = plain ? null : join(o.work, OWN_TMP);
    if (tmp) { rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { mode: 0o700 }); }
    const fd = openSync(log, "w", 0o600), started = performance.now(), mark = stepMark(), seconds = () => Math.round((performance.now() - started) / 1000);
    // What it said last, for a start that failed. Never of a server that answered, whose words can be about the person's requests.
    const tail = logTail(env);
    let room = LOG_MAX, stopped = false, ready = false, late = false, over = false, hard: ReturnType<typeof setTimeout> | undefined, left: number[] = [], outside: string[] = [], unseen = false, unsafe: Awaited<ReturnType<typeof notRefused>> | null = null;
    const ending = new AbortController();
    // The log holds what the server says, up to a limit. Losing the log never stops a server.
    const keep = (b: Buffer, pipe: "out" | "err") => { if (!ready) tail.add(b, pipe); if (room <= 0) return; const part = b.subarray(0, room); room -= part.length; try { writeSync(fd, part); } catch { room = 0; } };
    // What listens here before the server is there: a program that it leaves under another parent is known by what came up since.
    // With a user of its own every listen of that user is the kit's, and in a network of its own nothing of it is reached from here.
    const before = process.platform === "linux" && !plain && !s.alone ? listening() : null, leftOf = (pids: readonly number[]): Left | undefined => (before ? { pids: strays(pids, adopted), before } : undefined);
    // Those of them that held a door which did not refuse, with their start: named at the end where they still run, never ended here.
    let strayed: [number, string][] = [];
    const holders = (them: Left, holds: (one: Left) => boolean): [number, string][] => them.pids.filter(pid => holds({ pids: [pid], before: them.before })).flatMap(pid => { const at = startOf(pid); return at === null ? [] : [[pid, at] as [number, string]]; });
    // What the server leaves under another parent comes to this CLI from here on, where the system allows it: then it is the server's alone.
    // Only until it is ready: no later look asks for it, and each such program that ended would stay with this CLI, over but never let go.
    const adopted = before !== null && adopt();
    let holding = adopted;
    const release = () => { if (holding) { holding = false; unadopt(); } };
    // Where no /proc lists what runs (macOS, Windows), its programs are known by its mark, and on Windows by a job that holds
    // them all, also what one of them started through a program that ended since: there its words run only once the job holds what starts them.
    const ran = (() => {
      try {
        const cwd = plain?.home ?? o.work, own = { ...(plain?.env(checkEnv(env, mark)) ?? checkEnv(env, mark)), ...(tmp && { TMPDIR: tmp, TEMP: tmp, TMP: tmp }), ...(process.platform === "linux" && LOOPBACK) };
        return process.platform === "win32" ? startHeld(words, { cwd, env: own, tied: !!s.alone }) : { child: spawn(words[0]!, words.slice(1), { cwd, env: own, stdio: [s.alone ? "pipe" : "ignore", "pipe", "pipe"], detached: true }), job: null };
      } catch (e) { release(); throw e; }
    })();
    const child = ran.child, mine: Mine = { job: ran.job, mark };
    // Without a job nothing of it ran, and nobody could say which programs are its own.
    if (process.platform === "win32" && !mine.job) unseen = true;
    // Held open while this CLI lives: the starter stops the server when it closes, however this CLI ends.
    child.stdin?.on("error", () => { /* it ended */ });
    child.stdout!.on("data", (b: Buffer) => keep(b, "out"));
    child.stderr!.on("data", (b: Buffer) => keep(b, "err"));
    const group = (sig: NodeJS.Signals) => {
      const pid = child.pid;
      if (!pid) return;
      if (process.platform === "win32") { if (mine.job?.end()) return; void endTreeOnWindows(pid).then(ended => { if (!ended) child.kill(); }); return; }
      try { process.kill(-pid, sig); } catch { /* gone */ }
      // Off Linux, what left its group and its tree is known by its mark, and ends with it.
      if (process.platform !== "linux") void programsAway(pid, mine).then(now => { for (const one of now?.all ?? []) if (one !== pid && one !== process.pid) try { process.kill(one, sig); } catch { /* gone */ } });
    };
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
    // In a network of its own nothing of the kit is reached from outside, and its starter lets nobody look into it. What is
    // left to see there is this machine's own port, whoever holds it.
    const open = (marks = false): boolean => {
      if (processes && !over && !stopped && outside.length === 0 && !unseen) {
        // When it first answers, what it left under another parent is looked at too; later, only its own (a program of the person's may start meanwhile).
        const pids = processes.look(marks), them = marks ? leftOf(pids) : undefined, seen = listensOutside(s.alone ? [] : pids, port, plain?.id, them);
        outside = seen ?? [];
        unseen = seen === null;
        if (them && outside.length > 0) strayed = holders(them, one => (listensOutside([], port, null, one) ?? []).some(at => outside.includes(at)));
      }
      if (outside.length > 0 || unseen) stop();
      return outside.length > 0 || unseen;
    };
    // Where no /proc lists what is open (macOS, Windows), the system's own lists say it, and so does this port at this machine's
    // own addresses: looked at when it first answers and every five seconds, as above. A list that cannot be read stops it too.
    const away = o.away ?? (process.platform === "linux" ? null : (pid: number, at: number, answers: boolean) => listensAway(pid, at, answers, mine));
    let busy = false, answered = false;
    const far = async (): Promise<boolean> => {
      while (busy) await Bun.sleep(50);
      const pid = child.pid;
      if ((away || reach.length > 0) && pid && !over && !stopped && outside.length === 0 && !unseen) {
        busy = true;
        try {
          const [at, seen] = await Promise.all([answersAt(port, reach), away && !s.alone ? away(pid, port, answered) : [] as string[]]);
          if (!over && !stopped && outside.length === 0 && !unseen) { outside = [...new Set([...at, ...seen ?? []])]; unseen = seen === null; }
        } finally { busy = false; }
      }
      if (outside.length > 0 || unseen) stop();
      return outside.length > 0 || unseen;
    };
    const watch = processes || away || reach.length > 0 ? setInterval(() => { open(); if (!busy) void far(); }, 5_000) : undefined;
    const ended = new Promise<number | null>((done, fail) => { child.once("exit", code => { over = true; done(code); }); child.once("error", fail); });
    // What it said last can arrive after its end. A program that it left behind may hold the pipe open, so this waits a moment and no longer.
    const spoken = new Promise<void>(done => child.once("close", () => done()));
    let code: number | null;
    try {
      const wait = (async () => {
        for (const until = started + (o.readyMs ?? s.ready_s * 1000); !over && !stopped;) {
          const ok = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2_000), redirect: "error" }).then(r => r.status === 200, () => false);
          answered ||= ok;
          if (ok && open(true)) return;
          if (ok && !over && !stopped) {
            if (await far()) return;
            const asks = [...SERVERS.find(e => e.engine === kit.step.runtime.name)?.asks ?? [], ...s.refuses], said = await notRefused(`http://127.0.0.1:${port}`, asks, ending.signal);
            if (over || stopped || outside.length > 0 || unseen) return;
            if (said.took.length + said.silent.length > 0) { unsafe = said; stop(); return; }
            // Where else its programs listen on this machine's own addresses is reached as its own door is: asked the same.
            // So is every door that what it left under another parent opened since it started. A program that nobody may look into stops it, as the look does.
            const known = processes && asks.length > 0 && !s.alone ? processes.look() : [], them = leftOf(known), doors = processes && asks.length > 0 ? listensHere(known, port, plain?.id, them) : [];
            if (doors === null) { unseen = true; stop(); return; }
            for (const door of doors) {
              const there = await notRefusedBeside(`http://${door}`, asks, ending.signal), there_ = (names: string[]) => names.map(n => `${n}, at ${door}`);
              if (over || stopped) return;
              if (there.took.length + there.silent.length > 0) {
                unsafe = { took: there_(there.took), silent: there_(there.silent) };
                if (them) strayed = holders(them, one => listensHere([], port, null, one)?.includes(door) ?? false);
                stop();
                return;
              }
            }
            ready = true;
            release();
            o.onReady?.();
            return;
          }
          if (performance.now() > until) { late = true; stop(); return; }
          await Bun.sleep(250);
        }
      })();
      code = await ended;
      await Promise.race([spoken, new Promise(done => setTimeout(done, 1_000))]);
      await wait;
      if (processes) left = await processes.end(2_000, 30_000);
      else if (process.platform !== "linux" && child.pid) left = await endAway(child.pid, mine, 2_000, 30_000);
      left = [...left, ...strayed.filter(([pid, at]) => startOf(pid) === at && !left.includes(pid)).map(([pid]) => pid)];
    } catch {
      throw new CliError("kit_step_failed", "The kit's server could not start.", "machine", `Its log: ${log}. ${withRuntime(kit)}`, { data: { log } });
    } finally {
      clearTimeout(hard);
      clearInterval(watch);
      mine.job?.close();
      release();
      for (const sig of signals) process.off(sig, pressed);
      io.signal?.removeEventListener("abort", pressed);
      closeSync(fd);
      for (const made of [place, second, tmp]) if (made) try { rmSync(made, { recursive: true, force: true }); } catch { /* The next start takes it away. */ }
    }
    const held = left.length === 0 ? "" : ` These programs of it still run and may hold the GPU: ${left.join(", ")}. To end them: ${process.platform === "win32" ? `taskkill /F ${left.map(pid => `/PID ${pid}`).join(" ")}` : `kill -9 ${left.join(" ")}`}`, small = stopped ? "" : tooSmall(log), data = { log, ...(left.length > 0 && { still_running: left }) };
    if (s.alone && code === NO_NETWORK && !ready) throw new CliError("start_refused", "This machine cannot give the kit's server a network of its own, so it does not run.", "refused",
      "The kit's engine opens ports that other machines could reach, so it starts only in a closed network. Many containers allow none, and some systems allow it only to an administrator. Start it outside a container, or ask the machine's administrator to allow user namespaces. No program of the kit is running.",
      { data: { ...data, needs: "own_network" }, retry: false });
    if (s.table && code === OTHER_LIST && !ready) throw new CliError("start_refused", "The list of the model's words that comes out here is not the one that the kit was measured with, so the kit's server did not start.", "refused",
      `Either the model folder is another copy, or the library that reads it is another version. ${withRuntime(kit, env)}\nIf it stays so: ${getModel(kit)}\nNo program of the kit is running. Its log: ${log}.`, { data: { ...data, needs: "same_word_list" }, retry: false });
    if (s.table && code === NO_LIBRARY && !ready) throw new CliError("start_refused", "This Python lacks the library that reads the model's words, so the kit's server did not start.", "refused",
      `${withRuntime(kit, env)}\nNo program of the kit is running. Its log: ${log}.`, { data: { ...data, needs: "library" }, retry: false });
    if (outside.length > 0) throw new CliError("kit_step_failed", "The kit's server could be reached from other machines, so it was stopped.", "machine",
      `It listened on ${outside.join(", ")}. It may listen only on 127.0.0.1. Do not start it again. Its log: ${log}.${held}`, { data: { ...data, listened_on: outside }, retry: false });
    if (unseen) throw new CliError("kit_step_failed", "This system does not let rightnow see where the kit's server listens, so it was stopped.", "machine",
      `Nobody could say whether other machines reach it. Start it from the shell of the user that owns it. Its log: ${log}.${held}`, { data: { ...data, needs: "sight_of_its_ports" }, retry: false });
    const no = unsafe as { took: string[]; silent: string[] } | null;
    if (no) throw new CliError("kit_step_failed", no.took.length > 0 ? `The kit's server did what a safe server refuses (${no.took.join(", ")}), so it was stopped.` : `The kit's server gave no answer to a safety question (${no.silent.join(", ")}), so it was stopped.`, "machine",
      `${no.took.length > 0 ? "Nobody but this check asked it. Do not start it again, and tell RightNow the run's ID." : "Start it once more. If it happens again, tell RightNow the run's ID."} Its log: ${log}.${held}`, { data: { ...data, ...no }, ...(no.took.length > 0 && { retry: false }) });
    if (late || !stopped) {
      const last = ready || ownModel(kit.step.model) ? [] : tail.lines(), what = `Its log: ${log}.${small || ` ${brokeSays(kit, ready)}`}${held}`, with_ = { ...data, ...(last.length > 0 && { log_tail: last }) };
      if (last.length > 0) for (const l of ["The last lines of its log:", ...last.slice(-SHOWN).map(l => `  ${l}`)]) io.err(l);
      if (late) throw new CliError("kit_step_timeout", `The kit's server did not answer within ${s.ready_s} s and was stopped.`, "machine", what, { data: with_ });
      throw new CliError("kit_step_failed", ready ? "The kit's server ended by itself." : "The kit's server ended before it answered.", "machine", what, { data: { ...with_, ...(code !== null && { exit_code: code }) } });
    }
    if (held) throw new CliError("kit_step_failed", "The kit's server left programs running.", "machine", `Its log: ${log}.${held}`, { data });
    return { seconds: seconds(), log, ready, stopped };
  });
}
