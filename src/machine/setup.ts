import { stat } from "node:fs/promises";
import { join } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { homeFolder } from "../core/files.ts";
import { hfSeen, hfStart, type HfStart } from "../hf-line.ts";
import { cacheRoot } from "../kit/uk.ts";
import { GB } from "../core/size.ts";
import { GPU_GONE, heardNow, keepOpened, openedNow, insideHere, ownRoot, type Opened, type Wider, widerNow } from "../own/able.ts";
import { hostFree, ownCommand, ownPythonToday, ownRefusesToday } from "../own/road.ts";
import { allWorking, doctor, doctorReader, doctorVersions, driverNotice, ENGINE_START_MS, gradeOf, LOCAL_COMPUTE, readLibrary, rememberGpuNumbers, runLocal, runNamed, typeOf, type Report, type Run, type VersionRead } from "./doctor.ts";
import { hfRoots } from "./hf.ts";
import { kitDestination, readyFor } from "./ready.ts";
import { acceleratorRows, devices, systemDevices, type SystemDevices } from "./setup-devices.ts";
import { readLimits } from "./setup-limits.ts";
import { readModel, type ModelRead } from "./setup-model.ts";
import { memoryBytes, mounts, Reads } from "./setup-read.ts";
import { fromReport, toolCards, type ToolCard } from "./setup-tools.ts";
import { readVolumes, type Places, type Room } from "./setup-volumes.ts";

type Machine = Report & { own_wall?: string; lending?: ReturnType<NonNullable<ReturnType<typeof ownCommand>>["lendingForDoctor"]> };
type Request = { until: number; systemOnly?: boolean } & ({ look: "machine" | "versions" | "download" } | { look: "model"; id: string; revision?: string; roots: ReturnType<typeof hfRoots> });
type Reply = { machine: Machine; working: boolean; fallback?: ToolCard[] } | { tools: ToolCard[] } | { model: ModelRead } | { version: string | null | undefined }
  | VersionRead | { hf: HfStart } | { done: boolean } | { timedOut: true };

/** Doctor and setup share this check, including when the lending record arrives after the device reading. */
function gpuCheck(machine: Machine) {
  const gpu = machine.checks.find(c => c.id === "gpu");
  if (gpu && !machine.gpu && machine.gpu_driver?.state === "compute_unknown" && machine.lending && "run_id" in machine.lending && gpu.why !== GPU_GONE.join(" "))
    gpu.why = LOCAL_COMPUTE;
  return gpu;
}

async function localWarnings(machine: Machine, until: number, pending: (partial: Machine) => void) {
  const command = ownCommand();
  if (!command || !machine.gpu || machine.own_run || machine.own_wall) return;
  // This look opens no address. Where RightNow's answer could change a no, it says so and names the command that asks.
  const ask = command.asksNobody();
  // The no-start form checks for a compiler file. Only connect does the build.
  // Where a run goes on without a compiler, a missing one refuses nothing. It stays a line of this check.
  const lacks: { reason: string; says: string }[] = [], refuses = await ownRefusesToday(process.env, machine.gpu, { asks_nobody: true, ask, note: what => { lacks.push(what); } });
  for (const compiler of [...lacks, ...refuses].filter(r => r.reason === "no_compiler")) {
    const row = { id: "compiler", state: "false" as const, value: "missing", why: compiler.says };
    machine.checks.push({ ...row, result: gradeOf(row, machine.gpus !== null, 0) });
  }
  if (refuses[0]) {
    const sure = refuses.filter(r => !r.unheard), says = sure.length ? sure : refuses;
    machine.own_run = { open: sure.length ? false : null, reason: says[0]!.reason, says: says.map(x => x.says).join(" ") };
    return;
  }
  machine.own_wall = command.wallBefore(process.env);
  // Keep the wall and the other checks even if the Python reading outlasts the worker.
  pending({ ...machine, checks: [...machine.checks, { id: "own_python", state: "unknown", result: "warn", value: null,
    why: "Whether your Python fits a run here is not known." }] });
  const python = await ownPythonToday(process.env, undefined, { ask, maker: machine.gpu.vendor, target: typeOf(machine.gpu), starts: "system" });
  if (python) machine.own_python = python;
}

/** The older CLI, Python metadata and snapshot readers use synchronous filesystem calls. Keep them off
 * both the terminal and MCP event loops. The same entry works from source and the single-file executable. */
