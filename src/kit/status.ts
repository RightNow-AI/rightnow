import { existsSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { upgradeAdvice } from "../api/client.ts";
import type { Command } from "../commands.ts";
import { bool, num, only } from "../core/args.ts";
import { monoOf, realClock } from "../core/clock.ts";
import { CliError, usage } from "../core/errors.ts";
import { homeFolder, inHome, pathArg, positional } from "../core/files.ts";
import { nextLine, nextStep, type Next, type Result } from "../core/output.ts";
import { rows } from "../core/style.ts";
import { notCompared, ownPythonRoot, programOf } from "../own/road.ts";
import { readingFigure, readVerifySnapshot } from "../verify/report.ts";
import { observeDeploy, selectionOf, type DeployObservation, type DeployReader } from "./deploy-start.ts";
import { kitHistory, modelOfKit, type Opened, type ShownModel } from "./history.ts";
import { homeKit, kitFolder, readHome, type ModelRef } from "./home.ts";
import { KIT_KEYS } from "./keys.ts";
import { detachedAlive, hasVerifyOut, kitOpensOnce, liveDetached, openAnyKit, partialVerifyCache, peekAnyKit, PRINT_V, processStart, readVerifyModel, recordedKitDirs, selectedWorker, snapshotRevision, verifyClaimed, verifyOrigin, type LocalKit, type StepKit } from "./local.ts";
import { ID } from "./manifest.ts";
import { foldersAboveSafe, privateFolder, SELF } from "./owner.ts";
import { MANIFEST_FILE, SIGNATURE_FILE } from "./pull.ts";
import { homeModelStatus, loadList, modelMatches, uncertainFolder } from "./run.ts";
import { answerFigures, answerWords, lastAnswer } from "./step-check.ts";
import { pythonKitFolder } from "./step-made.ts";
import { askedWords, gradeWords, judgedOf, measuredWords, rivalWords, setWords } from "./step.ts";
import { verifyRoot, verifyWork, verifyWorkPrivate } from "./uk.ts";

type Saved = { verdict: "verified"; started_utc: string; measured_loads?: number[] } | { verdict: "unknown" } | null;
const sharedPath = (path: string) => process.platform === "win32" && /^[\\/]{2}/.test(path);

/** A folder to look into. A person's own private group may write it, as most Linux systems make every new folder. */
function localPlace(dir: string): boolean {
  if (!isAbsolute(dir) || /^[\\/]{2}|[\p{C}\p{Zl}\p{Zp}]/u.test(dir) || resolve(dir) !== dir) return false;
  try {
    return foldersAboveSafe(dir, SELF) && realpathSync(dir) === dir;
  } catch { return false; }
}

/** Check a kit's folder before even an unread row can show its name. Never follow a recorded link or share. */
const ownLocalFolder = (dir: string): boolean => localPlace(dir) && privateFolder(dir, SELF);
/**
 * Whether only this person can change a kit's folder, for `rightnow uninstall` (leave-kits.ts), which deletes in it. The folder
 * above can be reached over a link, as a home on another disk is. The kit's own folder is never one, and none lies on a network
 * path. Windows has no owner bits here, so there it also has to lie in the person's own home.
 */
export function ownKitFolder(dir: string, env: Record<string, string | undefined> = process.env): boolean {
  try {
    const at = join(realpathSync(dirname(dir)), basename(dir));
    return ownLocalFolder(at) && !/^[\\/]{2}/.test(realpathSync.native(at)) && (SELF.uid !== null || inHome(at, env));
  } catch { return false; }
}

function namesIn(dir: string): string[] {
  try { return readdirSync(dir).sort(); } catch { return []; }
}

/** Only pull's current folder, deploy's run homes and exact paths already kept by this account. `rightnow uninstall` looks here too (leave-kits.ts). */
export function* localFolders(env: Record<string, string | undefined> = process.env, cwd = process.cwd()): Generator<string> {
  const seen = new Set<string>(), home = homeFolder(env), root = join(home, "rightnow");
  function* copy(dir: string, named = false): Generator<string> {
    if (seen.has(dir) || !ownLocalFolder(dir)) return;
    // Windows has no owner bits here. Keep even a damaged folder within this user's own home.
    if (SELF.uid === null) {
      const path = relative(home, dir);
      if (isAbsolute(path) || path === ".." || path.startsWith(".." + sep)) return;
    }
    if (!named && !existsSync(join(dir, MANIFEST_FILE)) && !existsSync(join(dir, SIGNATURE_FILE))) return;
    seen.add(dir);
    yield dir;
  }
  function* pulled(at: string, names: string[]): Generator<string> {
    let selection: ReturnType<typeof readHome> = null;
    try { selection = readHome(at, "lookup"); } catch { /* A damaged home cannot name a folder. */ }
    for (const name of names) {
      if (!kitFolder(name)) continue;
      yield* copy(join(at, name), selection?.current === name || selection?.previous === name);
    }
  }
  if (localPlace(cwd)) {
    yield* copy(cwd);
    yield* pulled(cwd, namesIn(cwd));
  }
  if (localPlace(root)) {
    const names = namesIn(root);
    yield* pulled(root, names);
    for (const run of names) {
      if (!ID.test(run) || kitFolder(run)) continue;
      const at = join(root, run);
      if (localPlace(at)) yield* pulled(at, namesIn(at));
    }
  }
  function* notes(at: string, names: string[], id?: string): Generator<string> {
    for (const name of names) {
      const note = pythonKitFolder(at, name, id);
      if (note) yield* copy(note.dir, basename(note.dir) === "kit-" + note.id);
    }
  }
  const python = ownPythonRoot(env);
  if (python && ownLocalFolder(python)) yield* notes(python, namesIn(python));
  const cache = verifyRoot(env);
  if (!ownLocalFolder(cache)) return;
  for (const id of namesIn(cache)) {
    if (!ID.test(id) || !verifyWorkPrivate(id, env)) continue;
    const work = verifyWork(id, env), names = namesIn(work);
    for (const dir of recordedKitDirs(id, names, env)) yield* copy(dir, basename(dir) === "kit-" + id);
    yield* notes(work, names, id);
  }
}

/** A home can hold several copies. Match its running deploy to this folder without opening any model files. */
function serving(kit: LocalKit, reader?: DeployReader): keyof typeof SERVING {
  const kept = readVerifyModel(kit), pairs = new Map<string, "current">();
  if (kept?.kit_origin === verifyOrigin(kit) && isAbsolute(kept.folder)) pairs.set(selectionOf(kit.dir, kept.folder), "current");
  const seen = observeDeploy(kit.manifest.run_id, [kit.dir, dirname(kit.dir)], pairs, reader);
  if (seen.state === "matched" && seen.folders) return "deploy_running";
  return seen.state === "not_recorded" ? "not_recorded" : "unconfirmed";
}

const SERVING = { deploy_running: "deploy running", not_recorded: "no recorded server", unconfirmed: "serving unconfirmed" };
/** An answer over MCP or under --json stays short enough to be read whole, also where the folders have long names. */
const LIST_MOST = 10, LIST_BYTES = 5_500;

async function localKits(keys: typeof KIT_KEYS, reader: DeployReader | undefined, json: boolean): Promise<Result> {
  const kits: Record<string, unknown>[] = [], lines: string[] = [];
  let more = false;
  for (const dir of localFolders()) {
    if (json && (kits.length === LIST_MOST || Buffer.byteLength(JSON.stringify(kits)) > LIST_BYTES)) { more = true; break; }
    const place = { kit_dir: dir, kit_dir_local: true }, arg = { name: "dir", value: dir };
    let opened: Opened | undefined;
    try {
      if (existsSync(join(dir, MANIFEST_FILE))) opened = await openAnyKit(dir, keys);
    } catch { /* Never show a repair hint, path or identity from a damaged kit. */ }
    if (!ownLocalFolder(dir)) continue;
    if (!opened) {
      const line = nextLine(nextStep(["kit", "check"], arg));
      kits.push({ ...place, state: "unread", line });
      lines.push("This kit could not be read.", "  " + line);
      continue;
    }
    const kit = opened.step ?? opened.kit, { run_id, kit_id, order } = kit.manifest;
    if (kit.dir !== dir) continue;
    const model = modelOfKit(opened).model ?? opened.kit?.uk.model ?? null;
    const name = !model ? "model unknown" : "alias" in model ? "selection " + model.alias : "theirs" in model ? model.says : model.repo;
    const gpu_type = opened.step ? opened.step.step.chip.target : opened.kit.uk.fit.gpu;
    // A step kit's own server leaves no deploy record, so nothing here says whether it runs. One without a server has none.
    const running = !opened.step ? serving(opened.kit, reader) : opened.step.step.serve || opened.step.step.engine ? "unconfirmed" : null;
    const line = nextLine(nextStep(["kit", "status"], arg)), short_id = run_id.slice(0, 8);
    kits.push({ ...place, state: "read", run_id, short_id, kit_id, model, gpu_name: order.gpu_name, gpu_type, serving: running, line });
    lines.push(`${short_id}  ${name}  ${order.gpu_name} (${gpu_type})${running ? "  " + SERVING[running] : ""}`, "  " + line);
  }
  const data = { kits, more, service_checked: false, fresh_verification: false };
  if (kits.length) return { command: "kit status", data, text: lines.join("\n") };
  // The runs of a workspace are listed only after a yes, so an agent gets the question and never a next step.
  const runs = nextStep(["runs"], null), message = "No kits were found in this folder or in ~/rightnow. For one in another folder: rightnow kit status KIT_DIR";
  return { command: "kit status", data: { ...data, message, question: "May I list this workspace's runs to find one?" }, text: message + "\n" + nextLine(runs), ifYes: runs };
}

// Historical only. A recorded folder is usable only for the same signed copy
// and home selection. Never adopt an old report, start a probe or send it.
function savedCheck(kit: LocalKit, ref?: ModelRef, remember?: (pair: string) => void): Saved {
  const unknown = { verdict: "unknown" } as const;
  try {
    const id = kit.manifest.kit_id;
    if (verifyClaimed(id) || liveDetached(id)) return unknown;
    if (!hasVerifyOut(kit)) return partialVerifyCache(kit) ? unknown : null;
    const kept = readVerifyModel(kit);
    const order = kit.manifest.order;
    if (!ref || !kept || kit.uk.needsNewReader || kept.kit_origin !== verifyOrigin(kit) || kept.print_v !== PRINT_V ||
        !kept.hardware || !kept.gpus || kept.hardware.vendor !== order.gpu_vendor ||
        (kit.uk.optimized && kept.engine !== order.engine + " " + order.engine_version) ||
        !isAbsolute(kept.folder) || sharedPath(kept.folder) || kept.print !== ref.print || kept.revision !== snapshotRevision(kept.folder) ||
        modelMatches(kit.uk.model, kept.folder) === "false" || uncertainFolder(kit, kept.folder, kept)) return unknown;
    const saved = readVerifySnapshot(kit);
    const { started_utc, verdict } = saved.measured;
    // The report records whole seconds. Copying an older pass can give it a newer file time.
    if (!saved.matches || verdict !== "verified" || !started_utc ||
        kept.started_ms <= 0 || Date.parse(started_utc) < Math.floor(kept.started_ms / 1000) * 1000 ||
        homeModelStatus(kit, kept.folder, ref) !== "same" || !saved.unchanged() ||
        JSON.stringify(readVerifyModel(kit)) !== JSON.stringify(kept)) return unknown;
    // Old reports can name timing rows without a scheduled answer check.
    // Keep those historical readings separate from any output claim.
    const loads = saved.measured.loads.filter(l => l.confirmed !== false && readingFigure(l.stock) !== null &&
      (!kit.uk.optimized || readingFigure(l.ours) !== null)).map(l => l.in_flight);
    if (remember) remember(selectionOf(kit.dir, kept.folder));
    return { verdict, started_utc, ...(loads.length && { measured_loads: loads }) };
  } catch {
    return unknown;
  }
}

/**
 * What a step kit's own check said on this machine the last time (kit/step-check.ts), or null where none is kept. Which GPU
 * and driver are here now is not read, so that it still stands is not said: `kit check` compares them.
 */
function savedStep(kit: StepKit) {
  const unknown = { verdict: "unknown" } as const, id = kit.manifest.kit_id;
  try {
    if (verifyClaimed(id) || liveDetached(id)) return unknown;
    const a = existsSync(verifyWork(id)) ? lastAnswer(kit, process.env) : null;
    return a && { verdict: a.verdict, reason: a.word, quick: a.quick, started_utc: new Date(a.file.started_epoch * 1000).toISOString().replace(".000Z", "Z"),
      ...answerFigures(a), load: kit.step.judged.load, asked: a.asked, outside: a.outside, says: answerWords(a) };
  } catch {
    return unknown;
  }
}

function soldSlot(kit: LocalKit, ref?: ModelRef, remember?: (pair: string) => void) {
  return { kit_id: kit.manifest.kit_id, ...modelOfKit({ kit }), saved_check: savedCheck(kit, ref, remember) };
}
/** A kit for the person's own program: its lines and its way back. */
function programSlot(kit: StepKit, saved: ReturnType<typeof savedStep>) {
  const program = programOf(kit);
  return program && { order: program.orderData(kit.manifest.order), ...program.linesData(kit.dir, program.linesAfter(saved?.verdict)) };
}
/** What a step kit says of itself, by the names that `kit check` gives it. Every file was compared with its signed list. */
function stepSlot(kit: StepKit) {
  const s = kit.step, saved = savedStep(kit);
  return { kit_id: kit.manifest.kit_id, kit_kind: "step" as const, ...modelOfKit({ step: kit }), kind: s.kind, files: kit.files, bytes: kit.bytes,
    order: kit.manifest.order, answers: s.answers.grade, ...(s.answers.sets !== undefined && { answer_rows: s.answers.sets }), judged: judgedOf(s.judged, s.kind), saved_check: saved, ...programSlot(kit, saved) };
}
type Slot = { sold: ReturnType<typeof soldSlot>; kit?: undefined } | { sold?: undefined; kit: StepKit; step: ReturnType<typeof stepSlot> };
const slot = (o: Opened, ref?: ModelRef, remember?: (pair: string) => void): Slot => o.step ? { kit: o.step, step: stepSlot(o.step) } : { sold: soldSlot(o.kit, ref, remember) };

/** The model's rows: a private kit's selection, the model that a step kit names, else the revision the kit pins. */
function modelRows(value: { model_revision: string | null; model?: ShownModel }): [string, string][] {
  const m = value.model;
  return !m ? [["Revision", value.model_revision ?? "unknown"]] : "alias" in m ? [["Model", `your own files, selection ${m.alias} (${m.files_sha256_prefix})`]]
    : "theirs" in m ? [["Model", m.says]] : m.own ? [["Model", `your own, which this kit calls ${m.repo}`]] : [["Model", m.repo], ["Revision", m.revision ?? "unknown"]];
}

/** Rows whose words go on in the next line before they pass 80 columns. A name or an address is never cut. */
function folded(pairs: readonly (readonly [string, string | null])[]): string[] {
  const kept = pairs.filter((p): p is [string, string] => p[1] !== null), room = 75 - Math.max(...kept.map(([k]) => k.length));
  return rows(kept.flatMap(([key, value]) => {
    const lines = [""];
    for (const word of value.split(" ")) {
      const last = lines.at(-1)!;
      if (last !== "" && last.length + 1 + word.length > room) lines.push(word); else lines[lines.length - 1] = last === "" ? word : `${last} ${word}`;
    }
    return lines.map((l, i): [string, string] => [i === 0 ? key : "", l]);
  }));
}

function describeStep(name: string, { kit, step: value }: Extract<Slot, { kit: StepKit }>, created?: string | null) {
  const s = kit.step, o = value.order, saved = value.saved_check, program = programOf(kit);
  return [...folded([[name, value.kit_id], ["Created", created === undefined ? null : created ?? "unknown"],
    ["Kit", program ? program.KIT_IS : s.kind === "server" ? "a faster server for this model" : "a faster way to compute this model"],
    ["Files", `${kit.files.toLocaleString("en-US")}, all as RightNow signed them, nothing added`],
    ...modelRows(value), ["Made for", program ? program.madeFor(kit) : `${o.gpu_count}x ${o.gpu_name} (${s.chip.target}), ${o.engine} ${o.engine_version}`],
    ...measuredWords(s.judged).map((l, at): [string, string] => [at === 0 ? "Gain" : "", l]), ["", askedWords(s.judged)],
    ...rivalWords(s.judged).map((l): [string, string] => ["", l]), ["", notCompared(kit.manifest.run_id, process.env)],
    ["", s.judged.measured === "theirs" ? "by our judge, from what the run measured on a computer of yours" : "by our judge, on our machine"],
    ["Answers", gradeWords(s.answers.grade)], ["", setWords(s.answers)],
    ...([["Check here", saved === null ? "none found" : saved.verdict === "unknown" ? "unconfirmed" : saved.says],
    ["", saved === null ? "Only a check here says what it is on this machine" : saved.verdict === "unknown" ? null : `${saved.quick ? "a first look" : "the whole test"}, started ${saved.started_utc}`]] as [string, string | null][])]), ...(program && name !== "Previous" ? program.linesText(kit.dir, program.linesAfter(saved?.verdict)) : [])];
}

function describe(name: string, given: Slot | null, created?: string | null) {
  if (!given) return rows([[name, "none"]]);
  if (given.kit) return describeStep(name, given, created);
  const value = given.sold;
  const saved = value.saved_check;
  return rows([[name, value.kit_id], ["Created", created === undefined ? null : created ?? "unknown"], ...modelRows(value),
    ["Saved check", !saved ? "none found" : saved.verdict === "verified" ? "verified, started " + saved.started_utc : "unconfirmed"],
    ["Saved timings", saved?.verdict === "verified" ? loadList(saved.measured_loads ?? []) ?? "load unknown" : null]]);
}

function describeHistory(history: Awaited<ReturnType<typeof kitHistory>>, current: Slot, previous: Slot | null) {
  const lines = ["Selection saved " + (history.selection_saved_utc ?? "at an unknown time"),
    "Local copies by creation time. Each listed kit matched its signed files."];
  for (const entry of history.entries) {
    lines.push("");
    if (entry.selection === "current") lines.push(...describe("Current", current, entry.created_utc));
    else if (entry.selection === "previous") lines.push(...describe("Previous", previous, entry.created_utc));
    else lines.push(...rows([["Other copy", entry.kit_id], ["Created", entry.created_utc ?? "unknown"],
      ...modelRows(entry), ["Saved check", "not read for other copies"]]));
  }
  if (history.partial) lines.push("Partial list. Some folders could not be confirmed or the scan reached its limit.");
  lines.push("Creation times do not show when a kit ran.");
  return lines;
}

/** `alone`: a kit folder that no kit home names, so there is one folder and no home. */
function describeProcess(observation: DeployObservation, alone = false) {
  const line = observation.state === "unsupported" ? "Checking a deploy process requires Linux."
    : observation.state === "not_recorded" ? alone ? "No deploy record found for this folder." : "No deploy record found in the home or either selected folder."
    : observation.state === "unconfirmed" ? "Could not confirm a single deploy process."
    : observation.folders ? `A local process matches the deploy record for the ${observation.folders} kit and model folders.`
    : "A local process matches the deploy record. Its kit and model folders are unconfirmed.";
  return [line, "This check does not identify what serves traffic. Confirm the service before any switch."];
}

/** `kit deploy` alone keeps such a record, and it does not start a step kit. */
const STEP_PROCESS = "This kind of kit is started without a deploy record, so none can match it.";

// The worker can belong to a second copy of this kit. A launch record by
// itself cannot bind the process to this folder and its signed manifest.
function checkProgress(kit: LocalKit) {
  if (process.platform !== "linux") return { state: "unsupported" } as const;
  const unknown = { state: "unconfirmed" } as const;
  try {
    if (verifyClaimed(kit.manifest.kit_id)) return unknown;
    const worker = selectedWorker(kit), kept = readVerifyModel(kit);
    const now = Date.now();
    if (!worker?.start || worker.kit_dir !== kit.dir || !Number.isSafeInteger(worker.started_ms) || worker.started_ms <= 0 ||
        !kept || kept.kit_origin !== verifyOrigin(kit) || !Number.isSafeInteger(kept.started_ms) ||
        kept.started_ms < worker.started_ms || kept.started_ms > now || processStart(worker.pid) !== worker.start ||
        !detachedAlive(worker)) return unknown;
    if (JSON.stringify(selectedWorker(kit)) !== JSON.stringify(worker) ||
        JSON.stringify(readVerifyModel(kit)) !== JSON.stringify(kept) || verifyClaimed(kit.manifest.kit_id) ||
        processStart(worker.pid) !== worker.start || !detachedAlive(worker)) return unknown;
    return { state: "matched", elapsed_s: Math.floor((now - worker.started_ms) / 1000) } as const;
  } catch {
    return unknown;
  }
}

/** The same for a step kit's check. Its record names the kit folder and the very process, and it keeps no other. */
function stepProgress(kit: StepKit): ReturnType<typeof checkProgress> {
  if (process.platform !== "linux") return { state: "unsupported" };
  try {
    const id = kit.manifest.kit_id, worker = liveDetached(id), now = Date.now();
    if (verifyClaimed(id) || !worker?.start || worker.kit_dir !== kit.dir || !Number.isSafeInteger(worker.started_ms) || worker.started_ms <= 0 || worker.started_ms > now) return { state: "unconfirmed" };
    return { state: "matched", elapsed_s: Math.floor((now - worker.started_ms) / 1000) };
  } catch {
    return { state: "unconfirmed" };
  }
}

/** Beside the kits of a home: this read asks RightNow nothing, so whether a newer kit is there is another command's to say. */
const NEWER = "This read asked RightNow nothing. Whether a newer kit of this run is there:";
const newerNext = (home: string): Next => nextStep(["update"], { name: "dir", value: home }, { check: true });

/** The home that names this kit folder as its kit in use or the one before it, or null: a copy that no home names. */
function homeOfKit(kit: string): string | null {
  const home = dirname(kit), h = readHome(home, "lookup"), name = basename(kit);
  return h !== null && (h.current === name || h.previous === name) ? home : null;
}
const LONE = "No kit home names this kit folder, so it has no kit before it.";

// This is the CLI's environment. A running program may have started with another one.
function kitSetting(kit?: StepKit) {
  const off = kit?.step.inputs && process.env.RIGHTNOW_KIT === "off";
  const note = (kit && programOf(kit)?.SET_OFF) ?? "RIGHTNOW_KIT=off is set here. The new lines load the original on restart.";
  return off ? { data: { kit_off: true, kit_setting: note }, lines: [note] } : { data: {}, lines: [] };
}

export function kitStatusCommand(keys = KIT_KEYS, reader?: DeployReader): Command {
  return {
    words: ["kit", "status"],
    summary: "With permission, list local kits and recorded deploy processes or read one kit and its model metadata. saved_check is historical. Null means absent, unknown means unconfirmed. No service or hardware probe, sign-in, download or switch.",
    params: [
      { name: "dir", type: "string", positional: true, description: "Omit to list up to ten local kits. Check data.more for other kits. For details give a kit home or folder. For progress use the exact downloaded kit_dir." },
      { name: "progress", type: "boolean", description: "Ask separately. Check the Linux verification process for this exact kit. Omit history and process. This cannot confirm results, sharing or permission to retry." },
      { name: "history", type: "boolean", description: "With permission, list signed copies by creation time. Check history.partial for omissions. Other copies lack confirmed selection history." },
      { name: "process", type: "boolean", description: "Ask separately before comparing Linux deploy records and processes with the saved checks. Cannot confirm service, traffic or loaded files." },
      { name: "poll-after", type: "number", generated: true, numeric: { minimum: 1, maximum: 30 }, description: "Seconds to wait before one local status read. Use progress or process without history. Keep the same folder." },
    ],
    booleans: ["history", "process", "progress"],
    // The CLI makes no requests. A user-supplied folder can be a mounted share.
    readOnly: true,
    async run(p, io) {
      only(p, ["history", "process", "progress", "poll-after"]);
      const withHistory = bool(p, "history");
      const withProcess = bool(p, "process");
      const progress = bool(p, "progress");
      if (progress && (withHistory || withProcess)) throw usage("Use --progress without --history or --process on the exact kit folder.");
      const pause = num(p, "poll-after", 1, 30);
      if (pause !== undefined && (withHistory || (!progress && !withProcess))) {
        throw usage("Use --poll-after with --progress or --process, without --history.");
      }
      if (pause !== undefined && io.waitCapS !== undefined && pause + 1 > io.waitCapS) {
        throw usage("The pause leaves too little time for this read.", "Wait outside this call. Keep the same folder.");
      }
      if (p.words.length === 2 && !withHistory && !withProcess && !progress) return localKits(keys, reader, io.json || io.entry === "mcp");
      const dir = positional(p, 2, progress ? "kit folder" : "kit home");
      if (!dir.trim()) throw usage(progress ? "Name the exact kit folder." : "Name the kit home.");
      let root = resolve(pathArg(dir));
      if (sharedPath(root)) throw usage(progress ? "Use a local kit folder." : "Use a local kit home.");
      const now = monoOf(realClock);
      const deadline = io.waitCapS === undefined ? Infinity : now() + io.waitCapS * 1000;
      const checkTime = (reserve = 0) => {
        if (pause === undefined) return;
        if (io.signal?.aborted || now() + reserve >= deadline) {
          throw new CliError("call_cancelled", "Stopped waiting for local kit status.", "stopped",
            "Only the status read stopped. No verification or service was stopped.");
        }
      };
      const wait = async (seconds: number) => {
        checkTime(seconds * 1000);
        if (!io.json && io.tty?.err) io.err(`Reading in ${seconds} s. Ctrl-C cancels this read.`);
        const due = now() + seconds * 1000;
        for (let left = due - now(); left > 0; left = due - now()) {
          await realClock.sleep(Math.ceil(left), io.signal);
          checkTime();
        }
      };
      let which = "current" as "current" | "previous" | "given";
      try {
        checkTime();
        if (progress) {
          // The ordinary opener also accepts a home. Never follow a changing
          // home selection or fall back to an adjacent kit for this read.
          if (!existsSync(join(root, MANIFEST_FILE)) || realpathSync(root) !== root) throw new CliError("kit_not_found", "Use the exact kit folder.", "not_found");
          // Bind the signed identity before waiting. Hash the full kit only once, at read time.
          const before = pause === undefined ? undefined : await peekAnyKit(root, keys);
          if (pause !== undefined) {
            await wait(pause);
            if (before?.dir !== root || realpathSync(root) !== root || !existsSync(join(root, MANIFEST_FILE))) {
              throw new CliError("kit_changed", "The kit folder changed.", "refused");
            }
          }
          const found = await openAnyKit(root, keys), kit = found.step ?? found.kit;
          if (kit.dir !== root || realpathSync(root) !== root || (before && kit.manifest_sha256 !== before.manifest_sha256)) {
            throw new CliError("kit_changed", "The kit folder changed.", "refused");
          }
          checkTime();
          const check = found.step ? stepProgress(found.step) : checkProgress(found.kit), setting = kitSetting(found.step);
          checkTime();
          const line = check.state === "matched" ? "A running process matches this kit's verification record. Elapsed time " + check.elapsed_s + " s."
            : check.state === "unsupported" ? "Checking a background verification process requires Linux."
            : "Could not confirm a running verification for this kit.";
          return {
            command: "kit status", data: { run_id: kit.manifest.run_id, kit_id: kit.manifest.kit_id,
              verification_process: check, fresh_verification: false, service_checked: false, ...setting.data },
            text: [line, ...setting.lines, "This does not establish the result or whether it was shared. Do not start another check.",
              "For the result, use kit verify --last with the original kit and model folders."].join("\n"),
          };
        }
        const exact = existsSync(join(root, MANIFEST_FILE)) ? realpathSync(root) : null, named = exact && homeOfKit(exact);
        if (exact && named === null) {
          which = "given";
          if (sharedPath(exact)) throw new CliError("kit_home_invalid", "Use a local kit folder.", "refused");
          // One copy by itself, as an unpacked one lies there: what stands here of it, and no word about a kit in use.
          if (withHistory) throw usage("--history lists the kits of a kit home, and no kit home names this folder.", "Leave --history out, or give the kit home.");
          const before = pause === undefined ? null : await peekAnyKit(exact, keys);
          if (pause !== undefined) await wait(pause);
          const opened = await openAnyKit(exact, keys), kit = opened.step ?? opened.kit;
          if (before && kit.manifest_sha256 !== before.manifest_sha256) throw new CliError("kit_changed", "The kit folder changed.", "refused");
          const one = slot(opened), setting = kitSetting(one.kit);
          checkTime();
          const observation = withProcess ? observeDeploy(kit.manifest.run_id, [exact], new Map(), reader) : null;
          return {
            command: "kit status", data: { run_id: kit.manifest.run_id, in_home: false, current: null, previous: null, kit: one.kit ? one.step : one.sold, service_checked: false, fresh_verification: false,
              ...setting.data, ...(observation && { deploy_process: observation }) },
            text: [`Kit folder of run ${kit.manifest.run_id}`, LONE, ...setting.lines, ...describe("This kit", one), ...(observation ? ["", ...describeProcess(observation, true), ...(one.kit ? [STEP_PROCESS] : [])] : []),
              "No new verification ran. Running services and hardware were not checked."].join("\n"),
          };
        }
        if (named) root = named;
        const home = readHome(root);
        if (!home) throw new CliError("kit_not_found", "No kit home found.", "not_found");
        const canonical = realpathSync(root);
        const invalid = () => new CliError("kit_home_invalid", "The kit selection changed or does not match the signed kits.", "refused");
        if (home.current === home.previous || sharedPath(canonical)) throw invalid();
        const checkSelection = (name: string, kit: { dir: string; manifest: { run_id: string; kit_id: string } }) => {
          if (kit.dir !== join(canonical, name) || kit.manifest.run_id !== home.run_id || name !== "kit-" + kit.manifest.kit_id) throw invalid();
        };
        const original = new Map<string, string>();
        if (pause !== undefined) {
          for (const name of [home.current, home.previous]) {
            if (name === null) continue;
            which = name === home.current ? "current" : "previous";
            const kit = await peekAnyKit(homeKit(canonical, name), keys);
            checkSelection(name, kit);
            original.set(name, kit.manifest_sha256);
            checkTime();
          }
          await wait(pause);
          if (realpathSync(root) !== canonical || JSON.stringify(readHome(root)) !== JSON.stringify(home)) throw invalid();
        }
        const open = async (name: string) => {
          which = name === home.current ? "current" : "previous";
          const found = await openAnyKit(homeKit(canonical, name), keys), kit = found.step ?? found.kit;
          checkSelection(name, kit);
          if (pause !== undefined && original.get(name) !== kit.manifest_sha256) throw invalid();
          checkTime();
          return { ...found, dir: kit.dir, sha: kit.manifest_sha256 };
        };
        const { selected, prior, history } = await kitOpensOnce(async () => {
          const selected = await open(home.current);
          const prior = home.previous ? await open(home.previous) : null;
          const history = withHistory ? await kitHistory(canonical, home, selected, prior, keys) : null;
          if (history) {
            // Inspecting other versions takes time. Recheck the selected files
            // before using their saved reports. Unchanged bytes stay cached.
            if (prior && home.previous && (await open(home.previous)).sha !== prior.sha) throw invalid();
            if ((await open(home.current)).sha !== selected.sha) throw invalid();
          }
          return { selected, prior, history };
        });
        const pairs = new Map<string, "current" | "previous">();
        const current = slot(selected, home.current_model_ref, withProcess ? pair => pairs.set(pair, "current") : undefined);
        const previous = prior ? slot(prior, home.previous_model_ref, withProcess ? pair => pairs.set(pair, "previous") : undefined) : null;
        checkTime();
        const observation = withProcess ? observeDeploy(home.run_id, [canonical, selected.dir, ...(prior ? [prior.dir] : [])], pairs, reader) : null;
        if (realpathSync(root) !== canonical || JSON.stringify(readHome(root)) !== JSON.stringify(home)) throw invalid();
        checkTime();
        const steps = !!current.kit || !!previous?.kit, newer = newerNext(root), shown = (s: Slot | null) => s && (s.kit ? s.step : s.sold), setting = kitSetting(current.kit);
        return {
          command: "kit status", data: { run_id: home.run_id, current: shown(current), previous: shown(previous), service_checked: false, fresh_verification: false,
            ...setting.data, ...(history && { history }), ...(observation && { deploy_process: observation }) },
          text: ["Local kit selection for run " + home.run_id, ...setting.lines,
            ...(history ? describeHistory(history, current, previous) : [...describe("Current", current), "", ...describe("Previous", previous)]),
            ...(observation ? ["", ...describeProcess(observation), ...(steps ? [STEP_PROCESS] : [])] : []),
            "No new verification ran. Running services and hardware were not checked.",
            ...(steps ? [NEWER, `  ${nextLine(newer)}`] : [])].join("\n"),
          ...(steps && { next: [newer] }),
        };
      } catch (error) {
        // Existing repair hints can include absolute paths or download commands.
        const e = error instanceof CliError ? error : undefined;
        if (e?.code === "call_cancelled") throw e;
        if (progress) throw new CliError(e?.code ?? "kit_home_invalid", "Could not confirm this kit folder.", e?.exit ?? "refused",
          "Use the exact signed kit folder from the download. Nothing was changed or sent.");
        if (e?.data?.reason === "own_cache") throw new CliError(e.code, e.message, e.exit,
          "Move them out of the kit folder: rightnow kit check with that folder gives the line. Nothing was changed or sent.");
        // Which of the two kits it is, and the command that says the rest. No path and no download line stands here.
        const inUse = which !== "previous", kit = which === "given" ? "This kit" : inUse ? "The kit in use" : "The kit before it, kept for a way back,";
        if (e?.code === "kit_not_found" && e.data?.reason === "kit_gone") throw new CliError("kit_not_found", `${kit} is gone from this kit home.`, e.exit,
          inUse ? "rightnow kit check with this same folder gives the line that downloads it again. Nothing was changed or sent."
            : "The kit in use is another folder. rightnow kit check with this same folder reads that one. Nothing was changed or sent.");
        if (e?.code === "kit_changed" || e?.code === "kit_signature_bad" || (e?.code === "kit_not_found" && e.data?.reason === "no_signed_list")) throw new CliError(e.code,
          `${kit} is not as RightNow signed it.`, e.exit,
          `Do not start it. rightnow kit check with ${inUse ? "this same folder" : "that kit's own folder"} names what differs and the way to a whole kit. Nothing was changed or sent.`);
        if (e?.data?.newer === true && e.data.cli_version) throw new CliError(e.code, e.message.replace("This kit", kit), e.exit, `${upgradeAdvice()} Then run this again. Nothing was changed or sent.`, { data: e.data });
        if (e?.data?.newer === true) throw new CliError(e.code, `${kit} says something that this version of rightnow does not know yet.`, e.exit,
          "Update rightnow with its installer, then run this again. Nothing was changed or sent.", { data: { newer: true } });
        if (e?.code === "kit_not_found") throw new CliError("kit_not_found", "There is no kit home here.", e.exit,
          "A kit home is the folder that was given as --dir when the kit was downloaded. Nothing was changed or sent. Your runs and their kits: rightnow runs",
          { next: [nextStep(["runs"], null)] });
        throw new CliError(e?.code ?? "kit_home_invalid", "Could not confirm the local kit selection.", e?.exit ?? "refused",
          "If an update or a download is at work there, run this again after it. rightnow kit check with this same folder checks the kit in use. Nothing was changed or sent.");
      }
    },
  };
}