async function blocking(request: Request, send: (reply: Reply) => void) {
  if (request.look === "versions") {
    if (await doctorVersions(request.until, send, request.systemOnly)) send({ timedOut: true });
    return;
  }
  if (request.look === "download") {
    const ms = request.until - Date.now();
    if (ms <= 0) return send({ timedOut: true });
    const signal = AbortSignal.timeout(ms);
    const hf = await hfStart(process.env, signal, hfSeen);
    return send(signal.aborted || Date.now() >= request.until ? { timedOut: true } : { hf });
  }
  // The parent also needs these readings for the display. Only it opens the device nodes.
  const hardware = request.look === "machine" && process.platform === "linux"
    ? new Promise<SystemDevices>(resolve => parentPort!.once("message", resolve)) : undefined;
  const run = doctorReader(request.systemOnly ? runLocal : runNamed, request.until, () => send({ timedOut: true }), hardware);
  if (request.look === "model") {
    const model = readModel(request.id, request.roots, request.revision);
    const windows = insideHere() ? hostFree(process.env) : undefined;
    send({ model: { ...model, windows } });
    if (model.library) send({ version: await readLibrary(model.library, run) });
    return;
  }
  const tools = toolCards(run, process.platform, cards => send({ tools: cards }));
  const machine: Machine = await doctor(run);
  const working = !!machine.gpu && allWorking(machine.gpu, machine.gpus ?? null);
  const lending = ownCommand()?.lendingForDoctor(process.env);
  if (lending) machine.lending = lending;
  // Even a partial report needs the waiting run before it can suggest another computer.
  gpuCheck(machine);
  send({ machine, working, fallback: fallbackCards(machine) });
  await localWarnings(machine, request.until, partial => send({ machine: partial, working }));
  send({ machine, working });
  await tools;
}

if (!isMainThread && workerData?.rightnowSetup && parentPort) {
  const send = (reply: Reply) => parentPort!.postMessage(reply);
  // What RightNow's word opened here was asked by the thread that began this one.
  keepOpened((workerData.opened as Opened | undefined) ?? {}, (workerData.wider as Wider | undefined) ?? {}, workerData.heard === true);
  void blocking(workerData.rightnowSetup, send).then(() => send({ done: true }), () => send({ done: false }));
}

async function isolated(f: Reads, request: Request, receive: (reply: Reply) => void, hardware?: Promise<SystemDevices>) {
  let child: Worker | undefined;
  try {
    return await f.get(() => new Promise<boolean>(done => {
      child = new Worker(new URL(import.meta.url), { workerData: { rightnowSetup: request, opened: openedNow(), wider: widerNow(), heard: heardNow() } });
      if (hardware) void hardware.then(system => {
        if (!f.late) child?.postMessage(system);
      }).catch(() => done(false));
      child.on("message", (message: Reply) => {
        if ("done" in message) done(message.done);
        else if (!f.late) receive(message);
      });
      child.once("error", () => done(false));
      child.once("exit", () => done(false));
    }));
  } finally {
    child?.unref();
    void child?.terminate();
    child = undefined;
  }
}

interface Options {
  model?: string; revision?: string; kitDir?: string; systemOnly?: boolean;
  /** A fixture tree replaces the entire host, including its tools, home, caches and mount points. */
  root?: string; places?: Partial<Places>; run?: Run; space?: Room; budgetMs?: number; report?: Report;
  /** For how long a GPU that stands here may let its driver's tool wait. 0: no second reading. */ patientMs?: number;
  /** Hears that a second reading begins, and whether it waits for Windows. */ waits?: (inWindows: boolean) => void;
  download?: () => Promise<HfStart>; windows?: number | null;
}

const BUDGET = 1600, WORKER_GRACE = 280;
/** A driver that nothing keeps loaded starts anew for each question of its tool, and that takes longer than all other readings together. rightnow connect waits as long. */
const PATIENT = 20_000;
function unknown(os: string): Machine {
  return { os, gpu: null, gpus: null, free_gpus: null, engine: null,
    checks: ["os", "gpu", "engine", "python3", "systemd", "disk", "user"].map(id => ({
      id, state: "unknown", value: id === "os" ? os : null, result: "warn", why: "This reading is not known.",
    })) };
}

export interface DisplayRead {
  systemOnly?: boolean;
  hardware?: Promise<SystemDevices>;
  files: Reads; until: number; tools: Map<string, ToolCard[]>; working?: boolean; incomplete?: boolean; timedOut?: boolean;
  fallback?: ToolCard[];
  versions?: { files: Reads; done: ReturnType<typeof readVersions> };
}
// A slow optional query cannot erase the inventory or the other tool's answers.
function remember(view: DisplayRead, cards: ToolCard[]) {
  const tool = cards[0]?.tool;
  if (tool && !view.files.late) view.tools.set(tool, cards);
}

async function readVersions(files: Reads, systemOnly?: boolean) {
  const readings: VersionRead[] = [];
  let timedOut = false;
  const complete = await isolated(files, { look: "versions", systemOnly, until: Date.now() + ENGINE_START_MS }, reply => {
    if ("timedOut" in reply) timedOut = true;
    if ("check" in reply) readings.push(reply);
  });
  return { readings, timedOut: timedOut || files.late, complete };
}

export async function displayReport(view: DisplayRead): Promise<Machine> {
  let machine = unknown(process.platform);
  // Leave time for a child at its deadline to stop and post its answer.
  const files = new Reads("", ENGINE_START_MS + WORKER_GRACE);
  view.versions = { files, done: readVersions(files, view.systemOnly) };
  const complete = await isolated(view.files, { look: "machine", systemOnly: view.systemOnly, until: view.until }, reply => {
    if ("tools" in reply) remember(view, reply.tools);
    if ("timedOut" in reply) view.timedOut = true;
    if ("machine" in reply) { machine = reply.machine; view.working = reply.working; view.fallback ??= reply.fallback; }
  }, process.platform === "linux" ? view.hardware ?? systemDevices(view.files) : undefined);
  view.incomplete = !complete;
  return machine;
}

function fallbackCards(machine: Report) {
  // The system readings are already present and have no tool indexes to join.
  if (machine.gpu_driver?.state === "no_tool" || machine.gpu_driver?.state === "compute_unknown") return [];
  if (machine.gpu) return [...fromReport(machine.gpu, machine.gpus, null, machine.gpu_list),
    ...(machine.other_gpus ? fromReport(machine.other_gpus.gpu, machine.other_gpus.gpus, null) : [])];
  return machine.gpu_by_driver ? fromReport(machine.gpu_by_driver, null, null) : [];
}

/**
 * Display only. The kit, run and check paths keep using their original Report and GPU selection. Where a GPU stands in this
 * computer and its tool was only too slow for the short reading, everything is read once more with the time that it needs:
 * a late answer is never told as no GPU.
 */
export async function readSetup(o: Options = {}) {
  const { slow, inWindows, ...first } = await readOnce(o), patient = o.patientMs ?? (o.root || o.budgetMs ? 0 : PATIENT);
  if (!patient || first.machine.gpu || !slow) return first;
  o.waits?.(inWindows);
  const { slow: _, inWindows: __, ...second } = await readOnce(o, patient);
  return second;
}
async function readOnce(o: Options, patient = 0) {
  const fixture = !!o.root, os = o.report?.os ?? (fixture ? "linux" : process.platform);
  const budget = patient || Math.min(o.budgetMs ?? BUDGET, BUDGET), f = new Reads(o.root ?? "", budget);
  const until = Date.now() + Math.max(1, budget - WORKER_GRACE);
  const view: DisplayRead = { files: f, until, tools: new Map(), systemOnly: o.systemOnly };
  try {
    const home = fixture ? f.path("/home") : homeFolder(), roots = fixture ? hfRoots({}, home) : hfRoots(process.env);
    const places: Places = {
      home, work: fixture ? f.path("/work") : ownRoot(process.env),
      cache: fixture ? f.path("/cache") : join(cacheRoot(), "rightnow"),
      hub: roots[0]!.path, kit: fixture ? f.path("/kit") : process.cwd(), ...o.places,
    };
    if (o.places?.hub) roots[0]!.path = places.hub;
    if (o.kitDir !== undefined) places.kit = kitDestination(o.kitDir, () => true);
    const directory = o.kitDir === undefined ? true : f.get(async () => (await stat(places.kit).catch(() => null))?.isDirectory() ?? false);
    const linux = os === "linux", inWindows = fixture ? o.windows !== undefined : linux && insideHere();
    const table = linux ? f.text("/proc/self/mountinfo").then(mounts) : Promise.resolve([]);
    const hardware: Promise<SystemDevices> = linux ? systemDevices(f, inWindows) : Promise.resolve({ observations: [], known: false });
    if (linux) view.hardware = hardware;
    const limits = table.then(all => readLimits(f, all, linux));
    let version: string | null | undefined;
    const model = Promise.withResolvers<ModelRead | null>();
    const metadata = (async () => {
      if (!o.model) return model.resolve(null);
      if (fixture) return model.resolve({ ...readModel(o.model, roots, o.revision), windows: o.windows });
      // Start locating the files as soon as the index is read. Python can answer separately.
      await isolated(f, { look: "model", id: o.model, revision: o.revision, roots, until }, reply => {
        if ("model" in reply) model.resolve(reply.model);
        if ("version" in reply) version = reply.version;
        if ("timedOut" in reply) view.timedOut = true;
      });
      model.resolve(null);
    })();
    const look = fixture ? f.get(async () => {
      if (o.run) await toolCards(doctorReader(o.run, until, () => { view.timedOut = true; }), os, group => remember(view, structuredClone(group)));
      return o.report;
    }) : doctor(view);
    // The check of the home disk has asked Windows already. Unread there, no disk of this Linux is told by its own figure alone.
    const drive = inWindows ? Promise.resolve(look).then(r => { const gb = r?.checks.find(c => c.id === "disk")?.value; return fixture ? o.windows ?? null : typeof gb === "number" ? gb * GB : null; }) : undefined;
    const storage = table.then(all => readVolumes(f, all, places, model.promise, o.space, drive));
    const [system, { incomplete, ...resources }, disks, snapshot, valid, result] = await Promise.all([hardware, limits, storage, model.promise, directory, look, metadata]);
    if (valid === false) kitDestination(places.kit, () => false);
    let machine: Machine = result ?? o.report ?? unknown(os);
    if (!fixture && view.incomplete === undefined && !f.late) {
      const copy = structuredClone(machine);
      if (await f.get(async () => { await localWarnings(copy, until, partial => { if (!f.late) machine = partial; }); return true; })) machine = copy;
    }
    rememberGpuNumbers(machine);
    const working = view.working ?? (!!machine.gpu && allWorking(machine.gpu, machine.gpus ?? null));
    const cards = [...view.tools.keys()].sort().flatMap(tool => view.tools.get(tool)!);
    const fallback = view.fallback ?? fallbackCards(machine);
    const rows = acceleratorRows(system, cards);
    if (!cards.length && (machine.gpu || !rows.length)) cards.push(...fallback);
    // Driver files have no tool indexes to join to sysfs. Keep their separate summary at report precision.
    if (machine.gpu_by_driver && fallback.length) {
      const sizes = fallback.map(c => memoryBytes(c.memory));
      const first = sizes[0];
      const memory_gb = first && sizes.every(n => n === first) ? first / 2 ** 30 : null;
      machine = { ...machine, gpu_by_driver: { ...machine.gpu_by_driver, memory_gb } };
    }
    const accelerators = devices(rows, cards);
    const forModel = (hf?: HfStart | null) => o.model && snapshot ? readyFor(o.model, machine, {
      kitDir: o.kitDir, revision: o.revision, hf, library: snapshot.library && version ? { name: snapshot.library, version } : null,
      library_unread: snapshot.library && version === undefined ? snapshot.library : undefined,
      observed: { weights: snapshot.weights, indexed: snapshot.indexed, partial: snapshot.facts.partial, disk: disks.disk },
    }) : undefined;
    let hf: HfStart | null | undefined;
    if (forModel()?.download_line && (!fixture || o.download)) {
      hf = null;
      if (o.download) hf = await f.get(o.download);
      else await isolated(f, { look: "download", until }, reply => {
        if ("hf" in reply) hf = reply.hf;
        if ("timedOut" in reply) view.timedOut = true;
      });
      if (!hf) view.incomplete = true;
    }
    // Finish every short read, including the download command, before joining the version probes.
    const inventoryTimedOut = f.late || !!view.timedOut;
    const versions = await view.versions?.done;
    if (versions) {
      if (!versions.complete) view.incomplete = true;
      for (const { check, engine } of versions.readings) {
        if (engine !== undefined) machine.engine = engine;
        Object.assign(machine.checks.find(c => c.id === check.id)!, check, { result: gradeOf(check, false, 0) });
      }
    }
    const ready = forModel(hf);
    const timed_out = inventoryTimedOut || !!versions?.timedOut;
    const setup = {
      privacy: "stays here" as const, timed_out, readings_complete: !incomplete && !system.incomplete && !view.incomplete && !timed_out && (!o.model || (!!snapshot && !snapshot.facts.partial)),
      accelerators, devices_read: system.known || accelerators.length > 0, ...resources,
      volumes: disks.volumes, model_and_work_share: disks.model_and_work_share, model: snapshot?.facts ?? null,
    };
    const gpu = gpuCheck(machine);
    if (!machine.gpu && gpu && !driverNotice(machine) && (accelerators.length || !setup.devices_read || inventoryTimedOut)) {
      gpu.why = accelerators.length ? "The system sees an accelerator. Check its loaded driver, device access and compute tool." : "The device reading is not known.";
      if (!accelerators.length || inventoryTimedOut) { gpu.state = "unknown"; gpu.result = "warn"; }
    }
    // A timed-out model worker may never return a snapshot. Keep the approved arguments for the local retry.
    const retry = !setup.readings_complete ? { model: o.model, revision: o.revision, kitDir: o.kitDir } : undefined;
    // Where even the list of devices broke off or can't be read, nobody knows yet that none stands here. Inside Windows that list names
    // no GPU, and both its tool and the drive answer through Windows, which takes seconds the first time.
    const slow = inventoryTimedOut && (inWindows || system.observations.length > 0 || cards.length > 0 || !system.known);
    return { machine, setup, ready, working, retry, slow, inWindows };
  } finally { f.stop(); view.versions?.files.stop(); }
}

export type LocalSetup = Awaited<ReturnType<typeof readSetup>>;
